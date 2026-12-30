import assert from 'node:assert/strict';
import { applyPlans } from '../core/designEdit';
import { fluidLayoutRects, isFluidType, parseSpacing, parseTableCellArea, parseTableTemplate } from '../core/fluidLayout';
import {
	parsePanelItems, planAddLayout, planAddPanelItem, planLayoutOverride, planMovePanelItem, planRemovePanelItem,
	planUpdateLayout, resolveStep,
} from '../core/layoutEdit';

function rect(x: number, y: number, width: number, height: number) {
	return { x, y, width, height };
}

suite('Fluid layout', () => {
	test('recognizes Fluid types and expands pixel spacing', () => {
		assert.deepEqual(['default', 'horizontal', 'vertical', 'table', undefined].map(isFluidType), [false, true, true, true, false]);
		assert.deepEqual(parseSpacing('5'), { top: 5, right: 5, bottom: 5, left: 5 });
		assert.deepEqual(parseSpacing('5px 10px'), { top: 5, right: 10, bottom: 5, left: 10 });
		assert.deepEqual(parseSpacing('5 10 15'), { top: 5, right: 10, bottom: 15, left: 10 });
		assert.deepEqual(parseSpacing(' 5px 10 15px 20 '), { top: 5, right: 10, bottom: 15, left: 20 });
		assert.deepEqual(parseSpacing('5 10%'), { top: 0, right: 0, bottom: 0, left: 0 });
		assert.deepEqual(parseSpacing(), { top: 0, right: 0, bottom: 0, left: 0 });
	});

	test('matches the horizontal Div example and closes the gap when a button is hidden', () => {
		const buttons = Array.from({ length: 3 }, () => ({ width: '100', height: '40' }));
		const layout = {
			type: 'horizontal', horizontalgap: '10', flexmainaxisalign: 'end', flexcrossaxisalign: 'center',
		} as const;
		const warnings = new Set<string>();
		assert.deepEqual(fluidLayoutRects(buttons, 400, 45, layout, warnings), [
			rect(80, 2.5, 100, 40), rect(190, 2.5, 100, 40), rect(300, 2.5, 100, 40),
		]);
		const hidden = [buttons[0], { ...buttons[1], visible: 'false' }, buttons[2]];
		assert.deepEqual(fluidLayoutRects(hidden, 400, 45, layout, warnings), [
			rect(190, 2.5, 100, 40), rect(0, 0, 0, 0), rect(300, 2.5, 100, 40),
		]);
		assert.equal(warnings.size, 0);
	});

	test('wraps vertical lines with stable layoutorder, spacing and cross-axis alignment', () => {
		const result = fluidLayoutRects([
			{ width: '25', height: '40', layoutorder: '2' },
			{ width: '40', height: '60px', layoutorder: '-1' },
			{ width: '30', height: '50', layoutorder: '2' },
		], 164, 125, {
			type: 'vertical', spacing: '5 7 10 12', horizontalgap: '8', verticalgap: '10', flexwrap: 'wrap',
			flexcrossaxiswrapalign: 'spacebetween', flexcrossaxisalign: 'end',
		}, new Set());
		assert.deepEqual(result, [rect(27, 75, 25, 40), rect(12, 5, 40, 60), rect(127, 5, 30, 50)]);
	});

	test('grows within a max width and redistributes the unused growth', () => {
		const result = fluidLayoutRects([
			{ width: '20%', height: '50%', flexgrow: '1', maxwidth: '25px' },
			{ width: '20', height: '10', flexgrow: '1' },
		], 120, 50, { type: 'horizontal', spacing: '5px 10px' }, new Set());
		assert.deepEqual(result, [rect(10, 5, 25, 20), rect(35, 5, 75, 10)]);
	});

	test('shrinks by the item basis and factor, respects min width and honors zero shrink', () => {
		const layout = { type: 'horizontal' } as const;
		assert.deepEqual(fluidLayoutRects([
			{ width: '100', minwidth: '95' }, { width: '100', flexshrink: '1' }, { width: '60', flexshrink: '0' },
		], 220, 50, layout, new Set()), [rect(0, 0, 95, 0), rect(95, 0, 65, 0), rect(160, 0, 60, 0)]);
		assert.deepEqual(fluidLayoutRects([
			{ width: '80' }, { width: '40', flexshrink: '2' },
		], 100, 50, layout, new Set()), [rect(0, 0, 70, 0), rect(70, 0, 30, 0)]);
	});

	test('distributes main-axis space with both around and evenly alignment', () => {
		const items = [{ width: '20', height: '10' }, { width: '20', height: '10' }];
		assert.deepEqual(fluidLayoutRects(items, 100, 50, {
			type: 'horizontal', flexmainaxisalign: 'spacearound',
		}, new Set()), [rect(15, 0, 20, 10), rect(65, 0, 20, 10)]);
		assert.deepEqual(fluidLayoutRects(items, 100, 50, {
			type: 'horizontal', flexmainaxisalign: 'spaceevenly',
		}, new Set()), [rect(20, 0, 20, 10), rect(60, 0, 20, 10)]);
	});

	test('parses strict table track units and inclusive zero-based cell ranges', () => {
		assert.deepEqual(parseTableTemplate(' 40px 25% / 2* * '), {
			rows: [{ value: 40, unit: 'px' }, { value: 25, unit: '%' }],
			cols: [{ value: 2, unit: '*' }, { value: 1, unit: '*' }],
		});
		for (const invalid of ['1*', '1* / 1* / 1*', '1fr / 1*', '2 / 1*', ' / 1*', '1*  1* / *', '1*\t1* / *']) {
			assert.equal(parseTableTemplate(invalid), undefined, invalid);
		}
		assert.deepEqual(parseTableCellArea('0 / 2'), { rowStart: 0, rowEnd: 0, colStart: 2, colEnd: 2 });
		assert.deepEqual(parseTableCellArea('0 1 / 0 1'), { rowStart: 0, rowEnd: 1, colStart: 0, colEnd: 1 });
		for (const invalid of ['-1 / 0', '2 1 / 0', '0 / 2 1', '0 1 2 / 0', '1.5 / 0', '2 / 0 / 0']) {
			assert.equal(parseTableCellArea(invalid), undefined, invalid);
		}
	});

	test('sets aside merged cells before auto placement and resolves pixel, percent and weighted tracks', () => {
		const warnings = new Set<string>();
		const result = fluidLayoutRects([
			{ width: '30', height: '10' },
			{ width: '100%', height: '20', tablecellarea: '0 1 / 0 1' },
			{ width: '10', height: '10', visible: 'false', tablecellarea: '0 / 2' },
			{ width: '10', height: '10', flexgrow: '1' },
		], 240, 120, {
			type: 'table', spacing: '10', horizontalgap: '10px', verticalgap: '4',
			tabletemplate: '1* 1* 20px / 50px 25% 2*', tablecellincompalign: 'center end',
		}, warnings);
		assert.deepEqual(result, [rect(200, 23, 30, 10), rect(10, 38, 110, 20), rect(0, 0, 0, 0), rect(130, 63, 100, 10)]);
		assert.equal(warnings.size, 0);
	});

	test('fills down columns first and applies grid and item alignment on the vertical flow axes', () => {
		const result = fluidLayoutRects(Array.from({ length: 3 }, () => ({ width: '10', height: '10' })), 120, 100, {
			type: 'table', tabledirection: 'vertical', horizontalgap: '4', verticalgap: '4',
			tabletemplate: '20px 20px / 30px 30px', tablecellalign: 'end center', tablecellincompalign: 'center end',
		}, new Set());
		assert.deepEqual(result, [rect(66, 38, 10, 10), rect(66, 62, 10, 10), rect(100, 38, 10, 10)]);
	});

	test('uses implicit tracks beyond the template and falls back on invalid templates', () => {
		const warnings = new Set<string>();
		const item = { width: '100%', height: '100%' };
		assert.deepEqual(fluidLayoutRects([item], 100, 100, { type: 'table', tabletemplate: '1fr / 1fr' }, warnings), [
			rect(0, 0, 100, 100),
		]);
		assert.equal(warnings.size, 1);
		assert.match([...warnings][0], /tabletemplate/);
		assert.deepEqual(fluidLayoutRects([
			{ ...item, tablecellarea: '2 / 0' }, item, { ...item, tablecellarea: '-1 / 0' }, item,
		], 100, 100, { type: 'table', tabletemplate: '40px / 1*', verticalgap: '10' }, new Set()), [
			rect(0, 60, 100, 0), rect(0, 0, 100, 40), rect(0, 50, 100, 0), rect(0, 70, 100, 0),
		]);
	});

	test('skips fully occupied rows across a large explicit span', () => {
		const result = fluidLayoutRects([
			{ tablecellarea: '0 1000000000 / 0', width: '100%', height: '100%' }, { height: '2' },
		], 100, 100, { type: 'table' }, new Set());
		assert.deepEqual(result, [rect(0, 0, 100, 100), rect(0, 100, 0, 2)]);
	});
});

