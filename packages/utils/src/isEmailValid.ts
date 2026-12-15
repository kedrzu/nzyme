const EMAIL_REGEX =
    /^(([^<>()[\].,;:\s@"]+(\.[^<>()[\].,;:\s@"]+)*)|(".+"))@(([^<>()[\].,;:\s@"]+\.)+[^<>()[\].,;:\s@"]{2,})$/i;

/**
 * Checks whether a string matches a valid email address format.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function isEmailValid(value: string): boolean {
    return EMAIL_REGEX.test(value);
}
