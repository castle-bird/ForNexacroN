// Selecting several columns or rows by their headers. A part of the gridContents test, which leaves the draft as it was.
import assert from 'node:assert/strict';
import { cell, contentsUi, editor, field, header, tool } from './gridContentsUi.mjs';
import { openMenu, pickMenu, press } from './ui.mjs';

export async function testHeaderSelection(page) {
	const { dragTo, edge, enabled, highlighted, middle, setField, textOf, title, waitCount } = contentsUi(page);
	const undo = () => press(page, 'z', 'Control');
	const chosen = () => page.$$eval(editor + ' th[data-index][aria-selected="true"] > span:first-child', nodes => nodes.map(node => node.textContent));
	const headText = () => page.$$eval(editor + ' tbody[data-band="head"] td', nodes => nodes.map(node => node.textContent));
	const sizes = axis => page.$$eval(`${editor} th[data-kind="${axis}"]`, (nodes, side) => nodes.map(node => node[side]), axis === 'column' ? 'offsetWidth' : 'offsetHeight');
	const waitSizes = (axis, expected) => page.waitForFunction((selector, side, text) => [...document.querySelectorAll(selector)].map(node => node[side]).join() === text, {},
		`${editor} th[data-kind="${axis}"]`, axis === 'column' ? 'offsetWidth' : 'offsetHeight', expected.join());
	const clickWith = async (key, selector) => {
		await page.keyboard.down(key);
		await page.click(selector);
		await page.keyboard.up(key);
	};
	const clean = () => page.waitForFunction(selector => document.querySelector(selector).disabled, {}, tool('실행 취소'));

	// A drag selects a range while it moves, also when the pointer leaves the headers. It can shrink again.
	const [x, y] = await middle(header('column', 0));
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move((await middle(header('column', 2)))[0], y + 60, { steps: 4 });
	await title('Column · col0 외 2개');
	await page.mouse.move((await middle(header('column', 1)))[0], y, { steps: 4 });
	await title('Column · col0 외 1개');
	await page.mouse.up();
	assert.deepEqual(await chosen(), ['col0', 'col1']);
	assert.deepEqual(await highlighted('axis'), ['head,0,0', 'head,0,1', 'body,0,0', 'body,0,1', 'body,1,0', 'body,1,1']);
	// Both columns change in one Undo step, and stay selected.
	await setField('size', '120');
	await waitSizes('column', [120, 120, 80]);
	assert.deepEqual(await chosen(), ['col0', 'col1']);
	await undo();
	await waitSizes('column', [80, 80, 80]);
	await clean();
	assert.deepEqual(await chosen(), ['col0', 'col1']);

	// The band moves the columns together and in their order.
	await setField('band', 'right');
	await title('Column · col1 외 1개');
	assert.deepEqual([await headText(), await chosen()], [['H2', 'H0', 'H1'], ['col1', 'col2']]);
	await clickWith('Shift', header('column', 0));
	assert.deepEqual(await chosen(), ['col0', 'col1']);
	assert.equal(await textOf(field('band')), '여러 값');
	await setField('band', 'left');
	assert.deepEqual([await headText(), await chosen()], [['H2', 'H0', 'H1'], ['col0', 'col1']]);
	await undo();
	await undo();
	await clean();
	assert.deepEqual([await headText(), await chosen()], [['H0', 'H1', 'H2'], []]);
	// Nothing moves when a merged cell blocks one of them.
	await dragTo(await middle(cell('head', 1)), await middle(cell('head', 2)));
	await page.click(tool('셀 병합'));
	await page.click(header('column', 0));
	await clickWith('Shift', header('column', 1));
	await setField('band', 'left');
	await page.waitForSelector('.toast-error');
	assert.deepEqual([(await headText()).length, await textOf(field('band'))], [2, 'body']);
	assert.equal(await page.$$eval(editor + ' .gce-group', nodes => nodes.length), 1);
	await undo();
	await clean();

	// The commands take every selected column. The menu keeps the selection that it opens on.
	await page.click(header('column', 0));
	await clickWith('Shift', header('column', 1));
	await openMenu(page, header('column', 0));
	await pickMenu(page, '오른쪽으로 열 이동');
	await page.waitForFunction(selector => document.querySelector(selector).textContent === 'H2', {}, cell('head', 0));
	assert.deepEqual([await headText(), await chosen()], [['H2', 'H0', 'H1'], ['col1', 'col2']]);
	await page.click(tool('열 삭제'));
	await waitCount(editor + ' .gce-column', 1);
	assert.deepEqual(await headText(), ['H2']);
	await undo();
	await waitCount(editor + ' .gce-column', 3);
	await undo();
	await clean();
	// The edge of a header still belongs to one column.
	await page.click(header('column', 0));
	await clickWith('Shift', header('column', 2));
	assert.deepEqual(await enabled('열 삭제'), [false]);
	await dragTo(...await edge('column1', 30, 0));
	await waitSizes('column', [80, 110, 80]);
	assert.deepEqual(await chosen(), ['col1']);
	await undo();

	// Ctrl adds and removes single rows, and Shift goes on from the last one.
	await page.click(header('row', 0));
	await clickWith('Control', header('row', 2));
	await title('Row · row0 외 1개');
	assert.deepEqual([await chosen(), await textOf(field('size'))], [['row0', 'row2'], '여러 값']);
	await setField('size', '40');
	await waitSizes('row', [40, 24, 40]);
	await undo();
	assert.deepEqual(await sizes('row'), [28, 24, 24]);
	await clickWith('Control', header('row', 0));
	await clickWith('Control', header('row', 2));
	assert.deepEqual([await chosen(), await enabled('행 삭제')], [[], [false]]);
	await page.click(header('row', 2));
	await clickWith('Shift', header('row', 0));
	assert.deepEqual([await chosen(), await enabled('행 삭제')], [['row0', 'row1', 'row2'], [false]]);
	await clickWith('Shift', header('row', 1));
	assert.deepEqual([await chosen(), (await highlighted('axis')).length], [['row1', 'row2'], 6]);
	await page.click(tool('행 삭제'));
	await waitCount(editor + ' .gce-row', 1);
	assert.deepEqual([await headText(), await page.$$(editor + ' tbody[data-band="body"]')], [['H0', 'H1', 'H2'], []]);
	await undo();
	await waitCount(editor + ' .gce-row', 3);
	await clean();
}
