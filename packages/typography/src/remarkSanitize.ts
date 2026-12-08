import type { Root, RootContent } from 'mdast';
import { newlineToBreak } from 'mdast-util-newline-to-break';
import type { Plugin } from 'unified';
import { visit } from 'unist-util-visit';

import { sanitizeText } from './sanitizeText.js';

const whitespaceRegex = /\s/u;

/**
 * A unified plugin that postprocesses the markdown AST by:
 * - Converting newlines to break nodes
 * - Sanitizing text content, except link text without whitespace: an address — an autolink's URL or
 *   e-mail, or a written-out one like `[example.com/privacy-choices](…)` — that must stay copyable
 * - Unwrapping redundant paragraphs
 */
export const remarkSanitize: Plugin<[], Root> = () => {
    return tree => {
        // Convert newlines to break nodes for each child
        for (const node of tree.children) {
            newlineToBreak(node);
        }

        // Visit all nodes including the root's children
        visit(tree, (node, _index, parent) => {
            // Sanitize text content
            if (node.type === 'text') {
                if (parent?.type === 'link' && !whitespaceRegex.test(node.value)) {
                    return;
                }

                node.value = sanitizeText(node.value);
            }
            // Unwrap redundant paragraphs only in list items
            else if (node.type === 'listItem' && 'children' in node) {
                node.children = unwrapRedundantParagraphs(node.children) as typeof node.children;
            }
        });

        return tree;
    };
};

/**
 * Markdown parser is wrapping texts with paragraphs even if they are not needed.
 * For example in list node. We are getting rid of those redundant paragraphs
 * for lower DOM nesting and better performance.
 *
 * @__NO_SIDE_EFFECTS__
 */
function unwrapRedundantParagraphs(nodes: RootContent[]): RootContent[] {
    if (nodes.length === 1 && nodes[0]!.type === 'paragraph') {
        return nodes[0].children;
    }

    return nodes;
}
