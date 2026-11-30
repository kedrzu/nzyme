import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { killPortListeners } from './killPortListeners.js';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) {
        await cleanup();
    }
});

test('never signals a listener outside the checkout root, and frees one inside it', async () => {
    const checkout = await makeTempDir();
    const otherCheckout = await makeTempDir();
    const { pid, port } = await startListener(checkout);

    const [foreignRun] = await killPortListeners({ ports: [port], root: otherCheckout });

    expect(foreignRun?.processes).toEqual([]);
    expect(foreignRun?.foreign.map(p => p.pid)).toEqual([pid]);
    expect(foreignRun?.killed).toBe(false);
    expect(isAlive(pid)).toBe(true);

    const [ownRun] = await killPortListeners({ ports: [port], root: checkout });

    expect(ownRun?.processes.map(p => p.pid)).toEqual([pid]);
    expect(ownRun?.foreign).toEqual([]);
    expect(ownRun?.killed).toBe(true);
    await waitUntilDead(pid);
});

async function makeTempDir(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'kill-port-'));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    return dir;
}

async function startListener(cwd: string): Promise<{ pid: number; port: number }> {
    const child = Bun.spawn(['bun', '-e', "console.log(Bun.serve({ port: 0, fetch: () => new Response('') }).port)"], {
        cwd,
        stdout: 'pipe',
        stderr: 'inherit',
    });
    cleanups.push(async () => {
        child.kill('SIGKILL');
        await child.exited;
    });

    const reader = child.stdout.getReader();
    const { value } = await reader.read();
    reader.releaseLock();
    const port = Number(new TextDecoder().decode(value).trim());
    expect(Number.isInteger(port)).toBe(true);
    return { pid: child.pid, port };
}

function isAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

async function waitUntilDead(pid: number): Promise<void> {
    const deadline = Date.now() + 5000;
    while (isAlive(pid) && Date.now() < deadline) {
        await Bun.sleep(50);
    }
    expect(isAlive(pid)).toBe(false);
}
