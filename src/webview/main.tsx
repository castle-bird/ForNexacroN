import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import type { ToExtension, ToWebview } from '../core/protocol';
import { useEditorStore } from './store';
import './style.css';

interface VsCodeApi {
	postMessage(message: ToExtension): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const vscodeApi = acquireVsCodeApi();

function App() {
	const doc = useEditorStore(state => state.doc);
	const setDocument = useEditorStore(state => state.setDocument);

	useEffect(() => {
		const onMessage = (event: MessageEvent<ToWebview>) => {
			if (event.data?.type === 'document') {
				setDocument(event.data);
			}
		};
		window.addEventListener('message', onMessage);
		vscodeApi.postMessage({ type: 'ready' });
		return () => window.removeEventListener('message', onMessage);
	}, [setDocument]);

	return (
		<div className="fnx-shell">
			<header className="fnx-header">
				<span className="fnx-title">{doc ? doc.fileName : 'ForNexacroN'}</span>
				<span className="fnx-badge" data-testid="fdl-badge">
					{doc ? (doc.isFdl ? 'FDL' : 'XML') : '불러오는 중'}
				</span>
			</header>
			<main className="fnx-body">
				<pre className="fnx-source" data-testid="source-preview">
					{doc ? doc.text : '화면을 불러오고 있습니다...'}
				</pre>
			</main>
		</div>
	);
}

const root = document.getElementById('root');
if (root) {
	createRoot(root).render(<App />);
}
