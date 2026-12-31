import type { Element } from 'domhandler';
import { analyzeFormCalls } from './calls';
import { attribute, checkData, childrenOf, columnsOf, descend, readScopes, type Report, type ScreenNode, type ScreenScope } from './checkRules';
import { coordinates, elementAt, referenceOf } from './designEdit';
import { isEventName } from './eventHandler';
import type { DatasetSummary, IncludedScriptInfo } from './protocol';
import { extractScriptBlock } from './xfdl';
import { preprocessXscript } from './xscript';

export type IssueSeverity = 'error' | 'warning';
export type IssueCode =
	| 'duplicate-id'
	| 'reserved-id'
	| 'position-missing-ref'
	| 'position-cycle'
	| 'position-zorder'
	| 'missing-dataset'
	| 'missing-column'
	| 'missing-bind-target'
	| 'missing-panel-item'
	| 'unknown-mlm-id'
	| 'missing-handler';

export interface ScreenIssue {
	/** Unique within one result and the same for the same source. */
	id: string;
	severity: IssueSeverity;
	code: IssueCode;
	message: string;
	/** Key in the FormModel tree, such as `Form00/Div00/Button00`. */
	elementKey?: string;
	/** Runtime path, such as `Div00.form.Button00`. */
	runtimePath?: string;
	/** UTF-16 offset in the source XML. */
	offset?: number;
}

export interface CheckScreenOptions {
	/** Datasets from appvariables.xml. */
	globalDatasets?: readonly DatasetSummary[];
	/** Included .xjs files and the functions they declare. */
	includes?: readonly IncludedScriptInfo[];
}

const reservedMembers = new Set([
	'all', 'components', 'objects', 'binds', 'layout', 'layouts', 'parent', 'name', 'id', 'text',
	'width', 'height', 'left', 'top', 'right', 'bottom', 'visible', 'enable', 'cssclass', 'titletext', 'url', 'form',
	'stepselector', 'vscrollbar', 'hscrollbar', 'createComponent', 'addChild', 'removeChild', 'transaction', 'reload',
	'setFocus', 'resetScroll',
]);
const reservedColumns = new Set(['length', 'rowcount', 'colcount', 'rowposition']);

/** Finds broken references and ID conflicts in a screen. Returns nothing while the XML is incomplete. */
export function checkScreen(xml: string, options: CheckScreenOptions = {}): ScreenIssue[] {
	const root = elementAt(xml, []);
	const form = root?.name === 'FDL' ? childrenOf(root, 'Form')[0] : undefined;
	if (!root || !form || !isClosed(xml, root)) {
		return [];
	}
	const issues: ScreenIssue[] = [];
	const ids = new Map<string, number>();
	const report: Report = (severity, code, message, at, node) => {
		const offset = at.startIndex ?? undefined;
		const id = `${code}:${offset}`;
		const count = ids.get(id) ?? 0;
		ids.set(id, count + 1);
		issues.push({
			id: count ? `${id}:${count}` : id, severity, code, message, offset,
			...(node?.key && { elementKey: node.key }), ...(node?.path && { runtimePath: node.path }),
		});
	};

	const scopes = readScopes(form);
	for (const scope of scopes) {
		checkIds(scope, report);
		checkLayouts(scope, report);
	}
	checkData(scopes, options.globalDatasets ?? [], report);
	checkHandlers(xml, form, scopes, options.includes ?? [], report);
	return issues.sort((a, b) => (a.offset ?? 0) - (b.offset ?? 0));
}

/** The parser closes unfinished tags by itself, which would report references that the user is still typing. */
function isClosed(xml: string, element: Element): boolean {
	const end = (element.endIndex ?? -1) + 1;
	const closed = xml.startsWith('/>', end - 2)
		|| xml.slice(xml.lastIndexOf('<', end - 1), end).replace(/\s+(?=>$)/, '') === `</${element.name}>`;
	return closed && childrenOf(element).every(child => isClosed(xml, child));
}

