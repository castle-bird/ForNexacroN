import assert from 'node:assert/strict';

export default async function (page) {
	await page.waitForFunction(() => document.querySelector('[data-testid="fdl-badge"]')?.textContent === 'FDL');
	await page.waitForSelector('[data-testid="editor-script"] .cm-content');
	await page.waitForSelector('[data-testid="js-api-pane"]');

	const sdkStatus = await page.$eval('[data-testid="sdk-status"]', el => el.textContent);
	assert.match(sdkStatus ?? '', /SDK 24\.0\.0\.1100/);

	// 1. 직접 타이핑 `this.` → 자동완성 팝업 즉시 표시 확인
	const beforeTyping = await page.$eval('[data-testid="editor-script"] .cm-content', el => el.textContent ?? '');
	await page.click('[data-testid="editor-script"] .cm-content');
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('this.');
	await page.waitForSelector('.cm-tooltip-autocomplete');
	const items = await page.$$eval('.cm-tooltip-autocomplete .cm-completionLabel', els => els.map(el => el.textContent));
	assert.ok(items.includes('transaction'), `expected Form.transaction in completions, got: ${items.join(', ')}`);
	assert.ok(items.includes('gfnAlert'), `expected included gfnAlert in completions, got: ${items.join(', ')}`);

	// 2. Ctrl+Z 실행 취소 → 웹뷰 밖으로 키가 새지 않고(leakedUndo === 0) 원래 내용으로 정확히 돌아가는지 검증
	await page.keyboard.press('Escape');
	await new Promise(r => setTimeout(r, 40));
	await page.keyboard.down('Control');
	await page.keyboard.press('KeyZ');
	await page.keyboard.up('Control');
	await new Promise(r => setTimeout(r, 60));
	const leaked = await page.evaluate(() => window.leakedUndo);
	assert.equal(leaked, 0, 'Ctrl+Z leaked out of CodeMirror to VS Code host');
	const afterUndo = await page.$eval('[data-testid="editor-script"] .cm-content', el => el.textContent ?? '');
	assert.equal(afterUndo, beforeTyping, `Ctrl+Z did not restore original content; got: ${afterUndo}`);

	// 3. JS API 패널에서 포함된 .xjs 함수 클릭 → 삽입 및 setCode 확인
	const inserted = await page.evaluate(() => {
		const btn = [...document.querySelectorAll('.fnx-api-item')].find(el => el.textContent?.includes('gfnAlert'));
		if (!btn) {
			return false;
		}
		btn.click();
		return true;
	});
	assert.equal(inserted, true);
	await page.waitForFunction(() => window.sent.some(m => m?.type === 'setCode' && m.target === 'script' && m.text.includes('gfnAlert')));

	// 4. Source 탭 전환 후 XML 에디터 표시 확인
	await page.evaluate(() => {
		const tab = [...document.querySelectorAll('.fnx-tab')].find(el => el.textContent === 'Source');
		tab?.click();
	});
	await page.waitForSelector('[data-testid="editor-source"] .cm-content');
	const xmlText = await page.$eval('[data-testid="editor-source"] .cm-content', el => el.textContent);
	assert.match(xmlText ?? '', /<FDL version="2.1">/);
}
