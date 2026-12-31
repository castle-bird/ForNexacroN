import { useEffect, useLayoutEffect, useState, type ComponentProps, type MouseEvent, type PointerEvent } from 'react';
import { unionOf, type Bounds, type Guide } from '../../core/arrange';
import type { Rect } from '../../core/layout';
import { extractPositionLinks, type PositionLink } from '../../core/positionBase';
import { movable, type Component } from './components';
import { componentsAt, separateBranch } from './canvasHitTest';
import { distanceLines } from './distance';
import { boundsOf, findItem, siblingsOf, type FormModel } from './formModel';
import { containerBounds, type ContainerTarget } from './reparent';
import { edgePoint, linkMiddle, type LinkPoint, type PositionLinkControls } from './usePositionLink';

export function formatPixel(value: number): number {
	return Number(value.toFixed(2));
}

const place = ({ left, top, right, bottom }: Bounds) => ({ left, top, width: right - left, height: bottom - top });

/** Bounds of a component, following the pointer while it is dragged. */
function liveBounds(form: FormModel, item: Component, preview?: ReadonlyMap<string, Rect>) {
	const box = boundsOf(form.items, item.key);
	const rect = preview?.get(item.key);
	if (!box || !rect) {
		return box;
	}
	const left = box.left + rect.x - item.rect.x;
	const top = box.top + rect.y - item.rect.y;
	return { left, top, right: left + rect.width, bottom: top + rect.height };
}

function Chip({ item, detail, ...grab }: { item: Component; detail?: string; 'data-grab'?: boolean } & Pick<ComponentProps<'div'>, 'onPointerDown' | 'onContextMenu'>) {
	return (
		<div className="chip" title={grab['data-grab'] ? '끌어서 이동' : undefined} {...grab}>
			{grab['data-grab'] && (
				<svg className="chip-grip" viewBox="0 0 8 12" aria-hidden="true">
					<circle cx="2" cy="2.5" r="1" /><circle cx="6" cy="2.5" r="1" />
					<circle cx="2" cy="6" r="1" /><circle cx="6" cy="6" r="1" />
					<circle cx="2" cy="9.5" r="1" /><circle cx="6" cy="9.5" r="1" />
				</svg>
			)}
			<span className="chip-label">{item.element.id}<small>{detail ?? item.element.tagName}</small></span>
		</div>
	);
}

interface Hovered {
	keys: string[];
	left: number;
	top: number;
	flip: boolean;
}

/** Uses the canvas paint order, including clipping and the currently displayed Tab page. */
export function HoverFrame({ form, root, selected, off, zoom, select }: {
	form: FormModel; root: ShadowRoot; selected: string[]; off: boolean; zoom: number; select: (item: Component) => void;
}) {
	const [hover, setHover] = useState<Hovered>();
	const [peek, setPeek] = useState<string>();
	useEffect(() => {
		const out = () => {
			setHover(undefined);
			setPeek(undefined);
		};
		const canvas = root.querySelector<HTMLElement>('#nexacontainer');
		if (off || !canvas) {
			out();
			return;
		}
		const move = (event: globalThis.PointerEvent) => {
			if ((event.target as Element).closest('.overlap-picker')) {
				return;
			}
			if (event.buttons || canvas.hasAttribute('data-native-drag')) {
				out();
				return;
			}
			const keys = componentsAt(root, event);
			const box = canvas.getBoundingClientRect();
			const host = (root.host.getRootNode() as ShadowRoot).host;
			const rail = host.closest('.fnx-design-scroll')?.getBoundingClientRect();
			const flip = event.clientX + 160 > (rail?.right ?? window.innerWidth);
			const left = (event.clientX - box.left + (flip ? -2 : 2)) * 100 / zoom;
			const top = (Math.min(event.clientY - 4, (rail?.bottom ?? window.innerHeight) - Math.min(keys.length, 6) * 22) - box.top) * 100 / zoom;
			setHover(previous => previous?.keys.length === keys.length && keys.every((key, index) => key === previous.keys[index])
				? previous : keys.length ? { keys, left, top, flip } : undefined);
		};
		canvas.addEventListener('pointermove', move);
		root.host.addEventListener('pointerleave', out);
		root.addEventListener('dragenter', out);
		return () => {
			canvas.removeEventListener('pointermove', move);
			root.host.removeEventListener('pointerleave', out);
			root.removeEventListener('dragenter', out);
		};
	}, [root, off, zoom]);
	const keys = off ? undefined : hover?.keys;
	const target = keys?.includes(peek ?? '') ? peek : keys?.[1];
	useLayoutEffect(() => {
		if (!target || !keys) {
			return;
		}
		const muted = keys.slice(0, keys.indexOf(target)).map(key =>
			root.querySelector(`[data-component][data-path="${CSS.escape(separateBranch(key, target))}"]`));
		muted.forEach(node => node?.setAttribute('data-overlap-muted', ''));
		return () => muted.forEach(node => node?.removeAttribute('data-overlap-muted'));
	}, [root, keys, target, form]);
	const items = (keys ?? []).flatMap(key => findItem(form.items, key) ?? []);
	if (!hover || items.length < 2) {
		const item = items.find(({ key }) => !selected.includes(key));
		const box = item && boundsOf(form.items, item.key);
		return box && item && <div className="frame hover" style={place(box)}><Chip item={item} /></div>;
	}
	return <>
		{items.map(item => {
			const box = boundsOf(form.items, item.key);
			return box && <div key={item.key} className="frame overlap" data-peek={item.key === target || undefined} style={place(box)} />;
		})}
		<div className="overlap-picker" role="group" aria-label="겹친 컴포넌트" data-flip={hover.flip || undefined}
			style={{ left: hover.left, top: hover.top }} onPointerLeave={() => setPeek(undefined)} onPointerDown={event => event.stopPropagation()}
			onKeyDown={event => {
				if (event.key === 'Escape') {
					setHover(undefined);
					setPeek(undefined);
				}
			}}>
			{items.map(item => <button key={item.key} type="button" data-overlap-choice={item.key} aria-pressed={selected.includes(item.key)}
				onPointerEnter={() => setPeek(item.key)} onFocus={() => setPeek(item.key)} onBlur={() => setPeek(undefined)}
				onDoubleClick={event => event.stopPropagation()} onClick={() => select(item)}>{item.element.id} <small>[{item.element.tagName}]</small></button>)}
		</div>
	</>;
}

