import assert from 'node:assert/strict';
import { applyDataFlow, nexacroDataFlow, type TransactionFlow } from '../core/dataFlow';
import { estimateTableSize, layoutFlat, placeNewTables } from '../core/erdLayout';
import { defaultShapeColor, emptyTables, isCardShape, readUsedTables, SHAPES, type UsedGroup, type UsedTable, type UsedTables } from '../core/tables';

const table = (id: string, x = 0, y = 0): UsedTable => ({
	id, name: id, desc: '', crud: ['R'], columns: [{ id: 'c', name: 'ID', desc: '', type: 'VARCHAR', pk: true }], keysOnly: false, color: '', x, y,
});

suite('ERD file', () => {
	test('reads Nexacro shapes with their own size and color, and drops unknown ones', () => {
		const cards = ['dataset', 'dataObject', 'transaction', 'controller', 'service', 'mapper', 'repository'];
		assert.deepEqual(SHAPES.map(([kind]) => kind).filter(isCardShape), cards);
		assert.equal(defaultShapeColor('rect'), 'blue');
		const { shapes } = readUsedTables({ shapes: [...cards, 'diamond', 'dataMap', 'dataList', 'toString', undefined].map((kind, i) => ({ id: `s${i}`, kind })) });
		assert.deepEqual(shapes.map(({ kind, color, w, h }) => [kind, color, w, h]), [
			['dataset', 'gray', 192, 48], ['dataObject', 'gray', 192, 48], ['transaction', 'blue', 192, 48], ['controller', 'blue', 192, 48],
			['service', 'cyan', 192, 48], ['mapper', 'purple', 192, 48], ['repository', 'orange', 192, 48], ['diamond', 'blue', 128, 128],
		]);
	});

	test('gives copied nodes and columns new IDs, and links the original', () => {
		const data = readUsedTables({
			tables: [{ id: 'a', name: 'first', columns: [{ id: 'c', name: 'one' }, { id: 'c', name: 'two' }] }, { id: 'a', name: 'copy' }, { id: 'b|c' }, { id: 'a|b' }, { id: 'c' }],
			memos: [{ id: 'a' }, { id: 'm' }, { id: 'a-2' }],
			links: [{ from: 'a', to: 'b|c' }, { from: 'a|b', to: 'c' }],
		});
		assert.deepEqual(data.tables.map(({ id, name }) => [id, name]), [['a', 'first'], ['a-3', 'copy'], ['b|c', ''], ['a|b', ''], ['c', '']]);
		assert.deepEqual(data.tables[0].columns.map(({ id, name }) => [id, name]), [['c', 'one'], ['c-2', 'two']]);
		assert.deepEqual(data.memos.map(({ id }) => id), ['a-4', 'm', 'a-2']);
		assert.deepEqual(data.links.map(({ from, to }) => [from, to]), [['a', 'b|c'], ['a|b', 'c']]);
	});

	test('repairs hand-edited values and removes dangling or repeated links', () => {
		const data = readUsedTables({
			tables: [
				{ id: 'a', name: 'TB_A', crud: ['U', 'R', 'X'], x: 10, y: 'bad', keysOnly: true, color: 'orange', columns: [{ id: 'c1', name: 'ID', pk: 'yes' }, { name: 'no id' }] },
				{ id: 'b', color: 'teal' }, { name: 'no id' }, null,
			],
			memos: [{ id: 'm', text: 1, color: 'magenta', w: 10 }],
			groups: [{ id: 'g', title: '조회', color: 'green', w: 300, h: 'bad' }],
			shapes: [{ id: 's', kind: 'dataset', w: 2 }, { id: 'bad', kind: 'star' }],
			links: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }, { from: 'a', to: 'gone' }, { from: 'a', to: 'a' }, 'bad',
				{ from: 'm', to: 'a', arrow: 'both', label: '참고' }, { from: 'g', to: 'a' }, { from: 's', to: 'a', arrow: 'up' }, { from: 'bad', to: 'a' }],
		});
		assert.deepEqual(data, {
			tables: [
				{ id: 'a', name: 'TB_A', desc: '', crud: ['R', 'U'], x: 10, y: 0, keysOnly: true, color: 'orange', columns: [{ id: 'c1', name: 'ID', desc: '', type: '', pk: false }] },
				{ id: 'b', name: '', desc: '', crud: [], columns: [], keysOnly: false, color: '', x: 0, y: 0 },
			],
			links: [{ from: 'a', to: 'b', arrow: 'none', label: '' }, { from: 'm', to: 'a', arrow: 'both', label: '참고' }, { from: 's', to: 'a', arrow: 'none', label: '' }],
			memos: [{ id: 'm', text: '', color: 'yellow', x: 0, y: 0, w: 40, h: 140 }],
			groups: [{ id: 'g', title: '조회', color: 'green', x: 0, y: 0, w: 300, h: 320 }],
			shapes: [{ id: 's', kind: 'dataset', text: '', color: 'gray', x: 0, y: 0, w: 8, h: 48 }],
		});
		for (const value of [null, undefined, 'text', []]) {
			assert.deepEqual(readUsedTables(value), emptyTables());
		}
	});
});

