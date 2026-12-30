import { extractFormatsXml } from '../../core/gridModel';
import { indices } from '../design/components';
import { useDesign } from '../design/designContext';
import { findItem } from '../design/formModel';
import { useEditorStore } from '../store';
import { GridCellsEditor } from './gridCellsEditor';
import { GridContentsEditor } from './gridContentsEditor';

/** Mounts the windows that edit a Grid: its cell attribute table and the Grid Contents Editor. */
export function GridPopups() {
	const { cellsEditor, contentsEditor } = useDesign();
	return <>{cellsEditor && <CellsPopup key={'cells ' + cellsEditor} gridKey={cellsEditor} />}{contentsEditor && <ContentsPopup key={'contents ' + contentsEditor} gridKey={contentsEditor} />}</>;
}

function useGrid(gridKey: string) {
	const design = useDesign();
	const enums = useEditorStore(state => state.meta?.enums);
	const grid = findItem(design.form?.items ?? [], gridKey);
	const model = grid && design.gridModelFor(grid);
	return { design, enums, grid, model, format: grid && model ? design.activeFormatFor(grid, model) : undefined };
}

function CellsPopup({ gridKey }: { gridKey: string }) {
	const { design, enums, grid, model, format } = useGrid(gridKey);
	return grid && model && format && (
		<GridCellsEditor
			gridId={grid.element.id}
			model={model}
			formatId={format.id}
			onFormatChange={id => design.setGridFormat(grid.key, id)}
			cellMeta={design.objectForTag('Cell')}
			enums={enums}
			datasets={design.datasets}
			onApply={(formatId, changes) => design.applyGridCellsTable(grid.key, formatId, changes)}
			onClose={() => design.setCellsEditor(undefined)}
		/>
	);
}

function ContentsPopup({ gridKey }: { gridKey: string }) {
	const { design, enums, grid, model, format } = useGrid(gridKey);
	const { objectForTag } = design;
	return grid && model && (
		<GridContentsEditor
			gridId={grid.element.id}
			gridWidth={grid.rect.width}
			gridHeight={grid.rect.height}
			initialFormatsXml={extractFormatsXml(design.xml, indices(grid.element))}
			initialFormatId={format?.id}
			defaultFormatId={model.formatid}
			binddataset={model.binddataset}
			datasets={design.datasets}
			enums={enums}
			metaObjects={{ Cell: objectForTag('Cell'), Column: objectForTag('Column'), Row: objectForTag('Row'), Band: objectForTag('Band') }}
			onApply={(formatsXml, formatid, binddataset) => design.applyGridFormats(grid.key, formatsXml, formatid, binddataset)}
			onClose={() => design.setContentsEditor(undefined)}
		/>
	);
}
