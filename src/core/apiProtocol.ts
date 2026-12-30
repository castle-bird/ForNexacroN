import type { ApiConfig, ApiCookie, ApiRequest, ApiResponse, SavedRequest } from './apiTest';

export type ApiToExtension =
	| { type: 'apiLoad' }
	| { type: 'apiSend'; id: number; request: ApiRequest }
	| { type: 'apiCancel'; id: number }
	| { type: 'apiSaveConfig'; config: ApiConfig }
	| { type: 'apiSaveRequests'; requests: SavedRequest[] }
	| { type: 'apiSaveShared'; requests: SavedRequest[] }
	| { type: 'apiSaveEdits'; edits: Record<string, ApiRequest> }
	| { type: 'apiSetCookies'; add?: ApiCookie[]; remove?: ApiCookie[]; clear?: boolean }
	| { type: 'apiOpenFull'; path: string };

export type ApiToWebview =
	| { type: 'apiConfig'; config: ApiConfig }
	| { type: 'apiRequests'; requests: SavedRequest[] }
	| { type: 'apiShared'; requests: SavedRequest[] }
	| { type: 'apiEdits'; edits: Record<string, ApiRequest> }
	| { type: 'apiCookies'; cookies: ApiCookie[] }
	| { type: 'apiResponse'; id: number; response?: ApiResponse; error?: string };
