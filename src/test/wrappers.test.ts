import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { analyzeFormCalls } from '../core/calls';
import { findTransactionWrappers } from '../core/wrappers';
import { projectWrappers } from '../project/commonScripts';
import { loadNexacroProject } from '../project/xprj';

const COMMON = `
include "lib::util.xjs";
var pForm = nexacro.Form.prototype;
/** 공통 조회 */
pForm.gfnTransaction = function (strSvcId, strSvcUrl, inData, outData, strArg, callBackFnc, isAsync, nType) {
	if (this.gfnIsNull(callBackFnc)) callBackFnc = "fnCallback";
	if (isAsync != true && isAsync != false) isAsync = true;
	if (nType == null) { nType = 2; }
	var svcid = { "start": new Date(), "svcId": strSvcId, "callback": callBackFnc };
	var strUrl = "";
	strUrl = "svcUrl::" + strSvcUrl;
	strArg = strArg + " lang=ko";
	this.transaction(JSON.stringify(svcid), strUrl, inData, outData, strArg, "gfnCallback", isAsync, nType, false);
};`;
const find = async (...common: string[]) => (await findTransactionWrappers(common)).flat();
const calls = async (script: string, ...common: string[]) => analyzeFormCalls(script, await find(...common)).transactions;

suite('common transaction functions', () => {
	test('reads service ID, URL, Datasets and defaults through the common function body', async () => {
		const script = 'this.gfnTransaction("users", "user/list.do", "ds=dsA:U", "dsB=ds", "p=1");\n'
			+ 'this.gfnTransaction("save", path, "", "", "", "fnSaved", false, 0);\nthis.gfnIsNull("x", "y");';
		const [users, save, ...rest] = await calls(script, COMMON);
		assert.equal(rest.length, 0);
		assert.deepEqual([users.svcId, users.url, users.inDatasets, users.outDatasets, users.arguments, users.callback, users.async, users.dataType, users.compress],
			['users', 'svcUrl::user/list.do', 'ds=dsA:U', 'dsB=ds', 'p=1 lang=ko', 'fnCallback', true, 2, false]);
		assert.equal(script.slice(users.urlRange!.from, users.urlRange!.to), '"user/list.do"');
		assert.deepEqual([save.url, save.urlTemplate, save.dynamic, save.callback, save.async, save.dataType],
			[undefined, 'svcUrl::{{path}}', { url: 'path' }, 'fnSaved', false, 0]);
	});

	test('follows the form argument, option objects, other files and promises', async () => {
		const old = 'function gfn_tran(objForm, id, url) { objForm.transaction(id, this.gfnGetUrl(objForm, url), "", ""); }';
		const nested = 'this.gfnSearch = (sUrl, sId = "search") => { return new Promise(ok => { this.gfnTransaction(sId, "/v1" + sUrl); }); };';
		const option = 'var gfn = { call: function (opt) { var o = opt || {}; application.transaction(opt.id, opt.url, opt.inds); } };';
		const read = async (script: string) => (await calls(script, nested, option, COMMON, old)).map(({ svcId, url }) => [svcId, url]);
		assert.deepEqual(await read('gfn_tran(this, "a", "svc::a.do");'), [['a', 'svc::a.do']]);
		assert.deepEqual(await read('nexacro.getApplication().gfnSearch("/list");'), [['search', 'svcUrl::/v1/list']]);
		assert.deepEqual(await read('var opt = { id: "o", url: "svc::o.do" }; gfn.call(opt); this.ds.call("x");'), [['o', 'svc::o.do']]);
	});

	test('uses functions of the form itself and leaves out their inner call', async () => {
		const script = 'this.fnTran = function(id, url) { this.transaction(id, "svc::" + url); };\nthis.fnRun = function() { this.fnTran("a", "a.do"); };';
		assert.deepEqual((await calls(script)).map(call => [call.svcId, call.url]), [['a', 'svc::a.do']]);
		assert.equal((await calls('this.fnTran = function(id, url) { this.transaction(id, url); };')).length, 1);
	});

	test('does not depend on function names and uses parameter names when a value cannot be traced', async () => {
		const queue = 'this.sendToServer = function(strUrl, strSvcId, strInDs, callback) { this.jobs.push({ url: strUrl }); const job = this.jobs.shift(); this.transaction(job.id, job.url, job.input); };';
		const typed = 'include "lib::a.xjs"\nthis.조회 = function(id:String, addr:String) { this.transaction(id, addr); };';
		const read = async (script: string) => (await calls(script, queue, typed)).map(({ svcId, url, inDatasets, callback }) => [svcId, url, inDatasets, callback]);
		assert.deepEqual(await read('this.sendToServer("svc::a.do", "a", "in=ds", "fnDone"); this.조회("b", "svc::b.do");'),
			[['a', 'svc::a.do', 'in=ds', 'fnDone'], ['b', 'svc::b.do', undefined, undefined]]);
	});

	test('ignores functions that do not take a URL and overridden transaction()', async () => {
		assert.deepEqual(await find(
			'this.fnPage = function(page) { this.transaction("s", "svc::list.do", "", "", "page=" + page); };',
			'pForm.transaction = function(id, url) { this.transaction(id, url); };', 'this.broken = function(url { transaction(', '',
		), []);
	});

	test('stays fast when a string is appended many times', async () => {
		const body = 's = s + "a"; t += c ? t + "x" : t + "y"; '.repeat(200);
		const start = performance.now();
		assert.equal((await find(`this.f = function(url, t) { var s = ""; ${body} this.transaction(s, url, t); };`)).length, 1);
		assert.ok(performance.now() - start < 2000);
	});

	test('finds them in project scripts, the application, outside services and registered modules', async () => {
		const dir = await mkdtemp(path.join(tmpdir(), 'fnx-common-'));
		const root = path.join(dir, 'app');
		const define = (name: string, prefix: string) => `this.${name} = function(id, url) { this.transaction(id, "${prefix}" + url); };`;
		const xjs = (code: string) => `<?xml version="1.0" encoding="utf-8"?>\n<Script type="xscript5.1"><![CDATA[${code}]]></Script>`;
		const write = async (file: string, text: string) => {
			await mkdir(path.dirname(path.join(root, file)), { recursive: true });
			await writeFile(path.join(root, file), text);
		};
		try {
			await write('App.xprj', '<Project><TypeDefinition url="typedefinition.xml"/><AppInfos><AppInfo url="App.xadl"/></AppInfos></Project>');
			await write('typedefinition.xml', '<TypeDefinition><Modules><Module url="My.json"/><Module url="None.json"/></Modules><Services>'
				+ '<Service prefixid="ext" type="js" url="../ext/" include_subdir="false"/><Service prefixid="gone" url="../gone/"/></Services></TypeDefinition>');
			await write('App.xadl', `<ADL><Application id="App"/><Script type="xscript5.1"><![CDATA[${define('gfnApp', 'app/')}]]></Script></ADL>`);
			await write('lib/a.xjs', xjs(define('gfnSame', 'a/')));
			await write('lib/b.xjs', '\ufeff' + xjs(define('gfnSame', 'b/')));
			await write('../ext/c.xjs', xjs(define('gfnExt', 'ext/')));
			await write('../ext/sub/d.xjs', xjs(define('gfnSub', 'sub/')));
			await write('_extlib_/Work.js', define('gfnWork', 'work/'));
			await write('script/plain.js', define('send', 'plain/'));
			await write('script/form.xfdl.js', define('built', 'built/'));
			await write('nexacrolib/component/My.json', '{ "scripts": ["My/my.js"] }');
			await write('nexacrolib/component/My/my.js', define('gfnModule', 'module/'));
			const project = await loadNexacroProject(path.join(root, 'App.xprj'));
			const names = async (first: string[] = []) => Object.fromEntries((await projectWrappers(project, undefined, first)).map(({ name, fields }) => [name, fields.url![0]]));
			const all = { gfnApp: 'app/', gfnExt: 'ext/', gfnModule: 'module/', gfnWork: 'work/', send: 'plain/' };
			assert.deepEqual(await names(), { ...all, gfnSame: 'a/' });
			assert.deepEqual(await names([path.join(root, 'lib', 'b.xjs')]), { ...all, gfnSame: 'b/' });
			await write('lib/a.xjs', xjs(define('gfnSame', 'changed/')));
			assert.deepEqual(await names(), { ...all, gfnSame: 'changed/' });
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
