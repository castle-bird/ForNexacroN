import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import type { LinkKind, LinkToExtension, LinkToWebview } from '../../core/links';
import { findHandlers } from '../../vscode/actionMapping';
import { backendFiles, clearBackendFiles, registerBackendFiles } from '../../vscode/backendFiles';
import { followRenames, forgetTab, LinkedFiles } from '../../vscode/links';
import { linkTabs, registerLinkTabs } from '../../vscode/linkTabs';
import { mapperDefinition } from '../../vscode/mapperLink';

const MAPPER = `package sample.user;
public interface UserMapper {
	User selectUser(String id);
}
`;
const MAPPER_XML = `<mapper namespace="sample.user.UserMapper">
	<select id="selectUser">select 1</select>
</mapper>
`;
const controller = (name: string, dataset: string) => `@RequestMapping("/user")
public class ${name} {
	@PostMapping("/list.do")
	public Object list(@ParamDataSet(name = "${dataset}") Object in) { return null; }
}
`;

function memento(): vscode.Memento {
	const values = new Map<string, unknown>();
	return {
		keys: () => [...values.keys()],
		get: (key: string, fallback?: unknown) => values.get(key) ?? fallback,
		update: (key: string, value: unknown) => {
			if (value === undefined) { values.delete(key); } else { values.set(key, value); }
			return Promise.resolve();
		},
	} as vscode.Memento;
}

async function until<T>(read: () => T | undefined | false, what: string): Promise<T> {
	for (let i = 0; i < 200; i++) {
		const value = read();
		if (value) {
			return value;
		}
		await new Promise(resolve => setTimeout(resolve, 50));
	}
	throw new Error(`기다리다 시간이 지났습니다: ${what}`);
}

