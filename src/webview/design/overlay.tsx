import { useEffect, useState, type ComponentProps, type MouseEvent, type PointerEvent } from 'react';
import { unionOf, type Bounds, type Guide } from '../../core/arrange';
import type { Rect } from '../../core/layout';
import { movable, type Component } from './components';
import { distanceLines } from './distance';
import { boundsOf, findItem, type FormModel } from './formModel';
import { containerBounds, type ContainerTarget } from './reparent';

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

export function SelectionFrames({ form, selection, preview, handle, moving, begin, openMenu }: {
	form: FormModel;
	selection: Component[];
	preview?: ReadonlyMap<string, Rect>;
	/** Handle that is being dragged, or empty while moving. */
	handle?: string;
	moving: boolean;
	begin: (event: PointerEvent<HTMLElement>, item: Component, handle?: string) => void;
	openMenu: (event: MouseEvent, item: Component) => void;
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
				{selection.length === 1 && canMove && handles.map(name => (
					<i key={name} data-handle={name} onPointerDown={event => begin(event, item, name)} />
				))}
			</div>
		);
	});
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
