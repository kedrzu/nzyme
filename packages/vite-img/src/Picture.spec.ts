import { describe, expect, onTestFinished, test } from 'vitest';
import { commands } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

import opaque from './fixtures/opaque.png?sizes=200px&img';
import photo from './fixtures/photo.jpg?sizes=200px&img';
import type { ImageAsset } from './ImageAsset.js';
import Picture from './Picture.vue';

declare module 'vitest/browser' {
    interface BrowserCommands {
        emulateReducedMotion: (reducedMotion: 'reduce' | null) => Promise<void>;
    }
}

/** Pushes the picture far below the viewport, where Chromium does not fetch a lazy image until it is scrolled to. */
const BELOW_THE_FOLD = { marginTop: '10000px', width: '200px', height: '150px' };

/** The photo with every URL pointing at a file that does not exist. */
const missingPhoto: ImageAsset = {
    ...photo,
    sources: photo.sources.map(source => ({ ...source, srcset: '/missing/photo.avif 200w' })),
    fallback: { ...photo.fallback, src: '/missing/photo.jpg', srcset: '/missing/photo.jpg 200w' },
};

let uncachedCount = 0;

/** The image under URLs no earlier test has loaded, so it cannot come from the browser's memory cache. */
function uncached(image: ImageAsset): ImageAsset {
    const query = `?uncached=${++uncachedCount}`;
    const srcset = (value: string) => value.replace(/(\S+)( \d+w)/g, `$1${query}$2`);
    return {
        ...image,
        sources: image.sources.map(source => ({ ...source, srcset: srcset(source.srcset) })),
        fallback: { ...image.fallback, src: image.fallback.src + query, srcset: srcset(image.fallback.srcset) },
    };
}