const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const edges = ['n', 'e', 's', 'w'];

export function DropContainerFrame({ form, target }: { form: FormModel; target: ContainerTarget }) {
	return (
		<div className="frame drop-container" data-drop-container={target.key} style={place(containerBounds(form, target))}>
			<div className="chip">{target.key === form.id ? 'Form' : target.element.id}</div>
		</div>
	);
}

export function SelectionFrames({ form, selection, preview, handle, moving, begin, openMenu, linkHandle }: {
	form: FormModel;
	selection: Component[];
	preview?: ReadonlyMap<string, Rect>;
	/** Handle that is being dragged, or empty while moving. */
	handle?: string;
	moving: boolean;
	begin: (event: PointerEvent<HTMLElement>, item: Component, handle?: string) => void;
	openMenu: (event: MouseEvent, item: Component) => void;
	linkHandle?: PositionLinkControls['handle'];
}) {
	return selection.map((item, index) => {
		const box = liveBounds(form, item, preview);
		if (!box) {
			return null;
		}
		const rect = preview?.get(item.key);
		const detail = !rect ? undefined : handle ? formatPixel(rect.width) + ' × ' + formatPixel(rect.height) : formatPixel(rect.x) + ', ' + formatPixel(rect.y);
		const canMove = movable(item);
		const grab = canMove ? {
			'data-grab': true,
			onPointerDown: (event: PointerEvent<HTMLElement>) => begin(event, item),
			onContextMenu: (event: MouseEvent) => {
				event.stopPropagation();
				openMenu(event, item);
			},
		} : {};
		return (
			<div key={item.key} className="frame selected" data-frame={item.key}
				data-primary={index === 0 || undefined} data-moving={moving || undefined} style={place(box)}>
				{index === 0 && <Chip item={item} detail={detail} {...grab} />}
				{canMove && edges.map(name => <i key={name} data-frame-edge={name} {...grab} />)}
				{selection.length === 1 && canMove && linkHandle && (
					<button type="button" data-position-handle="true" title="끌어서 다른 컴포넌트에 상대좌표 연결"
						aria-label="끌어서 다른 컴포넌트에 상대좌표를 연결합니다" {...linkHandle}>
						<svg viewBox="0 0 16 16" aria-hidden="true">
							<path d="M8 2.5v11M2.5 8h11M8 2.5 6.2 4.3M8 2.5l1.8 1.8M8 13.5l-1.8-1.8M8 13.5l1.8-1.8M2.5 8l1.8-1.8M2.5 8l1.8 1.8M13.5 8l-1.8-1.8M13.5 8l-1.8 1.8" />
						</svg>
					</button>
				)}
				{selection.length === 1 && canMove && handles.map(name => (
					<i key={name} data-handle={name} onPointerDown={event => begin(event, item, name)} />
				))}
			</div>
		);
	});
}

