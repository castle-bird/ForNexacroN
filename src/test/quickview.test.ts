import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { QuickViewServer } from '../project/quickviewServer';

test('QuickView restricts routes and only proxies published services', async () => {
	const root = await mkdtemp(path.join(tmpdir(), 'fnx-quickview-test-'));
	const preview = new QuickViewServer();
	const upstream = createServer((req, res) => {
		res.setHeader('Set-Cookie', 'session=value; Path=/; HttpOnly');
		res.end(req.url);
	});
	try {
		await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));
		const address = upstream.address();
		assert.ok(address && typeof address !== 'string');
		const target = 'http://127.0.0.1:' + address.port + '/api/';
		await writeFile(path.join(root, 'quickview.html'), '<html><body>Preview</body></html>');
		await writeFile(path.join(root, 'environment.xml.js'), 'nexacro._addService("api", "JSP", ' + JSON.stringify(target) + ');');

		preview.publish(root, []);
		const url = await preview.url('Base::Sample.xfdl', 'Desktop');
		assert.equal(new URL(url).searchParams.get('formname'), 'Base::Sample.xfdl');
		assert.equal((await fetch(new URL('/quickview.html', url))).status, 404);
		const html = await fetch(url);
		assert.match(await html.text(), /EventSource/);
		assert.ok(html.headers.get('content-security-policy'));
		const envUrl = new URL('environment.xml.js', url);
		assert.ok((await (await fetch(envUrl)).text()).includes(target));

		preview.publish(root, [{ prefix: 'api', url: target }]);
		const env = await (await fetch(envUrl)).text();
		const route = env.match(/[^"\s]*__service\/[^"\s]+\//)?.[0];
		assert.ok(route);
		const proxyUrl = new URL(route + 'items?id=1', url);
		const result = await fetch(proxyUrl);
		assert.equal(await result.text(), '/api/items?id=1');
		assert.ok(result.headers.get('set-cookie')?.includes('Path=' + route));
		assert.equal((await fetch(proxyUrl, { headers: { Origin: 'https://example.invalid' } })).status, 403);
		preview.publish(root, []);
		assert.equal((await fetch(proxyUrl)).status, 403);
	} finally {
		preview.dispose();
		upstream.close();
		await rm(root, { recursive: true, force: true });
	}
});
