import { expect, test } from 'bun:test';

import type { DeniedUpdate, StackState } from './findDeniedUpdates.js';
import { findDeniedUpdates } from './findDeniedUpdates.js';

const RULE_URN = 'urn:pulumi:umami::project::aws:lb/listenerRule:ListenerRule::listenerRule';
const DENIAL =
    'updating LB Listener Rule: api error AccessDenied: User: arn:aws:sts::123456789012:assumed-role/ci/build ' +
    'is not authorized to perform: elasticloadbalancing:ModifyRule';

test('finds the resource whose update AWS refused, and not one that failed for another reason', () => {
    const state: StackState = {
        deployment: {
            resources: [
                { urn: 'urn:healthy' },
                { urn: 'urn:slow', initErrors: ['timeout while waiting for the instance refresh'] },
                { urn: RULE_URN, initErrors: [DENIAL] },
            ],
        },
    };

    const expected: DeniedUpdate[] = [{ urn: RULE_URN, errors: [DENIAL] }];
    expect(findDeniedUpdates(state)).toEqual(expected);
});

test('finds nothing in a stack that was never deployed', () => {
    expect(findDeniedUpdates({ deployment: null })).toEqual([]);
    expect(findDeniedUpdates({ deployment: {} })).toEqual([]);
});
