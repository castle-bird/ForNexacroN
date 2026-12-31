import * as vscode from 'vscode';
import { formatMapper, isMapperXml } from '../core/mapperFormat';
import { prepareScript } from '../core/scriptFormat';
import { toLf } from '../core/mergeText';

const scheme = 'fnx-format';
const sources = new Map<string, string>();

export function registerFormatDocuments() {
	return vscode.workspace.registerTextDocumentContentProvider(scheme, {
		provideTextDocumentContent: uri => sources.get(uri.path),
	});
}

async function formatDocument(doc: vscode.TextDocument, given?: vscode.FormattingOptions) {
	const version = doc.version;
	const config = vscode.workspace.getConfiguration('editor', doc);
	const options = given ?? { tabSize: config.get<number>('tabSize', 4), insertSpaces: config.get<boolean>('insertSpaces', true) };
	const run = () => vscode.commands.executeCommand<vscode.TextEdit[] | undefined>('vscode.executeFormatDocumentProvider', doc.uri, options);
	let edits = await run();
	if (!edits && doc.uri.scheme === scheme) {
		await vscode.extensions.getExtension('vscode.typescript-language-features')?.activate();
		for (let i = 0; !edits && i < 10; i++) {
			await new Promise(resolve => setTimeout(resolve, 200));
			edits = await run();
		}
	}
	if (doc.version !== version || doc.isClosed) { throw new Error('포맷 중 문서가 바뀌었습니다.'); }
	if (!edits) { throw new Error('사용할 수 있는 포매터가 없습니다.'); }
	let text = doc.getText();
	for (const edit of edits.sort((a, b) => b.range.start.compareTo(a.range.start))) {
		text = text.slice(0, doc.offsetAt(edit.range.start)) + edit.newText + text.slice(doc.offsetAt(edit.range.end));
	}
	return toLf(text);
}

/** options가 없으면 편집기 설정의 들여쓰기를 쓴다 */
export async function formatCode(text: string, linked?: vscode.TextDocument, options?: vscode.FormattingOptions) {
	if (linked) {
		if (toLf(linked.getText()) !== text) { throw new Error('입력이 반영된 뒤 다시 시도해 주세요.'); }
		if (/\.xml$/i.test(linked.uri.path) && isMapperXml(text)) { return formatMapper(text); }
		return formatDocument(linked);
	}
	if (!text.trim()) { return text; }
	const script = prepareScript(toLf(text));
	const uri = vscode.Uri.from({ scheme, path: `/${crypto.randomUUID()}.ts` });
	sources.set(uri.path, script.text);
	try {
		const doc = await vscode.workspace.openTextDocument(uri);
		const formatted = script.restore(await formatDocument(doc, options));
		if (formatted === undefined) { throw new Error('코드가 달라질 수 있어 포맷을 적용하지 않았습니다.'); }
		return formatted;
	} finally {
		sources.delete(uri.path);
	}
}
