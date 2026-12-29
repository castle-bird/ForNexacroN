import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type DragEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { planAttributes, positionChanges } from '../../core/designEdit';
import type { TextEditPlan } from '../../core/xfdl';
import { notify, useEditorStore } from '../store';
import { columnMime } from '../ui/datasets';
import { EmptyState } from '../ui/emptyState';
import { CanvasItems, movable, resize, type Drag } from './canvasItems';
import { baseStyles, canvasStyles } from './canvasStyles';
import { useCanvasView, zoomLevels } from './canvasZoom';
import { indices, valueProperty, type Component } from './components';
import { useDesign } from './designContext';
import { findItem } from './formModel';
import { Distances, formatPixel } from './overlay';

// Leaving an input saves its value before the selection moves to another component.
function saveInput() {
	if (document.activeElement instanceof HTMLInputElement) {
		document.activeElement.blur();
	}
}

export function DesignCanvas() {
	const design = useDesign();
	const { xml, form, selection, selected, active, tool, pages, revealed } = design;
	const theme = useEditorStore(state => state.theme);
	const [root, setRoot] = useState<ShadowRoot>();
	const placementHint = useRef<HTMLSpanElement>(null);
	const [drag, setDrag] = useState<Drag>();
	const [over, setOver] = useState<string>();
	const [measure, setMeasure] = useState<string>();
	const scroller = useRef<HTMLDivElement>(null);
	const { zoom, setZoom } = useCanvasView(scroller, !!form);

	const host = useCallback((target: HTMLDivElement | null) => {
		if (!target) {
			setRoot(undefined);
			return;
		}
		const outer = target.shadowRoot ?? target.attachShadow({ mode: 'open' });
		const surface = document.createElement('div');
		outer.replaceChildren(surface);
		setRoot(surface.attachShadow({ mode: 'open' }));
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

	useEffect(() => {
		const released = (event: Event) => {
			if (!(event instanceof KeyboardEvent) || event.key === 'Alt') {
				setMeasure(undefined);
			}
		};
		const cancel = (event: KeyboardEvent) => event.key === 'Escape' && setDrag(undefined);
		window.addEventListener('keydown', cancel, true);
		window.addEventListener('keyup', released);
		window.addEventListener('blur', released);
		return () => {
			window.removeEventListener('keydown', cancel, true);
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

	const rect = drag && drag.item === active ? drag.rect : active?.rect;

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

	function place(event: PointerEvent<HTMLDivElement>) {
		if (!tool || !form || event.button !== 0 || (event.target as HTMLElement).closest('[role="tab"]')) {
			return;
		}
		event.stopPropagation();
		const target = (event.target as HTMLElement).closest('[data-container]');
		const box = (target ?? event.currentTarget).getBoundingClientRect();
		design.place(tool, Math.round((event.clientX - box.left) * 100 / zoom), Math.round((event.clientY - box.top) * 100 / zoom),
			target ? findItem(form.items, target.getAttribute('data-path') ?? '') : undefined);
	}

	function openPage(tab: Component, page: Component) {
		design.setPages({ ...pages, [tab.key]: page.key });
		design.setTool(undefined);
		design.select([page.key]);
	}

	function openDefault(target: HTMLElement) {
		const node = target.closest<HTMLElement>('[data-component]');
		const item = node && form && findItem(form.items, node.dataset.path);
		if (item && !target.closest('[data-handle], [role="tab"]')) {
			design.openDefaultEvent(item);
		}
	}

	function dropTarget(event: DragEvent<HTMLDivElement>) {
		if (!form || !event.dataTransfer.types.includes(columnMime)) {
			return;
		}
		const node = (event.target as HTMLElement).closest<HTMLElement>('[data-path]');
		const item = node ? findItem(form.items, node.dataset.path) : undefined;
		return item && valueProperty(item.element.tagName) ? item : undefined;
	}

	function drop(event: DragEvent<HTMLDivElement>) {
		setOver(undefined);
		const item = dropTarget(event);
		if (!item) {
			return;
		}
		event.preventDefault();
		const [id, column] = JSON.parse(event.dataTransfer.getData(columnMime)) as [string, string];
		if (design.bindColumn(item, id, column)) {
			useEditorStore.setState({ inspectorTab: 'Bind' });
		}
	}

	function begin(event: PointerEvent<HTMLDivElement>, item: Component) {
		event.stopPropagation();
		saveInput();
		if (!event.isPrimary || event.button !== 0) {
			return;
		}
		if ((event.ctrlKey || event.metaKey || event.shiftKey) && active?.element.parentElement === item.element.parentElement) {
			design.select(selected.includes(item.key) ? selected.filter(key => key !== item.key) : [...selected, item.key]);
			return;
		}
		const group = selected.includes(item.key) ? selection : [item];
		design.select([item.key, ...group.filter(other => other !== item).map(other => other.key)]);
		if (!group.every(movable)) {
			return;
		}
		const handle = (event.target as HTMLElement).dataset.handle ?? '';
		event.currentTarget.setPointerCapture(event.pointerId);
		setDrag({ item, handle, x: event.clientX, y: event.clientY, rect: item.rect });
	}

	function update(event: PointerEvent<HTMLDivElement>, finish: boolean) {
		if (!drag || !event.isPrimary) {
			return;
		}
		if (drag.item !== active) {
			setDrag(undefined);
			return;
		}
		const dx = Math.round((event.clientX - drag.x) * 100 / zoom);
		const dy = Math.round((event.clientY - drag.y) * 100 / zoom);
		const next = resize(drag, dx, dy);
		if (!finish) {
			setDrag({ ...drag, rect: next });
			return;
		}
		setDrag(undefined);
		const moving = selection.length > 1 ? new Set(selection.map(item => item.element.id)) : undefined;
		const edits: TextEditPlan[] = [];
		for (const item of selection) {
			const target = item === active ? next : resize({ ...drag, item }, dx, dy);
			const values = positionChanges(item.attrs, item.rect, target, item.parent, item.siblings, moving);
			if (!values) {
				notify('참조한 컴포넌트의 위치와 크기를 확인해 주세요.', true);
				return;
			}
			if (Object.keys(values).length) {
				edits.push(...planAttributes(xml, indices(item.element), item.element.tagName, values));
			}
		}
		if (edits.length) {
			design.apply(edits);
		}
	}

	return (
		<div className="fnx-design">
			<div className="fnx-design-bar">
				<strong>{selection.length > 1 ? selection.length + '개 선택' : active?.element.id ?? form.id}</strong>
				{tool && <span role="status">{tool} · 원하는 위치를 클릭해 추가 · Esc 취소</span>}
				{rect && <span>X {formatPixel(rect.x)}　Y {formatPixel(rect.y)}</span>}
				<span>{formatPixel(rect?.width ?? form.width)} × {formatPixel(rect?.height ?? form.height)}</span>
				<span className="fnx-design-mode">{theme ? 'Desktop 테마' : '기본 스타일'}</span>
				<select aria-label="배율" value={zoom} onChange={event => setZoom(Number(event.target.value))}>
					{zoomLevels.map(value => <option key={value} value={value}>{value}%</option>)}
				</select>
			</div>
			{form.warnings.size > 0 && <div className="fnx-banner fnx-banner-warn">{[...form.warnings].join(' ')}</div>}
			{tool && (
				<span ref={placementHint} className="fnx-placement-hint" hidden aria-hidden="true">
					<b>+</b> {tool} 추가
				</span>
			)}
			<div className="fnx-design-scroll" ref={scroller} onPointerDown={() => {
				saveInput();
				design.select([]);
			}}>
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
						onDoubleClick={event => openDefault(event.target as HTMLElement)}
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
							setMeasure(event.altKey && !drag && active ? target ?? '' : undefined);
							update(event, false);
						}}
						onPointerUp={event => update(event, true)}
						onPointerCancel={() => setDrag(undefined)}
						onLostPointerCapture={() => setDrag(undefined)}
						onDragOver={event => {
							const item = dropTarget(event);
							setOver(item?.key);
							if (item) {
								event.preventDefault();
								event.dataTransfer.dropEffect = 'link';
							}
						}}
						onDragLeave={event => {
							if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
								setOver(undefined);
							}
						}}
						onDrop={drop}
					>
						<CanvasItems items={form.items} selected={selected} select={item => design.select([item.key])} drag={drag} begin={begin} over={over}
							pages={pages} openPage={openPage} />
						{measure !== undefined && <Distances form={form} from={selection} to={measure} zoom={zoom} />}
					</div>, root,
				)}
			</div>
		</div>
	);
}
