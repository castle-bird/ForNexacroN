// 요청 Body 탭: 본문 형식, 화면 Dataset 가져오기, 표(Dataset)와 원문 편집
import { useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { BODY_MODES, prettyJson, prettyXml, type ApiRequest, type BodyMode } from '../../core/apiTest';
import { convertRequestBodyFormat, insertDatasetIntoRequest } from '../../core/apiDrafts';
import { encodeNexacroPayload, type NexacroDataset, type NexacroPayload } from '../../core/nexacroData';
import { prettySsv } from '../../core/ssv';
import { errorMessage } from '../../core/errors';
import { notify } from '../store';
import { ApiCodeEditor, type ApiCodeLang } from './apiCodeEditor';
import { ApiIcon, KeyValueTable } from './apiControls';
import { ApiDatasetEditor, assertXmlBody, decodeDatasetBody, isDatasetMode } from './apiDatasetEditor';
import { Segmented } from './segmented';

const BODY_LABELS: Record<BodyMode, string> = {
	none: '없음', ssv: 'SSV', 'platform-xml': 'Platform XML', 'nexacro-json': 'Nexacro JSON', json: 'JSON', xml: 'XML', form: 'Form', raw: 'Raw',
};
const LANGUAGES: Partial<Record<BodyMode, ApiCodeLang>> = { ssv: 'ssv', 'platform-xml': 'xml', 'nexacro-json': 'json', json: 'json', xml: 'xml' };

/** 본문을 읽은 결과. problem이 있으면 표로 열 수 없는 본문이다 */
export interface BodyModel { payload?: NexacroPayload; problem?: string }

export function readBody(mode: BodyMode, body: string): BodyModel {
	if (!isDatasetMode(mode)) { return {}; }
	try { return { payload: decodeDatasetBody(mode, body, true) }; } catch (error) { return { problem: errorMessage(error) }; }
}

function columnPreview({ columns }: NexacroDataset) {
	if (!columns.length) { return '(컬럼 없음)'; }
	return columns.slice(0, 4).map(({ id }) => id).join(', ') + (columns.length > 4 ? ` 외 ${columns.length - 4}개` : '');
}

/** 화면 Dataset 고르기. 메뉴 밖을 누르거나 Esc를 누르면 닫힌다 */
function DatasetPicker({ datasets, onPick }: { datasets: NexacroDataset[]; onPick(dataset: NexacroDataset): void }) {
	const [open, setOpen] = useState(false);
	/** 오른쪽 자리가 모자라면 버튼 오른쪽 끝에 맞춘다 */
	const [end, setEnd] = useState(false);
	const picker = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!open) { return; }
		const down = (event: PointerEvent) => { if (!picker.current?.contains(event.target as Node)) { setOpen(false); } };
		const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); } };
		window.addEventListener('pointerdown', down, true);
		window.addEventListener('keydown', key, true);
		return () => {
			window.removeEventListener('pointerdown', down, true);
			window.removeEventListener('keydown', key, true);
		};
	}, [open]);
	return <div ref={picker} className="api-test-picker">
		<button type="button" className={clsx('btn btn-secondary api-test-small', { active: open })} disabled={!datasets.length}
			title={datasets.length ? '현재 화면의 Dataset을 본문에 넣습니다.' : '현재 화면에 Dataset이 없습니다.'} aria-haspopup="menu" aria-expanded={open}
			onClick={event => {
				const pane = event.currentTarget.closest('.api-test-tab-body')?.getBoundingClientRect();
				const button = event.currentTarget.getBoundingClientRect();
				setEnd(!!pane && pane.right - button.left < 300 && button.right - pane.left > pane.right - button.left);
				setOpen(!open);
			}}><ApiIcon name="symbol-structure" />Dataset 가져오기<ApiIcon name="chevron-down" /></button>
		{open && <div className={clsx('api-test-picker-menu', { end })} role="menu" aria-label="Dataset 가져오기">
			<div className="api-test-picker-hint">선택한 Dataset을 지금 본문 형식에 맞춰 넣습니다.</div>
			{datasets.map((dataset, index) => <button key={index} type="button" role="menuitem" className="api-test-picker-item"
				onClick={() => { setOpen(false); onPick(dataset); }}>
				<span className="api-test-dc-badge">Dataset</span>
				<span className="api-test-picker-id">{dataset.id}</span>
				<span className="api-test-picker-fields">{columnPreview(dataset)}</span>
			</button>)}
		</div>}
	</div>;
}

