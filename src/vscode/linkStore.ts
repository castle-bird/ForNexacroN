// 화면마다 연결한 서버 쪽 파일. 연결 정보는 이 PC의 workspaceState에만 저장한다
import path from 'node:path';
import * as vscode from 'vscode';
import { cleanPath, LINK_EXTS, type LinkKind, type LinkToWebview } from '../core/links';
import { searchFiles, suggestLinks } from '../core/linkSuggest';
import { isInsideRoots, pathKey } from '../project/backendFiles';
import type { NexacroProject } from '../project/xprj';
import { registerAutoTabs } from './autoTabs';
import { backendFiles, backendRoots, registerBackendFiles } from './backendFiles';
import { linkTab, linkTabs, onTabsChanged, registerLinkTabs } from './linkTabs';
import { registerMapperLink } from './mapperLink';

type Saved = Record<LinkKind, string>;

const KEY = 'for-nexacro-n.links:';
/** 열린 화면들이 연결 중인 파일(uri → 개수) */
const used = new Map<string, number>();
/** 파일 이름이 바뀌어 저장된 연결을 고쳤다 */
const moved = new vscode.EventEmitter<(file: string) => string>();

export const onLinksMoved = moved.event;

export function registerLinks(context: vscode.ExtensionContext): void {
	registerLinkTabs(context);
	registerBackendFiles(context);
	registerMapperLink(context);
	registerAutoTabs(context, uri => used.has(uri));
	context.subscriptions.push(vscode.workspace.onDidRenameFiles(event => void followRenames(context.workspaceState, event.files)),
		onTabsChanged(({ removed }) => removed && void forgetTab(context.workspaceState, removed)));
}

export async function followRenames(state: vscode.Memento, files: readonly { oldUri: vscode.Uri; newUri: vscode.Uri }[]): Promise<void> {
	const move = (file: string) => files.reduce((current, { oldUri, newUri }) => {
		const from = pathKey(oldUri.fsPath);
		const key = pathKey(current);
		return key === from ? newUri.fsPath : key.startsWith(from + path.sep) ? newUri.fsPath + current.slice(from.length) : current;
	}, file);
	let touched = false;
	for (const key of state.keys().filter(name => name.startsWith(KEY))) {
		const saved = state.get<Saved>(key) ?? {};
		const nextKey = KEY + move(key.slice(KEY.length));
		const next = Object.fromEntries(Object.entries(saved).map(([kind, file]) => [kind, move(file)]));
		if (nextKey !== key || JSON.stringify(next) !== JSON.stringify(saved)) {
			touched = true;
			if (nextKey !== key) {
				await state.update(key, undefined);
			}
			await state.update(nextKey, next);
		}
	}
	if (touched) {
		moved.fire(move);
	}
}

/** 지운 탭의 연결을 모든 화면에서 지운다 */
export async function forgetTab(state: vscode.Memento, kind: LinkKind): Promise<void> {
	for (const key of state.keys().filter(name => name.startsWith(KEY))) {
		const { [kind]: file, ...rest } = state.get<Saved>(key) ?? {};
		if (file) {
			await state.update(key, rest);
		}
	}
}

async function isFile(uri: vscode.Uri): Promise<boolean> {
	return vscode.workspace.fs.stat(uri).then(stat => Boolean(stat.type & vscode.FileType.File), () => false);
}

export function retain(uri: vscode.Uri): void {
	const key = uri.toString();
	used.set(key, (used.get(key) ?? 0) + 1);
}

/** 다른 화면이 아직 쓰고 있으면 false */
export function release(uri: vscode.Uri): boolean {
	const count = (used.get(uri.toString()) ?? 1) - 1;
	if (count > 0) {
		used.set(uri.toString(), count);
		return false;
	}
	used.delete(uri.toString());
	return true;
}

export class LinkStore {
	constructor(
		private readonly owner: vscode.TextDocument,
		private readonly state: vscode.Memento,
		private readonly project: () => NexacroProject | undefined,
		private readonly post: (msg: LinkToWebview) => void,
		private readonly reload: () => Promise<void>,
	) {}

	private get key(): string {
		return KEY + this.owner.uri.fsPath;
	}

	saved(): Saved {
		return this.state.get<Saved>(this.key) ?? {};
	}

	remove(kind: LinkKind): Thenable<void> {
		const { [kind]: _, ...rest } = this.saved();
		return this.state.update(this.key, rest);
	}

	allowedRoots(): string[] {
		const services = [...this.project()?.services.values() ?? []].flatMap(service => service.resolvedDir ?? []);
		return [...backendRoots(), ...services];
	}

	async find(kind: LinkKind, query: string): Promise<void> {
		const tab = linkTab(kind);
		if (!tab) {
			return;
		}
		const files = await backendFiles();
		const screen = path.basename(this.owner.uri.fsPath, path.extname(this.owner.uri.fsPath));
		const show = <T extends { file: string; name: string }>(items: T[]) => items.map(item => ({
			...item, dir: vscode.workspace.asRelativePath(item.file).slice(0, -item.name.length).replace(/[\\/]$/, ''),
		}));
		this.post({
			type: 'linkFiles', kind, query,
			files: show(searchFiles(query, files)),
			suggestions: show(suggestLinks(screen, tab, files)),
		});
	}

	async link(kind: LinkKind, input?: string): Promise<void> {
		const tab = linkTab(kind);
		if (!tab) {
			return;
		}
		const folder = vscode.workspace.getWorkspaceFolder(this.owner.uri)?.uri.fsPath ?? path.dirname(this.owner.uri.fsPath);
		let uri: vscode.Uri | undefined;
		if (input === undefined) {
			[uri] = await vscode.window.showOpenDialog({
				title: `${tab.label} 파일 연결`, openLabel: '연결', canSelectMany: false, defaultUri: vscode.Uri.file(folder),
				filters: { [LINK_EXTS.join(' ')]: LINK_EXTS.map(ext => ext.slice(1)) },
			}) ?? [];
		} else if (cleanPath(input)) {
			uri = vscode.Uri.file(path.resolve(folder, cleanPath(input)));
		}
		if (!uri) {
			return;
		}
		const problem = await this.problem(kind, uri);
		if (problem) {
			this.post({ type: 'linkNotice', message: problem });
			return;
		}
		await this.state.update(this.key, { ...this.saved(), [kind]: uri.fsPath });
		await this.reload();
	}

	private async problem(kind: LinkKind, uri: vscode.Uri): Promise<string | undefined> {
		if (!LINK_EXTS.includes(path.extname(uri.fsPath).toLowerCase())) {
			return `${LINK_EXTS.join('·')} 파일만 연결할 수 있습니다.`;
		}
		if (!await isFile(uri)) {
			return `파일을 찾지 못했습니다: ${uri.fsPath}`;
		}
		if (!await isInsideRoots(uri.fsPath, this.allowedRoots())) {
			return '작업 영역이나 for-nexacro-n.backendRoots 폴더 안의 파일만 연결할 수 있습니다.';
		}
		// 한 파일의 버전과 변경 알림은 탭 하나가 맡는다
		const saved = this.saved();
		const other = linkTabs().find(tab => tab.id !== kind && saved[tab.id] && pathKey(saved[tab.id]) === pathKey(uri.fsPath));
		return other && `이미 ${other.label} 탭에 연결된 파일입니다.`;
	}
}