suite('ERD layout', () => {
	test('places linked boxes from left to right', () => {
		const { positions, width } = layoutFlat(['a', 'b', 'c'].map(id => ({ id, w: 192, h: 64 })), [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }]);
		const [a, b, c] = ['a', 'b', 'c'].map(id => positions.get(id)!.x);
		assert.ok(a === 0 && b >= a + 192 && c >= b + 192 && width === c + 192);
	});

	test('places new tables to the right of the current ones', () => {
		const old = table('old', 100, 120);
		const placed = placeNewTables({ ...emptyTables(), tables: [old] }, [table('t1'), table('t2')], [{ from: 't1', to: 't2', arrow: 'none', label: '' }]);
		assert.ok(placed.every(({ x }) => x >= old.x + estimateTableSize(old).w + 80));
		assert.ok(placed[0].x < placed[1].x);
	});
});

const OBJECTS = `<Dataset id="dsSearch"/><Dataset id="dsList"/><Dataset id="dsOut"/>
	<DataObject id="doUser" url="svc::users.json?a=1&amp;b=2"/><DataObject id="doEmpty" url=" "/><DataObject id="doNone"/>`;
const form = (objects = OBJECTS) => `<?xml version="1.0"?><FDL version="2.1"><Form id="Work"><Layouts><Layout>
	<Div id="Div00"><Layouts><Layout/></Layouts><Objects><Dataset id="dsSub"/></Objects></Div></Layout></Layouts><Objects>${objects}</Objects></Form></FDL>`;
const ids = (side: TransactionFlow['request']) => side.map(({ id, missing }) => missing ? `!${id}` : id);
const flowsOf = (script: string, objects = '<Dataset id="dsSearch"/><Dataset id="dsList"/>') => nexacroDataFlow(form(objects), script);

