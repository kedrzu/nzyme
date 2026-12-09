# @nzyme/vite-img

Vite plugin importing images as responsive, cached assets, and the Vue `Picture` component rendering
them with a blurred inline preview.

```bash
bun add -D @nzyme/vite-img sharp
```

Add `@nzyme/vite-img/client` to `types` for the type of `?img` imports (an `ImageAsset`).

## Usage

```ts
// vite.config.ts
import { imgPlugin } from '@nzyme/vite-img';

export default defineConfig({
    plugins: [imgPlugin()],
});
```

```ts
import hero from './hero.jpg?sizes=(min-width: 1024px) 50vw, 100vw&img';

hero.sources; // [{ type: 'image/avif', srcset }, { type: 'image/webp', srcset }]
hero.fallback; // { type: 'image/jpeg', src, srcset }: PNG instead when the source has visible transparency
hero.thumbnail; // data:image/webp;base64,… about 16 px wide
```

`quality` sets the encode quality per format over the defaults (AVIF 50, WebP 75, JPEG 80):
`imgPlugin({ quality: { avif: 45, webp: 70 } })`. PNG is always lossless. A changed quality re-encodes, as the
settings are part of every cache key.

Every variant is a hashed Vite asset, never inlined; only the thumbnail is. Encoded variants are cached in
`cacheDir`, which the plugin adds to `server.fs.allow`. By default that is `.cache/nzyme-img` in the main checkout
of the Vite root's git clone, so every worktree shares one cache and an image is encoded once per machine
(gitignore `.cache`); outside git it is `node_modules/.cache/nzyme-img` of the root. A relative `cacheDir` is
resolved against the Vite root. Keep it out of `.git/`: Vite's default `server.fs.deny` refuses to serve anything
under it. Entries unused for 30 days are deleted at build or dev start, at most once a day.

## Nuxt

```ts
// nuxt.config.ts
export default defineNuxtConfig({
    modules: ['@nzyme/vite-img/nuxt'],
    nzymeImg: { quality: { webp: 70, jpeg: 70 } },
});
```

The module registers `imgPlugin` with its options (`quality`, `cacheDir`, the plugin's defaults otherwise) and adds
`@nzyme/vite-img/client` to the generated TypeScript config. It also removes raster images from
the assets of Nuxt's client manifest: Nuxt would otherwise render a `<link rel="prefetch">` for every width and
format of each image a page imports, while the browser must pick one variant from the `srcset` itself.

## Query

`img` is always the last query parameter:

- `photo.jpg?img` — every width of the default ladder (320 to 2560 px, step ×1.25), capped at the source width.
- `photo.jpg?sizes=(min-width: 1024px) 480px, 100vw&img` — the widths the `sizes` attribute needs at 1×, 2× and 3×.
- `photo.jpg?size=72x72&img` — one fixed size, cover-cropped about the centre.
- `photo.jpg?sizes=280px&aspect=14:9&img` — `aspect=<W>:<H>` cover-crops the source about the centre first; every
  variant and the thumbnail come from the crop, and `width`/`height` are the crop's. It combines with `sizes` (or
  the default ladder), not with `size`. Use it for a slot whose box has a fixed aspect unlike the source's, so no
  variant carries pixels the box hides.

## Widths from `sizes`

`planWidths(sizes, sourceWidth)` turns a `sizes` attribute into the widths to encode. Breakpoints come only
from the media conditions in `sizes`; there is no configuration.

- A `px` slot is fixed: exactly its 1×, 2× and 3× widths (`72px` gives 72, 144, 216).
- A `vw` slot is linear in the viewport, evaluated at the bounds of the viewport range its condition leaves
  (320 to 2560 px; an entry only gets what earlier entries did not claim). A fluid slot gets a ladder from its
  smallest to its largest needed width, step ×1.25.
- `calc()` of `vw` and `px` with `+` and `-`, and `min()`/`max()` of such terms, are supported; anything else throws.
- Every width is capped at the source width, which becomes the last entry when the slot needs it.

## `Picture`

```vue
<script setup lang="ts">
import Picture from '@nzyme/vite-img/Picture.vue';
import hero from './hero.jpg?sizes=(min-width: 1024px) 50vw, 100vw&img';
</script>

<template>
    <Picture :image="hero" alt="Hero" class="hero" />
</template>
```

Renders the inline thumbnail blurred, with a `<picture>` over it that fades in over 200 ms when it was not
yet loaded at mount (server-rendered HTML always shows the image). The caller's class sets the box; the image
covers it.

|Prop|Default|Meaning|
|-|-|-|
|`image`||The `ImageAsset` of a `?img` import|
|`alt`|`''`|Text alternative; empty for a decorative image|
|`sizes`||Overrides the `sizes` the image was imported with|
|`loading`|`lazy`|`lazy` or `eager`|
|`fetchpriority`||`high`, `low` or `auto`|
|`objectPosition`||CSS `object-position` of the image and its thumbnail|

It emits `load` and `error`.
