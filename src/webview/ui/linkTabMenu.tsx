// From ForWebsquare5 2d25d28 (src/webview/ui/linkedFile.tsx).
import { useState, type MouseEvent } from 'react';
import { linkTarget, type LinkToExtension } from '../../core/links';
import { post } from '../host';
import { useLinkStore } from '../linkStore';
import { Menu } from './menu';

/** Right-click menu of the linked tabs. */
export function useLinkTabMenu() {
	const [at, setAt] = useState<{ x: number; y: number; kind: string }>();
	const link = useLinkStore(state => at && state.links[at.kind]);
	const close = () => setAt(undefined);
	const onTabMenu = (id: string, event: MouseEvent) => {
		event.preventDefault();
		const tab = useLinkStore.getState().tabs.find(item => linkTarget(item.id) === id);
		if (tab) {
			setAt({ x: event.clientX, y: event.clientY, kind: tab.id });
		}
	};
	const item = (label: string, message: LinkToExtension | undefined) => (
		<button type="button" role="menuitem" disabled={!message} onClick={() => {
			close();
			post(message!);
		}}>{label}</button>
	);
	const token = link?.path ? link.token : undefined;
	const menu = at && (
		<Menu key={`${at.x},${at.y}`} x={at.x} y={at.y} onClose={close}>
			{item('VS Code에서 열기', link?.text === undefined || token === undefined ? undefined : { type: 'openLink', kind: at.kind, token })}
			{item(link?.path ? '다른 파일로 변경…' : '파일 연결…', { type: 'link', kind: at.kind })}
			{item('연결 해제', token === undefined ? undefined : { type: 'unlink', kind: at.kind, token })}
			<div className="menu-separator" role="separator" />
			{item('탭 이름 변경…', { type: 'renameTab', kind: at.kind })}
			{item('탭 삭제…', { type: 'removeTab', kind: at.kind })}
		</Menu>
	);
	return { onTabMenu, menu };
}
