import type { IfAny } from '@nzyme/types/TypeGuards.js';

/**
 * A single scalar a log entry or error data field carries. `bigint` is allowed on purpose: ids are
 * Snowflake `bigint`s, and a transport that sees them as scalars can substitute them.
 */
export type LogScalar = string | number | boolean | bigint | null | undefined;

/**
 * A string with scalars stitched into it — a storage key such as `FILE#<id>` — kept as the template's
 * literal parts and the values between them, so a transport that substitutes scalar values can
 * substitute them inside the string as well. A sink that does not know the shape serialises
 * `toJSON()`, which the implementation renders without the raw values.
 */
export interface LogTemplate {
    /** The literal parts, one more than `values`, as a tagged template receives them. */
    readonly strings: readonly string[];
    /** The values between the literal parts. */
    readonly values: readonly LogScalar[];
    /** What a sink that does not know the shape writes. */
    toJSON(): string;
}

/**
 * A value of a log payload or of `ApplicationError` data: a scalar, a flat list of scalars or a
 * `LogTemplate`.
 *
 * Other objects are excluded on purpose. A transport can only redact or substitute values it can see,
 * which holds for flat scalars alone; a whole object would also log every field its type carries today
 * and every field anyone adds tomorrow.
 */
export type LogValue = LogScalar | LogTemplate | readonly LogScalar[];

/**
 * `LogValue`, or `never` when `T` is `any` — `any` is assignable to every other type, so without this a
 * value typed `any` would slip through a check against `LogValue`.
 */
export type LogValueOf<T> = IfAny<T, never, LogValue>;
