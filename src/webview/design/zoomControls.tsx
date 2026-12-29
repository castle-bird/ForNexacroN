export function ZoomControls({ zoom, step, reset, fit }: { zoom: number; step: (closer: boolean) => void; reset: () => void; fit: () => void }) {
	return (
		<div className="design-zoom-controls" role="group" aria-label="배율">
			<button type="button" title="확대 (Ctrl+휠)" aria-label="확대" onClick={() => step(true)}><span className="codicon codicon-add" /></button>
			<button type="button" className="zoom-level" title="100%로" aria-label="100%로" onClick={reset}>{zoom}%</button>
			<button type="button" title="축소 (Ctrl+휠)" aria-label="축소" onClick={() => step(false)}><span className="codicon codicon-remove" /></button>
			<button type="button" title="너비에 맞추기" aria-label="너비에 맞추기" onClick={fit}><span className="codicon codicon-screen-full" /></button>
		</div>
	);
}
