import assert from 'node:assert/strict';
import { docText, field, openDesign, openMenu, openTab, pickMenu, press, setField, waitDoc, waitField, waitSelected } from './ui.mjs';

const columns = Array.from({ length: 8 }, (_, index) => index);
const format = (id, title) => `<Format id="${id}">\n<Columns>${columns.map(() => '<Column size="80"/>').join('')}</Columns>\n` +
	'<Rows><Row size="28" band="head"/><Row size="24"/><Row size="24"/></Rows>\n' +
	`<Band id="head">\n${columns.map(col => `<Cell col="${col}" text="${title}${col}"/>`).join('\n')}\n</Band>\n` +
	`<Band id="body">\n${[0, 1].flatMap(row => columns.map(col => `<Cell col="${col}" row="${row}"${row ? '' : ` text="bind:C${col}"`}/>`)).join('\n')}\n</Band>\n</Format>`;
const form = '<FDL><Form id="Main" width="700" height="420"><Layouts><Layout>\n' +
	`<Grid id="List" left="20" top="40" width="340" height="120" binddataset="dsUser"><Formats>\n${format('default', 'H')}\n${format('wide', 'W')}\n</Formats></Grid>\n` +
	'<Button id="Save" left="20" top="200" width="80" height="24"/>\n</Layout></Layouts>\n' +
	'<Objects><Dataset id="dsUser"><ColumnInfo><Column id="NAME" type="STRING" size="10"/></ColumnInfo></Dataset>' +
	'<Dataset id="dsCode"><ColumnInfo><Column id="CODE" type="STRING" size="10"/></ColumnInfo></Dataset></Objects>\n</Form></FDL>';

const grid = 'pierce/[data-component="List"]';
const cell = (band, col, row = 0) => `pierce/[data-band="${band}"][data-col="${col}"][data-row="${row}"]`;

/** The reset of a compiled theme must not push the text out of its cell. */
async function testTheme(page) {
	const measure = () => page.$$eval('pierce/[data-component="List"] td', nodes => nodes.map(td => {
		const cell = td.querySelector('.grid-cell');
		const [outer, inner] = [td, cell].map(node => node.getBoundingClientRect());
		return {
			position: getComputedStyle(cell).position, table: getComputedStyle(td.closest('table')).position,
			inside: inner.top >= outer.top && inner.bottom <= outer.bottom && inner.left >= outer.left && inner.right <= outer.right,
			gap: Math.abs(inner.top + inner.bottom - outer.top - outer.bottom) / 2, align: getComputedStyle(td).verticalAlign,
		};
	}));
	const theme = css => page.evaluate(text => window.send({ type: 'designTheme', css: text }), css);
	await theme('div, table { position: absolute; box-sizing: border-box; overflow: hidden; white-space: pre; } .Button { color: rgb(1, 2, 3); }');
	await page.waitForFunction(() => getComputedStyle(document.querySelector('.fnx-form-host').shadowRoot.firstChild.shadowRoot.querySelector('.Button')).color === 'rgb(1, 2, 3)');
	const cells = await measure();
	assert.equal(cells.length, 24);
	for (const { position, table, inside, gap, align } of cells) {
		assert.deepEqual({ position, table, inside, align }, { position: 'static', table: 'static', inside: true, align: 'middle' });
		assert.ok(gap <= 1.5, 'gap ' + gap);
	}
	await theme();
}

