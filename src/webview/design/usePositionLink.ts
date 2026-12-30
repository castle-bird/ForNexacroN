import { useCallback, useEffect, useEffectEvent, useRef, useState, type PointerEvent } from 'react';
import type { Bounds } from '../../core/arrange';
import { chooseLinkEdge, cycleMessage, extractPositionLinks, formatLinkValue, gapExtent, planLinkPosition, planUnlinkPosition, planUpdateLinkGap, positionLink, wouldCycle, type BaseEdge, type GapUnit, type PositionLink } from '../../core/positionBase';
import { notify } from '../store';
import { indices, movable, type Component } from './components';
import type { Design } from './designContext';
import { boundsOf, siblingsOf } from './formModel';

export type LinkPoint = { x: number; y: number };

export function edgePoint(box: Bounds, edge?: BaseEdge): LinkPoint {
	return {
		x: edge === 'left' ? box.left : edge === 'right' ? box.right : (box.left + box.right) / 2,
		y: edge === 'top' ? box.top : edge === 'bottom' ? box.bottom : (box.top + box.bottom) / 2,
	};
}

export function linkMiddle(from: LinkPoint, to: LinkPoint): LinkPoint {
	return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
}

function positionNode(item: Component) {
	return { id: item.element.id, tag: item.element.tagName, indices: indices(item.element), attrs: item.attrs, rect: item.rect };
}

interface EditorKey {
	sourceKey: string;
	edge: BaseEdge;
	targetId: string;
	raw: string;
}

interface LinkDrag {
	sourceKey: string;
	xml: string;
	pointer: number;
	handle: HTMLElement;
}

interface LinkPreview {
	from: LinkPoint;
	to: LinkPoint;
	targetBox?: Bounds;
	link?: PositionLink;
}

/** Link only components in the same Layout, even when a container's child is under the pointer. */
function targetAt(root: ShadowRoot, event: PointerEvent, siblings: Component[]) {
	const top = root.elementsFromPoint(event.clientX, event.clientY).find(node => node.matches('[data-component], [data-component] *'));
	let node = top?.closest('[data-component]');
	while (node) {
		const item = siblings.find(sibling => sibling.key === node?.getAttribute('data-path'));
		if (item) {
			return item;
		}
		node = node.parentElement?.closest('[data-component]') ?? null;
	}
}

