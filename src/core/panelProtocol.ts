// 사이드바 패널(webview/panel.tsx)과 확장 호스트(vscode/projectPanel.ts)가 주고받는 메시지와 설정 값 규칙
import type { TransactionWrapperConfig } from './calls';
import { readSqlDialect, type SqlDialect } from './codeOptions';
import type { JsVersion } from './protocol';

export const META_LANGUAGES = ['KOR', 'ENG', 'JPN'] as const;
export const JS_VERSIONS = ['es2015', 'es5'] as const satisfies readonly JsVersion[];
/** transaction 래퍼에서 인자 순서를 나타내는 칸 */
export const WRAPPER_ARGS = ['svcId', 'url', 'inDs', 'outDs', 'args', 'callback'] as const;

export interface PanelSettings {
	toolsPath: string;
	sdkPath: string;
	generatePath: string;
	autoGenerateOnSave: boolean;
	jsVersion: JsVersion;
	metaLanguage: typeof META_LANGUAGES[number];
	sqlDialect: SqlDialect;
	backendRoots: string[];
	quickViewProxyOrigins: string[];
	transactionWrappers: TransactionWrapperConfig[];
}

export type FolderSetting = 'toolsPath' | 'sdkPath' | 'generatePath' | 'backendRoots';

/** 사용자(PC)마다 다른 값. 나머지는 작업 영역 설정에 저장한다. */
export const USER_SETTINGS: ReadonlySet<keyof PanelSettings> = new Set(['toolsPath', 'sdkPath', 'quickViewProxyOrigins']);

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const list = (value: unknown) => Array.isArray(value) ? value as unknown[] : [];

const readers: { [K in keyof PanelSettings]: (value: unknown) => PanelSettings[K] } = {
	toolsPath: text,
	sdkPath: text,
	generatePath: text,
	autoGenerateOnSave: value => value === true,
	jsVersion: value => value === 'es5' ? 'es5' : 'es2015',
	metaLanguage: value => META_LANGUAGES.find(item => item === value) ?? 'KOR',
	sqlDialect: readSqlDialect,
	backendRoots: value => list(value).map(text).filter(Boolean),
	quickViewProxyOrigins: value => list(value).map(text).filter(Boolean),
	transactionWrappers: value => list(value).flatMap(readWrapper),
};

/** 설정 파일이나 패널에서 온 값을 그 설정에 맞는 형식으로 읽는다. */
export function readPanelSetting<K extends keyof PanelSettings>(key: K, value: unknown): PanelSettings[K] {
	return readers[key](value);
}

export const isPanelSetting = (key: unknown): key is keyof PanelSettings => typeof key === 'string' && Object.hasOwn(readers, key);

export function readPanelSettings(get: (key: keyof PanelSettings) => unknown): PanelSettings {
	return Object.fromEntries(Object.keys(readers).map(key => {
		const setting = key as keyof PanelSettings;
		return [setting, readPanelSetting(setting, get(setting))];
	})) as unknown as PanelSettings;
}

/** 패널이 모르는 속성은 그대로 두고, 이름이 없는 항목만 뺀다. */
function readWrapper(value: unknown): TransactionWrapperConfig[] {
	const wrapper = { ...value as TransactionWrapperConfig };
	if (!text(wrapper.name)) {
		return [];
	}
	wrapper.name = wrapper.name.trim();
	for (const key of WRAPPER_ARGS) {
		if (!Number.isInteger(wrapper[key]) || wrapper[key]! < 0) {
			delete (wrapper as Partial<TransactionWrapperConfig>)[key];
		}
	}
	return [wrapper];
}

/** QuickView 프록시가 쓸 수 있는 출처(`https://api.example.com`). 경로는 버리고, HTTP(S)가 아니면 undefined */
export function proxyOrigin(value: string): string | undefined {
	try {
		const url = new URL(value.trim());
		return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.origin : undefined;
	} catch {
		return undefined;
	}
}

export interface PathState {
	/** checking은 저장한 뒤 다시 찾는 동안 패널만 쓴다 */
	status: 'ok' | 'warning' | 'missing' | 'checking';
	/** 실제로 쓰는 절대 경로 */
	resolved?: string;
	/** SDK 버전 등 경로 옆에 보일 값 */
	detail?: string;
	problem?: string;
}

export interface PanelState {
	/** 이 환경에서 Generate를 쓸 수 없는 이유 */
	blocked?: string;
	projects: { path: string; label: string }[];
	project?: string;
	/** 편집기에 열려 있는 `.xfdl`/`.xjs`/`.xcss` 이름 */
	activeFile?: string;
	tools: PathState;
	sdk: PathState;
	output: PathState;
	settings: PanelSettings;
}

export interface GenerateState {
	status: 'idle' | 'building' | 'done' | 'failed';
	message?: string;
	/** 끝난 시각(epoch ms) */
	finishedAt?: number;
}

export type ToPanel =
	| { type: 'state'; state: PanelState }
	| { type: 'generate'; state: GenerateState };

export type FromPanel =
	| { type: 'ready' }
	| { type: 'set'; key: keyof PanelSettings; value: unknown }
	/** index: backendRoots에서 바꿀 줄. 목록 길이와 같으면 추가 */
	| { type: 'browse'; key: FolderSetting; index?: number }
	| { type: 'selectProject'; path: string }
	| { type: 'run'; action: PanelAction };

export type PanelAction = 'generateCurrent' | 'generateAll' | 'rediscover' | 'clearCache' | 'openSettings';
