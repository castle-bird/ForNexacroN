import { alignRects, planRects, type AlignKind } from '../../core/arrange';
import type { Rect } from '../../core/layout';
import { notify } from '../store';
import { movable, type Component } from './components';
import { layoutMembers, placementAttrs } from './formModel';
import type { DesignModel } from './useDesignModel';

/** Edits that only change where components are. All targets share one Layout. */
export function positionCommands({ form, selection, changeItems }: DesignModel) {
	function moveTo(targets: ReadonlyMap<Component, Rect>, join = false) {
		const [first] = targets.keys();
		if (!form || !first) {
			return;
		}
		const siblings = layoutMembers(form, first);
		const plan = planRects(siblings.map(item => placementAttrs(item.attrs, item.panelParent ? item.rect : undefined)), first.parent,
			new Map([...targets].map(([item, rect]) => [item.element.id, rect])));
		if (!plan) {
			notify('이 위치나 크기로 바꿀 수 없습니다. 최소·최대 크기와 참조한 컴포넌트를 확인해 주세요.', true);
			return;
		}
		if (plan.size) {
			changeItems(new Map([...plan].map(([id, values]) => [siblings.find(item => item.element.id === id)!, values])), join);
		}
	}

	function nudge(dx: number, dy: number) {
		if (selection.length && selection.every(movable)) {
			moveTo(new Map(selection.map(item => [item, { ...item.rect, x: item.rect.x + dx, y: item.rect.y + dy }])), true);
		}
	}

	function align(kind: AlignKind) {
		if (selection.length > 1 && selection.every(movable)) {
			const rects = alignRects(selection.map(item => item.rect), kind);
			moveTo(new Map(selection.map((item, index) => [item, rects[index]])));
		}
	}

	return { moveTo, nudge, align };
}
