import assert from 'node:assert/strict';
import { docText, openTab, waitSelected } from './ui.mjs';

const image = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export default async function (page) {
	page.setDefaultTimeout(4500);
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.evaluate(image => {
		window.loadForm(`<FDL><Form id="Screen" width="500" height="320"><Layouts><Layout>
			<ImageViewer id="Logo" left="0" top="0" width="120" height="36" image="url('art::logo.gif')" stretch="fit"/>
			<Div id="Behind" left="24" top="50" width="220" height="200"><Layouts><Layout>
				<Static id="Body" left="0" top="0" width="180" height="180" text="Body"/>
			</Layout></Layouts></Div>
			<Div id="Side" left="255" top="50" width="150" height="200"/>
			<PopupDiv id="Menu" text="PopupDiv caption" left="0" top="40" width="340" height="230" background="#212121">
				<Layouts><Layout><Static id="Title" cssclass="menu" left="28" top="16" width="150" height="28" text="Title"/>
					<Combo id="Keyword" text="Keyword" innerdataset="ds" left="28" top="180" width="150" height="28"/>
				</Layout></Layouts>
			</PopupDiv>
			<PopupDiv id="Hidden" visible="false" left="0" top="40" width="340" height="230"/>
		</Layout></Layouts></Form></FDL>`);
		window.send({ type: 'styles', files: [{ uri: 'styles::app.xcss', rules: [{ selectors: ['.Static.menu'], line: 1,
			values: [['color', '#a9aaaa'], ['-nexa-padding', '0 0 0 10px'], ['background', 'url(art::logo.gif) no-repeat left center']] }] }] });
		window.send({ type: 'designImages', images: { 'art::logo.gif': image } });
	}, image);
	await openTab(page, 'Design');
	const original = await docText(page);
	const popup = await page.waitForSelector('pierce/[data-component="Menu"]');
	assert.deepEqual(await popup.evaluate(node => {
		const root = node.getRootNode();
		const title = node.querySelector('[data-component="Title"]');
		return [getComputedStyle(node).backgroundColor, getComputedStyle(title).color,
			getComputedStyle(title.firstElementChild).paddingLeft, getComputedStyle(title).backgroundImage.startsWith('url("data:image/gif'),
			root.querySelector('[data-component="Logo"] img')?.getAttribute('src'),
			Boolean(root.querySelector('[data-component="Hidden"]')), node.textContent.trim()];
	}), ['rgb(33, 33, 33)', 'rgb(169, 170, 170)', '10px', true, image, false, 'Title']);

	const start = await popup.boundingBox();
	await page.mouse.move(start.x + 90, start.y + 100);
	const behind = await page.waitForSelector('pierce/[data-overlap-choice="Screen/Behind"]');
	assert.ok(await page.$('pierce/[data-overlap-choice="Screen/Side"]'));
	assert.ok(Number(await popup.evaluate(node => getComputedStyle(node).opacity)) < 1);
	await behind.click();
	await waitSelected(page, 'Behind');
	const side = await page.$('pierce/[data-overlap-choice="Screen/Side"]');
	await side.focus();
	await page.keyboard.press('Enter');
	await waitSelected(page, 'Side');
	await page.mouse.move(start.x + 62, start.y - 20);
	await page.waitForSelector('pierce/[data-overlap-choice]', { hidden: true });
	assert.equal(await popup.evaluate(node => getComputedStyle(node).opacity), '1');
	assert.equal(await docText(page), original);
}
