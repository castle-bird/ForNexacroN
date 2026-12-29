import type { AlignKind } from '../../core/arrange';
import { activePage } from '../design/canvasItems';
import { captionProperty, movable } from '../design/components';
import { useDesign } from '../design/designContext';
import { eventMenuItems } from '../design/eventMenu';
import { findItem, siblingsOf } from '../design/formModel';
import { layoutOf } from '../design/outlineTree';
import { alignments } from './alignButtons';
import { Menu, MenuItem, MenuSeparator, Submenu } from './menu';

/** Context menu of the selection, shared by the canvas and the Outline. Without a selection it acts on the Form. */
export function ComponentMenu() {
	const design = useDesign();
	const { menu, setMenu, active, selection, form, layer } = design;
	if (!menu || !form) {
		return null;
	}
	const single = selection.length === 1 ? active : undefined;
	const owner = active ?? { element: form.element, path: form.id };
	const events = selection.length < 2 ? eventMenuItems(owner.element, design.objectFor(owner.element)) : [];
	const page = single?.element.tagName === 'Tabpage' ? single : undefined;
	const tab = page ? findItem(form.items, page.key.slice(0, page.key.lastIndexOf('/'))) : single?.element.tagName === 'Tab' ? single : undefined;
	const shownPage = page ?? (tab && activePage(tab, design.selected, design.pages));
	const siblings = single && layoutOf(single) ? siblingsOf(form, single.key) : [];
	const bottom = siblings[0] === single;
	const top = siblings.at(-1) === single;
	return (
		<Menu key={menu.x + ',' + menu.y} x={menu.x} y={menu.y} onClose={() => setMenu(undefined)}>
			<MenuItem label="소스 보기" shortcut="F12" action={() => design.openSource(active?.element)} />
			{events.length > 0 && (
				<Submenu label="이벤트">
					{events.map(({ name, handler, description }) => (
						<MenuItem key={name} label={name} detail={handler} title={description} action={() => design.openEvent(owner, name)} />
					))}
				</Submenu>
			)}
			{single && captionProperty(single.element.tagName) && <MenuItem label="글자 고치기" shortcut="Enter" action={design.writeCaption} />}
			{active && <MenuItem label="부모 선택" shortcut="F2" action={design.selectParent} />}
			{tab && (
				<>
					<MenuSeparator />
					<MenuItem label="탭 페이지 추가" action={() => design.addPage(tab)} />
					{shownPage && <MenuItem label="탭 페이지 삭제" detail={shownPage.element.id} shortcut={page && 'Delete'} action={() => design.remove([shownPage])} />}
				</>
			)}
			<MenuSeparator />
			{active && !page && <MenuItem label="잘라내기" shortcut="Ctrl+X" action={design.cut} />}
			{active && !page && <MenuItem label="복사" shortcut="Ctrl+C" action={design.copy} />}
			<MenuItem label="붙여넣기" shortcut="Ctrl+V" disabled={!design.canPaste} action={design.paste} />
			{page ? null : active
				? <MenuItem label="삭제" shortcut="Delete" action={design.remove} />
				: <MenuItem label="모두 선택" shortcut="Ctrl+A" action={design.selectAll} />}
			{siblings.length > 1 && (
				<>
					<MenuSeparator />
					<Submenu label="순서">
						<MenuItem label="맨 앞으로" disabled={top} action={() => layer('front')} />
						<MenuItem label="앞으로" disabled={top} action={() => layer('forward')} />
						<MenuItem label="뒤로" disabled={bottom} action={() => layer('backward')} />
						<MenuItem label="맨 뒤로" disabled={bottom} action={() => layer('back')} />
					</Submenu>
				</>
			)}
			{selection.length > 1 && selection.every(movable) && (
				<>
					<MenuSeparator />
					<Submenu label="정렬">
						{(Object.entries(alignments) as [AlignKind, { label: string }][]).map(([kind, { label }]) => (
							<MenuItem key={kind} label={label} action={() => design.align(kind)} />
						))}
					</Submenu>
				</>
			)}
		</Menu>
	);
}
