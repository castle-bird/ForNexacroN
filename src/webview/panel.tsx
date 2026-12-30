import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@vscode/codicons/dist/codicon.css';
import './styles/base.css';
import './styles/panel.css';
import {
	readPanelSetting, type FromPanel, type GenerateState, type PanelSettings, type PanelState, type PathState, type ToPanel,
} from '../core/panelProtocol';
import { BackendSection, GenerateSection, OptionsSection, PathsSection, WrappersSection } from './panelSections';

declare function acquireVsCodeApi(): {
	postMessage(message: FromPanel): void;
	getState(): { closed?: string[] } | undefined;
	setState(state: { closed: string[] }): void;
};

const api = acquireVsCodeApi();
const send = (message: FromPanel) => api.postMessage(message);

/** 저장이 끝나기 전에도 입력한 값을 보여 준다. 확장이 보내는 상태가 곧 이것을 덮는다. */
function withSetting<K extends keyof PanelSettings>(state: PanelState, key: K, value: PanelSettings[K]): PanelState {
	const checking: PathState = { status: 'checking' };
	return {
		...state,
		settings: { ...state.settings, [key]: readPanelSetting(key, value) },
		...key === 'toolsPath' && { tools: checking },
		...key === 'sdkPath' && { sdk: checking },
		...key === 'generatePath' && { output: checking },
	};
}

function App() {
	const [state, setState] = useState<PanelState>();
	const [generate, setGenerate] = useState<GenerateState>({ status: 'idle' });
	const [closed, setClosed] = useState<readonly string[]>(() => api.getState()?.closed ?? []);

	useEffect(() => {
		const onMessage = ({ data }: MessageEvent<ToPanel>) => {
			if (data.type === 'state') {
				setState(data.state);
			} else if (data.type === 'generate') {
				setGenerate(data.state);
			}
		};
		window.addEventListener('message', onMessage);
		send({ type: 'ready' });
		return () => window.removeEventListener('message', onMessage);
	}, []);

	if (!state) {
		return <p className="panel-loading" role="status">
			<span className="codicon codicon-loading codicon-modifier-spin" aria-hidden="true" />불러오는 중
		</p>;
	}

	const set = <K extends keyof PanelSettings>(key: K, value: PanelSettings[K]) => {
		setState(current => current && withSetting(current, key, value));
		send({ type: 'set', key, value });
	};
	const fold = (id: string) => ({
		open: !closed.includes(id),
		onToggle: () => {
			const next = closed.includes(id) ? closed.filter(item => item !== id) : [...closed, id];
			setClosed(next);
			api.setState({ closed: next });
		},
	});
	return <main className="panel">
		{!state.projects.length && <p className="panel-notice">
			<span className="codicon codicon-info" aria-hidden="true" />
			<span>작업 영역에서 .xprj 프로젝트를 찾지 못했습니다. Tools와 SDK 경로는 지금 설정할 수 있습니다.</span>
		</p>}
		<PathsSection {...fold('paths')} state={state} set={set} send={send} />
		<GenerateSection {...fold('generate')} state={state} generate={generate} set={set} send={send} />
		<OptionsSection {...fold('options')} settings={state.settings} set={set} />
		<BackendSection {...fold('backend')} settings={state.settings} set={set} send={send} />
		<WrappersSection {...fold('wrappers')} settings={state.settings} set={set} />
		<footer className="panel-actions">
			<button type="button" className="panel-link" onClick={() => send({ type: 'run', action: 'rediscover' })}>
				<span className="codicon codicon-refresh" aria-hidden="true" />경로 다시 탐색
			</button>
			<button type="button" className="panel-link" title="SDK 메타정보 캐시를 지우고 다시 읽습니다." onClick={() => send({ type: 'run', action: 'clearCache' })}>
				<span className="codicon codicon-trash" aria-hidden="true" />SDK 캐시 초기화
			</button>
			<button type="button" className="panel-link" onClick={() => send({ type: 'run', action: 'openSettings' })}>
				<span className="codicon codicon-settings-gear" aria-hidden="true" />settings.json 열기
			</button>
		</footer>
	</main>;
}

createRoot(document.getElementById('root')!).render(<App />);
