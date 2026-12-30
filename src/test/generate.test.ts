import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { proxyOrigin, readPanelSettings } from '../core/panelProtocol';
import { copyGeneratedOutput, generatedFiles, overwrittenFiles, resolveGenerateDir } from '../project/generate';

suite('Generate output', () => {
	let root: string;
	let output: string;
	let target: string;

	async function write(base: string, files: Record<string, string>) {
		for (const [file, text] of Object.entries(files)) {
			await mkdir(path.dirname(path.join(base, file)), { recursive: true });
			await writeFile(path.join(base, file), text);
		}
	}
	const read = (file: string) => readFile(path.join(target, file), 'utf8');

	setup(async () => {
		root = await mkdtemp(path.join(tmpdir(), 'fnx-generate-test-'));
		output = path.join(root, 'output');
		target = path.join(root, 'webapp');
		await write(output, {
			'index.html': 'new', 'nexacrolib/framework/Framework.js': 'fw', 'Base/Form_A.xfdl.js': 'new A', 'Base/Form_B.xfdl.js': 'new B', 'Base/lib.xjs.js': 'lib',
			'_resource_/_theme_/blue/theme_desktop_chrome.css': 'blue', '_resource_/_theme_/blue/theme.desktop.map.js': 'map',
			'_resource_/_theme_/blue/xcssrc_app_desktop_chrome.css': 'app', '_resource_/_theme_/blue/xcssrc_app2_desktop_chrome.css': 'app2',
			'_resource_/_theme_/red/theme_desktop_chrome.css': 'red',
		});
		await write(target, { 'WEB-INF/web.xml': 'web', 'Base/custom.js': 'mine', 'Base/Form_A.xfdl.js': 'old A' });
	});
	teardown(() => rm(root, { recursive: true, force: true }));

	test('resolves the output folder and refuses folders that it could damage', () => {
		const projectDir = path.join(root, 'nxui');
		const dirOf = (value: string, workspaceDir?: string) => resolveGenerateDir(value, { projectDir, workspaceDir });
		assert.deepEqual(dirOf(' src/main/webapp/nexacro ', root), { dir: path.join(root, 'src', 'main', 'webapp', 'nexacro') });
		assert.deepEqual(dirOf('../webapp'), { dir: target });
		assert.deepEqual(dirOf(target, projectDir), { dir: target });
		const drive = path.parse(root).root;
		for (const value of ['', '  ', '/', drive, path.relative(root, drive), projectDir, 'nxui/', 'C:', 'C:nexacro']) {
			assert.ok('problem' in dirOf(value, root), value);
		}
	});

	test('a full copy overwrites results and keeps every other file', async () => {
		assert.equal(await copyGeneratedOutput(output, target), 10);
		assert.equal(await read('Base/Form_A.xfdl.js'), 'new A');
		assert.equal(await read('nexacrolib/framework/Framework.js'), 'fw');
		assert.equal(await read('WEB-INF/web.xml'), 'web');
		assert.equal(await read('Base/custom.js'), 'mine');
	});

	test('an incremental copy writes only the results of the changed files', async () => {
		const files = await generatedFiles(output, ['Base/Form_A.xfdl', 'Base/lib.xjs', 'Base/missing.xfdl']);
		assert.deepEqual(files, [path.normalize('Base/Form_A.xfdl.js'), path.normalize('Base/lib.xjs.js')]);
		assert.equal(await copyGeneratedOutput(output, target, files), 2);
		assert.equal(await read('Base/Form_A.xfdl.js'), 'new A');
		assert.equal(await read('Base/custom.js'), 'mine');
		assert.equal(await read('WEB-INF/web.xml'), 'web');
		await assert.rejects(stat(path.join(target, 'Base/Form_B.xfdl.js')));
		await assert.rejects(stat(path.join(target, 'index.html')));
	});

	test('finds the CSS of a theme and of an application style sheet', async () => {
		const blue = path.normalize('_resource_/_theme_/blue/');
		assert.deepEqual((await generatedFiles(output, ['_resource_/_theme_/blue/theme.xcss'])).sort(),
			[blue + 'theme.desktop.map.js', blue + 'theme_desktop_chrome.css']);
		assert.deepEqual(await generatedFiles(output, ['_resource_/_xcss_/app.xcss']), [blue + 'xcssrc_app_desktop_chrome.css']);
	});

	test('reports top-level files that the first full copy would replace', async () => {
		assert.deepEqual(await overwrittenFiles(output, target), []);
		assert.deepEqual(await overwrittenFiles(output, path.join(root, 'none')), []);
		await write(target, { 'index.html': 'user' });
		assert.deepEqual(await overwrittenFiles(output, target), ['index.html']);
		await write(target, { 'nexacrolib/framework/Framework.js': 'fw' });
		assert.deepEqual(await overwrittenFiles(output, target), []);
	});
});

test('panel settings fall back to defaults and keep what the panel does not know', () => {
	const values: Record<string, unknown> = {
		toolsPath: 3, jsVersion: 'es9', sqlDialect: 'oracle', backendRoots: [' a ', '', 4],
		transactionWrappers: [{ name: ' gfnTran ', svcId: 0, url: 1, inDs: 'x', note: 'keep' }, { svcId: 1 }, null],
	};
	const settings = readPanelSettings(key => values[key]);
	assert.equal(settings.toolsPath, '');
	assert.equal(settings.jsVersion, 'es2015');
	assert.equal(settings.sqlDialect, 'oracle');
	assert.deepEqual(settings.backendRoots, ['a']);
	assert.deepEqual(settings.transactionWrappers, [{ name: 'gfnTran', svcId: 0, url: 1, note: 'keep' }]);
	assert.equal(proxyOrigin('https://api.example.com/v1?a=1'), 'https://api.example.com');
	assert.equal(proxyOrigin('ftp://api.example.com'), undefined);
	assert.equal(proxyOrigin('https://user:pw@api.example.com'), undefined);
});
