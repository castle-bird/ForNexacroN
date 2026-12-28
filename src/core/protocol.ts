export interface DocumentPayload {
	type: 'document';
	version: number;
	fileName: string;
	text: string;
	isFdl: boolean;
}

export type ToWebview = DocumentPayload;

export type ToExtension =
	| { type: 'ready' };
