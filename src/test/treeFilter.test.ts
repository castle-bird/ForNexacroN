import assert from 'node:assert/strict';
import { filterTree, renamedKeys, treeRows } from '../core/treeFilter';

interface Node {
	id: string;
	type: string;
	cssclass?: string;
	children?: Node[];
}

suite('Tree filter', () => {
	const root: Node = {
		id: 'Main',
		type: 'Form',
		children: [
			{
				id: 'divSearch',
				type: 'Div',
				cssclass: 'div_WF_Search',
				children: [
					{ id: 'btnSearch', type: 'Button', cssclass: 'btn_WF_Search' },
					{ id: 'edtKeyword', type: 'Edit' },
				],
			},
			{ id: 'grdList', type: 'Grid' },
		],
	};

	const childrenOf = (node: Node) => node.children ?? [];
	const labelsOf = (node: Node) => [node.id, node.type, node.cssclass ?? ''];

	test('returns undefined when query is blank', () => {
		assert.equal(filterTree([root], childrenOf, labelsOf, '   '), undefined);
	});

	test('keeps matching nodes and their ancestors across multiple words', () => {
		const result = filterTree([root], childrenOf, labelsOf, 'btn wf_search');
		assert.ok(result);
		assert.deepEqual(result.terms, ['btn', 'wf_search']);
		const btn = root.children![0].children![0];
		const div = root.children![0];
		const grid = root.children![1];
		assert.equal(result.match.has(btn), true);
		assert.equal(result.match.has(div), false);
		assert.equal(result.keep.has(root), true);
		assert.equal(result.keep.has(div), true);
		assert.equal(result.keep.has(btn), true);
		assert.equal(result.keep.has(grid), false);
	});

	test('collects all matching descendants even when a parent also matches', () => {
		const result = filterTree([root], childrenOf, labelsOf, 'search');
		assert.ok(result);
		const div = root.children![0];
		const btn = div.children![0];
		assert.equal(result.match.has(div), true);
		assert.equal(result.match.has(btn), true);
	});

	const node = (key: string, type: string, children: ReturnType<typeof leaf>[] = []) => ({ key, type, children });
	const leaf = (key: string, type: string): { key: string; type: string; children: never[] } => ({ key, type, children: [] });

	test('lists the rows of open nodes, and every hit while searching', () => {
		const tops = [node('Main', 'Form', [leaf('Main/A', 'Button'), leaf('Main/B', 'Edit')])];
		assert.deepEqual(treeRows(tops, () => false).map(row => [row.key, row.hasChildren, row.open]), [['Main', true, false]]);
		assert.deepEqual(treeRows(tops, () => true).map(row => [row.key, row.depth]), [['Main', 0], ['Main/A', 1], ['Main/B', 1]]);
		const filter = filterTree<{ key: string; type: string; children: typeof tops[0]['children'] }>(tops, item => item.children, item => [item.type], 'edit');
		assert.deepEqual(treeRows(tops, () => false, filter as never).map(row => row.key), ['Main', 'Main/B']);
	});

	test('follows a renamed node, but not a removed or added one', () => {
		const before = [node('Main', 'Form', [leaf('Main/A', 'Button'), leaf('Main/B', 'Edit')])];
		assert.deepEqual(renamedKeys(before, [node('Main', 'Form', [leaf('Main/Go', 'Button'), leaf('Main/B', 'Edit')])]), [['Main/A', 'Main/Go']]);
		assert.deepEqual(renamedKeys(before, [node('Main', 'Form', [leaf('Main/B', 'Edit')])]), []);
		assert.deepEqual(renamedKeys(before, [node('Main', 'Form', [leaf('Main/New', 'Grid'), leaf('Main/B', 'Edit')])]), []);
	});
});
