import assert from 'node:assert/strict';
import { renameInScript } from '../core/idRename';

suite('ID rename in Script', () => {
	test('changes only members reached from this and keeps strings, locals and longer names', () => {
		const source = 'this.a = function(obj:nexacro.Button) {\r\n\tvar Btn = "Btn"; // this.Btn\r\n\tthis.Btn.x(this.Btn2, obj.Btn, this.Div.form.Btn, this["Btn"]);\r\n};';
		const result = renameInScript(source, 'Btn', 'btnSave');
		assert.equal(result.text, source.replace('this.Btn.x', 'this.btnSave.x').replace('this["Btn"]', 'this["btnSave"]'));
		assert.equal(renameInScript(source, 'Div.form.Btn', 'btnSave').text, source.replace('form.Btn', 'form.btnSave'));
	});

	test('leaves methods with their own this and dotted keys alone', () => {
		const own = 'class A { f() { this.Btn.x(); } }\nvar o = { f: function() { this.Btn.x(); } };\nthis["Div.form.Btn"] = 1;\n';
		assert.equal(renameInScript(own + 'var p = { g: () => this.Btn };', 'Btn', 'Go').text, own + 'var p = { g: () => this.Go };');
		assert.equal(renameInScript(own, 'Div.form.Btn', 'Go').edits.length, 0);
	});

	test('keeps shared or external handlers and rejects broken or conflicting Script', () => {
		const handlers = new Map([['Btn_onclick', 'Go_onclick']]);
		const defined = 'this.Btn_onclick = function() {};';
		assert.equal(renameInScript(defined, 'Btn', 'Go', handlers).text, 'this.Go_onclick = function() {};');
		assert.equal(renameInScript('this.b = 1;', 'Btn', 'Go', handlers).handlers.size, 0);
		assert.equal(renameInScript(defined + 'this.Go_onclick();', 'Btn', 'Go', handlers).edits.length, 0);
		assert.equal(renameInScript('this.Btn.x(;', 'Btn', 'Go').problem, 'syntax');
		assert.equal(renameInScript('this.Go = function() {};', 'Btn', 'Go').problem, 'conflict');
	});
});
