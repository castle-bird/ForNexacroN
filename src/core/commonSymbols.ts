import { childNodes, isFunction, member, type Node } from './jsAst';
import { precedingJsDoc } from './jsDoc';
import type { ScriptSymbolInfo } from './protocol';

/** `nexacro.Form.prototype`에 붙이면 모든 화면에서 `this.`으로 부른다 */
const FORM_PROTOTYPE = /(?:^|\.)_?Form(?:Base)?\.prototype$/;

const pathOf = (node: Node): string => node.type === 'Identifier' ? node.name
	: node.type === 'MemberExpression' && member(node) ? pathOf(node.object) + '.' + member(node) : '';

/** include하지 않아도 부를 수 있는 함수: Form.prototype에 붙인 것과, `.js`(globals)의 전역 함수 */
export function commonSymbols(ast: Node, source: string, globals: boolean): ScriptSymbolInfo[] {
	const found: ScriptSymbolInfo[] = [];
	const aliases = new Set<string>();
	let line = 1, counted = 0;
	const add = (name: string, fn: Node, start: number, global: boolean) => {
		if (!isFunction(fn) || !('params' in fn)) { return; }
		for (; counted < start; counted++) { if (source[counted] === '\n') { line++; } }
		const params = fn.params.map(param => param.type === 'AssignmentPattern' ? param.left : param).map(param => param.type === 'Identifier' ? param.name : '?');
		found.push({ name, params, doc: precedingJsDoc(source, start), line, ...global && { global } });
	};
	const isPrototype = (path: string) => FORM_PROTOTYPE.test(path) || aliases.has(path);
	/** top: 함수로 감싸지 않은 맨 바깥 */
	const visit = (node: Node, top: boolean) => {
		if (node.type === 'FunctionDeclaration') {
			if (top && globals && node.id) { add(node.id.name, node, node.start, true); }
		} else if (node.type === 'VariableDeclaration') {
			for (const [index, { id, init, start }] of node.declarations.entries()) {
				if (id.type !== 'Identifier' || !init) { continue; }
				if (isPrototype(pathOf(init))) { aliases.add(id.name); } else if (top && globals) { add(id.name, init, index ? start : node.start, true); }
			}
		} else if (node.type === 'ExpressionStatement') {
			visit(node.expression, top);
		} else if (node.type === 'AssignmentExpression') {
			const name = member(node.left);
			if (node.left.type === 'Identifier' && isPrototype(pathOf(node.right))) {
				aliases.add(node.left.name);
			} else if (name && node.left.type === 'MemberExpression') {
				const owner = pathOf(node.left.object);
				if (isPrototype(owner)) { add(name, node.right, node.start, false); } else if (globals && owner === 'window') { add(name, node.right, node.start, true); }
			}
		} else if (node.type === 'CallExpression' || node.type === 'UnaryExpression') {
			// (function () { ... })()
			const callee = node.type === 'CallExpression' ? node.callee : node.argument;
			if (isFunction(callee) && 'body' in callee) { visit(callee.body as Node, false); } else if (node.type === 'UnaryExpression') { visit(callee, top); }
		} else if (node.type === 'Program' || node.type === 'BlockStatement' || node.type === 'IfStatement') {
			for (const child of childNodes(node)) { visit(child, top); }
		}
	};
	visit(ast, true);
	return found;
}
