import assert from 'node:assert/strict';
import { buildGridXml, validateGridCreate } from '../core/gridCreate';
import { active, grid, wrap } from './fixtures/grid';

suite('Grid creation', () => {
	const rect = { x: 5, y: 6, width: 300, height: 160 };
	const options = { columns: 2, headRows: 2, bodyRows: 2, summaryRows: 1 };
	test('creates default labels, dimensions, row sizes and empty body cells', () => {
		const xml = wrap(buildGridXml('G', '3', rect, options));
		const f = active(xml);
		assert.equal(grid(xml).binddataset, '');
		assert.deepEqual(f.columns.map(c => c.size), [80, 80]);
		assert.deepEqual(f.rows.map(r => [r.band, r.size]), [['head', 28], ['head', 28], ['body', 24], ['body', 24], ['summary', 24]]);
		assert.deepEqual(f.bands.head.map(c => c.attrs.text), ['Column0', 'Column1', undefined, undefined]);
		assert.deepEqual(f.bands.body.map(c => c.attrs.text), [undefined, undefined, undefined, undefined]);
		assert.match(xml, /left="5" top="6" width="300" height="160"/);
		assert.doesNotMatch(xml, /col="0"|row="0"|band="body"|binddataset=/);
	});

	test('escapes Grid and cell strings and binds only the first body row', () => {
		const name = 'A"<&\nB';
		const xml = wrap(buildGridXml('G"&', '3', rect, {
			...options, datasetId: 'ds<&"', datasetColumns: [name], columnWidth: 103,
		}));
		const f = active(xml);
		assert.match(xml, /id="G&quot;&amp;"/);
		assert.equal(grid(xml).binddataset, 'ds<&"');
		assert.deepEqual(f.columns.map(c => c.size), [103, 103]);
		assert.deepEqual(f.bands.head.map(c => c.attrs.text), [name, 'Column1', undefined, undefined]);
		assert.deepEqual(f.bands.body.map(c => c.attrs.text), ['bind:' + name, undefined, undefined, undefined]);
		assert.equal(f.bands.summary[0].attrs.text, undefined);
	});

	test('validates integral counts, minimum, maximum and at least one row', () => {
		assert.equal(validateGridCreate({ ...options, columns: 100, headRows: 10, bodyRows: 10, summaryRows: 10 }), undefined);
		for (const invalid of [
			{ columns: 0 }, { columns: 101 }, { columns: 1.5 }, { headRows: -1 },
			{ bodyRows: 11 }, { summaryRows: NaN }, { headRows: 0, bodyRows: 0, summaryRows: 0 },
		]) {
			assert.ok(validateGridCreate({ ...options, ...invalid }));
			assert.throws(() => buildGridXml('G', '0', rect, { ...options, ...invalid }));
		}
	});
});
