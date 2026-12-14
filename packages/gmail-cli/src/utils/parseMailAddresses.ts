/** One address of a mail header: the display name, when it has one, and the address. */
export interface MailAddress {
    /** The display name as written, unquoted; `null` when the header gives the address alone. */
    name: string | null;
    address: string;
}

/**
 * The addresses of a `From`, `To` or `Cc` header: `Anna Kowalska <anna@example.com>, "Doe, John" <john@x.test>`.
 * Commas inside quotes or angle brackets do not split; an empty header has none.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function parseMailAddresses(header: string): MailAddress[] {
    const parts: string[] = [];
    let current = '';
    let quoted = false;
    let bracketed = false;
    for (const char of header) {
        if (char === '"' && !bracketed) {
            quoted = !quoted;
        } else if (char === '<' && !quoted) {
            bracketed = true;
        } else if (char === '>' && !quoted) {
            bracketed = false;
        } else if (char === ',' && !quoted && !bracketed) {
            parts.push(current);
            current = '';
            continue;
        }
        current += char;
    }
    parts.push(current);

    return parts.map(parseMailAddress).filter(address => address !== null);
}

function parseMailAddress(part: string): MailAddress | null {
    const match = /^\s*(.*?)\s*<([^>]*)>\s*$/.exec(part);
    if (match) {
        const name = (match[1] ?? '').replace(/^"(.*)"$/, '$1').trim();
        return { name: name || null, address: (match[2] ?? '').trim() };
    }

    const address = part.trim();
    return address ? { name: null, address } : null;
}
