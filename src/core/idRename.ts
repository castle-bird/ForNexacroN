import * as acorn from 'acorn';
import type { TextEditPlan } from './xfdl';
import { preprocessXscript } from './xscript';

interface AstNode {
	type: string;
	start: number;
	end: number;
	[key: string]: unknown;
}

export interface ScriptRename {
	edits: TextEditPlan[];
	text: string;
	/** Handlers that can move to a new name without colliding or losing their definition. */
	handlers: Map<string, string>;
	problem?: 'syntax' | 'conflict';
}

// `this.components["Edit00"]` and `this.Edit00` name the same member.
const collections = new Set(['components', 'objects', 'all', 'binds']);

function memberName(node: AstNode) {
	const property = node.property as AstNode;
	const name = node.computed ? (property.type === 'Literal' ? property.value : undefined) : property.name;
	// `this["Div00.form.Edit00"]` is one key, not a path.
	return typeof name === 'string' && !name.includes('.') ? name : undefined;
}

// Resolve only chains that start at `this`; a local variable may share the ID.
function memberPath(node: AstNode): string[] | undefined {
	if (node.type === 'ThisExpression') {
		return [];
	}
	const base = node.type === 'MemberExpression' ? memberPath(node.object as AstNode) : undefined;
	const name = base && memberName(node);
	return name === undefined ? undefined : [...base!, name];
}

/**
 * Rename a Form member in Script.
 * @param path runtime path from the Form, such as `Div00.form.Edit00`
 * @param handlers event functions named after the component, old name to new name
 */
export function renameInScript(source: string, path: string, to: string, handlers: ReadonlyMap<string, string> = new Map()): ScriptRename {
	const result: ScriptRename = { edits: [], text: source, handlers: new Map(handlers) };
	let ast: AstNode;
	try {
		ast = acorn.parse(preprocessXscript(source).js, {
			ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true,
		}) as unknown as AstNode;
	} catch {
		return { ...result, handlers: new Map(), problem: 'syntax' };
	}
	const from = path.slice(path.lastIndexOf('.') + 1);
	const target = path.slice(0, path.length - from.length) + to;
	const members: { path: string; property: AstNode }[] = [];
	const assigned = new Set<string>();

	const visit = (node: AstNode) => {
		// Methods of a class or an object literal have their own `this`.
		if (node.type === 'ClassBody' || (node.type === 'Property' && (node.value as AstNode).type === 'FunctionExpression')) {
			return;
		}
		if (node.type === 'MemberExpression') {
			const names = memberPath(node);
			if (names) {
				const last = names.pop()!;
				members.push({ path: [...names.filter(name => !collections.has(name)), last].join('.'), property: node.property as AstNode });
			}
		} else if (node.type === 'AssignmentExpression') {
			assigned.add(memberPath(node.left as AstNode)?.join('.') ?? '');
		}
		for (const value of Object.values(node)) {
			for (const child of Array.isArray(value) ? value : [value]) {
				if (child && typeof child === 'object' && typeof (child as AstNode).type === 'string') {
					visit(child as AstNode);
				}
			}
		}
	};
	visit(ast);

	if (assigned.has(target)) {
		return { ...result, handlers: new Map(), problem: 'conflict' };
	}
	for (const [old, next] of handlers) {
		if (!assigned.has(old) || members.some(member => member.path === next)) {
			result.handlers.delete(old);
		}
	}
	for (const { path: current, property } of members) {
		const next = current === path ? to : result.handlers.get(current);
		if (next === undefined) {
			continue;
		}
		const quote = property.type === 'Literal' ? 1 : 0;
		result.edits.push({ start: property.start + quote, end: property.end - quote, text: next });
	}
	for (const edit of [...result.edits].sort((a, b) => b.start - a.start)) {
		result.text = result.text.slice(0, edit.start) + edit.text + result.text.slice(edit.end);
	}
	return result;
}
