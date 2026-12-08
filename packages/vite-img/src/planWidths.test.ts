import { describe, expect, test } from 'bun:test';

import { planWidths } from './planWidths.js';

describe('planWidths', () => {
    test('a fixed px slot needs exactly its 1x, 2x and 3x widths', () => {
        expect(planWidths('72px', 4000)).toEqual([72, 144, 216]);
    });

    test('widths are capped at the source and the source width ends the list', () => {
        expect(planWidths('72px', 100)).toEqual([72, 100]);
        expect(planWidths('72px', 144)).toEqual([72, 144]);
    });

    test('a fluid slot gets a x1.25 ladder from its smallest to its largest need', () => {
        // 100vw over 320..2560 needs 320 (1x) to 7680 (3x); the source is 1536 wide.
        const widths = planWidths('100vw', 1536);
        expect(widths[0]).toBe(320);
        expect(widths.at(-1)).toBe(1536);
        expect(widths.slice(0, -1)).toEqual([320, 400, 500, 625, 781, 977, 1221, 1526]);
    });

    test('the ladder ends exactly at the largest need when the source is wider', () => {
        // 50vw over 320..2560 is 160..1280, times 1..3 is 160..3840.
        const widths = planWidths('50vw', 5000);
        expect(widths[0]).toBe(160);
        expect(widths.at(-1)).toBe(3840);
        for (let index = 1; index < widths.length - 1; index++) {
            expect(widths[index]! / widths[index - 1]!).toBeCloseTo(1.25, 1);
        }
    });

    test('a conditional vw entry is evaluated at the bounds of the viewports it matches', () => {
        // below 1024px: 100vw over 320..1023 (320..1023); from 1024px: fixed 480px.
        const widths = planWidths('(min-width: 1024px) 480px, 100vw', 5000);
        expect(widths[0]).toBe(320);
        expect(widths.at(-1)).toBe(3069);
        expect(widths).toContain(480);
        expect(widths).toContain(960);
        expect(widths).toContain(1440);
    });

    test('an earlier entry claims its viewports from later ones', () => {
        // `100vw` alone would reach 2560; here it is limited to 320..767.
        const widths = planWidths('(min-width: 768px) 400px, 100vw', 5000);
        expect(widths.at(-1)).toBe(767 * 3);
    });

    test('and-combined conditions bound both ends', () => {
        const widths = planWidths('(min-width: 600px) and (max-width: 800px) 50vw, 10px', 5000);
        // 50vw at 600..800 is 300..400, times 1..3 is 300..1200; 10px adds 10, 20, 30.
        expect(widths.slice(0, 3)).toEqual([10, 20, 30]);
        expect(widths).toContain(300);
        expect(widths.at(-1)).toBe(1200);
    });

    test('calc() of vw and px is linear', () => {
        // 100vw - 32px at 320..320 is 288 (single viewport range via max-width), fixed.
        expect(planWidths('(max-width: 320px) calc(100vw - 32px), 10px', 5000)).toEqual([10, 20, 30, 288, 576, 864]);
        const fluid = planWidths('calc(50vw + 10px)', 10000);
        expect(fluid[0]).toBe(170);
        expect(fluid.at(-1)).toBe(3870);
    });

    test('commas and spaces inside calc() do not split entries', () => {
        expect(planWidths('(min-width: 2560px) calc(10px + 20px), 5px', 5000)).toEqual([5, 10, 15, 30, 60, 90]);
    });

    test('min() and max() of linear terms are evaluated, including where they switch term', () => {
        // min(100vw, 600px): 320 up to 600 at 600px viewport, then constant 600 -> needs 320..600 times 1..3.
        const widths = planWidths('min(100vw, 600px)', 10000);
        expect(widths[0]).toBe(320);
        expect(widths.at(-1)).toBe(1800);
        const clamped = planWidths('max(100vw, 3000px)', 10000);
        expect(clamped).toEqual([3000, 6000, 9000]);
    });

    test('no sizes gives the default ladder 320..2560 capped at the source', () => {
        const widths = planWidths(undefined, 10000);
        expect(widths[0]).toBe(320);
        expect(widths.at(-1)).toBe(2560);
        expect(planWidths(undefined, 1000).at(-1)).toBe(1000);
    });

    test('results are ascending and distinct', () => {
        const widths = planWidths('(min-width: 1024px) 480px, 480px, 100vw', 700);
        expect(widths).toEqual([...new Set(widths)].toSorted((a, b) => a - b));
    });

    test.each([
        ['100em', '100em'],
        ['(orientation: portrait) 100vw, 50vw', '(orientation: portrait) 100vw'],
        ['100vw * 2vw', '100vw * 2vw'],
        ['calc(100vw +)', 'calc(100vw +)'],
        ['calc(100vw - 400px)', 'calc(100vw - 400px)'],
        ['min(100vw - 400px, 600px)', 'min(100vw - 400px, 600px)'],
        ['0', '0'],
    ])('unparseable sizes %s throws naming the entry', (sizes, entry) => {
        expect(() => planWidths(sizes, 1000)).toThrow(`Invalid sizes entry "${entry}"`);
    });
});
