import assert from 'node:assert/strict';
import { band, cell, cells, code, contentsUi, editor, field, fillButton, form, header, lines, props, sendMeta, tool } from './gridContentsUi.mjs';
import { testHeaderSelection } from './gridContentsHeaders.mjs';
import { docText, openDesign, openMenu, pickMenu, press, waitDoc, waitSelected } from './ui.mjs';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await openDesign(page, form);
	await sendMeta(page);
	const {
		closed, dragTo, edge, enabled, fillFrom, full, highlighted, middle, openEditor, place, pressText, rowsOf, selected, setField, tabs, textOf, title,
		typeSource, waitCount, waitTabs, waitText, waitTextOf,
	} = contentsUi(page);
	const undo = () => press(page, 'z', 'Control');

	// A double click on the canvas or in the Outline, the bar and the menu open the window.
	const grid = 'pierce/[data-component="List"]';
	const box = await (await page.waitForSelector(grid)).boundingBox();
	await page.mouse.click(box.x + 280, box.y + 130, { count: 2 });
	await page.waitForSelector(editor);
	await page.keyboard.press('Escape');
	await closed();
	await page.click('[data-outline$="/List"] .tree-id', { count: 2 });
	await page.waitForSelector(editor);
	await pressText('닫기');
	await closed();
	await openMenu(page, grid);
	await pickMenu(page, 'Grid 편집...');
	await page.waitForSelector(editor);
	await pressText('닫기');
	await closed();
	await waitSelected(page, 'List');
	await openEditor();
	assert.deepEqual(await tabs(), ['default*']);
	assert.deepEqual(await page.$$eval(editor + ' tbody th', nodes => nodes.map(node => node.textContent)), ['head', 'row0', 'body', 'row1', 'row2']);
	assert.equal(await textOf(cell('body', 1)), 'bind:C1');
	// Cells have the sizes of the source, and the red lines mark the size of the Grid.
	assert.deepEqual(await page.$eval(cell('head', 1), node => [node.offsetWidth, node.offsetHeight]), [80, 28]);
	assert.deepEqual(await page.$eval(editor + ' .gce-size', node => {
		const [size, first] = [node, document.querySelector('.gce-canvas td')].map(item => item.getBoundingClientRect());
		return [size.left - first.left, size.top - first.top, size.width, size.height];
	}), [0, 0, 300, 140]);

	// Formats: an empty one is added, filled, renamed, chosen as the default and deleted.
	await page.click(editor + ' [aria-label="새 Format 추가"]');
	await waitTabs(['default', 'format00*']);
	await page.click(tool('Body 행 추가'));
	await waitCount(cell('body', 0), 1);
	await page.click(tool('열 추가'));
	await waitCount(cell('body', 1), 1);
	await page.click(editor + ' .gce-format');
	await waitTabs(['default*', 'format00']);
	assert.equal(await textOf(cell('head', 0)), 'H0');
	const second = editor + ' .gce-format:nth-child(2)';
	await openMenu(page, second);
	await pickMenu(page, '이름 바꾸기');
	await page.waitForSelector(editor + ' .gce-formats .gce-inline');
	await page.keyboard.type('default');
	await page.keyboard.press('Enter');
	await page.waitForSelector('.toast-error');
	await page.$eval(editor + ' .gce-formats .gce-inline', node => node.select());
	await page.keyboard.type('wide');
	await page.keyboard.press('Enter');
	await waitTabs(['default*', 'wide']);
	await openMenu(page, second);
	await pickMenu(page, '기본 Format으로 지정');
	await page.waitForSelector(second + ' .codicon-pinned');
	await openMenu(page, editor + ' .gce-format');
	await pickMenu(page, '복사하여 추가');
	await waitTabs(['default', 'wide', 'format00*']);
	assert.equal(await textOf(cell('head', 0)), 'H0');
	await openMenu(page, second);
	// Esc closes the menu only.
	await page.keyboard.press('Escape');
	await page.waitForSelector('.context-menu', { hidden: true });
	assert.ok(await page.$(editor));
	await openMenu(page, second);
	await pickMenu(page, 'Format 삭제');
	await waitTabs(['default', 'format00*']);
	assert.equal(await docText(page), form);
	for (let step = 0; step < 7; step++) {
		await undo();
	}
	await waitTabs(['default*']);
	assert.equal(await page.$eval(tool('실행 취소'), node => node.disabled), true);

	// Headers select a column, a row or a band.
	await page.click(header('column', 0));
	await title('Column · col0');
	await setField('size', '120');
	await page.waitForFunction(selector => document.querySelector(selector).offsetWidth === 120, {}, cell('head', 0));
	assert.equal(await textOf(props + '.gce-description strong'), 'size');
	await setField('size', '1.5');
	assert.equal(await page.$eval(field('size'), node => node.checkValidity()), false);
	await page.keyboard.press('Escape');
	assert.ok(await page.$(editor), 'Esc in a field keeps the window');
	await setField('band', 'right');
	// The column goes behind the others, and stays selected.
	await title('Column · col2');
	assert.deepEqual(await page.$$eval(editor + ' .gce-group', nodes => nodes.map(node => node.textContent)), ['body', 'right']);
	assert.equal(await textOf(cell('head', 2)), 'H0');
	await undo();
	await undo();
	await page.click(header('row', 0));
	await title('Row · row0 (head)');
	assert.equal(await page.$eval(field('band'), node => node.ariaReadOnly), 'true');
	await setField('size', '40');
	await page.waitForFunction(selector => document.querySelector(selector).offsetHeight === 40, {}, cell('head', 0));
	await undo();
	await page.click(band('body'));
	await title('Band · body');
	await setField('cssclass', 'zebra');
	await page.waitForFunction(selector => document.querySelector(selector).textContent === 'zebra', {}, field('cssclass'));
	await undo();

	// The edges of the headers change the sizes. Esc stops a drag and keeps the window.
	await dragTo(...await edge('column1', 30, 0));
	await page.waitForFunction(selector => document.querySelector(selector).offsetWidth === 110, {}, cell('head', 1));
	await dragTo(...await edge('row1', 0, 10));
	await page.waitForFunction(selector => document.querySelector(selector).offsetHeight === 34, {}, cell('body', 1));
	const [from, to] = await edge('column2', 50, 0);
	await page.mouse.move(...from);
	await page.mouse.down();
	await page.mouse.move(...to, { steps: 3 });
	await page.waitForFunction(selector => document.querySelector(selector).offsetWidth === 130, {}, cell('head', 2));
	await page.keyboard.press('Escape');
	await page.mouse.up();
	await page.waitForFunction(selector => document.querySelector(selector).offsetWidth === 80, {}, cell('head', 2));
	assert.ok(await page.$(editor));
	await undo();
	await undo();
	await page.waitForFunction(selector => document.querySelector(selector).disabled, {}, tool('실행 취소'));

	await testHeaderSelection(page);

	// A header lights up every cell of its column, row or band, also the merged cells that only cover it.
	await page.click(band('body'));
	await title('Band · body');
	assert.deepEqual([(await highlighted('band')).length, (await highlighted('axis')).length], [6, 0]);
	await page.click(header('row', 1));
	await title('Row · row1 (body)');
	assert.deepEqual(await highlighted('axis'), ['body,0,0', 'body,0,1', 'body,0,2']);
	await page.click(header('column', 1));
	await title('Column · col1');
	assert.deepEqual(await highlighted('axis'), ['head,0,1', 'body,0,1', 'body,1,1']);

	// Cells: ranges by dragging or Shift, merging, and the keys.
	assert.deepEqual(await enabled('셀 병합', '병합 해제', '열 삭제', '행 삭제'), [false, false, true, false]);
	await dragTo(await middle(cell('body', 0)), await middle(cell('body', 1, 1)));
	await waitCount(editor + ' td[data-selected]', 4);
	await title('Cell · body 4개');
	await page.click(tool('셀 병합'));
	await title('Cell · body (0, 0)');
	assert.equal(await page.$eval(cell('body', 0), node => node.colSpan + 'x' + node.rowSpan), '2x2');
	await page.click(header('column', 1));
	assert.deepEqual(await highlighted('axis'), ['head,0,1', 'body,0,0']);
	await page.click(header('row', 2));
	await title('Row · row2 (body)');
	assert.deepEqual(await highlighted('axis'), ['body,0,0', 'body,1,2']);
	await page.click(cell('body', 0));
	await page.click(tool('병합 해제'));
	await waitCount(cell('body', 1, 1), 1);
	await undo();
	await undo();
	await page.click(cell('head', 0));
	await page.keyboard.down('Shift');
	await page.click(cell('head', 2));
	await page.keyboard.up('Shift');
	assert.deepEqual(await selected(), ['head,0,0', 'head,0,1', 'head,0,2']);
	await page.keyboard.press('Delete');
	await waitTextOf(cell('head', 1), '');
	await undo();
	await waitTextOf(cell('head', 1), 'H1');
	await page.click(cell('head', 1));
	await page.keyboard.press('ArrowDown');
	assert.deepEqual(await selected(), ['body,0,1']);
	await page.keyboard.press('Tab');
	await page.keyboard.press('Tab');
	assert.deepEqual(await selected(), ['body,1,0']);
	await press(page, 'Tab', 'Shift');
	assert.deepEqual(await selected(), ['body,0,2']);

	// The text is typed in the cell itself. Esc cancels, and leaving the input saves.
	const inline = editor + ' td .gce-inline';
	await page.click(cell('head', 1), { count: 2 });
	await page.waitForSelector(inline);
	await page.keyboard.type('Lost');
	await page.keyboard.press('Escape');
	await waitCount(inline, 0);
	assert.equal(await textOf(cell('head', 1)), 'H1');
	await page.keyboard.press('Enter');
	await page.waitForSelector(inline);
	await page.keyboard.type('A & <B>');
	await page.keyboard.press('Enter');
	await waitTextOf(cell('head', 1), 'A & <B>');
	await page.keyboard.press('Enter');
	await page.waitForSelector(inline);
	await page.keyboard.type('Blur');
	await page.click(cell('head', 2));
	await waitTextOf(cell('head', 1), 'Blur');
	assert.deepEqual(await selected(), ['head,0,2']);

	// The panel lists every group, and a value that is being typed is saved for its own cell.
	assert.deepEqual(await page.$$eval(props + '.category', nodes => nodes.map(node => node.textContent)), ['Information', 'Action', 'Position', 'Style', 'CellCombo']);
	assert.equal(await page.$(field('secret')), null);
	assert.equal(await page.$eval(field('colspan'), node => node.ariaReadOnly), 'true');
	await page.click(field('displaytype'));
	assert.deepEqual(await page.$$eval('.combo-list li', nodes => nodes.map(node => node.textContent)), ['normal', 'combocontrol']);
	await page.click('.combo-list li:nth-child(2)');
	await page.waitForFunction(selector => document.querySelector(selector)?.textContent === 'combocontrol', {}, field('displaytype'));
	assert.equal(await page.$(cell('head', 2) + ' small'), null);
	await page.click(field('background'));
	await page.waitForSelector(props + 'input[aria-label="background"]');
	await page.keyboard.type('red');
	await page.click(cell('body', 0));
	await page.waitForFunction(selector => getComputedStyle(document.querySelector(selector)).backgroundColor === 'rgb(255, 0, 0)', {}, cell('head', 2));
	await title('Cell · body (0, 0)');
	await page.click(field('text'));
	assert.deepEqual(await page.$$eval('.combo-list li', nodes => nodes.map(node => node.textContent)), ['bind:NAME', 'bind:AGE']);
	await page.click('.combo-list li');
	await waitTextOf(cell('body', 0), 'bind:NAME');
	await page.type(props + '[aria-label="속성 검색"]', 'combo');
	assert.deepEqual(await page.$$eval(props + 'tr[data-row]', nodes => nodes.map(node => node.dataset.row)), ['combocodecol', 'combodataset']);
	await page.keyboard.press('Escape');
	await page.click(props + '[aria-label="가나다순"]');
	await waitCount(props + '.category', 0);
	await page.click(props + '[aria-label="그룹별"]');

	// Each press adds a row at the bottom of the band and selects it. Undo does not leave another row selected.
	const bandTools = ['Head 행 추가', 'Body 행 추가', 'Summary 행 추가'];
	for (const [name, expected] of [['Summary', ['row3*']], ['Summary', ['row3', 'row4*']], ['Head', ['row0', 'row1*']], ['Body', ['row2', 'row3', 'row4*']]]) {
		await page.click(tool(name + ' 행 추가'));
		await waitCount(`${editor} tbody[data-band="${name.toLowerCase()}"] td`, expected.length * 3);
		assert.deepEqual(await rowsOf(name.toLowerCase()), expected);
		assert.equal((await highlighted('axis')).length, 3);
		assert.deepEqual(await enabled(...bandTools), [true, true, true]);
	}
	await undo();
	await waitCount(editor + ' .gce-row', 6);
	assert.deepEqual([(await highlighted('axis')).length, ...await enabled('행 삭제')], [0, false]);
	await undo();
	await undo();
	await undo();
	await waitCount(editor + ' [data-band="summary"] td', 0);
	await press(page, 'y', 'Control');
	await waitCount(editor + ' [data-band="summary"] td', 3);
	assert.equal(await page.$(tool('위 행 추가')), null);
	await openMenu(page, cell('body', 1));
	await pickMenu(page, '왼쪽 열 추가');
	await waitCount(editor + ' .gce-column', 4);
	assert.deepEqual(await selected(), ['body,0,1']);
	await undo();
	await openMenu(page, header('row', 2));
	await pickMenu(page, '행 삭제');
	await waitCount(editor + ' .gce-row', 3);
	await undo();
	await fillFrom('dsUser', '2컬럼 · 연결됨');
	await waitTextOf(cell('body', 1), 'bind:AGE');
	assert.equal(await textOf(cell('head', 0)), 'NAME');
	await waitCount(editor + ' [data-band="summary"] td', 3);
	await undo();
	// Esc closes the list only.
	await page.click(fillButton);
	await page.waitForSelector('.context-menu');
	await page.keyboard.press('Escape');
	await page.waitForSelector('.context-menu', { hidden: true });
	assert.ok(await page.$(editor));
	await waitTextOf(cell('head', 1), 'Blur');

	// Design Source shows the draft. What is not valid stays there with a message.
	assert.equal(await docText(page), form);
	await pressText('Design Source');
	await page.waitForSelector(code);
	const source = await page.$eval(code, node => node.cmTile?.view?.state.doc.toString() ?? node.innerText);
	assert.match(source, /^<Formats>\n {2}<Format id="default">/);
	assert.match(source, /text="Blur"/);
	await typeSource('<Formats><Format id="default"></Formats>');
	await pressText('Contents');
	await page.waitForSelector(editor + ' .gce-error');
	await pressText('확인');
	assert.ok(await page.$(code));
	assert.equal(await docText(page), form);
	await typeSource(source.replace('text="Blur"', 'text="Source"'));
	await waitCount(editor + ' .gce-error', 0);
	await pressText('Contents');
	await waitTextOf(cell('head', 1), 'Source');
	await undo();
	await waitTextOf(cell('head', 1), 'Blur');

	// Everything is written in one step, and one Undo of the document takes it back.
	assert.equal(await page.evaluate(() => window.leakedUndo), 0);
	await pressText('확인');
	await closed();
	const indent = ' '.repeat(12);
	await waitText(form.replace('text="H1"', 'text="Blur"').replace('text="H2"', 'text="H2" displaytype="combocontrol" background="red"').replace('text="bind:C0"', 'text="bind:NAME"')
		.replace(`${indent}  </Rows>`, `${indent}    <Row size="24" band="summ"/>\n${indent}  </Rows>`)
		.replace(`${indent}</Format>`, lines('Band', ' id="summary"', cells(0)).map(line => `${indent}  ${line}\n`).join('') + `${indent}</Format>`));
	await press(page, 'z', 'Control');
	await waitText(form);

	// Closing drops the draft, and the keys never reach the canvas behind the window.
	await openEditor();
	await page.click(header('row', 0));
	await page.keyboard.press('Delete');
	await page.click(cell('head', 0));
	await page.keyboard.press('Delete');
	await waitTextOf(cell('head', 0), '');
	assert.match(await textOf(editor + ' .popup-title'), /\*$/);
	await page.keyboard.press('Escape');
	await closed();
	assert.equal(await docText(page), form);

	// The document can change behind the window. The first press only tells so.
	await openEditor();
	await page.click(cell('head', 0));
	await page.keyboard.press('Delete');
	await page.evaluate(text => window.loadForm(text), form.replace('text="H2"', 'text="Other"'));
	await waitDoc(page, 'text="Other"');
	await pressText('확인');
	await page.waitForSelector(editor + ' .gce-error');
	assert.match(await docText(page), /text="H0"/);
	await pressText('확인');
	await closed();
	await waitText(form.replace(' text="H0"', ''));
	await press(page, 'z', 'Control');

	// A format can show another Dataset, and the Grid keeps the one that it has.
	await openEditor();
	await page.click(editor + ' [aria-label="새 Format 추가"]');
	await waitTabs(['default', 'format00*']);
	await fillFrom('dsCode', '1컬럼');
	await waitTextOf(cell('body', 0), 'bind:CODE');

	// The window fills the view and goes back to its place, by the button or a double click on the title.
	const placed = await place();
	assert.ok(placed.every(space => space >= 8), 'the window opens inside the view');
	await page.click(editor + ' [aria-label="최대화"]');
	await full(true);
	assert.deepEqual(await place(), [6, 6, 6, 6]);
	await dragTo(await middle(editor + ' .popup-title .popup-meta'), [600, 300]);
	assert.deepEqual(await place(), [6, 6, 6, 6]);
	await page.click(editor + ' [aria-label="이전 크기로"]');
	await full(false);
	assert.deepEqual(await place(), placed);
	await page.click(editor + ' .popup-title .popup-meta', { count: 2 });
	await full(true);
	await page.click(editor + ' .popup-title .popup-meta', { count: 2 });
	await full(false);
	assert.deepEqual(await place(), placed);
	await pressText('확인');
	await closed();
	await waitDoc(page, 'text="bind:CODE"');
	assert.match(await docText(page), /<Grid id="List"[^>]* binddataset="dsUser">/);
	await press(page, 'z', 'Control');

	// A Grid without formats starts with one, and gets the Dataset that fills it.
	await page.click('pierce/[data-component="Bare"]');
	await waitSelected(page, 'Bare');
	await openEditor();
	await page.click(editor + ' [aria-label="새 Format 추가"]');
	await waitTabs(['default*']);
	await page.click(tool('Body 행 추가'));
	await waitCount(cell('body', 0), 1);
	await fillFrom('dsCode', '1컬럼');
	await waitTextOf(cell('body', 0), 'bind:CODE');
	await fillFrom('dsUser', '2컬럼');
	await waitTextOf(cell('body', 1), 'bind:AGE');
	await undo();
	await waitTextOf(cell('body', 0), 'bind:CODE');
	await pressText('확인');
	await closed();
	await waitDoc(page, '<Grid id="Bare" taborder="2" left="20" top="260" width="200" height="80" binddataset="dsCode">\n          <Formats>\n            <Format id="default">\n              <Columns>\n                <Column size="80"/>');
}