suite('Linked files and backend navigation', function () {
	this.timeout(20_000);
	const [front, server] = (vscode.workspace.workspaceFolders ?? []).map(folder => folder.uri.fsPath);
	const mapper = path.join(server, 'src/main/java/sample/user/UserMapper.java');
	const mapperXml = path.join(server, 'src/main/resources/sql/User.xml');
	const form = path.join(front, 'Form_User.xfdl');
	let outside: string;
	let screen: vscode.TextDocument;

	const put = async (file: string, text: string) => {
		await mkdir(path.dirname(file), { recursive: true });
		// 방금 저장한 파일은 백신·색인이 잠깐 잠글 수 있다
		for (let left = 20; ; left--) {
			try {
				await writeFile(file, text);
				break;
			} catch (error) {
				if (!left || (error as NodeJS.ErrnoException).code !== 'EBUSY') {
					throw error;
				}
				await new Promise(resolve => setTimeout(resolve, 50));
			}
		}
		clearBackendFiles();
	};

	/** 웹뷰 대신 메시지를 주고받는 연결 파일 */
	const session = (state = memento()) => {
		const messages: LinkToWebview[] = [];
		const files = new LinkedFiles(screen, state, msg => messages.push(msg), () => undefined);
		const last = <T extends LinkToWebview['type']>(type: T, kind: LinkKind) => messages
			.filter((msg): msg is Extract<LinkToWebview, { type: T }> => msg.type === type && 'kind' in msg && msg.kind === kind).at(-1);
		return { state, messages, files, last, send: (msg: LinkToExtension) => assert.equal(files.handle(msg), true) };
	};
	const notices = (messages: LinkToWebview[]) => messages.flatMap(msg => msg.type === 'linkNotice' ? msg.message : []);

	suiteSetup(async () => {
		outside = await mkdtemp(path.join(tmpdir(), 'fnx-backend-'));
		await put(form, '<FDL version="2.1"><Form id="Form_User"/></FDL>');
		await put(mapper, MAPPER.replaceAll('\n', '\r\n'));
		await put(mapperXml, MAPPER_XML);
		await vscode.extensions.getExtension('castle-bird.for-nexacro-n')!.activate();
		await vscode.workspace.getConfiguration('for-nexacro-n').update('backendRoots', [outside], vscode.ConfigurationTarget.Workspace);
		screen = await vscode.workspace.openTextDocument(form);
	});

	teardown(() => vscode.commands.executeCommand('workbench.action.closeAllEditors'));

	suiteTeardown(async () => {
		await vscode.workspace.getConfiguration('for-nexacro-n').update('backendRoots', undefined, vscode.ConfigurationTarget.Workspace);
		await rm(outside, { recursive: true, force: true });
	});

	test('links, edits, saves and follows external changes in another workspace folder', async () => {
		const { files, state, messages, last, send } = session();
		try {
			await files.reload();
			assert.equal(last('linked', 'mapper')?.path, undefined);
			send({ type: 'findLinkFiles', kind: 'mapper', query: 'usermapper' });
			const found = await until(() => last('linkFiles', 'mapper'), 'search');
			assert.equal(found.files[0].file, mapper);
			assert.equal(found.suggestions[0].file, mapper);

			send({ type: 'link', kind: 'mapper', path: mapper });
			const linked = await until(() => last('linked', 'mapper')?.text ? last('linked', 'mapper') : undefined, 'linked');
			assert.equal(state.get<Record<string, string>>(`for-nexacro-n.links:${screen.uri.fsPath}`)?.mapper.toLowerCase(), mapper.toLowerCase());

			// 웹뷰는 LF로 보내고 문서의 CRLF는 그대로다
			const next = `${MAPPER}// 끝\n`;
			const token = linked.token!;
			send({ type: 'setLinkText', kind: 'mapper', token, requestId: 1, version: linked.version!, base: MAPPER, text: next });
			const ack = await until(() => last('linkAck', 'mapper'), 'ack');
			assert.equal(ack.ok, true);
			await until(() => last('linked', 'mapper')?.dirty, 'dirty');
			assert.equal((await readFile(mapper, 'utf8')).includes('끝'), false);

			send({ type: 'setLinkText', kind: 'mapper', token, requestId: 2, version: linked.version!, base: MAPPER, text: 'old' });
			const rejected = await until(() => last('linkAck', 'mapper')?.requestId === 2 && last('linkAck', 'mapper'), 'conflict');
			assert.equal(rejected.ok, false);
			assert.equal(rejected.text, next.replaceAll('\n', '\r\n'));

			send({ type: 'saveLink', kind: 'mapper', token });
			await until(() => last('linked', 'mapper')?.dirty === false, 'saved');
			assert.equal(await readFile(mapper, 'utf8'), next.replaceAll('\n', '\r\n'));

			await put(mapper, MAPPER);
			const changed = await until(() => last('linked', 'mapper')?.text === MAPPER && last('linked', 'mapper'), 'external change');
			assert.ok(changed.version! > ack.version);
			assert.deepEqual(notices(messages), []);
		} finally {
			await files.dispose();
		}
	});

	test('keeps unsaved edits in a VS Code editor when the link goes away', async () => {
		const { files, last, send } = session();
		try {
			await files.reload();
			send({ type: 'link', kind: 'mapper', path: mapper });
			const linked = await until(() => last('linked', 'mapper')?.text ? last('linked', 'mapper') : undefined, 'linked');
			const token = linked.token!;
			send({ type: 'setLinkText', kind: 'mapper', token, requestId: 1, version: linked.version!, base: MAPPER, text: `${MAPPER}// 저장 전\n` });
			send({ type: 'unlink', kind: 'mapper', token });
			await until(() => last('linked', 'mapper')?.path === undefined && last('linkAck', 'mapper'), 'unlinked');
			const editor = await until(() => vscode.window.visibleTextEditors.find(item => item.document.uri.fsPath.toLowerCase() === mapper.toLowerCase()), 'editor');
			assert.equal(editor.document.isDirty, true);
			assert.ok(editor.document.getText().includes('저장 전'));
			await editor.document.save();
		} finally {
			await files.dispose();
			await put(mapper, MAPPER);
		}
	});

	/** VS Code의 편집 적용을 바꿔치기해 그사이 일어나는 일을 재현한다 */
	const patchApplyEdit = async (patched: (original: typeof vscode.workspace.applyEdit, edit: vscode.WorkspaceEdit) => Promise<boolean>, run: () => Promise<void>) => {
		const original = vscode.workspace.applyEdit;
		vscode.workspace.applyEdit = edit => patched(original, edit);
		try {
			await run();
		} finally {
			vscode.workspace.applyEdit = original;
		}
	};
	const openLinked = async (kind: LinkKind, file: string, state?: vscode.Memento) => {
		const current = session(state);
		current.send({ type: 'link', kind, path: file });
		const linked = await until(() => current.last('linked', kind)?.text !== undefined && current.last('linked', kind), 'linked');
		const target = { kind, token: linked.token! };
		const text = linked.text!.replaceAll('\r\n', '\n');
		let requestId = 0;
		const type = (next: string, base = text, version = linked.version!) => current.send({ type: 'setLinkText', ...target, requestId: ++requestId, version, base, text: next });
		const ack = (id: number) => until(() => current.last('linkAck', kind)?.requestId === id && current.last('linkAck', kind), `ack ${id}`);
		return { ...current, linked, target, type, ack };
	};
	const docOf = (file: string) => vscode.workspace.textDocuments.find(doc => doc.uri.fsPath.toLowerCase() === file.toLowerCase());

	test('does not write a queued edit into the file linked next', async () => {
		const [a, b] = ['LinkA.java', 'LinkB.java'].map(name => path.join(server, name));
		await put(a, 'class A {}\n');
		await put(b, 'class B {}\n');
		const { files, last, send, target, type, ack, linked } = await openLinked('service', a);
		try {
			send({ type: 'link', kind: 'service', path: b });
			const next = await until(() => last('linked', 'service')?.token !== linked.token && last('linked', 'service'), 'relinked');
			assert.equal(next.version, linked.version, 'the versions alone cannot tell the files apart');
			type('class A { int x; }\n');
			assert.deepEqual(await ack(1), { type: 'linkAck', ...target, requestId: 1, ok: false, version: linked.version });
			send({ type: 'unlink', ...target });
			send({ type: 'saveLink', ...target });
			await files.reload();
			assert.equal(last('linked', 'service')?.token, next.token);
			assert.equal(docOf(b)!.getText(), 'class B {}\n');
		} finally {
			await files.dispose();
		}
	});

	test('returns the real text when the document changes before the ACK', async () => {
		const file = path.join(server, 'Race.java');
		await put(file, 'a\nb\n');
		const { files, type, ack } = await openLinked('service', file);
		try {
			await patchApplyEdit(async (original, edit) => {
				const done = await original(edit);
				const outside = new vscode.WorkspaceEdit();
				outside.insert(vscode.Uri.file(file), new vscode.Position(0, 0), 'outside\n');
				await original(outside);
				return done;
			}, async () => {
				type('a\nb!\n');
				const result = await ack(1);
				assert.deepEqual([result.ok, result.text, result.version], [true, 'outside\na\nb!\n', docOf(file)!.version]);
			});
		} finally {
			await files.dispose();
			await docOf(file)?.save();
		}
	});

	test('always acknowledges an edit that VS Code refuses', async () => {
		const file = path.join(server, 'Refused.java');
		await put(file, 'a\n');
		const { files, messages, type, ack } = await openLinked('service', file);
		try {
			await patchApplyEdit(() => Promise.reject(new Error('refused')), async () => {
				type('b\n');
				assert.equal((await ack(1)).ok, false);
			});
			type('c\n');
			assert.equal((await ack(2)).ok, true);
			assert.deepEqual(messages.flatMap(msg => msg.type === 'linkAck' ? msg.requestId : []), [1, 2]);
		} finally {
			await files.dispose();
			await docOf(file)?.save();
		}
	});

	test('does not reopen a file that left the allowed roots, but keeps an unsaved one', async () => {
		const stray = await mkdtemp(path.join(tmpdir(), 'fnx-left-'));
		const state = memento();
		const secret = path.join(stray, 'Secret.java');
		await writeFile(secret, 'secret\n');
		await state.update(`for-nexacro-n.links:${screen.uri.fsPath}`, { service: secret });
		const { files, last, send } = session(state);
		const config = () => vscode.workspace.getConfiguration('for-nexacro-n');
		try {
			await files.reload();
			const linked = last('linked', 'service')!;
			assert.equal(linked.text, undefined);
			const target = { kind: 'service' as const, token: linked.token! };
			send({ type: 'openLink', ...target });
			send({ type: 'saveLink', ...target });
			send({ type: 'setLinkText', ...target, requestId: 1, version: 1, base: '', text: 'x' });
			const ack = await until(() => last('linkAck', 'service'), 'ack');
			assert.deepEqual([ack.ok, ack.text], [false, undefined]);
			assert.equal(docOf(secret), undefined);
			send({ type: 'linkDraft', ...target, requestId: 1 });

			const kept = path.join(outside, 'Kept.java');
			await put(kept, 'a\n');
			const dirty = await openLinked('mapper', kept);
			dirty.type('b\n');
			const { version } = await dirty.ack(1);
			await config().update('backendRoots', undefined, vscode.ConfigurationTarget.Workspace);
			dirty.type('c\n', 'b\n', version);
			assert.equal((await dirty.ack(2)).ok, true);
			await dirty.files.dispose();
			assert.equal(docOf(kept)?.getText(), 'c\n');
			await docOf(kept)!.save();
		} finally {
			await config().update('backendRoots', [outside], vscode.ConfigurationTarget.Workspace);
			await files.dispose();
			await rm(stray, { recursive: true, force: true });
		}
	});

	test('keeps input typed while a request is in flight when the panel closes', async () => {
		const [file, clash] = ['Closing.java', 'Clash.java'].map(name => path.join(server, name));
		await put(file, 'a\nb\nc\n');
		await put(clash, 'a\n');
		const first = await openLinked('service', file);
		first.type('a\nb1\nc\n');
		first.send({ type: 'linkDraft', ...first.target, requestId: 1, text: 'a\nb12\nc\n' });
		await first.files.dispose();
		assert.equal(docOf(file)!.getText(), 'a\nb12\nc\n');
		assert.ok(vscode.window.visibleTextEditors.some(editor => editor.document === docOf(file) && editor.document.isDirty));
		await docOf(file)!.save();

		// 밖의 변경과 겹치면 두 내용을 모두 남긴다
		const second = await openLinked('service', clash);
		await patchApplyEdit(async original => {
			const outsideEdit = new vscode.WorkspaceEdit();
			outsideEdit.replace(vscode.Uri.file(clash), new vscode.Range(0, 0, 0, 1), 'outside');
			await original(outsideEdit);
			return false;
		}, async () => {
			second.type('mine\n');
			second.send({ type: 'linkDraft', ...second.target, requestId: 1, text: 'mine!\n' });
			await second.files.dispose();
		});
		const untitled = vscode.workspace.textDocuments.find(doc => doc.isUntitled && doc.getText() === 'mine!\n');
		assert.ok(untitled, 'the last input stays in a new document');
		assert.equal(docOf(clash)!.getText(), 'outside\n');
		await vscode.window.showTextDocument(untitled);
		await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
		await docOf(clash)!.save();
	});

	test('finishes a queued save before closing', async () => {
		const file = path.join(server, 'Saved.java');
		await put(file, 'a\n');
		const { files, send, target, type } = await openLinked('service', file);
		type('b\n');
		send({ type: 'saveLink', ...target });
		await files.dispose();
		assert.equal(await readFile(file, 'utf8'), 'b\n');
		assert.equal(vscode.window.visibleTextEditors.some(editor => editor.document === docOf(file)), false);
	});

	test('keeps the same link and unsaved input when the file is renamed', async () => {
		const [from, to] = ['Before.java', 'After.java'].map(name => path.join(server, name));
		await put(from, 'a\n');
		const { files, state, last, send, linked, target, type, ack } = await openLinked('service', from);
		try {
			type('b\n');
			await ack(1);
			const rename = new vscode.WorkspaceEdit();
			rename.renameFile(vscode.Uri.file(from), vscode.Uri.file(to));
			assert.equal(await vscode.workspace.applyEdit(rename), true);
			await followRenames(state, [{ oldUri: vscode.Uri.file(from), newUri: vscode.Uri.file(to) }]);
			const moved = await until(() => last('linked', 'service')?.path?.endsWith('After.java') && last('linked', 'service')?.text === 'b\n' && last('linked', 'service'), 'renamed');
			assert.equal(moved.token, linked.token, 'the webview keeps its editor');
			send({ type: 'setLinkText', ...target, requestId: 2, version: moved.version!, base: 'b\n', text: 'c\n' });
			assert.equal((await ack(2)).ok, true);
			assert.equal(docOf(to)!.getText(), 'c\n');
		} finally {
			await files.dispose();
			await docOf(to)?.save();
		}
	});

	test('adds, renames and deletes tabs without losing the link or unsaved input', async () => {
		registerLinkTabs({ globalState: memento() as vscode.ExtensionContext['globalState'] });
		const { showInputBox, showWarningMessage } = vscode.window;
		const answer = (name: string) => { vscode.window.showInputBox = () => Promise.resolve(name); };
		const file = path.join(server, 'UserVo.java');
		await put(file, 'class UserVo {}\n');
		const { files, state, messages, last, send } = session();
		const other = session(state);
		const tabs = (from = messages) => from.filter(msg => msg.type === 'linkTabs').at(-1);
		try {
			answer('Vo');
			send({ type: 'addTab' });
			const added = await until(() => tabs()?.tabs.find(tab => tab.label === 'Vo'), 'added');
			assert.equal(tabs()?.select, added.id);
			await until(() => tabs(other.messages)?.tabs.length === 6, 'the other screen');
			assert.equal(tabs(other.messages)?.select, undefined, 'only the screen that added the tab shows it');

			const kind = added.id;
			send({ type: 'link', kind, path: file });
			const linked = await until(() => last('linked', kind)?.text ? last('linked', kind) : undefined, 'linked');
			answer('Dto');
			send({ type: 'renameTab', kind });
			await until(() => tabs()?.tabs.some(tab => tab.id === kind && tab.label === 'Dto'), 'renamed');
			send({ type: 'setLinkText', kind, token: linked.token!, requestId: 1, version: linked.version!, base: 'class UserVo {}\n', text: 'class UserVo { int x; }\n' });
			assert.equal((await until(() => last('linkAck', kind), 'ack')).ok, true, 'the link survives the rename');

			vscode.window.showWarningMessage = ((...args: unknown[]) => Promise.resolve(args.at(-1))) as typeof showWarningMessage;
			send({ type: 'removeTab', kind });
			const editor = await until(() => vscode.window.visibleTextEditors.find(item => item.document.uri.fsPath.toLowerCase() === file.toLowerCase()), 'editor');
			assert.ok(editor.document.isDirty && editor.document.getText().includes('int x'));
			await forgetTab(state, kind);
			assert.deepEqual(state.get(`for-nexacro-n.links:${screen.uri.fsPath}`), {});
			assert.equal(linkTabs().length, 5);
			await editor.document.save();
		} finally {
			Object.assign(vscode.window, { showInputBox, showWarningMessage });
			registerLinkTabs({ globalState: memento() as vscode.ExtensionContext['globalState'] });
			await files.dispose();
			await other.files.dispose();
		}
	});

	test('rejects files outside the allowed roots, duplicates and unsupported types', async () => {
		const stray = await mkdtemp(path.join(tmpdir(), 'fnx-stray-'));
		const { files, messages, last, send } = session();
		try {
			await writeFile(path.join(stray, 'A.java'), 'class A {}');
			await files.reload();
			send({ type: 'link', kind: 'mapper', path: mapper });
			await until(() => last('linked', 'mapper')?.text, 'linked');
			for (const file of [path.join(stray, 'A.java'), form, mapper, path.join(server, 'none.java')]) {
				const count = notices(messages).length;
				send({ type: 'link', kind: 'service', path: file });
				await until(() => notices(messages).length > count, file);
			}
			assert.equal(last('linked', 'service')?.path, undefined);
		} finally {
			await files.dispose();
			await rm(stray, { recursive: true, force: true });
		}
	});

	test('follows renamed screens and linked files', async () => {
		const state = memento();
		await state.update(`for-nexacro-n.links:${form}`, { mapper });
		const uri = (file: string) => vscode.Uri.file(file);
		await followRenames(state, [
			{ oldUri: uri(path.join(server, 'src')), newUri: uri(path.join(server, 'code')) },
			{ oldUri: uri(form), newUri: uri(path.join(front, 'Form_Member.xfdl')) },
		]);
		const [key] = state.keys();
		assert.equal(state.keys().length, 1);
		assert.match(key, /Form_Member\.xfdl$/);
		assert.match(state.get<Record<string, string>>(key)!.mapper, /server[\\/]code[\\/]main[\\/]java/);
	});

	test('finds Spring handlers across workspace folders and backendRoots, best Dataset match first', async () => {
		await put(path.join(server, 'src/UserController.java'), controller('UserController', 'dsOther'));
		await put(path.join(outside, 'web/MemberController.java'), controller('MemberController', 'dsSearch'));
		await put(path.join(outside, 'target/CopyController.java'), controller('CopyController', 'dsSearch'));
		const request = { type: 'openTransaction' as const, url: 'svc::user/list.do?x=1', inDatasets: 'dsSearch=dsClient:U' };
		const found = await findHandlers(request, 'http://localhost:8080/app/');
		assert.deepEqual(found.map(handler => handler.className), ['MemberController', 'UserController']);
		assert.deepEqual(await findHandlers({ ...request, url: 'svc::user/none.do' }), []);
	});

	test('opens the handler in its linked tab, otherwise in a VS Code editor, and reports no match', async () => {
		const single = path.join(server, 'src/OrderController.java');
		await put(single, controller('OrderController', 'dsOrder').replace('"/user"', '"/order"'));
		const { files, messages, last, send } = session();
		try {
			await files.reload();
			send({ type: 'openTransaction', url: 'svc::order/list.do' });
			const editor = await until(() => vscode.window.activeTextEditor?.document.uri.fsPath.endsWith('OrderController.java') && vscode.window.activeTextEditor, 'editor');
			assert.equal(editor.document.getText(editor.selection), 'list');

			send({ type: 'link', kind: 'controller', path: single });
			await until(() => last('linked', 'controller')?.text, 'linked');
			send({ type: 'openTransaction', url: 'svc::order/list.do' });
			const reveal = await until(() => last('revealLink', 'controller'), 'reveal');
			assert.deepEqual(reveal.range, { line: 3, ch: 15, endLine: 3, endCh: 19 });

			send({ type: 'openTransaction', url: 'svc::order/none.do' });
			assert.match(await until(() => notices(messages)[0], 'notice'), /찾지 못했습니다/);
		} finally {
			await files.dispose();
		}
	});

	test('jumps between Mapper and XML in linked tabs and VS Code editors', async () => {
		const { files, last, send } = session();
		try {
			await files.reload();
			send({ type: 'link', kind: 'mapper', path: mapper });
			send({ type: 'link', kind: 'mybatis', path: mapperXml });
			await until(() => last('mapperLinks', 'mapper')?.items.length === 2 && last('mapperLinks', 'mybatis')?.items.length === 2, 'gutter icons');
			const { version, token } = last('linked', 'mapper')!;
			send({ type: 'linkDefinition', kind: 'mapper', token: token!, version: version!, line: 2, ch: 8 });
			assert.deepEqual((await until(() => last('revealLink', 'mybatis'), 'reveal')).range, { line: 1, ch: 13, endLine: 1, endCh: 23 });
		} finally {
			await files.dispose();
		}
		const uri = vscode.Uri.file(mapperXml);
		await vscode.window.showTextDocument(uri);
		const definitions = await vscode.commands.executeCommand<vscode.LocationLink[]>('vscode.executeDefinitionProvider', uri, new vscode.Position(1, 15));
		assert.deepEqual(definitions.map(link => [path.basename(link.targetUri.fsPath), link.targetRange.start.line]), [['UserMapper.java', 2]]);
		const lenses = await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', uri);
		assert.equal(lenses.filter(lens => lens.command?.title.includes('UserMapper.java')).length, 2);
	});

	test('notices new files in every searched folder', async () => {
		const context = { subscriptions: [] as vscode.Disposable[] };
		registerBackendFiles(context as unknown as vscode.ExtensionContext);
		try {
			await backendFiles();
			// 감시가 시작되기 전에 만든 파일은 알림이 오지 않으므로 나타날 때까지 새 이름으로 만든다
			for (const root of [server, outside]) {
				let files: string[] = [];
				const made: string[] = [];
				for (let i = 0; i < 40 && !made.some(file => files.includes(file)); i++) {
					made.push(path.join(root, `New${i}Service.java`));
					await writeFile(made[i], '');
					await new Promise(resolve => setTimeout(resolve, 250));
					files = await backendFiles();
				}
				assert.ok(made.some(file => files.includes(file)), root);
			}
			// 매퍼 XML은 바뀐 파일만 다시 읽는다
			const doc = await vscode.workspace.openTextDocument(mapper);
			const targets = async () => (await mapperDefinition(doc, new vscode.Position(2, 8)))?.targets.length ?? 0;
			assert.equal(await targets(), 1);
			for (const [namespace, count] of [['sample.user.Moved', 0], ['sample.user.UserMapper', 1]] as const) {
				await put(mapperXml, MAPPER_XML.replace('sample.user.UserMapper', namespace));
				for (let i = 0; i < 40 && await targets() !== count; i++) {
					await new Promise(resolve => setTimeout(resolve, 100));
				}
				assert.equal(await targets(), count, namespace);
			}
		} finally {
			context.subscriptions.forEach(item => item.dispose());
		}
	});
});
