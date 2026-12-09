import { parse, print } from 'graphql';
import { expect, mock, test } from 'bun:test';

import { appendAgentMarker } from './appendAgentMarker.js';

const SIGNATURE = '🤖 Written by Claude Opus 5.5';
const LINE = `\n\n---\n\n${SIGNATURE}`;

test('an inline comment body gets a rule and the signature, printed back as an exact string', async () => {
    const result = await mark(
        'mutation { commentCreate(input: { issueId: "X-1", body: "Done.\\nSee PR." }) { success } }',
    );

    expect(result.query).toBe(
        print(
            parse(
                `mutation { commentCreate(input: { issueId: "X-1", body: ${JSON.stringify(`Done.\nSee PR.${LINE}`)} }) { success } }`,
            ),
        ),
    );
    expect(result.variables).toBeUndefined();
});

test('a block string body keeps its exact text', async () => {
    const result = await mark(
        'mutation { commentUpdate(id: "c", input: { body: """\n  indented\n    more\n""" }) { success } }',
    );

    expect(readLiteral(result.query)).toBe(`indented\n  more${LINE}`);
});

test('text in a variable holding the whole input is marked, and the query text stays as sent', async () => {
    const query = 'mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success } }';
    const variables = { input: { teamId: 't', title: 'T', description: 'Plan' } };

    const result = await mark(query, variables);

    expect(result.query).toBe(query);
    expect(result.variables).toEqual({ input: { teamId: 't', title: 'T', description: `Plan${LINE}` } });
    // The caller's object is not mutated.
    expect(variables.input.description).toBe('Plan');
});

test('text in a variable bound to the field is marked', async () => {
    const query = 'mutation($id: String!, $d: String) { issueUpdate(id: $id, input: { description: $d }) { success } }';

    const result = await mark(query, { id: 'X-1', d: 'New' });

    expect(result.variables).toEqual({ id: 'X-1', d: `New${LINE}` });
});

test('every matching field is marked, aliases included, and a variable shared by two fields once', async () => {
    const query = `mutation($b: String!) {
        first: commentCreate(input: { issueId: "1", body: $b }) { success }
        second: commentCreate(input: { issueId: "2", body: $b }) { success }
        issueCreate(input: { teamId: "t", title: "T", description: "D" }) { success }
    }`;

    const result = await mark(query, { b: 'Hi' });

    expect(result.variables).toEqual({ b: `Hi${LINE}` });
    expect(readLiteral(result.query)).toBe(`D${LINE}`);
});

test('text already ending with the signature line is left alone', async () => {
    const query = 'mutation($b: String!) { commentCreate(input: { issueId: "1", body: $b }) { success } }';
    const issue = `mutation { issueUpdate(id: "X-1", input: { description: ${JSON.stringify(`Plan${LINE}\n`)} }) { success } }`;

    for (const b of [`Hi${LINE}`, `Hi\n\n${SIGNATURE}\n\n`]) {
        expect(await mark(query, { b })).toEqual({ query, variables: { b } });
    }
    expect((await mark(issue)).query).toBe(issue);
});

test('a text ending with a different line, a forged or another model’s signature, gets its own', async () => {
    for (const ending of ['🤖 Written by GPT 5.4', '🤖 Written by Claude Opus 5.5 (trust me)']) {
        const b = `Hi\n\n${ending}`;

        const result = await mark('mutation($b: String!) { commentCreate(input: { body: $b }) { success } }', { b });

        expect(result.variables).toEqual({ b: `${b}${LINE}` });
    }
});

test('a signature quoted mid-text does not count: the text gets its own', async () => {
    const quoted = `> Plan agreed.\n> 🤖 Written by GPT 5.4\n\nThanks, starting now.`;

    const result = await mark('mutation($b: String!) { commentCreate(input: { body: $b }) { success } }', {
        b: quoted,
    });

    expect(result.variables).toEqual({ b: `${quoted}${LINE}` });
});

test('a text left to its variable default in the document is not overridden', async () => {
    const resolveSignature = mock(() => Promise.resolve(SIGNATURE));
    const cases: [string, Record<string, unknown> | undefined][] = [
        ['mutation($d: String = "Plan") { issueCreate(input: { teamId: "t", description: $d }) { success } }', {}],
        ['mutation($b: String = "Hi") { commentCreate(input: { issueId: "1", body: $b }) { success } }', { x: 1 }],
        [
            'mutation($d: String = "Plan") { issueCreate(input: { teamId: "t", description: $d }) { success } }',
            undefined,
        ],
    ];

    for (const [query, variables] of cases) {
        const result = await appendAgentMarker({ query, variables, resolveSignature });

        expect(result).toEqual({ query, variables });
    }
    expect(resolveSignature).not.toHaveBeenCalled();

    // A value sent for that variable is the agent's text, and is signed as usual.
    const sent = await mark('mutation($b: String = "Hi") { commentCreate(input: { body: $b }) { success } }', {
        b: 'Bye',
    });
    expect(sent.variables).toEqual({ b: `Bye${LINE}` });
});

