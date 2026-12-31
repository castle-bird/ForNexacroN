import assert from 'node:assert/strict';
import { docText, field, openTab, press, waitDoc } from './ui.mjs';

const form = '<FDL><Form id="Main" width="700" height="300"><Layouts><Layout>\n' +
	'<Div id="Box" left="0" top="0" width="200" height="100"><Layouts><Layout>' +
	'<Edit id="Name" left="10" top="10" width="100" height="24"/></Layout></Layouts></Div>\n' +
	'<Grid id="List" left="220" top="0" width="200" height="100" binddataset="dsUser"><Formats><Format id="default">' +
	'<Columns><Column size="80"/></Columns><Rows><Row size="24"/></Rows><Band id="body"><Cell text="bind:NAME" combodataset="dsUser" combocodecol="NAME"/></Band></Format></Formats></Grid>\n' +
	'<Static id="Note" left="0" top="150" width="100" height="24" text="A&#10;B"/>\n' +
	'</Layout></Layouts>\n' +
	'<Script type="xscript5.1"><![CDATA[this.fn = function() { this.dsUser.getColumn(0, "NAME"); this.gfn("dsUser=dsUser"); /* <Col id="NAME"> */ };]]></Script>\n' +
	'<Objects>\n  <Dataset id="dsUser">\n    <ColumnInfo>\n      <Column id="NAME" type="STRING" size="256"/>\n      <Column id="AGE" type="INT" size="10"/>\n    </ColumnInfo>\n' +
	'    <Rows>\n      <Row>\n        <Col id="NAME">Kim</Col>\n        <Col id="AGE">3</Col>\n      </Row>\n      <Row/>\n    </Rows>\n  </Dataset>\n</Objects>\n' +
	'<Bind><BindItem id="item0" compid="Box.form.Name" propid="value" datasetid="dsUser" columnid="NAME"/></Bind>\n</Form></FDL>';

