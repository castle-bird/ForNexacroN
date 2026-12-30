import { isTag, type Element } from 'domhandler';
import type { ScreenIssue } from './check';
import { decodeAttribute } from './designEdit';
import type { DatasetSummary } from './protocol';

/** An element with an ID, located the same way as the Design tree and Script. */
export interface ScreenNode {
	element: Element;
	id: string;
	/** Key of the component in FormModel. Objects and BindItems have none. */
	key?: string;
	path?: string;
}

/** A Form or an inner Form. Its components, objects and binds share one ID namespace. */
export interface ScreenScope {
	prefix: string;
	parent?: ScreenScope;
	base?: Element;
	layouts: Element[];
	components: ScreenNode[];
	pages: ScreenNode[];
	objects: ScreenNode[];
	binds: ScreenNode[];
}

export type Report = (
	severity: ScreenIssue['severity'], code: ScreenIssue['code'], message: string, at: Element, node?: ScreenNode,
) => void;

export function attribute(element: Element, name: string): string {
	return decodeAttribute(element.attribs[name] ?? '').trim();
}

export function childrenOf(element: Element | undefined, ...tags: string[]): Element[] {
	return element?.children.filter(isTag).filter(node => !tags.length || tags.includes(node.name)) ?? [];
}

/** Elements at a path of tag names, such as Formats > Format. */
export function descend(element: Element, ...path: string[]): Element[] {
	return path.reduce<Element[]>((nodes, tag) => nodes.flatMap(node => childrenOf(node, tag)), [element]);
}

/** The Form comes first, then inner Forms in document order. */
export function readScopes(form: Element): ScreenScope[] {
	const scopes: ScreenScope[] = [];
	// FormModel does not show the inside of a View, so its children point to the View.
	const visit = (owner: Element, prefix: string, key: string, inModel: boolean, parent?: ScreenScope) => {
		const members = (elements: Element[]) => elements.map(element => {
			const id = attribute(element, 'id');
			return { element, id, path: prefix + id };
		}).filter(node => node.id);
		const layouts = descend(owner, 'Layouts', 'Layout');
		const base = layouts.find(layout => !attribute(layout, 'name')) ?? layouts[0];
		const components = members(childrenOf(base)).map(node => ({ ...node, key: inModel ? key + '/' + node.id : key }));
		if (inModel) {
			nestPanelKeys(components, key);
		}
		const scope: ScreenScope = {
			prefix, parent, base, layouts, components, pages: [],
			objects: members(descend(owner, 'Objects').flatMap(node => childrenOf(node))),
			binds: members(descend(owner, 'Bind', 'BindItem')).map(({ element, id }) => ({ element, id })),
		};
		scopes.push(scope);
		for (const node of components) {
			if (['Div', 'PopupDiv', 'View'].includes(node.element.name)) {
				visit(node.element, node.path + '.form.', node.key, inModel && node.element.name !== 'View', scope);
			} else if (node.element.name === 'Tab') {
				for (const element of descend(node.element, 'Tabpages', 'Tabpage')) {
					const id = attribute(element, 'id');
					const page = { element, id, path: node.path + '.' + id, key: inModel ? node.key + '/' + id : key };
					scope.pages.push(page);
					visit(element, page.path + '.form.', page.key, inModel, scope);
				}
			}
		}
	};
	visit(form, '', attribute(form, 'id'), true);
	return scopes;
}

/** Matches FormModel keys for components pulled into a Panel, while keeping flat runtime paths. */
function nestPanelKeys(components: ScreenNode[], ownerKey: string) {
	const byId = new Map(components.map(node => [node.id, node]));
	const holderOf = new Map<ScreenNode, ScreenNode>();
	for (const panel of components.filter(node => node.element.name === 'Panel')) {
		for (const item of descend(panel.element, 'Contents', 'PanelItem')) {
			const target = byId.get(attribute(item, 'componentid'));
			let outer: ScreenNode | undefined = panel;
			while (outer && outer !== target) {
				outer = holderOf.get(outer);
			}
			if (target && !outer && !holderOf.has(target)) {
				holderOf.set(target, panel);
			}
		}
	}
	if (!holderOf.size) {
		return;
	}
	const resolveKey = (node: ScreenNode): string => {
		const holder = holderOf.get(node);
		return holder ? resolveKey(holder) + '/' + node.id : ownerKey + '/' + node.id;
	};
	components.forEach(node => { node.key = resolveKey(node); });
}

/** ConstColumn is as valid as Column wherever a column ID is used. */
export function columnsOf(dataset: Element): Element[] {
	return childrenOf(descend(dataset, 'ColumnInfo')[0], 'Column', 'ConstColumn');
}

const listTags = new Set(['Combo', 'Radio', 'MultiCombo', 'ListBox', 'CheckBoxSet', 'SelectField', 'Menu']);
const columnIds = (dataset: Element) => new Set(columnsOf(dataset).map(column => attribute(column, 'id')));
// A Dataset reference can be written as `@dsList`.
const datasetId = (raw: string) => raw.replace(/^@/, '');
const isDynamic = (value: string) => /^(?:bind|expr):/.test(value);

