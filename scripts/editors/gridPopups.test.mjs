import assert from 'node:assert/strict';
import { docText, openDesign, openMenu, pickMenu, pickType, press, waitDoc, waitSelected } from './ui.mjs';

const columns = ['NAME', 'AGE', 'DEPT', 'MEMO'];
const cells = (row, text) => [0, 1, 2].map(col => `<Cell col="${col}"${row ? ` row="${row}"` : ''}${text ? ` text="${text}${col}"` : ''}/>`).join('');
const format = (id, title) => `<Format id="${id}"><Columns>${'<Column size="80"/>'.repeat(3)}</Columns>` +
	'<Rows><Row size="28" band="head"/><Row size="24"/><Row size="24"/><Row size="24" band="summ"/></Rows>\n' +
	`<Band id="head">${cells(0, title)}</Band>\n<Band id="body">${cells(0, title + 'b')}${cells(1)}</Band>\n<Band id="summary">${cells(0, title + 's')}</Band></Format>`;
const form = '<FDL>\n  <Form id="Main" width="700" height="500">\n    <Layouts>\n      <Layout>\n' +
	'        <Div id="Box" taborder="0" left="380" top="20" width="300" height="200"/>\n' +
	`        <Grid id="List" taborder="1" left="20" top="20" width="300" height="140" binddataset="dsUser"><Formats>\n${format('default', 'H')}\n${format('wide', 'W')}\n</Formats></Grid>\n` +
	'      </Layout>\n    </Layouts>\n    <Objects>\n      <Dataset id="dsUser"><ColumnInfo>' +
	columns.map(id => `<Column id="${id}" type="STRING" size="10"/>`).join('') + '</ColumnInfo></Dataset>\n    </Objects>\n  </Form>\n</FDL>';

/** Source of a new Grid with three columns, one line for each tag. */
const created = (attrs, indent) => [
	`<Grid ${attrs}>`, '  <Formats>', '    <Format id="default">',
	'      <Columns>', ...[0, 1, 2].map(() => '        <Column size="80"/>'), '      </Columns>',
	'      <Rows>', '        <Row size="28" band="head"/>', '        <Row size="24"/>', '      </Rows>',
	'      <Band id="head">', '        <Cell text="Column0"/>', '        <Cell col="1" text="Column1"/>', '        <Cell col="2" text="Column2"/>', '      </Band>',
	'      <Band id="body">', '        <Cell/>', '        <Cell col="1"/>', '        <Cell col="2"/>', '      </Band>',
	'    </Format>', '  </Formats>', '</Grid>',
].map(line => indent + line).join('\n');

const editor = '.grid-cells-editor[open]';
const label = name => `[aria-label="${name}"]`;
/** Input of a cell attribute, for example "Head 0,1 text". */
const input = name => editor + ' ' + label(name);
const gridCell = (band, col, row = 0) => `pierce/[data-component="List"] [data-band="${band}"][data-col="${col}"][data-row="${row}"]`;

async function testCreate(page) {
	const waitText = expected => page.waitForFunction(value => window.getMockState().docText === value, {}, expected);
	const place = async (x, y) => {
		await pickType(page, 'Grid');
		// Opening the Palette moves the canvas.
		const host = await (await page.$('.fnx-form-host')).boundingBox();
		await page.mouse.click(host.x + x, host.y + y);
		await waitSelected(page, 'Grid00');
		assert.equal(await page.$('dialog[open]'), null);
	};

	// A Grid picked in the Palette is added at once with three columns. One Undo removes it.
	await place(40, 260);
	const attrs = 'id="Grid00" taborder="2" left="40" top="260" width="320" height="160"';
	assert.equal(await docText(page), form.replace('</Grid>\n', '</Grid>\n' + created(attrs, '        ') + '\n'));
	await page.waitForSelector('pierce/[data-component="Grid00"] [data-band="body"][data-col="2"]');
	await press(page, 'z', 'Control');
	await waitText(form);

	// An empty Div gets its Layout together with the Grid.
	await place(400, 40);
	const boxAttrs = 'id="Grid00" taborder="0" left="20" top="20" width="320" height="160"';
	assert.equal(await docText(page), form.replace('width="300" height="200"/>', 'width="300" height="200"><Layouts><Layout>\n' +
		created(boxAttrs, '          ') + '\n        </Layout></Layouts></Div>'));
	await press(page, 'z', 'Control');
	await waitText(form);
	await openMenu(page, 'pierce/[data-component="Box"]');
	assert.equal(await page.$$eval('.context-menu button', nodes => nodes.filter(node => node.textContent.includes('Grid')).length), 0);
	await page.keyboard.press('Escape');
	await page.waitForSelector('.context-menu', { hidden: true });
}

