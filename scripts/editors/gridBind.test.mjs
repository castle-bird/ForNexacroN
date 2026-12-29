import assert from 'node:assert/strict';
import { docText, openDesign, openTab, press, waitDoc, waitSelected } from './ui.mjs';

const form = '<FDL><Form id="Main" width="700" height="400"><Layouts><Layout>\n' +
	'  <Grid id="Empty" left="0" top="0" width="200" height="100"/>\n' +
	'  <Div id="Box" left="0" top="120" width="300" height="200"><Layouts><Layout>\n' +
	'    <Grid id="Used" left="10" top="10" width="250" height="150" binddataset="dsOld" formatid="wide">\n' +
	'      <Formats>\n' +
	'        <Format id="default"><Columns><Column size="10"/></Columns><Rows><Row size="10"/></Rows><Band id="body"><Cell text="bind:X"/></Band></Format>\n' +
	'        <Format id="wide">\n' +
	'          <Columns>\n            <Column size="50"/>\n            <Column size="60"/>\n            <Column size="70"/>\n          </Columns>\n' +
	'          <Rows>\n            <Row band="head" size="30"/>\n            <Row size="24"/>\n            <Row size="25"/>\n          </Rows>\n' +
	'          <!-- keep -->\n' +
	'          <Band id="head">\n            <Cell colspan="3" text="Title"/>\n          </Band>\n' +
	'          <Band id="body">\n            <Cell col="1" rowspan="2" text="bind:AGE" displaytype="number"/>\n            <Cell text="bind:X"/>\n          </Band>\n' +
	'        </Format>\n      </Formats>\n    </Grid>\n' +
	'  </Layout></Layouts></Div>\n</Layout></Layouts>\n' +
	'<Objects><Dataset id="dsUser"><ColumnInfo><Column id="NAME" type="STRING" size="10"/><Column id="AGE" type="INT" size="10"/></ColumnInfo></Dataset>' +
	'<Dataset id="dsNone"><ColumnInfo/></Dataset></Objects>\n</Form></FDL>';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await openDesign(page, form);
	await page.evaluate(() => window.send({ type: 'projectInfo', project: {
		projectName: 's', xprjPath: '', screenIds: [], servicePrefixes: [], toolsFound: true, sdkFound: true,
		globalDatasets: [{ id: 'gdsCode', columns: ['CODE'] }, { id: 'dsUser', columns: ['HIDDEN'] }],
	} }));
	await openTab(page, 'Objects');
	const center = async selector => {
		const box = await (await page.waitForSelector(selector)).boundingBox();
		return [box.x + box.width / 2, box.y + box.height / 2];
	};
	async function drag(dataset, component, over = true) {
		await page.mouse.move(...await center(`[data-dataset="${dataset}"]`));
		await page.mouse.down();
		const [x, y] = await center(`pierce/[data-component="${component}"]`);
		await page.mouse.move(x - 5, y);
		await page.mouse.move(x, y);
		await page.waitForFunction(() => document.querySelector('.drag-ghost') === null);
		assert.equal(Boolean(await page.$(`pierce/[data-component="${component}"][data-drop="true"]`)), over);
		await page.mouse.up();
	}
	const dialog = '.grid-bind[open]';
	const mode = () => page.$eval(dialog + ' select', select => select.value);
	const confirm = () => page.click(dialog + ' .btn-primary');
	const undo = async expected => {
		await press(page, 'z', 'Control');
		await page.waitForFunction(value => window.getMockState().docText === value, {}, expected);
	};

	// Only a Grid takes a whole Dataset. Cancelling changes nothing.
	await drag('dsUser', 'Box', false);
	await drag('dsUser', 'Empty');
	await page.waitForSelector(dialog);
	await waitSelected(page, 'Empty');
	assert.equal(await mode(), 'new');
	await page.keyboard.press('Escape');
	await page.waitForSelector(dialog, { hidden: true });
	assert.equal(await docText(page), form);

	// A Grid without a format gets one with a column for each Dataset column, in one Undo step.
	await drag('dsUser', 'Empty');
	await page.waitForSelector(dialog);
	await page.click(dialog + ' .grid-bind-parts label:last-child');
	await confirm();
	await waitDoc(page, [
		'  <Grid id="Empty" left="0" top="0" width="200" height="100" binddataset="dsUser">', '    <Formats>', '      <Format id="default">',
		'        <Columns>', '          <Column size="80"/>', '          <Column size="80"/>', '        </Columns>',
		'        <Rows>', '          <Row band="head" size="24"/>', '          <Row size="24"/>', '          <Row band="summ" size="24"/>', '        </Rows>',
		'        <Band id="head">', '          <Cell text="NAME"/>', '          <Cell col="1" text="AGE"/>', '        </Band>',
		'        <Band id="body">', '          <Cell text="bind:NAME"/>', '          <Cell col="1" text="bind:AGE"/>', '        </Band>',
		'        <Band id="summary">', '          <Cell/>', '          <Cell col="1"/>', '        </Band>',
		'      </Format>', '    </Formats>', '  </Grid>',
	].join('\n'));
	await page.waitForSelector('[data-testid="inspector"] [data-row="binddataset"]');
	await undo(form);

	// A Grid with content is only connected unless the user chooses more.
	await drag('dsUser', 'Used');
	await page.waitForSelector(dialog);
	assert.equal(await mode(), 'bind');
	await confirm();
	await page.waitForFunction(value => window.getMockState().docText === value, {}, form.replace('dsOld', 'dsUser'));
	await undo(form);

	// The shown format is rewritten. Its sizes, comments and the look of cells for the same column stay.
	await drag('dsUser', 'Used');
	await page.select(dialog + ' select', 'all');
	await confirm();
	const all = form.replace('dsOld', 'dsUser').replace('            <Column size="70"/>\n', '').replace('            <Row size="25"/>\n', '')
		.replace('<Cell colspan="3" text="Title"/>', '<Cell text="NAME"/>\n            <Cell col="1" text="AGE"/>')
		.replace('<Cell col="1" rowspan="2" text="bind:AGE" displaytype="number"/>\n            <Cell text="bind:X"/>',
			'<Cell text="bind:NAME"/>\n            <Cell col="1" text="bind:AGE" displaytype="number"/>');
	await waitDoc(page, 'text="bind:NAME"');
	assert.equal(await docText(page), all);
	await undo(form);

	// Bands share the columns, so the ones the other band still uses stay.
	await page.click('[data-group="global-datasets"]');
	assert.deepEqual(await page.$$eval('[data-dataset]', rows => rows.map(row => [row.dataset.dataset, row.draggable])),
		[['dsUser', true], ['dsNone', true], ['gdsCode', true], ['dsUser', false]]);
	await drag('gdsCode', 'Used');
	await page.select(dialog + ' select', 'body');
	await confirm();
	await waitDoc(page, '<Band id="body">\n            <Cell text="bind:CODE"/>\n          </Band>');
	await waitDoc(page, '<Column size="70"/>');
	await waitDoc(page, '<Cell colspan="3" text="Title"/>');
	await undo(form);

	// Without columns there is nothing to write, and the window closes with its Dataset.
	await drag('dsNone', 'Empty');
	await page.waitForSelector(dialog + ' select:disabled');
	assert.equal(await mode(), 'bind');
	await page.evaluate(text => window.loadForm(text), form.replace('dsNone', 'dsOther'));
	await page.waitForSelector(dialog, { hidden: true });
}
