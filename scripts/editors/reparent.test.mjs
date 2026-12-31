import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';
import { docText, openDesign, openMenu, pickMenu, press } from './ui.mjs';

const form = `<FDL><Form id="Main" width="600" height="470"><Layouts><Layout>
  <Button id="Move" left="30" top="30" width="80" height="30"/>
  <Button id="Keep" left="30" top="118" width="90" height="32"/>
  <Button id="Following" left="Keep:10" top="118" width="80" height="32"/>
  <Div id="Div00" left="210" top="70" width="150" height="90"/>
  <Div id="External" url="Base::Other.xfdl" left="400" top="70" width="110" height="75"/>
  <Div id="Small" left="30" top="230" width="110" height="50"><Layouts><Layout>
    <Button id="Clipped" left="75" top="18" width="110" height="32"/>
  </Layout></Layouts></Div>
  <Tab id="Tab00" left="230" top="210" width="280" height="140"><Tabpages>
    <Tabpage id="Tabpage1"><Layouts><Layout>
      <Button id="Anchor" left="100" top="25" width="75" height="32"/>
      <Button id="Button02" left="Anchor:10" top="55" right="5" height="35"/>
    </Layout></Layouts></Tabpage>
    <Tabpage id="Tabpage2"/>
  </Tabpages></Tab>
</Layout></Layouts><Bind><BindItem id="b" compid="Move"/></Bind></Form></FDL>`;

const cdata = '<![CDATA[line 1\n  line <2>\nline 3]]>';
const groupForm = `<FDL><Form id="Main" width="600" height="470"><Layouts><Layout>
  <!-- remain in Form -->
  <Button id="Anchor" left="55" top="25" width="90" height="30"/>
  <Button id="Button00" left="Anchor:12" top="25" width="80" height="30"/>
  <Div id="Nested" left="30" top="135" width="140" height="80">
    <!-- preserve this comment and CDATA on move -->
    <Script>${cdata}</Script>
    <Layouts><Layout><Edit id="Inner" left="5" top="5" width="80" height="25"/></Layout></Layouts>
  </Div>
  <Div id="Box" left="250" top="70" width="280" height="210"><Layouts><Layout>
    <Button id="Anchor" taborder="8" left="5" top="5" width="65" height="22"/>
    <Div id="Nested" taborder="9" left="180" top="130" width="90" height="65"/>
  </Layout></Layouts></Div>
  <PopupDiv id="To" left="20" top="250" width="280" height="210"><Layouts><Layout>
    <Button id="Anchor" taborder="8" left="5" top="5" width="65" height="22"/>
    <Div id="Nested" taborder="9" left="180" top="130" width="90" height="65"/>
  </Layout></Layouts></PopupDiv>
  <Div id="NoLayout" left="400" top="335" width="120" height="90"><!-- keep this --><Layouts/></Div>
</Layout></Layouts><Bind><BindItem id="a" compid="Anchor"/><BindItem id="b" compid="Nested.form.Inner"/></Bind></Form></FDL>`;

const item = key => `pierce/[data-component][data-path="Main/${key}"]`;
const row = key => `[data-outline="${key ? 'Main/' + key : 'Main'}"]`;
const current = key => row(key) + '[aria-current=true]';
const selected = async (page, key) => {
	await page.waitForSelector(current(key));
	await page.waitForFunction(path => {
		let element = new DOMParser().parseFromString(window.getMockState().docText, 'application/xml').querySelector('Form');
		for (const id of path.split('/')) {
			element = [...(element?.querySelectorAll(':scope > Layouts > Layout > *, :scope > Tabpages > Tabpage') ?? [])].find(child => child.id === id);
		}
		return Boolean(element);
	}, {}, key);
};
const target = key => `pierce/[data-drop-container="${key ? 'Main/' + key : 'Main'}"]`;

async function drag(page, from, to, preview) {
	await page.mouse.move(...from);
	await page.mouse.down();
	await page.mouse.move(...to, { steps: 10 });
	await page.waitForSelector(preview);
	await page.mouse.up();
}

async function point(page, selector, x = .5, y = .5) {
	const { x: left, y: top, width, height } = await (await page.waitForSelector(selector)).boundingBox();
	return [left + width * x, top + height * y];
}

