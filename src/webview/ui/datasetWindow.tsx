// Adapted from ForWebsquare5 2d25d28 (src/webview/ui/dataEditor.tsx).
import { columnsOf, datasetNodes, datasetOwner, innerDataset, memberIdProblem, rowsOf } from '../design/datasetTools';
import { useDesign } from '../design/designContext';
import { findItem } from '../design/formModel';
import { CellInput } from './datasetCell';
import { DatasetColumns } from './datasetColumns';
import { DatasetRows } from './datasetRows';
import { PopupTitle, usePopupWindow } from './popupWindow';
import { ToolButton } from './toolButton';

/** The window of the Dataset that is open, if any. The canvas stays usable behind it. */
export function DatasetPopup() {
	const { form, opened } = useDesign();
	const dataset = form && opened && (opened.owner ? innerDataset(findItem(form.items, opened.owner)?.element)
		: datasetNodes(form.element).find(node => node.id === opened.id));
	return dataset && <DatasetWindow key={opened.time} dataset={dataset} form={form!.element} />;
}

function DatasetWindow({ dataset, form }: { dataset: Element; form: Element }) {
	const { openDataset, renameDataset, removeDataset } = useDesign();
	const close = () => openDataset();
	const owner = datasetOwner(dataset);
	const name = owner ? '목록' : 'Dataset';
	const { titleProps, resizeHandles, popupProps } = usePopupWindow({ onClose: close });
	return (
		<dialog {...popupProps} className="popup data-editor dataset-editor" aria-label={name + ' 편집'}>
			<PopupTitle titleProps={titleProps} badge={name} onClose={close}>
				{owner ? <strong>{owner.id}</strong> : (
					<CellInput className="data-editor-id" label="Dataset ID" value={dataset.id} validate={id => memberIdProblem(form, id)}
						commit={id => renameDataset(dataset, undefined, id)} onPointerDown={event => event.stopPropagation()} />
				)}
				<span className="popup-meta">컬럼 {columnsOf(dataset).length} · 행 {rowsOf(dataset).length}</span>
			</PopupTitle>
			<div className="dataset-sections">
				<DatasetColumns dataset={dataset} />
				<DatasetRows dataset={dataset} />
			</div>
			<div className="data-editor-actions">
				<ToolButton icon="trash" label={name + ' 삭제'} className="dataset-delete" onClick={() => removeDataset(dataset)} />
				<span className="actions-hint">변경 즉시 반영 · Ctrl+Z 되돌리기</span>
				<button type="button" className="btn btn-secondary" onClick={close}>닫기</button>
			</div>
			{resizeHandles}
		</dialog>
	);
}
