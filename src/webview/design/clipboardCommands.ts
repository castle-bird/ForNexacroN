import { useEffect, useEffectEvent, useState } from 'react';
import { applyPlans, elementRange, planAttributes } from '../../core/designEdit';
import type { ToWebview } from '../../core/protocol';
import { post } from '../host';
import { notify, notifyError } from '../store';
import { allocator, baseLayout, copyItems, deletionBlock, indices, pasteItems, requireRect, supportedTypes, type Component, type CopiedItem } from './components';
import { insertInto } from './datasetTools';
import { findItem, panelRoot, stepFor } from './formModel';
import { auxiliaryBlocked } from './layoutCommands';
import { asContainer, drawingOrder, insertIntoContainer, isContainer, parentContainer, parentKey, type ContainerTarget } from './reparent';
import type { DesignModel } from './useDesignModel';

/** What a screen writes for a paste, as JSON. The components of one copy have the same siblings, so these are written once. */
type Clip = { id: string; screen: string } & (
	| { kind: 'components'; parent: string; items: Omit<CopiedItem, 'siblings'>[]; siblings: [string, CopiedItem['rect']][] }
	| { kind: 'dataset'; name: string; xml: string }
);

/** Tells this screen from others, which can have the same Form ID. */
const screen = crypto.randomUUID();

/** How often the last clip was pasted into each container. Every time it moves a little further. */
let pasted = { clip: '', repeats: new Map<string, number>() };

/** The pastes that wait for the clip. The selection can change before it comes. */
const asked: { key?: string; datasets: boolean }[] = [];

function send(clip: Clip, text: string) {
	post({ type: 'copy', text, clip: JSON.stringify(clip) });
}

/** Copy, cut, paste and duplicate. A copy goes through the host, so every screen can paste it. */
export function clipboardCommands({ xml, form, selection, active, selected, pages, apply, select }: DesignModel, remove: () => void) {
	const canCopy = Boolean(active && selection.every(item => supportedTypes.has(item.element.tagName) && item.element.parentElement === active.element.parentElement));

	/** A component inside a Panel is copied and pasted beside that Panel. */
	const outermost = (item: Component) => form ? panelRoot(form, item) : item;

	function copy() {
		if (!active || !canCopy) {
			return false;
		}
		try {
			const items = copyItems(xml, drawingOrder(selection));
			// JSON has no NaN, so a position that is unknown must not get into it.
			items.forEach(({ rect }) => requireRect(rect));
			send({
				kind: 'components', id: crypto.randomUUID(), screen, parent: parentKey(outermost(active).key),
				items: items.map(({ siblings: _, ...item }) => item), siblings: [...items[0].siblings],
			}, items.map(item => item.xml).join('\n'));
			return true;
		} catch (error) {
			notifyError(error, '복사할 수 없습니다.');
			return false;
		}
	}

	function copyDataset(dataset: Element) {
		const range = elementRange(xml, indices(dataset), 'Dataset');
		if (range) {
			const text = xml.slice(range.start, range.end);
			send({ kind: 'dataset', id: crypto.randomUUID(), screen, name: dataset.id, xml: text }, text);
		}
	}

	function cut() {
		// Components that cannot be deleted must not replace the clipboard. `remove` explains why.
		if (selection.length && !auxiliaryBlocked(form) && (deletionBlock(selection) || copy())) {
			remove();
		}
	}

	/** Asks the host for the clip. The answer comes to `receiveClip`. The Objects tree only takes `datasets`. */
	function paste(datasets = false) {
		asked.push({ key: active?.key, datasets });
		post({ type: 'paste' });
	}

	function receiveClip(text?: string) {
		const { key, datasets = false } = asked.shift() ?? {};
		if (!text) {
			notify('붙여 넣을 컴포넌트나 Dataset이 없습니다. 먼저 복사해 주세요.', true);
			return;
		}
		try {
			const clip = JSON.parse(text) as Clip;
			if (clip.kind === 'dataset') {
				pasteDataset(clip);
			} else if (datasets) {
				notify('복사한 것은 컴포넌트입니다. 캔버스나 Outline에서 붙여 넣어 주세요.', true);
			} else {
				pasteComponents(clip, key === undefined ? undefined : findItem(form?.items ?? [], key));
			}
		} catch (error) {
			notifyError(error, '붙여 넣을 수 없습니다.');
		}
	}

	function pasteDataset({ name, xml: copied }: Clip & { kind: 'dataset' }) {
		if (!form) {
			return;
		}
		const { id } = allocator(null, form.element)('Dataset', name);
		if (apply(insertInto(xml, form.element, 'Objects', [applyPlans(copied, planAttributes(copied, [], 'Dataset', { id }))]))) {
			notify('Dataset ' + id + '을(를) 붙여 넣었습니다.');
		}
	}

	function pasteComponents(clip: Clip & { kind: 'components' }, at?: Component) {
		if (!form || auxiliaryBlocked(form)) {
			return;
		}
		const intoSelection = !at || isContainer(at) || at.element.tagName === 'Tab';
		const target = intoSelection ? asContainer(form, at, selected, pages) : parentContainer(form, outermost(at));
		if (!target) {
			notify('외부 화면(url)이 연결되었거나 편집할 수 없는 영역에는 붙여 넣을 수 없습니다.', true);
			return;
		}
		if (pasted.clip !== clip.id) {
			pasted = { clip: clip.id, repeats: new Map() };
		}
		const repeat = pasted.repeats.get(target.key) ?? 0;
		const siblings = new Map(clip.siblings);
		const here = clip.screen === screen;
		if (pasteInto(target, clip.items.map(item => ({ ...item, siblings })), repeat, here && target.key === clip.parent, !here)) {
			pasted.repeats.set(target.key, repeat + 1);
		}
	}

	function pasteInto(target: ContainerTarget, items: CopiedItem[], repeat: number, sameParent: boolean, keepIds = false) {
		const entries = pasteItems(target.element, target.layout ?? baseLayout(target.element), items, repeat, sameParent, keepIds, form && stepFor(form, target.element));
		if (!apply(insertIntoContainer(xml, target, entries.map(entry => entry.xml)))) {
			return false;
		}
		select(entries.map(({ id }) => target.key + '/' + id));
		return true;
	}

	function duplicate() {
		const target = form && active && parentContainer(form, outermost(active));
		if (!canCopy || !target || auxiliaryBlocked(form)) {
			return;
		}
		try {
			pasteInto(target, copyItems(xml, drawingOrder(selection)), 0, true);
		} catch (error) {
			notifyError(error, '복제할 수 없습니다.');
		}
	}

	return { canCopy, copy, copyDataset, cut, paste, receiveClip, duplicate };
}

/** Hands over the clips that `paste` asked for, one by one. Each has to see the document with the one before in it. */
export function usePastedClip({ settled, receiveClip }: { settled: boolean; receiveClip: (clip?: string) => void }) {
	const [clips, setClips] = useState<(string | undefined)[]>([]);
	const next = useEffectEvent(() => {
		setClips(waiting => waiting.slice(1));
		receiveClip(clips[0]);
	});
	useEffect(() => {
		if (settled && clips.length) {
			next();
		}
	}, [settled, clips]);
	useEffect(() => {
		const listener = ({ data }: MessageEvent<ToWebview | undefined>) => {
			if (data?.type === 'clip') {
				setClips(waiting => [...waiting, data.clip]);
			}
		};
		window.addEventListener('message', listener);
		return () => window.removeEventListener('message', listener);
	}, []);
}
