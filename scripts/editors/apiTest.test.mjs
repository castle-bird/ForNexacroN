import assert from 'node:assert/strict';
import { openTab, press } from './ui.mjs';

const RS = '\x1e';
const US = '\x1f';

const xfdl = `<FDL version="2.1">
  <Form id="Form_Api" width="800" height="500">
    <Layouts><Layout><Button id="btnRun" left="20" top="20" width="100" height="30" text="조회"/></Layout></Layouts>
    <Objects>
      <Dataset id="dsSearch">
        <ColumnInfo>
          <Column id="USER_ID" type="STRING" size="64"/><Column id="DEPT" type="STRING" size="64"/>
          <Column id="FROM" type="DATE"/><Column id="TO" type="DATE"/><Column id="USE_YN" type="STRING"/>
        </ColumnInfo>
        <Rows><Row><Col id="USER_ID">hong</Col><Col id="DEPT">DEV</Col></Row></Rows>
      </Dataset>
      <Dataset id="dsResult"><ColumnInfo><Column id="NAME" type="STRING" size="128"/></ColumnInfo></Dataset>
      <Dataset id="dsEmpty"/>
    </Objects>
    <Script type="xscript5.1"><![CDATA[
this.fnSearch = function() {
  this.transaction("searchUsers", "svc::/users/list.do", "inCond=dsSearch:A", "dsResult=outList", "flag=Y", "fnCallback", true, 2);
  this.transaction("saveUsers", "none::/users/save.do", "in=dsSearch:U", "", "", "fnCallback", true, 2);
};
]]></Script>
  </Form>
</FDL>`;

const ssvError = [
	'SSV:utf-8', 'ErrorCode:INT=-1', 'ErrorMsg:STRING=권한이 없습니다', 'Dataset:outList',
	['_RowType_', 'NAME:STRING(128)'].join(US), ['N', '홍길동'].join(US), '',
].join(RS) + RS;

const base = { headers: [], bodyMode: 'none', body: '', form: [], cookie: '' };
const req = '.api-test-request', res = '.api-test-response', side = '.api-side', pop = '.api-test-pop';
const url = '[aria-label="요청 URL"]';

const texts = (page, selector) => page.$$eval(selector, nodes => nodes.map(node => node.textContent));
const text = (page, selector) => page.$eval(selector, node => node.textContent);
const waitText = (page, selector, part) => page.waitForFunction((at, value) => document.querySelector(at)?.textContent.includes(value), {}, selector, part);
/** Clicks the first button inside root whose text starts with label. */
async function push(page, root, label) {
	const handle = await page.waitForFunction((at, value) => [...document.querySelectorAll(at + ' button')].find(node => node.textContent.trim().startsWith(value)), {}, root, label);
	await handle.asElement().click();
}
const count = (page, type) => page.evaluate(name => window.sent.filter(msg => msg.type === name).length, type);
const last = (page, type) => page.evaluate(name => window.sent.filter(msg => msg.type === name).at(-1), type);
const waitCount = (page, type, more) => page.waitForFunction((name, n) => window.sent.filter(msg => msg.type === name).length > n, {}, type, more);
const respond = (page, response) => page.evaluate(value => {
	window.apiResponder = msg => value.error ? value : { response: {
		status: 200, statusText: 'OK', url: msg.request.url, headers: [], setCookies: [], body: '', size: 0, truncated: false, binary: false, timeMs: 24, redirects: 0, ...value,
	} };
}, response);
async function fill(page, selector, value) {
	await page.click(selector, { count: 3 });
	await page.keyboard.press('Backspace');
	await page.keyboard.type(value);
}
/** Sends the open request and returns what the host received. */
async function sendWith(page, action) {
	const before = await count(page, 'apiSend');
	await action();
	await waitCount(page, 'apiSend', before);
	return (await last(page, 'apiSend')).request;
}
const row = name => `${side} .api-item:has([aria-label="${name} 바로 보내기"])`;
const open = (page, name) => page.click(`${row(name)} .api-item-main`);

