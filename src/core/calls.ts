import * as acorn from 'acorn';
import * as acornLoose from 'acorn-loose';
import { preprocessXscript, type PreprocessedXscript } from './xscript';

export interface TransactionWrapperConfig {
	name: string;
	svcId: number;
	url: number;
	inDs?: number;
	outDs?: number;
	args?: number;
	callback?: number;
	async?: number;
	dataType?: number;
	compress?: number;
}

interface TransactionCall {
	callee: string;
	svcId?: string;
	url?: string;
	/** 변수·속성 결합 식을 `{{이름}}` 자리표시자로 풀어낸 URL 초안 */
	urlTemplate?: string;
	inDatasets?: string;
	outDatasets?: string;
	arguments?: string;
	callback?: string;
	async?: boolean;
	dataType?: number;
	compress?: boolean;
	dynamic?: Record<string, string>;
	/** 원문에서 url 인자 자리 */
	urlRange?: { from: number; to: number };
	start: number;
	end: number;
}

interface PopupCall {
	kind: 'open' | 'showModal';
	formUrl: string;
	popupId?: string;
	start: number;
	end: number;
}

interface DataObjectCall {
	kind: 'load' | 'request';
	objectId: string;
	svcId?: string;
	method?: string;
	async?: boolean;
	httpheader?: Record<string, string>;
	postdata?: string;
	dynamic?: Record<string, string>;
	url?: string;
	urlTemplate?: string;
	start: number;
	end: number;
}

interface ScriptSymbol {
	name: string;
	params: string[];
	doc: string;
	line: number;
	start: number;
	end: number;
}

export interface FormCallAnalysis {
	transactions: TransactionCall[];
	dataObjects: DataObjectCall[];
	bindings: { target: string; property: 'binddataobject' | 'dataobjectpath' | 'binddataset'; value: string; handler?: string }[];
	popups: PopupCall[];
	symbols: ScriptSymbol[];
}

export function parseDatasetBindings(raw: string, direction: 'in' | 'out' = 'in') {
	const bindings: { localId: string; serverId: string; filter?: 'U' | 'A' | 'N' | 'P' }[] = [];
	const pattern = /(?:^|\s)([a-z가-힣_$][\w가-힣$.]*)\s*=\s*([a-z가-힣_$][\w가-힣$.]*)(?::([uanp]))?(?=\s|$)/gi;
	for (const [, left, right, suffix] of raw.matchAll(pattern)) {
		const filter = suffix?.toUpperCase() as 'U' | 'A' | 'N' | 'P' | undefined;
		if (filter && (direction === 'out') !== (filter === 'P')) { continue; }
		const [localId, serverId] = direction === 'in' ? [right, left] : [left, right];
		bindings.push({ localId, serverId, ...filter && { filter } });
	}
	return bindings;
}

const DEFAULT_TRANSACTION: TransactionWrapperConfig = {
	name: 'transaction', svcId: 0, url: 1, inDs: 2, outDs: 3, args: 4, callback: 5, async: 6, dataType: 7, compress: 8,
};