async function testCells(page) {
	const waitText = expected => page.waitForFunction(value => window.getMockState().docText === value, {}, expected);
	const value = name => page.$eval(input(name), node => node.value);
	const waitValue = (name, expected) => page.waitForFunction((selector, text) => document.querySelector(selector)?.value === text, {}, input(name), expected);
	const td = name => `${editor} td:has(${label(name)})`;
	const middle = async selector => {
		const { x, y, width, height } = await (await page.waitForSelector(selector)).boundingBox();
		return [x + width / 2, y + height / 2];
	};
	const type = async (name, text) => {
		await page.click(input(name), { count: 3 });
		await page.keyboard.type(text);
	};
	/** Head and Body keep a range each. */
	const picked = band => page.$$eval(`${editor} td.picked input[aria-label^="${band}"]`, nodes => nodes.map(node => node.getAttribute('aria-label')));
	const drag = async (from, to) => {
		await page.mouse.move(...await middle(td(from)));
		await page.mouse.down();
		await page.mouse.move(...await middle(td(to)), { steps: 6 });
		await page.mouse.up();
	};
	const shiftClick = async name => {
		await page.keyboard.down('Shift');
		await page.click(td(name));
		await page.keyboard.up('Shift');
	};
	/** Sends a clipboard event to the focused element and returns the copied text. */
	const clipboard = (kind, text = '') => page.evaluate((name, data) => {
		const clipboardData = new DataTransfer();
		if (data) {
			clipboardData.setData('text/plain', data);
		}
		document.activeElement.dispatchEvent(new ClipboardEvent(name, { clipboardData, bubbles: true, cancelable: true }));
		return clipboardData.getData('text/plain');
	}, kind, text);
	const headers = () => page.$$eval(editor + ' section:first-child thead th', nodes => nodes.map(node => node.textContent));
	const press2 = (text, root = editor) => page.evaluate((selector, name) =>
		[...document.querySelectorAll(selector + ' button')].find(button => button.textContent === name).click(), root, text);
	const closed = () => page.waitForSelector(editor, { hidden: true });
	const openFromBar = async () => {
		await page.click('.grid-bar .btn-tool');
		await page.waitForSelector(editor);
	};

	await page.click('pierce/[data-component="List"]');
	await waitSelected(page, 'List');
	// Summary sits pinned at the bottom (footer) of the Grid on canvas.
	const summaryBelow = await page.evaluate(() => {
		const root = document.querySelector('.fnx-form-host').shadowRoot.firstChild.shadowRoot;
		const bodyRect = root.querySelector('[data-component="List"] [data-band="body"]').getBoundingClientRect();
		const summRect = root.querySelector('[data-component="List"] [data-band="summary"]').getBoundingClientRect();
		const scrollRect = root.querySelector('[data-component="List"] .grid-scroll').getBoundingClientRect();
		return summRect.top > bodyRect.bottom && Math.abs(summRect.bottom - scrollRect.bottom) < 4;
	});
	assert.equal(summaryBelow, true, 'summary should be pinned at the bottom footer of the Grid');
	await openFromBar();
	assert.deepEqual(await page.$$eval(editor + ' h3', nodes => nodes.map(node => node.textContent)), ['Head', 'Body', 'Summary']);
	assert.deepEqual(await headers(), ['행,열', 'text']);
	assert.equal(await value('Head 0,1 text'), 'H1');
	assert.equal(await value('Body 1,2 text'), '');
	assert.equal(await value('Summary 0,2 text'), 'Hs2');

	// All attributes come from the SDK. The place of a cell cannot be edited here, and hidden ones stay out.
	await page.click(editor + ' .grid-cells-all input');
	await page.waitForSelector(input('Head 0,0 displaytype'));
	assert.deepEqual(await headers(), ['행,열', 'text', 'cssclass', 'displaytype', 'edittype']);

	// A column of the bound Dataset can be picked for a body cell.
	await page.click(input('Body 0,0 text'));
	assert.deepEqual(await page.$$eval('.combo-list li', nodes => nodes.map(node => node.textContent)), columns.map(name => 'bind:' + name));
	await page.click('.combo-list li:nth-child(2)');
	await waitValue('Body 0,0 text', 'bind:AGE');
	await press(page, 'z', 'Control');
	await waitValue('Body 0,0 text', 'Hb0');

	// Dragging selects a range, also downwards where the list of the first cell opens.
	await drag('Body 0,0 text', 'Body 0,2 text');
	assert.deepEqual(await picked('Body'), ['Body 0,0 text', 'Body 0,1 text', 'Body 0,2 text']);
	await page.click(td('Head 0,0 text'));
	await shiftClick('Head 0,2 cssclass');
	assert.equal((await picked('Head')).length, 6);
	assert.equal(await clipboard('copy'), 'H0\t\nH1\t\nH2\t');

	// A table is pasted from the first cell. A smaller one repeats over the range.
	await page.click(td('Head 0,0 text'));
	await clipboard('paste', 'A\tx\r\n"B\t2"\ty\r\n');
	await waitValue('Head 0,1 text', 'B\t2');
	assert.equal(await value('Head 0,0 cssclass'), 'x');
	assert.equal(await value('Head 0,1 cssclass'), 'y');
	assert.equal(await value('Head 0,2 text'), 'H2');
	await press(page, 'z', 'Control');
	await waitValue('Head 0,1 text', 'H1');
	assert.equal(await value('Head 0,0 cssclass'), '');
	await shiftClick('Head 0,2 cssclass');
	await clipboard('paste', 'same');
	await waitValue('Head 0,2 cssclass', 'same');
	assert.equal(await clipboard('copy'), 'same\tsame\nsame\tsame\nsame\tsame');
	await clipboard('paste', '1\t2');
	await waitValue('Head 0,2 cssclass', '2');
	assert.equal(await clipboard('copy'), '1\t2\n1\t2\n1\t2');
	await page.keyboard.press('Delete');
	await waitValue('Head 0,2 cssclass', '');
	assert.equal(await value('Head 0,0 text'), '');

	// Undo and Redo only step through the window. The document waits for the confirmation.
	await press(page, 'z', 'Control');
	await waitValue('Head 0,2 cssclass', '2');
	await press(page, 'z', 'Control');
	await waitValue('Head 0,2 cssclass', 'same');
	await press(page, 'y', 'Control');
	await waitValue('Head 0,2 cssclass', '2');
	for (let i = 0; i < 3; i++) {
		await press(page, 'z', 'Control');
	}
	await waitValue('Head 0,2 text', 'H2');
	assert.equal(await page.$(editor + ' td.changed'), null);
	assert.equal(await docText(page), form);

	// Every change is saved at once, and one Undo takes all of them back.
	await type('Head 0,1 text', 'A & <B>');
	await type('Body 1,2 displaytype', 'number');
	await page.keyboard.press('Escape');
	await type('Head 0,2 text', ' ');
	await page.keyboard.press('Backspace');
	assert.equal((await page.$$(editor + ' td.changed')).length, 3);
	await type('Summary 0,0 text', 'Total');
	assert.equal(await docText(page), form);
	await page.click(editor + ' .btn-primary');
	await closed();
	await waitText(form.replace('text="H1"', 'text="A &amp; &lt;B>"').replace('<Cell col="2" text="H2"/>', '<Cell col="2"/>')
		.replace('<Cell col="2" row="1"/>', '<Cell col="2" row="1" displaytype="number"/>').replace('text="Hs0"', 'text="Total"'));
	await press(page, 'z', 'Control');
	await waitText(form);

	// The title switches the format, also on the canvas. Only that one is changed.
	await openMenu(page, gridCell('head', 1));
	await pickMenu(page, '셀 속성표...');
	await page.waitForSelector(editor);
	await page.select(`${editor} ${label('Format')}`, 'wide');
	await waitValue('Head 0,1 text', 'W1');
	assert.equal(await page.$eval(label('Grid Format'), node => node.value), 'wide');
	await type('Head 0,1 text', 'Only');
	await page.click(editor + ' .btn-primary');
	await closed();
	await waitDoc(page, 'text="Only"');
	assert.equal(await docText(page), form.replace('text="W1"', 'text="Only"'));
	await press(page, 'z', 'Control');
	await waitText(form);

	// Closing without the confirmation drops the changes.
	const close = [() => press2('닫기'), async () => {
		await page.keyboard.press('Enter');
		await page.keyboard.press('Escape');
	}];
	for (const leave of close) {
		await openFromBar();
		await type('Head 0,0 text', 'Lost');
		await leave();
		await closed();
		assert.equal(await docText(page), form);
	}
}

export default async function (page) {
	page.setDefaultTimeout(4000);
	await openDesign(page, form);
	await page.evaluate(() => {
		const property = (name, more) => ({ name, group: 'Misc', edittype: 'String', defaultvalue: '', description: '', ...more });
		const cell = { id: 'nexacro.GridCellControl', shortName: 'GridCellControl', inheritance: '', registration: '', container: false, defaultWidth: '', defaultHeight: '',
			dblclickEvent: '', description: '', methods: [], events: [], statuses: [], controls: [], properties: [
				...['text', 'col', 'row', 'colspan', 'rowspan', 'cssclass'].map(name => property(name)),
				property('displaytype', { edittype: 'Enum', enuminfo: 'displaytype' }), property('edittype'),
				property('old', { deprecated: true }), property('secret', { hidden: true }), property('fixed', { readonly: true }),
			] };
		window.send({ type: 'metainfo', source: 'parsed', meta: { sdkVersion: '24', language: 'KOR', units: {},
			objects: { 'nexacro.GridCellControl': cell }, byShortName: {},
			enums: { displaytype: [{ name: 'normal', description: '' }, { name: 'number', description: '' }] } } });
	});
	await testCreate(page);
	await testCells(page);
}
