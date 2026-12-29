// Adapted from ForWebsquare5 2d25d28 (src/webview/ui/treePane.tsx).
import { useRef, useState, type RefObject } from 'react';
import { PointerSensor, useSensor, useSensors, type DragMoveEvent, type DragStartEvent } from '@dnd-kit/core';
import type { TreeRow } from '../../core/treeFilter';
import type { Component } from '../design/components';
import { layoutOf, type OutlineNode } from '../design/outlineTree';

interface Drop {
	target: Component;
	position: 'before' | 'after';
	/** Where the line is drawn, from the top of the tree. */
	y: number;
	depth: number;
}

/** Drags a component to another place in its Layout. */
export function useOutlineDrag(tree: RefObject<HTMLElement | null>, rows: readonly TreeRow<OutlineNode>[], move: (item: Component, target: Component, position: Drop['position']) => void) {
	const [drop, setDrop] = useState<Drop>();
	const dragged = useRef<{ item: Component; top: number }>(undefined);

	/** `y` is measured from the top of the tree. */
	function dropAt(y: number): Drop | undefined {
		const item = dragged.current!.item;
		const lines = [...tree.current!.children] as HTMLElement[];
		const siblings = rows.flatMap(({ node, depth }, index) => {
			if (!node.item || node.item === item || layoutOf(node.item) !== layoutOf(item)) {
				return [];
			}
			const next = rows.findIndex((row, other) => other > index && row.depth <= depth);
			const last = lines[(next < 0 ? rows.length : next) - 1];
			const { offsetTop, offsetHeight } = lines[index];
			return [{ target: node.item, depth, top: offsetTop, middle: offsetTop + offsetHeight / 2, bottom: last.offsetTop + last.offsetHeight }];
		});
		const over = siblings.find(({ bottom }) => y < bottom) ?? siblings.at(-1);
		if (!over) {
			return;
		}
		const position = y < over.middle ? 'before' : 'after';
		const { element } = over.target;
		const same = (position === 'before' ? element.previousElementSibling : element.nextElementSibling) === item.element;
		return same ? undefined : { target: over.target, position, y: position === 'before' ? over.top : over.bottom, depth: over.depth };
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
			onDragMove({ activatorEvent, delta }: DragMoveEvent) {
				setDrop(dropAt((activatorEvent as PointerEvent).clientY + delta.y - dragged.current!.top));
			},
			onDragEnd() {
				const item = dragged.current?.item;
				stop();
				// The document can change while the row is being dragged.
				if (item && drop && [item, drop.target].every(moved => rows.some(row => row.node.item === moved))) {
					move(item, drop.target, drop.position);
				}
			},
			onDragCancel: stop,
		},
	};
}