async function layout(page) {
	const width = selector => page.$eval(selector, node => Math.round(node.getBoundingClientRect().width));
	const height = selector => page.$eval(selector, node => Math.round(node.getBoundingClientRect().height));
	const drag = async (selector, dx, dy) => {
		const box = await (await page.$(selector)).boundingBox();
		const x = box.x + box.width / 2, y = box.y + box.height / 2;
		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.mouse.move(x + dx, y + dy, { steps: 4 });
		await page.mouse.up();
	};
	assert.ok(Math.abs(await width(side) - 240) <= 1);
	await drag('.api-test-layout > .resizer', 50, 0);
	assert.ok(Math.abs(await width(side) - 290) <= 2, 'the list follows the splitter');
	const before = await height(req);
	await drag('.api-main > .resizer', 0, -60);
	assert.ok(Math.abs(before - await height(req) - 60) <= 2, 'the request card follows the splitter');
	await page.click('[aria-label="요청 목록"]');
	await page.waitForFunction(() => document.querySelector('.api-side')?.inert);
	await page.click('[aria-label="요청 목록"]');
	await page.waitForFunction(() => !document.querySelector('.api-side').inert);
	assert.ok(Math.abs(await width(side) - 290) <= 2, 'the list opens at the size it had');
}

async function sidebar(page) {
	assert.deepEqual(await texts(page, `${side} .api-side-head > span`), ['화면 API', '공용 API']);
	assert.deepEqual(await texts(page, `${side} section:first-child .api-item-name`), ['searchUsers', 'saveUsers', '[GET] 요청1', '[GET] 요청3']);
	assert.deepEqual(await texts(page, `${side} .api-method`), ['POST', 'POST', 'GET', 'DEL', 'POST']);

	// Adding fills the gap in the numbers, opens the request and asks for its name first.
	await page.click('[aria-label="화면 API 추가"]');
	await page.waitForSelector('.api-card-rename');
	assert.equal(await page.$eval('.api-card-rename', node => node.value), '[GET] 요청2');
	await page.keyboard.type('목록');
	await page.keyboard.press('Enter');
	await waitText(page, '.api-card-title', '목록');
	await page.waitForFunction(at => document.activeElement === document.querySelector(at), {}, url);

	// An edit shows in its row at once, is saved once after typing stops, and the row sends exactly that.
	const saves = await count(page, 'apiSaveRequests');
	await fill(page, url, '{{baseUrl}}/b');
	assert.equal(await text(page, `${row('목록')} .api-item-sub`), '/b');
	assert.equal(await count(page, 'apiSaveRequests'), saves);
	await open(page, 'searchUsers');
	assert.equal((await sendWith(page, () => page.click('[aria-label="목록 바로 보내기"]'))).url, '{{baseUrl}}/b');
	await waitText(page, '.api-card-title', '목록');
	await waitCount(page, 'apiSaveRequests', saves);

	// Renaming right after an edit saves both at once and leaves no late save behind.
	await fill(page, url, '{{baseUrl}}/c');
	await page.click(`${row('목록')} .api-item-main`, { count: 2 });
	await page.waitForSelector('.api-item-rename');
	await page.keyboard.type('버릴 이름');
	await page.keyboard.press('Escape');
	await page.click('.api-card-title', { count: 2 });
	await page.waitForSelector('.api-card-rename');
	await page.keyboard.type('조회');
	const renames = await count(page, 'apiSaveRequests');
	await page.keyboard.press('Enter');
	const saved = (await last(page, 'apiSaveRequests')).requests.at(-1);
	assert.deepEqual([saved.name, saved.url], ['조회', '{{baseUrl}}/c']);
	await new Promise(resolve => setTimeout(resolve, 500));
	assert.ok(await count(page, 'apiSaveRequests') <= renames + 1);
	await page.hover(row('조회'));
	await page.click('[aria-label="조회 삭제"]');
	await page.waitForSelector(row('조회'), { hidden: true });
	assert.equal(await page.$(url), null, 'the deleted request is no longer open');

	// A shared request runs without opening and tells what came back.
	await respond(page, { setCookies: [{ header: 'SID=1', url: 'http://localhost:8080/' }] });
	await page.click('[aria-label="로그인 바로 보내기"]');
	await waitText(page, '.toast', '로그인: 200 OK · 쿠키 1개 받음');
	assert.equal(await page.$(url), null);
}

