import assert from 'node:assert/strict';
import { applyPlans } from '../core/designEdit';
import { planUpdateBand, planUpdateColumn, planUpdateRow } from '../core/gridEdit';
import { planAddEmptyFormat, planRenameFormat, planReplaceFormats } from '../core/gridFormats';
import { extractFormatsXml, parseFormatsDraft } from '../core/gridModel';
import { active, grid, path, wrap } from './fixtures/grid';

const formats = `<Formats>
<Format id="default">
  <Columns><Column size="60"/><Column size="70"/><Column size="80"/></Columns>
  <Rows><Row size="30" band="head"/><Row size="24"/></Rows>
  <Band id="body" cssclass="base"><Cell text="A"/><Cell col="1" text="B"/><Cell col="2" text="C"/></Band>
</Format>
</Formats>`;
const fixture = wrap(`<Grid id="g" formatid="default">${formats}</Grid>`);

suite('Grid format drafts', () => {
	test('extracts the unmodified Formats element and reads draft metadata', () => {
		assert.equal(extractFormatsXml(fixture, path), formats);
		assert.equal(extractFormatsXml(wrap('<Grid/>'), path), undefined);
		const model = parseFormatsDraft(formats, 'ds&"', 'default');
		assert.ok(!('error' in model));
		assert.equal(model.binddataset, 'ds&"');
		assert.equal(model.formatid, 'default');
		const [format] = model.formats;
		assert.deepEqual(format.columns[0].attrs, { size: '60' });
		assert.deepEqual(format.rows[0].attrs, { size: '30', band: 'head' });
		assert.deepEqual(format.bandMeta.body, { path: [0, 0, 2], attrs: { id: 'body', cssclass: 'base' } });
		assert.equal(format.bandMeta.summary, undefined);
	});

	test('rejects malformed XML, invalid roots, and missing or duplicate format ids', () => {
		for (const draft of [
			'<Format id="a"/>', '<Formats/>', '<Formats/><Formats><Format id="a"/></Formats>',
			'<Formats><Format/></Formats>', '<Formats><Format id="a"><Rows></Format></Formats>',
			'<Formats><Format id="a" id="b"/></Formats>', '<Formats><Format id="a"size="b"/></Formats>',
			'<Formats><Format id=a/></Formats>', '<Formats><Format id="&invalid;"/></Formats>',
			'<Formats><Format id="\u0000"/></Formats>',
			'<Formats><Format id="a"/><Format id="a"/></Formats>', '<Formats><Format id="a"/></Formats>extra',
		]) {
			assert.ok('error' in parseFormatsDraft(draft), draft);
		}
	});

	test('replaces or inserts Formats with one plan, preserving surrounding XML', () => {
		const source = '<Formats>\n  <Format id="new">\n    <Rows/>\n  </Format>\n</Formats>';
		const original = '<Form>\r\n\t<Grid id="g" formatid="default">\r\n\t\t' +
			'<Formats><Format id="default"/></Formats>\r\n\t\t<!-- Keep -->\r\n\t</Grid>\r\n</Form>';
		const expected = '<Formats>\r\n\t\t\t<Format id="new">\r\n\t\t\t\t<Rows/>\r\n\t\t\t</Format>\r\n\t\t</Formats>';
		const replaced = applyPlans(original, planReplaceFormats(original, [0], source, 'new'));
		assert.equal(replaced, original.replace('formatid="default"', 'formatid="new"').replace('<Formats><Format id="default"/></Formats>', expected));
		for (const empty of ['<Grid/>', '<Grid id="g"/>', '<Grid><!-- Keep --></Grid>']) {
			const xml = wrap(empty);
			const applied = applyPlans(xml, planReplaceFormats(xml, path, source, 'new'));
			assert.equal(grid(applied).formatid, 'new');
			assert.equal(active(applied).id, 'new');
			assert.equal(applied.includes('<!-- Keep -->'), empty.includes('<!-- Keep -->'));
		}
		assert.equal(applyPlans(original, planReplaceFormats(original, [0], source, 'new', 'dsUser')),
			replaced.replace('formatid="new"', 'formatid="new" binddataset="dsUser"'));
		const inserted = applyPlans(fixture, planReplaceFormats(fixture, path, formats.replace('default', 'new')));
		assert.equal(grid(inserted).formatid, 'default');
		assert.throws(() => planReplaceFormats(fixture, path, '<Formats/><Formats/>'), /XML/);
	});

	test('keeps multiline attribute and CDATA indentation when replacing Formats', () => {
		const xml = wrap('<Grid/>');
		const draft = '<Formats>\n<Format id="a" title="first\n  second">\n<Rows><![CDATA[first\n  second\n<literal>]]></Rows>\n</Format>\n</Formats>';
		const applied = applyPlans(xml, planReplaceFormats(xml, path, draft));
		assert.match(applied, /title="first\n  second"/);
		assert.match(applied, /<!\[CDATA\[first\n  second\n<literal>\]\]>/);
	});

	test('adds an empty format and keeps the active id in sync when renaming', () => {
		const added = applyPlans(fixture, planAddEmptyFormat(fixture, path, 'empty&new'));
		assert.match(added, /<Format id="empty&amp;new">\s*<Columns\/>\s*<Rows\/>\s*<\/Format>/);
		assert.deepEqual(grid(added).formats.map(({ id }) => id), ['default', 'empty&new']);
		assert.equal(grid(added).formatid, 'default');
		assert.throws(() => planAddEmptyFormat(added, path, 'default'), /같은 이름/);
		assert.throws(() => planRenameFormat(added, path, 'default', 'empty&new'), /같은 이름/);
		assert.throws(() => planRenameFormat(added, path, 'default', '  '), /이름을 입력/);
		const renamed = applyPlans(added, planRenameFormat(added, path, 'default', 'renamed"'));
		assert.equal(grid(renamed).formatid, 'renamed"');
		assert.equal(active(renamed).id, 'renamed"');
		const inactive = applyPlans(added, planRenameFormat(added, path, 'empty&new', 'inactive'));
		assert.equal(active(inactive).id, 'default');
	});
});

