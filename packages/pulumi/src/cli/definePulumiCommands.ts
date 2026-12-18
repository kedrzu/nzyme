import chalk from 'chalk';
import Table from 'cli-table3';

import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { getAllDeps } from '@nzyme/ioc/utils/getAllDeps.js';
import { isDependentOn } from '@nzyme/ioc/utils/isDependentOn.js';
import { sortByDependency } from '@nzyme/ioc/utils/sortByDependency.js';
import type { Logger } from '@nzyme/logging/Logger.js';
import { forEachParalell } from '@nzyme/utils/array/forEachParalell.js';
import { createSemaphore } from '@nzyme/utils/createSemaphore.js';

import { cancelStack } from '../cancelStack.js';
import { createOrSelectStack } from '../createOrSelectStack.js';
import { defineStack, isStackDefinition } from '../defineStack.js';
import type { Stack, StackDefinition } from '../defineStack.js';
import { deployStack } from '../deployStack.js';
import { destroyStack } from '../destroyStack.js';
import { installStack } from '../installStack.js';
import { logSyncStackOutputsReport } from '../logSyncStackOutputsReport.js';
import { previewDestroyStack } from '../previewDestroyStack.js';
import { previewStack } from '../previewStack.js';
import { printStackOutputs } from '../printStackOutputs.js';
import type { PulumiConfig } from '../PulumiConfig.js';
import { refreshStack } from '../refreshStack.js';
import { selectStack } from '../selectStack.js';
import { syncStackOutputs } from '../syncStackOutputs.js';
import { listRemoteStacks } from '../utils/listRemoteStacks.js';
import { filterStacks } from './filterStacks.js';
import { isStackListed } from './isStackListed.js';

/**
 * Pulumi command being run — one per command defined by {@link definePulumiCommands}.
 */
export type PulumiAction = 'list' | 'deploy' | 'cancel' | 'preview' | 'refresh' | 'destroy' | 'output' | 'install';

/**
 * Context for the Pulumi commands.
 */
export interface PulumiContext {
    /**
     * Command instance.
     */
    command: Command;

    /**
     * Which command is running, so hooks shared by all commands (e.g. `beforeEach`) can tell a
     * read-only command from one that changes infrastructure.
     */
    action: PulumiAction;
}

/**
 * Context for the Pulumi stack commands.
 */
export interface PulumiStackContext extends PulumiContext {
    /**
     * Stack to process.
     */
    stack: StackDefinition;
}

/**
 * Context for the Pulumi before deploy command.
 */
export interface PulumiBeforeDeployContext extends PulumiContext {
    /**
     * Stacks to deploy.
     */
    stacks: StackDefinition[];
}

/**
 * Info about a stack that failed to deploy.
 */
export interface StackDeployFailure {
    /** The stack that failed. */
    stack: StackDefinition;
    /** The error that caused the failure. */
    error: unknown;
}

/**
 * Context for the Pulumi after deploy command.
 */
export interface PulumiAfterDeployContext extends PulumiContext {
    /**
     * Stacks that were deployed successfully.
     */
    stacksDeployed: StackDefinition[];
    /**
     * Stacks that failed to deploy.
     */
    stacksFailed: StackDefinition[];
    /**
     * Detailed failure info for stacks that failed to deploy,
     * including the stack definition and the error that caused the failure.
     */
    stackFailures: StackDeployFailure[];
}

/**
 * Options for the Pulumi commands.
 */
export interface PulumiCommandsOptions {
    /**
     * The stacks to deploy.
     */
    stacks: StackDefinition[];

    /**
     * Whether to prevent the stacks from being destroyed.
     */
    preventDestroy?: boolean;

    /**
     * The Pulumi config to use for the stacks.
     */
    config: (() => Promise<PulumiConfig>) | (() => PulumiConfig) | PulumiConfig;

    /**
     * The prefix to use for commands.
     */
    prefix?: string;

    /**
     * The function to call before each command.
     */
    beforeEach?: (ctx: PulumiContext) => Promise<void>;

    /**
     * The function to call before deploying the application.
     */
    beforeDeploy?: (ctx: PulumiBeforeDeployContext) => Promise<void>;

    /**
     * The function to call after deploying the application.
     */
    afterDeploy?: (ctx: PulumiAfterDeployContext) => Promise<void>;

    /**
     * The function to call before deploying a stack.
     */
    beforeDeployStack?: (ctx: PulumiStackContext) => Promise<void>;

    /**
     * The function to call after deploying a stack.
     */
    afterDeployStack?: (ctx: PulumiStackContext) => Promise<void>;

