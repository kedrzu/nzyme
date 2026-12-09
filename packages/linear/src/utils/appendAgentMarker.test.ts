import { parse, print } from 'graphql';
import { expect, mock, test } from 'bun:test';

import { appendAgentMarker } from './appendAgentMarker.js';
import type { AgentAuthor } from './appendAgentMarker.js';

const LINE = '\n\n🤖 AI agent writing on behalf of Ada Lovelace (claude-opus-5-5)';
const AUTHOR: AgentAuthor = { personName: 'Ada Lovelace', model: 'claude-opus-5-5' };

test('an inline comment body gets the marker line, printed back as an exact string', async () => {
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

test('text already holding the marker is left alone and costs no lookup', async () => {
    const resolveAuthor = mock(() => Promise.resolve(AUTHOR));
    const query = 'mutation($b: String!) { commentCreate(input: { issueId: "1", body: $b }) { success } }';
    const variables = { b: `Hi\n\n🤖 AI agent writing on behalf of Ada Lovelace` };

    const result = await appendAgentMarker({ query, variables, resolveAuthor });

    expect(result).toEqual({ query, variables });
    expect(resolveAuthor).not.toHaveBeenCalled();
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
        const resolveAuthor = mock(() => Promise.resolve(AUTHOR));

        const result = await appendAgentMarker({ query, variables, resolveAuthor });

        expect(result).toEqual({ query, variables });
        expect(resolveAuthor).not.toHaveBeenCalled();
    }
});

test('an issue created without a description gets the marker line alone as its description', async () => {
    const marker = LINE.trimStart();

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

test('without a model the marker names the person only; without an author nothing changes', async () => {
    const query = 'mutation($b: String!) { commentCreate(input: { issueId: "1", body: $b }) { success } }';

    const noModel = await appendAgentMarker({
        query,
        variables: { b: 'Hi' },
        resolveAuthor: () => Promise.resolve({ personName: 'Ada Lovelace' }),
    });
    const noAuthor = await appendAgentMarker({
        query,
        variables: { b: 'Hi' },
        resolveAuthor: () => Promise.resolve(undefined),
    });

    expect(noModel.variables).toEqual({ b: 'Hi\n\n🤖 AI agent writing on behalf of Ada Lovelace' });
    expect(noAuthor.variables).toEqual({ b: 'Hi' });
});

function mark(query: string, variables?: Record<string, unknown>) {
    return appendAgentMarker({ query, variables, resolveAuthor: () => Promise.resolve(AUTHOR) });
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
