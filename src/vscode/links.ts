// 화면마다 연결한 서버 쪽 파일. 연결 정보는 이 PC의 workspaceState에만 저장한다
import path from 'node:path';
import * as vscode from 'vscode';
import { affectsCodeOptions, codeOptions } from './codeOptions';
import { cleanPath, LINK_EXTS, type LinkKind, type LinkToExtension, type LinkToWebview } from '../core/links';
import { searchFiles, suggestLinks } from '../core/linkSuggest';
import { planMerge, toLf } from '../core/mergeText';
import type { ToExtension } from '../core/protocol';
import { planSourceEdit } from '../core/xfdl';
import { isInsideRoots, pathKey } from '../project/backendFiles';
import type { NexacroProject } from '../project/xprj';
import { openTransaction } from './actionMapping';
import { closeAutoTabs, isOpenByUser, registerAutoTabs } from './autoTabs';
import { backendFiles, backendRoots, registerBackendFiles } from './backendFiles';
import { applyTextEdit } from './documentEdit';
import { addLinkTab, linkTab, linkTabs, onTabsChanged, registerLinkTabs, removeLinkTab, renameLinkTab } from './linkTabs';
import { mapperDefinition, mapperLinksOf, registerMapperLink } from './mapperLink';
import { getEditorSettings } from './setup';

type Saved = Record<LinkKind, string>;

interface Link {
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

const KEY = 'for-nexacro-n.links:';
/** 열린 화면들이 연결 중인 파일(uri → 개수) */
const used = new Map<string, number>();
/** 파일 이름이 바뀌어 저장된 연결을 고쳤다 */
const moved = new vscode.EventEmitter<(file: string) => string>();
let lastToken = 0;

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

export class LinkedFiles {
	private readonly links = new Map<LinkKind, Link>();
	private readonly disposables: vscode.Disposable[];
	private disposed = false;
	private queue: Promise<unknown> = Promise.resolve();
	private mapperTimer?: NodeJS.Timeout;

	constructor(
		private readonly owner: vscode.TextDocument,
		private readonly state: vscode.Memento,
		private readonly postToWebview: (msg: LinkToWebview) => void,
		private readonly project: () => NexacroProject | undefined,
	) {
		this.disposables = [
			moved.event(move => {
				void this.enqueue(async () => this.follow(move));
				void this.reload();
			}),
			onTabsChanged(({ from, select }) => void this.reload(from === this ? select : undefined)),
			// 내용이 그대로여도 저장 안 함 표시가 바뀌면 불린다
			vscode.workspace.onDidChangeTextDocument(event => this.onDocument(event.document, 200)),
			vscode.workspace.onDidSaveTextDocument(doc => this.onDocument(doc, 0)),
			vscode.workspace.onDidChangeConfiguration(event => {
				if (event.affectsConfiguration('for-nexacro-n')) {
					void this.reload();
				} else if (affectsCodeOptions(event)) {
					this.sendOptions();
				}
			}),
		];
	}

	/** 연결 탭 메시지면 맡아 처리하고 true */
	handle(msg: ToExtension): msg is LinkToExtension {
		const run = (job: Promise<unknown>) => void job.catch(error => {
			void vscode.window.showErrorMessage(`연결 파일 작업에 실패했습니다: ${error instanceof Error ? error.message : String(error)}`);
		});
		switch (msg.type) {
			case 'link': run(this.link(msg.kind, msg.path)); return true;
			case 'unlink': run(this.enqueue(() => this.unlink(msg.kind, msg.token))); return true;
			case 'addTab': run(addLinkTab(this)); return true;
			case 'renameTab': run(renameLinkTab(msg.kind)); return true;
			case 'removeTab': run(removeLinkTab(msg.kind)); return true;
			case 'openLink': run(this.enqueue(() => this.openInEditor(msg.kind, msg.token))); return true;
			// 저장은 포맷터를 기다릴 수 있어 대기열에서는 앞선 편집만 기다린다
			case 'saveLink': run(this.enqueue(async () => run(this.save(msg.kind, msg.token)))); return true;
			case 'findLinkFiles': run(this.find(msg.kind, msg.query)); return true;
			case 'setLinkText': {
				const link = this.linkOf(msg.kind, msg.token);
				if (link) {
					link.input = { requestId: msg.requestId, base: msg.base, text: msg.text };
				}
				run(this.enqueue(() => this.edit(msg)));
				return true;
			}
			case 'linkDraft': {
				const link = this.linkOf(msg.kind, msg.token);
				if (link?.input?.requestId === msg.requestId) {
					link.input = msg.text === undefined ? undefined : { ...link.input, text: msg.text };
				}
				return true;
			}
			case 'mapperJump': run(this.mapperJump(msg.kind, msg.token, msg.version, new vscode.Position(msg.line, msg.ch))); return true;
			case 'openTransaction': {
				const prefix = msg.url.split('::')[0];
				run(openTransaction(msg, this.project()?.services.get(prefix)?.url,
					(uri, range) => Promise.resolve(this.reveal(uri, range)), message => this.post({ type: 'linkNotice', message })));
				return true;
			}
			default: return false;
		}
	}

