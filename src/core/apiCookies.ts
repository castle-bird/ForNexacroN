import { getPublicSuffix } from 'tldts';
import { list, obj, str, type ApiCookie } from './apiTest';

export const readCookies = (v: unknown): ApiCookie[] => list(v).map(obj).flatMap(c => {
	const name = str(c.name), value = str(c.value), domain = cookieDomain(str(c.domain));
	if (!domain || !validCookie(name, value) || (c.hostOnly === false && publicSuffix(domain))) { return []; }
	return [{
		name, value, domain, path: str(c.path).startsWith('/') ? str(c.path) : '/',
		hostOnly: c.hostOnly !== false, secure: c.secure === true, httpOnly: c.httpOnly === true,
		...typeof c.expires === 'number' && Number.isFinite(c.expires) && { expires: c.expires },
	}];
});

const isIp = (host: string) => /^[\d.]+$/.test(host) || host.includes(':');
const domainMatch = (host: string, domain: string) => host === domain || (!isIp(host) && host.endsWith(`.${domain}`));
const publicSuffix = (domain: string) => !isIp(domain) && getPublicSuffix(domain, { allowPrivateDomains: true }) === domain;
const badCookieName = /[^!#$%&'*+.^_`|~\dA-Za-z-]/;
const badCookieValue = /[^\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]/;
const validCookie = (name: string, value: string) => !!name && !badCookieName.test(name) && !badCookieValue.test(value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value);
function cookieDomain(value: string): string {
	const domain = value.trim().replace(/^\./, '');
	if (!domain || /[\s/?#@%\\]/.test(domain) || domain.endsWith('.') || (domain.includes(':') && !domain.endsWith(']'))) { return ''; }
	try { return new URL(`http://${domain}`).hostname; } catch { return ''; }
}

function cookieTarget(url: string): URL | undefined {
	try {
		const target = new URL(url);
		return target.protocol === 'http:' || target.protocol === 'https:' ? target : undefined;
	} catch { return undefined; }
}
const defaultPath = (pathname: string) => {
	const at = pathname.lastIndexOf('/');
	return at > 0 ? pathname.slice(0, at) : '/';
};

/** Set-Cookie 한 줄 → 쿠키. 받은 주소와 Domain이 맞지 않거나 이름이 없으면 undefined. Max-Age가 Expires보다 우선 */
export function parseSetCookie(header: string, url: string, now: number): ApiCookie | undefined {
	const target = cookieTarget(url);
	if (!target) { return undefined; }
	const [pair, ...attrs] = header.split(';');
	const eq = pair.indexOf('=');
	const name = (eq < 0 ? '' : pair.slice(0, eq)).trim();
	const value = pair.slice(eq + 1).trim();
	if (!validCookie(name, value)) { return undefined; }
	const host = target.hostname.toLowerCase();
	const cookie: ApiCookie = { name, value, domain: host, path: defaultPath(target.pathname), hostOnly: true, secure: false, httpOnly: false };
	let maxAge: number | undefined;
	for (const attr of attrs) {
		const at = attr.indexOf('='), key = (at < 0 ? attr : attr.slice(0, at)).trim().toLowerCase(), value = at < 0 ? '' : attr.slice(at + 1).trim();
		if (key === 'domain' && value) {
			const domain = cookieDomain(value);
			if (!domain || !domainMatch(host, domain) || (publicSuffix(domain) && host !== domain)) { return undefined; }
			Object.assign(cookie, { domain, hostOnly: publicSuffix(domain) || isIp(domain) });
		} else if (key === 'path' && value.startsWith('/')) {
			cookie.path = value;
		} else if (key === 'max-age' && /^-?\d+$/.test(value)) {
			maxAge = Number(value);
		} else if (key === 'expires') {
			const time = Date.parse(value);
			if (!Number.isNaN(time)) { cookie.expires = time; }
		} else if (key === 'secure') {
			cookie.secure = true;
		} else if (key === 'httponly') {
			cookie.httpOnly = true;
		}
	}
	if (cookie.secure && !isSecureOrigin(target)) { return undefined; }
	if (maxAge !== undefined) { cookie.expires = maxAge <= 0 ? 0 : Math.min(now + maxAge * 1000, 8.64e15); }
	return cookie;
}

const sameCookie = (a: ApiCookie, b: ApiCookie) => a.name === b.name && a.domain === b.domain && a.path === b.path;

const isSecureOrigin = (target: URL) => {
	const host = target.hostname.toLowerCase();
	return target.protocol === 'https:' || host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
};
const alive = (c: ApiCookie, now: number) => c.expires === undefined || c.expires > now;

export function updateCookies(jar: readonly ApiCookie[], added: readonly ApiCookie[], removed: readonly ApiCookie[], now: number): ApiCookie[] {
	const next = jar.filter(c => alive(c, now) && !removed.some(r => sameCookie(c, r)));
	for (const cookie of added) {
		const index = next.findIndex(c => sameCookie(c, cookie));
		if (alive(cookie, now)) {
			if (index < 0) { next.push(cookie); } else { next[index] = cookie; }
		} else if (index >= 0) {
			next.splice(index, 1);
		}
	}
	return next;
}

/** 받은 Set-Cookie를 저장소에 반영한 새 목록(같은 이름·도메인·경로는 바꾸고, 만료된 것은 뺀다) */
export function storeCookies(jar: readonly ApiCookie[], setCookies: readonly string[], url: string, now: number): ApiCookie[] {
	const target = cookieTarget(url);
	const added = setCookies.map(h => parseSetCookie(h, url, now)).filter(c => c !== undefined)
		.filter(c => (target && isSecureOrigin(target)) || !jar.some(old => old.secure && sameCookie(old, c)));
	return updateCookies(jar, added, [], now);
}

/** 이 주소로 보낼 쿠키(긴 경로부터) */
export function matchCookies(jar: readonly ApiCookie[], url: string, now: number): ApiCookie[] {
	const target = cookieTarget(url);
	if (!target) { return []; }
	const host = target.hostname.toLowerCase(), path = target.pathname || '/';
	return jar.filter(c => alive(c, now) && (c.hostOnly ? host === c.domain : domainMatch(host, c.domain))
		&& (path === c.path || (path.startsWith(c.path) && (c.path.endsWith('/') || path[c.path.length] === '/')))
		&& (!c.secure || isSecureOrigin(target)))
		.sort((a, b) => b.path.length - a.path.length);
}

/** 보낼 Cookie 헤더: 직접 넣은 값(헤더·Cookies 탭)이 있으면 그 이름은 저장소 것보다 우선 */
export function cookieHeader(jar: readonly ApiCookie[], url: string, now: number, explicit?: string): string {
	const own = (explicit ?? '').split(';').map(s => s.trim()).filter(Boolean);
	const names = new Set(own.map(s => s.split('=')[0].trim()));
	return [...own, ...matchCookies(jar, url, now).filter(c => !names.has(c.name)).map(c => `${c.name}=${c.value}`)].join('; ');
}

/** Cookies 탭 직접 입력이 있으면 헤더와 저장소를 모두 대체한다. */
export function effectiveCookieHeader(
	cookies: readonly ApiCookie[] | { header(url: string, explicit?: string): string },
	url: string, now: number, manualCookie?: string, headerCookie?: string,
): string {
	return manualCookie || ('header' in cookies ? cookies.header(url, headerCookie) : cookieHeader(cookies, url, now, headerCookie));
}

/** 붙여 넣은 `a=1; b=2`(앞의 `Cookie:`는 무시) → 그 주소 호스트의 쿠키 */
export function parseCookieString(raw: string, url: string): ApiCookie[] {
	const target = cookieTarget(url);
	if (!target) { return []; }
	return raw.replace(/^\s*cookie\s*:/i, '').split(';').map(s => s.trim()).filter(s => s.indexOf('=') > 0).flatMap(s => {
		const eq = s.indexOf('=');
		const name = s.slice(0, eq).trim(), value = s.slice(eq + 1).trim();
		return validCookie(name, value) ? [{ name, value, domain: target.hostname, path: '/', hostOnly: true, secure: false, httpOnly: false }] : [];
	});
}
