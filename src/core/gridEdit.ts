import { applyPlans, elementRange, insertChildren, moveElement, planAttributes, removeElement } from './designEdit';
import {
	bandRows, findCellAt, gridBands, resolveFormat, type GridBand, type GridCell, type GridCellPos, type GridColumn, type GridColumnBand, type GridFormat,
} from './gridModel';
import { childPath, gridBandXml, gridCellXml, gridRowXml, insertBandCells, requireFormat, requireGrid, sectionXml } from './gridXml';
import type { TextEditPlan } from './xfdl';

export { planAddFormat, planDeleteFormat, planSetFormatId } from './gridFormats';

function requireColumn(format: GridFormat, index: number): GridColumn {
	const column = format.columns[index];
	if (!column) {
		throw new Error('편집할 열을 찾을 수 없습니다.');
	}
	return column;
}

function requireRow(format: GridFormat, band: GridBand, index: number) {
	const row = bandRows(format, band)[index];
	if (!row) {
		throw new Error('편집할 행을 찾을 수 없습니다.');
	}
	return row;
}

function resizedSize(size: number, minimum: number): string {
	if (!Number.isFinite(size)) {
		throw new Error('유효한 크기를 입력해 주세요.');
	}
	return String(Math.max(minimum, Math.round(size)));
}

export function planColumnResize(xml: string, gridPath: number[], formatId: string | undefined, colIndex: number, width: number): TextEditPlan[] {
	const column = requireColumn(requireFormat(xml, gridPath, formatId), colIndex);
	return planAttributes(xml, column.path, 'Column', { size: resizedSize(width, 20) });
}

export function planRowResize(xml: string, gridPath: number[], formatId: string | undefined, band: GridBand, bandRow: number, height: number): TextEditPlan[] {
	const row = requireRow(requireFormat(xml, gridPath, formatId), band, bandRow);
	const changes: Record<string, string | undefined> = { size: resizedSize(height, 16) };
	if (band === 'body') {
		changes.band = undefined;
	}
	return planAttributes(xml, row.path, 'Row', changes);
}

function propertyFormat(xml: string, gridPath: number[], formatId: string) {
	const format = requireGrid(xml, gridPath).formats.find(format => format.id === formatId);
	if (!format) {
		throw new Error('편집할 Grid 형식을 찾을 수 없습니다.');
	}
	return format;
}

function checkSize(size: string | undefined) {
	if (size !== undefined && (!/^\d+$/.test(size) || !Number.isSafeInteger(Number(size)))) {
		throw new Error('크기는 0 이상의 정수여야 합니다.');
	}
}

const columnBands: readonly GridColumnBand[] = ['left', 'body', 'right'];

function reorderColumn(xml: string, format: GridFormat, colIndex: number, band: GridColumnBand, attrs: Record<string, string | undefined>) {
	const columns = format.columns.map(column => column.index === colIndex ? { ...column, band } : column);
	const rank = (value: GridColumnBand) => columnBands.indexOf(value);
	const remaining = columns.filter(column => column.index !== colIndex);
	if (remaining.some((column, index) => index > 0 && rank(remaining[index - 1].band) > rank(column.band))) {
		throw new Error('열 밴드 순서를 왼쪽, 본문, 오른쪽 순서로 먼저 정리해 주세요.');
	}
	const ordered = [...columns].sort((a, b) => rank(a.band) - rank(b.band));
	const indices = new Map(ordered.map((column, index) => [column.index, index]));
	const target = indices.get(colIndex)!;
	const edits = gridBands.flatMap(rowBand => format.bands[rowBand].flatMap(cell => {
		const last = cell.col + cell.colspan;
		if (last <= Math.min(colIndex, target) || cell.col > Math.max(colIndex, target)) {
			return [];
		}
		const positions = columns.slice(cell.col, last).map(column => indices.get(column.index)!);
		const first = positions.reduce((min, position) => Math.min(min, position), Infinity);
		if (positions.length !== cell.colspan || positions.some(pos => pos >= first + cell.colspan || ordered[pos].band !== ordered[first].band)) {
			throw new Error('병합 셀이 열 밴드 경계를 가로지르거나 나뉘어 열 밴드를 바꿀 수 없습니다.');
		}
		return first === cell.col ? [] : planAttributes(xml, cell.path, 'Cell', { col: first ? String(first) : undefined });
	}));
	const column = format.columns[colIndex];
	const attributes = planAttributes(xml, column.path, 'Column', attrs);
	if (target === colIndex) {
		return [...attributes, ...edits];
	}
	const range = elementRange(xml, column.path, 'Column')!;
	const raw = xml.slice(range.start, range.end);
	const updated = applyPlans(raw, attributes.map(edit => ({ ...edit, start: edit.start - range.start, end: edit.end - range.start })));
	const moved = moveElement(xml, column.path, format.columns[target].path, target < colIndex ? 'before' : 'after');
	return [...edits, ...moved.map(edit => ({ ...edit, text: edit.text.replace(raw, () => updated) }))];
}

