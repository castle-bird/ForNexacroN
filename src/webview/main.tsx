import { useCallback, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { ToExtension, ToWebview } from '../core/protocol';
import { CodeEditor, type CodeEditorHandle } from './editor/codeEditor';
import { useEditorStore } from './store';
import './style.css';
import { JsApiPane } from './ui/jsApiPane';

interface VsCodeApi {
	postMessage(message: ToExtension): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const vscodeApi = acquireVsCodeApi();

function App() {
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
	const setActiveTab = useEditorStore(s => s.setActiveTab);
	const toggleApiPanel = useEditorStore(s => s.toggleApiPanel);
	const setErrorBanner = useEditorStore(s => s.setErrorBanner);

	const scriptEditorRef = useRef<CodeEditorHandle | null>(null);
	const versionRef = useRef(0);
	const debounceTimerRef = useRef<number | undefined>(undefined);

	useEffect(() => {
		if (doc) {
			versionRef.current = doc.version;
		}
	}, [doc]);

	useEffect(() => {
		const onMessage = (event: MessageEvent<ToWebview>) => {
			const msg = event.data;
			if (!msg) {
				return;
			}
			if (msg.type === 'document') {
				versionRef.current = msg.version;
				setDocument(msg);
			} else if (msg.type === 'codeAck') {
				versionRef.current = msg.version;
				setErrorBanner(msg.ok ? undefined : msg.error);
			} else if (msg.type === 'metainfo') {
				setMeta(msg.meta, msg.source);
			} else if (msg.type === 'projectInfo') {
				setProject(msg.project);
			} else if (msg.type === 'includes') {
				setIncludes(msg.files);
			}
		};
		window.addEventListener('message', onMessage);
		vscodeApi.postMessage({ type: 'ready' });
		return () => {
			window.removeEventListener('message', onMessage);
			if (debounceTimerRef.current !== undefined) {
				window.clearTimeout(debounceTimerRef.current);
			}
		};
	}, [setDocument, setErrorBanner, setIncludes, setMeta, setProject]);

	const sendCodeChange = useCallback((target: 'source' | 'script', nextText: string) => {
		if (debounceTimerRef.current !== undefined) {
			window.clearTimeout(debounceTimerRef.current);
		}
		debounceTimerRef.current = window.setTimeout(() => {
			vscodeApi.postMessage({
				type: 'setCode',
				target,
				version: versionRef.current,
				text: nextText,
			});
		}, 120);
	}, []);

	const handleOpenInclude = useCallback((specifier: string, line?: number) => {
		vscodeApi.postMessage({ type: 'openInclude', specifier, line });
	}, []);

	const sdkLabel = meta
		? `SDK ${meta.sdkVersion} (${metaSource === 'cache' ? '캐시' : '로드됨'})`
		: metaSource === 'loading'
			? 'SDK 불러오는 중...'
			: 'SDK 미설정';

	return (
		<div className="fnx-shell">
			<header className="fnx-tab-bar">
				<div className="fnx-tabs">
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
				</div>
			</header>

			{doc?.encodingWarning && (
				<div className="fnx-banner fnx-banner-warn">
					<span>{doc.encodingWarning}</span>
					<button type="button" className="fnx-mini-btn" onClick={() => vscodeApi.postMessage({ type: 'convertUtf8' })}>
						UTF-8로 변환
					</button>
				</div>
			)}

			{errorBanner && (
				<div className="fnx-banner fnx-banner-err">
					<span>{errorBanner}</span>
					<button type="button" className="fnx-mini-btn" onClick={() => setErrorBanner(undefined)}>
						닫기
					</button>
				</div>
			)}

			<main className="fnx-workspace">
				{!doc ? (
					<div className="fnx-loading">화면을 불러오고 있습니다...</div>
				) : activeTab === 'source' ? (
					<div className="fnx-editor-wrap">
						<CodeEditor
							key="source"
							mode="source"
							value={doc.text}
							jsVersion={doc.jsVersion}
							meta={meta}
							includes={includes}
							onChange={next => sendCodeChange('source', next)}
							onOpenInclude={handleOpenInclude}
						/>
					</div>
				) : (
					<div className="fnx-script-split">
						<div className="fnx-editor-wrap">
							<CodeEditor
								key="script"
								ref={scriptEditorRef}
								mode="script"
								value={doc.scriptText}
								jsVersion={doc.jsVersion}
								meta={meta}
								includes={includes}
								onChange={next => sendCodeChange('script', next)}
								onOpenInclude={handleOpenInclude}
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
				)}
			</main>
		</div>
	);
}

const root = document.getElementById('root');
if (root) {
	createRoot(root).render(<App />);
}