async function requestBody(page) {
	await open(page, 'saveUsers');
	await waitText(page, '.api-test-warn', '서비스 경로를 찾지 못했습니다');
	assert.match(await text(page, '.api-test-warn'), /URL이 비어 있습니다/);
	assert.ok(await page.$eval('.api-bar-send', node => node.disabled));

	await open(page, 'searchUsers');
	assert.equal(await page.$eval(url, node => node.value), 'http://localhost:8080/api/users/list.do');
	assert.equal(await text(page, `${req} .api-kind`), 'Transaction');
	await page.waitForSelector(`${req} .api-dataset [aria-label="1행 USER_ID"]`);

	// The picker previews columns and inserts in the current format.
	await push(page, req, 'Dataset 가져오기');
	assert.deepEqual(await texts(page, '.api-test-picker-item'),
		['DatasetdsSearchUSER_ID, DEPT, FROM, TO 외 1개', 'DatasetdsResultNAME', 'DatasetdsEmpty(컬럼 없음)']);
	await page.keyboard.press('Escape');
	assert.equal(await page.$('.api-test-picker-menu'), null);
	await push(page, req, 'Dataset 가져오기');
	await push(page, '.api-test-picker-menu', 'DatasetdsResult');
	await page.waitForFunction(at => [...document.querySelectorAll(at)].at(-1)?.getAttribute('aria-pressed') === 'true', {}, `${req} .api-dataset-tabs button`);
	assert.deepEqual(await texts(page, `${req} .api-dataset-tabs button`), ['inCond 1', 'dsResult 0']);

	// Every wire format keeps both Datasets, in the table and in the source.
	const editor = `${req} .cm-content`;
	for (const [label, start, part] of [['Platform XML', '<Root', '<Dataset id="dsResult">'], ['Nexacro JSON', '"Parameters"', '"id": "dsResult"'], ['SSV', 'SSV:', 'Dataset:dsResult']]) {
		await push(page, `${req} .api-body-tools`, label);
		await waitText(page, `${req} .api-dataset-tabs`, 'dsResult');
		await push(page, `${req} .api-test-tabs-end`, '원문');
		await waitText(page, editor, start);
		await page.waitForFunction(value => window.sent.filter(msg => msg.type === 'apiSaveEdits').at(-1)?.edits.searchUsers.body.includes(value), {}, part);
		await push(page, `${req} .api-test-tabs-end`, 'Dataset');
	}
	await push(page, `${req} .api-test-tabs-end`, '원문');
	await push(page, `${req} .api-body-tools`, 'SSV 보기');
	await waitText(page, editor, 'N | hong | DEV');
	await push(page, `${req} .api-body-tools`, 'SSV 보기');

	// Ctrl+Enter sends from the body editor without adding a line.
	await page.click(editor);
	const body = (await sendWith(page, () => press(page, 'Enter', 'Control'))).body;
	assert.ok(body.startsWith('SSV:') && !body.includes('\n'));

	// A name still being typed in the table is part of what is sent.
	await push(page, `${req} .api-test-tabs-end`, 'Dataset');
	await fill(page, `${req} [aria-label="Parameter ID"]`, 'mode');
	const sent = await sendWith(page, () => press(page, 'Enter', 'Control'));
	assert.ok(sent.body.includes('mode:STRING=Y') || sent.body.includes('mode=Y'), sent.body.replaceAll(RS, '|'));

	// Resetting a changed draft goes back to the screen.
	await page.click(`${req} .api-chip`);
	await page.waitForSelector(`${req} .api-chip`, { hidden: true });
	assert.ok(!('searchUsers' in (await last(page, 'apiSaveEdits')).edits));
}

/** Editing one cell of a JSON body keeps the numbers next to it as numbers. */
async function jsonTokens(page) {
	await open(page, '[GET] 요청3');
	await push(page, `${req} .api-test-tablist`, 'Body');
	await fill(page, `${req} [aria-label="1행 NAME"]`, 'kim');
	const { body } = await sendWith(page, () => page.click('.api-bar-send'));
	const [cells] = JSON.parse(body).Datasets[0].Rows;
	assert.deepEqual([cells.NAME, cells.AGE, cells.OK], ['kim', 30, true]);
}

async function cookies(page) {
	const note = `${req} .api-test-cookies .api-test-note`, line = `${req} .api-test-cookie-line`;
	await page.evaluate(() => window.send({ type: 'apiCookies', cookies: [{ name: 'sid', value: 'abc', domain: 'localhost', path: '/', hostOnly: true, secure: false, httpOnly: true }] }));
	await open(page, 'searchUsers');
	await push(page, `${req} .api-test-tablist`, 'Cookies');
	await waitText(page, note, '쿠키 1개를 자동으로');
	assert.deepEqual(await texts(page, line), ['sid=abclocalhost/']);
	await page.type(`${req} .api-test-cookies textarea`, 'theme=dark');
	await waitText(page, note, 'Cookie Jar는 쓰지 않습니다');
	assert.deepEqual(await texts(page, line), ['Cookie: theme=dark']);
	assert.match(await text(page, `${req} [role="tab"][aria-selected="true"]`), /직접/);
}

