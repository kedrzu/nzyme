/**
 * Lower case without diacritics, `ł` included (it has no decomposition), so `Łódź` matches `lodz`: how chat names are
 * compared.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function foldText(text: string): string {
    return text.toLowerCase().replaceAll('ł', 'l').normalize('NFKD').replaceAll(/\p{M}/gu, '');
}
