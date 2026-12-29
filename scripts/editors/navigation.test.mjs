import assert from 'node:assert/strict';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.waitForFunction(() => document.querySelector('[data-testid="sdk-status"]').textContent.includes('24.0'));
	await page.evaluate(() => {
		const script = 'this.Save_onclick = function(obj:nexacro.Button,e:nexacro.ClickEventInfo)\n{\n\tgfnAlert("x");\n\tthis.Tabs.Second.form.Name.set_value("");\n' +
			'\tnexacro.open("pop", "Base::Popup.xfdl", this);\n};';
		window.loadForm('<FDL>\n<Form id="Main" width="600" height="300">\n<Layouts><Layout>\n' +
			'<Button id="Save" left="10" top="10" width="80" height="30" onclick="Save_onclick"/>\n' +
			'<Tab id="Tabs" left="10" top="60" width="300" height="200"><Tabpages>\n<Tabpage id="First" text="1" url="Base::Page.xfdl"/>\n' +
			'<Tabpage id="Second" text="2"><Layouts><Layout>\n<Edit id="Name" left="10" top="20" width="100" height="24"/>\n</Layout></Layouts></Tabpage>\n' +
			'</Tabpages></Tab>\n</Layout></Layouts>\n<Script type="xscript5.1"><![CDATA[' + script + ']]><' + '/Script>\n</Form>\n</FDL>');
		// loadForm clears the script, so send the synchronized document as the host does.
		const state = window.getMockState();
		window.send({ type: 'document', version: state.docVersion + 1, fileName: 'Sample.xfdl', isFdl: true, hasScriptBlock: true,
			scriptText: script, jsVersion: 'es2015', text: state.docText });
	});
	const tab = name => page.evaluate(value => [...document.querySelectorAll('.fnx-tabs .fnx-tab')].find(node => node.textContent === value).click(), name);
	const active = name => page.waitForFunction(value => document.querySelector('.fnx-tabs .active').textContent === value, {}, name);
	const editor = name => '[data-testid="editor-' + name + '"] .cm-content';
	// Put the cursor on a word through the same coordinates a user clicks.
	async function on(name, word, control = false) {
		const point = await page.evaluate((selector, value) => {
			const walker = document.createTreeWalker(document.querySelector(selector), NodeFilter.SHOW_TEXT);
			while (walker.nextNode()) {
				const index = walker.currentNode.data.indexOf(value);
				if (index >= 0) {
					const range = document.createRange();
					range.setStart(walker.currentNode, index);
					range.setEnd(walker.currentNode, index + value.length);
					const box = range.getBoundingClientRect();
					return [box.x + box.width / 2, box.y + box.height / 2];
				}
			}
		}, editor(name), word);
		assert.ok(point, word);
		if (control) {
			await page.keyboard.down('Control');
		}
		await page.mouse.click(...point);
		if (control) {
			await page.keyboard.up('Control');
		}
	}

	await tab('Source');
	await on('source', 'Name');
	await page.keyboard.press('F12');
	await active('Design');
	// The closed page opens because it contains the target.
	await page.waitForSelector('pierce/[data-component="Name"][aria-pressed=true]');
	await page.keyboard.press('F12');
	await active('Source');
	await page.waitForFunction(() => document.querySelector('[data-testid="editor-source"] .cm-activeLine')?.textContent.startsWith('<Edit id="Name"'));

	await on('source', 'Save_onclick', true);
	await active('Script');
	await page.waitForFunction(() => document.querySelector('[data-testid="editor-script"] .cm-activeLine')?.textContent.startsWith('this.Save_onclick'));
	await on('script', 'Tabs', true);
	await active('Design');
	await page.waitForFunction(() => document.querySelector('.fnx-design-bar strong').textContent === 'Tabs');

	const last = () => page.evaluate(() => window.sent.at(-1));
	await page.click('pierce/[data-page="Main/Tabs/First"]');
	await page.$$eval('.fnx-properties button', nodes => nodes.find(node => node.textContent === '열기').click());
	assert.deepEqual(await last(), { type: 'openInclude', specifier: 'Base::Page.xfdl' });
	await tab('Script');
	await on('script', 'Base::Popup', true);
	assert.deepEqual(await last(), { type: 'openInclude', specifier: 'Base::Popup.xfdl' });
	await on('script', 'gfnAlert');
	await page.keyboard.press('F12');
	assert.deepEqual(await last(), { type: 'openInclude', specifier: 'lib::common.xjs', line: 5 });
}
