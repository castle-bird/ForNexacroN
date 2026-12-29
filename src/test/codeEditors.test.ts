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
	test('finds members and nested functions at original offsets', () => {
		const symbols = extractSymbols(source, 'js');
		assert.deepEqual(symbols.map(s => source.slice(s.from, s.to)), ['run', 'local']);
		assert.equal(extractSymbols('<Button id="save"/>', 'xml')[0].detail, 'Button');
	});
	test('keeps SQL line breaks', () => {
		assert.match(formatMapper('<mapper>\n<select id="a">\nSELECT 1\nFROM dual\n</select>\n</mapper>'), /SELECT 1\n\s*FROM dual/);
	});
});
