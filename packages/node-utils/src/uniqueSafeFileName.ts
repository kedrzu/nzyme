import { safeFileName } from './safeFileName.js';

/** A file of a batch saved into one directory, by its name from the remote service. */
export interface UniqueSafeFileNameFile {
    /** The name from the remote service. */
    name: string;
    /** Names the file when `name` is left empty, as in {@link safeFileName}. */
    fallback: string;
}

/** Params of {@link uniqueSafeFileName}. */
export interface UniqueSafeFileNameParams extends UniqueSafeFileNameFile {
    /** The other files of the batch, saved into the same directory. */
    others: readonly UniqueSafeFileNameFile[];
    /** Inserted as `-<suffix>` before the extension when the name clashes; unique within the batch. */
    suffix: string;
}

/**
 * The {@link safeFileName} of a file saved with others into one directory, unique among them: when
 * another file of the batch gets the same name, `-<suffix>` goes before the extension, so neither
 * overwrites the other, while saving the same file twice gives the same name.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function uniqueSafeFileName(params: UniqueSafeFileNameParams): string {
    const name = safeFileName(params.name, params.fallback);
    const clash = params.others.some(other => safeFileName(other.name, other.fallback) === name);
    if (!clash) {
        return name;
    }

    const dot = name.lastIndexOf('.');
    const suffix = `-${params.suffix}`;
    return dot > 0 ? name.slice(0, dot) + suffix + name.slice(dot) : name + suffix;
}
