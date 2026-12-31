import * as http from 'node:http';
import * as https from 'node:https';
import * as zlib from 'node:zlib';
import * as fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { MAX_BODY_BYTES, type ApiResponse, type ResolvedRequest } from '../core/apiTest';
import { detectNexacroFormat, isNexacroBinary } from '../core/nexacroData';
import { effectiveCookieHeader } from '../core/apiCookies';

const MAX_REDIRECTS = 10;
const MAX_FULL_BYTES = 512 * 1024 * 1024;

export interface SendOptions {
	insecure: boolean;
	timeoutMs: number;
	signal?: AbortSignal;
	maxBytes?: number;
	/** 한도를 넘으면 전체 본문을 받을 파일 경로(Content-Type으로 확장자). 없으면 한도에서 끊는다 */
	fullFile?(type: string): string;
	/** 주소마다 보낼 Cookie 헤더(explicit: 요청에 직접 넣은 값)와 받은 Set-Cookie 저장 */
	cookies: { header(url: string, explicit?: string): string; store(setCookies: string[], url: string): void };
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const TEXT_TYPE = /^(text\/|application\/([\w.+-]*\+)?(json|xml|javascript|ecmascript|x-www-form-urlencoded|graphql)|image\/svg)/i;
const CROSS_ORIGIN_HEADERS = /^(accept(-encoding|-language)?|content-(type|encoding|language)|user-agent)$/i;
const BODY_HEADERS = /^(content-(encoding|language|length|location|type)|transfer-encoding|trailer|expect)$/i;

/** 요청 하나 보내기: 리다이렉트(최대 10번)마다 쿠키를 받고 붙인다. 시간 초과·취소는 오류로 */
export async function executeRequest(req: ResolvedRequest, options: SendOptions): Promise<ApiResponse> {
	const started = performance.now();
	const abort = new AbortController();
	const timer = setTimeout(() => abort.abort(new Error(`응답이 타임아웃(${options.timeoutMs / 1000}초) 안에 오지 않아 중단했습니다.`)), options.timeoutMs);
	const cancel = () => abort.abort(new Error('요청을 취소했습니다.'));
	options.signal?.addEventListener('abort', cancel);
	if (options.signal?.aborted) { cancel(); }
	const agent = options.insecure ? new https.Agent({ rejectUnauthorized: false }) : undefined;
	let incoming: http.IncomingMessage | undefined;
	try {
		let { url, method, body, headers } = req;
		const setCookies: ApiResponse['setCookies'] = [];
		const manual = req.cookie;
		const explicit = headers.find(([k]) => k.toLowerCase() === 'cookie')?.[1];
		let sameOrigin = true;
		if (/^CONNECT$/i.test(method) || headers.some(([k]) => /^upgrade$/i.test(k))) {
			throw new Error('CONNECT 및 프로토콜 전환은 지원하지 않습니다.');
		}
		for (let redirects = 0; ; redirects++) {
			let target: URL;
			try { target = new URL(url); } catch { throw new Error('올바른 URL이 아닙니다.'); }
			if (target.protocol !== 'http:' && target.protocol !== 'https:') { throw new Error('http·https 주소만 보낼 수 있습니다.'); }
			if (!/^https?:\/\/[^/\\]/i.test(url)) { throw new Error('올바른 URL이 아닙니다.'); }
			abort.signal.throwIfAborted();
			const cookie = sameOrigin ? effectiveCookieHeader(options.cookies, url, Date.now(), manual, explicit) : '';
			const sent = [...headers.filter(([k]) => k.toLowerCase() !== 'cookie'), ...cookie ? [['Cookie', cookie] as [string, string]] : []];
			const res = incoming = await requestOnce(target, method, sent, body, sameOrigin ? agent : undefined, abort.signal);
			const received = res.headers['set-cookie'] ?? [];
			setCookies.push(...received.map(header => ({ header, url: target.origin + target.pathname })));
			options.cookies.store(received, url);
			const location = res.headers.location;
			if (REDIRECTS.has(res.statusCode ?? 0) && location) {
				if (redirects >= MAX_REDIRECTS) { throw new Error(`리다이렉트 한도(${MAX_REDIRECTS}번)를 초과했습니다.`); }
				let next: URL;
				try { next = new URL(location, target); } catch { throw new Error('리다이렉트 URL이 올바르지 않습니다.'); }
				if (next.username || next.password) { throw new Error('리다이렉트 URL에 사용자 인증 정보를 넣을 수 없습니다.'); }
				const crossOrigin = next.origin !== target.origin;
				const dropBody = res.statusCode === 303 || ((res.statusCode === 301 || res.statusCode === 302) && method === 'POST');
				// 본문에 자격 증명이 있을 수 있으므로 다른 오리진에 다시 보내야 하면 여기서 응답을 표시한다.
				if (!crossOrigin || body === undefined || dropBody) {
					res.destroy();
					if (crossOrigin) {
						headers = headers.filter(([k]) => CROSS_ORIGIN_HEADERS.test(k));
						sameOrigin = false;
					}
					if (dropBody) {
						method = method === 'HEAD' ? 'HEAD' : 'GET';
						body = undefined;
						headers = headers.filter(([k]) => !BODY_HEADERS.test(k));
					}
					url = next.href;
					continue;
				}
			}
			const type = String(res.headers['content-type'] ?? '');
			const read = await readBody(res, Math.max(0, Math.min(options.maxBytes ?? MAX_BODY_BYTES, MAX_FULL_BYTES)), method === 'HEAD', options.fullFile && (() => options.fullFile!(type)));
			const opaque = !!type && !TEXT_TYPE.test(type) && read.bytes.length > 0;
			const prefix = opaque ? decodeText(read.bytes.subarray(0, 4096), type, true).trimStart() : '';
			const wire = /^(?:SSV|<)/.test(prefix) && !prefix.includes('\0') && detectNexacroFormat(prefix);
			const binary = isNexacroBinary(undefined, read.bytes) || (opaque && !wire);
			return {
				status: res.statusCode ?? 0, statusText: res.statusMessage ?? '', url, setCookies, redirects,
				headers: pairs(res.rawHeaders), body: binary ? '' : decodeText(read.bytes, type, read.truncated), size: read.size, truncated: read.truncated, fullFile: read.file, binary,
				timeMs: Math.round(performance.now() - started),
			};
		}
	} catch (e) {
		throw abort.signal.aborted && abort.signal.reason instanceof Error ? abort.signal.reason : e;
	} finally {
		clearTimeout(timer);
		options.signal?.removeEventListener('abort', cancel);
		incoming?.destroy();
		agent?.destroy();
	}
}

function requestOnce(url: URL, method: string, headers: [string, string][], body: string | undefined, agent: https.Agent | undefined, signal: AbortSignal): Promise<http.IncomingMessage> {
	const data = body === undefined ? undefined : Buffer.from(body, 'utf8');
	const all: http.OutgoingHttpHeaders = Object.create(null);
	for (const [k, v] of headers) {
		if (!/^(content-length|transfer-encoding|trailer|expect)$/i.test(k)) { all[k] = v; }
	}
	if (data) { all['Content-Length'] = data.length; }
	return new Promise((resolve, reject) => {
		const options: https.RequestOptions = { method, headers: all, signal, ...url.protocol === 'https:' && { agent, rejectUnauthorized: !agent } };
		const req = (url.protocol === 'https:' ? https : http).request(url, options, resolve);
		req.on('error', reject);
		req.on('upgrade', (_res, socket) => {
			socket.destroy();
			reject(new Error('서버의 프로토콜 전환은 지원하지 않습니다.'));
		});
		req.end(data);
	});
}

async function readBody(res: http.IncomingMessage, maxBytes: number, head: boolean, fullFile?: () => string): Promise<{ bytes: Buffer; size: number; truncated: boolean; file?: string }> {
	if (head || res.statusCode === 204 || res.statusCode === 304) {
		return { bytes: Buffer.alloc(0), size: 0, truncated: false };
	}
	const encoding = String(res.headers['content-encoding'] ?? '').trim().toLowerCase();
	const stream: Readable = encoding === 'gzip' || encoding === 'x-gzip' ? res.pipe(zlib.createGunzip())
		: encoding === 'deflate' ? res.pipe(zlib.createInflate()) : encoding === 'br' ? res.pipe(zlib.createBrotliDecompress()) : res;
	const forward = (error: Error) => stream.destroy(error);
	if (stream !== res) { res.on('error', forward); }
	const chunks: Buffer[] = [];
	let size = 0, file: string | undefined, output: FileHandle | undefined;
	try {
		for await (const chunk of stream as AsyncIterable<Buffer>) {
			if (!output && size + chunk.length > maxBytes) {
				file = fullFile?.();
				if (!file) {
					chunks.push(chunk.subarray(0, maxBytes - size));
					return { bytes: Buffer.concat(chunks), size: size + chunk.length, truncated: true };
				}
				output = await fs.open(file, 'wx', 0o600);
				for (const buffered of chunks) { await output.writeFile(buffered); }
				chunks.push(chunk.subarray(0, maxBytes - size));
			}
			if (output) {
				const data = chunk.subarray(0, MAX_FULL_BYTES - size);
				await output.writeFile(data);
				size += data.length;
				if (size >= MAX_FULL_BYTES) { break; }
			} else {
				chunks.push(chunk);
				size += chunk.length;
			}
		}
		await output?.close();
		return { bytes: Buffer.concat(chunks), size, truncated: !!output, file };
	} catch (error) {
		if (output && file) {
			await output.close().catch(() => undefined);
			await fs.rm(file, { force: true }).catch(() => undefined);
		}
		throw error;
	} finally {
		stream.destroy();
		if (stream !== res) { res.off('error', forward); }
	}
}

function decodeText(bytes: Buffer, type: string, truncated: boolean): string {
	const charset = /charset\s*=\s*"?([\w.:-]+)/i.exec(type)?.[1];
	try {
		return new TextDecoder(charset || 'utf-8').decode(bytes, { stream: truncated });
	} catch {
		return new TextDecoder().decode(bytes, { stream: truncated });
	}
}

const pairs = (raw: string[]) => Array.from({ length: raw.length / 2 }, (_, i) => [raw[i * 2], raw[i * 2 + 1]] as [string, string]);
