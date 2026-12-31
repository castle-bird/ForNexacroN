import { format } from 'jsonc-parser';
import { prettySsv } from './ssv';

export const API_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
export const BODY_MODES = ['none', 'ssv', 'platform-xml', 'nexacro-json', 'json', 'xml', 'form', 'raw'] as const;
export type BodyMode = typeof BODY_MODES[number];
/** 화면에 보여 줄 응답 본문 한도. 넘으면 앞부분만 보여 주고 전체는 임시 파일(ApiResponse.fullFile)로 */
export const MAX_BODY_BYTES = 20 * 1024 * 1024;

export interface KeyValue { key: string; value: string; enabled: boolean }
/** 화면에서 쓰는 요청. URL·헤더·본문에 {{변수}}가 남아 있고 보낼 때 푼다. cookie: 직접 넣은 Cookie(있으면 Cookie Jar 대신) */
export interface ApiRequest { method: string; url: string; headers: KeyValue[]; bodyMode: BodyMode; body: string; form: KeyValue[]; cookie: string; insecure?: boolean }
export interface SavedRequest extends ApiRequest { id: string; name: string }
/** secret: 값은 VS Code 보안 저장소(SecretStorage)에만 둔다 */
interface ApiVariable { key: string; value: string; secret?: boolean }
/** 환경: {{변수}} 값과 모든 요청에 붙는 공통 헤더 */
export interface ApiEnvironment { name: string; variables: ApiVariable[]; headers: KeyValue[] }
/** 작업 공간 공통 설정(환경 변수·공통 헤더·대기 시간) */
export interface ApiConfig { environments: ApiEnvironment[]; active: string; timeoutMs: number }
/** expires: 만료 시각(ms). 없으면 세션 쿠키. hostOnly: Domain 속성 없이 받아 그 호스트에만 보냄 */
export interface ApiCookie { name: string; value: string; domain: string; path: string; hostOnly: boolean; secure: boolean; httpOnly: boolean; expires?: number }
/** size: 받은 본문 바이트(압축 해제 후). truncated: MAX_BODY_BYTES를 넘어 앞부분만. fullFile: 그때 전체 본문을 받아 둔 임시 파일. binary: 글자가 아닌 본문이라 body가 비어 있음 */
export interface ApiResponse {
	status: number; statusText: string; url: string; headers: [string, string][]; setCookies: { header: string; url: string }[];
	body: string; size: number; truncated: boolean; fullFile?: string; binary: boolean; timeMs: number; redirects: number;
}
/** 변수를 풀어 보낼 준비를 마친 요청. missing: 값이 없는 변수 이름 */
export interface ResolvedRequest { method: string; url: string; headers: [string, string][]; body?: string; cookie?: string; missing: string[] }

export const emptyRequest = (): ApiRequest => ({ method: 'GET', url: '{{baseUrl}}/', headers: [], bodyMode: 'none', body: '', form: [], cookie: '' });

const defaultConfig = (): ApiConfig => ({
	environments: [
		{ name: 'local', variables: [{ key: 'baseUrl', value: 'http://localhost:8080' }], headers: [] },
		{ name: 'dev', variables: [{ key: 'baseUrl', value: '' }], headers: [] },
	],
	active: 'local', timeoutMs: 30000,
});

// ---- 저장 값 읽기(사람이 고치거나 옛 모양일 수 있다) ----

export const str = (v: unknown) => typeof v === 'string' ? v : '';
export const list = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
export const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' ? v as Record<string, unknown> : {};
const readKv = (v: unknown): KeyValue[] => list(v).map(obj).map(r => ({ key: str(r.key), value: str(r.value), enabled: r.enabled !== false }));

export function readRequest(v: unknown): ApiRequest {
	const r = obj(v);
	const mode = BODY_MODES.find(m => m === r.bodyMode) ?? 'none';
	return {
		method: str(r.method).toUpperCase() || 'GET', url: str(r.url), headers: readKv(r.headers), bodyMode: mode, body: str(r.body), form: readKv(r.form), cookie: str(r.cookie),
		...typeof r.insecure === 'boolean' && { insecure: r.insecure },
	};
}

