import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import type * as vscode from 'vscode';
import {
	activeEnv, readConfig, readRequest, readRequests, resolveRequest,
	type ApiConfig, type ApiCookie, type ApiRequest, type SavedRequest,
} from '../core/apiTest';
import { cookieHeader, readCookies, storeCookies, updateCookies } from '../core/apiCookies';
import { errorMessage } from '../core/errors';
import type { ApiToExtension, ApiToWebview } from '../core/apiProtocol';
import { executeRequest } from './apiHttp';

type ToastMessage = { type: 'toast'; message: string; error?: boolean };
export type ApiTestMessage = ApiToExtension;

const SECRET_ID_KEY = 'for-nexacro-n.apiTest.secretId';
const FULL_DIR = path.join(os.tmpdir(), 'for-nexacro-n-api');

function newFullFile(type: string): string {
	fs.mkdirSync(FULL_DIR, { recursive: true, mode: 0o700 });
	const old = Date.now() - 24 * 60 * 60 * 1000;
	for (const name of fs.readdirSync(FULL_DIR)) {
		if (!/^response-[0-9a-f-]+\.(json|html|xml|txt|bin)$/.test(name)) { continue; }
		const file = path.join(FULL_DIR, name);
		try {
			const stat = fs.lstatSync(file);
			if (stat.isFile() && stat.mtimeMs < old) { fs.rmSync(file); }
		} catch { /* 다른 창에서 정리했거나 사용 중 */ }
	}
	const ext = /json/i.test(type) ? 'json' : /html/i.test(type) ? 'html' : /xml/i.test(type) ? 'xml'
		: /octet-stream/i.test(type) ? 'bin' : 'txt';
	return path.join(FULL_DIR, 'response-' + randomUUID() + '.' + ext);
}

let store: { workspace: vscode.Memento; secrets: vscode.SecretStorage } | undefined;
const sessions = new Set<ApiTestSession>();
let jar: ApiCookie[] = [];
let secretId: Promise<string> | undefined;
let saving: Promise<unknown> = Promise.resolve();

export function registerApiTest(context: Pick<vscode.ExtensionContext, 'workspaceState' | 'secrets'>): void {
	store = { workspace: context.workspaceState, secrets: context.secrets };
	secretId = undefined;
}

/** 저장은 차례로(빠르게 연달아 바꿔도 옛 내용이 새 내용을 덮지 않게) */
function queued<T>(job: () => Promise<T>): Promise<T> {
	const next = saving.then(job);
	saving = next.catch(() => undefined);
	return next;
}

const everyone = (msg: ApiToWebview) => sessions.forEach(s => void s.post(msg));
const onScreen = (screen: string, msg: ApiToWebview) => sessions.forEach(s => { if (s.screen === screen) { void s.post(msg); } });

const secretKey = () => (secretId ??= (async () => {
	let id = store!.workspace.get<string>(SECRET_ID_KEY);
	if (!id) {
		id = randomUUID();
		await store!.workspace.update(SECRET_ID_KEY, id);
	}
	return `for-nexacro-n.apiTest.secrets.${id}`;
})().catch((error: unknown) => { secretId = undefined; throw error; }));

const parseJson = (raw: string): unknown => { try { return JSON.parse(raw); } catch { return undefined; } };

async function loadConfig(): Promise<ApiConfig> {
	if (!store) { return readConfig(undefined); }
	return readConfig(parseJson(await store.secrets.get(`${await secretKey()}.config`) ?? ''));
}

async function saveConfig(value: unknown): Promise<ApiConfig> {
	const config = readConfig(value);
	if (store) { await store.secrets.store(`${await secretKey()}.config`, JSON.stringify(config)); }
	return config;
}

const screenKey = async (screen: string) => `${await secretKey()}.screen.${createHash('sha256').update(screen).digest('hex')}`;

async function loadScreenRequests(screen: string): Promise<SavedRequest[]> {
	if (!store) { return []; }
	const saved = await store.secrets.get(await screenKey(screen));
	return saved === undefined ? [] : readRequests(parseJson(saved));
}

async function loadShared(): Promise<SavedRequest[]> {
	if (!store) { return []; }
	const saved = await store.secrets.get(`${await secretKey()}.shared`);
	return saved === undefined ? [] : readRequests(parseJson(saved));
}

async function saveShared(requests: SavedRequest[]): Promise<void> {
	if (!store) { return; }
	const key = `${await secretKey()}.shared`;
	if (requests.length) { await store.secrets.store(key, JSON.stringify(requests)); } else { await store.secrets.delete(key); }
}

async function loadEdits(screen: string): Promise<Record<string, ApiRequest>> {
	if (!store) { return {}; }
	const saved = await store.secrets.get(`${await screenKey(screen)}.edits`);
	return saved === undefined ? {} : readEdits(parseJson(saved));
}

async function saveEdits(screen: string, edits: Record<string, ApiRequest>): Promise<void> {
	if (!store) { return; }
	const key = `${await screenKey(screen)}.edits`;
	if (Object.keys(edits).length) { await store.secrets.store(key, JSON.stringify(edits)); } else { await store.secrets.delete(key); }
}