/** The Bind tab shows the selected cells, or a list of the bound ones. */
async function testBind(page, { title, undo }) {
	const rows = () => page.$$eval('[data-testid="inspector"] .cell-link', nodes => nodes.map(node => node.closest('tr').dataset.row + '=' + node.textContent));
	const options = name => page.click(field(name)).then(() => page.$$eval('.combo-list li', nodes => nodes.map(node => node.textContent)));
	await page.click('pierce/[data-component="Save"]');
	await page.click(cell('head', 0));
	await openTab(page, 'Bind');
	await waitField(page, 'binddataset', 'dsUser');
	assert.deepEqual(await rows(), columns.map(col => `body (0, ${col})=C${col}`));
	await page.click(field('body (0, 2) 선택'));
	await title('List · body (0, 2)');
	await page.waitForSelector(cell('body', 2) + '[data-cell-primary]');

	// A body cell picks a column of the Dataset of the Grid. Other text can still be typed.
	await waitField(page, 'binddataset', 'dsUser');
	await waitField(page, '컬럼 (text)', 'bind:C2');
	assert.deepEqual(await options('컬럼 (text)'), ['bind:NAME']);
	await page.click('.combo-list li');
	await waitDoc(page, '<Cell col="2" row="0" text="bind:NAME"/>');
	await undo(form);
	await setField(page, '컬럼 (text)', 'expr:1+1');
	await waitDoc(page, '<Cell col="2" row="0" text="expr:1+1"/>');
	await undo(form);

	// The list Dataset of a combo decides its columns, and only known names are taken.
	await setField(page, 'combodataset', 'dsCode');
	await waitField(page, 'combodataset', 'dsCode');
	assert.deepEqual(await options('combocodecol'), ['CODE']);
	await page.click('.combo-list li');
	await waitDoc(page, '<Cell col="2" row="0" text="bind:C2" combodataset="dsCode" combocodecol="CODE"/>');
	await setField(page, 'combodatacol', 'NOPE');
	assert.equal(await page.$eval(field('combodatacol'), node => node.checkValidity()), false);
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');
	await page.click(cell('body', 2));
	await press(page, 'Escape');
	await title('Grid · List');
	assert.equal((await rows())[2], 'body (0, 2)=C2 · combo: dsCode');
	await page.click('pierce/.chip');
	await press(page, 'z', 'Control');
	await undo(form);

	// Several cells change in one step.
	await page.click(cell('body', 0));
	await page.keyboard.down('Shift');
	await page.click(cell('body', 2));
	await page.keyboard.up('Shift');
	await setField(page, '컬럼 (text)', 'bind:NAME');
	await page.waitForFunction(() => window.getMockState().docText.match(/bind:NAME/g)?.length === 3);
	await undo(form);
	await page.click(cell('head', 1));
	await setField(page, '컬럼 (text)', 'Title');
	await waitDoc(page, '<Cell col="1" text="Title"/>');
	await undo(form);
	await openTab(page, 'Property');
}

/** The toolbar moves a single component in the drawing order. */
async function testLayers(page, { undo }) {
	const enabled = () => page.$$eval('.align-buttons > span:last-child button', nodes => nodes.filter(node => !node.disabled).map(node => node.title));
	await page.click('pierce/[data-component="Save"]');
	assert.deepEqual(await enabled(), ['뒤로', '맨 뒤로']);
	await page.click('[aria-label="맨 뒤로"]');
	await page.waitForFunction(() => window.getMockState().docText.indexOf('id="Save"') < window.getMockState().docText.indexOf('id="List"'));
	await page.waitForFunction(() => document.querySelector('[aria-label="맨 뒤로"]').disabled);
	assert.deepEqual(await enabled(), ['맨 앞으로', '앞으로']);
	await undo(form);
	await page.keyboard.down('Control');
	await page.click(cell('head', 0));
	await page.keyboard.up('Control');
	await waitSelected(page, '2개 선택');
	assert.deepEqual(await enabled(), []);
	await press(page, 'Escape');
}

