import { notify, notifyError } from '../store';
import { codeNotice, columnsOf, datasetNodes, idProblem, memberIdProblem, newColumn, newDataset, references, remove, renameData, storedCells } from './datasetTools';
import type { DesignModel } from './useDesignModel';

/** Edits of whole Datasets and columns, shared by the Objects tree and the Dataset window. */
export function datasetCommands({ xml, form, apply, editing, setEditing }: DesignModel) {
	/** Adds a Dataset and opens it. */
	function addDataset() {
		if (form && apply(newDataset(xml, form.element))) {
			setEditing(datasetNodes(form.element).length);
		}
	}

	function addColumn(dataset: Element) {
		return apply(newColumn(xml, dataset));
	}

	/** Renames a Dataset, or one of its columns, together with everything that points at it. */
	function renameDataset(dataset: Element, column: Element | undefined, id: string) {
		if (!form) {
			return false;
		}
		const problem = column ? idProblem(id, columnsOf(dataset).map(({ id }) => id)) : memberIdProblem(form.element, id);
		if (problem) {
			notify(problem, true);
			return false;
		}
		try {
			const { edits, notice } = renameData(xml, form.element, dataset, column, id);
			if (!apply(edits)) {
				return false;
			}
			notify(notice);
			return true;
		} catch (error) {
			notifyError(error, 'ID를 바꿀 수 없습니다.');
			return false;
		}
	}

	/** Deletes a Dataset, or one of its columns with its values, unless something still uses it. */
	function removeDataset(dataset: Element, column?: Element) {
		if (!form) {
			return false;
		}
		const target = column ?? dataset;
		const users = references(form.element, dataset.id, column?.id)
			.map(({ element }) => element.getAttribute('compid') || element.closest('[binddataset]')?.id || element.id);
		if (users.length) {
			notify([...new Set(users)].join(', ') + '에서 ' + target.id + '을(를) 사용 중입니다. 바인딩을 먼저 해제해 주세요.', true);
			return false;
		}
		const index = datasetNodes(form.element).indexOf(dataset);
		const cells = column ? storedCells(dataset, column.id) : [];
		if (!apply([target, ...cells].flatMap(node => remove(xml, node)))) {
			return false;
		}
		notify(codeNotice(form.element, target.id));
		if (!column && editing !== undefined && index <= editing) {
			setEditing(index === editing ? undefined : editing - 1);
		}
		return true;
	}

	return { addDataset, addColumn, renameDataset, removeDataset };
}
