import assert from 'node:assert/strict';
import { field, openTab } from './ui.mjs';

const form = '<FDL><Form id="Main" width="700" height="300"><Layouts><Layout>\n' +
	'<Div id="Box" left="0" top="0" width="200" height="100"><Layouts><Layout>' +
	'<Edit id="Name" left="10" top="10" width="100" height="24"/></Layout></Layouts></Div>\n' +
	'<Grid id="List" left="220" top="0" width="200" height="100" binddataset="dsUser"><Formats><Format id="default">' +
	'<Columns><Column size="80"/></Columns><Rows><Row size="24"/></Rows><Band id="body"><Cell text="bind:NAME" combodataset="dsUser" combocodecol="NAME"/></Band></Format></Formats></Grid>\n' +
	'<Static id="Note" left="0" top="150" width="100" height="24" text="A&#10;B"/>\n' +
	'</Layout></Layouts>\n' +
	'<Script type="xscript5.1"><![CDATA[this.fn = function() { this.dsUser.getColumn(0, "NAME"); this.gfn("dsUser=dsUser"); /* <Col id="NAME"> */ };]]></Script>\n' +
	'<Objects>\n  <Dataset id="dsUser">\n    <ColumnInfo>\n      <Column id="NAME" type="STRING" size="256"/>\n      <Column id="AGE" type="INT" size="10"/>\n    </ColumnInfo>\n' +
	'    <Rows>\n      <Row>\n        <Col id="NAME">Kim</Col>\n        <Col id="AGE">3</Col>\n      </Row>\n      <Row/>\n    </Rows>\n  </Dataset>\n</Objects>\n' +
	'<Bind><BindItem id="item0" compid="Box.form.Name" propid="value" datasetid="dsUser" columnid="NAME"/></Bind>\n</Form></FDL>';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.evaluate(text => {
		window.loadForm(text);
	}, form);
	await openTab(page, 'Design');
	const text = () => page.evaluate(() => window.getMockState().docText);
	const has = part => page.waitForFunction(value => window.getMockState().docText.includes(value), {}, part);
	const label = name => '[aria-label="' + name + '"]';
	const click = name => page.evaluate(value =>
		[...document.querySelectorAll('button')].find(button => button.textContent === value).click(), name);
	const type = async (name, value) => {
		await page.$eval(label(name), node => {
			node.focus();
			node.select();
		});
		await page.keyboard.type(value);
		await page.keyboard.press('Enter');
	};

	// Focusing a multi-line value must not flatten it.
	await page.click('pierce/[data-component="Note"]');
	await page.$eval(field('text'), node => {
		node.focus();
		node.blur();
	});
	assert.equal(await text(), form);

	// Renames follow XML references and `this` members, but not strings or comments.
	await openTab(page, 'Objects');
	await page.click('[data-dataset="dsUser"]');
	assert.equal(await page.$eval('.fnx-dataset-node ul', node => node.textContent), 'NAMESTRINGAGEINT');
	assert.equal(await page.$('.fnx-dataset'), null);
	await page.click('[data-dataset="dsUser"]', { count: 2 });
	await type('NAME ID', 'FULL_NAME');
	await has('<Col id="FULL_NAME">Kim</Col>');
	await type('Dataset ID', 'dsMember');
	await has('<Dataset id="dsMember">');
	const swap = value => value.replaceAll('id="NAME"', 'id="FULL_NAME"').replace('/* <Col id="FULL_NAME"> */', '/* <Col id="NAME"> */')
		.replace('bind:NAME', 'bind:FULL_NAME').replace('<Dataset id="dsUser"', '<Dataset id="dsMember"').replace('binddataset="dsUser"', 'binddataset="dsMember"')
		.replace('combodataset="dsUser" combocodecol="NAME"', 'combodataset="dsMember" combocodecol="FULL_NAME"')
		.replace('datasetid="dsUser" columnid="FULL_NAME"', 'datasetid="dsMember" columnid="FULL_NAME"');
	assert.equal(await text(), swap(form).replace('this.dsUser.', 'this.dsMember.'));
	assert.match(await page.$eval('.fnx-dataset .fnx-banner', node => node.textContent), /dsUser/);

	// Referenced columns stay, unused columns take their stored cells with them.
	await page.click(label('FULL_NAME 컬럼 삭제'));
	await page.waitForFunction(() => document.querySelector('.fnx-dataset .fnx-banner')?.textContent.includes('List'));
	await has('<Column id="FULL_NAME"');
	await type('1행 AGE', '1 < 2 & "3"');
	await has('<Row>\n        <Col id="AGE">1 &lt; 2 &amp; "3"</Col>\n      </Row>');
	await page.click(label('AGE 컬럼 삭제'));
	await page.waitForFunction(() => !window.getMockState().docText.includes('AGE'));
	await page.keyboard.press('Delete');
	await page.keyboard.down('Control');
	await page.keyboard.press('z');
	await page.keyboard.up('Control');
	await has('<Col id="AGE">3</Col>');
	await type('0행 AGE', ' ');
	await type('0행 FULL_NAME', '!');
	await page.focus(label('0행 FULL_NAME'));
	await page.keyboard.press('Escape');
	assert.ok(await page.$('.fnx-dataset[open]'), 'Esc in a field must not close the editor');
	await page.keyboard.press('Escape');
	await page.waitForSelector('.fnx-dataset', { hidden: true });

	// A new Dataset can be filled and removed.
	await click('+ Dataset');
	await page.waitForSelector('.fnx-dataset[open]');
	await click('+ 컬럼');
	await has('<Dataset id="Dataset00">\n    <ColumnInfo>\n      <Column id="Column0" type="STRING" size="256"/>');
	await click('+ 행');
	await has('    <Rows>\n      <Row/>\n    </Rows>\n  </Dataset>');
	await click('Dataset 삭제');
	await page.waitForFunction(() => !window.getMockState().docText.includes('Dataset00'));
	await page.waitForSelector('.fnx-dataset', { hidden: true });
}
