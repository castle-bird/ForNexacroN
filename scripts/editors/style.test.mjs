import assert from 'node:assert/strict';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.waitForFunction(() => document.querySelector('[data-testid="sdk-status"]').textContent.includes('24.0'));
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
			{ selectors: ['.Button .icon'], line: 27, values: [] },
		] }] });
		document.querySelector('.fnx-tab').click();
	});
	await page.click('pierce/[data-component="Save"]');
	await page.click('.fnx-inspector-tabs button:nth-child(4)');
	const has = part => page.waitForFunction(value => window.getMockState().docText.includes(value), {}, part);
	const field = name => '.fnx-styles [aria-label="' + name + '"]';
	const canvas = property => page.$eval('pierce/[data-component="Save"]', (node, name) => getComputedStyle(node)[name], property);

	assert.equal(await page.$(field('edge')), null);
	assert.ok(await page.$eval('.fnx-inspector-top', node => node.scrollWidth <= node.clientWidth));
	assert.equal(await page.$eval(field('color'), node => node.placeholder), '#112233');
	assert.equal(await page.$eval(field('textAlign'), node => node.options[0].text), '테마: left');
	assert.deepEqual(await page.$$eval('.fnx-styles > button small', nodes => nodes.map(node => node.textContent)),
		['theme.xcss:17', 'theme.xcss:12', 'theme.xcss:7']);
	assert.equal(await page.$eval('.fnx-styles summary', node => node.textContent), '내부 요소 규칙 1');
	await page.click('.fnx-styles > button:nth-of-type(2)');
	assert.deepEqual(await page.evaluate(() => window.sent.at(-1)), { type: 'openInclude', specifier: 'theme::sample/theme.xcss', line: 12 });

	const before = await page.evaluate(() => window.getMockState().docText);
	await page.type(field('border'), '1px solid red,2px solid rgb(0,0,255)');
	await page.keyboard.press('Enter');
	await has('border="1px solid red,2px solid rgb(0,0,255)"');
	assert.equal(await canvas('borderBottomWidth'), '1px');
	assert.equal(await canvas('borderLeftColor'), 'rgb(0, 0, 255)');
	await page.select(field('textAlign'), 'right');
	await has('textAlign="right"');
	assert.equal(await page.$eval('pierce/[data-component="Save"] > span', node => node.style.justifyContent), 'flex-end');
	await page.$eval(field('color 색 선택'), node => {
		node.value = '#ff0000';
		node.dispatchEvent(new Event('change', { bubbles: true }));
	});
	await has('color="#ff0000"');
	assert.equal(await canvas('color'), 'rgb(255, 0, 0)');

	// Clearing a value removes the attribute so the theme applies again.
	for (const name of ['border', 'color']) {
		await page.click(field(name), { count: 3 });
		await page.keyboard.press('Backspace');
		await page.keyboard.press('Enter');
		await page.waitForFunction(value => !window.getMockState().docText.includes(' ' + value + '='), {}, name);
	}
	await page.select(field('textAlign'), '');
	await page.waitForFunction(value => window.getMockState().docText === value, {}, before);
}
