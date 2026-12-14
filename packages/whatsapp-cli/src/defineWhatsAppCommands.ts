import type { CommandClass } from '@nzyme/cli-core/Command.js';

import type { WhatsAppCommandParams } from './WhatsAppCommand.js';
import { defineWhatsAppChatsCommand } from './defineWhatsAppChatsCommand.js';
import { defineWhatsAppMediaCommand } from './defineWhatsAppMediaCommand.js';
import { defineWhatsAppMessagesCommand } from './defineWhatsAppMessagesCommand.js';

/** Options of {@link defineWhatsAppCommands}. */
export interface WhatsAppCommandsOptions {
    /** The command path prefix, space-separated. Default `whatsapp`; empty puts the commands at the root. */
    prefix?: string;
    /** The app's group container; the desktop app's by default. */
    dir?: string;
}

/**
 * Defines the read-only WhatsApp commands: `chats`, `messages` and `media`. Spread them into a product CLI's
 * `execute({ commands })`; the `whatsapp` binary registers them at the root.
 * @__NO_SIDE_EFFECTS__
 */
export function defineWhatsAppCommands(options: WhatsAppCommandsOptions = {}): CommandClass[] {
    const params: WhatsAppCommandParams = { prefix: options.prefix ?? 'whatsapp', dir: options.dir };

    return [
        defineWhatsAppChatsCommand(params),
        defineWhatsAppMessagesCommand(params),
        defineWhatsAppMediaCommand(params),
    ];
}
