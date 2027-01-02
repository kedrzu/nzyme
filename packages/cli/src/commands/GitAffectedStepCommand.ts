import { openStep } from '@nzyme/affected/step/openStep.js';
import type { StepDecision } from '@nzyme/affected/step/openStep.js';
import { Option, UsageError } from '@nzyme/cli-core';
import { Command } from '@nzyme/cli-core/Command.js';
import { spawnForExitCode } from '@nzyme/cli-core/utils/spawnForExitCode.js';
import { GitRepository } from '@nzyme/project-utils/git/GitRepository.js';
import { relativePosixPath } from '@nzyme/project-utils/relativePosixPath.js';

/** Changed inputs named in the line that says why a step runs. */
const MAX_NAMED = 3;

/**
 * Runs one step of a verification unless it already passed on the same inputs, in any worktree of the
 * clone. See the ADR `docs/decisions/steps-skipped-on-inputs-they-passed-on.md`.
 */
export class GitAffectedStepCommand extends Command {
    static override paths = [['git', 'affected-step']];

    static override usage = Command.Usage({
        category: 'Testing',
        description: 'Run a command unless it already passed on the same inputs',
        details: `
            Usage: \`nzyme git affected-step [--force] <step> -- <cmd…>\`.

            The step is configured in \`nzyme.affected.steps\` of the root package.json. It depends on
            the command, and on every file git does not ignore except the step's \`ignore\` globs and the
            Cargo packages its \`cargoPackages\` are not built from; also on what its \`probes\` print.
            When all of it is as it was at a recorded pass, the command is not run and the exit code is 0.
            A step with \`outputs\` is skipped only where its own last pass left them.

            Otherwise the command runs, and its exit code is passed through. A pass is recorded, unless an
            input changed meanwhile.

            \`--force\` runs it anyway. A failure on inputs with a recorded pass is then reported: the step
            depends on something its configuration takes out, or does not always pass.
        `,
        examples: [
            ['Test the Rust side unless it passed on this code', 'nzyme git affected-step rust -- cargo test'],
            ['Check that nothing was skipped wrongly', 'nzyme git affected-step --force rust -- cargo test'],
        ],
    });

    force = Option.Boolean('--force', false, { description: 'Run the command even when it passed on these inputs' });

    step = Option.String({ required: true, name: 'step' });

    command = Option.Proxy({ name: 'command' });

    cwd = process.cwd();

    /**
     * Execute the command.
     */
    override async run() {
        const command = this.command[0] === '--' ? this.command.slice(1) : this.command;
        const [executable, ...args] = command;
        if (executable === undefined) {
            throw new UsageError('No command given: nzyme git affected-step [--force] <step> -- <cmd…>');
        }

        const root = await new GitRepository(this.cwd).git(['rev-parse', '--show-toplevel']);
        const step = await openStep({ root, step: this.step, command, cwd: relativePosixPath(root, this.cwd) });
        const state = await step.readState();
        const decision = await step.decide(state);
        if (decision.skip && !this.force) {
            this.report(`skipped, passed on the same inputs at ${decision.passedAt}`);
            return 0;
        }
        this.report(decision.skip ? 'runs, forced' : `runs, ${describeReason(decision)}`);

        const { exitCode, error, signal } = await spawnForExitCode({ executable, args, stdio: 'inherit' });
        if (error) {
            this.report(`${executable}: ${error.message}`);
        }
        if (exitCode !== 0) {
            // Stopped from outside, it says nothing about the code.
            if (!signal && !error && (await step.recordFailure(state))) {
                this.report(
                    'failed on inputs it had passed on: it depends on something its configuration takes out, or does not always pass',
                );
            }
            return exitCode;
        }

        const refusal = signal ? 'stopped' : await step.recordPass(state);
        if (refusal !== undefined) {
            this.report(`passed, not recorded (${REFUSALS[refusal]})`);
        }
        return 0;
    }

    private report(text: string) {
        this.context.stderr.write(`nzyme git affected-step ${this.step}: ${text}\n`);
    }
}

const REFUSALS = {
    edited: 'an input changed while it ran',
    'no-outputs': 'an output glob matches no file',
    stopped: 'it was interrupted',
};

function describeReason(decision: StepDecision & { skip: false }): string {
    if (decision.reason === 'outputs') {
        return 'what it makes is missing here or of other inputs';
    }
    const { changed } = decision;
    if (!changed) {
        return 'no pass recorded';
    }
    if (changed.length === 0) {
        return 'the command, its configuration or a probe changed since its latest pass';
    }
    const rest = changed.length > MAX_NAMED ? ` and ${changed.length - MAX_NAMED} more` : '';
    return `changed since its latest pass: ${changed.slice(0, MAX_NAMED).join(', ')}${rest}`;
}
