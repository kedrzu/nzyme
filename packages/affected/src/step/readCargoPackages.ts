import path from 'node:path';

import { relativePosixPath } from '@nzyme/project-utils/relativePosixPath.js';
import { execa } from 'execa';

/** A package of a Cargo workspace, and the packages of the workspace it is built from. */
export interface CargoPackage {
    name: string;
    /** Root-relative, `/`-separated; `''` for a package at the root. */
    dir: string;
    /** Directories of the path dependencies, dev and build dependencies included. */
    dependencies: string[];
}

/** The part of `cargo metadata --no-deps` read here. */
interface CargoMetadata {
    packages: {
        name: string;
        manifest_path: string;
        dependencies: { path?: string | null }[];
    }[];
}

/** The packages of the Cargo workspace at `root`, as `cargo metadata` lists them. */
export async function readCargoPackages(root: string): Promise<CargoPackage[]> {
    const { stdout } = await execa('cargo', ['metadata', '--no-deps', '--offline', '--format-version', '1'], {
        cwd: root,
    });
    const metadata = JSON.parse(stdout) as CargoMetadata;

    return metadata.packages.map(({ name, manifest_path, dependencies }) => ({
        name,
        dir: relativePosixPath(root, path.dirname(manifest_path)),
        dependencies: dependencies.flatMap(({ path: dir }) => (dir ? [relativePosixPath(root, dir)] : [])),
    }));
}

/**
 * The directories of the packages that none of `names` is built from, transitively. A name that is no
 * package of the workspace throws: a renamed package must not silently leave a step without its inputs.
 * @__NO_SIDE_EFFECTS__
 */
export function findUnrelatedCargoDirs(packages: readonly CargoPackage[], names: readonly string[]): string[] {
    const byDir = new Map(packages.map(each => [each.dir, each]));
    const related = new Set<string>();
    const queue = names.map(name => {
        const found = packages.find(each => each.name === name);
        if (!found) {
            throw new Error(`No package \`${name}\` in the Cargo workspace.`);
        }
        return found.dir;
    });

    for (let dir = queue.shift(); dir !== undefined; dir = queue.shift()) {
        if (!related.has(dir)) {
            related.add(dir);
            queue.push(...(byDir.get(dir)?.dependencies ?? []));
        }
    }
    // The root is the owner of every file outside the packages, so a package there is never unrelated.
    return packages.map(each => each.dir).filter(dir => dir !== '' && !related.has(dir));
}
