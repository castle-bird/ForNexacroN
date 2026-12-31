import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { openDesign, openMenu, openTab, pickMenu, press } from './ui.mjs';

const SCRIPT = `this.fnSearch = function() {
	this.transaction("search", "svc::/users/list.do", "in=dsCond:U", "dsList=out dsGone=gone", "", "fnCallback");
};`;
const FORM = `<FDL version="2.1"><Form id="Form_User" width="800" height="600"><Layouts><Layout/></Layouts>
<Objects><Dataset id="dsCond"/><Dataset id="dsList"/></Objects>
<Script type="xscript5.1"><![CDATA[${SCRIPT}]]></Script></Form></FDL>`;
const MAPPER = `<mapper namespace="com.example.UserMapper">
	<select id="selectUsers">SELECT u.USER_ID, u.USER_NM, d.DEPT_NM FROM TB_USER u INNER JOIN TB_DEPT d ON u.DEPT_CD = d.DEPT_CD</select>
	<insert id="insertUser">INSERT INTO TB_USER (USER_ID, USER_NM) VALUES (#{userId}, #{userNm})</insert>
</mapper>`;
/** VS Code default colors, so that the captures look like the real editor. */
const THEMES = {
	dark: { foreground: '#cccccc', descriptionForeground: '#9d9d9d', 'editor-background': '#1f1f1f', 'editor-foreground': '#cccccc', 'sideBar-background': '#181818', 'editorWidget-background': '#202020', 'panel-border': '#2b2b2b', focusBorder: '#0078d4', 'input-background': '#313131', 'input-foreground': '#cccccc', 'button-background': '#0078d4', 'button-foreground': '#ffffff', 'toolbar-hoverBackground': '#5a5d5e50', 'textLink-foreground': '#4daafc', 'menu-background': '#1f1f1f' },
	light: { foreground: '#3b3b3b', descriptionForeground: '#3b3b3b', 'editor-background': '#ffffff', 'editor-foreground': '#3b3b3b', 'sideBar-background': '#f8f8f8', 'editorWidget-background': '#f8f8f8', 'panel-border': '#e5e5e5', focusBorder: '#005fb8', 'input-background': '#ffffff', 'input-foreground': '#3b3b3b', 'button-background': '#005fb8', 'button-foreground': '#ffffff', 'toolbar-hoverBackground': '#b8b8b850', 'textLink-foreground': '#005fb8', 'menu-background': '#ffffff', 'charts-yellow': '#bf8803', 'charts-orange': '#d18616', 'charts-blue': '#1a85ff', 'charts-green': '#388a34', 'charts-purple': '#652d90', 'charts-red': '#e51400' },
};

