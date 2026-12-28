import assert from 'node:assert/strict';
import { analyzeFormCalls } from '../core/calls';
import { lintXscript, preprocessXscript } from '../core/xscript';

suite('Phase 1a xscript5.1 & calls', () => {
	test('preprocessXscript preserves UTF-16 length, scopes param types per function, and keeps statement boundary', () => {
		const src = [
			'include /*note*/ "lib::common.xjs" /*end*/ ;',
			'if (false) include "lib::cond.xjs";',
			'this.btnOk_onclick = function(obj:/*hint*/nexacro.Button, e:nexacro.ClickEventInfo):void {',
			'\tvar map = { key: obj ? "a:b" : "c:d" };',
			'\tvar re = /foo:bar/;',
			'\tvar tpl = `x:${map.key}`;',
			'\t// include "fake::comment.xjs";',
			'};',
			'this.other = function(e) { return e; };',
		].join('\r\n');

		const pre = preprocessXscript(src);
		assert.equal(pre.js.length, src.length);
		assert.equal(pre.includes.length, 2);
		assert.equal(pre.includes[0].hasSemicolon, true);
		assert.deepEqual(
			pre.paramTypes.map(p => [p.name, p.typeName]),
			[['obj', 'nexacro.Button'], ['e', 'nexacro.ClickEventInfo']],
		);
		// `other` 함수의 위치는 첫 번째 함수 파라미터 `e`의 스코프 바깥이어야 한다
		const otherPos = src.indexOf('return e;');
		const leaked = pre.paramTypes.find(p => p.name === 'e' && otherPos >= p.scopeFrom && otherPos <= p.scopeTo);
		assert.equal(leaked, undefined);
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

		const es5Codes = new Set(lintXscript('const { x } = obj; function f(a = 1) { return () => `${a}`; }', 'es5').map(d => d.code));
		assert.ok(es5Codes.has('xscript-es5-decl'));
		assert.ok(es5Codes.has('xscript-es5-arrow'));
		assert.ok(es5Codes.has('xscript-es5-template'));
		assert.ok(es5Codes.has('xscript-es5-destructuring'));
		assert.ok(es5Codes.has('xscript-es5-default-param'));

		const validEs2015 = 'include "lib::common.xjs";\nthis.fn = function(obj:nexacro.Button) { const a = [1]; return [...a]; };';
		assert.deepEqual(lintXscript(validEs2015, 'es2015'), []);
	});

	test('analyzeFormCalls scopes string variables per function and ignores non-form transaction calls', () => {
		const src = `
/**
 * 사용자 목록 조회
 */
this.fnSearch = function(obj:nexacro.Button, e:nexacro.ClickEventInfo) {
	var strUrl = "svc::/api/users/list.do";
	this.transaction("search", strUrl, "in=dsSearch:U", "dsList=out", "p=1", "fnCallback");
	this.gfnTransaction("save", "svc::/api/users/save.do", "in=dsList:U", "", "", "fnCallback");
	otherObj.transaction("ignored", "svc::/other.do");
	nexacro.open("popUser", "Base::Form_Popup.xfdl", this.getOwnerFrame());
};
this.fnSecond = function() {
	var strUrl = "svc::/api/orders/list.do";
	this.transaction("orders", strUrl, "", "dsOrder=out", "", "fnCallback");
};`;
		const res = analyzeFormCalls(src, [
			{ name: 'gfnTransaction', svcId: 0, url: 1, inDs: 2, outDs: 3, args: 4, callback: 5 },
		]);
		assert.equal(res.symbols.length, 2);
		assert.equal(res.symbols[0].name, 'fnSearch');
		assert.equal(res.symbols[0].doc, '사용자 목록 조회');
		// otherObj.transaction은 제외되고 함수별 strUrl 스코프가 유지되어야 한다
		assert.equal(res.transactions.length, 3);
		assert.equal(res.transactions[0].url, 'svc::/api/users/list.do');
		assert.equal(res.transactions[1].callee, 'gfnTransaction');
		assert.equal(res.transactions[2].url, 'svc::/api/orders/list.do');
		assert.equal(res.popups.length, 1);
		assert.equal(res.popups[0].formUrl, 'Base::Form_Popup.xfdl');
	});
});
