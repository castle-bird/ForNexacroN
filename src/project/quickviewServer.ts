import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { request as httpsRequest } from 'node:https';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { relativeInside } from './deploy';

const mime = new Map(Object.entries({
	'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8', '.json': 'application/json', '.xml': 'application/xml',
	'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
	'.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp',
	'.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
	'.mp4': 'video/mp4', '.mp3': 'audio/mpeg',
}));

interface ProxyService {
	prefix: string;
	url: string;
}

export class QuickViewServer {
	private readonly token = '/' + randomUUID() + '/';
	private readonly clients = new Set<ServerResponse>();
	private readonly server = createServer((req, res) => {
		void this.serve(req, res).catch(() => {
			if (!res.headersSent) {
				res.writeHead(404).end();
			} else {
				res.destroy();
			}
		});
	});
	private origin = '';
	private starting?: Promise<void>;
	private output = '';
	private revision = 0;
	private proxies = new Map<string, ProxyService>();

	publish(output: string, proxies: ProxyService[]): void {
		// Open pages keep their state when a build had nothing to do.
		if (output === this.output && JSON.stringify(proxies) === JSON.stringify([...this.proxies.values()])) {
			return;
		}
		this.output = output;
		const previous = this.proxies;
		this.proxies = new Map(proxies.map(service => {
			const existing = [...previous].find(([, old]) => old.prefix === service.prefix && old.url === service.url);
			return [existing?.[0] ?? randomUUID(), service];
		}));
		this.revision++;
		for (const client of this.clients) {
			client.write('data: ' + this.revision + '\n\n');
		}
	}

	async url(form: string, screen?: string): Promise<string> {
		this.starting ??= new Promise<void>((resolve, reject) => {
			this.server.once('error', reject);
			this.server.listen(0, '127.0.0.1', () => {
				this.server.off('error', reject);
				const address = this.server.address();
				if (!address || typeof address === 'string') {
					reject(new Error('QuickView 주소를 확인할 수 없습니다.'));
					return;
				}
				this.origin = 'http://127.0.0.1:' + address.port;
				resolve();
			});
		}).catch(error => {
			this.starting = undefined;
			throw error;
		});
		await this.starting;
		const url = new URL(this.token + 'quickview.html', this.origin);
		url.searchParams.set('formname', form);
		if (screen) {
			url.searchParams.set('screenid', screen);
		}
		return url.href;
	}

	dispose(): void {
		for (const client of this.clients) {
			client.end();
		}
		this.server.close();
		this.server.closeAllConnections();
	}

	private async serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
		if ('http://' + req.headers.host !== this.origin || !req.url?.startsWith(this.token)) {
			res.writeHead(404).end();
			return;
		}
		res.setHeader('Cache-Control', 'no-store');
		res.setHeader('Referrer-Policy', 'no-referrer');
		res.setHeader('X-Content-Type-Options', 'nosniff');
		res.setHeader('X-Frame-Options', 'DENY');
		const [rawPath, ...query] = req.url.slice(this.token.length).split('?');
		const segments = rawPath.split('/').map(decodeURIComponent);
		if (segments.some(part => part === '..' || part === '.' || /[\\/:\x00-\x1f]/.test(part))) {
			res.writeHead(404).end();
			return;
		}
		if (segments[0] === '__service') {
			this.proxy(req, res, segments, query.join('?'));
			return;
		}
		if (req.method !== 'GET' && req.method !== 'HEAD') {
			res.writeHead(405).end();
			return;
		}
		if (rawPath === '__reload' && req.method === 'GET') {
			res.writeHead(200, { 'Content-Type': 'text/event-stream' });
			this.clients.add(res);
			res.on('close', () => this.clients.delete(res));
			res.write('data: ' + this.revision + '\n\n');
			return;
		}
		if (!this.output) {
			res.writeHead(404).end();
			return;
		}
		const revision = this.revision;
		const proxies = this.proxies;
		const root = await realpath(this.output);
		const file = await realpath(path.join(root, ...segments));
		const contentType = mime.get(path.extname(file).toLowerCase());
		if (!relativeInside(root, file) || !contentType || !(await stat(file)).isFile()) {
			res.writeHead(404).end();
			return;
		}
		res.setHeader('Content-Type', contentType);
		if (req.method === 'HEAD') {
			res.end();
		} else if (rawPath === 'quickview.html') {
			const html = await readFile(file, 'utf8');
			res.setHeader('Content-Security-Policy', "default-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' http: https: ws: wss:; img-src 'self' data: blob: http: https:; font-src 'self' data: http: https:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
			res.end(html + '<script>new EventSource("./__reload").onmessage=e=>{if(e.data!=="' + revision + '")location.reload()}</script>');
		} else if (/^environment\.xml\.js$/i.test(rawPath) && proxies.size) {
			const js = await readFile(file, 'utf8');
			res.end(js.replace(/(\bnexacro\._addService\(\s*"([^"]+)"\s*,\s*"[^"]*"\s*,\s*)"([^"]*)"/g,
				(original, start: string, prefix: string, url: string) => {
					const route = [...proxies].find(([, service]) => service.prefix === prefix && service.url === url);
					return route ? start + JSON.stringify(this.token + '__service/' + route[0] + '/') : original;
				}));
		} else {
			await pipeline(createReadStream(file), res);
		}
	}

	private proxy(req: IncomingMessage, res: ServerResponse, segments: string[], query: string): void {
		const service = this.proxies.get(segments[1]);
		const method = req.method ?? '';
		if (!service || !['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)
			|| (req.headers.origin && req.headers.origin !== this.origin)
			|| (req.headers['sec-fetch-dest'] && req.headers['sec-fetch-dest'] !== 'empty')
			|| (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
			res.writeHead(403).end();
			return;
		}
		const url = new URL(service.url);
		url.pathname = url.pathname.replace(/\/?$/, '/') + segments.slice(2).map(encodeURIComponent).join('/');
		url.search = query;
		const headers: Record<string, string> = {};
		for (const name of ['accept', 'content-type', 'content-length', 'authorization', 'cookie']) {
			const value = req.headers[name];
			if (typeof value === 'string') {
				headers[name] = value;
			}
		}
		const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
		const upstream = request(url, { method, headers, timeout: 30000 }, response => {
			const status = response.statusCode ?? 502;
			if (status >= 300 && status < 400 && status !== 304) {
				response.resume();
				res.writeHead(502).end('QuickView proxy does not follow redirects.');
				return;
			}
			for (const name of ['content-type', 'content-encoding']) {
				const value = response.headers[name];
				if (value) {
					res.setHeader(name, value);
				}
			}
			const cookies = response.headers['set-cookie'];
			if (cookies?.length) {
				const scope = this.token + '__service/' + segments[1] + '/';
				res.setHeader('Set-Cookie', cookies.map(cookie =>
					cookie.replace(/;\s*(?:Domain|Path)=[^;]*/gi, '') + '; Path=' + scope));
			}
			res.writeHead(status);
			response.on('error', () => res.destroy());
			response.pipe(res);
		});
		upstream.on('timeout', () => upstream.destroy());
		upstream.on('error', () => res.headersSent ? res.destroy() : res.writeHead(502).end());
		res.on('close', () => upstream.destroy());
		req.pipe(upstream);
	}
}