    /**
     * The function to call before destroying a stack.
     */
    beforeDestroyStack?: (ctx: PulumiStackContext) => Promise<void>;

    /**
     * The function to call after destroying a stack.
     */
    afterDestroyStack?: (ctx: PulumiStackContext) => Promise<void>;
}

interface ResolveStacksOptions extends PulumiCommandsOptions {
    stackNames: string[];
    recursive?: boolean;
    skip?: string[];
    logger: Logger;
}

/**
 * Define the Pulumi commands.
 * @__NO_SIDE_EFFECTS__
 */
export function definePulumiCommands(options: PulumiCommandsOptions): CommandClass[] {
    return [
        defineListCommand(options),
        defineDeployCommand(options),
        defineCancelCommand(options),
        definePreviewCommand(options),
        defineRefreshCommand(options),
        defineDestroyCommand(options),
        defineOutputCommand(options),
        defineInstallCommand(options),
    ];
}

function defineListCommand(options: PulumiCommandsOptions) {
    return class ListCommand extends Command {
        static override paths = getCommandPaths(options, 'list');
        static override usage = Command.Usage({
            category: 'Pulumi',
            description: 'List stacks',
            details:
                'List stacks with deployment information, including orphaned stacks from the remote backend. ' +
                'Disabled stacks with no deployed resources are hidden unless `--all` is passed.',
            examples: [
                ['List stacks relevant to this environment', 'list'],
                ['List every stack, including disabled ones never deployed', 'list --all'],
            ],
        });

        all = Option.Boolean('--all,-a', {
            description: 'Also list disabled stacks that have no deployed resources',
        });

        override async run() {
            await options.beforeEach?.({ command: this, action: 'list' });

            const pulumiConfig = await getPulumiConfig(options);

            // Get local stack names
            const localStackNames = new Set(options.stacks.map(stack => stack.stackName));

            // Get detailed remote stacks from S3 backend
            const remoteStacks = await listRemoteStacks(pulumiConfig);
            const remoteKnown = remoteStacks !== undefined;
            const remoteStacksDetailed = remoteStacks ?? [];
            const orphanedStacksDetailed = remoteStacksDetailed.filter(stack => !localStackNames.has(stack.name));

            console.log();
            console.log(chalk.bold('Stacks with deployment information:'));
            console.log();

            // Create table for local stacks
            const localTable = new Table({
                head: [
                    chalk.bold('Stack Name'),
                    chalk.bold('Status'),
                    chalk.bold('Last Deployment'),
                    chalk.bold('Resources'),
                    chalk.bold('Last Update'),
                ],
                style: {
                    head: [],
                    border: [],
                },
            });

            let hiddenCount = 0;

            // Add local stacks to table
            for (const stack of options.stacks) {
                const remoteInfo = remoteStacksDetailed.find(remote => remote.name === stack.stackName);

                if (!isStackListed({ stack, remote: remoteInfo, remoteKnown, all: this.all ?? false })) {
                    hiddenCount++;
                    continue;
                }

                let stackName = stack.stackName;
                if (!stack.enabled) {
                    stackName += ` ${chalk.red('[disabled]')}`;
                } else {
                    // Resolving a stack resolves its declared dependencies, and a stack may declare an
                    // environment variable among them — so resolving one that this environment never
                    // deploys makes `list` demand a secret nothing here would ever use. Name and
                    // enablement both live on the definition, which is all the table needs, so a
                    // disabled stack is listed without being resolved. Enabled ones are still resolved,
                    // because failing to build a stack this environment does deploy is worth knowing.
                    this.container.resolve(stack);
                }

                let status = chalk.yellow('Not deployed');
                let lastDeployment = chalk.gray('—');
                let resourceCount = chalk.gray('—');
                let lastUpdate = chalk.gray('—');

                if (remoteInfo) {
                    status = remoteInfo.isDestroyed ? chalk.red('Destroyed') : chalk.green('Active');
                    lastDeployment = remoteInfo.lastDeployment
                        ? remoteInfo.lastDeployment.toLocaleString()
                        : chalk.gray('Unknown');
                    resourceCount = remoteInfo.resourceCount?.toString() ?? chalk.gray('Unknown');
                    lastUpdate = `${remoteInfo.lastUpdateKind} (${remoteInfo.lastUpdateResult})`;
                }

                localTable.push([stackName, status, lastDeployment, resourceCount, lastUpdate]);
            }

            console.log(localTable.toString());

            if (hiddenCount > 0) {
                console.log(
                    chalk.gray(
                        `${hiddenCount} disabled stack(s) with no deployed resources hidden — use --all to show them.`,
                    ),
                );
            }

            // List orphaned stacks with detailed info
            if (orphanedStacksDetailed.length > 0) {
                console.log();
                console.log(chalk.bold.magenta('Orphaned stacks:'));
                console.log();

                const orphanedTable = new Table({
                    head: [
                        chalk.bold('Stack Name'),
                        chalk.bold('Status'),
                        chalk.bold('Last Deployment'),
                        chalk.bold('Resources'),
                        chalk.bold('Last Update'),
                    ],
                    style: {
                        head: [],
                        border: [],
                    },
                });

                for (const stack of orphanedStacksDetailed) {
                    const status = stack.isDestroyed ? chalk.red('Destroyed') : chalk.green('Active');
                    const lastDeployment = stack.lastDeployment
                        ? stack.lastDeployment.toLocaleString()
                        : chalk.gray('Unknown');
                    const resourceCount = stack.resourceCount?.toString() ?? chalk.gray('Unknown');
                    const lastUpdate = `${stack.lastUpdateKind} (${stack.lastUpdateResult})`;

                    orphanedTable.push([
                        `${stack.name} ${chalk.magenta('[orphaned]')}`,
                        status,
                        lastDeployment,
                        resourceCount,
                        lastUpdate,
                    ]);
                }

                console.log(orphanedTable.toString());
                console.log();
                console.log(
                    chalk.yellow(
                        `Found ${orphanedStacksDetailed.length} orphaned stack(s) in remote backend that are not defined locally.`,
                    ),
                );
                console.log(
                    chalk.gray('Orphaned stacks can be destroyed using: ') +
                        chalk.cyan('stack destroy --force <stack-name>'),
                );
            }

            process.exit(0);
        }
    };
}

