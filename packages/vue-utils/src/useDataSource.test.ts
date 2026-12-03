import { expect, test } from 'bun:test';
import { effectScope, nextTick, ref } from 'vue';

import { assert } from '@nzyme/utils/assert.js';

import { useDataSource } from './useDataSource.js';

test('a slow load that a later one overtook does not overwrite the later result', async () => {
    const value = ref('first');
    const loads = new Map<string, PromiseWithResolvers<string>>();
    const scope = effectScope();
    const source = scope.run(() =>
        useDataSource({
            params: () => value.value,
            load: params => {
                const load = Promise.withResolvers<string>();
                loads.set(params, load);
                return load.promise;
            },
            behavior: 'eager',
        }),
    );
    assert(source, 'The scope did not run');

    value.value = 'second';
    await nextTick();
    loads.get('second')?.resolve('second result');
    await source.get();
    loads.get('first')?.resolve('first result');
    await Promise.resolve();
    await Promise.resolve();

    expect(source.value).toBe('second result');
    scope.stop();
});
