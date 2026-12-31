import { useId, useRef, useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { SQL_DIALECTS } from '../core/codeOptions';
import {
	JS_VERSIONS, META_LANGUAGES, proxyOrigin, WRAPPER_ARGS,
	type FolderSetting, type FromPanel, type GenerateState, type PanelSettings, type PanelState, type PathState,
} from '../core/panelProtocol';

type SetSetting = <K extends keyof PanelSettings>(key: K, value: PanelSettings[K]) => void;
type Send = (message: FromPanel) => void;
interface Fold { open: boolean; onToggle(): void }
interface SettingsProps extends Fold { settings: PanelSettings; set: SetSetting }

function Icon({ name, spin }: { name: string; spin?: boolean }) {
	return <span className={clsx('codicon', 'codicon-' + name, spin && 'codicon-modifier-spin')} aria-hidden="true" />;
}

function Section({ title, badge, open, onToggle, children }: Fold & { title: string; badge?: ReactNode; children: ReactNode }) {
	const id = useId();
	return <section className="panel-section">
		<h2>
			<button type="button" className="panel-head" aria-expanded={open} aria-controls={id} onClick={onToggle}>
				<Icon name={open ? 'chevron-down' : 'chevron-right'} /><span className="panel-title">{title}</span>{badge}
			</button>
		</h2>
		<div id={id} className="panel-body" hidden={!open}>{open && children}</div>
	</section>;
}

/** Enter를 누르거나 다른 곳으로 옮길 때 저장하고, Esc는 저장된 값으로 되돌리는 한 줄 입력칸 */
function DraftInput({ value, onCommit, label, ...rest }: {
	value: string; onCommit(value: string): void; label: string; id?: string;
	placeholder?: string; autoFocus?: boolean; className?: string; inputMode?: 'numeric'; invalid?: boolean; onCancel?(): void;
}) {
	const { invalid, onCancel, className, ...input } = rest;
	const [draft, setDraft] = useState<string>();
	const commit = () => {
		if (draft !== undefined && draft.trim() !== value) {
			onCommit(draft.trim());
		}
		setDraft(undefined);
	};
	return <input {...input} type="text" className={clsx('panel-input', className)} aria-label={label} title={draft ?? value}
		aria-invalid={invalid || undefined} spellCheck={false} value={draft ?? value} readOnly={/[\r\n]/.test(value)}
		onChange={event => setDraft(event.target.value)} onBlur={commit}
		onKeyDown={event => {
			if (event.nativeEvent.isComposing) {
				return;
			}
			if (event.key === 'Enter') {
				commit();
			} else if (event.key === 'Escape') {
				setDraft(undefined);
				onCancel?.();
			}
		}} />;
}

const IconButton = ({ icon, label, onClick }: { icon: string; label: string; onClick(): void }) =>
	<button type="button" className={`panel-icon codicon codicon-${icon}`} title={label} aria-label={label} onClick={onClick} />;

const PILLS = {
	ok: { icon: 'pass', text: '정상' },
	warning: { icon: 'warning', text: '확인 필요' },
	missing: { icon: 'error', text: '없음' },
	checking: { icon: 'loading', text: '확인 중' },
} as const;

function Pill({ status, text }: { status: PathState['status']; text?: string }) {
	const pill = PILLS[status];
	return <span className={`panel-pill ${status}`}><Icon name={pill.icon} spin={status === 'checking'} />{text ?? pill.text}</span>;
}

/** 긴 경로는 끝쪽 세 단계를 우선 보여 주고, 전체 경로는 툴팁으로 확인하게 한다. */
function shortPath(full: string): string {
	const parts = full.split(/[\\/]/).filter(Boolean);
	if (full.length <= 36 || parts.length <= 3) {
		return full;
	}
	const sep = full.includes('\\') && !full.includes('/') ? '\\' : '/';
	return '…' + sep + parts.slice(-3).join(sep);
}

function ResolvedPath({ path }: { path: string }) {
	return <code className="panel-resolved" title={path}>{shortPath(path)}</code>;
}

function PathField({ label, hint, setting, path, value, set, send }: {
	label: string; hint?: string; setting: Exclude<FolderSetting, 'backendRoots'>; path: PathState; value: string; set: SetSetting; send: Send;
}) {
	const [editing, setEditing] = useState(false);
	const summary = useRef<HTMLButtonElement>(null);
	const automatic = setting !== 'generatePath' && path.status === 'ok' && !value;
	const compact = automatic && !editing;
	const edit = () => setEditing(true);
	const finish = () => setEditing(false);
	const detail = path.detail ?? (automatic ? '자동 인식' : undefined);
	return <div className={clsx('panel-field panel-path', compact && 'compact')} onBlur={event => {
		if (!event.currentTarget.contains(event.relatedTarget)) {
			finish();
		}
	}}>
		<div className="panel-label">
			<span title={hint}>{label}</span><Pill status={path.status} text={detail} />
			{compact && <IconButton icon="edit" label={label + ' 경로 편집'} onClick={edit} />}
		</div>
		{!compact && <DraftInput label={label} value={value} autoFocus={editing}
			placeholder={setting === 'generatePath' ? '예: src/main/webapp/nexacro' : '비워 두면 자동으로 찾습니다'}
			onCommit={next => {
				finish();
				set(setting, next);
			}} onCancel={() => {
				finish();
				if (automatic) {
					requestAnimationFrame(() => summary.current?.focus());
				}
			}} />}
		<IconButton icon="folder-opened" label={label + ' 폴더 선택'} onClick={() => {
			finish();
			send({ type: 'browse', key: setting });
		}} />
		{path.problem && <p className={`panel-problem ${path.status}`}>{path.problem}</p>}
		{path.resolved && path.resolved !== value && (compact
			? <button type="button" className="panel-edit" ref={summary} onClick={edit} aria-label={`${label} 경로 직접 입력, ${path.resolved}`}>
				<ResolvedPath path={path.resolved} />
			</button>
			: !automatic && <ResolvedPath path={path.resolved} />)}
	</div>;
}

export function PathsSection({ state, set, send, ...fold }: Fold & { state: PanelState; set: SetSetting; send: Send }) {
	const id = useId();
	const { projects, project, settings } = state;
	const paths = [state.tools, state.sdk, state.output];
	const wrong = paths.filter(path => path.status === 'missing').length + (project ? 0 : 1);
	const status = wrong ? 'missing' : paths.find(path => path.status !== 'ok')?.status ?? 'ok';
	return <Section title="경로" badge={<Pill status={status} text={wrong ? `${wrong}개 없음` : undefined} />} {...fold}>
		<PathField label="Tools" hint="nexacrodeploy.exe" setting="toolsPath" path={state.tools} value={settings.toolsPath} set={set} send={send} />
		<PathField label="SDK" hint="nexacrolib, generate" setting="sdkPath" path={state.sdk} value={settings.sdkPath} set={set} send={send} />
		<div className="panel-field">
			<div className="panel-label"><span id={id} title=".xprj">프로젝트</span>
				{projects.length > 1 ? <span className="panel-count">{projects.length}</span> : <Pill status={project ? 'ok' : 'missing'} />}</div>
			{projects.length > 1 && <select aria-labelledby={id} title={project} className="panel-input" value={project ?? ''}
				onChange={event => send({ type: 'selectProject', path: event.target.value })}>
				{!project && <option value="" disabled>프로젝트를 선택해 주세요.</option>}
				{projects.map(({ path, label }) => <option key={path} value={path}>{label}</option>)}
			</select>}
			{project && <ResolvedPath path={project} />}
			{!projects.length && <p className="panel-hint">.xprj 파일이 있는 폴더를 열어 주세요.</p>}
		</div>
		<PathField label="Generate 출력" setting="generatePath" path={state.output} value={settings.generatePath} set={set} send={send} />
	</Section>;
}

const time = new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const STATUS = {
	building: { icon: 'loading', text: '생성 중' },
	done: { icon: 'pass', text: '완료' },
	failed: { icon: 'error', text: '실패' },
} as const;

export function GenerateSection({ state, generate, set, send, ...fold }: Fold & {
	state: PanelState; generate: GenerateState; set: SetSetting; send: Send;
}) {
	const { status, message, finishedAt } = generate;
	const building = status === 'building';
	const missing = !state.project ? undefined
		: state.tools.status === 'missing' || state.sdk.status === 'missing' ? 'Tools와 SDK 경로를 먼저 설정해 주세요.'
			: state.output.status === 'missing' ? 'Generate 출력 경로를 먼저 설정해 주세요.' : undefined;
	const problem = state.blocked ?? missing;
	const off = !state.project || Boolean(problem) || building;
	return <Section title="Generate" {...fold}>
		<div className="panel-generate">
			{state.activeFile ? <p className="panel-file" title={state.activeFile}><Icon name="file" /><code>{state.activeFile}</code></p>
				: <p className="panel-hint">xfdl, xjs, xcss 파일을 열어 주세요.</p>}
			<div className="panel-buttons">
				<button type="button" className="btn btn-primary" title="현재 파일 Generate" disabled={off || !state.activeFile}
					onClick={() => send({ type: 'run', action: 'generateCurrent' })}><Icon name="play" />현재 파일</button>
				<button type="button" className="btn btn-secondary" title="전체 Generate" disabled={off}
					onClick={() => send({ type: 'run', action: 'generateAll' })}><Icon name="run-all" />전체</button>
			</div>
		</div>
		<label className="panel-check">
			<input type="checkbox" checked={state.settings.autoGenerateOnSave} onChange={event => set('autoGenerateOnSave', event.target.checked)} />
			저장 시 자동 Generate
		</label>
		{problem && <p className="panel-problem warning">{problem}</p>}
		{status === 'idle' ? message && <p role="status" className="panel-hint">{message}</p> : <div className={`panel-status ${status}`} role="status">
			<Icon name={STATUS[status].icon} spin={building} />
			<div>
				<strong>{STATUS[status].text}</strong>{finishedAt && <time>{time.format(finishedAt)}</time>}
				{message && <p>{message}</p>}
			</div>
		</div>}
	</Section>;
}

function SelectField<T extends string>({ label, hint, value, options, onChange }: {
	label: string; hint: string; value: T; options: readonly T[]; onChange(value: T): void;
}) {
	const id = useId();
	return <div className="panel-option">
		<label htmlFor={id}>{label}<small>{hint}</small></label>
		<select id={id} value={value} onChange={event => onChange(event.target.value as T)}>
			{options.map(option => <option key={option} value={option}>{option}</option>)}
		</select>
	</div>;
}

export function OptionsSection({ settings, set, ...fold }: SettingsProps) {
	const summary = <span className="panel-hint">{settings.jsVersion} · {settings.metaLanguage}</span>;
	return <Section title="편집기 · 빌드 옵션" badge={!fold.open && summary} {...fold}>
		<SelectField label="JS 버전" hint="호환성 검사, Generate" value={settings.jsVersion} options={JS_VERSIONS} onChange={value => set('jsVersion', value)} />
		<SelectField label="도움말 언어" hint="SDK 메타정보" value={settings.metaLanguage} options={META_LANGUAGES} onChange={value => set('metaLanguage', value)} />
		<SelectField label="SQL 방언" hint="매퍼 XML, .sql" value={settings.sqlDialect} options={SQL_DIALECTS} onChange={value => set('sqlDialect', value)} />
	</Section>;
}

/** 문자열 목록: 고치기, 지우기, 추가. 빈 값으로 바꾸면 그 줄을 지운다. */
function StringList({ label, hint, addLabel, placeholder, values, onChange, onBrowse, problem }: {
	label: string; hint: string; addLabel: string; placeholder: string; values: string[]; onChange(values: string[]): void;
	onBrowse?(index: number): void; problem?(value: string): string | undefined;
}) {
	const [adding, setAdding] = useState(false);
	const rows = adding ? [...values, ''] : values;
	const remove = (index: number) => onChange(values.filter((_, i) => i !== index));
	return <div className="panel-field" role="group" aria-label={label}>
		<div className="panel-label"><span>{label}</span><span className="panel-count">{values.length}</span></div>
		<p className="panel-hint">{hint}</p>
		{rows.map((value, index) => {
			const isNew = index === values.length;
			const wrong = value ? problem?.(value) : undefined;
			return <div key={index}>
				<div className="panel-row">
					<DraftInput label={`${label} ${index + 1}`} value={value} placeholder={placeholder} autoFocus={isNew} invalid={Boolean(wrong)}
						onCancel={isNew ? () => setAdding(false) : undefined}
						onCommit={next => {
							if (next) {
								onChange(rows.map((row, i) => i === index ? next : row));
							} else {
								remove(index);
							}
							setAdding(adding && !isNew);
						}} />
					{onBrowse && <IconButton icon="folder-opened" label="폴더 선택" onClick={() => {
						setAdding(adding && !isNew);
						onBrowse(index);
					}} />}
					<IconButton icon="trash" label={`${value || '새 줄'} 지우기`} onClick={() => isNew ? setAdding(false) : remove(index)} />
				</div>
				{wrong && <p className="panel-problem warning">{wrong}</p>}
			</div>;
		})}
		{!adding && <button type="button" className="panel-add" onClick={() => setAdding(true)}><Icon name="add" />{addLabel}</button>}
	</div>;
}

export function BackendSection({ settings, set, send, ...fold }: SettingsProps & { send: Send }) {
	const count = settings.backendRoots.length + settings.quickViewProxyOrigins.length;
	const invalid = (value: string) => proxyOrigin(value) !== value;
	const badge = settings.quickViewProxyOrigins.some(invalid) ? <Pill status="warning" text="출처 확인" />
		: count > 0 && <span className="panel-count">{count}</span>;
	return <Section title="백엔드 · 프록시" badge={badge} {...fold}>
		<StringList label="백엔드 소스 폴더" hint="작업 영역 밖의 Spring, MyBatis 소스에서도 연결 파일을 찾습니다." addLabel="폴더 추가"
			placeholder="폴더 경로" values={settings.backendRoots} onChange={values => set('backendRoots', values)}
			onBrowse={index => send({ type: 'browse', key: 'backendRoots', index })} />
		<StringList label="QuickView 프록시 출처" hint="QuickView에서 호출을 허용할 서버입니다. 사용자 설정에 저장합니다." addLabel="출처 추가"
			placeholder="https://api.example.com" values={settings.quickViewProxyOrigins}
			onChange={values => set('quickViewProxyOrigins', values.map(value => proxyOrigin(value) ?? value))}
			problem={value => invalid(value) ? '경로를 제외한 HTTP 또는 HTTPS 출처를 입력해 주세요.' : undefined} />
	</Section>;
}

const ARG_LABELS = { svcId: '서비스 ID', url: 'URL', inDs: '입력 DS', outDs: '출력 DS', args: '인자', callback: '콜백' } as const;

export function WrappersSection({ settings, set, ...fold }: SettingsProps) {
	const [adding, setAdding] = useState(false);
	const wrappers = settings.transactionWrappers;
	const update = (next: typeof wrappers) => set('transactionWrappers', next);
	return <Section title="Transaction 래퍼" badge={wrappers.length > 0 && <span className="panel-count">{wrappers.length}</span>} {...fold}>
		<p className="panel-hint">this.transaction() 대신 쓰는 사내 공통 함수(예: gfnTransaction)와 인자 위치(0부터)를 등록하면 API 탭·ERD·Controller 이동이 인식합니다.</p>
		{wrappers.map((wrapper, index) => {
			const change = (patch: Partial<typeof wrapper>) => update(wrappers.map((item, i) => i === index ? { ...item, ...patch } : item));
			return <div key={index} className="panel-card" role="group" aria-label={wrapper.name}>
				<div className="panel-row">
					<DraftInput label="함수 이름" value={wrapper.name} onCommit={name => name && change({ name })} />
					<IconButton icon="trash" label={`${wrapper.name} 지우기`} onClick={() => update(wrappers.filter((_, i) => i !== index))} />
				</div>
				<div className="panel-args">
					{WRAPPER_ARGS.map(key => {
						const required = key === 'svcId' || key === 'url';
						return <div key={key}>
							<span title={key}>{ARG_LABELS[key]}</span>
							<DraftInput label={`${wrapper.name} ${ARG_LABELS[key]} 순서`} inputMode="numeric" placeholder={required ? '필수' : '없음'}
								value={wrapper[key]?.toString() ?? ''} invalid={required && wrapper[key] === undefined}
								onCommit={next => (/^\d{1,2}$/.test(next) || (!next && !required)) && change({ [key]: next ? Number(next) : undefined })} />
						</div>;
					})}
				</div>
			</div>;
		})}
		{adding ? <div className="panel-row">
			<DraftInput label="새 함수 이름" value="" placeholder="예: gfnTransaction" autoFocus onCancel={() => setAdding(false)}
				onCommit={name => {
					update([...wrappers, { name, svcId: 0, url: 1, inDs: 2, outDs: 3, args: 4, callback: 5 }]);
					setAdding(false);
				}} />
			<IconButton icon="trash" label="추가 취소" onClick={() => setAdding(false)} />
		</div> : <button type="button" className="panel-add" onClick={() => setAdding(true)}><Icon name="add" />래퍼 추가</button>}
	</Section>;
}
