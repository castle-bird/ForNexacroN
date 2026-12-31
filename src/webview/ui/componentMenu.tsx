import type { AlignKind } from '../../core/arrange';
import { classNames, matchStyles } from '../../core/xcss';
import { activePage } from '../design/canvasItems';
import { captionProperty, movable } from '../design/components';
import { useDesign } from '../design/designContext';
import { eventMenuItems } from '../design/eventMenu';
import { findItem, siblingsOf } from '../design/formModel';
import { layoutOf } from '../design/outlineTree';
import { styleType } from '../design/propertyModel';
import { openFile } from '../navigation';
import { useEditorStore } from '../store';
import { alignments, layers } from './alignButtons';
import { GridMenu } from './gridMenu';
import { Menu, MenuItem, MenuSeparator, Submenu } from './menu';

/** 적용되는 XCSS 규칙의 원본 위치. 강한 규칙부터, 내부 요소 규칙은 뒤에. 선택자를 여러 개 나열한 규칙은 한 번만 보인다 */
function CssMenu({ tag, cssclass }: { tag: string; cssclass?: string }) {
	const files = useEditorStore(state => state.styles);
	const matches = matchStyles(files, styleType(tag), classNames(cssclass));
	const places = matches.map(({ uri, line }) => uri + ':' + line);
	const rules = matches.filter((_, index) => places.indexOf(places[index]) === index);
	const ordered = [...rules.filter(({ part }) => !part), ...rules.filter(({ part }) => part)];
	return (
		<Submenu label="CSS 보기">
			{ordered.length ? ordered.map(({ uri, line, selector }) => (
				<MenuItem key={uri + ':' + line} label={uri.replace(/^.*(?:::|\/)/, '')} detail={selector} title={`${uri}의 ${line}번째 줄로 이동합니다.`} action={() => openFile(uri, line)} />
			)) : <MenuItem label="일치하는 CSS 없음" disabled action={() => undefined} />}
		</Submenu>
	);
}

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
	const cells = design.selectedGridCells();
	const holder = single?.panelParent ? findItem(form.items, single.panelParent) : undefined;
	const panels = single && !form.isAuxiliaryLayout ? design.panelsFor(single) : [];
	return (
		<Menu key={menu.x + ',' + menu.y} x={menu.x} y={menu.y} onClose={() => setMenu(undefined)}>
			{single?.element.tagName === 'Grid' && <GridMenu grid={single} />}
			<MenuItem label="소스 보기" shortcut="F12" action={design.openSelectedSource} />
			{events.length > 0 && (
				<Submenu label="이벤트">
					{events.map(({ name, handler, description }) => (
						<MenuItem key={name} label={name} detail={handler} title={description} action={() => design.openEvent(owner, name)} />
					))}
				</Submenu>
			)}
			{selection.length < 2 && (!cells || cells.cells.length === 1)
				&& <CssMenu {...cells ? { tag: 'Cell', cssclass: cells.cells[0].attrs.cssclass } : { tag: owner.element.tagName, cssclass: owner.element.getAttribute('cssclass') ?? undefined }} />}
			{single && captionProperty(single.element.tagName) && <MenuItem label="글자 고치기" shortcut="Enter" action={design.writeCaption} />}
			{single && design.hasList(single) && <MenuItem label="목록 편집…" action={() => design.editList(single)} />}
			{active && !cells && <MenuItem label="부모 선택" shortcut="F2" action={design.selectParent} />}
			{tab && (
				<>
					<MenuSeparator />
					<MenuItem label="탭 페이지 추가" action={() => design.addPage(tab)} />
					{shownPage && <MenuItem label="탭 페이지 삭제" detail={shownPage.element.id} shortcut={page && 'Delete'} action={() => design.remove([shownPage])} />}
				</>
			)}
			<MenuSeparator />
			{/* These act on the whole Grid even while cells are selected. */}
			{active && !page && <MenuItem label={cells ? 'Grid 잘라내기' : '잘라내기'} shortcut={cells ? undefined : 'Ctrl+X'} action={design.cut} />}
			{active && !page && <MenuItem label={cells ? 'Grid 복사' : '복사'} shortcut="Ctrl+C" action={design.copy} />}
			{design.canCopy && <MenuItem label="복제" shortcut="Ctrl+D" action={design.duplicate} />}
			<MenuItem label="붙여넣기" shortcut="Ctrl+V" action={() => design.paste()} />
			{page ? null : active
				? <MenuItem label={cells ? 'Grid 삭제' : '삭제'} shortcut={cells ? undefined : 'Delete'} action={design.remove} />
				: <MenuItem label="모두 선택" shortcut="Ctrl+A" action={design.selectAll} />}
			{single && !form.isAuxiliaryLayout && (holder || panels.length > 0) && (
				<>
					<MenuSeparator />
					{holder ? <MenuItem label="Panel에서 빼기" detail={holder.element.id} action={() => design.removeFromPanel(holder, single)} /> : (
						<Submenu label="Panel에 추가">
							{panels.map(panel => <MenuItem key={panel.key} label={panel.element.id} action={() => design.addToPanel(panel, single)} />)}
						</Submenu>
					)}
				</>
			)}
			{siblings.length > 1 && (
				<>
					<MenuSeparator />
					<Submenu label="순서">
						{layers.map(({ to, label, up }) => <MenuItem key={to} label={label} disabled={siblings.at(up ? -1 : 0) === single} action={() => layer(to)} />)}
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
