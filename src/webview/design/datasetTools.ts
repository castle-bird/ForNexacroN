import { datasetId } from '../../core/datasetId';
import { insertChildren, planAttributes, planText, removeElement } from '../../core/designEdit';
import type { DatasetSummary } from '../../core/protocol';
import { renameInScript } from '../../core/idRename';
import { extractScriptBlock, scriptOffsetToXml, type TextEditPlan } from '../../core/xfdl';
import { indices, valueProperty, type Component } from './components';

const identifier = /^[\p{L}_][\p{L}\p{N}_]*$/u;

export function datasetNodes(form: Element) {
	return [...form.querySelectorAll(':scope > Objects > Dataset')];
}

/** Dataset written inside a component that uses it, such as the items of a Combo. A component can leave one unused. */
export function innerDataset(element: Element | undefined) {
	const id = datasetId(element?.getAttribute('innerdataset'));
	return id ? [...element!.children].find(node => node.tagName === 'Dataset' && node.id === id) : undefined;
}

/** The component that a Dataset belongs to. A Dataset of the Form or of a Div has none. */
export function datasetOwner(dataset: Element) {
	return dataset.parentElement?.tagName === 'Objects' ? undefined : dataset.parentElement ?? undefined;
}

export function rowsOf(dataset: Element) {
	return [...dataset.querySelectorAll(':scope > Rows > Row')];
}

export function columnsOf(dataset: Element) {
	return [...dataset.querySelectorAll(':scope > ColumnInfo > Column, :scope > ColumnInfo > ConstColumn')];
}

// A form Dataset hides an application Dataset with the same ID.
export function datasetsOf(form: Element, globals: readonly DatasetSummary[] = []): DatasetSummary[] {
	const local = datasetNodes(form).map(node => ({ id: node.id, columns: columnsOf(node).map(column => column.id) }));
	return [...local, ...globals.filter(item => !local.some(other => other.id === item.id))];
}

/** The Datasets that a component can name. Its own list wins over one of the Form with the same ID. */
export function datasetsFor(element: Element, datasets: readonly DatasetSummary[]): readonly DatasetSummary[] {
	const inner = innerDataset(element);
	return inner ? [{ id: inner.id, columns: columnsOf(inner).map(({ id }) => id) }, ...datasets.filter(({ id }) => id !== inner.id)] : datasets;
}

// Components, Objects and BindItems are all members of the same Form.
function memberIds(owner: Element) {
	return new Set([...owner.querySelectorAll(':scope > Layouts > Layout > *, :scope > Objects > *, :scope > Bind > *')]
		.map(node => node.id));
}

export function idProblem(id: string, taken: Iterable<string>) {
	if (!identifier.test(id)) {
		return 'ID는 문자 또는 밑줄로 시작하고 문자, 숫자, 밑줄만 사용할 수 있습니다.';
	}
	return new Set(taken).has(id) ? '이미 사용 중인 ID입니다.' : undefined;
}

export function memberIdProblem(owner: Element, id: string) {
	return idProblem(id, memberIds(owner));
}

function nextId(prefix: string, used: Set<string>, pad = 1) {
	let n = 0;
	while (used.has(prefix + String(n).padStart(pad, '0'))) {
		n++;
	}
	return prefix + String(n).padStart(pad, '0');
}

export function insertInto(xml: string, parent: Element, section: string, lines: string[]): TextEditPlan[] {
	const target = parent.querySelector(':scope > ' + section);
	return target
		? insertChildren(xml, indices(target), section, lines)
		: insertChildren(xml, indices(parent), parent.tagName,
			['<' + section + '>', ...lines.map(line => '  ' + line), '</' + section + '>']);
}

export function newDataset(xml: string, form: Element) {
	const id = nextId('Dataset', memberIds(form), 2);
	return { id, edits: insertInto(xml, form, 'Objects', ['<Dataset id="' + id + '">', '  <ColumnInfo/>', '</Dataset>']) };
}

/** Edits that put an empty list inside a component and connect its columns by name, as Studio does. A list that is there but not used is connected again. */
export function newInnerDataset(xml: string, element: Element, fields: readonly string[]) {
	const [dataset, ...columns] = fields;
	const unused = [...element.children].find(node => node.tagName === 'Dataset' && node.id);
	if (unused) {
		const known = columnsOf(unused).map(({ id }) => id);
		return planAttributes(xml, indices(element), element.tagName, { [dataset]: unused.id, ...Object.fromEntries(columns.filter(name => known.includes(name)).map(name => [name, name])) });
	}
	return [
		...planAttributes(xml, indices(element), element.tagName, { [dataset]: dataset, ...Object.fromEntries(columns.map(name => [name, name])) }),
		...insertChildren(xml, indices(element), element.tagName, [
			`<Dataset id="${dataset}">`, '  <ColumnInfo>',
			...columns.map(name => `    <Column id="${name}" size="256"/>`), '  </ColumnInfo>', '</Dataset>',
		]),
	];
}

