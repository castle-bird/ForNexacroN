import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, rmdir } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync, gzipSync } from 'node:zlib';
import { analyzeFormCalls } from '../core/calls';
import {
	activeEnv, emptyRequest, formatBytes, MAX_BODY_BYTES, prettyBody, prettyJson, queryParams,
	readConfig, readRequest, resolveRequest, withBodyMode, withParams,
	type ApiCookie, type ApiRequest,
} from '../core/apiTest';
import { cookieHeader, matchCookies, parseCookieString, parseSetCookie, readCookies, storeCookies } from '../core/apiCookies';
import { parseCurl } from '../core/apiCurl';
import {
	convertRequestBodyFormat, insertDatasetIntoRequest, parseDatasetBindings, parseTransactionArgs,
	resolveServiceUrl, transactionDrafts,
} from '../core/apiDrafts';
import { extractFormDatasets } from '../core/nexacroData';
import { decodeNexacroJson } from '../core/nexacroJson';
import { decodePlatformXml } from '../core/platformXml';
import { decodeSsv, SSV_RS } from '../core/ssv';
import { executeRequest, type SendOptions } from '../vscode/apiHttp';

const xfdl = '<FDL><Form><Objects><Dataset id="search"><ColumnInfo><Column id="term"/></ColumnInfo></Dataset>'
	+ '<DataObject id="rest" url="svc::/items"/><DataObject id="dynamic"/></Objects></Form></FDL>';
const testDataset = extractFormDatasets(xfdl)[0];
const request = (bodyMode: ApiRequest['bodyMode'], body = ''): ApiRequest => ({ ...emptyRequest(), bodyMode, body });

suite('API test request core', () => {
	test('resolves variables, query encoding, common headers and form bodies', () => {
		const config = readConfig({ active: 'gone', timeoutMs: 9999999, environments: [{
			name: 'local', variables: [{ key: 'baseUrl', value: 'http://localhost:8080/' }, { key: 'q', value: '가 /&' }],
			headers: [{ key: 'x-common', value: '{{missing}}' }, { key: 'auth', value: '{{unknown}}' }],
		}] });
		assert.equal(config.timeoutMs, 600000);
		const req = readRequest({ method: 'post', url: '{{baseUrl}}/items?q={{q}}&v={{absent}}', headers: [{ key: 'Auth', value: 'local' }],
			bodyMode: 'form', form: [{ key: 'text', value: '{{q}}' }, { key: 'ignore', value: 'x', enabled: false }] });
		const resolved = resolveRequest(req, activeEnv(config));
		assert.equal(resolved.method, 'POST');
		assert.equal(resolved.url, 'http://localhost:8080/items?q=%EA%B0%80%20%2F%26&v={{absent}}');
		assert.equal(resolved.body, 'text=%EA%B0%80%20%2F%26');
		assert.deepEqual(resolved.missing, ['absent', 'missing']);
		assert.deepEqual(resolved.headers.find(([key]) => key === 'Auth'), ['Auth', 'local']);
		assert.equal(withParams('/q?a=1+b&a=%26#part', queryParams('/q?a=1+b&a=%26#part')), '/q?a=1+b&a=%26#part');
	});
	test('wire body modes install a single UTF-8 charset and display SSV separators', () => {
		const req = { ...emptyRequest(), headers: [{ key: 'content-TYPE', value: 'text/plain; charset="euc-kr"; mode=test', enabled: false }] };
		const patch = withBodyMode(req, 'platform-xml');
		assert.equal(patch.headers[0].value, 'text/xml; charset=utf-8; mode=test');
		assert.equal(patch.headers[0].enabled, true);
		assert.equal(prettyBody('SSV:utf-8\x1ea=\x03\x1e'), 'SSV:utf-8\na=<null>\n');
		assert.equal(formatBytes(MAX_BODY_BYTES), '20.00 MB');
	});
	test('RFC cookie domain/path, public suffix, expiry, explicit header and localhost Secure', () => {
		const now = 1000;
		const url = 'https://app.example.com/one/two';
		const jar = storeCookies([], [
			'a=one; Domain=.example.com; HttpOnly', 'b=two; Path=/one/two', 'c=one; Secure; Path=/',
			'bad=1; Domain=com', 'private=1; Domain=github.io', 'expired=1; Max-Age=0; Expires=Wed, 01 Jan 2099 00:00:00 GMT',
		], url, now);
		assert.equal(jar.length, 3);
		assert.equal(jar[0].httpOnly, true);
		assert.equal(jar[0].path, '/one');
		assert.deepEqual(matchCookies(jar, url, now).map(c => c.name), ['b', 'a', 'c']);
		assert.deepEqual(matchCookies(jar, 'https://other.example.com/one/more', now).map(c => c.name), ['a']);
		assert.deepEqual(matchCookies(jar, 'http://app.example.com/ones', now), []);
		assert.equal(cookieHeader(jar, url, now, 'a=explicit'), 'a=explicit; b=two; c=one');
		assert.equal(parseSetCookie('bad=1; Domain=github.io', 'https://user.github.io', now), undefined);
		assert.equal(parseSetCookie('secure=1; Secure', 'http://external.example.com', now), undefined);
		const local = 'http://localhost:8090/login';
		const localJar = storeCookies([], ['sid=1; Secure; Max-Age=1'], local, now);
		assert.equal(cookieHeader(readCookies(localJar), local, now), 'sid=1');
		assert.equal(cookieHeader(localJar, local, now + 1000), '');
		assert.deepEqual(parseCookieString('Cookie: a=left=right; b=2; invalid', local).map(c => c.value), ['left=right', '2']);
	});
	test('imports bash and Windows cmd cURL including Nexacro SSV, XML and JSON', () => {
		const bash = parseCurl("curl 'https://example.com/api' -k -X POST -H 'X-Test: 123' -b 'sid=1' --data-binary $'SSV:utf-8\\x1eErrorCode=0\\x1e'");
		assert.equal(bash.insecure, true);
		assert.equal(bash.request.cookie, 'sid=1');
		assert.equal(bash.request.bodyMode, 'ssv');
		assert.equal(bash.request.body, 'SSV:utf-8' + SSV_RS + 'ErrorCode=0' + SSV_RS);
		assert.equal(parseCurl("curl https://example.com --data-binary $'SSV\\036'").request.body, 'SSV' + SSV_RS);
		const windows = parseCurl('curl ^"https://example.com/api^" ^\r\n  -H ^"Content-Type: text/xml^" ^\r\n  --data-raw ^"^<Root^>^<Parameters/^>^</Root^>^"');
		assert.equal(windows.request.bodyMode, 'platform-xml');
		assert.equal(windows.request.body, '<Root><Parameters/></Root>');
		assert.equal(parseCurl("curl https://example.com --data-raw '{\"Datasets\":[]}'").request.bodyMode, 'nexacro-json');
		assert.throws(() => parseCurl('curl https://example.com --data @file'), /파일/);
	});
	test('prettyJson preserves tokens and formats large input without repeated copies', () => {
		const token = '123456789012345678901234.1234567';
		const row = '{"amount":' + token + ',"text":"x\\u0020y"}';
		const compact = '[' + Array(12000).fill(row).join(',') + ']';
		const formatted = prettyJson(compact);
		assert.ok(formatted.includes('\n    "amount": ' + token));
		assert.ok(formatted.includes('x\\u0020y'));
		assert.equal(formatted.replace(/\s/g, ''), compact);
	});
});

