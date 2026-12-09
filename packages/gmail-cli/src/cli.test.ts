import fs from 'node:fs/promises';
import * as os from 'node:os';
import path from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import packageJson from '../package.json' with { type: 'json' };

const CLI = path.join(import.meta.dir, 'cli.ts');
const BIN = path.join(import.meta.dir, '..', 'bin', 'gmail.js');
const SENTINEL = 'client-secret-sentinel-0f9e';
const tmpDirs: string[] = [];

afterEach(async () => {
    await Promise.all(tmpDirs.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true })));
});

test('--help lists the root commands with no config and with a malformed one', async () => {
    const empty = await tempDir();
    const malformed = await tempDir();
    await fs.writeFile(path.join(malformed, '.gmail-cli.json'), `{ "clientSecret": "${SENTINEL}" `);

    for (const dir of [empty, malformed]) {
        const result = await runCli(dir, dir, ['--help']);

        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain('gmail search');
        expect(result.stdout).toContain('gmail auth');
    }
});

test('--version prints the package version', async () => {
    const dir = await tempDir();

    const result = await runCli(dir, dir, ['--version']);

    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).toBe(packageJson.version);
});

test('an ancestor .gmail-cli.json and one named by GMAIL_CLI_CONFIG both give search its views', async () => {
    const root = await tempDir();
    const nested = path.join(root, 'a', 'b');
    await fs.mkdir(nested, { recursive: true });
    await fs.writeFile(path.join(root, '.gmail-cli.json'), config({ inbox: 'in:inbox' }));
    const elsewhere = await tempDir();
    const named = path.join(elsewhere, 'custom.json');
    await fs.writeFile(named, config({ waiting: 'label:Waiting' }));

    const ancestor = await runCli(root, nested, ['search', '--help']);
    const override = await runCli(root, nested, ['search', '--help'], { GMAIL_CLI_CONFIG: named });

    expect(ancestor.stdout).toContain('inbox');
    expect(override.stdout).toContain('waiting');
    expect(override.stdout).not.toContain('inbox');
});

test('a command with no config or a malformed one fails naming the file or the search, never the secret', async () => {
    const empty = await tempDir();
    const malformed = await tempDir();
    const file = path.join(malformed, '.gmail-cli.json');
    await fs.writeFile(file, `{ "clientId": 5, "clientSecret": "${SENTINEL}" }`);

    const missing = await runCli(empty, empty, ['accounts']);
    const bad = await runCli(malformed, malformed, ['accounts']);

    expect(missing.exitCode).not.toBe(0);
    expect(missing.stdout + missing.stderr).toContain('.gmail-cli.json');
    expect(missing.stdout + missing.stderr).toContain(empty);
    expect(bad.exitCode).not.toBe(0);
    expect(bad.stdout + bad.stderr).toContain(file);
    for (const result of [missing, bad]) {
        expect(result.stdout + result.stderr).not.toContain(SENTINEL);
    }
});

test('the published bin runs the built entry', async () => {
    const dir = await tempDir();

    const help = await runCli(dir, dir, ['--help'], {}, [BIN]);
    const version = await runCli(dir, dir, ['--version'], {}, [BIN]);

    expect(help.exitCode).toBe(0);
    expect(help.stdout).toContain('gmail search');
    expect(version.stdout.trim()).toBe(packageJson.version);
});

function config(views: Record<string, string>) {
    return JSON.stringify({ clientId: 'id.apps.googleusercontent.com', clientSecret: SENTINEL, labels: { views } });
}

async function tempDir() {
    const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'gmail-cli-spawn-')));
    tmpDirs.push(dir);
    return dir;
}

/** Runs `entry` (the source entry by default) as a real process with `home` as HOME and no inherited `GMAIL_CLI_CONFIG`. */
async function runCli(
    home: string,
    cwd: string,
    args: string[],
    env: Record<string, string> = {},
    entry = ['--conditions=source', CLI],
) {
    const inherited = { ...process.env };
    delete inherited.GMAIL_CLI_CONFIG;
    const child = Bun.spawn([process.execPath, ...entry, ...args], {
        cwd,
        env: { ...inherited, HOME: home, ...env },
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
    });
    const [stdout, stderr, exitCode] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
    ]);
    return { stdout, stderr, exitCode };
}
