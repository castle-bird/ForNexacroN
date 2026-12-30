import assert from 'node:assert/strict';
import { openTab, press } from './ui.mjs';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await openTab(page, 'Script');
	const names = () => page.$$eval('.jsapi-group .jsapi-name', els => els.map(el => el.textContent));
	const settings = () => page.evaluate(() => window.sent.filter(msg => msg.type === 'setViewSettings').map(msg => msg.values));
	const search = '[aria-label="JS API 검색"]';
	await page.waitForSelector('[data-group="nexacro"]');
	assert.deepEqual(await names(), [], 'groups start folded');
	assert.deepEqual(await page.$$eval('.jsapi-group-name', els => els.map(el => el.textContent)), ['common.xjs', 'this', 'nexacro']);

	// A search opens the groups, and Enter opens the first result.
	await page.type(search, '통신');
	assert.deepEqual(await names(), ['transaction']);
	assert.equal(await page.$eval('.jsapi-line mark', el => el.textContent), '통신');
	await page.keyboard.press('Enter');
	await page.waitForFunction(() => document.activeElement.matches('.jsapi-row.selected'));
	assert.match(await page.$eval('.jsapi-card', el => el.textContent), /Form\.transaction\(svcId, url\).*서버 통신/);
	await page.focus(search);
	await page.keyboard.press('Escape');
	assert.deepEqual(await names(), [], 'clearing the search folds the groups again');

	// Keyboard: into the tree, open a group, enter it, open the card.
	for (const key of ['ArrowDown', 'ArrowRight', 'ArrowRight', 'Enter']) {
		await page.keyboard.press(key);
	}
	assert.match(await page.$eval('.jsapi-card', el => el.textContent), /this\.gfnAlert\(msg\)공통 알림/);
	await page.click('.jsapi-file-link');
	assert.deepEqual(await page.evaluate(() => window.sent.find(msg => msg.type === 'openInclude')), { type: 'openInclude', specifier: 'lib::common.xjs', line: 5 });

	await page.click('[data-testid="editor-script"] .cm-content');
	await press(page, 'End', 'Control');
	await page.click('.jsapi-card .btn-primary');
	await page.waitForFunction(() => window.getMockState().docScript.endsWith('this.gfnAlert(msg)'));

	// Favourites are saved in order, and ↑↓ on the handle moves them.
	await page.click('[aria-label="모두 펼치기"]');
	for (const name of ['getApplication', 'gfnAlert']) {
		await page.hover(`.jsapi-row[data-id$="${name}"]`);
		await page.click(`[aria-label="${name} 즐겨찾기 추가"]`);
	}
	await page.focus('[aria-label="gfnAlert 즐겨찾기 순서 변경"]');
	await page.keyboard.press('ArrowUp');
	assert.deepEqual((await settings()).at(-1), { jsApiFavorites: ['lib::common.xjs#gfnAlert', 'nexacro.getApplication'] });

	// Only the user's drag saves the width.
	const before = (await settings()).length;
	await page.setViewport({ width: 1100, height: 800 });
	await openTab(page, 'Source');
	await openTab(page, 'Script');
	assert.equal((await settings()).length, before);
	const pane = await (await page.$('.script-jsapi')).boundingBox();
	await page.mouse.move(pane.x - 1, pane.y + 300);
	await page.mouse.down();
	await page.mouse.move(pane.x - 41, pane.y + 300, { steps: 4 });
	await page.mouse.up();
	await page.waitForFunction(() => window.sent.some(msg => msg.values?.jsApiWidth));
	assert.ok(Math.abs((await settings()).at(-1).jsApiWidth - pane.width - 40) < 4);

	// Closing keeps what was open. Without an SDK the included files are still listed.
	await page.click('[aria-label="JS API 닫기"]');
	assert.equal(await page.$('.script-jsapi'), null);
	await page.click('[aria-label="JS API"]');
	assert.ok((await names()).includes('gfnAlert'));
	await page.evaluate(() => window.send({ type: 'metainfo', source: 'missing' }));
	await page.waitForFunction(() => document.querySelector('.jsapi-list').textContent.includes('Nexacro N SDK를 찾으면'));
	assert.deepEqual(await page.$$eval('.jsapi-group-name', els => els.map(el => el.textContent)), ['common.xjs']);
}