/** 저장 값은 사람이 고쳤거나 옛 모양일 수 있다 */
function readEdits(v: unknown): Record<string, ApiRequest> {
	const out: Record<string, ApiRequest> = Object.create(null);
	if (v && typeof v === 'object' && !Array.isArray(v)) {
		for (const [id, r] of Object.entries(v)) { if (id) { out[id] = readRequest(r); } }
	}
	return out;
}

async function saveScreenRequests(screen: string, requests: SavedRequest[]): Promise<void> {
	if (!store) { return; }
	const key = await screenKey(screen);
	if (requests.length) { await store.secrets.store(key, JSON.stringify(requests)); } else { await store.secrets.delete(key); }
}

/** 화면(웹뷰 패널) 하나의 API 탭 메시지 처리. ScreenSession이 만들고 버린다 */
export class ApiTestSession {
	private readonly fullFiles = new Set<string>();
	private readonly running = new Map<number, AbortController>();
	private disposed = false;

	constructor(readonly screen: string, readonly post: (msg: ApiToWebview | ToastMessage) => Thenable<unknown>, private readonly openFile?: (file: string) => void) {
		sessions.add(this);
	}

	/** 처리한 메시지면 true */
	handle(msg: ApiToExtension | { type: string }): msg is ApiTestMessage {
		const api = msg as ApiToExtension;
		switch (api.type) {
			case 'apiLoad': void this.load().catch(e => this.fail('API 테스트 불러오기', e)); return true;
			case 'apiSend':
				if (!this.disposed && Number.isSafeInteger(api.id) && api.id >= 0 && !this.running.has(api.id)) {
					void this.send(api.id, readRequest(api.request)).catch(e => this.fail('응답 표시', e));
				}
				return true;
			case 'apiCancel': this.running.get(api.id)?.abort(); return true;
			case 'apiSaveConfig':
				void queued(() => saveConfig(api.config)).then(config => everyone({ type: 'apiConfig', config }), e => this.fail('환경 변수 저장', e));
				return true;
			case 'apiSaveRequests': {
				const requests = readRequests(api.requests);
				void queued(() => saveScreenRequests(this.screen, requests)).then(() => onScreen(this.screen, { type: 'apiRequests', requests }), e => this.fail('요청 저장', e));
				return true;
			}
			case 'apiSaveShared': {
				const requests = readRequests(api.requests);
				void queued(() => saveShared(requests)).then(() => everyone({ type: 'apiShared', requests }), e => this.fail('공용 요청 저장', e));
				return true;
			}
			case 'apiSaveEdits': {
				const edits = readEdits(api.edits);
				void queued(() => saveEdits(this.screen, edits)).catch(e => this.fail('요청 초안 저장', e));
				return true;
			}
			case 'apiOpenFull':
				if (typeof api.path === 'string' && this.fullFiles.has(api.path)) { this.openFile?.(api.path); }
				return true;
			case 'apiSetCookies':
				setJar(api.clear === true ? [] : updateCookies(jar, readCookies(api.add), readCookies(api.remove), Date.now()));
				return true;
			default: return false;
		}
	}

	private fail(what: string, e: unknown) {
		if (!this.disposed) { void this.post({ type: 'toast', message: `${what}에 실패했습니다: ${errorMessage(e)}` }); }
	}

	private async load() {
		const [config, requests, shared, edits] = await queued(async () => [await loadConfig(), await loadScreenRequests(this.screen), await loadShared(), await loadEdits(this.screen)] as const);
		if (this.disposed) { return; }
		await this.post({ type: 'apiConfig', config });
		await this.post({ type: 'apiRequests', requests });
		await this.post({ type: 'apiShared', requests: shared });
		await this.post({ type: 'apiEdits', edits });
		await this.post({ type: 'apiCookies', cookies: jar });
	}

	private async send(id: number, request: ApiRequest) {
		const controller = new AbortController();
		this.running.set(id, controller);
		try {
			const config = await queued(loadConfig);
			controller.signal.throwIfAborted();
			const resolved = resolveRequest(request, activeEnv(config));
			if (resolved.missing.length) { throw new Error(`환경에 없는 변수: ${resolved.missing.join(', ')}`); }
			const response = await executeRequest(resolved, {
				insecure: request.insecure === true, timeoutMs: config.timeoutMs, signal: controller.signal, fullFile: newFullFile,
				cookies: { header: (url, explicit) => cookieHeader(jar, url, Date.now(), explicit), store: (setCookies, url) => setJar(storeCookies(jar, setCookies, url, Date.now())) },
			});
			if (this.disposed) { return; }
			if (response.fullFile) { this.fullFiles.add(response.fullFile); }
			await this.post({ type: 'apiResponse', id, response });
		} catch (e) {
			if (this.disposed) { return; }
			await this.post({ type: 'apiResponse', id, error: errorMessage(e) });
		} finally {
			this.running.delete(id);
		}
	}

	dispose(): void {
		this.disposed = true;
		sessions.delete(this);
		this.running.forEach(c => c.abort());
		this.running.clear();
	}
}

function setJar(next: ApiCookie[]) {
	if (JSON.stringify(next) === JSON.stringify(jar)) { return; }
	jar = next;
	everyone({ type: 'apiCookies', cookies: jar });
}
