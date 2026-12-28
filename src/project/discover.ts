import { execFile } from 'node:child_process';
import { access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { stripBom } from '../core/xfdl';

export interface DiscoveredSdk {
	sdkPath: string;
	nexacrolibPath: string;
	generatePath: string;
	version: string;
}

export interface DiscoveredInstall {
	toolsPath?: string;
	deployExePath?: string;
	sdks: DiscoveredSdk[];
	selectedSdk?: DiscoveredSdk;
}

const REG_UNINSTALL_KEYS = [
	'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
	'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
	'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
];

const DEFAULT_BASE_DIRS = [
	'C:\\Program Files\\TOBESOFT\\Nexacro N',
	'C:\\Program Files (x86)\\TOBESOFT\\Nexacro N',
];

/**
 * Windows Uninstall 레지스트리 → 기본 `Program Files`/`Program Files (x86)` 순으로
 * Nexacro N Tools(`nexacrodeploy.exe`)와 SDK(`nexacrolib` + `generate`)를 탐색한다.
 * 비-Windows 환경에서는 오류 없이 빈 결과를 반환한다.
 */
export async function discoverNexacroInstall(preferredSdkVersion?: string): Promise<DiscoveredInstall> {
	const candidateBases = new Set<string>();
	if (process.platform === 'win32') {
		for (const regDir of await queryWindowsUninstallLocations()) {
			candidateBases.add(regDir);
		}
		for (const def of DEFAULT_BASE_DIRS) {
			candidateBases.add(def);
		}
	}

	let toolsPath: string | undefined;
	let deployExePath: string | undefined;
	const sdkMap = new Map<string, DiscoveredSdk>();

	for (const base of candidateBases) {
		const toolsCandidate = await resolveToolsDir(base);
		if (toolsCandidate && !deployExePath) {
			toolsPath = toolsCandidate.toolsPath;
			deployExePath = toolsCandidate.deployExePath;
		}
		for (const sdk of await resolveSdkDirs(base)) {
			sdkMap.set(sdk.sdkPath.toLowerCase(), sdk);
		}
	}

	const sdks = [...sdkMap.values()].sort((a, b) => compareVersionDesc(a.version, b.version));
	const selectedSdk = pickPreferredSdk(sdks, preferredSdkVersion);
	return { toolsPath, deployExePath, sdks, selectedSdk };
}

/** 사용자가 직접 지정한 경로에서 Tools 또는 SDK 유효성을 검증한다. */
export async function validateToolsPath(dirOrExe: string): Promise<{ toolsPath: string; deployExePath: string } | undefined> {
	const resolved = path.resolve(dirOrExe);
	if (resolved.toLowerCase().endsWith('nexacrodeploy.exe')) {
		if (await fileExists(resolved)) {
			return { toolsPath: path.dirname(resolved), deployExePath: resolved };
		}
		return undefined;
	}
	return resolveToolsDir(resolved);
}

/** 사용자가 직접 지정한 SDK 경로에서 `nexacrolib`과 `generate`를 검증한다(복수 버전이면 최신순). */
export async function validateSdkPath(dir: string): Promise<DiscoveredSdk | undefined> {
	const list = (await resolveSdkDirs(path.resolve(dir))).sort((a, b) => compareVersionDesc(a.version, b.version));
	return list[0];
}

async function resolveToolsDir(base: string): Promise<{ toolsPath: string; deployExePath: string } | undefined> {
	const candidates = [
		base,
		path.join(base, 'Tools'),
	];
	for (const dir of candidates) {
		const exe = path.join(dir, 'nexacrodeploy.exe');
		if (await fileExists(exe)) {
			return { toolsPath: dir, deployExePath: exe };
		}
	}
	return undefined;
}

async function resolveSdkDirs(base: string): Promise<DiscoveredSdk[]> {
	const results: DiscoveredSdk[] = [];
	const direct = await inspectSingleSdkDir(base);
	if (direct) {
		results.push(direct);
	}
	const sdkParent = path.join(base, 'SDK');
	const entries = await readdir(sdkParent, { withFileTypes: true }).catch(() => undefined);
	if (entries) {
		for (const entry of entries) {
			if (!entry.isDirectory()) {
				continue;
			}
			const found = await inspectSingleSdkDir(path.join(sdkParent, entry.name));
			if (found) {
				results.push(found);
			}
		}
	}
	return results;
}

async function inspectSingleSdkDir(dir: string): Promise<DiscoveredSdk | undefined> {
	const nexacrolibPath = path.join(dir, 'nexacrolib');
	const generatePath = path.join(dir, 'generate');
	const manifestPath = path.join(nexacrolibPath, 'nexacrolib.json');
	if (!(await fileExists(manifestPath)) || !(await fileExists(generatePath))) {
		return undefined;
	}
	let version = path.basename(dir);
	try {
		const raw = stripBom(await readFile(manifestPath, 'utf8'));
		const parsed = JSON.parse(raw) as { version?: string; 'Nexacro N'?: { version?: string } };
		const ver = parsed.version ?? parsed['Nexacro N']?.version;
		if (typeof ver === 'string' && ver.trim()) {
			version = ver.trim();
		}
	} catch {
		// 버전 파싱 실패 시 폴더명 사용
	}
	return { sdkPath: dir, nexacrolibPath, generatePath, version };
}

async function queryWindowsUninstallLocations(): Promise<string[]> {
	const found = new Set<string>();
	for (const key of REG_UNINSTALL_KEYS) {
		const out = await runRegQuery(key);
		if (!out) {
			continue;
		}
		const blocks = out.split(/\r?\n\r?\n/);
		for (const block of blocks) {
			if (!/nexacro\s*n|tobesoft/i.test(block)) {
				continue;
			}
			const match = block.match(/^\s*InstallLocation\s+REG_\w+\s+(.+)$/mi);
			if (match) {
				const loc = match[1].trim().replace(/[\\/]+$/, '');
				if (loc) {
					found.add(loc);
					found.add(path.dirname(loc));
				}
			}
		}
	}
	return [...found];
}

function runRegQuery(key: string): Promise<string> {
	return new Promise((resolve) => {
		execFile('reg.exe', ['query', key, '/s'], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (_error, stdout) => {
			resolve(stdout || '');
		});
	});
}

/** 후보 SDK 목록 중 프로젝트가 요구하는 `sdkversion`에 가장 맞는 항목을 고른다. */
export function pickPreferredSdk(sdks: readonly DiscoveredSdk[], preferred?: string): DiscoveredSdk | undefined {
	if (sdks.length === 0) {
		return undefined;
	}
	if (preferred && preferred.trim() && preferred.trim().toLowerCase() !== 'latest version') {
		const norm = preferred.trim();
		const exact = sdks.find(s => s.version === norm || s.version.startsWith(norm));
		if (exact) {
			return exact;
		}
	}
	return sdks[0];
}

function compareVersionDesc(a: string, b: string): number {
	const pa = a.split('.').map(n => Number.parseInt(n, 10) || 0);
	const pb = b.split('.').map(n => Number.parseInt(n, 10) || 0);
	const len = Math.max(pa.length, pb.length);
	for (let i = 0; i < len; i++) {
		const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
		if (diff !== 0) {
			return diff;
		}
	}
	return b.localeCompare(a);
}

async function fileExists(target: string): Promise<boolean> {
	try {
		await access(target);
		return true;
	} catch {
		return false;
	}
}