export const readRequests = (v: unknown): SavedRequest[] => list(v).map(obj).filter(r => typeof r.id === 'string' && r.id)
	.map(r => ({ ...readRequest(r), id: r.id as string, name: str(r.name) || '요청' }));

export function readConfig(v: unknown): ApiConfig {
	const c = obj(v), fallback = defaultConfig();
	const environments = list(c.environments).map(obj).filter(e => str(e.name)).map(e => ({
		name: str(e.name),
		variables: list(e.variables).map(obj).filter(x => str(x.key)).map(x => ({ key: str(x.key), value: str(x.value), ...x.secret === true && { secret: true } })),
		headers: readKv(e.headers),
	}));
	const envs = environments.length ? environments : fallback.environments;
	const timeout = typeof c.timeoutMs === 'number' && c.timeoutMs >= 1000 ? Math.min(Math.round(c.timeoutMs), 600000) : fallback.timeoutMs;
	return {
		environments: envs, active: envs.some(e => e.name === c.active) ? c.active as string : envs[0].name,
		timeoutMs: timeout,
	};
}

export const activeEnv = (config: ApiConfig | undefined) => config?.environments.find(e => e.name === config.active);

// ---- {{변수}} ----

const VAR = /\{\{\s*([\w.$-]+)\s*\}\}/g;

/** {{name}}을 값으로. 없는 변수는 그대로 두고 missing에 넣는다. 값이 `/`로 끝나고 바로 뒤가 `/`이면 하나만 */
function substitute(text: string, vars: ReadonlyMap<string, string>, missing?: Set<string>, encode?: (value: string) => string): string {
	return text.replace(VAR, (match: string, name: string, offset: number) => {
		const value = vars.get(name);
		if (value === undefined) {
			missing?.add(name);
			return match;
		}
		if (encode) { return encode(value); }
		return value.endsWith('/') && text[offset + match.length] === '/' ? value.slice(0, -1) : value;
	});
}

const envVars = (env: ApiEnvironment | undefined) => new Map((env?.variables ?? []).filter(v => v.key).map(v => [v.key, v.value]));

const CONTENT_TYPES: Partial<Record<BodyMode, string>> = {
	ssv: 'text/plain; charset=UTF-8',
	'platform-xml': 'text/xml; charset=UTF-8',
	'nexacro-json': 'application/json; charset=UTF-8',
	json: 'application/json',
	xml: 'application/xml',
	form: 'application/x-www-form-urlencoded',
	raw: 'text/plain',
};

/**
 * 본문 형식을 바꾸면 Headers의 Content-Type도 맞춘다: 있으면 형식만 바꾸고(charset 등 뒤 매개변수는 유지), 없으면 추가, 없음이면 지운다.
 * Raw는 사용자가 정한 형식(text/html 등)을 그대로 둔다
 */
export function withBodyMode(req: ApiRequest, bodyMode: BodyMode): Pick<ApiRequest, 'bodyMode' | 'headers'> {
	const type = CONTENT_TYPES[bodyMode];
	const at = req.headers.findIndex(h => h.key.trim().toLowerCase() === 'content-type');
	if (!type) { return { bodyMode, headers: req.headers.filter((_, i) => i !== at) }; }
	if (at < 0) { return { bodyMode, headers: [...req.headers, { key: 'Content-Type', value: type, enabled: true }] }; }
	if (bodyMode === 'raw') { return { bodyMode, headers: req.headers }; }
	const params = req.headers[at].value.replace(/^[^;]*/, '');
	const preserved = type.includes(';') ? params.replace(/;\s*charset\s*=\s*(?:"[^"]*"|[^;]*)/gi, '') : params;
	return { bodyMode, headers: req.headers.map((h, i) => i === at ? { ...h, value: type + preserved, enabled: true } : h) };
}

/** {{변수}}는 그대로 두고 나머지만 URL 인코딩 */
export const encodeKeep = (text: string) => text.split(/(\{\{[^}]*\}\})/).map((part, i) => i % 2 ? part : encodeURIComponent(part)).join('');

