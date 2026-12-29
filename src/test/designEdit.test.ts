import assert from 'node:assert/strict';
import { moveElement, planAttributes, planText, positionChanges } from '../core/designEdit';
import { planEventHandler } from '../core/eventHandler';
import { parseTsv } from '../core/tsv';
import type { TextEditPlan } from '../core/xfdl';

function applyEdits(source: string, edits: TextEditPlan[]) {
	return [...edits].sort((a, b) => b.start - a.start)
		.reduce((text, edit) => text.slice(0, edit.start) + edit.text + text.slice(edit.end), source);
}

suite('Design edits', () => {
	test('edits only the chosen opening tag and preserves CDATA, quotes, BOM and CRLF', () => {
		const tag = "<Button id='btn' text = 'a > b' left='10%' />";
		const source = '\uFEFF<FDL><Form>\r\n<Layouts><Layout><!--' + tag + '-->' + tag +
			'</Layout><Layout name="compact">' + tag + '</Layout></Layouts><Script><![CDATA[' +
			tag + ']]></Script></Form></FDL>';
		const edits = planAttributes(source, [0, 0, 0, 0], 'Button', { left: '12%', text: "a'b & <c", enable: 'false' });
		const after = edits.reverse().reduce((text, edit) =>
			text.slice(0, edit.start) + edit.text + text.slice(edit.end), source);
		assert.equal(after, source.replace('-->' + tag, "--><Button id='btn' text = 'a&apos;b &amp; &lt;c' left='12%' enable='false' />"));
		assert.deepEqual(planAttributes('<!DOCTYPE FDL><FDL/>', [], 'FDL', { text: 'x' }), []);
	});

	test('keeps right/bottom, stretched and sibling-relative percent anchors', () => {
		const rect = { x: 30, y: 40, width: 120, height: 60 };
		const attrs = { left: 'ref:10%', right: '20px', bottom: '10%', height: '60' };
		const siblings = new Map([['ref', { ...rect, width: 50 }]]);
		assert.deepEqual(positionChanges(attrs, rect, { ...rect, x: 35, y: 45 }, { width: 170, height: 200 }, siblings),
			{ left: 'ref:20%', right: '15px', bottom: '7.5%' });
		assert.deepEqual(positionChanges(attrs, rect, { ...rect, width: 130, height: 80 }, { width: 170, height: 200 }, siblings),
			{ right: '10px', bottom: '0%', height: '80' });
	});

	test('connects a Form event to a new function, or to the one that already exists', () => {
		const source = '<FDL><Form id="Work"><Script type="xscript5.1"><![CDATA[this.fnInit = function() {};]]></Script></Form></FDL>';
		const target = { indices: [0], tag: 'Form', name: 'onload', bound: false, eventType: 'nexacro.LoadEventInfo' };
		const created = planEventHandler(source, { ...target, handler: 'Work_onload' });
		assert.deepEqual(created.edits[0], { start: 20, end: 20, text: ' onload="Work_onload"' });
		assert.match(created.script, /^this\.fnInit = .*\n\nthis\.Work_onload = function\(obj:nexacro\.Form,e:nexacro\.LoadEventInfo\)/);
		assert.equal(planEventHandler(source, { ...target, handler: 'fnInit' }).edits.length, 1);
	});

	test('moveElement preserves comments, indentation, CRLF and self-closing/multi-line tags', () => {
		const source = [
			'<FDL><Form id="Main"><Layouts><Layout>',
			'  <!-- keep comment -->',
			'  <Button id="A"/>',
			'  <Div id="B">',
			'    <Layouts><Layout><Static id="Inner"/></Layout></Layouts>',
			'  </Div>',
			'  <Edit id="C"/>',
			'</Layout></Layouts></Form></FDL>',
		].join('\r\n');

		// Move self-closing A after multi-line B.
		const moveDown = moveElement(source, [0, 0, 0, 0], [0, 0, 0, 1], 'after');
		assert.equal(moveDown.length, 2);
		assert.equal(applyEdits(source, moveDown), [
			'<FDL><Form id="Main"><Layouts><Layout>',
			'  <!-- keep comment -->',
			'  <Div id="B">',
			'    <Layouts><Layout><Static id="Inner"/></Layout></Layouts>',
			'  </Div>',
			'  <Button id="A"/>',
			'  <Edit id="C"/>',
			'</Layout></Layouts></Form></FDL>',
		].join('\r\n'));

		// Move C before A (leaves comment above A intact).
		const moveUp = moveElement(source, [0, 0, 0, 2], [0, 0, 0, 0], 'before');
		assert.equal(applyEdits(source, moveUp), [
			'<FDL><Form id="Main"><Layouts><Layout>',
			'  <!-- keep comment -->',
			'  <Edit id="C"/>',
			'  <Button id="A"/>',
			'  <Div id="B">',
			'    <Layouts><Layout><Static id="Inner"/></Layout></Layouts>',
			'  </Div>',
			'</Layout></Layouts></Form></FDL>',
		].join('\r\n'));

		// Move multi-line B after C.
		const moveBlock = moveElement(source, [0, 0, 0, 1], [0, 0, 0, 2], 'after');
		assert.equal(applyEdits(source, moveBlock), [
			'<FDL><Form id="Main"><Layouts><Layout>',
			'  <!-- keep comment -->',
			'  <Button id="A"/>',
			'  <Edit id="C"/>',
			'  <Div id="B">',
			'    <Layouts><Layout><Static id="Inner"/></Layout></Layouts>',
			'  </Div>',
			'</Layout></Layouts></Form></FDL>',
		].join('\r\n'));
	});

	test('moveElement handles inline elements, inline comments, no-ops and rejects cross-parent or DOCTYPE', () => {
		const inline = '<FDL><Form><Layouts><Layout><!-- c --><Button id="A"/><Edit id="B"/><Static id="C"/></Layout></Layouts></Form></FDL>';
		assert.equal(
			applyEdits(inline, moveElement(inline, [0, 0, 0, 0], [0, 0, 0, 2], 'after')),
			'<FDL><Form><Layouts><Layout><!-- c --><Edit id="B"/><Static id="C"/><Button id="A"/></Layout></Layouts></Form></FDL>',
		);
		assert.equal(
			applyEdits(inline, moveElement(inline, [0, 0, 0, 2], [0, 0, 0, 0], 'before')),
			'<FDL><Form><Layouts><Layout><!-- c --><Static id="C"/><Button id="A"/><Edit id="B"/></Layout></Layouts></Form></FDL>',
		);
		// No-ops.
		assert.deepEqual(moveElement(inline, [0, 0, 0, 0], [0, 0, 0, 0], 'before'), []);
		assert.deepEqual(moveElement(inline, [0, 0, 0, 0], [0, 0, 0, 1], 'before'), []);
		assert.deepEqual(moveElement(inline, [0, 0, 0, 1], [0, 0, 0, 0], 'after'), []);
		// Different parent or DOCTYPE.
		assert.deepEqual(moveElement(inline, [0, 0, 0, 0], [0, 0, 1, 0], 'before'), []);
		assert.deepEqual(moveElement('<!DOCTYPE FDL>' + inline, [0, 0, 0, 0], [0, 0, 0, 2], 'after'), []);
	});

	test('moveElement keeps the lines inside the element, which can belong to CDATA', () => {
		const source = '<A>\n  <B><![CDATA[x\n  y]]></B>\n    <C/>\n</A>';
		assert.equal(applyEdits(source, moveElement(source, [0], [1], 'after')), '<A>\n    <C/>\n    <B><![CDATA[x\n  y]]></B>\n</A>');
	});

	test('planText writes into CDATA and escapes other text', () => {
		const text = (body: string, value: string) => {
			const source = '<A><Col>' + body + '</Col></A>';
			return applyEdits(source, planText(source, [0], 'Col', value));
		};
		assert.equal(text('<![CDATA[old]]>', 'a < b'), '<A><Col><![CDATA[a < b]]></Col></A>');
		assert.equal(text('<![CDATA[old]]>', ']]>'), '<A><Col>]]&gt;</Col></A>');
		assert.equal(text('old', 'a < b'), '<A><Col>a &lt; b</Col></A>');
	});

	test('parseTsv parses Excel tab-separated rows with CRLF and quotes', () => {
		assert.deepEqual(parseTsv('Kim\t30\r\nLee\t25\r\n'), [['Kim', '30'], ['Lee', '25']]);
		assert.deepEqual(parseTsv('"a""b"\t"c\td"\n1\t2'), [['a"b', 'c\td'], ['1', '2']]);
		assert.deepEqual(parseTsv(''), []);
	});
});
