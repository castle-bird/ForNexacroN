import assert from 'node:assert/strict';
import { docText, field, openDesign, openMenu, pickMenu, pickType, press, setField, waitDoc, waitField, waitSelected } from './ui.mjs';

const item = id => `pierce/[data-component="${id}"]`;
const row = key => `[data-outline="${key}"]`;
const form = (id, size, layouts, rest = '') => `<?xml version="1.0" encoding="utf-8"?>\n<FDL version="2.1">\n  <Form id="${id}" ${size}>\n    <Layouts>\n${layouts}\n    </Layouts>\n${rest}  </Form>\n</FDL>\n`;
const button = (id, left, top, rest = '', width = 120, height = 50) =>
	`<Button id="${id}" taborder="0" text="${id}" left="${left}" top="${top}" width="${width}" height="${height}"${rest}/>`;

const rectOf = (page, id) => page.$eval(item(id), node => ['left', 'top', 'width', 'height'].map(key => Number.parseFloat(node.style[key])));
const waitRect = (page, id, rect) => page.waitForFunction((name, expected) => {
	const node = document.querySelector('.fnx-form-host').shadowRoot.querySelector('div').shadowRoot.querySelector(`[data-component="${name}"]`);
	return node && ['left', 'top', 'width', 'height'].map(key => Number.parseFloat(node.style[key])).join() === expected;
}, {}, id, rect.join());
const waitText = (page, text) => page.waitForFunction(value => window.getMockState().docText === value, {}, text);
const toast = (page, text) => page.waitForFunction(value => document.querySelector('.toast-error')?.textContent.includes(value), {}, text);
const shown = page => page.$$eval('pierce/[data-component]', nodes => nodes.map(node => node.dataset.component));
const undo = async (page, text) => {
	await press(page, 'z', 'Control');
	await waitText(page, text);
};
/** Clicks the canvas at a point of the Form. */
async function clickForm(page, x, y) {
	const box = await (await page.$('pierce/#nexacontainer')).boundingBox();
	await page.mouse.click(box.x + x, box.y + y);
}

