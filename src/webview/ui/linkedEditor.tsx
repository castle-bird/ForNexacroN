import { useEffect, useRef } from 'react';
import { acceptCompletion, autocompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab, redo } from '@codemirror/commands';
import { bracketMatching, foldGutter, indentOnInput } from '@codemirror/language';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, Prec } from '@codemirror/state';
import { EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view';
import { vsCodeDark } from '@fsegurai/codemirror-theme-vscode-dark';
import { vsCodeLight } from '@fsegurai/codemirror-theme-vscode-light';
import type { LinkKind, LinkToExtension } from '../../core/links';
import { javaHitAt, xmlHitAt } from '../../core/mapperLink';
import type { ToWebview } from '../../core/protocol';
import { linkLanguage } from '../editor/linkLanguages';
import { LinkedSync } from '../editor/linkedSync';
import { mapperLinks, mapperLinksEffect, posAt } from '../editor/mapperLinks';
import { useLinkStore } from '../linkStore';

interface LinkedEditorProps {
	kind: LinkKind;
	token: number;
	path: string;
	text: string;
	version: number;
	dirty: boolean;
	active: boolean;
	post: (msg: LinkToExtension) => void;
}

/** 연결 하나의 편집기. 다른 파일을 연결하면 token(key)으로 새로 만들고, 파일 이름만 바뀌면 그대로 쓴다 */
export default function LinkedEditor({ kind, token, path, text, version, dirty, active, post }: LinkedEditorProps) {
	const hostRef = useRef<HTMLDivElement>(null);
	const viewRef = useRef<EditorView>(null);
	const syncRef = useRef<LinkedSync>(null);
	const languageRef = useRef(new Compartment());
	const initialRef = useRef({ text, version });
	const pathRef = useRef(path);
	pathRef.current = path;
	const dialect = useLinkStore(state => state.sqlDialect);
	const marks = useLinkStore(state => state.marks[kind]);
	const reveal = useLinkStore(state => state.reveal);

	useEffect(() => {
		const jump = (view: EditorView, pos: number) => {
			const content = view.state.doc.toString();
			const file = pathRef.current;
			const hit = /\.java$/i.test(file) ? javaHitAt(content, pos) : /\.xml$/i.test(file) ? xmlHitAt(content, pos) : undefined;
			if (hit) {
				const line = view.state.doc.lineAt(pos);
				sync.whenSettled(() => post({ type: 'mapperJump', kind, token, version: sync.version, line: line.number - 1, ch: pos - line.from }));
			}
			return Boolean(hit);
		};
		const view = new EditorView({
			parent: hostRef.current!,
			state: EditorState.create({
				doc: initialRef.current.text,
				extensions: [
					EditorView.cspNonce.of(document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce ?? ''),
					mapperLinks(jump),
					lineNumbers(),
					highlightActiveLineGutter(),
					highlightActiveLine(),
					foldGutter(),
					history(),
					indentOnInput(),
					bracketMatching(),
					highlightSelectionMatches(),
					languageRef.current.of([]),
					Prec.high(keymap.of([
						{ key: 'Tab', run: acceptCompletion },
						{ key: 'Mod-Shift-z', run: redo, preventDefault: true },
						{ key: 'F12', run: target => jump(target, target.state.selection.main.head) },
					])),
					keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
					document.body.classList.contains('vscode-light') ? vsCodeLight : vsCodeDark,
					EditorView.theme({
						'&': { height: '100%', fontSize: 'var(--vscode-editor-font-size, 13px)' },
						'.cm-scroller': { fontFamily: 'var(--vscode-editor-font-family, Consolas, monospace)' },
					}),
					EditorView.domEventHandlers({
						mousedown(event, target) {
							const pos = event.button === 0 && (event.ctrlKey || event.metaKey) ? target.posAtCoords({ x: event.clientX, y: event.clientY }) : null;
							if (pos === null || !jump(target, pos)) {
								return false;
							}
							event.preventDefault();
							return true;
						},
					}),
					EditorView.updateListener.of(update => {
						if (update.docChanged && sync.changed()) {
							useLinkStore.getState().markDirty(kind);
						}
					}),
				],
			}),
		});
		const sync = new LinkedSync(view, kind, token, initialRef.current.text, initialRef.current.version, post,
			notice => useLinkStore.setState({ notice }));
		viewRef.current = view;
		syncRef.current = sync;
		const onMessage = ({ data }: MessageEvent<ToWebview | undefined>) => {
			if (data?.type === 'linkAck' && data.token === token) {
				sync.ack(data);
			}
		};
		window.addEventListener('message', onMessage);
		return () => {
			window.removeEventListener('message', onMessage);
			view.destroy();
		};
	}, [kind, token, post]);

	useEffect(() => {
		const { lang, complete } = linkLanguage(path, initialRef.current.text, dialect);
		viewRef.current?.dispatch({ effects: languageRef.current.reconfigure([lang, autocompletion({ activateOnTypingDelay: 0, override: [complete] })]) });
	}, [path, dialect]);

	useEffect(() => syncRef.current?.external(text, version), [text, version]);

	useEffect(() => {
		// 입력 중에 온 목록은 자리가 어긋난다. 입력이 반영되면 확장이 다시 보낸다
		if (marks?.token === token && syncRef.current?.settled && syncRef.current.version === marks.version) {
			viewRef.current?.dispatch({ effects: mapperLinksEffect(marks.items) });
		}
	}, [marks, token, version]);

	useEffect(() => {
		const view = viewRef.current;
		if (!active || !view || reveal?.kind !== kind) {
			return;
		}
		const frame = requestAnimationFrame(() => {
			const { doc } = view.state;
			const anchor = posAt(doc, reveal.range.line, reveal.range.ch);
			view.dispatch({
				selection: { anchor, head: posAt(doc, reveal.range.endLine, reveal.range.endCh) },
				effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
			});
			view.focus();
			useLinkStore.setState({ reveal: undefined });
		});
		return () => cancelAnimationFrame(frame);
	}, [active, kind, reveal]);

	useEffect(() => {
		if (!active) {
			return;
		}
		// VS Code 웹뷰는 키를 window에서 VS Code로 넘긴다. 그러면 화면(.xfdl)이 저장되므로 먼저 가로챈다
		const onKey = (event: KeyboardEvent) => {
			if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') {
				event.preventDefault();
				event.stopPropagation();
				syncRef.current?.whenSettled(() => post({ type: 'saveLink', kind, token }));
			}
		};
		window.addEventListener('keydown', onKey, true);
		return () => window.removeEventListener('keydown', onKey, true);
	}, [active, kind, post, token]);

	const run = (type: 'saveLink' | 'openLink' | 'unlink') => syncRef.current?.whenSettled(() => post({ type, kind, token }));
	return (
		<>
			<div className="fnx-link-bar">
				<span className="fnx-link-path" title={path}>{path}</span>
				{dirty && <span className="fnx-link-dirty">저장 안 됨</span>}
				<button type="button" className="fnx-tool-btn" disabled={!dirty} title="Ctrl+S" onClick={() => run('saveLink')}>저장</button>
				<button type="button" className="fnx-tool-btn" onClick={() => run('openLink')}>VS Code 편집기로 열기</button>
				<button type="button" className="fnx-tool-btn" onClick={() => run('unlink')}>연결 해제</button>
			</div>
			<div className="fnx-cm-host" ref={hostRef} data-testid={`editor-link-${kind}`} />
		</>
	);
}
