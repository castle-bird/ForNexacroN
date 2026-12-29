interface LinkBarProps {
	path: string;
	dirty: boolean;
	onRun: (type: 'saveLink' | 'openLink' | 'unlink') => void;
}

/** Path and actions of the file that is linked to a tab. */
export function LinkBar({ path, dirty, onRun }: LinkBarProps) {
	return (
		<div className="link-bar">
			<span className="codicon codicon-file-code" aria-hidden="true" />
			<span className="link-path" title={path}>{path}</span>
			{dirty && <span className="link-dirty">저장 안 됨</span>}
			<button type="button" className="icon codicon codicon-save" disabled={!dirty} title="저장 (Ctrl+S)" aria-label="저장" onClick={() => onRun('saveLink')} />
			<button type="button" className="icon codicon codicon-go-to-file" title="VS Code에서 열기" aria-label="VS Code에서 열기" onClick={() => onRun('openLink')} />
			<button type="button" className="icon codicon codicon-debug-disconnect" title="연결 해제" aria-label="연결 해제" onClick={() => onRun('unlink')} />
		</div>
	);
}
