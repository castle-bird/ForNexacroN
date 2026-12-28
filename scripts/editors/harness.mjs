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

	const html = `<!doctype html><html><head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-test'; style-src 'self' 'nonce-test'; font-src 'self'; img-src 'self' data:;">
<link rel="stylesheet" href="/editor.css">
</head><body class="vscode-dark"><div id="root"></div>
<script nonce="test">
window.sent = [];
window.send = data => window.dispatchEvent(new MessageEvent('message', { data }));
window.acquireVsCodeApi = () => ({
	postMessage(msg) {
		window.sent.push(msg);
		if (msg && msg.type === 'ready') {
			setTimeout(() => window.send({
				type: 'document',
				version: 1,
				fileName: 'Form_Sample.xfdl',
				text: '<FDL version="2.1"><Form id="Form_Sample"/></FDL>',
				isFdl: true,
			}), 10);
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
