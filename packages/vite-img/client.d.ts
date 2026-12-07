declare module '*?img' {
    import type { ImageAsset } from '@nzyme/vite-img/ImageAsset.js';
    const image: ImageAsset;
    export default image;
}

declare module '*&img' {
    import type { ImageAsset } from '@nzyme/vite-img/ImageAsset.js';
    const image: ImageAsset;
    export default image;
}
