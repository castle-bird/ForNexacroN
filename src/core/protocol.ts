import type { ApiToExtension, ApiToWebview } from './apiProtocol';
import type { LinkToExtension, LinkToWebview } from './links';
import type { SdkMetaIndex } from './metainfoTypes';
import type { TablesToExtension, TablesToWebview } from './tablesProtocol';
import type { ViewSettings } from './viewSettings';
import type { TransactionWrapper } from './wrappers';
import type { XcssFile } from './xcss';

export type JsVersion = 'es5' | 'es2015';
export type BuildStatus = 'idle' | 'building' | 'ready' | 'failed' | 'blocked';

export interface IncludedScriptInfo {
	specifier: string;
	resolvedPath?: string;
	symbols: ScriptSymbolInfo[];
}

export interface ScriptSymbolInfo {
	name: string;
	params: string[];
	/** JSDoc 전체 */
	doc: string;
	line: number;
	/** `this.` 없이 부르는 전역 함수 */
	global?: boolean;
}

export interface DatasetSummary {
	id: string;
	columns: string[];
}

export interface ProjectSummary {
	projectName: string;
	xprjPath: string;
	screenIds: string[];
	servicePrefixes: string[];
	/** Service prefix -> URL mapping from typedefinition.xml (e.g. svc -> http://localhost:8080/api/). */
	serviceUrls?: Record<string, string>;
	globalDatasets: DatasetSummary[];
	/** Component types registered in typedefinition.xml. */
	components: string[];
	formServiceUri?: string;
	sdkVersion?: string;
	toolsFound: boolean;
	sdkFound: boolean;
}

export interface DocumentPayload {
	type: 'document';
	version: number;
	fileName: string;
	text: string;
	scriptText: string;
	hasScriptBlock: boolean;
	scriptReadonlyReason?: string;
	isFdl: boolean;
	jsVersion: JsVersion;
	encodingWarning?: string;
}

type CodeAckReason = 'validation' | 'conflict' | 'applyFailed';

interface CodeAckPayload {
	type: 'codeAck';
	requestId: number;
	target: 'source' | 'script';
	ok: boolean;
	version: number;
	reason?: CodeAckReason;
	error?: string;
}

interface MetaInfoPayload {
	type: 'metainfo';
	meta?: SdkMetaIndex;
	source: 'cache' | 'parsed' | 'missing';
}

interface ProjectInfoPayload {
	type: 'projectInfo';
	project?: ProjectSummary;
}

interface IncludesPayload {
	type: 'includes';
	files: IncludedScriptInfo[];
}

interface TransactionWrappersPayload {
	type: 'transactionWrappers';
	wrappers: TransactionWrapper[];
}

export interface SignatureInfo {
	label: string;
	params: [number, number][];
	active?: number;
	doc?: string;
	paramDoc?: string;
	index: number;
	count: number;
}

export type EditorTarget = 'source' | 'script' | number;

export type ToWebview =
	| { type: 'formatted'; id: number; text?: string; error?: string }
	| ({ type: 'codeTheme' } & import('./codeTheme').CodeThemeState)
	| { type: 'gitRefresh' }
	| { type: 'gitBase'; target: EditorTarget; text?: string }
	| { type: 'gitBlame'; target: EditorTarget; id: number; blame?: import('./blame').Blame }
	| { type: 'gotoSymbol' | 'formatKey' }
	| ApiToWebview
	| LinkToWebview
	| TablesToWebview
	| { type: 'fileLock'; locked: boolean }
	| { type: 'designTheme'; css?: string }
	| { type: 'styles'; files: XcssFile[] }
	| { type: 'designImages'; images: Record<string, string> }
	| { type: 'viewSettings'; values: ViewSettings }
	| DocumentPayload
	| CodeAckPayload
	| MetaInfoPayload
	| ProjectInfoPayload
	| IncludesPayload
	| TransactionWrappersPayload
	| { type: 'buildStatus'; status: BuildStatus; message?: string }
	| { type: 'toast'; message: string; error?: boolean }
	/** Answer to `paste`. Without a clip the clipboard holds something else. */
	| { type: 'clip'; clip?: string };

/** Entries of the settings menu that VS Code shows: pickers, the setup and its own settings. */
export type SettingItem = 'setup' | 'codeTheme' | 'importCodeTheme' | 'themeColors' | 'sqlDialect' | 'all';

export type ToExtension =
	| { type: 'format'; target: EditorTarget; id: number; text: string }
	| { type: 'openSetting'; item: SettingItem }
	| ({ type: 'saveThemeCustomizations' } & Pick<import('./codeTheme').CodeThemeState, 'common' | 'own'>)
	| { type: 'gitBase'; target: EditorTarget }
	| { type: 'gitBlame'; target: EditorTarget; id: number }
	| ApiToExtension
	| LinkToExtension
	| TablesToExtension
	| { type: 'ready' }
	| { type: 'setCode'; requestId: number; target: 'source' | 'script'; version: number; text: string }
	| { type: 'openInclude'; specifier: string; line?: number }
	/** `text` is for other programs. `clip` is what a screen needs to paste it, and the host does not read it. */
	| { type: 'copy'; text: string; clip: string }
	| { type: 'paste' }
	| { type: 'openQuickView' }
	/** Mouse back and forward past the ends of the tab history move through the history of VS Code. */
	| { type: 'navigate'; back: boolean }
	| { type: 'setViewSettings'; values: Partial<ViewSettings> };
