import assert from 'node:assert/strict';
import { filterJsApi, jsApiGroups, jsApiLine, searchTerms } from '../core/jsApi';
import type { MetaMethod, MetaObject, SdkMetaIndex } from '../core/metainfoTypes';

const object = (methods: Partial<MetaMethod>[]) => ({
	methods: methods.map(method => ({ syntax: '', returnType: '', description: '', args: [], ...method })),
}) as unknown as MetaObject;
const meta = {
	byShortName: { Form: 'nexacro.Form', Grid: 'nexacro.Grid' },
	objects: {
		'nexacro.Form': object([{ name: 'go', syntax: 'Form.go(url[, target])' }]),
		'nexacro.NexacroAPI': object([{ name: 'open', description: '팝업을 엽니다' }, { name: 'internal' },
			{ name: 'old', deprecated: true, syntax: 'old()' }, { name: 'off', unused: true, description: 'off' }]),
		'nexacro.Grid': object([{ name: 'getCell', description: '셀 값\n두 번째 줄', args: [{ name: 'nRow', type: 'Integer', description: '행 번호' }] }]),
	},
} as unknown as SdkMetaIndex;
const includes = [{ specifier: 'lib::sub/common.xjs', resolvedPath: '/c.xjs', symbols: [{ name: 'gfnAlert', params: ['msg'], doc: '알림', line: 5 }] }];

suite('JS API panel', () => {
	const groups = jsApiGroups(includes, meta, [{ type: 'Grid', path: 'divMain.form.grdUser' }, { type: 'Unknown', path: 'x' }]);

	test('groups included files, the form, nexacro and the used component types', () => {
		assert.deepEqual(groups.map(group => [group.label, group.items[0].call]), [
			['common.xjs', 'this.gfnAlert(msg)'], ['this', 'this.go(url, target)'], ['nexacro', 'nexacro.open()'],
			['Grid', 'this.divMain.form.grdUser.getCell(nRow)'],
		]);
		assert.deepEqual(jsApiGroups(includes, undefined, []).map(group => group.label), ['common.xjs']);
	});

	test('leaves out methods without help or marked unused or deprecated', () => {
		assert.deepEqual(groups[2].items.map(item => item.name), ['open']);
	});

	test('searches names, descriptions and arguments and shows the line that matched', () => {
		const found = (query: string) => filterJsApi(groups, searchTerms(query)).flatMap(group => group.items.map(item => item.id));
		assert.deepEqual(found('grid.get'), ['Grid.getCell']);
		assert.deepEqual(found('행 getcell'), ['Grid.getCell']);
		assert.deepEqual(found('알림'), ['lib::sub/common.xjs#gfnAlert']);
		assert.deepEqual(found('없음'), []);
		const cell = groups[3].items[0];
		assert.deepEqual(jsApiLine(cell, []), { text: '셀 값' });
		assert.deepEqual(jsApiLine(cell, ['번째']), { text: '두 번째 줄' });
		assert.deepEqual(jsApiLine(cell, ['행']), { tag: 'nRow', text: '행 번호' });
	});
});
