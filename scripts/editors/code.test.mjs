import assert from 'node:assert/strict';

export default async function (page) {
	page.setDefaultTimeout(4000);
	const script = '[data-testid="editor-script"] ';
	await page.waitForSelector(script + '.cm-minimap');
	await page.evaluate(() => window.send({ type: 'gitBase', target: 'script', text: window.getMockState().docScript.replace('fnRun', 'fnOld') }));
	await page.click(script + '.cm-change-modified.cm-change');
	await page.waitForSelector(script + '.cm-git-peek');
	await page.click(script + '.cm-git-peek-revert');
	await page.waitForFunction(() => window.getMockState().docScript.includes('fnOld'));
	assert.equal(await page.$(script + '.cm-git-peek'), null);
	await page.evaluate(() => window.send({ type: 'codeTheme', theme: 'vscode', dark: true, imported: { colors: { background: '#112233' } } }));
	await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-testid="editor-script"] .cm-editor')).backgroundColor === 'rgb(17, 34, 51)');
	await page.click('.tab-settings');
	await page.evaluate(() => [...document.querySelectorAll('[role="menuitem"]')].find(el => el.textContent.includes('테마 색 바꾸기')).click());
	await page.waitForSelector('.theme-colors-editor .theme-preview .cm-editor');
	await page.keyboard.press('Escape');
	await page.click(script + '.cm-line:last-child');
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('this.transaction(1,');
	await page.waitForFunction(() => document.querySelector('.ws-sig-active')?.textContent === 'url');
	await page.keyboard.type('2);');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Enter');
	await page.keyboard.type('gfnAlert(');
	await page.waitForFunction(() => document.querySelector('.ws-sig-active')?.textContent === 'msg');
	assert.equal(await page.$eval('.ws-sig-active', el => el.textContent), 'msg');
	await page.evaluate(() => window.send({ type: 'formatKey' }));
	await page.waitForFunction(() => window.sent.some(msg => msg.type === 'format'));
	await page.keyboard.type('42');
	await page.evaluate(() => window.send({ type: 'formatted', id: window.sent.find(msg => msg.type === 'format').id, text: 'stale' }));
	await page.waitForFunction(() => window.getMockState().docScript.includes('gfnAlert(42'));
}
