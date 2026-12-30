// 커밋 전 검사: 공개하면 안 되는 내용, 타입(호스트·웹뷰), lint(파일 크기 포함), knip, 단위 테스트. 실패한 것만 출력한다.
import { exec, execFileSync } from 'node:child_process';
import { userInfo } from 'node:os';
import path from 'node:path';
import { findSecrets } from './secret-scan.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const optional = (...args) => {
	try {
		return git(...args).trim();
	} catch {
		return '';
	}
};
const files = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split('\0').filter(Boolean);
const problems = [];

const root = git('rev-parse', '--show-toplevel').trim();
problems.push(...findSecrets(git('diff', '--cached', '-U0', '--no-color', '--no-ext-diff'), { user: userInfo().username, folder: path.dirname(root) }));

const maxBytes = 1_000_000; // 소스 저장소에 이보다 큰 파일은 대개 빌드 결과나 캡처다
for (const file of files) {
	if (Number(git('cat-file', '-s', ':' + file)) > maxBytes) {
		problems.push(`${file}: 1MB가 넘는 파일입니다.`);
	}
}
// 새 PC에서는 전역 설정의 개인 이메일로 커밋되기 쉽다. 기여자의 포크에는 적용하지 않는다
if (/castle-bird\/ForNexacroN/i.test(optional('remote', 'get-url', 'origin')) && !optional('config', 'user.email').endsWith('@users.noreply.github.com')) {
	problems.push('커밋 이메일이 GitHub noreply 주소가 아닙니다. git config --local user.email로 바꿔 주세요.');
}

const run = (name, command) => new Promise(resolve => {
	exec(command, { maxBuffer: 1 << 28 }, (error, stdout, stderr) => {
		if (error) {
			problems.push(`${name}\n${(stdout + stderr).split('\n').filter(line => !/^npm notice|✔/.test(line)).join('\n').trim()}`);
		}
		resolve();
	});
});
if (files.some(file => /\.(tsx?|mjs|js|json|css)$/.test(file))) {
	await Promise.all([
		run('타입 검사(호스트)', 'npx tsc --noEmit'),
		run('타입 검사(웹뷰)', 'npx tsc --noEmit -p src/webview'),
		run('lint', 'npx eslint --cache src scripts'),
		run('번들 빌드', 'node esbuild.js'),
		run('knip', 'npx knip'),
		run('단위 테스트', 'node scripts/test-unit.mjs'),
	]);
	if (optional('diff', '--name-only', '--', 'src', 'scripts')) {
		console.warn('[pre-commit] 스테이징하지 않은 변경도 함께 검사했습니다.');
	}
}

const sinceNotes = optional('log', '-1', '--format=%H', '--', 'CHANGELOG.md');
const waiting = sinceNotes && !files.includes('CHANGELOG.md') ? Number(optional('rev-list', '--count', `${sinceNotes}..HEAD`, '--', 'src')) : 0;
if (waiting >= 3) {
	console.warn(`[pre-commit] CHANGELOG.md 이후 코드 커밋이 ${waiting}개입니다. 작업을 마칠 때 CHANGELOG, 기능 설명, 로드맵을 갱신해 주세요.`);
}

if (problems.length) {
	console.error('[pre-commit] 커밋을 중단했습니다.\n\n' + problems.join('\n\n'));
	process.exitCode = 1;
}
