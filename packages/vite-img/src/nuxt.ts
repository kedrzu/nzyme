import { addVitePlugin, defineNuxtModule } from 'nuxt/kit';
import type { NuxtModule } from 'nuxt/schema';

import { dropImageAssets } from './dropImageAssets.js';
import { imgPlugin } from './imgPlugin.js';
import type { ImgPluginOptions } from './imgPlugin.js';

/** Options of the Nuxt module, under the `nzymeImg` key of the Nuxt config: the plugin's own options. */
export type ImgModuleOptions = ImgPluginOptions;

/**
 * Wires `@nzyme/vite-img` into a Nuxt app: registers `imgPlugin` with the module's options, keeps image variants out
 * of Nuxt's prefetch hints and adds the `?img` import types to the generated TypeScript config.
 */
const imgModule: NuxtModule<ImgModuleOptions> = defineNuxtModule<ImgModuleOptions>({
    meta: { name: '@nzyme/vite-img', configKey: 'nzymeImg' },
    setup(options, nuxt) {
        addVitePlugin(imgPlugin(options));
        nuxt.hook('build:manifest', manifest => dropImageAssets(manifest));
        nuxt.hook('prepare:types', ({ references }) => {
            references.push({ types: '@nzyme/vite-img/client' });
        });
    },
});

export default imgModule;
