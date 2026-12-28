import { useMemo, useState } from 'react';
import type { SdkMetaIndex } from '../../core/metainfoTypes';
import type { IncludedScriptInfo } from '../../core/protocol';

interface JsApiPaneProps {
	meta?: SdkMetaIndex;
	includes: readonly IncludedScriptInfo[];
	onInsert: (snippet: string) => void;
	onOpenInclude: (specifier: string, line?: number) => void;
}

export function JsApiPane({ meta, includes, onInsert, onOpenInclude }: JsApiPaneProps) {
	const [query, setQuery] = useState('');
	const lower = query.trim().toLowerCase();

	const apiItems = useMemo(() => {
		if (!meta) {
			return [];
		}
		const list: Array<{ scope: string; name: string; syntax: string; description: string }> = [];
		const nexacroApi = meta.objects['nexacro.NexacroAPI'];
		if (nexacroApi) {
			for (const m of nexacroApi.methods) {
				list.push({ scope: 'nexacro', name: m.name, syntax: m.syntax, description: m.description });
			}
		}
		const formObj = meta.objects['nexacro.Form'];
		if (formObj) {
			for (const m of formObj.methods) {
				list.push({ scope: 'this', name: m.name, syntax: m.syntax, description: m.description });
			}
		}
		return list;
	}, [meta]);

	const filteredApi = useMemo(() => {
		if (!lower) {
			return apiItems.slice(0, 80);
		}
		return apiItems
			.filter(item =>
				item.name.toLowerCase().includes(lower)
				|| item.description.toLowerCase().includes(lower)
				|| `${item.scope}.${item.name}`.toLowerCase().includes(lower),
			)
			.slice(0, 80);
	}, [apiItems, lower]);

	const filteredIncludes = useMemo(() => {
		return includes.map(file => ({
			...file,
			symbols: lower
				? file.symbols.filter(
					s => s.name.toLowerCase().includes(lower) || s.doc.toLowerCase().includes(lower),
				)
				: file.symbols,
		}));
	}, [includes, lower]);

	return (
		<aside className="fnx-api-pane" data-testid="js-api-pane">
			<div className="fnx-api-header">
				<span>JS API</span>
				<input
					type="search"
					className="fnx-api-search"
					placeholder="함수·설명 검색..."
					value={query}
					onChange={e => setQuery(e.target.value)}
				/>
			</div>
			<div className="fnx-api-list">
				{filteredIncludes.length > 0 && (
					<section className="fnx-api-group">
						<div className="fnx-api-group-title">포함된 스크립트 (.xjs)</div>
						{filteredIncludes.map(file => (
							<div key={file.specifier} className="fnx-api-subgroup">
								<div className="fnx-api-file">
									<button
										type="button"
										className="fnx-link-btn"
										onClick={() => onOpenInclude(file.specifier)}
										title={file.resolvedPath ?? '파일을 찾을 수 없습니다'}
									>
										{file.specifier}
									</button>
									{!file.resolvedPath && <span className="fnx-warn-tag">미발견</span>}
								</div>
								{file.symbols.map(sym => (
									<div key={`${file.specifier}:${sym.name}`} className="fnx-api-row">
										<button
											type="button"
											className="fnx-api-item"
											onClick={() => onInsert(`this.${sym.name}(${sym.params.join(', ')})`)}
											title={sym.doc || sym.name}
										>
											<span className="fnx-api-name">{sym.name}({sym.params.join(', ')})</span>
											{sym.doc && <span className="fnx-api-desc">{sym.doc}</span>}
										</button>
										<button
											type="button"
											className="fnx-mini-btn"
											onClick={() => onOpenInclude(file.specifier, sym.line)}
											title="정의 파일 열기"
										>
											이동
										</button>
									</div>
								))}
							</div>
						))}
					</section>
				)}

				<section className="fnx-api-group">
					<div className="fnx-api-group-title">
						Nexacro API ({filteredApi.length}/{apiItems.length})
					</div>
					{apiItems.length === 0 ? (
						<div className="fnx-api-empty">SDK 메타정보(.info)가 로드되면 API 목록이 표시됩니다.</div>
					) : (
						filteredApi.map(item => (
							<button
								key={`${item.scope}.${item.name}`}
								type="button"
								className="fnx-api-item"
								onClick={() => onInsert(`${item.scope}.${item.name}()`)}
								title={item.syntax || item.name}
							>
								<span className="fnx-api-name">{item.scope}.{item.name}()</span>
								{item.description && <span className="fnx-api-desc">{item.description}</span>}
							</button>
						))
					)}
				</section>
			</div>
		</aside>
	);
}
