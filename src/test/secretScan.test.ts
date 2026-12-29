import assert from 'node:assert/strict';
// @ts-expect-error -- a plain script without types
import { findSecrets as scanner } from '../../scripts/secret-scan.mjs';

const findSecrets = scanner as (diff: string, local: { user: string; folder: string }) => string[];

suite('Pre-commit scan', () => {
	const scan = (...lines: string[]) => findSecrets(['+++ b/src/a.ts', '@@ -0,0 +5,9 @@', ...lines].join('\n'), { user: 'someone1', folder: 'D:\\work\\repos' });

	test('reports added personal data by place, without repeating it', () => {
		const slash = '\\';
		assert.deepEqual(scan('+ok', `+C:${slash}Users${slash}someone1${slash}x`, '+mail me@' + 'private.dev', '+d:/work/repos/x', '+ghp_' + 'a'.repeat(36)), [
			'src/a.ts:6: 개인 폴더 경로', 'src/a.ts:6: 이 PC의 계정명', 'src/a.ts:7: 이메일 주소', 'src/a.ts:8: 이 PC의 작업 폴더', 'src/a.ts:9: 토큰 또는 비밀 키',
		]);
	});

	test('accepts placeholders, public addresses, packages and removed lines', () => {
		assert.deepEqual(scan('+C:\\Users\\<name>', '+a@example.com', '+noreply@anthropic.com', '+react@19.3.0', '+"@codemirror/view"', '-me@' + 'private.dev'), []);
	});
});
