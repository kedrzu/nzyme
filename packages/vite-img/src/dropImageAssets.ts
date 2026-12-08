/** A raster image the build emits: every `?img` variant and any plain image import. */
const IMAGE_ASSET_RE = /\.(avif|webp|jpe?g|png|gif)$/i;

/** The part of Nuxt's client manifest this filter reads: each chunk's list of assets. */
export type ManifestAssets = Record<string, { assets?: string[] }>;

/**
 * Removes raster images from the assets of every chunk of Nuxt's client manifest, in place, as the `build:manifest`
 * hook expects. Nuxt renders a `<link rel="prefetch">` for every non-font asset a chunk imports
 * (`vue-bundle-renderer`), so a page importing a photo would prefetch every width and format of it, while the
 * browser must pick one variant from the `srcset` itself and a photo the viewport hides must not load at all.
 */
export function dropImageAssets(manifest: ManifestAssets): void {
    for (const chunk of Object.values(manifest)) {
        if (chunk.assets) {
            chunk.assets = chunk.assets.filter(asset => !IMAGE_ASSET_RE.test(asset));
        }
    }
}
