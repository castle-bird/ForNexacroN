// Adapted from ForWebsquare5 2d25d28 (src/webview/ui/dataEditor.tsx).
import { columnsOf, datasetNodes, memberIdProblem } from '../design/datasetTools';
import { useDesign } from '../design/designContext';
import { CellInput } from './datasetCell';
import { DatasetColumns } from './datasetColumns';
import { DatasetRows } from './datasetRows';
import { PopupTitle, usePopupWindow } from './popupWindow';

/** The window of the Dataset that is open, if any. The canvas stays usable behind it. */
export function DatasetPopup() {
	const { form, editing } = useDesign();
	const dataset = form && editing !== undefined ? datasetNodes(form.element).at(editing) : undefined;
	return dataset && <DatasetWindow key={editing} dataset={dataset} form={form!.element} />;
}

function DatasetWindow({ dataset, form }: { dataset: Element; form: Element }) {
	const { setEditing, renameDataset, removeDataset } = useDesign();
	const close = () => setEditing(undefined);
	const { titleProps, resizeHandles, popupProps } = usePopupWindow({ onClose: close });
	return (
		<dialog {...popupProps} className="popup data-editor dataset-editor" aria-label="Dataset 편집">
			<PopupTitle titleProps={titleProps} badge="Dataset" onClose={close}>
				<CellInput className="data-editor-id" label="Dataset ID" value={dataset.id} validate={id => memberIdProblem(form, id)}
					commit={id => renameDataset(dataset, undefined, id)} onPointerDown={event => event.stopPropagation()} />
				<span className="popup-meta">컬럼 {columnsOf(dataset).length} · 행 {dataset.querySelectorAll(':scope > Rows > Row').length}</span>
			</PopupTitle>
			<div className="dataset-sections">
				<DatasetColumns dataset={dataset} />
				<DatasetRows dataset={dataset} />
			</div>
			<div className="data-editor-actions">
				<button type="button" className="btn-tool dataset-delete" onClick={() => removeDataset(dataset)}>
					<span className="codicon codicon-trash" aria-hidden="true" />Dataset 삭제
				</button>
				<span className="actions-hint">변경 즉시 반영 · Ctrl+Z 되돌리기</span>
				<button type="button" className="btn btn-secondary" onClick={close}>닫기</button>
			</div>
			{resizeHandles}
		</dialog>
	);
}
