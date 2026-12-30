import { rm } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import type { TransactionWrapperConfig } from '../core/calls';
import type { JsVersion } from '../core/protocol';
import {
	discoverNexacroInstall,
	pickPreferredSdk,
	validateSdkPath,
	validateToolsPath,
	type DiscoveredInstall,
	type DiscoveredSdk,
} from '../project/discover';
import { findProjectRoots, type ProjectRootInfo } from '../project/xprj';

const STATE_DISCOVERED = 'for-nexacro-n.discoveredInstall';
const STATE_PROJECT_PICK = 'for-nexacro-n.projectPick:';
const STATE_PANEL_PROJECT = 'for-nexacro-n.panelProject';

export interface ResolvedInstall {
	toolsPath?: string;
	deployExePath?: string;
	sdk?: DiscoveredSdk;
}

export interface EditorSettings {
	metaLanguage: 'KOR' | 'ENG' | 'JPN';
	jsVersion: JsVersion;
	transactionWrappers: TransactionWrapperConfig[];
}

export function getMetaCacheDir(context: vscode.ExtensionContext): string {
	return path.join(context.globalStorageUri.fsPath, 'meta-cache');
}

export function getEditorSettings(uri?: vscode.Uri): EditorSettings {
	const cfg = vscode.workspace.getConfiguration('for-nexacro-n', uri);
	const rawLang = cfg.get<string>('metaLanguage', 'KOR');
	const metaLanguage: 'KOR' | 'ENG' | 'JPN' = rawLang === 'ENG' || rawLang === 'JPN' ? rawLang : 'KOR';
	const rawJs = cfg.get<string>('jsVersion', 'es2015');
	const jsVersion: JsVersion = rawJs === 'es5' ? 'es5' : 'es2015';
	const rawWrappers = cfg.get<TransactionWrapperConfig[]>('transactionWrappers', []);
	const transactionWrappers = Array.isArray(rawWrappers) ? rawWrappers : [];
	return { metaLanguage, jsVersion, transactionWrappers };
}

/** 사용자 설정 → 캐시된 탐색 결과 → 자동 탐색 순으로 Tools 및 SDK 경로를 해석한다. */
export async function resolveInstall(
	context: vscode.ExtensionContext,
	uri?: vscode.Uri,
	preferredSdkVersion?: string,
	forceRediscover = false,
): Promise<ResolvedInstall> {
	const cfg = vscode.workspace.getConfiguration('for-nexacro-n', uri);
	const customTools = cfg.get<string>('toolsPath', '').trim();
	const customSdk = cfg.get<string>('sdkPath', '').trim();

	let tools = customTools ? await validateToolsPath(customTools) : undefined;
	let sdk = customSdk ? await validateSdkPath(customSdk) : undefined;

	if (!tools || !sdk) {
		const cached = !forceRediscover ? context.globalState.get<DiscoveredInstall>(STATE_DISCOVERED) : undefined;
		if (cached) {
			if (!tools && cached.toolsPath) {
				tools = await validateToolsPath(cached.toolsPath);
			}
			if (!sdk) {
				const rawCandidates = cached.sdks?.length
					? cached.sdks
					: cached.selectedSdk ? [cached.selectedSdk] : [];
				const verifiedSdks: DiscoveredSdk[] = [];
				for (const item of rawCandidates) {
					const ok = await validateSdkPath(item.sdkPath);
					if (ok) {
						verifiedSdks.push(ok);
					}
				}
				sdk = pickPreferredSdk(verifiedSdks, preferredSdkVersion);
			}
		}
		if (!tools || !sdk) {
			const discovered = await discoverNexacroInstall(preferredSdkVersion);
			await context.globalState.update(STATE_DISCOVERED, discovered);
			if (!tools && discovered.toolsPath && discovered.deployExePath) {
				tools = { toolsPath: discovered.toolsPath, deployExePath: discovered.deployExePath };
			}
			if (!sdk) {
				sdk = pickPreferredSdk(discovered.sdks, preferredSdkVersion) ?? discovered.selectedSdk;
			}
		}
	}

	return {
		toolsPath: tools?.toolsPath,
		deployExePath: tools?.deployExePath,
		sdk,
	};
}

/** 작업 영역 안과 `filePath` 위쪽 폴더에서 찾은 모든 `.xprj` */
export async function listProjectRoots(filePath?: string): Promise<ProjectRootInfo[]> {
	const [found, own] = await Promise.all([
		vscode.workspace.findFiles('**/*.xprj', '**/{node_modules,.git}/**', 100),
		filePath ? findProjectRoots(filePath) : [],
	]);
	const roots = new Map(own.map(root => [root.xprjPath.toLowerCase(), root]));
	for (const { scheme, fsPath } of found) {
		if (scheme === 'file' && !roots.has(fsPath.toLowerCase())) {
			roots.set(fsPath.toLowerCase(), { rootDir: path.dirname(fsPath), xprjPath: fsPath });
		}
	}
	return [...roots.values()].sort((a, b) => a.xprjPath.localeCompare(b.xprjPath));
}

/** 사이드바에서 고른 프로젝트. 고른 적이 없으면 `filePath`가 속한 프로젝트, 그것도 없으면 첫 번째 */
export async function selectedProjectRoot(
	context: vscode.ExtensionContext,
	roots: readonly ProjectRootInfo[],
	filePath?: string,
): Promise<ProjectRootInfo | undefined> {
	const remembered = context.workspaceState.get<string>(STATE_PANEL_PROJECT);
	return roots.find(root => root.xprjPath === remembered)
		?? (filePath ? await pickProjectRoot(context, filePath, false) : undefined)
		?? roots[0];
}

