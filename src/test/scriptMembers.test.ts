import assert from 'node:assert/strict';
import { extractFormMembers } from '../core/scriptMembers';

suite('Script Form members', () => {
	test('indexes only direct components, objects and bindings with IDs', () => {
		const index = extractFormMembers(`<FDL><Form><Layouts><Layout>
			<Grid id="Grid00"><Formats><Cell id="Hidden"/></Formats></Grid><Button id="Button00"/><Button/>
			</Layout></Layouts><Objects><Dataset id="Dataset00"/><DataObject id="DataObject00"/></Objects>
			<Bind><BindItem id="item0"/></Bind></Form></FDL>`);
		assert.deepEqual(index.root, [
			{ id: 'Grid00', tag: 'Grid', kind: 'component' },
			{ id: 'Button00', tag: 'Button', kind: 'component' },
			{ id: 'Dataset00', tag: 'Dataset', kind: 'object' },
			{ id: 'DataObject00', tag: 'DataObject', kind: 'object' },
			{ id: 'item0', tag: 'BindItem', kind: 'bind' },
		]);
		assert.equal(index.byScope.get(''), index.root);
		assert.deepEqual(index.typeByPath, new Map(index.root.map(member => [member.id, member.tag])));
	});

	test('recurses through internal forms and Tab pages using runtime paths', () => {
		const index = extractFormMembers(`<FDL><Form><Layouts><Layout>
			<Div id="Div00"><Layouts><Layout><Edit id="Edit00"/>
				<Tab id="Tab00"><Tabpages><Tabpage id="Tabpage1"><Layouts><Layout>
					<PopupDiv id="Popup00"><Layouts><Layout><View id="View00"/></Layout></Layouts></PopupDiv>
				</Layout></Layouts></Tabpage><Tabpage id="Remote" url="Base::Remote.xfdl"/></Tabpages></Tab>
			</Layout></Layouts><Objects><Dataset id="Local"/></Objects></Div>
			</Layout></Layouts></Form></FDL>`);
		const scopeIds = (path: string) => index.byScope.get(path)?.map(member => member.id);
		assert.deepEqual(scopeIds('Div00.form'), ['Edit00', 'Tab00', 'Local']);
		assert.deepEqual(index.byScope.get('Div00.form.Tab00'), [
			{ id: 'Tabpage1', tag: 'Tabpage', kind: 'page' }, { id: 'Remote', tag: 'Tabpage', kind: 'page' },
		]);
		const pageForm = 'Div00.form.Tab00.Tabpage1.form';
		assert.deepEqual(scopeIds(pageForm), ['Popup00']);
		assert.deepEqual(scopeIds(`${pageForm}.Popup00.form`), ['View00']);
		assert.equal(index.typeByPath.get('Div00.form'), 'Form');
		assert.equal(index.typeByPath.get('Div00.form.Edit00'), 'Edit');
		assert.equal(index.typeByPath.get('Div00.form.Local'), 'Dataset');
		assert.equal(index.typeByPath.get('Div00.form.Tab00.Tabpage1'), 'Tabpage');
		assert.equal(index.typeByPath.get(pageForm), 'Form');
		assert.equal(index.typeByPath.get(`${pageForm}.Popup00.form.View00.form`), 'Form');
	});

	test('prefers a base layout and falls back to the first named layout', () => {
		const xml = (baseName: string) => `<FDL><Form><Layouts>
			<Layout name="Mobile"><Button id="MobileButton"/></Layout>
			<Layout${baseName}><Button id="BaseButton"/></Layout>
			</Layouts></Form></FDL>`;
		assert.deepEqual(extractFormMembers(xml('')).root.map(member => member.id), ['BaseButton']);
		assert.deepEqual(extractFormMembers(xml(' name=""')).root.map(member => member.id), ['BaseButton']);
		assert.deepEqual(extractFormMembers(xml(' name="Tablet"')).root.map(member => member.id), ['MobileButton']);
	});

	test('handles empty and malformed XML and reuses the last index', () => {
		for (const xml of ['', '<FDL><Form', 'broken XML', '<Other><Form/></Other>']) {
			const index = extractFormMembers(xml);
			assert.deepEqual(index.root, []);
			assert.equal(index.typeByPath.size, 0);
			assert.equal(extractFormMembers(xml), index);
		}
	});
});
