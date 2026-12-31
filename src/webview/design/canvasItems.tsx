import type { PointerEvent } from 'react';
import type { Rect } from '../../core/layout';
import { isEventName } from '../../core/eventHandler';
import { isFluidType } from '../../core/fluidLayout';
import { classNames } from '../../core/xcss';
import { listFields, movable, supportedTypes, type Component } from './components';
import { inlineStyle } from './componentStyle';
import type { GridOverlay } from './gridRenderer';
import { ComponentBody } from './renderers';

export function CanvasItems({ items, ...shared }: {
	items: Component[];
	selected: string[];
	select: (item: Component) => void;
	/** Rectangles of the components that follow the pointer. */
	preview?: ReadonlyMap<string, Rect>;
	/** Paths of components with a binding. */
	bound: ReadonlySet<string>;
	begin: (event: PointerEvent<HTMLDivElement>, item: Component) => void;
	over?: string;
	pages: Record<string, string>;
	openPage: (tab: Component, page: Component) => void;
	/** What the pointer is doing inside a Grid. */
	grid: GridOverlay;
	images: Record<string, string>;
}) {
	const { selected, select, preview, bound, begin, over, pages, openPage, grid, images } = shared;
	return items.map(item => {
		const { element, children, attrs } = item;
		const rect = preview?.get(item.key) ?? item.rect;
		const type = element.tagName;
		if (attrs.visible === 'false') {
			return null;
		}
		const supported = supportedTypes.has(type);
		const style = inlineStyle(attrs, images);
		const list = listFields[type];
		return (
			<div
				key={item.key}
				data-component={element.id}
				data-path={item.key}
				data-container={type === 'Div' || type === 'PopupDiv' || undefined}
				data-checked={type === 'CheckBox' && ['true', '1'].includes(attrs.value)}
				data-movable={movable(item)}
				onPointerDown={event => begin(event, item)}
				data-status={attrs.enable === 'false' ? 'disabled' : 'enabled'}
				className={[supported ? type : 'placeholder', ...classNames(attrs.cssclass)].join(' ')}
				role="button"
				aria-label={element.id}
				aria-pressed={selected.includes(item.key)}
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
				{supported ? <ComponentBody item={item} style={style.text} grid={grid} images={images} /> : <span>{type + ' · ' + element.id}</span>}
				{type === 'Tab' ? <TabPages tab={item} page={activePage(item, selected, pages)} {...shared} />
					: children.length > 0 && <CanvasItems items={children} {...shared} />}
				{type === 'Panel' && <em className="panel-type">{isFluidType(attrs.type) ? attrs.type : 'horizontal'}</em>}
				<Marks bound={bound.has(item.path) || list !== undefined && Boolean(attrs[list.dataset])} attrs={attrs} />
			</div>
		);
	});
}

// Small dots in the corner: green for data, red for events.
function Marks({ bound, attrs }: { bound: boolean; attrs: Record<string, string> }) {
	const event = Object.keys(attrs).some(isEventName);
	return (bound || event) && <em className="marks">{bound && <b data-mark="bind" />}{event && <b data-mark="event" />}</em>;
}

// A selected page or component is always visible.
export function activePage(tab: Component, selected: readonly string[], pages: Record<string, string>) {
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
			<div className="page" data-path={page.key} data-container data-drop={shared.over === page.key} style={{ top: y, height }}>
				<CanvasItems items={page.children} {...shared} />
			</div>
		</>
	);
}
