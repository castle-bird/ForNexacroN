import assert from 'node:assert/strict';
import { docText, openDesign, openTab, press, waitDoc } from './ui.mjs';

// Source의 XML 오류와 속성 설명, Script의 함수 설명, 포맷 뒤 커서 자리
export default async function (page) {
	page.setDefaultTimeout(4000);
	const xml = '<FDL>\n<Form id="Main" width="600" height="300" titletext="A">\n<Layouts><Layout><Grid id="grd" left="0" top="0" width="80" height="24"/></Layout></Layouts>\n' +
		'<Script type="xscript5.1"><![CDATA[/**\n * 조회\n * @param {String} id 번호\n */\nthis.fnFind = function (id) {};\nthis.fnRun=function(){this.fnFind(1);};\nvar last = 1;\n]]></Script></Form></FDL>';
	await openDesign(page, xml);
	const pointAt = (editor, text, skip = 2) => page.evaluate((selector, part, offset) => {
		const walker = document.createTreeWalker(document.querySelector(selector), NodeFilter.SHOW_TEXT);
		while (walker.nextNode()) {
			const at = walker.currentNode.data.indexOf(part);
			if (at >= 0) {
				const range = document.createRange();
				range.setStart(walker.currentNode, at + offset);
				range.setEnd(walker.currentNode, at + offset + 1);
				const box = range.getBoundingClientRect();
				return { x: box.x + 1, y: box.y + box.height / 2 };
			}
		}
	}, `[data-testid="editor-${editor}"] .cm-content`, text, skip);
	const hover = async (editor, text) => {
		const { x, y } = await pointAt(editor, text);
		await page.mouse.move(x, y + 200);
		await page.mouse.move(x, y, { steps: 3 });
		await page.waitForSelector('.cm-tooltip-hover .ws-hover');
		const shown = await page.$eval('.cm-tooltip-hover .ws-hover', node => node.innerText);
		await page.mouse.move(5, 5);
		await page.waitForSelector('.cm-tooltip-hover', { hidden: true });
		return shown;
	};

	await openTab(page, 'Source');
	const source = '[data-testid="editor-source"] ';
	await page.waitForSelector(source + '.cm-content');
	assert.match(await hover('source', 'titletext'), /titletext : String\s+제목/);

	// 이미 있는 닫는 태그는 건너뛴다
	const click = async (editor, text, skip) => {
		const { x, y } = await pointAt(editor, text, skip);
		await page.mouse.click(x, y);
	};
	await click('source', 'Layouts', 0);
	await press(page, 'End');
	const before = await docText(page);
	for (let i = 0; i < '</Layouts>'.length; i++) { await page.keyboard.press('ArrowLeft'); }
	await page.keyboard.type('</');
	await page.waitForFunction(text => window.getMockState().docText === text, {}, before);
	assert.equal(await page.$(source + '.cm-lintRange-error'), null);

	// 닫지 않은 태그에 밑줄을 긋고 어디서 열었는지 알린다
	await press(page, 'Home');
	await page.keyboard.type('&');
	await page.waitForSelector(source + '.cm-lint-marker-error');
	await press(page, 'z', 'Control');
	await page.waitForSelector(source + '.cm-lint-marker-error', { hidden: true });

	await openTab(page, 'Script');
	assert.match(await hover('script', 'fnFind'), /fnFind\(id\)\s+조회\s+id\s+String 번호/);
	const script = '[data-testid="editor-script"] ';
	await click('script', 'last', 0);
	await press(page, 'End');
	await page.keyboard.type(' // this.');
	await new Promise(resolve => setTimeout(resolve, 300));
	assert.equal(await page.$(script + '.cm-tooltip-autocomplete'), null, '주석 안에서는 자동완성을 띄우지 않는다');

	// 포맷이 앞쪽을 고쳐도 커서는 쓰던 글자에 남는다
	await waitDoc(page, '// this.');
	await page.evaluate(() => window.send({ type: 'formatKey' }));
	await page.waitForFunction(() => window.sent.some(msg => msg.type === 'format'));
	await page.evaluate(() => {
		const { id, text } = window.sent.findLast(msg => msg.type === 'format');
		window.send({ type: 'formatted', id, text: text.replace('fnRun=function(){this.fnFind(1);}', 'fnRun = function () {\n    this.fnFind(1);\n}').replace('var last = 1;', 'var last  =  1;') });
	});
	await waitDoc(page, 'this.fnRun = function ()');
	await page.keyboard.type('끝');
	await waitDoc(page, 'var last  =  1; // this.끝');
}
