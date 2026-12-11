// The per-project `.gmail-cli.json` of the standalone `gmail` binary: discovery and validation.
//
// No error message ever contains a value from the file (the client secret lives there): bad JSON gets
// a fixed message, type errors name the field and the expected type.

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { UsageError } from '@nzyme/cli-core';
import { isFile } from '@nzyme/node-utils/isFile.js';
import { isPlainObject } from '@nzyme/utils/isPlainObject.js';

import type { QuoteAttributionOptions } from './compose.js';
import { assertLabelRules } from './labelRules.js';
import type { GmailLabelRules } from './labelRules.js';

/** Name of the config file, searched from the working directory upwards. */
export const GMAIL_CLI_CONFIG_FILE = '.gmail-cli.json';

/** Env variable holding a path to the config file; replaces the upward search. */
export const GMAIL_CLI_CONFIG_ENV = 'GMAIL_CLI_CONFIG';

/** The content of `.gmail-cli.json`. */
export interface GmailCliConfig {
    /** OAuth client id of a Google "Desktop app" client. */
    clientId: string;
    /** OAuth client secret of the same client. */
    clientSecret: string;
    /** Allowlist of account e-mail addresses the CLI may use. */
    accounts?: string[];
    /** Label rules and search views. */
    labels?: GmailLabelRules;
    /** How the attribution line of a reply quote is written. */
    reply?: QuoteAttributionOptions;
    /** Enables the filter commands and their scope, as the `filters` option of `defineGmailCommands`. */
    filters?: boolean;
}

/** Arguments of {@link findGmailCliConfig}. */
export interface FindGmailCliConfigParams {
    cwd: string;
    env: Record<string, string | undefined>;
}

/** The config file path, or the directories that were searched in vain. */
export type FoundGmailCliConfig = { path: string } | { searched: string[] };

/** A loaded config with the file it came from, or the error to throw when a command needs it. */
export type LoadedGmailCliConfig = { config: GmailCliConfig; path: string } | { error: UsageError };

/**
 * Finds the config file: `GMAIL_CLI_CONFIG` (resolved against `cwd`, existence not checked here) or the
 * nearest `.gmail-cli.json` from `cwd` up to the filesystem root.
 */
export async function findGmailCliConfig(params: FindGmailCliConfigParams): Promise<FoundGmailCliConfig> {
    const { cwd, env } = params;
    const override = env[GMAIL_CLI_CONFIG_ENV];
    if (override) {
        return { path: path.resolve(cwd, override) };
    }
    const searched: string[] = [];
    let dir = path.resolve(cwd);
    for (;;) {
        const candidate = path.join(dir, GMAIL_CLI_CONFIG_FILE);
        if (await isFile(candidate)) {
            return { path: candidate };
        }
        searched.push(dir);
        const parent = path.dirname(dir);
        if (parent === dir) {
            return { searched };
        }
        dir = parent;
    }
}

/** Reads and validates the config file; every failure is a `UsageError` naming the file. */
export async function readGmailCliConfig(file: string): Promise<GmailCliConfig> {
    let text: string;
    try {
        text = await fs.readFile(file, 'utf8');
    } catch {
        throw new UsageError(`Cannot read the Gmail CLI config ${file}: file not found or not readable.`);
    }
    let json: unknown;
    try {
        json = JSON.parse(text);
    } catch {
        throw new UsageError(`Gmail CLI config ${file} is not valid JSON.`);
    }
    return parseConfig(json, file);
}

/** Finds and reads the config, keeping a failure as a value so it can be thrown only when needed. */
export async function loadGmailCliConfig(params: FindGmailCliConfigParams): Promise<LoadedGmailCliConfig> {
    const found = await findGmailCliConfig(params);
    if ('searched' in found) {
        const from = found.searched[0];
        return {
            error: new UsageError(
                `No ${GMAIL_CLI_CONFIG_FILE} found in ${from} or any parent directory ` +
                    `(searched: ${found.searched.join(', ')}). Create ${GMAIL_CLI_CONFIG_FILE} with "clientId" and ` +
                    `"clientSecret" of a Google OAuth Desktop client, or set ${GMAIL_CLI_CONFIG_ENV} to its path.`,
            ),
        };
    }
    try {
        return { config: await readGmailCliConfig(found.path), path: found.path };
    } catch (error) {
        if (error instanceof UsageError) {
            return { error };
        }
        throw error;
    }
}

