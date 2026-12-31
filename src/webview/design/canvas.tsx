import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useEditorStore } from '../store';
import { AlignButtons } from '../ui/alignButtons';
import { EmptyState } from '../ui/emptyState';
import { CanvasItems } from './canvasItems';
import { baseStyles, canvasStyles } from './canvasStyles';
import { useCanvasView } from './canvasZoom';
import { CaptionInput } from './captionInput';
import { movable, type Component } from './components';
import { sourceStyles } from './componentStyle';
import { useDesign } from './designContext';
import { GridBar } from './gridBar';
import { AuxiliaryBanner, LayoutBar } from './layoutBar';
import { findItem } from './formModel';
import { Distances, DropContainerFrame, formatPixel, Guides, HoverFrame, Marquee, PositionLinks, SelectionFrames } from './overlay';
import { PositionLinkBar } from './positionLinkBar';
import { useCanvasDrag } from './useCanvasDrag';
import { useCanvasDrop } from './useCanvasDrop';
import { useGridPointer } from './useGridPointer';
import { useMarquee } from './useMarquee';
import { usePositionLink } from './usePositionLink';
import { ZoomControls } from './zoomControls';

// Leaving an input saves its value before the selection moves to another component.
function saveInput() {
	let focused = document.activeElement;
	while (focused?.shadowRoot?.activeElement) {
		focused = focused.shadowRoot.activeElement;
	}
	if (focused instanceof HTMLInputElement) {
		focused.blur();
	}
}

