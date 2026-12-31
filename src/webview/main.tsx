import { useEffect, useRef, useState, type RefObject } from 'react';
import { createRoot } from 'react-dom/client';
import { clsx } from 'clsx';
import { Group, Panel, Separator, usePanelRef, type PanelImperativeHandle } from 'react-resizable-panels';
import '@vscode/codicons/dist/codicon.css';
import '@xyflow/react/dist/style.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/menu.css';
import './styles/palette.css';
import './styles/properties.css';
import './styles/tree.css';
import './styles/popup.css';
import './styles/check.css';
import './styles/gridPopup.css';
import './styles/gridContents.css';
import './styles/jsapi.css';
import './styles/links.css';
import './styles/apiTest.css';
import './styles/erd.css';
import './styles/editor.css';
import './design/canvas.css';
import { DesignProvider } from './design/designContext';
import { post } from './host';
import { useScriptJump } from './navigation';
import { EditorTabs } from './shell/editorTabs';
import { Notices } from './shell/notices';
import { RightPanel } from './shell/rightPanel';
import { SettingsButton } from './shell/settingsMenu';
import { JsApiButton, PaletteButton, QuickViewButton, TabPositionButton } from './shell/tabBarButtons';
import { useEditorStore } from './store';
import { ComponentMenu } from './ui/componentMenu';
import { DatasetPopup } from './ui/datasetWindow';
import { GridBindDialog } from './ui/gridBindDialog';
import { GridPopups } from './ui/gridPopups';
import { useLinkKeys } from './ui/linkedFile';
import { Toast } from './ui/toast';

/** The ERD needs the width: the right panel closes there and is back as it was on the way out. */
function useRoomForErd(rightPanel: RefObject<PanelImperativeHandle | null>) {
	const erd = useEditorStore(state => state.activeTab === 'erd');
	const reopen = useRef(false);
	useEffect(() => {
		if (erd) {
			reopen.current = rightPanel.current?.isCollapsed() === false;
			rightPanel.current?.collapse();
		} else if (reopen.current) {
			reopen.current = false;
			rightPanel.current?.expand();
		}
	}, [erd, rightPanel]);
}

function App() {
	const animation = useEditorStore(state => state.view.animation);
	const position = useEditorStore(state => state.view.tabPosition);
	const rightPanel = usePanelRef();
	const [rightOpen, setRightOpen] = useState(true);
	useScriptJump();
	useLinkKeys();
	useRoomForErd(rightPanel);
	useEffect(() => post({ type: 'ready' }), []);
	useEffect(() => {
		document.documentElement.dataset.animation = animation ? 'on' : 'off';
	}, [animation]);

	const toggleRight = (
		<button type="button" className={clsx('tab-panel-right codicon codicon-layout-sidebar-right', { active: rightOpen })} aria-label="오른쪽 패널"
			title={rightOpen ? '오른쪽 패널 접기' : '오른쪽 패널 펼치기'} aria-expanded={rightOpen} aria-controls="right-panel"
			onClick={() => rightOpen ? rightPanel.current?.collapse() : rightPanel.current?.expand()} />
	);
	return (
		<DesignProvider>
			<Group orientation="horizontal" className="shell">
				<Panel id="editor" minSize={200}>
					<div className="canvas-frame" data-tabs={position}>
						<Notices />
						<EditorTabs start={<><PaletteButton /><TabPositionButton /></>}
							beforePinned={<><JsApiButton /><QuickViewButton /></>}
							end={<><SettingsButton />{toggleRight}</>} />
					</div>
				</Panel>
				<Separator className={clsx('resizer', { collapsed: !rightOpen })} />
				<RightPanel panel={rightPanel} open={rightOpen} onOpen={setRightOpen} />
			</Group>
			<DatasetPopup />
			<GridBindDialog />
			<GridPopups />
			<ComponentMenu />
			<Toast />
		</DesignProvider>
	);
}

createRoot(document.getElementById('root')!).render(<App />);
