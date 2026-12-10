/// <reference types="@vitest/browser-playwright" />
import { LanguageContext } from '@nzyme/i18n/LanguageContext.js';
import { createContainer } from '@nzyme/vue-ioc/createContainer.js';
import { IocPlugin } from '@nzyme/vue-ioc/IocPlugin.js';
import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, ref } from 'vue';

import { useYearInput } from './useYearInput.jsx';

/** A year field built on `useYearInput`, bound to a shared ref and reporting focus and blur. */
const YearField = defineComponent({
    inheritAttrs: false,
    props: useYearInput.props,
    emits: useYearInput.emits,
    setup(_, { attrs }) {
        const { field, YearInput } = useYearInput();
        return () =>
            h('div', [
                h(YearInput, attrs),
                h('span', { 'data-testid': 'focused' }, String(field.focused)),
                h('span', { 'data-testid': 'value' }, String(field.value)),
            ]);
    },
});

describe('useYearInput', () => {
    describe('typing', () => {
        test('shows the typed text as typed, keeping digits only', async () => {
            const { value } = await renderYear();
            const input = page.getByRole('textbox', { name: 'Year' });

            await input.fill('0');
            await expect.element(input).toHaveValue('0');
            expect(value.value).toBe(0);

            await input.fill('20a4');
            await expect.element(input).toHaveValue('204');
            expect(value.value).toBe(204);
        });

        test('shows the year the typed digits mean ("0202" becomes 202)', async () => {
            const { value } = await renderYear();
            const input = page.getByRole('textbox', { name: 'Year' });

            await input.fill('0202');

            await expect.element(input).toHaveValue('202');
            expect(value.value).toBe(202);
        });

        test('writes null when the text is emptied', async () => {
            const { value } = await renderYear({}, 1999);
            const input = page.getByRole('textbox', { name: 'Year' });
            await expect.element(input).toHaveValue('1999');

            await input.fill('');

            expect(value.value).toBeNull();
        });

        test('updates the text when the value changes from outside', async () => {
            const { value } = await renderYear({}, 1999);
            const input = page.getByRole('textbox', { name: 'Year' });

            value.value = 2001;
            await expect.element(input).toHaveValue('2001');

            value.value = null;
            await expect.element(input).toHaveValue('');
        });

        test('is a numeric-keyboard text input with autocomplete off', async () => {
            await renderYear();
            const input = page.getByRole('textbox', { name: 'Year' });

            await expect.element(input).toHaveAttribute('inputmode', 'numeric');
            await expect.element(input).toHaveAttribute('maxlength', '4');
            await expect.element(input).toHaveAttribute('autocomplete', 'off');
        });
    });

    describe('field and accessibility', () => {
        test('reports focus and blur to the field', async () => {
            await renderYear();
            const control = page.getByRole('textbox', { name: 'Year' });

            await userEvent.tab();
            await expect.element(control).toHaveFocus();
            await expect.element(page.getByTestId('focused')).toHaveTextContent('true');

            await userEvent.tab();
            await expect.element(page.getByTestId('focused')).toHaveTextContent('false');
        });

        test('is named by aria-labelledby over the label prop', async () => {
            await renderYear({ label: 'Ignored', 'aria-labelledby': 'year-label' });

            await expect.element(page.getByRole('textbox', { name: 'Surgery year' })).toBeInTheDocument();
        });
    });
});

async function renderYear(attrs: Record<string, unknown> = {}, initial: number | null = null) {
    const value = ref<number | null>(initial);
    const Host = defineComponent({
        setup() {
            return () => [
                h('span', { id: 'year-label' }, 'Surgery year'),
                h(YearField, {
                    label: 'Year',
                    ...attrs,
                    modelValue: value.value,
                    'onUpdate:modelValue': (next: number | null) => {
                        value.value = next;
                    },
                }),
            ];
        },
    });

    const container = createContainer();
    container.set(LanguageContext, () => 'en');

    await render(Host, { global: { plugins: [[IocPlugin, { container }]] } });
    return { value };
}
