// From ForWebsquare5 v1.32.4 (src/webview/editor/remoteCompletion.ts).
// 연결 탭의 자동완성·설명·파라미터 힌트·문제·빠진 import. 확장에 물어 VS Code에 설치된 언어 확장(Java 언어 서버, XML 등)의 결과를 쓴다
import { completeFromList, insertCompletionText, snippet, type Completion, type CompletionContext, type CompletionResult, type CompletionSource } from '@codemirror/autocomplete';
import { isolateHistory } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import { linter, lintGutter } from '@codemirror/lint';
import { StateEffect, type EditorState, type Extension, type Text } from '@codemirror/state';
import { hoverTooltip, type EditorView } from '@codemirror/view';
import type { LinkKind, LinkToExtension, LinkToWebview, RemoteCompletion, RemoteCompletionDetail, RemoteDiagnostic, RemoteEdit, TextSpan } from '../../core/links';
import type { ToWebview } from '../../core/protocol';
import type { LinkedSync } from './linkedSync';
import { JAVA_KEYWORDS, posAt } from './mapperLinks';
import { markdownDoc } from './markdown';
import { signatureHelp } from './signatureHelp';

export interface RemoteTarget {
	kind: LinkKind;
	token: number;
	post: (msg: LinkToExtension) => void;
	sync: () => LinkedSync;
}

type Reply = Extract<LinkToWebview, { id: number }>;

/** 언어 서버의 첫 응답(시작 직후)은 느릴 수 있다 */
const TIMEOUT = 5000;
/** 항목을 푼 결과는 목록보다 늦다. 고른 뒤 이만큼까지 기다려 자동 import를 넣는다 */
const DETAILS_TIMEOUT = 15_000;
/** 언어 서버가 이 글자 뒤에서 자동완성을 연다 */
const TRIGGERS = ['.', '<', '@'];

const pending = new Map<string, (reply: Reply | undefined) => void>();
let nextId = 0;
window.addEventListener('message', ({ data }: MessageEvent<ToWebview | undefined>) => {
	if (data && 'id' in data) {
		pending.get(`${data.type} ${data.id}`)?.(data as Reply);
	}
});

function waitReply<T extends Reply['type']>(type: T, id: number, timeout = TIMEOUT, context?: CompletionContext): Promise<Extract<Reply, { type: T }> | undefined> {
	return new Promise(resolve => {
		const key = `${type} ${id}`;
		const done = (reply: Reply | undefined) => {
			pending.delete(key);
			clearTimeout(timer);
			resolve(reply as Extract<Reply, { type: T }> | undefined);
		};
		const timer = setTimeout(() => done(undefined), timeout);
		pending.set(key, done);
		context?.addEventListener('abort', () => done(undefined));
	});
}

function placeOf({ kind, token }: RemoteTarget, version: number, doc: Text, pos: number) {
	const line = doc.lineAt(pos);
	return { kind, token, version, line: line.number - 1, ch: pos - line.from };
}

const rangeIn = (doc: Text, span: TextSpan) => {
	const from = posAt(doc, span.line, span.ch);
	return { from, to: Math.max(from, posAt(doc, span.endLine, span.endCh)) };
};

/** 마우스를 올린 자리의 설명. 확장 문서와 글이 같을 때만 묻는다 */
export const remoteHover = (target: RemoteTarget): Extension => hoverTooltip(async (view, pos) => {
	const version = target.sync().syncedVersion;
	const word = view.state.wordAt(pos);
	if (version === undefined || !word) {
		return null;
	}
	const id = ++nextId;
	const waiting = waitReply('linkHoverResult', id);
	target.post({ type: 'linkHover', id, ...placeOf(target, version, view.state.doc, pos) });
	const text = (await waiting)?.text;
	if (!text) {
		return null;
	}
	const dom = markdownDoc(view.state, text);
	dom.classList.add('ws-hover');
	return { pos: word.from, end: word.to, above: true, create: () => ({ dom }) };
});

/** 파라미터 힌트. 방금 입력한 편집이 반영된 뒤 묻는다 */
export const remoteSignature = (target: RemoteTarget): Extension => signatureHelp(async (view, pos, trigger) => {
	const version = await target.sync().whenSynced();
	if (version === undefined) {
		return undefined;
	}
	const id = ++nextId;
	const waiting = waitReply('linkSignatureResult', id);
	target.post({ type: 'linkSignature', id, trigger, ...placeOf(target, version, view.state.doc, pos) });
	return (await waiting)?.signature;
}, (view, text) => markdownDoc(view.state, text));

/** 새 문제가 왔다. 문제 표시를 다시 계산한다 */
export const problemsChanged = StateEffect.define<null>();