async function response(page) {
	await respond(page, {
		body: ssvError, size: 2048, headers: [['Content-Type', 'text/plain'], ['X-Auth-Token', 't1']],
		setCookies: [{ header: 'SID=xyz; Path=/app; HttpOnly', url: 'http://localhost:8080/' }, { header: 'broken', url: 'http://localhost:8080/' }],
	});
	await page.click('.api-bar-send');
	await waitText(page, '.api-logical.error', 'ErrorCode: -1');
	assert.match(await text(page, '.api-logical.error'), /권한이 없습니다/);
	assert.match(await text(page, `${res} .api-test-res-head`), /응답200 OK24 ms2\.0 KB/);
	assert.match(await text(page, `${res} .api-dataset`), /outList.*홍길동/s);
	const views = () => texts(page, `${res} [aria-label="본문 보기"] button`);
	assert.deepEqual(await views(), ['Dataset', 'SSV 보기', 'Raw']);
	await push(page, `${res} .api-test-tabs-end`, 'SSV 보기');
	await waitText(page, `${res} .cm-content`, 'N | 홍길동');

	// The Raw view stays for the next response, and Dataset returns after a plain one.
	await push(page, `${res} .api-test-tabs-end`, 'Dataset');
	await respond(page, { body: '{"a":1}', headers: [['Content-Type', 'application/json']] });
	await page.click('.api-bar-send');
	await waitText(page, `${res} .cm-content`, '"a": 1');
	assert.deepEqual(await views(), ['Pretty', 'Raw']);
	assert.equal(await page.$('.api-logical'), null);
	await push(page, `${res} .api-test-tabs-end`, 'Raw');
	await page.click('.api-bar-send');
	await waitText(page, `${res} .cm-content`, '{"a":1}');

	// Tables of the received headers and cookies; the tab stays selected as well.
	await respond(page, {
		headers: [['X-Auth-Token', 't1']], body: ssvError, truncated: true, size: 30 * 1024 * 1024,
		setCookies: [{ header: 'SID=xyz; Path=/app; HttpOnly', url: 'http://localhost:8080/' }, { header: 'broken', url: 'http://localhost:8080/' }],
	});
	await push(page, `${res} .api-test-tablist`, 'Headers');
	await page.click('.api-bar-send');
	await page.locator('[aria-label="X-Auth-Token 환경 변수로 저장"]').click();
	const { config } = await last(page, 'apiSaveConfig');
	assert.deepEqual(config.environments[0].variables.at(-1), { key: 'X_Auth_Token', value: 't1', secret: true });
	assert.equal(await page.$('.api-logical'), null, 'a cut response cannot tell its ErrorCode');
	assert.match(await text(page, `${res} .api-test-res-head`), /≥ 30\.00 MB/);
	await push(page, `${res} .api-test-tablist`, 'Cookies');
	assert.deepEqual(await texts(page, `${res} .api-test-table tr`), ['SIDxyzlocalhost/app · HttpOnly · 세션', '(무시됨)broken']);

	await push(page, `${res} .api-test-tablist`, 'Body');
	for (const [type, part] of [['application/octet-stream', '압축/바이너리(nDataType=1)'], ['image/png', '글자가 아닌 응답(image/png)']]) {
		await respond(page, { headers: [['Content-Type', type]], binary: true, size: 512 });
		await page.click('.api-bar-send');
		await waitText(page, res, part);
	}
	await respond(page, { error: 'self-signed certificate' });
	await page.click('.api-bar-send');
	const retried = await sendWith(page, () => push(page, `${res} .api-test-error`, 'SSL 검증 끄고 다시 보내기'));
	assert.equal(retried.insecure, true);
	await page.click(`${req} .api-chip.warn`);
	await page.waitForSelector(`${req} .api-chip.warn`, { hidden: true });
}

