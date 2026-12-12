import { Option, parseCount } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatLocalDateTime } from '@nzyme/utils/formatLocalDateTime.js';

import type { WhatsAppDatabase } from './openWhatsAppDatabase.js';
import type { WhatsAppCommandParams, WhatsAppExitCode } from './WhatsAppCommand.js';
import { parseTimeOption, WHATSAPP_EXIT_CODE, WhatsAppCommand, whatsAppCommandPath } from './WhatsAppCommand.js';

/** One line of `messages --json`. */
export interface WhatsAppMessageJson {
    /** The message's WhatsApp id (its stanza id), else its row id in the app's database. */
    id: string;
    /** Unix time in seconds. */
    time: number;
    /** The chat's name; `null` when the app has none. */
    chat: string | null;
    /** The chat's WhatsApp ID. */
    jid: string;
    fromMe: boolean;
    /** `me` for the person's own messages. */
    sender: string;
    /** The message as one line, attachments described in brackets. */
    text: string;
}

/**
 * Defines `<prefix> messages [--chat C] [--grep T] [--since D] [--until D] [-n N] [--json]`: messages, oldest first.
 * @__NO_SIDE_EFFECTS__
 */
export function defineWhatsAppMessagesCommand(params: WhatsAppCommandParams): CommandClass {
    const { prefix } = params;
    const bin = prefix || 'whatsapp';

    return class WhatsAppMessagesCommand extends WhatsAppCommand {
        static override paths = [whatsAppCommandPath(prefix, 'messages')];
        static override usage = Command.Usage({
            category: 'WhatsApp',
            description: 'Read or search messages, oldest first',
            details: `
                Prints the last \`-n\` messages of the range (200 by default), oldest first: local time,
                sender, text. Attachments are described in brackets with their path on disk, or \`not
                downloaded\`. Without \`--chat\` it reads every chat and names the chat on each line.

                \`--chat\` takes a name fragment (case- and accent-insensitive), a WhatsApp ID (matched
                exactly) or a phone number. Exit 2 when it matches no chat, 3 when it matches several
                (listed on stderr). Dates are YYYY-MM-DD or 'YYYY-MM-DD HH:MM', local time.

                \`--json\` prints one JSON object a line instead: id, time (Unix seconds), chat, jid,
                fromMe, sender, text.
            `,
            examples: [
                ['A conversation since a date', `${bin} messages --chat "Anna" --since 2026-10-01`],
                ['Search every chat', `${bin} messages --grep invoice -n 50`],
                ['For scripts', `${bin} messages --chat "Anna" --json`],
            ],
        });

        protected override readonly params = params;

        chat = Option.String('--chat', { description: 'Only this chat: a name fragment, a WhatsApp ID or a phone' });
        grep = Option.String('--grep', { description: 'Only messages containing this text' });
        since = Option.String('--since', { description: 'From this local time on (YYYY-MM-DD[ HH:MM])' });
        until = Option.String('--until', { description: 'Before this local time (YYYY-MM-DD[ HH:MM])' });
        count = Option.String('-n', '200', { description: 'The last this many messages (200)' });
        json = Option.Boolean('--json', false, { description: 'One JSON object a line' });

        protected override runWhatsApp(db: WhatsAppDatabase): Promise<WhatsAppExitCode> {
            const limit = parseCount({ value: this.count, option: '-n' });
            const since = parseTimeOption('--since', this.since);
            const until = parseTimeOption('--until', this.until);
            const chat = this.chat ? this.resolveChat(db, this.chat) : undefined;
            if (typeof chat === 'number') {
                return Promise.resolve(chat);
            }

            const messages = db.readMessages({ chat, grep: this.grep || undefined, since, until, limit });
            for (const message of messages) {
                if (this.json) {
                    const line: WhatsAppMessageJson = {
                        id: message.id,
                        time: message.time.getTime() / 1000,
                        chat: message.chat,
                        jid: message.jid,
                        fromMe: message.fromMe,
                        sender: message.sender,
                        text: message.text,
                    };
                    this.context.stdout.write(`${JSON.stringify(line)}\n`);
                    continue;
                }

                const where = chat ? '' : `[${message.chat ?? '?'}] `;
                const line = `${formatLocalDateTime(message.time.getTime())}  ${where}${message.sender}: ${message.text}`;
                this.context.stdout.write(`${line.replaceAll('\n', '\n    ')}\n`);
            }

            return Promise.resolve(WHATSAPP_EXIT_CODE.SUCCESS);
        }
    };
}