/** VS Code가 이 파일에 낸 문제를 밑줄과 줄 옆 표시로. 보낸 편집과 같은 버전의 결과를 잠깐 기다리고, 안 오면 마지막 결과를 쓴다 */
export const remoteLint = (target: RemoteTarget, problems: () => { version: number; items: RemoteDiagnostic[] } | undefined): Extension => [
	linter(async view => {
		for (let i = 0; i < 40 && (!target.sync().settled || problems()?.version !== target.sync().version); i++) {
			await new Promise(resolve => setTimeout(resolve, 50));
		}
		return (problems()?.items ?? []).map(({ severity, message, source, ...span }) => ({ ...rangeIn(view.state.doc, span), severity, message, source }));
	}, { delay: 500, needsRefresh: update => update.transactions.some(tr => tr.effects.some(effect => effect.is(problemsChanged))) }),
	lintGutter(),
];

/** 붙여넣은 글이 반영된 뒤 빠진 import만 넣는다. 묻는 사이 글이 바뀌면 결과를 버린다 */
export async function addMissingImports(target: RemoteTarget, view: EditorView): Promise<void> {
	const { kind, token, post } = target;
	const version = await target.sync().whenSynced();
	if (version === undefined) {
		return;
	}
	const { doc } = view.state;
	const id = ++nextId;
	const waiting = waitReply('linkImports', id, DETAILS_TIMEOUT);
	post({ type: 'linkAddImports', id, kind, token, version });
	const edit = (await waiting)?.edit;
	if (edit && view.state.doc === doc) {
		view.dispatch({ changes: { ...rangeIn(doc, edit), insert: edit.insert }, annotations: isolateHistory.of('full'), userEvent: 'input.import' });
	}
}

/**
 * VS Code 스니펫 → CodeMirror 스니펫. 둘 다 `${1:이름}`을 쓰고, 다른 점만 바꾼다:
 * `$1` → `${1}`, 선택지 `${1|a,b|}` → 첫 값, VS Code 이스케이프(`\$`, `\\`), CodeMirror가 자리로 읽는 `#{`
 */
const toSnippet = (text: string) => text.replace(/\\\$\{|\\([$}\\])|\$\{(\d+)\|([^,|}]*)[^}]*\|\}|\$(\d+)|#\{/g,
	(match, escaped?: string, choice?: string, first?: string, tabstop?: string) =>
		match === '\\${' ? '$\\{' : escaped ? (escaped === '}' ? '\\}' : escaped) : choice ? `\${${choice}:${first}}` : tabstop ? `\${${tabstop}}` : '#\\{');

/** 같이 넣는 편집(자동 import 등)은 보통 위쪽 줄이라 본문을 넣은 뒤 줄·글자 위치로 다시 찾는다 */
function applyExtra(view: EditorView, edits: RemoteEdit[] | undefined) {
	if (edits?.length) {
		view.dispatch({ changes: edits.map(edit => ({ ...rangeIn(view.state.doc, edit), insert: edit.insert })) });
	}
}

/** detail은 늦게 온다. 자동 import는 고른 뒤 오면 그때 넣고, 설명은 펼칠 때 기다린다 */
function toCompletion(item: RemoteCompletion, rank: number, detail: Promise<RemoteCompletionDetail | undefined>, state: EditorState): Completion {
	// 자리(`$1`, `${…}`) 없는 스니펫(Java `getHour()` 등)은 글자로 넣는다. CodeMirror snippet은 자리가 없으면 커서를 옮기지 않는다
	const hasFields = item.snippet && /\$(\d|\{)/.test(item.insert.replace(/\\./g, ''));
	const text = item.snippet ? item.insert.replace(/\\([$}\\])/g, '$1') : item.insert;
	return {
		label: item.label,
		displayLabel: item.display,
		type: item.type,
		detail: item.detail,
		info: async () => {
			const info = item.info ?? (await detail)?.info;
			return info ? markdownDoc(state, info) : null;
		},
		// 언어 서버가 정한 순서(sort)를 지킨다
		boost: -rank / 1000,
		apply(view, completion, from, to) {
			if (hasFields) {
				snippet(toSnippet(item.insert))(view, completion, from, to);
			} else {
				view.dispatch(insertCompletionText(view.state, text, from, to));
			}
			if (item.edits) {
				applyExtra(view, item.edits);
				return;
			}
			// 늦게 온 편집의 자리는 고를 때의 글 기준이다. 그 자리까지 앞부분이 그대로면 넣고, 위쪽이 바뀌었으면 어긋나므로 버린다
			const completed = view.state.doc;
			void detail.then(late => {
				const end = Math.max(0, ...(late?.edits ?? []).map(edit => rangeIn(completed, edit).to));
				if (view.dom.isConnected && view.state.doc.sliceString(0, end) === completed.sliceString(0, end)) {
					applyExtra(view, late?.edits);
				}
			});
		},
	};
}

