import { assert } from '@nzyme/utils/assert.js';

import { runWhatsAppScript } from './utils/runWhatsAppScript.js';
import type { WhatsAppAllChatsReader } from './WhatsAppTypes.js';

/**
 * {@link WhatsAppAllChatsReader} on the `whatsapp` skill's `wa.py` at `script`, which reads the desktop app's
 * database read-only: every chat in one read.
 * @__NO_SIDE_EFFECTS__
 */
export function createWhatsAppAllChatsReader(script: string): WhatsAppAllChatsReader {
    return async since => {
        const messages = await runWhatsAppScript({ script, since });
        // Exit 2 means a chat not found, and no chat is named here.
        assert(messages, 'wa.py found no chat to read while asked for every chat');
        return messages;
    };
}
