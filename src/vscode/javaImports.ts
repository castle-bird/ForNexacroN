// From ForWebsquare5 v1.32.4 (src/vscode/javaImports.ts).
import * as vscode from 'vscode';
import { applyPlans } from '../core/designEdit';
import { missingImportsEdit } from '../core/javaImports';
import type { RemoteEdit } from '../core/links';
import { toLf } from '../core/mergeText';

/**
 * Java 언어 서버의 Organize imports 결과 중 빠진 import만 추가하는 편집.
 * 서버가 없거나 준비 전이거나 Java 문서가 아니면 undefined. 후보가 여럿이라 서버가 고르게 하는 import는 건너뛴다
 */
export async function missingImports(doc: vscode.TextDocument): Promise<RemoteEdit | undefined> {
	if (doc.languageId !== 'java') {
		return undefined;
	}
	const { version } = doc;
	const text = doc.getText();
	const actions = await vscode.commands.executeCommand<(vscode.CodeAction | vscode.Command)[] | undefined>('vscode.executeCodeActionProvider',
		doc.uri, new vscode.Range(0, 0, doc.lineCount, 0), vscode.CodeActionKind.SourceOrganizeImports.value, 5);
	const edits = actions?.flatMap(action => 'edit' in action && action.edit ? action.edit.get(doc.uri) : []);
	if (!edits?.length || doc.version !== version) {
		return undefined;
	}
	const organized = applyPlans(text, edits.map(edit => ({ start: doc.offsetAt(edit.range.start), end: doc.offsetAt(edit.range.end), text: edit.newText })));
	const added = missingImportsEdit(text, organized);
	if (!added) {
		return undefined;
	}
	const { line, character } = doc.positionAt(added.start);
	return { line, ch: character, endLine: line, endCh: character, insert: toLf(added.text) };
}
