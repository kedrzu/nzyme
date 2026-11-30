import { realpath } from 'node:fs/promises';
import { sep } from 'node:path';

import { execa } from 'execa';

import { isErrorCode } from '@nzyme/utils/isErrorCode.js';
import { waitFor } from '@nzyme/utils/waitFor.js';
import { withTimeout } from '@nzyme/utils/withTimeout.js';

import { lsofListenArgs } from './lsofListenArgs.js';

/** A process found listening on a port. */
export interface PortProcess {
    /** Process id of the listener. */
    pid: number;
    /** Best-effort process name (`ps -o comm=`); `undefined` if it could not be resolved. */
    name: string | undefined;
}

/** Outcome of inspecting (and optionally freeing) a single port. */
export interface PortKillResult {
    /** The inspected port. */
    port: number;
    /** Listeners of this checkout found on the port (after excluding this process and its parent shell). Only these are signalled. */
    processes: PortProcess[];
    /** Listeners that do not belong to this checkout (e.g. Docker Desktop). Reported, never signalled. */
    foreign: PortProcess[];
    /** Whether the checkout's listeners were signalled to terminate (always `false` in dry-run). */
    killed: boolean;
    /** Listener PIDs that could not be signalled because the current user lacks permission (EPERM). */
    permissionDenied: number[];
}

/** Options for {@link killPortListeners}. */
export interface KillPortListenersOptions {
    /** Ports to free. */
    ports: number[];
    /** The checkout directory: only listeners whose working directory (or an ancestor's) is inside it are signalled. */
    root: string;
    /** When `true`, only report what would be killed without sending any signal. */
    dryRun?: boolean;
}

/** How long to wait for a `SIGTERM`ed process to release a port before escalating to `SIGKILL`. */
const SIGKILL_GRACE_MS = 2000;

/** Outcome of signalling a PID. */
type SignalResult =
    /** The current user is not allowed to signal it, e.g. owned by another user (`EPERM`). */
    | 'denied'
    /** No such process — it had already exited (`ESRCH`). */
    | 'gone'
    /** The signal was delivered. */
    | 'sent';

/**
 * Find every process of this checkout listening on the given ports and terminate it.
 *
 * A listener belongs to the checkout when the real path of its working directory, or of any ancestor
 * process's, lies inside `root`. Everything else is reported as `foreign` and never signalled: on macOS
 * `com.docker.backend` holds every published container port, and signalling it takes Docker Desktop
 * down. A working directory that cannot be read proves nothing, so the walk continues up the chain; if
 * nothing proves ownership the listener is foreign.
 *
 * Sends `SIGTERM` first and only escalates to `SIGKILL` if the port is still held after a short grace
 * period, so dev servers get a chance to shut down cleanly. The current process and its parent shell
 * are never signalled. Safe to call for ports that are free (they are reported with no processes), and
 * idempotent — a second call is a no-op once the ports are released.
 */
export function killPortListeners(options: KillPortListenersOptions): Promise<PortKillResult[]> {
    // Ports are independent — free them concurrently so a slow SIGTERM grace on one port doesn't
    // serialize behind the others (worst case drops from ~grace × ports to ~grace overall).
    const dryRun = options.dryRun ?? false;
    return Promise.all(options.ports.map(port => killListenersOnPort(port, options.root, dryRun)));
}

async function killListenersOnPort(port: number, root: string, dryRun: boolean): Promise<PortKillResult> {
    const rootPath = await realpath(root);
    const { own, foreign } = await findListenersByOwnership(port, rootPath);
    const processes = await Promise.all(own.map(describeProcess));

    if (processes.length === 0 || dryRun) {
        return {
            port,
            processes,
            foreign: await Promise.all(foreign.map(describeProcess)),
            killed: false,
            permissionDenied: [],
        };
    }

    const permissionDenied = new Set<number>();
    for (const { pid } of processes) {
        if (signal(pid, 'SIGTERM') === 'denied') {
            permissionDenied.add(pid);
        }
    }

    if (!(await waitForPortFree(port, SIGKILL_GRACE_MS))) {
        // Only escalate the PIDs we originally targeted: a different process may have grabbed the
        // just-freed port during the grace window, and SIGKILLing it would be both surprising and
        // absent from the reported result.
        const original = new Set(processes.map(p => p.pid));
        for (const pid of await findListeners(port)) {
            // `original` only holds PIDs proven to belong to the checkout, never foreign ones.
            if (original.has(pid) && signal(pid, 'SIGKILL') === 'denied') {
                permissionDenied.add(pid);
            }
        }
    }

    return {
        port,
        processes,
        foreign: await Promise.all(foreign.map(describeProcess)),
        killed: true,
        permissionDenied: [...permissionDenied],
    };
}

