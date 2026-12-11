import { Builtins, Cli } from 'clipanion';
import type { Command } from 'clipanion';

import type { Container } from '@nzyme/ioc/Container.js';
import { createContainer } from '@nzyme/ioc/Container.js';
import { PrettyCliLoggerTransport } from '@nzyme/logging/PrettyCliLoggerTransport.js';

import type { CommandClass, CommandContext, CommandErrorHandler } from './Command.js';

/**
 * Options for creating a CLI program
 */
export interface ExecuteOptions {
    /** Name of the CLI program */
    name: string;
    /** Optional title for the CLI program */
    title?: string;
    /** What `--version` prints, usually the version of the package shipping the binary */
    version?: string;
    /** List of commands to register */
    commands: readonly CommandClass[];
    /** Container to use for the CLI program */
    container?: Container;
    /**
     * Rewrites any error a command throws before it is reported — one handler for the whole
     * program, so no command has to opt in or be subclassed. See {@link CommandErrorHandler}.
     */
    onError?: CommandErrorHandler;
    /** The command line to run, without the binary; the process's own arguments by default. */
    args?: readonly string[];
}

/**
 * Execute a CLI program. A command line that does not parse (an unknown option, a missing value) is reported on
 * stderr with exit code 1: stdout is the commands' output, which callers pipe and parse, so a usage error there would
 * be read as a result.
 * @param options - Program configuration options
 */
export async function execute(options: ExecuteOptions): Promise<void> {
    const cli = new Cli<CommandContext>({
        binaryName: options.name,
        binaryLabel: options.title,
        binaryVersion: options.version,
    });

    const container = options.container ?? createContainer();

    container.register(PrettyCliLoggerTransport);

    for (const command of options.commands) {
        cli.register(command);
    }

    cli.register(Builtins.HelpCommand);
    cli.register(Builtins.VersionCommand);

    const context = { container, onError: options.onError };
    let command: Command<CommandContext>;
    try {
        command = cli.process([...(options.args ?? process.argv.slice(2))], context);
    } catch (error) {
        if (!(error instanceof Error)) {
            throw error;
        }
        process.stderr.write(cli.error(error));
        process.exitCode = 1;
        return;
    }

    process.exitCode = await cli.run(command, context);
}
