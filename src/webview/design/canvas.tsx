import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useEditorStore } from '../store';
import { AlignButtons } from '../ui/alignButtons';
import { EmptyState } from '../ui/emptyState';
import { PALETTE_MIME } from '../ui/palette';
import { CanvasItems } from './canvasItems';
import { baseStyles, canvasStyles } from './canvasStyles';
import { useCanvasView } from './canvasZoom';
import { CaptionInput } from './captionInput';
import { movable, valueProperty, type Component } from './components';
import { useDesign } from './designContext';
import { findItem } from './formModel';
import { COLUMN_MIME } from './objectTree';
import { Distances, formatPixel, Guides, HoverFrame, Marquee, SelectionFrames } from './overlay';
import { useCanvasDrag } from './useCanvasDrag';
import { useMarquee } from './useMarquee';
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
	const design = useDesign();
	const { form, selection, selected, active, tool, pages, revealed, writing } = design;
	const theme = useEditorStore(state => state.theme);
	const [root, setRoot] = useState<ShadowRoot>();
	const placementHint = useRef<HTMLSpanElement>(null);
	const [over, setOver] = useState<string>();
	const [measure, setMeasure] = useState<string>();
	const scroller = useRef<HTMLDivElement>(null);
	const surface = useRef<HTMLDivElement>(null);
	const { zoom, zoomTo, zoomStep, fitWidth } = useCanvasView(scroller, !!form);
	const drag = useCanvasDrag(design, zoom);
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
			root.adoptedStyleSheets = [baseStyles, theme ?? '', canvasStyles].map(css => {
				const sheet = new CSSStyleSheet();
				sheet.replaceSync(css);
				return sheet;
			});
		}
	}, [root, theme]);

	const cancel = useEffectEvent(() => {
		drag.cancel();
		marquee.end();
	});
	useEffect(() => {
		const released = (event: Event) => {
			if (!(event instanceof KeyboardEvent) || event.key === 'Alt') {
				setMeasure(undefined);
			}
		};
		const escape = (event: KeyboardEvent) => event.key === 'Escape' && cancel();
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

	if (!form) {
		return <EmptyState kind="warning">Source에서 Form의 XML과 크기를 확인해 주세요.</EmptyState>;
	}

	const itemAt = (target: EventTarget, selector = '[data-component]') => {
		const node = (target as HTMLElement).closest<HTMLElement>(selector);
		return node ? findItem(form.items, node.dataset.path) : undefined;
	};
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

	function place(event: PointerEvent<HTMLDivElement>) {
		if (tool && event.button === 0 && !(event.target as HTMLElement).closest('[role="tab"]')) {
			event.stopPropagation();
			placeAt(event, tool);
		}
	}

	function openPage(tab: Component, page: Component) {
		design.setPages({ ...pages, [tab.key]: page.key });
		design.setTool(undefined);
		design.select([page.key]);
	}

	function openDefault(event: MouseEvent) {
		const item = itemAt(event.target);
		if (item && !(event.target as HTMLElement).closest('[data-handle], [role="tab"]')) {
			design.openDefaultEvent(item);
		}
	}

	function dropTarget(event: DragEvent<HTMLDivElement>) {
		const item = event.dataTransfer.types.includes(COLUMN_MIME) ? itemAt(event.target, '[data-path]') : undefined;
		return item && valueProperty(item.element.tagName) ? item : undefined;
	}

	function dragOver(event: DragEvent<HTMLDivElement>) {
		const component = event.dataTransfer.types.includes(PALETTE_MIME);
		const item = component ? itemAt(event.target, '[data-container]') : dropTarget(event);
		setOver(item?.key);
		if (component || item) {
			event.preventDefault();
			event.dataTransfer.dropEffect = component ? 'copy' : 'link';
		}
	}

	function drop(event: DragEvent<HTMLDivElement>) {
		setOver(undefined);
		const type = event.dataTransfer.getData(PALETTE_MIME);
		if (type) {
			event.preventDefault();
			placeAt(event, type);
			return;
		}
		const item = dropTarget(event);
		if (!item) {
			return;
		}
		event.preventDefault();
		const [id, column] = JSON.parse(event.dataTransfer.getData(COLUMN_MIME)) as [string, string];
		if (design.bindColumn(item, id, column)) {
			useEditorStore.setState({ inspectorTab: 'Bind' });
		}
	}

	function begin(event: PointerEvent<HTMLElement>, item: Component, handle?: string) {
		event.stopPropagation();
		saveInput();
		if (!event.isPrimary || event.button !== 0) {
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
				<AlignButtons />
				{!theme && <span className="design-no-theme codicon codicon-info" title="QuickView를 한 번 실행하면 프로젝트 테마가 캔버스에 적용됩니다" />}
			</div>
			{form.warnings.size > 0 && <div className="fnx-banner fnx-banner-warn">{[...form.warnings].join(' ')}</div>}
			{tool && (
				<span ref={placementHint} className="fnx-placement-hint" hidden aria-hidden="true">
					<b>+</b> {tool} 추가
				</span>
			)}
			<div className="design-view">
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
							data-placing={tool}
							onDoubleClick={openDefault}
							onContextMenu={event => {
								// Outside the shadow root the event no longer knows which component was clicked.
								event.stopPropagation();
								design.openMenu(event, itemAt(event.target));
							}}
							onPointerDownCapture={place}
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
								drag.move(event);
							}}
							onPointerUp={drag.end}
							onPointerCancel={drag.cancel}
							onLostPointerCapture={drag.cancel}
							onDragOver={dragOver}
							onDragLeave={event => {
								if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
									setOver(undefined);
								}
							}}
							onDrop={drop}
						>
							<CanvasItems items={form.items} selected={selected} select={item => design.select([item.key])} preview={drag.preview} bound={bound}
								begin={begin} over={over} pages={pages} openPage={openPage} />
							<div className="overlay" style={{ '--px': 100 / zoom } as CSSProperties}>
								<HoverFrame form={form} root={root} selected={selected} off={drag.dragging || Boolean(tool || marquee.bounds)} />
								<SelectionFrames form={form} selection={selection} preview={drag.preview} handle={drag.handle} begin={begin} />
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
