import { useEffect, useRef } from 'react';
import { autocompletion } from '@codemirror/autocomplete';
import { Compartment, EditorSelection, EditorState, Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { baseExtensions } from '../editor/baseExtensions';
import { EditorSymbols } from './symbolPicker';
import type { LinkKind, LinkToExtension } from '../../core/links';
import type { ToWebview } from '../../core/protocol';
import { jumped, showSelection } from '../editor/jumps';
import { linkLanguage } from '../editor/linkLanguages';
import { LinkedSync } from '../editor/linkedSync';
import { definitionHover, mapperLinks, mapperLinksEffect, posAt } from '../editor/mapperLinks';
import { addMissingImports, problemsChanged, remoteCompletion, remoteHover, remoteLint, remoteSignature, type RemoteTarget } from '../editor/remoteCompletion';
import { isModKey } from '../keys';
import { useLinkStore } from '../linkStore';
import { LinkBar } from './linkBar';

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
	const remoteRef = useRef<RemoteTarget>(null);
	/** 정의를 물을 때의 선택. 정의가 이 편집기 안이면 뒤로 가기 자리로 남긴다 */
	const jumpFromRef = useRef<EditorSelection>(undefined);
	const languageRef = useRef(new Compartment());
	const initialRef = useRef({ text, version });
	const pathRef = useRef(path);
	pathRef.current = path;
	const dialect = useLinkStore(state => state.options.sqlDialect);
	const marks = useLinkStore(state => state.marks[kind]);
	const problems = useLinkStore(state => state.diagnostics[kind]);
	const problemsRef = useRef(problems);
	const reveal = useLinkStore(state => state.reveal);

	useEffect(() => {
		const remote: RemoteTarget = { kind, token, post, sync: () => sync };
		const goToDefinition = (view: EditorView, pos: number) => {
			sync.whenSettled(() => {
				const { doc, selection } = view.state;
				const line = doc.lineAt(Math.min(pos, doc.length));
				jumpFromRef.current = selection;
				post({ type: 'linkDefinition', kind, token, version: sync.version, line: line.number - 1, ch: Math.min(pos, doc.length) - line.from });
			});
			return true;
		};
		const view = new EditorView({
			parent: hostRef.current!,
			state: EditorState.create({
				doc: initialRef.current.text,
				extensions: [
					baseExtensions(token),
					remoteLint(remote, () => problemsRef.current?.token === token ? problemsRef.current : undefined),
					mapperLinks(goToDefinition),
					definitionHover({ remote: true, isXml: () => /\.xml$/i.test(pathRef.current) }),
					remoteHover(remote),
					remoteSignature(remote),
					languageRef.current.of([]),
					Prec.high(keymap.of([
						{ key: 'F12', run: target => goToDefinition(target, target.state.selection.main.head) },
					])),
					// VS Code처럼 Ctrl+클릭은 정의로 이동, 커서 추가는 Alt+클릭
					EditorView.clickAddsSelectionRange.of(event => event.altKey),
					EditorView.domEventHandlers({
						mousedown(event, target) {
							const pos = event.button === 0 && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
								? target.posAtCoords({ x: event.clientX, y: event.clientY }) : null;
							if (pos === null || !target.state.wordAt(pos)) {
								return false;
							}
							event.preventDefault();
							target.dispatch({ selection: { anchor: pos } });
							target.focus();
							return goToDefinition(target, pos);
						},
					}),
					EditorView.updateListener.of(update => {
						if (update.docChanged && sync.changed()) {
							useLinkStore.getState().markDirty(kind);
						}
						if (/\.java$/i.test(pathRef.current) && update.transactions.some(tr => tr.isUserEvent('input.paste'))) {
							void addMissingImports(remote, update.view);
						}
					}),
				],
			}),
		});
		const sync = new LinkedSync(view, kind, token, initialRef.current.text, initialRef.current.version, post,
			notice => useLinkStore.setState({ notice }));
		viewRef.current = view;
		syncRef.current = sync;
		remoteRef.current = remote;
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
		viewRef.current?.dispatch({ effects: languageRef.current.reconfigure([lang, autocompletion({ activateOnTypingDelay: 0, override: remoteCompletion(remoteRef.current!, path, complete) })]) });
	}, [path, dialect]);

	useEffect(() => syncRef.current?.external(text, version), [text, version]);

	useEffect(() => {
		// 입력 중에 온 목록은 자리가 어긋난다. 입력이 반영되면 확장이 다시 보낸다
		if (marks?.token === token && syncRef.current?.settled && syncRef.current.version === marks.version) {
			viewRef.current?.dispatch({ effects: mapperLinksEffect(marks.items) });
		}
	}, [marks, token, version]);

	useEffect(() => {
		problemsRef.current = problems;
		viewRef.current?.dispatch({ effects: problemsChanged.of(null) });
	}, [problems]);

	useEffect(() => {
		const view = viewRef.current;
		if (!active) {
			// 다른 탭으로 가는 이동은 탭 기록에 남는다
			jumpFromRef.current = undefined;
		}
		if (!active || !view || reveal?.kind !== kind) {
			return;
		}
		const frame = requestAnimationFrame(() => {
			const { doc } = view.state;
			const start = posAt(doc, reveal.range.line, reveal.range.ch);
			const end = posAt(doc, reveal.range.endLine, reveal.range.endCh);
			// 커서만 가면 어디로 갔는지 보이지 않으므로 빈 범위면 그 자리 단어를 고른다
			const word = end > start ? undefined : view.state.wordAt(start);
			const from = jumpFromRef.current;
			const to = EditorSelection.single(word?.from ?? start, word?.to ?? end);
			jumpFromRef.current = undefined;
			showSelection(view, to);
			if (from) {
				jumped(() => showSelection(view, from), () => showSelection(view, to));
			}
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
			if (isModKey(event, 's') && !event.shiftKey) {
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
			<LinkBar path={path} dirty={dirty} onRun={run} />
			<div className="fnx-cm-host code-editor" ref={hostRef} data-testid={`editor-link-${kind}`}><EditorSymbols editor={viewRef} file={path} /></div>
		</>
	);
}
