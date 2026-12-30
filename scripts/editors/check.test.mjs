import assert from 'node:assert/strict';
import { openDesign, openTab } from './ui.mjs';

const xml = `<FDL><Form id="Main" width="600" height="300">
<Layouts><Layout>
<Div id="Group" left="0" top="0" width="200" height="100"><Layouts><Layout>
<Button id="Broken" left="Ghost:10" top="10" width="100" height="24"/>
</Layout></Layouts></Div>
<Button id="Target" left="10" top="110" width="100" height="24" onclick="missing_onclick"/>
<Panel id="Panel00" left="10" top="150" width="140" height="60">
<Contents><PanelItem id="entry" componentid="Gone"/></Contents>
</Panel>
</Layout></Layouts>
<Objects><Dataset id="Target"/></Objects>
<Bind><BindItem id="binding" compid="Target" datasetid="missing" columnid="name" propid="text"/></Bind>
</Form></FDL>`;

const clean = xml.replace('Ghost:10', '10').replace(' onclick="missing_onclick"', '')
	.replace('componentid="Gone"', 'componentid="Target"')
	.replace('Dataset id="Target"', 'Dataset id="names"').replace('datasetid="missing"', 'datasetid="names"');

const badge = '[data-testid="check-badge"]';
const popup = 'dialog[aria-label="화면 점검"]';
const issue = code => `${popup} [data-issue-code="${code}"]`;
const rowCodes = page => page.$$eval(popup + ' [data-issue-code]', rows => rows.map(row => row.dataset.issueCode));
const filter = type => `${popup} [data-check-filter="${type}"]`;
const activeSource = '[data-testid="editor-source"] .cm-activeLine';

export default async function test(page) {
	await page.setViewport({ width: 700, height: 380 });
	await openDesign(page, xml);
	await page.waitForSelector(badge + ' .codicon-error');
	assert.equal(await page.$eval(badge, button => button.textContent.trim()), '5');
	assert.equal(await page.$eval(badge, button => button.title), '화면 점검: 오류 4건, 경고 1건');
	assert.ok(await page.$('[data-outline="Main/Group/Broken"] .tree-badge.codicon-error'));
	assert.ok(await page.$('[data-outline="Main/Target"] .tree-badge.codicon-error'));
	assert.ok(await page.$('[data-outline="Main/Panel00"] .tree-badge.codicon-error'));

	// A warning-only row shows a warning, even when there are errors elsewhere on the screen.
	await page.evaluate(text => window.loadForm(text), xml.replace('compid="Target"', 'compid="Group.form.Broken"'));
	await page.waitForSelector('[data-outline="Main/Target"] .tree-badge.codicon-warning');
	await page.evaluate(text => window.loadForm(text), xml);
	await page.waitForSelector('[data-outline="Main/Target"] .tree-badge.codicon-error');

	await page.click('[data-outline="Main/Group"] .chevron');
	await page.click(badge);
	await page.waitForSelector(popup);
	const box = await (await page.$(popup)).boundingBox();
	assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 700 && box.y + box.height <= 380);
	assert.equal(await page.$eval(badge, button => button.ariaExpanded), 'true');
	assert.equal((await rowCodes(page)).length, 5);
	await page.click(filter('warning'));
	assert.deepEqual(await rowCodes(page), ['missing-handler']);
	await page.click(filter('error'));
	assert.deepEqual((await rowCodes(page)).sort(), ['duplicate-id', 'missing-dataset', 'missing-panel-item', 'position-missing-ref']);
	await page.click(filter('all'));
	assert.equal((await rowCodes(page)).length, 5);

	await page.click(issue('position-missing-ref') + ' .check-issue-main');
	await page.waitForSelector('[data-outline="Main/Group/Broken"][aria-selected="true"]');
	await page.waitForSelector('pierce/[data-component="Broken"][aria-pressed="true"]');

	await page.click(badge);
	await page.click(issue('missing-dataset') + ' [aria-label="Source로 이동"]');
	await page.waitForFunction(() => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent === 'Source');
	await page.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('<BindItem id="binding"'), {}, activeSource);

	await openTab(page, 'Design');
	await page.click(badge);
	await page.click(issue('duplicate-id') + ' .check-issue-main');
	await page.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('<Dataset id="Target"'), {}, activeSource);
	await openTab(page, 'Design');

	await page.click(badge);
	await page.evaluate(text => window.loadForm(text), clean);
	await page.waitForSelector(badge + ' .codicon-pass');
	assert.equal(await page.$eval(badge, button => button.title), '화면 점검: 문제 없음');
	assert.equal(await page.$eval(popup + ' .empty-text', el => el.textContent), '발견된 문제가 없습니다.');
	assert.equal(await page.$('[data-outline="Main/Target"] .tree-badge.codicon-warning'), null);
	await page.keyboard.press('Escape');
	await page.waitForSelector(popup, { hidden: true });
	assert.equal(await page.$eval(badge, button => button.ariaExpanded), 'false');

	// A component pulled into a Panel still shows its Outline badge and selects from the Check popup.
	const panelIssue = `<FDL><Form id="Main" width="600" height="300"><Layouts><Layout>
		<Button id="InPanel" left="0" top="0" width="80" height="24" onclick="missing_in_panel"/>
		<Panel id="Panel00" left="10" top="10" width="200" height="80">
			<Contents><PanelItem id="item0" componentid="InPanel"/></Contents>
		</Panel>
	</Layout></Layouts></Form></FDL>`;
	await page.evaluate(text => window.loadForm(text), panelIssue);
	await page.waitForSelector('[data-outline="Main/Panel00/InPanel"] .tree-badge.codicon-warning');
	await page.click(badge);
	await page.click(issue('missing-handler') + ' .check-issue-main');
	await page.waitForSelector('[data-outline="Main/Panel00/InPanel"][aria-selected="true"]');
	await page.waitForSelector('pierce/[data-component="InPanel"][aria-pressed="true"]');
}