function defineDeployCommand(options: PulumiCommandsOptions) {
    return class DeployCommand extends Command {
        static override paths = getCommandPaths(options, 'deploy');
        static override usage = Command.Usage({
            category: 'Pulumi',
            description: 'Deploy the application',
            details: 'Deploy the application to the selected stacks',
            examples: [
                ['Deploy all stacks', 'deploy'],
                ['Deploy single stack', 'deploy core'],
                ['Deploy multiple stacks', 'deploy core api'],
                ['Deploy stacks matching a glob', 'deploy "api-*"'],
                ['Cancel previous and deploy', 'deploy --cancel core'],
            ],
        });

        stacks = Option.Rest();

        refresh = Option.Boolean('--refresh,-r', {
            description: 'Refresh the stack state before deploy',
        });

        recursive = Option.Boolean('--recursive,-R', {
            description: 'Deploy all stacks that depend on the selected stacks',
        });

        verbosity = Option.Counter('--verbose,-v', {
            description: 'The verbosity of the logs',
        });

        debug = Option.Boolean('--debug,-d', {
            description: 'Enable debug mode',
        });

        skip = Option.Array('--skip,-s', [], {
            description: 'Skip specific stacks from being deployed (can be used multiple times)',
        });

        skipResources = Option.Boolean('--skip-resources,-sr', {
            description:
                'Skip resource deployment and only run the outputs and afterDeploy hooks with previously deployed outputs',
        });

        cancel = Option.Boolean('--cancel,-c', {
            description: 'Cancel previous deployment before deploying each stack',
        });

        override async run() {
            await options.beforeEach?.({ command: this, action: 'deploy' });

            const stacks = resolveStacks({
                ...options,
                stackNames: this.stacks,
                recursive: this.recursive,
                skip: this.skip,
                logger: this.logger,
            });

            if (stacks.length === 0) {
                throw new UsageError('No stacks to deploy.');
            }

            this.logger.info(`🚀 Deploying stacks: ${stacks.map(s => chalk.green(s.stackName)).join(', ')}`);

            await options.beforeDeploy?.({ command: this, action: 'deploy', stacks });

            const pulumiConfig = await getPulumiConfig(options);
            const stacksLeft = new Set<StackDefinition>(stacks);
            const stacksDeploying = new Map<StackDefinition, Promise<void>>();
            const stacksDeployed = new Set<StackDefinition>();
            const stacksFailed = new Map<StackDefinition, unknown>();
            // One lock for the whole run: stacks deploy concurrently, their `outputs` hooks must not.
            const outputsLock = createSemaphore(1);

            const deployNext = () => {
                if (stacksFailed.size > 0) {
                    return false;
                }

                // Deploy first stack non-parallel to give Pulumi time to update its files
                if (stacksDeployed.size === 0 && stacksDeploying.size > 0) {
                    return false;
                }

                for (const stack of stacksLeft) {
                    // Skip if already deployed
                    if (stacksDeployed.has(stack) || stacksDeploying.has(stack)) {
                        continue;
                    }

                    // Check if all dependencies are deployed
                    const awaitDeps = stacks.some(s => isDependentOn(stack, s) && !stacksDeployed.has(s));
                    if (awaitDeps) {
                        continue;
                    }

                    const stackResolved = this.container.resolve(stack);
                    const stackName = chalk.bold(chalk.green(stack.stackName));

                    stackResolved.logger.info(`🚀 Deploying stack ${stackName}...`);

                    const stackPromise = (async () => {
                        if (this.cancel) {
                            stackResolved.logger.info(`🚫 Cancelling previous deployment for stack ${stackName}...`);
                            await cancelStack(stackResolved, { config: pulumiConfig });
                        }

                        await options.beforeDeployStack?.({ command: this, action: 'deploy', stack });

                        return deployStack(stackResolved, {
                            refresh: this.refresh,
                            debug: this.debug,
                            config: pulumiConfig,
                            verbosity: this.verbosity,
                            skipResources: this.skipResources,
                            outputsLock,
                        });
                    })()
                        .then(async () => {
                            stacksDeploying.delete(stack);
                            stacksLeft.delete(stack);
                            stackResolved.logger.info(`🎉 Deployed stack ${stackName}`);

                            const deploying = stacks.filter(s => stacksDeploying.has(s));
                            if (deploying.length > 0) {
                                const maxShow = 5;
                                const shown = deploying
                                    .slice(0, maxShow)
                                    .map(s => chalk.yellow(s.stackName))
                                    .join(', ');
                                const suffix =
                                    deploying.length > maxShow ? ` + ${deploying.length - maxShow} more` : '';
                                stackResolved.logger.info(`🔄 Deploying: ${shown}${suffix}`);
                            }

                            const remaining = stacks.filter(s => stacksLeft.has(s) && !stacksDeploying.has(s));
                            if (remaining.length > 0) {
                                const maxShow = 5;
                                const shown = remaining
                                    .slice(0, maxShow)
                                    .map(s => chalk.green(s.stackName))
                                    .join(', ');
                                const suffix =
                                    remaining.length > maxShow ? ` + ${remaining.length - maxShow} more` : '';
                                stackResolved.logger.info(`📋 Remaining: ${shown}${suffix}`);
                            }

                            await options.afterDeployStack?.({ command: this, action: 'deploy', stack });
                            stacksDeployed.add(stack);

                            return undefined;
                        })
                        .catch((e: unknown) => {
                            stacksDeploying.delete(stack);
                            stacksDeployed.delete(stack);
                            stacksFailed.set(stack, e);
                            stackResolved.logger.error(`❌ Failed to deploy stack ${stackName}.`, {
                                error: e,
                            });
                        });

                    stacksDeploying.set(stack, stackPromise);
                    return true;
                }

                return false;
            };

            while (stacksLeft.size > 0) {
                if (stacksFailed.size > 0) {
                    break;
                }

                // Try to deploy more stacks
                while (deployNext()) {
                    // Deploy as many stacks as possible
                }

                await Promise.any(stacksDeploying.values());
            }

            await Promise.allSettled(stacksDeploying.values());

            const stackFailures = [...stacksFailed.entries()].map(([stack, error]) => ({ stack, error }));

            await options.afterDeploy?.({
                command: this,
                action: 'deploy',
                stacksDeployed: [...stacksDeployed],
                stacksFailed: [...stacksFailed.keys()],
                stackFailures,
            });

            if (stacksFailed.size > 0) {
                process.exit(1);
            }

            process.exit(0);
        }
    };
}

