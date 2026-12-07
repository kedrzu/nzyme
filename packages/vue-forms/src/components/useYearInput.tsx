import { useMediaQuery } from '@vueuse/core';
import { assignProps } from '@nzyme/utils/assignProps.js';
import { defineProps } from '@nzyme/vue-utils/defineProps.js';
import { useProps } from '@nzyme/vue-utils/useProps.js';
import { computed, h, ref, watch } from 'vue';
import type { HTMLAttributes, PropType } from 'vue';

import { defineFormField } from './defineFormField.js';

const YEAR_FIELD = defineFormField<number | null>(Number);
const YEAR_PROPS = defineProps({
    ...YEAR_FIELD.props,
    label: String,
    name: String,
    min: { type: Number, required: true },
    max: { type: Number, required: true },
    picker: { type: String as PropType<'auto' | 'select' | 'text'>, default: 'auto' },
    tabindex: Number,
});

const YEAR_MAX_LENGTH = 4;

/** Year input composable: a native select on touch devices, a four-digit text field elsewhere, over one number field. */
export const useYearInput = assignProps(setupYearInput, {
    props: YEAR_PROPS,
    emits: YEAR_FIELD.emits,
});

/**
 * @__NO_SIDE_EFFECTS__
 */
function setupYearInput() {
    const props = useProps(YEAR_PROPS);
    const field = YEAR_FIELD.create({ props });
    const coarsePointer = useMediaQuery('(pointer: coarse)');
    const text = ref(field.value == null ? '' : String(field.value));

    const picker = computed<'select' | 'text'>(() => {
        if (props.picker === 'auto') {
            return coarsePointer.value ? 'select' : 'text';
        }
        return props.picker;
    });

    const years = computed(() => {
        const result: number[] = [];
        for (let year = props.max; year >= props.min; year--) {
            result.push(year);
        }
        return result;
    });

    // An outside change shows as text, unless the typed text already means that value ("0202" and 202).
    watch(
        () => field.value,
        value => {
            if (parseYear(text.value) !== (value ?? null)) {
                text.value = value == null ? '' : String(value);
            }
        },
    );

    return {
        field,
        picker,
        YearInput,
    };

    /** Renders the control the picker resolved to; `attrs` (id, class, aria) go onto it. */
    function YearInput(attrs: HTMLAttributes) {
        return picker.value === 'select' ? renderSelect(attrs) : renderText(attrs);
    }

    function renderSelect(attrs: HTMLAttributes) {
        return (
            <select
                {...attrs}
                aria-label={props.label}
                aria-required={props.required}
                disabled={props.disabled}
                name={props.name}
                onBlur={field.inputAttrs.onBlur}
                onChange={onSelect}
                onFocus={field.inputAttrs.onFocus}
                tabindex={props.tabindex}
                value={field.value == null ? '' : String(field.value)}
            >
                <option value="" />
                {years.value.map(year => (
                    <option
                        key={year}
                        value={String(year)}
                    >
                        {year}
                    </option>
                ))}
            </select>
        );
    }

    function renderText(attrs: HTMLAttributes) {
        return (
            <input
                {...attrs}
                aria-label={props.label}
                aria-readonly={props.readonly}
                aria-required={props.required}
                autocomplete="off"
                disabled={props.disabled}
                inputmode="numeric"
                maxlength={YEAR_MAX_LENGTH}
                name={props.name}
                onBlur={field.inputAttrs.onBlur}
                onFocus={field.inputAttrs.onFocus}
                onInput={onType}
                readonly={props.readonly}
                tabindex={props.tabindex}
                type="text"
                value={text.value}
            />
        );
    }

    function onSelect(event: Event) {
        const target = event.target as HTMLSelectElement;
        field.value = parseYear(target.value);
    }

    function onType(event: Event) {
        const target = event.target as HTMLInputElement;
        const digits = target.value.replace(/\D/g, '').slice(0, YEAR_MAX_LENGTH);
        text.value = digits;
        // The browser still holds the raw keystroke; put the cleaned text back.
        if (target.value !== digits) {
            target.value = digits;
        }
        field.value = parseYear(digits);
    }
}

function parseYear(digits: string): number | null {
    return digits === '' ? null : Number(digits);
}
