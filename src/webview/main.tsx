import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { analyzeFormCalls } from '../core/calls';
import { locate, scriptDefinition, sourceDefinition, type Definition } from '../core/definition';
import type { BuildStatus, ToExtension, ToWebview } from '../core/protocol';
import { extractScriptBlock } from '../core/xfdl';
import { CodeEditor, type CodeEditorHandle } from './editor/codeEditor';
import { useEditorStore } from './store';
import './style.css';
import { JsApiPane } from './ui/jsApiPane';
import { DesignCanvas } from './ui/designCanvas';
import { LinkNotice, LinkPanels, LinkTabButtons } from './ui/linkedFile';

interface VsCodeApi {
	postMessage(message: ToExtension): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const vscodeApi = acquireVsCodeApi();
const buildLabels: Record<BuildStatus, string> = {
	idle: '미빌드', building: '빌드 중…', ready: '빌드 성공', failed: '빌드 실패', blocked: '빌드 차단',
};

function App() {
	const [theme, setTheme] = useState<string>();
	const [locked, setLocked] = useState(false);
	const doc = useEditorStore(s => s.doc);
	const meta = useEditorStore(s => s.meta);
	const metaSource = useEditorStore(s => s.metaSource);
	const project = useEditorStore(s => s.project);
	const includes = useEditorStore(s => s.includes);
	const activeTab = useEditorStore(s => s.activeTab);
	const apiPanelOpen = useEditorStore(s => s.apiPanelOpen);
	const errorBanner = useEditorStore(s => s.errorBanner);
	const setDocument = useEditorStore(s => s.setDocument);
	const setMeta = useEditorStore(s => s.setMeta);
	const setProject = useEditorStore(s => s.setProject);
	const setIncludes = useEditorStore(s => s.setIncludes);
	const setStyles = useEditorStore(s => s.setStyles);
	const setActiveTab = useEditorStore(s => s.setActiveTab);
	const setSelected = useEditorStore(s => s.setSelected);
	const toggleApiPanel = useEditorStore(s => s.toggleApiPanel);
	const setErrorBanner = useEditorStore(s => s.setErrorBanner);

	const scriptEditorRef = useRef<CodeEditorHandle | null>(null);
	const sourceEditorRef = useRef<CodeEditorHandle | null>(null);
	const tabsRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		tabsRef.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}, [activeTab]);
	const [jump, setJump] = useState<{ script: string; cursor: number }>();
	useEffect(() => {
		if (!jump || doc?.scriptText.replace(/\r\n/g, '\n') !== jump.script) {
			return;
		}
		setActiveTab('script');
		const frame = requestAnimationFrame(() => {
			scriptEditorRef.current?.reveal(jump.script, jump.cursor);
			setJump(undefined);
		});
		return () => cancelAnimationFrame(frame);
	}, [doc?.scriptText, jump, setActiveTab]);
	const [sourceDraft, setSourceDraft] = useState<{ text: string; version?: number }>();
	const designText = sourceDraft && (sourceDraft.version === undefined || sourceDraft.version > (doc?.version ?? 0))
		? sourceDraft.text : doc?.text;
	const [build, setBuild] = useState<{ status: BuildStatus; message?: string }>({ status: 'idle' });

	useEffect(() => {
		const onMessage = (event: MessageEvent<ToWebview>) => {
			const msg = event.data;
			if (!msg) {
				return;
			}
			if (msg.type === 'document') {
				setDocument(msg);
			} else if (msg.type === 'codeAck') {
				if (!msg.ok) {
					setJump(undefined);
				}
				setErrorBanner(msg.ok ? undefined : msg.error);
			} else if (msg.type === 'metainfo') {
				setMeta(msg.meta, msg.source);
			} else if (msg.type === 'projectInfo') {
				setProject(msg.project);
			} else if (msg.type === 'includes') {
				setIncludes(msg.files);
			} else if (msg.type === 'buildStatus') {
				setBuild(msg);
			} else if (msg.type === 'designTheme') {
				setTheme(msg.css);
			} else if (msg.type === 'styles') {
				setStyles(msg.files);
			} else if (msg.type === 'fileLock') {
				setLocked(msg.locked);
			}
		};
		window.addEventListener('message', onMessage);
		vscodeApi.postMessage({ type: 'ready' });
		return () => {
			window.removeEventListener('message', onMessage);
		};
	}, [setDocument, setErrorBanner, setIncludes, setMeta, setProject, setStyles]);

	const postMessage = useCallback((msg: ToExtension) => {
		vscodeApi.postMessage(msg);
	}, []);

	const handleOpenInclude = useCallback((specifier: string, line?: number) => {
		vscodeApi.postMessage({ type: 'openInclude', specifier, line });
	}, []);

	const showSource = useCallback((xml: string, offset: number) => {
		setActiveTab('source');
		// The editor can only scroll once its panel is visible.
		requestAnimationFrame(() => sourceEditorRef.current?.reveal(xml, offset));
	}, [setActiveTab]);

	function openDefinition(xml: string, script: string, target?: Definition) {
		if (!target) {
			return false;
		}
		if ('uri' in target) {
			handleOpenInclude(target.uri);
			return true;
		}
		const own = analyzeFormCalls(script).symbols.find(symbol => symbol.name === target.path);
		if (own) {
			setJump({ script, cursor: own.start });
			return true;
		}
		for (const file of includes) {
			const symbol = file.symbols.find(entry => entry.name === target.path);
			if (symbol) {
				handleOpenInclude(file.specifier, symbol.line);
				return true;
			}
		}
		const found = locate(xml, target.path);
		if (found?.key) {
			setSelected([found.key]);
			setActiveTab('design');
		} else if (found) {
			showSource(xml, found.start);
		}
		return Boolean(found);
	}

	const openFromSource = (xml: string, position: number) =>
		openDefinition(xml, extractScriptBlock(xml)?.text ?? '', sourceDefinition(xml, position));
	const openFromScript = (script: string, position: number) =>
		openDefinition((designText ?? '').replace(/\r\n/g, '\n'), script, scriptDefinition(script, position));

	const sdkLabel = meta
		? `SDK ${meta.sdkVersion} (${metaSource === 'cache' ? '캐시' : '로드됨'})`
		: metaSource === 'loading'
			? 'SDK 불러오는 중...'
			: 'SDK 미설정';

	return (
		<div className="fnx-shell">
			<header className="fnx-tab-bar">
				<div className="fnx-tabs" ref={tabsRef} onWheel={event => {
					event.currentTarget.scrollLeft += event.deltaY;
				}}>
					{(doc?.isFdl || activeTab === 'design') && (
						<button
							type="button"
							className={activeTab === 'design' ? 'fnx-tab active' : 'fnx-tab'}
							onClick={() => setActiveTab('design')}
						>
							Design
						</button>
					)}
					<button
						type="button"
						className={`fnx-tab ${activeTab === 'script' ? 'active' : ''}`}
						onClick={() => setActiveTab('script')}
					>
						Script
					</button>
					<button
						type="button"
						className={`fnx-tab ${activeTab === 'source' ? 'active' : ''}`}
						onClick={() => setActiveTab('source')}
					>
						Source
					</button>
					<LinkTabButtons />
				</div>
				<div className="fnx-meta-bar">
					<span className="fnx-title">{doc ? doc.fileName : 'ForNexacroN'}</span>
					<span className="fnx-badge" data-testid="fdl-badge">
						{doc ? (doc.isFdl ? 'FDL' : 'XML') : '불러오는 중'}
					</span>
					{project?.formServiceUri && (
						<span className="fnx-pill" title={project.xprjPath}>{project.formServiceUri}</span>
					)}
					<button
						type="button"
						className="fnx-tool-btn"
						onClick={() => vscodeApi.postMessage({ type: 'openSetup' })}
						data-testid="sdk-status"
					>
						{sdkLabel}
					</button>
					{activeTab === 'script' && (
						<button
							type="button"
							className={`fnx-tool-btn ${apiPanelOpen ? 'active' : ''}`}
							onClick={toggleApiPanel}
						>
							JS API
						</button>
					)}
					{project?.formServiceUri && (
						<button
							type="button"
							className="fnx-tool-btn"
							disabled={build.status === 'building'}
							title={build.message ?? buildLabels[build.status]}
							onClick={() => vscodeApi.postMessage({ type: 'openQuickView' })}
						>
							QuickView · {buildLabels[build.status]}
						</button>
					)}
				</div>
			</header>

			{locked && (
				<div className="fnx-banner fnx-banner-warn">
					다른 프로그램이 파일을 잠가 저장할 수 없습니다. Nexacro Studio 등에서 이 화면을 닫고 다시 저장해 주세요. QuickView는 저장 전에도 사용할 수 있습니다.
				</div>
			)}

			{doc?.encodingWarning && (
				<div className="fnx-banner fnx-banner-warn" data-testid="encoding-banner">
					<span>{doc.encodingWarning}</span>
				</div>
			)}

			{activeTab === 'script' && doc?.scriptReadonlyReason && (
				<div className="fnx-banner fnx-banner-warn" data-testid="readonly-banner">
					<span>{doc.scriptReadonlyReason}</span>
				</div>
			)}

			{errorBanner && (
				<div className="fnx-banner fnx-banner-err" data-testid="error-banner">
					<span>{errorBanner}</span>
					<button type="button" className="fnx-mini-btn" onClick={() => setErrorBanner(undefined)}>
						닫기
					</button>
				</div>
			)}

			<LinkNotice />

			<main className="fnx-workspace">
				{!doc ? (
					<div className="fnx-loading">화면을 불러오고 있습니다...</div>
				) : (
					<>
						{activeTab === 'design' && (
							<DesignCanvas text={designText ?? doc.text} theme={theme} source={sourceEditorRef}
								onScript={setJump} onInclude={handleOpenInclude} onSource={showSource} />
						)}
						{/* 두 탭을 모두 마운트 상태로 유지해 탭 전환 시 Undo 기록과 대기 중인 편집 큐를 보존한다 */}
						<div className="fnx-tab-panel" hidden={activeTab !== 'source'}>
							<div className="fnx-editor-wrap">
								<CodeEditor
									mode="source"
									ref={sourceEditorRef}
									onDraft={setSourceDraft}
									value={doc.text}
									version={doc.version}
									jsVersion={doc.jsVersion}
									meta={meta}
									includes={includes}
									post={postMessage}
									onDefinition={openFromSource}
								/>
							</div>
						</div>
						<div className="fnx-tab-panel" hidden={activeTab !== 'script'}>
							<div className="fnx-script-split">
								<div className="fnx-editor-wrap">
									<CodeEditor
										ref={scriptEditorRef}
										mode="script"
										value={doc.scriptText}
										version={doc.version}
										readOnly={Boolean(doc.scriptReadonlyReason)}
										jsVersion={doc.jsVersion}
										meta={meta}
										includes={includes}
										post={postMessage}
										onDefinition={openFromScript}
									/>
								</div>
								{apiPanelOpen && (
									<JsApiPane
										meta={meta}
										includes={includes}
										onInsert={snippet => scriptEditorRef.current?.insertText(snippet)}
										onOpenInclude={handleOpenInclude}
									/>
								)}
							</div>
						</div>
						<LinkPanels post={postMessage} />
					</>
				)}
			</main>
		</div>
	);
}

const root = document.getElementById('root');
if (root) {
	createRoot(root).render(<App />);
}
