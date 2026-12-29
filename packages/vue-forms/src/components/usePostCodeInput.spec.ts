/// <reference types="@vitest/browser-playwright" />
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, ref } from 'vue';

import { usePostCodeInput } from './usePostCodeInput.jsx';

const PostCodeField = defineComponent({
    props: usePostCodeInput.props,
    emits: usePostCodeInput.emits,
    setup() {
        const { PostCodeInput } = usePostCodeInput();
        return () => h(PostCodeInput);
    },
});

test('writes an empty string when the text is emptied, so a string field never holds null', async () => {
    const value = ref<string | null | undefined>('60607');
    await render(
        defineComponent({
            setup: () => () =>
                h(PostCodeField, {
                    label: 'ZIP code',
                    country: 'US',
                    modelValue: value.value,
                    'onUpdate:modelValue': (next: string | null | undefined) => {
                        value.value = next;
                    },
                }),
        }),
    );
    const input = page.getByRole('textbox', { name: 'ZIP code' });
    await expect.element(input).toHaveValue('60607');

    await input.fill('');

    await expect.poll(() => value.value).toBe('');
});
