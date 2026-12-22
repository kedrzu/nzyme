/**
 * Throws, naming what is missing, unless every scope asked for was granted: Google's consent screen lets
 * a person leave some out.
 * @util
 */
export function assertGoogleScopes(requested: readonly string[], granted: readonly string[]) {
    const missing = requested.filter(scope => !granted.includes(scope));
    if (missing.length > 0) {
        throw new Error(
            `Not every permission was granted (missing: ${missing.join(', ')}). ` +
                'Sign in again and tick every checkbox on the consent screen.',
        );
    }
}