export function newColumn(xml: string, dataset: Element) {
	const id = nextId('Column', new Set(columnsOf(dataset).map(column => column.id)));
	return insertInto(xml, dataset, 'ColumnInfo', ['<Column id="' + id + '" type="STRING" size="256"/>']);
}

export function newRow(xml: string, dataset: Element) {
	return insertInto(xml, dataset, 'Rows', ['<Row/>']);
}

export function newBind(xml: string, form: Element, values: { compid: string; propid: string; datasetid: string; columnid: string }) {
	const attrs = Object.entries({ id: nextId('item', memberIds(form)), ...values })
		.map(([name, value]) => ' ' + name + '="' + value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;') + '"');
	return insertInto(xml, form, 'Bind', ['<BindItem' + attrs.join('') + '/>']);
}

// Connect a dropped column. A property holds one binding, so an existing one is redirected.
export function dropColumn(xml: string, form: Element, item: Component, datasetid: string, columnid: string) {
	const propid = valueProperty(item.element.tagName);
	if (!propid) {
		return;
	}
	const compid = item.path;
	const bound = [...form.querySelectorAll(':scope > Bind > BindItem')]
		.find(node => node.getAttribute('compid') === compid && node.getAttribute('propid') === propid);
	if (!bound) {
		return { edits: newBind(xml, form, { compid, propid, datasetid, columnid }), notice: '' };
	}
	const before = (bound.getAttribute('datasetid') ?? '') + '.' + (bound.getAttribute('columnid') ?? '');
	const after = datasetid + '.' + columnid;
	if (before === after) {
		return { edits: [], notice: '' };
	}
	return {
		edits: planAttributes(xml, indices(bound), 'BindItem', { datasetid, columnid }),
		notice: item.element.id + '의 ' + propid + ' 바인딩을 ' + before + '에서 ' + after + '(으)로 바꿨습니다. Ctrl+Z로 되돌릴 수 있습니다.',
	};
}

function encodeCellText(value: string) {
	return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function cellOf(row: Element, column: string) {
	return [...row.children].find(node => node.tagName === 'Col' && node.id === column);
}

export function setCell(xml: string, row: Element, column: string, value: string): TextEditPlan[] {
	const cell = cellOf(row, column);
	if (!cell) {
		return value ? insertChildren(xml, indices(row), 'Row', ['<Col id="' + column + '">' + encodeCellText(value) + '</Col>']) : [];
	}
	return value ? planText(xml, indices(cell), 'Col', value) : remove(xml, cell);
}

/** A cell with a comment or several parts. Writing its value would drop the rest, so only Source can change it. */
export function mixedCell(cell?: Element) {
	return Boolean(cell && (cell.childNodes.length > 1 || [...cell.childNodes].some(node => !(node instanceof Text))));
}

/** Edits that write a table into the rows of a Dataset, adding the rows it does not have. Throws when it does not fit. */
export function pasteCells(xml: string, dataset: Element, startRow: number, startColumn: number, table: readonly (readonly string[])[]): TextEditPlan[] {
	const rows = rowsOf(dataset);
	const fields = columnsOf(dataset).filter(column => column.tagName === 'Column').slice(startColumn).map(column => column.id);
	if (table.some(values => values.length > fields.length)) {
		throw new Error('붙여 넣을 표가 남은 컬럼보다 넓습니다. 컬럼을 먼저 추가해 주세요.');
	}
	const col = (value: string, index: number) => value ? ['<Col id="' + fields[index] + '">' + encodeCellText(value) + '</Col>'] : [];
	const edits = table.slice(0, rows.length - startRow).flatMap((values, at) => {
		const row = rows[startRow + at];
		const cells = values.map((_, index) => cellOf(row, fields[index]));
		if (cells.some(mixedCell)) {
			throw new Error('주석이 들어 있는 칸은 Source에서 수정해 주세요.');
		}
		return [
			...values.flatMap((value, index) => cells[index] && cells[index].textContent !== value ? setCell(xml, row, fields[index], value) : []),
			...insertChildren(xml, indices(row), 'Row', values.flatMap((value, index) => cells[index] ? [] : col(value, index))),
		];
	});
	const added = table.slice(rows.length - startRow).flatMap(values => {
		const cells = values.flatMap(col);
		return cells.length ? ['<Row>', ...cells.map(cell => '  ' + cell), '</Row>'] : ['<Row/>'];
	});
	return added.length ? [...edits, ...insertInto(xml, dataset, 'Rows', added)] : edits;
}

export function remove(xml: string, node: Element): TextEditPlan[] {
	const edit = removeElement(xml, indices(node), node.tagName);
	return edit ? [edit] : [];
}

export function storedCells(dataset: Element, column: string) {
	return [...dataset.querySelectorAll(':scope > Rows Col')].filter(node => node.id === column);
}

// Find form XML that points at a Dataset, or at one of its columns. Only its owner can use a Dataset inside a component.
export function references(form: Element, node: Element, column?: string) {
	const dataset = node.id;
	const owner = datasetOwner(node);
	const found: { element: Element; name: string; prefix: string }[] = [];
	for (const element of owner ? [owner] : form.querySelectorAll('*')) {
		// The inner list of a component wins over a Dataset of the Form with the same ID.
		if (!owner && innerDataset(element)?.id === dataset) {
			continue;
		}
		for (const { name, value } of element.attributes) {
			const kind = /^(\w+)dataset$|^datasetid$/.exec(name);
			if (!kind || datasetId(value) !== dataset) {
				continue;
			}
			if (column === undefined) {
				found.push({ element, name, prefix: value.startsWith('@') ? '@' : '' });
				continue;
			}
			if (name === 'binddataset') {
				for (const cell of element.querySelectorAll('Cell')) {
					for (const attr of cell.attributes) {
						if (attr.value === 'bind:' + column) {
							found.push({ element: cell, name: attr.name, prefix: 'bind:' });
						}
					}
				}
				continue;
			}
			// A Cell can use several lists, e.g. combodataset with combocodecol.
			const group = kind[1] && kind[1] !== 'inner' ? kind[1] : '';
			for (const attr of element.attributes) {
				if (attr.name.startsWith(group) && /col(?:umn(?:id)?)?$/.test(attr.name) && attr.value === column) {
					found.push({ element, name: attr.name, prefix: '' });
				}
			}
		}
	}
	return found;
}

export function renameData(xml: string, form: Element, dataset: Element, column: Element | undefined, id: string) {
	const target = column ?? dataset;
	const edits = planAttributes(xml, indices(target), target.tagName, { id });
	for (const { element, name, prefix } of references(form, dataset, column?.id)) {
		edits.push(...planAttributes(xml, indices(element), element.tagName, { [name]: prefix + id }));
	}
	for (const cell of column ? storedCells(dataset, column.id) : []) {
		edits.push(...planAttributes(xml, indices(cell), 'Col', { id }));
	}
	if (column) {
		return { edits, notice: codeNotice(form, column.id) };
	}
	const script = renameScript(xml, form, dataset.id, id);
	return { edits: [...edits, ...script.edits], notice: script.notice };
}

export function renameScript(xml: string, form: Element, path: string, to: string, handlers?: ReadonlyMap<string, string>) {
	const from = path.slice(path.lastIndexOf('.') + 1);
	const block = extractScriptBlock(xml);
	if (!block?.text) {
		return { edits: [], handlers: new Map<string, string>(), notice: codeNotice(form, from) };
	}
	const result = renameInScript(block.text, path, to, handlers);
	if (result.problem === 'conflict') {
		throw new Error('Script에서 this.' + to + '에 값을 넣고 있어 이 ID로 바꿀 수 없습니다.');
	}
	if (block.readonlyReason || result.problem) {
		return { edits: [], handlers: new Map<string, string>(),
			notice: 'Script에 문법 오류가 있거나 자동으로 수정할 수 없는 형식이라 XML만 변경했습니다. Script의 ' + from + ' 참조를 확인해 주세요.' };
	}
	const edits = result.edits.map(edit => ({
		...edit,
		start: scriptOffsetToXml(xml, block, edit.start),
		end: scriptOffsetToXml(xml, block, edit.end),
	}));
	return { edits, handlers: result.handlers, notice: codeNotice(form, from, result.text) };
}

// Strings, aliases and expressions are not rewritten, so tell the user when an old ID remains.
export function codeNotice(form: Element, id: string, script = form.querySelector(':scope > Script')?.textContent ?? '') {
	const expressions = [...form.querySelectorAll('*')].flatMap(node => [...node.attributes])
		.filter(attr => attr.name === 'expr' || attr.value.startsWith('expr:')).map(attr => attr.value);
	const code = [script, ...expressions].join('\n');
	const word = new RegExp('(?<![\\p{L}\\p{N}_$])' + id.replace(/[^\p{L}\p{N}_]/gu, '\\$&') + '(?![\\p{L}\\p{N}_$])', 'u');
	return word.test(code) ? 'Script 또는 수식에 ' + id + '이(가) 남아 있습니다. 해당 코드를 직접 확인해 주세요.' : '';
}
