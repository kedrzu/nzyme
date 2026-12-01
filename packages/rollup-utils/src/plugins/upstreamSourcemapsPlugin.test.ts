import { afterAll, expect, test } from 'bun:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { TraceMap, originalPositionFor } from '@jridgewell/trace-mapping';
import { rollup } from 'rollup';
import type { OriginalMapping } from '@jridgewell/trace-mapping';
import type { Plugin, RollupCache, RollupLog } from 'rollup';
import ts from 'typescript';

import { isPlainObject } from '@nzyme/utils/isPlainObject.js';

import { upstreamSourcemapsPlugin } from './upstreamSourcemapsPlugin.js';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'upstream-sourcemaps-')));

afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
});

test('maps bundle positions back to the original .ts through external and inline upstream maps', async () => {
    const dir = path.join(root, 'chain');
    const externalSource = [
        'interface Options {',
        '    label: string;',
        '}',
        '',
        "import { inlineMarker } from './inline.js';",
        '',
        "export function externalMarker(options: Options): string { return inlineMarker() + 'EXTERNAL_MARKER' + options.label; }",
        '',
    ].join('\n');
    const inlineSource = [
        'type Unused = number;',
        '',
        "export function inlineMarker(): string { return 'INLINE_MARKER'; }",
        '',
    ].join('\n');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), '{}');
    compileFixture({ dir, name: 'external', source: externalSource, mapStyle: 'external' });
    compileFixture({ dir, name: 'inline', source: inlineSource, mapStyle: 'inline' });

    const output = path.join(dir, 'out/bundle.js');
    const { code, map, warnings } = await bundle(path.join(dir, 'dist/external.js'), output);

    expect(warnings).toEqual([]);
    const traceMap = new TraceMap(map.toString());
    const externalTs = path.join(dir, 'src/external.ts');
    const inlineTs = path.join(dir, 'src/inline.ts');

    for (const [marker, file, source] of [
        ["'EXTERNAL_MARKER'", externalTs, externalSource],
        ["'INLINE_MARKER'", inlineTs, inlineSource],
    ] as const) {
        const original = originalPositionFor(traceMap, positionOf(code, marker));
        const expected: OriginalMapping = { ...positionOf(source, marker), source: file, name: null };
        expect({ ...original, source: resolveSource(output, original.source) }).toEqual(expected);
    }

    const sources = map.sources.map(source => resolveSource(output, source));
    expect(sources.toSorted()).toEqual([externalTs, inlineTs]);
    expect(map.sourcesContent?.[sources.indexOf(externalTs)]).toBe(externalSource);
    expect(map.sourcesContent?.[sources.indexOf(inlineTs)]).toBe(inlineSource);
});

test('leaves a source outside the package that owns the map without content', async () => {
    const dir = path.join(root, 'escape');
    const packageDir = path.join(dir, 'package');
    const secret = path.join(dir, 'secret.txt');
    const entry = path.join(packageDir, 'dist/escape.js');
    fs.mkdirSync(path.dirname(entry), { recursive: true });
    fs.writeFileSync(path.join(packageDir, 'package.json'), '{}');
    fs.writeFileSync(secret, 'SECRET_CONTENT');
    fs.writeFileSync(
        `${entry}.map`,
        JSON.stringify({ version: 3, mappings: 'AAAA', sources: ['../../secret.txt', secret] }),
    );
    fs.writeFileSync(entry, "export const escape = 'ESCAPE_MARKER';\n//# sourceMappingURL=escape.js.map\n");

    const { map, warnings } = await bundle(entry, path.join(dir, 'out/bundle.js'));

    expect(warnings).toEqual([]);
    expect(map.sources.map(source => resolveSource(path.join(dir, 'out/bundle.js'), source))).toEqual([secret]);
    expect(map.sourcesContent?.[0]).toBeNull();
});

test.each([
    ['a map file in another directory', '../maps/other.js.map'],
    ['a file: URL', 'file:///tmp/other.js.map'],
    ['a URL-encoded data URI', `data:,${encodeURIComponent('{"version":3,"mappings":"","sources":[]}')}`],
])('warns and loads the module without a map for %s', async (_, url) => {
    const dir = path.join(root, 'unsupported');
    const entry = path.join(dir, 'dist/unsupported.js');
    fs.mkdirSync(path.dirname(entry), { recursive: true });
    fs.writeFileSync(entry, `export const unsupported = 'UNSUPPORTED_MARKER';\n//# sourceMappingURL=${url}\n`);

    const { code, warnings } = await bundle(entry, path.join(dir, 'out/bundle.js'));

    expect(code).toContain("'UNSUPPORTED_MARKER'");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.plugin).toBe('upstream-sourcemaps');
    expect(warnings[0]?.message).toContain('Unsupported sourceMappingURL');
});

test('warns once naming the module and still builds when its upstream map is missing', async () => {
    const dir = path.join(root, 'missing');
    const entry = path.join(dir, 'dist/broken.js');
    fs.mkdirSync(path.dirname(entry), { recursive: true });
    fs.writeFileSync(entry, "export const broken = 'BROKEN_MARKER';\n//# sourceMappingURL=broken.js.map\n");

    const { code, warnings } = await bundle(entry, path.join(dir, 'out/bundle.js'));

    expect(code).toContain("'BROKEN_MARKER'");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.plugin).toBe('upstream-sourcemaps');
    expect(warnings[0]?.message).toContain(entry);
});