function defineCancelCommand(options: PulumiCommandsOptions) {
    return class CancelCommand extends Command {
        static override paths = getCommandPaths(options, 'cancel');
        static override usage = Command.Usage({
            category: 'Pulumi',
            description: 'Cancel the application',
            details: 'Cancel the application from the selected stacks',
            examples: [
                ['Cancel all stacks', 'cancel'],
                ['Cancel single stack', 'cancel core'],
                ['Cancel multiple stacks', 'cancel core api'],
            ],
        });

        stacks = Option.Rest();

        skip = Option.Array('--skip,-s', [], {
            description: 'Skip specific stacks from being canceled (can be used multiple times)',
        });

        override async run() {
            await options.beforeEach?.({ command: this, action: 'cancel' });

            const pulumiConfig = await getPulumiConfig(options);

            const stacks = resolveStacks({
                ...options,
                stackNames: this.stacks,
                skip: this.skip,
                logger: this.logger,
            });

            if (stacks.length === 0) {
                throw new UsageError('No stacks to cancel.');
            }

            this.logger.info(`🚫 Cancelling stacks: ${stacks.map(s => chalk.green(s.stackName)).join(', ')}`);

            await forEachParalell(stacks, {
                concurrency: 5,
                callback: async stack => {
                    const stackResolved = this.container.resolve(stack);
                    await cancelStack(stackResolved, {
                        config: pulumiConfig,
                    });

                    stackResolved.logger.info(`🚫 Canceled stack ${chalk.green(stack.stackName)}`);
                },
            });

            process.exit(0);
        }
    };
}

