/**
 * The HTTP status a failed API call attached to its error (a Gaxios or Octokit error), undefined for
 * any other error.
 * @util
 * @__NO_SIDE_EFFECTS__
 *
 * @example
 * ```typescript
 * if (errorStatus(error) === 404) {
 *     return null;
 * }
 * ```
 */
export function errorStatus(error: unknown): number | undefined {
    return error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
}
