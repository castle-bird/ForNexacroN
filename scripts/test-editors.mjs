// 실제 웹뷰·CSP 검증. 묶음 이름을 지정하면 해당 파일만 새 페이지에서 실행한다.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { selectTests } from './test-selection.mjs';
import { createHarness } from './editors/harness.mjs';

const available = (await readdir(new URL('./editors/', import.meta.url)))
	.filter(name => name.endsWith('.test.mjs'))
	.map(name => name.slice(0, -9))
	.sort();
const { names, list } = selectTests(process.argv.slice(2), available);
if (list) {
	console.log(names.join('\n'));
} else if (process.argv.length === 2) {
	// 이름 없이 실행하면 전체를 브라우저 세 개로 나눠 동시에 실행한다
	const shares = [0, 1, 2].map(share => names.filter((_, index) => index % 3 === share));
	const codes = await Promise.all(shares.map(share => new Promise(resolve => {
		spawn(process.execPath, [fileURLToPath(import.meta.url), ...share], { stdio: 'inherit' }).on('exit', resolve);
	})));
	process.exitCode = codes.some(code => code !== 0) ? 1 : 0;
} else {
	const started = performance.now();
	const harness = await createHarness();
	try {
		for (const name of names) {
			const start = performance.now();
			const context = await harness.browser.createBrowserContext();
			const errors = [];
			try {
				const page = await context.newPage();
				await page.setViewport({ width: 1200, height: 800 });
				page.on('pageerror', error => errors.push(error.message));
				page.on('console', msg => {
					if (msg.type() === 'error') {
						errors.push(msg.text());
					}
				});
				await page.goto(harness.url);
				await page.waitForSelector('[data-testid="editor-script"]');
				const { default: test } = await import(`./editors/${name}.test.mjs`);
				await test(page);
				assert.deepEqual(errors, [], `${name}: browser errors`);
				console.log(`[${name}] passed (${((performance.now() - start) / 1000).toFixed(2)}s)`);
			} catch (error) {
				process.exitCode = 1;
				console.error(`[${name}] failed`, error);
				if (errors.length > 0) {
					console.error(`[${name}] browser errors:`, errors);
				}
			} finally {
				await context.close();
			}
		}
	} finally {
		await harness.close();
	}
	console.log(`웹뷰 ${names.length}개 묶음: ${((performance.now() - started) / 1000).toFixed(2)}s`);
}
