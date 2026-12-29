import type { ReactNode } from 'react';
import type { AlignKind } from '../../core/arrange';
import { captionProperty, movable } from '../design/components';
import { useDesign } from '../design/designContext';
import { eventMenuItems } from '../design/eventMenu';
import { alignments } from './alignButtons';
import { Menu, Submenu } from './menu';

/** Context menu of the selection, shared by the canvas and the Outline. Without a selection it acts on the Form. */
export function ComponentMenu() {
	const design = useDesign();
	const { menu, setMenu, active, selection, form } = design;
	if (!menu || !form) {
		return null;
	}
	const single = selection.length === 1;
	const owner = active ?? { element: form.element, path: form.id };
	const events = selection.length < 2 ? eventMenuItems(owner.element, design.objectFor(owner.element)) : [];
	const item = (label: ReactNode, action: () => unknown, key?: string, disabled = false) => (
		<button type="button" role="menuitem" disabled={disabled} onClick={() => {
			setMenu(undefined);
			action();
		}}>{label}{key && <kbd>{key}</kbd>}</button>
	);
	return (
		<Menu key={menu.x + ',' + menu.y} x={menu.x} y={menu.y} onClose={() => setMenu(undefined)}>
			{item('소스 보기', () => design.openSource(active?.element), 'F12')}
			{events.length > 0 && (
				<Submenu label="이벤트">
					{events.map(({ name, handler, description }) => (
						<button key={name} type="button" role="menuitem" title={description} onClick={() => {
							setMenu(undefined);
							design.openEvent(owner, name);
						}}>{name}{handler && <span className="menu-detail">{handler}</span>}</button>
					))}
				</Submenu>
			)}
			{single && captionProperty(active!.element.tagName) && item('글자 고치기', design.writeCaption, 'Enter')}
			{active && item('부모 선택', design.selectParent, 'F2')}
			<div className="menu-separator" role="separator" />
			{active && item('잘라내기', design.cut, 'Ctrl+X')}
			{active && item('복사', design.copy, 'Ctrl+C')}
			{item('붙여넣기', design.paste, 'Ctrl+V', !design.canPaste)}
			{active ? item('삭제', design.remove, 'Delete') : item('모두 선택', design.selectAll, 'Ctrl+A')}
			{selection.length > 1 && selection.every(movable) && <>
				<div className="menu-separator" role="separator" />
				<Submenu label="정렬">
					{(Object.entries(alignments) as [AlignKind, { label: string }][]).map(([kind, { label }]) => (
						<button key={kind} type="button" role="menuitem" onClick={() => {
							setMenu(undefined);
							design.align(kind);
						}}>{label}</button>
					))}
				</Submenu>
			</>}
		</Menu>
	);
}
