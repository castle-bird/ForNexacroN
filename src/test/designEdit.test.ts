import assert from 'node:assert/strict';
import { planAttributes, positionChanges } from '../core/designEdit';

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
});