test('leaves modules it does not chain to other plugins', async () => {
    const dir = path.join(root, 'passthrough');
    const entry = path.join(dir, 'entry.js');
    const plain = path.join(dir, 'plain.js');
    const text = path.join(dir, 'data.txt');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
        entry,
        "import plain from './plain.js';\nimport text from './data.txt';\nimport virtual from 'virtual:module';\nexport default [plain, text, virtual];\n",
    );
    fs.writeFileSync(plain, "export default 'PLAIN_ON_DISK';\n");
    // A non-JS file with a dangling comment: were it read as JS, its missing map would raise a warning.
    fs.writeFileSync(text, 'TEXT_ON_DISK\n//# sourceMappingURL=data.txt.map\n');

    const loader: Plugin = {
        name: 'fixture-loader',
        resolveId(source) {
            return source === 'virtual:module' ? '\0virtual:module' : null;
        },
        load(id) {
            switch (id) {
                case plain:
                    return "export default 'PLAIN_FROM_PLUGIN';";
                case text:
                    return "export default 'TEXT_FROM_PLUGIN';";
                case '\0virtual:module':
                    return "export default 'VIRTUAL_FROM_PLUGIN';";
                default:
                    return null;
            }
        },
    };

    const { code, warnings } = await bundle(entry, path.join(dir, 'out/bundle.js'), [loader]);

    expect(warnings).toEqual([]);
    expect(code).toContain("'PLAIN_FROM_PLUGIN'");
    expect(code).toContain("'TEXT_FROM_PLUGIN'");
    expect(code).toContain("'VIRTUAL_FROM_PLUGIN'");
    expect(code).not.toContain('_ON_DISK');
});

test('re-chains a cached module whose map changed while its code did not, and watches the map file', async () => {
    const dir = path.join(root, 'watch');
    const entry = path.join(dir, 'dist/watched.js');
    const output = path.join(dir, 'out/bundle.js');
    const before = "export function watched(): string { return 'WATCHED_MARKER'; }\n";
    // A types-only edit: the compiled .js stays byte-identical, only its map shifts.
    const after = `interface Added {\n    field: string;\n}\n\n${before}`;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), '{}');
    // One plugin instance and the previous build's cache, as `rollup.watch` rebuilds.
    const plugin = upstreamSourcemapsPlugin();

    compileFixture({ dir, name: 'watched', source: before, mapStyle: 'external' });
    const code = fs.readFileSync(entry, 'utf8');
    const first = await bundle(entry, output, [], { plugin });
    compileFixture({ dir, name: 'watched', source: after, mapStyle: 'external' });
    expect(fs.readFileSync(entry, 'utf8')).toBe(code);
    const second = await bundle(entry, output, [], { plugin, cache: first.cache });

    const original = originalPositionFor(
        new TraceMap(second.map.toString()),
        positionOf(second.code, "'WATCHED_MARKER'"),
    );
    expect(original.line).toBe(positionOf(after, "'WATCHED_MARKER'").line);
    expect(second.watchFiles).toContain(`${entry}.map`);
});

interface CompileFixtureParams {
    dir: string;
    name: string;
    source: string;
    mapStyle: 'external' | 'inline';
}

/** Writes `src/<name>.ts` and its compiled `dist/<name>.js` with a map shaped like tsgo's: no `sourcesContent`. */
function compileFixture({ dir, name, source, mapStyle }: CompileFixtureParams) {
    const srcFile = path.join(dir, 'src', `${name}.ts`);
    const distFile = path.join(dir, 'dist', `${name}.js`);
    fs.mkdirSync(path.dirname(srcFile), { recursive: true });
    fs.mkdirSync(path.dirname(distFile), { recursive: true });
    fs.writeFileSync(srcFile, source);

    const result = ts.transpileModule(source, {
        fileName: `${name}.ts`,
        compilerOptions: { sourceMap: true, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    const map: unknown = JSON.parse(result.sourceMapText ?? '');
    if (!isPlainObject(map)) {
        throw new Error('TypeScript emitted no source map');
    }
    const upstreamMap = { ...map, sourceRoot: '', sources: [`../src/${name}.ts`], sourcesContent: undefined };
    const code = result.outputText.replace(/\/\/# sourceMappingURL=.*$/m, '');

    if (mapStyle === 'external') {
        fs.writeFileSync(`${distFile}.map`, JSON.stringify(upstreamMap));
        fs.writeFileSync(distFile, `${code}//# sourceMappingURL=${name}.js.map\n`);
    } else {
        const base64 = Buffer.from(JSON.stringify(upstreamMap)).toString('base64');
        fs.writeFileSync(distFile, `${code}//# sourceMappingURL=data:application/json;base64,${base64}\n`);
    }
}

interface BundleOptions {
    plugin?: Plugin;
    cache?: RollupCache;
}

async function bundle(input: string, file: string, plugins: Plugin[] = [], options: BundleOptions = {}) {
    const warnings: RollupLog[] = [];
    const build = await rollup({
        input,
        cache: options.cache,
        plugins: [options.plugin ?? upstreamSourcemapsPlugin(), ...plugins],
        onwarn: warning => warnings.push(warning),
    });
    const { output } = await build.generate({ format: 'esm', sourcemap: true, file });
    await build.close();

    const chunk = output[0];
    assertMap(chunk.map);
    return { code: chunk.code, map: chunk.map, warnings, cache: build.cache, watchFiles: build.watchFiles };
}

function assertMap<T>(map: T | null): asserts map is T {
    expect(map).not.toBeNull();
}

/** 1-based line, 0-based column — the convention of `@jridgewell/trace-mapping`. */
function positionOf(text: string, needle: string) {
    const index = text.indexOf(needle);
    expect(index).toBeGreaterThanOrEqual(0);
    const before = text.slice(0, index).split('\n');
    return { line: before.length, column: before.at(-1)?.length ?? 0 };
}

function resolveSource(output: string, source: string | null) {
    return source == null ? null : path.resolve(path.dirname(output), source);
}
