import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { acceptCompletion, autocompletion, startCompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab, isolateHistory, redo, undo } from '@codemirror/commands';
import type { TextEditPlan } from '../../core/xfdl';
import { javascript } from '@codemirror/lang-javascript';
import { xml } from '@codemirror/lang-xml';
import { bracketMatching, foldGutter, indentOnInput } from '@codemirror/language';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, Prec, Transaction, type Extension } from '@codemirror/state';
import {
	EditorView,
	highlightActiveLine,
	highlightActiveLineGutter,
	hoverTooltip,
	keymap,
	lineNumbers,
} from '@codemirror/view';
import { vsCodeDark } from '@fsegurai/codemirror-theme-vscode-dark';
import { vsCodeLight } from '@fsegurai/codemirror-theme-vscode-light';
import type { SdkMetaIndex } from '../../core/metainfoTypes';
import type { IncludedScriptInfo, JsVersion, ToExtension, ToWebview } from '../../core/protocol';
import { planMinimalReplace } from '../../core/xfdl';
import { lintXscript, preprocessXscript } from '../../core/xscript';
import { definitionKeys } from './definitions';
import { createScriptCompletion, createSourceCompletion, resolveScriptHover } from './completions';
import { transactionLinks } from './transactionLinks';

export interface CodeEditorHandle {
	reveal: (text: string, offset: number) => void;
	/** With `join`, quick repeated edits such as arrow keys become one undo step. */
	editDesign: (expected: string, edits: TextEditPlan[], join?: boolean) => boolean;
	historyStep: (forward: boolean) => void;
	insertText: (snippet: string) => void;
}

interface CodeEditorProps {
	mode: 'source' | 'script';
	value: string;
	version: number;
	readOnly?: boolean;
	jsVersion: JsVersion;
	meta?: SdkMetaIndex;
	includes: readonly IncludedScriptInfo[];
	post: (msg: ToExtension) => void;
	onDraft?: (draft: { text: string; version?: number } | undefined) => void;
	onDefinition: (text: string, position: number) => boolean;
}

const extraKeys = Prec.high(keymap.of([
	{ key: 'Tab', run: acceptCompletion },
	{ key: 'Mod-Shift-z', run: redo, preventDefault: true },
]));

let globalRequestId = 0;

