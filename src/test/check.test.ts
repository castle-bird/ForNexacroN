import assert from 'node:assert/strict';
import { checkScreen, type CheckScreenOptions, type IssueCode } from '../core/check';

interface Parts { layout?: string; layouts?: string; objects?: string; bind?: string; script?: string; attrs?: string }

function screen({ layout = '', layouts = '', objects = '', bind = '', script = '', attrs = '' }: Parts) {
	return `\ufeff<?xml version="1.0" encoding="utf-8"?>
<FDL version="2.1"><Form id="F" width="800" height="600"${attrs}>
<Layouts><Layout width="800" height="600">${layout}</Layout>${layouts}</Layouts>
<Objects>${objects}</Objects><Bind>${bind}</Bind>
<Script type="xscript5.1"><![CDATA[${script}]]></Script></Form></FDL>`;
}

function dataset(id: string, ...columns: string[]) {
	return `<Dataset id="${id}"><ColumnInfo>${columns.map(column => `<Column id="${column}"/>`).join('')}</ColumnInfo></Dataset>`;
}

function check(parts: Parts, options?: CheckScreenOptions) {
	const xml = screen(parts);
	const issues = checkScreen(xml, options);
	assert.equal(new Set(issues.map(issue => issue.id)).size, issues.length, 'issue ids must be unique');
	assert.deepEqual(checkScreen(xml, options), issues, 'results must be deterministic');
	for (const issue of issues) {
		assert.equal(xml[issue.offset!], '<');
	}
	return issues.map(issue => ({ ...issue, source: xml.slice(issue.offset) }));
}

const codes = (parts: Parts, options?: CheckScreenOptions) => check(parts, options).map(issue => issue.code);
const none: IssueCode[] = [];
const bindItem = (compid: string, datasetid: string, columnid: string) =>
	`<BindItem id="item0" compid="${compid}" propid="value" datasetid="${datasetid}" columnid="${columnid}"/>`;
const grid = (attrs: string, body: string, head = '') => `<Grid id="G" ${attrs}><Formats><Format id="default">
	<Band id="head">${head}</Band><Band id="body">${body}</Band></Format></Formats></Grid>`;

