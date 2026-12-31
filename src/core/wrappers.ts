// 공통 함수(gfnTransaction 등)의 본문을 따라가, 호출한 쪽 인자가 this.transaction()의 어느 값이 되는지 찾는다
import * as acorn from 'acorn';
import * as acornLoose from 'acorn-loose';
import { preprocessXscript } from './xscript';

type Constant = string | number | boolean;
/** 호출한 쪽의 arg번째 인자. 객체로 받으면 그 안의 key, 비워 두면 fallback */
interface ArgPart { arg: number; key?: string; fallback?: Constant }
export type WrapperPart = Constant | ArgPart;

/** transaction()의 인자 순서 */
export const TRANSACTION_FIELDS = ['svcId', 'url', 'inDs', 'outDs', 'args', 'callback', 'async', 'dataType', 'compress'] as const;
export type TransactionField = typeof TRANSACTION_FIELDS[number];

/** this.transaction()을 대신 부르는 함수. 값은 parts를 순서대로 이어 붙인 것이다 */
export interface TransactionWrapper {
	name: string;
	fields: Partial<Record<TransactionField, WrapperPart[]>>;
}

export type Node = acorn.AnyNode;

export function parseLooseJs(js: string) {
	const options = { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, locations: true } as const;
	try { return acorn.parse(js, options); }
	catch { return acornLoose.parse(js, options); }
}

