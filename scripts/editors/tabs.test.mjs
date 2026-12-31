import assert from 'node:assert/strict';
import { openTab } from './ui.mjs';

const TABS = '.canvas-frame > .tab-bar [role="tab"]';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.setViewport({ width: 1300, height: 600 });
	const labels = () => page.$$eval(TABS, els => els.map(el => el.textContent));
	const shown = label => page.waitForFunction((selector, text) => document.querySelector(selector + '[aria-selected="true"]').textContent === text, {}, TABS, label);
	const sent = type => page.evaluate(name => window.sent.filter(msg => msg.type === name), type);
	const tab = async label => (await page.$$(TABS))[(await labels()).indexOf(label)];
	const menuItem = text => page.evaluateHandle(label => [...document.querySelectorAll('.context-menu [role="menuitem"]')].find(el => el.textContent === label), text);
	await page.waitForFunction(selector => document.querySelectorAll(selector).length === 10, {}, TABS);

	// Mouse back and forward walk through the tabs that were seen. At the ends nothing happens.
	for (const label of ['Source', 'Mapper', 'Script']) {
		await openTab(page, label);
		await shown(label);
	}
	for (const [button, label] of [['back', 'Mapper'], ['back', 'Source'], ['back', 'Design'], ['back', 'Design'], ['forward', 'Source']]) {
		await page.mouse.click(500, 400, { button });
		await shown(label);
	}

	// Dragging changes the order inside its own area and is saved by tab id.
	const drag = async (from, to) => {
		const [a, b] = [await (await tab(from)).boundingBox(), await (await tab(to)).boundingBox()];
		await page.mouse.move(a.x + a.width / 2, a.y + 8);
		await page.mouse.down();
		await page.mouse.move(b.x + b.width - 4, b.y + 8, { steps: 8 });
		await page.mouse.up();
		// dnd-kit swallows clicks for 50 ms after a drop.
		await new Promise(resolve => setTimeout(resolve, 100));
	};
	await drag('Controller', 'Service');
	await drag('Design', 'Script');
	assert.deepEqual((await labels()).slice(0, 6), ['Script', 'Design', 'Source', 'API', 'Service', 'Controller']);
	assert.equal((await labels()).at(-1), 'ERD');
	const { values } = (await sent('setViewSettings')).at(-1);
	assert.deepEqual(values.tabOrder.slice(0, 6), ['script', 'design', 'source', 'api', 'link:service', 'link:controller']);
	assert.equal(values.tabOrder.includes('erd'), false);
	// Right-pinned ERD icon sits after QuickView and before Settings.
	const rightPositions = await page.evaluate(() => [
		document.querySelector('.tab-run').getBoundingClientRect().left,
		document.querySelector('.tab-pinned-icon[aria-label="ERD"]').getBoundingClientRect().left,
		document.querySelector('.tab-settings').getBoundingClientRect().left,
	]);
	assert.ok(rightPositions[0] < rightPositions[1] && rightPositions[1] < rightPositions[2], `ERD pinned order: ${rightPositions}`);

	// The bar moves to the bottom and the editors keep their content.
	await page.click('[aria-label="탭 줄을 아래로 옮기기"]');
	await page.waitForSelector('.canvas-frame > .tab-bar:last-child');
	assert.deepEqual((await sent('setViewSettings')).at(-1).values, { tabPosition: 'bottom' });
	await page.click('[aria-label="탭 줄을 위로 옮기기"]');

	// Linked tabs come from the host. A rename keeps the editor and its input.
	await page.click('[aria-label="탭 추가"]');
	assert.equal((await sent('addTab')).length, 1);
	await page.evaluate(() => {
		window.tabs = [{ id: 'mapper', label: 'Mapper' }, { id: 'x1', label: 'Vo' }];
		window.send({ type: 'linkTabs', tabs: window.tabs, select: 'x1' });
		window.send({ type: 'linked', kind: 'x1', token: 7, path: 'app/UserVo.java', text: 'class UserVo {}', version: 1 });
	});
	await shown('Vo');
	await page.waitForSelector('[data-testid="editor-link-x1"] .cm-content');
	await page.click('[data-testid="editor-link-x1"] .cm-content');
	await page.keyboard.type('// typed ');
	await page.evaluate(() => window.send({ type: 'linkTabs', tabs: [window.tabs[0], { id: 'x1', label: 'Dto' }] }));
	await shown('Dto');
	assert.match(await page.$eval('[data-testid="editor-link-x1"] .cm-content', el => el.textContent), /typed/);

	await (await tab('Dto')).click({ button: 'right' });
	for (const [text, message] of [['연결 해제', { type: 'unlink', kind: 'x1', token: 7 }], ['탭 이름 변경…', { type: 'renameTab', kind: 'x1' }], ['탭 삭제…', { type: 'removeTab', kind: 'x1' }]]) {
		await page.waitForSelector('.context-menu');
		await (await menuItem(text)).click();
		assert.deepEqual((await sent(message.type)).at(-1), message);
		await (await tab('Dto')).click({ button: 'right' });
	}
	await page.keyboard.press('Escape');
	await (await tab('Mapper')).click({ button: 'right' });
	assert.equal(await (await menuItem('연결 해제')).evaluate(el => el.disabled), true);
	await page.keyboard.press('Escape');

	// Deleting the open tab leads back to Design, and history skips the deleted tab.
	await page.evaluate(() => window.send({ type: 'linkTabs', tabs: [window.tabs[0]] }));
	await shown('Design');
	await page.mouse.click(500, 400, { button: 'back' });
	await shown('Source');

	// In a narrow panel every button outside the scrolling tabs stays visible.
	await page.evaluate(() => window.send({ type: 'linkTabs', tabs: Array.from({ length: 9 }, (_, i) => ({ id: 't' + i, label: 'Linked' + i })) }));
	await page.click('[aria-label="오른쪽 패널"]');
	for (const width of [700, 320]) {
		await page.setViewport({ width, height: 600 });
		await page.waitForFunction(() => {
			const bar = document.querySelector('.canvas-frame > .tab-bar');
			return bar.scrollWidth <= bar.clientWidth && [...bar.querySelectorAll(':scope > button, .tab-scroll-arrow')].every(el => el.getBoundingClientRect().right <= innerWidth);
		});
	}
}
