import { UsageError } from '@nzyme/cli-core';
import { Command } from '@nzyme/cli-core/Command.js';
import { assertNever } from '@nzyme/utils/assertNever.js';
import { formatLocalDateTime } from '@nzyme/utils/formatLocalDateTime.js';

import { parseLocalMinute } from './utils/parseLocalMinute.js';
import type { WhatsAppDatabase } from './openWhatsAppDatabase.js';
import { openWhatsAppDatabase } from './openWhatsAppDatabase.js';
import { WhatsAppDatabaseError } from './WhatsAppDatabaseError.js';
import type { WhatsAppChat } from './WhatsAppTypes.js';

/**
 * The exit codes of every `whatsapp` command. A chat that is not found or is ambiguous has its own code, so a script
 * can tell "ask which chat" from "the command is wrong" or "WhatsApp cannot be read".
 */
export const WHATSAPP_EXIT_CODE = {
    SUCCESS: 0,
    /** Bad arguments, or the app's database is missing or unreadable; the reason is on stderr. */
    FAILED: 1,
    /** `--chat` matches no chat. */
    CHAT_NOT_FOUND: 2,
    /** `--chat` matches several chats; they are listed on stderr. */
    CHAT_AMBIGUOUS: 3,
} as const;

/** One of {@link WHATSAPP_EXIT_CODE}. */
export type WhatsAppExitCode = (typeof WHATSAPP_EXIT_CODE)[keyof typeof WHATSAPP_EXIT_CODE];

/** What every WhatsApp command is defined with. */
export interface WhatsAppCommandParams {
    /** The command path prefix, space-separated; empty for the commands at the root. */
    prefix: string;
    /** The app's group container; the desktop app's by default. */
    dir?: string;
}

/**
 * Base class of the WhatsApp commands: opens the database for the command's work and closes it after, and turns an
 * unreadable database or a bad argument into one line on stderr with {@link WHATSAPP_EXIT_CODE.FAILED}.
 */
export abstract class WhatsAppCommand extends Command {
    /** The params the command was defined with. */
    protected abstract readonly params: WhatsAppCommandParams;

    override async run(): Promise<WhatsAppExitCode> {
        try {
            const db = await openWhatsAppDatabase({ dir: this.params.dir });
            try {
                return await this.runWhatsApp(db);
            } finally {
                db.close();
            }
        } catch (error) {
            // Expected failures get one line; anything else is a bug, reported by `Command.catch` with its stack.
            if (!(error instanceof WhatsAppDatabaseError || error instanceof UsageError)) {
                throw error;
            }

            this.context.stderr.write(`${error.message}\n`);
            return WHATSAPP_EXIT_CODE.FAILED;
        }
    }

    /** The command's own work, on the open database. */
    protected abstract runWhatsApp(db: WhatsAppDatabase): Promise<WhatsAppExitCode>;

    /**
     * The chat `--chat` names, or the exit code to return when it names none or several — with the reason, and the
     * candidates, on stderr.
     */
    protected resolveChat(db: WhatsAppDatabase, query: string): WhatsAppChat | WhatsAppExitCode {
        const lookup = db.findChat(query);
        switch (lookup.status) {
            case 'found':
                return lookup.chat;
            case 'notFound':
                this.context.stderr.write(`No chat matches '${query}'.\n`);
                return WHATSAPP_EXIT_CODE.CHAT_NOT_FOUND;
            case 'ambiguous':
                this.context.stderr.write(`Several chats match '${query}'.\n`);
                this.writeChats(lookup.candidates.slice(0, 20), this.context.stderr);
                return WHATSAPP_EXIT_CODE.CHAT_AMBIGUOUS;
            default:
                return assertNever(lookup);
        }
    }

    /**
     * Writes one entry's line to stdout, its continuation lines indented, so a multi-line text never starts a line
     * that reads as another entry.
     */
    protected writeEntry(line: string): void {
        this.context.stdout.write(`${line.replaceAll('\n', '\n    ')}\n`);
    }

    /** Writes chats one a line: last message, kind, message count, name, WhatsApp ID. */
    protected writeChats(chats: WhatsAppChat[], out: NodeJS.WritableStream): void {
        for (const chat of chats) {
            const last = chat.lastMessageTime ? formatLocalDateTime(chat.lastMessageTime.getTime()) : '?';
            const kind = (chat.kind ?? '?').padEnd(9);
            const count = String(chat.messageCount).padStart(6);
            out.write(`${last}  ${kind} ${count}  ${chat.name ?? '(no name)'}  <${chat.jid}>\n`);
        }
    }
}

/**
 * A command's path under the space-separated prefix; just the name under an empty one.
 * @__NO_SIDE_EFFECTS__
 */
export function whatsAppCommandPath(prefix: string, name: string): string[] {
    return [...prefix.split(' ').filter(part => part !== ''), name];
}

/**
 * A `--since`/`--until` value as a local time, `undefined` when it is not given or empty; a `UsageError` naming the
 * option when it is not a time.
 * @__NO_SIDE_EFFECTS__
 */
export function parseTimeOption(option: string, value: string | undefined): Date | undefined {
    if (!value) {
        return undefined;
    }

    const date = parseLocalMinute(value);
    if (!date) {
        throw new UsageError(`${option} must be YYYY-MM-DD or 'YYYY-MM-DD HH:MM', got '${value}'.`);
    }

    return date;
}
