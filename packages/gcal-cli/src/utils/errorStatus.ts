/**
 * The HTTP status of a failed Google API call (a `GaxiosError`), undefined for any other error.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function errorStatus(error: unknown): number | undefined {
    return error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
}
