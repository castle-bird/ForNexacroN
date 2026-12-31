import path from 'node:path';
import * as vscode from 'vscode';
import { affectsCodeOptions, codeOptions } from './codeOptions';
import type { LinkKind, LinkToExtension, LinkToWebview } from '../core/links';
import { toLf } from '../core/mergeText';
import type { ToExtension } from '../core/protocol';
import { planSourceEdit } from '../core/xfdl';
import { pathKey } from '../project/backendFiles';
import type { NexacroProject } from '../project/xprj';
import { openTransaction } from './actionMapping';
import { closeAutoTabs, isOpenByUser } from './autoTabs';
import { applyTextEdit } from './documentEdit';
import { addLinkTab, linkTabs, onTabsChanged, removeLinkTab, renameLinkTab } from './linkTabs';
import { answerQuery, findDefinition, remoteDiagnostics, spanOf } from './completion';
import { mapperLinksOf } from './mapperLink';
import { getEditorSettings } from './setup';
import { LinkStore, onLinksMoved, retain, release } from './linkStore';
import { keepInput, openLink, snapshot, type Link } from './linkDocument';

export { registerLinks, followRenames, forgetTab } from './linkStore';

let lastToken = 0;

export class LinkedFiles {
	private readonly links = new Map<LinkKind, Link>();
	private readonly disposables: vscode.Disposable[];
	private disposed = false;
	private queue: Promise<unknown> = Promise.resolve();
	private mapperTimer?: NodeJS.Timeout;
	private readonly store: LinkStore;