function orthogonal(from: LinkPoint, to: LinkPoint, alongX: boolean) {
	const mid = linkMiddle(from, to);
	const bends = alongX ? `H ${mid.x} V ${to.y}` : `V ${mid.y} H ${to.x}`;
	return `M ${from.x} ${from.y} ${bends} L ${to.x} ${to.y}`;
}

/** Routes a link around both component boxes when the linked edges do not face each other directly. */
function routeLink(fromBox: Bounds, toBox: Bounds, link: PositionLink, size: number): { d: string; labelAt: LinkPoint } {
	const from = edgePoint(fromBox, link.edge);
	const to = edgePoint(toBox, link.targetEdge);
	const alongX = link.edge === 'left' || link.edge === 'right';
	const stub = 14 * size;
	if (alongX) {
		const facing = link.edge === 'left' ? from.x >= to.x : from.x <= to.x;
		if (facing) {
			return { d: orthogonal(from, to, true), labelAt: linkMiddle(from, to) };
		}
		const p1x = from.x + (link.edge === 'left' ? -stub : stub);
		const p2x = to.x + (link.targetEdge === 'left' ? -stub : stub);
		const viaY = fromBox.top >= toBox.bottom ? (toBox.bottom + fromBox.top) / 2
			: toBox.top >= fromBox.bottom ? (fromBox.bottom + toBox.top) / 2
				: (Math.abs(from.y - Math.min(fromBox.top, toBox.top)) <= Math.abs(from.y - Math.max(fromBox.bottom, toBox.bottom))
					? Math.min(fromBox.top, toBox.top) - stub : Math.max(fromBox.bottom, toBox.bottom) + stub);
		return {
			d: `M ${from.x} ${from.y} H ${p1x} V ${viaY} H ${p2x} V ${to.y} H ${to.x}`,
			labelAt: { x: (p1x + p2x) / 2, y: viaY },
		};
	}
	const facing = link.edge === 'top' ? from.y >= to.y : from.y <= to.y;
	if (facing) {
		return { d: orthogonal(from, to, false), labelAt: linkMiddle(from, to) };
	}
	const p1y = from.y + (link.edge === 'top' ? -stub : stub);
	const p2y = to.y + (link.targetEdge === 'top' ? -stub : stub);
	const viaX = fromBox.left >= toBox.right ? (toBox.right + fromBox.left) / 2
		: toBox.left >= fromBox.right ? (fromBox.right + toBox.left) / 2
			: (Math.abs(from.x - Math.min(fromBox.left, toBox.left)) <= Math.abs(from.x - Math.max(fromBox.right, toBox.right))
				? Math.min(fromBox.left, toBox.left) - stub : Math.max(fromBox.right, toBox.right) + stub);
	return {
		d: `M ${from.x} ${from.y} V ${p1y} H ${viaX} V ${p2y} H ${to.x} V ${to.y}`,
		labelAt: { x: viaX, y: (p1y + p2y) / 2 },
	};
}

function LinkPill({ at, text, size, preview }: { at: LinkPoint; text: string; size: number; preview?: boolean }) {
	const charWidth = preview ? 7.4 : 6.8;
	const pad = preview ? 20 : 14;
	const height = (preview ? 24 : 18) * size;
	const width = (text.length * charWidth + pad) * size;
	return (
		<g className={preview ? 'link-pill link-preview-pill' : 'link-pill'} transform={`translate(${at.x} ${at.y})`}>
			<rect x={-width / 2} y={-height / 2} width={width} height={height} rx={(preview ? 6 : 4) * size} />
			<text textAnchor="middle" dominantBaseline="central" fontSize={(preview ? 11.5 : 10.5) * size}>{text}</text>
		</g>
	);
}

