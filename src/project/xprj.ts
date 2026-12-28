import { execFile } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import path from 'node:path';

export interface ProjectRootInfo {
	rootDir: string;
	xprjPath: string;
}

/** 주어진 파일 경로에서 상위로 올라가며 가장 가까운 `.xprj` 프로젝트 루트를 찾는다. */
export async function findProjectRoot(filePath: string): Promise<ProjectRootInfo | undefined> {
	let dir = path.dirname(path.resolve(filePath));
	while (true) {
		const entries = await readdir(dir, { withFileTypes: true }).catch(() => undefined);
		const xprj = entries
			?.filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.xprj'))
			.map(entry => entry.name)
			.sort()[0];
		if (xprj) {
			return { rootDir: dir, xprjPath: path.join(dir, xprj) };
		}
		const parent = path.dirname(dir);
		if (parent === dir) {
			return undefined;
		}
		dir = parent;
	}
}

export interface DeployRunResult {
	exitCode: number;
	stdout: string;
	stderr: string;
}

/** `nexacrodeploy.exe` 또는 테스트용 스텁 프로세스를 실행한다. */
export function runDeployCommand(executable: string, args: readonly string[], cwd?: string): Promise<DeployRunResult> {
	return new Promise((resolve, reject) => {
		execFile(executable, [...args], { cwd, windowsHide: true }, (error, stdout, stderr) => {
			if (error && typeof error.code !== 'number') {
				reject(error);
				return;
			}
			resolve({
				exitCode: typeof error?.code === 'number' ? error.code : 0,
				stdout,
				stderr,
			});
		});
	});
}
