import assert from 'node:assert/strict';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.waitForFunction(() => document.querySelector('[data-testid="sdk-status"]').textContent.includes('24.0'));
	await page.evaluate(() => {
		window.loadForm('<FDL><Form id="Main" width="700" height="500"><Layouts><Layout>' +
			'<Tab id="Tabs" tabindex="1" left="10" top="10" width="300" height="200" onchanged="Tabs_onchanged"><Tabpages>' +
			'<Tabpage id="First" text="하나"><Layouts><Layout><Edit id="Name" left="10" top="20" width="100" height="24"/></Layout></Layouts></Tabpage>' +
			'<Tabpage id="Second" text="둘"/>\n</Tabpages></Tab>' +
			'<ListBox id="Kinds" left="330" top="10" width="100" height="80" innerdataset="dsKind" codecolumn="CODE" datacolumn="NAME"/>' +
			'<Panel id="Box" left="330" top="100" width="100" height="50"><Contents><PanelItem id="Item0" componentid="Kinds"/></Contents></Panel>' +
			'</Layout></Layouts><Objects><Dataset id="dsKind"><ColumnInfo><Column id="CODE"/><Column id="NAME"/></ColumnInfo><Rows>' +
			'<Row><Col id="CODE">1</Col><Col id="NAME">사과</Col></Row><Row><Col id="CODE">2</Col><Col id="NAME">배</Col></Row></Rows></Dataset></Objects>' +
			'<Bind><BindItem id="item0" compid="Tabs.First.form.Name" propid="value" datasetid="dsKind" columnid="CODE"/></Bind>' +
			'<Script type="xscript5.1"><![CDATA[this.fnA = function() { this.Tabs.First.form.Name.set_value(""); };]]></Script></Form></FDL>');
		window.send({ type: 'projectInfo', project: { projectName: 'sample', xprjPath: '', screenIds: [], servicePrefixes: [], toolsFound: true,
			sdkFound: true, globalDatasets: [], components: ['Button', 'Edit', 'Tab'] } });
		document.querySelector('.fnx-tab').click();
	});
	const text = () => page.evaluate(() => window.getMockState().docText);
	const has = part => page.waitForFunction(value => window.getMockState().docText.includes(value), {}, part);
	const component = id => 'pierce/[data-component="' + id + '"]';
	const tab = key => 'pierce/[data-page="' + key + '"]';
	await page.waitForSelector(component('Tabs'));

	assert.deepEqual(await page.$$eval(component('Kinds') + ' i', nodes => nodes.map(node => node.textContent)), ['사과', '배']);
	assert.equal(await page.$(component('Name')), null);

	// The palette only offers registered types, and a new component lands in the open page.
	await page.click('.fnx-design-bar button');
	assert.deepEqual(await page.$$eval('.fnx-palette button', nodes => nodes.map(node => node.textContent)), ['Button', 'Edit', 'Tab']);
	await page.click('.fnx-palette button');
	const box = await (await page.$('pierce/.page')).boundingBox();
	await page.mouse.click(box.x + 40, box.y + 50);
	await has('<Tabpage id="Second" text="둘"><Layouts><Layout><Button id="Button00" taborder="0" text="Button00" left="40" top="50"');
	await page.click(component('Button00'), { count: 2 });
	await has('this.Tabs_Second_Button00_onclick = function');
	await page.evaluate(() => document.querySelector('.fnx-tab').click());

	await page.click(tab('Main/Tabs/First'));
	await page.waitForSelector(component('Name'));
	assert.equal(await page.$(component('Button00')), null);
	assert.match(await page.$eval('.fnx-property-type', node => node.textContent), /Tabpage · First/);
	const id = '.fnx-properties label:first-of-type input';
	await page.click(id, { count: 3 });
	await page.keyboard.type('Second');
	await page.keyboard.press('Enter');
	assert.equal(await page.$eval(id, node => node.validity.customError), true);
	await page.click(id, { count: 3 });
	await page.keyboard.type('Main1');
	await page.keyboard.press('Enter');
	await has('<Tabpage id="Main1"');
	assert.match(await text(), /compid="Tabs\.Main1\.form\.Name"/);
	assert.match(await text(), /this\.Tabs\.Main1\.form\.Name\.set_value/);

	// A page with a bound component and a component used by a Panel stay.
	const before = await text();
	await page.click(tab('Main/Tabs/Main1'));
	await page.keyboard.press('Delete');
	await page.waitForSelector('.fnx-banner-err');
	await page.click(component('Kinds'));
	await page.keyboard.press('Delete');
	await page.waitForFunction(() => document.querySelector('.fnx-banner-err')?.textContent.includes('Box'));
	assert.equal(await text(), before);

	await page.click(component('Tabs'), { offset: { x: 250, y: 100 } });
	await page.$$eval('.fnx-properties button', nodes => nodes.find(node => node.textContent === '+ Tabpage').click());
	await has('<Tabpage id="Tabpage1" text="Tabpage1"><Layouts><Layout/></Layouts></Tabpage>');
	await page.waitForSelector(tab('Main/Tabs/Tabpage1') + '[aria-selected=true]');
	await page.keyboard.press('Delete');
	await page.waitForFunction(value => window.getMockState().docText === value, {}, before);

	// Removing an earlier page keeps the same page open.
	await page.evaluate(() => {
		const text = window.getMockState().docText;
		window.loadForm(text.slice(0, text.indexOf('<Bind>')) + text.slice(text.indexOf('</Bind>') + 7));
	});
	await page.waitForFunction(() => !window.getMockState().docText.includes('<Bind>'));
	await page.click(tab('Main/Tabs/Main1'));
	await page.keyboard.press('Delete');
	await has('<Tab id="Tabs" tabindex="0"');
	assert.doesNotMatch(await text(), /Main1"/);
	await page.evaluate(value => window.loadForm(value), before);
	await page.waitForSelector(tab('Main/Tabs/Main1'));

	// Tab buttons work from the keyboard, ignore a pending tool, and never open the Tab's own event.
	await page.focus(tab('Main/Tabs/Second'));
	await page.keyboard.press('Enter');
	await page.waitForSelector(tab('Main/Tabs/Second') + '[aria-selected=true]');
	await page.click('.fnx-design-bar button');
	await page.click('.fnx-palette button');
	await page.click(tab('Main/Tabs/Main1'), { count: 2 });
	await page.waitForSelector(tab('Main/Tabs/Main1') + '[aria-selected=true]');
	assert.equal(await page.$eval('.fnx-tabs .active', node => node.textContent), 'Design');
	assert.equal(await text(), before);

	// A renamed page stays open after the selection moves away.
	const renamePage = async (from, to) => {
		await page.click(tab('Main/Tabs/' + from));
		await page.click(id, { count: 3 });
		await page.keyboard.type(to);
		await page.keyboard.press('Enter');
		await page.waitForSelector(tab('Main/Tabs/' + to));
	};
	await renamePage('Main1', 'Main2');
	await page.click('.fnx-design-scroll', { offset: { x: 5, y: 5 } });
	await page.waitForSelector(tab('Main/Tabs/Main2') + '[aria-selected=true]');
	await renamePage('Main2', 'Main1');
	assert.equal(await text(), before);

	// Properties of any type come from the SDK, and clearing one removes the attribute.
	await page.evaluate(() => window.send({ type: 'metainfo', source: 'parsed', meta: {
		sdkVersion: '24', language: 'KOR', byShortName: { ListBox: 'nexacro.ListBox' }, enums: {}, units: {},
		objects: { 'nexacro.ListBox': { id: 'nexacro.ListBox', shortName: 'ListBox', methods: [], events: [], statuses: [], controls: [], properties: [
			{ name: 'multiselect', group: 'Action', edittype: 'Boolean', defaultvalue: 'false', description: '여러 항목 선택' },
			{ name: 'itemheight', group: 'Misc.', edittype: 'Number', defaultvalue: '', description: '항목 높이' },
		] } },
	} }));
	await page.click(component('Kinds'));
	await page.type('[aria-label="속성 검색"]', '여러');
	await page.select('[aria-label="multiselect"]', 'true');
	await has('datacolumn="NAME" multiselect="true"/>');
	assert.equal(await page.$('[aria-label="itemheight"]'), null);
	await page.select('[aria-label="multiselect"]', '');
	await page.waitForFunction(value => window.getMockState().docText === value, {}, before);
}
