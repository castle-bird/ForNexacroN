import assert from 'node:assert/strict';
import { field, openTab, setField, waitDoc, waitField } from './ui.mjs';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	const xml = '<FDL><Form id="Sample" width="600" height="300"><Layouts><Layout>' +
		'<Button id="Save" left="30" top="40" width="120" height="40" text="Save"/>' +
		'</Layout></Layouts></Form></FDL>';
	await page.evaluate(text => {
		window.loadForm(text);
		window.ackDelayMs = 100;
	}, xml);
	await openTab(page, 'Design');
	await page.waitForSelector('pierce/[data-component="Save"]');
	await page.click('pierce/[data-component="Save"]', { count: 2 });
	await page.waitForSelector('[data-testid="editor-script"] .cm-focused');
	const first = await page.evaluate(() => window.getMockState());
	assert.match(first.docText, /onclick="Save_onclick"/);
	assert.match(first.docScript, /this\.Save_onclick = function\(obj:nexacro.Button,e:nexacro.ClickEventInfo\)/);
	await page.keyboard.type('return true;');
	await page.waitForFunction(() => window.getMockState().docScript.includes('return true;'));
	assert.match(await page.evaluate(() => window.getMockState().docScript), /\{\s*return true;\s*\}/);
	await openTab(page, 'Design');
	await page.waitForSelector('pierce/[data-component="Save"]');
	await page.click('pierce/[data-component="Save"]');
	await openTab(page, 'Event');
	await page.select(field('검색 대상'), 'text');
	await page.type(field('이벤트 검색'), 'save_on');
	await waitField(page, 'onclick', 'Save_onclick');
	const version = await page.evaluate(() => window.getMockState().docVersion);
	await page.click(field('onclick 함수 열기'));
	await page.waitForSelector('[data-testid="editor-script"] .cm-focused');
	assert.equal(await page.evaluate(() => window.getMockState().docVersion), version);

	// A function name can be typed, and clearing it disconnects the event.
	await openTab(page, 'Design');
	await setField(page, 'onclick', 'fn-save');
	assert.equal(await page.$eval(field('onclick'), node => node.checkValidity()), false);
	await setField(page, 'onclick', 'fnSave');
	await waitDoc(page, 'onclick="fnSave"');
	await page.keyboard.press('Escape');
	await page.select(field('검색 대상'), 'name');
	await page.$eval(field('이벤트 검색'), node => node.select());
	await page.keyboard.press('Backspace');
	await setField(page, 'onclick', '');
	await page.waitForFunction(() => !window.getMockState().docText.includes('onclick='));

	// Without a selection the Form shows its own events.
	await page.click('.fnx-design-scroll', { offset: { x: 5, y: 5 } });
	await page.click(field('onload 함수 열기'));
	await waitDoc(page, '<Form id="Sample" width="600" height="300" onload="Sample_onload">');
	await waitDoc(page, 'this.Sample_onload = function(obj:nexacro.Form,e');
	await page.waitForSelector('[data-testid="editor-script"] .cm-focused');
}