type Obj = Record<string, unknown>;

function parseConfig(json: unknown, file: string): GmailCliConfig {
    const fail = (field: string, problem: string): never => {
        throw new UsageError(`Gmail CLI config ${file}: ${field} ${problem}.`);
    };
    const object = (value: unknown, field: string): Obj =>
        isPlainObject(value) ? value : fail(field, 'must be an object');
    const string = (value: unknown, field: string): string =>
        typeof value === 'string' ? value : fail(field, 'must be a string');
    const nonEmpty = (value: unknown, field: string): string =>
        string(value, field) || fail(field, 'must be a non-empty string');
    const strings = (value: unknown, field: string): string[] =>
        Array.isArray(value)
            ? value.map((v, i) => string(v, `${field}[${i}]`))
            : fail(field, 'must be an array of strings');
    const record = <T>(value: unknown, field: string, item: (v: unknown, f: string) => T): Record<string, T> =>
        Object.fromEntries(Object.entries(object(value, field)).map(([k, v]) => [k, item(v, `${field}.${k}`)]));
    const noUnknown = (o: Obj, known: string[], field: string): void => {
        for (const key of Object.keys(o)) {
            if (!known.includes(key)) {
                fail(field ? `${field}.${key}` : `"${key}"`, `is not a known key (expected: ${known.join(', ')})`);
            }
        }
    };

    const root = object(json, 'the config');
    noUnknown(root, ['clientId', 'clientSecret', 'accounts', 'labels', 'reply', 'filters'], '');
    const config: GmailCliConfig = {
        clientId: nonEmpty(root.clientId, 'clientId'),
        clientSecret: nonEmpty(root.clientSecret, 'clientSecret'),
    };
    if (root.accounts !== undefined) {
        config.accounts = strings(root.accounts, 'accounts');
    }
    if (root.labels !== undefined) {
        const l = object(root.labels, 'labels');
        noUnknown(l, ['groups', 'require', 'archiveMarkers', 'views'], 'labels');
        const labels: GmailLabelRules = {};
        if (l.groups !== undefined) {
            labels.groups = record(l.groups, 'labels.groups', strings);
        }
        if (l.require !== undefined) {
            const rules: unknown = l.require;
            if (!Array.isArray(rules)) {
                throw new UsageError(`Gmail CLI config ${file}: labels.require must be an array of objects.`);
            }
            labels.require = rules.map((r: unknown, i) => {
                const field = `labels.require[${i}]`;
                const o = object(r, field);
                noUnknown(o, ['when', 'group'], field);
                return { when: string(o.when, `${field}.when`), group: string(o.group, `${field}.group`) };
            });
        }
        if (l.archiveMarkers !== undefined) {
            labels.archiveMarkers = strings(l.archiveMarkers, 'labels.archiveMarkers');
        }
        if (l.views !== undefined) {
            labels.views = record(l.views, 'labels.views', string);
        }
        try {
            assertLabelRules(labels);
        } catch (error) {
            const reason = error instanceof Error ? error.message : 'invalid';
            throw new UsageError(`Gmail CLI config ${file}: ${reason}`);
        }
        config.labels = labels;
    }
    if (root.reply !== undefined) {
        const r = object(root.reply, 'reply');
        noUnknown(r, ['locale', 'timeZone'], 'reply');
        const reply: QuoteAttributionOptions = {};
        if (r.locale !== undefined) {
            reply.locale = string(r.locale, 'reply.locale');
        }
        if (r.timeZone !== undefined) {
            reply.timeZone = string(r.timeZone, 'reply.timeZone');
        }
        config.reply = reply;
    }
    if (root.filters !== undefined) {
        config.filters = typeof root.filters === 'boolean' ? root.filters : fail('filters', 'must be a boolean');
    }
    return config;
}
