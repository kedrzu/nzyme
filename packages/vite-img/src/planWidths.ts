const MIN_VIEWPORT = 320;
const MAX_VIEWPORT = 2560;
const DEVICE_PIXEL_RATIOS = [1, 2, 3] as const;
const LADDER_STEP = 1.25;

/** A length linear in the viewport width: `vw` percent of it plus `px`. */
interface Linear {
    vw: number;
    px: number;
}

/** A length: one linear term, or the `min`/`max` of several (the normal form of `min()`/`max()` with `calc()` around it). */
interface Length {
    op: 'min' | 'max' | undefined;
    args: Linear[];
}

type Value = { scalar: number } | { length: Length };

interface Range {
    from: number;
    to: number;
}

/**
 * Plans the widths to encode for an image shown with the given `sizes` attribute.
 *
 * Each entry's slot width is evaluated over the viewports its media condition leaves it (first match wins).
 * A constant slot needs exactly its 1x, 2x and 3x widths; a fluid one a ladder (step x1.25) from its smallest
 * to its largest need. Widths are capped at `sourceWidth`, which ends the list when anything needs it.
 * Without `sizes` the ladder covers every viewport from 320 to 2560 px.
 *
 * @param sizes - The `sizes` attribute, if any.
 * @param sourceWidth - The source image width in px.
 * @returns Ascending, distinct widths in px.
 * @throws Error naming the entry when `sizes` cannot be parsed.
 * @util
 */
export function planWidths(sizes: string | undefined, sourceWidth: number): number[] {
    const needed = sizes === undefined ? ladder(MIN_VIEWPORT, MAX_VIEWPORT) : planSizes(sizes);
    return [...new Set(needed.map(width => Math.max(1, Math.min(width, sourceWidth))))].toSorted((a, b) => a - b);
}

function planSizes(sizes: string): number[] {
    const claimed: Range[] = [];
    const needed: number[] = [];

    for (const entry of splitTopLevel(sizes, ',')) {
        try {
            const { condition, length } = splitEntry(entry);
            const slot = parseLength(length);
            const claim = parseCondition(condition);

            const pieces = subtract(claim, claimed).map(clampRange);
            claimed.push(claim);

            const widths = pieces.flatMap(range => extremes(slot, range));
            if (widths.length === 0) {
                continue;
            }
            const smallest = Math.min(...widths);
            const largest = Math.max(...widths);
            if (smallest <= 0) {
                throw new Error(`the slot is ${smallest}px wide at some viewport, it must stay above 0`);
            }
            if (smallest === largest) {
                needed.push(...DEVICE_PIXEL_RATIOS.map(ratio => Math.round(smallest * ratio)));
            } else {
                needed.push(...ladder(smallest, largest * Math.max(...DEVICE_PIXEL_RATIOS)));
            }
        } catch (error) {
            throw new Error(
                `Invalid sizes entry "${entry}": ${error instanceof Error ? error.message : String(error)}`,
                {
                    cause: error,
                },
            );
        }
    }

    return needed;
}

/** Whole-px widths from `from` growing by x1.25 until `to`, which is the last. */
function ladder(from: number, to: number): number[] {
    const widths: number[] = [];
    for (let width = from; width < to; width *= LADDER_STEP) {
        widths.push(Math.round(width));
    }
    widths.push(Math.round(to));
    return widths;
}

function splitEntry(entry: string): { condition: string; length: string } {
    const tokens = splitTopLevel(entry, ' ');
    const length = tokens.pop();
    if (length === undefined) {
        throw new Error('empty entry');
    }
    return { condition: tokens.join(' '), length };
}

/** Splits at `separator` outside parentheses, dropping empty parts. */
function splitTopLevel(text: string, separator: ',' | ' '): string[] {
    const parts: string[] = [];
    let depth = 0;
    let current = '';
    for (const char of text) {
        if (char === '(') {
            depth++;
        } else if (char === ')') {
            depth--;
        }
        const splits = depth === 0 && (separator === ',' ? char === ',' : /\s/.test(char));
        if (splits) {
            parts.push(current);
            current = '';
        } else {
            current += char;
        }
    }
    parts.push(current);
    return parts.map(part => part.trim()).filter(part => part !== '');
}

