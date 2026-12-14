import type { DeleteObjectsCommandOutput } from '@aws-sdk/client-s3';

/**
 * Throws when a `DeleteObjects` response reports keys it could not delete. `DeleteObjects` answers 200
 * even when some keys failed, so a caller that does not check `Errors` silently leaves them behind.
 * @util
 */
export function throwIfS3DeleteErrors(bucket: string, errors: DeleteObjectsCommandOutput['Errors']) {
    if (!errors || errors.length === 0) {
        return;
    }

    const summary = errors
        .map(err => `${err.Key}${err.VersionId ? `@${err.VersionId}` : ''}: ${err.Code} ${err.Message}`)
        .join('; ');

    throw new Error(`Failed to delete ${errors.length} object(s) from bucket ${bucket}: ${summary}`);
}
