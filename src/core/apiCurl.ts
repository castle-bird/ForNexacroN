import { decodeQueryPart, emptyRequest, encodeKeep, formText, urlParts, type ApiRequest, type KeyValue } from './apiTest';
import { detectNexacroFormat } from './nexacroData';

export interface ImportedRequest { request: ApiRequest; insecure?: boolean }

/** 헤더의 Content-Type으로 본문 종류를 정하고 urlencoded면 Form 행으로 */
function withBody(request: ApiRequest, body: string | undefined, defaultType = ''): ApiRequest {
	if (body === undefined) { return request; }
	const header = request.headers.find(h => h.key.toLowerCase() === 'content-type');
	const type = header?.value ?? defaultType;
	const detected = detectNexacroFormat(body, type);
	if (detected) { return { ...request, bodyMode: detected, body }; }
	if (/json/i.test(type)) { return { ...request, bodyMode: 'json', body }; }
	if (/xml/i.test(type)) { return { ...request, bodyMode: 'xml', body }; }
	if (/x-www-form-urlencoded/i.test(type)) {
		const form = body.split('&').filter(Boolean).map(part => {
			const eq = part.indexOf('=');
			return { key: decodeQueryPart(eq < 0 ? part : part.slice(0, eq)), value: eq < 0 ? '' : decodeQueryPart(part.slice(eq + 1)), enabled: true };
		});
		if (formText(form, encodeKeep) === body) { return { ...request, bodyMode: 'form', form }; }
		const headers = header ? request.headers : [...request.headers, { key: 'Content-Type', value: type, enabled: true }];
		return { ...request, headers, bodyMode: 'raw', body };
	}
	return { ...request, bodyMode: 'raw', body };
}

const ANSI: Record<string, string> = { n: '\n', r: '\r', t: '\t', a: '\x07', b: '\b', e: '\x1b', f: '\f', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?' };

/** bash 인용 규칙('…', "…", $'…', \ 줄 잇기)으로 낱말 나누기 */
function bashWords(text: string): string[] {
	const words: string[] = [];
	let word: string | undefined, i = 0;
	const unclosed = () => new Error('따옴표가 닫히지 않았습니다.');
	while (i < text.length) {
		const c = text[i];
		if (c === '\\' && /[\r\n]/.test(text[i + 1] ?? '')) {
			i += text[i + 1] === '\r' && text[i + 2] === '\n' ? 3 : 2;
		} else if (/\s/.test(c)) {
			if (word !== undefined) { words.push(word); word = undefined; }
			i++;
		} else if (c === "'") {
			const end = text.indexOf("'", i + 1);
			if (end < 0) { throw unclosed(); }
			word = (word ?? '') + text.slice(i + 1, end);
			i = end + 1;
		} else if (c === '$' && text[i + 1] === "'") {
			word ??= '';
			for (i += 2; ; i++) {
				if (i >= text.length) { throw unclosed(); }
				if (text[i] === "'") { i++; break; }
				if (text[i] !== '\\') { word += text[i]; continue; }
				const e = text[++i];
				const hex = e === 'x' ? /^[\da-f]{1,2}/i.exec(text.slice(i + 1)) : e === 'u' ? /^[\da-f]{1,4}/i.exec(text.slice(i + 1)) : e === 'U' ? /^[\da-f]{1,8}/i.exec(text.slice(i + 1)) : null;
				const octal = /^[0-7]/.test(e ?? '') ? /^[0-7]{1,3}/.exec(text.slice(i, i + 3)) : null;
				if (hex) {
					word += String.fromCodePoint(parseInt(hex[0], 16));
					i += hex[0].length;
				} else if (octal) {
					word += String.fromCharCode(parseInt(octal[0], 8) & 0xff);
					i += octal[0].length - 1;
				} else {
					word += ANSI[e] ?? `\\${e}`;
				}
			}
		} else if (c === '"') {
			word ??= '';
			for (i++; ; i++) {
				if (i >= text.length) { throw unclosed(); }
				if (text[i] === '"') { i++; break; }
				if (text[i] === '\\' && '"\\$`\n'.includes(text[i + 1] ?? '')) {
					if (text[++i] !== '\n') { word += text[i]; }
				} else {
					word += text[i];
				}
			}
		} else if (c === '\\' && i + 1 < text.length) {
			word = (word ?? '') + text[i + 1];
			i += 2;
		} else {
			word = (word ?? '') + c;
			i++;
		}
	}
	if (word !== undefined) { words.push(word); }
	return words;
}

/** Windows cmd(Chrome "Copy as cURL (cmd)"): ^ 이스케이프를 먼저 풀고 "…" 안의 \" · \\를 푼다 */
function cmdWords(text: string): string[] {
	let s = '';
	for (let i = 0; i < text.length;) {
		if (text[i] === '^') {
			const n = text[i + 1];
			if (n === '\r' || n === '\n') {
				const after = i + (n === '\r' && text[i + 2] === '\n' ? 3 : 2);
				// ^ + 줄바꿈 두 번 = 값 안의 줄바꿈, 한 번 = 줄 잇기
				if (text[after] === '\n' || text[after] === '\r') {
					s += '\n';
					i = after + (text[after] === '\r' && text[after + 1] === '\n' ? 2 : 1);
				} else {
					s += ' ';
					i = after;
				}
				continue;
			}
			if (n !== undefined) {
				s += n;
				i += 2;
				continue;
			}
		}
		s += text[i++];
	}
	const words: string[] = [];
	let word: string | undefined, quoted = false;
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (c === '"') {
			quoted = !quoted;
			word ??= '';
		} else if (quoted && c === '\\' && (s[i + 1] === '"' || s[i + 1] === '\\')) {
			word = (word ?? '') + s[++i];
		} else if (!quoted && /\s/.test(c)) {
			if (word !== undefined) { words.push(word); word = undefined; }
		} else {
			word = (word ?? '') + c;
		}
	}
	if (quoted) { throw new Error('따옴표가 닫히지 않았습니다.'); }
	if (word !== undefined) { words.push(word); }
	return words;
}

