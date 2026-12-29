import { defineConfig } from '@vscode/test-cli';
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// 멀티 루트 동작을 보려고 빈 폴더 두 개짜리 작업 영역을 임시로 만든다. 파일은 각 테스트가 채운다.
const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'fnx-workspace-')));
for (const name of ['front', 'server']) {
	mkdirSync(path.join(root, name));
}
const workspace = path.join(root, 'multi.code-workspace');
writeFileSync(workspace, JSON.stringify({ folders: [{ path: 'front' }, { path: 'server' }], settings: {} }));
process.on('exit', () => rmSync(root, { recursive: true, force: true }));

export default defineConfig({
	files: readdirSync(new URL('./src/test/vscode/', import.meta.url))
		.filter(name => name.endsWith('.test.ts'))
		.map(name => `out/test/vscode/${name.replace(/\.ts$/, '.js')}`),
	workspaceFolder: workspace,
});
