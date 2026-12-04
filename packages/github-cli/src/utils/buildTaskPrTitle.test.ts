import { describe, expect, it } from 'bun:test';

import { buildTaskPrTitle } from './buildTaskPrTitle.js';

const base = { issueId: 'ABC-1', issueTitle: 'Fix login' };

describe('buildTaskPrTitle', () => {
    it('puts the project after the title', () => {
        expect(buildTaskPrTitle({ ...base, projectName: 'Web', branchName: 'abc-1-fix' })).toBe(
            '[ABC-1] Fix login [Web]',
        );
    });

    it('adds the version of a re-opened task before the project', () => {
        expect(buildTaskPrTitle({ ...base, projectName: 'Web', branchName: 'abc-1-fix--v2' })).toBe(
            '[ABC-1] Fix login (v2) [Web]',
        );
    });

    it('omits the project when there is none', () => {
        expect(buildTaskPrTitle({ ...base, branchName: 'abc-1-fix' })).toBe('[ABC-1] Fix login');
        expect(buildTaskPrTitle({ ...base, branchName: 'abc-1-fix--v2' })).toBe('[ABC-1] Fix login (v2)');
    });

    it('puts the node title last, after the project', () => {
        expect(buildTaskPrTitle({ ...base, projectName: 'Web', nodeTitle: 'Schema' })).toBe(
            '[ABC-1] Fix login [Web] — Schema',
        );
        expect(buildTaskPrTitle({ ...base, nodeTitle: 'Schema' })).toBe('[ABC-1] Fix login — Schema');
    });

    it('orders version, project and node title', () => {
        expect(
            buildTaskPrTitle({ ...base, projectName: 'Web', nodeTitle: 'Schema', branchName: 'abc-1-fix--v2' }),
        ).toBe('[ABC-1] Fix login (v2) [Web] — Schema');
    });

    it('reads the version from a stack-node branch', () => {
        expect(buildTaskPrTitle({ ...base, nodeTitle: 'Schema', branchName: 'abc-1-fix--v2--s3' })).toBe(
            '[ABC-1] Fix login (v2) — Schema',
        );
        expect(buildTaskPrTitle({ ...base, branchName: 'abc-1-fix--s3' })).toBe('[ABC-1] Fix login');
    });

    it('adds no version without a branch name', () => {
        expect(buildTaskPrTitle({ ...base, projectName: 'Web' })).toBe('[ABC-1] Fix login [Web]');
    });
});
