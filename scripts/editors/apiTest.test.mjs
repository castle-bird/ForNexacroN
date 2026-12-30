import assert from 'node:assert/strict';
import { openTab } from './ui.mjs';

const RS = '\x1e';
const US = '\x1f';

const xfdl = `<FDL version="2.1">
  <Form id="Form_Api" width="800" height="500">
    <Layouts><Layout><Button id="btnRun" left="20" top="20" width="100" height="30" text="조회"/></Layout></Layouts>
    <Objects>
      <Dataset id="dsSearch">
        <ColumnInfo>
          <Column id="USER_ID" type="STRING" size="64"/>
          <Column id="DEPT" type="STRING" size="64"/>
        </ColumnInfo>
        <Rows><Row><Col id="USER_ID">hong</Col><Col id="DEPT">DEV</Col></Row></Rows>
      </Dataset>
      <Dataset id="dsResult">
        <ColumnInfo><Column id="NAME" type="STRING" size="128"/></ColumnInfo>
      </Dataset>
    </Objects>
    <Script type="xscript5.1"><![CDATA[
this.fnSearch = function() {
  this.transaction("searchUsers", "svc::/users/list.do", "inCond=dsSearch:A", "dsResult=outList", "flag=Y", "fnCallback");
};
]]></Script>
  </Form>
</FDL>`;

const ssvErrorResponse = [
	'SSV:utf-8',
	'ErrorCode:INT=-1',
	'ErrorMsg:STRING=권한이 없습니다',
	'Dataset:outList',
	['_RowType_', 'NAME:STRING(128)'].join(US),
	['N', '홍길동'].join(US),
	'',
].join(RS) + RS;

export default async function (page) {
	page.setDefaultTimeout(5000);
	await page.setViewport({ width: 1300, height: 860 });
	await page.evaluate(text => {
		window.send({
			type: 'projectInfo',
			project: {
				projectName: 'demo', xprjPath: 'C:/demo/demo.xprj', screenIds: ['Desktop_screen'],
				servicePrefixes: ['svc'], serviceUrls: { svc: 'http://localhost:8080/api/' },
				globalDatasets: [], components: [], toolsFound: true, sdkFound: true,
			},
		});
		window.loadForm(text);
	}, xfdl);

	await openTab(page, 'API');
	await page.waitForSelector('.api-side');
	await page.waitForFunction(() => document.querySelector('.api-side')?.textContent.includes('searchUsers'));

	// Click the extracted transaction draft; SSV Dataset table should appear with inCond dataset.
	await page.evaluate(() => {
		[...document.querySelectorAll('.api-item-main')].find(el => el.textContent?.includes('searchUsers'))?.click();
	});
	await page.waitForSelector('.api-dataset');
	const urlValue = await page.$eval('[aria-label="요청 URL"]', el => el.value);
	assert.equal(urlValue, 'http://localhost:8080/api/users/list.do');
	assert.ok(await page.$eval('.api-dataset', el => el.textContent.includes('inCond')
		&& [...el.querySelectorAll('input')].some(input => input.value === 'USER_ID')));

	// Switching body mode from SSV to Platform XML converts the payload cleanly.
	await page.select('[aria-label="본문 형식"]', 'platform-xml');
	await page.click('[role="tablist"][aria-label="요청 보기"] [role="tab"]:nth-child(2)');
	await page.waitForFunction(() => document.querySelector('.api-test-editor .cm-content')?.textContent.includes('<Dataset id="inCond">'));
	await page.select('[aria-label="본문 형식"]', 'ssv');

	// Send request and receive HTTP 200 with ErrorCode=-1: logical error badge + response dataset rows must render.
	await page.evaluate(body => {
		window.apiResponder = msg => ({
			response: {
				status: 200, statusText: 'OK', url: msg.request.url,
				headers: [['Content-Type', 'text/plain; charset=utf-8']], setCookies: [],
				body, size: body.length, truncated: false, binary: false, timeMs: 24, redirects: 0,
			},
		});
	}, ssvErrorResponse);
	await page.click('.api-bar-send');
	await page.waitForSelector('.api-logical.error');
	const logicalText = await page.$eval('.api-logical.error', el => el.textContent);
	assert.match(logicalText, /ErrorCode:\s*-1/);
	assert.match(logicalText, /권한이 없습니다/);
	assert.ok(await page.$eval('.api-test-response .api-dataset', el => el.textContent.includes('outList') && el.textContent.includes('홍길동')));

	// Binary nDataType=1 response displays unsupported notice cleanly.
	await page.evaluate(() => {
		window.apiResponder = msg => ({
			response: {
				status: 200, statusText: 'OK', url: msg.request.url,
				headers: [['Content-Type', 'application/octet-stream']], setCookies: [],
				body: '', size: 512, truncated: false, binary: true, timeMs: 9, redirects: 0,
			},
		});
	});
	await page.click('.api-bar-send');
	await page.waitForFunction(() => document.querySelector('.api-test-response')?.textContent.includes('압축/바이너리(nDataType=1)'));

	// Environment and cURL dialogs open and close cleanly with Escape.
	await page.evaluate(() => [...document.querySelectorAll('.api-side button')].find(b => b.textContent?.includes('cURL 가져오기'))?.click());
	await page.waitForSelector('dialog[aria-label="cURL 가져오기"]');
	await page.keyboard.press('Escape');
	await page.waitForSelector('dialog[aria-label="cURL 가져오기"]', { hidden: true });
}
