import vue from '@vitejs/plugin-vue';
import { playwright } from '@vitest/browser-playwright';
import type { BrowserCommand } from 'vitest/node';
import { defineConfig } from 'vitest/config';

import { imgPlugin } from './src/imgPlugin.js';

/** Emulates `prefers-reduced-motion` in the page the tests run in; `null` restores the default. */
const emulateReducedMotion: BrowserCommand<['reduce' | null]> = async ({ page }, reducedMotion) => {
    await page.emulateMedia({ reducedMotion });
};

// Component tests (`*.spec.ts`) in a real headless browser, importing fixtures through the plugin;
// `bun test` runs only `*.test.ts`.
export default defineConfig({
    plugins: [vue(), imgPlugin()],
    test: {
        include: ['src/**/*.spec.ts'],
        browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            instances: [{ browser: 'chromium' }],
            commands: { emulateReducedMotion },
        },
    },
});
