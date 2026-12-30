// Adapted from ForWebsquare5 2d25d28 (src/webview/ui/gridBindDialog.tsx).
import { useState } from 'react';
import type { DatasetSummary } from '../../core/protocol';
import type { Component } from '../design/components';
import { useDesign } from '../design/designContext';
import { boundBands, gridBindModes, hasGridContent, type GridBindMode } from '../design/gridBinding';
import { PopupActions, PopupTitle, usePopupWindow } from './popupWindow';

/** Asks how to connect a Dataset after it was dropped on a Grid. */
export function GridBindDialog() {
	const { gridDrop } = useDesign();
	return gridDrop && <BindOptions key={gridDrop.grid.key + ' ' + gridDrop.dataset.id} {...gridDrop} />;
}

function BindOptions({ grid, dataset }: { grid: Component; dataset: DatasetSummary }) {
	const { bindGrid, closeGridBind, gridFormats } = useDesign();
	const count = dataset.columns.length;
	const content = hasGridContent(grid.element, gridFormats[grid.key]);
	const [mode, setMode] = useState<GridBindMode>(content || !count ? 'bind' : 'new');
	const [summary, setSummary] = useState(false);
	const { titleProps, resizeHandles, popupProps } = usePopupWindow({ onClose: closeGridBind, autoHeight: true });
	const chosen = boundBands(mode, summary);
	const part = (name: 'head' | 'body') => (
		<label className="fixed"><input type="checkbox" checked={chosen.includes(name)} readOnly tabIndex={-1} aria-disabled />{name}</label>
	);
	return (
		<dialog {...popupProps} className="popup grid-bind" aria-label="Grid 바인딩">
			<form onSubmit={event => {
				event.preventDefault();
				bindGrid(mode, summary);
			}}>
				<PopupTitle titleProps={titleProps} badge="Grid" onClose={closeGridBind}><span>{grid.element.id} ← {dataset.id}</span></PopupTitle>
				<div className="form-sections">
					<section className="grid-bind-options">
						<label><span>옵션</span>
							<select value={mode} autoFocus disabled={!count} onChange={event => setMode(event.target.value as GridBindMode)}>
								{Object.entries(gridBindModes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
							</select>
						</label>
						<div><span>컬럼 수</span><b>{count}</b></div>
					</section>
					<section>
						<h3>만들 부분</h3>
						<div className="grid-bind-parts">
							{part('head')}
							{part('body')}
							<label><input type="checkbox" checked={summary} disabled={!count} onChange={event => setSummary(event.target.checked)} />summary</label>
						</div>
						{!count && <p className="grid-bind-note">Dataset에 컬럼이 없어 연결만 할 수 있습니다.</p>}
						{content && chosen.length > 0 && <p className="grid-bind-note">선택한 부분의 셀을 새로 만듭니다. 병합과 여러 줄은 사라지고, 같은 컬럼을 표시하던 body 셀의 속성은 유지됩니다.</p>}
					</section>
				</div>
				<PopupActions onClose={closeGridBind} />
			</form>
			{resizeHandles}
		</dialog>
	);
}
