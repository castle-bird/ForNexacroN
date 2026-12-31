import assert from 'node:assert/strict';
import { commonSymbols } from '../core/commonSymbols';
import { ParsedScripts } from '../core/jsAst';
import { parseJsDoc, precedingJsDoc } from '../core/jsDoc';
import type { MetaMethod, MetaProperty, SdkMetaIndex } from '../core/metainfoTypes';
import { scriptCompletions } from '../core/scriptCompletion';
import { scriptHover, scriptSignature } from '../core/scriptHelp';
import type { ScriptScope } from '../core/scriptScope';

const method = (name: string, args: string[] = [], description = ''): MetaMethod =>
	({ name, syntax: '', returnType: '', description, args: args.map(arg => ({ name: arg, type: 'String', description: arg + ' 설명' })) });
const object = (shortName: string, methods: MetaMethod[], properties: Partial<MetaProperty>[] = []) =>
	['nexacro.' + shortName, { id: 'nexacro.' + shortName, shortName, registration: 'allow', description: shortName + ' 설명', methods, properties, events: [], statuses: [], controls: [] }] as const;
const meta = {
	objects: Object.fromEntries([
		object('Form', [method('transaction', ['id', 'url'])]), object('NexacroAPI', [method('open', ['id'])]),
		object('Grid', [method('setCellProperty', ['band', 'cell'], '셀을 바꿉니다')], [{ name: 'cellcount', edittype: 'Number', description: '셀 수' }]),
		object('Dataset', [method('getColumn', ['row', 'column']), { ...method('move', ['nTop', 'nLeft', 'nWidth']), syntax: 'Dataset.move(nLeft,nTop[,nWidth])' }]), object('GridClickEventInfo', [], [{ name: 'row', description: '행' }]),
	]),
	byShortName: Object.fromEntries(['Form', 'Grid', 'Dataset', 'GridClickEventInfo'].map(name => [name, 'nexacro.' + name])),
} as unknown as SdkMetaIndex;
const scope: ScriptScope = {
	meta,
	formXml: '<FDL><Form id="F"><Layouts><Layout><Div id="Box"><Layouts><Layout><Grid id="List"/></Layout></Layouts></Div></Layout></Layouts><Objects><Dataset id="ds"/></Objects></Form></FDL>',
	includes: [{ specifier: 'lib::a.xjs', resolvedPath: '/a.xjs', symbols: [
		{ name: 'showNotice', params: ['msg', 'type'], doc: '알림\n둘째 줄\n@param {String} msg 내용\n@param type - 종류\n  이어짐\n@return {void}', line: 3 },
		{ name: 'toDate', params: ['v'], doc: '날짜', line: 9, global: true },
	] }],
};
/** `|`가 커서 자리다 */
const at = <T>(code: string, run: (script: string, pos: number, scope: ScriptScope) => T, where = scope) => run(code.replace('|', ''), code.indexOf('|'), where);
const labels = (code: string, explicit = false) => at(code, (script, pos) => scriptCompletions(script, pos, scope, explicit)?.options.map(option => option.label));
const LOCAL = '/**\n * 조회\n * @param {Number} page 쪽\n */\nthis.search = function(page, size) {};\n';

