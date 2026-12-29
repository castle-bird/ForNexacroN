import type { AlignKind } from '../../core/arrange';
import { movable } from '../design/components';
import { useDesign } from '../design/designContext';

// Codicons has no alignment icons. Each path is a guide line with two boxes on a 16px grid.
export const alignments: Record<AlignKind, { label: string; path: string }> = {
	left: { label: '왼쪽 맞춤', path: 'M2 2v12M4.5 4h8v3h-8zM4.5 9.5h5v3h-5z' },
	center: { label: '가로 가운데 맞춤', path: 'M8 2v2M8 7v2.5M8 12.5V14M4 4h8v3H4zM5.5 9.5h5v3h-5z' },
	right: { label: '오른쪽 맞춤', path: 'M14 2v12M3.5 4h8v3h-8zM6.5 9.5h5v3h-5z' },
	top: { label: '위쪽 맞춤', path: 'M2 2h12M4 4.5h3v8H4zM9.5 4.5h3v5h-3z' },
	middle: { label: '세로 가운데 맞춤', path: 'M2 8h2M7 8h2.5M12.5 8H14M4 4h3v8H4zM9.5 5.5h3v5h-3z' },
	bottom: { label: '아래쪽 맞춤', path: 'M2 14h12M4 3.5h3v8H4zM9.5 6.5h3v5h-3z' },
	width: { label: '같은 너비로', path: 'M3 3.5h10v3H3zM3 9.5h10v3H3z' },
	height: { label: '같은 높이로', path: 'M3.5 3h3v10h-3zM9.5 3h3v10h-3z' },
	columns: { label: '가로 간격 같게', path: 'M2 2v12M14 2v12M6.5 4.5h3v7h-3z' },
	rows: { label: '세로 간격 같게', path: 'M2 2h12M2 14h12M4.5 6.5h7v3h-7z' },
};

const groups: AlignKind[][] = [['left', 'center', 'right'], ['top', 'middle', 'bottom'], ['width', 'height'], ['columns', 'rows']];

/** Lines the selection up with the component that was selected first. */
export function AlignButtons() {
	const { selection, align } = useDesign();
	const ready = selection.every(movable);
	return (
		<div className="align-buttons" role="toolbar" aria-label="정렬">
			{groups.map((kinds, index) => (
				<span key={index}>
					{kinds.map(kind => (
						<button key={kind} type="button" className="icon" title={alignments[kind].label} aria-label={alignments[kind].label}
							disabled={!ready || selection.length < (index === 3 ? 3 : 2)} onClick={() => align(kind)}>
							<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" aria-hidden="true"><path d={alignments[kind].path} /></svg>
						</button>
					))}
				</span>
			))}
		</div>
	);
}
