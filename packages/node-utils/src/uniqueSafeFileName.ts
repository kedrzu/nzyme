import { insertFileNameSuffix } from './insertFileNameSuffix.js';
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
 * overwrites the other, while saving the same file twice gives the same name. Names differing only in
 * letter case clash too: a case-insensitive disk (macOS's default) holds them as one file.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function uniqueSafeFileName(params: UniqueSafeFileNameParams): string {
    const name = safeFileName(params.name, params.fallback);
    const folded = name.toLowerCase();
    const clash = params.others.some(other => safeFileName(other.name, other.fallback).toLowerCase() === folded);
    return clash ? insertFileNameSuffix(name, params.suffix) : name;
}
