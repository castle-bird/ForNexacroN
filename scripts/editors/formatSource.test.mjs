import assert from 'node:assert/strict';
import { docText, openDesign, openTab, press, waitDoc } from './ui.mjs';

export default async function (page) {
	page.setDefaultTimeout(4000);
	const xml = '<FDL><Form id="Main" width="600" height="300"><Layouts><Layout><Button id="Button00" left="0" top="0" width="80" height="24"/></Layout></Layouts>' +
		'<Script type="xscript5.1"><![CDATA[\n   this.a = 1;\n]]></Script></Form></FDL>';
	const formatted = [
		'<FDL>', '  <Form id="Main" width="600" height="300">', '    <Layouts>', '      <Layout>',
		'        <Button id="Button00" left="0" top="0" width="80" height="24"/>', '      </Layout>', '    </Layouts>',
		'    <Script type="xscript5.1"><![CDATA[\n   this.a = 1;\n]]></Script>', '  </Form>', '</FDL>',
	].join('\n');
	const format = async () => {
		await page.keyboard.down('Alt');
		await press(page, 'l', 'Control');
		await page.keyboard.up('Alt');
	};
	await openDesign(page, xml);
	await openTab(page, 'Source');
	await page.click('[data-testid="editor-source"] .cm-content');
	await format();
	await page.waitForFunction(expected => window.getMockState().docText.replace(/\r\n/g, '\n') === expected, {}, formatted);
	await press(page, 'z', 'Control');
	await page.waitForFunction(expected => window.getMockState().docText === expected, {}, xml);

	// A tag without its pair is reported and nothing changes.
	await press(page, 'End', 'Control');
	await page.keyboard.type('</X>');
	await waitDoc(page, '</FDL></X>');
	const broken = await docText(page);
	await format();
	await page.waitForFunction(() => document.querySelector('.toast-error')?.textContent.includes('짝이 맞지 않는'));
	assert.equal(await docText(page), broken);
}
