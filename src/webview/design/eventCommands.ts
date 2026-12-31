import { planEventHandler } from '../../core/eventHandler';
import { openFile, showScript } from '../navigation';
import { notifyError, useEditorStore } from '../store';
import { indices, supportedTypes, type Component } from './components';
import { defaultEvent } from './eventMenu';
import { handlerPrefix } from './renameComponent';
import type { DesignModel } from './useDesignModel';

export function eventCommands({ xml, apply, objectFor, setContentsEditor }: DesignModel) {
	/** Opens the event function, or creates and connects it first. The Form uses its ID as the path. */
	function openEvent({ element, path }: Pick<Component, 'element' | 'path'>, name: string) {
		const bound = element.getAttribute(name)?.trim();
		const handler = bound || handlerPrefix(path) + name;
		const event = objectFor(element)?.events.find(entry => entry.name === name);
		try {
			const result = planEventHandler(xml, {
				indices: indices(element), tag: element.tagName, name, handler, bound: Boolean(bound),
				eventType: event?.eventInfoType || (name === 'onclick' ? 'nexacro.ClickEventInfo' : undefined),
			});
			if (bound && result.edits.length) {
				for (const file of useEditorStore.getState().includes) {
					const symbol = file.symbols.find(entry => entry.name === handler);
					if (symbol) {
						openFile(file.specifier, symbol.line);
						return;
					}
				}
			}
			if (!result.edits.length || apply(result.edits)) {
				showScript({ script: result.script, cursor: result.cursor });
			}
		} catch (error) {
			notifyError(error, '이벤트 함수를 열 수 없습니다.');
		}
	}

	/** Double click opens what Studio would: the contents of a Grid, or else the default event. Without one, the Event tab lists them all. */
	function openDefaultEvent(item: Component) {
		if (item.element.tagName === 'Grid') {
			setContentsEditor(item.key);
			return;
		}
		if (!supportedTypes.has(item.element.tagName)) {
			return;
		}
		const name = defaultEvent(item.element, objectFor(item.element));
		if (name) {
			openEvent(item, name);
		} else {
			useEditorStore.setState({ inspectorTab: 'Event' });
		}
	}

	return { openEvent, openDefaultEvent };
}
