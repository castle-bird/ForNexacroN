import assert from 'node:assert/strict';
import { datasetScore, matchAction, parseMappings, serverDatasets, transactionPath } from '../core/actionMapping';
import { analyzeFormCalls } from '../core/calls';

const CONTROLLER = [
	'package sample.user;',
	'// @RequestMapping("/commented")',
	'@Controller',
	'@RequestMapping(value = "/user", method = RequestMethod.POST)',
	'public class UserController {',
	'\t/* @GetMapping("/old") */',
	'\t@PostMapping("/selectList.do")',
	'\tpublic NexacroResult selectList(@ParamDataSet(name = "dsSearch") Map<String, String> search, @ParamDataSet("dsPage") Page page) {',
	'\t\tresult.addDataSet("dsUsers", users);',
	'\t}',
	'\t@RequestMapping(path = {"/save", "/up" + "date"}, method = {RequestMethod.PUT, RequestMethod.PATCH})',
	'\tpublic void save() {}',
	'\t@RequestMapping("/item/{id}")',
	'\tpublic void item(@PathVariable String id) {}',
	'\tstatic class Nested { @GetMapping("/nested") void nested() {} }',
	'}',
].join('\r\n');

suite('transaction URL → Controller', () => {
	test('reads class and method paths, HTTP methods, Dataset names and positions', () => {
		const mappings = parseMappings(CONTROLLER);
		assert.deepEqual(mappings.map(m => `${m.verbs.join('|')} ${m.path} ${m.className}.${m.method}`), [
			'POST /user/selectList.do UserController.selectList',
			'PUT|PATCH /user/save UserController.save',
			'PUT|PATCH /user/update UserController.save',
			'POST /user/item/{id} UserController.item',
			'GET /user/nested Nested.nested',
		]);
		assert.deepEqual([mappings[0].inputs, mappings[0].outputs], [['dsSearch', 'dsPage'], ['dsUsers']]);
		assert.equal(CONTROLLER.split('\r\n')[mappings[0].line].slice(mappings[0].ch).startsWith('selectList('), true);
	});

	test('combines the service URL and drops origin, query and extension', () => {
		assert.equal(transactionPath('svc::user/selectList.do?x=1', 'http://localhost:8080/app/'), '/app/user/selectList');
		assert.equal(transactionPath('svc::/user/list', '../../server/./api'), '/server/api/user/list');
		assert.equal(transactionPath('https://host.example/app/user/list.do#top'), '/app/user/list');
		assert.equal(transactionPath('unknown::user/list'), '/user/list');
	});

	test('prefers literal segments and fewer skipped context segments', () => {
		const best = (action: string, paths: string[]) => paths.map(path => ({ path, score: matchAction(action, path) }))
			.filter(m => m.score).sort((a, b) => b.score - a.score).map(m => m.path);
		assert.deepEqual(best('/app/user/list', ['/list', '/user/{id}', '/user/list.do', '/{a}/{b}/{c}', '/user', '/other/list']),
			['/user/list.do', '/user/{id}', '/list', '/{a}/{b}/{c}']);
		assert.equal(matchAction('/app/user/listAll', '/user/list'), 0);
		assert.equal(matchAction('/app/user/7', '/{page}'), 0, 'a catch-all variable must not swallow the context path');
		assert.ok(matchAction('/app/files/a/b', '/files/**'));
		assert.ok(matchAction('/user/7/edit', '/user/{id:[0-9]+}/edit'));
	});

	test('drops only one extension', () => {
		const action = transactionPath('svc::user/list.v2.do');
		assert.equal(action, '/user/list.v2');
		assert.equal(matchAction(action, '/user/list.do'), 0);
		assert.ok(matchAction(action, '/user/list.v2.do'));
		assert.ok(matchAction(action, '/user/list.v2'));
	});

	test('applies path variable constraints, including nested braces', () => {
		const match = (action: string, path: string) => Boolean(matchAction(action, path));
		assert.deepEqual([match('/user/12', '/user/{id:[0-9]+}'), match('/user/abc', '/user/{id:[0-9]+}')], [true, false]);
		assert.deepEqual([match('/user/12', '/user/{id:[0-9]{2}}'), match('/user/123', '/user/{id:[0-9]{2}}')], [true, false]);
		assert.deepEqual([match('/file/a-7', '/file/{name:[a-z]+}-{no:\\d{1,2}}'), match('/file/a-x', '/file/{name:[a-z]+}-{no:\\d{1,2}}')], [true, false]);
		assert.ok(match('/user/12/edit', '/user/{id:[^/]{2}}/edit'));
		for (const javaOnly of ['\\d++', '[a-z&&[^b]]+', '(?i)abc', '[']) {
			assert.ok(match('/user/b1', `/user/{id:${javaOnly}}`), javaOnly);
		}
	});

	test('ranks equal paths by server Dataset names', () => {
		const inputs = serverDatasets('dsSearch=dsClient:U  dsPage=dsPaging', 'in');
		const outputs = serverDatasets('dsList=dsUsers', 'out');
		assert.deepEqual([inputs, outputs], [['dsSearch', 'dsPage'], ['dsUsers']]);
		const [select, , , item] = parseMappings(CONTROLLER);
		assert.ok(datasetScore(select, inputs, outputs) > datasetScore(item, inputs, outputs));
	});

	test('keeps the URL argument position for this.transaction and wrappers', () => {
		const script = 'var url = "svc::a.do";\nthis.transaction("a", url, "in=ds", "ds=out");\nthis.gfnTran("b", "x", "svc::b.do" );\nthis.transaction("c", "svc::" + id);';
		const { transactions } = analyzeFormCalls(script, [{ name: 'gfnTran', fields: { svcId: [{ arg: 0 }], url: [{ arg: 2 }] } }]);
		assert.deepEqual(transactions.map(t => [t.url, script.slice(t.urlRange!.from, t.urlRange!.to)]),
			[['svc::a.do', 'url'], ['svc::b.do', '"svc::b.do"'], [undefined, '"svc::" + id']]);
	});
});
