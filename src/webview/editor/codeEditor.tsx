import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { autocompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { xml } from '@codemirror/lang-xml';
import { bracketMatching, foldGutter, indentOnInput } from '@codemirror/language';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { EditorState, type Extension } from '@codemirror/state';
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
import type { IncludedScriptInfo, JsVersion } from '../../core/protocol';
import { lintXscript, preprocessXscript } from '../../core/xscript';
import { createScriptCompletion, createSourceCompletion, resolveScriptHover } from './completions';

export interface CodeEditorHandle {
	insertText: (snippet: string) => void;
}

interface CodeEditorProps {
	mode: 'source' | 'script';
	value: string;
	jsVersion: JsVersion;
	meta?: SdkMetaIndex;
	includes: readonly IncludedScriptInfo[];
	onChange: (nextValue: string) => void;
	onOpenInclude: (specifier: string) => void;
}

export const CodeEditor = forwardRef<CodeEditorHandle, CodeEditorProps>(function CodeEditor(
	{ mode, value, jsVersion, meta, includes, onChange, onOpenInclude },
	ref,
) {
	const hostRef = useRef<HTMLDivElement | null>(null);
	const viewRef = useRef<EditorView | null>(null);
	const metaRef = useRef(meta);
	const includesRef = useRef(includes);
	const jsVersionRef = useRef(jsVersion);
	const onChangeRef = useRef(onChange);
	const onOpenIncludeRef = useRef(onOpenInclude);
	const suppressChangeRef = useRef(false);
	const initialValueRef = useRef(value);

	metaRef.current = meta;
	includesRef.current = includes;
	jsVersionRef.current = jsVersion;
	onChangeRef.current = onChange;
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
			keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
			isLight ? vsCodeLight : vsCodeDark,
			EditorView.theme({
				'&': { height: '100%', fontSize: 'var(--vscode-editor-font-size, 13px)' },
				'.cm-scroller': { fontFamily: 'var(--vscode-editor-font-family, Consolas, monospace)' },
			}),
			EditorView.updateListener.of((update) => {
				if (update.docChanged && !suppressChangeRef.current) {
					onChangeRef.current(update.state.doc.toString());
				}
			}),
		];

		if (mode === 'source') {
			extensions.push(
				xml(),
				autocompletion({ override: [createSourceCompletion(() => metaRef.current)] }),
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

		return () => {
			view.destroy();
			viewRef.current = null;
		};
	}, [mode]);

	// 외부 문서 갱신 시 편집기 본문 동기화 (현재 값과 같으면 커서 보존)
	useEffect(() => {
		const view = viewRef.current;
		if (!view) {
			return;
		}
		const current = view.state.doc.toString();
		if (current === value) {
			return;
		}
		suppressChangeRef.current = true;
		view.dispatch({
			changes: { from: 0, to: current.length, insert: value },
		});
		suppressChangeRef.current = false;
	}, [value]);

	return <div className="fnx-cm-host" ref={hostRef} data-testid={`editor-${mode}`} />;
});
