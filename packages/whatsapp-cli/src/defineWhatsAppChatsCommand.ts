import { Option, parseCount } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import type { WhatsAppDatabase } from './openWhatsAppDatabase.js';
import type { WhatsAppCommandParams, WhatsAppExitCode } from './WhatsAppCommand.js';
import { WHATSAPP_EXIT_CODE, WhatsAppCommand, whatsAppCommandPath } from './WhatsAppCommand.js';

/**
 * Defines `<prefix> chats [QUERY] [-n N]`: the chats, most recent first.
 * @__NO_SIDE_EFFECTS__
 */
export function defineWhatsAppChatsCommand(params: WhatsAppCommandParams): CommandClass {
    const { prefix } = params;
    const bin = prefix || 'whatsapp';

    return class WhatsAppChatsCommand extends WhatsAppCommand {
        static override paths = [whatsAppCommandPath(prefix, 'chats')];
        static override usage = Command.Usage({
            category: 'WhatsApp',
            description: 'List chats, most recent first',
            details: `
                One chat a line: the time of its last message, its kind (dm, group, broadcast, status,
                community), its message count, its name and its WhatsApp ID. QUERY keeps only the chats it
                matches, as \`--chat\` matches them.
            `,
            examples: [
                ['The 30 most recent chats', `${bin} chats`],
                ['Chats whose name contains "anna"', `${bin} chats anna`],
            ],
        });

        protected override readonly params = params;

        query = Option.String({ required: false, name: 'query' });
        count = Option.String('-n', '30', { description: 'At most this many chats (30)' });

        protected override runWhatsApp(db: WhatsAppDatabase): Promise<WhatsAppExitCode> {
            const limit = parseCount({ value: this.count, option: '-n' });
            this.writeChats(db.listChats({ query: this.query, limit }), this.context.stdout);
            return Promise.resolve(WHATSAPP_EXIT_CODE.SUCCESS);
        }
    };
}
