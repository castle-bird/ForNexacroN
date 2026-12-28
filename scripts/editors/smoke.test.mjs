import assert from 'node:assert/strict';

export default async function (page) {
	await page.waitForFunction(() => document.querySelector('[data-testid="fdl-badge"]')?.textContent === 'FDL');
	const title = await page.$eval('.fnx-title', el => el.textContent);
	const source = await page.$eval('[data-testid="source-preview"]', el => el.textContent);
	const sent = await page.evaluate(() => window.sent);
	assert.equal(title, 'Form_Sample.xfdl');
	assert.match(source ?? '', /<FDL version="2.1">/);
	assert.ok(sent.some(msg => msg?.type === 'ready'));
}
