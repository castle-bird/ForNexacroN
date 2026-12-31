import assert from 'node:assert/strict';
import { languageServer } from './linksLanguage.mjs';
import { openTab } from './ui.mjs';

const JAVA = `package sample.user;

@Mapper
public interface UserMapper {
	User selectUser(String id);
}
`;
const XML = `<mapper namespace="sample.user.UserMapper">
	<select id="selectUser">
		select name from users where id = #{id}
	</select>
</mapper>
`;
const cm = kind => `[data-testid="editor-link-${kind}"] .cm-content`;

export default async function (page) {
	const tabs = '.canvas-frame [role="tab"]';
	const sent = type => page.evaluate(t => window.sent.filter(m => m.type === t), type);
	const waitSent = (type, count) => page.waitForFunction((t, n) => window.sent.filter(m => m.type === t).length >= n, {}, type, count);
	const chord = async key => {
		await page.keyboard.down('Control');
		await page.keyboard.press(key);
		await page.keyboard.up('Control');
	};
	const textOf = kind => page.evaluate(k => window.files[k].text, kind);

	// 확장 쪽 흉내: 버전을 확인해 받아들이거나 지금 내용과 함께 거부한다
	await page.evaluate((java, xml) => {
		window.files = { mapper: { token: 1, path: 'app/UserMapper.java', text: java, version: 5 }, mybatis: { token: 2, path: 'sql/User.xml', text: xml, version: 1 } };
		window.linkDelay = 0;
		window.push = (kind, dirty = false) => window.send({ type: 'linked', kind, ...window.files[kind], dirty });
		window.outside = (kind, text) => { Object.assign(window.files[kind], { text, version: window.files[kind].version + 1 }); };
		window.onSent = msg => {
			const file = window.files[msg.kind];
			if (msg.type === 'findLinkFiles') {
				const item = name => ({ file: `C:/work/app/${name}`, name, dir: 'app', role: 'Controller', fit: true });
				setTimeout(() => window.send({ type: 'linkFiles', kind: msg.kind, query: msg.query, files: msg.query === 'none' ? [] : [item('OrderController.java')], suggestions: [item('SampleController.java')] }));
			} else if (msg.type === 'setLinkText') {
				setTimeout(() => {
					const ok = msg.version === file.version && msg.token === file.token;
					if (ok) { Object.assign(file, { text: msg.text, version: file.version + 1 }); }
					window.afterApply?.();
					window.send({ type: 'linkAck', kind: msg.kind, token: msg.token, requestId: msg.requestId, ok, version: file.version, ...file.text !== msg.text && { text: file.text } });
				}, window.linkDelay);
			} else if (msg.type === 'unlink') {
				setTimeout(() => window.send({ type: 'linked', kind: msg.kind }));
			}
		};
		window.send({ type: 'linkOptions', sqlDialect: 'oracle' });
		window.send({ type: 'transactionWrappers', wrappers: [{ name: 'gfnTran', fields: { svcId: [{ arg: 0 }], url: ['svc::', { arg: 1 }], inDs: [{ arg: 2 }], outDs: [{ arg: 3 }] } }] });
	}, JAVA, XML);

	// 1. 연결 안 한 탭: 흐리게, 이름 추천과 검색 결과에서 연결
	await page.waitForSelector(tabs);
	assert.deepEqual((await page.$$eval(tabs, els => els.map(el => el.textContent))).filter(label => label !== 'ERD'), ['Design', 'Script', 'Source', 'API', 'Controller', 'Service', 'ServiceImpl', 'Mapper', 'Mybatis']);
	assert.equal(await page.$$eval(tabs + '.unlinked', els => els.length), 5);
	await openTab(page, 'Controller');
	await page.waitForSelector('[data-testid="link-controller"] ul[aria-label="추천 파일"] button');
	await page.type('[aria-label="Controller 파일 검색"]', 'none');
	await page.waitForFunction(() => document.querySelector('[data-testid="link-controller"]').textContent.includes('검색 결과가 없습니다'));
	await page.click('[aria-label="Controller 파일 검색"]', { clickCount: 3 });
	await page.keyboard.type('order');
	await page.waitForSelector('ul[aria-label="검색 결과"] button');
	await page.click('ul[aria-label="검색 결과"] button');
	assert.deepEqual(await sent('link'), [{ type: 'link', kind: 'controller', path: 'C:/work/app/OrderController.java' }]);
	await page.focus('[aria-label="Controller 파일 검색"]');
	await chord('KeyZ');
	assert.equal(await page.evaluate(() => window.leakedUndo), 0, '검색칸의 Ctrl+Z가 화면 되돌리기로 새면 안 된다');

	// 2. 연결한 탭: 색, 입력, 저장 안 함 표시, 반영을 기다린 뒤 저장
	await page.evaluate(() => { window.push('mapper'); window.push('mybatis'); window.linkDelay = 60; });
	await openTab(page, 'Mapper');
	await page.waitForSelector(cm('mapper'));
	await page.waitForFunction(() => document.querySelectorAll('[data-testid="editor-link-mapper"] .cm-line span[class]').length > 5);
	await page.click(cm('mapper'));
	await chord('End');
	await page.keyboard.type('// 끝');
	await chord('KeyS');
	await waitSent('saveLink', 1);
	assert.equal(await textOf('mapper'), `${JAVA}// 끝`, '저장 요청은 마지막 입력이 반영된 뒤에 보낸다');
	assert.ok(await page.$(tabs + '.dirty'));
	await page.evaluate(() => window.push('mapper'));
	await page.waitForFunction(() => !document.querySelector('.canvas-frame .dirty'));

	// 3. 보내는 중에 다른 줄이 밖에서 바뀌면 둘 다 남는다
	await page.keyboard.type('A');
	await page.evaluate(() => window.outside('mapper', window.files.mapper.text.replace('package sample.user;', 'package sample.member;')));
	await page.waitForFunction(() => window.files.mapper.text.endsWith('// 끝A') && window.files.mapper.text.startsWith('package sample.member;'));
	assert.equal(await page.$('[data-testid="link-notice"]'), null);

	// 4. 같은 자리에 서로 넣어 겹치면 알리고 Ctrl+Z로 되찾을 수 있다
	await page.keyboard.type('B');
	await page.evaluate(() => window.outside('mapper', `${window.files.mapper.text}밖`));
	await page.waitForSelector('[data-testid="link-notice"]');
	const lastLine = () => page.$$eval('[data-testid="editor-link-mapper"] .cm-line', els => els.at(-1).textContent);
	assert.equal(await lastLine(), '// 끝A밖');
	await chord('KeyZ');
	await page.waitForFunction(() => window.files.mapper.text.endsWith('// 끝AB'));
	assert.equal(await page.evaluate(() => window.leakedUndo), 0);

	// 문서가 그대로인데 거부되면 되풀이해 보내지 않고, 다음 입력 때 다시 보낸다
	const before = (await sent('setLinkText')).length;
	await page.evaluate(() => {
		window.accept = window.onSent;
		window.onSent = msg => msg.type === 'setLinkText' && window.send({ type: 'linkAck', kind: msg.kind, token: msg.token, requestId: msg.requestId, ok: false, version: msg.version, text: window.files[msg.kind].text });
	});
	await page.keyboard.type('C');
	await page.waitForFunction(() => document.querySelector('[data-testid="link-notice"]')?.textContent.includes('적용하지 못했습니다'));
	assert.equal((await sent('setLinkText')).length, before + 1);
	await page.evaluate(() => { window.onSent = window.accept; });
	await page.keyboard.type('D');
	await page.waitForFunction(() => window.files.mapper.text.endsWith('// 끝ABCD'));

	// 반영 직후 밖에서 바뀐 내용은 성공 응답의 글로 받아 다음 입력에서 덮어쓰지 않는다
	await page.evaluate(() => {
		window.afterApply = () => { window.afterApply = undefined; window.outside('mapper', window.files.mapper.text.replace('interface', '/* outside */ interface')); };
	});
	await page.keyboard.type('E');
	await page.waitForFunction(() => document.querySelector('[data-testid="editor-link-mapper"]').textContent.includes('/* outside */'));
	await page.keyboard.type('F');
	await page.waitForFunction(() => window.files.mapper.text.includes('/* outside */') && window.files.mapper.text.endsWith('// 끝ABCDEF'));

	// 확인을 기다리는 동안의 입력은 바로 알리고, 겹치면 기다리던 저장과 연결 해제를 취소한다
	const count = async type => (await sent(type)).length;
	const [saves, unlinks] = [await count('saveLink'), await count('unlink')];
	await page.evaluate(() => { window.linkDelay = 400; window.sent = window.sent.filter(m => m.type !== 'linkDraft'); });
	await page.keyboard.type('GH');
	const last = (await sent('setLinkText')).at(-1);
	assert.ok(last.text.endsWith('// 끝ABCDEFG') && last.base.endsWith('// 끝ABCDEF'));
	const [draft] = await sent('linkDraft');
	assert.deepEqual([draft.token, draft.requestId, draft.text.endsWith('// 끝ABCDEFGH')], [1, last.requestId, true]);
	await page.evaluate(() => window.outside('mapper', `${window.files.mapper.text}밖`));
	await chord('KeyS');
	await page.click('[data-testid="link-mapper"] [aria-label="연결 해제"]');
	await page.waitForFunction(() => document.querySelector('[data-testid="link-notice"]')?.textContent.includes('실행하지 않았습니다'));
	assert.deepEqual([await count('saveLink'), await count('unlink')], [saves, unlinks]);
	assert.equal((await sent('linkDraft')).at(-1).text, undefined, '합친 입력은 확장에서도 지운다');
	await page.evaluate(() => { window.linkDelay = 0; });
	await page.click(cm('mapper'));
	await chord('KeyZ');
	await page.waitForFunction(() => window.files.mapper.text.endsWith('// 끝ABCDEFGH'));

	// 파일 이름만 바뀌면 편집기와 실행 취소 기록이 그대로다
	await page.evaluate(() => { window.files.mapper.path = 'app/MemberMapper.java'; window.push('mapper'); });
	await page.waitForFunction(() => document.querySelector('[data-testid="link-mapper"] .link-path').textContent === 'app/MemberMapper.java');
	await chord('End');
	await page.keyboard.type('!');
	await page.waitForFunction(() => window.files.mapper.text.includes('!'));
	await chord('KeyZ');
	await page.waitForFunction(() => !window.files.mapper.text.includes('!') && window.files.mapper.text.endsWith('// 끝ABCDEFGH'));

	// 5. 입력이 없을 때 밖에서 바뀐 내용을 따라간다
	await page.evaluate(java => { window.outside('mapper', java); window.push('mapper'); }, JAVA);
	await page.waitForFunction(() => !document.querySelector('[data-testid="editor-link-mapper"]').textContent.includes('끝'));

	// 6. M 아이콘과 F12로 이동을 요청하고, 확장이 알려 준 탭의 자리를 보여 준다
	await page.evaluate(() => window.send({ type: 'mapperLinks', kind: 'mapper', token: 1, version: window.files.mapper.version, items: [{ line: 4, ch: 6, length: 10, direction: 'xml', targetFile: 'User.xml', id: 'selectUser' }] }));
	await page.waitForSelector('.cm-mapper-icon');
	await page.click('.cm-mapper-icon');
	await waitSent('linkDefinition', 1);
	assert.deepEqual(await sent('linkDefinition'), [{ type: 'linkDefinition', kind: 'mapper', token: 1, version: await page.evaluate(() => window.files.mapper.version), line: 4, ch: 6 }]);
	await page.evaluate(() => window.send({ type: 'revealLink', kind: 'mybatis', range: { line: 1, ch: 13, endLine: 1, endCh: 23 } }));
	await page.waitForSelector(cm('mybatis'), { visible: true });
	await page.waitForFunction(() => String(getSelection()) === 'selectUser');
	await page.keyboard.press('F12');
	await waitSent('linkDefinition', 2);
	assert.equal((await sent('linkDefinition'))[1].line, 1);

	// 7. 매퍼 XML 안의 SQL 색과 방언(Oracle) 키워드 자동완성
	assert.ok(await page.$$eval('[data-testid="editor-link-mybatis"] .cm-line', els => [...els[2].querySelectorAll('span')].some(el => el.textContent === 'select')));
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('End');
	await page.keyboard.type(' rown');
	await page.waitForFunction(() => [...document.querySelectorAll('.cm-tooltip-autocomplete .cm-completionLabel')].some(el => /^rownum$/i.test(el.textContent)));
	await page.keyboard.press('Escape');

	// 8. 연결 해제도 마지막 입력이 반영된 뒤에. 없어진 파일은 경로를 알려 준다
	await page.keyboard.type('X');
	await page.click('[data-testid="link-mybatis"] [aria-label="연결 해제"]');
	await waitSent('unlink', 1);
	assert.match(await textOf('mybatis'), / rownX\n/);
	await page.waitForSelector('[aria-label="Mybatis 파일 검색"]');
	await page.evaluate(() => window.send({ type: 'linked', kind: 'mybatis', token: 3, path: 'sql/Gone.xml' }));
	await page.waitForFunction(() => document.querySelector('.link-missing')?.textContent.includes('sql/Gone.xml'));

	// 9. Script의 transaction URL에서 F12·Ctrl+클릭. 다른 자리에서는 아무것도 보내지 않는다
	await openTab(page, 'Script');
	await page.click('[data-testid="editor-script"] .cm-content');
	await chord('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('this.gfnTran("list", "user/list.do", "dsIn=dsSearch", "dsList=out");');
	await page.keyboard.press('Escape');
	await page.keyboard.press('F12');
	assert.deepEqual(await sent('openTransaction'), []);
	const point = await page.evaluate(() => {
		const walker = document.createTreeWalker(document.querySelector('[data-testid="editor-script"] .cm-content'), NodeFilter.SHOW_TEXT);
		while (walker.nextNode()) {
			const at = walker.currentNode.data.indexOf('user/list');
			if (at >= 0) {
				const range = document.createRange();
				range.setStart(walker.currentNode, at);
				range.setEnd(walker.currentNode, at + 4);
				const rect = range.getBoundingClientRect();
				return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
			}
		}
	});
	const request = { type: 'openTransaction', url: 'svc::user/list.do', inDatasets: 'dsIn=dsSearch', outDatasets: 'dsList=out' };
	await page.mouse.click(point.x, point.y);
	await page.keyboard.press('F12');
	assert.deepEqual(await sent('openTransaction'), [request]);
	await page.keyboard.down('Control');
	await page.mouse.click(point.x, point.y);
	await page.keyboard.up('Control');
	assert.deepEqual(await sent('openTransaction'), [request, request]);
	await page.evaluate(() => window.send({ type: 'linkNotice', message: 'Controller 매핑을 찾지 못했습니다.' }));
	await page.waitForSelector('[data-testid="link-notice"]');
	const version = await page.evaluate(() => window.getMockState().docVersion);
	await page.keyboard.press('Space');
	await page.waitForFunction(v => window.getMockState().docVersion > v, {}, version);
	await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve))));
	assert.ok(await page.$('[data-testid="link-notice"]'), '화면 편집이 반영돼도 안내는 남는다');

	// In a narrow editor the tabs scroll and the buttons on the right stay visible.
	await page.setViewport({ width: 760, height: 600 });
	const visible = selector => page.waitForFunction(value => {
		const box = [...document.querySelectorAll(value)].at(-1).getBoundingClientRect();
		return box.width > 0 && box.left >= 0 && box.right <= document.querySelector('.canvas-frame > .tab-bar').getBoundingClientRect().right;
	}, {}, selector);
	await openTab(page, 'Mybatis');
	await visible('.canvas-frame [role="tab"].active');
	await visible('.canvas-frame > .tab-bar > button');

	await page.setViewport({ width: 1200, height: 800 });
	await languageServer(page, { JAVA, XML, cm, sent, waitSent, textOf, tabs });
}
