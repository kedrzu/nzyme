import type { Immutable } from '@nzyme/types/Immutable.js';

import { endpointName } from './endpointName.js';
import { logPayload } from './logPayload.js';
import { noAriaOnComponentInStory } from './noAriaOnComponentInStory.js';
import { noModuleState } from './noModuleState.js';
import { noUnusedNoSideEffectsResult } from './noUnusedNoSideEffectsResult.js';
import type { OxlintPlugin } from './oxlintTypes.js';
import { staticLogMessage } from './staticLogMessage.js';

/**
 * The `nzyme` oxlint plugin, loaded through a `jsPlugins` entry pointing at this module's built
 * output. Rule ids are `nzyme/<rule name>`; `nzyme` is not one of oxlint's reserved plugin names.
 */
const plugin: Immutable<OxlintPlugin> = {
    meta: { name: 'nzyme' },
    rules: {
        'endpoint-name': endpointName,
        'log-payload': logPayload,
        'no-aria-on-component-in-story': noAriaOnComponentInStory,
        'no-module-state': noModuleState,
        'no-unused-no-side-effects-result': noUnusedNoSideEffectsResult,
        'static-log-message': staticLogMessage,
    },
};

export default plugin;