/** The integer viewport widths a media condition matches; no condition matches all of them. */
function parseCondition(condition: string): Range {
    const range: Range = { from: 0, to: Infinity };
    if (condition === '') {
        return range;
    }
    for (const part of condition.split(/\s+and\s+/i)) {
        const match = /^\(\s*(min|max)-width\s*:\s*(\d+(?:\.\d+)?)px\s*\)$/i.exec(part.trim());
        if (!match) {
            throw new Error(`unsupported media condition "${part.trim()}"`);
        }
        const value = Number(match[2]);
        if (match[1]?.toLowerCase() === 'min') {
            range.from = Math.max(range.from, Math.ceil(value));
        } else {
            range.to = Math.min(range.to, Math.floor(value));
        }
    }
    return range;
}

/** The parts of `range` that no earlier range claimed. */
function subtract(range: Range, claimed: Range[]): Range[] {
    let pieces: Range[] = [range];
    for (const taken of claimed) {
        pieces = pieces.flatMap(piece => {
            if (taken.to < piece.from || taken.from > piece.to) {
                return [piece];
            }
            const rest: Range[] = [];
            if (taken.from > piece.from) {
                rest.push({ from: piece.from, to: taken.from - 1 });
            }
            if (taken.to < piece.to) {
                rest.push({ from: taken.to + 1, to: piece.to });
            }
            return rest;
        });
    }
    return pieces;
}

function clampRange(range: Range): Range {
    const clamp = (value: number): number => Math.min(MAX_VIEWPORT, Math.max(MIN_VIEWPORT, value));
    return { from: clamp(range.from), to: clamp(range.to) };
}

function evaluate(linear: Linear, viewport: number): number {
    return (linear.vw * viewport) / 100 + linear.px;
}

/** The slot widths at the range bounds and at every point where `min()`/`max()` switches term. */
function extremes(length: Length, range: Range): number[] {
    const viewports = [range.from, range.to];
    for (const [index, a] of length.args.entries()) {
        for (const b of length.args.slice(index + 1)) {
            if (a.vw !== b.vw) {
                const crossing = ((b.px - a.px) * 100) / (a.vw - b.vw);
                if (crossing > range.from && crossing < range.to) {
                    viewports.push(crossing);
                }
            }
        }
    }
    return viewports.map(viewport => {
        const widths = length.args.map(linear => evaluate(linear, viewport));
        return length.op === 'max' ? Math.max(...widths) : length.op === 'min' ? Math.min(...widths) : (widths[0] ?? 0);
    });
}

function parseLength(text: string): Length {
    const parser = new LengthParser(text);
    const value = parser.parse();
    if ('length' in value) {
        return value.length;
    }
    if (value.scalar === 0) {
        return { op: undefined, args: [{ vw: 0, px: 0 }] };
    }
    throw new Error(`"${text}" is not a length`);
}

