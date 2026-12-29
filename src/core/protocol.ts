import type { LinkToExtension, LinkToWebview } from './links';
import type { SdkMetaIndex } from './metainfoTypes';
import type { ViewSettings } from './viewSettings';
import type { XcssFile } from './xcss';

export type JsVersion = 'es5' | 'es2015';
export type BuildStatus = 'idle' | 'building' | 'ready' | 'failed' | 'blocked';

export interface IncludedScriptInfo {
	specifier: string;
	resolvedPath?: string;
	symbols: Array<{
		name: string;
		params: string[];
		doc: string;
		line: number;
	}>;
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

export type ToWebview =
	| LinkToWebview
	| { type: 'fileLock'; locked: boolean }
	| { type: 'designTheme'; css?: string }
	| { type: 'styles'; files: XcssFile[] }
	| { type: 'viewSettings'; values: ViewSettings }
	| DocumentPayload
	| CodeAckPayload
	| MetaInfoPayload
	| ProjectInfoPayload
	| IncludesPayload
	| { type: 'buildStatus'; status: BuildStatus; message?: string };

export type ToExtension =
	| LinkToExtension
	| { type: 'ready' }
	| { type: 'setCode'; requestId: number; target: 'source' | 'script'; version: number; text: string }
	| { type: 'openInclude'; specifier: string; line?: number }
	| { type: 'openQuickView' }
	| { type: 'setViewSettings'; values: Partial<ViewSettings> }
	| { type: 'openSetup' };
