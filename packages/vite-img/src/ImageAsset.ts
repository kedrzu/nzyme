/** A responsive image produced by the `?img` import: every encoded variant plus a blurred inline preview. */
export interface ImageAsset {
    /** Intrinsic width in px, or the fixed width of a `size=` import. */
    width: number;
    /** Intrinsic height in px, or the fixed height of a `size=` import. */
    height: number;
    /** The `sizes` attribute of the import, `100vw` by default. */
    sizes: string;
    /** Modern formats, best first; empty for a fixed-size import. */
    sources: { type: 'image/avif' | 'image/webp'; srcset: string }[];
    /** The format every browser decodes; `src` is its widest variant. */
    fallback: { type: string; src: string; srcset: string };
    /** A tiny `data:image/webp;base64,…` preview, about 16 px wide. */
    thumbnail: string;
}
