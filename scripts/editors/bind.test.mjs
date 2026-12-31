import assert from 'node:assert/strict';
import { field, openTab, pickMenu, pressInspector, setField, waitField } from './ui.mjs';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.evaluate(() => {
		window.loadForm('<FDL><Form id="Main" width="700" height="300"><Layouts><Layout>' +
			'<Div id="Box" left="0" top="0" width="200" height="100"><Layouts><Layout>' +
			'<Edit id="Name" left="10" top="10" width="100" height="24"/></Layout></Layouts></Div>' +
			'<Combo id="Kind" left="220" top="0" width="100" height="24"/>' +
			'<DateRangePicker id="Range" left="10" top="150" width="200" height="80"/>' +
			'<Grid id="List" left="220" top="50" width="200" height="100"/></Layout></Layouts>\n' +
			'<Objects><Dataset id="dsUser"><ColumnInfo><Column id="NAME" type="STRING" size="256"/></ColumnInfo></Dataset></Objects>\n</Form></FDL>');
		window.send({ type: 'projectInfo', project: {
			projectName: 'sample', xprjPath: '', screenIds: [], servicePrefixes: [], toolsFound: true, sdkFound: true,
			globalDatasets: [{ id: 'gdsCode', columns: ['CODE', 'LABEL'] }],
		} });
	});
	await openTab(page, 'Design');
	const has = part => page.waitForFunction(value => window.getMockState().docText.includes(value), {}, part);

	// The runtime only resolves a nested component through its own form.
	await page.click('pierce/[data-component="Name"]');
	await openTab(page, 'Bind');
	const version = await page.evaluate(() => window.getMockState().docVersion);
	await pressInspector(page, '바인딩 추가');
	await setField(page, '새 바인딩 Dataset', 'dsUser');
	await waitField(page, '새 바인딩 Dataset', 'dsUser');
	assert.equal(await page.evaluate(() => window.getMockState().docVersion), version);
	await setField(page, '새 바인딩 컬럼', 'NAME');
	await has('\n  <Bind>\n    <BindItem id="item0" compid="Box.form.Name" propid="value" datasetid="dsUser" columnid="NAME"/>\n  </Bind>\n</Form>');

	// Another Dataset clears a column it does not have.
	await setField(page, 'item0 Dataset', 'gdsCode');
	await has('datasetid="gdsCode" columnid=""');
	await setField(page, 'item0 컬럼', 'NAME');
	assert.equal(await page.$eval(field('item0 컬럼'), node => node.checkValidity()), false);
	await setField(page, 'item0 컬럼', 'CODE');
	await has('datasetid="gdsCode" columnid="CODE"');

	// Bound components cannot leave a dangling BindItem, even through their parent.
	const before = await page.evaluate(() => window.getMockState().docText);
	for (const id of ['Name', 'Box']) {
		await page.click('pierce/[data-component="' + id + '"]', { offset: { x: 5, y: id === 'Box' ? 80 : 5 } });
		await page.keyboard.press('Delete');
		await page.waitForSelector('.toast-error');
	}
	assert.equal(await page.evaluate(() => window.getMockState().docText), before);

	await page.click('pierce/[data-component="Kind"]');
	await setField(page, 'innerdataset', 'gdsCode');
	await waitField(page, 'innerdataset', 'gdsCode');
	await page.click(field('codecolumn'));
	assert.deepEqual(await page.$$eval('.combo-list li', nodes => nodes.map(node => node.textContent)), ['CODE', 'LABEL']);
	await page.click('.combo-list li');
	await has('codecolumn="CODE"');
	await setField(page, 'datacolumn', 'LABEL');
	await has('height="24" innerdataset="gdsCode" codecolumn="CODE" datacolumn="LABEL"/>');

	// The list can be written inside the component. It opens in the Dataset window and is one Undo step.
	await setField(page, 'innerdataset', '');
	await setField(page, 'codecolumn', '');
	await setField(page, 'datacolumn', '');
	await page.waitForFunction(() => !window.getMockState().docText.includes('codecolumn'));
	const plain = await page.evaluate(() => window.getMockState().docText);
	await pressInspector(page, '목록 직접 입력');
	await has('innerdataset="innerdataset" codecolumn="codecolumn" datacolumn="datacolumn">');
	const list = '[aria-label="목록 편집"]';
	await page.waitForSelector(list);
	assert.equal(await page.$eval(list + ' .popup-meta', node => node.textContent), '컬럼 2 · 행 0');
	await page.$$eval(list + ' button', nodes => nodes.find(node => node.textContent === '행 추가').click());
	await page.waitForSelector(list + ' [data-cell="0:0"]');
	await page.click(list + ' [data-cell="0:0"]');
	await page.keyboard.type('Y');
	await page.keyboard.press('Tab');
	await page.keyboard.type('예');
	await page.keyboard.press('Enter');
	await has('<Col id="codecolumn">Y</Col>');
	await has('<Col id="datacolumn">예</Col>');
	// Renaming a column follows only this component.
	await page.click(list + ' [aria-label="codecolumn ID"]', { count: 3 });
	await page.keyboard.type('code');
	await page.keyboard.press('Enter');
	await has('codecolumn="code"');
	await has('<Col id="code">Y</Col>');
	await page.waitForFunction(selector => /^직접 입력한 목록 \d행$/.test(document.querySelector(selector)?.textContent), {}, field('innerdataset 편집'));
	await page.$$eval(list + ' button', nodes => nodes.find(node => node.textContent === '목록 삭제').click());
	await page.waitForFunction(text => window.getMockState().docText.replace(/\s/g, '') === text.replace(/\s/g, '').replace('<Comboid="Kind"left="220"top="0"width="100"height="24"/>', '<Comboid="Kind"left="220"top="0"width="100"height="24"></Combo>'), {}, plain);
	await page.waitForSelector(list, { hidden: true });
	await page.click('pierce/[data-component="Kind"]', { button: 'right' });
	await page.waitForSelector('.context-menu');
	await pickMenu(page, '목록 편집');
	await page.waitForSelector(list);
	await page.keyboard.press('Escape');
	await page.waitForSelector(list, { hidden: true });

	// The Dataset of a Grid is its binding, so there is nothing else to add.
	await page.click('pierce/[data-component="List"]');
	await setField(page, 'binddataset', 'dsUser');
	await has('binddataset="dsUser"');
	assert.equal(await page.$('.bind-add, .bind-pane .empty'), null);

	await page.click('pierce/[data-component="Name"]');
	await page.click(field('item0 삭제'));
	await page.waitForFunction(() => !window.getMockState().docText.includes('BindItem'));
	await page.click('pierce/[data-component="Name"]');
	await page.keyboard.press('Delete');
	await page.waitForFunction(() => !window.getMockState().docText.includes('id="Name"'));

	await page.evaluate(() => window.send({ type: 'metainfo', source: 'parsed', meta: {
		objects: { 'nexacro.DateRangePicker': { properties: [
			{ name: 'datecolumn', group: 'Binding', edittype: 'InnerColumnID' },
			{ name: 'innerdataset', group: 'Binding', edittype: 'InnerDatasetID' },
		], methods: [], events: [] } },
		byShortName: { DateRangePicker: 'nexacro.DateRangePicker' }, enums: {}, units: {},
	} }));
	await page.click('pierce/[data-component="Range"]');
	await setField(page, 'innerdataset', 'dsUser');
	await waitField(page, 'innerdataset', 'dsUser');
	await setField(page, 'datecolumn', 'NAME');
	await has('datecolumn="NAME"');
	await openTab(page, 'Property');
	await waitField(page, 'datecolumn', 'NAME');

	// `@dsList` is the same Dataset, a list that is not used stays out of the way, and deleting a list clears every column that named it.
	await page.evaluate(() => window.loadForm('<FDL><Form id="Main" width="700" height="300"><Layouts><Layout>' +
		'<Combo id="Kind" left="0" top="0" width="100" height="24" innerdataset="@dsList" codecolumn="CODE"><Dataset id="innerdataset"><ColumnInfo><Column id="codecolumn"/></ColumnInfo></Dataset></Combo>' +
		'<Menu id="Top" left="0" top="50" width="100" height="24" innerdataset="innerdataset" idcolumn="idcolumn" hotkeycolumn="hot"><Dataset id="innerdataset"><ColumnInfo><Column id="idcolumn"/><Column id="hot"/></ColumnInfo></Dataset></Menu>' +
		'</Layout></Layouts><Objects><Dataset id="dsList"><ColumnInfo><Column id="CODE"/></ColumnInfo></Dataset></Objects></Form></FDL>'));
	await page.click('pierce/[data-component="Kind"]');
	await openTab(page, 'Bind');
	await waitField(page, 'innerdataset', '@dsList');
	await openTab(page, 'Objects');
	await page.click('[data-dataset="dsList"]');
	await page.keyboard.press('F2');
	await page.waitForSelector('.tree-rename');
	await page.keyboard.down('Control');
	await page.keyboard.press('a');
	await page.keyboard.up('Control');
	await page.keyboard.type('dsKind');
	await page.keyboard.press('Enter');
	await has('innerdataset="@dsKind"');
	await page.click('pierce/[data-component="Top"]');
	await page.click(field('innerdataset 삭제'));
	await page.waitForFunction(() => /<Menu id="Top"[^>]*height="24">/.test(window.getMockState().docText));
	assert.ok((await page.evaluate(() => window.getMockState().docText)).includes('<Column id="codecolumn"/>'), '다른 컴포넌트의 목록은 그대로 둔다');
}
