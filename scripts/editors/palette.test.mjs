import assert from 'node:assert/strict';
import { openTab, pickType, waitSelected } from './ui.mjs';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.evaluate(() => {
		window.loadForm('<FDL><Form id="Sample" width="650" height="420"><Layouts><Layout/></Layouts></Form></FDL>');
	});
	await openTab(page, 'Design');
	await page.click('[aria-label="Palette"]');

	// Search looks at names, descriptions and groups. Favourites are saved in order.
	const names = () => page.$$eval('.palette-component', els => els.filter(el => el.checkVisibility()).map(el => el.textContent));
	assert.deepEqual(await names(), [], 'groups start folded');
	const search = async text => {
		await page.click('[aria-label="컴포넌트 검색"]', { count: 3 });
		await page.keyboard.type(text);
	};
	await search('input 버튼');
	assert.deepEqual(await names(), ['Button']);
	await page.click('[aria-label="Button 즐겨찾기 추가"]');
	await search('grid');
	await page.click('[aria-label="Grid 즐겨찾기 추가"]');
	await search('zzz');
	await page.waitForSelector('.palette-list > .empty-search');
	await search(' ');
	await page.focus('[aria-label="Grid 즐겨찾기 순서 변경"]');
	await page.keyboard.press('ArrowUp');
	assert.deepEqual(await page.evaluate(() => window.sent.findLast(msg => msg.type === 'setViewSettings').values), { paletteFavorites: ['Grid', 'Button'] });
	const dragged = await page.$eval('.palette-component[data-type="Grid"]', el => {
		const event = new DragEvent('dragstart', { bubbles: true, dataTransfer: new DataTransfer() });
		el.dispatchEvent(event);
		return event.dataTransfer.getData('application/x-fnx-component');
	});
	assert.equal(dragged, 'Grid');
	const host = await page.$eval('.fnx-form-host', element => {
		const { x, y } = element.getBoundingClientRect();
		return { x, y };
	});
	await pickType(page, 'Button');
	assert.equal(await page.$eval('.palette-component[aria-pressed="true"]', el => el.textContent), 'Button');
	await page.mouse.move(host.x + 30, host.y + 40);
	const hint = await page.waitForSelector('.fnx-placement-hint', { visible: true });
	assert.match(await hint.evaluate(el => el.textContent), /Button 추가/);
	const position = await hint.boundingBox();
	assert.equal(position.x, host.x + 46);
	assert.equal(position.y, host.y + 56);
	await page.mouse.move(host.x + 90, host.y + 40);
	assert.equal((await hint.boundingBox()).x, position.x + 60);
	await page.mouse.move(host.x - 10, host.y);
	await page.waitForSelector('.fnx-placement-hint', { hidden: true });
	await page.mouse.move(host.x + 30, host.y + 40);
	await page.keyboard.press('Escape');
	assert.equal(await page.$('.fnx-placement-hint'), null);
	await pickType(page, 'Button');
	await page.mouse.click(host.x + 30, host.y + 40);
	await page.waitForSelector('pierce/[data-component="Button00"]');
	assert.equal(await page.$('.fnx-placement-hint'), null);
	const text = () => page.evaluate(() => window.getMockState().docText);
	assert.match(await text(), /left="30" top="40" width="120" height="50"/);
	await page.evaluate(() => window.loadForm(window.getMockState().docText.replace('</Layout>',
		'<Static id="Static00" text="A &amp; B" left="Button00:10" top="40" width="100" height="28" onclick="fn"/>' +
		'</Layout>')));
	await page.waitForSelector('pierce/[data-component="Static00"]');
	await page.keyboard.down('Control');
	await page.click('pierce/[data-component="Static00"]');
	await page.keyboard.up('Control');
	await waitSelected(page, '2개 선택');
	await page.mouse.move(host.x + 60, host.y + 55);
	await page.mouse.down();
	await page.mouse.move(host.x + 80, host.y + 65, { steps: 3 });
	await page.mouse.up();
	await page.waitForFunction(() => window.getMockState().docText.includes('Button00:10" top="50"'));
	assert.match(await text(), /left="50" top="50"/);
	await page.keyboard.down('Control');
	await page.keyboard.press('c');
	await page.keyboard.press('v');
	await page.keyboard.up('Control');
	await page.waitForSelector('pierce/[data-component="Button01"]');
	await page.waitForFunction(() => window.getMockState().docText.includes('Button01'));
	assert.match(await text(), /id="Static01" text="A &amp; B" left="Button01:10" top="62".*onclick="fn"/);
	await page.keyboard.press('Delete');
	await page.waitForFunction(() => !window.getMockState().docText.includes('Static01'));
	assert.doesNotMatch(await text(), /Button01/);
	await page.keyboard.down('Control');
	await page.keyboard.press('z');
	await page.keyboard.up('Control');
	await page.waitForFunction(() => window.getMockState().docText.includes('Static01'));
	await page.waitForSelector('pierce/[data-component="Button01"]');
	await page.mouse.click(host.x + 15, host.y + 200);
	await page.mouse.click(host.x + 55, host.y + 55);
	await page.keyboard.press('Delete');
	await page.waitForSelector('.toast-error');
	assert.match(await text(), /id="Button00"/);
	await page.evaluate(() => window.loadForm('<FDL><Form id="Nested" width="650" height="420"><Layouts><Layout>' +
		'<Div id="Empty" left="30" top="30" width="300" height="200"/></Layout></Layouts></Form></FDL>'));
	await page.waitForSelector('pierce/[data-component="Empty"]');
	await page.evaluate(() => window.send({ type: 'metainfo', source: 'parsed', meta: {
		objects: { 'nexacro.Button': { defaultWidth: '123', defaultHeight: '0', properties: [], methods: [], events: [] } },
		byShortName: { Button: 'nexacro.Button' }, enums: {}, units: {},
	} }));
	await pickType(page, 'Button');
	await page.mouse.click(host.x + 60, host.y + 70);
	await page.waitForSelector('pierce/[data-component="Button00"]');
	assert.match(await text(), /<Div [^>]+><Layouts><Layout><Button [^>]+left="30" top="40" width="123" height="32"/);

	// Dragging an entry adds it where it is dropped, in the container under the pointer.
	await page.type('[aria-label="컴포넌트 검색"]', 'Edit');
	const entry = await (await page.waitForSelector('.palette-pane [data-type="Edit"]', { visible: true })).boundingBox();
	await page.mouse.move(entry.x + 20, entry.y + 10);
	await page.mouse.down();
	await page.mouse.move(host.x + 140, host.y + 120);
	await page.mouse.move(host.x + 150, host.y + 130);
	await page.waitForSelector('pierce/[data-component="Empty"][data-drop="true"]');
	await page.mouse.up();
	await page.waitForFunction(() => /<Edit id="Edit00" [^>]+left="120" top="100"/.test(window.getMockState().docText));
	assert.equal(await page.$('pierce/[data-drop="true"]'), null);
}
