import chalk from 'chalk';

import { UsageError } from '@nzyme/cli-core';

/**
 * Parameters for {@link assertTaskTeam}.
 */
export interface AssertTaskTeamParams {
    /**
     * The issue a branch or pull request is about to be opened for; the SDK's `Issue` satisfies it.
     */
    issue: {
        identifier: string;
        team: PromiseLike<{ key: string } | undefined> | undefined;
    };

    /**
     * Keys of the teams whose issues may get a branch and a pull request; the first one is where code
     * work for an issue of any other team goes. Absent or empty: every team may.
     */
    teams: readonly string[] | undefined;
}

/**
 * Refuses to open a branch or a pull request for an issue of a team that does not work in code, and
 * tells the caller to file the code work as a linked issue in a team that does.
 */
export async function assertTaskTeam(params: AssertTaskTeamParams): Promise<void> {
    const { issue, teams } = params;
    if (teams === undefined || teams.length === 0) {
        return;
    }

    const team = await issue.team;
    if (team !== undefined && teams.includes(team.key)) {
        return;
    }

    throw new UsageError(
        `${chalk.bold(issue.identifier)} belongs to the ${chalk.bold(team?.key ?? 'unknown')} team, and only ` +
            `${chalk.bold(teams.join(', '))} issues get a branch and a pull request. If it needs code, create a ` +
            `${chalk.bold(teams[0])} issue for that work, link it to ${chalk.bold(issue.identifier)} with a relation, ` +
            `and run ${chalk.cyan('task <new ID>')} on that one.`,
    );
}
