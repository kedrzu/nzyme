import type { Image, PhrasingContent, Root, RootContent } from 'mdast';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent, h } from 'vue';
import type { Component, PropType } from 'vue';

import { MarkdownRenderer } from './MarkdownRenderer.js';
import type { MarkdownRendererCustomNodes } from './MarkdownRenderer.js';

/** Stands in for `RouterLink`/`NuxtLink`: shows which prop the renderer passed it. */
const TestLink = defineComponent({
    props: { to: String },
    setup(props, { slots }) {
        return () => h('a', { 'data-test-link': props.to, href: props.to }, slots.default?.());
    },
});

describe('MarkdownRenderer', () => {
    test('renders the supported nodes as their elements', async () => {
        const container = await renderMarkdown([
            { type: 'heading', depth: 2, children: [text('Title')] },
            {
                type: 'paragraph',
                children: [
                    { type: 'strong', children: [text('bold')] },
                    { type: 'emphasis', children: [text('italic')] },
                    { type: 'delete', children: [text('gone')] },
                    { type: 'inlineCode', value: 'x = 1' },
                    { type: 'break' },
                    text('end'),
                ],
            },
            { type: 'blockquote', children: [{ type: 'paragraph', children: [text('quote')] }] },
            {
                type: 'list',
                ordered: true,
                children: [{ type: 'listItem', children: [{ type: 'paragraph', children: [text('item')] }] }],
            },
        ]);

        expect(container.innerHTML).toBe(
            '<h2>Title</h2>' +
                '<p><strong>bold</strong><em>italic</em><del>gone</del><code>x = 1</code><br>end</p>' +
                '<blockquote><p>quote</p></blockquote>' +
                '<ol><li><p>item</p></li></ol>',
        );
    });

    test('renders raw HTML nodes as nothing and markup inside text as text', async () => {
        const container = await renderMarkdown([
            { type: 'html', value: '<img src=x onerror="alert(1)">' },
            { type: 'paragraph', children: [{ type: 'html', value: '<b>raw</b>' }, text('<script>alert(1)</script>')] },
        ]);

        expect(container.querySelector('img, b, script')).toBeNull();
        expect(container.querySelector('p')?.textContent).toBe('<script>alert(1)</script>');
    });

    test.each([
        ['https://example.com/a', 'https://example.com/a'],
        ['http://example.com', 'http://example.com/'],
    ])('opens %s in a new tab without an opener', async (url, href) => {
        const anchor = await renderLink(url);

        expect(anchor?.getAttribute('href')).toBe(href);
        expect(anchor?.getAttribute('target')).toBe('_blank');
        expect(anchor?.getAttribute('rel')).toBe('noopener');
    });

    test.each(['mailto:group@example.com', 'tel:+48123456789'])('links %s in place', async url => {
        const anchor = await renderLink(url);

        expect(anchor?.getAttribute('href')).toBe(url);
        expect(anchor?.hasAttribute('target')).toBe(false);
    });

    test('renders an internal path as a plain anchor by default', async () => {
        const anchor = await renderLink('/groups/warsaw?day=mon#map');

        expect(anchor?.outerHTML).toBe('<a href="/groups/warsaw?day=mon#map">label</a>');
    });

    test('renders an internal path through the link component, passing it as `to`', async () => {
        const anchor = await renderLink('/groups/warsaw', TestLink);

        expect(anchor?.getAttribute('data-test-link')).toBe('/groups/warsaw');
        expect(anchor?.textContent).toBe('label');
    });

    test.each([
        'javascript:alert(1)',
        'JavaScript:alert(1)',
        ' javascript:alert(1)',
        'java\tscript:alert(1)',
        'vbscript:msgbox(1)',
        'data:text/html,<script>alert(1)</script>',
        '//evil.com',
        '/\\evil.com',
        '/\t/evil.com',
        '/a/..//evil.com',
        '/.//evil.com',
        '/%2e%2e//evil.com',
        '/a/../\\evil.com',
        'evil.com',
        'groups/warsaw',
        '#top',
    ])('renders a link to %j as its text only', async url => {
        const container = await renderMarkdown([{ type: 'paragraph', children: [link(url)] }], TestLink);

        expect(container.querySelector('a')).toBeNull();
        expect(container.innerHTML).toBe('<p>label</p>');
    });

    test('shows the URL of an allowed link without a label', async () => {
        const container = await renderMarkdown([
            { type: 'paragraph', children: [{ type: 'link', url: 'https://a.pl', children: [] }] },
        ]);

        expect(container.querySelector('a')?.textContent).toBe('https://a.pl');
    });

    test('renders a node type through its custom component', async () => {
        const Image = defineComponent({
            props: { node: { type: Object as PropType<Image>, required: true } },
            setup: props => () => h('figure', props.node.url),
        });
        const customNodes: MarkdownRendererCustomNodes = { image: Image };

        const screen = await render(MarkdownRenderer, {
            props: {
                markdown: root([{ type: 'paragraph', children: [{ type: 'image', url: '/a.png' }] }]),
                customNodes,
            },
        });

        expect(screen.container.innerHTML).toBe('<p><figure>/a.png</figure></p>');
    });
});

async function renderLink(url: string, linkComponent?: Component) {
    const container = await renderMarkdown([{ type: 'paragraph', children: [link(url)] }], linkComponent);
    return container.querySelector('a');
}

async function renderMarkdown(children: RootContent[], linkComponent?: Component) {
    const screen = await render(MarkdownRenderer, { props: { markdown: root(children), linkComponent } });
    return screen.container;
}

function root(children: RootContent[]): Root {
    return { type: 'root', children };
}

function link(url: string): PhrasingContent {
    return { type: 'link', url, children: [text('label')] };
}

function text(value: string): PhrasingContent {
    return { type: 'text', value };
}
