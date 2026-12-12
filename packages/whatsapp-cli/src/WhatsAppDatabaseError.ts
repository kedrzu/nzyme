/**
 * Why the app's database cannot be read: `missing` — the desktop app is not installed or never logged in on this Mac;
 * `unreadable` — it exists, but macOS or SQLite refuse it (no Full Disk Access, an unexpected schema);
 * `unsupportedRuntime` — the runtime has no `node:sqlite` (Node older than 22.13).
 */
export type WhatsAppDatabaseErrorCode = 'missing' | 'unreadable' | 'unsupportedRuntime';

/** The WhatsApp desktop app's database cannot be read. The message says what the user can do about it. */
export class WhatsAppDatabaseError extends Error {
    public readonly code: WhatsAppDatabaseErrorCode;

    /** Creates the error with a message for the user and the code a caller branches on. */
    constructor(code: WhatsAppDatabaseErrorCode, message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'WhatsAppDatabaseError';
        this.code = code;
    }
}