function definePreviewCommand(options: PulumiCommandsOptions) {
    return class PreviewCommand extends Command {
        static override paths = getCommandPaths(options, 'preview');
        static override usage = Command.Usage({
            category: 'Pulumi',
            description: 'Preview the application',
            details: 'Preview the application from the selected stacks',
            examples: [
                ['Preview all stacks', 'preview'],
                ['Preview single stack', 'preview core'],
                ['Preview multiple stacks', 'preview core api'],
                ['Preview a stack with each property change', 'preview core --diff'],
            ],
        });

        stacks = Option.Rest();

        refresh = Option.Boolean('--refresh,-r', {
            description: 'Refresh the stack state before previewing',
        });

        verbosity = Option.Counter('--verbose,-v', {
            description: 'The verbosity of the logs',
        });

        diff = Option.Boolean('--diff,-d', {
            description: 'Show the property changes of each resource',
        });

        skip = Option.Array('--skip,-s', [], {
            description: 'Skip specific stacks from being previewed (can be used multiple times)',
        });

        override async run() {
            await options.beforeEach?.({ command: this, action: 'preview' });

            const pulumiConfig = await getPulumiConfig(options);

            const stacks = resolveStacks({
                ...options,
                stackNames: this.stacks,
                skip: this.skip,
                logger: this.logger,
            });

            if (stacks.length === 0) {
                throw new UsageError('No stacks to preview.');
            }

            this.logger.info(`🔍 Previewing stacks: ${stacks.map(s => chalk.green(s.stackName)).join(', ')}`);

            for (const stack of stacks) {
                const stackResolved = this.container.resolve(stack);
                await previewStack(stackResolved, {
                    refresh: this.refresh,
                    diff: this.diff,
                    config: pulumiConfig,
                    verbosity: this.verbosity,
                });
            }

            process.exit(0);
        }
    };
}

function defineRefreshCommand(options: PulumiCommandsOptions) {
    return class RefreshCommand extends Command {
        static override paths = getCommandPaths(options, 'refresh');
        static override usage = Command.Usage({
            category: 'Pulumi',
            description: 'Refresh the application',
            details: 'Refresh the application from the selected stacks',
            examples: [
                ['Refresh all stacks', 'refresh'],
                ['Refresh single stack', 'refresh core'],
                ['Refresh multiple stacks', 'refresh core api'],
            ],
        });

        stacks = Option.Rest();

        skip = Option.Array('--skip,-s', [], {
            description: 'Skip specific stacks from being refreshed (can be used multiple times)',
        });

        override async run() {
            await options.beforeEach?.({ command: this, action: 'refresh' });

            const pulumiConfig = await getPulumiConfig(options);

            const stacks = resolveStacks({
                ...options,
                stackNames: this.stacks,
                skip: this.skip,
                logger: this.logger,
            });

            if (stacks.length === 0) {
                throw new UsageError('No stacks to refresh.');
            }

            this.logger.info(`🔄 Refreshing stacks: ${stacks.map(s => chalk.green(s.stackName)).join(', ')}`);

            await forEachParalell(stacks, {
                concurrency: 5,
                callback: async stack => {
                    const stackResolved = this.container.resolve(stack);
                    await refreshStack(stackResolved, {
                        config: pulumiConfig,
                    });

                    stackResolved.logger.info(`🔄 Refreshed stack ${chalk.green(stack.stackName)}`);
                },
            });

            process.exit(0);
        }
    };
}