export const formText = (form: KeyValue[], encode: (s: string) => string) =>
	form.filter(f => f.enabled && f.key).map(f => `${encode(f.key)}=${encode(f.value)}`).join('&');

/** 환경 변수·공통 헤더를 넣어 보낼 요청으로. 같은 이름 헤더는 요청 쪽이 이긴다(대소문자 무시) */
export function resolveRequest(req: ApiRequest, env: ApiEnvironment | undefined): ResolvedRequest {
	const vars = envVars(env), missing = new Set<string>();
	const sub = (text: string) => substitute(text, vars, missing);
	const headers = new Map<string, [string, string]>();
	for (const h of [...env?.headers ?? [], ...req.headers]) {
		if (!h.enabled || !h.key.trim()) { continue; }
		const key = sub(h.key.trim());
		if (key) { headers.set(key.toLowerCase(), [key, h.value]); }
	}
	for (const header of headers.values()) { header[1] = sub(header[1]); }
	const body = req.bodyMode === 'none' ? undefined
		: req.bodyMode === 'form' ? formText(req.form, s => encodeURIComponent(sub(s))) : sub(req.body);
	const type = CONTENT_TYPES[req.bodyMode];
	if (body !== undefined && type && !headers.has('content-type')) { headers.set('content-type', ['Content-Type', type]); }
	const [address, query, hash] = urlParts(req.url.trim());
	let url = sub(address) + (query === undefined ? '' : '?' + substitute(query, vars, missing, encodeURIComponent)) + hash;
	if (/^(?:localhost|[\w.-]+\.[\w.-]+):\d+(?:[/?#]|$)/i.test(url)) { url = `http://${url}`; }
	if (url.startsWith('//')) { url = 'http:' + url; }
	if (url && !url.startsWith('/') && !/^[a-z][\w+.-]*:/i.test(url)) { url = `http://${url}`; }
	const cookie = req.cookie.trim()
		? sub(req.cookie.trim()).replace(/^\s*cookie\s*:/i, '').split(/[\r\n;]+/).map(s => s.trim()).filter(Boolean).join('; ') || undefined
		: undefined;
	return { method: (req.method.trim() || 'GET').toUpperCase(), url, headers: [...headers.values()], body, cookie, missing: [...missing].sort() };
}

// ---- Params(URL 쿼리와 같은 것) ----

export const decodeQueryPart = (s: string) => {
	try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; }
};

export function urlParts(url: string): [address: string, query: string | undefined, hash: string] {
	const hashAt = url.indexOf('#');
	const beforeHash = hashAt < 0 ? url : url.slice(0, hashAt);
	const q = beforeHash.indexOf('?');
	return [q < 0 ? beforeHash : beforeHash.slice(0, q), q < 0 ? undefined : beforeHash.slice(q + 1), hashAt < 0 ? '' : url.slice(hashAt)];
}

export interface QueryParam extends KeyValue { raw?: string }

function queryPair(part: string): [string, string] {
	const eq = part.indexOf('=');
	return [decodeQueryPart(eq < 0 ? part : part.slice(0, eq)), eq < 0 ? '' : decodeQueryPart(part.slice(eq + 1))];
}

/** URL 쿼리 → 행. `?`만 있으면 빈 행 하나(행을 막 추가한 상태) */
export function queryParams(url: string): QueryParam[] {
	const [, query] = urlParts(url);
	return query?.split('&').map(raw => {
		const [key, value] = queryPair(raw);
		return { key, value, raw, enabled: true };
	}) ?? [];
}

/** 행 → URL 쿼리(queryParams와 왕복). 행이 없으면 `?`도 뺀다 */
export function withParams(url: string, params: QueryParam[]): string {
	const [base, , hash] = urlParts(url);
	const query = params.map(p => {
		if (p.raw !== undefined) {
			const [key, value] = queryPair(p.raw);
			if (p.key === key && p.value === value) { return p.raw; }
		}
		return p.value ? `${encodeKeep(p.key)}=${encodeKeep(p.value)}` : encodeKeep(p.key);
	}).join('&');
	return params.length ? `${base}?${query}${hash}` : base + hash;
}

// ---- 쿠키 저장소 ----
// ---- 응답 보기 ----

/** 자체 서명·만료 등 HTTPS 인증서 검증 오류인지 판별 */
export const isTlsCertError = (message: string | undefined) => !!message && /certificate|self[- ]signed|UNABLE_TO_VERIFY|CERT_|DEPTH_ZERO|ALTNAME/i.test(message);

/** XML 들여쓰기(태그 단위 줄 나눔, 글자 하나뿐인 요소는 한 줄) */
export function prettyXml(text: string): string {
	const source = text.trim();
	if (/<!DOCTYPE\b|\bxml:space\s*=/.test(source)) { return text; }
	const tokens = source.match(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<(?:[^<>"']|"[^"]*"|'[^']*')+>|[^<]+/g) ?? [];
	if (tokens.join('') !== source) { return text; }
	const lines: string[] = [];
	let depth = 0, length = 0;
	for (let i = 0; i < tokens.length; i++) {
		if (depth > 100 || length > 2 * MAX_BODY_BYTES) { return text; }
		const t = tokens[i], open = t.startsWith('<') && !/^<[/?!]/.test(t) && !t.endsWith('/>');
		const next = tokens[i + 1];
		if (!t.trim()) { continue; }
		if (t.startsWith('</')) {
			depth = Math.max(0, depth - 1);
			lines.push('  '.repeat(depth) + t);
		} else if (open && next && (!next.startsWith('<') || next.startsWith('<![CDATA[')) && tokens[i + 2]?.startsWith('</')) {
			lines.push('  '.repeat(depth) + t + next + tokens[i + 2]);
			i += 2;
		} else {
			if (!t.startsWith('<') || t.startsWith('<![CDATA[')) { return text; }
			lines.push('  '.repeat(depth) + t);
			if (open) { depth++; }
		}
		length += lines.at(-1)!.length + 1;
	}
	return lines.join('\n');
}

const jsonFormatOptions = { insertSpaces: true, tabSize: 2 };

/**
 * 값의 원문을 유지하면서 JSON 공백만 정리한다.
 * jsonc-parser의 applyEdits는 편집마다 문자열 전체를 다시 만들어 크기의 제곱으로 느리다(1MB 응답 80초+ → 웹뷰가 멈춰 VS Code 창 "응답 없음").
 * format 편집은 겹치지 않으므로 한 번에 이어 붙인다
 */
export function prettyJson(text: string): string {
	JSON.parse(text);
	const edits = format(text, undefined, jsonFormatOptions);
	const parts: string[] = [];
	let at = 0;
	for (const e of edits) {
		if (e.offset < at) { continue; }
		parts.push(text.slice(at, e.offset), e.content);
		at = e.offset + e.length;
	}
	parts.push(text.slice(at));
	return parts.join('');
}

/** 응답 본문 보기 좋게: JSON은 2칸 들여쓰기, XML은 태그 단위. 아니면 그대로 */
export function prettyBody(body: string, contentType = ''): string {
	if (/^SSV[:\x1e]/.test(body.trimStart())) { return prettySsv(body); }
	const text = body.trim();
	if (/json/i.test(contentType) || /^[[{]/.test(text)) {
		try { return prettyJson(text); } catch { /* JSON이 아니면 아래로 */ }
	}
	return /xml|html/i.test(contentType) || text.startsWith('<') ? prettyXml(text) : body;
}

export function formatBytes(bytes: number): string {
	return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
