import * as acorn from 'acorn';
import * as acornLoose from 'acorn-loose';
import { preprocessXscript } from './xscript';

export interface TransactionWrapperConfig {
	name: string;
	svcId: number;
	url: number;
	inDs?: number;
	outDs?: number;
	args?: number;
	callback?: number;
}

interface TransactionCall {
	callee: string;
	svcId?: string;
	url?: string;
	inDatasets?: string;
	outDatasets?: string;
	arguments?: string;
	callback?: string;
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
	popups: PopupCall[];
	symbols: ScriptSymbol[];
}

interface AstNode {
	type: string;
	start: number;
	end: number;
	[key: string]: unknown;
}

const DEFAULT_TRANSACTION: TransactionWrapperConfig = {
	name: 'transaction',
	svcId: 0,
	url: 1,
	inDs: 2,
	outDs: 3,
	args: 4,
	callback: 5,
};

/**
 * `xscript5.1` 스크립트에서 `this.transaction(...)`, 설정된 사내 래퍼, `nexacro.open`/`showModal`,
 * 그리고 `this.fn = function(...)` / `function fn(...)` 심볼 및 JSDoc을 추출한다.
 */
export function analyzeFormCalls(
	source: string,
	wrappers: readonly TransactionWrapperConfig[] = [],
): FormCallAnalysis {
	const pre = preprocessXscript(source);
	const ast = parseLooseJs(pre.js);
	const lineStarts = computeLineStarts(source);
	const wrapperMap = new Map<string, TransactionWrapperConfig>();
	wrapperMap.set(DEFAULT_TRANSACTION.name, DEFAULT_TRANSACTION);
	for (const wrapper of wrappers) {
		if (wrapper.name) {
			wrapperMap.set(wrapper.name, wrapper);
		}
	}

	const transactions: TransactionCall[] = [];
	const popups: PopupCall[] = [];
	const symbols: ScriptSymbol[] = [];
	const stringConsts = collectStringVariables(ast);

	walk(ast, (node) => {
		if (node.type === 'FunctionDeclaration') {
			const id = node.id as AstNode | null;
			if (id?.type === 'Identifier' && typeof id.name === 'string') {
				symbols.push({
					name: id.name,
					params: extractParamNames(node.params as AstNode[] | undefined),
					doc: extractPrecedingJsDoc(source, node.start),
					line: offsetToLine(lineStarts, node.start),
					start: node.start,
					end: node.end,
				});
			}
		} else if (node.type === 'AssignmentExpression') {
			const left = node.left as AstNode | undefined;
			const right = node.right as AstNode | undefined;
			if (
				left?.type === 'MemberExpression'
				&& !left.computed
				&& (left.object as AstNode | undefined)?.type === 'ThisExpression'
				&& (left.property as AstNode | undefined)?.type === 'Identifier'
				&& (right?.type === 'FunctionExpression' || right?.type === 'ArrowFunctionExpression')
			) {
				const propName = (left.property as AstNode).name as string;
				symbols.push({
					name: propName,
					params: extractParamNames(right.params as AstNode[] | undefined),
					doc: extractPrecedingJsDoc(source, node.start),
					line: offsetToLine(lineStarts, node.start),
					start: node.start,
					end: node.end,
				});
			}
		} else if (node.type === 'CallExpression') {
			const callee = node.callee as AstNode | undefined;
			const args = (node.arguments as AstNode[] | undefined) ?? [];
			const methodName = getCalleeMethodName(callee);
			if (!methodName) {
				return;
			}
			const txSpec = wrapperMap.get(methodName);
			if (txSpec) {
				const url = resolveStringArg(args[txSpec.url], stringConsts);
				const svcId = resolveStringArg(args[txSpec.svcId], stringConsts);
				if (url || svcId) {
					transactions.push({
						callee: methodName,
						svcId,
						url,
						inDatasets: txSpec.inDs !== undefined ? resolveStringArg(args[txSpec.inDs], stringConsts) : undefined,
						outDatasets: txSpec.outDs !== undefined ? resolveStringArg(args[txSpec.outDs], stringConsts) : undefined,
						arguments: txSpec.args !== undefined ? resolveStringArg(args[txSpec.args], stringConsts) : undefined,
						callback: txSpec.callback !== undefined ? resolveStringArg(args[txSpec.callback], stringConsts) : undefined,
						start: node.start,
						end: node.end,
					});
				}
			} else if (methodName === 'open' && isNexacroCall(callee)) {
				const popupId = resolveStringArg(args[0], stringConsts);
				const formUrl = resolveStringArg(args[1], stringConsts);
				if (formUrl) {
					popups.push({ kind: 'open', formUrl, popupId, start: node.start, end: node.end });
				}
			} else if (methodName === 'showModal') {
				const formUrl = resolveStringArg(args[1], stringConsts) ?? resolveStringArg(args[0], stringConsts);
				if (formUrl && (formUrl.includes('::') || formUrl.endsWith('.xfdl'))) {
					popups.push({ kind: 'showModal', formUrl, start: node.start, end: node.end });
				}
			}
		}
	});

	return { transactions, popups, symbols };
}

