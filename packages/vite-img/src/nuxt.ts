import { addVitePlugin, defineNuxtModule } from 'nuxt/kit';

import { dropImageAssets } from './dropImageAssets.js';
import type { ImgQuality } from './encodeVariants.js';
import { getSharedCacheDir } from './getSharedCacheDir.js';
import { imgPlugin } from './imgPlugin.js';

/** Options of the Nuxt module, under the `nzymeImg` key of the Nuxt config. */
export interface ImgModuleOptions {
    /** The encode quality per format, over the plugin's defaults. */
    quality?: ImgQuality;
    /** Where encoded variants are cached; the main checkout's `.cache/nzyme-img` by default (see `getSharedCacheDir`). */
    cacheDir?: string;
}

/**
 * Wires `@nzyme/vite-img` into a Nuxt app: registers `imgPlugin` with the module's options, caches encoded variants
 * once per git clone, keeps image variants out of Nuxt's prefetch hints and adds the `?img` import types to the
 * generated TypeScript config.
 */
export default defineNuxtModule<ImgModuleOptions>({
    meta: { name: '@nzyme/vite-img', configKey: 'nzymeImg' },
    setup(options, nuxt) {
        addVitePlugin(
            imgPlugin({
                quality: options.quality,
                cacheDir: options.cacheDir ?? getSharedCacheDir(nuxt.options.rootDir),
            }),
        );
        nuxt.hook('build:manifest', manifest => dropImageAssets(manifest));
        nuxt.hook('prepare:types', ({ references }) => {
            references.push({ types: '@nzyme/vite-img/client' });
        });
    },
});
