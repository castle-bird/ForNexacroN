import { useEffect, useState, type ComponentProps, type MouseEvent, type PointerEvent } from 'react';
import { unionOf, type Bounds, type Guide } from '../../core/arrange';
import type { Rect } from '../../core/layout';
import { extractPositionLinks, type PositionLink } from '../../core/positionBase';
import { movable, type Component } from './components';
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
	return <div className="chip" {...grab}>{item.element.id}<small>{detail ?? item.element.tagName}</small></div>;
}

/** Frame and name of the component under the pointer. It listens by itself so that the canvas does not render on every move. */
export function HoverFrame({ form, root, selected, off }: { form: FormModel; root: ShadowRoot; selected: string[]; off: boolean }) {
	const [key, setKey] = useState<string>();
	useEffect(() => {
		const over = (event: Event) => setKey((event.target as Element).closest?.('[data-component]')?.getAttribute('data-path') ?? undefined);
		const out = () => setKey(undefined);
		root.addEventListener('pointerover', over);
		const host = root.host;
		host.addEventListener('pointerleave', out);
		return () => {
			root.removeEventListener('pointerover', over);
			host.removeEventListener('pointerleave', out);
		};
	}, [root]);
	const item = key && !off && !selected.includes(key) ? findItem(form.items, key) : undefined;
	const box = item && boundsOf(form.items, item.key);
	return box && item && <div className="frame hover" style={place(box)}><Chip item={item} /></div>;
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
						aria-label="끌어서 다른 컴포넌트에 상대좌표를 연결합니다" {...linkHandle}>✥</button>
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

function LinkPill({ at, text, size }: { at: LinkPoint; text: string; size: number }) {
	const width = (text.length * 6.5 + 12) * size;
	return (
		<g className="link-pill" transform={`translate(${at.x} ${at.y})`}>
			<rect x={-width / 2} y={-8 * size} width={width} height={16 * size} rx={4 * size} />
			<text textAnchor="middle" dominantBaseline="central" fontSize={10 * size}>{text}</text>
		</g>
	);
}

function DrawLink({ link, from, to, size, open }: {
	link: PositionLink;
	from: LinkPoint;
	to: LinkPoint;
	size: number;
	open?: () => void;
}) {
	const alongX = link.edge === 'left' || link.edge === 'right';
	const d = orthogonal(from, to, alongX);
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
			<LinkPill at={linkMiddle(from, to)} text={gap} size={size} />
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
					{link && <LinkPill at={{ x: to.x, y: to.y + 18 * size }} size={size}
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
		const from = boundsOf(form.items, source.key);
		const to = target && boundsOf(form.items, target.key);
		if (!target || !from || !to || source === target) {
			return [];
		}
		return [<DrawLink key={source.key + ':' + link.edge} link={link}
			from={edgePoint(from, link.edge)} to={edgePoint(to, link.targetEdge)} size={size}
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
