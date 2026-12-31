import assert from 'node:assert/strict';
import { field, openTab, pressInspector, setField, waitField } from './ui.mjs';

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
}
