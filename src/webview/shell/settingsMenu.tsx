import { useState } from 'react';
import { clsx } from 'clsx';
import { post } from '../host';
import { useEditorStore } from '../store';
import { Menu, Submenu } from '../ui/menu';

function Check({ on, label, change, radio }: { on: boolean; label: string; change: () => void; radio?: boolean }) {
	return (
		<button type="button" role={radio ? 'menuitemradio' : 'menuitemcheckbox'} aria-checked={on} onClick={change}>
			<span className="menu-label"><span className={'codicon codicon-' + (on ? 'check' : 'blank')} />{label}</span>
		</button>
	);
}

export function SettingsButton() {
	const [anchor, setAnchor] = useState<HTMLElement>();
	const view = useEditorStore(state => state.view);
	const setView = useEditorStore(state => state.setView);
	const meta = useEditorStore(state => state.meta);
	const metaSource = useEditorStore(state => state.metaSource);
	const close = () => setAnchor(undefined);
	const pick = (values: Partial<typeof view>) => () => {
		close();
		setView(values);
	};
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
					<button type="button" role="menuitem" onClick={() => {
						close();
						post({ type: 'openSetup' });
					}}>Nexacro N 환경 설정…<span className="menu-detail">{sdk}</span></button>
					<div className="menu-separator" role="separator" />
					<Submenu label="탭 줄 위치">
						<Check radio on={view.tabPosition === 'top'} label="위" change={pick({ tabPosition: 'top' })} />
						<Check radio on={view.tabPosition === 'bottom'} label="아래" change={pick({ tabPosition: 'bottom' })} />
					</Submenu>
					<Submenu label="패널 글꼴">
						<Check radio on={view.panelFont === 'ui'} label="VS Code UI" change={pick({ panelFont: 'ui' })} />
						<Check radio on={view.panelFont === 'editor'} label="VS Code Editor" change={pick({ panelFont: 'editor' })} />
					</Submenu>
					<Check on={view.animation} label="애니메이션" change={pick({ animation: !view.animation })} />
					<Check on={view.jsApiPanel} label="JS API 패널 열어 두기" change={pick({ jsApiPanel: !view.jsApiPanel })} />
				</Menu>
			)}
		</>
	);
}
