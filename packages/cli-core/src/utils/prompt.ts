import { confirm, input, password, select } from '@inquirer/prompts';
import { UsageError } from 'clipanion';

/** Thrown when the user cancels a prompt (Ctrl+C, or Ctrl+D on an empty line). */
export class PromptCancelledError extends UsageError {
    constructor() {
        super('Cancelled.');
    }
}

/** The streams a prompt talks over; the process's own when omitted. */
export interface PromptStreams {
    /** Must be a TTY: a prompt on anything else refuses instead of waiting for an answer nobody gives. */
    input?: NodeJS.ReadableStream;
    output?: NodeJS.WritableStream;
}

/** Params of {@link promptConfirm}. */
export interface PromptConfirmParams extends PromptStreams {
    message: string;
}

/** A choice of {@link promptSelect}. */
export interface PromptChoice<Value> {
    value: Value;
    name: string;
}

/** Params of {@link promptSelect}. */
export interface PromptSelectParams<Value> extends PromptStreams {
    message: string;
    choices: readonly PromptChoice<Value>[];
    /** The value of the choice the cursor starts on. */
    default?: Value;
}

/** Params of {@link promptInput}. */
export interface PromptInputParams extends PromptStreams {
    message: string;
    default?: string;
    /** `true` accepts the answer; a string rejects it with that message and asks again. */
    validate?: (value: string) => string | true;
}

/** Params of {@link promptPassword}. */
export interface PromptPasswordParams extends PromptStreams {
    message: string;
}

/**
 * Asks a yes/no question, answering "no" on Enter, so a stray Enter never says yes.
 * Refuses with a `UsageError` without a terminal; Ctrl+C throws {@link PromptCancelledError}.
 * @util
 */
export function promptConfirm(params: PromptConfirmParams): Promise<boolean> {
    const { message } = params;
    return runPrompt(params, message, context => confirm({ message, default: false }, context));
}

/**
 * Asks the user to pick one of `choices`, resolving with its value.
 * Refuses with a `UsageError` without a terminal; Ctrl+C throws {@link PromptCancelledError}.
 * @util
 */
export function promptSelect<Value>(params: PromptSelectParams<Value>): Promise<Value> {
    const { message, choices, default: defaultValue } = params;
    return runPrompt(params, message, context => select<Value>({ message, choices, default: defaultValue }, context));
}

/**
 * Asks for a line of text.
 * Refuses with a `UsageError` without a terminal; Ctrl+C throws {@link PromptCancelledError}.
 * @util
 */
export function promptInput(params: PromptInputParams): Promise<string> {
    const { message, default: defaultValue, validate } = params;
    return runPrompt(params, message, context => input({ message, default: defaultValue, validate }, context));
}

/**
 * Asks for a secret, echoing `*` per character so the user sees the typing land but not the value.
 * Refuses with a `UsageError` without a terminal; Ctrl+C throws {@link PromptCancelledError}.
 * @util
 */
export function promptPassword(params: PromptPasswordParams): Promise<string> {
    const { message } = params;
    return runPrompt(params, message, context => password({ message, mask: '*' }, context));
}

/** The second argument every inquirer prompt takes. */
interface PromptContext {
    input: NodeJS.ReadableStream;
    output: NodeJS.WritableStream;
}

/**
 * Runs an inquirer prompt on the given streams: refuses up front when the input is not a TTY, so an
 * unattended run fails instead of blocking, and turns inquirer's exit error into a clean cancellation.
 */
async function runPrompt<Value>(
    streams: PromptStreams,
    message: string,
    ask: (context: PromptContext) => Promise<Value>,
): Promise<Value> {
    const { input: inputStream = process.stdin, output = process.stdout } = streams;
    if (!('isTTY' in inputStream && inputStream.isTTY)) {
        throw new UsageError(`Cannot ask "${message}" without an interactive terminal.`);
    }

    try {
        return await ask({ input: inputStream, output });
    } catch (error) {
        // Matched by name: `ExitPromptError` lives in `@inquirer/core`, which `@inquirer/prompts` does not re-export.
        if (error instanceof Error && error.name === 'ExitPromptError') {
            throw new PromptCancelledError();
        }
        throw error;
    }
}
