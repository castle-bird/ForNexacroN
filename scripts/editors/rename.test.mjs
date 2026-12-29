import assert from 'node:assert/strict';

const script = 'include "lib::common.xjs";\n' +
	'this.Box_Go_onclick = function(obj:nexacro.Button, e:nexacro.ClickEventInfo) {\n' +
	'\tvar Go = 1; // Go\n' +
	'\tthis.Box.form.Go.set_text("Go" + Go);\n' +
	'\tthis.Go.set_text(this.components["Box"].form.Go.text);\n' +
	'\tthis.Box.form["Go"].addEventHandler("onclick", this.Box_Go_onclick, this);\n};';
const form = '<FDL><Form id="Main" width="600" height="300" onload="Box_Go_onclick"><Layouts><Layout>\n' +
	'<Div id="Box" left="0" top="0" width="300" height="100"><Layouts>' +
	'<Layout><Button id="Go" left="10" top="10" width="80" height="24" onclick="Box_Go_onclick" ondrag="shared"/>' +
	'<Static id="After" left="Go:5" top="10" width="80" height="24" onclick="Box_Go_onclick"/></Layout>' +
	'<Layout name="small"><Button id="Go" left="0"/></Layout></Layouts></Div>\n' +
	'<Button id="Go" left="0" top="150" width="80" height="24" onclick="Go_onclick"/>\n' +
	'<Static id="Next" left="Go:5" top="150" width="80" height="24"/>\n' +
	'</Layout></Layouts><Script type="xscript5.1"><![CDATA[' + script + ']]></Script>' +
	'<Bind><BindItem id="item0" compid="Box.form.Go" propid="text"/><BindItem id="item1" compid="Go" propid="text"/></Bind></Form></FDL>';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.evaluate(text => {
		window.loadForm(text);
		document.querySelector('.fnx-tab').click();
	}, form);
	const text = () => page.evaluate(() => window.getMockState().docText);
	const has = part => page.waitForFunction(value => window.getMockState().docText.includes(value), {}, part);
	const rename = async value => {
		await page.$eval('.fnx-properties input', field => {
			field.focus();
			field.select();
		});
		await page.keyboard.type(value);
		await page.keyboard.press('Enter');
	};

	await page.click('[data-outline="Main/Box/Go"]');
	await rename('After');
	assert.equal(await page.$eval('.fnx-properties input', field => field.checkValidity()), false);
	assert.equal(await text(), form);

	// Only the Go inside Box changes; the Form member with the same ID stays.
	await rename('Run');
	await has('id="Run"');
	assert.equal(await text(), form
		.replaceAll('Box_Go_onclick', 'Box_Run_onclick')
		.replace('<Button id="Go" left="10"', '<Button id="Run" left="10"').replace('<Button id="Go" left="0"/>', '<Button id="Run" left="0"/>')
		.replace('id="After" left="Go:5"', 'id="After" left="Run:5"')
		.replaceAll('Box.form.Go', 'Box.form.Run').replace('["Box"].form.Go', '["Box"].form.Run').replace('form["Go"]', 'form["Run"]'));
	await page.waitForSelector('[data-outline="Main/Box/Run"][aria-current=true]');

	// Renaming the parent updates paths below it.
	await page.click('[data-outline="Main/Box"]');
	await rename('Area');
	await has('compid="Area.form.Run"');
	assert.match(await text(), /this\.Area\.form\.Run\.set_text/);
	assert.match(await text(), /this\.components\["Area"\]\.form\.Run/);

	await page.evaluate(() => document.activeElement.blur());
	for (let i = 0; i < 2; i++) {
		await page.keyboard.down('Control');
		await page.keyboard.press('z');
		await page.keyboard.up('Control');
	}
	await page.waitForFunction(value => window.getMockState().docText === value, {}, form);
}
