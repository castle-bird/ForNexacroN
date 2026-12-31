import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import { writeScript } from '../../vscode/createForm';

const BODY = 'include "lib::common.xjs";\n/**\n * 조회\n * @param {String} id 번호\n */\nthis.fnFind=function(id){return id;};\nthis.fnRun = function(){\n\tthis.gfnAlert("x");\n\tthis.fnFind("a");\n\tgfnAll();\n};\n';

suite('XJS text editor', () => {
	let dir: string, doc: vscode.TextDocument;
	const at = (text: string, offset = 1) => doc.positionAt(doc.getText().indexOf(text) + offset);
	const run = <T>(command: string, position: vscode.Position, ...rest: unknown[]) => vscode.commands.executeCommand<T>(command, doc.uri, position, ...rest);

	suiteSetup(async () => {
		await vscode.extensions.getExtension('castle-bird.for-nexacro-n')!.activate();
		dir = await mkdtemp(path.join(tmpdir(), 'fnx-xjs-'));
		await cp(path.join(__dirname, '../../../src/test/fixtures'), dir, { recursive: true });
		await writeFile(path.join(dir, 'all.js'), '/** 어디서나 */\nfunction gfnAll() {}\n');
		const uri = vscode.Uri.file(path.join(dir, 'work.xjs'));
		await writeScript(uri);
		const empty = await readFile(uri.fsPath, 'utf8');
		assert.ok(empty.startsWith('\ufeff<?xml') && !empty.replaceAll('\r\n', '').includes('\n'));
		await assert.rejects(writeScript(uri));
		await writeFile(uri.fsPath, empty.replace('<![CDATA[\r\n', () => '<![CDATA[\r\n' + BODY.replaceAll('\n', '\r\n')));
		doc = await vscode.workspace.openTextDocument(uri);
		await vscode.window.showTextDocument(doc);
	});
	suiteTeardown(async () => {
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		await rm(dir, { recursive: true, force: true });
	});

	test('completes functions of the file, its includes and common scripts', async function () {
		this.timeout(20000);
		const labels = async (position: vscode.Position) => (await run<vscode.CompletionList>('vscode.executeCompletionItemProvider', position)).items.map(item => item.label);
		const members = await labels(at('this.gfnAlert("x")', 5));
		assert.deepEqual(['fnFind', 'fnRun', 'gfnAlert'].filter(name => !members.includes(name)), []);
		assert.ok((await labels(at('gfnAll()', 4))).includes('gfnAll'));
	});

	test('shows help, signatures and definitions', async () => {
		const [hover] = await run<vscode.Hover[]>('vscode.executeHoverProvider', at('fnFind("a")'));
		const text = hover.contents.map(item => (item as vscode.MarkdownString).value).join('');
		assert.match(text, /fnFind\(id\)[^]*조회[^]*번호/);
		const help = await run<vscode.SignatureHelp>('vscode.executeSignatureHelpProvider', at('fnFind("a")', 7), '(');
		assert.deepEqual([help.signatures[0].label, help.activeParameter], ['fnFind(id)', 0]);
		const target = async (name: string) => {
			const [found] = await run<vscode.Location[]>('vscode.executeDefinitionProvider', at(name));
			return [path.basename(found.uri.fsPath), found.range.start.line];
		};
		assert.deepEqual(await target('fnFind("a")'), ['work.xjs', 7]);
		assert.deepEqual(await target('gfnAlert("x")'), ['common.xjs', 5]);
		assert.deepEqual(await target('gfnAll()'), ['all.js', 1]);
		const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>('vscode.executeDocumentSymbolProvider', doc.uri);
		assert.deepEqual(symbols.map(symbol => symbol.name), ['this.fnFind', 'this.fnRun']);
	});

	test('formats only the script and keeps the wrapper and line endings', async function () {
		this.timeout(20000);
		const edits = await vscode.commands.executeCommand<vscode.TextEdit[]>('vscode.executeFormatDocumentProvider', doc.uri, { tabSize: 4, insertSpaces: false });
		const edit = new vscode.WorkspaceEdit();
		edit.set(doc.uri, edits);
		await vscode.workspace.applyEdit(edit);
		const text = doc.getText();
		assert.match(text, /this\.fnFind = function\s*\(id\) \{/);
		assert.ok(text.includes('<Script type="xscript5.1"><![CDATA[\r\ninclude "lib::common.xjs";\r\n') && text.trimEnd().endsWith(']]></Script>'));
		assert.equal(text.replaceAll('\r\n', '').includes('\n'), false);
	});
});
