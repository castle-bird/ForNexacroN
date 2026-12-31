import assert from 'node:assert/strict';
import { openDesign, openMenu, openTab, pickMenu } from './ui.mjs';

const button = '<Button id="Button00" left="20" top="20" width="100" height="24"/>';
const cell = '<Cell text="Grid cell"/>';
const form = '<FDL>\n<Form id="Main" width="640" height="360"><Layouts><Layout>\n' + button + '\n' +
	'<Grid id="Grid00" left="20" top="60" width="200" height="100"><Formats><Format id="default">\n' +
	'<Columns><Column size="100"/></Columns><Rows><Row size="24" band="head"/></Rows>\n' +
	'<Band id="head">' + cell + '</Band>\n</Format><Format id="wide"/></Formats></Grid>\n' +
	'<Div id="Div00" left="240" top="20" width="200" height="100"><Layouts><Layout><Edit id="Edit00"/>' +
	'<Grid id="Grid01" left="0" top="30" width="100" height="60"><Formats><Format id="inner"/></Formats></Grid></Layout></Layouts></Div>\n' +
	'</Layout></Layouts><Objects><Dataset id="Dataset00"/></Objects><Script type="xscript5.1"><![CDATA[]]></Script>\n</Form>\n</FDL>';

export default async function (page) {
	page.setDefaultTimeout(4000);
	const script = '[data-testid="editor-script"] ';
	await openTab(page, 'Script');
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

	await openDesign(page, form);
	const expectSourceSelection = async text => {
		await page.waitForSelector('[data-testid="editor-source"] .cm-has-selection');
		await page.waitForFunction(expected => getSelection().toString() === expected, {}, text);
	};
	await openMenu(page, 'pierce/[data-component="Button00"]');
	await pickMenu(page, '소스 보기');
	await expectSourceSelection(button);
	await openTab(page, 'Design');
	const gridCell = 'pierce/[data-component="Grid00"] [data-band="head"][data-col="0"]';
	await page.click(gridCell);
	await page.click(gridCell);
	await page.waitForSelector(gridCell + '[data-cell-selected]');
	await page.keyboard.press('F12');
	await expectSourceSelection(cell);

	await page.evaluate(() => {
		const sdkObject = (shortName, methodName) => ({
			id: `nexacro.${shortName}`, shortName, inheritance: '', registration: 'system', container: false,
			description: '', properties: [], events: [], statuses: [], controls: [],
			methods: [{ name: methodName, syntax: `${methodName}()`, returnType: '', description: '', args: [] }],
		});
		window.send({ type: 'metainfo', source: 'parsed', meta: {
			sdkVersion: '24.0.0.1100', language: 'KOR', enums: {}, units: {},
			objects: { 'nexacro.Form': sdkObject('Form', 'GridMethod'), 'nexacro.Grid': sdkObject('Grid', 'set_binddataset') },
			byShortName: { Form: 'nexacro.Form', Grid: 'nexacro.Grid' },
		} });
	});
	await openTab(page, 'Script');
	await page.click(script + '.cm-content');
	const options = script + '.cm-tooltip-autocomplete [role="option"]';
	async function complete(expression, label) {
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type(expression);
		await page.waitForFunction((selector, name) => [...document.querySelectorAll(selector)].some(option =>
			option.querySelector('.cm-completionLabel').textContent === name), {}, options, label);
	}
	await complete('this.Gr', 'Grid00');
	// 느린 PC에서는 `this.`까지의 목록이 먼저 보인다
	await page.waitForFunction(selector => [...document.querySelectorAll(selector)].slice(0, 2).map(option =>
		option.querySelector('.cm-completionLabel').textContent + ' ' + option.querySelector('.cm-completionDetail').textContent).join() === 'Grid00 Grid,GridMethod Form', {}, options);
	await page.keyboard.press('Escape');
	await complete('this.Grid00.', 'set_binddataset');
	await page.keyboard.press('Escape');
	await complete('this.Div00.', 'form');
	await page.keyboard.press('Escape');
	await complete('this.Div00.form.', 'Edit00');
	await page.keyboard.press('Escape');

	// The ID of a format is picked from the Grid that the call is for.
	const formats = () => page.$$eval(options, nodes => nodes.map(option => [
		option.querySelector('.cm-completionLabel').textContent, option.querySelector('.cm-completionDetail').textContent,
	]));
	await complete('this.Grid00.set_formatid("', 'wide');
	assert.deepEqual(await formats(), [['default', 'Format ID'], ['wide', 'Format ID']]);
	await page.keyboard.type('wi');
	await page.waitForFunction(selector => document.querySelectorAll(selector).length === 1, {}, options);
	// CodeMirror ignores keys for a moment after the list changes.
	await new Promise(resolve => setTimeout(resolve, 150));
	await page.keyboard.press('Tab');
	await page.keyboard.type('");');
	await page.waitForFunction(() => window.getMockState().docScript.includes('this.Grid00.set_formatid("wide");'));
	await complete("this.Div00.form.Grid01.set_formatid('", 'inner');
	assert.deepEqual(await formats(), [['inner', 'Format ID']]);
	await page.keyboard.press('Escape');
	await complete('this.Grid00.formatid = "', 'default');

	// Minimap must sit outside .cm-scroller so long lines and the cursor are never covered.
	const layout = await page.evaluate(() => {
		const scroller = document.querySelector('[data-testid="editor-script"] .cm-scroller').getBoundingClientRect();
		const map = document.querySelector('[data-testid="editor-script"] .cm-minimap').getBoundingClientRect();
		return { scrollerRight: Math.round(scroller.right), mapLeft: Math.round(map.left), mapWidth: Math.round(map.width) };
	});
	assert.ok(layout.mapWidth > 0, 'minimap should be visible');
	assert.ok(layout.scrollerRight <= layout.mapLeft + 1, `scroller (${layout.scrollerRight}) overlapped minimap (${layout.mapLeft})`);
}
