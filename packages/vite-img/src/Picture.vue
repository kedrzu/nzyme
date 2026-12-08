<script lang="ts" setup>
/**
 * Renders an `ImageAsset` (a `?img` import) as a responsive `<picture>` over its blurred inline thumbnail,
 * fading the full image in once it loads. The component imposes no size: the caller's class sets the box
 * and the image covers it.
 */
import { onMounted, ref, useTemplateRef, watch } from 'vue';

import type { ImageAsset } from './ImageAsset.js';

interface PictureProps {
  image: ImageAsset;
  /** Text alternative of the image; empty for a decorative one. */
  alt?: string;
  /** Overrides the `sizes` the image was imported with. */
  sizes?: string;
  loading?: 'lazy' | 'eager';
  fetchpriority?: 'high' | 'low' | 'auto';
  /** CSS `object-position` of the image, applied to the thumbnail too; centred by default. */
  objectPosition?: string;
}

/**
 * `initial` is the server-rendered state and keeps the image opaque, so a page without JS still shows it.
 * The image is hidden only once the client knows it is still loading (`pending`), and fades in from there.
 */
type PictureState = 'initial' | 'pending' | 'loaded' | 'done' | 'failed';

const props = withDefaults(defineProps<PictureProps>(), {
  alt: '',
  loading: 'lazy',
});
const emit = defineEmits<{
  load: [event: Event];
  error: [event: Event];
}>();

const img = useTemplateRef<HTMLImageElement>('img');
const state = ref<PictureState>('initial');

onMounted(syncState);
// A new image restarts the fade; `post` reads the element after its `src` changed.
watch(() => props.image, syncState, { flush: 'post' });

/** Settles the state from what the element already has: loaded (e.g. before hydration), broken, or neither. */
function syncState() {
  const element = img.value;
  if (!element?.complete) {
    state.value = 'pending';
  } else {
    state.value = element.naturalWidth > 0 ? 'done' : 'failed';
  }
}

function onLoad(event: Event) {
  // A load before mount (only possible before hydration) is already complete there: no fade.
  if (state.value === 'pending') {
    state.value = 'loaded';
  }
  emit('load', event);
}

function onError(event: Event) {
  state.value = 'failed';
  emit('error', event);
}
</script>

<template>
  <span :class="$style.picture">
    <span
      aria-hidden="true"
      :class="$style.picture_thumbnail"
      :style="{ backgroundImage: `url(${JSON.stringify(image.thumbnail)})`, backgroundPosition: objectPosition }"
    />
    <picture>
      <source
        v-for="source in image.sources"
        :key="source.type"
        :type="source.type"
        :srcset="source.srcset"
        :sizes="sizes ?? image.sizes"
      />
      <img
        ref="img"
        :class="$style.picture_image"
        :data-state="state"
        :loading="loading"
        :fetchpriority="fetchpriority"
        :alt="alt"
        :width="image.width"
        :height="image.height"
        :sizes="sizes ?? image.sizes"
        :srcset="image.fallback.srcset"
        :src="image.fallback.src"
        :style="{ objectPosition }"
        @load="onLoad"
        @error="onError"
      />
    </picture>
  </span>
</template>

<style module>
.picture {
  display: block;
  position: relative;
  overflow: hidden;
}

.picture_thumbnail {
  position: absolute;
  inset: 0;
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;
  /* Hides the pixels of the 16 px preview; the scale keeps the blur's faded edges outside the box. */
  filter: blur(20px);
  transform: scale(1.1);
}

.picture_image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.picture_image[data-state='pending'],
.picture_image[data-state='failed'] {
  opacity: 0;
}

@media (prefers-reduced-motion: no-preference) {
  .picture_image[data-state='loaded'] {
    transition: opacity 200ms ease-out;
  }
}
</style>
