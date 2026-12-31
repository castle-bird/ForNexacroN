import assert from 'node:assert/strict';
import { openTab } from './ui.mjs';

/** 정의로 이동, 언어 확장의 결과(자동완성·설명·힌트·문제·import), 뒤로·앞으로 기록 */
export async function languageServer(page, { JAVA, XML, cm, sent, waitSent, textOf, tabs }) {
	const active = label => page.waitForFunction((selector, text) => document.querySelector(selector + '.active')?.textContent === text, {}, tabs, label);
	const selected = text => page.waitForFunction(value => String(getSelection()) === value, {}, text);
	const caretLine = (kind, text) => page.waitForFunction((k, value) => document.querySelector(`[data-testid="editor-link-${k}"] .cm-activeLine`)?.textContent.includes(value), {}, kind, text);
	/** 글자의 가운데 좌표 */
	const at = async (kind, text) => {
		const point = await page.evaluate((selector, value) => {
			const walker = document.createTreeWalker(document.querySelector(selector), NodeFilter.SHOW_TEXT);
			while (walker.nextNode()) {
				const index = walker.currentNode.data.indexOf(value);
				if (index >= 0) {
					const range = document.createRange();
					range.setStart(walker.currentNode, index);
					range.setEnd(walker.currentNode, index + value.length);
					const box = range.getBoundingClientRect();
					return [box.x + box.width / 2, box.y + box.height / 2];
				}
			}
		}, cm(kind), text);
		assert.ok(point, text);
		return point;
	};
	const ctrlClick = async point => {
		await page.keyboard.down('Control');
		await page.mouse.click(...point);
		await page.keyboard.up('Control');
	};
	const typed = text => page.waitForFunction(value => window.files.mapper.text.includes(value), {}, text);
	const options = () => page.$$eval('.cm-tooltip-autocomplete li', els => els.map(el => el.textContent));

	await page.evaluate((java, xml) => {
		window.files = { mapper: { token: 11, path: 'app/UserMapper.java', text: java, version: 1 }, mybatis: { token: 12, path: 'sql/User.xml', text: xml, version: 1 } };
		window.push('mapper');
		window.push('mybatis');
	}, JAVA, XML);
	await openTab(page, 'Mapper');
	await page.waitForSelector(cm('mapper'), { visible: true });
	await page.click(cm('mapper'));

	// 1. Ctrl을 누르고 올리면 이름에만 밑줄이 생긴다
	await page.mouse.move(...await at('mapper', 'String'));
	assert.equal(await page.$('.cm-def-hover'), null);
	await page.keyboard.down('Control');
	await page.waitForFunction(() => document.querySelector('.cm-def-hover')?.textContent === 'String');
	assert.equal(await page.$eval('.cm-def-hover', el => getComputedStyle(el).cursor), 'pointer');
	await page.mouse.move(...await at('mapper', 'interface'));
	await page.waitForFunction(() => !document.querySelector('.cm-def-hover'));
	await page.keyboard.up('Control');

	// 2. 매퍼 표시가 없는 이름에서도 Ctrl+클릭으로 묻고, 커서를 더 만들지 않는다. 연결된 다른 탭이면 그 탭을 보여 준다
	const asked = (await sent('linkDefinition')).length;
	await ctrlClick(await at('mapper', 'String'));
	await waitSent('linkDefinition', asked + 1);
	const { ch, ...request } = (await sent('linkDefinition')).at(-1);
	assert.deepEqual(request, { type: 'linkDefinition', kind: 'mapper', token: 11, version: 1, line: 4 });
	assert.ok(ch >= 17 && ch <= 23);
	assert.equal(await page.$$eval('[data-testid="editor-link-mapper"] .cm-cursor', els => els.length), 1);
	await page.evaluate(() => window.send({ type: 'revealLink', kind: 'mybatis', range: { line: 1, ch: 13, endLine: 1, endCh: 23 } }));
	await active('Mybatis');
	await selected('selectUser');
	await page.mouse.click(500, 400, { button: 'back' });
	await active('Mapper');

	// 3. 같은 편집기 안의 이동도 뒤로·앞으로 버튼으로 오간다. 기록이 끝나면 VS Code에 넘긴다
	await page.click('[data-testid="editor-link-mapper"] .cm-line:last-child');
	await page.keyboard.press('F12');
	await waitSent('linkDefinition', asked + 2);
	await page.evaluate(() => window.send({ type: 'revealLink', kind: 'mapper', range: { line: 3, ch: 17, endLine: 3, endCh: 27 } }));
	await selected('UserMapper');
	await page.mouse.click(500, 400, { button: 'back' });
	await page.waitForFunction(() => !document.querySelector('[data-testid="editor-link-mapper"] .cm-activeLine').textContent);
	await page.mouse.click(500, 400, { button: 'forward' });
	await selected('UserMapper');
	assert.deepEqual(await sent('navigate'), []);
	await page.mouse.click(500, 400, { button: 'forward' });
	await waitSent('navigate', 1);
	assert.deepEqual(await sent('navigate'), [{ type: 'navigate', back: false }]);
	await page.evaluate(() => window.send({ type: 'linkNotice', message: '정의를 찾지 못했습니다.', brief: true }));
	await page.waitForFunction(() => document.querySelector('.toast')?.textContent === '정의를 찾지 못했습니다.');

	// 4. 언어 확장이 없으면 Java 키워드, 있으면 그 결과를 쓰고 늦게 온 import를 같이 넣는다
	await page.click('[data-testid="editor-link-mapper"] .cm-line:nth-child(5)');
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('sync');
	await page.waitForFunction(() => document.querySelector('.cm-tooltip-autocomplete')?.textContent.includes('synchronized'));
	await page.keyboard.press('Escape');
	await page.keyboard.type(' ');
	await page.evaluate(() => {
		window.languageServer = msg => msg.type === 'linkComplete' ? {
			result: { items: [
				{ label: 'Listener', display: 'Listener', type: 'interface', insert: 'Listener', snippet: false, sort: '2' },
				{ label: 'List', display: 'List', type: 'interface', detail: 'java.util', insert: 'List<${1:E}>', snippet: true, sort: '1' },
			] },
			details: [{ label: 'Listener' }, { label: 'List', info: 'An **ordered** collection', edits: [{ line: 0, ch: 20, endLine: 0, endCh: 20, insert: '\n\nimport java.util.List;' }] }],
		} : undefined;
	});
	await page.keyboard.type('Li');
	await page.waitForFunction(() => document.querySelectorAll('.cm-tooltip-autocomplete li').length === 2);
	assert.deepEqual(await options(), ['Listjava.util', 'Listener']);
	await page.waitForFunction(() => document.querySelector('.cm-completionInfo .md strong')?.textContent === 'ordered');
	// CodeMirror는 목록이 뜬 직후의 선택을 받지 않는다
	await new Promise(resolve => setTimeout(resolve, 100));
	await page.keyboard.press('Enter');
	await typed('sync List<E>');
	await typed('package sample.user;\n\nimport java.util.List;\n');
	await page.keyboard.type('User> all(); // Li');
	await typed('List<User> all(); // Li');
	assert.equal(await page.$('.cm-tooltip-autocomplete'), null, '주석 안에서는 자동완성을 열지 않는다');

	// 5. 설명과 파라미터 힌트. 설명 안의 HTML은 글자로만 보인다
	await page.evaluate(() => {
		window.languageServer = msg => msg.type === 'linkHover' ? { text: '```java\ninterface UserMapper\n```\n<img src=x> **매퍼**' } : undefined;
	});
	await page.mouse.move(...await at('mapper', 'UserMapper'));
	await page.waitForSelector('.cm-tooltip .ws-hover pre span[class]');
	assert.deepEqual(await page.$eval('.ws-hover', el => [el.querySelector('img'), el.querySelector('strong').textContent]), [null, '매퍼']);
	await page.mouse.move(5, 5);
	await page.evaluate(() => {
		window.languageServer = msg => msg.type === 'linkSignature' ? { signature: { label: 'all(int page)', params: [[4, 12]], active: 0, index: 1, count: 1 } } : undefined;
	});
	await page.keyboard.press('Enter');
	await page.keyboard.type('all(');
	await page.waitForFunction(() => document.querySelector('.ws-sig-active')?.textContent === 'int page');
	await page.keyboard.press('Escape');

	// 6. VS Code가 낸 문제: 밑줄, 빨간 탭, 오류 개수. 다른 파일을 연결하면 남지 않는다
	const diagnose = items => page.evaluate(list => window.send({ type: 'linkDiagnostics', kind: 'mapper', token: 11, version: window.files.mapper.version, items: list }), items);
	const problem = { line: 5, ch: 17, endLine: 5, endCh: 27, message: 'UserMapper cannot be resolved', source: 'Java' };
	await diagnose([{ ...problem, severity: 'error' }, { ...problem, severity: 'warning' }]);
	await page.waitForSelector('[data-testid="editor-link-mapper"] .cm-lintRange-error');
	assert.deepEqual(await page.$$eval(tabs + '.has-error', els => els.map(el => el.title)), ['app/UserMapper.java (오류 1)']);
	await diagnose([{ ...problem, severity: 'warning' }]);
	await page.waitForFunction(() => !document.querySelector('.cm-lintRange-error') && !document.querySelector('.has-error'));
	await diagnose([]);
	await page.waitForFunction(() => !document.querySelector('.cm-lintRange'));

	// 7. 붙여넣으면 빠진 import를 넣고 커서를 지킨다. 묻는 사이 글이 바뀌면 넣지 않는다
	const paste = text => page.evaluate(value => {
		const data = new DataTransfer();
		data.setData('text/plain', value);
		document.querySelector('[data-testid="editor-link-mapper"] .cm-content').dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
	}, text);
	await page.evaluate(() => {
		window.languageServer = msg => msg.type === 'linkAddImports' ? { edit: { line: 2, ch: 22, endLine: 2, endCh: 22, insert: '\nimport java.util.Map;' } } : undefined;
	});
	await paste('Map m;');
	await typed('import java.util.List;\nimport java.util.Map;\n');
	await page.keyboard.type(' // 뒤');
	await typed('Map m; // 뒤');
	assert.equal((await sent('linkAddImports')).at(-1).token, 11);
	const imports = (await sent('linkAddImports')).length;
	await page.evaluate(() => {
		window.languageServer = undefined;
		window.languageReplies = { ...window.languageReplies, linkAddImports: undefined };
	});
	await paste('Set s;');
	await waitSent('linkAddImports', imports + 1);
	await page.keyboard.type('!');
	await typed('Set s;!');
	await page.evaluate(() => window.send({ type: 'linkImports', id: window.sent.findLast(m => m.type === 'linkAddImports').id, edit: { line: 0, ch: 0, endLine: 0, endCh: 0, insert: 'STALE' } }));
	await page.keyboard.type('?');
	await typed('Set s;!?');
	assert.ok(!(await textOf('mapper')).includes('STALE'));

	// 8. SQL 자리에서는 SQL 키워드와 언어 확장의 결과를 함께, 태그 자리에서는 언어 확장이 없을 때 MyBatis 태그를 보인다
	await page.evaluate(() => {
		window.languageServer = msg => msg.type === 'linkComplete' ? { result: { items: [
			{ label: 'where', display: 'where', type: 'property', detail: 'MyBatis 태그', insert: '<where></where>', snippet: false },
			{ label: 'whenever', display: 'whenever', type: 'text', insert: 'whenever', snippet: false },
		] } } : undefined;
	});
	await openTab(page, 'Mybatis');
	await caretLine('mybatis', 'selectUser');
	await page.click('[data-testid="editor-link-mybatis"] .cm-line:nth-child(3)');
	await page.keyboard.press('End');
	await page.keyboard.type(' whe');
	await page.waitForFunction(() => {
		const labels = [...document.querySelectorAll('.cm-tooltip-autocomplete li')].map(el => el.textContent);
		return ['whereMyBatis 태그', 'whenever'].every(label => labels.includes(label)) && labels.some(label => /^where$/i.test(label));
	});
	await page.keyboard.press('Escape');
	await page.evaluate(() => { window.languageServer = undefined; });
	await page.click('[data-testid="editor-link-mybatis"] .cm-line:nth-child(4)');
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('<upd');
	await page.waitForFunction(() => document.querySelector('.cm-tooltip-autocomplete')?.textContent.includes('update'));

	// 9. Script 안의 함수로 이동한 자리도 뒤로·앞으로 버튼으로 오간다
	await openTab(page, 'Script');
	const scriptLine = text => page.waitForFunction(value => document.querySelector('[data-testid="editor-script"] .cm-activeLine')?.textContent.includes(value), {}, text);
	await page.click('[data-testid="editor-script"] .cm-line:last-child');
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('this.fnRun');
	await page.keyboard.press('Escape');
	await page.waitForFunction(() => window.getMockState().docScript.endsWith('this.fnRun'));
	await page.keyboard.press('F12');
	await scriptLine('this.fnRun = function');
	await page.mouse.click(400, 400, { button: 'back' });
	await page.waitForFunction(() => document.querySelector('[data-testid="editor-script"] .cm-activeLine').textContent === 'this.fnRun');
	await page.mouse.click(400, 400, { button: 'forward' });
	await scriptLine('this.fnRun = function');
}