function cellsOf(parent: Element): Element[] {
	return childrenOf(parent, 'Cell').flatMap(cell => [cell, ...cellsOf(cell)]);
}

/** Missing Datasets, columns and bind targets. */
export function checkData(scopes: readonly ScreenScope[], globals: readonly DatasetSummary[], report: Report) {
	const datasets = new Map<string, Set<string>>();
	const targets = new Map<string, ScreenNode>();
	const external: string[] = [];
	for (const { components, pages, objects } of scopes) {
		for (const { element, path } of objects) {
			if (element.name === 'Dataset' && !datasets.has(path!)) {
				datasets.set(path!, columnIds(element));
			}
		}
		for (const node of [...components, ...pages]) {
			targets.set(node.path!, node);
			// The children live in another .xfdl.
			if (attribute(node.element, 'url')) {
				external.push(node.path + '.form.');
			}
		}
	}
	const globalColumns = new Map(globals.map(({ id, columns }) => [id, new Set(columns)]));

	// The runtime looks in the own Form, then the outer Forms, then the application.
	const findDataset = (raw: string, from: ScreenScope) => {
		const id = datasetId(raw);
		for (let scope: ScreenScope | undefined = from; scope; scope = scope.parent) {
			const found = datasets.get(scope.prefix + id);
			if (found) {
				return found;
			}
		}
		return globalColumns.get(id);
	};
	const datasetOf = (raw: string, scope: ScreenScope, label: string, at: Element, node?: ScreenNode) => {
		if (!raw || isDynamic(raw)) {
			return;
		}
		const found = findDataset(raw, scope);
		if (!found) {
			report('error', 'missing-dataset', `${label}에 연결된 Dataset '${datasetId(raw)}'을(를) 찾을 수 없습니다.`, at, node);
		}
		return found;
	};
	// Datasets without declared columns get them from the server.
	const checkColumn = (columns: Set<string> | undefined, column: string, dataset: string, label: string, at: Element, node?: ScreenNode) => {
		if (columns?.size && column && !isDynamic(column) && !columns.has(column)) {
			report('error', 'missing-column', `${label}에 연결된 컬럼 '${column}'이(가) Dataset '${datasetId(dataset)}'에 없습니다.`, at, node);
		}
	};

	const checkGrid = (node: ScreenNode, scope: ScreenScope) => {
		const { element } = node;
		const label = `Grid '${node.id}'`;
		const bound = attribute(element, 'binddataset');
		const columns = datasetOf(bound, scope, label, element, node);
		for (const band of descend(element, 'Formats', 'Format', 'Band')) {
			for (const cell of cellsOf(band)) {
				const text = /^bind:(.+)$/.exec(attribute(cell, 'text'))?.[1].trim();
				if (text && attribute(band, 'id') === 'body') {
					checkColumn(columns, text, bound, `${label}의 셀`, cell, node);
				}
				const combo = attribute(cell, 'combodataset');
				const comboColumns = datasetOf(combo, scope, `${label}의 콤보 셀`, cell, node);
				for (const name of ['combocodecol', 'combodatacol']) {
					checkColumn(comboColumns, attribute(cell, name), combo, `${label}의 콤보 셀 ${name}`, cell, node);
				}
			}
		}
	};
	const checkList = (node: ScreenNode, scope: ScreenScope) => {
		const { element } = node;
		const label = `${element.name} '${node.id}'`;
		const dataset = attribute(element, 'innerdataset');
		const inline = childrenOf(element, 'Dataset').find(child => attribute(child, 'id') === datasetId(dataset));
		const columns = inline ? columnIds(inline) : datasetOf(dataset, scope, label, element, node);
		for (const name of ['codecolumn', 'datacolumn']) {
			checkColumn(columns, attribute(element, name), dataset, `${label}의 ${name}`, element, node);
		}
	};
	const checkBind = ({ element, id }: { element: Element; id: string }, scope: ScreenScope) => {
		const label = `BindItem '${id}'`;
		const compid = attribute(element, 'compid');
		const path = scope.prefix + compid;
		const node = targets.get(path);
		if (!compid) {
			report('error', 'missing-bind-target', `${label}에 연결할 컴포넌트가 지정되지 않았습니다.`, element);
		} else if (!node && !external.some(prefix => path.startsWith(prefix))) {
			report('error', 'missing-bind-target', `${label}에 연결된 컴포넌트 '${compid}'을(를) 찾을 수 없습니다.`, element);
		}
		const dataset = attribute(element, 'datasetid');
		if (!dataset) {
			report('error', 'missing-dataset', `${label}에 연결할 Dataset이 지정되지 않았습니다.`, element, node);
		}
		const columns = datasetOf(dataset, scope, label, element, node);
		const column = attribute(element, 'columnid');
		if (columns?.size && !column) {
			report('error', 'missing-column', `${label}에 연결할 컬럼이 지정되지 않았습니다.`, element, node);
		}
		checkColumn(columns, column, dataset, label, element, node);
	};

	for (const scope of scopes) {
		for (const node of scope.components) {
			if (node.element.name === 'Grid') {
				checkGrid(node, scope);
			} else if (listTags.has(node.element.name)) {
				checkList(node, scope);
			}
		}
		scope.binds.forEach(bind => checkBind(bind, scope));
	}
}
