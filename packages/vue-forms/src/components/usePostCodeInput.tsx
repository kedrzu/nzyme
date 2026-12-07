import type { CountryCode } from '@nzyme/i18n/Country.js';
import { assignProps } from '@nzyme/utils/assignProps.js';
import { defineProps } from '@nzyme/vue-utils/defineProps.js';
import { useProps } from '@nzyme/vue-utils/useProps.js';
import type { FactoryArg } from 'imask';
import { computed, h } from 'vue';
import type { InputHTMLAttributes, PropType } from 'vue';
import { IMaskComponent } from 'vue-imask';

import { defineFormField } from './defineFormField.js';

const DEFAULT_MASK = /^[\w\s-]+$/;

const fieldDef = defineFormField<string>();
const POST_CODE_PROPS = defineProps({
    ...fieldDef.props,
    country: String as PropType<CountryCode>,
    label: String,
    placeholder: String,
    tabindex: Number,
});

/**
 * Creates a post code input component with country-specific formatting.
 * Uses IMask for input masking and formatting.
 */
export const usePostCodeInput = assignProps(setupPostCodeInput, {
    props: POST_CODE_PROPS,
    emits: fieldDef.emits,
});

/**
 * Sets up a post code input with country-specific formatting.
 *
 * @__NO_SIDE_EFFECTS__
 */
function setupPostCodeInput() {
    const props = useProps(POST_CODE_PROPS);
    const field = fieldDef.create({ props });

    const mask = computed(() => getPostCodeMask(props.country?.toUpperCase() as CountryCode | undefined));

    return {
        field,
        PostCodeInput,
    };

    function PostCodeInput(attrs: InputHTMLAttributes) {
        return (
            // Keyed by the country, which picks the mask: IMask does not apply a changed mask
            // to a mounted input
            <IMaskComponent
                aria-label={props.label}
                aria-readonly={props.readonly}
                aria-required={props.required}
                autocomplete="postal-code"
                disabled={props.disabled}
                inputmode="text"
                key={props.country}
                lazy={true}
                mask={mask.value}
                name="postal-code"
                onBlur={field.inputAttrs.onBlur}
                onFocus={field.inputAttrs.onFocus}
                onUpdate:value={onInput}
                placeholder={props.placeholder}
                readonly={props.readonly}
                tabindex={props.tabindex}
                value={field.value ?? ''}
                {...attrs}
            />
        );
    }

    function onInput(value: string) {
        field.value = value && value.trim() !== '' ? value : null;
    }
}

/**
 * The mask of a country's postal codes; a loose one for a country without its own.
 * US is two masks IMask picks between, not `00000[-0000]`: there the optional block's `-` is inserted by any character
 * typed after the fifth digit, so the trailing space autofill leaves would end the value in a dangling `-`.
 *
 * @__NO_SIDE_EFFECTS__
 */
function getPostCodeMask(country: CountryCode | undefined): FactoryArg {
    switch (country) {
        case 'PL':
            return '00-000';
        case 'DE':
            return '00000';
        case 'US':
            return [{ mask: '00000' }, { mask: '00000-0000' }];
        default:
            return DEFAULT_MASK;
    }
}