export function planUpdateColumn(xml: string, gridPath: number[], formatId: string, colIndex: number, attrs: Record<string, string | undefined>): TextEditPlan[] {
	const format = propertyFormat(xml, gridPath, formatId);
	const column = requireColumn(format, colIndex);
	checkSize(attrs.size);
	if (!Object.hasOwn(attrs, 'band')) {
		return planAttributes(xml, column.path, 'Column', attrs);
	}
	const band = attrs.band || 'body';
	if (band !== 'left' && band !== 'body' && band !== 'right') {
		throw new Error('열 밴드는 left, body, right 중 하나여야 합니다.');
	}
	const changes = { ...attrs, band: band === 'body' ? undefined : band };
	return column.band === band ? planAttributes(xml, column.path, 'Column', changes)
		: reorderColumn(xml, format, colIndex, band, changes);
}

export function planUpdateRow(xml: string, gridPath: number[], formatId: string, rowIndex: number, attrs: Record<string, string | undefined>): TextEditPlan[] {
	const row = propertyFormat(xml, gridPath, formatId).rows[rowIndex];
	if (!row) {
		throw new Error('편집할 행을 찾을 수 없습니다.');
	}
	checkSize(attrs.size);
	return Object.hasOwn(attrs, 'size') ? planAttributes(xml, row.path, 'Row', { size: attrs.size }) : [];
}

export function planUpdateBand(xml: string, gridPath: number[], formatId: string, band: GridBand, attrs: Record<string, string | undefined>): TextEditPlan[] {
	const meta = propertyFormat(xml, gridPath, formatId).bandMeta[band];
	if (!meta) {
		throw new Error('편집할 Grid 밴드를 찾을 수 없습니다.');
	}
	const changes = { ...attrs };
	delete changes.id;
	return planAttributes(xml, meta.path, 'Band', changes);
}

type Axis = 'col' | 'row';

function insertAxisCells(xml: string, format: GridFormat, band: GridBand, axis: Axis, at: number, count: number): TextEditPlan[] {
	const span = axis === 'col' ? 'colspan' : 'rowspan';
	const other = axis === 'col' ? 'row' : 'col';
	const otherSpan = axis === 'col' ? 'rowspan' : 'colspan';
	const covered = new Set<number>();
	const edits: TextEditPlan[] = [];
	for (const cell of format.bands[band]) {
		if (cell[axis] >= at) {
			edits.push(...planAttributes(xml, cell.path, 'Cell', { [axis]: String(cell[axis] + 1) }));
		} else if (cell[axis] + cell[span] > at) {
			edits.push(...planAttributes(xml, cell.path, 'Cell', { [span]: String(cell[span] + 1) }));
			for (let slot = Math.max(0, Math.ceil(cell[other])); slot < Math.min(count, cell[other] + cell[otherSpan]); slot++) {
				covered.add(slot);
			}
		}
	}
	const fresh = Array.from({ length: count }, (_, slot) => slot).flatMap(slot =>
		covered.has(slot) ? [] : gridCellXml(axis === 'col' ? at : slot, axis === 'row' ? at : slot));
	return [...edits, ...insertBandCells(xml, format, band, fresh)];
}

function deletesAt(cell: GridCell, axis: Axis, at: number): boolean {
	return cell[axis] === at && cell[axis === 'col' ? 'colspan' : 'rowspan'] === 1;
}