suite('API drafts', () => {
	test('parses quoted arguments and dataset bindings and joins service URLs', () => {
		assert.deepEqual(parseTransactionArgs("p1=val1 p2='hello world' p3=\"quoted\" p4= p5=a=b"), [
			{ id: 'p1', value: 'val1' }, { id: 'p2', value: 'hello world' }, { id: 'p3', value: 'quoted' },
			{ id: 'p4', value: '' }, { id: 'p5', value: 'a=b' },
		]);
		assert.deepEqual(parseDatasetBindings('inDs=search:U in2=list:A dsPlain=dsPlain invalid'), [
			{ serverId: 'inDs', localId: 'search', filter: 'U' }, { serverId: 'in2', localId: 'list', filter: 'A' },
			{ serverId: 'dsPlain', localId: 'dsPlain' },
		]);
		assert.equal(resolveServiceUrl('svc::/items', { svc: 'https://example.com/api/' }), 'https://example.com/api/items');
		assert.equal(resolveServiceUrl('svc::/items', { svc: '/api/' }), '{{baseUrl}}/api/items');
		assert.equal(resolveServiceUrl('svc::/items'), '{{baseUrl}}/items');
		assert.equal(resolveServiceUrl('/items'), '{{baseUrl}}/items');
		assert.equal(resolveServiceUrl('https://example.com'), 'https://example.com');
	});
	test('collects transaction, configured wrapper and declared and scripted DataObject drafts', () => {
		const script = 'var svc="create"; var url="/request";'
			+ 'this.transaction("search", "svc::/find", "data=search:U", "local=output", "p=1", "callback");'
			+ 'gfnTx("/wrapped", "wrapped"); this.rest.load(); this.dynamic.request(svc, "post", url, {});'
			+ 'this.search.load("/not-a-dataobject"); other.rest.request("ignored","GET","/ignored");';
		const { transactions, dataObjects } = analyzeFormCalls(script);
		assert.equal(transactions.length, 1);
		assert.equal(dataObjects.length, 3);
		assert.equal(script.slice(dataObjects[1].start, dataObjects[1].end), 'this.dynamic.request(svc, "post", url, {})');
		assert.deepEqual([dataObjects[1].svcId, dataObjects[1].method, dataObjects[1].url], ['create', 'post', '/request']);
		const [tx, wrapped, declared, loaded, requested] = transactionDrafts(xfdl, script, {
			wrappers: [{ name: 'gfnTx', svcId: 1, url: 0 }], serviceUrls: { svc: '/api/' },
		});
		assert.deepEqual([tx.id, tx.method, tx.callback, tx.request.url], ['search', 'POST', 'callback', '{{baseUrl}}/api/find']);
		assert.deepEqual(tx.outDatasets, [{ localId: 'local', serverId: 'output' }]);
		const payload = decodeSsv(tx.request.body);
		assert.equal(payload.parameters[0].value, '1');
		assert.equal(payload.datasets[0].id, 'data');
		assert.deepEqual(payload.datasets[0].rows, [{ type: 'I', values: { term: '' } }]);
		assert.equal(wrapped.id, 'wrapped');
		assert.deepEqual([declared.kind, declared.request.url, loaded.request.url, requested.id, requested.method, requested.request.url],
			['dataObject', '{{baseUrl}}/api/items', '{{baseUrl}}/api/items', 'create', 'POST', '{{baseUrl}}/request']);
		assert.equal(transactionDrafts(xfdl, script).length, 4);
	});
	test('inserts and replaces datasets in all wire modes without losing the other datasets', () => {
		for (const [mode, decode] of [
			['ssv', decodeSsv], ['platform-xml', decodePlatformXml], ['nexacro-json', decodeNexacroJson],
		] as const) {
			let req = request(mode);
			req = { ...req, ...insertDatasetIntoRequest(req, testDataset, 'first') };
			req = { ...req, ...insertDatasetIntoRequest(req, testDataset, 'second') };
			const updated = { ...testDataset, rows: [{ type: 'N' as const, values: { term: '키워드' } }] };
			req = { ...req, ...insertDatasetIntoRequest(req, updated, 'first') };
			const inserted = decode(req.body).datasets;
			assert.deepEqual(inserted.map(ds => ds.id), ['first', 'second']);
			assert.equal(inserted[0].rows[0].values.term, '키워드');
		}
	});
	test('merges generic JSON, XML and form or switches raw and none to JSON', () => {
		const json = insertDatasetIntoRequest(request('json', '{"exact":1234567890123456789012345678901}'), testDataset);
		assert.ok(json.body?.includes('1234567890123456789012345678901'));
		assert.deepEqual(JSON.parse(json.body ?? '').search, [{ term: '' }]);
		const xml = insertDatasetIntoRequest(request('xml', '<data/>'), testDataset);
		assert.match(xml.body ?? '', /^<data>\s*<search>[\s\S]+<\/search>\s*<\/data>$/);
		const form = [{ key: 'term', value: 'kept', enabled: true }];
		assert.deepEqual(insertDatasetIntoRequest({ ...request('form'), form }, testDataset), { form });
		assert.equal(insertDatasetIntoRequest(request('raw', 'old'), testDataset).bodyMode, 'json');
		assert.equal(insertDatasetIntoRequest(request('none'), testDataset).bodyMode, 'json');
	});
	test('converts SSV to Platform XML to Nexacro JSON and back with target metadata', () => {
		const source = request('ssv', 'SSV:en_US\x1eDataset:ds\x1e_RowType_\x1famount:BIGDECIMAL(31)\x1eU\x1f123456789012345678901234.1234567\x1eO\x1f1\x1e\x1e');
		const xml = { ...source, ...convertRequestBodyFormat(source, 'platform-xml') };
		const json = { ...xml, ...convertRequestBodyFormat(xml, 'nexacro-json') };
		const ssv = { ...json, ...convertRequestBodyFormat(json, 'ssv') };
		assert.equal(decodePlatformXml(xml.body).version, '4000');
		assert.equal(decodeNexacroJson(json.body).version, '1.0');
		assert.equal(json.headers[0].value, 'application/json; charset=utf-8');
		assert.equal(ssv.headers[0].value, 'text/plain; charset=utf-8');
		assert.deepEqual(decodeSsv(ssv.body).datasets, decodeSsv(source.body).datasets);
	});
});

