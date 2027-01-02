import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { GitRepository } from '@nzyme/project-utils/git/GitRepository.js';
import { isErrorCode } from '@nzyme/utils/isErrorCode.js';

/** Version of the stored format, in the directory's name: a record of another version is never read. */
const STORE_VERSION = 1;

/** Passes kept per step; recording one more evicts the least recently matched. */
const MAX_PASSES_PER_STEP = 50;

/** A pass of a step. */
export interface StepPass {
    /** The fingerprint of everything the step depends on (`openStep`). */
    fingerprint: string;
    /** ISO timestamp. */
    passedAt: string;
}

/** The inputs of a step's latest pass, kept to tell what has changed since. */
export interface StepInputs {
    fingerprint: string;
    /** Root-relative path → mode and hash. */
    files: Record<string, string>;
}

/** What a step left in one worktree when it last passed there. */
export interface StepOutputs {
    fingerprint: string;
    /** Root-relative path → size and time of the last change. */
    files: Record<string, string>;
}

/**
 * The passes of one step. They are shared by every worktree of a clone
 * (`<git-common-dir>/nzyme-affected/steps-v<N>/<step>/`), since a fingerprint depends on contents only;
 * outputs are of the worktree that holds them (`<git-dir>/nzyme-affected/steps-v<N>/<step>/`). Writes are
 * atomic, and a file that does not parse is no record.
 */
export class StepStore {
    private constructor(
        private readonly sharedDir: string,
        private readonly ownDir: string,
    ) {}

    static async open(root: string, step: string): Promise<StepStore> {
        const repository = new GitRepository(root);
        const [commonDir, gitDir] = await Promise.all([
            repository.git(['rev-parse', '--path-format=absolute', '--git-common-dir']),
            repository.git(['rev-parse', '--absolute-git-dir']),
        ]);
        const dir = path.join('nzyme-affected', `steps-v${STORE_VERSION}`, step);
        // In the main checkout both are the same directory: the names of the files keep them apart.
        return new StepStore(path.join(commonDir, dir), path.join(gitDir, dir));
    }

    /** The pass with this fingerprint, marked as just matched, which keeps it from eviction. */
    async findPass(fingerprint: string): Promise<StepPass | undefined> {
        const file = this.passFile(fingerprint);
        const pass = await readJson<StepPass>(file);
        if (pass?.fingerprint !== fingerprint) {
            return undefined;
        }
        const now = new Date();
        await ignoreMissing(utimes(file, now, now));
        return pass;
    }

    async writePass(pass: StepPass, inputs: StepInputs): Promise<void> {
        await writeJson(this.passFile(pass.fingerprint), pass);
        await writeJson(path.join(this.sharedDir, 'inputs.json'), inputs);
        await this.evict();
    }

    async removePass(fingerprint: string): Promise<void> {
        await rm(this.passFile(fingerprint), { force: true });
    }

    async readInputs(): Promise<StepInputs | undefined> {
        return await readJson<StepInputs>(path.join(this.sharedDir, 'inputs.json'));
    }

    async readOutputs(): Promise<StepOutputs | undefined> {
        return await readJson<StepOutputs>(path.join(this.ownDir, 'outputs.json'));
    }

    async writeOutputs(outputs: StepOutputs): Promise<void> {
        await writeJson(path.join(this.ownDir, 'outputs.json'), outputs);
    }

    private passFile(fingerprint: string): string {
        return path.join(this.sharedDir, `pass-${fingerprint}.json`);
    }

    private async evict(): Promise<void> {
        const passes: { file: string; mtimeMs: number }[] = [];
        for (const name of await readdir(this.sharedDir)) {
            const file = path.join(this.sharedDir, name);
            const stats = name.startsWith('pass-') && name.endsWith('.json') && (await ignoreMissing(stat(file)));
            if (stats) {
                passes.push({ file, mtimeMs: stats.mtimeMs });
            }
        }
        for (const { file } of passes.toSorted((a, b) => b.mtimeMs - a.mtimeMs).slice(MAX_PASSES_PER_STEP)) {
            await rm(file, { force: true });
        }
    }
}

async function writeJson(file: string, value: unknown): Promise<void> {
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${randomUUID()}.tmp`;
    try {
        await writeFile(tmp, JSON.stringify(value));
        await rename(tmp, file);
    } catch (error) {
        await rm(tmp, { force: true });
        throw error;
    }
}

/** The value in a file this store wrote, or `undefined` when it is missing or cut short. */
async function readJson<T>(file: string): Promise<T | undefined> {
    const content = await ignoreMissing(readFile(file, 'utf8'));
    if (content === undefined) {
        return undefined;
    }
    try {
        return JSON.parse(content) as T;
    } catch {
        return undefined;
    }
}

/** Resolves to `undefined` when the file is gone: another worktree may evict it at any moment. */
async function ignoreMissing<T>(promise: Promise<T>): Promise<T | undefined> {
    try {
        return await promise;
    } catch (error) {
        if (isErrorCode(error, 'ENOENT')) {
            return undefined;
        }
        throw error;
    }
}
