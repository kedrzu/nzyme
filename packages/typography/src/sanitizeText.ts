import { fixOrphans } from './fixOrphans.js';

const multiWhiteSpaceRegex = /[\s﻿ ]+/gmu;
// Lookarounds rather than captured neighbours, so a chain like `a-b-c` replaces every separator.
const hyphensInWordRegex = /(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/gmu;
const underscoreBetweenWordsRegex = /(?<=\S)_(?=\S)/gmu;

/**
 * Options of {@link sanitizeText}.
 */
export interface SanitizeTextOptions {
    /**
     * Return text without spaces untouched, because it is likely an ID (`abc_def_ghi`).
     * Turn it off for fields that are never IDs, such as an address whose only space is written
     * as an `_` non-breaking marker (`Main_2B`).
     *
     * @default true
     */
    preserveIds?: boolean;
}

/**
 * Sanitizes text
 *
 * @__NO_SIDE_EFFECTS__
 */
export function sanitizeText(text: string, options: SanitizeTextOptions = {}) {
    const { preserveIds = true } = options;

    if (preserveIds && !text.includes(' ')) {
        return text;
    }

    // collapse multiple white-spaces into single space
    text = text.replace(multiWhiteSpaceRegex, ' ');
    // replace hyphens with their non-breakable version
    // [\p{L}\p{N}] matches all unicode letters and numbers
    text = text.replace(hyphensInWordRegex, '‑');

    text = fixOrphans(text);

    // Replace underscores between non-whitespace characters with a non-breakable space.
    // Done last so these explicit markers survive fixOrphans' long-word rollback.
    text = text.replace(underscoreBetweenWordsRegex, ' ');

    return text;
}
