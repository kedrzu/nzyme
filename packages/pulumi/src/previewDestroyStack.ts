import { assertStackEnabled } from './assertStackEnabled.js';
import type { Stack, StackOutput } from './defineStack.js';
import type { PulumiConfig } from './PulumiConfig.js';
import { selectStack } from './selectStack.js';

/**
 * Options for the {@link previewDestroyStack} function.
 */
export interface PreviewDestroyStackOptions {
    /**
     * The Pulumi config to use for the stack.
     */
    config: PulumiConfig;

    /**
     * Compare the stack's resources against the cloud provider before previewing, as the destroy would.
     */
    refresh?: boolean;
}

/**
 * Prints the resources destroying a stack would delete, and changes nothing: no destroy hooks run, and a
 * stack the backend does not have is not created. Returns `null` for such a stack.
 */
export async function previewDestroyStack<TOut extends StackOutput>(
    stack: Stack<TOut>,
    options: PreviewDestroyStackOptions,
) {
    assertStackEnabled(stack);

    const stackInstance = await selectStack(stack, options.config);
    if (!stackInstance) {
        return null;
    }

    return await stackInstance.previewDestroy({
        color: 'always',
        onOutput: console.log,
        refresh: options.refresh,
    });
}
