import { defineCommand } from '@nzyme/ioc/Command.js';
import { formatLocalDateTime } from '@nzyme/utils/formatLocalDateTime.js';

import { firstLine } from '../../utils/firstLine.js';
import type { WhatsAppMessage } from './WhatsAppTypes.js';

/** Params of {@link ReadWhatsAppCommand}. */
export interface ReadWhatsAppCommandParams {
    /** The `whatsapp` skill's `wa.py`. */
    script: string;
    /** The chat as `--chat` takes it: a group by its name, a person by their WhatsApp ID. Unset reads every chat. */
    chat?: string;
    /** Messages from this time on (minutes, the Mac's time zone); all of them when `null`. */
    since: Date | null;
}

/**
 * Reads messages from the WhatsApp desktop app, read-only. `null` when a chat is asked for and it is not found or more
 * than one matches; throws when the reader fails (it is missing, the app's database cannot be used, an argument is
 * rejected), with the reader's first stderr line as the message.
 */
export interface ReadWhatsAppCommandShape {
    (params: ReadWhatsAppCommandParams): Promise<WhatsAppMessage[] | null>;
}

/** Runs `wa.py messages --json`. Tests and evals set a fake phone in its place, in the root container. */
export const ReadWhatsAppCommand = defineCommand({
    name: 'ReadWhatsAppCommand',
    setup(): ReadWhatsAppCommandShape {
        return async ({ script, chat, since }) => {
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

            // 2 with a chat asked for: it is not found or ambiguous; the script lists the candidates, which are not read.
            // Without a chat, 2 is argparse rejecting an argument (an older reader, a bad `--since`): a failure like any other.
            if (exitCode === 2 && chat != null) {
                return null;
            }
            if (exitCode !== 0) {
                throw new Error(firstLine(stderr) || `wa.py exited with ${exitCode}`);
            }
            return stdout
                .split('\n')
                .filter(line => line.trim() !== '')
                .map(line => parseMessage(line));
        };
    },
});

/** One line of `wa.py`'s output, a JSON message, checked against the shape of {@link WhatsAppMessage}. */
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
