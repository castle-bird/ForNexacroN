import { applyPlans, coordinates, planAttributes } from '../../core/designEdit';
import { isEventName } from '../../core/eventHandler';
import { planAddLayout, planAddPanelItem, planLayoutOverride, planMovePanelItem, planRemovePanelItem, planUpdateLayout } from '../../core/layoutEdit';
import { planMinimalReplace, type TextEditPlan } from '../../core/xfdl';
import { notify, notifyError, useEditorStore } from '../store';
import { indices, type Component } from './components';
import { layoutIn, layoutMembers, panelRoot, type FormModel } from './formModel';
import { parentKey } from './reparent';
import type { DesignModel } from './useDesignModel';

export type Values = Record<string, string | undefined>;

/** Tells why components cannot be added, removed or reordered while an auxiliary Layout is shown. */
export function auxiliaryBlocked(form?: FormModel) {
	if (form?.isAuxiliaryLayout) {
		notify('보조 레이아웃에서는 컴포넌트를 추가·삭제하거나 순서를 바꿀 수 없습니다. 위치와 속성만 변경해 주세요.', true);
	}
	return Boolean(form?.isAuxiliaryLayout);
}

/** What the auxiliary Layout has to say so that the component gets these values. */
function overrideValues({ attrs, overrideElement: own }: Component, values: Values): Values {
	const placed = coordinates.some(key => key in values);
	// The runtime only moves a component when the override has every coordinate.
	const place = placed ? Object.fromEntries(coordinates.filter(key => attrs[key]).map(key => [key, attrs[key]])) : {};
	return Object.fromEntries(Object.entries({ ...place, ...values }).flatMap(([name, value]): [string, string | undefined][] => {
		if (value !== undefined) {
			return own?.getAttribute(name) === value ? [] : [[name, value]];
		}
		// Removing an override shows the default value again. A default value can only be replaced by an empty one.
		return own?.hasAttribute(name) ? [[name, undefined]] : attrs[name] && !coordinates.some(key => key === name) ? [[name, '']] : [];
	}));
}

/** Edits that give components new attributes, in the auxiliary Layout while that one is shown. */
export function planComponentChanges(xml: string, form: FormModel, changes: ReadonlyMap<Component, Values>): TextEditPlan[] {
	const { isAuxiliaryLayout, activeLayout, baseLayout } = form;
	if (!isAuxiliaryLayout || !activeLayout) {
		return [...changes].flatMap(([{ element }, values]) => planAttributes(xml, indices(element), element.tagName, values));
	}
	let text = xml;
	const path = indices(activeLayout.element);
	for (const [item, values] of changes) {
		const { element } = item;
		// Every Layout shares the event functions.
		const isEvent = ([name]: [string, unknown]) => isEventName(name);
		const events = Object.fromEntries(Object.entries(values).filter(isEvent));
		const others = overrideValues(item, Object.fromEntries(Object.entries(values).filter(entry => !isEvent(entry))));
		if (Object.keys(others).length) {
			if (element.parentElement !== baseLayout) {
				throw new Error('보조 레이아웃에서는 Form 바로 아래의 컴포넌트만 변경할 수 있습니다. 컨테이너 안쪽은 기본 레이아웃에서 변경해 주세요.');
			}
			// Each override can add a tag at the same place, so later ones are planned on the result.
			text = applyPlans(text, planLayoutOverride(text, path, element.tagName, element.id, others));
		}
		text = applyPlans(text, planAttributes(text, indices(element), element.tagName, events));
	}
	const edit = planMinimalReplace(xml, text);
	return edit ? [edit] : [];
}

const containers = ['Div', 'PopupDiv', 'Tabpage'];

/** The Layout whose own properties are edited: of the selected container, or of the Form. */
export function layoutTarget({ form, selection }: Pick<DesignModel, 'form' | 'selection'>): Element | undefined {
	if (!selection.length) {
		return form?.activeLayout?.element;
	}
	const [{ element }] = selection;
	return selection.length === 1 && containers.includes(element.tagName) ? layoutIn(element) ?? undefined : undefined;
}

/** Edits of the Layouts themselves and of what a Panel shows. */
export function layoutCommands(model: DesignModel) {
	const { xml, form, selection, apply, select, remap } = model;

	function run(plan: () => TextEditPlan[]) {
		try {
			return apply(plan());
		} catch (error) {
			notifyError(error, '레이아웃을 수정할 수 없습니다.');
			return false;
		}
	}

	function addLayout(name: string, width: number, height: number, screenid?: string) {
		const layouts = form?.activeLayout?.element.parentElement;
		const ok = Boolean(layouts) && run(() => planAddLayout(xml, indices(layouts!), { name, width, height, screenid }));
		if (ok) {
			useEditorStore.getState().setActiveLayout(name.trim());
		}
		return ok;
	}

	function updateLayout(values: Values) {
		const layout = layoutTarget(model);
		if (!layout || (selection.length > 0 && auxiliaryBlocked(form))) {
			return false;
		}
		return run(() => planUpdateLayout(xml, indices(layout), values));
	}

	/** Shows another step. Components that it hides do not stay selected. */
	function showStep(step: number) {
		useEditorStore.getState().setActiveStep(step);
		select(form?.items.filter(item => item.step === -1 || item.step === step)
			.flatMap(({ key }) => model.selected.filter(other => other === key || other.startsWith(key + '/'))) ?? []);
	}

	/** Panels beside a component that could show it. */
	function panelsFor(item: Component) {
		if (!form || item.panelParent || item.element.parentElement?.tagName !== 'Layout') {
			return [];
		}
		return layoutMembers(form, item).filter(other => other.element.tagName === 'Panel' && !(other.key + '/').startsWith(item.key + '/'));
	}

	/** The key of a component contains its Panel, so everything that remembers the key has to follow. */
	function rekey(item: Component, parent: string) {
		const key = parent + '/' + item.element.id;
		remap(new Map([[item.key, key]]));
		select([key]);
	}

	function addToPanel(panel: Component, item: Component) {
		if (!auxiliaryBlocked(form) && run(() => planAddPanelItem(xml, indices(panel.element), item.element.id))) {
			rekey(item, panel.key);
		}
	}

	function removeFromPanel(panel: Component, item: Component) {
		if (form && !auxiliaryBlocked(form) && run(() => planRemovePanelItem(xml, indices(panel.element), item.element.id))) {
			rekey(item, parentKey(panelRoot(form, panel).key));
		}
	}

	function movePanelItem(panel: Component, fromId: string, toId: string, position: 'before' | 'after') {
		return !auxiliaryBlocked(form) && run(() => planMovePanelItem(xml, indices(panel.element), fromId, toId, position));
	}

	return { addLayout, updateLayout, showStep, panelsFor, addToPanel, removeFromPanel, movePanelItem };
}