export function usePositionLink(design: Design, root: ShadowRoot | undefined, zoom: number) {
	const { active, form, selection, xml, apply } = design;
	const current = selection.length === 1 && active?.element.parentElement?.tagName === 'Layout' ? active : undefined;
	const siblings = form && current ? siblingsOf(form, current.key) : [];
	const capture = useRef<LinkDrag>(undefined);
	const [preview, setPreview] = useState<LinkPreview>();
	const [open, setOpen] = useState<EditorKey>();

	function show(sourceKey: string, link: PositionLink) {
		setOpen({ sourceKey, edge: link.edge, targetId: link.targetId, raw: link.raw });
	}

	const close = useCallback(() => setOpen(undefined), []);

	function candidate(event: PointerEvent<HTMLElement>) {
		const drag = capture.current;
		if (!drag || event.pointerId !== drag.pointer || xml !== drag.xml || current?.key !== drag.sourceKey || !root || !form) {
			return;
		}
		const canvas = root.querySelector('#nexacontainer')?.getBoundingClientRect();
		const sourceBox = boundsOf(form.items, current.key);
		if (!canvas || !sourceBox) {
			return;
		}
		const to = { x: (event.clientX - canvas.left) * 100 / zoom, y: (event.clientY - canvas.top) * 100 / zoom };
		const from = edgePoint(sourceBox);
		const target = targetAt(root, event, siblings);
		if (!target || target === current) {
			return { from, to };
		}
		const source = positionNode(current);
		const nodes = siblings.map(positionNode);
		const base = positionNode(target);
		const { edge } = chooseLinkEdge(source.rect, base.rect, source.attrs);
		if (wouldCycle(nodes, source.id, edge, base.id)) {
			return { from, to, error: cycleMessage };
		}
		return { from, to, nodes, link: positionLink(source, base, edge), targetBox: boundsOf(form.items, target.key) };
	}

	function cancel() {
		const drag = capture.current;
		if (!drag) {
			return false;
		}
		capture.current = undefined;
		setPreview(undefined);
		if (drag.handle.hasPointerCapture(drag.pointer)) {
			drag.handle.releasePointerCapture(drag.pointer);
		}
		return true;
	}

	const cancelDrag = useEffectEvent(() => { cancel(); });
	const sourceKey = current?.key;
	useEffect(() => () => cancelDrag(), [sourceKey, xml, root]);

	const handle = {
		onPointerDown(event: PointerEvent<HTMLButtonElement>) {
			event.stopPropagation();
			if (!current || !movable(current) || !event.isPrimary || event.button !== 0) {
				return;
			}
			event.preventDefault();
			const handle = event.currentTarget;
			handle.focus({ preventScroll: true });
			close();
			handle.setPointerCapture(event.pointerId);
			capture.current = { sourceKey: current.key, xml, pointer: event.pointerId, handle };
			setPreview(candidate(event));
		},
		onPointerMove(event: PointerEvent<HTMLButtonElement>) {
			if (capture.current?.pointer === event.pointerId) {
				event.stopPropagation();
				setPreview(candidate(event));
			}
		},
		onPointerUp(event: PointerEvent<HTMLButtonElement>) {
			if (capture.current?.pointer !== event.pointerId) {
				return;
			}
			event.stopPropagation();
			const next = candidate(event);
			cancel();
			if (next?.error) {
				notify(next.error, true);
			}
			if (next?.link && next.nodes && current) {
				const { sourceId, targetId, edge } = next.link;
				const plan = planLinkPosition(xml, next.nodes, sourceId, targetId, edge);
				if (plan.error) {
					notify(plan.error, true);
				} else if (plan.link && apply(plan.edits)) {
					show(current.key, plan.link);
					if (plan.zOrderChanged) {
						notify(`${targetId}의 그리는 순서를 앞당겨 연결했습니다.`);
					}
				}
			}
		},
		onPointerCancel: lost,
		onLostPointerCapture: lost,
	};

	function lost(event: PointerEvent<HTMLButtonElement>) {
		event.stopPropagation();
		if (capture.current?.pointer === event.pointerId) {
			cancel();
		}
	}

	const link = current && open?.sourceKey === current.key
		? extractPositionLinks(current.attrs, current.element.id)
			.find(link => link.edge === open.edge && link.targetId === open.targetId && link.raw === open.raw)
		: undefined;
	const target = link && siblings.find(item => item.element.id === link.targetId);
	const sourceBox = current && form && boundsOf(form.items, current.key);
	const targetBox = target && form && boundsOf(form.items, target.key);
	const editor = link && current && target && sourceBox && targetBox ? {
		link,
		point: linkMiddle(edgePoint(sourceBox, link.edge), edgePoint(targetBox, link.targetEdge)),
		extent: gapExtent(target.rect, link.edge),
		update(value: number, unit: GapUnit) {
			if (formatLinkValue(link.targetId, value, unit) === link.raw) {
				return true;
			}
			return apply(planUpdateLinkGap(xml, positionNode(current), link.edge, link.targetId, value, unit));
		},
		unlink() {
			return apply(planUnlinkPosition(xml, current.rect, current.parent, positionNode(current), link.edge));
		},
	} : undefined;
	const canEdit = Boolean(editor);
	useEffect(() => {
		if (open && !canEdit) {
			close();
		}
	}, [open, canEdit, close]);

	return { handle, show, close, cancel, editor, preview: preview && current ? preview : undefined };
}

export type PositionLinkControls = ReturnType<typeof usePositionLink>;
