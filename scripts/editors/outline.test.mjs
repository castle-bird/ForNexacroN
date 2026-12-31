import assert from 'node:assert/strict';
import { docText, field, openTab, press, waitDoc } from './ui.mjs';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.evaluate(() => {
		window.loadForm('<FDL><Form id="Main" width="600" height="200"><Layouts><Layout>\n' +
			'  <Div id="Section" left="10" top="10" width="300" height="120" cssclass="div_WF_Box"><Layouts><Layout>\n' +
			'    <Button id="Go" left="10" top="10" width="80" height="30" cssclass="btn_WF_Search"/>\n' +
			'  </Layout></Layouts></Div>\n' +
			'  <Static id="Below" taborder="1" left="30" top="1200" width="100" height="30" text="Below"/>\n' +
			'  <Edit id="Hidden" taborder="2" visible="false" left="0" top="0" width="90" height="20"/>\n' +
			'  <View id="Custom" taborder="3" left="0" top="150" width="120" height="25"/>\n' +
			'</Layout></Layouts></Form></FDL>');
	});
	await openTab(page, 'Design');
	await page.waitForSelector('[data-outline="Main"]');
	await page.waitForSelector('[data-outline="Main/Section/Go"]');

	// Collapse via chevron hides descendants; multi-word search keeps ancestors and highlights hits.
	await page.click('[data-outline="Main/Section"] .chevron');
	assert.equal(await page.$('[data-outline="Main/Section/Go"]'), null);
	await page.type('[aria-label="Outline 검색"]', 'button wf_search');
	await page.waitForSelector('[data-outline="Main/Section/Go"] mark.tree-hit');
	await openTab(page, 'Objects');
	await page.type('[aria-label="Objects 검색"]', 'code');
	await openTab(page, 'Outline');
	assert.equal(await page.$eval('[aria-label="Outline 검색"]', input => input.value), 'button wf_search');
	await openTab(page, 'Objects');
	assert.equal(await page.$eval('[aria-label="Objects 검색"]', input => input.value), 'code');
	await openTab(page, 'Outline');
	await page.focus('[aria-label="Outline 검색"]');
	await page.keyboard.press('Enter');
	await page.waitForSelector('pierce/[data-component="Go"][aria-pressed=true]');
	await page.focus('[aria-label="Outline 검색"]');
	await page.keyboard.press('Escape');
	assert.equal(await page.$eval('[aria-label="Outline 검색"]', input => input.value), '');

	// Scroll canvas to selected item, check hidden and read-only badges.
	await page.click('[data-outline="Main/Below"]');
	await page.waitForFunction(() => document.querySelector('.fnx-design-scroll').scrollTop > 0);
	assert.ok(await page.$('[data-outline="Main/Hidden"].tree-hidden .codicon-eye-closed'));
	assert.ok(await page.$('[data-outline="Main/Custom"] .codicon-lock'));
	await page.click('[data-outline="Main/Custom"]');
	assert.equal(await page.$(field('id')), null);
	await page.keyboard.press('Delete');
	assert.equal(await page.evaluate(() => window.sent.filter(message => message.type === 'setCode').length), 0);

	// Selecting on canvas unfolds and scrolls Outline.
	await page.click('[data-outline="Main/Section"] .chevron');
	assert.equal(await page.$('[data-outline="Main/Section/Go"]'), null);
	await page.click('pierce/[data-component="Go"]');
	await page.waitForSelector('[data-outline="Main/Section/Go"][aria-current=true]');

	// Expand all / collapse all icons in tab bar.
	await page.click('[data-testid="trees"] [aria-label="모두 접기"]');
	assert.equal(await page.$('[data-outline="Main/Section"]'), null);
	await page.click('[data-testid="trees"] [aria-label="모두 펼치기"]');
	await page.waitForSelector('[data-outline="Main/Section/Go"]');

	// Keyboard navigation: Home, ArrowDown, ArrowLeft collapses, ArrowRight expands, End.
	await page.click('[data-outline="Main/Below"]');
	await page.keyboard.press('Home');
	await page.waitForSelector('[data-outline="Main"][aria-current=true]');
	await page.keyboard.press('ArrowDown');
	await page.waitForSelector('[data-outline="Main/Section"][aria-current=true]');
	await page.keyboard.press('ArrowLeft');
	assert.equal(await page.$('[data-outline="Main/Section/Go"]'), null);
	await page.keyboard.press('ArrowRight');
	await page.waitForSelector('[data-outline="Main/Section/Go"]');
	await page.keyboard.press('End');
	await page.waitForSelector('[data-outline="Main/Custom"][aria-current=true]');

	// Multi-selection: Ctrl+click adds same-Layout sibling and ignores different-Layout child; Shift+click filters to same Layout.
	await page.click('[data-outline="Main/Section"]');
	await page.keyboard.down('Control');
	await page.click('[data-outline="Main/Section/Go"]');
	assert.equal(await page.$$eval('[data-outline].selected', rows => rows.map(row => row.dataset.outline)).then(a => a.join()), 'Main/Section');
	await page.click('[data-outline="Main/Below"]');
	assert.equal(await page.$$eval('[data-outline].selected', rows => rows.map(row => row.dataset.outline)).then(a => a.join()), 'Main/Section,Main/Below');
	await page.keyboard.up('Control');

	await page.click('[data-outline="Main/Section"]');
	await page.keyboard.down('Shift');
	await page.click('[data-outline="Main/Hidden"]');
	await page.keyboard.up('Shift');
	assert.deepEqual(
		await page.$$eval('[data-outline].selected', rows => rows.map(row => row.dataset.outline)),
		['Main/Section', 'Main/Below', 'Main/Hidden'],
	);

	// Collapse Section, then F2 rename Section -> Panel: folding survives rename.
	await page.click('[data-outline="Main/Section"]');
	await page.click('[data-outline="Main/Section"] .chevron');
	assert.equal(await page.$('[data-outline="Main/Section/Go"]'), null);
	await page.keyboard.press('F2');
	await page.waitForSelector('.tree-rename');
	await page.keyboard.down('Control');
	await page.keyboard.press('a');
	await page.keyboard.up('Control');
	await page.keyboard.type('Panel');
	await page.keyboard.press('Enter');
	await waitDoc(page, 'id="Panel"');
	await page.waitForSelector('[data-outline="Main/Panel"][aria-current=true]');
	assert.equal(await page.$('[data-outline="Main/Panel/Go"]'), null, 'folding must survive rename');

	// Drag row within same Layout reorders XML drawing order without touching taborder, in one undo step.
	const beforeDrag = await docText(page);
	const fromBox = await (await page.$('[data-outline="Main/Below"]')).boundingBox();
	const toBox = await (await page.$('[data-outline="Main/Hidden"]')).boundingBox();
	await page.mouse.move(fromBox.x + fromBox.width / 2, fromBox.y + fromBox.height / 2);
	await page.mouse.down();
	await page.mouse.move(toBox.x + toBox.width / 2, toBox.y + toBox.height - 2, { steps: 6 });
	await page.waitForSelector('.tree-drop-line');
	await page.mouse.up();
	await page.waitForFunction(() => {
		const text = window.getMockState().docText;
		return text.indexOf('id="Hidden"') < text.indexOf('id="Below"');
	});
	assert.match(await docText(page), /<Static id="Below" taborder="1"/);
	await press(page, 'z', 'Control');
	await page.waitForFunction(expected => window.getMockState().docText === expected, {}, beforeDrag);

	// The context menu changes the drawing order of one component.
	const order = async label => {
		await page.click('[data-outline="Main/Below"]', { button: 'right' });
		await page.waitForSelector('.context-menu');
		await page.evaluate(() => [...document.querySelectorAll('.context-menu button')].find(button => button.textContent === '순서').click());
		await page.evaluate(text => [...document.querySelectorAll('.context-menu .context-menu button')].find(button => button.textContent === text).click(), label);
		await page.waitForSelector('.context-menu', { hidden: true });
	};
	const ids = () => page.$$eval('[data-outline]', nodes => nodes.map(node => node.dataset.outline.slice(5)).filter(id => ['Panel', 'Below', 'Hidden', 'Custom'].includes(id)).join());
	const waitIds = expected => page.waitForFunction(value => [...document.querySelectorAll('[data-outline]')]
		.map(node => node.dataset.outline.slice(5)).filter(id => ['Panel', 'Below', 'Hidden', 'Custom'].includes(id)).join() === value, {}, expected);
	assert.equal(await ids(), 'Panel,Below,Hidden,Custom');
	await order('맨 앞으로');
	await waitIds('Panel,Hidden,Custom,Below');
	await order('뒤로');
	await waitIds('Panel,Hidden,Below,Custom');
	await order('맨 뒤로');
	await waitIds('Below,Panel,Hidden,Custom');

	// Reordering each pane saves only that pane's order.
	for (const [pane, key, expected] of [
		['trees', 'treeTabOrder', ['Objects', 'Outline']],
		['inspector', 'inspectorTabOrder', ['Event', 'Property', 'Bind', 'Style']],
	]) {
		const [first, second] = await page.$$('[data-testid="' + pane + '"] [role="tab"]');
		const a = await first.boundingBox(), b = await second.boundingBox();
		await page.mouse.move(a.x + a.width / 2, a.y + 8);
		await page.mouse.down();
		await page.mouse.move(b.x + b.width - 4, b.y + 8, { steps: 8 });
		await page.mouse.up();
		await page.waitForFunction(name => window.sent.some(msg => msg.type === 'setViewSettings' && msg.values[name]), {}, key);
		assert.deepEqual(await page.evaluate(name => window.sent.findLast(msg => msg.type === 'setViewSettings' && msg.values[name]).values[name], key), expected);
	}

	// dnd-kit suppresses clicks for 50 ms after dropping.
	await new Promise(resolve => setTimeout(resolve, 100));
	// Double click opens default event on a component.
	await page.click('[data-outline="Main/Panel"] .chevron');
	await page.waitForSelector('[data-outline="Main/Panel/Go"]');
	await page.click('[data-outline="Main/Panel/Go"]', { count: 2 });
	await waitDoc(page, 'Panel_Go_onclick');
}
