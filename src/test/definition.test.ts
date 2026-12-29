import assert from 'node:assert/strict';
import { locate, scriptDefinition, sourceDefinition } from '../core/definition';

const script = 'this.fnOpen = function() {\n\tnexacro.open("pop", "Base::Popup.xfdl", this);\n\tthis.Box.form.Name.set_value("");\n\tgfnAlert("Base");\n};';
const xml = '<FDL><Form id="Main"><Layouts><Layout><Div id="Box"><Layouts><Layout><Edit id="Name" left="Side:10" onchanged="fnOpen"/>' +
	'</Layout></Layouts></Div><Tab id="Tabs"><Tabpages><Tabpage id="First" url="Base::Page.xfdl"/><Tabpage id="Second"><Layouts><Layout>' +
	'<Grid id="List" binddataset="ds"><Formats><Format><Band id="body"><Cell text="bind:A"/></Band></Format></Formats></Grid>' +
	'</Layout></Layouts></Tabpage></Tabpages></Tab></Layout><Layout name="Mobile"><Div id="Box"/></Layout></Layouts>' +
	'<Objects><Dataset id="ds"/></Objects><Bind><BindItem id="item0" compid="Box.form.Name" datasetid="ds"/></Bind>' +
	'<Script type="xscript5.1"><![CDATA[' + script + ']]></Script></Form></FDL>';

suite('Definitions', () => {
	test('resolves components, handlers, references and files in Source', () => {
		const at = (part: string, offset = 1) => sourceDefinition(xml, xml.indexOf(part) + offset);
		assert.deepEqual(at('<Edit'), { path: 'Box.form.Name' });
		assert.deepEqual(at('left="Side', 8), { path: 'Box.form.Side' });
		assert.deepEqual(at('onchanged="', 13), { path: 'fnOpen' });
		assert.deepEqual(at('Base::Page'), { uri: 'Base::Page.xfdl' });
		assert.deepEqual(at('<Cell'), { path: 'Tabs.Second.form.List' });
		assert.deepEqual(at('binddataset="ds', 14), { path: 'ds' });
		assert.deepEqual(at('compid="', 10), { path: 'Box.form.Name' });
		assert.deepEqual(at('Name.set_value'), { path: 'Box.form.Name' });
		assert.equal(at('<Objects'), undefined);
	});

	test('resolves members up to the cursor and file strings in Script', () => {
		const at = (part: string, offset = 1) => scriptDefinition(script, script.indexOf(part) + offset);
		assert.deepEqual(at('Base::Popup'), { uri: 'Base::Popup.xfdl' });
		assert.deepEqual(at('Box'), { path: 'Box' });
		assert.deepEqual(at('gfnAlert'), { path: 'gfnAlert' });
		assert.equal(at('"Base")'), undefined);
		assert.equal(at('open("pop'), undefined);
	});

	test('locates members by runtime path, preferring the base layout', () => {
		assert.deepEqual(locate(xml, 'Box'), { start: xml.indexOf('<Div id="Box">'), key: 'Main/Box' });
		assert.equal(locate(xml, 'Tabs.Second.form.List')?.key, 'Main/Tabs/Second/List');
		assert.deepEqual(locate(xml, 'ds'), { start: xml.indexOf('<Dataset') });
		assert.equal(locate(xml, 'Box.form.Name.set_value'), undefined);
	});
});
