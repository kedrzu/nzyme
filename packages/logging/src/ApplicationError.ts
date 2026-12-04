import type { Logger } from './Logger.js';
import type { LogValue, LogValueOf } from './LogValue.js';

/**
 * Data attached to an ApplicationError, as `error.data` holds it. Construction is held to
 * `ApplicationErrorPayload`: every field but `cause` and `logger` is a `LogValue`.
 */
export interface ApplicationErrorData extends ErrorOptions {
    /**
     * A logger instance.
     */
    logger?: Logger;

    [key: string]: unknown;
}

/**
 * The shape error data of type `T` must have: `cause` holds any thrown value, `logger` a `Logger`,
 * every other field a `LogValue`. Used as a self-referencing constraint
 * (`T extends ApplicationErrorPayload<T>`).
 */
export type ApplicationErrorPayload<T> = {
    [K in keyof T]: K extends 'cause' ? unknown : K extends 'logger' ? Logger | undefined : LogValueOf<T[K]>;
};

/**
 * An error type for application-level failures that carries structured data.
 *
 * `TData` is inferred from the data passed to `new ApplicationError(…)`. A subclass whose data carries
 * `cause` or `logger` names its data interface (`extends ApplicationError<MyErrorData>`); the default
 * admits only `LogValue` fields.
 */
export class ApplicationError<TData extends ApplicationErrorPayload<TData> = Record<string, LogValue>> extends Error {
    public readonly data: ApplicationErrorData;

    /** Creates a new ApplicationError with the given message and structured data. */
    constructor(message: string, data: TData) {
        super(message, data);

        this.data = data;
        this.name = 'ApplicationError';
    }
}
