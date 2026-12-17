import { expect, test } from 'bun:test';

import { UsageError } from '@nzyme/cli-core';

import { projectsWorld } from './__fixtures__/projectsWorld.js';
import { postProjectComment } from './postProjectComment.js';

test('a comment goes on the project named by its folder, and the next pull shows it in comments.md', async () => {
    const world = await projectsWorld();
    const website = world.linear.addProject('Website relaunch');
    await world.pull('full');

    const { project, comment } = await postProjectComment({
        backend: world.backend,
        state: await world.state(),
        project: 'documents/projects/website-relaunch/',
        text: '  Found the contract (Ana’s agent).\n',
    });

    expect(project.id).toBe(website.id);
    expect(comment.url).toStartWith('https://linear.app/fake/comment/');
    const report = await world.pull('incremental');
    expect(report.written).toEqual(['projects/website-relaunch/comments.md']);
    expect(await world.read('projects/website-relaunch/comments.md')).toContain(
        '· Ana\n\nFound the contract (Ana’s agent).',
    );
});

test('a project is found by its folder, id or Linear URL, and an unknown one is refused before any write', async () => {
    const world = await projectsWorld();
    const website = world.linear.addProject('Website');
    await world.pull('full');
    const state = await world.state();
    const comment = (project: string) => postProjectComment({ backend: world.backend, state, project, text: 'Noted.' });

    for (const reference of ['website', 'projects/website', website.id, `${website.url}/updates`]) {
        expect((await comment(reference)).project.id).toBe(website.id);
    }
    const before = world.linear.requests.length;
    await expect(comment('shop')).rejects.toThrow(UsageError);
    await expect(comment('https://linear.app/fake/project/shop-0123456789ab')).rejects.toThrow('No project');
    await expect(
        postProjectComment({ backend: world.backend, state, project: 'website', text: ' \n' }),
    ).rejects.toThrow('The text is empty');
    expect(world.linear.requests.slice(before)).toEqual([]);
});