export default async function (page) {
	page.setDefaultTimeout(4000);
	await page.waitForSelector('[data-testid="editor-script"]');
	await page.evaluate(text => {
		window.loadForm(text);
	}, form);
	await openTab(page, 'Design');
	const text = () => docText(page);
	const has = part => waitDoc(page, part);
	const label = name => '[aria-label="' + name + '"]';
	const click = name => page.evaluate(value =>
		[...document.querySelectorAll('button')].find(button => button.textContent.trim() === value).click(), name);
	const type = async (name, value) => {
		await page.$eval(label(name), node => {
			node.focus();
			node.select();
		});
		await page.keyboard.type(value);
		await page.keyboard.press('Enter');
	};

	// Focusing a multi-line value must not flatten it.
	await page.click('pierce/[data-component="Note"]');
	await page.$eval(field('text'), node => {
		node.focus();
		node.blur();
	});
	assert.equal(await text(), form);

	// Single click selects and unfolds columns; double click opens the non-modal popup.
	await openTab(page, 'Objects');
	await page.click('[data-dataset="dsUser"]');
	assert.deepEqual(
		await page.$$eval('[data-column]', rows => rows.map(row => row.textContent)),
		['NAMESTRING', 'AGEINT'],
	);
	assert.equal(await page.$('.data-editor'), null);
	await page.click('[data-dataset="dsUser"]', { count: 2 });
	await page.waitForSelector('.data-editor[open]');

	// Renames follow XML references and `this` members, but not strings or comments.
	await type('NAME ID', 'FULL_NAME');
	await has('<Col id="FULL_NAME">Kim</Col>');
	await type('Dataset ID', 'dsMember');
	await has('<Dataset id="dsMember">');
	const swap = value => value.replaceAll('id="NAME"', 'id="FULL_NAME"').replace('/* <Col id="FULL_NAME"> */', '/* <Col id="NAME"> */')
		.replace('bind:NAME', 'bind:FULL_NAME').replace('<Dataset id="dsUser"', '<Dataset id="dsMember"').replace('binddataset="dsUser"', 'binddataset="dsMember"')
		.replace('combodataset="dsUser" combocodecol="NAME"', 'combodataset="dsMember" combocodecol="FULL_NAME"')
		.replace('datasetid="dsUser" columnid="FULL_NAME"', 'datasetid="dsMember" columnid="FULL_NAME"');
	assert.equal(await text(), swap(form).replace('this.dsUser.', 'this.dsMember.'));
	assert.match(await page.$eval('.toast', node => node.textContent), /dsUser/);

	// Referenced columns stay (toast reports the reference); unused columns take stored cells with them.
	await page.click(label('FULL_NAME ID'));
	await page.click(label('컬럼 삭제'));
	await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('List'));
	await has('<Column id="FULL_NAME"');
	await type('1행 AGE', '1 < 2 & "3"');
	await has('<Row>\n        <Col id="AGE">1 &lt; 2 &amp; "3"</Col>\n      </Row>');

	// Column reorder with move-up button applies in one undo step.
	await page.click(label('AGE ID'));
	await page.click(label('컬럼 위로 이동'));
	await page.waitForFunction(() => {
		const doc = window.getMockState().docText;
		return doc.indexOf('id="AGE"') < doc.indexOf('id="FULL_NAME"');
	});
	await page.click(label('컬럼 아래로 이동'));
	await page.waitForFunction(() => {
		const doc = window.getMockState().docText;
		return doc.indexOf('id="FULL_NAME"') < doc.indexOf('id="AGE"');
	});

	// Delete unreferenced column, verify Delete doesn't touch canvas, and Ctrl+Z restores it.
	await page.click(label('AGE ID'));
	await page.click(label('컬럼 삭제'));
	await page.waitForFunction(() => !window.getMockState().docText.includes('AGE'));
	await page.keyboard.press('Delete');
	await press(page, 'z', 'Control');
	await has('<Col id="AGE">3</Col>');

	// Keyboard navigation: Enter moves down, Tab moves right, Tab past last cell appends a new row.
	await page.focus(label('0행 FULL_NAME'));
	await page.keyboard.press('Enter');
	assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), '1행 FULL_NAME');
	await page.keyboard.press('Tab');
	assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), '1행 AGE');
	await page.keyboard.press('Tab');
	await page.waitForSelector(label('2행 FULL_NAME'));
	assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), '2행 FULL_NAME');

	// Paste Excel TSV fills cells and appends rows in one undo step.
	// The new row can render before the host has saved it to the document.
	await page.waitForFunction(() => {
		const xml = new DOMParser().parseFromString(window.getMockState().docText, 'application/xml');
		return xml.querySelectorAll('Dataset[id="dsMember"] > Rows > Row').length === 3;
	});
	const beforePaste = await text();
	await page.focus(label('2행 FULL_NAME'));
	await page.evaluate(() => {
		const dt = new DataTransfer();
		dt.setData('text/plain', 'Park\t40\r\nChoi\t50\r\n');
		document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
	});
	await has('<Col id="FULL_NAME">Choi</Col>');
	await has('<Col id="AGE">50</Col>');
	await page.evaluate(() => document.querySelector('.data-editor').focus());
	await press(page, 'z', 'Control');
	await page.waitForFunction(expected => window.getMockState().docText === expected, {}, beforePaste);

	// Without a focused cell a table goes below the rows, and it must fit into the columns.
	const paste = (selector, value) => page.evaluate((target, data) => {
		const dt = new DataTransfer();
		dt.setData('text/plain', data);
		document.querySelector(target).dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
	}, selector, value);
	await paste(label('0행 AGE'), '1\t2');
	await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('컬럼보다 넓습니다'));
	assert.equal(await text(), beforePaste);
	await paste('.dataset-rows .data-editor-tools', 'Yoon\t60');
	await has('<Row>\n        <Col id="FULL_NAME">Yoon</Col>\n        <Col id="AGE">60</Col>\n      </Row>\n    </Rows>');
	await page.evaluate(() => document.querySelector('.data-editor').focus());
	await press(page, 'z', 'Control');
	await page.waitForFunction(expected => window.getMockState().docText === expected, {}, beforePaste);

	// Leaving a cell with line breaks, also by adding a row after it, keeps them.
	await paste(label('2행 AGE'), '"a\nb"');
	await has('<Col id="AGE">a\nb</Col>');
	await page.focus(label('2행 AGE'));
	await page.keyboard.press('Tab');
	await page.waitForSelector(label('3행 FULL_NAME'));
	await has('<Col id="AGE">a\nb</Col>');

	// Esc in a field restores value without closing; 2nd Esc closes the popup.
	await type('0행 AGE', ' ');
	await type('0행 FULL_NAME', '!');
	await page.focus(label('0행 FULL_NAME'));
	await page.keyboard.press('Escape');
	assert.ok(await page.$('.data-editor[open]'), 'Esc in a field must not close the editor');
	await page.keyboard.press('Escape');
	await page.waitForSelector('.data-editor', { hidden: true });

	// Objects tab toolbar adds a Dataset; add column & row, then delete Dataset.
	await page.click('[data-testid="trees"] [aria-label="Dataset 추가"]');
	await page.waitForSelector('.data-editor[open]');
	await click('컬럼 추가');
	await has('<Dataset id="Dataset00">\n    <ColumnInfo>\n      <Column id="Column0" type="STRING" size="256"/>');
	await click('행 추가');
	await has('    <Rows>\n      <Row/>\n    </Rows>\n  </Dataset>');
	await click('Dataset 삭제');
	await page.waitForFunction(() => !window.getMockState().docText.includes('Dataset00'));
	await page.waitForSelector('.data-editor', { hidden: true });

	// Objects context menu (컬럼 추가, 소스 보기) and F2 rename.
	await page.click('[data-dataset="dsMember"]', { button: 'right' });
	await page.waitForSelector('.context-menu');
	await page.evaluate(() => [...document.querySelectorAll('.context-menu button')].find(btn => btn.textContent.includes('컬럼 추가')).click());
	await has('<Column id="Column0" type="STRING" size="256"/>');

	await page.click('[data-dataset="dsMember"]');
	await page.keyboard.press('F2');
	await page.waitForSelector('.tree-rename');
	await page.keyboard.down('Control');
	await page.keyboard.press('a');
	await page.keyboard.up('Control');
	await page.keyboard.type('dsRenamed');
	await page.keyboard.press('Enter');
	await has('<Dataset id="dsRenamed">');

	// F12 opens Source at the Dataset tag.
	await page.click('[data-dataset="dsRenamed"]');
	await page.keyboard.press('F12');
	await page.waitForFunction(() => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent === 'Source');
}