export const CodeEditor = forwardRef<CodeEditorHandle, CodeEditorProps>(function CodeEditor(
	{ mode, value, version, readOnly = false, jsVersion, meta, includes, post, onDefinition, onDraft },
	ref,
) {
	const hostRef = useRef<HTMLDivElement | null>(null);
	const viewRef = useRef<EditorView | null>(null);
	const readOnlyCompartmentRef = useRef(new Compartment());
	const metaRef = useRef(meta);
	const includesRef = useRef(includes);
	const jsVersionRef = useRef(jsVersion);
	const postRef = useRef(post);
	const onDefinitionRef = useRef(onDefinition);
	const initialRef = useRef({ value, readOnly });
	const syncRef = useRef<{
		base: number;
		inFlightId: number | null;
		remote: boolean;
		queued?: string;
		pendingExternal?: { value: string; version: number };
	}>({ base: version, inFlightId: null, remote: false });

	metaRef.current = meta;
	includesRef.current = includes;
	jsVersionRef.current = jsVersion;
	postRef.current = post;
	onDefinitionRef.current = onDefinition;

	useImperativeHandle(ref, () => ({
		reveal(text, offset) {
			const view = viewRef.current;
			if (view && view.state.doc.toString() === text) {
				view.dispatch({ selection: { anchor: offset }, effects: EditorView.scrollIntoView(offset, { y: 'center' }) });
				view.focus();
			}
		},
		editDesign(expected, edits, join) {
			const view = viewRef.current;
			if (!view || mode !== 'source' || view.state.readOnly) {
				return false;
			}
			const text = view.state.doc.toString();
			if (text !== expected.replace(/\r\n/g, '\n')) {
				return false;
			}
			if (!edits.length) {
				return false;
			}
			view.dispatch({
				changes: edits.sort((a, b) => a.start - b.start).map(edit => ({ from: edit.start, to: edit.end, insert: edit.text })),
				...join ? { userEvent: 'input.type.nudge' } : { annotations: isolateHistory.of('full') },
			});
			return true;
		},
		historyStep(forward) {
			const view = viewRef.current;
			if (view) {
				(forward ? redo : undo)(view);
			}
		},
		insertText(snippet: string) {
			const view = viewRef.current;
			if (!view || view.state.readOnly) {
				return;
			}
			const { from, to } = view.state.selection.main;
			view.dispatch({
				changes: { from, to, insert: snippet },
				selection: { anchor: from + snippet.length },
			});
			view.focus();
		},
	}), [mode]);

	useEffect(() => {
		const container = hostRef.current;
		if (!container) {
			return;
		}
		const applyExternal = (view: EditorView, nextValue: string, nextVersion: number) => {
			const s = syncRef.current;
			s.base = nextVersion;
			const current = view.state.doc.toString();
			const normalizedNext = nextValue.replace(/\r\n/g, '\n');
			const diff = planMinimalReplace(current, normalizedNext);
			if (!diff) {
				return;
			}
			s.remote = true;
			try {
				view.dispatch({
					changes: { from: diff.start, to: diff.end, insert: diff.text },
					annotations: Transaction.addToHistory.of(false),
				});
			} finally {
				s.remote = false;
			}
		};

		const sendText = (nextText: string) => {
			const requestId = ++globalRequestId;
			syncRef.current.inFlightId = requestId;
			postRef.current({
				type: 'setCode',
				requestId,
				target: mode,
				version: syncRef.current.base,
				text: nextText,
			});
		};

		const isLight = document.body.classList.contains('vscode-light');
		const cspNonce = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce ?? '';
		const readOnlyComp = readOnlyCompartmentRef.current;
		const extensions: Extension[] = [
			EditorView.cspNonce.of(cspNonce),
			readOnlyComp.of(EditorState.readOnly.of(initialRef.current.readOnly)),
			lineNumbers(),
			highlightActiveLineGutter(),
			highlightActiveLine(),
			foldGutter(),
			history({ joinToEvent: (transaction, adjacent) => adjacent || transaction.isUserEvent('input.type.nudge') }),
			indentOnInput(),
			bracketMatching(),
			highlightSelectionMatches(),
			extraKeys,
			keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
			isLight ? vsCodeLight : vsCodeDark,
			EditorView.theme({
				'&': { height: '100%', fontSize: 'var(--vscode-editor-font-size, 13px)' },
				'.cm-scroller': { fontFamily: 'var(--vscode-editor-font-family, Consolas, monospace)' },
			}),
			// 실행 취소·다시 실행은 CodeMirror만 처리: VS Code 웹뷰가 키를 가로채 문서를 한 번 더 되돌리는 충돌을 막는다.
			EditorView.domEventObservers({
				keydown(event) {
					const mod = (event.ctrlKey || event.metaKey) && !event.altKey;
					const lower = event.key.toLowerCase();
					if (mod && (lower === 'z' || lower === 'y')) {
						event.stopPropagation();
					}
				},
			}),
			EditorView.updateListener.of((update) => {
				if (!update.docChanged || syncRef.current.remote) {
					return;
				}
				const nextText = update.state.doc.toString();
				// Design must see the local transaction before the host echoes the new XML.
				onDraft?.({ text: nextText });
				if (syncRef.current.inFlightId !== null) {
					syncRef.current.queued = nextText;
				} else {
					sendText(nextText);
				}

				if (update.transactions.some(tr => tr.isUserEvent('input.type'))) {
					let inserted = '';
					update.changes.iterChanges((_fa, _ta, _fb, _tb, text) => {
						inserted += text.toString();
					});
					if ((mode === 'script' && inserted === '.') || (mode === 'source' && (inserted === '<' || inserted === ' '))) {
						window.setTimeout(() => {
							if (viewRef.current === update.view) {
								startCompletion(update.view);
							}
						}, 0);
					}
				}
			}),
		];

		if (mode === 'source') {
			extensions.push(
				xml(),
				autocompletion({
					activateOnTyping: true,
					activateOnTypingDelay: 0,
					override: [createSourceCompletion(() => metaRef.current)],
				}),
			);
		} else {
			extensions.push(
				javascript({ typescript: true }),
				transactionLinks(msg => postRef.current(msg)),
				lintGutter(),
				linter((view) => {
					const code = view.state.doc.toString();
					const pre = preprocessXscript(code);
					const issues = lintXscript(code, jsVersionRef.current, pre);
					const diags: Diagnostic[] = issues.map(issue => ({
						from: issue.from,
						to: Math.max(issue.to, issue.from),
						severity: issue.severity,
						message: issue.message,
					}));
					const includeMap = new Map(includesRef.current.map(i => [i.specifier, i]));
					for (const inc of pre.includes) {
						const info = includeMap.get(inc.specifier);
						if (info && !info.resolvedPath) {
							diags.push({
								from: inc.specStart,
								to: inc.specEnd,
								severity: 'warning',
								message: `include 대상 파일을 프로젝트에서 찾지 못했습니다: ${inc.specifier}`,
							});
						}
					}
					return diags;
				}, { delay: 250 }),
				autocompletion({
					activateOnTyping: true,
					activateOnTypingDelay: 0,
					override: [createScriptCompletion(() => metaRef.current, () => includesRef.current)],
				}),
				hoverTooltip((view, pos) => {
					const line = view.state.doc.lineAt(pos);
					return resolveScriptHover(
						line.text,
						line.from,
						pos,
						metaRef.current,
						includesRef.current,
					);
				}),
			);
		}
		// After the mode's own handlers, which know more about their calls.
		extensions.push(definitionKeys((text, position) => onDefinitionRef.current(text, position)));

		const state = EditorState.create({
			doc: initialRef.current.value.replace(/\r\n/g, '\n'),
			extensions,
		});
		const view = new EditorView({ state, parent: container });
		viewRef.current = view;

		const onMessage = ({ data }: MessageEvent<ToWebview>) => {
			if (!data || data.type !== 'codeAck' || data.target !== mode) {
				return;
			}
			const s = syncRef.current;
			// 이 인스턴스가 보낸 현재 요청이 아니면 무시한다
			if (s.inFlightId !== data.requestId) {
				return;
			}
			s.inFlightId = null;

			if (!data.ok) {
				onDraft?.(undefined);
				if (data.reason === 'validation') {
					// 입력 검증 실패(예: `]]>`): 문서 버전은 그대로이므로 base를 유지하고 다음 수정이 바로 통과하게 둔다.
					s.base = data.version;
					s.queued = undefined;
					return;
				}
				// 버전 충돌/적용 실패: 호스트가 보낸 최신 스냅샷으로 재동기화한다.
				s.queued = undefined;
				s.base = -1;
				if (s.pendingExternal) {
					const ext = s.pendingExternal;
					s.pendingExternal = undefined;
					applyExternal(view, ext.value, ext.version);
				}
				return;
			}

			s.base = data.version;
			if (s.queued !== undefined) {
				const queued = s.queued;
				s.queued = undefined;
				sendText(queued);
			} else {
				const ext = s.pendingExternal;
				s.pendingExternal = undefined;
				// The acknowledgement can arrive before the matching document snapshot.
				onDraft?.({ text: view.state.doc.toString(), version: data.version });
				if (ext && ext.version > s.base) {
					applyExternal(view, ext.value, ext.version);
				}
			}
		};
		window.addEventListener('message', onMessage);

		return () => {
			window.removeEventListener('message', onMessage);
			view.destroy();
			viewRef.current = null;
		};
	}, [mode, onDraft]);

	useEffect(() => {
		const view = viewRef.current;
		if (view) {
			view.dispatch({ effects: readOnlyCompartmentRef.current.reconfigure(EditorState.readOnly.of(readOnly)) });
		}
	}, [readOnly]);

	// 외부(다른 탭·VS Code 편집기·Revert)에서 온 최신 문서 변경을 반영한다.
	useEffect(() => {
		const view = viewRef.current;
		const s = syncRef.current;
		if (!view) {
			return;
		}
		if (s.inFlightId !== null) {
			// inFlight 중 도착한 더 새 스냅샷은 보관했다가 ack 뒤 version > base면 반영한다
			if (!s.pendingExternal || version >= s.pendingExternal.version) {
				s.pendingExternal = { value, version };
			}
			return;
		}
		if (version <= s.base) {
			return;
		}
		s.base = version;
		const current = view.state.doc.toString();
		const normalizedNext = value.replace(/\r\n/g, '\n');
		const diff = planMinimalReplace(current, normalizedNext);
		if (!diff) {
			return;
		}
		s.remote = true;
		try {
			view.dispatch({
				changes: { from: diff.start, to: diff.end, insert: diff.text },
				annotations: Transaction.addToHistory.of(false),
			});
		} finally {
			s.remote = false;
		}
	}, [value, version]);

	return <div className="fnx-cm-host" ref={hostRef} data-testid={`editor-${mode}`} />;
});