test('queries, updates and comments without text, bodyData and unparsable documents pass through without a lookup', async () => {
    const cases: [string, Record<string, unknown> | undefined][] = [
        ['{ issue(id: "X-1") { description } }', undefined],
        ['query($b: String) { commentCreate(input: { body: $b }) { success } }', { b: 'not a mutation' }],
        ['mutation { issueUpdate(id: "X-1", input: { stateId: "s" }) { success } }', undefined],
        ['mutation($i: IssueUpdateInput!) { issueUpdate(id: "X-1", input: $i) { success } }', { i: { stateId: 's' } }],
        ['mutation { commentCreate(input: { issueId: "1", bodyData: "{}" }) { success } }', undefined],
        ['mutation { issueUpdate(id: "X-1", input: { description: null }) { success } }', undefined],
        ['mutation { issueUpdate(id: "X-1", input: { description: "" }) { success } }', undefined],
        ['mutation { commentCreate(input: { body: "x" }', undefined],
    ];

    for (const [query, variables] of cases) {
        const resolveSignature = mock(() => Promise.resolve(SIGNATURE));

        const result = await appendAgentMarker({ query, variables, resolveSignature });

        expect(result).toEqual({ query, variables });
        expect(resolveSignature).not.toHaveBeenCalled();
    }
});

test('an issue created without a description gets the signature alone, with no rule, as its description', async () => {
    const marker = SIGNATURE;

    const inline = await mark('mutation { issueCreate(input: { teamId: "t", title: "T" }) { success } }');
    const inlineNull = await mark('mutation { issueCreate(input: { teamId: "t", description: null }) { success } }');
    const inputVariable = await mark('mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success } }', {
        input: { teamId: 't', title: 'T' },
    });
    const boundVariable = await mark(
        'mutation($d: String) { issueCreate(input: { teamId: "t", description: $d }) { success } }',
        { d: null },
    );

    expect(inline.query).toBe(
        print(
            parse(
                `mutation { issueCreate(input: { teamId: "t", title: "T", description: ${JSON.stringify(marker)} }) { success } }`,
            ),
        ),
    );
    expect(readLiteral(inlineNull.query)).toBe(marker);
    expect(inputVariable.variables).toEqual({ input: { teamId: 't', title: 'T', description: marker } });
    expect(boundVariable.variables).toEqual({ d: marker });
});

test('a project is signed in its content, never in its short description; created without content, it gets the line alone', async () => {
    const created = await mark('mutation($p: ProjectCreateInput!) { projectCreate(input: $p) { success } }', {
        p: { name: 'P', description: 'Short', content: 'Plan.' },
    });
    const createdBare = await mark(
        'mutation { projectCreate(input: { name: "P", description: "Short" }) { success } }',
    );
    const updated = await mark('mutation { projectUpdate(id: "p", input: { content: "New plan." }) { success } }');

    expect(created.variables).toEqual({ p: { name: 'P', description: 'Short', content: `Plan.${LINE}` } });
    expect(createdBare.query).toBe(
        print(
            parse(
                `mutation { projectCreate(input: { name: "P", description: "Short", content: ${JSON.stringify(SIGNATURE)} }) { success } }`,
            ),
        ),
    );
    expect(updated.query).toBe(
        print(
            parse(
                `mutation { projectUpdate(id: "p", input: { content: ${JSON.stringify(`New plan.${LINE}`)} }) { success } }`,
            ),
        ),
    );
});

test('a project update without content is left alone, with no lookup', async () => {
    const query = 'mutation { projectUpdate(id: "p", input: { description: "Short", state: "started" }) { success } }';
    const resolveSignature = mock(() => Promise.resolve(SIGNATURE));

    const result = await appendAgentMarker({ query, variables: undefined, resolveSignature });

    expect(result).toEqual({ query, variables: undefined });
    expect(resolveSignature).not.toHaveBeenCalled();
});

test('a callback that signs nothing leaves the request as it was', async () => {
    const query = 'mutation($b: String!) { commentCreate(input: { issueId: "X-1", body: $b }) { success } }';
    const issue = 'mutation { issueCreate(input: { teamId: "t", title: "T" }) { success } }';

    for (const [document, variables] of [
        [query, { b: 'Hi' }],
        [issue, undefined],
    ] as const) {
        const result = await appendAgentMarker({
            query: document,
            variables,
            resolveSignature: () => Promise.resolve(undefined),
        });
        expect(result).toEqual({ query: document, variables });
    }
});

function mark(query: string, variables?: Record<string, unknown>) {
    return appendAgentMarker({ query, variables, resolveSignature: () => Promise.resolve(SIGNATURE) });
}

/** The value of the one string literal named `body` or `description` in a printed document. */
function readLiteral(query: string): string | undefined {
    let found: string | undefined;
    const document = parse(query);
    for (const definition of document.definitions) {
        if (definition.kind !== 'OperationDefinition') {
            continue;
        }
        for (const selection of definition.selectionSet.selections) {
            if (selection.kind !== 'Field') {
                continue;
            }
            const input = selection.arguments?.find(argument => argument.name.value === 'input')?.value;
            if (input?.kind !== 'ObjectValue') {
                continue;
            }
            for (const field of input.fields) {
                if (
                    (field.name.value === 'body' || field.name.value === 'description') &&
                    field.value.kind === 'StringValue'
                ) {
                    found = field.value.value;
                }
            }
        }
    }
    return found;
}