function checkIds({ components, objects, binds }: ScreenScope, report: Report) {
	const seen = new Set<string>();
	for (const node of [...components, ...objects, ...binds]) {
		if (seen.has(node.id)) {
			report('error', 'duplicate-id', `ID '${node.id}'이(가) 중복되었습니다. 같은 폼의 컴포넌트, Object, BindItem은 서로 다른 ID를 사용해야 합니다.`, node.element, node);
		}
		seen.add(node.id);
	}
	const unique = (elements: Element[], label: string, node: ScreenNode) => {
		const used = new Set<string>();
		for (const element of elements) {
			const id = attribute(element, 'id');
			if (id && used.has(id)) {
				report('error', 'duplicate-id', `${label} ID '${id}'이(가) 중복되었습니다.`, element, node);
			}
			used.add(id);
		}
	};
	const checkDataset = (dataset: Element, node: ScreenNode) => {
		const columns = columnsOf(dataset);
		const label = `Dataset '${attribute(dataset, 'id')}'의 컬럼`;
		unique(columns, label, node);
		for (const column of columns) {
			const id = attribute(column, 'id');
			if (reservedColumns.has(id)) {
				report('warning', 'reserved-id', `${label} ID '${id}'은(는) Nexacro 속성 이름과 충돌할 수 있습니다. 다른 이름을 사용해 주세요.`, column, node);
			}
		}
	};
	for (const node of components) {
		if (reservedMembers.has(node.id)) {
			report('warning', 'reserved-id', `컴포넌트 ID '${node.id}'은(는) Form의 속성 또는 메서드 이름과 충돌합니다. 다른 이름을 사용해 주세요.`, node.element, node);
		}
		if (node.element.name === 'Grid') {
			unique(descend(node.element, 'Formats', 'Format'), `Grid '${node.id}'의 Format`, node);
		}
		childrenOf(node.element, 'Dataset').forEach(dataset => checkDataset(dataset, node));
	}
	objects.filter(node => node.element.name === 'Dataset').forEach(node => checkDataset(node.element, node));
}

function checkLayouts({ base, layouts, components }: ScreenScope, report: Report) {
	const defaults = new Map(components.map(node => [node.id, node]));
	const known = new Set<string>();
	if (base) {
		checkPositions(components, components, '', known, report);
		checkPanels(components, defaults, '', report);
	}
	for (const layout of layouts.filter(entry => entry !== base)) {
		const label = `Layout '${attribute(layout, 'name')}'의 `;
		const nodes = childrenOf(layout).flatMap((element): ScreenNode[] => {
			const id = attribute(element, 'id');
			return id ? [{ ...defaults.get(id), id, element }] : [];
		});
		for (const { id, element } of nodes.filter(node => !defaults.has(node.id))) {
			report('error', 'unknown-mlm-id', `${label}컴포넌트 '${id}'이(가) 기본 Layout에 없습니다. 보조 Layout에는 기본 Layout에 있는 컴포넌트만 둘 수 있습니다.`, element);
		}
		// Components that this Layout leaves out keep their default position.
		const merged = new Map([...defaults, ...nodes.map(node => [node.id, node] as const)]);
		const effective = [...merged.values()].map(node =>
			coordinates.some(name => name in node.element.attribs) ? node : defaults.get(node.id) ?? node);
		checkPositions(nodes, effective, label, known, report);
		checkPanels(nodes, merged, label, report);
	}
}

/**
 * @param nodes components declared in this Layout
 * @param siblings components that can be referenced, with the position they have in this Layout
 * @param known cycles that are already reported for the default Layout
 */
