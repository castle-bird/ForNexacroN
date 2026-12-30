import assert from 'node:assert/strict';
import { applyPlans } from '../core/designEdit';
import { layoutRects, type Rect } from '../core/layout';
import { chooseLinkEdge, extractPositionLinks, gapExtent, gapInPixels, planLinkPosition, planUnlinkPosition, planUpdateLinkGap, wouldCycle, zOrderViolation, type PositionNode } from '../core/positionBase';
import { parseXmlDom, type TextEditPlan } from '../core/xfdl';
import { isTag } from 'domhandler';

const parent = { width: 500, height: 250 };

function nodes(xml: string) {
	const layout = parseXmlDom(xml).filter(isTag)[0];
	const children = layout.children.filter(isTag);
	const rects = layoutRects(children.map(node => node.attribs), parent.width, parent.height, new Set());
	return children.map((node, i) => ({
		id: node.attribs.id, attrs: node.attribs, indices: [i], tag: node.name, rect: rects[i],
	}));
}

function apply(xml: string, edits: TextEditPlan[]) {
	assert.ok(edits.length);
	for (const [i, edit] of edits.entries()) {
		assert.ok(i === 0 || edits[i - 1].end <= edit.start, 'edits must be ordered and disjoint');
	}
	return applyPlans(xml, edits);
}

