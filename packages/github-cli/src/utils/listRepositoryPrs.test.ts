import { expect, test } from 'bun:test';

import { isSameRepositoryPr } from './listRepositoryPrs.js';

const CONFIG = { owner: 'acme', repo: 'widgets' };

test('a pull request whose head branch lives in the configured repository is from the same repository', () => {
    expect(isSameRepositoryPr({ head: { repo: { full_name: 'acme/widgets' } } }, CONFIG)).toBe(true);
    expect(isSameRepositoryPr({ head: { repo: { full_name: 'ACME/Widgets' } } }, CONFIG)).toBe(true);
});

test('a pull request whose head branch lives in another repository, or in none, is not', () => {
    expect(isSameRepositoryPr({ head: { repo: { full_name: 'someone/widgets' } } }, CONFIG)).toBe(false);
    expect(isSameRepositoryPr({ head: { repo: { full_name: 'acme/gadgets' } } }, CONFIG)).toBe(false);
    expect(isSameRepositoryPr({ head: { repo: null } }, CONFIG)).toBe(false);
    expect(isSameRepositoryPr({ head: {} }, CONFIG)).toBe(false);
});
