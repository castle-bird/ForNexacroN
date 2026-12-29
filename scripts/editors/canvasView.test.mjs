import assert from 'node:assert/strict';
import { openTab } from './ui.mjs';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.evaluate(() => {
		window.loadForm('<FDL><Form id="Main" width="1600" height="1400"><Layouts><Layout>' +
			'<Button id="A" left="100" top="100" width="100" height="40"/>' +
			'<Div id="Box" left="260" top="80" width="300" height="200"><Layouts><Layout><Edit id="B" left="40" top="100" width="100" height="24"/></Layout></Layouts></Div>' +
			'</Layout></Layouts></Form></FDL>');
	});
	await openTab(page, 'Design');
	const center = async id => {
		const box = await (await page.waitForSelector('pierce/[data-component="' + id + '"]')).boundingBox();
		return [box.x + box.width / 2, box.y + box.height / 2];
	};
	const scroll = () => page.$eval('.fnx-design-scroll', node => [node.scrollLeft, node.scrollTop]);
	const before = await page.evaluate(() => window.getMockState().docText);
	await page.click('pierce/[data-component="A"]');

	// Alt measures from the selection, including the offset of a surrounding Div.
	await page.keyboard.down('Alt');
	await page.mouse.move(...await center('B'));
	await page.waitForSelector('pierce/.distances');
	assert.deepEqual(await page.$$eval('pierce/.distances text', nodes => nodes.map(node => node.textContent)), ['100', '40']);
	await page.keyboard.up('Alt');
	await page.waitForFunction(() => !document.querySelector('.fnx-form-host').shadowRoot.firstChild.shadowRoot.querySelector('.distances'));

	// Clearing the selection or leaving the window ends the measurement.
	const gone = () => page.waitForFunction(() => !document.querySelector('.fnx-form-host').shadowRoot.firstChild.shadowRoot.querySelector('.distances'));
	await page.keyboard.down('Alt');
	await page.mouse.move(...await center('B'));
	await page.waitForSelector('pierce/.distances');
	await page.evaluate(() => window.dispatchEvent(new Event('blur')));
	await gone();
	const form = await (await page.$('.fnx-form-host')).boundingBox();
	await page.mouse.move(form.x + 20, form.y + 20);
	await page.waitForSelector('pierce/.distances');
	await page.mouse.click(form.x + 20, form.y + 20);
	await gone();
	await page.keyboard.up('Alt');

	// Dragging with Space or the middle button scrolls instead of moving a component.
	const [x, y] = await center('A');
	await page.mouse.move(x, y);
	await page.keyboard.down('Space');
	await page.mouse.down();
	await page.mouse.move(x - 60, y - 30);
	await page.mouse.up();
	await page.keyboard.up('Space');
	assert.deepEqual(await scroll(), [60, 30]);
	await page.mouse.down({ button: 'middle' });
	await page.mouse.move(x - 40, y - 20);
	await page.mouse.up({ button: 'middle' });
	assert.deepEqual(await scroll(), [40, 20]);
	assert.equal(await page.evaluate(() => window.getMockState().docText), before);

	// Zoom keeps the component under the pointer.
	const [cx, cy] = await center('B');
	await page.mouse.move(cx, cy);
	await page.keyboard.down('Control');
	await page.mouse.wheel({ deltaY: -100 });
	await page.keyboard.up('Control');
	await page.waitForFunction(() => document.querySelector('.zoom-level').textContent === '125%');
	const [zx, zy] = await center('B');
	assert.ok(Math.abs(zx - cx) < 2 && Math.abs(zy - cy) < 2, [zx - cx, zy - cy].join());
}
