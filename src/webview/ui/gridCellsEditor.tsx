import { useRef, useState, type JSX } from 'react';
import { gridBands, resolveFormat, type GridBand, type GridCellPos, type GridModel } from '../../core/gridModel';
import { isModKey, isUndoRedo } from '../keys';
import { attrValue, cellKey, GridCellsTable, type GridCellDraft, type GridCellsTableProps } from './gridCellsTable';
import { PopupActions, PopupTitle, usePopupWindow } from './popupWindow';

interface GridCellAttrChange {
	pos: GridCellPos;
	attrs: Record<string, string | undefined>;
}

export interface GridCellsEditorProps extends Pick<GridCellsTableProps, 'cellMeta' | 'enums' | 'datasets'> {
	gridId: string;
	model: GridModel;
	formatId: string;
	onFormatChange: (formatId: string) => void;
	onApply: (formatId: string, changes: GridCellAttrChange[]) => boolean;
	onClose: () => void;
}

export function GridCellsEditor(props: GridCellsEditorProps): JSX.Element {
	const format = resolveFormat(props.model, props.formatId);
	return <FormatEditor key={JSON.stringify([props.gridId, props.formatId, format?.id])} {...props} format={format} />;
}

function FormatEditor({ gridId, model, format, onFormatChange, cellMeta, enums, datasets, onApply, onClose }:
	GridCellsEditorProps & { format: ReturnType<typeof resolveFormat> }) {
	const [all, setAll] = useState(false);
	const [draft, setDraft] = useState<GridCellDraft>(() => new Map());
	const history = useRef<{ past: GridCellDraft[]; future: GridCellDraft[]; key?: string }>({ past: [], future: [] });
	const { titleProps, resizeHandles, popupProps } = usePopupWindow({ onClose });
	const change = (next: GridCellDraft, key?: string) => {
		const h = history.current;
		if (!key || key !== h.key) { h.past.push(draft); h.future = []; }
		h.key = key;
		setDraft(next);
	};
	const step = (redo: boolean) => {
		const h = history.current;
		const [from, to] = redo ? [h.future, h.past] : [h.past, h.future];
		const next = from.pop();
		h.key = undefined;
		if (next) { to.push(draft); setDraft(next); }
	};
	const hasSummary = Boolean(format?.bands.summary.length);
	const table = (band: GridBand) => <GridCellsTable key={`${band}:${all}`} band={band} cells={format?.bands[band] ?? []}
		all={all} draft={draft} binddataset={model.binddataset} cellMeta={cellMeta} enums={enums} datasets={datasets}
		change={change} endTyping={() => { history.current.key = undefined; }} />;
	const apply = () => {
		if (!format) { onClose(); return; }
		const changes = gridBands.flatMap(band => format.bands[band].flatMap(cell => {
			const attrs = [...(draft.get(cellKey(cell)) ?? [])].map(([name, value]) => [name, value || undefined] as const)
				.filter(([name, value]) => value !== attrValue(cell, name));
			return attrs.length ? [{ pos: { band, row: cell.row, col: cell.col }, attrs: Object.fromEntries(attrs) }] : [];
		}));
		if (!changes.length || onApply(format.id, changes)) { onClose(); }
	};
	return <dialog {...popupProps} className="popup data-editor grid-cells-editor" aria-label={`${gridId} 셀 속성표`}
		onKeyDown={e => {
			if (isUndoRedo(e.nativeEvent)) {
				e.preventDefault();
				e.stopPropagation();
				step(isModKey(e.nativeEvent, 'y') || e.shiftKey);
			} else { popupProps.onKeyDown(e); }
		}}>
		<PopupTitle titleProps={titleProps} badge="Grid" onClose={onClose}>
			<span className="grid-cells-id" title={gridId}>{gridId}</span><span className="popup-meta">· 셀 속성표</span>
			{model.formats.length > 1 && <select aria-label="Format" value={format?.id} onPointerDown={e => e.stopPropagation()}
				onChange={e => onFormatChange(e.target.value)}>
				{model.formats.map(item => <option key={item.id} value={item.id}>{item.id}</option>)}
			</select>}
		</PopupTitle>
		<div className="grid-cells-sections">
			<section><h3>Head</h3><div className="data-editor-body">{table('head')}</div></section>
			<section><h3>Body</h3><div className="data-editor-body">{table('body')}</div></section>
			{hasSummary && <section><h3>Summary</h3><div className="data-editor-body">{table('summary')}</div></section>}
		</div>
		<PopupActions onClose={onClose} onApply={apply}>
			<label className="actions-hint grid-cells-all"><input type="checkbox" checked={all}
				onChange={e => setAll(e.target.checked)} />모든 속성 보기</label>
		</PopupActions>
		{resizeHandles}
	</dialog>;
}
