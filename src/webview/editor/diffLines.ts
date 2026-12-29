// From ForWebsquare5 2d25d28 (src/webview/editor/changes.ts).
import { highlightingFor, language, syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import { highlightTree, type Tag } from '@lezer/highlight';

const MAX_HIGHLIGHT_LEN = 8000;

export type SpanRange = readonly [number, number];
type SyntaxSpan = readonly [number, number, string];

/** 문법 트리를 [from, to, cssClass] 배열로 뽑는다(텍스트 기준 0-based 오프셋) */
export function collectSyntax(state: EditorState, text: string, docOffset?: number): SyntaxSpan[] {
	if (!text || text.length > MAX_HIGHLIGHT_LEN) { return []; }
	const spans: SyntaxSpan[] = [];
	const highlighter = { style: (tags: readonly Tag[]) => highlightingFor(state, tags) };
	if (docOffset !== undefined) {
		highlightTree(syntaxTree(state), highlighter, (from, to, cls) => {
			if (cls) { spans.push([from - docOffset, to - docOffset, cls]); }
		}, docOffset, docOffset + text.length);
		return spans;
	}
	const lang = state.facet(language);
	if (!lang) { return []; }
	highlightTree(lang.parser.parse(text), highlighter, (from, to, cls) => {
		if (cls) { spans.push([from, to, cls]); }
	});
	return spans;
}

/** 여러 줄 텍스트에 문법 강조 + 낱말 diff 강조를 겹쳐 Peek diff 줄 DOM을 만든다 */
export function renderDiffLines(
	container: HTMLElement,
	kind: 'del' | 'add',
	text: string,
	startLine: number,
	syntax: SyntaxSpan[],
	words: SpanRange[],
): void {
	const wordCls = kind === 'del' ? 'cm-git-peek-word-del' : 'cm-git-peek-word-add';
	const sign = kind === 'del' ? '-' : '+';
	let lineNo = startLine;
	let si = 0, wi = 0;

	const makeRow = (n: number) => {
		const row = document.createElement('div');
		row.className = `cm-git-peek-line cm-git-peek-${kind}`;
		const gutterEl = document.createElement('span');
		gutterEl.className = 'cm-git-peek-gutter';
		const oldLn = document.createElement('span');
		oldLn.className = 'cm-git-peek-ln';
		const newLn = document.createElement('span');
		newLn.className = 'cm-git-peek-ln';
		if (kind === 'del') { oldLn.textContent = String(n); } else { newLn.textContent = String(n); }
		const signEl = document.createElement('span');
		signEl.className = 'cm-git-peek-sign';
		signEl.textContent = sign;
		gutterEl.append(oldLn, newLn, signEl);
		const code = document.createElement('span');
		code.className = 'cm-git-peek-code';
		row.append(gutterEl, code);
		container.appendChild(row);
		return code;
	};

	let code = makeRow(lineNo);
	let lineStart = 0;
	let lineEnd = text.indexOf('\n');
	if (lineEnd < 0) { lineEnd = text.length; }
	const isWholeLineWord = (ls: number, le: number) => {
		if (ls >= le) { return false; }
		while (wi < words.length && words[wi][1] <= ls) { wi++; }
		return wi < words.length && words[wi][0] <= ls && words[wi][1] >= le;
	};
	let skipWord = isWholeLineWord(lineStart, lineEnd);

	for (let pos = 0; pos < text.length;) {
		if (text.charCodeAt(pos) === 10) {
			if (!code.firstChild) { code.appendChild(document.createElement('br')); }
			lineNo++;
			code = makeRow(lineNo);
			pos++;
			lineStart = pos;
			lineEnd = text.indexOf('\n', pos);
			if (lineEnd < 0) { lineEnd = text.length; }
			skipWord = isWholeLineWord(lineStart, lineEnd);
			continue;
		}
		while (si < syntax.length && syntax[si][1] <= pos) { si++; }
		while (wi < words.length && words[wi][1] <= pos) { wi++; }
		let stop = lineEnd;
		let synCls = '';
		if (si < syntax.length) {
			const [sf, st, sc] = syntax[si];
			if (sf <= pos) { synCls = sc; stop = Math.min(stop, st); } else { stop = Math.min(stop, sf); }
		}
		let inWord = false;
		if (!skipWord && wi < words.length) {
			const [wf, wt] = words[wi];
			if (wf <= pos) { inWord = true; stop = Math.min(stop, wt); } else { stop = Math.min(stop, wf); }
		}
		const chunk = text.slice(pos, stop);
		const cls = synCls && inWord ? `${synCls} ${wordCls}` : synCls || (inWord ? wordCls : '');
		if (cls) {
			const span = document.createElement('span');
			span.className = cls;
			span.textContent = chunk;
			code.appendChild(span);
		} else {
			code.appendChild(document.createTextNode(chunk));
		}
		pos = stop;
	}
	if (!code.firstChild) { code.appendChild(document.createElement('br')); }
}
