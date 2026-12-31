// Script의 구문 트리를 만들고 읽는 도구
import * as acorn from 'acorn';
import * as acornLoose from 'acorn-loose';
import { preprocessXscript } from './xscript';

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

/** 표준 JS로 바로 읽히면 느린 타입 표기 처리를 건너뛴다 */
function parseCommon(source: string): Node {
	try {
		return acorn.parse(source.replace(/^[ \t]*include[ \t]+(["'])[^"'\r\n]+\1[ \t]*;?/gm, text => ' '.repeat(text.length)), { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true });
	} catch {
		return parseLooseJs(preprocessXscript(source).js);
	}
}

/** 같이 읽는 공통 스크립트. 한 파일은 한 번만 해석하고, 큰 프로젝트에서 다른 일이 멈추지 않게 파일 사이에 pause로 쉰다 */
export class ParsedScripts {
	private readonly asts = new Map<number, Node>();

	constructor(readonly texts: readonly string[], private readonly pause?: () => Promise<void>) {}

	async ast(index: number): Promise<Node> {
		let ast = this.asts.get(index);
		if (!ast) {
			await this.pause?.();
			this.asts.set(index, ast = parseCommon(this.texts[index]));
		}
		return ast;
	}
}