	/** 탭 목록과 저장된 연결로 맞추고 모든 탭의 상태를 보낸다 */
	reload(select?: LinkKind): Promise<void> {
		return this.enqueue(async () => {
			this.sendOptions();
			const tabs = linkTabs();
			this.post({ type: 'linkTabs', tabs, select });
			for (const kind of [...this.links.keys()].filter(id => !tabs.some(tab => tab.id === id))) {
				await this.drop(kind);
			}
			const saved = this.saved();
			for (const { id } of tabs) {
				const link = this.links.get(id);
				const file = saved[id];
				if (link && (!file || pathKey(link.uri.fsPath) !== pathKey(file))) {
					await this.drop(id);
				}
				if (file && !this.links.has(id) && !this.disposed) {
					this.add(id, vscode.Uri.file(file));
				}
				await this.send(id);
			}
		});
	}

	/** 이미 받은 편집과 저장을 마치고, 웹뷰에만 있던 입력까지 문서에 옮긴 뒤 정리한다 */
	dispose(): Promise<void> {
		this.disposed = true;
		clearTimeout(this.mapperTimer);
		this.disposables.forEach(item => item.dispose());
		return this.enqueue(async () => {
			for (const kind of [...this.links.keys()]) {
				await this.drop(kind);
			}
		});
	}

	async documentFor(token: number) {
		for (const [kind, link] of this.links) {
			if (link.token === token) { return this.open(kind, link); }
		}
		return undefined;
	}

	private linkOf(kind: LinkKind, token: number): Link | undefined {
		const link = this.links.get(kind);
		return link?.token === token ? link : undefined;
	}

	private post(msg: LinkToWebview): void {
		if (!this.disposed) {
			this.postToWebview(msg);
		}
	}

	private enqueue<T>(task: () => Promise<T>): Promise<T> {
		const job = this.queue.then(task, task);
		this.queue = job.catch(() => undefined);
		return job;
	}

	private get key(): string {
		return KEY + this.owner.uri.fsPath;
	}

	private saved(): Saved {
		return this.state.get<Saved>(this.key) ?? {};
	}

	private kindOf(uri: vscode.Uri): LinkKind | undefined {
		const key = pathKey(uri.fsPath);
		return [...this.links].find(([, link]) => pathKey(link.uri.fsPath) === key)?.[0];
	}

	private sendOptions(): void {
		this.post({
			type: 'linkOptions',
			...codeOptions(this.owner.uri),
			transactionWrappers: getEditorSettings(this.owner.uri).transactionWrappers,
		});
	}

	private add(kind: LinkKind, uri: vscode.Uri): void {
		this.links.set(kind, { token: ++lastToken, uri, offset: 0, watcher: this.watch(kind, uri) });
		used.set(uri.toString(), (used.get(uri.toString()) ?? 0) + 1);
	}

	/** 이름이 바뀐 파일은 같은 연결로 이어 가서 웹뷰의 입력과 실행 취소 기록을 지킨다 */
	private follow(move: (file: string) => string): void {
		for (const [kind, link] of this.links) {
			const file = move(link.uri.fsPath);
			if (file !== link.uri.fsPath) {
				link.watcher.dispose();
				this.release(link.uri);
				link.uri = vscode.Uri.file(file);
				link.doc = undefined;
				link.watcher = this.watch(kind, link.uri);
				used.set(link.uri.toString(), (used.get(link.uri.toString()) ?? 0) + 1);
			}
		}
	}

	/** 다른 화면이 아직 쓰고 있으면 false */
	private release(uri: vscode.Uri): boolean {
		const count = (used.get(uri.toString()) ?? 1) - 1;
		if (count > 0) {
			used.set(uri.toString(), count);
			return false;
		}
		used.delete(uri.toString());
		return true;
	}

	private watch(kind: LinkKind, uri: vscode.Uri): vscode.FileSystemWatcher {
		const watcher = vscode.workspace.createFileSystemWatcher(
			new vscode.RelativePattern(vscode.Uri.file(path.dirname(uri.fsPath)), path.basename(uri.fsPath)));
		const sync = () => this.schedule(kind, 200);
		watcher.onDidChange(sync);
		watcher.onDidCreate(sync);
		watcher.onDidDelete(sync);
		return watcher;
	}