suite('Grid format properties', () => {
	test('changes size and column bands while keeping cells attached to their columns', () => {
		const withLeft = applyPlans(fixture, planUpdateColumn(fixture, path, 'default', 1, { size: '0', band: 'left' }));
		const summarize = (xml: string) => active(xml).columns.map(column => [column.size, column.band]);
		assert.deepEqual(summarize(withLeft), [[0, 'left'], [60, 'body'], [80, 'body']]);
		assert.deepEqual(active(withLeft).bands.body.map(cell => [cell.attrs.text, cell.col]), [['A', 1], ['B', 0], ['C', 2]]);
		const withRight = applyPlans(withLeft, planUpdateColumn(withLeft, path, 'default', 0, { band: 'right' }));
		assert.deepEqual(summarize(withRight), [[60, 'body'], [80, 'body'], [0, 'right']]);
		assert.deepEqual(active(withRight).bands.body.map(cell => [cell.attrs.text, cell.col]), [['A', 0], ['B', 2], ['C', 1]]);
		const allBody = applyPlans(withRight, planUpdateColumn(withRight, path, 'default', 2, { band: 'body' }));
		assert.deepEqual(summarize(allBody), [[60, 'body'], [80, 'body'], [0, 'body']]);
		assert.equal(active(allBody).columns[2].attrs.band, undefined);
		const emptyBand = applyPlans(withLeft, planUpdateColumn(withLeft, path, 'default', 0, { band: '' }));
		assert.equal(active(emptyBand).columns[0].attrs.band, undefined);
		assert.throws(() => planUpdateColumn(fixture, path, 'default', 0, { band: 'head' }), /열 밴드/);
		assert.throws(() => planUpdateColumn(fixture, path, 'default', 0, { size: '3.5' }), /정수/);
	});

	test('rejects a band change that would split a merged cell', () => {
		const merged = fixture.replace('<Cell text="A"/><Cell col="1" text="B"/>', '<Cell text="A" colspan="2"/>');
		assert.throws(() => planUpdateColumn(merged, path, 'default', 0, { band: 'left' }), /병합 셀/);
		assert.throws(() => planUpdateColumn(merged, path, 'default', 1, { band: 'right' }), /병합 셀/);
	});

	test('updates row size and band styles without changing band ids', () => {
		const row = applyPlans(fixture, planUpdateRow(fixture, path, 'default', 1, { size: '0' }));
		assert.deepEqual(active(row).rows.map(r => r.attrs.size), ['30', '0']);
		assert.throws(() => planUpdateRow(fixture, path, 'default', 1, { size: '-1' }), /정수/);
		const band = applyPlans(row, planUpdateBand(row, path, 'default', 'body', { id: 'head', cssclass: 'edited', background: '#fff' }));
		assert.deepEqual(active(band).bandMeta.body?.attrs, { id: 'body', cssclass: 'edited', background: '#fff' });
		assert.throws(() => planUpdateBand(row, path, 'default', 'summary', {}), /밴드를 찾을 수/);
	});

	test('preserves insertion order for same-offset edits in applyPlans', () => {
		const out = applyPlans('ab', [{ start: 1, end: 1, text: '1' }, { start: 1, end: 1, text: '2' }]);
		assert.equal(out, 'a12b');
	});
});