function parseLooseJs(js: string): AstNode {
	try {
		return acorn.parse(js, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true }) as unknown as AstNode;
	} catch {
		return acornLoose.parse(js, { ecmaVersion: 'latest', sourceType: 'script' }) as unknown as AstNode;
	}
}

function walk(node: AstNode | null | undefined, visit: (node: AstNode) => void): void {
	if (!node || typeof node !== 'object' || typeof node.type !== 'string') {
		return;
	}
	visit(node);
	for (const key of Object.keys(node)) {
		if (key === 'type' || key === 'start' || key === 'end' || key === 'loc') {
			continue;
		}
		const value = node[key];
		if (Array.isArray(value)) {
			for (const item of value) {
				walk(item as AstNode, visit);
			}
		} else if (value && typeof value === 'object') {
			walk(value as AstNode, visit);
		}
	}
}

function collectStringVariables(ast: AstNode): Map<string, string> {
	const map = new Map<string, string>();
	walk(ast, (node) => {
		if (node.type === 'VariableDeclarator') {
			const id = node.id as AstNode | undefined;
			const init = node.init as AstNode | undefined;
			if (id?.type === 'Identifier' && typeof id.name === 'string' && init?.type === 'Literal' && typeof init.value === 'string') {
				map.set(id.name, init.value);
			}
		}
	});
	return map;
}

function resolveStringArg(node: AstNode | undefined, vars: Map<string, string>): string | undefined {
	if (!node) {
		return undefined;
	}
	if (node.type === 'Literal' && typeof node.value === 'string') {
		return node.value;
	}
	if (node.type === 'Identifier' && typeof node.name === 'string') {
		return vars.get(node.name);
	}
	return undefined;
}

function getCalleeMethodName(callee: AstNode | undefined): string | undefined {
	if (!callee) {
		return undefined;
	}
	if (callee.type === 'Identifier' && typeof callee.name === 'string') {
		return callee.name;
	}
	if (callee.type === 'MemberExpression' && !callee.computed) {
		const prop = callee.property as AstNode | undefined;
		if (prop?.type === 'Identifier' && typeof prop.name === 'string') {
			return prop.name;
		}
	}
	return undefined;
}

function isNexacroCall(callee: AstNode | undefined): boolean {
	if (callee?.type !== 'MemberExpression') {
		return false;
	}
	const obj = callee.object as AstNode | undefined;
	return obj?.type === 'Identifier' && obj.name === 'nexacro';
}

function extractParamNames(params: AstNode[] | undefined): string[] {
	if (!params) {
		return [];
	}
	return params.map((param) => {
		if (param.type === 'Identifier' && typeof param.name === 'string') {
			return param.name;
		}
		if (param.type === 'AssignmentPattern') {
			const left = param.left as AstNode | undefined;
			if (left?.type === 'Identifier' && typeof left.name === 'string') {
				return left.name;
			}
		}
		return '?';
	});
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

function computeLineStarts(text: string): number[] {
	const starts = [0];
	for (let i = 0; i < text.length; i++) {
		if (text.charCodeAt(i) === 10) {
			starts.push(i + 1);
		}
	}
	return starts;
}

function offsetToLine(lineStarts: number[], offset: number): number {
	let lo = 0;
	let hi = lineStarts.length - 1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (lineStarts[mid] <= offset) {
			lo = mid + 1;
		} else {
			hi = mid - 1;
		}
	}
	return Math.max(1, hi + 1);
}