function DrawLink({ link, fromBox, toBox, size, open }: {
	link: PositionLink;
	fromBox: Bounds;
	toBox: Bounds;
	size: number;
	open?: () => void;
}) {
	const alongX = link.edge === 'left' || link.edge === 'right';
	const to = edgePoint(toBox, link.targetEdge);
	const { d, labelAt } = routeLink(fromBox, toBox, link, size);
	if (!open) {
		return <path className="link-line link-dashed" data-position-link="incoming" d={d} />;
	}
	const marker = 4 * size;
	const gap = String(link.value) + (link.unit === '%' ? '%' : '');
	return (
		<g data-position-link="outgoing" role="button" tabIndex={0}
			aria-label={`${link.sourceId}.${link.edge} → ${link.targetId}.${link.targetEdge} 간격 편집`}
			onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} onClick={open}
			onKeyDown={event => {
				if (event.key === 'Enter' || event.key === ' ') {
					event.preventDefault();
					open();
				}
			}}>
			<path className="link-hit" d={d} />
			<path className="link-line" d={d} />
			<g className="link-marker" transform={`translate(${to.x} ${to.y}) rotate(${alongX ? 0 : 90})`}>
				<path d={`M 0 ${-marker} L ${marker} 0 L 0 ${marker} L ${-marker} 0 Z`} />
				<path className="link-line" d={`M 0 ${-marker * 1.6} V ${marker * 1.6}`} />
			</g>
			<LinkPill at={labelAt} text={gap} size={size} />
		</g>
	);
}

export function PositionLinks({ form, item, links, zoom }: {
	form: FormModel;
	item: Component;
	links: PositionLinkControls;
	zoom: number;
}) {
	const size = 100 / zoom;
	const { preview } = links;
	if (preview) {
		const { from, to, targetBox, link } = preview;
		return (
			<>
				{targetBox && <div className="frame" data-link-target={link?.targetId} style={place(targetBox)} />}
				<svg className="position-links" width={form.width} height={form.height}>
					<path className="link-line link-dashed" data-position-link="preview"
						d={orthogonal(from, to, Math.abs(from.x - to.x) >= Math.abs(from.y - to.y))} />
					{link && <LinkPill preview at={{ x: to.x, y: to.y + 22 * size }} size={size}
						text={`${link.sourceId}.${link.edge} → ${link.targetId}.${link.targetEdge} : ${link.value}px`} />}
				</svg>
			</>
		);
	}
	const siblings = siblingsOf(form, item.key);
	const byId = new Map(siblings.map(sibling => [sibling.element.id, sibling]));
	const id = item.element.id;
	const paths = siblings.flatMap(source => extractPositionLinks(source.attrs, source.element.id).flatMap(link => {
		const outgoing = source === item;
		if (!outgoing && link.targetId !== id) {
			return [];
		}
		const target = byId.get(link.targetId);
		const fromBox = boundsOf(form.items, source.key);
		const toBox = target && boundsOf(form.items, target.key);
		if (!target || !fromBox || !toBox || source === target) {
			return [];
		}
		return [<DrawLink key={source.key + ':' + link.edge} link={link}
			fromBox={fromBox} toBox={toBox} size={size}
			open={outgoing ? () => links.show(source.key, link) : undefined} />];
	}));
	return paths.length > 0 && <svg className="position-links" width={form.width} height={form.height}>{paths}</svg>;
}

export function Marquee({ bounds }: { bounds: Bounds }) {
	return <div className="marquee" style={place(bounds)} />;
}

export function Guides({ form, guides, zoom }: { form: FormModel; guides: Guide[]; zoom: number }) {
	return (
		<svg className="distances" width={form.width} height={form.height}>
			{guides.map((line, index) => <line key={index} {...line} strokeWidth={100 / zoom} />)}
		</svg>
	);
}

export function Distances({ form, from, to, zoom }: { form: FormModel; from: Component[]; to: string; zoom: number }) {
	const boxes = from.map(item => boundsOf(form.items, item.key)!);
	const target = to ? boundsOf(form.items, to) : { left: 0, top: 0, right: form.width, bottom: form.height };
	if (!from.length || !target || from.some(item => item.key === to)) {
		return null;
	}
	const size = 100 / zoom;
	return (
		<svg className="distances" width={form.width} height={form.height}>
			{distanceLines(unionOf(boxes), target).map(({ x1, y1, x2, y2, horizontal, guide }, index) => {
				const length = Math.abs(horizontal ? x2 - x1 : y2 - y1);
				return length > 0 && (
					<g key={index} strokeWidth={size} fontSize={11 * size}>
						<line x1={x1} y1={y1} x2={x2} y2={y2} />
						{guide && <line {...guide} strokeDasharray={3 * size} />}
						<text x={(x1 + x2) / 2 + (horizontal ? 0 : 4 * size)} y={(y1 + y2) / 2 - (horizontal ? 4 * size : 0)}
							textAnchor={horizontal ? 'middle' : 'start'} strokeWidth={3 * size}>{formatPixel(length)}</text>
					</g>
				);
			})}
		</svg>
	);
}
