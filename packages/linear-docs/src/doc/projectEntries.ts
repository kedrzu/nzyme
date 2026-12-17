import type { LinearProjectComment, LinearProjectUpdate } from '../backend/LinearDocsBackend.js';

const READ_ONLY_NOTE = 'Read-only: generated from Linear on every pull; an edit here is not sent and is overwritten.';

/**
 * A project's `updates.md`: its updates, newest first, each with its date, health and author.
 * @__NO_SIDE_EFFECTS__
 */
export function renderProjectUpdates(projectName: string, updates: LinearProjectUpdate[]): string {
    const sections = updates
        .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
        .map(update =>
            entry(
                `## ${day(update.createdAt)} · ${healthLabel(update.health)} · ${update.author}`,
                update.body,
                update.url,
            ),
        );
    return page(`${projectName}: updates`, sections, 'No updates yet.');
}

/**
 * A project's `comments.md`, its log: comments oldest first, each reply right after the comment it answers.
 * @__NO_SIDE_EFFECTS__
 */
export function renderProjectComments(projectName: string, comments: LinearProjectComment[]): string {
    const ids = new Set(comments.map(comment => comment.id));
    const oldestFirst = comments.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const sections: string[] = [];
    for (const comment of oldestFirst) {
        if (comment.parentId != null && ids.has(comment.parentId)) {
            continue;
        }
        sections.push(entry(`## ${day(comment.createdAt)} · ${comment.author}`, comment.body, comment.url));
        for (const reply of oldestFirst.filter(candidate => candidate.parentId === comment.id)) {
            sections.push(entry(`### Reply · ${day(reply.createdAt)} · ${reply.author}`, reply.body, reply.url));
        }
    }
    return page(`${projectName}: comments`, sections, 'No comments yet.');
}

function page(title: string, sections: string[], empty: string): string {
    return [`# ${title}`, READ_ONLY_NOTE, ...(sections.length === 0 ? [empty] : sections)].join('\n\n') + '\n';
}

function entry(heading: string, body: string, url: string): string {
    return [heading, body.trim(), `[Open in Linear](${url})`].filter(part => part !== '').join('\n\n');
}

function day(iso: string): string {
    return iso.slice(0, 10);
}

function healthLabel(health: string): string {
    switch (health) {
        case 'onTrack':
            return 'On track';
        case 'atRisk':
            return 'At risk';
        case 'offTrack':
            return 'Off track';
        default:
            return health;
    }
}