	/** 저장하지 않은 편집이 남아 있으면 버리지 않고 VS Code 편집기로 열어 둔다 */
	private async drop(kind: LinkKind): Promise<void> {
		const link = this.links.get(kind);
		if (!link) {
			return;
		}
		await link.saving?.catch(() => undefined);
		await this.keepInput(kind, link);
		clearTimeout(link.timer);
		link.watcher.dispose();
		this.links.delete(kind);
		if (!this.release(link.uri)) {
			return;
		}
		const doc = vscode.workspace.textDocuments.find(item => item.uri.toString() === link.uri.toString());
		if (doc?.isDirty && !isOpenByUser(doc.uri)) {
			await vscode.window.showTextDocument(doc, { preview: false, preserveFocus: true });
			void vscode.window.showWarningMessage(`연결 파일에 저장하지 않은 변경이 있어 편집기로 열어 두었습니다: ${path.basename(doc.fileName)}`);
		}
	}

	/** 문서에 반영하지 못한 웹뷰 입력을 옮긴다. 밖의 변경과 겹치거나 적용할 수 없으면 새 문서로 남긴다 */
	private async keepInput(kind: LinkKind, link: Link): Promise<void> {
		const { input } = link;
		if (!input || input.text === input.base) {
			return;
		}
		const doc = await this.open(kind, link).catch(() => undefined);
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

	private onDocument(doc: vscode.TextDocument, delay: number): void {
		const kind = this.kindOf(doc.uri);
		if (kind) {
			this.schedule(kind, delay);
		} else if (/\.(?:java|xml)$/i.test(doc.uri.path) && this.links.size) {
			this.refreshMapperLinks();
		}
	}

	private schedule(kind: LinkKind, delay: number): void {
		const link = this.links.get(kind);
		if (link) {
			clearTimeout(link.timer);
			link.timer = setTimeout(() => void this.send(kind).catch(() => undefined), delay);
		}
	}

	/**
	 * 편집기에 안 보이는 문서는 확장 호스트가 닫았다 다시 열 수 있고 버전이 1부터 다시 시작한다.
	 * 웹뷰가 아는 버전에 이어지게 offset을 맞추고, 그사이 내용이 바뀌었으면 하나 올려 옛 편집을 거부한다.
	 */
	private async open(kind: LinkKind, link: Link): Promise<vscode.TextDocument | undefined> {
		const current = link.doc && !link.doc.isClosed ? link.doc : undefined;
		// 연결한 뒤에 루트 밖을 가리키게 됐을 수 있다. 저장 안 한 편집이 있는 문서는 잃지 않게 계속 쓴다
		const dirty = vscode.workspace.textDocuments.some(doc => doc.isDirty && doc.uri.toString() === link.uri.toString());
		if (!dirty && !await isInsideRoots(link.uri.fsPath, this.allowedRoots())) {
			return undefined;
		}
		const doc = current ?? await vscode.workspace.openTextDocument(link.uri).then(opened => opened, () => undefined);
		if (!doc || this.links.get(kind) !== link) {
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

	private snapshot(link: Link, doc: vscode.TextDocument): { version: number; text: string } {
		link.known = { version: doc.version + link.offset, text: doc.getText() };
		return link.known;
	}

	private async send(kind: LinkKind): Promise<void> {
		const link = this.links.get(kind);
		if (!link) {
			this.post({ type: 'linked', kind });
			return;
		}
		const shown = vscode.workspace.asRelativePath(link.uri);
		const { token } = link;
		const doc = await this.open(kind, link);
		if (this.links.get(kind) !== link) {
			return;
		}
		if (!doc) {
			this.post({ type: 'linked', kind, token, path: shown });
			return;
		}
		this.post({ type: 'linked', kind, token, path: shown, ...this.snapshot(link, doc), dirty: doc.isDirty });
		void this.sendMapperLinks(kind, link, doc);
		this.refreshMapperLinks(kind);
	}

	private refreshMapperLinks(except?: LinkKind): void {
		clearTimeout(this.mapperTimer);
		this.mapperTimer = setTimeout(() => {
			for (const [kind, link] of this.links) {
				if (kind !== except && link.doc && !link.doc.isClosed) {
					void this.sendMapperLinks(kind, link, link.doc);
				}
			}
		}, 300);
	}

	private async sendMapperLinks(kind: LinkKind, link: Link, doc: vscode.TextDocument): Promise<void> {
		const version = doc.version + link.offset;
		const items = await mapperLinksOf(doc).catch(() => []);
		if (this.links.get(kind) === link && !doc.isClosed && doc.version + link.offset === version) {
			this.post({ type: 'mapperLinks', kind, token: link.token, version, items });
		}
	}

	/** 어떤 실패에도 응답을 꼭 한 번 보낸다. 응답이 없으면 웹뷰의 다음 입력과 저장이 계속 기다린다 */
	private async edit({ kind, token, requestId, version, text }: Extract<LinkToExtension, { type: 'setLinkText' }>): Promise<void> {
		const ack: Extract<LinkToWebview, { type: 'linkAck' }> = { type: 'linkAck', kind, token, requestId, ok: false, version };
		try {
			const link = this.linkOf(kind, token);
			const doc = link && await this.open(kind, link);
			if (!link || !doc) {
				return;
			}
			ack.ok = version === doc.version + link.offset;
			const plan = ack.ok ? planSourceEdit(doc.getText(), text) : undefined;
			if (plan) {
				ack.ok = await applyTextEdit(doc, doc.version, plan).then(result => result.ok, () => false);
			}
			if (ack.ok && link.input?.requestId === requestId) {
				link.input = { ...link.input, base: text };
			}
			const now = this.snapshot(link, doc);
			ack.version = now.version;
			// 적용한 직후 밖에서 또 바뀌었으면 웹뷰가 아는 글과 다르다
			if (!ack.ok || toLf(now.text) !== text) {
				ack.text = now.text;
			}
		} finally {
			this.post(ack);
		}
	}

	private allowedRoots(): string[] {
		const services = [...this.project()?.services.values() ?? []].flatMap(service => service.resolvedDir ?? []);
		return [...backendRoots(), ...services];
	}

	private async find(kind: LinkKind, query: string): Promise<void> {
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

	private async link(kind: LinkKind, input?: string): Promise<void> {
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

	private async unlink(kind: LinkKind, token: number): Promise<void> {
		if (!this.linkOf(kind, token)) {
			return;
		}
		const { [kind]: _, ...rest } = this.saved();
		await this.state.update(this.key, rest);
		await this.drop(kind);
		await this.send(kind);
	}

	private async openInEditor(kind: LinkKind, token: number): Promise<void> {
		const link = this.linkOf(kind, token);
		const doc = link && await this.open(kind, link);
		if (doc) {
			await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, preview: false });
		}
	}

	private async save(kind: LinkKind, token: number): Promise<void> {
		const link = this.linkOf(kind, token);
		if (link) {
			link.saving = this.saveDocument(kind, link);
			await link.saving;
		}
	}

	private async saveDocument(kind: LinkKind, link: Link): Promise<void> {
		const doc = await this.open(kind, link);
		if (!doc) {
			return;
		}
		if (await doc.save()) {
			await closeAutoTabs(doc);
		} else {
			this.post({ type: 'linkNotice', message: `저장하지 못했습니다: ${path.basename(doc.fileName)}. 다른 프로그램에서 파일이 바뀌었거나 잠겨 있으면 VS Code 편집기로 열어 확인해 주세요.` });
		}
		this.schedule(kind, 0);
	}

	private async mapperJump(kind: LinkKind, token: number, version: number, position: vscode.Position): Promise<void> {
		const link = this.linkOf(kind, token);
		const doc = link && await this.open(kind, link);
		// 보낸 편집이 아직 반영되지 않았으면 위치가 다르다
		if (!link || !doc || version !== doc.version + link.offset) {
			return;
		}
		const targets = (await mapperDefinition(doc, position))?.targets ?? [];
		if (!targets.length) {
			this.post({ type: 'linkNotice', message: '연결된 Mapper 메서드나 매퍼 XML 문을 찾지 못했습니다.' });
			return;
		}
		// DB마다 매퍼 XML이 따로 있으면 namespace가 같은 파일이 여럿이다
		const target = targets.find(item => this.kindOf(item.uri)) ?? (targets.length === 1 ? targets[0] : (await vscode.window.showQuickPick(
			targets.map(item => ({ label: path.basename(item.uri.fsPath), description: vscode.workspace.asRelativePath(item.uri), item })),
			{ placeHolder: '열 파일을 선택해 주세요.' }))?.item);
		if (target && !this.reveal(target.uri, target.range)) {
			await vscode.window.showTextDocument(target.uri, { selection: target.range, preview: false });
		}
	}

	/** 이 화면에 연결된 파일이면 그 탭에서 보여 준다 */
	private reveal(uri: vscode.Uri, { start, end }: vscode.Range): boolean {
		const kind = this.kindOf(uri);
		if (kind) {
			this.post({ type: 'revealLink', kind, range: { line: start.line, ch: start.character, endLine: end.line, endCh: end.character } });
		}
		return Boolean(kind);
	}
}