const TOKEN = /\s*(\d*\.?\d+(?:px|vw)?|[a-z]+\(|[()+\-*/,])/iy;

/** A recursive-descent parser of a `sizes` length: `px`, `vw`, `calc()`, `min()` and `max()`. */
class LengthParser {
    private readonly tokens: string[] = [];
    private position = 0;

    constructor(private readonly text: string) {
        TOKEN.lastIndex = 0;
        let consumed = 0;
        while (consumed < text.length && text.slice(consumed).trim() !== '') {
            TOKEN.lastIndex = consumed;
            const match = TOKEN.exec(text);
            if (!match?.[1]) {
                throw new Error(`cannot read "${text.slice(consumed).trim()}"`);
            }
            this.tokens.push(match[1].toLowerCase());
            consumed = TOKEN.lastIndex;
        }
    }

    parse(): Value {
        const value = this.expression();
        if (this.position < this.tokens.length) {
            throw new Error(`unexpected "${this.tokens[this.position]}" in "${this.text}"`);
        }
        return value;
    }

    private expression(): Value {
        let value = this.term();
        for (let sign = this.sign(); sign !== 0; sign = this.sign()) {
            this.position++;
            value = add(value, scale(this.term(), sign));
        }
        return value;
    }

    private sign(): number {
        const token = this.tokens[this.position];
        return token === '+' ? 1 : token === '-' ? -1 : 0;
    }

    private term(): Value {
        let value = this.factor();
        for (
            let token = this.tokens[this.position];
            token === '*' || token === '/';
            token = this.tokens[this.position]
        ) {
            this.position++;
            const operand = this.factor();
            if (token === '*') {
                value = multiply(value, operand);
            } else if ('scalar' in operand && operand.scalar !== 0) {
                value = scale(value, 1 / operand.scalar);
            } else {
                throw new Error('can only divide by a non-zero number');
            }
        }
        return value;
    }

    private factor(): Value {
        const token = this.tokens[this.position++];
        if (token === undefined) {
            throw new Error(`"${this.text}" ends early`);
        }
        if (token === '-') {
            return scale(this.factor(), -1);
        }
        if (token === '(' || token === 'calc(') {
            const value = this.expression();
            this.expect(')');
            return value;
        }
        if (token === 'min(' || token === 'max(') {
            const args = [this.expression()];
            while (this.tokens[this.position] === ',') {
                this.position++;
                args.push(this.expression());
            }
            this.expect(')');
            return combine(token === 'min(' ? 'min' : 'max', args);
        }
        const number = /^(\d*\.?\d+)(px|vw)?$/.exec(token);
        if (!number?.[1]) {
            throw new Error(`unsupported "${token}"`);
        }
        const amount = Number(number[1]);
        if (number[2] === 'px') {
            return { length: { op: undefined, args: [{ vw: 0, px: amount }] } };
        }
        if (number[2] === 'vw') {
            return { length: { op: undefined, args: [{ vw: amount, px: 0 }] } };
        }
        return { scalar: amount };
    }

    private expect(token: string): void {
        if (this.tokens[this.position++] !== token) {
            throw new Error(`expected "${token}" in "${this.text}"`);
        }
    }
}

function add(a: Value, b: Value): Value {
    if ('scalar' in a && 'scalar' in b) {
        return { scalar: a.scalar + b.scalar };
    }
    if ('scalar' in a || 'scalar' in b) {
        throw new Error('cannot add a number to a length');
    }
    if (a.length.op !== undefined && b.length.op !== undefined) {
        throw new Error('cannot add two min()/max() terms');
    }
    const [multi, single] = a.length.op === undefined ? [b.length, a.length] : [a.length, b.length];
    const [term] = single.args;
    if (!term) {
        throw new Error('empty length');
    }
    return {
        length: {
            op: multi.op,
            args: multi.args.map(arg => ({ vw: arg.vw + term.vw, px: arg.px + term.px })),
        },
    };
}

function scale(value: Value, factor: number): Value {
    if ('scalar' in value) {
        return { scalar: value.scalar * factor };
    }
    const { op, args } = value.length;
    return {
        length: {
            op: factor < 0 ? (op === 'min' ? 'max' : op === 'max' ? 'min' : op) : op,
            args: args.map(arg => ({ vw: arg.vw * factor, px: arg.px * factor })),
        },
    };
}

function multiply(a: Value, b: Value): Value {
    if ('scalar' in a && 'scalar' in b) {
        return { scalar: a.scalar * b.scalar };
    }
    if ('scalar' in a) {
        return scale(b, a.scalar);
    }
    if ('scalar' in b) {
        return scale(a, b.scalar);
    }
    throw new Error('cannot multiply two lengths');
}

function combine(op: 'min' | 'max', values: Value[]): Value {
    const args: Linear[] = [];
    for (const value of values) {
        if ('scalar' in value) {
            throw new Error(`${op}() takes lengths`);
        }
        if (value.length.op !== undefined && value.length.op !== op) {
            throw new Error('nested min()/max() of different kinds is not supported');
        }
        args.push(...value.length.args);
    }
    return { length: { op, args } };
}
