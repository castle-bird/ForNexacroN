// What the test of the Grid Contents Editor shares: its form, the selectors of the window and what a user does in it.
import assert from 'node:assert/strict';
import { pickMenu, press } from './ui.mjs';

export const cells = (row, text) => [0, 1, 2].map(col => `<Cell${col ? ` col="${col}"` : ''}${row ? ` row="${row}"` : ''}${text ? ` text="${text}${col}"` : ''}/>`);
export const lines = (tag, attrs, children) => [`<${tag}${attrs}>`, ...children.map(line => '  ' + line), `</${tag}>`];
const formats = lines('Formats', '', lines('Format', ' id="default"', [
	...lines('Columns', '', Array(3).fill('<Column size="80"/>')),
	...lines('Rows', '', ['<Row size="28" band="head"/>', '<Row size="24"/>', '<Row size="24"/>']),
	...lines('Band', ' id="head"', cells(0, 'H')),
	...lines('Band', ' id="body"', [...cells(0, 'bind:C'), ...cells(1)]),
]));
export const form = ['<FDL>', '  <Form id="Main" width="700" height="500">', '    <Layouts>', '      <Layout>',
	...lines('Grid', ' id="List" taborder="0" left="20" top="20" width="300" height="140" binddataset="dsUser"', formats).map(line => '        ' + line),
	'        <Button id="Save" taborder="1" left="20" top="200" width="80" height="24"/>',
	'        <Grid id="Bare" taborder="2" left="20" top="260" width="200" height="80"/>',
	'      </Layout>', '    </Layouts>', '    <Objects>',
	'      <Dataset id="dsUser"><ColumnInfo><Column id="NAME" type="STRING" size="10"/><Column id="AGE" type="STRING" size="10"/></ColumnInfo></Dataset>',
	'      <Dataset id="dsCode"><ColumnInfo><Column id="CODE" type="STRING" size="10"/></ColumnInfo></Dataset>',
	'    </Objects>', '  </Form>', '</FDL>'].join('\n');

export const editor = '.grid-contents-editor[open]';
export const props = editor + ' [data-testid="grid-contents-props"] ';
export const cell = (band, col, row = 0) => `${editor} td[data-band="${band}"][data-col="${col}"][data-row="${row}"]`;
export const header = (kind, index) => `${editor} th[data-kind="${kind}"][data-index="${index}"]`;
export const band = name => `${editor} th[data-kind="band"][data-band="${name}"]`;
export const tool = name => `${editor} .gce-tools [aria-label="${name}"]`;
export const fillButton = editor + ' .gce-tools [aria-haspopup="menu"]';
export const code = editor + ' [data-testid="grid-contents-source"] .cm-content';
export const field = name => `${props}[aria-label="${name}"]`;

/** Sends a small SDK, so that the panel has properties to show. */
export async function sendMeta(page) {
	await page.evaluate(() => {
		const control = (shortName, properties) => ['nexacro.' + shortName, { id: 'nexacro.' + shortName, shortName, inheritance: '', registration: '', container: false,
			defaultWidth: '', defaultHeight: '', dblclickEvent: '', description: '', methods: [], events: [], statuses: [], controls: [],
			properties: properties.map(([name, group, more]) => ({ name, group, edittype: 'String', defaultvalue: '', description: name + ' 설명', ...more })) }];
		window.send({ type: 'metainfo', source: 'parsed', meta: { sdkVersion: '24', language: 'KOR', units: {}, byShortName: {},
			objects: Object.fromEntries([
				control('GridCellControl', [['text', 'Action'], ['displaytype', 'Action', { edittype: 'Enum', enuminfo: 'displaytype' }], ['cssclass', 'Information'],
					['combodataset', 'CellCombo'], ['combocodecol', 'CellCombo'], ['background', 'Style'], ['col', 'Position', { readonly: true }], ['secret', 'Action', { hidden: true }]]),
				control('GridColumnControl', [['band', ''], ['size', '']]),
				control('GridRowControl', [['band', '', { readonly: true }], ['size', '']]),
				control('GridBandControl', [['cssclass', 'Information'], ['background', 'Style']]),
			]),
			enums: { displaytype: [{ name: 'normal', description: '' }, { name: 'combocontrol', description: '' }] } } });
	});
}

