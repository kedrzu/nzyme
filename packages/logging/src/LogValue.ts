import type { IfAny } from '@nzyme/types/TypeGuards.js';

/**
 * A single scalar a log entry or error data field carries. `bigint` is allowed on purpose: ids are
 * Snowflake `bigint`s, and a transport that sees them as scalars can substitute them.
 */
export type LogScalar = string | number | boolean | bigint | null | undefined;

/**
 * A value of a log payload or of `ApplicationError` data: a scalar or a flat list of scalars.
 *
 * Objects are excluded on purpose. A transport can only redact or substitute values it can see, which
 * holds for flat scalars alone; a whole object would also log every field its type carries today and
 * every field anyone adds tomorrow.
 */
export type LogValue = LogScalar | readonly LogScalar[];

/**
 * `LogValue`, or `never` when `T` is `any` — `any` is assignable to every other type, so without this a
 * value typed `any` would slip through a check against `LogValue`.
 */
export type LogValueOf<T> = IfAny<T, never, LogValue>;
