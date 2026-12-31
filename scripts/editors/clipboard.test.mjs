import assert from 'node:assert/strict';
import { docText, openDesign, openMenu, openTab, pickMenu, press, waitDoc } from './ui.mjs';

const form = (body, objects = '') => `<FDL><Form id="Main" width="600" height="300"><Layouts><Layout>${body}</Layout></Layouts>${objects}</Form></FDL>`;
const dataset = '<Dataset id="dsUser">\n  <ColumnInfo><Column id="NAME" type="STRING"/></ColumnInfo>\n  <Rows><Row><Col id="NAME"><![CDATA[a<b]]></Col></Row></Rows>\n</Dataset>';

// 다른 화면으로 복사·붙여넣기. 두 화면의 Form ID가 같아도 다른 화면으로 본다
export default async function (page) {
	page.setDefaultTimeout(4000);
	const other = await page.browserContext().newPage();
	await other.setViewport({ width: 1200, height: 800 });
	await other.goto(page.url());
	await openDesign(page, form('<Button id="btnFind" left="100" top="50" width="80" height="24" onclick="btnFind_onclick"/><Edit id="edtName" left="btnFind:10" top="50" width="25%" height="24" maxwidth="50%"/>',
		`<Objects>${dataset}</Objects>`));
	const target = form('<Static id="btnFind" left="0" top="200" width="80" height="24"/>');
	await openDesign(other, target);

	const row = id => `[data-outline="Main/${id}"]`;
	const carry = async () => other.evaluate(clip => { window.clip = clip; }, await page.evaluate(() => window.clip));
	await page.bringToFront();
	await page.click(row('btnFind'));
	await page.keyboard.down('Control');
	await page.click(row('edtName'));
	await page.keyboard.up('Control');
	await press(page, 'c', 'Control');
	const text = await page.evaluate(() => window.sent.findLast(msg => msg.type === 'copy').text);
	assert.match(text, /^<Button id="btnFind"[^>]*\/>\n<Edit id="edtName"[^>]*\/>$/, '다른 편집기에는 태그로 붙는다');

	await carry();
	await other.bringToFront();
	await openMenu(other, '[data-outline="Main"]');
	await pickMenu(other, '붙여넣기');
	await waitDoc(other, 'edtName');
	const read = await other.evaluate(() => Object.fromEntries([...new DOMParser().parseFromString(window.getMockState().docText, 'application/xml')
		.querySelectorAll('Layout > *')].map(node => [node.id, Object.fromEntries([...node.attributes].map(({ name, value }) => [name, value]))])));
	assert.deepEqual(Object.keys(read), ['btnFind', 'Button00', 'edtName'], '비어 있는 ID는 그대로 두고 겹치는 것만 바꾼다');
	assert.equal(read.Button00.onclick, 'btnFind_onclick');
	assert.deepEqual([read.Button00.left, read.Button00.top], ['12', '12']);
	assert.deepEqual([read.edtName.left, read.edtName.width, read.edtName.maxwidth], ['Button00:10', '150', '300'], '함께 복사한 컴포넌트 기준 좌표는 잇고 비율은 px로 바꾼다');
	await press(other, 'z', 'Control');
	await other.waitForFunction(value => window.getMockState().docText === value, {}, target);

	// Dataset은 Objects에 들어가고, 이름이 겹치면 새 이름을 받는다
	await page.bringToFront();
	await openTab(page, 'Objects');
	await page.click('[data-dataset="dsUser"]');
	await press(page, 'c', 'Control');
	await page.waitForFunction(() => JSON.parse(window.clip).kind === 'dataset');
	await press(page, 'v', 'Control');
	await waitDoc(page, dataset.replace('dsUser', 'Dataset00'));
	await carry();
	await other.bringToFront();
	await other.click(row('btnFind'));
	await press(other, 'v', 'Control');
	await waitDoc(other, 'dsUser');
	assert.ok((await docText(other)).includes(dataset));

	// 이름을 고치는 입력칸의 복사·붙여넣기는 글자 것이고, Objects에는 Dataset만 붙는다
	await page.bringToFront();
	const copies = () => page.evaluate(() => window.sent.filter(msg => msg.type === 'copy' || msg.type === 'paste').length);
	const count = await copies();
	await page.click('[data-dataset="dsUser"]');
	await press(page, 'F2');
	await page.waitForSelector('.fnx-objects input.tree-rename, .fnx-objects .tree-rename input');
	await press(page, 'c', 'Control');
	await press(page, 'v', 'Control');
	assert.equal(await copies(), count);
	await press(page, 'Escape');
	await openTab(page, 'Outline');
	await page.click(row('btnFind'));
	await press(page, 'c', 'Control');
	const kept = await docText(page);
	await openTab(page, 'Script');
	await openTab(page, 'Objects');
	await page.click('[data-dataset="dsUser"]');
	await press(page, 'v', 'Control');
	await page.waitForFunction(() => document.body.innerText.includes('복사한 것은 컴포넌트입니다'));
	assert.equal(await docText(page), kept);

	// 다른 탭을 보면서 빠르게 두 번 붙여도 둘 다 들어간다
	await openTab(page, 'Outline');
	await page.click(row('edtName'));
	await press(page, 'v', 'Control');
	await press(page, 'v', 'Control');
	await waitDoc(page, 'id="Button01"');
	await other.bringToFront();

	// 다른 것을 복사한 뒤에는 붙여 넣지 않고 이유를 알린다
	await other.evaluate(() => { window.clip = undefined; });
	const before = await docText(other);
	await press(other, 'v', 'Control');
	await other.waitForFunction(() => document.body.innerText.includes('먼저 복사해 주세요'));
	assert.equal(await docText(other), before);
	await other.close();
}
