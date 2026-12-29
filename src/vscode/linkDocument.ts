import path from 'node:path';
import * as vscode from 'vscode';
import { planMerge, toLf } from '../core/mergeText';
import { planSourceEdit } from '../core/xfdl';
import { isInsideRoots } from '../project/backendFiles';
import { applyTextEdit } from './documentEdit';

export interface Link {
	/** 같은 탭에 다른 파일을 연결하면 달라진다. 파일마다 버전이 겹쳐 버전만으로는 구분할 수 없다 */
	token: number;
	uri: vscode.Uri;
	doc?: vscode.TextDocument;
	/** 웹뷰에 보내는 버전 = 문서 버전 + offset */
	offset: number;
	/** 웹뷰가 마지막으로 받은 버전·내용 */
	known?: { version: number; text: string };
	watcher: vscode.FileSystemWatcher;
	timer?: NodeJS.Timeout;
	/** 웹뷰의 최신 글(LF)과 그 바탕. 둘이 다르면 아직 문서에 없는 입력이 있다 */
	input?: { requestId: number; base: string; text: string };
	saving?: Promise<void>;
}

/**
 * 편집기에 안 보이는 문서는 확장 호스트가 닫았다 다시 열 수 있고 버전이 1부터 다시 시작한다.
 * 웹뷰가 아는 버전에 이어지게 offset을 맞추고, 그사이 내용이 바뀌었으면 하나 올려 옛 편집을 거부한다.
 */
export async function openLink(link: Link, roots: () => string[], currentLink: () => Link | undefined): Promise<vscode.TextDocument | undefined> {
	const current = link.doc && !link.doc.isClosed ? link.doc : undefined;
	// 연결한 뒤에 루트 밖을 가리키게 됐을 수 있다. 저장 안 한 편집이 있는 문서는 잃지 않게 계속 쓴다
	const dirty = vscode.workspace.textDocuments.some(doc => doc.isDirty && doc.uri.toString() === link.uri.toString());
	if (!dirty && !await isInsideRoots(link.uri.fsPath, roots())) {
		return undefined;
	}
	const doc = current ?? await vscode.workspace.openTextDocument(link.uri).then(opened => opened, () => undefined);
	if (!doc || currentLink() !== link) {
		return undefined;
	}
	if (doc === current) {
		return doc;
	}
	if (link.known) {
		link.offset = link.known.version - doc.version + (link.known.text === doc.getText() ? 0 : 1);
	}
	link.doc = doc;
	return doc;
}

export function snapshot(link: Link, doc: vscode.TextDocument): { version: number; text: string } {
	link.known = { version: doc.version + link.offset, text: doc.getText() };
	return link.known;
}

/** 문서에 반영하지 못한 웹뷰 입력을 옮긴다. 밖의 변경과 겹치거나 적용할 수 없으면 새 문서로 남긴다 */
export async function keepInput(link: Link, open: () => Promise<vscode.TextDocument | undefined>): Promise<void> {
	const { input } = link;
	if (!input || input.text === input.base) {
		return;
	}
	const doc = await open().catch(() => undefined);
	if (doc) {
		const { edit, conflict } = planMerge(input.base, input.text, toLf(doc.getText()));
		const merged = edit ? input.text.slice(0, edit.start) + edit.text + input.text.slice(edit.end) : input.text;
		const plan = conflict ? undefined : planSourceEdit(doc.getText(), merged);
		if (!conflict && (!plan || await applyTextEdit(doc, doc.version, plan).then(result => result.ok, () => false))) {
			return;
		}
	}
	await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ content: input.text }), { preview: false, preserveFocus: true });
	void vscode.window.showWarningMessage(`마지막 입력을 ${path.basename(link.uri.fsPath)}에 적용하지 못해 새 문서로 열어 두었습니다.`);
}