suite('Layout XML edit plans', () => {
	const xml = '\ufeff' + [
		'<?xml version="1.0"?>',
		'<FDL>',
		'  <Form>',
		'    <Layouts>',
		'      <Layout width="300" height="300">',
		'        <Button id="A&amp;B" width="150"/>',
		'        <Button id="C" width="60"/>',
		'      </Layout>',
		'      <Layout name="Mobile" width=\'200\' height=\'400\' screenid=\'portrait\'>',
		'        <!-- keep -->',
		"        <Button id='C' width='30' left='50'/>",
		'      </Layout>',
		'    </Layouts>',
		'    <Script><![CDATA[const odd = "]]]]><![CDATA[>";]]></Script>',
		'  </Form>',
		'</FDL>',
		'',
	].join('\r\n');
	const layoutsPath = [0, 0];
	const mobilePath = [0, 0, 1];

	test('updates a direct override using its quotes and leaves the base layout intact', () => {
		const changed = applyPlans(xml, planLayoutOverride(xml, mobilePath, 'Button', 'C', {
			width: '12', left: undefined, text: "'<&", id: 'Ignored',
		}));
		assert.equal(changed, xml.replace("<Button id='C' width='30' left='50'/>", "<Button id='C' width='12' text='&apos;&lt;&amp;'/>"));
		assert.deepEqual(planLayoutOverride(xml, mobilePath, 'Static', 'C', { width: '4' }), []);
	});

	test('inserts an override for an inherited component and preserves unrelated markup', () => {
		const changed = applyPlans(xml, planLayoutOverride(xml, mobilePath, 'Button', 'A&B', { width: '45', top: undefined }));
		assert.equal(changed, xml.replace("width='30' left='50'/>\r\n", "width='30' left='50'/>\r\n" +
			'        <Button id="A&amp;B" width="45"/>\r\n'));
		assert.deepEqual(planLayoutOverride(xml, mobilePath, 'Button', 'Absent', { width: '45' }), []);
	});

	test('creates a named layout and rejects reserved, duplicate, blank and invalid layouts', () => {
		const spec = { name: 'Tablet & Wide', width: 768, height: 560, screenid: 'tablet', mobileorientation: 'landscape' };
		const added = applyPlans(xml, planAddLayout(xml, layoutsPath, spec));
		assert.equal(added, xml.replace('    </Layouts>',
			'      <Layout name="Tablet &amp; Wide" width="768" height="560" screenid="tablet" mobileorientation="landscape"/>\r\n    </Layouts>'));
		assert.throws(() => planAddLayout(added, layoutsPath, spec), /같은 이름/);
		assert.throws(() => planAddLayout(xml, layoutsPath, { ...spec, name: 'default' }), /이름/);
		assert.throws(() => planAddLayout(xml, layoutsPath, { ...spec, name: ' ' }), /이름/);
		assert.throws(() => planAddLayout(xml, layoutsPath, { ...spec, width: 12.5 }), /양의 정수/);
		assert.throws(() => planAddLayout(xml, layoutsPath, { ...spec, height: 0 }), /양의 정수/);
	});

	test('updates only supported attributes in the addressed layout', () => {
		const changed = applyPlans(xml, planUpdateLayout(xml, mobilePath, {
			height: '460', type: 'table', tabletemplate: '1* / 100px 1*', screenid: undefined, name: 'Ignored',
		}));
		assert.equal(changed, xml.replace("height='400' screenid='portrait'",
			"height='460' type='table' tabletemplate='1* / 100px 1*'"));
		assert.deepEqual(planUpdateLayout(xml, layoutsPath, { width: '42' }), []);
		assert.deepEqual(planUpdateLayout('<!DOCTYPE Layout><Layout width="40"/>', [], { width: '42' }), []);
	});

	test('creates Contents in self-closing or expanded panels and reuses existing Contents', () => {
		const original = '\ufeff<Layout>\r\n\t<Panel id=\'P\'/>\r\n</Layout>';
		const opened = applyPlans(original, planAddPanelItem(original, [0], 'A&B'));
		assert.equal(opened, '\ufeff<Layout>\r\n\t<Panel id=\'P\'>\r\n\t\t<Contents>\r\n' +
			'\t\t\t<PanelItem id="PanelItem00" componentid="A&amp;B"/>\r\n\t\t</Contents>\r\n\t</Panel>\r\n</Layout>');
		const added = applyPlans(opened, planAddPanelItem(opened, [0], 'C'));
		assert.deepEqual(parsePanelItems(added, [0]), [
			{ id: 'PanelItem00', componentid: 'A&B', path: [0, 0, 0] },
			{ id: 'PanelItem01', componentid: 'C', path: [0, 0, 1] },
		]);
		assert.throws(() => planAddPanelItem(added, [0], 'A&B'), /이미 패널에/);
		const expanded = '<Panel><!--keep--><Extra/></Panel>';
		assert.match(applyPlans(expanded, planAddPanelItem(expanded, [], 'D')),
			/^<Panel><!--keep--><Extra\/>\n  <Contents>\n    <PanelItem id="PanelItem00" componentid="D"\/>/);
	});

	test('moves and removes Panel items without rewriting comments, CDATA or siblings', () => {
		const original = '<Layout>\r\n  <Panel><Contents>\r\n    <PanelItem id="P0" componentid=\'A\'/>\r\n' +
			'    <!-- keep -->\r\n    <Other><![CDATA[<PanelItem/>]]></Other>\r\n' +
			'    <PanelItem id="P1" componentid=\'B\'/>\r\n  </Contents></Panel><Button id="A"/>\r\n</Layout>';
		const moved = applyPlans(original, planMovePanelItem(original, [0], 'A', 'B', 'after'));
		assert.equal(moved, original.replace('    <PanelItem id="P0" componentid=\'A\'/>\r\n', '')
			.replace('    <PanelItem id="P1" componentid=\'B\'/>\r\n', '    <PanelItem id="P1" componentid=\'B\'/>\r\n' +
				'    <PanelItem id="P0" componentid=\'A\'/>\r\n'));
		assert.deepEqual(parsePanelItems(moved, [0]).map(item => item.componentid), ['B', 'A']);
		const removed = applyPlans(moved, planRemovePanelItem(moved, [0], 'A'));
		assert.equal(removed, moved.replace('    <PanelItem id="P0" componentid=\'A\'/>\r\n', ''));
		assert.deepEqual(planMovePanelItem(removed, [0], 'A', 'B', 'before'), []);
	});

	test('resolves pinned, valid and invalid steps', () => {
		const values = ['-1', '0', '2', '3', '-2', '1.5', '0x2', 'bogus', undefined];
		assert.deepEqual(values.map(value => resolveStep(value, 3)), [-1, 0, 2, 0, 0, 0, 0, 0, 0]);
	});
});
