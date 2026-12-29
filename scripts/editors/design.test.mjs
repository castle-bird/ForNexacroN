import assert from 'node:assert/strict';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.evaluate(() => {
		window.loadForm('<FDL><Form id="Sample" width="600" height="300"><Layouts><Layout>' +
				'<Button id="btn" left="10%" top="4" width="100" height="32" text="Run"/>' +
				'<Div id="group" left="btn:10" right="20" top="4" height="100"><Layouts><Layout>' +
				'<Edit id="edit" width="50%" right="10" bottom="5" height="30"/></Layout></Layouts></Div>' +
				'</Layout></Layouts></Form></FDL>');
		window.send({ type: 'designTheme', css: 'div {position:absolute} .Button {color:rgb(1, 2, 3)}' });
		[...document.querySelectorAll('.fnx-tab')].find(tab => tab.textContent === 'Design').click();
	});
	await page.waitForSelector('pierce/[data-component="edit"]');
	const result = await page.evaluate(() => {
		const root = document.querySelector('.fnx-form-host').shadowRoot.firstChild.shadowRoot;
		const button = root.querySelector('.Button');
		button.click();
		return {
			color: getComputedStyle(button).color,
			toolbar: getComputedStyle(document.querySelector('.fnx-tabs')).position,
			boxes: [...root.querySelectorAll('[data-component]')].map(node =>
				[node.offsetLeft, node.offsetTop, node.offsetWidth, node.offsetHeight]),
		};
	});
	assert.deepEqual(result.boxes, [[60, 4, 100, 32], [170, 4, 410, 100], [195, 65, 205, 30]]);
	assert.equal(result.color, 'rgb(1, 2, 3)');
	assert.equal(result.toolbar, 'static');
	await page.waitForFunction(() => document.querySelector('.fnx-design-bar strong').textContent === 'btn');
	await page.select('.fnx-design-bar select', '50');
	assert.equal(await page.$eval('.fnx-form-host', host => host.getBoundingClientRect().width), 300);
	page.setDefaultTimeout(3000);
	const button = await page.$('pierce/[data-component="btn"]');
	const box = await button.boundingBox();
	await page.evaluate(() => { window.ackDelayMs = 250; });
	await page.mouse.move(box.x + 20, box.y + 8);
	await page.mouse.down();
	await page.mouse.move(box.x + 35, box.y + 18, { steps: 4 });
	await page.mouse.up();
	const frames = await button.evaluate(async element => {
		const samples = [];
		for (let i = 0; i < 4; i++) {
			await new Promise(resolve => requestAnimationFrame(resolve));
			samples.push([element.offsetLeft, element.offsetTop]);
		}
		return samples;
	});
	assert.deepEqual(frames, Array(4).fill([90, 24]));
	await page.waitForFunction(() => window.getMockState().docText.includes('left="15%" top="24"'));
	await page.evaluate(() => { window.ackDelayMs = 5; });
	const handle = await page.$('pierce/[data-handle="se"]');
	const corner = await handle.boundingBox();
	await page.mouse.move(corner.x + 2, corner.y + 2);
	await page.mouse.down();
	await page.mouse.move(corner.x + 12, corner.y + 7, { steps: 3 });
	await page.mouse.up();
	await page.waitForFunction(() => window.getMockState().docText.includes('width="120" height="42"'));
	await page.keyboard.down('Control');
	await page.keyboard.press('z');
	await page.keyboard.up('Control');
	await page.waitForFunction(() => window.getMockState().docText.includes('left="15%" top="24" width="100" height="32"'));
	const input = await page.waitForSelector('.fnx-properties input[value="Run"]');
	await input.evaluate(field => field.select());
	await page.keyboard.type('A & B');
	await page.keyboard.press('Enter');
	await page.waitForFunction(() => window.getMockState().docText.includes('text="A &amp; B"'));
	await page.evaluate(() => [...document.querySelectorAll('.fnx-tab')].find(tab => tab.textContent === 'Source').click());
	await page.waitForFunction(() => document.querySelector('[data-testid="editor-source"] .cm-content').textContent.includes('A &amp; B'));
	await page.evaluate(() => window.loadForm(window.getMockState().docText.replace('A &amp; B', 'Updated')));
	await page.evaluate(() => [...document.querySelectorAll('.fnx-tab')].find(tab => tab.textContent === 'Design').click());
	await page.waitForFunction(() => document.querySelector('.fnx-form-host').shadowRoot.firstChild.shadowRoot.querySelector('.Button').textContent === 'Updated');
	await page.evaluate(() => {
		window.send({ type: 'fileLock', locked: true });
		window.send({ type: 'designTheme', css: 'div { position:absolute; overflow:hidden }' });
		window.loadForm('<FDL><Form id="Top" width="600" height="50"><Layouts><Layout>' +
			'<Button id="outside" left="120" top="0" width="120" height="50" text="Run"/>' +
			'</Layout></Layouts></Form></FDL>');
	});
	await page.waitForSelector('.fnx-banner-warn');
	const outside = await page.waitForSelector('pierce/[data-component="outside"]');
	const start = await outside.boundingBox();
	await page.mouse.move(start.x + 60, start.y + 25);
	await page.mouse.down();
	await page.mouse.move(start.x + 60, start.y + 130, { steps: 4 });
	await page.mouse.up();
	await page.waitForFunction(() => window.getMockState().docText.includes('top="105"'));
	await page.mouse.click(40, 400);
	await page.waitForFunction(() => !document.querySelector('.fnx-properties'));
	await page.mouse.move(start.x + 60, start.y + 130);
	await page.mouse.down();
	await page.mouse.move(start.x + 60, start.y + 25, { steps: 4 });
	await page.mouse.up();
	await page.waitForFunction(() => window.getMockState().docText.includes('top="0"'));
	await page.evaluate(() => window.send({ type: 'fileLock', locked: false }));
	await page.waitForSelector('.fnx-banner-warn', { hidden: true });

	// Clicking the canvas saves the value that is still being typed.
	const pair = '<FDL><Form id="Pair" width="600" height="300"><Layouts><Layout>\n<Button id="A" left="10" top="10" width="80" height="30" text="Alpha"/>\n' +
		'<Button id="B" left="110" top="10" width="80" height="30" text="Beta"/>\n</Layout></Layouts></Form></FDL>';
	await page.evaluate(text => window.loadForm(text), pair);
	for (const [value, next] of [['One', 'pierce/[data-component="B"]'], ['Two', '.fnx-design-scroll']]) {
		await page.click('pierce/[data-component="A"]');
		const field = await page.waitForSelector('.fnx-properties input[value="' + (value === 'One' ? 'Alpha' : 'One') + '"]');
		await field.evaluate(node => node.select());
		await page.keyboard.type(value);
		await page.click(next, { offset: { x: 5, y: 5 } });
		await page.waitForFunction(text => window.getMockState().docText.includes('text="' + text + '"'), {}, value);
	}

	// A component removed by an outside change leaves the selection.
	await page.click('pierce/[data-component="A"]');
	await page.keyboard.down('Control');
	await page.click('pierce/[data-component="B"]');
	await page.keyboard.up('Control');
	await page.waitForFunction(() => document.querySelector('.fnx-design-bar strong').textContent === '2개 선택');
	await page.evaluate(text => window.loadForm(text), pair.replace(/<Button id="A".*\n/, ''));
	await page.waitForFunction(() => document.querySelector('.fnx-design-bar strong').textContent === 'B');
	assert.equal((await page.$$('pierce/[data-component="B"] [data-handle]')).length, 8);
}
