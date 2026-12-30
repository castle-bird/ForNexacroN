// Adapted from ForWebsquare5 2d25d28 (src/webview/ui/treePane.tsx).
import { useRef, useState, type RefObject } from 'react';
import { PointerSensor, useSensor, useSensors, type DragMoveEvent, type DragStartEvent } from '@dnd-kit/core';
import type { TreeRow } from '../../core/treeFilter';
import type { Component } from '../design/components';
import type { FormModel } from '../design/formModel';
import { layoutOf, type OutlineNode } from '../design/outlineTree';
import { asContainer, canReparent, parentContainer, parentKey, type ContainerTarget, type DropAnchor } from '../design/reparent';

type Drop = { target: ContainerTarget; row: string } & (
	{ position: 'inside' } | { position: 'between'; anchor: DropAnchor; y: number; depth: number }
);

/** Drags a component between rows or into a container. */
export function useOutlineDrag(
	tree: RefObject<HTMLElement | null>, rows: readonly TreeRow<OutlineNode>[], form: FormModel,
	selected: string[], pages: Record<string, string>, move: (item: Component, drop: Drop) => void,
) {
	const [drop, setDrop] = useState<Drop>();
	const dragged = useRef<{ item: Component; top: number }>(undefined);

	/** `y` is measured from the top of the tree. */
	function dropAt(y: number): Drop | undefined {
		const item = dragged.current?.item;
		const lines = [...tree.current?.children ?? []].slice(0, rows.length) as HTMLElement[];
		const index = lines.findIndex(line => line.offsetTop <= y && y < line.offsetTop + line.offsetHeight);
		if (!item || index < 0) {
			return;
		}
		const { node, key, depth } = rows[index];
		const line = lines[index];
		const fraction = (y - line.offsetTop) / line.offsetHeight;
		const middle = fraction >= .25 && fraction <= .75;
		const over = node.item;
		const inside = middle && (over || key === form.id) ? asContainer(form, over, selected, pages) : undefined;
		if (inside && inside.key !== parentKey(item.key)) {
			return canReparent([item], inside) ? { target: inside, row: key, position: 'inside' } : undefined;
		}
		if (!over || over === item || !layoutOf(over)) {
			return;
		}
		const sameLayout = layoutOf(over) === layoutOf(item);
		const target = parentContainer(form, over);
		if (!target || (!sameLayout && (middle || !canReparent([item], target)))) {
			return;
		}
		const position = fraction < .5 ? 'before' : 'after';
		const neighbour = position === 'before' ? over.element.previousElementSibling : over.element.nextElementSibling;
		if (neighbour === item.element) {
			return;
		}
		const next = rows.findIndex((row, other) => other > index && row.depth <= depth);
		const last = lines[(next < 0 ? rows.length : next) - 1];
		return { target, row: key, position: 'between', anchor: { item: over, position },
			y: position === 'before' ? line.offsetTop : last.offsetTop + last.offsetHeight, depth };
	}

	function locate({ activatorEvent, delta }: DragMoveEvent) {
		const start = dragged.current;
		const { clientX, clientY } = activatorEvent as PointerEvent;
		const box = tree.current?.parentElement?.getBoundingClientRect();
		const x = clientX + delta.x;
		return start && box && x >= box.left && x < box.right ? dropAt(clientY + delta.y - start.top) : undefined;
	}

	function stop() {
		dragged.current = undefined;
		setDrop(undefined);
	}

	return {
		drop,
		handlers: {
			sensors: useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } })),
			onDragStart({ active }: DragStartEvent) {
				dragged.current = { item: active.data.current as Component, top: tree.current!.getBoundingClientRect().top };
			},
			// `delta` includes how far the tree was scrolled during the drag.
			onDragMove: (event: DragMoveEvent) => setDrop(locate(event)),
			onDragEnd(event: DragMoveEvent) {
				const item = dragged.current?.item;
				const destination = locate(event);
				stop();
				// The document can change while the row is being dragged.
				if (item && destination && rows.some(row => row.node.item === item)) {
					move(item, destination);
				}
			},
			onDragCancel: stop,
		},
	};
}
