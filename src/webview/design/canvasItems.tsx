import type { PointerEvent } from 'react';
import type { Rect } from '../../core/layout';
import { coordinates, validPosition } from '../../core/designEdit';
import { classNames } from '../../core/xcss';
import { defaults, type Component } from './components';
import { inlineStyle } from './componentStyle';
import { ComponentBody } from './renderers';

export interface Drag {
	item: Component;
	handle: string;
	x: number;
	y: number;
	rect: Rect;
}

export function movable(item: Component) {
	const { attrs } = item;
	return defaults.has(item.element.tagName)
		&& [attrs.left, attrs.width, attrs.right].filter(Boolean).length === 2
		&& [attrs.top, attrs.height, attrs.bottom].filter(Boolean).length === 2
		&& coordinates.every(key => !attrs[key] || validPosition(attrs[key]));
}

export function resize(drag: Drag, dx: number, dy: number): Rect {
	const { item, handle } = drag;
	const { x, y, width, height } = item.rect;
	if (!handle) {
		return { x: x + dx, y: y + dy, width, height };
	}
	const left = handle.includes('w') ? Math.min(dx, width - 1) : 0;
	const top = handle.includes('n') ? Math.min(dy, height - 1) : 0;
	return {
		x: x + left,
		y: y + top,
		width: Math.max(1, width - left + (handle.includes('e') ? dx : 0)),
		height: Math.max(1, height - top + (handle.includes('s') ? dy : 0)),
	};
}

export function CanvasItems({ items, ...shared }: {
	items: Component[];
	selected: string[];
	select: (item: Component) => void;
	drag?: Drag;
	begin: (event: PointerEvent<HTMLDivElement>, item: Component) => void;
	over?: string;
	pages: Record<string, string>;
	openPage: (tab: Component, page: Component) => void;
}) {
	const { selected, select, drag, begin, over, pages, openPage } = shared;
	return items.map(item => {
		const { element, children } = item;

		const chosen = selected.includes(item.key);
		let rect = item.rect;
		if (drag && chosen) {
			rect = drag.item === item ? drag.rect : resize({ ...drag, item },
				drag.rect.x - drag.item.rect.x, drag.rect.y - drag.item.rect.y);
		}
		if (element.getAttribute('visible') === 'false') {
			return null;
		}
		const type = element.tagName;
		const supported = defaults.has(type);
		const style = inlineStyle(item.attrs);
		return (
			<div
				key={item.key}
				data-component={element.id}
				data-path={item.key}
				data-container={type === 'Div' || type === 'PopupDiv' || undefined}
				data-checked={type === 'CheckBox' && ['true', '1'].includes(item.attrs.value)}
				data-movable={movable(item)}
				onPointerDown={event => begin(event, item)}
				data-status={element.getAttribute('enable') === 'false' ? 'disabled' : 'enabled'}
				className={[supported ? type : 'placeholder', ...classNames(item.attrs.cssclass)].join(' ')}
				title={element.id}
				role="button"
				aria-label={element.id}
				aria-pressed={chosen}
				data-drop={over === item.key}
				tabIndex={0}
				style={{ ...style.box, left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
				onClick={event => {
					event.stopPropagation();
					if (!event.detail) {
						select(item);
					}
				}}
				onKeyDown={event => {
					if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
						event.preventDefault();
						event.stopPropagation();
						select(item);
					}
				}}
			>
				{supported ? <ComponentBody element={element} style={style.text} /> : <span>{type + ' · ' + element.id}</span>}
				{type === 'Tab' ? <TabPages tab={item} page={activePage(item, selected, pages)} {...shared} />
					: children.length > 0 && <CanvasItems items={children} {...shared} />}
				{chosen && selected.length === 1 && movable(item) && ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(handle => (
					<i key={handle} data-handle={handle} style={{
						left: handle.includes('w') ? 0 : handle.includes('e') ? 'calc(100% - 8px)' : 'calc(50% - 4px)',
						top: handle.includes('n') ? 0 : handle.includes('s') ? 'calc(100% - 8px)' : 'calc(50% - 4px)',
						cursor: handle + '-resize',
					}} />
				))}
			</div>
		);
	});
}

// A selected page or component is always visible.
function activePage(tab: Component, selected: string[], pages: Record<string, string>) {
	const { children, key, attrs } = tab;
	return children.find(page => selected.some(other => other === page.key || other.startsWith(page.key + '/')))
		?? children.find(page => page.key === pages[key]) ?? children[Number(attrs.tabindex) || 0] ?? children[0];
}

function TabPages({ tab, page, ...shared }: { tab: Component; page?: Component } & Omit<Parameters<typeof CanvasItems>[0], 'items'>) {
	if (!page) {
		return null;
	}
	const { y, height } = page.rect;
	const strip = tab.rect.height - height;
	return (
		<>
			<div className="tabs" role="tablist" style={{ top: y ? 0 : height, height: strip }}>
				{tab.children.map(other => (
					<button key={other.key} type="button" role="tab" data-page={other.key} aria-selected={other === page}
						aria-current={shared.selected.includes(other.key)}
						onPointerDown={event => event.stopPropagation()}
						onClick={event => {
							event.stopPropagation();
							shared.openPage(tab, other);
						}}>{other.element.getAttribute('text') || other.element.id}</button>
				))}
			</div>
			<div className="page" data-path={page.key} data-container style={{ top: y, height }}>
				<CanvasItems items={page.children} {...shared} />
			</div>
		</>
	);
}
