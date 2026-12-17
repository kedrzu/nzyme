import { translateToString } from '@nzyme/i18n/translateToString.js';
import { isEmailValid } from '@nzyme/utils/isEmailValid.js';

import type { ValidatorOptions } from '../types.js';
import type { Validator } from '../Validator.js';
import * as l from './validators.loc.js';

// Kept here as well: callers import it from this file.
export { isEmailValid };

/**
 * Creates a validator that checks the value is a valid email address.
 * Skips empty and whitespace-only values.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function email(options: ValidatorOptions<string> = {}): Validator<string | null | undefined> {
    return (value, ctx) => {
        if (!value?.trim()) {
            return undefined;
        }

        if (isEmailValid(value)) {
            return undefined;
        }

        if (options.message) {
            return options.message(value, ctx);
        }

        return translateToString(l.invalidEmail, ctx.lang ?? 'en');
    };
}
