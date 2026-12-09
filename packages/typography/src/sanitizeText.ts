import { fixOrphans } from './fixOrphans.js';

const multiWhiteSpaceRegex = /[\s\uFEFF\u00A0]+/gmu;
// Lookarounds rather than captured neighbours, so a chain like `a-b-c` replaces every separator.
const hyphensInWordRegex = /(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/gmu;
const underscoreBetweenWordsRegex = /(?<=\S)_(?=\S)/gmu;

const tokenRegex = /\S+/gu;
// Brackets, quotes and sentence punctuation around a token are not part of an address or code.
const tokenEdgePunctuationRegex = /^[("'‘“[]+|[)"'’”\].,;:!?]+$/gu;
const urlRegex = /^(?:[a-z][a-z\d+.-]*:\/\/\S+|(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}(?:[/?#]\S*)?)$/iu;
const emailRegex = /^[^\s@]+@(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}$/iu;
const codeRegex = /^\p{N}+(?:[-_]\p{N}+)+$/u;

/**
 * Sanitizes text for display: collapses whitespace, makes in-word hyphens non-breaking, keeps short
 * words with the next one and turns `_` between words into a non-breaking space. A token that is a URL
 * (with a scheme, or a domain with an optional path), an e-mail or a code of digits joined by hyphens
 * or underscores (`2345-7`) keeps its characters, wherever it stands, so it still copies correctly.
 *
 * @__NO_SIDE_EFFECTS__
 */
export function sanitizeText(text: string) {
    // collapse multiple white-spaces into single space
    text = text.replace(multiWhiteSpaceRegex, ' ');
    // replace hyphens with their non-breakable version
    // [\p{L}\p{N}] matches all unicode letters and numbers
    text = replaceInProseTokens(text, hyphensInWordRegex, '‑');

    text = fixOrphans(text);

    // Replace underscores between non-whitespace characters with a non-breakable space.
    // Done last so these explicit markers survive fixOrphans' long-word rollback.
    text = replaceInProseTokens(text, underscoreBetweenWordsRegex, '\u00a0');

    return text;
}

function replaceInProseTokens(text: string, regex: RegExp, replacement: string) {
    return text.replace(tokenRegex, token => (isVerbatimToken(token) ? token : token.replace(regex, replacement)));
}

function isVerbatimToken(token: string) {
    const core = token.replace(tokenEdgePunctuationRegex, '');
    return urlRegex.test(core) || emailRegex.test(core) || codeRegex.test(core);
}