type Node = acorn.AnyNode;
function member(node?: Node) {
	if (node?.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier') { return node.property.name; }
}

function formPath(node?: Node): string | undefined {
	if (node?.type === 'ThisExpression') { return ''; }
	const key = member(node);
	if (key && node?.type === 'MemberExpression') {
		const base = formPath(node.object);
		if (base !== undefined) { return base ? base + '.' + key : key; }
	}
}

function parseLooseJs(js: string) {
	const options = { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, locations: true } as const;
	try { return acorn.parse(js, options); }
	catch { return acornLoose.parse(js, options); }
}

function objectFields(node?: Node) {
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

/** Strings and simple options are read from the AST only. Never execute form expressions. */
export function analyzeFormCalls(
	source: string,
	wrappers: readonly TransactionWrapperConfig[] = [],
	preprocessed?: PreprocessedXscript,
): FormCallAnalysis {
	const ast = parseLooseJs((preprocessed ?? preprocessXscript(source)).js);
	const wrapperMap = new Map([DEFAULT_TRANSACTION, ...wrappers].map(spec => [spec.name, spec]));
	const result: FormCallAnalysis = { transactions: [], popups: [], symbols: [], dataObjects: [], bindings: [] };
	const { transactions, popups, symbols, dataObjects, bindings } = result;
	const scopes: Map<string, Node | undefined>[] = [new Map()];
	const resolve = (node?: Node | null) => {
		if (node?.type !== 'Identifier') { return node ?? undefined; }
		for (let i = scopes.length - 1; i >= 0; i--) {
			if (scopes[i].has(node.name)) { return scopes[i].get(node.name); }
		}
	};
	const literal = (node?: Node) => {
		const value = resolve(node);
		if (value?.type === 'TemplateLiteral' && !value.expressions.length) { return value.quasis[0].value.cooked; }
		if (value?.type === 'Literal') { return value.value; }
	};
	const expr = (node: Node) => source.slice(node.start, node.end);
	const varName = (node: Node) => {
		const raw = expr(node).trim();
		return /^[a-zA-Z_$][\w$.]*$/.test(raw) ? raw : undefined;
	};
	const evalText = (node?: Node, seen = new Set<string>(), concat = false): { text: string; partial: boolean } | undefined => {
		if (!node) { return undefined; }
		if (node.type === 'Identifier') {
			if (seen.has(node.name)) { return undefined; }
			const bound = resolve(node);
			if (bound) {
				seen.add(node.name);
				const out = evalText(bound, seen, concat);
				seen.delete(node.name);
				return out;
			}
			return concat ? { text: `{{${node.name}}}`, partial: true } : undefined;
		}
		if (node.type === 'Literal') {
			if (typeof node.value === 'string') { return { text: node.value, partial: false }; }
			return concat && (typeof node.value === 'number' || typeof node.value === 'boolean') ? { text: String(node.value), partial: false } : undefined;
		}
		if (node.type === 'TemplateLiteral') {
			let out = node.quasis[0].value.cooked ?? '';
			let partial = false;
			for (let i = 0; i < node.expressions.length; i++) {
				const part = evalText(node.expressions[i], seen, true);
				if (!part) { return undefined; }
				out += part.text + (node.quasis[i + 1].value.cooked ?? '');
				partial ||= part.partial;
			}
			return { text: out, partial };
		}
		if (node.type === 'BinaryExpression' && node.operator === '+') {
			const left = evalText(node.left, seen, true);
			const right = evalText(node.right, seen, true);
			return left && right ? { text: left.text + right.text, partial: left.partial || right.partial } : undefined;
		}
		if (concat && node.type === 'MemberExpression') {
			const name = varName(node);
			return name ? { text: `{{${name}}}`, partial: true } : undefined;
		}
	};
	const text = (node?: Node) => {
		const out = evalText(node);
		return out && !out.partial ? out.text : undefined;
	};
	const template = (node?: Node) => {
		const out = evalText(node);
		return out?.partial ? out.text : undefined;
	};
	const readCall = (node: acorn.CallExpression, handler?: string) => {
		const { callee, arguments: args, start, end } = node;
		const receiver = callee.type === 'MemberExpression' ? callee.object : undefined;
		const name = member(callee);
		const methodName = callee.type === 'Identifier' ? callee.name : receiver?.type === 'ThisExpression' ? name : undefined;
		const spec = methodName && wrapperMap.get(methodName);
		const dynamic: Record<string, string> = {};
		function read<T>(key: string, arg: Node | undefined, value: T): T {
			if (arg && value === undefined && literal(arg) !== null && expr(arg) !== 'undefined') { dynamic[key] = expr(arg); }
			return value;
		}
		const str = (key: string, arg?: Node) => read(key, arg, text(arg));
		const bool = (key: string, arg?: Node) => {
			const value = literal(arg);
			return read(key, arg, typeof value === 'boolean' ? value : undefined);
		};
		if (spec) {
			const arg = (index?: number) => index === undefined ? undefined : args[index];
			const url = arg(spec.url);
			const dataType = literal(arg(spec.dataType));
			const urlText = str('url', url);
			const urlTemplate = urlText === undefined ? template(url) : undefined;
			transactions.push({
				callee: spec.name, start, end, urlRange: url && { from: url.start, to: url.end },
				svcId: str('svcId', arg(spec.svcId)), url: urlText, ...urlTemplate && { urlTemplate },
				inDatasets: str('inDatasets', arg(spec.inDs)), outDatasets: str('outDatasets', arg(spec.outDs)),
				arguments: str('arguments', arg(spec.args)), callback: str('callback', arg(spec.callback)),
				async: bool('async', arg(spec.async)), compress: bool('compress', arg(spec.compress)),
				dataType: read('dataType', arg(spec.dataType), typeof dataType === 'number' ? dataType : undefined),
				...Object.keys(dynamic).length && { dynamic },
			});
		}

		const objectId = formPath(receiver);
		if (objectId && (name === 'load' || name === 'request')) {
			const call: DataObjectCall = { kind: name, objectId, start, end };
			if (name === 'load') {
				call.method = 'GET';
				call.async = bool('async', args[0]);
			} else {
				call.svcId = str('svcId', args[0]);
				call.method = str('method', args[1]);
				call.url = str('url', args[2]);
				const tpl = call.url === undefined ? template(args[2]) : undefined;
				if (tpl) { call.urlTemplate = tpl; }
				const options = read('options', args[3], objectFields(resolve(args[3])));
				call.async = bool('async', options?.get('async'));
				call.postdata = str('postdata', options?.get('postdata'));
				const header = options?.get('httpheader');
				const fields = read('httpheader', header, objectFields(resolve(header)));
				if (fields) {
					call.httpheader = Object.fromEntries([...fields].flatMap(([key, arg]) => {
						const value = str('httpheader.' + key, arg);
						return value === undefined ? [] : [[key, value]];
					}));
				}
			}
			if (Object.keys(dynamic).length) { call.dynamic = dynamic; }
			dataObjects.push(call);
		}
		if (objectId && args[0] && (name === 'set_binddataobject' || name === 'set_dataobjectpath' || name === 'set_binddataset')) {
			const property = name === 'set_binddataobject' ? 'binddataobject' : name === 'set_binddataset' ? 'binddataset' : 'dataobjectpath';
			const path = property !== 'dataobjectpath' ? formPath(args[0])?.replace(/\.(name|id)$/, '') : undefined;
			bindings.push({ target: objectId, property, value: text(args[0]) ?? path ?? expr(args[0]), handler });
		}
		if (name === 'open' && receiver?.type === 'Identifier' && receiver.name === 'nexacro') {
			const formUrl = text(args[1]);
			if (formUrl) { popups.push({ kind: 'open', formUrl, popupId: text(args[0]), start, end }); }
		} else if (name === 'showModal') {
			const formUrl = text(args[1]) ?? text(args[0]);
			if (formUrl && (formUrl.includes('::') || formUrl.endsWith('.xfdl'))) {
				popups.push({ kind: 'showModal', formUrl, start, end });
			}
		}
	};

	const visit = (node: Node, handler?: string) => {
		const fn = node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression';
		if (fn) {
			scopes.push(new Map(node.params.filter(p => p.type === 'Identifier').map(p => [p.name, undefined])));
		}
		const scope = scopes[scopes.length - 1];
		const symbol = (name: string, params: acorn.Pattern[]) => {
			const names = params.map(param => {
				const p = param.type === 'AssignmentPattern' ? param.left : param;
				return p.type === 'Identifier' ? p.name : '?';
			});
			symbols.push({ name, params: names, doc: extractPrecedingJsDoc(source, node.start),
				line: node.loc!.start.line, start: node.start, end: node.end });
			handler = name;
		};
		if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier') {
			scope.set(node.id.name, resolve(node.init));
		} else if (node.type === 'FunctionDeclaration' && node.id) {
			symbol(node.id.name, node.params);
		} else if (node.type === 'AssignmentExpression' || node.type === 'UpdateExpression') {
			const left = node.type === 'AssignmentExpression' ? node.left : node.argument;
			if (left.type === 'Identifier') { scope.set(left.name, undefined); }
			const name = formPath(left);
			if (name && !name.includes('.') && node.type === 'AssignmentExpression'
				&& (node.right.type === 'FunctionExpression' || node.right.type === 'ArrowFunctionExpression')) {
				symbol(name, node.right.params);
			}
		} else if (node.type === 'CallExpression') {
			readCall(node, handler);
		}
		for (const value of Object.values(node)) {
			if (Array.isArray(value)) {
				for (const item of value) { if (item?.type) { visit(item, handler); } }
			} else if (value?.type) { visit(value, handler); }
		}
		if (fn) { scopes.pop(); }
	};

	visit(ast);
	return result;
}

function extractPrecedingJsDoc(source: string, nodeStart: number): string {
	const before = source.slice(0, nodeStart).trimEnd();
	if (!before.endsWith('*/')) {
		return '';
	}
	const docStart = before.lastIndexOf('/**');
	if (docStart < 0) {
		return '';
	}
	const raw = before.slice(docStart + 3, -2);
	const lines = raw
		.split(/\r?\n/)
		.map(line => line.replace(/^\s*\*\s?/, '').trim())
		.filter(Boolean);
	return lines[0] ?? '';
}
