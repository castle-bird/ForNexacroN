import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { GapUnit } from '../../core/positionBase';
import { sourceEditor } from '../editor/handles';
import { isUndoRedo } from '../keys';
import type { PositionLinkControls } from './usePositionLink';

const style: CSSProperties = {
	position: 'fixed', inset: 'auto', margin: 0, zIndex: 1000,
	boxSizing: 'border-box', width: 'max-content', padding: '4px 6px',
	border: '1px solid var(--vscode-widget-border, var(--vscode-panel-border, #b6bcc4))',
	borderRadius: 6, color: 'var(--vscode-editorWidget-foreground, var(--vscode-foreground, CanvasText))',
	background: 'var(--vscode-editorWidget-background, var(--vscode-editor-background, Canvas))',
	boxShadow: '0 2px 8px var(--vscode-widget-shadow, #0003)',
};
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
		<div ref={bar} role="dialog" className="position-link-bar" aria-label="상대좌표 간격 편집" style={style} onKeyDown={keyDown}>
			<form onSubmit={save} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
				<span>{link.sourceId}.{link.edge} → {link.targetId}.{link.targetEdge} :</span>
				<input ref={input} inputMode="decimal" aria-label="간격" style={{ width: '7ch' }} value={draft}
					onChange={event => setDraft(event.target.value)} />
				<select aria-label="간격 단위" value={unit} disabled={!extent || !valid}
					onChange={event => changeUnit(event.target.value as GapUnit)}>
					<option value="px">px</option>
					<option value="%">%</option>
				</select>
				<button className="btn-tool" type="submit" aria-label="적용" title="적용" disabled={!valid}><i aria-hidden="true" className="codicon codicon-check" /></button>
				<button className="btn-tool" type="button" onClick={() => editor.unlink() && close()}>연결 해제</button>
				<button className="btn-tool" type="button" aria-label="닫기" onClick={close}>×</button>
			</form>
		</div>, document.body,
	);
}
