import { defineProp } from '@nzyme/vue-utils/defineProp.js';
import type { Nodes, Parent } from 'mdast';
import { defineComponent, h } from 'vue';
import type { Component, VNodeChild } from 'vue';

/** Components that replace the built-in rendering of a node type; each receives the node as `node`. */
export type MarkdownRendererCustomNodes = {
    [T in keyof NodesByType]?: Component<{ node: NodesByType[T] }>;
};

/** Every mdast node, keyed by its `type`. */
type NodesByType = { [N in Nodes as N['type']]: N };

/**
 * Renders an mdast tree with render functions, never `v-html`: raw `html` nodes and every node type
 * without built-in support render nothing, and only `http:`, `https:`, `mailto:`, `tel:` and
 * same-origin paths become links.
 */
export const MarkdownRenderer = defineComponent({
    name: 'MarkdownRenderer',
    props: {
        markdown: defineProp<Nodes>(),
        customNodes: defineProp<MarkdownRendererCustomNodes>(),
        /**
         * Renders links to internal paths (`/…`) and receives the path as `to` (e.g. `RouterLink`,
         * `NuxtLink`). Without it they render as a plain `<a href>`.
         */
        linkComponent: defineProp<Component>(),
    },
    setup(props) {
        return (): VNodeChild => {
            const content = props.markdown;
            if (!content) {
                return null;
            }

            return renderNode(content, props);
        };
    },
});

type MarkdownRendererProps = InstanceType<typeof MarkdownRenderer>['$props'];

// Any origin works: it only tells a path that stays on the page's origin from one that escapes it
// (`//evil.com`, `/\evil.com`).
const PATH_BASE = 'http://internal.invalid';

function renderNode(node: Nodes, props: MarkdownRendererProps): VNodeChild {
    const customNode = props.customNodes && renderCustomNode(props.customNodes, node.type, node);
    if (customNode) {
        return customNode;
    }

    switch (node.type) {
        case 'blockquote':
            return h('blockquote', null, renderChildren(node, props));

        case 'break':
            return h('br');

        case 'code':
            return h('pre', null, h('code', null, node.value));

        case 'delete':
            return h('del', null, renderChildren(node, props));

        case 'emphasis':
            return h('em', null, renderChildren(node, props));

        case 'heading':
            return h(`h${node.depth}`, null, renderChildren(node, props));

        case 'inlineCode':
            return h('code', null, node.value);

        case 'link':
            return renderLink(node, props);

        case 'list':
            return h(node.ordered ? 'ol' : 'ul', null, renderChildren(node, props));

        case 'listItem':
            return h('li', null, renderChildren(node, props));

        case 'paragraph':
            return h('p', null, renderChildren(node, props));

        case 'root':
            return node.children.map(child => renderNode(child, props));

        case 'strong':
            return h('strong', null, renderChildren(node, props));

        case 'text':
            return node.value;

        // Everything else — raw HTML, images, tables, footnotes, directives — renders nothing, so
        // markup in the source can never reach the page. Pass a `customNodes` entry to render one.
        default:
            return null;
    }
}

function renderLink(node: Extract<Nodes, { type: 'link' }>, props: MarkdownRendererProps): VNodeChild {
    const children = node.children.map(child => renderNode(child, props));
    const label = () => (node.children.length ? children : node.url);

    // URLs are parsed the way the browser will parse the `href`, so tricks like `java\tscript:` or
    // `/\evil.com` are judged by what they would actually open.
    if (node.url.startsWith('/')) {
        const url = parseUrl(node.url, PATH_BASE);
        // Dot segments can normalise a same-origin path into `//evil.com`, which a router or a copied
        // link resolves as another host.
        if (url?.origin !== PATH_BASE || url.pathname.startsWith('//')) {
            return children;
        }

        const path = url.pathname + url.search + url.hash;
        if (props.linkComponent) {
            return h(props.linkComponent, { to: path }, { default: label });
        }

        return h('a', { href: path }, label());
    }

    // Relative URLs other than paths have no base to resolve against, so they fail to parse here.
    const url = parseUrl(node.url);
    switch (url?.protocol) {
        case 'http:':
        case 'https:':
            return h('a', { href: url.href, target: '_blank', rel: 'noopener' }, label());

        case 'mailto:':
        case 'tel:':
            return h('a', { href: url.href }, label());

        default:
            return children;
    }
}

function parseUrl(value: string, base?: string) {
    try {
        return new URL(value, base);
    } catch {
        return null;
    }
}

// Generic over the type, so the component found and the node passed to it stay correlated.
function renderCustomNode<T extends keyof NodesByType>(
    customNodes: MarkdownRendererCustomNodes,
    type: T,
    node: NodesByType[T],
) {
    const component = customNodes[type];
    return component ? h(component, { node }) : null;
}

function renderChildren(node: Parent, props: MarkdownRendererProps) {
    return node.children.map(child => renderNode(child, props));
}
