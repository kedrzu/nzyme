import { UsageError } from '@nzyme/cli-core';
import { immutable } from '@nzyme/utils/immutable.js';

const SIZE_UNITS = immutable({ '': 1, K: 1024, M: 1024 * 1024 });

/**
 * A size in bytes from `1500`, `200K` or `5M`; the inverse of `formatFileSize`.
 * @util
 */
export function parseFileSize(text: string): number {
    const match = /^(\d+)\s*([KM]?)B?$/i.exec(text.trim());
    const unit = match?.[2]?.toUpperCase();
    if (!match?.[1] || (unit !== '' && unit !== 'K' && unit !== 'M')) {
        throw new UsageError(`A size is bytes, or a number with K or M (200K, 5M), got '${text}'.`);
    }

    return Number(match[1]) * SIZE_UNITS[unit];
}
