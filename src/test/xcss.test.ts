import assert from 'node:assert/strict';
import { classesFor, matchStyles, parseXcss, splitTop } from '../core/xcss';

const source = '\uFEFF<?xml version="1.0" encoding="utf-8"?>\r\n<XCSS version="1.1">\r\n  <Predefines>\r\n' +
	'    <Define id="Base" value="12px &quot;Sample Font&quot;"/>\r\n  </Predefines>\r\n  <CSSData><![CDATA[\r\n' +
	'/* .Button { color : red; } */\r\n.Button,.FileDownload\r\n{\r\n\tfont :  -nexa-define(--Base);\r\n\tbackground : URL("a;b.png"), rgb(1,2,3);\r\n}\r\n' +
	'.Button.btn_main[status=mouseover]\r\n{\r\n\tcolor : blue;\r\n}\r\n.Button.btn_main\r\n{\r\n\t-nexa-text-align : left;\r\n}\r\n' +
	'.btn_main\r\n{\r\n\tcolor : green;\r\n}\r\n.Div .Button\r\n{\r\n\tcolor : green;\r\n}\r\n.Grid .body .cell[status=enabled]\r\n{\r\n}\r\n]]></CSSData>\r\n</XCSS>';

suite('XCSS', () => {
	test('reads the original XCSS wrapper and preserves the selector line', () => {
		const legacy = '<?xml version="1.0"?>\n<XCSS version="1.0"><![CDATA[\n.Static.menu { color: #a9aaaa; }\n]]></XCSS>';
		assert.deepEqual(parseXcss(legacy), [{ selectors: ['.Static.menu'], line: 3, values: [['color', '#a9aaaa']] }]);
	});

	test('keeps file lines through comments and resolves predefined values', () => {
		const rules = parseXcss(source);
		const lines = source.split('\r\n');
		assert.equal(rules.length, 6);
		for (const rule of rules) {
			assert.equal(lines[rule.line - 1], rule.selectors.join(','));
		}
		assert.deepEqual(rules[0].values, [['font', '12px "Sample Font"'], ['background', 'URL("a;b.png"), rgb(1,2,3)']]);
	});

	test('reads spaced states and long trailing comments', () => {
		const text = "<XCSS><CSSData><![CDATA[.Button[status = 'mouseover'] .icon { color : red; }/*" + 'x'.repeat(200_000) + '*/]]></CSSData></XCSS>';
		const started = performance.now();
		const files = [{ uri: 'theme::sample/theme.xcss', rules: parseXcss(text) }];
		assert.ok(performance.now() - started < 500);
		assert.deepEqual(matchStyles(files, 'Button', []).map(match => [match.state, match.part]), [['mouseover', '.icon']]);
	});

	test('matches only selectors that the compiler emits, strongest first', () => {
		const files = [{ uri: 'theme::sample/theme.xcss', rules: parseXcss(source) }];
		assert.deepEqual(matchStyles(files, 'Button', ['btn_main', 'other']).map(match => [match.state, match.values[0][0]]),
			[['mouseover', 'color'], ['', '-nexa-text-align'], ['', 'font']]);
		assert.deepEqual(matchStyles(files, 'Grid', []).map(match => [match.part, match.state]), [['.body .cell[status=enabled]', '']]);
		assert.deepEqual(matchStyles(files, 'Div', []), []);
		assert.deepEqual(classesFor(files, 'Button'), ['btn_main']);
		assert.deepEqual(splitTop('1px solid rgb(1,2,3),2px solid red', ','), ['1px solid rgb(1,2,3)', '2px solid red']);
	});
});
