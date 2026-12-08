import type { Readable } from 'node:stream';
import { ReadStream } from 'node:tty';

import { PromptCancelledError, promptPassword } from '@nzyme/cli-core';

/**
 * Reads a value the user must not see echoed: a password prompt when `stdin` is a terminal,
 * otherwise all of `stdin` with one trailing newline removed (so `echo value | …` works). A
 * cancelled prompt reads as an empty string. Never takes the value from an argument, where it would
 * land in shell history and the process list.
 * @util
 */
export async function readHiddenInput(label: string, stdin: Readable): Promise<string> {
    if (stdin instanceof ReadStream && stdin.isTTY) {
        try {
            // The prompt renders on stderr, so stdout carries only the command's own output.
            return await promptPassword({ message: label, input: stdin, output: process.stderr });
        } catch (error) {
            // A cancel (Ctrl+C) reads as nothing entered; a real failure goes through.
            if (error instanceof PromptCancelledError) {
                return '';
            }

            throw error;
        }
    }

    let text = '';
    stdin.setEncoding('utf8');
    for await (const chunk of stdin) {
        text += String(chunk);
    }

    return text.replace(/\r?\n$/, '');
}
