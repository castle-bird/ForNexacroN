import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import puppeteer from 'puppeteer-core';

export async function createHarness() {
	const chrome = process.env.CHROME_PATH ?? [
		'C:/Program Files/Google/Chrome/Application/chrome.exe',
		'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
		'/usr/bin/google-chrome',
		'/usr/bin/chromium',
	].find(existsSync);
	assert.ok(chrome, 'CHROME_PATH에 Chrome/Edge 실행 파일을 지정해 주세요.');

	const bundle = await build({
		entryPoints: { editor: fileURLToPath(new URL('../../src/webview/main.tsx', import.meta.url)) },
		bundle: true,
		write: false,
		outdir: 'test-bundle',
		format: 'esm',
		splitting: true,
		chunkNames: 'chunks/[name]-[hash]',
		jsx: 'automatic',
		loader: { '.ttf': 'file', '.svg': 'dataurl' },
	});
	const assets = new Map(
		bundle.outputFiles.map(file => ['/' + path.relative(path.resolve('test-bundle'), file.path).replaceAll(path.sep, '/'), file.contents]),
	);

	const html = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-test'; style-src 'self' 'nonce-test'; font-src 'self'; img-src 'self' data:;">
<link rel="stylesheet" href="/editor.css">
</head><body class="vscode-dark"><div id="root"></div>
<script nonce="test">
window.leakedUndo = 0;
window.ackDelayMs = 5;
window.addEventListener('keydown', e => {
	if ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key)) {
		window.leakedUndo++;
	}
});
window.sent = [];
window.send = data => window.dispatchEvent(new MessageEvent('message', { data }));
let docVersion = 1;
let docScript = 'include "lib::common.xjs";\\nthis.fnRun = function(obj:nexacro.Button) {};';
let docText = '<FDL version="2.1"><Form id="Form_Sample"><Script type="xscript5.1"><![CDATA[' + docScript + ']]><' + '/Script></Form></FDL>';
const usedTables = { folder: undefined, data: undefined, image: undefined };
const apiState = {
	config: { environments: [{ name: 'local', variables: [{ key: 'baseUrl', value: 'http://localhost:8080' }], headers: [] }], active: 'local', timeoutMs: 30000 },
	requests: [], shared: [], edits: {}, cookies: [],
};
window.apiResponder = null;
window.languageReplies = { linkComplete: 'linkCompletions', linkHover: 'linkHoverResult', linkSignature: 'linkSignatureResult', linkAddImports: 'linkImports' };
window.sendUsedTables = (extra = {}) => {
	const { folder, data } = usedTables;
	window.send({ type: 'usedTables', ...folder && { folder, file: folder + '/work/Form_Sample.json',
		data: data ?? { tables: [], links: [], memos: [], groups: [], shapes: [] } }, ...extra });
};
window.getMockState = () => ({ docVersion, docScript, docText, usedTables, apiState });
window.loadForm = text => {
	docText = text;
	docScript = '';
	window.send({ type: 'document', version: ++docVersion, fileName: 'Sample.xfdl', isFdl: true,
		hasScriptBlock: false, scriptText: '', jsVersion: 'es2015', text });
};
window.acquireVsCodeApi = () => ({
	postMessage(msg) {
		window.sent.push(msg);
		window.onSent?.(msg);
		if (msg?.type === 'copy') {
			window.clip = msg.clip;
		} else if (msg?.type === 'paste') {
			setTimeout(() => window.send({ type: 'clip', clip: window.clip }), 5);
		}
		if (msg && msg.type === 'ready') {
			setTimeout(() => {
				window.send({
					type: 'document',
					version: docVersion,
					fileName: 'Form_Sample.xfdl',
					text: docText,
					scriptText: docScript,
					hasScriptBlock: true,
					isFdl: true,
					jsVersion: 'es2015',
				});
				window.send({
					type: 'metainfo',
					source: 'parsed',
					meta: {
						sdkVersion: '24.0.0.1100',
						language: 'KOR',
						objects: {
							'nexacro.Button': {
								id: 'nexacro.Button',
								shortName: 'Button',
								inheritance: '',
								registration: 'allow',
								container: false,
								defaultWidth: '120',
								defaultHeight: '50',
								dblclickEvent: 'onclick',
								description: '버튼',
								properties: [{ name: 'text', group: 'Appearance', edittype: 'String', defaultvalue: '', description: '텍스트' }],
								methods: [],
								events: [{ name: 'onclick', syntax: '', eventInfoType: '', description: '클릭' }],
								statuses: [],
								controls: [],
							},
							'nexacro.Form': {
								id: 'nexacro.Form',
								shortName: 'Form',
								inheritance: '',
								registration: 'system',
								container: true,
								defaultWidth: '',
								defaultHeight: '',
								dblclickEvent: '',
								description: '폼',
								properties: [{ name: 'titletext', group: 'Action', edittype: 'String', defaultvalue: '', description: '제목' }],
								methods: [{ name: 'transaction', syntax: 'Form.transaction(svcId, url)', returnType: '', description: '서버 통신', args: [] }],
								events: [],
								statuses: [],
								controls: [],
							},
							'nexacro.NexacroAPI': {
								id: 'nexacro.NexacroAPI',
								shortName: 'NexacroAPI',
								inheritance: '',
								registration: 'system',
								container: false,
								defaultWidth: '',
								defaultHeight: '',
								dblclickEvent: '',
								description: '전역 API',
								properties: [],
								methods: [{ name: 'getApplication', syntax: 'nexacro.getApplication()', returnType: 'Application', description: '앱 객체 반환', args: [] }],
								events: [],
								statuses: [],
								controls: [],
							},
						},
						byShortName: { Button: 'nexacro.Button', Form: 'nexacro.Form', NexacroAPI: 'nexacro.NexacroAPI' },
						enums: {},
						units: {},
					},
				});
				window.send({
					type: 'includes',
					files: [{ specifier: 'lib::common.xjs', resolvedPath: '/common.xjs', symbols: [{ name: 'gfnAlert', params: ['msg'], doc: '공통 알림', line: 5 }] }],
				});
			}, 10);
		} else if (msg && window.languageReplies[msg.type]) {
			// Without a language server the host still answers, with nothing in it.
			const reply = window.languageServer?.(msg);
			setTimeout(() => window.send({ type: window.languageReplies[msg.type], id: msg.id, ...reply }), 0);
			if (msg.type === 'linkComplete') {
				setTimeout(() => window.send({ type: 'linkCompletionDetails', id: msg.id, items: reply?.details ?? [] }), 20);
			}
		} else if (msg && msg.type === 'loadUsedTables') {
			setTimeout(window.sendUsedTables, 0);
		} else if (msg && msg.type === 'chooseTablesFolder') {
			usedTables.folder = msg.pick ? 'C:/picked' : 'C:/default';
			setTimeout(window.sendUsedTables, 0);
		} else if (msg && msg.type === 'saveUsedTables') {
			// Like the host, a save meant for another folder is dropped.
			if (usedTables.folder && msg.folder === usedTables.folder) {
				usedTables.data = JSON.parse(JSON.stringify(msg.data));
			}
		} else if (msg && msg.type === 'saveTablesImage') {
			usedTables.image = msg.dataUrl;
		} else if (msg && msg.type === 'apiLoad') {
			setTimeout(() => {
				window.send({ type: 'apiConfig', config: apiState.config });
				window.send({ type: 'apiRequests', requests: apiState.requests });
				window.send({ type: 'apiShared', requests: apiState.shared });
				window.send({ type: 'apiEdits', edits: apiState.edits });
				window.send({ type: 'apiCookies', cookies: apiState.cookies });
			}, 0);
		} else if (msg && msg.type === 'apiSaveConfig') {
			apiState.config = msg.config;
			setTimeout(() => window.send({ type: 'apiConfig', config: apiState.config }), 0);
		} else if (msg && msg.type === 'apiSaveRequests') {
			apiState.requests = msg.requests;
			setTimeout(() => window.send({ type: 'apiRequests', requests: apiState.requests }), 0);
		} else if (msg && msg.type === 'apiSaveShared') {
			apiState.shared = msg.requests;
			setTimeout(() => window.send({ type: 'apiShared', requests: apiState.shared }), 0);
		} else if (msg && msg.type === 'apiSaveEdits') {
			apiState.edits = msg.edits;
		} else if (msg && msg.type === 'apiSetCookies') {
			apiState.cookies = msg.clear ? [] : [...apiState.cookies, ...(msg.add || [])];
			setTimeout(() => window.send({ type: 'apiCookies', cookies: apiState.cookies }), 0);
		} else if (msg && msg.type === 'apiSend') {
			setTimeout(() => {
				const reply = window.apiResponder ? window.apiResponder(msg) : {
					response: { status: 200, statusText: 'OK', url: msg.request.url, headers: [['Content-Type', 'text/plain; charset=utf-8']], setCookies: [], body: '', size: 0, truncated: false, binary: false, timeMs: 12, redirects: 0 },
				};
				window.send({ type: 'apiResponse', id: msg.id, ...reply });
			}, 0);
		} else if (msg && msg.type === 'setCode') {
			const delay = window.ackDelayMs;
			setTimeout(() => {
				if (msg.version !== docVersion) {
					window.send({ type: 'codeAck', requestId: msg.requestId, target: msg.target, ok: false, version: docVersion, reason: 'conflict', error: 'conflict' });
					window.send({ type: 'document', version: docVersion, fileName: 'Form_Sample.xfdl', text: docText, scriptText: docScript, hasScriptBlock: true, isFdl: true, jsVersion: 'es2015' });
					return;
				}
				if (msg.target === 'script' && msg.text.includes(']]>')) {
					window.send({ type: 'codeAck', requestId: msg.requestId, target: msg.target, ok: false, version: docVersion, reason: 'validation', error: 'CDATA 종료 문자열 불가' });
					return;
				}
				docVersion++;
				if (msg.target === 'script') {
					docScript = msg.text;
					const start = docText.indexOf('<![CDATA[') + 9;
					docText = docText.slice(0, start) + docScript + docText.slice(docText.indexOf(']]>', start));
				} else {
					docText = msg.text;
					docScript = new DOMParser().parseFromString(docText, 'application/xml').querySelector('Form > Script')?.textContent ?? '';
				}
				window.send({ type: 'document', version: docVersion, fileName: 'Form_Sample.xfdl', text: docText, scriptText: docScript, hasScriptBlock: true, isFdl: true, jsVersion: 'es2015' });
				window.send({ type: 'codeAck', requestId: msg.requestId, target: msg.target, ok: true, version: docVersion });
			}, delay);
		}
	},
});
</script>
<script type="module" nonce="test" src="/editor.js"></script></body></html>`;

	const server = createServer((req, res) => {
		const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
		const asset = assets.get(pathname);
		res.setHeader(
			'Content-Type',
			pathname.endsWith('.css') ? 'text/css' : pathname.endsWith('.js') ? 'text/javascript' : 'text/html',
		);
		res.end(asset ?? html);
	});
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

	let browser;
	const close = async () => {
		await browser?.close();
		await new Promise(resolve => server.close(resolve));
	};
	try {
		browser = await puppeteer.launch({
			executablePath: chrome,
			headless: true,
			pipe: true,
			ignoreDefaultArgs: ['--hide-scrollbars'],
		});
		const address = server.address();
		assert.ok(address && typeof address === 'object');
		return { browser, url: `http://127.0.0.1:${address.port}`, close };
	} catch (error) {
		await close();
		throw error;
	}
}
