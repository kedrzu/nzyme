import { expect, it } from 'bun:test';
import type { Heading } from 'mdast';
import { remark } from 'remark';
import { visit } from 'unist-util-visit';

import { remarkMinHeadingDepth } from './remarkMinHeadingDepth.js';

function headingDepths(markdown: string, minDepth: Heading['depth']): number[] {
    const processor = remark().use(remarkMinHeadingDepth, minDepth);
    const tree = processor.runSync(processor.parse(markdown));

    const depths: number[] = [];
    visit(tree, 'heading', heading => {
        depths.push(heading.depth);
    });
    return depths;
}

it('shifts every heading by the distance from the shallowest one to minDepth', () => {
    expect(headingDepths('# A\n\n## B\n\n#### C\n\n## D', 3)).toEqual([3, 4, 6, 4]);
});

it('measures the shift from the shallowest heading even when it is not the first', () => {
    expect(headingDepths('### A\n\n## B\n\n### C', 3)).toEqual([4, 3, 4]);
});

it('leaves headings unchanged when the shallowest is already at minDepth or deeper', () => {
    expect(headingDepths('### A\n\n#### B', 3)).toEqual([3, 4]);
    expect(headingDepths('#### A\n\n##### B', 3)).toEqual([4, 5]);
});

it('clamps headings pushed past depth 6', () => {
    expect(headingDepths('# A\n\n#### B\n\n##### C\n\n###### D', 4)).toEqual([4, 6, 6, 6]);
});

it('shifts headings nested in blockquotes and lists', () => {
    expect(headingDepths('# A\n\n> ## B\n\n- ### C', 3)).toEqual([3, 4, 5]);
});

it('leaves a document without headings unchanged', () => {
    const processor = remark().use(remarkMinHeadingDepth, 3);
    const markdown = 'Just a paragraph.\n\n- and a list';

    const tree = processor.runSync(processor.parse(markdown));

    expect(tree).toEqual(remark().parse(markdown));
});
