import * as path from 'node:path';

import { outputFile } from 'fs-extra/esm';
import { lookup as mimeLookup } from 'mime-types';
import { defineNuxtModule } from 'nuxt/kit';
import type { NuxtModule } from 'nuxt/schema';
import type { Connect } from 'vite';

type FileContent = (() => string | Promise<string>) | string;

type PublicFilesModuleOptions = {
    [fileName: string]: FileContent;
};

/**
 * Registers a Nuxt hook by name. `nitro:build:public-assets` is typed in `NuxtHooks` only from Nuxt 4.7; before that
 * it comes from an augmentation in `@nuxt/nitro-server`, which this package does not load. Registering through this
 * narrower view (method parameters are checked bivariantly) compiles against either, so the `nuxt` peer range need
 * not follow the consumer's Nuxt version.
 */
interface HookRegistry {
    hook(name: string, callback: () => Promise<void>): unknown;
}

/**
 * This module is used to output files to the output directory.
 */
export function outputFilesModule(options: PublicFilesModuleOptions): NuxtModule {
    return defineNuxtModule({
        setup(_opts, nuxt) {
            const rootDir = nuxt.options.rootDir;
            const publicDir = path.join(rootDir, '.output/public');

            nuxt.hook('vite:serverCreated', server => {
                for (const [fileName, content] of Object.entries(options)) {
                    const filePath = `/${fileName}`;
                    const middleware = createMiddleware(fileName, content);
                    server.middlewares.use(filePath, middleware);
                }
            });

            const hooks: HookRegistry = nuxt.hooks;
            hooks.hook('nitro:build:public-assets', async () => {
                for (const [fileName, fileContent] of Object.entries(options)) {
                    const content = await resolveFileContent(fileContent);
                    const filePath = path.join(publicDir, fileName);

                    await outputFile(filePath, content);
                }
            });
        },
    });
}

function createMiddleware(fileName: string, fileContent: FileContent): Connect.NextHandleFunction {
    const mimeType = mimeLookup(fileName) || 'application/octet-stream';

    return (_req, res) => {
        void resolveFileContent(fileContent).then(content => {
            res.writeHead(200, {
                'Content-Length': content.length,
                'Content-Type': mimeType,
            });

            res.write(content);
            res.end();
            return undefined;
        });
    };
}

function resolveFileContent(fileContent: FileContent): Promise<string> {
    if (typeof fileContent === 'string') {
        return Promise.resolve(fileContent);
    }

    return Promise.resolve(fileContent());
}
