#!/usr/bin/env -S bun --enable-source-maps --conditions=source

import { execute } from '@nzyme/cli-core/execute.js';
import { initialize } from '@nzyme/cli-core/initialize.js';
import { loadEnvVariables } from '@nzyme/project-utils/loadEnvVariables.js';

import { GitAffectedCommand } from './commands/GitAffectedCommand.js';
import { GitAffectedRecordCommand } from './commands/GitAffectedRecordCommand.js';
import { GitAffectedStepCommand } from './commands/GitAffectedStepCommand.js';
import { GitAffectedTestListCommand } from './commands/GitAffectedTestListCommand.js';
import { GitBaseCommand } from './commands/GitBaseCommand.js';
import { IndexCommand } from './commands/IndexCommand.js';
import { LocaliseCommand } from './commands/LocaliseCommand.js';
import { MonorepoCommand } from './commands/MonorepoCommand.js';
import { QuietRunCommand } from './commands/QuietRunCommand.js';

const builtinCommands = [
    MonorepoCommand,
    LocaliseCommand,
    IndexCommand,
    QuietRunCommand,
    GitAffectedCommand,
    GitAffectedTestListCommand,
    GitAffectedRecordCommand,
    GitAffectedStepCommand,
    GitBaseCommand,
];

// `quiet-run` wraps an arbitrary command: it hands that command the environment untouched (the
// command loads its own `.env` if it wants one) and prints nothing beyond its own summary.
// `git` (`git affected*`, `git base`) needs no `.env`, and its stdout is a contract callers
// parse — so nothing else may be printed there (loading a `.env` logs a line to stdout).
if (!['quiet-run', 'git'].includes(process.argv[2] ?? '')) {
    loadEnvVariables();
}

// Initialize the CLI environment
initialize();

// Execute the CLI program
await execute({
    name: 'nzyme',
    commands: builtinCommands,
});
