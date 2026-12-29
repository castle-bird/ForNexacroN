import { Activity, useMemo, type ReactNode } from 'react';
import { Group, Panel, Separator } from 'react-resizable-panels';
import { LINK_TABS, linkTarget } from '../../core/links';
import { DesignCanvas } from '../design/canvas';
import { CodeEditor } from '../editor/codeEditor';
import { scriptEditor, sourceEditor } from '../editor/handles';
import { post } from '../host';
import { openFile, openFromScript, openFromSource } from '../navigation';
import { useEditorStore, type EditorTab } from '../store';
import { EmptyState } from '../ui/emptyState';
import { JsApiPane } from '../ui/jsApiPane';
import { LinkPanel, useLinkHints } from '../ui/linkedFile';
import { PalettePane } from '../ui/palette';
import { Tabs } from '../ui/tabs';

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
	const meta = useEditorStore(state => state.meta);
	const includes = useEditorStore(state => state.includes);
	const apiPanelOpen = useEditorStore(state => state.apiPanelOpen);
	const width = useEditorStore(state => state.view.jsApiWidth);
	return (
		<Group orientation="horizontal" className="script-layout">
			<Panel id="script-code" minSize={200}>
				<CodeEditor mode="script" ref={scriptEditor} value={doc.scriptText} version={doc.version} readOnly={Boolean(doc.scriptReadonlyReason)}
					jsVersion={doc.jsVersion} meta={meta} includes={includes} post={post} onDefinition={openFromScript} />
			</Panel>
			{apiPanelOpen && <Separator className="resizer" />}
			{apiPanelOpen && (
				<Panel id="script-jsapi" defaultSize={width} minSize={220} maxSize="70%">
					<JsApiPane meta={meta} includes={includes} onInsert={snippet => scriptEditor.current?.insertText(snippet)} onOpenInclude={openFile} />
				</Panel>
			)}
		</Group>
	);
}

const fixed: EditorTab[] = ['design', 'script', 'source'];
const linkIds = LINK_TABS.map(tab => linkTarget(tab.id));
const labels: Record<string, string> = {
	design: 'Design', script: 'Script', source: 'Source',
	...Object.fromEntries(LINK_TABS.map(tab => [linkTarget(tab.id), tab.label])),
};

/** The tab bar of the screen and the editor of each tab. */
export function EditorTabs({ start, end }: { start: ReactNode; end: ReactNode }) {
	const loaded = useEditorStore(state => Boolean(state.doc));
	const isFdl = useEditorStore(state => state.doc?.isFdl);
	const active = useEditorStore(state => state.activeTab);
	const setActive = useEditorStore(state => state.setActiveTab);
	const hints = useLinkHints();
	const items = useMemo(() => {
		if (!loaded) {
			const loading = <EmptyState kind="loading">화면을 불러오고 있습니다…</EmptyState>;
			return Object.fromEntries([...fixed, ...linkIds].map(id => [id, loading]));
		}
		return {
			// Hidden, the canvas keeps its zoom and scroll position and stops listening to keys.
			...(isFdl || active === 'design') && { design: <Activity mode={active === 'design' ? 'visible' : 'hidden'}><DesignTab /></Activity> },
			script: <ScriptTab />,
			source: <SourceTab />,
			...Object.fromEntries(LINK_TABS.map(tab => [linkTarget(tab.id),
				<LinkPanel key={tab.id} tab={tab} active={active === linkTarget(tab.id)} post={post} />])),
		} as Record<string, ReactNode>;
	}, [loaded, isFdl, active]);
	return (
		<Tabs items={items} labels={labels} fixed={fixed} hints={hints} keepMounted={[...fixed, ...linkIds]}
			// Design edits go through the Source editor, so both editors exist from the start.
			preload={['source', 'script']}
			active={active} onActive={id => setActive(id as EditorTab)} start={start} end={end} />
	);
}