/** 이 본문에 Dataset을 넣어도 쓰던 내용을 잃지 않는지 확인한다 */
function assertInsertable({ bodyMode, body }: ApiRequest, problem?: string) {
	if (!body.trim()) { return; }
	if (isDatasetMode(bodyMode) && problem) { throw new Error(problem); }
	if (bodyMode === 'xml') { assertXmlBody(body); }
	if (bodyMode === 'raw') { throw new Error('먼저 Dataset을 넣을 본문 형식을 선택해 주세요.'); }
	if (bodyMode === 'json') {
		const value: unknown = JSON.parse(body);
		if (!value || typeof value !== 'object' || Array.isArray(value)) { throw new Error('JSON 본문은 객체여야 합니다.'); }
	}
}

export function ApiBodyEditor({ req, model, datasets, table, onTable, onPatch }: {
	req: ApiRequest; model: BodyModel; datasets: NexacroDataset[];
	/** Dataset 표로 보는지(아니면 원문) */
	table: boolean; onTable(table: boolean): void; onPatch(patch: Partial<ApiRequest>): void;
}) {
	const [ssvPretty, setSsvPretty] = useState(false);
	const [selected, setSelected] = useState('');
	const { bodyMode, body } = req;
	const lang = LANGUAGES[bodyMode] ?? 'raw';
	const pretty = ssvPretty && lang === 'ssv';
	const hasContent = bodyMode === 'form' ? req.form.length > 0 : bodyMode !== 'none' && body.length > 0;
	const attempt = (what: string, change: () => void) => {
		try { change(); } catch (error) { notify(`${what} ${errorMessage(error)}`, true); }
	};

	const switchMode = (mode: BodyMode) => attempt('본문 형식을 바꾸지 못했습니다.', () => {
		if (mode === bodyMode) { return; }
		if (isDatasetMode(mode) && model.problem) { throw new Error(model.problem); }
		onPatch(convertRequestBodyFormat(req, mode));
		setSsvPretty(false);
	});
	const pick = (dataset: NexacroDataset) => attempt('Dataset을 넣지 못했습니다.', () => {
		assertInsertable(req, model.problem);
		onPatch(insertDatasetIntoRequest(req, dataset));
		setSelected(dataset.id);
		notify(`${dataset.id} Dataset을 본문에 넣었습니다.`);
	});
	const format = () => attempt('본문을 정렬하지 못했습니다.', () => {
		if (lang === 'xml') { assertXmlBody(body); }
		onPatch({ body: lang === 'xml' ? prettyXml(body) : prettyJson(body) });
	});

	return <div className="api-test-body-editor">
		<div className="api-test-row api-body-tools">
			<Segmented value={BODY_LABELS[bodyMode]} options={BODY_MODES.map(mode => BODY_LABELS[mode])} aria-label="본문 형식"
				onChange={label => switchMode(BODY_MODES.find(mode => BODY_LABELS[mode] === label) ?? 'none')} />
			<DatasetPicker datasets={datasets} onPick={pick} />
			{!table && lang === 'json' && <button type="button" className="btn btn-secondary api-test-small" disabled={!body.trim()} onClick={format}><ApiIcon name="json" />JSON 포맷</button>}
			{!table && lang === 'xml' && <button type="button" className="btn btn-secondary api-test-small" disabled={!body.trim()} onClick={format}><ApiIcon name="list-tree" />XML 정렬</button>}
			{!table && lang === 'ssv' && <button type="button" className={clsx('btn btn-secondary api-test-small', { active: pretty })} aria-pressed={pretty}
				title="구분 문자를 줄바꿈과 세로줄로 바꿔 봅니다. 보는 동안은 고칠 수 없습니다." onClick={() => setSsvPretty(!pretty)}><ApiIcon name="eye" />SSV 보기</button>}
			{hasContent && <button type="button" className="icon codicon codicon-clear-all" title="본문 비우기" aria-label="본문 비우기"
				onClick={() => onPatch(bodyMode === 'form' ? { form: [] } : { body: '' })} />}
		</div>
		{bodyMode === 'none' ? <p className="api-test-note">본문 없이 전송합니다. 본문 형식을 선택하거나 위 "Dataset 가져오기"로 화면의 Dataset을 바로 넣을 수 있습니다.</p>
			: bodyMode === 'form' ? <KeyValueTable rows={req.form} toggle onChange={form => onPatch({ form })} keyHint="필드 이름" addLabel="필드 추가" />
				: table ? <ApiDatasetEditor {...model} selected={selected} onSelect={setSelected} onRaw={() => onTable(false)}
					onChange={payload => attempt('본문을 갱신하지 못했습니다.', () => onPatch({ body: encodeNexacroPayload(payload) }))} />
					: <ApiCodeEditor key={`${bodyMode}:${pretty}`} value={pretty ? prettySsv(body) : body} lang={lang} readOnly={pretty} ariaLabel="요청 본문"
						placeholder={bodyMode === 'json' ? '{\n  "key": "value"\n}' : undefined} onChange={value => onPatch({ body: value })} />}
	</div>;
}
