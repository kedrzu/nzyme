import { expect, test } from 'bun:test';

import type { LinearDocsBackend } from '../backend/LinearDocsBackend.js';
import { projectsWorld } from './__fixtures__/projectsWorld.js';
import { postProjectUpdate } from './postProjectUpdate.js';
import type { PostProjectUpdateParams } from './postProjectUpdate.js';

const WRITES = new Set<keyof LinearDocsBackend>(['createProjectUpdate', 'setProjectStatus', 'createProjectComment']);

test('the lead posts an update with its health, moves the project to a status, and the next pull shows it', async () => {
    const world = await projectsWorld();
    const website = world.linear.addProject('Website', { lead: world.ana });
    await world.pull('full');

    const posted = await postProjectUpdate({
        backend: world.backend,
        state: await world.state(),
        project: 'website',
        text: 'The vendor is late.',
        health: 'atRisk',
        status: 'paused',
    });

    expect(posted.status?.type).toBe('paused');
    expect(world.linear.project(website.id)?.statusId).toBe('status-paused');
    await world.pull('incremental');
    expect(await world.read('projects/website/updates.md')).toContain('· At risk · Ana\n\nThe vendor is late.');
});

test('an update is refused before any write when the user is not the lead or the project is Perpetual', async () => {
    const world = await projectsWorld();
    world.linear.addProject('Bobs', { lead: world.bob });
    world.linear.addProject('Unled');
    world.linear.addProject('Operations', { lead: world.ana, labels: ['Perpetual'] });
    await world.pull('full');
    const state = await world.state();
    const update = (project: string) =>
        postProjectUpdate({ backend: world.backend, state, project, text: 'All good.', health: 'onTrack' });

    await expect(update('bobs')).rejects.toThrow('the user is not its lead');
    await expect(update('unled')).rejects.toThrow('it has no lead');
    await expect(update('operations')).rejects.toThrow('it carries the `Perpetual` label');
    expect(world.linear.requests.filter(method => WRITES.has(method))).toEqual([]);
});

test('a status the workspace has no kind of is refused before the update is posted', async () => {
    const world = await projectsWorld({
        projectStatusTypes: ['backlog', 'planned', 'started', 'completed', 'canceled'],
    });
    world.linear.addProject('Website', { lead: world.ana });
    await world.pull('full');
    const params: PostProjectUpdateParams = {
        backend: world.backend,
        state: await world.state(),
        project: 'website',
        text: 'On hold.',
        health: 'onTrack',
        status: 'paused',
    };

    await expect(postProjectUpdate(params)).rejects.toThrow('no project status of the kind `paused`');
    expect(world.linear.requests.filter(method => WRITES.has(method))).toEqual([]);
});