export default async function (page) {
	page.setDefaultTimeout(5000);
	const stored = () => page.evaluate(() => window.getMockState().usedTables.data);
	/** Waits until the host has stored an ERD that passes the check. */
	const waitStored = (check, ...args) => page.waitForFunction(`(${check})(window.getMockState().usedTables.data ?? { tables: [], links: [], memos: [], groups: [], shapes: [] }, ...${JSON.stringify(args)})`)
		.catch(async () => assert.fail(`${check} with ${JSON.stringify(args)}: ${JSON.stringify(await stored())}`));
	const waitWidth = open => page.waitForFunction(wide => (document.querySelector('.right-panel').getBoundingClientRect().width > 100) === wide, {}, open);
	const rects = selector => page.$$eval(selector, nodes => nodes.map(node => {
		const { x, y, width, height } = node.getBoundingClientRect();
		return { x, y, width, height, text: node.textContent };
	}));
	const barButton = text => page.$$eval('.used-tables-bar button', (nodes, label) => nodes.find(node => node.textContent === label).click(), text);
	const toastSays = text => page.waitForFunction(part => document.querySelector('.toast')?.textContent.includes(part), {}, text);
	const at = (fx, fy) => page.$eval('.react-flow__pane', (pane, x, y) => {
		const r = pane.getBoundingClientRect();
		return { x: r.x + r.width * x, y: r.y + r.height * y };
	}, fx, fy);
	const drag = async (from, to) => {
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(to.x, to.y, { steps: 8 });
		await page.mouse.up();
	};
	const centerOf = async (table, selector) => {
		const node = await page.evaluateHandle((name, part) => [...document.querySelectorAll('.react-flow__node-table')]
			.find(item => item.querySelector('.name')?.textContent === name).querySelector(part), table, selector);
		const { x, y, width, height } = await node.evaluate(el => el.getBoundingClientRect().toJSON());
		return { x: x + width / 2, y: y + height / 2 };
	};
	const typing = selector => page.waitForFunction(part => document.activeElement?.matches(part), {}, selector);
	/** A fit starts a moment later and moves the viewport for 200 ms. */
	const settled = async () => {
		await page.evaluate(() => { window.still = { count: 0 }; });
		await page.waitForFunction(() => {
			const { transform } = document.querySelector('.react-flow__viewport').style;
			window.still = { transform, count: window.still.transform === transform ? window.still.count + 1 : 0 };
			return window.still.count === 3;
		}, { polling: 100 });
	};
	const setTheme = name => page.evaluate((vars, theme) => {
		const { style } = document.documentElement;
		Object.entries({ ...vars, 'font-family': '"Segoe UI","Malgun Gothic",sans-serif', 'font-size': '13px', 'editor-font-family': 'Consolas,monospace', 'editor-font-size': '14px' })
			.forEach(([key, value]) => style.setProperty('--vscode-' + key, value));
		style.colorScheme = theme;
		document.body.className = `vscode-${theme}`;
	}, THEMES[name], name);

	// The library loads with the tab, and the right panel makes room.
	await openDesign(page, FORM);
	await waitWidth(true);
	const chunks = () => page.evaluate(() => performance.getEntriesByType('resource').filter(entry => entry.name.includes('usedTablesPane')).length);
	assert.equal(await chunks(), 0, 'the ERD is not loaded before its tab is opened');
	await openTab(page, 'ERD');
	await page.waitForSelector('.used-tables-setup');
	assert.equal(await chunks(), 1);
	await waitWidth(false);
	await openTab(page, 'Design');
	await waitWidth(true);
	// A panel that was closed before stays closed.
	await page.click('[aria-label="오른쪽 패널"]');
	await waitWidth(false);
	await openTab(page, 'ERD');
	await openTab(page, 'Design');
	await new Promise(resolve => setTimeout(resolve, 100));
	await waitWidth(false);
	await page.click('[aria-label="오른쪽 패널"]');
	await waitWidth(true);
	await openTab(page, 'ERD');

	// The default folder starts with an empty canvas.
	await page.$$eval('.used-tables-setup button', nodes => nodes.find(node => node.textContent === '기본 위치 사용').click());
	await page.waitForSelector('.flow-empty');
	assert.deepEqual(await page.evaluate(() => window.sent.findLast(msg => msg.type === 'chooseTablesFolder')), { type: 'chooseTablesFolder', pick: false });
	assert.equal(await page.$eval('.used-tables-bar .where', node => node.textContent), 'C:/default/work/Form_Sample.json');

	// Tables: a tool and a click, then a double click. Names and columns are typed in place.
	let spot = await at(.25, .4);
	await page.mouse.click(spot.x, spot.y);
	await page.keyboard.press('1');
	await page.waitForSelector('.flow-tool[aria-label="테이블"][aria-pressed="true"]');
	await page.mouse.click(spot.x, spot.y);
	await typing('.react-flow__node-table .field-input');
	await page.keyboard.type('TB_PROGRAM');
	await page.keyboard.press('Enter');
	await waitStored(data => data.tables[0]?.name === 'TB_PROGRAM');
	await page.click('.react-flow__node-table .add-column');
	await typing('.field-input.col-name');
	await page.keyboard.type('PROGRAM_CD');
	await page.keyboard.press('Tab');
	await page.keyboard.type('프로그램 코드');
	await page.keyboard.press('Tab');
	await page.keyboard.type('VARCHAR(20)');
	// Tab in the last field adds a column, and Esc drops what was typed.
	await page.keyboard.press('Tab');
	await typing('.field-input.col-name');
	await page.keyboard.type('nope');
	await page.keyboard.press('Escape');
	await page.click('[aria-label="PROGRAM_CD PK"]');
	await page.click('[aria-label="TB_PROGRAM 조회"]');
	await waitStored(data => data.tables[0].columns[0]?.pk && data.tables[0].crud.join() === 'R');
	assert.deepEqual((await stored()).tables[0].columns.map(({ id: _, ...column }) => column), [
		{ name: 'PROGRAM_CD', desc: '프로그램 코드', type: 'VARCHAR(20)', pk: true },
		{ name: '', desc: '', type: '', pk: false },
	]);
	await page.evaluate(() => document.querySelector('[aria-label="2번 컬럼 삭제"]').click());
	await waitStored(data => data.tables[0].columns.length === 1);

	// Undo and redo belong to the ERD, also with the focus in the tool bar above it.
	const leaked = await page.evaluate(() => window.leakedUndo);
	await press(page, 'z', 'Control');
	await waitStored(data => data.tables[0].columns.length === 2);
	await press(page, 'y', 'Control');
	await waitStored(data => data.tables[0].columns.length === 1);
	assert.equal(await page.evaluate(() => window.leakedUndo), leaked);

	spot = await at(.7, .35);
	await page.mouse.click(spot.x, spot.y, { count: 2 });
	await typing('.react-flow__node-table .field-input');
	await page.keyboard.type('TB_AUTH');
	await page.keyboard.press('Enter');
	await waitStored(data => data.tables[1]?.name === 'TB_AUTH');

	// A line from one side to the other, its arrow and its text.
	await drag(await centerOf('TB_PROGRAM', '.react-flow__handle-right'), await centerOf('TB_AUTH', '.react-flow__handle-left'));
	await waitStored(data => data.links[0]?.arrow === 'end');
	const line = () => page.$eval('.react-flow__edge-path', path => {
		const m = path.getScreenCTM(), p = path.getPointAtLength(path.getTotalLength() / 3);
		return { x: p.x * m.a + m.e, y: p.y * m.d + m.f };
	});
	spot = await line();
	await page.mouse.click(spot.x, spot.y, { button: 'right' });
	await page.waitForSelector('.context-menu');
	assert.deepEqual(await page.$$eval('.context-menu [role="menuitemradio"]', nodes => nodes.map(node => node.textContent)), ['화살표 없음', '끝에 화살표', '시작에 화살표', '양쪽 화살표']);
	await pickMenu(page, '양쪽 화살표');
	await waitStored(data => data.links[0].arrow === 'both');
	spot = await line();
	await page.mouse.click(spot.x, spot.y, { count: 2 });
	await typing('[aria-label="선 글자"]');
	await page.keyboard.type('1:N');
	await page.keyboard.press('Enter');
	await waitStored(data => data.links[0].label === '1:N');

	// A group moves what is inside, and a copy gets new ids.
	await press(page, 'a', 'Control');
	spot = await centerOf('TB_PROGRAM', '.name');
	await page.mouse.click(spot.x, spot.y, { button: 'right' });
	await page.waitForSelector('.context-menu');
	await pickMenu(page, '그룹으로 묶기');
	await typing('[aria-label="그룹 이름"]');
	await page.keyboard.type('권한');
	await page.keyboard.press('Enter');
	await waitStored(data => data.groups[0]?.title === '권한');
	const before = await stored();
	const handle = await page.$eval('.group-handle', el => ({ x: el.getBoundingClientRect().right - 6, y: el.getBoundingClientRect().bottom - 4 }));
	await drag(handle, { x: handle.x + 64, y: handle.y + 48 });
	await waitStored((data, x) => data.groups[0].x !== x, before.groups[0].x);
	const after = await stored();
	const moved = [after.groups[0].x - before.groups[0].x, after.groups[0].y - before.groups[0].y];
	assert.deepEqual(after.tables.map((table, i) => [table.x - before.tables[i].x, table.y - before.tables[i].y]), [moved, moved]);
	spot = await centerOf('TB_AUTH', '.name');
	await page.mouse.click(spot.x, spot.y);
	await press(page, 'c', 'Control');
	spot = await at(.5, .9);
	await page.mouse.move(spot.x, spot.y);
	await press(page, 'v', 'Control');
	await waitStored(data => data.tables.length === 3 && data.tables[2].name === 'TB_AUTH' && data.tables[2].id !== data.tables[1].id);
	await page.keyboard.press('Delete');
	await waitStored(data => data.tables.length === 2);

	// A hidden ERD takes no keys and keeps its history.
	await openTab(page, 'Design');
	await press(page, 'z', 'Control');
	await new Promise(resolve => setTimeout(resolve, 500));
	assert.equal((await stored()).tables.length, 2);
	await openTab(page, 'ERD');
	spot = await at(.5, .95);
	await page.mouse.click(spot.x, spot.y);
	await press(page, 'z', 'Control');
	await waitStored(data => data.tables.length === 3);

	// A JSON changed outside replaces an edit that was not saved yet. It is not written back and can be undone.
	const outside = { ...after, tables: [{ ...after.tables[0], name: 'TB_OUTSIDE' }], links: [] };
	const saves = () => page.evaluate(() => window.sent.filter(msg => msg.type === 'saveUsedTables').length);
	const saved = await saves();
	await press(page, 'z', 'Control');
	await page.evaluate(data => window.sendUsedTables({ data, external: true }), outside);
	await page.waitForFunction(() => document.querySelector('.react-flow__node-table .name').textContent === 'TB_OUTSIDE');
	await new Promise(resolve => setTimeout(resolve, 500));
	assert.equal(await saves(), saved);
	await press(page, 'z', 'Control');
	await waitStored(data => data.tables.length === 2 && data.tables[0].name === 'TB_PROGRAM');

	// The data flow goes to a free place, and drawing it again changes nothing.
	await barButton('데이터 흐름');
	await toastSays('transaction 또는 DataObject 호출이 없습니다.');
	await page.evaluate((text, scriptText) => window.send({ type: 'document', version: 90, fileName: 'Form_User.xfdl', text, scriptText, hasScriptBlock: true, isFdl: true, jsVersion: 'es2015' }), FORM, SCRIPT);
	await barButton('데이터 흐름');
	await waitStored(data => data.groups.length === 4);
	const flow = await stored();
	assert.deepEqual(flow.groups.slice(1).map(({ title, color }) => [title, color]), [['search', 'blue'], ['Request', 'red'], ['Response', 'green']]);
	assert.deepEqual(flow.shapes.map(({ kind, text }) => [kind, text]), [
		['controller', 'svc::/users/list.do'], ['dataset', 'dsCond'], ['dataset', 'dsList'], ['rect', '[미등록 Dataset]\ndsGone']]);
	const texts = Object.fromEntries(flow.shapes.map(({ id, text }) => [id, text.split('\n').at(-1)]));
	assert.deepEqual(flow.links.slice(1).map(({ from, to, arrow }) => [texts[from], texts[to], arrow]), [
		['dsCond', 'svc::/users/list.do', 'end'], ['svc::/users/list.do', 'dsList', 'end'], ['svc::/users/list.do', 'dsGone', 'end']]);
	await settled();
	const apart = (list, name) => {
		for (const [i, a] of list.entries()) {
			for (const b of list.slice(i + 1)) {
				assert.ok(a.x + a.width <= b.x + .5 || b.x + b.width <= a.x + .5 || a.y + a.height <= b.y + .5 || b.y + b.height <= a.y + .5, `${name}: ${a.text} / ${b.text}`);
			}
		}
	};
	const frames = await rects('.react-flow__node-group-frame');
	const [own, outer, request, response] = ['권한', 'search', 'Request', 'Response'].map(title => frames.find(frame => frame.text === title));
	const shapes = await rects('.react-flow__node-shape');
	apart(shapes, 'cards');
	apart([own, outer], 'groups');
	apart([request, response, shapes.find(shape => shape.text.includes('list.do'))], 'columns of the flow');
	assert.deepEqual(await page.$$eval('.used-shape', nodes => nodes.map(node => node.querySelector('.codicon').className)),
		['codicon codicon-globe', 'codicon codicon-symbol-array', 'codicon codicon-symbol-array', 'codicon codicon-warning']);
	await barButton('데이터 흐름');
	await new Promise(resolve => setTimeout(resolve, 500));
	assert.deepEqual(await stored(), flow);
	await settled();
	await openMenu(page, '[data-shape="controller"]');
	await pickMenu(page, 'Controller로 이동');
	assert.deepEqual(await page.evaluate(() => window.sent.at(-1)), { type: 'openTransaction', url: 'svc::/users/list.do' });

	// Tables of the linked mapper come beside what is there.
	await barButton('매퍼 테이블');
	await toastSays('연결된 MyBatis 매퍼 XML 파일이 없습니다.');
	await page.evaluate(text => window.send({ type: 'linked', kind: 'mybatis', token: 3, path: 'mapper/UserMapper.xml', text, version: 1 }), MAPPER);
	await barButton('매퍼 테이블');
	await toastSays('매퍼에서 테이블 2개를 추가, 관계 1개를 연결했습니다.');
	await waitStored(data => data.tables.length === 4);
	const full = await stored();
	assert.deepEqual(full.tables.slice(2).map(({ name, crud, columns }) => [name, crud, columns.map(column => column.name).sort()]), [
		['TB_USER', ['C', 'R'], ['DEPT_CD', 'USER_ID', 'USER_NM']], ['TB_DEPT', ['R'], ['DEPT_CD', 'DEPT_NM']]]);
	assert.equal(full.links.at(-1).label, 'DEPT_CD');
	await settled();
	apart(await rects('.react-flow__node-table, .react-flow__node-shape'), 'tables and cards');
	await barButton('매퍼 테이블');
	await toastSays('새로 추가하거나 갱신할 테이블이 없습니다.');

	// The picture is made under the content security policy of the webview.
	await setTheme('dark');
	await page.$eval('.react-flow', node => node.style.setProperty('--xy-edge-stroke', 'rgb(1, 254, 1)'));
	await page.click('.flow-export');
	await page.waitForFunction(() => window.getMockState().usedTables.image?.startsWith('data:image/png;base64,'));
	const colors = await page.evaluate(async () => {
		const image = new Image();
		image.src = window.getMockState().usedTables.image;
		await image.decode();
		const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
		const context = canvas.getContext('2d');
		context.drawImage(image, 0, 0);
		const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
		const found = { black: 0, edge: 0 };
		for (let i = 0; i < data.length; i += 4) {
			if (data[i] + data[i + 1] + data[i + 2] === 0 && data[i + 3] === 255) { found.black++; }
			if (data[i] === 1 && data[i + 1] === 254 && data[i + 2] === 1) { found.edge++; }
		}
		return found;
	});
	assert.equal(colors.black, 0, 'shapes keep their fill in the picture');
	assert.ok(colors.edge > 500, `lines are in the picture: ${colors.edge}`);

	await page.$eval('.react-flow', node => node.style.removeProperty('--xy-edge-stroke'));

	await mkdir('tmp', { recursive: true });
	await page.setViewport({ width: 1300, height: 860 });
	await page.click('.react-flow__controls-fitview');
	for (const name of Object.keys(THEMES)) {
		await setTheme(name);
		await settled();
		await page.screenshot({ path: `tmp/erd-${name}.png` });
	}
}