function ensureRemovable(cells: GridCell[]) {
	if (cells.some(cell => cell.hasSubcell)) {
		throw new Error('하위 셀이 있는 셀은 삭제할 수 없습니다.');
	}
}

function deleteAxisCells(xml: string, cells: GridCell[], axis: Axis, at: number): TextEditPlan[] {
	ensureRemovable(cells.filter(cell => deletesAt(cell, axis, at)));
	const span = axis === 'col' ? 'colspan' : 'rowspan';
	return cells.flatMap(cell => {
		if (deletesAt(cell, axis, at)) {
			return removeElement(xml, cell.path, 'Cell') ?? [];
		}
		if (cell[axis] > at) {
			return planAttributes(xml, cell.path, 'Cell', { [axis]: cell[axis] === 1 ? undefined : String(cell[axis] - 1) });
		}
		if (cell[axis] + cell[span] > at) {
			return planAttributes(xml, cell.path, 'Cell', { [span]: cell[span] === 2 ? undefined : String(cell[span] - 1) });
		}
		return [];
	});
}

export function planInsertColumn(xml: string, gridPath: number[], formatId: string | undefined, atCol: number, side: 'left' | 'right'): TextEditPlan[] {
	const format = requireFormat(xml, gridPath, formatId);
	const column = requireColumn(format, atCol);
	const at = atCol + Number(side === 'right');
	const sameBand = format.columns[at - 1]?.band === format.columns[at]?.band;
	const frozen = column.band !== 'body' && (column.band === side || sameBand);
	const tag = frozen ? `<Column size="80" band="${column.band}"/>` : '<Column size="80"/>';
	const edits = insertChildren(xml, column.path.slice(0, -1), 'Columns', [tag], format.columns[at]?.path.at(-1));
	const newBands: string[] = [];
	for (const band of gridBands) {
		const count = bandRows(format, band).length;
		if (!count) {
			continue;
		}
		if (childPath(xml, format.path, 'Band', band)) {
			edits.push(...insertAxisCells(xml, format, band, 'col', at, count));
		} else {
			newBands.push(...gridBandXml(band, Array.from({ length: count }, (_, row) => gridCellXml(at, row))));
		}
	}
	return [...edits, ...insertChildren(xml, format.path, 'Format', newBands)];
}

export function planDeleteColumn(xml: string, gridPath: number[], formatId: string | undefined, colIndex: number): TextEditPlan[] {
	const format = requireFormat(xml, gridPath, formatId);
	const column = requireColumn(format, colIndex);
	if (format.columns.length <= 1) {
		throw new Error('마지막 열은 삭제할 수 없습니다.');
	}
	const edits = gridBands.flatMap(band => deleteAxisCells(xml, format.bands[band], 'col', colIndex));
	const removal = removeElement(xml, column.path, 'Column');
	return removal ? [...edits, removal] : edits;
}

export function moveColumnProblem(format: GridFormat, colIndex: number, direction: 'left' | 'right'): string | undefined {
	const target = colIndex + (direction === 'left' ? -1 : 1);
	const from = format.columns[colIndex];
	const to = format.columns[target];
	if (!from || !to) {
		return '열을 이 방향으로 이동할 수 없습니다.';
	}
	if (from.band !== to.band) {
		return '서로 다른 열 밴드 사이로 이동할 수 없습니다.';
	}
	const left = Math.min(colIndex, target);
	const right = left + 2;
	if (gridBands.some(band => format.bands[band].some(({ col, colspan }) =>
		colspan > 1 && col < right && col + colspan > left && (col !== left || col + colspan !== right)))) {
		return '이동하려는 열의 경계를 가로지르는 병합 셀이 있습니다.';
	}
}

export function planMoveColumn(xml: string, gridPath: number[], formatId: string | undefined, colIndex: number, direction: 'left' | 'right'): TextEditPlan[] {
	const format = requireFormat(xml, gridPath, formatId);
	const problem = moveColumnProblem(format, colIndex, direction);
	if (problem) {
		throw new Error(problem);
	}
	const target = colIndex + (direction === 'left' ? -1 : 1);
	return [
		...moveElement(xml, format.columns[colIndex].path, format.columns[target].path, direction === 'left' ? 'before' : 'after'),
		...gridBands.flatMap(band => format.bands[band].flatMap(cell => {
			if (cell.colspan !== 1 || (cell.col !== colIndex && cell.col !== target)) {
				return [];
			}
			const col = cell.col === colIndex ? target : colIndex;
			return planAttributes(xml, cell.path, 'Cell', { col: col ? String(col) : undefined });
		})),
	];
}