suite('PositionBase', () => {
	test('parses relative edges and all supported units', () => {
		const links = extractPositionLinks({ left: 'B:-3px', right: 'C:7', top: 'D:+.5%', bottom: '  E:0  ', width: 'X:4' }, 'A');
		assert.deepEqual(links, [
			{ sourceId: 'A', targetId: 'B', edge: 'left', targetEdge: 'right', value: -3, unit: 'px', raw: 'B:-3px' },
			{ sourceId: 'A', targetId: 'C', edge: 'right', targetEdge: 'left', value: 7, unit: 'px', raw: 'C:7' },
			{ sourceId: 'A', targetId: 'D', edge: 'top', targetEdge: 'bottom', value: .5, unit: '%', raw: 'D:+.5%' },
			{ sourceId: 'A', targetId: 'E', edge: 'bottom', targetEdge: 'top', value: 0, unit: 'px', raw: '  E:0  ' },
		]);
		assert.deepEqual(extractPositionLinks({ left: '10', right: 'B:abc', top: 'C:1em', bottom: 'D::0' }, 'A'), []);
	});

	test('chooses the facing edge and uses the target extent on its own axis', () => {
		const source: Rect = { x: 100, y: 50, width: 80, height: 45 };
		const target: Rect = { x: 0, y: 45, width: 70, height: 30 };
		const attrs = { left: '100', top: '50', width: '80', height: '45' };
		const cases = [
			[{ ...target }, 'left', undefined, 30, 70],
			[{ ...target, x: 200 }, 'right', 'left', 20, 70],
			[{ ...target, x: 110, y: 5 }, 'top', undefined, 15, 30],
			[{ ...target, x: 110, y: 110 }, 'bottom', 'top', 15, 30],
		] as const;
		for (const [base, edge, clear, gap, extent] of cases) {
			assert.deepEqual(chooseLinkEdge(source, base, attrs), { edge, clear });
			assert.equal(gapInPixels(source, base, edge), gap);
			assert.equal(gapExtent(base, edge), extent);
		}
		assert.equal(chooseLinkEdge(source, { ...target, x: 135, y: 48 }, attrs).edge, 'right');
	});

	test('links an earlier target without changing drawing order, keeps size while swapping edges', () => {
		const xml = '<Layout><Button id="B" left="200" top="5" width="75" height="20"/>' +
			'<Button id="A" taborder="12" left="100" top="5" width="80" height="20"/></Layout>';
		const before = nodes(xml);
		const plan = planLinkPosition(xml, before, 'A', 'B');
		assert.equal(plan.zOrderChanged, false);
		assert.equal(plan.link?.raw, 'B:20');
		const after = nodes(apply(xml, plan.edits));
		assert.deepEqual(after.map(node => node.id), ['B', 'A']);
		assert.deepEqual(after[1].attrs, { id: 'A', taborder: '12', right: 'B:20', top: '5', width: '80', height: '20' });
		assert.deepEqual(after[1].rect, before[1].rect);
	});

	test('keeps both edges of a stretched component', () => {
		const xml = '<Layout><Button id="B" left="20" top="5" width="25" height="20"/>' +
			'<Button id="A" left="100" right="50" top="5" bottom="50"/></Layout>';
		const before = nodes(xml);
		const plan = planLinkPosition(xml, before, 'A', 'B', 'left');
		const after = nodes(apply(xml, plan.edits));
		assert.equal(after[1].attrs.right, '50');
		assert.equal(after[1].attrs.left, 'B:55');
		assert.deepEqual(after[1].rect, before[1].rect);
	});

	test('moves only a later target and its dependencies, keeping quotes, taborder, CDATA and CRLF', () => {
		const xml = [
			'\uFEFF<Layout>',
			"  <Button id='A' left='200' top='15' width='80' height='30' taborder='4' />",
			'  <!-- Keep this comment in place. -->',
			"  <Button id='B' left='10' top='15' width='35' height='20' taborder='5' />",
			"  <Button id='Other' left='10' top='200' width='35' height='20' />",
			"  <Div id='C' left='B:10' top='15' width='35' height='20' taborder='6'><Script><![CDATA[line 1",
			'   line 2]]></Script></Div>',
			'</Layout>',
		].join('\r\n');
		const before = nodes(xml);
		const plan = planLinkPosition(xml, before, 'A', 'C');
		assert.equal(plan.zOrderChanged, true);
		assert.equal(plan.edits.length, 4);
		const expected = xml.split('\r\n');
		const after = apply(xml, plan.edits);
		assert.equal(after, [expected[0], expected[3], expected[5], expected[6],
			expected[1].replace("left='200'", "left='C:110'"), expected[2], expected[4], expected[7]].join('\r\n'));
		const moved = nodes(after);
		assert.deepEqual(moved.map(node => node.id), ['B', 'C', 'A', 'Other']);
		assert.deepEqual(moved[2].rect, before[0].rect);
	});

	test('moves a later inline target in the same edit as a new attribute', () => {
		const xml = '<Layout><!-- keep --><Button id="A" left="0" width="50" top="0" height="30"/>' +
			'<Button id="B" left="100" width="50" top="0" height="30"/></Layout>';
		const plan = planLinkPosition(xml, nodes(xml), 'A', 'B');
		assert.equal(plan.zOrderChanged, true);
		assert.equal(plan.link?.raw, 'B:50');
		const after = apply(xml, plan.edits);
		assert.match(after, /^<Layout><!-- keep --><Button id="B"/);
		assert.deepEqual(nodes(after)[1].attrs, { id: 'A', right: 'B:50', width: '50', top: '0', height: '30' });
	});

	test('rejects direct and transitive cycles across different axes and dimensions', () => {
		const xml = '<Layout><Button id="A" left="20" top="0" width="100" height="30"/>' +
			'<Button id="B" left="20" top="A:20" width="100" height="30"/>' +
			'<Button id="C" left="20" top="70" width="B:50%" height="30"/></Layout>';
		const siblings = nodes(xml);
		assert.equal(wouldCycle(siblings, 'A', 'left', 'A'), true);
		assert.equal(wouldCycle(siblings, 'A', 'left', 'B'), true);
		assert.equal(wouldCycle(siblings, 'A', 'left', 'C'), true);
		assert.equal(wouldCycle(siblings, 'C', 'top', 'A'), false);
		assert.deepEqual(planLinkPosition(xml, siblings, 'A', 'C'), {
			edits: [], zOrderChanged: false, error: '서로 참조하는 순환 연결은 만들 수 없습니다.',
		});
	});

	test('edits gaps in px and percent, and unlinks a fractional gap without rounding the position', () => {
		const xml = '<Layout><Button id="A" left="10" width="53" top="20" height="30"/>' +
			'<Button id="B" left="A:17" top="A:10%" width="50" height="30"/></Layout>';
		const abs = apply(xml, planUpdateLinkGap(xml, nodes(xml)[1], 'left', 'A', 30.004, 'px'));
		assert.equal(nodes(abs)[1].attrs.left, 'A:30');
		const pct = apply(abs, planUpdateLinkGap(abs, nodes(abs)[1], 'left', 'A', 32.333, '%'));
		const node = nodes(pct)[1];
		assert.equal(node.attrs.left, 'A:32.33%');
		assert.equal(node.rect.x, 63 + 32.33 * 53 / 100);
		const unlinked = apply(pct, planUnlinkPosition(pct, node.rect, parent, node, 'left'));
		assert.deepEqual(nodes(unlinked)[1].rect, node.rect);
		assert.match(nodes(unlinked)[1].attrs.left, /^80\.13/);

		const far = '<Layout><Button id="A" left="300" width="50" top="200" height="20"/>' +
			'<Button id="B" right="A:22.5" bottom="A:17.5" width="50" height="30"/></Layout>';
		const b = nodes(far)[1];
		for (const edge of ['right', 'bottom'] as const) {
			const result = apply(far, planUnlinkPosition(far, b.rect, parent, b, edge));
			assert.deepEqual(nodes(result)[1].rect, b.rect);
		}
	});

	test('blocks moving a base after its dependent or the dependent before its base', () => {
		const sibling = (id: string, attrs: Record<string, string>): Pick<PositionNode, 'id' | 'attrs'> => ({ id, attrs });
		const items = [sibling('A', {}), sibling('B', { width: 'A:10%' }), sibling('C', {})];
		const message = '상대좌표(B.width → A) 때문에 순서를 바꿀 수 없습니다. 먼저 연결을 해제해 주세요.';
		assert.equal(zOrderViolation(items, 0, 2, 'after'), message);
		assert.equal(zOrderViolation(items, 1, 0, 'before'), message);
		assert.equal(zOrderViolation(items, 1, 2, 'after'), undefined);
	});
});
