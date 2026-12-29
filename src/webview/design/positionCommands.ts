import { alignRects, planRects, type AlignKind } from '../../core/arrange';
import { planAttributes } from '../../core/designEdit';
import type { Rect } from '../../core/layout';
import type { TextEditPlan } from '../../core/xfdl';
import { notify } from '../store';
import { indices, movable, type Component } from './components';
import { siblingsOf } from './formModel';
import type { DesignModel } from './useDesignModel';

/** Edits that only change where components are. All targets share one Layout. */
export function positionCommands({ xml, form, selection, apply }: DesignModel) {
	function moveTo(targets: ReadonlyMap<Component, Rect>, join = false) {
		const [first] = targets.keys();
		if (!form || !first) {
			return;
		}
		const siblings = siblingsOf(form, first.key);
		const plan = planRects(siblings.map(item => item.attrs), first.parent,
			new Map([...targets].map(([item, rect]) => [item.element.id, rect])));
		if (!plan) {
			notify('이 위치나 크기로 바꿀 수 없습니다. 최소·최대 크기와 참조한 컴포넌트를 확인해 주세요.', true);
			return;
		}
		const edits: TextEditPlan[] = [];
		for (const [id, values] of plan) {
			const { element } = siblings.find(item => item.element.id === id)!;
			edits.push(...planAttributes(xml, indices(element), element.tagName, values));
		}
		if (edits.length) {
			apply(edits, join);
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
