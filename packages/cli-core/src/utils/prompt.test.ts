import { PassThrough } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';

import { afterEach, expect, test } from 'bun:test';
import { UsageError } from 'clipanion';

import type { PromptPasswordParams } from './prompt.js';
import { PromptCancelledError, promptConfirm, promptInput, promptPassword, promptSelect } from './prompt.js';

const ENTER = '\r';
const CTRL_C = '\u0003';

/**
 * How long a prompt may take to render or settle. A pending inquirer prompt is not failed by bun's own
 * test timeout — the run hangs instead — so the tests turn a wait past this into a failure themselves.
 */
const WAIT_MS = 1000;

/** Streams of the current test, destroyed after it so a prompt left pending cannot keep the run alive. */
const openStreams: PassThrough[] = [];

afterEach(() => {
    for (const stream of openStreams.splice(0)) {
        stream.destroy();
    }
});

test.each([
    ['promptConfirm', promptConfirm],
    ['promptInput', promptInput],
    ['promptPassword', promptPassword],
    ['promptSelect', (params: PromptPasswordParams) => promptSelect({ ...params, choices: [] })],
])('%s refuses without a TTY instead of waiting for an answer', async (_name, ask) => {
    const input = createStream();
    const output = createStream();

    const result = settled(ask({ message: 'Proceed?', input, output }));

    await expect(result).rejects.toBeInstanceOf(UsageError);
    await expect(result).rejects.toThrow('Proceed?');
});

test('promptConfirm answers no on Enter', async () => {
    const { input, output, type } = createFakeTerminal();

    const answer = settled(promptConfirm({ message: 'Delete it?', input, output }));
    await type(ENTER);

    expect(await answer).toBe(false);
});

test('Ctrl+C cancels the prompt with PromptCancelledError', async () => {
    const { input, output, type } = createFakeTerminal();

    const answer = settled(promptInput({ message: 'Name?', input, output }));
    await type(CTRL_C);

    await expect(answer).rejects.toBeInstanceOf(PromptCancelledError);
    await expect(answer).rejects.toThrow('Cancelled.');
});

/** The prompt's outcome, or a rejection when it is still waiting after {@link WAIT_MS}. */
function settled<Value>(prompt: Promise<Value>): Promise<Value> {
    const timeout = sleep(WAIT_MS).then(() => {
        throw new Error('The prompt is still waiting for an answer.');
    });
    return Promise.race([prompt, timeout]);
}

/** A terminal the test types into: an input that reports itself a TTY, and an output collecting the screen. */
function createFakeTerminal() {
    const input = Object.assign(createStream(), { isTTY: true });
    const output = createStream();
    let screen = '';
    output.on('data', (chunk: Buffer) => {
        screen += chunk.toString();
    });

    return { input, output, type };

    /** Types `keys` once the prompt has rendered: inquirer discards keystrokes that arrive earlier. */
    async function type(keys: string) {
        const deadline = Date.now() + WAIT_MS;
        while (!screen.includes('?')) {
            if (Date.now() > deadline) {
                throw new Error('The prompt never rendered.');
            }
            await sleep(1);
        }
        input.write(keys);
    }
}

function createStream() {
    const stream = new PassThrough();
    openStreams.push(stream);
    return stream;
}