function inComment({ state, pos }: CompletionContext): boolean {
	const tree = syntaxTree(state);
	const node = tree.resolveInner(pos, -1);
	if (/Comment/.test(node.name) && pos > node.from) {
		return true;
	}
	// @lezer/java는 아직 닫지 않은 /* 를 주석이 아닌 오류로 읽는다
	const before = state.sliceDoc(0, pos);
	const open = before.lastIndexOf('/*');
	if (open < 0 || before.includes('*/', open + 2)) {
		return false;
	}
	const atOpen = tree.resolveInner(open, 1);
	return atOpen.type.isError || Boolean(atOpen.parent?.type.isError);
}

/** SQL 자리: `.sql` 파일이나 매퍼 XML의 태그 사이 글자·CDATA */
const inSql = ({ state, pos }: CompletionContext, file: string) => /\.sql$/i.test(file)
	|| (/\.xml$/i.test(file) && /^(?:Text|Cdata)$/.test(syntaxTree(state).resolveInner(pos, -1).name));

const javaKeywords = completeFromList([...JAVA_KEYWORDS].map(label => ({ label, type: 'keyword' })));

/**
 * 연결 탭의 자동완성. local(MyBatis 태그, SQL 키워드, Java 키워드)은 언어 확장의 결과가 없을 때 쓴다.
 * SQL 키워드는 언어 확장이 모르므로 SQL 자리에서는 둘을 함께 보인다
 */
export function remoteCompletion(target: RemoteTarget, file: string, complete: CompletionSource): CompletionSource[] {
	const local = /\.java$/i.test(file) ? javaKeywords : complete;
	const remote: CompletionSource = async context => {
		const together = inSql(context, file);
		const fallback = () => together || context.aborted ? null : local(context);
		const word = context.matchBefore(/[\w$]*/)!;
		const before = context.state.sliceDoc(word.from - 1, word.from);
		const trigger = word.from === word.to && TRIGGERS.includes(before) ? before : undefined;
		if (word.from === word.to && !trigger && !context.explicit) {
			return fallback();
		}
		const version = await target.sync().whenSynced();
		if (version === undefined || context.aborted) {
			return fallback();
		}
		const id = ++nextId;
		const details = waitReply('linkCompletionDetails', id, DETAILS_TIMEOUT);
		const waiting = waitReply('linkCompletions', id, TIMEOUT, context);
		target.post({ type: 'linkComplete', id, trigger, ...placeOf(target, version, context.state.doc, context.pos) });
		const reply = (await waiting)?.result;
		if (!reply?.items.length || context.aborted) {
			return fallback();
		}
		// 바꿀 범위의 시작은 언어 서버가 준 곳. 같은 줄의 커서 앞일 때만 쓴다
		const line = context.state.doc.lineAt(context.pos);
		const given = reply.from?.line === line.number - 1 ? line.from + reply.from.ch : undefined;
		const from = given !== undefined && given <= context.pos ? given : word.from;
		// VS Code의 단어 자동완성(text)만으로는 언어 확장이 답했다고 볼 수 없어 local과 합친다
		const own = reply.items.some(item => item.type === 'text') ? await local(context) : null;
		const labels = new Set(own?.options.map(option => option.label.toLowerCase()));
		const wordsOnly = !together && own?.from === from && reply.items.every(item => item.type === 'text');
		const options = reply.items
			// 푼 결과는 확장이 준 순서라 정렬하기 전 자리로 찾는다
			.map((item, index) => ({ item, detail: details.then(late => late?.items[index]?.label === item.label ? late.items[index] : undefined) }))
			.filter(({ item }) => item.type !== 'text' || !labels.has(item.label.toLowerCase()))
			.sort((a, b) => (a.item.sort ?? a.item.label).localeCompare(b.item.sort ?? b.item.label))
			.map(({ item, detail }, rank) => toCompletion(item, rank, detail, context.state));
		const result: CompletionResult = { from, options: wordsOnly ? [...own.options, ...options] : options };
		// 결과가 완전하면 이어 치는 동안 다시 묻지 않고 걸러 쓴다
		return reply.incomplete ? result : { ...result, validFor: /^[\w$]*$/ };
	};
	return [
		context => inSql(context, file) ? local(context) : null,
		context => inComment(context) ? null : remote(context),
	];
}
