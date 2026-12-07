import { describe, expect, test } from 'bun:test';

import { UsageError } from '@nzyme/cli-core';

import type { AssertTaskTeamParams } from './assertTaskTeam.js';
import { assertTaskTeam } from './assertTaskTeam.js';

function issueOf(identifier: string, teamKey: string): AssertTaskTeamParams['issue'] {
    return { identifier, team: Promise.resolve({ key: teamKey }) };
}

describe('assertTaskTeam', () => {
    test('lets an issue of a listed team through', async () => {
        await assertTaskTeam({ issue: issueOf('DEV-1', 'DEV'), teams: ['DEV'] });
    });

    test('lets any team through when no teams are configured', async () => {
        await assertTaskTeam({ issue: issueOf('OPS-1', 'OPS'), teams: undefined });
        await assertTaskTeam({ issue: issueOf('OPS-1', 'OPS'), teams: [] });
    });

    test('refuses an issue of another team and points at a linked issue in the first listed team', async () => {
        const result = assertTaskTeam({ issue: issueOf('OPS-12', 'OPS'), teams: ['DEV'] });

        await expect(result).rejects.toBeInstanceOf(UsageError);
        await expect(result).rejects.toThrow(/OPS-12.*OPS.*DEV.*task <new ID>/s);
    });
});
