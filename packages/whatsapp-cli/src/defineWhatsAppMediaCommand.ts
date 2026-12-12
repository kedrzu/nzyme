import { resolve } from 'node:path';

import { Option, parseCount, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatLocalDateTime } from '@nzyme/utils/formatLocalDateTime.js';

import { copyWhatsAppFile } from './copyWhatsAppFile.js';
import type { WhatsAppDatabase } from './openWhatsAppDatabase.js';
import { expandHome } from './utils/expandHome.js';
import type { WhatsAppCommandParams, WhatsAppExitCode } from './WhatsAppCommand.js';
import { parseTimeOption, WHATSAPP_EXIT_CODE, WhatsAppCommand, whatsAppCommandPath } from './WhatsAppCommand.js';
import type { WhatsAppMediaKind } from './WhatsAppTypes.js';

const MEDIA_KINDS = ['image', 'video', 'audio', 'document', 'sticker'] as const satisfies readonly WhatsAppMediaKind[];

/**
 * Defines `<prefix> media --chat C [--kind K] [--since D] [--until D] [-n N] [--copy DIR]`: a chat's attachments with
 * their paths on disk, oldest first, optionally copied out.
 * @__NO_SIDE_EFFECTS__
 */
export function defineWhatsAppMediaCommand(params: WhatsAppCommandParams): CommandClass {
    const { prefix } = params;
    const bin = prefix || 'whatsapp';

    return class WhatsAppMediaCommand extends WhatsAppCommand {
        static override paths = [whatsAppCommandPath(prefix, 'media')];
        static override usage = Command.Usage({
            category: 'WhatsApp',
            description: "List a chat's attachments with their paths on disk",
            details: `
                Prints the last \`-n\` attachments of the range (50 by default), oldest first: local time,
                sender, the attachment with its path or \`not downloaded\`, and its size. \`--chat\` works as in
                \`messages\` (exit 2 for no match, 3 for several).

                \`--copy DIR\` copies each downloaded attachment into DIR as \`YYYY-MM-DD_HHMM_<name>\`, a
                document under its original name, and prints the copy's path under its line.
            `,
            examples: [
                ['Documents sent in a chat', `${bin} media --chat "Anna" --kind document`],
                ['Copy them out', `${bin} media --chat "Anna" --since 2026-09-01 --copy ~/Downloads/wa`],
            ],
        });

        protected override readonly params = params;

        chat = Option.String('--chat', {
            required: true,
            description: 'The chat: a name fragment, a WhatsApp ID or a phone',
        });
        kind = Option.String('--kind', { description: `Only this kind: ${MEDIA_KINDS.join(', ')}` });
        since = Option.String('--since', { description: 'From this local time on (YYYY-MM-DD[ HH:MM])' });
        until = Option.String('--until', { description: 'Before this local time (YYYY-MM-DD[ HH:MM])' });
        count = Option.String('-n', '50', { description: 'The last this many attachments (50)' });
        copy = Option.String('--copy', { description: 'Copy the downloaded attachments into this folder' });

        protected override async runWhatsApp(db: WhatsAppDatabase): Promise<WhatsAppExitCode> {
            const limit = parseCount({ value: this.count, option: '-n' });
            const since = parseTimeOption('--since', this.since);
            const until = parseTimeOption('--until', this.until);
            const kind = this.kind === undefined ? undefined : parseKind(this.kind);
            const dir = this.copy === undefined ? undefined : resolve(expandHome(this.copy));
            const chat = this.chat ? this.resolveChat(db, this.chat) : undefined;
            if (typeof chat === 'number') {
                return chat;
            }

            for (const message of db.readMedia({ chat, kind, since, until, limit })) {
                const size = `${Math.round((message.file?.size ?? 0) / 1024).toLocaleString('en-US')} KB`;
                this.context.stdout.write(
                    `${formatLocalDateTime(message.time.getTime())}  ${message.sender}: ${message.text}  (${size})\n`,
                );
                const copied = dir === undefined ? null : await copyWhatsAppFile({ message, dir });
                if (copied != null) {
                    this.context.stdout.write(`    → ${copied}\n`);
                }
            }

            return WHATSAPP_EXIT_CODE.SUCCESS;
        }
    };
}

function parseKind(value: string): WhatsAppMediaKind {
    const kind = MEDIA_KINDS.find(candidate => candidate === value);
    if (kind === undefined) {
        throw new UsageError(`--kind must be one of ${MEDIA_KINDS.join(', ')}, got '${value}'.`);
    }

    return kind;
}
