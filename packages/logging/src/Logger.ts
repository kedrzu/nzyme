import { callerName } from '@nzyme/ioc/helpers/callerName.js';
import { defineService } from '@nzyme/ioc/Service.js';

import { LoggerTransport } from './LoggerTransport.js';
import type { LogValueOf } from './LogValue.js';

/**
 * A logger instance.
 */
export interface Logger {
    /**
     * The name of the logger.
     */
    name: string | undefined;
    /**
     * Log an error.
     */
    error: LoggerLogFunction;
    /**
     * Log a warning.
     */
    warn: LoggerLogFunction;
    /**
     * Log an info message.
     */
    info: LoggerLogFunction;
    /**
     * Log a debug message.
     */
    debug: LoggerLogFunction;
    /**
     * Log a trace message.
     */
    trace: LoggerLogFunction;
}

/**
 * A logger function that sets a context value.
 */
export interface LoggerContextFunction {
    (name: string, ctx: object | null | undefined): void;
}

/**
 * A logger function.
 */
export interface LoggerLogFunction {
    <T extends LoggerPayload<T>>(msg: string, obj?: T): void;
}

/**
 * The structured payload a transport receives with a log entry.
 *
 * Callers are held to `LoggerPayload`: every field but `error` is a `LogValue`. This type stays wide
 * because TypeScript cannot declare an `unknown` key next to a narrower index signature, and a
 * transport still meets plain JavaScript callers at runtime.
 */
export interface LoggerObject {
    /**
     * The caught error, unmodified, so transports and error trackers get its class, stack and `cause`.
     */
    error?: unknown;
    /**
     * Additional properties.
     */
    [key: string]: unknown;
}

/**
 * The shape a log payload of type `T` must have: `error` holds any thrown value, every other field a
 * `LogValue`. Used as a self-referencing constraint (`T extends LoggerPayload<T>`), which is how a
 * single `unknown` key can sit beside fields narrowed to scalars.
 */
export type LoggerPayload<T> = {
    [K in keyof T]: K extends 'error' ? unknown : LogValueOf<T[K]>;
};

/**
 * A logger interface.
 */
export const Logger = defineService({
    name: 'Logger',
    resolution: 'transient',
    deps: {
        name: callerName(),
        transport: LoggerTransport,
    },
    setup: ({ name, transport }) => {
        const logger: Logger = {
            name,
            error: (msg, obj) => transport(name, 'error', msg, obj),
            warn: (msg, obj) => transport(name, 'warn', msg, obj),
            info: (msg, obj) => transport(name, 'info', msg, obj),
            debug: (msg, obj) => transport(name, 'debug', msg, obj),
            trace: (msg, obj) => transport(name, 'trace', msg, obj),
        };

        return logger;
    },
});
