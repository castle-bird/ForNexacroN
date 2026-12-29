// Finds the parts of the editor so that a layout change only has to be updated here.

/** Opens a tab of the tab bar or of a panel by its label. */
export async function openTab(page, label) {
	await page.waitForFunction(text => [...document.querySelectorAll('[role="tab"]')].some(tab => tab.textContent === text), {}, label);
	await page.evaluate(text => [...document.querySelectorAll('[role="tab"]')].find(tab => tab.textContent === text).click(), label);
}

/** Loads a form and shows it in Design. */
export async function openDesign(page, xml) {
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.evaluate(text => window.loadForm(text), xml);
	await openTab(page, 'Design');
	await page.waitForSelector('.fnx-form-host');
}

export const docText = page => page.evaluate(() => window.getMockState().docText);

export const waitDoc = (page, part) => page.waitForFunction(text => window.getMockState().docText.includes(text), {}, part);

/** Name of the selection above the canvas. */
export const waitSelected = (page, name) =>
	page.waitForFunction(text => document.querySelector('.fnx-design-bar strong')?.textContent === text, {}, name);

/** Picks a component type in the Palette and leaves it ready to place. */
export async function pickType(page, type) {
	if (!await page.$('.palette-pane')) {
		await page.click('[aria-label="Palette"]');
		await page.waitForSelector('.palette-pane');
	}
	await page.click(`.palette-pane [data-type="${type}"]`);
}

export async function press(page, key, ...modifiers) {
	for (const modifier of modifiers) {
		await page.keyboard.down(modifier);
	}
	await page.keyboard.press(key);
	for (const modifier of modifiers) {
		await page.keyboard.up(modifier);
	}
}

/** Selector of a field in the upper right panel. */
export const field = name => `[data-testid="inspector"] [aria-label="${name}"]`;

/** Types a value into a field of the upper right panel and applies it. */
export async function setField(page, name, value) {
	await page.waitForSelector(field(name));
	await page.click(field(name), { count: 3 });
	await page.keyboard.type(value);
	await page.keyboard.press('Enter');
}

export const waitField = (page, name, value) =>
	page.waitForFunction((selector, text) => document.querySelector(selector)?.value === text, {}, field(name), value);

/** Presses a button of the upper right panel by its text. */
export const pressInspector = (page, text) => page.$$eval('[data-testid="inspector"] button',
	(nodes, label) => nodes.find(node => node.textContent === label).click(), text);
