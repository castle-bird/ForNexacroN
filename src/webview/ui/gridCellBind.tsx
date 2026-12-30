import { gridBands, type GridCell, type GridFormat } from '../../core/gridModel';
import { cellStart } from '../design/gridCellTools';
import { mixedValue, type CellContext, type Target } from '../design/propertyModel';
import type { KvGroup, KvRow } from './kvTable';
import { ListCell } from './listCell';
import { ValueCell } from './valueCell';

/** Name of a cell in the inspector. */
export const cellName = ({ band, row, col }: GridCell) => `${band} (${row}, ${col})`;

/** What the selected Grid cells show, and the list Dataset of their combos. */
export function cellBindGroup(targets: Target[], { band, bindColumns, datasets }: CellContext, change: (values: Record<string, string | undefined>) => void): KvGroup {
	const read = (name: string) => {
		const values = new Set(targets.map(({ attrs }) => attrs[name] ?? ''));
		return { mixed: values.size > 1, value: values.size === 1 ? [...values][0] : '' };
	};
	const row = (name: string, attr: string, options?: string[], list = true): KvRow => {
		const { mixed, value } = read(attr);
		const shared = { label: name, value, placeholder: mixed ? mixedValue : undefined, commit: (next: string) => change({ [attr]: next || undefined }) };
		return {
			name, text: value, set: mixed || !!value,
			description: targets[0].object?.properties.find(property => property.name === attr)?.description,
			cell: list ? <ListCell {...shared} optional options={options ?? []} /> : <ValueCell {...shared} options={options} />,
		};
	};
	const comboColumns = datasets.find(({ id }) => id === read('combodataset').value)?.columns;
	return {
		name: '셀 바인딩',
		rows: [
			row('컬럼 (text)', 'text', band !== 'head' && bindColumns.length ? bindColumns.map(column => 'bind:' + column) : undefined, false),
			row('combodataset', 'combodataset', datasets.map(({ id }) => id)),
			row('combocodecol', 'combocodecol', comboColumns),
			row('combodatacol', 'combodatacol', comboColumns),
		],
	};
}

/** Every cell of a format that shows a column or has a list Dataset. */
export function boundCellsGroup(format: GridFormat, pick: (cell: GridCell) => void): KvGroup {
	const rows = gridBands.flatMap(band => format.bands[band]).flatMap((cell): KvRow[] => {
		const { text = '', combodataset } = cell.attrs;
		const shown = [text.startsWith('bind:') && text.slice(5), combodataset && 'combo: ' + combodataset].filter(Boolean).join(' · ');
		// A cell written twice at the same place is only shown once.
		if (!shown || cellStart(format, cell) !== cell) {
			return [];
		}
		const name = cellName(cell);
		return [{
			name, text: shown, set: true,
			cell: <button type="button" className="value cell-link" title={shown + ' — 셀 선택'} aria-label={name + ' 선택'} onClick={() => pick(cell)}>{shown}</button>,
		}];
	});
	return { name: '셀 바인딩 목록', rows };
}
