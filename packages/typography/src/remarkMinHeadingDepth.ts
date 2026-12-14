import type { Heading, Root } from 'mdast';
import type { Plugin } from 'unified';
import { visit } from 'unist-util-visit';

const MAX_HEADING_DEPTH = 6;

/**
 * A unified plugin that pushes headings down so the shallowest one sits at `minDepth`, for markdown
 * embedded under a page's own headings. Every heading shifts by the same amount, so their relative
 * levels survive, except that a shift past `######` stops at depth 6. A document already at
 * `minDepth` or deeper, or without headings, is left unchanged.
 */
export const remarkMinHeadingDepth: Plugin<[minDepth: Heading['depth']], Root> = minDepth => {
    return tree => {
        let shallowest: number | undefined;
        visit(tree, 'heading', heading => {
            if (shallowest == null || heading.depth < shallowest) {
                shallowest = heading.depth;
            }
        });

        if (shallowest == null || shallowest >= minDepth) {
            return;
        }

        const shift = minDepth - shallowest;
        visit(tree, 'heading', heading => {
            heading.depth = Math.min(MAX_HEADING_DEPTH, heading.depth + shift) as Heading['depth'];
        });
    };
};