async function popups(page) {
	// A missing variable leads to the settings. The popup belongs to the API tab, so another tab hides it.
	await open(page, '[GET] 요청1');
	await fill(page, url, '{{host}}/a');
	await push(page, '.api-test-warn', '환경 변수 설정');
	await page.waitForSelector(pop);
	assert.equal(await page.$eval(pop, node => !!node.closest('.api-test')), true);
	await openTab(page, 'Script');
	await page.waitForSelector(pop, { hidden: true });
	await openTab(page, 'API');
	await page.waitForSelector(pop, { visible: true });
	assert.equal(await page.$eval(side, node => node.inert), false, 'the list is still open');

	await page.click(`${pop} [aria-label="환경 추가"]`);
	assert.deepEqual(await page.$$eval(`${pop} [aria-label="변수 이름"]`, nodes => nodes.map(node => node.value)), ['baseUrl', 'X_Auth_Token']);
	assert.deepEqual(await page.$$eval(`${pop} [aria-label="변수 값"]`, nodes => nodes.map(node => [node.value, node.type])), [['', 'text'], ['', 'password']]);
	await fill(page, `${pop} [aria-label="타임아웃(초)"]`, '700');
	await waitText(page, `${pop} footer`, '1~600초');
	await fill(page, `${pop} [aria-label="타임아웃(초)"]`, '45');
	await push(page, `${pop} footer`, '저장');
	await page.waitForSelector(pop, { hidden: true });
	const { config } = await last(page, 'apiSaveConfig');
	assert.deepEqual([config.timeoutMs, config.active, config.environments.map(env => env.name)], [45000, 'local', ['local', 'env2']]);

	// Cookie values: Escape drops the edit and keeps the popup, Enter saves.
	await page.click('[aria-label="쿠키"]');
	await waitText(page, `${pop} .api-test-pop-title`, '쿠키 관리 (1)');
	const value = `${pop} [aria-label="sid 값"]`;
	await fill(page, value, 'zzz');
	await page.keyboard.press('Escape');
	assert.equal(await page.$eval(value, node => node.value), 'abc');
	const sets = await count(page, 'apiSetCookies');
	await fill(page, value, 'new');
	await page.keyboard.press('Enter');
	await waitCount(page, 'apiSetCookies', sets);
	assert.deepEqual((await last(page, 'apiSetCookies')).add.map(cookie => [cookie.name, cookie.value, cookie.httpOnly]), [['sid', 'new', true]]);
	await page.type(`${pop} [aria-label="Cookie 문자열"]`, 'Cookie: a=1; b=2');
	await push(page, pop, '문자열로 쿠키 추가');
	assert.deepEqual((await last(page, 'apiSetCookies')).add.map(cookie => cookie.name), ['a', 'b']);
	await push(page, `${pop} footer`, '전체 비우기');
	await waitText(page, `${pop} .api-test-pop-title`, '쿠키 관리 (0)');
	assert.equal(await page.$eval(pop, node => node === document.activeElement), true, 'Escape still reaches the popup');
	await page.keyboard.press('Escape');
	await page.waitForSelector(pop, { hidden: true });

	await page.click('[aria-label="cURL 가져오기"]');
	await page.waitForFunction(() => document.activeElement?.ariaLabel === 'cURL 명령');
	await page.keyboard.type('curl -X PUT http://localhost:8080/items/1');
	await push(page, `${pop} footer`, '가져오기');
	await waitText(page, '.api-card-title', 'PUT /items/1');
	assert.equal(await page.$(pop), null);
}

export default async function (page) {
	page.setDefaultTimeout(5000);
	await page.setViewport({ width: 1300, height: 860 });
	await page.evaluate((formXml, blank) => {
		const { apiState } = window.getMockState();
		const wire = { version: '1.0', Parameters: [], Datasets: [{ id: 'ds', ColumnInfo: { Column: ['NAME', 'AGE', 'OK'].map(id => ({ id, type: 'STRING' })) },
			Rows: [{ NAME: 'lee', AGE: 30, OK: true, _RowType_: 'N' }] }] };
		apiState.requests = [
			{ method: 'GET', url: '{{baseUrl}}/a', ...blank, id: 'r1', name: '[GET] 요청1' },
			{ method: 'DELETE', url: '{{baseUrl}}/d', ...blank, bodyMode: 'nexacro-json', body: JSON.stringify(wire), id: 'r3', name: '[GET] 요청3' },
		];
		apiState.shared = [{ method: 'POST', url: '{{baseUrl}}/login', ...blank, id: 's1', name: '로그인' }];
		window.send({ type: 'projectInfo', project: {
			projectName: 'demo', xprjPath: 'C:/demo/demo.xprj', screenIds: ['Desktop_screen'], servicePrefixes: ['svc'],
			serviceUrls: { svc: 'http://localhost:8080/api/' }, globalDatasets: [], components: [], toolsFound: true, sdkFound: true,
		} });
		window.loadForm(formXml);
	}, xfdl, base);
	await openTab(page, 'API');
	await page.waitForSelector(row('로그인'));
	for (const part of [layout, sidebar, requestBody, jsonTokens, cookies, response, popups]) {
		try { await part(page); } catch (error) { throw new Error(`${part.name}: ${error.message}`, { cause: error }); }
	}
	// A narrow window folds the list away and keeps the cards whole.
	await page.setViewport({ width: 700, height: 380 });
	await page.waitForFunction(() => document.querySelector('.api-side').inert);
	assert.ok(await page.$eval('.api-body-tools, .api-bar', node => node.scrollWidth <= node.clientWidth + 1));
}