function defineDestroyCommand(options: PulumiCommandsOptions) {
    return class DestroyCommand extends Command {
        static override paths = getCommandPaths(options, 'destroy');
        static override usage = Command.Usage({
            category: 'Pulumi',
            description: 'Destroy the application',
            details: 'Destroy the selected stacks',
            examples: [
                ['Destroy all stacks', 'destroy'],
                ['Destroy single stack', 'destroy core'],
                ['Destroy multiple stacks', 'destroy core api'],
                ['Cancel previous and destroy', 'destroy --cancel core'],
                ['Preview destruction plan', 'destroy --preview'],
                ['Preview specific stacks', 'destroy --preview core api'],
                ['Preview the resources a forced destroy would delete', 'destroy --preview --force core'],
            ],
        });

        refresh = Option.Boolean('--refresh,-r', {
            description: 'Refresh the stack state before destroying',
        });

        remove = Option.Boolean('--remove,-rm', {
            description: 'Remove the stack and its configuration after destroying',
        });

        force = Option.Boolean('--force,-f', {
            description: 'Destroy the stack even if it is protected or orphaned',
        });

        preview = Option.Boolean('--preview,-p', {
            description:
                'Show which stacks (with --force, also which resources) would be destroyed without actually destroying them',
        });

        cancel = Option.Boolean('--cancel,-c', {
            description: 'Cancel previous deployment before destroying each stack',
        });

        skip = Option.Array('--skip,-s', [], {
            description: 'Skip specific stacks from being destroyed (can be used multiple times)',
        });

        stacks = Option.Rest();

        override async run() {
            await options.beforeEach?.({ command: this, action: 'destroy' });

            if (options.preventDestroy) {
                throw new UsageError('Stack deletion is prohibited.');
            }

            const pulumiConfig = await getPulumiConfig(options);

            if (this.force) {
                if (!this.stacks.length) {
                    throw new UsageError('When using --force, you must specify stacks to destroy.');
                }

                const stacksToForceDestroy = this.stacks.filter(stack => !this.skip.includes(stack));
                if (stacksToForceDestroy.length === 0) {
                    throw new UsageError('No stacks to destroy after applying skip filters.');
                }

                if (this.preview) {
                    this.logger.info(
                        `🔍 Previewing forced destruction of stacks: ${stacksToForceDestroy.map(s => chalk.red(s)).join(', ')}`,
                    );

                    for (const stack of stacksToForceDestroy) {
                        const stackResolved = this.container.resolve(defineForceDestroyedStack(stack));
                        const preview = await previewDestroyStack(stackResolved, {
                            config: pulumiConfig,
                            refresh: this.refresh,
                        });

                        if (!preview) {
                            stackResolved.logger.warn(`Stack ${chalk.yellow(stack)} does not exist.`);
                        }
                    }

                    console.log(chalk.blue('Preview mode - no stacks will actually be destroyed.'));
                    process.exit(0);
                }

                this.logger.info(
                    `💥 Force destroying stacks: ${stacksToForceDestroy.map(s => chalk.red(s)).join(', ')}`,
                );

                for (const stack of stacksToForceDestroy) {
                    const stackDefinition = defineForceDestroyedStack(stack);
                    const stackResolved = this.container.resolve(stackDefinition);
                    const stackName = chalk.bold(chalk.red(stack));

                    try {
                        if (this.cancel) {
                            stackResolved.logger.info(`🚫 Cancelling previous deployment for stack ${stackName}...`);
                            await cancelStack(stackResolved, { config: pulumiConfig });
                        }

                        await options.beforeDestroyStack?.({
                            command: this,
                            action: 'destroy',
                            stack: stackDefinition,
                        });

                        stackResolved.logger.info(`🗑️  Force destroying stack ${stackName}...`);

                        await destroyStack(stackResolved, {
                            config: pulumiConfig,
                            refresh: this.refresh,
                            remove: this.remove,
                        });

                        if (this.remove) {
                            stackResolved.logger.info(`💥 Force destroyed and removed stack ${stackName}`);
                        } else {
                            stackResolved.logger.info(`💥 Force destroyed stack ${stackName}`);
                        }

                        await options.afterDestroyStack?.({ command: this, action: 'destroy', stack: stackDefinition });
                    } catch (error) {
                        stackResolved.logger.error(`❌ Failed to force destroy stack ${stackName}.`, {
                            error,
                        });
                        process.exit(1);
                    }
                }

                process.exit(0);
            }

            const stacks = resolveStacks({
                ...options,
                stackNames: this.stacks,
                skip: this.skip,
                logger: this.logger,
            });

            if (stacks.length === 0) {
                throw new UsageError('No stacks to destroy.');
            }

            this.logger.info(`🗑️  Destroying stacks: ${stacks.map(s => chalk.red(s.stackName)).join(', ')}`);

            // Determine which stacks will actually be destroyed (filter out protected ones)
            const stacksToDestroy: StackDefinition[] = [];
            const protectedStacks: StackDefinition[] = [];

            for (const stack of stacks.toReversed()) {
                const stackResolved = this.container.resolve(stack);
                if (stackResolved.preventDestroy) {
                    protectedStacks.push(stack);
                } else {
                    stacksToDestroy.push(stack);
                }
            }

            // Display the destruction plan
            console.log(chalk.bold('\n🗑️  Stack Destruction Plan\n'));

            if (stacksToDestroy.length > 0) {
                console.log(chalk.bold('The following stacks will be destroyed in this order:'));
                const padding = stacksToDestroy.length.toString().length + 1;

                stacksToDestroy.forEach((stack, index) => {
                    const number = chalk.gray(`${index + 1}.`.padStart(padding));
                    const stackName = chalk.red.bold(stack.stackName);
                    const removeFlag = this.remove ? chalk.gray(' [will be removed]') : '';
                    console.log(`${number}${stackName}${removeFlag}`);
                });
                console.log();
            }

            if (protectedStacks.length > 0) {
                console.log(chalk.bold('The following stacks are protected and will be skipped:'));
                const padding = protectedStacks.length.toString().length + 1;

                protectedStacks.forEach((stack, index) => {
                    const number = chalk.gray(`${index + 1}.`.padStart(padding));
                    const stackName = chalk.yellow.bold(stack.stackName);
                    const protection = chalk.gray(' [protected]');
                    console.log(`${number}${stackName}${protection}`);
                });
                console.log();
            }

            if (stacksToDestroy.length === 0) {
                console.log(chalk.yellow('No stacks will be destroyed - all selected stacks are protected.'));
                process.exit(0);
            }

            // If preview mode, exit here without proceeding
            if (this.preview) {
                console.log(chalk.blue('Preview mode - no stacks will actually be destroyed.'));
                process.exit(0);
            }

            // Proceed with destruction
            for (const stack of stacksToDestroy) {
                const stackResolved = this.container.resolve(stack);
                const stackName = chalk.bold(chalk.red(stack.stackName));

                try {
                    if (this.cancel) {
                        stackResolved.logger.info(`🚫 Cancelling previous deployment for stack ${stackName}...`);
                        await cancelStack(stackResolved, { config: pulumiConfig });
                    }

                    await options.beforeDestroyStack?.({ command: this, action: 'destroy', stack });

                    stackResolved.logger.info(`🗑️  Destroying stack ${stackName}...`);

                    await destroyStack(stackResolved, {
                        config: pulumiConfig,
                        refresh: this.refresh,
                        remove: this.remove,
                    });

                    if (this.remove) {
                        stackResolved.logger.info(`💥 Destroyed and removed stack ${stackName}`);
                    } else {
                        stackResolved.logger.info(`💥 Destroyed stack ${stackName}`);
                    }

                    await options.afterDestroyStack?.({ command: this, action: 'destroy', stack });
                } catch (error) {
                    stackResolved.logger.error(`❌ Failed to destroy stack ${stackName}.`, {
                        error,
                    });
                    process.exit(1);
                }
            }

            // Show warning for any protected stacks that were skipped
            if (protectedStacks.length > 0) {
                console.log(chalk.yellow(`\n⚠️  Skipped ${protectedStacks.length} protected stack(s).`));
            }

            process.exit(0);
        }
    };
}

