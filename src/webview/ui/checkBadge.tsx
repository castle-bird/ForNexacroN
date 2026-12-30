import { useMemo } from 'react';
import { checkScreen, type ScreenIssue } from '../../core/check';
import { useDesign } from '../design/designContext';
import { useEditorStore } from '../store';

export function useScreenIssues() {
	const { xml } = useDesign();
	const globalDatasets = useEditorStore(state => state.project?.globalDatasets);
	const includes = useEditorStore(state => state.includes);
	return useMemo(() => {
		const issues = checkScreen(xml, { globalDatasets, includes });
		const byKey = new Map<string, ScreenIssue[]>();
		let errors = 0;
		for (const issue of issues) {
			if (issue.severity === 'error') {
				errors++;
			}
			if (issue.elementKey) {
				const group = byKey.get(issue.elementKey);
				if (group) {
					group.push(issue);
				} else {
					byKey.set(issue.elementKey, [issue]);
				}
			}
		}
		return { issues, errors, warnings: issues.length - errors, byKey };
	}, [xml, globalDatasets, includes]);
}

export function CheckBadge({ issues, open, onClick }: {
	issues: Pick<ReturnType<typeof useScreenIssues>, 'errors' | 'warnings'>; open: boolean; onClick: () => void;
}) {
	const { errors, warnings } = issues;
	const count = errors + warnings;
	const icon = errors ? 'error' : warnings ? 'warning' : 'pass';
	const title = count ? `화면 점검: 오류 ${errors}건, 경고 ${warnings}건` : '화면 점검: 문제 없음';
	return (
		<button type="button" className="check-badge" data-severity={icon} data-testid="check-badge"
			aria-label="화면 점검" aria-haspopup="dialog" aria-expanded={open} title={title} onClick={onClick}>
			<i className={`codicon codicon-${icon}`} aria-hidden="true" />
			{count > 0 && <span>{count}</span>}
		</button>
	);
}
