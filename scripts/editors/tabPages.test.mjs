import assert from 'node:assert/strict';
import { docText, openDesign, openMenu, pickMenu, press, waitDoc, waitSelected } from './ui.mjs';

export default async function (page) {
	page.setDefaultTimeout(4000);
	const xml = '<FDL><Form id="Main" width="600" height="300"><Layouts><Layout>\n<Tab id="Tab0" left="0" top="0" width="400" height="200"><Tabpages>\n' +
		'<Tabpage id="Tabpage1" text="One"><Layouts><Layout/></Layouts></Tabpage>\n<Tabpage id="Tabpage2" text="Two"><Layouts><Layout/></Layouts></Tabpage>\n' +
		'</Tabpages></Tab>\n</Layout></Layouts></Form></FDL>';
	await openDesign(page, xml);
	const labels = () => page.$$eval('.context-menu > button', buttons => buttons.map(button => button.textContent));
	const tab = 'pierce/[data-component="Tab0"]';

	// A long list of events scrolls instead of filling the screen.
	await openMenu(page, tab);
	await page.hover('.context-menu [aria-haspopup]');
	await page.waitForSelector('.context-menu .context-menu button');
	const size = await page.$eval('.context-menu .context-menu', menu => {
		const extra = Array.from({ length: 60 }, () => menu.appendChild(menu.querySelector('button').cloneNode(true)));
		const result = [menu.offsetHeight, menu.scrollHeight];
		extra.forEach(node => node.remove());
		return result;
	});
	assert.ok(size[0] <= 340 && size[1] > size[0], size.join());
	assert.ok((await labels()).includes('탭 페이지 삭제Tabpage1'));
	await pickMenu(page, '탭 페이지 추가');
	await waitDoc(page, '<Tabpage id="Tabpage3" text="Tabpage3">');
	await waitSelected(page, 'Tabpage3');

	// The button of a page is about that page, also when another one is open.
	await openMenu(page, 'pierce/[data-page="Main/Tab0/Tabpage2"]');
	await waitSelected(page, 'Tabpage2');
	assert.ok(!(await labels()).some(text => text.startsWith('잘라내기') || text.startsWith('삭제')));
	await pickMenu(page, '탭 페이지 삭제');
	await page.waitForFunction(() => !window.getMockState().docText.includes('Tabpage2'));
	await waitSelected(page, 'Tab0');
	assert.equal(await page.$('[data-testid="inspector"] .inspector-target button'), null);
	await press(page, 'z', 'Control');
	await press(page, 'z', 'Control');
	await page.waitForFunction(expected => window.getMockState().docText === expected, {}, xml);
	assert.equal(await docText(page), xml);
}
