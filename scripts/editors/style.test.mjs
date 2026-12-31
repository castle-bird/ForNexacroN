import assert from 'node:assert/strict';
import { field, openTab, setField, waitField } from './ui.mjs';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.waitForSelector('[data-sdk^="24"]');
	await page.evaluate(() => {
		window.loadForm('<FDL><Form id="Main" width="600" height="300"><Layouts><Layout>' +
			'<Button id="Save" text="저장" left="20" top="20" width="100" height="40" cssclass="x,btn_main"/></Layout></Layouts></Form></FDL>');
		window.send({ type: 'metainfo', source: 'parsed', meta: {
			sdkVersion: '24', language: 'KOR', byShortName: { Button: 'nexacro.Button' }, units: {},
			enums: { HorizontalAlign: [{ name: 'left' }, { name: 'right' }] },
			objects: { 'nexacro.Button': { id: 'nexacro.Button', shortName: 'Button', methods: [], events: [], statuses: [], controls: [], properties: [
				{ name: 'text', group: 'Appearance', edittype: 'String' },
				{ name: 'textAlign', group: 'Style', edittype: 'Enum', enuminfo: 'HorizontalAlign' },
				{ name: 'color', group: 'Style', edittype: 'Color' },
				{ name: 'border', group: 'Style', edittype: 'Border' },
				{ name: 'edge', group: 'Style', edittype: 'String', unused: true },
			] } },
		} });
		window.send({ type: 'styles', files: [{ uri: 'theme::sample/theme.xcss', rules: [
			{ selectors: ['.Button'], line: 7, values: [['color', '#555555']] },
			{ selectors: ['.Button.btn_main'], line: 12, values: [['color', '#112233'], ['-nexa-text-align', 'left']] },
			{ selectors: ['.Button.btn_main[status=mouseover]'], line: 17, values: [['color', 'red']] },
			{ selectors: ['.Button.other'], line: 22, values: [['color', 'blue']] },
			{ selectors: ['.Button .icon', '.Button .glyph'], line: 27, values: [] },
		] }] });
	});
	await openTab(page, 'Design');
	await page.click('pierce/[data-component="Save"]');
	await openTab(page, 'Style');
	const has = part => page.waitForFunction(value => window.getMockState().docText.includes(value), {}, part);
	const canvas = property => page.$eval('pierce/[data-component="Save"]', (node, name) => getComputedStyle(node)[name], property);

	assert.equal(await page.$(field('edge')), null);
	assert.ok(await page.$eval('[data-testid="inspector"] .tab-body', node => node.scrollWidth <= node.clientWidth));
	assert.equal(await page.$eval(field('color'), node => node.textContent), '#112233');
	await waitField(page, 'color', '');
	assert.ok(await page.$(field('textAlign') + ' .inherited[aria-label="left"]'));
	assert.deepEqual(await page.$$eval('.style-css-link', nodes => nodes.map(node => node.textContent)),
		['theme.xcss:17', 'theme.xcss:12', 'theme.xcss:7']);
	// The stronger rule wins, and a rule of another state does not count.
	assert.deepEqual(await page.$$eval('.overridden', nodes => nodes.map(node => node.textContent)), ['color: #555555;']);
	assert.equal(await page.$eval('.style-section:last-child', node => node.textContent), '내부 요소 규칙 2');
	await page.click('.style-css-rule:nth-child(2) .style-css-link');
	assert.deepEqual(await page.evaluate(() => window.sent.at(-1)), { type: 'openInclude', specifier: 'theme::sample/theme.xcss', line: 12 });

	// Context menu: strongest rule first, parts last, one entry per rule.
	const cssMenu = '.context-menu[aria-label="CSS 보기"]';
	const openCssMenu = async () => {
		await page.waitForSelector('.context-menu');
		await page.hover('.context-menu button::-p-text(CSS 보기)');
		await page.waitForSelector(cssMenu);
	};
	await page.click('pierce/[data-component="Save"]', { button: 'right' });
	await openCssMenu();
	assert.deepEqual(await page.$$eval('.context-menu button', nodes => nodes.slice(0, 3).map(node => node.textContent)), ['소스 보기F12', '이벤트', 'CSS 보기']);
	assert.deepEqual(await page.$$eval(cssMenu + ' button', nodes => nodes.map(node => node.textContent)), [
		'theme.xcss.Button.btn_main[status=mouseover]', 'theme.xcss.Button.btn_main', 'theme.xcss.Button', 'theme.xcss.Button .glyph']);
	await page.click(cssMenu + ' button:nth-child(4)');
	assert.deepEqual(await page.evaluate(() => window.sent.at(-1)), { type: 'openInclude', specifier: 'theme::sample/theme.xcss', line: 27 });
	assert.equal(await page.$('.context-menu'), null);
	const form = await page.$eval('pierce/[data-component="Save"]', node => ({ x: node.getBoundingClientRect().right + 60, y: node.getBoundingClientRect().bottom + 60 }));
	await page.mouse.click(form.x, form.y);
	await page.mouse.click(form.x, form.y, { button: 'right' });
	await openCssMenu();
	assert.equal(await page.$eval(cssMenu + ' button', node => node.disabled && node.textContent), '일치하는 CSS 없음');
	await page.keyboard.press('Escape');
	await page.click('pierce/[data-component="Save"]');

	const before = await page.evaluate(() => window.getMockState().docText);
	await setField(page, 'border', '1px solid red,2px solid rgb(0,0,255)');
	await has('border="1px solid red,2px solid rgb(0,0,255)"');
	assert.equal(await canvas('borderBottomWidth'), '1px');
	assert.equal(await canvas('borderLeftColor'), 'rgb(0, 0, 255)');
	await page.click(field('textAlign') + ' [aria-label="right"]');
	await has('textAlign="right"');
	assert.equal(await page.$eval('pierce/[data-component="Save"] > span', node => node.style.justifyContent), 'flex-end');
	await page.$eval(field('color 색 선택'), node => {
		node.value = '#ff0000';
		node.dispatchEvent(new Event('change', { bubbles: true }));
	});
	await has('color="#ff0000"');
	assert.equal(await canvas('color'), 'rgb(255, 0, 0)');

	// Clearing a value removes the attribute so the theme applies again.
	await setField(page, 'border', '');
	for (const name of ['border', 'color', 'textAlign']) {
		if (name !== 'border') {
			await page.click(field(name + ' 지우기'));
		}
		await page.waitForFunction(value => !window.getMockState().docText.includes(' ' + value + '='), {}, name);
	}
	await page.waitForFunction(value => window.getMockState().docText === value, {}, before);
}
