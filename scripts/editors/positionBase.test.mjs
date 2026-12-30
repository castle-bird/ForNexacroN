import assert from 'node:assert/strict';
import { docText, openDesign, openMenu, pickMenu, press, waitDoc, waitSelected } from './ui.mjs';

const xml = [
	'<FDL><Form id="Main" width="520" height="280"><Layouts><Layout>',
	'  <Button id="A" left="40" width="80" top="60" height="40" taborder="2" text="A"/>',
	'  <Button id="B" left="137" width="90" top="100" height="35" taborder="7" text="B"/>',
	'</Layout></Layouts></Form></FDL>',
].join('\n');

const item = id => `pierce/[data-component="${id}"]`;
const handle = 'pierce/[data-position-handle]';
const preview = 'pierce/[data-position-link="preview"]';
const outgoing = 'pierce/[data-position-link="outgoing"]';
const incoming = 'pierce/[data-position-link="incoming"]';
const bar = '.position-link-bar';
const gap = bar + ' [aria-label="간격"]';
const unit = bar + ' [aria-label="간격 단위"]';
const center = async (page, selector) => {
	const { x, y, width, height } = await (await page.waitForSelector(selector)).boundingBox();
	return [x + width / 2, y + height / 2];
};
const bounds = (page, id) => page.$eval(item(id), node => [node.offsetLeft, node.offsetTop, node.offsetWidth, node.offsetHeight]);

async function startDrag(page, from, to) {
	await page.click(`[data-outline="Main/${from}"]`);
	await waitSelected(page, from);
	await page.mouse.move(...await center(page, handle));
	await page.mouse.down();
	await page.mouse.move(...await center(page, item(to)), { steps: 8 });
	await page.waitForSelector(preview);
}

export default async function (page) {
	page.setDefaultTimeout(5000);
	await openDesign(page, xml);
	// Escape cancels an active drag, and the later pointer release does not link.
	await startDrag(page, 'B', 'A');
	await page.waitForSelector('pierce/[data-link-target="A"]');
	await page.keyboard.press('Escape');
	await page.mouse.up();
	await page.waitForSelector(preview, { hidden: true });
	assert.equal(await docText(page), xml);
	await startDrag(page, 'B', 'A');
	await page.mouse.move(350, 280);
	await page.mouse.up();
	await page.waitForSelector(preview, { hidden: true });
	assert.equal(await docText(page), xml);

	const original = await bounds(page, 'B');
	await startDrag(page, 'B', 'A');
	await page.waitForSelector('pierce/[data-link-target="A"]');
	await page.mouse.up();
	await waitDoc(page, 'left="A:17"');
	await page.waitForSelector(outgoing + ' .link-line');
	await page.waitForSelector(bar);
	assert.equal(await page.$eval(bar, node => node.parentElement === document.body), true);
	assert.equal(await page.$eval(gap, node => node === document.activeElement && node.selectionEnd - node.selectionStart === 2), true);
	assert.deepEqual(await bounds(page, 'B'), original);

	await page.keyboard.type('99');
	await page.keyboard.press('Escape');
	await page.waitForSelector(bar, { hidden: true });
	assert.match(await docText(page), /left="A:17"/);
	await page.click(outgoing + ' .link-pill rect');
	await page.waitForSelector(bar);
	await page.keyboard.type('30');
	await page.keyboard.press('Enter');
	await waitDoc(page, 'left="A:30"');
	await page.waitForSelector(bar, { hidden: true });
	await page.click(outgoing + ' .link-pill rect');
	await page.select(unit, '%');
	assert.equal(await page.$eval(gap, node => node.value), '37.5');
	await page.click(bar + ' [aria-label="적용"]');
	await waitDoc(page, 'left="A:37.5%"');
	assert.deepEqual(await bounds(page, 'B'), [150, 100, 90, 35]);

	// The base displays the dependent as a read-only dashed link.
	await page.click('[data-outline="Main/A"]');
	await page.waitForSelector(incoming);
	assert.equal(await page.$(outgoing), null);
	await startDrag(page, 'A', 'B');
	assert.equal(await page.$('pierce/[data-link-target="B"]'), null);
	await page.mouse.up();
	await page.waitForFunction(() => document.querySelector('.toast-error')?.textContent.includes('순환 연결'));
	assert.match(await docText(page), /left="A:37\.5%"/);

	await page.click('[data-outline="Main/B"]');
	await page.waitForSelector(outgoing);
	// Clicking the stroke, away from the gap pill, is also an editor entry point.
	const stroke = await page.$eval(outgoing + ' .link-line', path => {
		const point = path.getPointAtLength(path.getTotalLength() * .18).matrixTransform(path.getScreenCTM());
		return [point.x, point.y];
	});
	await page.mouse.click(...stroke);
	await page.waitForSelector(bar);
	await page.$$eval(bar + ' button', buttons => buttons.find(button => button.textContent === '연결 해제').click());
	await waitDoc(page, 'id="B" left="150"');
	await page.waitForSelector(outgoing, { hidden: true });
	assert.deepEqual(await bounds(page, 'B'), [150, 100, 90, 35]);

	const unlinked = await docText(page);
	await startDrag(page, 'A', 'B');
	await page.waitForSelector('pierce/[data-link-target="B"]');
	await page.mouse.up();
	await waitDoc(page, 'right="B:30"');
	await page.waitForSelector(bar);
	assert.equal(await page.$('dialog[open]'), null);
	assert.match(await docText(page), /id="B"[^>]*taborder="7"[^>]*\/>\s*<Button id="A"[^>]*taborder="2"/);
	await press(page, 'z', 'Control');
	await page.waitForFunction(text => window.getMockState().docText === text, {}, unlinked);
	await page.waitForSelector(bar, { hidden: true });
	await press(page, 'y', 'Control');
	await waitDoc(page, 'right="B:30"');
	const linked = await docText(page);
	await openMenu(page, '[data-outline="Main/B"]');
	await pickMenu(page, '순서');
	await pickMenu(page, '맨 앞으로');
	await page.waitForFunction(() => document.querySelector('.toast-error')?.textContent.includes('A.right → B'));
	assert.equal(await docText(page), linked);
}