export function contentsUi(page) {
	const waitText = expected => page.waitForFunction(value => window.getMockState().docText === value, {}, expected);
	const closed = () => page.waitForSelector(editor, { hidden: true });
	const waitCount = (selector, count) => page.waitForFunction((name, number) => document.querySelectorAll(name).length === number, {}, selector, count);
	const textOf = selector => page.$eval(selector, node => node.textContent);
	const waitTextOf = (selector, text) => page.waitForFunction((name, value) => document.querySelector(name)?.textContent === value, {}, selector, text);
	const title = text => waitTextOf(props + '.gce-props-title', text);
	const pressText = text => page.evaluate((selector, name) => [...document.querySelectorAll(selector + ' button')].find(node => node.textContent === name).click(), editor, text);
	const tabs = () => page.$$eval(editor + ' .gce-format', nodes => nodes.map(node => node.textContent + (node.ariaSelected === 'true' ? '*' : '')));
	const waitTabs = expected => page.waitForFunction((selector, names) => JSON.stringify([...document.querySelectorAll(selector)]
		.map(node => node.textContent + (node.ariaSelected === 'true' ? '*' : ''))) === names, {}, editor + ' .gce-format', JSON.stringify(expected));
	const setField = async (name, value) => {
		await page.click(field(name));
		await page.waitForSelector(props + `input[aria-label="${name}"]`);
		await page.$eval(field(name), node => node.select());
		await (value ? page.keyboard.type(value) : page.keyboard.press('Backspace'));
		await page.keyboard.press('Enter');
	};
	const middle = async selector => {
		const { x, y, width, height } = await (await page.waitForSelector(selector)).boundingBox();
		return [x + width / 2, y + height / 2];
	};
	const dragTo = async (from, to) => {
		await page.mouse.move(...from);
		await page.mouse.down();
		await page.mouse.move(...to, { steps: 5 });
		await page.mouse.up();
	};
	const openEditor = async () => {
		await page.evaluate(() => [...document.querySelectorAll('.grid-bar .btn-tool')].find(node => node.textContent === 'Grid 편집').click());
		await page.waitForSelector(editor);
	};
	/** Picks a Dataset in the list of the button. `detail` is what the list shows beside it. */
	const fillFrom = async (id, detail) => {
		await page.click(fillButton);
		await page.waitForSelector('.context-menu');
		assert.ok((await page.$$eval('.context-menu button', nodes => nodes.map(node => node.textContent))).includes(id + detail), id + detail);
		await pickMenu(page, id);
	};
	const highlighted = kind => page.$$eval(`${editor} td[data-${kind}-selected]`, nodes => nodes.map(node => [node.dataset.band, node.dataset.row, node.dataset.col].join()));
	/** Buttons that can be pressed, of those that depend on the selection. */
	const enabled = async (...names) => Promise.all(names.map(name => page.$eval(tool(name), node => !node.disabled)));
	/** The edge of a header, and where it is dragged to. */
	const edge = async (name, dx, dy) => {
		const [x, y] = await middle(`${editor} [data-grip="${name}"]`);
		return [[x, y], [x + dx, y + dy]];
	};
	const selected = () => page.$$eval(editor + ' td[data-selected]', nodes => nodes.map(node => [node.dataset.band, node.dataset.row, node.dataset.col].join()));
	/** Replaces everything in Design Source. */
	const typeSource = async text => {
		await page.click(code);
		await press(page, 'a', 'Control');
		await page.evaluate(value => {
			const clipboardData = new DataTransfer();
			clipboardData.setData('text/plain', value);
			document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
		}, text);
	};
	/** Space between the window and the edges of the view. */
	const place = () => page.$eval(editor, node => {
		const { left, top, width, height } = node.getBoundingClientRect();
		return [left, top, innerWidth - left - width, innerHeight - top - height].map(Math.round);
	});
	/** Waits until the window is maximized or not. */
	const full = async on => page.waitForFunction((selector, count) => document.querySelectorAll(selector).length === count, {}, editor + ' .popup-resize', on ? 0 : 8);
	/** Row headers of a band. The selected one ends with a star. */
	const rowsOf = name => page.$$eval(`${editor} [data-band="${name}"] .gce-row`, nodes => nodes.map(node => node.textContent + (node.ariaSelected === 'true' ? '*' : '')));
	return {
		closed, dragTo, edge, enabled, fillFrom, full, highlighted, middle, openEditor, place, pressText, rowsOf, selected, setField, tabs, textOf, title,
		typeSource, waitCount, waitTabs, waitText, waitTextOf,
	};
}
