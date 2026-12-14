import type { SyncState } from '../state/StateStore.js';
import type { SyncRun } from '../sync/syncOnce.js';

/** How many paths a list names before "and N more". */
const LISTED = 10;

export interface RenderReportParams {
    run: SyncRun;
    /** The state after the run. */
    state: SyncState;
    /** Put before a path in the documents folder, e.g. `documents/`. */
    documents: string;
    /** Whether to list the files sent; the post-edit hook leaves out what the agent just did. */
    listSent: boolean;
    /** How the agent runs the commands, e.g. `bun docs`. */
    commandHint: string;
    /** The language the agent speaks to the user, e.g. `Spanish`; unset, the user's own language. */
    userLanguage?: string;
}

/**
 * The agent's context after a sync run: what came from Linear, what was sent, what was not and why, then the open
 * conflicts, which last until the agent resolves them. Empty when there is nothing to say.
 */
export function renderReport(params: RenderReportParams): string {
    const { run, state, documents } = params;
    const plain = plainIn(params.userLanguage);
    const docs = (paths: string[]) => listed(paths.map(path => `${documents}${path}`));
    const notes = (title: string, items: { path: string; reason: string }[]) =>
        [
            title,
            ...items.slice(0, LISTED).map(item => `- ${documents}${item.path}: ${item.reason}`),
            ...more(items.length),
        ].join('\n');
    const paragraphs: string[] = [];

    if (run.folderMissing) {
        paragraphs.push(
            `Linear sync: the documents folder ${documents} is missing, so nothing synced. If it was not removed on ` +
                `purpose, run \`${params.commandHint} pull\` to download it again; otherwise tell the user ${plain}.`,
        );
    }

    const conflicts = unique([
        ...Object.values(state.files).flatMap(file => (file.conflictUpdatedAt == null ? [] : [file.path])),
        ...(run.push?.conflicts ?? []),
    ]).toSorted();
    const conflicted = new Set(conflicts);

    const pull = run.pull;
    if (pull) {
        const cameIn = unique([...pull.written, ...pull.moved.map(move => move.to)]).filter(
            path => !conflicted.has(path),
        );
        if (cameIn.length > 0) {
            paragraphs.push(
                `Linear sync: these files changed from Linear (other people's edits, renames or moves): ${docs(cameIn)}. ` +
                    `Re-read a file before editing it. Tell the user ${plain} only what matters to their work.`,
            );
        }
        if (pull.restored.length > 0) {
            paragraphs.push(
                `Linear sync: put back as Linear has them: ${docs(pull.restored)}. A file deleted, moved or renamed ` +
                    'here comes back, and a read-only file is regenerated: deleting, moving or sharing a document is ' +
                    'done in Linear itself, never through the folder.',
            );
        }
        if (pull.removed.length > 0) {
            paragraphs.push(
                `Linear sync: removed locally, because they were archived in Linear or are no longer visible to the user: ${docs(pull.removed)}.`,
            );
        }
        const kept = pull.kept.filter(note => !conflicted.has(note.path));
        if (kept.length > 0) {
            paragraphs.push(notes('Linear sync: left as they are, as they hold edits not sent yet:', kept));
        }
        if (pull.other.length > 0) {
            paragraphs.push(
                `Linear sync: these documents live in a kind of Linear place the sync does not know, so they are in ` +
                    `${documents}other/: ${docs(pull.other)}. Their path changes once the sync knows the place.`,
            );
        }
    }

    const push = run.push;
    if (push) {
        const sent = unique([...push.created, ...push.updated]);
        if (params.listSent && sent.length > 0) {
            paragraphs.push(`Linear sync: sent to Linear: ${docs(sent)}.`);
        }
        const rewritten = push.rewritten.filter(path => !conflicted.has(path));
        if (rewritten.length > 0) {
            paragraphs.push(
                `Linear sync: rewrote ${docs(rewritten)} after sending it (its new \`linear:\` id, or the text as ` +
                    'Linear stores it, merged with changes made in Linear). Re-read it before editing it again.',
            );
        }
        if (push.skipped.length > 0) {
            paragraphs.push(notes('Linear sync: not sent:', push.skipped));
        }
    }

    if (conflicts.length > 0) {
        paragraphs.push(conflictInstructions(docs(conflicts), plain));
    }
    return paragraphs.join('\n\n');
}

/** The Stop hook's `reason`: conflicts the push just created, which the agent resolves before ending its turn. */
export function renderStopBlock(conflicts: string[], documents: string, userLanguage?: string): string {
    return [
        conflictInstructions(listed(conflicts.map(path => `${documents}${path}`)), plainIn(userLanguage)),
        'Do it now, then end your turn the way you were about to: if your last message asked the user something, ask it again briefly.',
    ].join('\n\n');
}

/** The user has no usable Linear sign-in; `message` names the sign-in command. */
export function renderSignInNeeded(message: string, userLanguage?: string): string {
    return (
        `Linear sync: documents are not syncing: ${message}. Run that command yourself now: it opens the user's ` +
        `browser, where they only approve the access. Tell them ${plainIn(userLanguage)} what the browser window is for.`
    );
}

/** Linear cannot be reached or is rate-limiting; local work is kept and sent later. */
export function renderOffline(): string {
    return (
        'Linear sync: Linear cannot be reached right now (no network, Linear down, or too many requests), so documents ' +
        'are not syncing; local edits are kept and sent once it is back. Mention it to the user only when it matters.'
    );
}

/** Any other failure: one line, the details in the log. */
export function renderFailure(logPath: string): string {
    return `Linear sync failed; details in ${logPath}. If it keeps failing, tell the user documents are not syncing with Linear.`;
}

function conflictInstructions(files: string, plain: string): string {
    return (
        `Linear sync: conflict in ${files}: the same paragraph was changed here and in Linear. ` +
        'The file holds both versions between `<<<<<<< local` and `>>>>>>> Linear (name)` markers, and is not sent until they are gone. ' +
        `Resolve it: when both changes can stand together, keep both intents; when they contradict, show the user both versions ${plain} and ask which to keep. ` +
        'Then remove every marker line.'
    );
}

/** The phrase telling the agent how to word what it says to the user. */
function plainIn(userLanguage: string | undefined): string {
    return userLanguage ? `in plain ${userLanguage}` : "in plain words, in the user's language";
}

function listed(paths: string[]): string {
    const shown = paths
        .slice(0, LISTED)
        .map(path => `\`${path}\``)
        .join(', ');
    return paths.length > LISTED ? `${shown} and ${paths.length - LISTED} more` : shown;
}

function more(total: number): string[] {
    return total > LISTED ? [`- and ${total - LISTED} more`] : [];
}

function unique(paths: string[]): string[] {
    return [...new Set(paths)];
}
