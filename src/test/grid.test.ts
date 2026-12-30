import assert from 'node:assert/strict';
import { applyPlans } from '../core/designEdit';
import {
	planAddBand, planAddFormat, planCellDropBind, planColumnResize, planDeleteColumn,
	planDeleteFormat, planDeleteRow, planInsertColumn, planInsertRow, planMoveColumn,
	planRowResize, planSetFormatId, moveColumnProblem,
} from '../core/gridEdit';
import { mergeProblem, planMergeCells, planUnmergeCells, unmergeProblem } from '../core/gridMerge';
import { bandMatrix, bandRows, cellsInRect, findCellAt, parseGridModel, resolveFormat } from '../core/gridModel';
import type { TextEditPlan } from '../core/xfdl';
import { active, grid, path, wrap } from './fixtures/grid';

const format = (columns: string, rows: string, bands: string, id = 'default') =>
	`<Format id="${id}"><Columns>${columns}</Columns><Rows>${rows}</Rows>${bands}</Format>`;
const fixture = (contents: string, attrs = '') => wrap(`<Grid id="g"${attrs}><Formats>${contents}</Formats></Grid>`);
const cols = '<Column size="60"/><Column size="70"/><Column size="90"/>';
const row = '<Row/>';
const band = (cells: string, id = 'body') => `<Band id="${id}">${cells}</Band>`;
const three = `<Cell text="A"/><Cell col="1" text="B"/><Cell col="2" text="C"/>`;
const coords = (xml: string) => active(xml).bands.body.map(c => [c.row, c.col, c.rowspan, c.colspan])
	.sort(([ar, ac], [br, bc]) => ar - br || ac - bc);
const edited = (xml: string, edits: TextEditPlan[]) => {
	const ordered = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
	for (const [index, edit] of ordered.entries()) {
		assert.ok(edit.start >= 0 && edit.start <= edit.end && edit.end <= xml.length);
		assert.ok(index === 0 || ordered[index - 1].end <= edit.start);
		assert.ok(index === 0 || ordered[index - 1].start !== edit.start);
	}
	const result = applyPlans(xml, edits);
	grid(result);
	assert.ok(result.endsWith('<Script><![CDATA[<Grid/>]]></Script></Form></FDL>'));
	return result;
};

