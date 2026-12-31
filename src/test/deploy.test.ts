import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DeployError, ProjectBuild, type BuildOptions } from '../project/deploy';
import { loadNexacroProject, type DeployRunResult } from '../project/xprj';

suite('Isolated build', () => {
	let root: string;
	let dir: string;
	let formA: string;
	let build: ProjectBuild;
	/** What each run of the tool was asked to build */
	let runs: string[];

	/**
	 * Stands in for nexacrodeploy.exe: writes `<file>.js`. Like the real tool it skips a file that was
	 * modified in the same second as in its last build. The word `broken` in a file fails the build.
	 */
	async function tool(_executable: string, args: readonly string[]): Promise<DeployRunResult> {
		const value = (name: string) => args[args.indexOf(name) + 1];
		const source = path.dirname(value('-P'));
		const store = path.join(source, '$Geninfo$.geninfo');
		const only = args.includes('-FILE')
			? value('-FILE').split(',').map(file => path.relative(source, file.slice(1, -1)).replaceAll('\\', '/')) : undefined;
		runs.push(only?.join() ?? 'full');
		const write = async (file: string, text: string) => {
			await mkdir(path.dirname(path.join(value('-O'), file)), { recursive: true });
			await writeFile(path.join(value('-O'), file), text);
		};
		const seen = JSON.parse(await readFile(store, 'utf8').catch(() => '{}')) as Record<string, number>;
		let failed = 0;
		for (const file of only ?? (await readdir(source, { recursive: true })).map(file => file.replaceAll('\\', '/'))) {
			const info = await stat(path.join(source, file));
			const second = Math.floor(info.mtimeMs / 1000);
			if (!info.isFile() || file.startsWith('backup/') || seen[file] === second) {
				continue;
			}
			const text = await readFile(path.join(source, file), 'utf8');
			if (text.includes('broken')) {
				failed++;
				continue;
			}
			seen[file] = second;
			await write(file + '.js', text);
			if (file.endsWith('.xadl')) {
				await write(file + '.quickview.js', text);
			}
		}
		if (!only) {
			await write('quickview.html', '');
			await write('nexacrolib/framework/Framework.js', '');
		}
		await writeFile(store, JSON.stringify(seen));
		await writeFile(value('-L'), `Success 1, Fail ${failed}`, 'utf16le');
		return { exitCode: 0, stdout: '', stderr: '' };
	}

	/** Builds and returns the published Form_A with what the tool was asked to do. */
	async function preview(draft?: string, options: BuildOptions = { detectChanges: true }, changes?: string[]) {
		const sdkPath = path.join(root, 'sdk');
		const output = await build.build(await loadNexacroProject(path.join(dir, 'App.xprj')), path.join(sdkPath, 'tool.exe'),
			{ sdkPath, version: '24', nexacrolibPath: path.join(sdkPath, 'lib'), generatePath: path.join(sdkPath, 'generate') },
			changes, new Map(draft === undefined ? [] : [[formA, draft]]), options);
		return { output, form: await readFile(path.join(output, 'Base/Form_A.xfdl.js'), 'utf8'), ran: runs.splice(0) };
	}

	setup(async () => {
		root = await mkdtemp(path.join(tmpdir(), 'fnx-deploy-test-'));
		dir = path.join(root, 'project');
		formA = path.join(dir, 'Base', 'Form_A.xfdl');
		runs = [];
		const files = {
			'sdk/tool.exe': '', 'sdk/lib/lib.js': 'lib', 'sdk/generate/rule.txt': '',
			'project/App.xprj': '<Project><EnvironmentDefinition url="environment.xml"/><AppInfo url="App.xadl"/></Project>',
			'project/App.xadl': '<ADL><Application id="App"/></ADL>', 'project/environment.xml': '<Environment/>',
			'project/typedefinition.xml': '<Services><Service prefixid="Base" type="form" url="./Base/"/></Services>',
			'project/Base/Form_A.xfdl': 'A1', 'project/Base/Form_B.xfdl': 'B1', 'project/Base/lib.xjs': 'L1',
			'project/backup/Old.xfdl': 'old', 'project/image.png': '1',
			'project/_resource_/_theme_/blue/theme.xcss': 'T1', 'project/_resource_/_xcss_/app.xcss': 'S1',
		};
		for (const [file, text] of Object.entries(files)) {
			await mkdir(path.dirname(path.join(root, file)), { recursive: true });
			await writeFile(path.join(root, file), text);
		}
		build = new ProjectBuild(path.join(root, 'store'), tool);
	});
	teardown(async () => {
		await build.dispose();
		await rm(root, { recursive: true, force: true });
	});

	test('runs nothing without changes and builds only what changed on disk', async () => {
		const first = await preview();
		assert.deepEqual(first.ran, ['full']);
		assert.deepEqual(await preview(), { ...first, ran: [] });

		// No save event: the change comes from outside, even with the old size and modification time.
		const before = await stat(formA);
		await writeFile(formA, 'A2');
		await utimes(formA, before.atime, before.mtime);
		const second = await preview();
		assert.deepEqual([second.form, second.ran], ['A2', ['Base/Form_A.xfdl']]);
		assert.notEqual(second.output, first.output);
		assert.equal(await readFile(path.join(first.output, 'Base/Form_A.xfdl.js'), 'utf8'), 'A1', '공개한 결과는 바꾸지 않는다');

		await writeFile(path.join(dir, 'Base', 'lib.xjs'), 'L2');
		const third = await preview();
		assert.deepEqual(third.ran, ['Base/lib.xjs']);
		assert.equal(await readFile(path.join(third.output, 'Base/lib.xjs.js'), 'utf8'), 'L2');
		await writeFile(path.join(dir, '_resource_', '_xcss_', 'app.xcss'), 'S2');
		assert.deepEqual((await preview()).ran, ['_resource_/_xcss_/app.xcss']);
	});

	test('never shows an older draft, also when edits follow within a second', async () => {
		await preview();
		for (const text of ['D1', 'D2', 'D3']) {
			assert.equal((await preview(text)).form, text);
			assert.deepEqual((await preview(text)).ran, []);
		}
		const reverted = await preview();
		assert.deepEqual([reverted.form, reverted.ran], ['A1', ['Base/Form_A.xfdl']]);
		assert.equal(await readFile(formA, 'utf8'), 'A1', '원본은 그대로다');
	});

	test('starts over after a failure instead of reusing the last good result', async () => {
		const good = await preview();
		await writeFile(formA, 'broken');
		await assert.rejects(preview(), DeployError);
		await assert.rejects(preview(), DeployError);
		assert.deepEqual(runs.splice(0), ['Base/Form_A.xfdl', 'full']);
		assert.equal(await readFile(path.join(good.output, 'Base/Form_A.xfdl.js'), 'utf8'), 'A1');
		await writeFile(formA, 'A1');
		assert.deepEqual((await preview()).ran, ['full']);
	});

	test('builds everything when files move or anything but a source changes', async function () {
		// 프로젝트를 여러 번 복사하고 다시 빌드해, 커밋 훅의 다른 검사와 함께 돌면 기본 2초를 넘긴다
		this.timeout(10_000);
		await preview();
		const changes: Array<() => Promise<unknown>> = [
			() => writeFile(path.join(dir, 'image.png'), '2'),
			() => writeFile(path.join(dir, '_resource_', '_theme_', 'blue', 'theme.xcss'), 'T2'),
			() => writeFile(path.join(dir, 'environment.xml'), '<Environment themeid="x"/>'),
			() => writeFile(path.join(dir, 'Base', 'Form_C.xfdl'), 'C'),
			() => rename(path.join(dir, 'Base', 'Form_C.xfdl'), path.join(dir, 'Base', 'Form_D.xfdl')),
			() => rm(path.join(dir, 'Base', 'Form_D.xfdl')),
			() => writeFile(path.join(dir, 'backup', 'Old.xfdl'), 'new'),
			() => writeFile(path.join(root, 'sdk', 'lib', 'lib.js'), 'patched'),
		];
		for (const change of changes) {
			await change();
			assert.deepEqual((await preview()).ran, ['full'], String(change));
			assert.deepEqual((await preview()).ran, []);
		}
	});

	test('leaves links out and refuses resources outside the project', async () => {
		await mkdir(path.join(root, 'outside'));
		await writeFile(path.join(root, 'outside', 'secret.xfdl'), 'secret');
		await symlink(path.join(root, 'outside'), path.join(dir, 'Base', 'linked'), 'junction');
		const { output } = await preview();
		await assert.rejects(stat(path.join(output, 'Base', 'linked')));
		await writeFile(path.join(dir, 'typedefinition.xml'), '<Services><Service prefixid="Out" type="form" url="../outside/"/></Services>');
		await assert.rejects(preview(), DeployError);
	});

	test('Generate still builds when nothing changed and trusts the files it names', async () => {
		await preview(undefined, {});
		assert.deepEqual((await preview(undefined, {})).ran, ['full']);
		await writeFile(formA, 'A2');
		await writeFile(path.join(dir, 'Base', 'Form_B.xfdl'), 'B2');
		const { output, form, ran } = await preview(undefined, {}, [formA]);
		assert.deepEqual([form, ran], ['A2', ['Base/Form_A.xfdl']]);
		assert.equal(await readFile(path.join(output, 'Base/Form_B.xfdl.js'), 'utf8'), 'B1');
	});
});
