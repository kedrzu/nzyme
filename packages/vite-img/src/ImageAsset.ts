/** A responsive image produced by the `?img` import: every encoded variant plus a blurred inline preview. */
export interface ImageAsset {
    /** Intrinsic width in px, or the fixed width of a `size=` import. */
    readonly width: number;
    /** Intrinsic height in px, or the fixed height of a `size=` import. */
    readonly height: number;
    /** The `sizes` attribute of the import, `100vw` by default. */
    readonly sizes: string;
    /** Modern formats, best first; empty for a fixed-size import. */
    readonly sources: readonly { readonly type: 'image/avif' | 'image/webp'; readonly srcset: string }[];
    /** The format every browser decodes; `src` is its widest variant. */
    readonly fallback: { readonly type: string; readonly src: string; readonly srcset: string };
    /** A tiny `data:image/webp;base64,…` preview, about 16 px wide. */
    readonly thumbnail: string;
}
