import { createHash } from 'node:crypto';
import { stat } from 'node:fs/promises';
import path from 'node:path';

import { findOwningPackageDir } from '@nzyme/project-utils/findOwningPackageDir.js';
import { execa } from 'execa';

import { readAffectedConfig } from '../base/AffectedConfig.js';
import type { AffectedStepConfig } from '../base/AffectedConfig.js';
import { hashRepositoryFiles } from './hashRepositoryFiles.js';
import { findUnrelatedCargoDirs, readCargoPackages } from './readCargoPackages.js';
import { StepStore } from './StepStore.js';

/** Options of {@link openStep}. */
export interface OpenStepOptions {
    /** The top of the repository. */
    root: string;
    /** A step of `nzyme.affected.steps`. */
    step: string;
    /** The command the step runs: another command is another step. */
    command: readonly string[];
    /** Where it runs, root-relative; `''` for the root. */
    cwd?: string;
}

/** What a step depends on, as it was at one moment. */
export interface StepState {
    fingerprint: string;
    /** Root-relative path → mode and hash. */
    files: Record<string, string>;
}

/** Whether a step can be skipped. */
export type StepDecision =
    | { skip: true; passedAt: string }
    /** `changed`: the inputs that differ from the latest pass; absent when no pass is known. */
    | { skip: false; reason: 'inputs'; changed?: string[] }
    /** It passed on these inputs, but this worktree does not hold what it makes of them. */
    | { skip: false; reason: 'outputs' };

/** Why a pass was not recorded: an input changed while it ran, or an output is missing. */
export type StepRefusal = 'edited' | 'no-outputs';

/** One step of a verification (see {@link openStep}). */
export interface Step {
    /** Reads everything the step depends on. */
    readState(): Promise<StepState>;
    decide(state: StepState): Promise<StepDecision>;
    /** Records that the step passed on `state`, read before it ran; returns why it did not. */
    recordPass(state: StepState): Promise<StepRefusal | undefined>;
    /** Forgets a pass on `state`; returns whether there was one, which a failure contradicts. */
    recordFailure(state: StepState): Promise<boolean>;
}

/**
 * Opens a step of `nzyme.affected.steps`: a command that is skipped while nothing it depends on has
 * changed since it passed, in whichever worktree of the clone that was.
 *
 * It depends on every file of the repository the configuration does not take out, so an input nobody
 * thought of reruns the step instead of skipping it. See the ADR
 * `docs/decisions/steps-skipped-on-inputs-they-passed-on.md`.
 */
export async function openStep(options: OpenStepOptions): Promise<Step> {
    const { root, command, cwd = '' } = options;
    const { steps } = await readAffectedConfig(root);
    const config = findStep(steps, options.step);
    const store = await StepStore.open(root, options.step);

    return { readState, decide, recordPass, recordFailure };

    async function readState(): Promise<StepState> {
        const [files, probes] = await Promise.all([readInputs(root, config), runProbes(root, config.probes)]);
        const sorted = [...files].toSorted(([a], [b]) => (a < b ? -1 : 1));
        const fingerprint = createHash('sha256')
            .update(JSON.stringify([process.platform, process.arch, cwd, command, config, probes, sorted]))
            .digest('hex');
        return { fingerprint, files: Object.fromEntries(sorted) };
    }

    async function decide(state: StepState): Promise<StepDecision> {
        const pass = await store.findPass(state.fingerprint);
        if (!pass) {
            const latest = await store.readInputs();
            return { skip: false, reason: 'inputs', changed: latest && diffFiles(latest.files, state.files) };
        }
        if (config.outputs.length > 0) {
            const [kept, current] = [await store.readOutputs(), await readOutputs(root, config.outputs)];
            if (!current || kept?.fingerprint !== state.fingerprint || diffFiles(kept.files, current).length > 0) {
                return { skip: false, reason: 'outputs' };
            }
        }
        return { skip: true, passedAt: pass.passedAt };
    }

    async function recordPass(state: StepState): Promise<StepRefusal | undefined> {
        if ((await readState()).fingerprint !== state.fingerprint) {
            return 'edited';
        }
        const { fingerprint, files } = state;
        if (config.outputs.length > 0) {
            const outputs = await readOutputs(root, config.outputs);
            if (!outputs) {
                return 'no-outputs';
            }
            await store.writeOutputs({ fingerprint, files: outputs });
        }
        await store.writePass({ fingerprint, passedAt: new Date().toISOString() }, { fingerprint, files });
        return undefined;
    }

    async function recordFailure(state: StepState): Promise<boolean> {
        const pass = await store.findPass(state.fingerprint);
        await store.removePass(state.fingerprint);
        return pass !== undefined;
    }
}

function findStep(steps: Record<string, AffectedStepConfig>, name: string): AffectedStepConfig {
    const step = Object.hasOwn(steps, name) ? steps[name] : undefined;
    if (!step) {
        throw new Error(`No step \`${name}\` in \`nzyme.affected.steps\` of package.json.`);
    }
    return step;
}

/** The files the step depends on; its own outputs never count. */
async function readInputs(root: string, config: AffectedStepConfig): Promise<Map<string, string>> {
    const isIgnored = createRootMatcher([...config.ignore, ...config.outputs]);
    let isUnrelated = (_file: string) => false;

    if (config.cargoPackages) {
        const packages = await readCargoPackages(root);
        const dirs = packages.map(each => each.dir);
        const unrelated = new Set(findUnrelatedCargoDirs(packages, config.cargoPackages));
        // Every manifest counts: the features one package asks for are built into the libraries all share.
        isUnrelated = file =>
            unrelated.has(findOwningPackageDir(file, dirs)) && path.posix.basename(file) !== 'Cargo.toml';
    }
    return await hashRepositoryFiles(root, file => !isIgnored(file) && !isUnrelated(file));
}

/** What the probes print. One that fails throws: without its answer the step's state is not known. */
async function runProbes(root: string, probes: readonly string[]): Promise<string[]> {
    return await Promise.all(
        probes.map(async probe => (await execa('sh', ['-c', probe], { cwd: root, all: true })).all),
    );
}

/** The files matching the output globs, or `undefined` when one of the globs matches none. */
async function readOutputs(root: string, globs: readonly string[]): Promise<Record<string, string> | undefined> {
    const files: Record<string, string> = {};
    for (const pattern of globs) {
        let isFound = false;
        for await (const file of new Bun.Glob(pattern).scan({ cwd: root, dot: true })) {
            const { size, mtimeMs } = await stat(path.join(root, file));
            files[file] = `${size} ${mtimeMs}`;
            isFound = true;
        }
        if (!isFound) {
            return undefined;
        }
    }
    return files;
}

function createRootMatcher(patterns: readonly string[]): (file: string) => boolean {
    const globs = patterns.map(pattern => new Bun.Glob(pattern));
    return file => globs.some(glob => glob.match(file));
}

/** The paths that are in one of the two only, or differ, sorted. */
function diffFiles(before: Record<string, string>, after: Record<string, string>): string[] {
    const paths = new Set([...Object.keys(before), ...Object.keys(after)]);
    return [...paths].filter(file => before[file] !== after[file]).toSorted();
}
