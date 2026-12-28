import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { acceptCompletion, autocompletion, startCompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab, redo } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { xml } from '@codemirror/lang-xml';
import { bracketMatching, foldGutter, indentOnInput } from '@codemirror/language';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { EditorState, Prec, Transaction, type Extension } from '@codemirror/state';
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
import { createScriptCompletion, createSourceCompletion, resolveScriptHover } from './completions';

export interface CodeEditorHandle {
	insertText: (snippet: string) => void;
}

interface CodeEditorProps {
	mode: 'source' | 'script';
	value: string;
	version: number;
	jsVersion: JsVersion;
	meta?: SdkMetaIndex;
	includes: readonly IncludedScriptInfo[];
	post: (msg: ToExtension) => void;
	onOpenInclude: (specifier: string) => void;
}

const extraKeys = Prec.high(keymap.of([
	{ key: 'Tab', run: acceptCompletion },
	{ key: 'Mod-Shift-z', run: redo, preventDefault: true },
]));

export const CodeEditor = forwardRef<CodeEditorHandle, CodeEditorProps>(function CodeEditor(
	{ mode, value, version, jsVersion, meta, includes, post, onOpenInclude },
	ref,
) {
	const hostRef = useRef<HTMLDivElement | null>(null);
	const viewRef = useRef<EditorView | null>(null);
	const metaRef = useRef(meta);
	const includesRef = useRef(includes);
	const jsVersionRef = useRef(jsVersion);
	const postRef = useRef(post);
	const onOpenIncludeRef = useRef(onOpenInclude);
	const initialValueRef = useRef(value);
	const syncRef = useRef<{
		base: number;
		inFlight: boolean;
		remote: boolean;
		queued?: string;
	}>({ base: version, inFlight: false, remote: false });

	metaRef.current = meta;
	includesRef.current = includes;
	jsVersionRef.current = jsVersion;
	postRef.current = post;
	onOpenIncludeRef.current = onOpenInclude;

	useImperativeHandle(ref, () => ({
		insertText(snippet: string) {
			const view = viewRef.current;
			if (!view) {
				return;
			}
			const { from, to } = view.state.selection.main;
			view.dispatch({
				changes: { from, to, insert: snippet },
				selection: { anchor: from + snippet.length },
			});
			view.focus();
		},
	}), []);

	useEffect(() => {
		const container = hostRef.current;
		if (!container) {
			return;
		}
		const sendText = (nextText: string) => {
			syncRef.current.inFlight = true;
			postRef.current({
				type: 'setCode',
				target: mode,
				version: syncRef.current.base,
				text: nextText,
			});
		};

		const isLight = document.body.classList.contains('vscode-light');
		const cspNonce = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce ?? '';
		const extensions: Extension[] = [
			EditorView.cspNonce.of(cspNonce),
			lineNumbers(),
			highlightActiveLineGutter(),
			highlightActiveLine(),
			foldGutter(),
			history(),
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
				if (syncRef.current.inFlight) {
					syncRef.current.queued = nextText;
				} else {
					sendText(nextText);
				}

				// `.` 또는 `<` 입력 시 자동완성 팝업을 즉시 띄운다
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
				lintGutter(),
				linter((view) => {
					const code = view.state.doc.toString();
					const issues = lintXscript(code, jsVersionRef.current);
					const diags: Diagnostic[] = issues.map(issue => ({
						from: issue.from,
						to: Math.max(issue.to, issue.from),
						severity: issue.severity,
						message: issue.message,
					}));
					const pre = preprocessXscript(code);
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
				hoverTooltip((view, pos) => resolveScriptHover(
					view.state.doc.toString(),
					pos,
					metaRef.current,
					includesRef.current,
				)),
				EditorView.domEventHandlers({
					mousedown(event, view) {
						if (!(event.ctrlKey || event.metaKey)) {
							return false;
						}
						const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
						if (pos === null) {
							return false;
						}
						const pre = preprocessXscript(view.state.doc.toString());
						const hit = pre.includes.find(inc => pos >= inc.specStart && pos <= inc.specEnd);
						if (hit) {
							event.preventDefault();
							onOpenIncludeRef.current(hit.specifier);
							return true;
						}
						return false;
					},
				}),
			);
		}

		const state = EditorState.create({
			doc: initialValueRef.current,
			extensions,
		});
		const view = new EditorView({ state, parent: container });
		viewRef.current = view;

		const onMessage = ({ data }: MessageEvent<ToWebview>) => {
			if (!data || data.type !== 'codeAck' || data.target !== mode) {
				return;
			}
			const s = syncRef.current;
			s.inFlight = false;
			if (!data.ok) {
				s.queued = undefined;
				s.base = Math.min(s.base, data.version - 1);
				return;
			}
			s.base = data.version;
			if (s.queued !== undefined) {
				const queued = s.queued;
				s.queued = undefined;
				sendText(queued);
			}
		};
		window.addEventListener('message', onMessage);

		return () => {
			window.removeEventListener('message', onMessage);
			view.destroy();
			viewRef.current = null;
		};
	}, [mode]);

	// 외부(VS Code 다른 편집기·파일 변경) 문서 갱신만 반영한다. 본인이 보낸 편집(inFlight 또는 base 이하 버전)은 건너뛴다.
	useEffect(() => {
		const view = viewRef.current;
		const s = syncRef.current;
		if (!view || s.inFlight || version <= s.base) {
			return;
		}
		s.base = version;
		const current = view.state.doc.toString();
		const diff = planMinimalReplace(current, value);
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
