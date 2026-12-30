import assert from 'node:assert/strict';
import { openTab } from './ui.mjs';

export default async function (page) {
	await page.waitForFunction(() => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent === 'Design');
	await openTab(page, 'Script');
	await page.waitForSelector('[data-testid="editor-script"] .cm-content');
	await page.waitForSelector('[data-testid="js-api-pane"]');

	await page.waitForSelector('[data-sdk="24.0.0.1100"]');

	// 1. 직접 타이핑 `this.` → 자동완성 팝업 즉시 표시 확인
	const beforeTyping = await page.$eval('[data-testid="editor-script"] .cm-content', el => el.textContent ?? '');
	await page.click('[data-testid="editor-script"] .cm-content');
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('this.');
	await page.waitForSelector('.cm-tooltip-autocomplete');
	const items = await page.$$eval('.cm-tooltip-autocomplete .cm-completionLabel', els => els.map(el => el.textContent));
	assert.ok(items.includes('transaction'), `expected Form.transaction in completions, got: ${items.join(', ')}`);
	assert.ok(items.includes('gfnAlert'), `expected included gfnAlert in completions, got: ${items.join(', ')}`);

	// 2. 지연 ack 중 타이핑 + Script → Source → Script 탭 전환에도 대기 입력과 Ctrl+Z 히스토리 유지 검증
	await page.keyboard.press('Escape');
	await page.evaluate(() => { window.ackDelayMs = 60; });
	await page.keyboard.type('XYZ');
	await openTab(page, 'Source');
	await openTab(page, 'Script');
	await page.waitForFunction(() => window.getMockState().docScript.includes('this.XYZ'));
	await page.evaluate(() => { window.ackDelayMs = 5; });

	// 탭 왕복 후에도 Ctrl+Z가 유지되고 웹뷰 밖으로 새지 않는지 검증
	await page.click('[data-testid="editor-script"] .cm-content');
	for (let i = 0; i < 4; i++) {
		await page.keyboard.down('Control');
		await page.keyboard.press('KeyZ');
		await page.keyboard.up('Control');
		await new Promise(r => setTimeout(r, 25));
	}
	await new Promise(r => setTimeout(r, 80));
	const leaked = await page.evaluate(() => window.leakedUndo);
	assert.equal(leaked, 0, 'Ctrl+Z leaked out of CodeMirror to VS Code host');
	const afterUndo = await page.$eval('[data-testid="editor-script"] .cm-content', el => el.textContent ?? '');
	assert.equal(afterUndo, beforeTyping, `Ctrl+Z did not restore after tab switch; got: ${afterUndo}`);

	// 3. `]]>` 검증 거절(ok:false, reason:'validation') 뒤 바로 수정해도 버전 불일치 없이 정상 저장되는지 검증
	await page.keyboard.press('End');
	await page.keyboard.type('/*]]>*/');
	await page.waitForSelector('[data-testid="error-banner"]');
	for (let i = 0; i < 7; i++) {
		await page.keyboard.press('Backspace');
	}
	await page.keyboard.type('/*ok*/');
	await page.waitForFunction(() => window.getMockState().docScript.includes('/*ok*/'));

	// 거절 응답을 기다리는 동안 고친 글은 더 입력하지 않아도 문서에 들어가야 한다
	await page.evaluate(() => { window.ackDelayMs = 200; });
	await page.keyboard.type(']]>');
	await page.waitForFunction(() => window.sent.findLast(msg => msg.type === 'setCode')?.text.includes(']]>'));
	for (let i = 0; i < 3; i++) {
		await page.keyboard.press('Backspace');
	}
	await page.waitForFunction(() => window.sent.findLast(msg => msg.type === 'setCode')?.text.endsWith('/*ok*/'));
	await page.waitForFunction(() => window.getMockState().docScript.endsWith('/*ok*/'));
	await page.evaluate(() => { window.ackDelayMs = 5; });

	// 4. Source 탭 전환 → `<` 및 `<Button ` 자동완성 팝업 표시 확인
	await openTab(page, 'Source');
	await page.waitForSelector('[data-testid="editor-source"] .cm-content');
	await page.click('[data-testid="editor-source"] .cm-content');
	await page.keyboard.press('End');
	await page.keyboard.type('<');
	await page.waitForSelector('.cm-tooltip-autocomplete');
	const tagItems = await page.$$eval('.cm-tooltip-autocomplete .cm-completionLabel', els => els.map(el => el.textContent));
	assert.ok(tagItems.includes('Button'), `expected Button tag completion on '<', got: ${tagItems.join(', ')}`);
}
