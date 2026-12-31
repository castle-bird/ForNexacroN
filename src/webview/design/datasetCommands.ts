import { datasetId } from '../../core/datasetId';
import { planAttributes } from '../../core/designEdit';
import { notify, notifyError } from '../store';
import { indices, listFields, type Component } from './components';
import {
	codeNotice, columnsOf, datasetNodes, datasetOwner, idProblem, innerDataset, memberIdProblem, newColumn, newDataset, newInnerDataset, references, remove, renameData, storedCells,
} from './datasetTools';
import { datasetFields } from './propertyModel';
import type { DesignModel } from './useDesignModel';

/** Edits of whole Datasets and columns, shared by the Objects tree and the Dataset window. */
export function datasetCommands({ xml, form, apply, openDataset, objectFor }: DesignModel) {
	/** The attributes that connect a component to its list. The optional columns of a Menu are left to the user. */
	const listAttributes = (element: Element) => {
		const [dataset, ...columns] = datasetFields(element.tagName, objectFor(element));
		return dataset === 'innerdataset' ? [dataset, ...listFields[element.tagName]?.columns ?? columns] : [];
	};
	const hasList = (item: Component) => Boolean(innerDataset(item.element)) || listAttributes(item.element).length > 0;

	/** Adds a Dataset and opens it. */
	function addDataset() {
		const added = form && newDataset(xml, form.element);
		if (added && apply(added.edits)) {
			openDataset(added.id);
		}
	}

	/** Opens the list of a Combo, Radio, ... and writes an empty one inside the component when it has none. */
	function editList(item: Component) {
		const { element, key } = item;
		const inner = innerDataset(element);
		const bound = datasetId(element.getAttribute('innerdataset'));
		if (inner) {
			openDataset(inner.id, key);
		} else if (!bound) {
			if (apply(newInnerDataset(xml, element, listAttributes(element)))) {
				openDataset('innerdataset', key);
			}
		} else if (form && datasetNodes(form.element).some(node => node.id === bound)) {
			openDataset(bound);
		} else {
			notify(bound + '은(는) 이 화면에서 편집할 수 없는 Dataset입니다.', true);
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
		const owner = datasetOwner(dataset);
		if (owner && !column) {
			const ids = columnsOf(dataset).map(({ id }) => id);
			const columns = [...owner.attributes].filter(({ name, value }) => /column$/.test(name) && ids.includes(value)).map(({ name }) => name);
			const links = [...references(form.element, dataset).map(({ name }) => name), ...listAttributes(owner).slice(1), ...columns];
			return apply([...planAttributes(xml, indices(owner), owner.tagName, Object.fromEntries(links.map(name => [name, undefined]))), ...remove(xml, dataset)]);
		}
		const users = references(form.element, dataset, column?.id)
			.map(({ element }) => element.getAttribute('compid') || element.closest('[binddataset]')?.id || element.id);
		if (users.length) {
			notify([...new Set(users)].join(', ') + '에서 ' + target.id + '을(를) 사용 중입니다. 바인딩을 먼저 해제해 주세요.', true);
			return false;
		}
		const cells = column ? storedCells(dataset, column.id) : [];
		if (!apply([target, ...cells].flatMap(node => remove(xml, node)))) {
			return false;
		}
		notify(codeNotice(form.element, target.id));
		return true;
	}

	return { addDataset, editList, hasList, addColumn, renameDataset, removeDataset };
}
