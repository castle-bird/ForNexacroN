import { useEffect, useEffectEvent } from 'react';
import { clsx } from 'clsx';
import { useFloating } from './floating';

export interface Help {
	title: string;
	text: string;
	anchor: HTMLElement;
}

const fadeTime = 300;

/** SDK description beside the key that was pressed. It fades away once the pointer leaves the table. */
export function HelpPopup({ help, fading, close }: { help: Help; fading: boolean; close: () => void }) {
	const { ref, style } = useFloating<HTMLDivElement>(help.anchor, 'left-start', 6);
	const hide = useEffectEvent(close);
	useEffect(() => {
		if (!fading) {
			return;
		}
		const timer = window.setTimeout(() => hide(), fadeTime);
		return () => window.clearTimeout(timer);
	}, [fading]);
	useEffect(() => {
		const pressed = (event: MouseEvent) => {
			const target = event.target as Element;
			if (!ref.current?.contains(target) && !target.closest('.kv .has-help')) {
				hide();
			}
		};
		const escape = (event: KeyboardEvent) => event.key === 'Escape' && hide();
		document.addEventListener('mousedown', pressed);
		document.addEventListener('keydown', escape);
		return () => {
			document.removeEventListener('mousedown', pressed);
			document.removeEventListener('keydown', escape);
		};
	}, [ref]);
	return (
		<div ref={ref} className={clsx('help', { fading })} role="tooltip" style={style}>
			<strong>{help.title}</strong>
			{help.text}
		</div>
	);
}
