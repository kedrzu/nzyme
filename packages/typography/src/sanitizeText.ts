import { fixOrphans } from './fixOrphans.js';

const multiWhiteSpaceRegex = /[\s\uFEFF\u00A0]+/gmu;
// Lookarounds rather than captured neighbours, so a chain like `a-b-c` replaces every separator.
const hyphensInWordRegex = /(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/gmu;
const underscoreBetweenWordsRegex = /(?<=\S)_(?=\S)/gmu;

/**
 * Sanitizes prose for display: collapses whitespace, makes in-word hyphens non-breaking, keeps short
 * words with the next one and turns `_` between words into a non-breaking space. Pass only text
 * known to be prose: an ID or a URL comes out changed.
 *
 * @__NO_SIDE_EFFECTS__
 */
export function sanitizeText(text: string) {
    // collapse multiple white-spaces into single space
    text = text.replace(multiWhiteSpaceRegex, ' ');
    // replace hyphens with their non-breakable version
    // [\p{L}\p{N}] matches all unicode letters and numbers
    text = text.replace(hyphensInWordRegex, '‑');

    text = fixOrphans(text);

    // Replace underscores between non-whitespace characters with a non-breakable space.
    // Done last so these explicit markers survive fixOrphans' long-word rollback.
    text = text.replace(underscoreBetweenWordsRegex, '\u00a0');

    return text;
}
