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
}

interface TransactionCall {
	callee: string;
	svcId?: string;
	url?: string;
	inDatasets?: string;
	outDatasets?: string;
	arguments?: string;
	callback?: string;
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
	url?: string;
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

const FUNCTION_AST_TYPES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

/**
 * `xscript5.1` 스크립트에서 `this.transaction(...)`, 설정된 사내 래퍼, `nexacro.open`/`showModal`,
 * 그리고 `this.fn = function(...)` / `function fn(...)` 심볼 및 JSDoc을 추출한다.
 * 변수 해석은 함수 스코프 단위로 분리하고, 트랜잭션은 `this.` 또는 최상위 호출만 인정한다.
 */
export function analyzeFormCalls(
	source: string,
	wrappers: readonly TransactionWrapperConfig[] = [],
	preprocessed?: PreprocessedXscript,
): FormCallAnalysis {
	const pre = preprocessed ?? preprocessXscript(source);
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
	const dataObjects: DataObjectCall[] = [];
	const popups: PopupCall[] = [];
	const symbols: ScriptSymbol[] = [];

	const scopeStack: Array<Map<string, string>> = [new Map()];
	const lookupStringVar = (name: string): string | undefined => {
		for (let i = scopeStack.length - 1; i >= 0; i--) {
			const hit = scopeStack[i].get(name);
			if (hit !== undefined) {
				return hit;
			}
		}
		return undefined;
	};

	const visit = (node: AstNode | null | undefined): void => {
		if (!node || typeof node !== 'object' || typeof node.type !== 'string') {
			return;
		}
		const pushedScope = FUNCTION_AST_TYPES.has(node.type);
		if (pushedScope) {
			scopeStack.push(new Map());
		}

		if (node.type === 'VariableDeclarator') {
			const id = node.id as AstNode | undefined;
			const init = node.init as AstNode | undefined;
			if (id?.type === 'Identifier' && typeof id.name === 'string' && init?.type === 'Literal' && typeof init.value === 'string') {
				scopeStack[scopeStack.length - 1].set(id.name, init.value);
			}
		} else if (node.type === 'FunctionDeclaration') {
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
			const formMethod = getFormOrBareCalleeName(callee);
			if (formMethod) {
				const txSpec = wrapperMap.get(formMethod);
				if (txSpec) {
					const url = resolveStringArg(args[txSpec.url], lookupStringVar);
					const svcId = resolveStringArg(args[txSpec.svcId], lookupStringVar);
					const urlNode = args[txSpec.url];
					if (url || svcId) {
						transactions.push({
							callee: formMethod,
							svcId,
							url,
							inDatasets: txSpec.inDs !== undefined ? resolveStringArg(args[txSpec.inDs], lookupStringVar) : undefined,
							outDatasets: txSpec.outDs !== undefined ? resolveStringArg(args[txSpec.outDs], lookupStringVar) : undefined,
							arguments: txSpec.args !== undefined ? resolveStringArg(args[txSpec.args], lookupStringVar) : undefined,
							callback: txSpec.callback !== undefined ? resolveStringArg(args[txSpec.callback], lookupStringVar) : undefined,
							urlRange: urlNode && { from: urlNode.start, to: urlNode.end },
							start: node.start,
							end: node.end,
						});
					}
				}
			}

			const memberName = getAnyMemberName(callee);
			if (memberName === 'load' || memberName === 'request') {
				const receiver = callee?.object as AstNode | undefined;
				const objectId = receiver?.type === 'MemberExpression' ? getFormOrBareCalleeName(receiver) : undefined;
				if (objectId) {
					dataObjects.push({
						kind: memberName, objectId, start: node.start, end: node.end,
						...memberName === 'request' ? {
							svcId: resolveStringArg(args[0], lookupStringVar),
							method: resolveStringArg(args[1], lookupStringVar),
							url: resolveStringArg(args[2], lookupStringVar),
						} : { url: resolveStringArg(args[0], lookupStringVar) },
					});
				}
			}
			if (memberName === 'open' && isNexacroCall(callee)) {
				const popupId = resolveStringArg(args[0], lookupStringVar);
				const formUrl = resolveStringArg(args[1], lookupStringVar);
				if (formUrl) {
					popups.push({ kind: 'open', formUrl, popupId, start: node.start, end: node.end });
				}
			} else if (memberName === 'showModal') {
				const formUrl = resolveStringArg(args[1], lookupStringVar) ?? resolveStringArg(args[0], lookupStringVar);
				if (formUrl && (formUrl.includes('::') || formUrl.endsWith('.xfdl'))) {
					popups.push({ kind: 'showModal', formUrl, start: node.start, end: node.end });
				}
			}
		}

		for (const key of Object.keys(node)) {
			if (key === 'type' || key === 'start' || key === 'end' || key === 'loc') {
				continue;
			}
			const value = node[key];
			if (Array.isArray(value)) {
				for (const item of value) {
					visit(item as AstNode);
				}
			} else if (value && typeof value === 'object') {
				visit(value as AstNode);
			}
		}

		if (pushedScope) {
			scopeStack.pop();
		}
	};

	visit(ast);
	return { transactions, popups, symbols, dataObjects };
}

function parseLooseJs(js: string): AstNode {
	try {
		return acorn.parse(js, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true }) as unknown as AstNode;
	} catch {
		return acornLoose.parse(js, { ecmaVersion: 'latest', sourceType: 'script' }) as unknown as AstNode;
	}
}

function resolveStringArg(node: AstNode | undefined, lookup: (name: string) => string | undefined): string | undefined {
	if (!node) {
		return undefined;
	}
	if (node.type === 'Literal' && typeof node.value === 'string') {
		return node.value;
	}
	if (node.type === 'Identifier' && typeof node.name === 'string') {
		return lookup(node.name);
	}
	return undefined;
}

/** `this.transaction(...)` 또는 최상위 `gfnTransaction(...)` 호출만 매칭한다(`otherObj.transaction()` 오탐 방지). */
function getFormOrBareCalleeName(callee: AstNode | undefined): string | undefined {
	if (!callee) {
		return undefined;
	}
	if (callee.type === 'Identifier' && typeof callee.name === 'string') {
		return callee.name;
	}
	if (
		callee.type === 'MemberExpression'
		&& !callee.computed
		&& (callee.object as AstNode | undefined)?.type === 'ThisExpression'
	) {
		const prop = callee.property as AstNode | undefined;
		if (prop?.type === 'Identifier' && typeof prop.name === 'string') {
			return prop.name;
		}
	}
	return undefined;
}

function getAnyMemberName(callee: AstNode | undefined): string | undefined {
	if (callee?.type === 'MemberExpression' && !callee.computed) {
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
