/**
 * Downloads the official Todoist API v1 OpenAPI spec and writes it to this package's `openapi.json`, the
 * single copy `todoist schema` browses offline. The URL is not versioned, so the document is checked to
 * be an OpenAPI document with paths before it replaces the committed copy; the diff of `openapi.json`
 * is the review of what Todoist changed.
 *
 * No credential is sent: the spec is public.
 *
 * Run with: `bun run schema` (it also formats the file)
 */
import { writeFile } from 'node:fs/promises';

const SPEC_URL = 'https://developer.todoist.com/openapi.json';
const OUTPUT_PATH = new URL('../openapi.json', import.meta.url);

const response = await fetch(SPEC_URL);

if (!response.ok) {
    throw new Error(`Spec fetch failed: ${response.status} ${response.statusText}`);
}

const document: unknown = await response.json();

if (
    typeof document !== 'object' ||
    document === null ||
    !('openapi' in document) ||
    !('paths' in document) ||
    typeof document.paths !== 'object' ||
    document.paths === null
) {
    throw new Error(`${SPEC_URL} is not an OpenAPI document with paths`);
}

await writeFile(OUTPUT_PATH, JSON.stringify(document));

console.log(`Spec written to ${OUTPUT_PATH.pathname}`);
