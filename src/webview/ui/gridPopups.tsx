import { useDesign } from '../design/designContext';
import { findItem } from '../design/formModel';
import { useEditorStore } from '../store';
import { GridCellsEditor } from './gridCellsEditor';

/** Mounts the Grid cell attribute table when open. */
export function GridPopups() {
	const design = useDesign();
	const enums = useEditorStore(state => state.meta?.enums);
	const {
		form, datasets, cellsEditor, setCellsEditor,
		gridModelFor, activeFormatFor, setGridFormat, applyGridCellsTable, objectForTag,
	} = design;

	const grid = cellsEditor ? findItem(form?.items ?? [], cellsEditor) : undefined;
	const model = grid ? gridModelFor(grid) : undefined;
	const format = grid && model ? activeFormatFor(grid, model) : undefined;

	return grid && model && format && (
		<GridCellsEditor
			key={grid.key}
			gridId={grid.element.id}
			model={model}
			formatId={format.id}
			onFormatChange={id => setGridFormat(grid.key, id)}
			cellMeta={objectForTag('Cell')}
			enums={enums}
			datasets={datasets}
			onApply={(formatId, changes) => applyGridCellsTable(grid.key, formatId, changes)}
			onClose={() => setCellsEditor(undefined)}
		/>
	);
}
