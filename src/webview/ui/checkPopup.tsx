import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { IssueSeverity, ScreenIssue } from '../../core/check';
import { useDesign } from '../design/designContext';
import { findItem } from '../design/formModel';
import { showSource } from '../navigation';
import { useEditorStore } from '../store';
import type { useScreenIssues } from './checkBadge';
import { EmptyState } from './emptyState';
import { PopupTitle, usePopupWindow } from './popupWindow';

type Filter = IssueSeverity | 'all';

export function CheckPopup({ issues, onClose, onReveal }: {
	issues: Pick<ReturnType<typeof useScreenIssues>, 'issues' | 'errors' | 'warnings'>;
	onClose: () => void;
	onReveal: (key: string) => void;
}) {
	const { xml, form, reveal } = useDesign();
	const { popupProps, titleProps, resizeHandles } = usePopupWindow({ onClose });
	const [filter, setFilter] = useState<Filter>('all');
	const { issues: all, errors, warnings } = issues;
	const filters: [Filter, string, number][] = [['all', '전체', all.length], ['error', '오류', errors], ['warning', '경고', warnings]];
	const shown = filter === 'all' ? all : all.filter(issue => issue.severity === filter);

	function jumpToSource(offset: number) {
		onClose();
		showSource(xml, offset);
	}

	function jumpToIssue(issue: ScreenIssue) {
		const item = issue.elementKey && form ? findItem(form.items, issue.elementKey) : undefined;
		if (item) {
			useEditorStore.getState().setActiveTab('design');
			reveal(item);
			onReveal(item.key);
			onClose();
		} else if (issue.offset !== undefined) {
			jumpToSource(issue.offset);
		}
	}

	return createPortal(
		<dialog className="popup check-popup" aria-label="화면 점검" {...popupProps}>
			<PopupTitle titleProps={titleProps} badge="점검" onClose={onClose}>
				<span>화면 점검</span>
				<span className="popup-meta">오류 {errors}건, 경고 {warnings}건</span>
			</PopupTitle>
			<div className="check-filters" role="group" aria-label="심각도 필터">
				{filters.map(([id, label, count]) => (
					<button key={id} type="button" data-check-filter={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>
						{label} ({count})
					</button>
				))}
			</div>
			<div className="check-list">
				{shown.length === 0 ? <EmptyState icon="pass">발견된 문제가 없습니다.</EmptyState> : (
					<ul>
						{shown.map(issue => {
							const { id, code, severity, message, runtimePath, offset } = issue;
							return (
								<li key={id} className="check-issue" data-issue-code={code}>
									<button type="button" className="check-issue-main" onClick={() => jumpToIssue(issue)}>
										<i className={`codicon codicon-${severity} badge-${severity}`} role="img"
											aria-label={severity === 'error' ? '오류' : '경고'} />
										<span className="check-issue-content">
											<span>{message}</span>
											<span className="check-issue-meta">
												{runtimePath && <span>{runtimePath}</span>}
												<code>{code}</code>
											</span>
										</span>
									</button>
									{offset !== undefined && (
										<button type="button" className="icon codicon codicon-code" title="Source로 이동"
											aria-label="Source로 이동" onClick={() => jumpToSource(offset)} />
									)}
								</li>
							);
						})}
					</ul>
				)}
			</div>
			{resizeHandles}
		</dialog>,
		document.body,
	);
}
