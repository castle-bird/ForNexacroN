// Keys must act on the part of the window that has the focus, and nothing being typed or dragged may be lost.
import assert from 'node:assert/strict';
import { docText, field, openDesign, openTab, press, waitDoc, waitSelected } from './ui.mjs';

const dataset = id => `<Dataset id="${id}"><ColumnInfo><Column id="C" type="STRING" size="10"/></ColumnInfo><Rows><Row><Col id="C">${id}</Col></Row></Rows></Dataset>`;
const form = (names, datasets) => '<FDL><Form id="Main" width="600" height="300"><Layouts><Layout>\n' + names.map((id, index) =>
	`<Button id="${id}" taborder="${index}" left="${20 + index * 110}" top="20" width="100" height="40" text="${id}"/>`).join('\n')
	+ '\n</Layout></Layouts>\n<Objects>' + datasets.map(dataset).join('') + '</Objects></Form></FDL>';

export default async function (page) {
	page.setDefaultTimeout(4000);
	const xml = form(['A', 'B', 'C', 'D'], ['ds1', 'ds2']);
	await openDesign(page, xml);
	const item = id => `pierce/[data-component="${id}"]`;
	const row = id => `[data-outline="Main/${id}"]`;
	const label = name => `[aria-label="${name}"]`;
	const focused = () => page.evaluate(() => {
		const node = document.activeElement;
		return node.getAttribute('aria-label') ?? node.dataset.outline ?? node.tagName;
	});
	const unchanged = async expected => {
		await new Promise(resolve => setTimeout(resolve, 100));
		assert.equal(await docText(page), expected);
	};
	const menu = async text => page.evaluate(value =>
		[...document.querySelectorAll('.context-menu button')].find(button => button.textContent.startsWith(value)).click(), text);

	// A click elsewhere on the canvas saves the caption being typed and does not open it again later.
	await page.click(item('A'));
	await page.keyboard.press('Enter');
	await page.waitForSelector('pierce/input[aria-label="글자"]');
	await page.keyboard.type('Edited');
	await page.click(item('B'));
	await waitDoc(page, 'text="Edited"');
	await waitSelected(page, 'B');
	await page.click(row('A'));
	await waitSelected(page, 'A');
	assert.equal(await page.$('pierce/input[aria-label="글자"]'), null);
	const edited = await docText(page);

	// A window in front of the canvas keeps its keys.
	await page.click(item('A'));
	await page.click(label('설정'));
	await page.waitForSelector('.context-menu');
	await page.keyboard.press('ArrowDown');
	assert.equal(await page.evaluate(() => document.activeElement.textContent), '탭 줄 위치');
	await menu('테마 색 바꾸기');
	await page.waitForSelector('.theme-colors-editor');
	await page.keyboard.press('Delete');
	await press(page, 'z', 'Control');
	await page.keyboard.press('F12');
	await unchanged(edited);
	assert.ok(await page.$('.theme-colors-editor'));
	await page.keyboard.press('Escape');

	// The last click was on the canvas, but the focus has moved on.
	await page.click(item('B'));
	await page.focus(label('확대'));
	await page.keyboard.press('Enter');
	await page.waitForFunction(() => document.querySelector('.zoom-level').textContent !== '100%');
	await page.focus(row('B'));
	await page.keyboard.press('ArrowDown');
	await waitSelected(page, 'C');
	await page.keyboard.press('F2');
	await page.waitForSelector('.tree-rename');
	await page.keyboard.press('Escape');
	await unchanged(edited);

	// Pressing another component closes the menu, although the canvas keeps the press to itself.
	await page.click(item('A'), { button: 'right' });
	await page.waitForSelector('.context-menu');
	await page.click(item('D'), { offset: { x: 5, y: 35 } });
	await page.waitForSelector('.context-menu', { hidden: true });
	await waitSelected(page, 'D');
	// The button that opened a menu closes it again.
	await page.click(label('설정'));
	await page.waitForSelector('.context-menu');
	await page.click(label('설정'));
	await page.waitForSelector('.context-menu', { hidden: true });

	// Copy after a context menu still belongs to the canvas.
	await page.click(item('D'), { button: 'right' });
	await page.waitForSelector('.context-menu');
	await menu('복사');
	await press(page, 'v', 'Control');
	await page.waitForFunction(() => (window.getMockState().docText.match(/<Button /g) ?? []).length === 5);
	await press(page, 'z', 'Control');
	await page.waitForFunction(expected => window.getMockState().docText === expected, {}, edited);

	// Esc and Enter leave the focus on the value, where Delete must not remove the component.
	await page.click(item('C'));
	await page.click(field('text'));
	await page.keyboard.press('Escape');
	assert.equal(await focused(), 'text');
	await page.keyboard.press('Delete');
	await unchanged(edited);

	// Esc ends the selection box.
	const canvas = await (await page.$('.fnx-design-scroll')).boundingBox();
	await page.mouse.move(canvas.x + 200, canvas.y + canvas.height - 60);
	await page.mouse.down();
	await page.mouse.move(canvas.x + 260, canvas.y + canvas.height - 100, { steps: 3 });
	await page.waitForSelector('pierce/.marquee');
	await page.keyboard.press('Escape');
	await page.waitForSelector('pierce/.marquee', { hidden: true });
	await page.mouse.move(canvas.x + 300, canvas.y + 10, { steps: 3 });
	await page.mouse.up();
	await waitSelected(page, 'Main');

	// The Dataset window follows its Dataset, and the canvas behind it can be used.
	await openTab(page, 'Objects');
	await page.click('[data-dataset="ds1"]', { count: 2 });
	await page.waitForSelector(label('0행 C'));
	await page.evaluate(text => window.loadForm(text), form(['A', 'B', 'C'], ['ds0', 'ds1']));
	await page.waitForFunction(() => document.querySelectorAll('[data-dataset]').length === 2 && document.querySelector('[data-dataset="ds0"]'));
	assert.equal(await page.$eval(label('Dataset ID'), input => input.value), 'ds1');
	await page.click(label('Dataset ID'), { count: 3 });
	await page.keyboard.type('dsNew');
	await page.keyboard.press('Enter');
	await waitDoc(page, '<Dataset id="dsNew">');
	assert.equal(await page.$eval(label('Dataset ID'), input => input.value), 'dsNew');
	await press(page, 'z', 'Control');
	await waitDoc(page, '<Dataset id="ds1">');
	await page.waitForFunction(() => document.querySelector('[aria-label="Dataset ID"]').value === 'ds1');

	// Dragging an Outline row while the document changes moves nothing.
	await page.keyboard.press('Escape');
	await page.waitForSelector('.dataset-editor', { hidden: true });
	await openTab(page, 'Outline');
	const from = await (await page.waitForSelector(row('A'))).boundingBox();
	const to = await (await page.$(row('C'))).boundingBox();
	await page.mouse.move(from.x + 60, from.y + 12);
	await page.mouse.down();
	await page.mouse.move(to.x + 60, to.y + 20, { steps: 5 });
	await page.waitForSelector('.tree-drop-line');
	const next = form(['B', 'C', 'D'], []);
	await page.evaluate(text => window.loadForm(text), next);
	await page.waitForSelector(row('D'));
	await page.mouse.up();
	await unchanged(next);

	// Menus and tabs fit into a small window.
	await page.setViewport({ width: 700, height: 380 });
	await page.evaluate(() => {
		document.documentElement.style.setProperty('--vscode-font-family', '"Segoe UI", sans-serif');
		document.documentElement.style.setProperty('--vscode-font-size', '13px');
	});
	await page.click(row('B'), { button: 'right' });
	await page.waitForSelector('.context-menu');
	await page.waitForFunction(() => {
		const box = document.querySelector('.context-menu').getBoundingClientRect();
		return box.top >= 0 && box.bottom <= innerHeight;
	});
	await page.keyboard.press('Escape');
	assert.deepEqual(await page.$$eval('.pane > .tab-bar', bars => bars.map(bar => bar.scrollWidth > bar.clientWidth)), [false, false]);
}
