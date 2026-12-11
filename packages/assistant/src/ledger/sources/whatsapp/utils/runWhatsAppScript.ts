import { formatLocalDateTime } from '@nzyme/utils/formatLocalDateTime.js';

import { firstLine } from '../../../utils/firstLine.js';
import type { WhatsAppMessage } from '../WhatsAppTypes.js';
import { WhatsAppUnavailableError } from '../WhatsAppUnavailableError.js';

/** Params of {@link runWhatsAppScript}. */
export interface RunWhatsAppScriptParams {
    /** The `whatsapp` skill's `wa.py`. */
    script: string;
    /** The chat as `--chat` takes it; unset reads every chat. */
    chat?: string;
    /** Messages from this time on (minutes, the Mac's time zone); all of them when `null`. */
    since: Date | null;
}

/**
 * Runs `wa.py messages --json`. `null` when the script answers that the chat is not found or ambiguous (exit 2);
 * throws {@link WhatsAppUnavailableError} on any other failure.
 */
export async function runWhatsAppScript({
    script,
    chat,
    since,
}: RunWhatsAppScriptParams): Promise<WhatsAppMessage[] | null> {
    const args = ['messages', ...(chat == null ? [] : ['--chat', chat]), '--json', '-n', '100000000'];
    if (since) {
        const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
        args.push('--since', formatLocalDateTime(since.getTime(), timeZone));
    }
    const process = Bun.spawn(['python3', '-I', script, ...args], { stdout: 'pipe', stderr: 'pipe' });
    const [stdout, stderr, exitCode] = await Promise.all([
        new Response(process.stdout).text(),
        new Response(process.stderr).text(),
        process.exited,
    ]);

    // 2: the chat is not found or ambiguous; the script lists the candidates, which are not read.
    if (exitCode === 2) {
        return null;
    }
    if (exitCode !== 0) {
        throw new WhatsAppUnavailableError(firstLine(stderr) || `wa.py exited with ${exitCode}`);
    }
    return stdout
        .split('\n')
        .filter(line => line.trim() !== '')
        .map(line => parseMessage(line));
}

function parseMessage(line: string): WhatsAppMessage {
    const value: unknown = JSON.parse(line);
    if (
        typeof value !== 'object' ||
        value === null ||
        !('id' in value && typeof value.id === 'string') ||
        !('time' in value && typeof value.time === 'number') ||
        !('chat' in value && (typeof value.chat === 'string' || value.chat === null)) ||
        !('jid' in value && typeof value.jid === 'string') ||
        !('sender' in value && typeof value.sender === 'string') ||
        !('text' in value && typeof value.text === 'string')
    ) {
        throw new Error('wa.py printed a message in an unexpected shape');
    }
    return {
        id: value.id,
        time: value.time,
        chat: value.chat,
        jid: value.jid,
        sender: value.sender,
        text: value.text,
    };
}
