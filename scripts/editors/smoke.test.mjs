import assert from 'node:assert/strict';

export default async function (page) {
	await page.waitForFunction(() => document.querySelector('[data-testid="fdl-badge"]')?.textContent === 'FDL');
	await page.waitForSelector('[data-testid="editor-script"] .cm-content');
	await page.waitForSelector('[data-testid="js-api-pane"]');

	const sdkStatus = await page.$eval('[data-testid="sdk-status"]', el => el.textContent);
	assert.match(sdkStatus ?? '', /SDK 24\.0\.0\.1100/);

	// JS API 패널에서 포함된 .xjs 함수 클릭 → CodeMirror에 삽입되고 setCode 메시지 전송 확인
	const inserted = await page.evaluate(() => {
		const btn = [...document.querySelectorAll('.fnx-api-item')].find(el => el.textContent?.includes('gfnAlert'));
		if (!btn) {
			return false;
		}
		btn.click();
		return true;
	});
	assert.equal(inserted, true);

	await page.waitForFunction(() => window.sent.some(m => m?.type === 'setCode' && m.target === 'script'));
	const scriptText = await page.$eval('[data-testid="editor-script"] .cm-content', el => el.textContent);
	assert.match(scriptText ?? '', /gfnAlert/);

	// Source 탭 전환 후 XML 에디터 표시 확인
	await page.evaluate(() => {
		const tab = [...document.querySelectorAll('.fnx-tab')].find(el => el.textContent === 'Source');
		tab?.click();
	});
	await page.waitForSelector('[data-testid="editor-source"] .cm-content');
	const xmlText = await page.$eval('[data-testid="editor-source"] .cm-content', el => el.textContent);
	assert.match(xmlText ?? '', /<FDL version="2.1">/);
}