export async function rememberProjectRoot(context: vscode.ExtensionContext, xprjPath: string): Promise<void> {
	await context.workspaceState.update(STATE_PANEL_PROJECT, xprjPath);
	await context.workspaceState.update(STATE_PROJECT_PICK + path.dirname(xprjPath).toLowerCase(), xprjPath);
}

/** 같은 폴더에 `.xprj`가 여럿일 때 사용자가 고른 프로젝트를 `workspaceState`에 기억한다. */
export async function pickProjectRoot(
	context: vscode.ExtensionContext,
	filePath: string,
	/** false면 묻지 않고 첫 번째 프로젝트를 쓴다 */
	ask = true,
): Promise<ProjectRootInfo | undefined> {
	const roots = await findProjectRoots(filePath);
	if (roots.length === 0) {
		return undefined;
	}
	if (roots.length === 1) {
		return roots[0];
	}
	const key = STATE_PROJECT_PICK + roots[0].rootDir.toLowerCase();
	const remembered = context.workspaceState.get<string>(key);
	const matched = remembered ? roots.find(r => r.xprjPath === remembered) : undefined;
	if (matched || !ask) {
		return matched ?? roots[0];
	}
	const picked = await vscode.window.showQuickPick(
		roots.map(r => ({ label: path.basename(r.xprjPath), description: r.rootDir, root: r })),
		{ placeHolder: '이 화면이 속한 Nexacro N 프로젝트(.xprj)를 선택해 주세요.' },
	);
	if (!picked) {
		return roots[0];
	}
	await context.workspaceState.update(key, picked.root.xprjPath);
	return picked.root;
}

export function registerSetupCommands(
	context: vscode.ExtensionContext,
	onSetupChanged: () => void,
): void {
	context.subscriptions.push(
		vscode.commands.registerCommand('for-nexacro-n.setup', async () => {
			const current = await resolveInstall(context);
			const choice = await vscode.window.showQuickPick([
				{
					id: 'sdk',
					label: '$(folder-library) Nexacro N SDK 폴더 지정',
					description: current.sdk ? `${current.sdk.version} (${current.sdk.sdkPath})` : '미지정',
				},
				{
					id: 'tools',
					label: '$(tools) Nexacro N Tools 폴더 지정',
					description: current.toolsPath ?? '미지정',
				},
				{
					id: 'rediscover',
					label: '$(refresh) 로컬 설치본 다시 탐색',
					description: 'Windows Uninstall 레지스트리 및 기본 경로 재탐색',
				},
				{
					id: 'clearCache',
					label: '$(trash) SDK 메타정보 캐시 초기화',
					description: getMetaCacheDir(context),
				},
			], { placeHolder: 'ForNexacroN 환경 설정' });

			if (!choice) {
				return;
			}
			const cfg = vscode.workspace.getConfiguration('for-nexacro-n');
			if (choice.id === 'sdk') {
				const selected = await vscode.window.showOpenDialog({
					canSelectFiles: false,
					canSelectFolders: true,
					canSelectMany: false,
					openLabel: 'SDK 폴더 선택',
				});
				if (!selected?.[0]) {
					return;
				}
				const valid = await validateSdkPath(selected[0].fsPath);
				if (!valid) {
					void vscode.window.showWarningMessage('선택한 폴더에서 nexacrolib/nexacrolib.json과 generate 폴더를 찾지 못했습니다.');
					return;
				}
				await cfg.update('sdkPath', valid.sdkPath, vscode.ConfigurationTarget.Global);
				void vscode.window.showInformationMessage(`Nexacro N SDK(${valid.version})를 설정했습니다.`);
				onSetupChanged();
			} else if (choice.id === 'tools') {
				const selected = await vscode.window.showOpenDialog({
					canSelectFiles: false,
					canSelectFolders: true,
					canSelectMany: false,
					openLabel: 'Tools 폴더 선택',
				});
				if (!selected?.[0]) {
					return;
				}
				const valid = await validateToolsPath(selected[0].fsPath);
				if (!valid) {
					void vscode.window.showWarningMessage('선택한 폴더에서 nexacrodeploy.exe를 찾지 못했습니다.');
					return;
				}
				await cfg.update('toolsPath', valid.toolsPath, vscode.ConfigurationTarget.Global);
				void vscode.window.showInformationMessage('Nexacro N Tools 경로를 설정했습니다.');
				onSetupChanged();
			} else if (choice.id === 'rediscover') {
				const found = await resolveInstall(context, undefined, undefined, true);
				void vscode.window.showInformationMessage(
					`탐색 완료 — SDK: ${found.sdk ? found.sdk.version : '없음'}, Tools: ${found.deployExePath ? '확인됨' : '없음'}`,
				);
				onSetupChanged();
			} else if (choice.id === 'clearCache') {
				await vscode.commands.executeCommand('for-nexacro-n.clearMetaCache');
			}
		}),
		vscode.commands.registerCommand('for-nexacro-n.clearMetaCache', async () => {
			await rm(getMetaCacheDir(context), { recursive: true, force: true });
			void vscode.window.showInformationMessage('SDK 메타정보 캐시를 초기화했습니다.');
			onSetupChanged();
		}),
	);
}
