import { useEditorStore } from '../store';
import { LinkNotice } from '../ui/linkedFile';

/** Problems that stay until they are solved. Short messages use the toast. */
export function Notices() {
	const doc = useEditorStore(state => state.doc);
	const locked = useEditorStore(state => state.locked);
	const script = useEditorStore(state => state.activeTab === 'script');
	const errorBanner = useEditorStore(state => state.errorBanner);
	const setErrorBanner = useEditorStore(state => state.setErrorBanner);
	return (
		<>
			{locked && (
				<div className="fnx-banner fnx-banner-warn" data-testid="lock-banner">
					다른 프로그램이 파일을 잠가 저장할 수 없습니다. Nexacro Studio 등에서 이 화면을 닫고 다시 저장해 주세요. QuickView는 저장 전에도 사용할 수 있습니다.
				</div>
			)}
			{doc?.encodingWarning && <div className="fnx-banner fnx-banner-warn" data-testid="encoding-banner">{doc.encodingWarning}</div>}
			{script && doc?.scriptReadonlyReason && (
				<div className="fnx-banner fnx-banner-warn" data-testid="readonly-banner">{doc.scriptReadonlyReason}</div>
			)}
			{errorBanner && (
				<div className="fnx-banner fnx-banner-err" data-testid="error-banner">
					<span>{errorBanner}</span>
					<button type="button" className="icon codicon codicon-close" aria-label="닫기" title="닫기" onClick={() => setErrorBanner(undefined)} />
				</div>
			)}
			<LinkNotice />
		</>
	);
}
