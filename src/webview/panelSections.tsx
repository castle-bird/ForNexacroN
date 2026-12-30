import { useId, useState, type ReactNode } from 'react';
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

/** 경로 하나: 상태, 입력칸, 폴더 선택, 실제로 쓰는 경로 */
function PathField({ label, setting, path, value, placeholder, set, send }: {
	label: string; setting: Exclude<FolderSetting, 'backendRoots'>; path: PathState; value: string; placeholder: string; set: SetSetting; send: Send;
}) {
	const automatic = path.status === 'ok' && !value;
	return <div className="panel-field">
		<div className="panel-label"><span>{label}</span><Pill status={path.status} text={automatic ? '자동 인식' : undefined} /></div>
		<div className="panel-row">
			<DraftInput label={label} value={value} placeholder={placeholder} onCommit={next => set(setting, next)} />
			<IconButton icon="folder-opened" label={label + ' 폴더 선택'} onClick={() => send({ type: 'browse', key: setting })} />
		</div>
		{path.problem && <p className={`panel-problem ${path.status}`}>{path.problem}</p>}
		{path.resolved && <p className="panel-resolved">
			<span>현재 인식됨{path.detail && <b>{path.detail}</b>}</span><code>{path.resolved}</code>
		</p>}
	</div>;
}

export function PathsSection({ state, set, send, ...fold }: Fold & { state: PanelState; set: SetSetting; send: Send }) {
	const id = useId();
	const { projects, project, settings } = state;
	const paths = [state.tools, state.sdk, state.output];
	const wrong = paths.filter(path => path.status === 'missing').length + (project ? 0 : 1);
	const status = wrong ? 'missing' : paths.find(path => path.status !== 'ok')?.status ?? 'ok';
	return <Section title="경로" badge={<Pill status={status} text={wrong ? `${wrong}개 없음` : undefined} />} {...fold}>
		<PathField label="Tools (nexacrodeploy.exe)" setting="toolsPath" path={state.tools} value={settings.toolsPath}
			placeholder="비워 두면 자동으로 찾습니다" set={set} send={send} />
		<PathField label="SDK (nexacrolib, generate)" setting="sdkPath" path={state.sdk} value={settings.sdkPath}
			placeholder="비워 두면 자동으로 찾습니다" set={set} send={send} />
		<div className="panel-field">
			<div className="panel-label"><label htmlFor={id}>프로젝트 (.xprj)</label>
				<Pill status={project ? 'ok' : 'missing'} text={projects.length > 1 ? `${projects.length}개` : undefined} /></div>
			{projects.length > 1 && <select id={id} className="panel-input" value={project}
				onChange={event => send({ type: 'selectProject', path: event.target.value })}>
				{projects.map(({ path, label }) => <option key={path} value={path}>{label}</option>)}
			</select>}
			{project ? <p className="panel-resolved"><span>현재 인식됨</span><code>{project}</code></p>
				: <p className="panel-problem missing">.xprj 파일이 있는 폴더를 작업 영역으로 열어 주세요.</p>}
		</div>
		<PathField label="Generate 출력 경로" setting="generatePath" path={state.output} value={settings.generatePath}
			placeholder="예: src/main/webapp/nexacro" set={set} send={send} />
	</Section>;
}

const time = new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const STATUS = {
	idle: { icon: 'circle-outline', text: '대기 중' },
	building: { icon: 'loading', text: '생성 중…' },
	done: { icon: 'pass', text: '완료' },
	failed: { icon: 'error', text: '실패' },
} as const;

export function GenerateSection({ state, generate, set, send, ...fold }: Fold & {
	state: PanelState; generate: GenerateState; set: SetSetting; send: Send;
}) {
	const { status, message, finishedAt } = generate;
	const building = status === 'building';
	const missing = !state.project ? '.xprj 프로젝트를 찾지 못했습니다.'
		: state.tools.status === 'missing' || state.sdk.status === 'missing' ? 'Tools와 SDK 경로를 먼저 설정해 주세요.'
			: state.output.status === 'missing' ? 'Generate 출력 경로를 먼저 설정해 주세요.' : undefined;
	const problem = state.blocked ?? missing;
	const off = Boolean(problem) || building;
	return <Section title="Generate" {...fold}>
		<button type="button" className="btn btn-primary panel-wide" disabled={off || !state.activeFile}
			onClick={() => send({ type: 'run', action: 'generateCurrent' })}><Icon name="play" />현재 파일 Generate</button>
		<p className="panel-hint">{state.activeFile ? <code>{state.activeFile}</code> : 'xfdl, xjs, xcss 파일을 편집기에 열면 쓸 수 있습니다.'}</p>
		<button type="button" className="btn btn-secondary panel-wide" disabled={off}
			onClick={() => send({ type: 'run', action: 'generateAll' })}><Icon name="run-all" />전체 Generate</button>
		<label className="panel-check">
			<input type="checkbox" checked={state.settings.autoGenerateOnSave} onChange={event => set('autoGenerateOnSave', event.target.checked)} />
			저장 시 자동 Generate
		</label>
		{problem && <p className="panel-problem warning">{problem}</p>}
		<div className={`panel-status ${status}`} role="status">
			<Icon name={STATUS[status].icon} spin={building} />
			<div>
				<strong>{STATUS[status].text}{finishedAt && <time> ({time.format(finishedAt)})</time>}</strong>
				{message && <p>{message}</p>}
			</div>
		</div>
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
	return <Section title="편집기 · 빌드 옵션" {...fold}>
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
	return <Section title="백엔드 · 프록시" {...fold}>
		<StringList label="백엔드 소스 폴더" hint="작업 영역 밖의 Spring, MyBatis 소스에서도 연결 파일을 찾습니다." addLabel="폴더 추가"
			placeholder="폴더 경로" values={settings.backendRoots} onChange={values => set('backendRoots', values)}
			onBrowse={index => send({ type: 'browse', key: 'backendRoots', index })} />
		<StringList label="QuickView 프록시 출처" hint="QuickView에서 호출을 허용할 서버입니다. 사용자 설정에 저장합니다." addLabel="출처 추가"
			placeholder="https://api.example.com" values={settings.quickViewProxyOrigins}
			onChange={values => set('quickViewProxyOrigins', values.map(value => proxyOrigin(value) ?? value))}
			problem={value => proxyOrigin(value) === value ? undefined : 'http:// 또는 https://로 시작하는 출처가 아니라서 쓰지 않습니다.'} />
	</Section>;
}

const ARG_LABELS = { svcId: '서비스 ID', url: 'URL', inDs: '입력 DS', outDs: '출력 DS', args: '인자', callback: '콜백' } as const;

export function WrappersSection({ settings, set, ...fold }: SettingsProps) {
	const [adding, setAdding] = useState(false);
	const wrappers = settings.transactionWrappers;
	const update = (next: typeof wrappers) => set('transactionWrappers', next);
	return <Section title="Transaction 래퍼" badge={<span className="panel-count">{wrappers.length}</span>} {...fold}>
		<p className="panel-hint">사내 공통 함수가 받는 인자의 순서를 0부터 적습니다. 쓰지 않는 인자는 비워 둡니다.</p>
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