async function multiLayout(page) {
	const base = `      <Layout height="600" width="600">\n        ${button('btnOpen', 24, 70)}\n        ${button('Button01', 168, 70, ' right="" bottom=""')}\n        ${button('Button02', 312, 70)}\n`
		+ '        <Div id="Div00" left="24" top="300" width="200" height="100"><Layouts><Layout>' + button('Button01', 5, 5) + '</Layout></Layouts></Div>\n      </Layout>\n';
	const xml = form('Multi', 'width="600" height="600"', base
		+ '      <Layout name="Layout0" width="400" height="400">\n        <Button id="Button01" left="24" top="142" width="120" height="50" right="" bottom=""/>\n      </Layout>');
	await openDesign(page, xml);
	await waitRect(page, 'Button01', [168, 70, 120, 50]);
	assert.equal(await page.$('[data-testid="auxiliary-banner"]'), null);
	await page.select('[aria-label="Layout"][title]', 'Layout0');
	await waitRect(page, 'Button01', [24, 142, 120, 50]);
	assert.match(await page.$eval('[data-testid="auxiliary-banner"]', node => node.textContent), /보조 레이아웃\(Layout0\) 편집 중입니다/);
	assert.deepEqual(await page.$eval('pierce/#nexacontainer', node => [node.offsetWidth, node.offsetHeight]), [400, 400]);
	// The components without an override stay where the default Layout puts them.
	assert.deepEqual(await rectOf(page, 'btnOpen'), [24, 70, 120, 50]);

	// A property and a position only change the auxiliary Layout, and the edit keeps the Layout that is shown.
	await page.click(row('Multi/Button01'));
	await setField(page, 'text', 'Small');
	await waitDoc(page, '<Button id="Button01" left="24" top="142" width="120" height="50" right="" bottom="" text="Small"/>');
	await setField(page, 'left', '30');
	await waitRect(page, 'Button01', [30, 142, 120, 50]);
	assert.ok((await docText(page)).includes(base), 'the default Layout is untouched');
	await setField(page, 'text', '');
	await waitField(page, 'text', 'Button01');

	// The runtime ignores a position with missing coordinates, so the first override has them all. Two components move in one Undo step.
	const before = await docText(page);
	await page.click(row('Multi/btnOpen'));
	await page.keyboard.down('Control');
	await page.click(row('Multi/Button02'));
	await page.keyboard.up('Control');
	await waitSelected(page, '2개 선택');
	await page.focus(item('btnOpen'));
	await page.keyboard.press('ArrowDown');
	await waitDoc(page, '<Button id="Button02" left="312" top="71" width="120" height="50"/>');
	await waitDoc(page, '<Button id="btnOpen" left="24" top="71" width="120" height="50"/>');
	assert.ok((await docText(page)).includes(base));
	await undo(page, before);

	// Components cannot be added, deleted or reordered here, and the inside of a container is shared.
	await page.click(row('Multi/btnOpen'));
	await waitSelected(page, 'btnOpen');
	await page.keyboard.press('Delete');
	await toast(page, '보조 레이아웃에서는 컴포넌트를 추가·삭제하거나');
	await page.keyboard.press('Escape');
	await pickType(page, 'Button');
	await clickForm(page, 300, 300);
	await toast(page, '보조 레이아웃에서는 컴포넌트를 추가·삭제하거나');
	await page.keyboard.press('Escape');
	await page.click(row('Multi/Div00/Button01'));
	await setField(page, 'text', 'Inner');
	await toast(page, 'Form 바로 아래의 컴포넌트만');
	assert.equal(await docText(page), before);
	assert.equal(await page.$('pierce/[data-position-handle]'), null, 'linking would write to the default Layout');

	// The size of the Form is the size of the Layout that is shown.
	await page.click(row('Multi'));
	await setField(page, 'width', '420');
	await waitDoc(page, '<Layout name="Layout0" width="420" height="400">');
	assert.match(await docText(page), /<Form id="Multi" width="600"/);

	await page.click('[data-testid="auxiliary-banner"] button');
	await waitRect(page, 'Button01', [168, 70, 120, 50]);
	await page.waitForSelector('[data-testid="auxiliary-banner"]', { hidden: true });

	// Clicking outside the new-layout inputs closes them.
	await page.click('[aria-label="보조 레이아웃 추가"]');
	await page.waitForSelector('[aria-label="새 레이아웃 이름"]');
	await clickForm(page, 10, 10);
	await page.waitForSelector('[aria-label="새 레이아웃 이름"]', { hidden: true });

	// A new auxiliary Layout is shown at once. A name that is taken is refused, and what was typed stays.
	await page.click('[aria-label="보조 레이아웃 추가"]');
	await page.waitForSelector('[aria-label="새 레이아웃 이름"]');
	await page.keyboard.type('Layout0');
	await page.keyboard.press('Enter');
	await toast(page, '이미 같은 이름');
	await page.click('[aria-label="새 레이아웃 이름"]', { count: 3 });
	await page.keyboard.type('Phone');
	await page.click('[aria-label="레이아웃 추가 확인"]');
	await waitDoc(page, '<Layout name="Phone" width="480" height="800"/>');
	await page.waitForFunction(() => document.querySelector('[data-testid="auxiliary-banner"]')?.textContent.includes('(Phone)'));
	assert.deepEqual(await page.$eval('pierce/#nexacontainer', node => [node.offsetWidth, node.offsetHeight]), [480, 800]);
	// Both overrides are the first children of an empty tag.
	await page.click(row('Multi/btnOpen'));
	await page.keyboard.down('Control');
	await page.click(row('Multi/Button02'));
	await page.keyboard.up('Control');
	await waitSelected(page, '2개 선택');
	await page.click('[aria-label="왼쪽 맞춤"]');
	await waitDoc(page, '<Layout name="Phone" width="480" height="800">\n        <Button id="Button02" left="24" top="70" width="120" height="50"/>\n      </Layout>');
	assert.ok((await docText(page)).includes(base));
}

