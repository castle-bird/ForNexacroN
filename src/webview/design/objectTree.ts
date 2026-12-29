import type { DatasetSummary } from '../../core/protocol';
import type { TreeNode } from '../../core/treeFilter';
import { columnsOf, datasetNodes, rowsOf } from './datasetTools';

/** Drag data type of a column. The value is the Dataset ID and the column ID. */
export const COLUMN_MIME = 'application/x-fnx-column';
/** Drag data type of a whole Dataset. The value is its ID. */
export const DATASET_MIME = 'application/x-fnx-dataset';

export interface ObjectNode extends TreeNode {
	id: string;
	detail: string;
	/** Tooltip: what the row can do. */
	hint: string;
	/** Missing on application Datasets, which are in another file. */
	element?: Element;
	/** The form Dataset that the row belongs to. */
	dataset?: Element;
	/** Dataset ID, when the Dataset or the column can be dropped on the canvas. */
	bindable?: string;
	children: ObjectNode[];
}

const dragHint = '컴포넌트로 끌어 놓으면 바인딩됩니다';
const datasetHint = 'Grid로 끌어 놓으면 연결됩니다';

function formDataset(element: Element): ObjectNode {
	const key = 'form/' + element.id;
	const columns = columnsOf(element);
	return {
		key, type: 'Dataset', id: element.id, element, dataset: element, bindable: element.id, hint: '더블클릭하면 편집 창이 열리고, ' + datasetHint,
		detail: `${columns.length}열 · ${rowsOf(element).length}행`,
		children: columns.map(column => ({
			key: key + '/' + column.id, type: column.tagName, id: column.id, detail: column.getAttribute('type') ?? '',
			element: column, dataset: element, bindable: element.id, hint: dragHint, children: [],
		})),
	};
}

/** Datasets of the application, which every form can use. */
function globalDatasets(globals: readonly DatasetSummary[], own: readonly string[]): ObjectNode {
	const hint = '애플리케이션 전역 Dataset (읽기 전용)';
	return {
		key: 'global', type: 'Global', id: '전역 Dataset', detail: String(globals.length), hint,
		children: globals.map(({ id, columns }) => {
			// A form Dataset with the same ID hides the application one, so its columns cannot be bound.
			const hidden = own.includes(id);
			return {
				key: 'global/' + id, type: 'Dataset', id, detail: columns.length + '열', bindable: hidden ? undefined : id,
				hint: hidden ? hint : hint + ' · ' + datasetHint,
				children: columns.map(column => ({
					key: `global/${id}/${column}`, type: 'Column', id: column, detail: '', bindable: hidden ? undefined : id,
					hint: hidden ? '같은 ID의 폼 Dataset이 있어 바인딩할 수 없습니다' : dragHint, children: [],
				})),
			};
		}),
	};
}

/** The objects of the Form, followed by the Datasets of the application. */
export function objectTree(form: Element, globals: readonly DatasetSummary[]): ObjectNode[] {
	const datasets = datasetNodes(form);
	const others = [...form.querySelectorAll(':scope > Objects > :not(Dataset)')];
	return [
		...datasets.map(formDataset),
		...others.map((element, index) => ({
			key: 'object/' + (element.id || index), type: element.tagName, id: element.id || element.tagName, detail: element.tagName,
			element, hint: '읽기 전용 오브젝트', children: [],
		})),
		...globals.length ? [globalDatasets(globals, datasets.map(({ id }) => id))] : [],
	];
}