suite('Script help', () => {
	test('reads JSDoc text and parameters', () => {
		const banner = '/***********\n * 이름 : a\n ***********/\nfn';
		assert.equal(precedingJsDoc(banner, banner.indexOf('fn')), '이름 : a');
		assert.equal(precedingJsDoc('/* 주석 */ fn', 9), '');
		const url = 'a = "/*";\n/**\n * 주소(/api/*) 조회\n */\nfn';
		assert.equal(precedingJsDoc(url, url.indexOf('fn')), '주소(/api/*) 조회');
		assert.deepEqual(parseJsDoc(scope.includes[0].symbols[0].doc, ['msg', 'type']), {
			description: '알림\n둘째 줄\n반환: {void}',
			args: [{ name: 'msg', type: 'String', description: '내용' }, { name: 'type', type: '', description: '종류\n이어짐' }],
		});
		assert.deepEqual(parseJsDoc('설명만', ['a']), { description: '설명만', args: [] });
	});

	test('finds functions that need no include', async () => {
		const code = '/** 첫째 */\nvar a = function(x) {},\n/** 둘째 */\nb = function(y) {};\nnexacro.Form.prototype.c = function() {};\n(function() { function hidden() {} })();';
		const ast = await new ParsedScripts([code], () => Promise.resolve()).ast(0);
		assert.deepEqual(commonSymbols(ast, code, true).map(({ name, doc, line, global }) => [name, doc, line, global]), [['a', '첫째', 2, true], ['b', '둘째', 4, true], ['c', '', 5, undefined]]);
	});

	test('describes members of components, Datasets, typed parameters and variables', () => {
		const title = (code: string) => at(code, scriptHover)?.title;
		assert.equal(title('this.Box.form.Li|st.x()'), 'List : Grid');
		assert.equal(title('this.Box.form.List.setCell|Property("body")'), 'Grid.setCellProperty(band, cell)');
		assert.equal(title('this.ds.get|Column(0)'), 'Dataset.getColumn(row, column)');
		assert.equal(title('this.f = function(obj:nexacro.Grid, e:nexacro.GridClickEventInfo) { e.ro|w; }'), 'GridClickEventInfo.row');
		assert.equal(title('this.f = function(obj:nexacro.Grid) { ob|j; }'), 'obj : nexacro.Grid');
		assert.equal(title('var grid = this.Box.form.List;\ngrid.set_cell|count(1);'), 'Grid.cellcount : Number');
		// 다른 함수나 주석의 같은 이름은 다른 변수다
		assert.equal(title('this.a = function() { var obj = this.ds; };\nthis.f = function(obj:nexacro.Grid) { obj.set_cell|count(1); }'), 'Grid.cellcount : Number');
		assert.equal(title('// g = this.ds;\nthis.a = function() { var g = this.ds; };\ng.get|Column(0)'), undefined);
		assert.equal(title('nexacro.op|en("a")'), 'nexacro.open(id)');
		assert.equal(title('other.op|en("a")'), undefined);
	});

	test('describes functions of the Script and of common scripts with their parameters', () => {
		assert.deepEqual(at(LOCAL + 'this.sea|rch(1);', scriptHover), {
			from: LOCAL.length + 5, to: LOCAL.length + 11, title: 'search(page, size)', body: '조회',
			args: [{ name: 'page', type: 'Number', description: '쪽' }, { name: 'size', type: '', description: '' }],
		});
		assert.equal(at('this.showNo|tice()', scriptHover)?.title, 'showNotice(msg, type) — lib::a.xjs');
		assert.equal(at('toDa|te()', scriptHover)?.title, 'toDate(v) — lib::a.xjs');
		assert.equal(at('this.toDa|te()', scriptHover), undefined);
		assert.equal(at('// this.showNo|tice()', scriptHover), undefined);
		assert.equal(at('"this.showNo|tice"', scriptHover), undefined);
	});

	test('shows the signature and the current argument', () => {
		const active = (code: string) => at(code, (script, pos) => {
			const info = scriptSignature(script, pos, scope);
			return info && [info.label, info.label.slice(...info.params[info.active!]), info.paramDoc];
		});
		assert.deepEqual(active(LOCAL + 'this.search(|'), ['search(page, size)', 'page', '쪽']);
		assert.deepEqual(active('this.showNotice("a", |)'), ['showNotice(msg, type)', 'type', '종류\n이어짐']);
		assert.deepEqual(active('this.ds.getColumn(0, |)'), ['getColumn(row, column)', 'column', 'column 설명']);
		assert.deepEqual(active('unknown.getColumn(|)'), ['getColumn(row, column)', 'row', 'row 설명']);
		assert.equal(active('this.getColumn(|)'), undefined);
		assert.deepEqual(active('this.ds.move(1, |)'), ['Dataset.move(nLeft,nTop[,nWidth])', 'nTop', 'nTop 설명']);
		assert.deepEqual(at('this.none = function() {};\nthis.none(|)', scriptSignature)?.params, []);
		assert.deepEqual(active('toDate(|)'), ['toDate(v)', 'v', undefined]);
		assert.equal(active('this.nothing(|)'), undefined);
		assert.equal(active('this.search(1)|'), undefined);
	});

	test('suggests members by type and nothing inside comments, strings or new names', () => {
		assert.deepEqual(labels('this.Box.form.|'), ['List', 'transaction']);
		assert.deepEqual(labels('this.ds.g|'), ['getColumn', 'move']);
		assert.deepEqual(labels(LOCAL + 'this.|')?.slice(0, 4), ['Box', 'ds', 'search', 'showNotice']);
		assert.deepEqual(labels('var d = toD|'), ['toDate']);
		assert.deepEqual(labels('var g = this.Box.form.List;\ng.|'), ['cellcount', 'setCellProperty']);
		for (const code of ['// this.|', '/* this.| */', '"this.|"', '"this.|', '/* this.|', '`this.|', 'var toD|', 'a.b.c1|', '1to|']) { assert.equal(labels(code), undefined, code); }
		assert.deepEqual(labels('`${this.ds.|}`'), ['getColumn', 'move']);
		assert.equal(labels('t|'), undefined);
		assert.deepEqual(labels('|', true), ['toDate']);
	});
});