const read = (page, key) => page.evaluate(path => {
	let element = new DOMParser().parseFromString(window.getMockState().docText, 'application/xml').querySelector('Form');
	for (const id of path.split('/')) {
		element = [...(element?.querySelectorAll(':scope > Layouts > Layout > *, :scope > Tabpages > Tabpage') ?? [])].find(child => child.id === id);
	}
	return element ? Object.fromEntries([...element.attributes].map(({ name, value }) => [name, value])) : null;
}, key);

const undo = async (page, xml) => {
	await press(page, 'z', 'Control');
	await page.waitForFunction(expected => window.getMockState().docText === expected, {}, xml);
};

export default async function (page) {
	page.setDefaultTimeout(4500);
	await openDesign(page, form);
	const inDiv = () => dragTo(page, item('Move'), item('Div00'), target('Div00'));
	await inDiv();
	await selected(page, 'Div00/Move');
	assert.deepEqual(await read(page, 'Div00/Move'), { id: 'Move', left: '35', top: '30', width: '80', height: '30', taborder: '0' });
	assert.match(await docText(page), /compid="Div00\.form\.Move"/);
	await undo(page, form);
	await inDiv();
	await selected(page, 'Div00/Move');
	await drag(page, await point(page, item('Div00/Move'), .2, .3), await point(page, 'pierce/#nexacontainer', .27, .44), target(''));
	await selected(page, 'Move');
	assert.match(await docText(page), /compid="Move"/);

	const tab = 'Tab00/Tabpage1';
	const beforeTab = await docText(page);
	await drag(page, await point(page, item('Move'), .2, .5), await point(page, `pierce/.page[data-path="Main/${tab}"]`), target(tab));
	await selected(page, tab + '/Move');
	assert.equal((await read(page, tab + '/Move')).top, '40');
	assert.match(await docText(page), /compid="Tab00\.Tabpage1\.form\.Move"/);
	await undo(page, beforeTab);

	// The child is clipped by its Div; its full frame and drag ghost belong to the overlay.
	const clipped = await point(page, item('Small/Clipped'), .7, .5);
	assert.equal(await page.evaluate(([x, y]) => {
		const root = document.querySelector('.fnx-form-host').shadowRoot.firstChild.shadowRoot;
		return root.elementFromPoint(x, y).closest('[data-component]')?.dataset.component;
	}, clipped), undefined);
	const frame = 'pierce/[data-frame="Main/Small/Clipped"]';
	await page.click(row('Small/Clipped'));
	assert.equal((await (await page.waitForSelector(frame)).boundingBox()).width, 110);
	assert.deepEqual(await point(page, item('Small/Clipped'), .7, .5), clipped);
	assert.equal(await page.$eval(item('Small'), node => node.scrollLeft), 0);
	const chip = await point(page, frame + ' .chip');
	const outside = await point(page, 'pierce/#nexacontainer', .32, .69);
	await page.mouse.move(...chip);
	await page.mouse.down();
	await page.mouse.move(...outside, { steps: 10 });
	await page.waitForSelector(frame + '[data-moving=true]');
	await page.waitForSelector(target(''));
	await page.mouse.up();
	await selected(page, 'Clipped');

	// Outline supports the middle-zone inside drop and an after-position across layouts.
	await dragTo(page, row('Move'), row('Div00'), row('Div00') + '.drop-inside');
	await selected(page, 'Div00/Move');
	assert.equal((await read(page, 'Div00/Move')).left, '12');
	await drag(page, await point(page, row('Div00/Move')), await point(page, row('Keep'), .5, .9), '.tree-drop-line');
	await selected(page, 'Move');
	assert.match(await docText(page), /id="Keep"[^>]*\/>\s*<Button id="Move"/);
	await dragTo(page, row('Move'), row('Div00'), row('Div00') + '.drop-inside');
	await selected(page, 'Div00/Move');
	await dragTo(page, row('Div00/Move'), row(''), row('') + '.drop-inside');
	await selected(page, 'Move');

	// Pasting across parents flattens the foreign relative anchor and starts at 12,12.
	await page.click(row(tab + '/Button02'));
	await press(page, 'c', 'Control');
	await page.click(row('Div00'));
	await press(page, 'v', 'Control');
	await selected(page, 'Div00/Button00');
	assert.deepEqual(await read(page, 'Div00/Button00'), { id: 'Button00', left: '12', top: '12', width: '90', height: '35', taborder: '0' });
	await page.click(row('Div00'));
	await press(page, 'v', 'Control');
	await selected(page, 'Div00/Button01');
	assert.equal((await read(page, 'Div00/Button01')).left, '24');

	// The rejected move leaves both the relative-coordinate user and its anchor in Form.
	const beforeBlocked = await docText(page);
	await dragTo(page, row('Keep'), row('Div00'), row('Div00') + '.drop-inside');
	await page.waitForSelector('.toast-error');
	assert.equal(await docText(page), beforeBlocked);

	// dnd-kit briefly suppresses clicks after release.
	await setTimeout(60);
	// Duplicate stays next to its source in the same Layout and keeps the previous clipboard.
	await page.click(row('Keep'));
	await press(page, 'd', 'Control');
	await selected(page, 'Button00');
	assert.equal((await read(page, 'Button00')).left, '42');
	assert.equal((await read(page, 'Button00')).top, '130');
	await page.click(item('Keep'));
	await press(page, 'v', 'Control');
	await selected(page, 'Button01');
	assert.equal((await read(page, 'Button01')).width, '90');
	assert.equal((await read(page, 'Button01')).height, '35');
	await openMenu(page, row(''));
	await pickMenu(page, '붙여넣기');
	await selected(page, 'Button02');
	assert.equal((await read(page, 'Button02')).left, '24');
	await page.click(row(''));
	await press(page, 'v', 'Control');
	await selected(page, 'Button03');
	assert.equal((await read(page, 'Button03')).left, '36');
	await page.click(row('External'));
	const beforeExternal = await docText(page);
	await press(page, 'v', 'Control');
	await page.waitForFunction(() => document.querySelector('.toast-error')?.textContent.includes('외부 화면'));
	assert.equal(await docText(page), beforeExternal);

	// Pasting through a Tab row uses its active page, including a self-closing page.
	await page.click('pierce/[data-page="Main/Tab00/Tabpage2"]');
	await page.click(row('Tab00'));
	await press(page, 'v', 'Control');
	await selected(page, 'Tab00/Tabpage2/Button00');
	assert.equal((await read(page, 'Tab00/Tabpage2/Button00')).top, '12');

	await page.click(row('Button03'));
	await press(page, 'x', 'Control');
	await page.waitForSelector(row('Button03'), { hidden: true });
	await page.mouse.click(...await point(page, 'pierce/#nexacontainer', .72, .39));
	await press(page, 'v', 'Control');
	await selected(page, 'Button03');
	assert.equal((await read(page, 'Button03')).left, '48');

	await checkGroup(page);
}

