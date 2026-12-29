import assert from 'node:assert/strict';
import { field, openTab } from './ui.mjs';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.evaluate(() => {
		window.loadForm('<FDL><Form id="Main" width="600" height="200"><Layouts><Layout>' +
			'<Div id="Section" left="10" top="10" width="300" height="120"><Layouts><Layout>' +
			'<Button id="Go" left="10" top="10" width="80" height="30"/>' +
			'</Layout></Layouts></Div>' +
			'<Static id="Below" left="30" top="1200" width="100" height="30" text="Below"/>' +
			'<Edit id="Hidden" visible="false" left="0" top="0" width="90" height="20"/>' +
			'<View id="Custom" left="0" top="150" width="120" height="25"/>' +
			'</Layout></Layouts></Form></FDL>');
	});
	await openTab(page, 'Design');
	await page.waitForSelector('[data-outline="Main/Section/Go"]');
	await page.click('.fnx-disclosure');
	assert.equal(await page.$('[data-outline="Main/Section/Go"]'), null);
	await page.type('[aria-label="Outline 검색"]', 'button');
	await page.click('[data-outline="Main/Section/Go"]');
	await page.waitForSelector('pierce/[data-component="Go"][aria-pressed=true]');
	await page.$eval('[aria-label="Outline 검색"]', field => field.select());
	await page.keyboard.press('Backspace');
	await page.click('[data-outline="Main/Below"]');
	await page.waitForFunction(() => document.querySelector('.fnx-design-scroll').scrollTop > 0);
	assert.match(await page.$eval('[data-outline="Main/Hidden"]', node => node.textContent), /숨김/);
	await page.click('[data-outline="Main/Custom"]');
	assert.equal(await page.$(field('id')), null);
	await page.keyboard.press('Delete');
	assert.equal(await page.evaluate(() => window.sent.filter(message => message.type === 'setCode').length), 0);
	await page.click('pierce/[data-component="Go"]');
	await page.waitForSelector('[data-outline="Main/Section/Go"][aria-current=true]');
}
