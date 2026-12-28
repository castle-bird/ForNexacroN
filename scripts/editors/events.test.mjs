import assert from 'node:assert/strict';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	const xml = '<FDL><Form id="Sample" width="600" height="300"><Layouts><Layout>' +
		'<Button id="Save" left="30" top="40" width="120" height="40" text="Save"/>' +
		'</Layout></Layouts></Form></FDL>';
	await page.evaluate(text => {
		window.loadForm(text);
		window.ackDelayMs = 100;
		document.querySelector('.fnx-tab').click();
	}, xml);
	await page.waitForSelector('pierce/[data-component="Save"]');
	await page.click('pierce/[data-component="Save"]', { count: 2 });
	await page.waitForSelector('[data-testid="editor-script"] .cm-focused');
	const first = await page.evaluate(() => window.getMockState());
	assert.match(first.docText, /onclick="Save_onclick"/);
	assert.match(first.docScript, /this\.Save_onclick = function\(obj:nexacro.Button,e:nexacro.ClickEventInfo\)/);
	await page.keyboard.type('return true;');
	await page.waitForFunction(() => window.getMockState().docScript.includes('return true;'));
	assert.match(await page.evaluate(() => window.getMockState().docScript), /\{\s*return true;\s*\}/);
	await page.evaluate(() => document.querySelector('.fnx-tab').click());
	await page.waitForSelector('pierce/[data-component="Save"]');
	await page.click('pierce/[data-component="Save"]');
	await page.click('.fnx-inspector-tabs button:nth-child(2)');
	await page.type('.fnx-events input', 'save_on');
	assert.match(await page.$eval('.fnx-events button', el => el.textContent), /Save_onclick/);
	const version = await page.evaluate(() => window.getMockState().docVersion);
	await page.click('.fnx-events button');
	await page.waitForSelector('[data-testid="editor-script"] .cm-focused');
	assert.equal(await page.evaluate(() => window.getMockState().docVersion), version);
}
