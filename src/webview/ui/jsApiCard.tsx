// From ForWebsquare5 2d25d28 (src/webview/ui/jsApiPane.tsx).
import type { JsApiItem } from '../../core/jsApi';
import { Highlight } from './highlight';

export interface JsApiActions {
	canInsert: boolean;
	onCopy: () => void;
	onInsert: () => void;
	onOpen: () => void;
}

/** Help of one function below its row. */
export function JsApiCard({ item, terms, canInsert, onCopy, onInsert, onOpen }: JsApiActions & { item: JsApiItem; terms: readonly string[] }) {
	const { scope, name, params, syntax, description, args, returnType, location } = item;
	return (
		<div className="jsapi-card">
			<div className="ws-doc-sig">{syntax || <>{scope}{name}<span className="jsapi-params">({params})</span></>}</div>
			{description ? <div className="ws-doc-desc"><Highlight text={description} terms={terms} /></div>
				: <div className="ws-doc-desc jsapi-no-doc">설명이 없습니다.</div>}
			{args.length > 0 && <div className="ws-doc-section">Parameters</div>}
			{args.map(arg => (
				<div key={arg.name} className="ws-doc-param-item">
					<span className="ws-doc-badge"><Highlight text={arg.name} terms={terms} /></span>
					{arg.type && <span className="ws-doc-type"> {arg.type}</span>}
					{arg.description && <div className="ws-doc-param-desc"><Highlight text={arg.description} terms={terms} /></div>}
				</div>
			))}
			{returnType && <div className="ws-doc-section">Returns</div>}
			{returnType && <div className="ws-doc-param-item"><span className="ws-doc-type">{returnType}</span></div>}
			<div className="jsapi-card-foot">
				{location ? (
					<button type="button" className="jsapi-file-link" title={`${location.specifier}:${location.line}\nVS Code에서 정의 열기`} onClick={onOpen}>
						<span className="codicon codicon-go-to-file" aria-hidden="true" />
						<span className="jsapi-file-name">{location.specifier}:{location.line}</span>
					</button>
				) : <span className="jsapi-source-label">Nexacro N SDK</span>}
				<button type="button" className="btn btn-secondary jsapi-card-btn" title={item.call} onClick={onCopy}>
					<span className="codicon codicon-copy" aria-hidden="true" />복사
				</button>
				<button type="button" className="btn btn-primary jsapi-card-btn" disabled={!canInsert} onClick={onInsert}
					title={canInsert ? 'Script 커서 위치에 삽입' : 'Script를 편집할 수 없습니다'}>
					<span className="codicon codicon-insert" aria-hidden="true" />삽입
				</button>
			</div>
		</div>
	);
}
