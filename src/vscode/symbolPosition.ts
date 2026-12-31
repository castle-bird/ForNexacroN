import * as vscode from 'vscode';
import { extractScriptBlock } from '../core/xfdl';

/** Script 안의 줄 번호(1부터)를 문서의 자리로 바꾼다. `.js`는 문서 전체가 Script다 */
export function symbolPosition(doc: vscode.TextDocument, line: number): vscode.Position {
	const block = /\.js$/i.test(doc.fileName) ? undefined : extractScriptBlock(doc.getText());
	return new vscode.Position((block && !block.readonlyReason ? doc.positionAt(block.contentStart).line : 0) + line - 1, 0);
}
