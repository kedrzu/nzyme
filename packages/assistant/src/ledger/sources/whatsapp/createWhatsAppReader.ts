import { runWhatsAppScript } from './utils/runWhatsAppScript.js';
import type { WhatsAppReader } from './WhatsAppTypes.js';

/**
 * {@link WhatsAppReader} on the `whatsapp` skill's `wa.py` at `script`, which reads the desktop app's database
 * read-only, one chat at a time.
 * @__NO_SIDE_EFFECTS__
 */
export function createWhatsAppReader(script: string): WhatsAppReader {
    return (chat, since) => runWhatsAppScript({ script, chat, since });
}
