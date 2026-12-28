import type { SdkMetaIndex } from './metainfoTypes';

export type JsVersion = 'es5' | 'es2015';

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

export interface ProjectSummary {
	projectName: string;
	xprjPath: string;
	screenIds: string[];
	servicePrefixes: string[];
	globalDatasets: string[];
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
	isFdl: boolean;
	jsVersion: JsVersion;
	encodingWarning?: string;
}

interface CodeAckPayload {
	type: 'codeAck';
	target: 'source' | 'script';
	ok: boolean;
	version: number;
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
	| DocumentPayload
	| CodeAckPayload
	| MetaInfoPayload
	| ProjectInfoPayload
	| IncludesPayload;

export type ToExtension =
	| { type: 'ready' }
	| { type: 'setCode'; target: 'source' | 'script'; version: number; text: string }
	| { type: 'openInclude'; specifier: string; line?: number }
	| { type: 'openSetup' }
	| { type: 'convertUtf8' };