async function steps(page) {
	const xml = form('Steps', 'width="300" height="300"', `      <Layout height="300" width="300" stepcount="3">\n        ${button('First', 20, 70)}\n        ${button('Second', 20, 70, ' positionstep="1"')}\n`
		+ `        ${button('Third', 20, 70, ' positionstep="2"')}\n        ${button('Pinned', 20, 143, ' positionstep="-1"')}\n`
		+ '        <Div id="Box" left="20" top="200" width="200" height="80" positionstep="-1"><Layouts><Layout>\n          ' + button('Inner', 5, 5, '', 60, 30) + '\n        </Layout></Layouts></Div>\n      </Layout>');
	await openDesign(page, xml);
	const step = n => `[aria-label="Step ${n}"]`;
	const show = async (n, ids) => {
		await page.click(step(n));
		await page.waitForSelector(step(n) + '[aria-pressed="true"]');
		assert.deepEqual(await shown(page), ids);
	};
	await page.waitForSelector(step(0) + '[aria-pressed="true"]');
	assert.deepEqual(await shown(page), ['First', 'Pinned', 'Box', 'Inner']);
	await page.click(item('First'));
	await show(1, ['Second', 'Pinned', 'Box', 'Inner']);
	await waitSelected(page, 'Steps');
	await show(2, ['Third', 'Pinned', 'Box', 'Inner']);
	assert.ok(await page.$(row('Steps/First')), 'the Outline lists every step');
	// Picking a hidden component opens its step.
	await page.click(row('Steps/Second'));
	await page.waitForSelector(step(1) + '[aria-pressed="true"]');
	await page.waitForSelector(item('Second'));

	await pickType(page, 'Button');
	await clickForm(page, 180, 20);
	await waitDoc(page, 'width="100" height="32" positionstep="1"/>');
	await page.waitForSelector(item('Button00'));
	assert.deepEqual(await shown(page), ['Second', 'Pinned', 'Box', 'Inner', 'Button00']);
	// A copy, and a component taken out of a container, stay visible on this step.
	await page.click(row('Steps/First'));
	await page.waitForSelector(item('First'));
	await press(page, 'c', 'Control');
	await page.click(step(1));
	await page.waitForSelector(item('Second'));
	await press(page, 'v', 'Control');
	await page.waitForSelector(item('Button01'));
	await waitDoc(page, '<Button id="Button01"');
	assert.match(await docText(page), /<Button id="Button01"[^>]* positionstep="1"/);
	const inner = await (await page.$(item('Inner'))).boundingBox();
	await page.mouse.move(inner.x + 8, inner.y + 8);
	await page.mouse.down();
	await page.mouse.move(inner.x + 160, inner.y - 160, { steps: 6 });
	await page.mouse.up();
	await page.waitForSelector('pierce/[data-path="Steps/Inner"]');
	await page.waitForFunction(() => /<Button id="Inner"[^>]* positionstep="1"/.test(window.getMockState().docText));
}

async function fluid(page) {
	const buttons = [0, 1, 2].map(n => '        ' + button('Button0' + n, n * 120, 0, '', 100, 40)).join('\n');
	await openDesign(page, form('Fluid', 'width="700" height="400"', '      <Layout height="400" width="700">\n      <Div id="Div00" left="30" top="30" width="400" height="45"><Layouts>\n'
		+ `      <Layout type="horizontal" horizontalgap="10" flexmainaxisalign="end" flexcrossaxisalign="center">\n${buttons}\n      </Layout>\n      </Layouts></Div>\n      <Div id="Table" left="30" top="100" width="300" height="200"><Layouts>\n`
		+ '      <Layout type="table" tabletemplate="1* 1* / 100px 1*" horizontalgap="10">\n        <Edit id="Wide" left="0" top="0" width="100%" height="30" tablecellarea="0 / 0 1"/>\n'
		+ '        <Edit id="Cell" left="0" top="0" width="100%" height="100%" tablecellarea="1 / 1"/>\n      </Layout>\n      </Layouts></Div>\n      </Layout>'));
	await waitRect(page, 'Button00', [80, 2.5, 100, 40]);
	assert.deepEqual(await rectOf(page, 'Button01'), [190, 2.5, 100, 40]);
	assert.deepEqual(await rectOf(page, 'Button02'), [300, 2.5, 100, 40]);
	assert.deepEqual(await rectOf(page, 'Wide'), [0, 0, 300, 30]);
	assert.deepEqual(await rectOf(page, 'Cell'), [110, 100, 190, 100]);
	assert.equal(await page.$eval(item('Button00'), node => node.dataset.movable), 'false');

	// The Layout of a container is edited with the container, and the one of the Form with the Form.
	const before = await docText(page);
	await page.click(row('Fluid/Div00'));
	await setField(page, 'flexmainaxisalign', 'start');
	await waitRect(page, 'Button00', [0, 2.5, 100, 40]);
	await setField(page, 'type', 'default');
	await waitRect(page, 'Button01', [120, 0, 100, 40]);
	await press(page, 'z', 'Control');
	await waitRect(page, 'Button00', [0, 2.5, 100, 40]);
	await undo(page, before);
	await page.click(row('Fluid'));
	await setField(page, 'type', 'vertical');
	await waitDoc(page, '<Layout height="400" width="700" type="vertical">');
	await waitRect(page, 'Table', [0, 45, 300, 200]);
	await setField(page, 'type', '');
	await waitText(page, before);
	await setField(page, 'stepcount', '2');
	await page.waitForSelector('[aria-label="Step 1"]');
}