suite('Grid model', () => {
	test('parses tag paths, defaults, frozen columns, summary aliases and subcells', () => {
		const xml = fixture(format('<Column band="left"/><!-- keep --><Other/><Column size="0"/><Column size="90" band="right"/>',
			'<Row band="head" size="28"/><Row band="body"/><Row band="summ"/><Row band="summary" size="30"/>',
			band('<Cell col="0" row="0" colspan="0" rowspan="-1" text="a&amp;b"><Cell text="inner"/></Cell>') +
			band('<Cell/>', 'summary')), ' binddataset="ds"');
		const model = grid(xml);
		const f = active(xml);
		assert.equal(parseGridModel(xml, [0]), undefined);
		assert.equal(parseGridModel('<!DOCTYPE FDL>' + xml.slice(1), path), undefined);
		assert.equal(model.binddataset, 'ds');
		assert.deepEqual(f.path, [...path, 0, 0]);
		assert.deepEqual(f.columns.map(c => [c.index, c.size, c.band, c.path.at(-1)]),
			[[0, 80, 'left', 0], [1, 0, 'body', 2], [2, 90, 'right', 3]]);
		assert.deepEqual(f.rows.map(r => [r.index, r.bandRow, r.size, r.band]),
			[[0, 0, 28, 'head'], [1, 0, 24, 'body'], [2, 0, 24, 'summary'], [3, 1, 30, 'summary']]);
		assert.deepEqual(bandRows(f, 'summary').map(r => r.path), [[...f.path, 1, 2], [...f.path, 1, 3]]);
		const [cell] = f.bands.body;
		assert.deepEqual(cell.path, [...f.path, 2, 0]);
		assert.deepEqual([cell.index, cell.col, cell.row, cell.colspan, cell.rowspan, cell.hasSubcell, cell.attrs.text],
			[0, 0, 0, 1, 1, true, 'a&b']);
	});

	test('resolves explicit, active, default and first Format in order', () => {
		const f = (id: string) => format(cols, row, '', id);
		const model = grid(fixture(f('first') + f('custom') + f('default'), ' formatid="custom"'));
		assert.equal(resolveFormat(model, 'first')?.id, 'first');
		assert.equal(resolveFormat(model, 'missing')?.id, 'custom');
		assert.equal(resolveFormat({ ...model, formatid: 'missing' })?.id, 'default');
		assert.equal(resolveFormat(grid(fixture(f('first') + f('custom'))))?.id, 'first');
		assert.equal(resolveFormat(grid(wrap('<Grid/>'))), undefined);
	});

	test('maps merged origins, covered slots and holes', () => {
		const f = active(fixture(format(cols, row + row, band('<Cell rowspan="2" colspan="2"/>'))));
		const matrix = bandMatrix(f, 'body');
		const [cell] = f.bands.body;
		assert.equal(findCellAt(f, 'body', 1, 1), cell);
		assert.equal(findCellAt(f, 'head', 0, 0), undefined);
		assert.deepEqual(matrix.map(r => r.map(slot => [slot.cell?.index, slot.origin])),
			[[[0, true], [0, false], [undefined, true]], [[0, false], [0, false], [undefined, true]]]);
		assert.deepEqual(bandMatrix(f, 'head'), []);
	});

	test('expands selection until both merged boundaries are included, with the anchor first', () => {
		const f = active(fixture(format(cols + cols, row + row + row, band(
			'<Cell text="focus"/><Cell col="2" text="outer" colspan="2"/>' +
			'<Cell col="1" row="1" colspan="2" text="bridge"/><Cell col="3" row="1" rowspan="2" text="vertical"/>' +
			'<Cell col="1" row="2" text="bottom"/><Cell row="1" text="anchor"/>' +
			'<Cell col="4" text="outside"/>'))));
		assert.deepEqual(cellsInRect(f, 'body', { col: 0, row: 1 }, { col: 1, row: 0 }).map(c => c.attrs.text),
			['anchor', 'focus', 'outer', 'bridge', 'vertical', 'bottom']);
		assert.deepEqual(cellsInRect(f, 'body', { col: 5, row: 2 }, { col: 5, row: 2 }), []);
	});
});

