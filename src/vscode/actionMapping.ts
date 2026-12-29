import path from 'node:path';
import * as vscode from 'vscode';
import { datasetScore, matchAction, parseMappings, serverDatasets, transactionPath, type ActionMapping } from '../core/actionMapping';
import type { LinkToExtension } from '../core/links';
import { mapLimit } from '../project/backendFiles';
import { backendFiles, cachedReader, clearBackendFiles } from './backendFiles';

export type OpenTransaction = Extract<LinkToExtension, { type: 'openTransaction' }>;
interface Handler extends ActionMapping { file: string }

const mappingsIn = cachedReader(text => text.includes('Mapping') ? parseMappings(text) : []);

/** transaction URL에 맞는 Controller 메서드. 경로가 가장 잘 맞는 것만, Dataset 이름이 많이 겹치는 순서로 */
export async function findHandlers(request: OpenTransaction, serviceUrl?: string): Promise<Handler[]> {
	const action = transactionPath(request.url, serviceUrl);
	const scan = async () => {
		const files = (await backendFiles()).filter(file => file.toLowerCase().endsWith('.java'));
		const found = (await mapLimit(files, 32, async file => (await mappingsIn(file).catch(() => []))
			.map(mapping => ({ file, ...mapping, score: matchAction(action, mapping.path) }))
			.filter(hit => hit.score > 0))).flat();
		const best = Math.max(0, ...found.map(hit => hit.score));
		return found.filter(hit => hit.score === best);
	};
	let found = await scan();
	if (!found.length) {
		// 파일 감시 알림보다 먼저 눌렀을 수 있다
		clearBackendFiles();
		found = await scan();
	}
	const inputs = serverDatasets(request.inDatasets, 'in');
	const outputs = serverDatasets(request.outDatasets, 'out');
	return found.sort((a, b) => datasetScore(b, inputs, outputs) - datasetScore(a, inputs, outputs) || a.file.localeCompare(b.file));
}

/** 연결 탭 파일이면 reveal이 그 탭에서 보여 주고 true를 돌려준다. 아니면 VS Code 편집기로 연다 */
export async function openTransaction(
	request: OpenTransaction,
	serviceUrl: string | undefined,
	reveal: (uri: vscode.Uri, range: vscode.Range) => Promise<boolean>,
	notify: (message: string) => void,
): Promise<void> {
	const found = await vscode.window.withProgress(
		{ location: vscode.ProgressLocation.Window, title: 'Controller를 찾는 중입니다' },
		() => findHandlers(request, serviceUrl),
	);
	if (!found.length) {
		notify(`요청 URL "${request.url}"에 맞는 Controller 매핑을 찾지 못했습니다. 백엔드 소스가 작업 영역 밖에 있으면 for-nexacro-n.backendRoots 설정에 추가해 주세요.`);
		return;
	}
	const target = found.length === 1 ? found[0] : (await vscode.window.showQuickPick(found.map(handler => ({
		label: `${handler.className}.${handler.method}`,
		description: `${handler.verbs.join('·') || '모든 메서드'} ${handler.path}`,
		detail: vscode.workspace.asRelativePath(handler.file) + (handler.inputs.length ? ` · ${handler.inputs.join(', ')}` : ''),
		handler,
	})), { title: `요청 URL ${request.url}`, placeHolder: '열 Controller 메서드를 선택해 주세요.' }))?.handler;
	if (!target) {
		return;
	}
	const uri = vscode.Uri.file(path.normalize(target.file));
	const range = new vscode.Range(target.line, target.ch, target.line, target.ch + target.method.length);
	if (!await reveal(uri, range)) {
		await vscode.window.showTextDocument(uri, { selection: range, preview: false });
	}
}