export function planInsertRow(xml: string, gridPath: number[], formatId: string | undefined, band: GridBand, bandRow: number, side: 'above' | 'below'): TextEditPlan[] {
	const format = requireFormat(xml, gridPath, formatId);
	const row = requireRow(format, band, bandRow);
	const offset = Number(side === 'below');
	const before = format.rows[row.index + offset]?.path.at(-1);
	return [
		...insertChildren(xml, row.path.slice(0, -1), 'Rows', [gridRowXml(band)], before),
		...insertAxisCells(xml, format, band, 'row', bandRow + offset, format.columns.length),
	];
}

export function planDeleteRow(xml: string, gridPath: number[], formatId: string | undefined, band: GridBand, bandRow: number): TextEditPlan[] {
	const format = requireFormat(xml, gridPath, formatId);
	const row = requireRow(format, band, bandRow);
	if (format.rows.length <= 1) {
		throw new Error('마지막 행은 삭제할 수 없습니다.');
	}
	const rowEdit = removeElement(xml, row.path, 'Row');
	const edits = rowEdit ? [rowEdit] : [];
	if (bandRows(format, band).length > 1) {
		return [...edits, ...deleteAxisCells(xml, format.bands[band], 'row', bandRow)];
	}
	ensureRemovable(format.bands[band]);
	const bandPath = childPath(xml, format.path, 'Band', band);
	const bandEdit = bandPath && removeElement(xml, bandPath, 'Band');
	return bandEdit ? [...edits, bandEdit] : edits;
}

export function planAddBand(xml: string, gridPath: number[], formatId: string | undefined, band: GridBand): TextEditPlan[] {
	const format = requireFormat(xml, gridPath, formatId);
	if (bandRows(format, band).length) {
		throw new Error('이 밴드에 이미 행이 있습니다.');
	}
	if (!format.columns.length) {
		throw new Error('밴드를 추가하려면 열이 한 개 이상 필요합니다.');
	}
	const rows = childPath(xml, format.path, 'Rows');
	const next = format.rows.find(row => gridBands.indexOf(row.band) > gridBands.indexOf(band));
	const cells = format.columns.flatMap(({ index }) =>
		findCellAt(format, band, index, 0) ? [] : gridCellXml(index, 0));
	if (rows) {
		return [
			...insertChildren(xml, rows, 'Rows', [gridRowXml(band)], next?.path.at(-1)),
			...insertBandCells(xml, format, band, cells),
		];
	}
	const firstBand = childPath(xml, format.path, 'Band');
	const rowLines = sectionXml('Rows', [gridRowXml(band)]);
	if (!firstBand) {
		return insertChildren(xml, format.path, 'Format', [...rowLines, ...gridBandXml(band, cells)]);
	}
	return [
		...insertChildren(xml, format.path, 'Format', rowLines, firstBand.at(-1)),
		...insertBandCells(xml, format, band, cells),
	];
}

export function planCellDropBind(
	xml: string, gridPath: number[], formatId: string | undefined, pos: GridCellPos, datasetId: string, columnId: string,
): { edits: TextEditPlan[]; notice: string } {
	const model = requireGrid(xml, gridPath);
	const format = resolveFormat(model, formatId);
	const { band, row, col } = pos;
	const cell = format?.bands[band].find(cell => cell.row === row && cell.col === col);
	if (!cell) {
		throw new Error('바인딩할 셀을 찾을 수 없습니다.');
	}
	const edits = planAttributes(xml, cell.path, 'Cell', { text: band === 'head' ? columnId : `bind:${columnId}` });
	if (!model.binddataset) {
		edits.push(...planAttributes(xml, gridPath, 'Grid', { binddataset: datasetId }));
	}
	const notice = model.binddataset && model.binddataset !== datasetId
		? `Grid는 Dataset ${model.binddataset}에 연결되어 있습니다. 놓은 열은 Dataset ${datasetId}에 속합니다.`
		: '';
	return { edits, notice };
}
