import { clsx } from 'clsx';
import type { ContentsAction, ContentsActions } from './gridMenu';
import { ToolButton } from './toolButton';

const drawings = {
	merge: 'M1.5 3.5h13v9h-13zM3 8h3.5M5 6.5L6.5 8L5 9.5M13 8H9.5M11 6.5L9.5 8L11 9.5',
	unmerge: 'M1.5 3.5h13v9h-13zM8 3.5v9M6.5 8h-3M5 6.5L3.5 8L5 9.5M9.5 8h3M11 6.5L12.5 8L11 9.5',
};
const drawing = (name: keyof typeof drawings) => <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d={drawings[name]} /></svg>;
const gap = <span className="tools-gap" />;

/** Commands of the Grid Contents Editor. Rows and columns beside a certain cell are added in the menu of the canvas. */
export function GridContentsToolbar({ actions, history, fill, panel, setPanel, done }: {
	actions: ContentsActions;
	history: { undo: boolean; redo: boolean; step: (redo: boolean) => void };
	/** The list of Datasets, which opens at the button. */
	fill: { problem?: string; open: boolean; toggle: (button: Element) => void };
	panel: boolean;
	setPanel: (open: boolean) => void;
	/** Runs after a command, to give the focus back to the canvas. */
	done: () => void;
}) {
	const button = (label: string, { problem, run }: ContentsAction, icon: 'add' | 'trash' | keyof typeof drawings, name = label) => (
		<ToolButton key={name} icon={icon === 'add' || icon === 'trash' ? icon : drawing(icon)} label={label} aria-label={name} title={problem ? `${name} · ${problem}` : name}
			disabled={!!problem} onClick={() => {
				run();
				done();
			}} />
	);
	const stepButton = (label: string, redo: boolean) => (
		<button type="button" className={'icon gce-tool codicon codicon-' + (redo ? 'redo' : 'discard')} title={`${label} (Ctrl+${redo ? 'Y' : 'Z'})`} aria-label={label}
			disabled={!(redo ? history.redo : history.undo)} onClick={() => {
				history.step(redo);
				done();
			}} />
	);
	return (
		<div className="gce-tools" role="toolbar" aria-label="Grid 편집">
			{stepButton('실행 취소', false)}{stepButton('다시 실행', true)}{gap}
			{button('열 추가', actions.insertRight, 'add')}{button('열 삭제', actions.deleteColumn, 'trash')}{gap}
			{actions.bands.map(band => button(band.name, band, 'add', band.name + ' 행 추가'))}{button('행 삭제', actions.deleteRow, 'trash')}{gap}
			{button('병합', actions.merge, 'merge', '셀 병합')}{button('해제', actions.unmerge, 'unmerge', '병합 해제')}{gap}
			<ToolButton icon="database" label="Dataset 채우기" title={fill.problem ?? '고른 Dataset의 컬럼으로 Head와 Body를 다시 만듭니다.'} disabled={!!fill.problem}
				aria-haspopup="menu" aria-expanded={fill.open} onClick={event => fill.toggle(event.currentTarget)}>
				<span className="codicon codicon-chevron-down" aria-hidden="true" />
			</ToolButton>
			<button type="button" className={clsx('icon codicon codicon-layout-sidebar-right gce-panel-toggle', { active: panel })} title={panel ? '속성 접기' : '속성 펼치기'}
				aria-label="속성 패널" aria-expanded={panel} onClick={() => setPanel(!panel)} />
		</div>
	);
}
