import { join } from 'node:path';

import { describe, expect, it } from 'bun:test';

import { PLUGIN_PATH, lineOf, linesOf, useOxlintHarness } from './oxlintTestHarness.js';

/** End-to-end over the real `oxlint` binary and the built plugin (see `oxlintTestHarness.ts`). */
const RULE_CODE = 'nzyme(no-unbounded-drizzle-write)';

const PRESET_PATH = join(import.meta.dir, '..', '..', 'eslint', 'oxlintrc.json');

describe('nzyme/no-unbounded-drizzle-write with default options', () => {
    const { lint } = useOxlintHarness({
        config: { jsPlugins: [PLUGIN_PATH], rules: { 'nzyme/no-unbounded-drizzle-write': 'error' } },
        ruleCode: RULE_CODE,
    });

    it('reports an update without a where on any receiver', async () => {
        const source = `await client.update(order).set({ status });
await (params.tx ?? database)
    .update(order)
    .set({ status })
    .returning({ id: order.id });
const query = container.resolve(DatabaseClient).update(customer).set({ status });
`;

        const diagnostics = await lint({ 'case.ts': source });

        expect(linesOf(diagnostics)).toEqual([
            lineOf(source, 'client.update('),
            lineOf(source, '    .update('),
            lineOf(source, 'const query'),
        ]);
        expect(diagnostics[0]?.message).toContain('This `update` has no `.where(…)`');
    });

    it('reports a delete without a where on a database receiver', async () => {
        const source = `await database.delete(order);
await tx.delete(order).returning({ id: order.id });
await this.db.delete(customer);
await (tx ?? client).delete(customer);
await container.resolve(DatabaseClient).delete(customer);
`;

        expect(linesOf(await lint({ 'case.ts': source }))).toEqual([1, 2, 3, 4, 5]);
    });

    it('does not take a where of an enclosing or nested query for its own', async () => {
        const source = `database.select().from(order).where(inArray(order.id, database.delete(line).returning()));
database.update(order).set({ total: database.select().from(line).where(eq(line.id, id)) });
`;

        expect(linesOf(await lint({ 'case.ts': source }))).toEqual([1, 2]);
    });

    it('allows bounded writes, and deletes and updates that are not Drizzle', async () => {
        const source = `await database.delete(order).where(eq(order.id, id)).returning();
await tx.update(order).set({ status }).from(customer).where(eq(order.customerId, customer.id));
await database.delete(order).where(sql\`true\`);
cache.delete(key);
db.pendingMessages.delete(key);
createHash('sha256').update(content).digest('hex');
await stripe.customers.update(id, { name });
`;

        expect(linesOf(await lint({ 'case.ts': source }))).toEqual([]);
    });
});

describe('nzyme/no-unbounded-drizzle-write with `databases`', () => {
    const { lint } = useOxlintHarness({
        config: {
            jsPlugins: [PLUGIN_PATH],
            rules: { 'nzyme/no-unbounded-drizzle-write': ['error', { databases: ['analytics'] }] },
        },
        ruleCode: RULE_CODE,
    });

    it('checks deletes on the listed names instead of the defaults', async () => {
        const source = `await analytics.delete(report);
await database.delete(order);
`;

        expect(linesOf(await lint({ 'case.ts': source }))).toEqual([1]);
    });
});

describe('the shared preset', () => {
    const { lint } = useOxlintHarness({ config: { extends: [PRESET_PATH] }, ruleCode: RULE_CODE });

    it('has the rule on, in tests too', async () => {
        const source = 'await database.delete(order);\n';

        const diagnostics = await lint({ 'src/case.ts': source, 'src/case.test.ts': source });

        expect(diagnostics).toHaveLength(2);
    });
});