suite('Grid structural edits', () => {
	test('resizes the requested format and band row with minimum sizes', () => {
		const xml = fixture(format(cols, row, '', 'other') + format(cols, '<Row band="head"/>' + row + row, band(three)));
		const width = edited(xml, planColumnResize(xml, path, 'default', 0, 19.1));
		const height = edited(width, planRowResize(width, path, 'default', 'body', 1, 15.5));
		assert.equal(active(height).columns[0].size, 20);
		assert.equal(active(height).rows[2].size, 16);
		assert.equal(grid(height).formats[0].columns[0].size, 60);
		assert.equal(active(edited(height, planColumnResize(height, path, undefined, 1, 80.6))).columns[1].size, 81);
		assert.throws(() => planColumnResize(xml, path, undefined, 40, 30), /열/);
		assert.throws(() => planRowResize(xml, path, undefined, 'summary', 0, 24), /행/);
	});

	test('inserts through spans while retaining BOM, CRLF, comments, quotes and subcells', () => {
		const xml = fixture(format(cols, row + row,
			band("\r\n\t<!-- keep -->\r\n\t<Cell colspan='2' text='span'/>\r\n" +
				"\t<Cell row='1' col='1' text='outer'><Cell col='0' text='inner'/></Cell>\r\n")));
		const next = edited(xml, planInsertColumn(xml, path, undefined, 0, 'right'));
		assert.ok(next.startsWith('\uFEFF'));
		assert.doesNotMatch(next, /(?<!\r)\n/);
		assert.match(next, /\r\n\t<!-- keep -->\r\n\t<Cell colspan='3' text='span'\/>/);
		assert.match(next, /<Cell row='1' col='2' text='outer'><Cell col='0' text='inner'\/><\/Cell>/);
		assert.deepEqual(coords(next), [[0, 0, 1, 3], [1, 1, 1, 1], [1, 2, 1, 1]]);
	});

	test('inherits frozen bands at the outer edges and between like columns', () => {
		const frozen = '<Column band="left"/><Column band="left"/><Column/><Column band="right"/><Column band="right"/>';
		const xml = fixture(format(frozen, row, band('')));
		for (const [col, side, index, expected] of [
			[0, 'left', 0, 'left'], [0, 'right', 1, 'left'], [1, 'right', 2, 'body'],
			[3, 'left', 3, 'body'], [4, 'left', 4, 'right'], [4, 'right', 5, 'right'],
		] as const) {
			const next = active(edited(xml, planInsertColumn(xml, path, undefined, col, side)));
			assert.equal(next.columns[index].band, expected);
			assert.equal(next.bands.body[0].col, index);
		}
	});

	test('batches missing band inserts for all populated row bands', () => {
		const xml = fixture(format(cols, '<Row band="head"/><Row/><Row band="summ"/>', '<!-- sparse LF -->\n'));
		const next = edited(xml, planInsertColumn(xml, path, undefined, 1, 'left'));
		assert.match(next, /<!-- sparse LF -->\n/);
		assert.doesNotMatch(next, /\r/);
		for (const name of ['head', 'body', 'summary'] as const) {
			assert.deepEqual(active(next).bands[name].map(c => [c.col, c.row]), [[1, 0]]);
		}
	});

	test('deletes a column, shrinking spans, shifting origins and protecting subcells and the last column', () => {
		const xml = fixture(format(cols, row + row, band('<Cell colspan="2"/><Cell col="2"/><Cell row="1"/>' +
			'<Cell row="1" col="1"><Cell text="protected"/></Cell><Cell row="1" col="2"/>')));
		const next = edited(xml, planDeleteColumn(xml, path, undefined, 0));
		assert.deepEqual(active(next).columns.map(c => c.size), [70, 90]);
		assert.deepEqual(coords(next), [[0, 0, 1, 1], [0, 1, 1, 1], [1, 0, 1, 1], [1, 1, 1, 1]]);
		assert.doesNotMatch(next, /colspan="1"| col="0"/);
		assert.throws(() => planDeleteColumn(xml, path, undefined, 1), /하위 셀/);
		assert.throws(() => planDeleteColumn(fixture(format('<Column/>', row, '')), path, undefined, 0), /마지막/);
	});

	test('moves column XML and cell coordinates while leaving a shared two-column span intact', () => {
		const xml = fixture(format(cols, row + row, band(three + '<Cell row="1" colspan="2" text="span"/>')));
		const next = edited(xml, planMoveColumn(xml, path, undefined, 0, 'right'));
		assert.deepEqual(active(next).columns.map(c => c.size), [70, 60, 90]);
		assert.equal(findCellAt(active(next), 'body', 0, 0)?.attrs.text, 'B');
		assert.equal(findCellAt(active(next), 'body', 1, 0)?.attrs.text, 'A');
		assert.match(next, /<Cell row="1" colspan="2" text="span"\/>/);
		const restored = edited(next, planMoveColumn(next, path, undefined, 1, 'left'));
		assert.deepEqual(active(restored).columns.map(c => c.size), [60, 70, 90]);
		assert.deepEqual(bandMatrix(active(restored), 'body').map(r => r.map(slot => slot.cell?.attrs.text)),
			[['A', 'B', 'C'], ['span', 'span', undefined]]);
		assert.match(moveColumnProblem(active(next), 1, 'right') ?? '', /병합/);
		assert.throws(() => planMoveColumn(next, path, undefined, 1, 'right'), /병합/);
		const across = fixture(format('<Column band="left"/><Column/>', row, ''));
		assert.throws(() => planMoveColumn(across, path, undefined, 0, 'right'), /밴드/);
		assert.throws(() => planMoveColumn(across, path, undefined, 0, 'left'), /이동/);
		const wide = fixture(format(cols, row, band('<Cell colspan="3"/>')));
		assert.throws(() => planMoveColumn(wide, path, undefined, 0, 'right'), /병합/);
	});

	test('inserts above and below by band and fills only uncovered columns', () => {
		const xml = fixture(format(cols, '<Row band="head"/>' + row + row + '<Row band="summ"/>',
			band('<Cell rowspan="2"/><Cell col="1"/><Cell col="2" row="1"/>')));
		const between = edited(xml, planInsertRow(xml, path, undefined, 'body', 1, 'above'));
		assert.deepEqual(coords(between), [[0, 0, 3, 1], [0, 1, 1, 1], [1, 1, 1, 1], [1, 2, 1, 1], [2, 2, 1, 1]]);
		const after = edited(between, planInsertRow(between, path, undefined, 'body', 2, 'below'));
		assert.deepEqual(active(after).rows.map(r => r.band), ['head', 'body', 'body', 'body', 'body', 'summary']);
		assert.deepEqual(coords(after).slice(-3), [[3, 0, 1, 1], [3, 1, 1, 1], [3, 2, 1, 1]]);
		assert.doesNotMatch(after, /<Row[^>]*band="body"/);
	});

	test('deletes rows, shrinks rowspan and removes the final summary band in one pass', () => {
		const xml = fixture(format(cols, row + row + '<Row band="summ"/>',
			band('<Cell rowspan="2"/><Cell row="1" col="1"/>') + band('<Cell/>', 'summary') + '<!-- keep -->'));
		const body = edited(xml, planDeleteRow(xml, path, undefined, 'body', 0));
		assert.deepEqual(coords(body), [[0, 0, 1, 1], [0, 1, 1, 1]]);
		assert.doesNotMatch(body, /rowspan="1"| row="0"/);
		const next = edited(body, planDeleteRow(body, path, undefined, 'summary', 0));
		assert.doesNotMatch(next, /summary|band="summ"/);
		assert.match(next, /<!-- keep -->/);
		assert.throws(() => planDeleteRow(next, path, undefined, 'body', 0), /마지막/);
		const protectedRow = fixture(format(cols, row + row, band('<Cell><Cell/></Cell>')));
		assert.throws(() => planDeleteRow(protectedRow, path, undefined, 'body', 0), /하위 셀/);
	});

	test('adds head, summary and body bands with canonical row attributes', () => {
		const xml = fixture(format(cols, '', ''));
		const summary = edited(xml, planAddBand(xml, path, undefined, 'summary'));
		const head = edited(summary, planAddBand(summary, path, undefined, 'head'));
		const body = edited(head, planAddBand(head, path, undefined, 'body'));
		assert.deepEqual(active(body).rows.map(r => r.band), ['head', 'body', 'summary']);
		assert.match(body, /<Row[^>]*band="summ"/);
		assert.match(body, /<Band id="summary">/);
		assert.deepEqual(active(body).bands.head.map(c => c.col), [0, 1, 2]);
		assert.deepEqual(active(body).bands.summary.map(c => c.col), [0, 1, 2]);
		assert.throws(() => planAddBand(body, path, undefined, 'head'), /이미/);
		assert.throws(() => planAddBand(fixture(format('', row, '')), path, undefined, 'head'), /열/);
	});

	test('adds a band when the format has no Rows container', () => {
		const xml = fixture('<Format id="default"><Columns><Column/></Columns><!-- keep --></Format>');
		const next = edited(xml, planAddBand(xml, path, undefined, 'body'));
		assert.match(next, /<!-- keep -->/);
		assert.deepEqual(active(next).rows.map(r => r.band), ['body']);
		assert.deepEqual(coords(next), [[0, 0, 1, 1]]);
	});
});