	constructor(
		private readonly owner: vscode.TextDocument,
		state: vscode.Memento,
		private readonly postToWebview: (msg: LinkToWebview) => void,
		private readonly project: () => NexacroProject | undefined,
	) {
		this.store = new LinkStore(owner, state, project, msg => this.post(msg), () => this.reload());
		this.disposables = [
			onLinksMoved(move => {
				void this.enqueue(async () => this.follow(move));
				void this.reload();
			}),
			onTabsChanged(({ from, select }) => void this.reload(from === this ? select : undefined)),
			// 내용이 그대로여도 저장 안 함 표시가 바뀌면 불린다
			vscode.workspace.onDidChangeTextDocument(event => this.onDocument(event.document, 200)),
			vscode.workspace.onDidSaveTextDocument(doc => this.onDocument(doc, 0)),
			// Java 언어 서버 등이 낸 문제를 연결 탭에도 그대로 보인다
			vscode.languages.onDidChangeDiagnostics(({ uris }) => new Set(uris.map(uri => this.kindOf(uri))).forEach(kind => kind && this.sendDiagnostics(kind))),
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
			case 'link': run(this.store.link(msg.kind, msg.path)); return true;
			case 'unlink': run(this.enqueue(() => this.unlink(msg.kind, msg.token))); return true;
			case 'addTab': run(addLinkTab(this)); return true;
			case 'renameTab': run(renameLinkTab(msg.kind)); return true;
			case 'removeTab': run(removeLinkTab(msg.kind)); return true;
			case 'openLink': run(this.enqueue(() => this.openInEditor(msg.kind, msg.token))); return true;
			// 저장은 포맷터를 기다릴 수 있어 대기열에서는 앞선 편집만 기다린다
			case 'saveLink': run(this.enqueue(async () => run(this.save(msg.kind, msg.token)))); return true;
			case 'findLinkFiles': run(this.store.find(msg.kind, msg.query)); return true;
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
			case 'linkDefinition': run(this.goToDefinition(msg.kind, msg.token, msg.version, new vscode.Position(msg.line, msg.ch))); return true;
			// 읽기만 하므로 대기열에 넣지 않는다. 느린 언어 서버가 입력 반영을 막지 않게 한다
			case 'linkComplete':
			case 'linkHover':
			case 'linkSignature':
			case 'linkAddImports': answerQuery(msg, () => this.docAt(msg.kind, msg.token, msg.version), reply => this.post(reply)); return true;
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
			const saved = this.store.saved();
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
		retain(uri);
	}

	/** 이름이 바뀐 파일은 같은 연결로 이어 가서 웹뷰의 입력과 실행 취소 기록을 지킨다 */
	private follow(move: (file: string) => string): void {
		for (const [kind, link] of this.links) {
			const file = move(link.uri.fsPath);
			if (file !== link.uri.fsPath) {
				link.watcher.dispose();
				release(link.uri);
				link.uri = vscode.Uri.file(file);
				link.doc = undefined;
				link.watcher = this.watch(kind, link.uri);
				retain(link.uri);
			}
		}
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
		await keepInput(link, () => this.open(kind, link));
		clearTimeout(link.timer);
		link.watcher.dispose();
		this.links.delete(kind);
		if (!release(link.uri)) {
			return;
		}
		const doc = vscode.workspace.textDocuments.find(item => item.uri.toString() === link.uri.toString());
		if (doc?.isDirty && !isOpenByUser(doc.uri)) {
			await vscode.window.showTextDocument(doc, { preview: false, preserveFocus: true });
			void vscode.window.showWarningMessage(`연결 파일에 저장하지 않은 변경이 있어 편집기로 열어 두었습니다: ${path.basename(doc.fileName)}`);
		}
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

	private open(kind: LinkKind, link: Link): Promise<vscode.TextDocument | undefined> {
		return openLink(link, () => this.store.allowedRoots(), () => this.links.get(kind));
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
		this.post({ type: 'linked', kind, token, path: shown, ...snapshot(link, doc), dirty: doc.isDirty });
		this.sendDiagnostics(kind);
		void this.sendMapperLinks(kind, link, doc);
		this.refreshMapperLinks(kind);
	}

	private sendDiagnostics(kind: LinkKind): void {
		const link = this.links.get(kind);
		if (link?.doc && !link.doc.isClosed) {
			this.post({ type: 'linkDiagnostics', kind, token: link.token, version: link.doc.version + link.offset, items: remoteDiagnostics(link.uri) });
		}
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
			const now = snapshot(link, doc);
			ack.version = now.version;
			// 적용한 직후 밖에서 또 바뀌었으면 웹뷰가 아는 글과 다르다
			if (!ack.ok || toLf(now.text) !== text) {
				ack.text = now.text;
			}
		} finally {
			this.post(ack);
		}
	}

	private async unlink(kind: LinkKind, token: number): Promise<void> {
		if (!this.linkOf(kind, token)) {
			return;
		}
		await this.store.remove(kind);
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

	/** 웹뷰가 본 버전이 지금 문서와 같을 때만 그 문서. 보낸 편집이 아직 반영되지 않았으면 위치가 다르다 */
	private async docAt(kind: LinkKind, token: number, version: number): Promise<vscode.TextDocument | undefined> {
		const link = this.linkOf(kind, token);
		const doc = link && await this.open(kind, link);
		return link && doc && version === doc.version + link.offset ? doc : undefined;
	}

	/** 연결된 파일이면(같은 파일 포함) 그 탭에서, 아니면 VS Code 편집기로 연다 */
	private async goToDefinition(kind: LinkKind, token: number, version: number, position: vscode.Position): Promise<void> {
		const doc = await this.docAt(kind, token, version);
		const found = doc && await findDefinition(doc, position, uri => Boolean(this.kindOf(uri)));
		if (found) {
			if (!this.reveal(found.uri, found.range)) {
				await vscode.window.showTextDocument(found.uri, { selection: found.range, preview: false });
			}
		} else if (doc && found === undefined) {
			this.post({ type: 'linkNotice', message: '정의를 찾지 못했습니다.', brief: true });
		}
	}

	/** 이 화면에 연결된 파일이면 그 탭에서 보여 준다 */
	private reveal(uri: vscode.Uri, range: vscode.Range): boolean {
		const kind = this.kindOf(uri);
		if (kind) {
			this.post({ type: 'revealLink', kind, range: spanOf(range) });
		}
		return Boolean(kind);
	}
}
