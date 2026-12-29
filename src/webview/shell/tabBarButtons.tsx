import { clsx } from 'clsx';
import type { BuildStatus } from '../../core/protocol';
import { useDesign } from '../design/designContext';
import { post } from '../host';
import { useEditorStore } from '../store';

export function PaletteButton() {
	const open = useEditorStore(state => state.paletteOpen);
	const design = useEditorStore(state => state.activeTab === 'design');
	const { setTool } = useDesign();
	return (
		<button type="button" className={clsx('tab-palette codicon codicon-layout-sidebar-left', { active: open })} aria-label="Palette"
			title={open ? 'Palette 접기' : 'Palette 펼치기'} aria-expanded={open} disabled={!design} onClick={() => {
				setTool(undefined);
				useEditorStore.setState({ paletteOpen: !open });
			}} />
	);
}

export function TabPositionButton() {
	const position = useEditorStore(state => state.view.tabPosition);
	const setView = useEditorStore(state => state.setView);
	const next = position === 'top' ? 'bottom' : 'top';
	const title = `탭 줄을 ${next === 'top' ? '위' : '아래'}로 옮기기`;
	return (
		<button type="button" className={clsx('tab-move codicon', next === 'top' ? 'codicon-arrow-up' : 'codicon-arrow-down')}
			title={title} aria-label={title} onClick={() => setView({ tabPosition: next })} />
	);
}

export function JsApiButton() {
	const open = useEditorStore(state => state.apiPanelOpen);
	const script = useEditorStore(state => state.activeTab === 'script' && Boolean(state.doc));
	return (
		<button type="button" className={clsx('tab-jsapi codicon codicon-symbol-method', { active: open })} aria-label="JS API"
			title={open ? 'JS API 접기' : 'JS API 펼치기'} aria-expanded={open} disabled={!script}
			onClick={() => useEditorStore.setState({ apiPanelOpen: !open })} />
	);
}

const buildLabels: Record<BuildStatus, string> = {
	idle: '아직 빌드하지 않음', building: '빌드 중', ready: '빌드 성공', failed: '빌드 실패', blocked: '빌드할 수 없음',
};

export function QuickViewButton() {
	const service = useEditorStore(state => state.project?.formServiceUri);
	const { status, message } = useEditorStore(state => state.build);
	const building = status === 'building';
	const title = service ? 'QuickView로 실행 · ' + (message ?? buildLabels[status]) : 'form 서비스에 등록된 화면만 QuickView로 실행할 수 있습니다';
	return (
		<button type="button" className={clsx('tab-run codicon', building ? 'codicon-loading codicon-modifier-spin' : 'codicon-play')}
			data-status={status} aria-label="QuickView" title={title} disabled={!service || building} onClick={() => post({ type: 'openQuickView' })} />
	);
}
