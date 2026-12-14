/**
 * The Todoist API v1 objects, written by hand for the fields the commands read. The OpenAPI spec
 * (`openapi.json`) is the contract; `due` and `extra_data` are only `map` there, so their fields here
 * come from real responses.
 */

/** A task (`ItemSyncView`). */
export interface TodoistTask {
    id: string;
    project_id: string;
    section_id: string | null;
    parent_id: string | null;
    content: string;
    description: string;
    /** 4 is the most urgent, shown as `p1` in the app. */
    priority: number;
    labels: string[];
    due: TodoistDue | null;
    /** Whether the task is completed. */
    checked: boolean;
    added_at: string | null;
    completed_at: string | null;
}

/** A task's due date and its schedule. */
export interface TodoistDue {
    /** `YYYY-MM-DD`, or a date-time when the task has a time. */
    date: string;
    /** The schedule as written, e.g. `every monday`; resending it keeps the recurrence. */
    string: string;
    /** The language `string` is written in, e.g. `pl`. */
    lang: string;
    is_recurring: boolean;
}

/** A comment on a task (`NoteSyncView`). */
export interface TodoistComment {
    id: string;
    content: string;
    posted_at: string | null;
}

/** A project. */
export interface TodoistProject {
    id: string;
    name: string;
    parent_id: string | null;
}

/** A personal label. */
export interface TodoistLabel {
    id: string;
    name: string;
}

/** A section of a project. */
export interface TodoistSection {
    id: string;
    project_id: string;
    name: string;
}

/** An entry of the activity log (`ActivityEvents`). */
export interface TodoistActivityEvent {
    event_date: string;
    event_type: string;
    object_type: string;
    object_id: string;
    initiator_id: string | null;
    extra_data: TodoistActivityExtraData | null;
}

/** The parts of an activity entry's `extra_data` the commands print. */
export interface TodoistActivityExtraData {
    /** The task's or comment's content. */
    content?: string;
    /** The User-Agent of the request that made the change: tells the agent's changes from the owner's. */
    client?: string;
}

/** One page of a list, whichever key the API keeps its items under. */
export interface TodoistPage<T> {
    items: T[];
    /** `null` on the last page. */
    nextCursor: string | null;
}

/** The paging parameters every list endpoint takes. */
export interface TodoistPageParams {
    cursor?: string;
    limit?: number;
}
