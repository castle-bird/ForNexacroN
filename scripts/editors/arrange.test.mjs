import assert from 'node:assert/strict';
import { docText, openDesign, press, waitDoc, waitSelected } from './ui.mjs';

const component = id => 'pierce/[data-component="' + id + '"]';
const xml = '<FDL><Form id="Main" width="700" height="400"><Layouts><Layout>\n' +
	'<Button id="A" left="20" top="20" width="100" height="30" text="Save"/>\n' +
	'<Button id="B" left="A:30" top="60" width="60" height="30" text="Close"/>\n' +
	'<Div id="Box" left="300" top="200" width="300" height="150"><Layouts><Layout><Edit id="Name" left="10" top="10" width="100" height="24"/></Layout></Layouts></Div>\n' +
	'</Layout></Layouts></Form></FDL>';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await openDesign(page, xml);
	const box = async selector => (await page.waitForSelector(selector)).boundingBox();
	const form = await box('.fnx-form-host');
	const drag = async (from, to, before = () => {}) => {
		await page.mouse.move(...from);
		await page.mouse.down();
		await page.mouse.move(to[0] - 3, to[1] - 3);
		await page.mouse.move(...to);
		await before();
		await page.mouse.up();
	};
	const frames = () => page.$$eval('pierce/.frame.selected', nodes => nodes.length);

	// Dragging over an empty place selects what it touches.
	await drag([form.x + 5, form.y + 5], [form.x + 240, form.y + 110], () => page.waitForSelector('pierce/.marquee'));
	await waitSelected(page, '2개 선택');
	assert.equal(await frames(), 2);

	// Aligning uses the first component. B refers to A, so its offset has to follow.
	await page.click('[aria-label="위쪽 맞춤"]');
	await waitDoc(page, '<Button id="B" left="A:30" top="20"');
	await page.click('[aria-label="왼쪽 맞춤"]');
	await waitDoc(page, '<Button id="B" left="A:-100" top="20"');
	await press(page, 'z', 'Control');
	await press(page, 'z', 'Control');
	await page.waitForFunction(text => window.getMockState().docText === text, {}, xml);

	// Arrow keys move by a pixel, Shift by ten, and a run of them is one undo step.
	await page.click(component('A'));
	await press(page, 'ArrowRight');
	await press(page, 'ArrowRight');
	await press(page, 'ArrowDown', 'Shift');
	await waitDoc(page, 'id="A" left="22" top="30"');
	await press(page, 'z', 'Control');
	await page.waitForFunction(text => window.getMockState().docText === text, {}, xml);

	// A dragged component sticks to its neighbours and shows why. Ctrl turns that off.
	const start = await box(component('B'));
	const grab = [start.x + 20, start.y + 10];
	await drag(grab, [grab[0] - 127, grab[1] + 40], () => page.waitForSelector('pierce/.distances line'));
	await waitDoc(page, 'id="B" left="A:-100" top="100"');
	await press(page, 'z', 'Control');
	await page.waitForFunction(text => window.getMockState().docText === text, {}, xml);

	// Enter edits the caption in place. Esc keeps it, and keys do not reach the component.
	await page.click(component('A'));
	await press(page, 'Enter');
	await page.waitForSelector('pierce/.overlay input');
	await page.keyboard.type('x');
	await press(page, 'Delete');
	await press(page, 'Escape');
	assert.equal(await docText(page), xml);
	await press(page, 'Enter');
	await page.waitForSelector('pierce/.overlay input');
	await page.keyboard.type('OK & go');
	await press(page, 'Enter');
	await waitDoc(page, 'text="OK &amp; go"');

	// F2 walks out of the Div, the menu works on what was clicked.
	await page.click(component('Name'));
	await press(page, 'F2');
	await waitSelected(page, 'Box');
	await press(page, 'F2');
	await waitSelected(page, 'Main');
	await page.click(component('Name'), { button: 'right' });
	await waitSelected(page, 'Name');
	await page.waitForSelector('.context-menu');
	await page.evaluate(() => [...document.querySelectorAll('.context-menu button')].find(node => node.textContent.startsWith('잘라내기')).click());
	await page.waitForFunction(() => !window.getMockState().docText.includes('id="Name"'));
	await press(page, 'v', 'Control');
	await waitDoc(page, '<Edit id="Edit00"');
}