function checkPositions(nodes: readonly ScreenNode[], siblings: readonly ScreenNode[], label: string, known: Set<string>, report: Report) {
	const indices = new Map<string, number>();
	siblings.forEach(({ id }, index) => indices.set(id, indices.get(id) ?? index));
	const targetsOf = ({ element }: ScreenNode) => {
		const names = new Map<string, string[]>();
		for (const name of coordinates) {
			const target = referenceOf(attribute(element, name));
			if (target) {
				names.set(target, [...names.get(target) ?? [], name]);
			}
		}
		return names;
	};
	nodes.forEach((node, index) => {
		for (const [target, names] of targetsOf(node)) {
			const where = `${label}컴포넌트 '${node.id}'의 ${names.join(', ')}`;
			const targetIndex = indices.get(target);
			if (target === node.id) {
				report('error', 'position-missing-ref', `${where} 좌표가 자기 자신을 참조합니다.`, node.element, node);
			} else if (targetIndex === undefined) {
				report('error', 'position-missing-ref', `${where} 좌표가 참조하는 '${target}'을(를) 같은 Layout에서 찾을 수 없습니다.`, node.element, node);
			} else if (!label && targetIndex > index) {
				report('warning', 'position-zorder', `${where} 좌표가 뒤에 선언된 '${target}'을(를) 참조합니다. Nexacro는 XML 선언 순서(Z-order)대로 상대좌표를 계산하므로 '${target}'을(를) 앞으로 옮겨 주세요.`, node.element, node);
			}
		}
	});

	const done = new Set<string>();
	const path: string[] = [];
	const visit = (id: string) => {
		const start = path.indexOf(id);
		if (start >= 0) {
			const cycle = path.slice(start);
			const members = [...cycle].sort().join(':');
			const node = nodes.find(entry => cycle.includes(entry.id));
			if (node && !known.has(members)) {
				known.add(members);
				report('error', 'position-cycle', `${label}상대좌표가 서로를 참조합니다: ${[...cycle, id].join(' → ')}. 연결 하나를 해제해 주세요.`, node.element, node);
			}
			return;
		}
		if (done.has(id)) {
			return;
		}
		path.push(id);
		for (const target of targetsOf(siblings[indices.get(id)!]).keys()) {
			if (target !== id && indices.has(target)) {
				visit(target);
			}
		}
		path.pop();
		done.add(id);
	};
	siblings.forEach(({ id }) => visit(id));
}

function checkPanels(nodes: readonly ScreenNode[], siblings: ReadonlyMap<string, ScreenNode>, label: string, report: Report) {
	const used = new Set<string>();
	for (const node of nodes.filter(entry => entry.element.name === 'Panel')) {
		for (const item of descend(node.element, 'Contents', 'PanelItem')) {
			const target = attribute(item, 'componentid');
			const where = `${label}Panel '${node.id}'의 PanelItem '${attribute(item, 'id')}'`;
			const problem = !target ? '에 연결할 컴포넌트가 지정되지 않았습니다.'
				: target === node.id ? '이(가) 자기 Panel을 참조합니다.'
					: !siblings.has(target) ? `이(가) 참조하는 컴포넌트 '${target}'을(를) 같은 Layout에서 찾을 수 없습니다.`
						: used.has(target) ? `이(가) 참조하는 컴포넌트 '${target}'은(는) 이미 다른 PanelItem에서 사용 중입니다.` : undefined;
			if (problem) {
				report('error', 'missing-panel-item', where + problem, item, node);
			}
			used.add(target);
		}
	}
}

function checkHandlers(xml: string, form: Element, scopes: readonly ScreenScope[], includes: readonly IncludedScriptInfo[], report: Report) {
	const block = extractScriptBlock(xml);
	if (block?.readonlyReason) {
		return;
	}
	const script = block?.text ?? '';
	const source = preprocessXscript(script);
	// A file that is not loaded yet, or cannot be found, may declare the handler.
	const loaded = new Set(includes.filter(file => file.resolvedPath || file.symbols.length).map(file => file.specifier));
	if (source.includes.some(({ specifier }) => !loaded.has(specifier))) {
		return;
	}
	const functions = new Set([...analyzeFormCalls(script, [], source).symbols, ...includes.flatMap(file => file.symbols.filter(symbol => !symbol.global))].map(symbol => symbol.name));
	const id = attribute(form, 'id');
	const nodes: ScreenNode[] = [{ element: form, id, key: id }, ...scopes.flatMap(scope => [...scope.components, ...scope.pages])];
	for (const node of nodes) {
		for (const name of Object.keys(node.element.attribs).filter(isEventName)) {
			const handler = attribute(node.element, name).replace(/^this\./, '');
			if (handler && !functions.has(handler)) {
				report('warning', 'missing-handler', `${node.element.name} '${node.id}'의 ${name} 이벤트 함수 '${handler}'을(를) Script에서 찾을 수 없습니다.`, node.element, node);
			}
		}
	}
}