export default async function (page) {
	page.setDefaultTimeout(4000);
	await openDesign(page, form);
	const box = async selector => (await page.waitForSelector(selector)).boundingBox();
	const center = async selector => {
		const { x, y, width, height } = await box(selector);
		return [x + width / 2, y + height / 2];
	};
	const title = text => page.waitForFunction(value => document.querySelector('.inspector-target > span')?.textContent === value, {}, text);
	const picked = () => page.$$eval('pierce/[data-cell-selected]', nodes => nodes.map(({ dataset }) => `${dataset.band}${dataset.col}:${dataset.row}`));
	const undo = async expected => {
		await press(page, 'z', 'Control');
		await page.waitForFunction(value => window.getMockState().docText === value, {}, expected);
	};

	await testTheme(page);
	await testBind(page, { title, undo });
	await testLayers(page, { undo });

	// The first click selects the Grid, the next one a cell. Dragging takes the cells between, in one band.
	await page.click(cell('head', 1));
	await title('Grid · List');
	assert.deepEqual(await picked(), []);
	await page.click(cell('head', 1));
	await title('List · head (0, 1)');
	assert.equal(await docText(page), form);
	await page.mouse.move(...await center(cell('body', 0)));
	await page.mouse.down();
	await page.mouse.move(...await center(cell('body', 1, 1)), { steps: 4 });
	await title('List · 셀 4개');
	await page.mouse.move(...await center(cell('head', 1)));
	await page.mouse.up();
	assert.deepEqual(await picked(), ['body0:0', 'body1:0', 'body0:1', 'body1:1']);
	await page.keyboard.down('Shift');
	await page.click(cell('body', 2));
	await page.keyboard.up('Shift');
	assert.deepEqual(await picked(), ['body0:0', 'body1:0', 'body2:0']);

	// Several cells change together, and one Undo restores them.
	await setField(page, 'displaytype', 'number');
	await waitDoc(page, '<Cell col="2" row="0" text="bind:C2" displaytype="number"/>');
	assert.equal((await docText(page)).match(/displaytype/g).length, 3);
	await undo(form);
	assert.equal(await page.$(field('colspan')), null);

	// Holding the pointer past the border scrolls the Grid and keeps selecting.
	await page.mouse.move(...await center(cell('body', 0)));
	await page.mouse.down();
	const { x, y, width } = await box(grid);
	await page.mouse.move(x + width + 60, y + 40, { steps: 3 });
	await title('List · 셀 8개');
	await page.mouse.up();
	await page.$eval('pierce/.grid-scroll', node => node.scrollTo(0, 0));

	// The whole Grid is safe from the keys of a component. Esc and F2 go back to it.
	await press(page, 'Delete');
	await press(page, 'x', 'Control');
	await press(page, 'ArrowRight');
	await press(page, 'Escape');
	await title('Grid · List');
	assert.equal(await docText(page), form);
	await page.click(cell('body', 0));
	await press(page, 'F2');
	await title('Grid · List');
	await page.click(cell('body', 1));
	await openTab(page, 'Source');
	await openTab(page, 'Design');
	await title('List · body (0, 1)');
	assert.equal(await page.$('.inspector-target button'), null);
	assert.match(await page.$eval('.inspector-target > span', node => node.title), /Esc.*F2/);
	await press(page, 'Escape');
	await title('Grid · List');

	// The right edge of a cell resizes its column. Esc cancels, and a click changes nothing.
	const edge = async (from, dx) => {
		const { x, y, width, height } = await box(from);
		await page.mouse.move(x + width - 2, y + height / 2);
		await page.waitForSelector('pierce/#nexacontainer[data-col-resize]');
		await page.mouse.down();
		if (dx) {
			await page.mouse.move(x + width - 2 + dx, y + height / 2, { steps: 3 });
		}
	};
	await edge(cell('head', 1), 0);
	await page.mouse.up();
	await edge(cell('head', 1), 25);
	await page.waitForFunction(() => document.querySelector('.fnx-form-host').shadowRoot.firstChild.shadowRoot.querySelectorAll('col')[1].style.width === '105px');
	await press(page, 'Escape');
	await page.mouse.up();
	assert.equal(await docText(page), form);
	await edge(cell('head', 1), 25);
	await page.mouse.up();
	const wider = form.replace('<Column size="80"/><Column size="80"/>', '<Column size="80"/><Column size="105"/>');
	await page.waitForFunction(value => window.getMockState().docText === value, {}, wider);
	await undo(form);

	// The name above a selected Grid moves it.
	await page.mouse.move(...await center('pierce/.chip'));
	await page.mouse.down();
	await page.mouse.move((await center('pierce/.chip'))[0] + 37, (await center('pierce/.chip'))[1] + 13, { steps: 3 });
	await page.mouse.up();
	await page.waitForFunction(value => window.getMockState().docText !== value, {}, form);
	assert.doesNotMatch(await docText(page), /<Grid id="List" left="20" top="40"/);
	await undo(form);

	// A right click selects the cell under it, or keeps the range it is in.
	await page.click('pierce/[data-component="Save"]');
	await openMenu(page, cell('head', 0));
	await title('List · head (0, 0)');
	await page.keyboard.press('Escape');
	await page.waitForSelector('.context-menu', { hidden: true });
	const submenu = async (selector, group, label) => {
		await openMenu(page, selector);
		await page.evaluate(name => [...document.querySelectorAll('.context-menu > div > button')].find(button => button.textContent === name).click(), group);
		await page.waitForSelector('.context-menu .context-menu');
		await pickMenu(page, label);
	};
	await submenu(cell('head', 0), '열', '오른쪽으로 이동');
	await title('List · head (0, 1)');
	await waitDoc(page, '<Cell col="1" text="H0"/>');
	await undo(form);
	await submenu(cell('head', 0), '열', '오른쪽에 추가');
	await title('List · head (0, 1)');
	await undo(form);
	await submenu(cell('body', 0), '행', '행 삭제');
	await title('Grid · List');
	await undo(form);
	await openMenu(page, cell('head', 0));
	await pickMenu(page, 'Summary 추가');
	await waitDoc(page, '<Band id="summary">');
	await undo(form);

	await page.click(cell('body', 0));
	await page.keyboard.down('Shift');
	await page.click(cell('body', 1, 1));
	await page.keyboard.up('Shift');
	await openMenu(page, cell('body', 1));
	assert.equal((await picked()).length, 4);
	await pickMenu(page, '셀 병합');
	await waitDoc(page, '<Cell col="0" row="0" text="bind:C0" colspan="2" rowspan="2"/>');
	const merged = await docText(page);
	await title('List · body (0, 0)');
	await openMenu(page, cell('body', 0));
	await pickMenu(page, '병합 해제');
	await title('List · 셀 4개');
	await undo(merged);
	await undo(form);

	// F12 shows the tag of the cell.
	await page.click(cell('head', 1));
	await press(page, 'F12');
	await page.waitForFunction(() => document.querySelector('[data-testid="editor-source"] .cm-activeLine')?.textContent.includes('text="H1"'));
	await openTab(page, 'Design');

	// A double click opens the Grid Contents Editor, also on a cell that is already selected.
	await openTab(page, 'Property');
	for (const start of ['pierce/[data-component="Save"]', cell('head', 1)]) {
		await page.click(start);
		await page.click(cell('head', 1), { count: 2 });
		await page.waitForSelector('.grid-contents-editor[open]');
		await page.keyboard.press('Escape');
		await page.waitForSelector('.grid-contents-editor', { hidden: true });
		await title('Grid · List');
	}

	// The bar shows, adds, chooses and deletes formats.
	assert.deepEqual(await page.$$eval('[aria-label="Grid Format"] option', nodes => nodes.map(node => node.value)), ['default', 'wide']);
	await page.select('[aria-label="Grid Format"]', 'wide');
	await page.waitForFunction(() => document.querySelector('.fnx-form-host').shadowRoot.firstChild.shadowRoot.querySelector('td').textContent === 'W0');
	await page.click(cell('head', 0));
	await openTab(page, 'Property');
	await setField(page, 'text', 'Only');
	await waitDoc(page, 'text="Only"');
	assert.match(await docText(page), /text="H0"/);
	await undo(form);
	await page.click('[aria-label="기본 Format으로 지정"]');
	await waitDoc(page, 'formatid="wide"');
	await undo(form);
	await page.click('[aria-label="Format 추가"]');
	await page.waitForSelector('[aria-label="새 Format ID"]');
	await page.keyboard.type('wide');
	await page.keyboard.press('Enter');
	await page.waitForSelector('.toast-error');
	await page.$eval('[aria-label="새 Format ID"]', node => node.select());
	await page.keyboard.type('copy');
	await page.keyboard.press('Enter');
	await waitDoc(page, '<Format id="copy">');
	await page.waitForFunction(() => document.querySelector('[aria-label="Grid Format"]').value === 'copy');
	await page.click('[aria-label="Format 삭제"]');
	await page.waitForFunction(() => document.querySelector('[aria-label="Grid Format"]').value === 'default');
	await waitSelected(page, 'List');

	// A column dropped on a cell is shown there. The name of another Dataset is kept and explained.
	const doc = await docText(page);
	await openTab(page, 'Objects');
	for (const row of await page.$$('[data-dataset]')) {
		await row.click();
	}
	const drop = async (column, target) => {
		await page.mouse.move(...await center(`[data-column="${column}"]`));
		await page.mouse.down();
		const [x, y] = await center(target);
		await page.mouse.move(x - 5, y);
		await page.mouse.move(x, y);
		await page.waitForSelector(target + '[data-cell-drop]');
		await page.mouse.up();
	};
	await drop('NAME', cell('body', 1, 1));
	await waitDoc(page, '<Cell col="1" row="1" text="bind:NAME"/>');
	await title('List · body (1, 1)');
	await waitField(page, 'text', 'bind:NAME');
	assert.equal(await page.$('pierce/[data-cell-drop]'), null);
	await undo(doc);
	await drop('CODE', cell('head', 0));
	await waitDoc(page, '<Cell col="0" text="CODE"/>');
	await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('dsUser'));
	assert.match(await docText(page), /binddataset="dsUser"/);
}
