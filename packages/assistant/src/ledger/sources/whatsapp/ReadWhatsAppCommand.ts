import { defineCommand } from '@nzyme/ioc/Command.js';

import type { RunWhatsAppScriptParams } from './utils/runWhatsAppScript.js';
import { runWhatsAppScript } from './utils/runWhatsAppScript.js';
import type { WhatsAppMessage } from './WhatsAppTypes.js';

/** Reads messages through the `whatsapp` skill's `wa.py`; `null` when the chat asked for is not found or ambiguous. */
export type ReadWhatsAppCommandShape = (params: RunWhatsAppScriptParams) => Promise<WhatsAppMessage[] | null>;

/**
 * How a WhatsApp ledger source reads the desktop app: `wa.py messages --json`, read-only. Tests and evals set it in the
 * root container to a fake phone.
 */
export const ReadWhatsAppCommand = defineCommand({
    name: 'ReadWhatsAppCommand',
    setup(): ReadWhatsAppCommandShape {
        return params => runWhatsAppScript(params);
    },
});