async function panel(page) {
	const xml = form('Host', 'width="700" height="400"', '      <Layout height="400" width="700">\n        <Panel id="Box" left="40" top="40" width="300" height="60" type="horizontal" horizontalgap="8">\n          <Contents>\n'
		+ '            <PanelItem id="pi0" componentid="BtnB"/>\n            <PanelItem id="pi1" componentid="BtnA"/>\n          </Contents>\n        </Panel>\n'
		+ `        ${button('BtnA', 400, 200, '', 80, 30)}\n        ${button('BtnB', 500, 200, '', 90, 30)}\n        ${button('BtnC', 400, 300, '', 70, 30)}\n        <Edit id="Beside" left="BtnA:7" top="300" width="60" height="30"/>\n        <Panel id="Later" left="40" top="200" width="200" height="60"><Contents><PanelItem id="pi0" componentid="BtnA"/></Contents></Panel>\n      </Layout>`,
	'    <Bind>\n      <BindItem id="item0" compid="BtnA" propid="text" datasetid="ds" columnid="NAME"/>\n    </Bind>\n');
	await openDesign(page, xml);
	// The Panel lists its components in its own order, and the first Panel keeps the one that two of them name.
	await waitRect(page, 'BtnB', [0, 0, 90, 30]);
	assert.deepEqual(await rectOf(page, 'BtnA'), [98, 0, 80, 30]);
	// The runtime measures a reference to a component in a Panel from the place inside that Panel.
	assert.deepEqual(await rectOf(page, 'Beside'), [185, 300, 60, 30]);
	assert.deepEqual(await page.$$eval('pierce/[data-component]', nodes => nodes.map(node => node.dataset.path)),
		['Host/Box', 'Host/Box/BtnB', 'Host/Box/BtnA', 'Host/BtnC', 'Host/Beside', 'Host/Later']);
	assert.equal(await page.$eval(item('Box') + ' > .panel-type', node => node.textContent), 'horizontal');
	assert.ok(await page.$(item('BtnA') + ' [data-mark=bind]'), 'the runtime path does not contain the Panel');

	const before = await docText(page);
	await openMenu(page, item('BtnC'));
	await pickMenu(page, 'Panel에 추가');
	await pickMenu(page, 'Box');
	await waitRect(page, 'BtnC', [186, 0, 70, 30]);
	await waitDoc(page, '<PanelItem id="PanelItem00" componentid="BtnC"/>');
	await waitSelected(page, 'BtnC');
	const added = await docText(page);

	// Inside a Panel the drawing order is the order of its list.
	await openMenu(page, item('BtnC'));
	await pickMenu(page, '순서');
	await pickMenu(page, '맨 뒤로');
	await waitRect(page, 'BtnC', [0, 0, 70, 30]);
	await undo(page, added);

	// A component inside a Panel is renamed where it is written, and the Panel follows.
	await page.click(row('Host/Box/BtnC'));
	await setField(page, 'id', 'BtnZ');
	await waitDoc(page, '<PanelItem id="PanelItem00" componentid="BtnZ"/>');
	await waitRect(page, 'BtnZ', [186, 0, 70, 30]);
	await waitSelected(page, 'BtnZ');
	await undo(page, added);
	await undo(page, before);

	await openMenu(page, item('BtnB'));
	await pickMenu(page, 'Panel에서 빼기');
	await waitRect(page, 'BtnB', [500, 200, 90, 30]);
	assert.equal(await docText(page), before.replace('            <PanelItem id="pi0" componentid="BtnB"/>\n', ''));
	assert.deepEqual(await rectOf(page, 'BtnA'), [0, 0, 80, 30]);
	await undo(page, before);

	// A copy goes beside the Panel. A copied Panel only shows what was copied with it.
	await page.click(item('BtnA'));
	await press(page, 'd', 'Control');
	await waitRect(page, 'Button00', [412, 212, 80, 30]);
	await undo(page, before);
	await page.click(row('Host/Box'));
	await page.keyboard.down('Control');
	await page.click(row('Host/Box/BtnB'));
	await page.keyboard.up('Control');
	await waitSelected(page, '2개 선택');
	await press(page, 'd', 'Control');
	await waitDoc(page, '<Panel id="Panel00"');
	assert.match((await docText(page)).split('<Panel id="Panel00"')[1], /^[^>]*>\s*<Contents>\s*<PanelItem id="pi0" componentid="Button00"\/>\s*<\/Contents>/);
	await page.waitForSelector('pierce/[data-path="Host/Panel00/Button00"]');
	await undo(page, before);

	// A Panel is placed with an empty list.
	await pickType(page, 'Panel');
	await clickForm(page, 350, 100);
	await waitDoc(page, 'width="300" height="120" type="horizontal"><Contents/></Panel>');
	await page.waitForSelector(item('Panel00'));
}

export default async function (page) {
	page.setDefaultTimeout(5000);
	await multiLayout(page);
	await steps(page);
	await fluid(page);
	await panel(page);
	assert.ok(await page.$(field('id')));
}