suite('Screen check', () => {
	test('returns nothing for empty, unfinished or unrelated text', () => {
		const full = screen({ layout: '<Button id="A"/><Button id="A"/>' });
		for (const xml of ['', '   ', '<', '<FDL', '<FDL/>', '<FDL><Form', '<Script/>', '<FDL><Form id="F"/></FDL>',
			'<FDL><Form id="F"><Layouts><Layout><Div id="A"></Layout></Layouts></Form></FDL>',
			'<!DOCTYPE FDL><FDL><Form id="F" onload="x"/></FDL>']) {
			assert.deepEqual(checkScreen(xml), [], xml);
		}
		for (let end = 0; end < full.length - 1; end++) {
			assert.deepEqual(checkScreen(full.slice(0, end)), []);
		}
		assert.equal(checkScreen(full).length, 1);
	});

	suite('IDs', () => {
		test('components, objects and binds share one namespace per Form', () => {
			const issues = check({
				layout: '<Button id="A"/><Edit id="A"/><Div id="D"><Layouts><Layout><Button id="A"/><Button id="B"/><Edit id="B"/></Layout></Layouts></Div>',
				objects: '<Dataset id="D"/><DataObject id="obj"/>', bind: '<BindItem id="obj" compid="A" propid="value" datasetid="D" columnid=""/>',
			});
			assert.deepEqual(issues.map(({ code, severity, elementKey, runtimePath }) => [code, severity, elementKey, runtimePath]), [
				['duplicate-id', 'error', 'F/A', 'A'], ['duplicate-id', 'error', 'F/D/B', 'D.form.B'],
				['duplicate-id', 'error', undefined, 'D'], ['duplicate-id', 'error', undefined, undefined],
			]);
			assert.ok(issues[0].source.startsWith('<Edit id="A"'));
		});

		test('columns and Grid formats are unique within their owner', () => {
			assert.deepEqual(codes({
				layout: '<Grid id="G"><Formats><Format id="default"/><Format id="default"/></Formats></Grid><Grid id="G2"><Formats><Format id="default"/></Formats></Grid>',
				objects: '<Dataset id="a"><ColumnInfo><ConstColumn id="c"/><Column id="c"/></ColumnInfo></Dataset>' + dataset('b', 'c'),
			}), ['duplicate-id', 'duplicate-id']);
		});

		test('warns about names that collide with Form members and collections', () => {
			const issues = check({
				layout: '<Button id="text"/><Button id="text1"/><Div id="D"><Layouts><Layout><Edit id="setFocus"/></Layout></Layouts></Div>',
				objects: dataset('ds', 'length', 'text'),
			});
			assert.deepEqual(issues.map(issue => [issue.code, issue.severity, issue.runtimePath]), [
				['reserved-id', 'warning', 'text'], ['reserved-id', 'warning', 'D.form.setFocus'], ['reserved-id', 'warning', 'ds'],
			]);
		});
	});

	suite('Relative positions', () => {
		test('accepts references to earlier siblings', () => {
			assert.deepEqual(codes({ layout: '<Button id="A" left="10"/><Button id="B" left="A:10" top="A:-5%"/>' }), none);
		});

		test('reports missing, self and other-scope references', () => {
			const issues = check({ layout: `<Button id="A" left="X:1" right="X:2" top="A:3"/>
				<Div id="D"><Layouts><Layout><Button id="B" left="A:1"/></Layout></Layouts></Div>` });
			assert.deepEqual(issues.map(issue => [issue.code, issue.elementKey]), [
				['position-missing-ref', 'F/A'], ['position-missing-ref', 'F/A'], ['position-missing-ref', 'F/D/B'],
			]);
			assert.match(issues[0].message, /left, right.*'X'/);
		});

		test('warns when the target is declared later', () => {
			const [issue, ...rest] = check({ layout: '<Button id="A" left="B:1"/><Button id="B"/>' });
			assert.deepEqual([issue.code, issue.severity, issue.elementKey, rest.length], ['position-zorder', 'warning', 'F/A', 0]);
		});

		test('reports each cycle once, including cycles across both axes', () => {
			for (const layout of [
				'<Button id="A" left="B:1"/><Button id="B" left="A:1"/>',
				'<Button id="A" top="B:1"/><Button id="B" bottom="A:1"/>',
				'<Button id="A" left="C:1"/><Button id="B" top="A:1"/><Button id="C" left="B:1"/>',
			]) {
				const found = codes({ layout });
				assert.equal(found.filter(code => code === 'position-cycle').length, 1, layout);
			}
		});

		test('merges default siblings into auxiliary Layouts', () => {
			const layout = '<Button id="A" left="B:1"/><Button id="B"/><Button id="C"/>';
			const mobile = (nodes: string) => codes({ layout, layouts: `<Layout name="Mobile">${nodes}</Layout>` }).slice(1);
			assert.deepEqual(mobile('<Button id="C" left="A:1"/>'), none);
			assert.deepEqual(mobile('<Button id="C" left="Z:1"/>'), ['position-missing-ref']);
			assert.deepEqual(mobile('<Button id="B" left="A:1"/>'), ['position-cycle']);
			assert.deepEqual(mobile('<Button id="A" left="0"/><Button id="B" left="A:1"/>'), none);
			assert.deepEqual(mobile('<Button id="B" text="x"/>'), none);
		});
	});

	suite('Data', () => {
		const objects = dataset('ds', 'a') + '<Dataset id="dynamic"><ColumnInfo/></Dataset><Dataset id="const"><ColumnInfo><ConstColumn id="k"/></ColumnInfo></Dataset>';

		test('resolves bind targets, Datasets and columns', () => {
			const layout = `<Edit id="E"/><Div id="D"><Layouts><Layout><Edit id="I"/></Layout></Layouts></Div>
				<Tab id="T"><Tabpages><Tabpage id="P"><Layouts><Layout><Edit id="I"/></Layout></Layouts></Tabpage></Tabpages></Tab>
				<Div id="U" url="Base::sub.xfdl"/>`;
			const run = (compid: string, datasetid: string, columnid: string) => codes({ layout, objects, bind: bindItem(compid, datasetid, columnid) }, { globalDatasets: [{ id: 'gds', columns: ['g'] }] });
			for (const [compid, datasetid, columnid] of [['E', 'ds', 'a'], ['D.form.I', 'ds', 'a'], ['T.P.form.I', 'const', 'k'], ['U.form.Any', 'ds', 'a'], ['E', 'dynamic', 'any'], ['E', 'gds', 'g']]) {
				assert.deepEqual(run(compid, datasetid, columnid), none, compid + ' ' + datasetid);
			}
			assert.deepEqual(run('Z', 'ds', 'a'), ['missing-bind-target']);
			assert.deepEqual(run('D.I', 'ds', 'a'), ['missing-bind-target']);
			assert.deepEqual(run('', 'ds', 'a'), ['missing-bind-target']);
			assert.deepEqual(run('E', 'zz', 'a'), ['missing-dataset']);
			assert.deepEqual(run('E', '', 'a'), ['missing-dataset']);
			assert.deepEqual(run('E', 'ds', 'zz'), ['missing-column']);
			assert.deepEqual(run('E', 'gds', 'zz'), ['missing-column']);
			assert.deepEqual(run('E', 'ds', ''), ['missing-column']);
		});

		test('checks Grid bindings in body cells and subcells only', () => {
			const run = (attrs: string, body: string, head?: string) => codes({ layout: grid(attrs, body, head), objects });
			assert.deepEqual(run('binddataset="ds"', '<Cell text="bind:a"/><Cell text="plain"/>', '<Cell text="bind:zz"/>'), none);
			assert.deepEqual(run('binddataset="ds"', '<Cell text="bind:b"/><Cell><Cell text="bind:c"/></Cell>'), ['missing-column', 'missing-column']);
			assert.deepEqual(run('binddataset="dynamic"', '<Cell text="bind:b"/>'), none);
			assert.deepEqual(run('binddataset="zz"', '<Cell text="bind:b"/>'), ['missing-dataset']);
			assert.deepEqual(run('', '<Cell text="bind:b"/>'), none);
			assert.deepEqual(run('', '<Cell combodataset="ds" combocodecol="a" combodatacol="zz"/><Cell combodataset="zz"/>'), ['missing-column', 'missing-dataset']);
			const [issue] = check({ layout: grid('binddataset="ds"', '<Cell text="bind:b"/>'), objects });
			assert.equal(issue.elementKey, 'F/G');
			assert.ok(issue.source.startsWith('<Cell text="bind:b"'));
		});

		test('checks list components with inline, @ and shared Datasets', () => {
			const inline = '<Dataset id="innerdataset"><ColumnInfo><Column id="codecolumn"/><Column id="datacolumn"/></ColumnInfo></Dataset>';
			const list = 'innerdataset="innerdataset" codecolumn="codecolumn" datacolumn="datacolumn"';
			assert.deepEqual(codes({ layout: `<Combo id="C" ${list}>${inline}</Combo>` }), none);
			assert.deepEqual(codes({ layout: `<Combo id="C" ${list}/>` }), ['missing-dataset']);
			assert.deepEqual(codes({ layout: '<Radio id="C" innerdataset="@ds" codecolumn="a" datacolumn="zz"/>', objects }), ['missing-column']);
			assert.deepEqual(codes({ layout: '<Menu id="M" innerdataset="zz"/><Combo id="C"/>' }), ['missing-dataset']);
		});

		test('looks for Datasets in the own Form and then outwards', () => {
			const inner = (id: string) => `<Div id="D"><Layouts><Layout><Combo id="C" innerdataset="${id}"/></Layout></Layouts><Objects><Dataset id="in"/></Objects></Div>`;
			assert.deepEqual(codes({ layout: inner('in') }), none);
			assert.deepEqual(codes({ layout: inner('ds'), objects }), none);
			assert.deepEqual(codes({ layout: inner('ds') + '<Combo id="C" innerdataset="in"/>', objects }), ['missing-dataset']);
		});
	});

	test('reports broken PanelItem references', () => {
		const panel = (...ids: string[]) => `<Button id="A"/><Button id="B"/><Panel id="P"><Contents>${ids.map((id, i) => `<PanelItem id="i${i}" componentid="${id}"/>`).join('')}</Contents></Panel>`;
		assert.deepEqual(codes({ layout: panel('A', 'B') }), none);
		for (const ids of [[''], ['P'], ['Z'], ['A', 'A']]) {
			const issues = check({ layout: panel(...ids) });
			assert.deepEqual(issues.map(issue => [issue.code, issue.elementKey]), [['missing-panel-item', 'F/P']], ids.join());
			assert.ok(issues[0].source.startsWith('<PanelItem'));
		}
		// Components pulled into a Panel keep flat runtime paths, while elementKey follows the FormModel tree.
		const nested = check({
			layout: `<Button id="A" onclick="missA"/><Div id="D"><Layouts><Layout><Button id="B" onclick="missB"/></Layout></Layouts></Div>
				<Panel id="P"><Contents><PanelItem id="i0" componentid="A"/><PanelItem id="i1" componentid="D"/></Contents></Panel>`,
		});
		assert.deepEqual(nested.map(issue => [issue.code, issue.elementKey, issue.runtimePath]), [
			['missing-handler', 'F/P/A', 'A'],
			['missing-handler', 'F/P/D/B', 'D.form.B'],
		]);
	});

	test('auxiliary Layouts can only override components of the default Layout', () => {
		assert.deepEqual(codes({ layout: '<Button id="A"/>', layouts: '<Layout name="Mobile"><Button id="A" left="1"/></Layout>' }), none);
		const issues = check({ layout: '<Button id="A"/>', layouts: '<Layout name="Mobile"><Button id="New"/></Layout>' });
		assert.deepEqual(issues.map(issue => [issue.code, issue.severity, issue.elementKey]), [['unknown-mlm-id', 'error', undefined]]);
		assert.match(issues[0].message, /Mobile.*New/);
	});

	suite('Event handlers', () => {
		const layout = '<Button id="A" onclick="A_onclick"/>';

		test('finds handlers in Script and reports the missing ones', () => {
			assert.deepEqual(codes({ layout, script: 'this.A_onclick = function(obj:nexacro.Button, e) {};' }), none);
			assert.deepEqual(codes({ layout, script: 'function A_onclick(obj, e) {}' }), none);
			assert.deepEqual(codes({ layout: '<Button id="A" onclick="this.A_onclick" ondrag=""/>', script: 'this.A_onclick = function() {};' }), none);
			const issues = check({
				attrs: ' onload="F_onload"', script: '/* this.A_onclick = function() {}; */',
				layout: `<Div id="D"><Layouts><Layout>${layout}</Layout></Layouts></Div>`,
			});
			assert.deepEqual(issues.map(issue => [issue.code, issue.severity, issue.elementKey, issue.runtimePath]), [
				['missing-handler', 'warning', 'F', undefined], ['missing-handler', 'warning', 'F/D/A', 'D.form.A'],
			]);
		});

		test('waits until every include is loaded', () => {
			const script = 'include "Base::common.xjs";';
			const symbol = (name: string) => ({ name, params: [], doc: '', line: 1 });
			const include = (names: string[], resolvedPath?: string) => ({ includes: [{ specifier: 'Base::common.xjs', resolvedPath, symbols: names.map(symbol) }] });
			assert.deepEqual(codes({ layout, script }), none);
			assert.deepEqual(codes({ layout, script }, include([])), none);
			assert.deepEqual(codes({ layout, script }, include(['A_onclick'], 'C:/common.xjs')), none);
			assert.deepEqual(codes({ layout, script }, include(['other'], 'C:/common.xjs')), ['missing-handler']);
		});

		test('skips a Script that cannot be read reliably', () => {
			assert.deepEqual(checkScreen('<FDL><Form id="F" onload="x"><Script>a &amp;&amp; b</Script></Form></FDL>'), []);
		});
	});
});