suite('Grid cell and format edits', () => {
	test('binds body and summary cells, writes heading text and reports Dataset mismatch', () => {
		const xml = fixture(format(cols, '<Row band="head"/>' + row + '<Row band="summ"/>',
			band('<Cell/>', 'head') + band('<Cell colspan="2"/>') + band('<Cell/>', 'summary')));
		const binding = planCellDropBind(xml, path, undefined, { band: 'body', col: 0, row: 0 }, 'ds', 'NAME');
		const next = edited(xml, binding.edits);
		assert.equal(binding.notice, '');
		assert.equal(grid(next).binddataset, 'ds');
		assert.equal(active(next).bands.body[0].attrs.text, 'bind:NAME');
		const mismatch = planCellDropBind(next, path, undefined, { band: 'head', col: 0, row: 0 }, 'other', 'TITLE');
		assert.match(mismatch.notice, /ds.*other|other.*ds/);
		const head = edited(next, mismatch.edits);
		assert.equal(grid(head).binddataset, 'ds');
		assert.equal(active(head).bands.head[0].attrs.text, 'TITLE');
		const summary = planCellDropBind(head, path, undefined, { band: 'summary', col: 0, row: 0 }, 'ds', 'TOTAL');
		assert.equal(active(edited(head, summary.edits)).bands.summary[0].attrs.text, 'bind:TOTAL');
		assert.throws(() => planCellDropBind(next, path, undefined, { band: 'body', col: 1, row: 0 }, 'ds', 'NAME'), /셀/);
	});

	test('merges and unmerges rectangles in single-pass plans and restores every slot', () => {
		const xml = fixture(format(cols, row + row,
			band(three + '<!-- keep --><Cell row="1"/><Cell row="1" col="1"/><Cell row="1" col="2"/>')));
		const f = active(xml);
		const cells = cellsInRect(f, 'body', { col: 1, row: 1 }, { col: 0, row: 0 });
		assert.equal(mergeProblem(f, 'body', cells), undefined);
		const merged = edited(xml, planMergeCells(xml, path, undefined, 'body', cells));
		assert.deepEqual(coords(merged), [[0, 0, 2, 2], [0, 2, 1, 1], [1, 2, 1, 1]]);
		assert.equal(active(merged).bands.body[0].attrs.text, 'A');
		assert.match(merged, /<!-- keep -->/);
		const split = edited(merged, planUnmergeCells(merged, path, undefined, 'body', active(merged).bands.body));
		assert.deepEqual(coords(split), coords(xml));
		assert.doesNotMatch(split, /rowspan|colspan|col="0"|row="0"/);
	});

	test('rejects L-shaped, duplicate-only and subcell selections', () => {
		const xml = fixture(format(cols, row + row,
			band('<Cell/><Cell col="1"/><Cell row="1"/><Cell col="1" row="1" colspan="2"><Cell/></Cell>')));
		const f = active(xml);
		const cells = f.bands.body;
		assert.throws(() => planMergeCells(xml, path, undefined, 'body', cells.slice(0, 3)), /직사각형/);
		assert.match(mergeProblem(f, 'body', [cells[0], cells[0]]) ?? '', /두/);
		assert.throws(() => planMergeCells(xml, path, undefined, 'body', cells), /하위 셀/);
		assert.throws(() => planUnmergeCells(xml, path, undefined, 'body', cells), /하위 셀/);
		assert.match(unmergeProblem(f, 'body', cells.slice(0, 3)) ?? '', /병합/);
	});

	test('unmerges several selected cells in one insertion and rejects stale selections', () => {
		const xml = fixture(format(cols, row + row,
			band('<Cell colspan="2"/><Cell col="2" rowspan="2"/><Cell row="1" colspan="2"/>')));
		const selected = active(xml).bands.body;
		const plans = planUnmergeCells(xml, path, undefined, 'body', selected.concat(selected[0]));
		assert.equal(plans.filter(edit => edit.start === edit.end).length, 1);
		const split = edited(xml, plans);
		assert.deepEqual(coords(split), [[0, 0, 1, 1], [0, 1, 1, 1], [0, 2, 1, 1],
			[1, 0, 1, 1], [1, 1, 1, 1], [1, 2, 1, 1]]);
		assert.throws(() => planUnmergeCells(split, path, undefined, 'body', selected), /다시 선택/);
	});

	test('copies raw Format XML, changes active format and removes it with default fallback', () => {
		const raw = "<Format id = 'default'>\r\n<!-- keep --><Columns>" + cols + '</Columns><Rows/>' +
			band("<Cell text='original'><Cell text='nested'/></Cell>") + '</Format>';
		const xml = fixture(raw);
		const copy = edited(xml, planAddFormat(xml, path, '복사_1', 'default'));
		assert.ok(copy.includes(raw.replace("'default'", "'복사_1'")));
		const next = edited(copy, planSetFormatId(copy, path, '복사_1'));
		assert.equal(active(next).id, '복사_1');
		const original = edited(next, planDeleteFormat(next, path, '복사_1'));
		assert.equal(active(original).id, 'default');
		assert.doesNotMatch(original, /복사_1/);
		assert.throws(() => planDeleteFormat(original, path, 'default'), /마지막/);
		assert.throws(() => planAddFormat(original, path, 'default'), /이미/);
		assert.throws(() => planAddFormat(original, path, '9-bad'), /이름/);
		const fresh = wrap('<Grid/>');
		const created = edited(fresh, planAddFormat(fresh, path, 'newFormat'));
		assert.equal(active(created).id, 'newFormat');
		assert.equal(active(created).columns.length, 1);
	});
});
