import { useState } from 'react';
import { resolveFormat, type GridModel } from '../../core/gridModel';
import { ToolButton } from '../ui/toolButton';
import type { Component } from './components';
import { useDesign } from './designContext';

/** Formats of the selected Grid, shown above the canvas. */
export function GridBar() {
	const { selection, gridModelFor } = useDesign();
	const grid = selection.length === 1 && selection[0].element.tagName === 'Grid' ? selection[0] : undefined;
	const model = grid && gridModelFor(grid);
	return grid && model && <FormatControls key={grid.key} grid={grid} model={model} />;
}

function newFormatId({ formats }: GridModel) {
	let n = 1;
	while (formats.some(({ id }) => id === 'format' + n)) {
		n++;
	}
	return 'format' + n;
}

function FormatControls({ grid, model }: { grid: Component; model: GridModel }) {
	const design = useDesign();
	/** ID of the format that is being added. */
	const [adding, setAdding] = useState<string>();
	const { formats, formatid } = model;
	const format = design.activeFormatFor(grid, model);
	const isDefault = formatid ? format?.id === formatid : format === undefined || format.id === resolveFormat(model)?.id;
	return (
		<div className="grid-bar" role="toolbar" aria-label="Grid">
			<span className="grid-bar-label">Format</span>
			<select aria-label="Grid Format" title="편집할 Format" value={format?.id ?? ''} disabled={!formats.length}
				onChange={event => design.setGridFormat(grid.key, event.target.value)}>
				{formats.map(({ id }, index) => <option key={index} value={id}>{id}</option>)}
			</select>
			{adding !== undefined && (
				<input type="text" autoFocus className="grid-format-id" aria-label="새 Format ID" title="Enter로 추가, Esc로 취소합니다." spellCheck={false}
					value={adding} onChange={event => setAdding(event.target.value)} onFocus={event => event.currentTarget.select()}
					onKeyDown={event => {
						event.stopPropagation();
						if (event.key === 'Escape') {
							setAdding(undefined);
						} else if (event.key === 'Enter' && !event.nativeEvent.isComposing && design.addGridFormat(grid, adding.trim())) {
							setAdding(undefined);
						}
					}} />
			)}
			<button type="button" className="icon codicon codicon-add" title="Format 추가" aria-label="Format 추가" aria-expanded={adding !== undefined}
				onClick={() => setAdding(adding === undefined ? newFormatId(model) : undefined)} />
			<button type="button" className="icon codicon codicon-trash" title="Format 삭제" aria-label="Format 삭제" disabled={formats.length <= 1}
				onClick={() => format && design.deleteGridFormat(grid, format.id)} />
			<button type="button" className={'icon codicon codicon-' + (isDefault ? 'pinned' : 'pin')} title="기본 Format으로 지정" aria-label="기본 Format으로 지정"
				disabled={isDefault} onClick={() => format && design.setGridDefaultFormat(grid, format.id)} />
			<ToolButton icon="table" label="셀 속성표" disabled={!format} onClick={() => design.setCellsEditor(grid.key)} />
			<ToolButton icon="edit" label="Grid 편집" onClick={() => design.setContentsEditor(grid.key)} />
		</div>
	);
}
