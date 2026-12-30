import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { GapUnit } from '../../core/positionBase';
import { sourceEditor } from '../editor/handles';
import { isUndoRedo } from '../keys';
import type { PositionLinkControls } from './usePositionLink';

const valuePattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export function PositionLinkBar({ editor, root, zoom, close }: {
	editor: NonNullable<PositionLinkControls['editor']>;
	root: ShadowRoot;
	zoom: number;
	close: () => void;
}) {
	const { link, point, extent } = editor;
	const [draft, setDraft] = useState(String(link.value));
	const [unit, setUnit] = useState(link.unit);
	const bar = useRef<HTMLDivElement>(null);
	const input = useRef<HTMLInputElement>(null);
	const { x, y } = point;
	const number = Number(draft.trim());
	const valid = valuePattern.test(draft.trim()) && Number.isFinite(number);

	useLayoutEffect(() => {
		input.current?.focus({ preventScroll: true });
		input.current?.select();
	}, []);

	useLayoutEffect(() => {
		const elem = bar.current;
		const canvas = root.querySelector('#nexacontainer');
		const outer = root.host.getRootNode();
		const frame = (outer instanceof ShadowRoot ? outer.host : root.host).closest('.canvas-frame');
		if (!elem || !canvas || !frame) {
			return;
		}
		const align = () => {
			const area = frame.getBoundingClientRect();
			const base = canvas.getBoundingClientRect();
			const left = Math.max(0, area.left) + 4;
			const top = Math.max(0, area.top) + 4;
			const right = Math.min(innerWidth, area.right) - 4;
			const bottom = Math.min(innerHeight, area.bottom) - 4;
			elem.style.maxWidth = Math.max(0, right - left) + 'px';
			elem.style.left = Math.max(left, Math.min(right - elem.offsetWidth, base.left + x * zoom / 100 - elem.offsetWidth / 2)) + 'px';
			elem.style.top = Math.max(top, Math.min(bottom - elem.offsetHeight, base.top + y * zoom / 100 + 10)) + 'px';
		};
		align();
		const observer = new ResizeObserver(align);
		observer.observe(frame);
		window.addEventListener('resize', align);
		window.addEventListener('scroll', align, true);
		return () => {
			observer.disconnect();
			window.removeEventListener('resize', align);
			window.removeEventListener('scroll', align, true);
		};
	}, [root, x, y, zoom]);

	useEffect(() => {
		const outside = (event: PointerEvent) => {
			if (bar.current && !event.composedPath().includes(bar.current)) {
				close();
			}
		};
		window.addEventListener('pointerdown', outside, true);
		return () => window.removeEventListener('pointerdown', outside, true);
	}, [close]);

	function changeUnit(next: GapUnit) {
		if (extent && valid && next !== unit) {
			const converted = next === '%' ? number * 100 / extent : number * extent / 100;
			if (Number.isFinite(converted)) {
				setDraft(String(converted));
				setUnit(next);
			}
		}
	}

	function save(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (valid && editor.update(number, unit)) {
			close();
		}
	}

	function keyDown(event: KeyboardEvent) {
		if (isUndoRedo(event.nativeEvent) && draft === String(link.value) && unit === link.unit) {
			event.preventDefault();
			sourceEditor.current?.historyStep(event.shiftKey || event.key.toLowerCase() === 'y');
			close();
		}
	}

	return createPortal(
		<div ref={bar} role="dialog" className="position-link-bar" aria-label="상대좌표 간격 편집" onKeyDown={keyDown}>
			<form onSubmit={save} className="position-link-form">
				<span className="position-link-pair">
					<span className="position-link-node"><strong>{link.sourceId}</strong><em>.{link.edge}</em></span>
					<i aria-hidden="true" className="codicon codicon-arrow-right position-link-arrow" />
					<span className="position-link-node"><strong>{link.targetId}</strong><em>.{link.targetEdge}</em></span>
				</span>
				<span className="position-link-sep" aria-hidden="true" />
				<input ref={input} className="position-link-input" inputMode="decimal" aria-label="간격" value={draft}
					onChange={event => setDraft(event.target.value)} />
				<select className="position-link-unit" aria-label="간격 단위" value={unit} disabled={!extent || !valid}
					onChange={event => changeUnit(event.target.value as GapUnit)}>
					<option value="px">px</option>
					<option value="%">%</option>
				</select>
				<button className="btn-tool position-link-apply" type="submit" aria-label="적용" title="적용" disabled={!valid}>
					<i aria-hidden="true" className="codicon codicon-check" />
				</button>
				<span className="position-link-sep" aria-hidden="true" />
				<button className="btn-tool position-link-unlink" type="button" title="상대좌표 연결 해제" onClick={() => editor.unlink() && close()}>
					<i aria-hidden="true" className="codicon codicon-debug-disconnect" />연결 해제
				</button>
				<button className="btn-tool position-link-close" type="button" aria-label="닫기" title="닫기" onClick={close}>
					<i aria-hidden="true" className="codicon codicon-close" />
				</button>
			</form>
		</div>, document.body,
	);
}
