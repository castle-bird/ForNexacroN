import { type ChildNode, isTag } from 'domhandler';
import { parseXmlDom, type TextEditPlan } from './xfdl';

const blank = (node: ChildNode) => node.type === 'text' && /^[ \t\r\n]*$/.test(node.data);

/** 태그 사이의 줄바꿈과 들여쓰기만 Studio처럼 맞춘다. 속성, 글자 값, CDATA, 주석 안은 바꾸지 않는다. 태그 짝이 맞지 않으면 undefined */
export function planXfdlFormat(text: string, baseIndent = '', unit = '  ', eol = '\n'): TextEditPlan[] | undefined {
	const edits: TextEditPlan[] = [];

	function visit(children: ChildNode[], depth: number, from: number, to: number): boolean {
		const nodes = children.filter(node => !blank(node));
		// 자식 태그가 없거나 글자가 섞이면 공백도 값이다
		const keep = !nodes.length || nodes.some(node => node.type === 'text' || node.type === 'cdata');
		const indent = (level: number) => baseIndent + unit.repeat(Math.max(0, level));
		let at = from;
		for (const node of nodes) {
			const start = node.startIndex!, end = node.endIndex! + 1;
			if (!gap(at, start, indent(depth), keep || (depth === 0 && at === from), node.type === 'comment')) { return false; }
			if (isTag(node) && !element(node, depth, start, end)) { return false; }
			at = end;
		}
		return gap(at, to, indent(depth - 1), keep || depth === 0, false);
	}

	function element(node: ChildNode & { name: string; children: ChildNode[]; attribs: Record<string, string> }, depth: number, start: number, end: number): boolean {
		const source = text.slice(start, end);
		const open = /^<[^\s/>]+(?:"[^"]*"|'[^']*'|[^>"'])*>/.exec(source)?.[0];
		if (!open) { return false; }
		if (open.endsWith('/>')) { return open.length === source.length; }
		const close = /<\/([^\s>]+)\s*>$/.exec(source);
		if (close?.[1] !== node.name) { return false; }
		return node.attribs['xml:space'] === 'preserve' || visit(node.children, depth + 1, start + open.length, start + close.index);
	}

	/** 두 태그 사이. 공백이 아닌 것이 있으면 파서가 버린 태그이므로 짝이 맞지 않는다 */
	function gap(start: number, end: number, indent: string, keep: boolean, comment: boolean): boolean {
		const old = text.slice(start, end);
		if (/[^ \t\r\n\ufeff]/.test(old)) { return false; }
		const lines = old.split('\n').length - 1;
		// 태그 옆에 붙인 주석은 그 줄에 둔다
		if (keep || (comment && !lines)) { return true; }
		const next = eol.repeat(lines > 1 ? 2 : 1) + indent;
		if (next !== old) { edits.push({ start, end, text: next }); }
		return true;
	}

	return visit(parseXmlDom(text), 0, 0, text.length) ? edits : undefined;
}
