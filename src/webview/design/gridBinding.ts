// Adapted from ForWebsquare5 2d25d28 (src/core/grid.ts).
import { applyPlans, elementRange, insertChildren, planAttributes, replaceChildren } from '../../core/designEdit';
import type { DatasetSummary } from '../../core/protocol';
import type { TextEditPlan } from '../../core/xfdl';
import { indices } from './components';
import { insertInto, remove } from './datasetTools';

/** Which parts of a Grid a dropped Dataset writes. */
export const gridBindModes = { new: '신규 생성', head: '헤더만 업데이트', body: '바디만 업데이트', all: '모두 업데이트', bind: '바인드만 업데이트' } as const;
export type GridBindMode = keyof typeof gridBindModes;

const bands = ['head', 'body', 'summary'] as const;
type Band = typeof bands[number];

/** The parts that are written. A new Grid always gets both. */
export function boundBands(mode: GridBindMode, summary: boolean): Band[] {
	return bands.filter(band => band === 'summary' ? summary : mode === 'new' || mode === 'all' || mode === band);
}

/** The format that the runtime shows first. */
export function activeFormat(grid: Element) {
	const formats = [...grid.querySelectorAll(':scope > Formats > Format')];
	return [grid.getAttribute('formatid'), 'default'].flatMap(id => formats.find(format => format.id === id) ?? [])[0] ?? formats.at(0);
}

/** A Row calls the summary band `summ`, and has no band in the body. */
export function bandOf(row: Element): string {
	const band = row.getAttribute('band') || 'body';
	return band === 'summ' ? 'summary' : band;
}

const childrenOf = (format: Element | undefined, section: string) => [...format?.querySelector(':scope > ' + section)?.children ?? []];
const bandNode = (format: Element | undefined, band: string) => [...format?.children ?? []].find(node => node.tagName === 'Band' && node.id === band);

/** Whether the body shows something that a new format would replace. */
export function hasGridContent(grid: Element) {
	return [...bandNode(activeFormat(grid), 'body')?.children ?? []].some(cell => cell.getAttribute('text') || cell.hasAttribute('expr'));
}

const column = '<Column size="80"/>';
const row = (band: Band) => '<Row' + ({ head: ' band="head"', body: '', summary: ' band="summ"' })[band] + ' size="24"/>';
const wrap = (open: string, close: string, lines: string[]) => [open, ...lines.map(line => '  ' + line), close];
const newBand = (band: Band, lines: string[]) => wrap('<Band id="' + band + '">', '</Band>', lines);

/** One line per column of the Dataset. A body cell that already shows the column keeps its look and its editor. */
function cellsOf(xml: string, band: Band, columns: readonly string[], old?: Element) {
	const kept = new Map([...old?.children ?? []].map(cell => [cell.getAttribute('text'), cell]));
	return columns.map((name, index) => {
		const text = { head: name, body: 'bind:' + name, summary: undefined }[band];
		const place = { col: index ? String(index) : undefined, row: undefined, colspan: undefined, rowspan: undefined };
		const cell = band === 'body' ? kept.get('bind:' + name) : undefined;
		const range = cell && elementRange(xml, indices(cell), 'Cell');
		const source = range ? xml.slice(range.start, range.end) : '<Cell/>';
		return applyPlans(source, planAttributes(source, [], 'Cell', range ? place : { col: place.col, text }));
	});
}

function insertBefore(xml: string, node: Element, lines: string[]): TextEditPlan[] {
	const { start } = elementRange(xml, indices(node), node.tagName)!;
	const indent = /[\t ]*$/.exec(xml.slice(0, start))![0];
	const eol = xml.includes('\r\n') ? '\r\n' : '\n';
	return [{ start, end: start, text: lines.map(line => line + eol + indent).join('') }];
}

/** Writes one band into a format that already has columns and rows. */
function planBand(xml: string, format: Element, band: Band, columns: readonly string[]): TextEditPlan[] {
	const old = bandNode(format, band);
	const cells = cellsOf(xml, band, columns, old);
	const later = bands.slice(bands.indexOf(band) + 1);
	const rows = childrenOf(format, 'Rows');
	const own = rows.filter(node => bandOf(node) === band);
	const nextRow = rows.find(node => (later as string[]).includes(bandOf(node)));
	const nextBand = later.flatMap(name => bandNode(format, name) ?? [])[0];
	return [
		// Every column has one cell now, so the band needs a single row.
		...own.slice(1).flatMap(node => remove(xml, node)),
		...own.length ? [] : nextRow ? insertBefore(xml, nextRow, [row(band)]) : insertInto(xml, format, 'Rows', [row(band)]),
		...old ? replaceChildren(xml, indices(old), 'Band', cells)
			: nextBand ? insertBefore(xml, nextBand, newBand(band, cells)) : insertChildren(xml, indices(format), 'Format', newBand(band, cells)),
	];
}

/** Connects a Dataset to a Grid and writes the chosen parts from its columns. */
export function planGridBind(xml: string, grid: Element, dataset: DatasetSummary, mode: GridBindMode, summary: boolean): TextEditPlan[] {
	const bind = grid.getAttribute('binddataset') === dataset.id ? [] : planAttributes(xml, indices(grid), 'Grid', { binddataset: dataset.id });
	const { columns } = dataset;
	const format = activeFormat(grid);
	const sizes = childrenOf(format, 'Columns');
	const fresh = mode === 'new' || !sizes.length || !childrenOf(format, 'Rows').length;
	const chosen = boundBands(fresh && mode !== 'bind' ? 'new' : mode, summary);
	if (!chosen.length) {
		return bind;
	}
	if (fresh) {
		const lines = [
			...wrap('<Columns>', '</Columns>', columns.map(() => column)),
			...wrap('<Rows>', '</Rows>', chosen.map(row)),
			...chosen.flatMap(band => newBand(band, cellsOf(xml, band, columns))),
		];
		return [...bind, ...format ? replaceChildren(xml, indices(format), 'Format', lines)
			: insertInto(xml, grid, 'Formats', wrap('<Format id="default">', '</Format>', lines))];
	}
	// Bands share the columns, so one can only go when no other band still uses it.
	const replaced = bands.every(band => chosen.includes(band) || !bandNode(format, band));
	const missing = columns.length - sizes.length;
	return [
		...bind,
		...missing > 0 ? insertInto(xml, format!, 'Columns', Array.from({ length: missing }, () => column)) : [],
		...missing < 0 && replaced ? sizes.slice(columns.length).flatMap(node => remove(xml, node)) : [],
		...chosen.flatMap(band => planBand(xml, format!, band, columns)),
	];
}
