import { expect, test } from 'bun:test';

import type { LinearContainer, LinearDocumentMeta, LinearViewer } from '../backend/LinearDocsBackend.js';
import { computeLayout } from './computeLayout.js';

const VIEWER: LinearViewer = { id: 'ana', name: 'Ana', organizationId: 'org' };
const WEBSITE: LinearContainer = { kind: 'project', id: 'p1', name: 'Website' };

test('of two records with one name the older keeps it, and a document never takes a project file’s name', () => {
    const layout = computeLayout({
        viewer: VIEWER,
        documents: [
            meta('newer', 'Plan', WEBSITE, '2026-02-01'),
            meta('older', 'Plan', WEBSITE, '2026-01-01'),
            meta('overview', 'Overview', WEBSITE, '2026-01-01'),
        ],
        projects: [
            { id: 'p1', name: 'Website', createdAt: '2026-01-01', updatedAt: '2026-01-01', url: 'u1' },
            { id: 'p2', name: 'website', createdAt: '2026-03-01', updatedAt: '2026-03-01', url: 'u2' },
        ],
    });

    const paths = new Map([...layout.entries.values()].map(entry => [entry.key, entry.path]));
    expect(paths.get('older')).toBe('projects/website/plan.md');
    expect(paths.get('newer')).toBe('projects/website/plan-2.md');
    expect(paths.get('overview')).toBe('projects/website/overview-2.md');
    expect(paths.get('p1')).toBe('projects/website/overview.md');
    expect(paths.get('p2')).toBe('projects/website-2/overview.md');
});

test('a new file may be created in the viewer’s own containers or as a page, never at the top of another person’s or an unknown container', () => {
    const layout = computeLayout({
        viewer: VIEWER,
        documents: [
            meta('mine', 'Mine', { kind: 'personal', userId: 'ana', userName: 'Ana' }, '2026-01-01'),
            meta('bobs', 'Bobs', { kind: 'personal', userId: 'bob', userName: 'Bob Smith' }, '2026-01-01'),
            meta('odd', 'Odd', { kind: 'other' }, '2026-01-01'),
        ],
        projects: [],
    });

    expect([...layout.folders.keys()].toSorted()).toEqual([
        'other/odd',
        'private',
        'private/mine',
        'shared-with-me/bob-smith/bobs',
        'workspace',
    ]);
    expect(layout.folders.get('private')).toEqual({
        kind: 'container',
        container: { kind: 'personal', userId: 'ana', userName: 'Ana' },
    });
    expect(layout.folders.get('private/mine')).toEqual({ kind: 'page', parentId: 'mine' });
});

function meta(id: string, title: string, container: LinearContainer, createdAt: string): LinearDocumentMeta {
    return { id, title, container, parentId: null, createdAt, updatedAt: createdAt, url: `https://linear.app/d/${id}` };
}
