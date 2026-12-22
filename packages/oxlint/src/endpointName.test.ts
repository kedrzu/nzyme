import { expect, test } from 'bun:test';

import { lineOf, linesOf, PLUGIN_PATH, useOxlintHarness } from './oxlintTestHarness.js';

const { lint } = useOxlintHarness({
    config: { jsPlugins: [PLUGIN_PATH], rules: { 'nzyme/endpoint-name': 'error' } },
    ruleCode: 'nzyme(endpoint-name)',
});

test('reports a name that does not end with the name of its constant', async () => {
    const source = `
export const ProductCreateEndpoint = defineEndpoint({
    name: 'ProductCreateCommand',
    input: Params,
});
export const ProductListEndpoint = defineEndpoint({
    name: 'ProductGet',
});
`;

    const diagnostics = await lint({ 'case.ts': source });

    expect(linesOf(diagnostics)).toEqual([
        lineOf(source, "name: 'ProductCreateCommand'"),
        lineOf(source, "name: 'ProductGet'"),
    ]);
    expect(diagnostics[0]?.message).toContain("Name it 'ProductCreate'");
});

test('accepts the name of the constant, a prefixed one, a path and a name it cannot read', async () => {
    const source = `
export const ProductGetEndpoint = defineEndpoint({ name: 'ProductGet' });
export const ChatListEndpoint = defineEndpoint({ name: 'DoctorChatList' });
export const ConsentDecideEndpoint = defineEndpoint({ name: 'consent/decide' });
export const LocalGeoEndpoint = defineEndpoint({ name: 'geo' });
export const TokenHookEndpoint = defineEndpoint({ name: TOKEN_HOOK });
export const ProductGetCommand = defineCommand({ name: 'ProductCreate' });
`;

    expect(await lint({ 'case.ts': source })).toEqual([]);
});
