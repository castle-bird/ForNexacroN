import assert from 'node:assert/strict';
import { analyzeFormCalls } from '../core/calls';
import { lintXscript, preprocessXscript } from '../core/xscript';

suite('Phase 1a xscript5.1 & calls', () => {
	test('preprocessXscript preserves exact UTF-16 length and ignores colons in ternaries/objects/regex/templates', () => {
		const src = [
			'include "lib::common.xjs";',
			'this.btnOk_onclick = function(obj:nexacro.Button, e:nexacro.ClickEventInfo):void {',
			'\tvar map = { key: obj ? "a:b" : "c:d" };',
			'\tvar re = /foo:bar/;',
			'\tvar tpl = `x:${map.key}`;',
			'\t// include "fake::comment.xjs";',
			'};',
		].join('\r\n');

		const pre = preprocessXscript(src);
		assert.equal(pre.js.length, src.length);
		assert.equal(pre.includes.length, 1);
		assert.equal(pre.includes[0].specifier, 'lib::common.xjs');
		assert.equal(pre.includes[0].prefix, 'lib');
		assert.equal(pre.includes[0].hasSemicolon, true);
		assert.deepEqual(
			pre.paramTypes.map(p => [p.name, p.typeName]),
			[['obj', 'nexacro.Button'], ['e', 'nexacro.ClickEventInfo']],
		);
		assert.match(pre.js, /key: obj \? "a:b" : "c:d"/);
		assert.match(pre.js, /\/foo:bar\//);
	});

	test('lintXscript catches nexacrodeploy.exe incompatible syntax in es5 and es2015 modes', () => {
		const bad = [
			'include "common.xjs"',
			'this.fn = function(obj:nexacro.Button) {',
			'  var a:String = "x";',
			'  const v = obj?.id ?? "";',
			'  const copy = { ...obj };',
			'  return copy;',
			'};',
		].join('\n');

		const es2015Codes = new Set(lintXscript(bad, 'es2015').map(d => d.code));
		assert.ok(es2015Codes.has('xscript-include-semicolon'));
		assert.ok(es2015Codes.has('xscript-include-prefix'));
		assert.ok(es2015Codes.has('xscript-var-type'));
		assert.ok(es2015Codes.has('xscript-optional-chaining'));
		assert.ok(es2015Codes.has('xscript-nullish-coalescing'));
		assert.ok(es2015Codes.has('xscript-object-spread'));
		assert.equal(es2015Codes.has('xscript-es5-decl'), false);

		const es5Codes = new Set(lintXscript('const x = () => `a`;', 'es5').map(d => d.code));
		assert.ok(es5Codes.has('xscript-es5-decl'));
		assert.ok(es5Codes.has('xscript-es5-arrow'));
		assert.ok(es5Codes.has('xscript-es5-template'));

		const validEs2015 = 'include "lib::common.xjs";\nthis.fn = function(obj:nexacro.Button) { const a = [1]; return [...a]; };';
		assert.deepEqual(lintXscript(validEs2015, 'es2015'), []);
	});

	test('analyzeFormCalls extracts transaction, custom wrapper, popups, and symbols with JSDoc', () => {
		const src = `
/**
 * 사용자 목록 조회
 */
this.fnSearch = function(obj:nexacro.Button, e:nexacro.ClickEventInfo) {
	var strUrl = "svc::/api/users/list.do";
	this.transaction("search", strUrl, "in=dsSearch:U", "dsList=out", "p=1", "fnCallback");
	this.gfnTransaction("save", "svc::/api/users/save.do", "in=dsList:U", "", "", "fnCallback");
	nexacro.open("popUser", "Base::Form_Popup.xfdl", this.getOwnerFrame());
};`;
		const res = analyzeFormCalls(src, [
			{ name: 'gfnTransaction', svcId: 0, url: 1, inDs: 2, outDs: 3, args: 4, callback: 5 },
		]);
		assert.equal(res.symbols.length, 1);
		assert.equal(res.symbols[0].name, 'fnSearch');
		assert.equal(res.symbols[0].doc, '사용자 목록 조회');
		assert.equal(res.transactions.length, 2);
		assert.equal(res.transactions[0].url, 'svc::/api/users/list.do');
		assert.equal(res.transactions[1].callee, 'gfnTransaction');
		assert.equal(res.popups.length, 1);
		assert.equal(res.popups[0].formUrl, 'Base::Form_Popup.xfdl');
	});
});