describe('Picture', () => {
    test('paints the thumbnail while the image is still loading, with the image transparent', async () => {
        const { container } = await render(Picture, {
            props: { image: uncached(photo) },
            attrs: { style: BELOW_THE_FOLD },
        });

        const { thumbnail, img } = getParts(container);
        expect(getComputedStyle(thumbnail).backgroundImage).toBe(`url("${photo.thumbnail}")`);
        expect(img.complete).toBe(false);
        expect(getComputedStyle(img).opacity).toBe('0');
    });

    test('fades the image in over 200 ms once it loads', async () => {
        const screen = await render(Picture, {
            props: { image: uncached(photo) },
            attrs: { style: BELOW_THE_FOLD },
        });

        const { root, img } = getParts(screen.container);
        expect(getComputedStyle(img).opacity).toBe('0');
        root.scrollIntoView();
        await expect.poll(() => screen.emitted('load')).toHaveLength(1);

        const style = getComputedStyle(img);
        expect(style.transitionProperty).toBe('opacity');
        expect(style.transitionDuration).toBe('0.2s');
        expect(style.transitionTimingFunction).toBe('ease-out');
        await expect.poll(() => getComputedStyle(img).opacity).toBe('1');
    });

    test('loads without a fade under prefers-reduced-motion', async () => {
        await commands.emulateReducedMotion('reduce');
        onTestFinished(() => commands.emulateReducedMotion(null));

        const screen = await render(Picture, {
            props: { image: uncached(photo) },
            attrs: { style: BELOW_THE_FOLD },
        });

        const { root, img } = getParts(screen.container);
        expect(getComputedStyle(img).opacity).toBe('0');
        root.scrollIntoView();
        await expect.poll(() => screen.emitted('load')).toHaveLength(1);

        expect(getComputedStyle(img).transitionDuration).toBe('0s');
        expect(getComputedStyle(img).opacity).toBe('1');
    });

    test('keeps the thumbnail and hides the broken image when it fails to load', async () => {
        const screen = await render(Picture, {
            props: { image: missingPhoto, loading: 'eager' },
        });

        await expect.poll(() => screen.emitted('error')).toHaveLength(1);
        const { thumbnail, img } = getParts(screen.container);
        expect(getComputedStyle(img).opacity).toBe('0');
        expect(getComputedStyle(thumbnail).backgroundImage).toBe(`url("${photo.thumbnail}")`);
    });

    test('fades in again when the image changes', async () => {
        const screen = await render(Picture, {
            props: { image: uncached(photo), loading: 'eager' },
        });
        await expect.poll(() => screen.emitted('load')).toHaveLength(1);
        const { img } = getParts(screen.container);
        await expect.poll(() => getComputedStyle(img).opacity).toBe('1');

        await screen.rerender({ image: uncached(opaque) });
        expect(getComputedStyle(img).opacity).toBe('0');

        await expect.poll(() => screen.emitted('load')).toHaveLength(2);
        expect(getComputedStyle(img).transitionDuration).toBe('0.2s');
        await expect.poll(() => getComputedStyle(img).opacity).toBe('1');
    });

    test('server-renders the image visible, behind an aria-hidden thumbnail that is no image', async () => {
        const html = await renderToString(createSSRApp({ render: () => h(Picture, { image: photo, alt: 'A photo' }) }));
        const container = mountHtml(html);

        const { thumbnail, img } = getParts(container);
        expect(container.querySelectorAll('img')).toHaveLength(1);
        expect(thumbnail.getAttribute('aria-hidden')).toBe('true');
        expect(thumbnail.getAttribute('role')).toBeNull();
        // Before any script runs, the image is opaque and not transitioning.
        expect(img.getAttribute('style') ?? '').not.toContain('opacity');
        expect(getComputedStyle(img).opacity).toBe('1');
        expect(getComputedStyle(img).transitionDuration).toBe('0s');
    });

    test('shows an image that loaded before hydration at once, without a fade', async () => {
        const html = await renderToString(
            createSSRApp({ render: () => h(Picture, { image: photo, loading: 'eager' }) }),
        );
        const container = mountHtml(html);
        const { img } = getParts(container);
        await expect.poll(() => img.complete && img.naturalWidth > 0).toBe(true);

        const app = createSSRApp({ render: () => h(Picture, { image: photo, loading: 'eager' }) });
        app.mount(container);
        onTestFinished(() => app.unmount());

        const hydrated = getParts(container).img;
        expect(hydrated).toBe(img);
        expect(getComputedStyle(hydrated).opacity).toBe('1');
        expect(getComputedStyle(hydrated).transitionDuration).toBe('0s');
    });

    test('passes alt, loading, fetchpriority, sizes, object position, class and style through', async () => {
        const { container } = await render(Picture, {
            props: { image: photo, alt: 'A photo', fetchpriority: 'high', sizes: '50vw', objectPosition: 'left top' },
            attrs: { class: 'hero', style: { width: '120px', height: '90px' } },
        });

        const { root, thumbnail, img } = getParts(container);
        expect(img.alt).toBe('A photo');
        expect(img.getAttribute('loading')).toBe('lazy');
        expect(img.getAttribute('fetchpriority')).toBe('high');
        expect(img.getAttribute('sizes')).toBe('50vw');
        expect(img.getAttribute('src')).toBe(photo.fallback.src);
        expect(img.getAttribute('srcset')).toBe(photo.fallback.srcset);
        expect(img.getAttribute('width')).toBe(String(photo.width));
        expect(img.getAttribute('height')).toBe(String(photo.height));
        const sources = [...container.querySelectorAll('source')];
        expect(sources.map(source => [source.type, source.srcset, source.sizes])).toEqual(
            photo.sources.map(source => [source.type, source.srcset, '50vw']),
        );
        expect(getComputedStyle(img).objectPosition).toBe('0% 0%');
        expect(getComputedStyle(thumbnail).backgroundPosition).toBe('0% 0%');

        expect(root.classList).toContain('hero');
        expect(root.getBoundingClientRect()).toMatchObject({ width: 120, height: 90 });
        expect(img.getBoundingClientRect()).toMatchObject({ width: 120, height: 90 });
    });

    test('defaults to the sizes the image was imported with', async () => {
        const { container } = await render(Picture, { props: { image: photo } });

        const { img } = getParts(container);
        expect(img.alt).toBe('');
        expect(img.getAttribute('sizes')).toBe('200px');
        expect(img.hasAttribute('fetchpriority')).toBe(false);
        expect(getComputedStyle(img).objectPosition).toBe('50% 50%');
    });
});

function mountHtml(html: string) {
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.append(container);
    onTestFinished(() => container.remove());
    return container;
}

function getParts(container: Element) {
    expect(container.children).toHaveLength(1);
    const root = container.querySelector<HTMLSpanElement>(':scope > span');
    const thumbnail = root?.querySelector<HTMLSpanElement>(':scope > span[aria-hidden="true"]');
    const img = root?.querySelector<HTMLImageElement>('picture > img');
    expect(root).toBeInstanceOf(HTMLSpanElement);
    expect(thumbnail).toBeInstanceOf(HTMLSpanElement);
    expect(img).toBeInstanceOf(HTMLImageElement);
    return { root: root!, thumbnail: thumbnail!, img: img! };
}
