import assert from 'node:assert/strict';
import { docText, editField, field, openDesign, openTab, press, setField, waitDoc, waitField } from './ui.mjs';

const form = '<FDL><Form id="Main" width="600" height="300"><Layouts><Layout width="600" height="300">\n' +
	'<Button id="A" left="10" top="10" width="80" height="30" taborder="0" text="Same"/>\n' +
	'<Static id="B" left="A:10" top="10" width="90" height="30" text="Same"/>\n' +
	'<Button id="C" left="200" top="10" width="80" height="30"/>\n</Layout></Layouts></Form></FDL>';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await openDesign(page, form);
	const property = (name, group, edittype, extra) => ({ name, group, edittype, defaultvalue: '', description: name + ' 설명', ...extra });
	await page.evaluate(properties => {
		const object = (id, list) => ({ id: 'nexacro.' + id, shortName: id, methods: [], events: [], statuses: [], controls: [], properties: list });
		window.send({ type: 'metainfo', source: 'parsed', meta: {
			sdkVersion: '24', language: 'KOR', units: {}, enums: { Type: [{ name: 'default' }, { name: 'hover' }] },
			byShortName: { Button: 'nexacro.Button', Static: 'nexacro.Static', Form: 'nexacro.Form' },
			objects: {
				'nexacro.Button': object('Button', properties), 'nexacro.Static': object('Static', properties.slice(0, 3)), 'nexacro.Form': object('Form', []),
			},
		} });
	}, [
		property('tooltiptype', 'Action', 'Enum', { enuminfo: 'Type', defaultvalue: 'default' }),
		property('right', 'Position', 'PositionBase'),
		property('color', 'Style', 'Color'),
		property('hotkey', 'Action', 'HotKey'),
		property('gone', 'Action', 'String', { deprecated: true }),
		...Array.from({ length: 150 }, (_, i) => property('extra' + i, 'Misc.', 'String')),
	]);
	const rows = () => page.$$eval('.kv [data-row]', nodes => nodes.map(node => node.dataset.row));

	// The Form's size is written twice, and one Undo restores both.
	await setField(page, 'width', '0');
	assert.equal(await page.$eval(field('width'), node => node.checkValidity()), false);
	await setField(page, 'width', '640');
	await waitDoc(page, '<Form id="Main" width="640" height="300"><Layouts><Layout width="640" height="300">');
	await press(page, 'z', 'Control');
	await page.waitForFunction(text => window.getMockState().docText === text, {}, form);

	// A long table only mounts the input that is being edited.
	await page.click('pierce/[data-component="A"]');
	await page.waitForSelector(field('extra149'));
	assert.deepEqual((await rows()).slice(0, 10), ['id', 'left', 'top', 'width', 'height', 'text', 'cssclass', 'enable', 'visible', 'taborder']);
	assert.ok(!(await rows()).some(name => ['gone', 'color'].includes(name)));
	await editField(page, 'text');
	assert.equal((await page.$$('.kv input')).length, 1);
	await page.keyboard.type('Lost');
	await page.keyboard.press('Escape');
	await waitField(page, 'text', 'Same');
	assert.equal(await docText(page), form);

	// Clearing a position needs two others on the same axis.
	await setField(page, 'left', '');
	assert.equal(await page.$eval(field('left'), node => node.checkValidity()), false);
	await page.keyboard.press('Escape');

	const search = async text => {
		await page.$eval(field('속성 검색'), node => node.select());
		await (text ? page.keyboard.type(text) : page.keyboard.press('Backspace'));
	};
	await search('^left$, extra14[89]');
	assert.deepEqual(await rows(), ['left', 'extra148', 'extra149']);
	await search('(');
	await page.waitForSelector('[data-testid="inspector"] .empty-search');
	await search('');
	await page.click('[data-row="tooltiptype"] .key');
	assert.match(await page.$eval('.help', node => node.textContent), /tooltiptype 설명/);
	await page.keyboard.press('Escape');
	await page.waitForSelector('.help', { hidden: true });

	// Several components only show what they share, and change together.
	await page.keyboard.down('Control');
	await page.click('pierce/[data-component="B"]');
	await page.keyboard.up('Control');
	await page.waitForFunction(() => document.querySelector('.inspector-target').textContent === '2개 선택');
	assert.deepEqual(await rows(), ['top', 'width', 'height', 'text', 'cssclass', 'enable', 'visible', 'tooltiptype']);
	assert.equal(await page.$eval(field('width'), node => node.textContent), '여러 값');
	await waitField(page, 'text', 'Same');
	await page.click(field('tooltiptype'));
	await page.click('.combo-list li:nth-child(2)');
	await waitDoc(page, 'text="Same" tooltiptype="hover"/>\n<Static');
	await waitDoc(page, 'text="Same" tooltiptype="hover"/>\n<Button');
	await openTab(page, 'Style');
	await setField(page, 'color', 'red');
	await page.waitForFunction(() => window.getMockState().docText.split('color="red"').length === 3);
	await openTab(page, 'Event');
	await page.waitForFunction(() => document.querySelector('[data-testid="inspector"] .empty-text').textContent.includes('하나만'));
	await openTab(page, 'Property');
	await press(page, 'z', 'Control');
	await press(page, 'z', 'Control');
	await page.waitForFunction(text => window.getMockState().docText === text, {}, form);
}