/**
 * A stack known only by name: `destroy --force` also takes orphaned stacks, which have no definition left.
 */
function defineForceDestroyedStack(name: string) {
    return defineStack({
        name,
        resources() {
            return {};
        },
    });
}

function defineOutputCommand(options: PulumiCommandsOptions) {
    return class OutputCommand extends Command {
        static override paths = getCommandPaths(options, 'output');
        static override usage = Command.Usage({
            category: 'Pulumi',
            description: 'Materialize local config from deployed stacks by running only their `outputs` hooks',
            details:
                'Fetches the currently deployed outputs of the selected stacks and runs only their `outputs` hooks — no build, no deploy, no deploy hooks. Never creates a stack: a stack that was never deployed is skipped with a warning. Output values are not printed unless `--print` is given.',
            examples: [
                ['Materialize local config from all stacks', 'output'],
                ['Materialize local config from a single stack', 'output core'],
                ['Print the outputs of a stack instead (includes secrets)', 'output --print core'],
            ],
        });

        stacks = Option.Rest();

        print = Option.Boolean('--print,-p', {
            description: 'Print the outputs (including secrets) instead of running the `outputs` hooks',
        });

        override async run() {
            await options.beforeEach?.({ command: this, action: 'output' });

            const pulumiConfig = await getPulumiConfig(options);

            const stacks = resolveStacks({
                ...options,
                stackNames: this.stacks,
                logger: this.logger,
            });

            if (stacks.length === 0) {
                throw new UsageError('No stacks to output.');
            }

            const stacksResolved = stacks.map(stack => this.container.resolve(stack));
            const fetchOutputs = (stack: Stack) => fetchDeployedOutputs(stack, pulumiConfig);

            if (this.print) {
                this.logger.info(`📊 Outputting stacks: ${stacks.map(s => chalk.green(s.stackName)).join(', ')}`);

                await printStackOutputs({ stacks: stacksResolved, fetchOutputs });

                process.exit(0);
            }

            this.logger.info(`📥 Syncing outputs of stacks: ${stacks.map(s => chalk.green(s.stackName)).join(', ')}`);

            // Only names and errors are logged below — output values hold secrets.
            const report = await syncStackOutputs({ stacks: stacksResolved, fetchOutputs });
            const failed = logSyncStackOutputsReport(report);

            process.exit(failed ? 1 : 0);
        }
    };
}

