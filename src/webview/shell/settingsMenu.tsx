import { lazy, Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import { clsx } from 'clsx';
import type { SettingItem } from '../../core/protocol';
import { post } from '../host';
import { useEditorStore } from '../store';
import { Menu, MenuItem, MenuSeparator, Submenu } from '../ui/menu';

// Its preview needs the Java grammar, which few screens use.
const ThemeColorsEditor = lazy(() => import('../ui/themeColorsEditor').then(module => ({ default: module.ThemeColorsEditor })));

function Check({ on, label, change, radio }: { on: boolean; label: string; change: () => void; radio?: boolean }) {
	return (
		<button type="button" role={radio ? 'menuitemradio' : 'menuitemcheckbox'} aria-checked={on} onClick={change}>
			<span className="menu-label"><span className={'codicon codicon-' + (on ? 'check' : 'blank')} />{label}</span>
		</button>
	);
}

export function SettingsButton() {
	const [anchor, setAnchor] = useState<HTMLElement>();
	const [colors, setColors] = useState(false);
	const view = useEditorStore(state => state.view);
	const setView = useEditorStore(state => state.setView);
	const meta = useEditorStore(state => state.meta);
	const metaSource = useEditorStore(state => state.metaSource);
	const close = () => setAnchor(undefined);
	const pick = (values: Partial<typeof view>) => () => {
		close();
		setView(values);
	};
	const open = (item: SettingItem) => () => post({ type: 'openSetting', item });
	const sdk = meta ? 'SDK ' + meta.sdkVersion : metaSource === 'loading' ? 'SDK 불러오는 중' : 'SDK 미설정';
	return (
		<>
			<button type="button" className={clsx('tab-settings codicon codicon-settings-gear', { active: anchor, 'has-problem': metaSource === 'missing' })}
				title={'설정 · ' + sdk} aria-label="설정" aria-haspopup="menu" aria-expanded={Boolean(anchor)} data-sdk={meta?.sdkVersion ?? metaSource}
				// Pressing the button again only closes the menu.
				onPointerDown={event => anchor && event.stopPropagation()}
				onClick={event => setAnchor(anchor ? undefined : event.currentTarget)} />
			{anchor && (
				<Menu anchor={anchor} placement="bottom-end" onClose={close}>
					<MenuItem label="Nexacro N 환경 설정…" detail={sdk} action={open('setup')} />
					<MenuSeparator />
					<Submenu label="탭 줄 위치">
						<Check radio on={view.tabPosition === 'top'} label="위" change={pick({ tabPosition: 'top' })} />
						<Check radio on={view.tabPosition === 'bottom'} label="아래" change={pick({ tabPosition: 'bottom' })} />
					</Submenu>
					<Submenu label="패널 글꼴">
						<Check radio on={view.panelFont === 'ui'} label="VS Code UI" change={pick({ panelFont: 'ui' })} />
						<Check radio on={view.panelFont === 'editor'} label="VS Code Editor" change={pick({ panelFont: 'editor' })} />
					</Submenu>
					<Check on={view.jsApiPanel} label="JS API 패널 열어 두기" change={pick({ jsApiPanel: !view.jsApiPanel })} />
					<Check on={view.animation} label="애니메이션" change={pick({ animation: !view.animation })} />
					<MenuSeparator />
					<MenuItem label="코드 테마…" action={open('codeTheme')} />
					<MenuItem label="테마 파일 가져오기…" action={open('importCodeTheme')} />
					<MenuItem label="테마 색 바꾸기…" action={() => setColors(true)} />
					<MenuItem label="SQL 방언…" action={open('sqlDialect')} />
					<Check on={view.minimap} label="코드 미니맵" change={pick({ minimap: !view.minimap })} />
					<Check on={view.codeBlame} label="코드 Git blame" change={pick({ codeBlame: !view.codeBlame })} />
					<MenuSeparator />
					<MenuItem label="확장 설정 모두 보기…" action={open('all')} />
					<MenuSeparator />
					<div className="menu-hint">코드 포맷 Ctrl+Alt+L</div>
					<div className="menu-hint">기호로 이동 Ctrl+Shift+O</div>
				</Menu>
			)}
			{colors && createPortal(<Suspense><ThemeColorsEditor onClose={() => setColors(false)} /></Suspense>, document.body)}
		</>
	);
}
