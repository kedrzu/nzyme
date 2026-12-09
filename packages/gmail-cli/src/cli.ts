#!/usr/bin/env -S bun --enable-source-maps

import { execute } from '@nzyme/cli-core/execute.js';
import { initialize } from '@nzyme/cli-core/initialize.js';

import { defineGmailCli, readGmailCliVersion } from './defineGmailCli.js';
import { loadGmailCliConfig } from './gmailCliConfig.js';

initialize();

// Read once, before the commands are defined; a missing or malformed file is thrown only by a command
// that needs it, so `--help` and `--version` always work.
const config = await loadGmailCliConfig({ cwd: process.cwd(), env: process.env });

await execute({ name: 'gmail', version: readGmailCliVersion(), commands: defineGmailCli({ config }) });
