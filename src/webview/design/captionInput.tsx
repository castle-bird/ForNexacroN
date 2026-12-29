import { useRef } from 'react';
import type { Component } from './components';
import { boundsOf, type FormModel } from './formModel';

/** Types the caption of a component in place. Enter and leaving save it, Esc keeps the old one. */
export function CaptionInput({ form, item, done }: { form: FormModel; item: Component; done: (value?: string) => void }) {
	const value = item.attrs.text ?? '';
	const closed = useRef(false);
	const box = boundsOf(form.items, item.key);
	if (!box) {
		return null;
	}
	const close = (next?: string) => {
		// Removing the input fires blur once more.
		if (!closed.current) {
			closed.current = true;
			done(next === value ? undefined : next);
		}
	};
	return (
		<input autoFocus aria-label="글자" defaultValue={value} spellCheck={false}
			style={{ left: box.left, top: box.top, width: Math.max(80, box.right - box.left), height: Math.min(40, box.bottom - box.top) }}
			onFocus={event => event.currentTarget.select()}
			onPointerDown={event => event.stopPropagation()}
			onDoubleClick={event => event.stopPropagation()}
			onContextMenu={event => event.stopPropagation()}
			onBlur={event => close(event.currentTarget.value)}
			onKeyDown={event => {
				event.stopPropagation();
				if (event.key === 'Escape') {
					close();
				} else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
					close(event.currentTarget.value);
				}
			}} />
	);
}
