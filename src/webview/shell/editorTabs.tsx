import { Activity, lazy, Suspense, useMemo, useRef, type ReactNode } from 'react';
import { Group, Panel, Separator } from 'react-resizable-panels';
import { linkTarget } from '../../core/links';
import { DesignCanvas } from '../design/canvas';
import { CodeEditor } from '../editor/codeEditor';
import { scriptEditor, sourceEditor } from '../editor/handles';
import { post } from '../host';
import { useLinkStore } from '../linkStore';
import { openFile, openFromScript, openFromSource } from '../navigation';
import { currentText, useEditorStore, type EditorTab } from '../store';
import { EmptyState } from '../ui/emptyState';
import { JsApiPane } from '../ui/jsApiPane';
import { useJsApiView } from '../ui/jsApiView';
import { LinkPanel, useLinkHints } from '../ui/linkedFile';
import { useLinkTabMenu } from '../ui/linkTabMenu';
import { PalettePane } from '../ui/palette';
import { useTabHistory } from '../ui/tabHistory';
import { Tabs } from '../ui/tabs';

// The diagram library and API tester are only loaded once their tabs are opened.
const UsedTablesPane = lazy(() => import('../ui/usedTablesPane').then(module => ({ default: module.UsedTablesPane })));
const TestPane = lazy(() => import('../ui/testPane').then(module => ({ default: module.TestPane })));

const setDraft = (draft: { text: string; version?: number } | undefined) => useEditorStore.setState({ draft });

function DesignTab() {
	const paletteOpen = useEditorStore(state => state.paletteOpen);
	return (
		<Group orientation="horizontal" className="design-layout">
			{paletteOpen && <Panel id="palette" defaultSize={220} minSize={150} maxSize={360}><PalettePane /></Panel>}
			{paletteOpen && <Separator className="resizer" />}
			<Panel id="design-canvas" minSize={100}><DesignCanvas /></Panel>
		</Group>
	);
}

function SourceTab() {
	const doc = useEditorStore(state => state.doc)!;
	const meta = useEditorStore(state => state.meta);
	const includes = useEditorStore(state => state.includes);
	return (
		<CodeEditor mode="source" ref={sourceEditor} onDraft={setDraft} value={doc.text} version={doc.version} jsVersion={doc.jsVersion}
			meta={meta} includes={includes} post={post} onDefinition={openFromSource} />
	);
}

function ScriptTab() {
	const doc = useEditorStore(state => state.doc)!;
	const formXml = useEditorStore(currentText);
	const meta = useEditorStore(state => state.meta);
	const includes = useEditorStore(state => state.includes);
	const apiPanelOpen = useEditorStore(state => state.apiPanelOpen);
	const width = useEditorStore(state => state.view.jsApiWidth);
	const setView = useEditorStore(state => state.setView);
	const apiView = useJsApiView();
	const pixels = useRef(width);
	const readOnly = Boolean(doc.scriptReadonlyReason);
	return (
		<Group orientation="horizontal" className="script-layout"
			onLayoutChanged={(_, { isUserInteraction }) => isUserInteraction && setView({ jsApiWidth: Math.round(pixels.current) })}>
			<Panel id="script-code" minSize={200}>
				<CodeEditor mode="script" ref={scriptEditor} value={doc.scriptText} version={doc.version} readOnly={readOnly}
					jsVersion={doc.jsVersion} meta={meta} includes={includes} formXml={formXml} post={post} onDefinition={openFromScript} />
			</Panel>
			{apiPanelOpen && <Separator className="resizer" />}
			{apiPanelOpen && (
				<Panel id="script-jsapi" defaultSize={width} minSize={220} maxSize="70%"
					onResize={size => {
						pixels.current = size.inPixels;
					}}>
					<JsApiPane view={apiView} canInsert={!readOnly} onOpenInclude={openFile}
						onInsert={text => scriptEditor.current?.insertText(text)} onClose={() => useEditorStore.setState({ apiPanelOpen: false })} />
				</Panel>
			)}
		</Group>
	);
}

const fixed: EditorTab[] = ['design', 'script', 'source', 'api'];
const pinned: EditorTab[] = ['erd'];
const pinnedIcons: Record<string, string> = { erd: 'type-hierarchy' };
const fixedLabels = { design: 'Design', script: 'Script', source: 'Source', api: 'API', erd: 'ERD' };

/** The tab bar of the screen and the editor of each tab. */
export function EditorTabs({ start, beforePinned, end }: { start: ReactNode; beforePinned?: ReactNode; end: ReactNode }) {
	const loaded = useEditorStore(state => Boolean(state.doc));
	const isFdl = useEditorStore(state => state.doc?.isFdl);
	const active = useEditorStore(state => state.activeTab);
	const setActive = useEditorStore(state => state.setActiveTab);
	const { tabPosition, tabOrder } = useEditorStore(state => state.view);
	const setView = useEditorStore(state => state.setView);
	const linkTabs = useLinkStore(state => state.tabs);
	const hints = useLinkHints();
	const { onTabMenu, menu } = useLinkTabMenu();
	const ids = [...fixed, ...linkTabs.map(tab => linkTarget(tab.id)), ...pinned];
	const labels = { ...fixedLabels, ...Object.fromEntries(linkTabs.map(tab => [linkTarget(tab.id), tab.label])) };
	useTabHistory(loaded ? active : undefined, id => setActive(id as EditorTab), id => (ids as string[]).includes(id));
	const items = useMemo(() => {
		if (!loaded) {
			const loading = <EmptyState kind="loading">화면을 불러오고 있습니다…</EmptyState>;
			return Object.fromEntries([...fixed, ...linkTabs.map(tab => linkTarget(tab.id)), ...pinned].map(id => [id, loading]));
		}
		return {
			// Hidden, the canvas keeps its zoom and scroll position and stops listening to keys.
			...(isFdl || active === 'design') && { design: <Activity mode={active === 'design' ? 'visible' : 'hidden'}><DesignTab /></Activity> },
			script: <ScriptTab />,
			source: <SourceTab />,
			api: <Suspense fallback={<EmptyState kind="loading">API 테스트를 불러오고 있습니다…</EmptyState>}><TestPane /></Suspense>,
			// Unlike Design it stays active while hidden, because it holds its own undo history.
			erd: <Suspense fallback={<EmptyState kind="loading">ERD를 불러오고 있습니다…</EmptyState>}><UsedTablesPane /></Suspense>,
			...Object.fromEntries(linkTabs.map(tab => [linkTarget(tab.id),
				<LinkPanel key={tab.id} tab={tab} active={active === linkTarget(tab.id)} post={post} />])),
		} as Record<string, ReactNode>;
	}, [loaded, isFdl, active, linkTabs]);
	return (
		<>
			<Tabs items={items} labels={labels} fixed={fixed} pinned={pinned} pinnedIcons={pinnedIcons} hints={hints} keepMounted={ids}
				// Design edits go through the Source editor, so both editors exist from the start.
				preload={['source', 'script']}
				position={tabPosition} order={tabOrder} onReorder={order => setView({ tabOrder: order })}
				onTabMenu={onTabMenu} onAdd={() => post({ type: 'addTab' })}
				active={active} onActive={id => setActive(id as EditorTab)} start={start} beforePinned={beforePinned} end={end} />
			{menu}
		</>
	);
}