suite('Nexacro data flow', () => {
	test('reads the form Dataset from the right side of inputs and the left side of outputs', () => {
		const [flow, dataObject, ...rest] = nexacroDataFlow(form(), `this.fnSearch = function () {
			this.transaction("search", "svc::/users/list.do", "inDs=dsSearch:U in2 = dsList:A dsOut:N", "dsList=outDs dsOut = dsSearch2", "a=1", "fnCallback");
		};`);
		assert.deepEqual({ ...flow, request: ids(flow.request), response: ids(flow.response) }, {
			kind: 'transaction', id: 'search', url: 'svc::/users/list.do', request: ['dsSearch', 'dsList'], response: ['dsList', 'dsOut'], callback: 'fnCallback',
		});
		assert.deepEqual(dataObject, { kind: 'dataObject', id: 'doUser', url: 'svc::users.json?a=1&b=2', request: [], response: [], callback: '' });
		assert.deepEqual(rest, []);
	});

	test('follows load, request and local inline data through datasets to Grid and BindItem', () => {
		const xml = '<FDL><Form><Layouts><Layout><Grid id="list" binddataset="@rows"/></Layout></Layouts>'
			+ '<Objects><DataObject id="remote" url="../q"/><DataObject id="local"><Contents>{"x":1}</Contents></DataObject>'
			+ '<Dataset id="rows" binddataobject="remote" dataobjectpath="$.data"/><Dataset id="detail"/></Objects>'
			+ '<Bind><BindItem id="b" datasetid="detail" compid="edit" propid="text" columnid="x"/></Bind></Form></FDL>';
		const flows = nexacroDataFlow(xml, 'this.remote.load(false);this.remote.request("save","POST",url);'
			+ 'this.detail.set_binddataobject(this.local);this.detail.set_dataobjectpath("$.item");');
		assert.equal(flows.length, 3);
		assert.deepEqual(ids(flows.find(f => f.id === 'save')!.response), ['rows']);
		const data = applyDataFlow(emptyTables(), flows).data;
		assert.deepEqual(data.shapes.filter(s => s.kind === 'controller').map(s => s.text), ['../q']);
		const text = new Map(data.shapes.map(s => [s.id, s.text]));
		const edges = data.links.map(link => [text.get(link.from), text.get(link.to), link.label]);
		for (const [a, b, label] of [['../q', 'remote', ''], ['remote', 'rows', '$.data'], ['rows', 'Grid list', ''],
			['local', 'detail', '$.item'], ['detail', 'BindItem b', 'x → edit.text']]) {
			assert.ok(edges.some(([from, to, value]) => from === a && to === b && label === value), a + ' to ' + b);
		}
		assert.deepEqual(applyDataFlow(data, flows).data, data);
	});
	test('marks Datasets that neither the form nor the application has', () => {
		const [flow] = nexacroDataFlow(form(), 'this.transaction("s", "u", "a=gdsUser b=dsGone c=Div00.form.dsSub", "outDs=dsList");', [], ['gdsUser']);
		assert.deepEqual([ids(flow.request), ids(flow.response)], [['gdsUser', '!dsGone', 'Div00.form.dsSub'], ['!outDs']]);
	});

	test('reads configured wrappers, computed URLs and broken input', () => {
		const wrapper = { name: 'gfnTransaction', fields: { svcId: [{ arg: 1 }], url: [{ arg: 0 }], inDs: [{ arg: 3 }], outDs: [{ arg: 2 }] } };
		const script = 'this.gfnTransaction("svc::/a.do", "save", "dsList=o", "i=dsSearch:U"); this.transaction("s2", this.base +\n "/b.do", "", null);';
		const [wrapped, computed] = nexacroDataFlow(form(''), script, [wrapper]);
		assert.deepEqual([wrapped.id, wrapped.url, ids(wrapped.request), ids(wrapped.response)], ['save', 'svc::/a.do', ['!dsSearch'], ['!dsList']]);
		assert.deepEqual([computed.url, computed.urlSource, computed.request, computed.response], ['', 'this.base + "/b.do"', [], []]);
		assert.deepEqual(nexacroDataFlow('', ''), []);
		assert.equal(nexacroDataFlow('<FDL><Form', 'this.transaction("s", "u");').length, 1);
	});

	const inside = (inner: UsedGroup, outer: UsedGroup) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
	const apart = (a: UsedGroup, b: UsedGroup) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
	const outers = (data: UsedTables) => data.groups.filter(({ color }) => color === 'blue');

	test('draws Request, URL and Response next to the current ERD', () => {
		const base: UsedTables = {
			...emptyTables(), tables: [table('t', 100, 160)], memos: [{ id: 'flow-note', text: '', color: 'yellow', x: 0, y: 0, w: 40, h: 40 }],
		};
		const flows = nexacroDataFlow(form(), 'this.transaction("search", "svc::/users/list.do", "i=dsSearch:U j=dsGone", "dsList=o"); this.transaction("s2", this.url);');
		const { data, ids: drawn } = applyDataFlow(base, flows);
		assert.deepEqual([data.tables, data.memos], [base.tables, base.memos]);
		assert.deepEqual(data.groups.map(({ title, color }) => `${title}:${color}`), ['search', 's2', 'doUser'].flatMap(title => [`${title}:blue`, 'Request:red', 'Response:green']));
		assert.deepEqual(data.shapes.map(({ kind, text, color }) => [kind, text, color]), [
			['controller', 'svc::/users/list.do', 'blue'], ['dataset', 'dsSearch', 'gray'], ['rect', '[미등록 Dataset]\ndsGone', 'orange'], ['dataset', 'dsList', 'gray'],
			['transaction', 'this.url', 'blue'],
			['dataObject', 'doUser', 'gray'], ['controller', 'svc::users.json?a=1&b=2', 'blue'],
		]);
		const text = new Map(data.shapes.map(shape => [shape.id, shape.text]));
		assert.deepEqual(data.links.map(({ from, to, arrow }) => [text.get(from), text.get(to), arrow]), [
			['dsSearch', 'svc::/users/list.do', 'end'], ['[미등록 Dataset]\ndsGone', 'svc::/users/list.do', 'end'], ['svc::/users/list.do', 'dsList', 'end'],
			['svc::users.json?a=1&b=2', 'doUser', 'end'],
		]);
		assert.equal(drawn.length, data.groups.length + data.shapes.length);
		assert.equal(new Set(drawn).size, drawn.length);
		assert.deepEqual(readUsedTables(JSON.parse(JSON.stringify(data))), data, 'survives saving');

		const [outer, request, response] = data.groups;
		assert.ok(outer.x >= 100 + estimateTableSize(base.tables[0]).w + 80);
		assert.ok(inside(request, outer) && inside(response, outer) && request.x + request.w < data.shapes[0].x && data.shapes[0].x + data.shapes[0].w < response.x);
		const [a, b, c] = outers(data);
		assert.ok(apart(a, b) && apart(b, c) && apart(a, c));
	});

	test('keeps moved boxes on the next run and removes flows that are gone', () => {
		const flows = flowsOf('this.transaction("a", "/a", "i=dsSearch", "dsList=o"); this.transaction("a", "/b", "", "dsList=o");');
		const first = applyDataFlow(emptyTables(), flows).data;
		const moved: UsedTables = {
			...first,
			tables: [table('t')],
			groups: first.groups.map((group, i) => ({ ...group, x: group.x + 200 + i, y: group.y + 300, w: group.w + 16 })),
			shapes: first.shapes.map((shape, i) => ({ ...shape, x: shape.x + 200 + i, y: shape.y + 300 })),
			links: [{ from: 't', to: first.shapes[0].id, arrow: 'both', label: 'mine' }, ...first.links],
		};
		assert.deepEqual(applyDataFlow(moved, flows).data, moved);
		const left = applyDataFlow(moved, flows.slice(0, 1)).data;
		assert.deepEqual([left.groups, left.shapes, left.links.length], [moved.groups.slice(0, 3), moved.shapes.slice(0, 3), 3]);
		assert.deepEqual(applyDataFlow(moved, []).data, { ...emptyTables(), tables: moved.tables });
	});

	test('redraws a changed flow in place, or below the others when it no longer fits', () => {
		const run = (data: UsedTables, inputs: string) => applyDataFlow(data, flowsOf(`this.transaction("a", "/a", "${inputs}", "dsList=o"); this.transaction("b", "/b");`)).data;
		const first = run(emptyTables(), 'a=dsSearch');
		const [a, b] = outers(first);
		const same = outers(run(first, 'a=dsList'));
		assert.deepEqual(same, [a, b]);
		const grown = outers(run(first, 'a=dsSearch b=dsList c=dsSearch d=dsList'));
		assert.deepEqual(grown[1], b);
		assert.ok(grown[0].h > a.h && apart(grown[0], b));
		const removed = run(run(first, 'a=dsSearch b=dsList'), 'a=dsSearch');
		assert.equal(removed.shapes.length, first.shapes.length);
	});

	test('does not cover boxes placed under the drawn flows', () => {
		const first = applyDataFlow(emptyTables(), flowsOf('this.transaction("a", "/a");')).data;
		const own: UsedGroup = { id: 'mine', title: '', color: 'yellow', x: first.groups[0].x, y: first.groups[0].y + first.groups[0].h + 16, w: 100, h: 100 };
		const next = applyDataFlow({ ...first, groups: [...first.groups, own] }, flowsOf('this.transaction("a", "/a"); this.transaction("b", "/b");')).data;
		assert.ok(outers(next).every(group => apart(group, own)));
	});
});