/**
 * Deployed outputs of a stack, or `null` when it is not deployed — never creates one. The backend also
 * lists stacks with nothing in them: `preview` creates the stack it previews, and so does a deploy that
 * fails before its first resource. Any deployed stack holds at least its own root resource.
 */
async function fetchDeployedOutputs(stack: Stack, config: PulumiConfig) {
    const automationStack = await selectStack(stack, config);
    if (!automationStack) {
        return null;
    }

    const outputs = await stack.getOutputs(automationStack);
    if (Object.keys(outputs).length > 0) {
        return outputs;
    }

    const state = await automationStack.exportStack();
    const { resources } = state.deployment as Record<string, unknown>;

    return Array.isArray(resources) && resources.length > 0 ? outputs : null;
}

function defineInstallCommand(options: PulumiCommandsOptions) {
    return class InstallCommand extends Command {
        static override paths = getCommandPaths(options, 'install');
        static override usage = Command.Usage({
            category: 'Pulumi',
            description: 'Install dependencies for stacks',
            details: 'Install dependencies for the selected stacks',
            examples: [
                ['Install all stacks', 'install'],
                ['Install single stack', 'install core'],
                ['Install multiple stacks', 'install core api'],
            ],
        });

        stacks = Option.Rest();

        skip = Option.Array('--skip,-s', [], {
            description: 'Skip specific stacks from being installed (can be used multiple times)',
        });

        override async run() {
            await options.beforeEach?.({ command: this, action: 'install' });

            const pulumiConfig = await getPulumiConfig(options);

            const stacks = resolveStacks({
                ...options,
                stackNames: this.stacks,
                skip: this.skip,
                logger: this.logger,
            });

            if (stacks.length === 0) {
                throw new UsageError('No stacks to install.');
            }

            for (const stack of stacks) {
                const stackResolved = this.container.resolve(stack);
                const stackName = chalk.bold(chalk.green(stack.stackName));

                stackResolved.logger.info(`📦 Installing dependencies for stack ${stackName}...`);

                const stackInstance = await createOrSelectStack(stackResolved, pulumiConfig);
                await installStack(stackInstance);

                stackResolved.logger.info(`✅ Installed dependencies for stack ${stackName}`);
            }

            process.exit(0);
        }
    };
}

function resolveStacks(options: ResolveStacksOptions) {
    const stacksSet = filterStacks(options);

    if (options.recursive) {
        // The spread is a snapshot on purpose: the loop body calls `stacksSet.add(dep)`, and
        // iterating the live set would also visit entries added while iterating.
        // oxlint-disable-next-line unicorn/no-useless-spread
        for (const stack of [...stacksSet]) {
            const deps = getAllDeps(stack);
            for (const dep of deps) {
                if (isStackDefinition(dep)) {
                    stacksSet.add(dep);
                }
            }
        }
    }

    const stacks = sortByDependency([...stacksSet]);

    if (options.skip && options.skip.length > 0) {
        return stacks.filter(stack => !options.skip!.includes(stack.stackName));
    }

    return stacks;
}

function getCommandPaths(options: PulumiCommandsOptions, command: string) {
    if (options.prefix) {
        return [[options.prefix, command]];
    }

    return [[command]];
}

async function getPulumiConfig(options: PulumiCommandsOptions): Promise<PulumiConfig> {
    if (typeof options.config === 'function') {
        return await options.config();
    }

    return options.config;
}
