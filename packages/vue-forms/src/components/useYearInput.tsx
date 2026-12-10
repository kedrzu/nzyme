import { assignProps } from '@nzyme/utils/assignProps.js';
import { defineProps } from '@nzyme/vue-utils/defineProps.js';
import { useProps } from '@nzyme/vue-utils/useProps.js';
import { h } from 'vue';
import type { HTMLAttributes } from 'vue';

import { defineFormField } from './defineFormField.js';

const YEAR_FIELD = defineFormField<number | null>(Number);
const YEAR_PROPS = defineProps({
    ...YEAR_FIELD.props,
    label: String,
    name: String,
    tabindex: Number,
});

const YEAR_MAX_LENGTH = 4;

/** Year input composable: a four-digit text field on the numeric keypad, over one number field. */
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

    return {
        field,
        YearInput,
    };

    /** Renders the year's text input; `attrs` (id, class, aria) go onto it. */
    function YearInput(attrs: HTMLAttributes) {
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
                value={formatYear(field.value)}
            />
        );
    }

    function onType(event: Event) {
        const target = event.target as HTMLInputElement;
        const digits = target.value.replace(/\D/g, '').slice(0, YEAR_MAX_LENGTH);
        // The browser still holds the raw keystroke; put the cleaned text back.
        if (target.value !== digits) {
            target.value = digits;
        }
        field.value = parseYear(digits);
    }
}

function formatYear(year: number | null | undefined): string {
    return year == null ? '' : String(year);
}

function parseYear(digits: string): number | null {
    return digits === '' ? null : Number(digits);
}
