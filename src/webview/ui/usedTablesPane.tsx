// From ForWebsquare5 2d25d28 (src/webview/ui/usedTablesPane.tsx).
// ERD 탭: 화면이 쓰는 DB 테이블·메모·그룹·데이터 흐름을 그림 안에서 바로 적고 잇는다.
// 저장은 확장이 이 PC의 고른 폴더에 화면별 JSON으로(고칠 때마다 잠깐 모았다가). 화면 .xfdl은 건드리지 않는다
import { useRef, useState } from 'react';
import { applyDataFlow, nexacroDataFlow } from '../../core/dataFlow';
import { isMapperXml } from '../../core/mapperFormat';
import type { UsedTables } from '../../core/tables';
import { post } from '../host';
import { isUndoRedo } from '../keys';
import { useLinkStore } from '../linkStore';
import { currentText, notify, notifyError, useEditorStore } from '../store';
import { EmptyState } from './emptyState';
import { useUsedTables } from './usedTablesData';
import { UsedTablesDiagram, type DiagramHandle } from './usedTablesDiagram';
import type { FocusRequest } from './usedTablesState';

const chooseFolder = (pick: boolean) => post({ type: 'chooseTablesFolder', pick });

/** 연결한 MyBatis 매퍼의 SQL에서 테이블을 읽는다. SQL 파서는 이때 불러온다 */
async function readMappers(xmls: string[]) {
	const { applyMapperTables, extractMapperTables } = await import('../../core/sqlTables');
	const extracted = await extractMapperTables(xmls, useLinkStore.getState().options.sqlDialect);
	return { extracted, apply: (data: UsedTables) => applyMapperTables(data, extracted) };
}

function summary({ added, updated, linksAdded }: { added: number; updated: number; linksAdded: number }, { failed, tables }: { failed: number; tables: unknown[] }) {
	const parts = [
		added && `테이블 ${added}개를 추가`,
		updated && `테이블 ${updated}개를 갱신`,
		linksAdded && `관계 ${linksAdded}개를 연결`,
	].filter(Boolean);
	if (!parts.length) {
		return failed && !tables.length ? `매퍼 SQL을 해석하지 못했습니다. (실패 ${failed}건)` : '새로 추가하거나 갱신할 테이블이 없습니다.';
	}
	return `매퍼에서 ${parts.join(', ')}했습니다.${failed ? ` (해석하지 못한 구문 ${failed}건 제외)` : ''}`;
}

function FolderSetup() {
	return <div className="used-tables-setup">
		<h3>사용 테이블 저장 위치</h3>
		<p>화면(.xfdl)에는 넣지 않고, 이 PC의 폴더에 화면마다 JSON 파일로 저장합니다. 한 번 고르면 이 작업 공간에서 기억합니다.</p>
		<div className="setup-actions">
			<button type="button" className="btn btn-primary" onClick={() => chooseFolder(false)}>기본 위치 사용</button>
			<button type="button" className="btn btn-secondary" onClick={() => chooseFolder(true)}>폴더 선택</button>
		</div>
	</div>;
}

export function UsedTablesPane() {
	const { status, data, folderRef, change, undo, redo, canUndo, canRedo } = useUsedTables();
	const [focus, setFocus] = useState<FocusRequest>();
	const [extracting, setExtracting] = useState(false);
	const diagram = useRef<DiagramHandle>(null);

	const showOnly = (ids: string[]) => setFocus(last => ({ ids, key: (last?.key ?? 0) + 1 }));

	function addDataFlow(current: UsedTables) {
		const state = useEditorStore.getState();
		try {
			const flows = nexacroDataFlow(currentText(state) ?? '', state.doc?.scriptText ?? '', useLinkStore.getState().transactionWrappers,
				state.project?.globalDatasets.map(dataset => dataset.id) ?? []);
			if (!flows.length) {
				notify('이 화면에는 transaction 또는 DataObject 호출이 없습니다.');
				return;
			}
			const { data: next, ids } = applyDataFlow(current, flows);
			// 그대로면 되돌리기 기록을 늘리지 않는다
			if (JSON.stringify(next) !== JSON.stringify(current)) { change(next); }
			showOnly(ids);
		} catch (error) {
			notifyError(error, '데이터 흐름을 그리지 못했습니다.');
		}
	}

	async function extractFromMapper() {
		const xmls = Object.values(useLinkStore.getState().links).flatMap(link => link?.text && isMapperXml(link.text) ? [link.text] : []);
		if (!xmls.length) {
			notify('연결된 MyBatis 매퍼 XML 파일이 없습니다. Mybatis 탭에서 매퍼 XML을 먼저 연결해 주세요.');
			return;
		}
		const folder = folderRef.current;
		setExtracting(true);
		try {
			const { extracted, apply } = await readMappers(xmls);
			// 읽는 동안 저장 폴더가 바뀌었으면 다른 그림이다
			if (folderRef.current !== folder) { return; }
			let result: ReturnType<typeof apply> | undefined;
			change(latest => {
				result = apply(latest);
				return result.data;
			});
			if (result) {
				if (result.ids.length) { showOnly(result.ids); }
				notify(summary(result, extracted));
			}
		} catch (error) {
			notifyError(error, '매퍼에서 테이블을 추출하지 못했습니다.');
		} finally {
			setExtracting(false);
		}
	}

	if (status && !status.folder) { return <FolderSetup />; }
	if (!status || !data) { return <EmptyState kind="loading">ERD를 불러오고 있습니다…</EmptyState>; }
	const empty = !data.tables.length && !data.memos.length && !data.groups.length && !data.shapes.length;
	return <div className="used-tables"
		// 입력칸의 Ctrl+Z·Y는 입력칸 것만: VS Code로 넘어가면 화면 .xfdl이 되돌려진다
		onKeyDown={e => { if (isUndoRedo(e.nativeEvent)) { e.stopPropagation(); } }}>
		<div className="used-tables-bar">
			<span className="where" title={status.file}><bdi>{status.file}</bdi></span>
			<button type="button" className="btn-tool" title="화면의 transaction·DataObject 호출을 요청, URL, 응답 순서로 그립니다." onClick={() => addDataFlow(data)}>
				<span className="codicon codicon-repo-forked" aria-hidden="true" /><span className="btn-label">데이터 흐름</span>
			</button>
			<button type="button" className="btn-tool" title="연결한 MyBatis 매퍼 XML의 SQL에서 테이블·CRUD·컬럼·조인을 읽어 그립니다." disabled={extracting} onClick={() => void extractFromMapper()}>
				<span className={extracting ? 'codicon codicon-loading codicon-modifier-spin' : 'codicon codicon-database'} aria-hidden="true" /><span className="btn-label">매퍼에서 추출</span>
			</button>
			<span className="tools-gap" />
			<button type="button" className="btn-tool" title="저장 폴더를 바꿉니다." onClick={() => chooseFolder(true)}>
				<span className="codicon codicon-folder-opened" aria-hidden="true" /><span className="btn-label">폴더 변경</span>
			</button>
			<button type="button" className="btn-tool" title="그림 전체를 PNG로 저장합니다." disabled={empty} onClick={() => diagram.current?.saveImage()}>
				<span className="codicon codicon-file-media" aria-hidden="true" /><span className="btn-label">PNG 저장</span>
			</button>
		</div>
		{status.error && <p className="error" role="alert">{status.error}</p>}
		<UsedTablesDiagram ref={diagram} data={data} onChange={change} onUndo={undo} onRedo={redo} canUndo={canUndo} canRedo={canRedo} focus={focus} />
	</div>;
}
