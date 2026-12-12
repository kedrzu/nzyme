/**
 * Runs CLI commands in-process through clipanion with a real container, the way a product CLI runs them, and returns
 * what they printed and how they exited: the harness of every command test.
 */
import { PassThrough, Readable } from 'node:stream';

import { spyOn } from 'bun:test';
import { Builtins, Cli } from 'clipanion';

import type { Container } from '@nzyme/ioc/Container.js';
import { createContainer } from '@nzyme/ioc/Container.js';

import type { CommandClass, CommandContext } from '../Command.js';

/** Options of {@link runCommands}. */
export interface RunCommandsOptions {
    commands: readonly CommandClass[];
    args: string[];
    /** The root container the commands' own are made from, with the test's overrides; a new one by default. */
    container?: Container;
    /** What the command reads from its piped stdin; empty by default. */
    stdin?: string;
    /** The CLI's name, as `--help` and messages naming a command print it; `nzyme` by default. */
    binaryName?: string;
    /** Where the command writes its stderr, for a test reading it while the command runs; a new one by default. */
    stderr?: CollectedOutput;
}

/** What a command run left behind. */
export interface CommandRunResult {
    exitCode: number;
    stdout: string;
    stderr: string;
    /** What was reported through `console.error`: logs, warnings and the failure report. */
    errors: string;
}

/** A stream a command writes to, and everything written to it so far. */
export interface CollectedOutput {
    stream: PassThrough;
    text(): string;
}

/** Thrown in place of a real `process.exit`; clipanion reports it to the command's stdout. */
class ProcessExited extends Error {}

/**
 * Runs the command line in-process, `--help` included. A command that fails is reported as the CLI reports it, and
 * its `process.exit` is recorded as the exit code rather than performed.
 */
export async function runCommands(options: RunCommandsOptions): Promise<CommandRunResult> {
    // Plain help whatever the environment says: CI sets FORCE_COLOR, and the help text the tests read would carry ANSI
    // codes.
    const cli = new Cli<CommandContext>({ binaryName: options.binaryName ?? 'nzyme', enableColors: false });
    for (const command of options.commands) {
        cli.register(command);
    }

    cli.register(Builtins.HelpCommand);

    let errors = '';
    const exitCodes: (number | string | null | undefined)[] = [];
    const spies = [
        // Recorded, not performed: the base `Command.catch` exits 1 after reporting an error.
        spyOn(process, 'exit').mockImplementation(code => {
            exitCodes.push(code);
            throw new ProcessExited();
        }),
        spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
            errors += args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' ') + '\n';
        }),
    ];

    const stdout = collectOutput();
    const stderr = options.stderr ?? collectOutput();
    try {
        const code = await cli.run(options.args, {
            container: options.container ?? createContainer(),
            stdin: Readable.from([options.stdin ?? '']),
            stdout: stdout.stream,
            stderr: stderr.stream,
        });

        const exited = exitCodes[0];
        return {
            exitCode: typeof exited === 'number' ? exited : code,
            stdout: stdout.text(),
            stderr: stderr.text(),
            errors,
        };
    } finally {
        for (const spy of spies) {
            spy.mockRestore();
        }
    }
}

/** A stream that keeps what is written to it. */
export function collectOutput(): CollectedOutput {
    const stream = new PassThrough();
    const chunks: string[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk.toString('utf8')));

    return { stream, text: () => chunks.join('') };
}