export function DesignCanvas() {
	const model = useDesign();
	// Components of the other steps cannot be seen, hit or snapped to.
	const form = useMemo(() => model.form && (model.form.stepCount > 1 ? { ...model.form, items: model.form.shown } : model.form), [model.form]);
	const selection = model.selection.filter(item => findItem(form?.items ?? [], item.key));
	const design = { ...model, form, selection, selected: selection.map(item => item.key), active: selection.at(0) };
	const auxiliary = form?.isAuxiliaryLayout;
	const { selected, active, tool, pages, revealed, writing } = design;
	const theme = useEditorStore(state => state.theme);
	const styles = useEditorStore(state => state.styles);
	const images = useEditorStore(state => state.designImages);
	const projectCss = useMemo(() => sourceStyles(styles, images), [styles, images]);
	const [root, setRoot] = useState<ShadowRoot>();
	const placementHint = useRef<HTMLSpanElement>(null);
	const [measure, setMeasure] = useState<string>();
	const scroller = useRef<HTMLDivElement>(null);
	const surface = useRef<HTMLDivElement>(null);
	const { zoom, zoomTo, zoomStep, fitWidth } = useCanvasView(scroller, !!form);
	const drag = useCanvasDrag(design, zoom);
	// Linking writes to the tag of the default Layout.
	const links = usePositionLink(auxiliary ? { ...design, selection: [] } : design, root, zoom);
	const cells = useGridPointer(design, zoom, root);
	const marquee = useMarquee(design, zoom, surface);
	const bound = useMemo(() => new Set([...form?.element.querySelectorAll(':scope > Bind > BindItem') ?? []]
		.map(node => node.getAttribute('compid') ?? '')), [form]);

	const host = useCallback((target: HTMLDivElement | null) => {
		surface.current = target;
		if (!target) {
			setRoot(undefined);
			return;
		}
		const outer = target.shadowRoot ?? target.attachShadow({ mode: 'open' });
		const inner = document.createElement('div');
		outer.replaceChildren(inner);
		setRoot(inner.attachShadow({ mode: 'open' }));
	}, []);

	useLayoutEffect(() => {
		if (root) {
			root.adoptedStyleSheets = [baseStyles, theme ?? '', canvasStyles, projectCss].map(css => {
				const sheet = new CSSStyleSheet();
				sheet.replaceSync(css);
				return sheet;
			});
		}
	}, [root, theme, projectCss]);

	useEffect(() => {
		// Native drags from Objects and the Palette must reach the component under the overlays.
		const start = () => root?.querySelector('#nexacontainer')?.setAttribute('data-native-drag', '');
		const end = () => root?.querySelector('#nexacontainer')?.removeAttribute('data-native-drag');
		window.addEventListener('dragstart', start, true);
		window.addEventListener('dragend', end, true);
		window.addEventListener('drop', end, true);
		return () => {
			window.removeEventListener('dragstart', start, true);
			window.removeEventListener('dragend', end, true);
			window.removeEventListener('drop', end, true);
		};
	}, [root]);

	const cancel = useEffectEvent((event: KeyboardEvent) => {
		if (links.cancel() || links.editor) {
			links.close();
			event.preventDefault();
			event.stopImmediatePropagation();
			return;
		}
		drag.cancel();
		marquee.end();
		if (cells.cancel()) {
			// The same key would also leave the selected cells.
			event.stopImmediatePropagation();
		}
	});
	useEffect(() => {
		const released = (event: Event) => {
			if (!(event instanceof KeyboardEvent) || event.key === 'Alt') {
				setMeasure(undefined);
			}
		};
		const escape = (event: KeyboardEvent) => event.key === 'Escape' && cancel(event);
		window.addEventListener('keydown', escape, true);
		window.addEventListener('keyup', released);
		window.addEventListener('blur', released);
		return () => {
			window.removeEventListener('keydown', escape, true);
			window.removeEventListener('keyup', released);
			window.removeEventListener('blur', released);
		};
	}, []);

	const scrollTo = useEffectEvent((key?: string) => {
		const selector = key ? '[data-path="' + CSS.escape(key) + '"]' : '#nexacontainer';
		root?.querySelector(selector)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	});
	const revealSelected = useEffectEvent(() => {
		if (selected.length) {
			scrollTo(selected[0]);
		}
	});
	useEffect(() => {
		const frame = requestAnimationFrame(() => revealSelected());
		return () => cancelAnimationFrame(frame);
	}, [root]);
	useEffect(() => {
		if (!revealed) {
			return;
		}
		const frame = requestAnimationFrame(() => scrollTo(revealed.key));
		return () => cancelAnimationFrame(frame);
	}, [revealed]);

	function itemAt(target: EventTarget, selector = '[data-component]') {
		const node = (target as HTMLElement).closest<HTMLElement>(selector);
		return node ? findItem(form?.items ?? [], node.dataset.path ?? node.dataset.frame) : undefined;
	}
	const drop = useCanvasDrop(design, itemAt, placeAt);

	if (!form) {
		return <EmptyState kind="warning">Source에서 Form의 XML과 크기를 확인해 주세요.</EmptyState>;
	}

	const rect = active && (drag.preview?.get(active.key) ?? active.rect);
	const typing = writing === active?.key ? active : undefined;

	function followPointer(event: PointerEvent<HTMLDivElement>) {
		const hint = placementHint.current;
		if (!hint) {
			return;
		}
		hint.hidden = false;
		const { clientX, clientY } = event;
		const x = clientX + 16 + hint.offsetWidth > window.innerWidth ? clientX - hint.offsetWidth - 16 : clientX + 16;
		const y = clientY + 16 + hint.offsetHeight > window.innerHeight ? clientY - hint.offsetHeight - 16 : clientY + 16;
		hint.style.transform = `translate(${Math.max(0, x)}px, ${Math.max(0, y)}px)`;
	}

	/** Adds a component at the pointer, inside the container that is under it. */
	function placeAt(event: MouseEvent<HTMLDivElement>, type: string) {
		const target = (event.target as HTMLElement).closest('[data-container]');
		const box = (target ?? event.currentTarget).getBoundingClientRect();
		design.place(type, Math.round((event.clientX - box.left) * 100 / zoom), Math.round((event.clientY - box.top) * 100 / zoom),
			itemAt(event.target, '[data-container]'));
	}

	/** Takes a press while placing. The click adds the component, because a window opened by the press would lose the focus or get the click. */
	function place(event: MouseEvent<HTMLDivElement>) {
		if (tool && event.button === 0 && !(event.target as HTMLElement).closest('[role="tab"]')) {
			event.stopPropagation();
			if (event.type === 'click') {
				placeAt(event, tool);
			}
		}
	}

	function openPage(tab: Component, page: Component) {
		design.setPages({ ...pages, [tab.key]: page.key });
		design.setTool(undefined);
		design.select([page.key]);
	}

	function componentTarget(event: MouseEvent) {
		const target = event.target as Element;
		return target.closest('[data-position-handle], [data-position-link]')
			? root?.elementsFromPoint(event.clientX, event.clientY).find(node => node.closest('[data-component]')) ?? target
			: target;
	}

	function openDefault(event: MouseEvent) {
		const target = componentTarget(event);
		const item = itemAt(target, '[data-component], [data-frame]');
		if (item && !target.closest('[data-handle], [role="tab"]')) {
			// The second click may have picked a cell.
			design.clearGridCells();
			design.openDefaultEvent(item);
		}
	}

	function cancelDrag() {
		cells.cancel();
		drag.cancel();
	}

	function begin(event: PointerEvent<HTMLElement>, item: Component, handle?: string) {
		event.stopPropagation();
		saveInput();
		if (!event.isPrimary || event.button !== 0) {
			return;
		}
		if (!handle && cells.begin(event, item)) {
			return;
		}
		if (!handle && (event.ctrlKey || event.metaKey || event.shiftKey) && active?.element.parentElement === item.element.parentElement) {
			design.select(selected.includes(item.key) ? selected.filter(key => key !== item.key) : [...selected, item.key]);
			return;
		}
		const group = selected.includes(item.key) ? selection : [item];
		design.select([item.key, ...group.filter(other => other !== item).map(other => other.key)]);
		if (group.every(movable)) {
			drag.begin(event, item, handle);
		}
	}

	return (
		<div className="fnx-design">
			<div className="fnx-design-bar">
				<strong>{selection.length > 1 ? selection.length + '개 선택' : active?.element.id ?? form.id}</strong>
				{rect && <span>X {formatPixel(rect.x)}　Y {formatPixel(rect.y)}</span>}
				<span>{formatPixel(rect?.width ?? form.width)} × {formatPixel(rect?.height ?? form.height)}</span>
				{tool && <span className="design-hint" role="status">{tool} · 원하는 위치를 클릭해 추가 · Esc 취소</span>}
				<LayoutBar />
				<GridBar />
				<AlignButtons />
				{!theme && !styles.length && <span className="design-no-theme codicon codicon-info" title="프로젝트 스타일을 찾지 못해 기본 스타일로 표시합니다" />}
			</div>
			<AuxiliaryBanner />
			{form.warnings.size > 0 && <div className="fnx-banner fnx-banner-warn">{[...form.warnings].join(' ')}</div>}
			{tool && (
				<span ref={placementHint} className="fnx-placement-hint" hidden aria-hidden="true">
					<b>+</b> {tool} 추가
				</span>
			)}
			<div className="design-view">
				{root && links.editor && (
					<PositionLinkBar root={root} zoom={zoom} editor={links.editor} close={links.close}
						key={JSON.stringify([active?.key, links.editor.link.edge, links.editor.link.raw])} />
				)}
				<div className="fnx-design-scroll" ref={scroller}
					onPointerDown={event => {
						saveInput();
						marquee.begin(event);
					}}
					onPointerMove={marquee.move}
					onPointerUp={marquee.end}
					onPointerCancel={marquee.end}
					onLostPointerCapture={marquee.end}
					onContextMenu={event => design.openMenu(event)}
				>
					<div style={{
						width: form.bounds.right - form.bounds.left,
						height: form.bounds.bottom - form.bounds.top,
						zoom: zoom / 100,
					}}>
						<div ref={host} className="fnx-form-host" style={{
							position: 'relative', left: -form.bounds.left, top: -form.bounds.top,
							width: form.width, height: form.height,
						}} />
					</div>
					{root && createPortal(
						<div id="nexacontainer" className="Form" style={{ width: form.width, height: form.height }}
							data-placing={tool} data-col-resize={(!tool && cells.onEdge) || undefined}
							onDoubleClick={openDefault}
							onContextMenu={event => {
								// Outside the shadow root the event no longer knows which component was clicked.
								event.stopPropagation();
								const target = componentTarget(event);
								const page = target.closest<HTMLElement>('[data-page]')?.dataset.page;
								const item = page ? findItem(form.items, page) : itemAt(target);
								design.openMenu(event, item, cells.pickForMenu(target, item));
							}}
							onPointerDownCapture={place}
							onClickCapture={place}
							onPointerEnter={followPointer}
							onPointerLeave={() => {
								setMeasure(undefined);
								if (placementHint.current) {
									placementHint.current.hidden = true;
								}
							}}
							onPointerMove={event => {
								if (tool) {
									followPointer(event);
									return;
								}
								const target = (event.target as HTMLElement).closest('[data-component]')?.getAttribute('data-path');
								setMeasure(event.altKey && !drag.dragging && active ? target ?? '' : undefined);
								if (!cells.move(event)) {
									drag.move(event);
								}
							}}
							onPointerUp={event => {
								cells.end(event);
								drag.end(event);
							}}
							onPointerCancel={cancelDrag}
							onLostPointerCapture={cancelDrag}
							{...drop.handlers}
						>
							<CanvasItems items={form.items} selected={selected} select={item => design.select([item.key])} preview={drag.preview} bound={bound}
								begin={begin} over={drop.over} pages={pages} openPage={openPage} images={images} grid={{ resizing: cells.resizing, overCell: drop.overCell }} />
							<div className="overlay" style={{ '--px': 100 / zoom } as CSSProperties}>
								<HoverFrame form={form} root={root} selected={selected} zoom={zoom} off={drag.dragging || Boolean(tool || marquee.bounds || links.preview || typing || cells.resizing)}
									select={item => { saveInput(); design.select([item.key]); }} />
								{drag.dropContainer && <DropContainerFrame form={form} target={drag.dropContainer} />}
								{active && selection.length === 1 && !drag.dragging && !tool && !typing &&
									<PositionLinks form={form} item={active} links={links} zoom={zoom} />}
								<SelectionFrames form={form} selection={selection} preview={drag.preview} handle={drag.handle} moving={drag.moving}
									begin={begin} openMenu={design.openMenu} linkHandle={tool || typing || drag.dragging || auxiliary ? undefined : links.handle} />
								{typing && <CaptionInput key={typing.key} form={form} item={typing} done={value => {
									design.setWriting(undefined);
									if (value !== undefined) {
										design.change(typing, { text: value });
									}
								}} />}
								{marquee.bounds && <Marquee bounds={marquee.bounds} />}
							</div>
							{drag.guides.length > 0 && <Guides form={form} guides={drag.guides} zoom={zoom} />}
							{measure !== undefined && <Distances form={form} from={selection} to={measure} zoom={zoom} />}
						</div>, root,
					)}
				</div>
				<ZoomControls zoom={zoom} step={zoomStep} reset={() => zoomTo(100)} fit={() => fitWidth(form.bounds.right - form.bounds.left)} />
			</div>
		</div>
	);
}
