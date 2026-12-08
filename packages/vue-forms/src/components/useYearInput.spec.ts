/// <reference types="@vitest/browser-playwright" />
import { LanguageContext } from '@nzyme/i18n/LanguageContext.js';
import { createContainer } from '@nzyme/vue-ioc/createContainer.js';
import { IocPlugin } from '@nzyme/vue-ioc/IocPlugin.js';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { cdp, page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, ref } from 'vue';

import { useYearInput } from './useYearInput.jsx';

type Picker = 'auto' | 'select' | 'text';

/** A year field built on `useYearInput`, bound to a shared ref and reporting focus and blur. */
const YearField = defineComponent({
    inheritAttrs: false,
    props: useYearInput.props,
    emits: useYearInput.emits,
    setup(_, { attrs }) {
        const { field, picker, YearInput } = useYearInput();
        return () =>
            h('div', [
                h('span', { 'data-testid': 'picker' }, picker.value),
                h(YearInput, attrs),
                h('span', { 'data-testid': 'focused' }, String(field.focused)),
                h('span', { 'data-testid': 'value' }, String(field.value)),
            ]);
    },
});

async function setCoarse(enabled: boolean) {
    await cdp().send('Emulation.setTouchEmulationEnabled', enabled ? { enabled, maxTouchPoints: 5 } : { enabled });
}

beforeEach(() => setCoarse(false));
afterEach(() => setCoarse(false));

describe('useYearInput', () => {
    describe('select mode', () => {
        test('lists an empty option first, then max down to min', async () => {
            await renderYear({ picker: 'select', min: 2020, max: 2023 });

            const options = page.getByRole('combobox', { name: 'Year' }).element().querySelectorAll('option');
            expect([...options].map(option => option.textContent)).toEqual(['', '2023', '2022', '2021', '2020']);
        });

        test('writes a number when a year is chosen and null for the empty option', async () => {
            const { value } = await renderYear({ picker: 'select', min: 2020, max: 2023 });
            const select = page.getByRole('combobox', { name: 'Year' });

            await select.selectOptions('2021');
            expect(value.value).toBe(2021);

            await select.selectOptions('');
            expect(value.value).toBeNull();
        });

        test('shows the field value as the selected year', async () => {
            const { value } = await renderYear({ picker: 'select', min: 2020, max: 2023 }, 2022);
            const select = page.getByRole('combobox', { name: 'Year' });
            await expect.element(select).toHaveValue('2022');

            value.value = 2020;
            await expect.element(select).toHaveValue('2020');
        });

        test('keeps the shown year when read-only', async () => {
            const { value } = await renderYear({ picker: 'select', min: 2020, max: 2023, readonly: true }, 2022);
            const select = page.getByRole('combobox', { name: 'Year' });
            await expect.element(select).toHaveAttribute('aria-readonly', 'true');

            await select.selectOptions('2021');

            await expect.element(select).toHaveValue('2022');
            expect(value.value).toBe(2022);
        });
    });

    describe('text mode', () => {
        test('shows the typed text as typed, keeping digits only', async () => {
            const { value } = await renderYear({ picker: 'text', min: 1900, max: 2100 });
            const input = page.getByRole('textbox', { name: 'Year' });

            await input.fill('0');
            await expect.element(input).toHaveValue('0');
            expect(value.value).toBe(0);

            await input.fill('20a4');
            await expect.element(input).toHaveValue('204');
            expect(value.value).toBe(204);
        });

        test('shows the year the typed digits mean ("0202" becomes 202)', async () => {
            const { value } = await renderYear({ picker: 'text', min: 1900, max: 2100 });
            const input = page.getByRole('textbox', { name: 'Year' });

            await input.fill('0202');

            await expect.element(input).toHaveValue('202');
            expect(value.value).toBe(202);
        });

        test('writes null when the text is emptied', async () => {
            const { value } = await renderYear({ picker: 'text', min: 1900, max: 2100 }, 1999);
            const input = page.getByRole('textbox', { name: 'Year' });
            await expect.element(input).toHaveValue('1999');

            await input.fill('');

            expect(value.value).toBeNull();
        });

        test('updates the text when the value changes from outside', async () => {
            const { value } = await renderYear({ picker: 'text', min: 1900, max: 2100 }, 1999);
            const input = page.getByRole('textbox', { name: 'Year' });

            value.value = 2001;
            await expect.element(input).toHaveValue('2001');

            value.value = null;
            await expect.element(input).toHaveValue('');
        });

        test('is a numeric-keyboard text input with autocomplete off', async () => {
            await renderYear({ picker: 'text', min: 1900, max: 2100 });
            const input = page.getByRole('textbox', { name: 'Year' });

            await expect.element(input).toHaveAttribute('inputmode', 'numeric');
            await expect.element(input).toHaveAttribute('maxlength', '4');
            await expect.element(input).toHaveAttribute('autocomplete', 'off');
        });
    });

    describe('auto picker', () => {
        test('picks select on a coarse pointer and follows a change of it', async () => {
            await setCoarse(true);
            await renderYear({ picker: 'auto', min: 2020, max: 2023 });

            await expect.element(page.getByTestId('picker')).toHaveTextContent('select');
            await expect.element(page.getByRole('combobox', { name: 'Year' })).toBeInTheDocument();

            await setCoarse(false);
            await expect.element(page.getByTestId('picker')).toHaveTextContent('text');
            await expect.element(page.getByRole('textbox', { name: 'Year' })).toBeInTheDocument();
        });
    });

    describe('field and accessibility', () => {
        test.each<Picker>(['select', 'text'])('reports focus and blur to the field in %s mode', async picker => {
            await renderYear({ picker, min: 2020, max: 2023 });
            const control = page.getByRole(picker === 'select' ? 'combobox' : 'textbox', { name: 'Year' });

            // Tab in rather than click: on Linux a click opens the select's popup, which keeps the focus on Tab.
            await userEvent.tab();
            await expect.element(control).toHaveFocus();
            await expect.element(page.getByTestId('focused')).toHaveTextContent('true');

            await userEvent.tab();
            await expect.element(page.getByTestId('focused')).toHaveTextContent('false');
        });

        test.each<Picker>(['select', 'text'])(
            'is named by aria-labelledby over the label prop in %s mode',
            async picker => {
                await renderYear({ picker, min: 2020, max: 2023, label: 'Ignored', 'aria-labelledby': 'year-label' });

                await expect
                    .element(page.getByRole(picker === 'select' ? 'combobox' : 'textbox', { name: 'Surgery year' }))
                    .toBeInTheDocument();
            },
        );
    });
});

async function renderYear(
    attrs: { min: number; max: number; picker?: Picker } & Record<string, unknown>,
    initial: number | null = null,
) {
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
