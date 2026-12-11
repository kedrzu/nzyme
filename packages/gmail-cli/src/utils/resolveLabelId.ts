import type { gmail_v1 } from '@googleapis/gmail';

import { UsageError } from '@nzyme/cli-core';

import { findLabel } from './findLabel.js';

/** Params of {@link resolveLabelId}. */
export interface ResolveLabelIdParams {
    /** The account's labels, from `labels.list`. */
    labels: gmail_v1.Schema$Label[];
    name: string;
    /** Gmail's own labels the caller may change, addressed by their upper-cased name. */
    systemLabels: readonly string[];
}

/**
 * A label's id by name, ignoring case and surrounding spaces: a system label among `systemLabels`
 * passes through, any other label must exist, so a typo creates no label and changes nothing.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function resolveLabelId(params: ResolveLabelIdParams): string {
    const { labels, systemLabels } = params;
    const name = params.name.trim();
    const upper = name.toUpperCase();
    if (systemLabels.includes(upper)) {
        return upper;
    }

    const id = findLabel(labels, name)?.id;
    if (id) {
        return id;
    }

    const available = labels
        .filter(label => label.type === 'user')
        .map(label => label.name)
        .join(', ');
    throw new UsageError(
        `Label '${name}' not found; create it with labels create. User labels: ${available || 'none'}.`,
    );
}
