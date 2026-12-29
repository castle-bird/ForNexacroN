import { planEventHandler } from '../../core/eventHandler';
import { openFile, showScript } from '../navigation';
import { notify, useEditorStore } from '../store';
import { defaults, indices, type Component } from './components';
import { defaultEvent } from './eventMenu';
import { handlerPrefix } from './renameComponent';
import type { DesignModel } from './useDesignModel';

export function eventCommands({ xml, apply, objectFor }: DesignModel) {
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
			notify(error instanceof Error ? error.message : '이벤트 함수를 열 수 없습니다.', true);
		}
	}

	/** Double click opens the event Studio would. Without one, the Event tab lists them all. */
	function openDefaultEvent(item: Component) {
		if (!defaults.has(item.element.tagName)) {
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
