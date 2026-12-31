import { isolateHistory } from '@codemirror/commands';
import { Transaction } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { LinkKind, LinkToExtension, LinkToWebview } from '../../core/links';
import { planMerge, toLf } from '../../core/mergeText';

let lastRequestId = 0;

/**
 * 연결 파일 편집기와 확장 문서의 버전 맞추기. 편집은 한 번에 하나만 보내고 확인을 받은 뒤 다음을 보낸다.
 * 거부되거나 밖에서 바뀌면 보내지 못한 입력을 최신 내용과 합친다.
 */
export class LinkedSync {
	/** newest: 확장에 마지막으로 알린 글(확인을 기다리는 동안 더 입력했으면 text와 다르다) */
	private inFlight?: { id: number; text: string; newest: string };
	private pending?: { text: string; version: number };
	private applying = false;
	private waiting: Array<() => void> = [];

	constructor(
		private readonly view: EditorView,
		private readonly kind: LinkKind,
		private readonly token: number,
		private baseText: string,
		private base: number,
		private readonly post: (msg: LinkToExtension) => void,
		private readonly notify: (message: string) => void,
	) {
		this.baseText = toLf(baseText);
	}

	get version(): number {
		return this.base;
	}

	get settled(): boolean {
		return !this.inFlight && this.view.state.doc.toString() === this.baseText;
	}

	/** 확장 문서와 글이 같을 때의 버전. 보낸 편집이 아직 반영 전이면 위치가 어긋나므로 undefined */
	get syncedVersion(): number | undefined {
		return this.settled ? this.base : undefined;
	}

	/** 보낸 편집이 반영될 때까지 잠깐 기다린 뒤의 syncedVersion. whenSettled와 달리 거부된 편집을 다시 보내지 않는다 */
	async whenSynced(): Promise<number | undefined> {
		for (let i = 0; i < 50 && !this.settled; i++) {
			await new Promise(resolve => setTimeout(resolve, 20));
		}
		return this.syncedVersion;
	}

	/** 지금까지 입력한 내용이 문서에 반영된 뒤 실행한다 */
	whenSettled(action: () => void): void {
		this.waiting.push(action);
		this.pump();
	}

	/** 편집기 내용이 바뀌었다. 사용자가 고친 것이면 true */
	changed(): boolean {
		if (!this.applying) {
			this.pump();
		}
		return !this.applying;
	}

	ack(msg: Extract<LinkToWebview, { type: 'linkAck' }>): void {
		const sent = this.inFlight;
		if (sent?.id !== msg.requestId) {
			return;
		}
		this.inFlight = undefined;
		if (msg.ok) {
			this.base = msg.version;
			this.baseText = sent.text;
			if (msg.text !== undefined) {
				this.merge(msg.text, msg.version);
			}
		} else if (msg.text === undefined || msg.version === this.base) {
			// 문서가 그대로인데 거부됐다. 바로 다시 보내면 끝없이 되풀이하므로 다음 입력 때 다시 시도한다
			this.waiting = [];
			this.notify('연결 파일에 편집을 적용하지 못했습니다. 입력한 내용은 이 탭에 남아 있습니다. 파일이 있는지, 읽기 전용이 아닌지 확인해 주세요.');
			return;
		} else {
			this.merge(msg.text, msg.version);
		}
		const next = this.pending;
		this.pending = undefined;
		if (next) {
			this.external(next.text, next.version);
		}
		if (this.settled && (!msg.ok || sent.newest !== sent.text)) {
			// 이미 합쳤거나 되돌린 입력을 확장이 나중에 되살리지 않게 한다
			this.post({ type: 'linkDraft', kind: this.kind, token: this.token, requestId: sent.id });
		}
		this.pump();
	}

	/** 확장이 보낸 문서 내용 */
	external(text: string, version: number): void {
		if (version <= this.base) {
			return;
		}
		if (this.inFlight) {
			if (version >= (this.pending?.version ?? 0)) {
				this.pending = { text, version };
			}
			return;
		}
		this.merge(text, version);
		this.pump();
	}

	private pump(): void {
		const text = this.view.state.doc.toString();
		const target = { kind: this.kind, token: this.token };
		if (this.inFlight) {
			if (text !== this.inFlight.newest) {
				this.inFlight.newest = text;
				this.post({ type: 'linkDraft', ...target, requestId: this.inFlight.id, text });
			}
			return;
		}
		if (text !== this.baseText) {
			this.inFlight = { id: ++lastRequestId, text, newest: text };
			this.post({ type: 'setLinkText', ...target, requestId: this.inFlight.id, version: this.base, base: this.baseText, text });
			return;
		}
		const ready = this.waiting;
		this.waiting = [];
		ready.forEach(action => action());
	}

	private merge(remoteText: string, version: number): void {
		const remote = toLf(remoteText);
		const { edit, conflict } = planMerge(this.baseText, this.view.state.doc.toString(), remote);
		this.base = version;
		this.baseText = remote;
		if (edit) {
			this.applying = true;
			try {
				this.view.dispatch({
					changes: { from: edit.start, to: edit.end, insert: edit.text },
					// 겹친 입력은 실행 취소로 되찾을 수 있게 기록에 남긴다
					annotations: conflict ? isolateHistory.of('full') : Transaction.addToHistory.of(false),
				});
			} finally {
				this.applying = false;
			}
		}
		if (conflict) {
			// 저장하면 밖의 내용이 저장되고, 연결을 해제하면 되돌릴 기록이 사라진다
			const cancelled = this.waiting.length > 0;
			this.waiting = [];
			this.notify('같은 위치가 밖에서 바뀌어 최신 내용으로 바꾸었습니다. 방금 입력한 내용은 Ctrl+Z로 되돌릴 수 있습니다.'
				+ (cancelled ? ' 기다리던 저장이나 연결 해제는 실행하지 않았습니다.' : ''));
		}
	}
}