const VALUE_OPTIONS = new Set(['-o', '--output', '-m', '--max-time', '--connect-timeout', '-w', '--write-out', '-x', '--proxy', '-F', '--form', '-T', '--upload-file', '--cacert', '--cert', '--key', '-r', '--range', '-c', '--cookie-jar', '--retry']);

const base64 = (text: string) => btoa(Array.from(new TextEncoder().encode(text), b => String.fromCharCode(b)).join(''));

/** Chrome DevTools "Copy as cURL"(bash·cmd) → 요청 */
export function parseCurl(text: string): ImportedRequest {
	const words = /^\s*curl(?:\.exe)?\s+\^"/i.test(text) || /\^\r?\n/.test(text) ? cmdWords(text) : bashWords(text);
	if (!/^curl(\.exe)?$/i.test(words[0] ?? '')) { throw new Error('curl 명령으로 시작해야 합니다.'); }
	let method: string | undefined, url: string | undefined, cookie = '', insecure = false, get = false, head = false;
	const headers: KeyValue[] = [], data: string[] = [];
	const header = (key: string, value: string) => headers.push({ key, value, enabled: true });
	for (let i = 1; i < words.length; i++) {
		let name = words[i], inline: string | undefined;
		if (name.startsWith('--') && name.includes('=')) {
			inline = name.slice(name.indexOf('=') + 1);
			name = name.slice(0, name.indexOf('='));
		} else if (/^-[XHbdAeu]./.test(name)) {
			inline = name.slice(2);
			name = name.slice(0, 2);
		}
		const value = () => inline ?? words[++i] ?? '';
		switch (name) {
			case '-X': case '--request': method = value().toUpperCase(); break;
			case '-H': case '--header': {
				const h = value(), colon = h.indexOf(':');
				if (colon > 0) { header(h.slice(0, colon).trim(), h.slice(colon + 1).trim()); }
				break;
			}
			case '-b': case '--cookie': {
				const v = value();
				if (!v.includes('=')) { throw new Error('쿠키 파일은 가져올 수 없습니다.'); }
				cookie = [cookie, v].filter(Boolean).join('; ');
				break;
			}
			case '-d': case '--data': case '--data-raw': case '--data-binary': case '--data-ascii': case '--data-urlencode': {
				const part = value(), eq = part.indexOf('=');
				if (name !== '--data-raw' && (part.startsWith('@') || (name === '--data-urlencode' && eq < 0 && part.includes('@')))) {
					throw new Error('본문 파일은 가져올 수 없습니다.');
				}
				data.push(name === '--data-urlencode' ? part.slice(0, eq + 1).replace(/^=$/, '') + encodeURIComponent(part.slice(eq + 1)) : part);
				break;
			}
			case '-A': case '--user-agent': header('User-Agent', value()); break;
			case '-e': case '--referer': header('Referer', value()); break;
			case '-u': case '--user': header('Authorization', `Basic ${base64(value())}`); break;
			case '-k': case '--insecure': insecure = true; break;
			case '-G': case '--get': get = true; break;
			case '-I': case '--head': head = true; break;
			case '--url': url = value(); break;
			default:
				if (VALUE_OPTIONS.has(name)) { value(); } else if (!name.startsWith('-')) { url ??= name; }
		}
	}
	if (!url) { throw new Error('curl 명령에서 URL을 찾지 못했습니다.'); }
	const body = data.length ? data.join('&') : undefined;
	const [address, query, hash] = urlParts(url);
	if (get && body !== undefined) { url = `${address}?${query ? query + '&' : ''}${body}${hash}`; }
	const request: ApiRequest = { ...emptyRequest(), method: method ?? (head ? 'HEAD' : body !== undefined && !get ? 'POST' : 'GET'), url, headers, cookie };
	return { request: get || head ? request : withBody(request, body, 'application/x-www-form-urlencoded'), ...insecure && { insecure } };
}