export function member(node?: Node | null) {
	if (node?.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier') { return node.property.name; }
}

export function childNodes(node: Node): Node[] {
	return Object.values(node).flatMap(value => (Array.isArray(value) ? value : [value]).filter(item => typeof item?.type === 'string'));
}

export const isFunction = (node: Node) =>
	node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression';

/** `this.ds.load()`처럼 화면 객체의 메서드를 부른 것은 공통 함수가 아니다 */
export function calledName({ callee }: acorn.CallExpression): string | undefined {
	if (callee.type === 'Identifier') { return callee.name; }
	if (callee.type !== 'MemberExpression') { return undefined; }
	let root: Node = callee.object;
	if (root.type === 'ThisExpression') { return member(callee); }
	while (root.type === 'MemberExpression') { root = root.object; }
	return root.type === 'ThisExpression' ? undefined : member(callee);
}

/** 변수에 넣은 식. 같은 변수에 여러 번 이어 붙여도 한 번만 풀도록 결과를 남긴다 */
interface Assigned { at: number; value: Node; parts?: WrapperPart[] }
interface FunctionScope {
	name: string;
	params: Map<string, ArgPart>;
	values: Map<string, Assigned[]>;
}
interface ScopedCall { call: acorn.CallExpression; scope: FunctionScope }

const isArg = (part: WrapperPart): part is ArgPart => typeof part === 'object';
const hasArg = (parts?: WrapperPart[]) => parts?.some(isArg) ?? false;

/** 이름 있는 함수 안의 호출과 변수 대입을 모은다. 콜백 같은 이름 없는 함수는 바깥 함수에 넣는다 */
function scopedCalls(ast: Node): ScopedCall[] {
	const calls: ScopedCall[] = [];
	const visit = (node: Node, scope?: FunctionScope, name?: string) => {
		if (isFunction(node) && 'params' in node) {
			const own = node.type === 'FunctionDeclaration' ? node.id?.name : name;
			if (own) {
				scope = { name: own, params: new Map(), values: new Map() };
				for (const [arg, param] of node.params.entries()) {
					const target = param.type === 'AssignmentPattern' ? param.left : param;
					if (target.type === 'Identifier') {
						const fallback = param.type === 'AssignmentPattern' ? constant(param.right) : undefined;
						scope.params.set(target.name, { arg, ...fallback !== undefined && { fallback } });
					}
				}
			}
		}
		const assign = (target: Node, value: Node) => {
			if (scope && target.type === 'Identifier') {
				scope.values.set(target.name, [...scope.values.get(target.name) ?? [], { at: node.start, value }]);
			}
		};
		let child: string | undefined;
		if (node.type === 'VariableDeclarator' && node.init) {
			assign(node.id, node.init);
			child = node.id.type === 'Identifier' ? node.id.name : undefined;
		} else if (node.type === 'AssignmentExpression') {
			if (node.operator === '=') { assign(node.left, node.right); }
			if (node.operator === '+=') { assign(node.left, { ...node, type: 'BinaryExpression', operator: '+' } as acorn.BinaryExpression); }
			child = member(node.left) ?? (node.left.type === 'Identifier' ? node.left.name : undefined);
		} else if ((node.type === 'Property' || node.type === 'MethodDefinition') && node.key.type === 'Identifier') {
			child = node.key.name;
		} else if (node.type === 'CallExpression' && scope) {
			calls.push({ call: node, scope });
		}
		for (const item of childNodes(node)) { visit(item, scope, child); }
	};
	visit(ast);
	return calls;
}

function constant(node?: Node | null): Constant | undefined {
	const value = node?.type === 'Literal' ? node.value : undefined;
	return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : undefined;
}

/** 나중에 넣은 것부터 */
const assignedBefore = (scope: FunctionScope, name: string, before: number) =>
	(scope.values.get(name) ?? []).filter(({ at }) => at < before).reverse();

/** 이어 붙인 조각이 이보다 많으면 URL이나 Dataset 목록이 아니다 */
const MAX_PARTS = 40;

/** 식을 호출한 쪽 인자와 상수로 푼다. 함수 결과처럼 모르는 조각은 뺀다 */
function readParts(node: Node | null | undefined, scope: FunctionScope, before: number): WrapperPart[] {
	const read = (item?: Node | null) => readParts(item, scope, before);
	/** 인자가 들어간 쪽을 고른다 */
	const prefer = (...items: Node[]) => {
		const all = items.map(read);
		return all.find(hasArg) ?? all.find(parts => parts.length) ?? [];
	};
	const concat = (...items: WrapperPart[][]) => {
		const parts = items.flat();
		return parts.length > MAX_PARTS ? [] : parts;
	};
	/** 다른 함수에 넘겨 만든 값은 거기 처음 나오는 인자로 본다: getUrl(sUrl), JSON.stringify({ id: sId }) */
	const first = (items: (Node | null)[]): WrapperPart[] => {
		for (const item of items) {
			const found = read(item).find(isArg);
			if (found) { return [found]; }
		}
		return [];
	};
	switch (node?.type) {
		case 'Literal': {
			const value = constant(node);
			return value === undefined ? [] : [value];
		}
		case 'TemplateLiteral':
			return concat(...node.quasis.flatMap((quasi, i) => [quasi.value.cooked ? [quasi.value.cooked] : [], read(node.expressions[i])]));
		case 'BinaryExpression':
			return node.operator === '+' ? concat(read(node.left), read(node.right)) : [];
		case 'ConditionalExpression': return prefer(node.consequent, node.alternate);
		case 'LogicalExpression': {
			const parts = prefer(node.left, node.right);
			const fallback = constant(node.right);
			return parts.length === 1 && isArg(parts[0]) && fallback !== undefined ? [{ ...parts[0], fallback }] : parts;
		}
		case 'AssignmentExpression': return read(node.right);
		case 'Identifier': {
			const param = scope.params.get(node.name);
			let last: WrapperPart[] | undefined;
			for (const item of assignedBefore(scope, node.name, before)) {
				const parts = item.parts ??= readParts(item.value, scope, item.at);
				if (hasArg(parts)) { return parts; }
				last ??= parts;
			}
			// if (!type) { type = 2; } 같은 기본값
			const [fallback] = last ?? [];
			return param ? [fallback !== undefined && !isArg(fallback) ? { ...param, fallback } : param] : last ?? [];
		}
		case 'MemberExpression': {
			const key = member(node);
			if (!key || node.object.type !== 'Identifier') { return []; }
			const name = node.object.name;
			for (const { at, value } of assignedBefore(scope, name, before)) {
				const field = objectFields(value)?.get(key);
				if (field) { return readParts(field, scope, at); }
			}
			const param = scope.params.get(name);
			return param ? [{ arg: param.arg, key }] : [];
		}
		case 'CallExpression': return first([...node.arguments, member(node.callee) && node.callee.type === 'MemberExpression' ? node.callee.object : null]);
		case 'ObjectExpression': return first(node.properties.map(item => item.type === 'Property' ? item.value : null));
		case 'ArrayExpression': return first(node.elements);
		default: return [];
	}
}

/** 정적으로 읽을 수 있는 객체 리터럴의 속성 */
export function objectFields(node?: Node) {
	if (node?.type !== 'ObjectExpression') { return undefined; }
	const fields = new Map<string, Node>();
	for (const prop of node.properties) {
		if (prop.type !== 'Property' || prop.computed || prop.kind !== 'init') { return undefined; }
		const key = prop.key.type === 'Identifier' ? prop.key.name : prop.key.type === 'Literal' ? prop.key.value : undefined;
		if (typeof key !== 'string') { return undefined; }
		fields.set(key, prop.value);
	}
	return fields;
}

const literalNode = (value: Constant, { start, end }: acorn.Node): Node => ({ type: 'Literal', value, start, end } as acorn.Literal);

/** 공통 함수를 부른 식에서 transaction()의 한 값에 해당하는 식을 만든다. 인자 하나면 원문의 그 식이다 */
export function wrapperArgument(
	parts: readonly WrapperPart[] | undefined,
	call: acorn.CallExpression,
	resolve: (node?: Node | null) => Node | undefined,
): Node | undefined {
	let at: Node | undefined;
	const nodes: Node[] = [];
	for (const part of parts ?? []) {
		if (!isArg(part)) { nodes.push(literalNode(part, call)); continue; }
		const arg = call.arguments[part.arg];
		const given = part.key ? objectFields(resolve(arg))?.get(part.key) : arg;
		const empty = !given || (given.type === 'Literal' && given.value === null) || (given.type === 'Identifier' && given.name === 'undefined');
		if (!empty) {
			at ??= given;
			nodes.push(given);
		} else if (part.fallback !== undefined) {
			nodes.push(literalNode(part.fallback, call));
		} else {
			return undefined;
		}
	}
	const { start, end } = at ?? call;
	return nodes.length ? nodes.reduce((left, right) => ({ type: 'BinaryExpression', operator: '+', left, right, start, end } as acorn.BinaryExpression)) : undefined;
}

/** 배열에 모았다가 보내는 함수처럼 본문에서 값을 따라갈 수 없을 때 인자 이름으로 찾는다 */
const PARAM_NAMES: Partial<Record<TransactionField, RegExp>> = {
	svcId: /(?:svc|srv|service|tr|tran|transaction)_?id$|^[a-z]?_?id$/i,
	url: /ur[li]|path|address/i,
	inDs: /in_?(?:ds|data)/i,
	outDs: /out_?(?:ds|data)/i,
	args: /arg|param/i,
	callback: /call_?back|cb_?(?:fn|func)|fn_?cb/i,
};

/** URL을 인자로 받아 transaction()이나 이미 아는 공통 함수로 넘기는 함수들 */
function wrappersIn(calls: readonly ScopedCall[], known: ReadonlyMap<string, TransactionWrapper>): TransactionWrapper[] {
	const found = new Map<string, TransactionWrapper>();
	for (let size = -1; size !== found.size;) {
		size = found.size;
		for (const { call, scope } of calls) {
			const direct = call.callee.type === 'Identifier' ? call.callee.name === 'transaction' : member(call.callee) === 'transaction';
			const name = calledName(call);
			const inner = direct || !name ? undefined : found.get(name) ?? known.get(name);
			if (found.has(scope.name) || scope.name === 'transaction' || (!direct && !inner)) { continue; }
			// objForm.transaction()의 objForm은 화면이라 값이 되지 않는다
			if (direct && call.callee.type === 'MemberExpression' && call.callee.object.type === 'Identifier') { scope.params.delete(call.callee.object.name); }
			const resolve = (node?: Node | null) => node?.type === 'Identifier'
				? assignedBefore(scope, node.name, call.start)[0]?.value : node ?? undefined;
			const traced = (key: TransactionField) => readParts(
				inner ? wrapperArgument(inner.fields[key], call, resolve) : call.arguments[TRANSACTION_FIELDS.indexOf(key)], scope, call.start);
			const named = (key: TransactionField) => {
				const param = [...scope.params.keys()].find(item => PARAM_NAMES[key]?.test(item));
				return param ? readParts({ type: 'Identifier', name: param, start: 0, end: 0 }, scope, call.start) : [];
			};
			let url = traced('url');
			const byName = !url.length;
			if (byName) { url = named('url'); }
			if (!hasArg(url)) { continue; }
			const fields: TransactionWrapper['fields'] = { url };
			for (const key of TRANSACTION_FIELDS) {
				if (key === 'url') { continue; }
				const parts = traced(key);
				// 콜백을 받아 두고 transaction()에는 공통 콜백을 넘기는 일이 많다
				const other = (byName || key === 'callback') && !hasArg(parts) ? named(key) : [];
				const value = other.length ? other : parts;
				if (value.length) { fields[key] = value; }
			}
			found.set(scope.name, { name: scope.name, fields });
		}
	}
	return [...found.values()];
}

/** 화면 Script 안에서 정의한 것까지 합친 공통 함수. 이름이 같으면 화면 것을 쓴다 */
export function withLocalWrappers(ast: Node, known: readonly TransactionWrapper[]) {
	const names = new Map(known.map(item => [item.name, item]));
	const local = wrappersIn(scopedCalls(ast), names);
	return { local: new Set(local.map(item => item.name)), wrappers: new Map([...names, ...local.map(item => [item.name, item] as const)]) };
}

/** 표준 JS로 바로 읽히면 느린 타입 표기 처리를 건너뛴다 */
function parseCommon(source: string): Node {
	try {
		return acorn.parse(source.replace(/^[ \t]*include[ \t]+(["'])[^"'\r\n]+\1[ \t]*;?/gm, ''), { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true });
	} catch {
		return parseLooseJs(preprocessXscript(source).js);
	}
}

/** 공통 스크립트마다 그 안에 있는 공통 함수. pause는 큰 프로젝트에서 다른 일이 멈추지 않게 파일 사이에 쉰다 */
export async function findTransactionWrappers(sources: readonly string[], pause?: () => Promise<void>): Promise<TransactionWrapper[][]> {
	const found = sources.map(() => new Map<string, TransactionWrapper>());
	const known = new Map<string, TransactionWrapper>();
	const parsed = new Map<number, ScopedCall[]>();
	// 원문에서 이 이름을 부르는 스크립트만 해석한다. 다른 파일의 공통 함수를 다시 감싼 함수도 찾는다
	for (let names = ['transaction']; names.length;) {
		const pattern = new RegExp(`(?:${names.map(name => name.replace(/\$/g, '\\$&')).join('|')})\\s*\\(`);
		const fresh = new Set<string>();
		for (const [index, source] of sources.entries()) {
			if (!pattern.test(source)) { continue; }
			let calls = parsed.get(index);
			if (!calls) {
				await pause?.();
				parsed.set(index, calls = scopedCalls(parseCommon(source)));
			}
			for (const wrapper of wrappersIn(calls, known)) {
				if (found[index].has(wrapper.name)) { continue; }
				found[index].set(wrapper.name, wrapper);
				if (!known.has(wrapper.name)) {
					known.set(wrapper.name, wrapper);
					fresh.add(wrapper.name);
				}
			}
		}
		names = [...fresh];
	}
	return found.map(items => [...items.values()]);
}