async function findListenersByOwnership(port: number, rootPath: string): Promise<{ own: number[]; foreign: number[] }> {
    const own: number[] = [];
    const foreign: number[] = [];
    for (const pid of await findListeners(port)) {
        ((await belongsToRoot(pid, rootPath)) ? own : foreign).push(pid);
    }
    return { own, foreign };
}

/** Whether the process or any of its ancestors (up to PID 1) has its working directory inside `rootPath`. */
async function belongsToRoot(pid: number, rootPath: string): Promise<boolean> {
    let current: number | undefined = pid;
    // The depth bound only guards against a ppid cycle from a racing, reused PID.
    for (let depth = 0; current != null && current > 1 && depth < 64; depth++) {
        const cwd = await readCwd(current);
        if (cwd != null && isInside(cwd, rootPath)) {
            return true;
        }
        current = await readParentPid(current);
    }
    return false;
}

function isInside(path: string, rootPath: string): boolean {
    return path === rootPath || path.startsWith(rootPath.endsWith(sep) ? rootPath : rootPath + sep);
}

/** Real working directory of a process; `undefined` when it cannot be read (gone, or not ours). */
async function readCwd(pid: number): Promise<string | undefined> {
    const { stdout } = await execa('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], { reject: false });
    const line = stdout.split('\n').find(entry => entry.startsWith('n'));
    if (line == null) {
        return undefined;
    }
    try {
        return await realpath(line.slice(1));
    } catch {
        return undefined;
    }
}

async function readParentPid(pid: number): Promise<number | undefined> {
    const { stdout } = await execa('ps', ['-o', 'ppid=', '-p', String(pid)], { reject: false });
    const ppid = Number(stdout.trim());
    return Number.isInteger(ppid) && ppid > 0 ? ppid : undefined;
}

async function describeProcess(pid: number): Promise<PortProcess> {
    return { pid, name: await resolveProcessName(pid) };
}

/** Return the PIDs listening on a TCP port, excluding this process and its parent shell. */
async function findListeners(port: number): Promise<number[]> {
    // lsof exits 1 with no output when nothing is listening, hence reject:false.
    const { stdout } = await execa('lsof', lsofListenArgs(port), { reject: false });

    const own = new Set([process.pid, process.ppid]);
    return [...new Set(stdout.split('\n'))]
        .map(line => Number(line.trim()))
        .filter(pid => Number.isInteger(pid) && pid > 0 && !own.has(pid));
}

/** Best-effort process name for display; `undefined` if the process is gone or `ps` fails. */
async function resolveProcessName(pid: number): Promise<string | undefined> {
    const { stdout, exitCode } = await execa('ps', ['-p', String(pid), '-o', 'comm='], { reject: false });
    const name = stdout.trim();
    return exitCode === 0 && name ? name : undefined;
}

/**
 * Send a signal to a PID, tolerating the two non-fatal cases so one process never aborts the batch:
 * the process already exited (`ESRCH`) or we lack permission to signal it (`EPERM`).
 */
function signal(pid: number, sig: NodeJS.Signals): SignalResult {
    try {
        process.kill(pid, sig);
        return 'sent';
    } catch (err) {
        if (isErrorCode(err, 'ESRCH')) {
            return 'gone';
        }
        if (isErrorCode(err, 'EPERM')) {
            return 'denied';
        }
        throw err;
    }
}

/** Poll until the port has no listeners or the timeout elapses; returns whether it became free. */
function waitForPortFree(port: number, timeoutMs: number): Promise<boolean> {
    return withTimeout({
        timeoutMs,
        operation: async abortSignal => {
            while (!abortSignal.aborted) {
                if ((await findListeners(port)).length === 0) {
                    return true;
                }
                await waitFor(100);
            }

            // Unreachable in practice: the deadline settles the call before the loop observes the abort.
            return false;
        },
        // One last look — the port may have been freed during the final poll interval.
        onTimeout: async () => (await findListeners(port)).length === 0,
    });
}
