import assert from 'node:assert/strict';
import { openTab } from './ui.mjs';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.evaluate(() => {
		window.loadForm('<FDL><Form id="Main" width="700" height="300"><Layouts><Layout>' +
			'<Div id="Box" left="0" top="0" width="200" height="100"><Layouts><Layout>' +
			'<Edit id="Name" left="10" top="10" width="100" height="24"/></Layout></Layouts></Div>' +
			'<Static id="Title" left="220" top="0" width="100" height="24"/>' +
			'<Grid id="List" left="0" top="120" width="200" height="100"/></Layout></Layouts>\n' +
			'<Objects><Dataset id="dsUser"><ColumnInfo><Column id="NAME" type="STRING" size="256"/></ColumnInfo></Dataset></Objects>\n</Form></FDL>');
		window.send({ type: 'projectInfo', project: {
			projectName: 'sample', xprjPath: '', screenIds: [], servicePrefixes: [], toolsFound: true, sdkFound: true,
			globalDatasets: [{ id: 'gdsCode', columns: ['LABEL'] }, { id: 'dsUser', columns: ['HIDDEN'] }],
		} });
	});
	await openTab(page, 'Design');
	await page.waitForSelector('pierce/[data-component="Name"]');
	await openTab(page, 'Objects');

	// Application (global) Datasets start folded in their own read-only group.
	await page.waitForSelector('[data-group="global-datasets"] .codicon-lock');
	assert.equal(await page.$('[data-dataset="gdsCode"]'), null);
	await page.click('[data-group="global-datasets"]');
	await page.waitForSelector('[data-dataset="gdsCode"]');
	for (const row of await page.$$('[data-dataset]')) {
		await row.click();
	}
	const text = () => page.evaluate(() => window.getMockState().docText);
	const has = part => page.waitForFunction(value => window.getMockState().docText.includes(value), {}, part);
	const center = async selector => {
		const box = await (await page.waitForSelector(selector)).boundingBox();
		return [box.x + box.width / 2, box.y + box.height / 2];
	};
	// Real mouse input, so Chrome runs its own drag and drop sequence.
	async function dragTo(column, component, over = true) {
		await page.mouse.move(...await center('[data-column="' + column + '"]'));
		await page.mouse.down();
		const [x, y] = await center('pierce/[data-component="' + component + '"]');
		await page.mouse.move(x - 5, y);
		await page.mouse.move(x, y);
		if (over) {
			await page.waitForSelector('pierce/[data-component="' + component + '"][data-drop="true"]');
		} else {
			assert.equal(await page.$('pierce/[data-drop="true"]'), null);
		}
		await page.mouse.up();
	}

	const before = await text();
	await dragTo('NAME', 'List', false);
	await dragTo('NAME', 'Box', false);
	assert.equal(await page.$eval('[data-column="HIDDEN"]', node => node.draggable), false);
	assert.equal(await text(), before);

	await dragTo('NAME', 'Name');
	await has('<BindItem id="item0" compid="Box.form.Name" propid="value" datasetid="dsUser" columnid="NAME"/>');
	await page.waitForSelector('[data-row="item0"]');
	assert.equal(await page.$('pierce/[data-drop="true"]'), null);

	// A second column replaces the binding instead of adding a competing one.
	const bound = await text();
	await dragTo('LABEL', 'Name');
	await has('compid="Box.form.Name" propid="value" datasetid="gdsCode" columnid="LABEL"');
	await page.waitForSelector('.toast');
	assert.equal((await text()).match(/<BindItem/g).length, 1);
	await page.keyboard.down('Control');
	await page.keyboard.press('z');
	await page.keyboard.up('Control');
	await page.waitForFunction(value => window.getMockState().docText === value, {}, bound);

	await dragTo('NAME', 'Title');
	await has('compid="Title" propid="text" datasetid="dsUser" columnid="NAME"');
}