async function dragTo(page, from, to, preview) {
	await drag(page, await point(page, from), await point(page, to), preview);
}

async function checkGroup(page) {
	await openDesign(page, groupForm);
	// PopupDiv is visible and accepts a drop without first selecting it in Outline.
	await page.waitForSelector(item('To'));
	await dragTo(page, item('Nested'), item('To'), target('To'));
	await selected(page, 'To/Div00');
	await undo(page, groupForm);
	await page.click(row('Button00'));
	await page.keyboard.down('Control');
	await page.click(row('Anchor'));
	await page.keyboard.up('Control');
	await dragTo(page, item('Anchor'), item('Box'), target('Box'));
	await selected(page, 'Box/Button01');
	assert.equal((await read(page, 'Box/Button00')).left, 'Button01:12');
	assert.equal((await read(page, 'Box/Button01')).taborder, '10');
	assert.equal((await read(page, 'Box/Button00')).taborder, '11');
	assert.match(await docText(page), /<!-- remain in Form -->/);
	assert.match(await docText(page), /compid="Box\.form\.Button01"/);
	await undo(page, groupForm);

	await dragTo(page, row('Nested'), row('To'), row('To') + '.drop-inside');
	await selected(page, 'To/Div00');
	await page.waitForSelector(item('To'));
	const moved = await docText(page);
	assert.match(moved, /compid="To\.form\.Div00\.form\.Inner"/);
	assert.ok(moved.includes('<!-- preserve this comment and CDATA on move -->\n    <Script>' + cdata + '</Script>'));
	assert.equal(await read(page, 'Nested'), null);
	await undo(page, groupForm);

	await dragTo(page, row('Button00'), row('NoLayout'), row('NoLayout') + '.drop-inside');
	await selected(page, 'NoLayout/Button00');
	assert.equal((await read(page, 'NoLayout/Button00')).left, '12');
	assert.match(await docText(page), /<Div id="NoLayout"[^>]+><!-- keep this --><Layouts>/);
}
