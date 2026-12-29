import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DEFAULT_LINK_TABS, readLinkTabs, tabNameProblem } from '../core/links';
import { searchFiles, screenDomain, suggestLinks } from '../core/linkSuggest';
import { planMerge } from '../core/mergeText';
import { FileIndex, isInsideRoots, listBackendFiles } from '../project/backendFiles';

const tab = (id: string) => DEFAULT_LINK_TABS.find(item => item.id === id)!;
const FILES = [
	'/app/UserController.java', '/app/UserService.java', '/app/impl/UserServiceImpl.java', '/app/UserMapper.java',
	'/sql/User_mapper.xml', '/app/UsersController.java', '/app/User02Controller.java', '/app/OrderController.java',
];

suite('Linked files', () => {
	test('suggests files named after the screen, best role first', () => {
		assert.deepEqual(['Form_User01', 'frmUser', 'User_01', 'formatList'].map(screenDomain), ['User', 'User', 'User', 'formatList']);
		const names = (id: string) => suggestLinks('Form_User01', tab(id), FILES).map(s => s.name);
		assert.deepEqual(names('serviceImpl').slice(0, 2), ['UserServiceImpl.java', 'UserService.java']);
		assert.equal(names('mybatis')[0], 'User_mapper.xml');
		assert.deepEqual(names('controller').filter(name => /Users|User02|Order/.test(name)), []);
	});

	test('suggests by the name of a tab the user added', () => {
		assert.equal(suggestLinks('Form_User01', { id: 'a1', label: 'Dao' }, FILES)[0].name, 'UserMapper.java');
		assert.ok(suggestLinks('Form_User01', { id: 'a2', label: '기타' }, FILES).every(item => !item.fit));
	});

	test('reads stored tabs and rejects names that are taken', () => {
		const stored = [{ id: 'a1', label: 'Dao' }];
		assert.deepEqual(readLinkTabs(stored), stored);
		assert.deepEqual(readLinkTabs([{ id: 1 }]), DEFAULT_LINK_TABS);
		assert.deepEqual(['dao', ' script ', ' ', 'x'.repeat(31), 'Vo'].map(name => Boolean(tabNameProblem(name, stored))), [true, true, true, true, false]);
	});

	test('searches every word in the path and ranks file names first', () => {
		assert.deepEqual(searchFiles('user impl', FILES).map(s => s.name), ['UserServiceImpl.java']);
		assert.equal(searchFiles('user', ['/user/A.java', '/x/UserA.java'])[0].name, 'UserA.java');
		assert.deepEqual(searchFiles('  ', FILES), []);
	});

	test('merges separate edits and reports overlapping ones', () => {
		const apply = (local: string, { edit }: ReturnType<typeof planMerge>) => edit ? local.slice(0, edit.start) + edit.text + local.slice(edit.end) : local;
		const base = 'one\ntwo\nthree\n';
		for (const [local, remote, merged] of [
			['one\ntwo!\nthree\n', 'ONE\ntwo\nthree\n', 'ONE\ntwo!\nthree\n'],
			['one!!\ntwo\nthree\n', 'one\ntwo\nTHREE\n', 'one!!\ntwo\nTHREE\n'],
			[base, 'x', 'x'],
			['same', 'same', 'same'],
			['One\ntwo\nthree\n', 'oNE\ntwo\nthree\n', 'ONE\ntwo\nthree\n'],
			['oNE\ntwo\nthree\n', 'One\ntwo\nthree\n', 'ONE\ntwo\nthree\n'],
		]) {
			const plan = planMerge(base, local, remote);
			assert.equal(plan.conflict, false);
			assert.equal(apply(local, plan), merged);
		}
		const conflict = planMerge(base, 'one\nmine\nthree\n', 'one\ntheirs\nthree\n');
		assert.equal(conflict.conflict, true);
		assert.equal(apply('one\nmine\nthree\n', conflict), 'one\ntheirs\nthree\n');
		assert.equal(planMerge('ab', 'aXb', 'aYb').conflict, true, 'insertions at the same point');
	});

	test('re-reads only new and changed files in a large index', async () => {
		const root = path.resolve('index-root');
		let files = Array.from({ length: 20_000 }, (_, i) => path.join(root, `d${i % 100}`, `${i}.xml`));
		const reads: string[] = [];
		const values = new Map<string, string>();
		const index = new FileIndex(file => {
			reads.push(file);
			return values.get(file) === 'locked' ? Promise.reject(new Error('locked')) : Promise.resolve(values.get(file) ?? '');
		});
		const find = (name: string) => index.find(files, value => value === name);
		values.set(files[7], 'sample.A');
		assert.deepEqual(await find('sample.A'), [files[7]]);
		assert.equal(reads.splice(0).length, 20_000);
		await find('sample.A');
		assert.deepEqual(reads, []);

		values.set(files[8], 'sample.A');
		index.invalidate(files[8]);
		assert.deepEqual(await find('sample.A'), [files[7], files[8]]);
		assert.deepEqual(reads.splice(0), [files[8]]);

		const added = path.join(root, 'd0', 'new.xml');
		values.set(added, 'sample.A');
		files = [...files.filter((_, i) => i !== 7), added];
		assert.deepEqual(await find('sample.A'), [files[7], added]);
		assert.deepEqual(reads.splice(0), [added]);

		index.invalidate(path.join(root, 'd3'));
		await find('sample.A');
		assert.equal(reads.splice(0).length, 200, 'a changed folder re-reads its files');

		values.set(added, 'locked');
		index.invalidate(added);
		assert.deepEqual(await find('sample.A'), [files[7]]);
		values.set(added, 'sample.A');
		assert.deepEqual(await find('sample.A'), [files[7], added], 'a file that could not be read is tried again');
	});

	test('lists sources only and stays inside the roots', async () => {
		const dir = await mkdtemp(path.join(tmpdir(), 'fnx-files-'));
		try {
			const root = path.join(dir, 'root');
			const files = [
				'src/main/java/sample/build/BuildController.java', 'src/main/resources/mapper/A.xml', 'web/a.js', 'readme.md',
				'target/classes/mapper/A.xml', 'build/B.java', 'node_modules/x/index.js', '.git/c.xml',
				'web/generated/environment.xml.js', 'web/generated/sub/d.js', 'web/nexacrolib/e.js',
			];
			for (const file of [...files.map(name => path.join(root, name)), path.join(dir, 'outside', 'Secret.java')]) {
				await mkdir(path.dirname(file), { recursive: true });
				await writeFile(file, '');
			}
			await symlink(path.join(dir, 'outside'), path.join(root, 'linked'), 'junction');
			const found = (await listBackendFiles([root, path.join(root, 'web'), path.join(dir, 'missing')]))
				.map(file => path.relative(root, file).replaceAll(path.sep, '/')).sort();
			assert.deepEqual(found, files.slice(0, 3).sort());
			assert.equal(await isInsideRoots(path.join(root, 'web/a.js'), [root]), true);
			assert.equal(await isInsideRoots(path.join(root, 'linked/Secret.java'), [root]), false);
			assert.equal(await isInsideRoots(path.join(root, '../outside/Secret.java'), [root]), false);
			assert.equal(await isInsideRoots(path.join(root, 'none.java'), [root]), false);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
