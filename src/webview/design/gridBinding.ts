// Adapted from ForWebsquare5 2d25d28 (src/core/grid.ts).
import { applyPlans, elementRange, insertChildren, planAttributes, replaceChildren } from '../../core/designEdit';
import { gridBands, type GridBand } from '../../core/gridModel';
import { gridBandXml, sectionXml } from '../../core/gridXml';
import type { DatasetSummary } from '../../core/protocol';
import type { TextEditPlan } from '../../core/xfdl';
import { indices } from './components';
import { insertInto, remove } from './datasetTools';

/** Which parts of a Grid a dropped Dataset writes. */
export const gridBindModes = { new: '신규 생성', head: '헤더만 업데이트', body: '바디만 업데이트', all: '모두 업데이트', bind: '바인드만 업데이트' } as const;
export type GridBindMode = keyof typeof gridBindModes;

/** The parts that are written. A new Grid always gets both. */
export function boundBands(mode: GridBindMode, summary: boolean): GridBand[] {
	return gridBands.filter(band => band === 'summary' ? summary : mode === 'new' || mode === 'all' || mode === band);
}

/** The format shown on the canvas, or else the one that the runtime shows first. */
function activeFormat(grid: Element, formatId?: string) {
	const formats = [...grid.querySelectorAll(':scope > Formats > Format')];
	for (const id of [formatId, grid.getAttribute('formatid'), 'default']) {
		const match = formats.find(format => format.id === id);
		if (match) { return match; }
	}
	return formats[0];
}

/** A Row calls the summary band `summ`, and has no band in the body. */
function bandOf(row: Element): string {
	const band = row.getAttribute('band') || 'body';
	return band === 'summ' ? 'summary' : band;
}

const childrenOf = (format: Element | undefined, section: string) => [...format?.querySelector(':scope > ' + section)?.children ?? []];
const bandNode = (format: Element | undefined, band: string) => [...format?.children ?? []].find(node => node.tagName === 'Band' && node.id === band);

/** Whether the body shows something that a new format would replace. */
export function hasGridContent(grid: Element, formatId?: string) {
	return [...bandNode(activeFormat(grid, formatId), 'body')?.children ?? []].some(cell => cell.getAttribute('text') || cell.hasAttribute('expr'));
}

const column = '<Column size="80"/>';
const row = (band: GridBand) => '<Row' + ({ head: ' band="head"', body: '', summary: ' band="summ"' })[band] + ' size="24"/>';

/** One line per column of the Dataset. A body cell that already shows the column keeps its look and its editor. */
function cellsOf(xml: string, band: GridBand, columns: readonly string[], old?: Element) {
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
function planBand(xml: string, format: Element, band: GridBand, columns: readonly string[]): TextEditPlan[] {
	const old = bandNode(format, band);
	const cells = cellsOf(xml, band, columns, old);
	const later: readonly string[] = gridBands.slice(gridBands.indexOf(band) + 1);
	const rows = childrenOf(format, 'Rows');
	const own = rows.filter(node => bandOf(node) === band);
	const nextRow = rows.find(node => later.includes(bandOf(node)));
	const nextBand = later.flatMap(name => bandNode(format, name) ?? [])[0];
	const bandLines = old ? [] : gridBandXml(band, cells);
	return [
		// Every column has one cell now, so the band needs a single row.
		...own.slice(1).flatMap(node => remove(xml, node)),
		...own.length ? [] : nextRow ? insertBefore(xml, nextRow, [row(band)]) : insertInto(xml, format, 'Rows', [row(band)]),
		...old ? replaceChildren(xml, indices(old), 'Band', cells)
			: nextBand ? insertBefore(xml, nextBand, bandLines) : insertChildren(xml, indices(format), 'Format', bandLines),
	];
}

/** Connects a Dataset to a Grid and writes the chosen parts from its columns. */
export function planGridBind(xml: string, grid: Element, dataset: DatasetSummary, mode: GridBindMode, summary: boolean, formatId?: string): TextEditPlan[] {
	const bind = grid.getAttribute('binddataset') === dataset.id ? [] : planAttributes(xml, indices(grid), 'Grid', { binddataset: dataset.id });
	const { columns } = dataset;
	const format = activeFormat(grid, formatId);
	const sizes = childrenOf(format, 'Columns');
	const fresh = mode === 'new' || !sizes.length || !childrenOf(format, 'Rows').length;
	const chosen = boundBands(fresh && mode !== 'bind' ? 'new' : mode, summary);
	if (!chosen.length) {
		return bind;
	}
	if (fresh) {
		const lines = [
			...sectionXml('Columns', columns.map(() => column)),
			...sectionXml('Rows', chosen.map(row)),
			...chosen.flatMap(band => gridBandXml(band, cellsOf(xml, band, columns))),
		];
		return [...bind, ...format ? replaceChildren(xml, indices(format), 'Format', lines)
			: insertInto(xml, grid, 'Formats', sectionXml('Format', lines, ' id="default"'))];
	}
	// Bands share the columns, so one can only go when no other band still uses it.
	const replaced = gridBands.every(band => chosen.includes(band) || !bandNode(format, band));
	const missing = columns.length - sizes.length;
	return [
		...bind,
		...missing > 0 ? insertInto(xml, format!, 'Columns', Array.from({ length: missing }, () => column)) : [],
		...missing < 0 && replaced ? sizes.slice(columns.length).flatMap(node => remove(xml, node)) : [],
		...chosen.flatMap(band => planBand(xml, format!, band, columns)),
	];
}
