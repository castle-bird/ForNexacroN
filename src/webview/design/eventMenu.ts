import { isEventName } from '../../core/eventHandler';
import { available, type MetaObject } from '../../core/metainfoTypes';

export interface EventMenuItem {
	name: string;
	/** Name of the connected function. */
	handler?: string;
	description?: string;
}

const fallbacks: Record<string, string | undefined> = { Button: 'onclick', Form: 'onload' };

/** The event that a double click opens in Studio. */
export function defaultEvent(element: Element, object?: MetaObject): string | undefined {
	const name = object?.dblclickEvent || fallbacks[element.tagName];
	const event = object?.events.find(item => item.name === name);
	return event && !available(event) && !element.getAttribute(event.name) ? undefined : name;
}

/** Events of a component or of the Form: the default event, then the connected ones, then the rest by name. */
export function eventMenuItems(element: Element, object?: MetaObject): EventMenuItem[] {
	const first = defaultEvent(element, object);
	const descriptions = new Map(object?.events.filter(event => available(event) || element.getAttribute(event.name)).map(event => [event.name, event.description]));
	const names = new Set([...descriptions.keys(), ...element.getAttributeNames().filter(isEventName)]);
	if (first || (!names.size && !object?.events.length)) {
		names.add(first ?? 'onclick');
	}
	const items = [...names].map(name => ({
		name, handler: element.getAttribute(name) || undefined, description: descriptions.get(name) || undefined,
	}));
	const rank = (item: EventMenuItem) => item.name === first ? 0 : item.handler ? 1 : 2;
	return items.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
