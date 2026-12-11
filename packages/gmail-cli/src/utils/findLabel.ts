import type { gmail_v1 } from '@googleapis/gmail';

import { equalIgnoreCase } from '@nzyme/utils/string/equalIgnoreCase.js';

/**
 * The label named `name` among `labels`, ignoring case and surrounding spaces.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function findLabel(labels: gmail_v1.Schema$Label[], name: string): gmail_v1.Schema$Label | undefined {
    const trimmed = name.trim();
    return labels.find(label => label.name != null && equalIgnoreCase(label.name.trim(), trimmed));
}
