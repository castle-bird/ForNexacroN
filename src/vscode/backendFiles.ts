import path from 'node:path';
import * as vscode from 'vscode';
import { LINK_EXTS } from '../core/links';
import { listBackendFiles } from '../project/backendFiles';

let cache: Promise<string[]> | undefined;
/** 디스크의 매퍼 XML 후보나 폴더가 생기거나 바뀌었다(경로) */
const changedFile = new vscode.EventEmitter<string>();
export const onDidChangeBackendFile = changedFile.event;

/** 연결·이동 대상을 찾는 폴더: 모든 작업 영역 폴더 + `for-nexacro-n.backendRoots` */
export function backendRoots(): string[] {
	const folders = (vscode.workspace.workspaceFolders ?? []).filter(folder => folder.uri.scheme === 'file').map(folder => folder.uri.fsPath);
	const extra = vscode.workspace.getConfiguration('for-nexacro-n').get<unknown>('backendRoots');
	const roots = (Array.isArray(extra) ? extra : [])
		.filter((root): root is string => typeof root === 'string' && Boolean(root.trim()))
		.map(root => folders[0] ? path.resolve(folders[0], root.trim()) : root.trim())
		.filter(root => path.isAbsolute(root));
	return [...folders, ...roots];
}

export function backendFiles(): Promise<string[]> {
	cache ??= listBackendFiles(backendRoots());
	return cache;
}

export function clearBackendFiles(): void {
	cache = undefined;
}

/** 열린 문서(저장 안 한 편집 포함)를 먼저 읽고, 없으면 디스크에서 읽는다 */
export async function readBackendText(file: string): Promise<string> {
	const uri = vscode.Uri.file(file).toString();
	const open = vscode.workspace.textDocuments.find(doc => doc.uri.toString() === uri);
	return open ? open.getText() : new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.file(file)));
}

/** 읽은 결과를 수정 시각으로 재사용한다. 열려 있는 저장 전 문서는 항상 다시 읽는다 */
export function cachedReader<T>(parse: (text: string) => T): (file: string) => Promise<T> {
	const parsed = new Map<string, { mtime: number; size: number; value: T }>();
	return async file => {
		const uri = vscode.Uri.file(file);
		if (vscode.workspace.textDocuments.some(doc => doc.isDirty && doc.uri.toString() === uri.toString())) {
			return parse(await readBackendText(file));
		}
		const { mtime, size } = await vscode.workspace.fs.stat(uri);
		const hit = parsed.get(file);
		if (hit?.mtime === mtime && hit.size === size) {
			return hit.value;
		}
		const value = parse(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)));
		parsed.set(file, { mtime, size, value });
		return value;
	};
}

/** 파일이 생기거나 없어질 때, 찾는 폴더가 바뀔 때 목록을 비운다 */
export function registerBackendFiles(context: vscode.ExtensionContext): void {
	let watchers: vscode.Disposable[] = [];
	const watch = () => {
		clearBackendFiles();
		watchers.forEach(watcher => watcher.dispose());
		watchers = backendRoots().map(root => {
			const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(root), '**/*'), false, true, false);
			const changed = (uri: vscode.Uri) => {
				const ext = path.extname(uri.fsPath).toLowerCase();
				// 확장자가 없으면 폴더일 수 있다
				if (!ext || LINK_EXTS.includes(ext)) {
					clearBackendFiles();
				}
			};
			watcher.onDidCreate(changed);
			watcher.onDidDelete(changed);
			watcher.onDidCreate(uri => /(?:\.xml|[\\/][^.\\/]*)$/i.test(uri.fsPath) && changedFile.fire(uri.fsPath));
			const contents = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(root), '**/*.xml'), true, false, true);
			contents.onDidChange(uri => changedFile.fire(uri.fsPath));
			return vscode.Disposable.from(watcher, contents);
		});
	};
	watch();
	context.subscriptions.push(
		{ dispose: () => watchers.forEach(watcher => watcher.dispose()) },
		// 감시 알림보다 먼저 반영한다
		vscode.workspace.onDidSaveTextDocument(doc => doc.uri.path.toLowerCase().endsWith('.xml') && changedFile.fire(doc.uri.fsPath)),
		vscode.workspace.onDidChangeWorkspaceFolders(watch),
		vscode.workspace.onDidChangeConfiguration(event => event.affectsConfiguration('for-nexacro-n.backendRoots') && watch()),
	);
}
