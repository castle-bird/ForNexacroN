import assert from 'node:assert/strict';
import { prepareScript } from '../core/scriptFormat';
import { extractSymbols } from '../core/symbols';
import { formatMapper } from '../core/mapperFormat';

suite('Code editors', () => {
	const source = 'include "lib::common.xjs";\nthis.run=function(obj:nexacro.Button){function local(){return "a b";}};';
	test('preserves includes, annotations and string whitespace', () => {
		const script = prepareScript(source);
		assert.equal(script.restore(script.text.replace('run=', 'run = ')), source.replace('run=', 'run = '));
		assert.equal(script.restore(script.text.replace('a b', 'ab')), undefined);
		assert.equal(script.restore(script.text.replace('Button', 'Edit')), undefined);
	});
	test('allows formatting comment indentation and placement while preserving comment text and order', () => {
		const script = prepareScript('function run() {\r\n\t/* first\r\n\t * second\r\n\t */\r\n\t// third    \r\n\treturn 1;\r\n}');
		const formatted = 'function run() {\n    /* first\n\n     * second\n     */\n    return 1;\n} // third';
		assert.equal(script.restore(formatted.replaceAll('\n', '\r')), formatted);
		assert.equal(script.restore(formatted.replace('second', 'changed')), undefined);
		assert.equal(script.restore(formatted.replace('} // third', '}').replace('function', '// third\nfunction')), undefined);
	});
	test('compares decoded strings and preserves template contents and syntax', () => {
		const script = prepareScript("let a = 'a b'; let b = 'a\\u{20}b'; let c = `a b`;");
		const formatted = 'let a = "a b"; let b = "a\\x20b"; let c = `a b`;';
		assert.equal(script.restore(formatted), formatted);
		assert.equal(script.restore(formatted.replace('"a b"', '"ab"')), undefined);
		assert.equal(script.restore(formatted.replace('`a b`', '`ab`')), undefined);
		assert.equal(script.restore(formatted.replace('`a b`', '`a ${}`')), undefined);
	});
	test('rejects missing or duplicated include markers', () => {
		const script = prepareScript('include "lib::common.xjs";\nrun();');
		assert.equal(script.restore('run();'), undefined);
		assert.equal(script.restore(script.text.replace('run();', script.text)), undefined);
	});
	test('finds members and nested functions at original offsets', () => {
		const symbols = extractSymbols(source, 'js');
		assert.deepEqual(symbols.map(s => source.slice(s.from, s.to)), ['run', 'local']);
		assert.equal(extractSymbols('<Button id="save"/>', 'xml')[0].detail, 'Button');
	});
	test('reads XML attributes with quotes, > and id= inside other values', () => {
		const xml = '<Button text=\'x > y\' id=\'real\'/><Edit text="id=\'no\'" gid="no"/>';
		assert.deepEqual(extractSymbols(xml, 'xml').map(s => [s.name, xml.slice(s.from, s.to)]), [['real', 'real']]);
		const mapper = '<mapper namespace="a.B"><select id="find" resultType="x">SELECT 1</select><if id="no"/></mapper>';
		assert.deepEqual(extractSymbols(mapper, 'xml').map(s => s.name), ['a.B', 'find']);
	});
	test('does not indent the lines of a SQL string', () => {
		assert.throws(() => formatMapper('<mapper>\n<select id="a">\nSELECT \'a\nb\'\n</select>\n</mapper>'));
		assert.match(formatMapper('<mapper>\n<select id="a">\nSELECT 1 -- don\'t\nFROM dual -- can\'t\n</select>\n</mapper>'), /FROM/);
	});
	test('keeps SQL line breaks', () => {
		assert.match(formatMapper('<mapper>\n<select id="a">\nSELECT 1\nFROM dual\n</select>\n</mapper>'), /SELECT 1\n\s*FROM dual/);
	});
});