suite('API test HTTP engine', () => {
	let server: Server, base: string, jar: ApiCookie[];
	const compressed = '가나다'.repeat(100);
	const get = (path: string, opts: Partial<SendOptions> = {}) => executeRequest(
		{ method: 'GET', url: base + path, headers: [], missing: [] },
		{
			insecure: false, timeoutMs: 1000,
			cookies: {
				header: (url, explicit) => cookieHeader(jar, url, Date.now(), explicit),
				store: (headers, url) => { jar = storeCookies(jar, headers, url, Date.now()); },
			},
			...opts,
		},
	);

	suiteSetup(async () => {
		server = createServer((req, res) => {
			switch (req.url) {
				case '/start':
					res.writeHead(302, { Location: '/echo', 'Set-Cookie': ['session=local; Path=/; Secure', 'path=only; Path=/other'] }).end();
					break;
				case '/echo':
					res.writeHead(200, { 'Content-Type': 'application/json', 'X-Echo': 'yes' }).end(JSON.stringify({
						method: req.method, cookie: req.headers.cookie,
					}));
					break;
				case '/gzip':
					res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Encoding': 'gzip' }).end(gzipSync(compressed));
					break;
				case '/post': {
					const chunks: Buffer[] = [];
					req.on('data', (chunk: Buffer) => chunks.push(chunk));
					req.on('end', () => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
						method: req.method, length: req.headers['content-length'], type: req.headers['content-type'],
						custom: req.headers['x-test'], data: Buffer.concat(chunks).toString(),
					})));
					break;
				}
				case '/binary':
					res.writeHead(200, { 'Content-Type': 'text/plain' }).end(deflateSync('binary payload'));
					break;
				case '/untyped-binary':
					res.end(deflateSync('binary payload'));
					break;
				case '/hang':
					break;
				default:
					res.writeHead(404).end();
			}
		}).listen(0, '127.0.0.1');
		await once(server, 'listening');
		const address = server.address();
		assert.ok(address && typeof address !== 'string');
		base = 'http://127.0.0.1:' + address.port;
	});
	setup(() => { jar = []; });
	suiteTeardown(async () => {
		server.closeAllConnections();
		await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
	});
	test('follows redirects with cookies and records headers, status and URL', async () => {
		const response = await get('/start');
		assert.equal(response.status, 200);
		assert.equal(response.redirects, 1);
		assert.equal(response.url, base + '/echo');
		assert.deepEqual(response.headers.find(([name]) => name === 'X-Echo'), ['X-Echo', 'yes']);
		assert.equal(response.setCookies.length, 2);
		assert.deepEqual(JSON.parse(response.body), { method: 'GET', cookie: 'session=local' });
	});
	test('decodes gzip and truncates at a mock byte cap without splitting UTF-8', async () => {
		const full = await get('/gzip');
		assert.equal(full.body, compressed);
		assert.equal(full.size, Buffer.byteLength(compressed));
		assert.equal(full.truncated, false);
		const preview = await get('/gzip', { maxBytes: 5 });
		assert.equal(preview.body, '가');
		assert.equal(preview.truncated, true);
	});
	test('sends an exact UTF-8 POST body with a recalculated length', async () => {
		const data = 'SSV:utf-8\x1ep=가\x1e', type = 'text/plain; charset=utf-8';
		const response = await executeRequest({
			method: 'POST', url: base + '/post', missing: [], body: data,
			headers: [['content-type', type], ['x-test', 'request'], ['content-length', '1']],
		}, { insecure: false, timeoutMs: 1000, cookies: { header: () => '', store: () => undefined } });
		assert.deepEqual(JSON.parse(response.body), {
			method: 'POST', length: String(Buffer.byteLength(data)), type, custom: 'request', data,
		});
	});
	test('streams the full truncated response to an optional file', async () => {
		const folder = await mkdtemp(join(tmpdir(), 'nexacro-api-test-'));
		const file = join(folder, 'full.txt');
		try {
			const response = await get('/gzip', { maxBytes: 5, fullFile: () => file });
			assert.equal(response.fullFile, file);
			assert.equal(response.size, Buffer.byteLength(compressed));
			assert.equal(await readFile(file, 'utf8'), compressed);
		} finally {
			await rm(file, { force: true });
			await rmdir(folder);
		}
	});
	test('marks zlib bytes as binary for text/plain and missing Content-Type', async () => {
		for (const path of ['/binary', '/untyped-binary']) {
			const response = await get(path);
			assert.equal(response.binary, true);
			assert.equal(response.body, '');
			assert.ok(response.size > 0);
		}
	});
	test('cancels an in-flight request and independently enforces timeout', async () => {
		const controller = new AbortController();
		const received = once(server, 'request');
		const outcome = assert.rejects(get('/hang', { signal: controller.signal }), /취소/);
		await received;
		controller.abort();
		await outcome;
		await assert.rejects(get('/hang', { timeoutMs: 30 }), /타임아웃/);
	});
});
