import typescriptEslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

/** 폴더별 금지 import: vscode 모듈, 다른 계층 폴더(상대 경로), node: 내장 모듈 */
function layers(rules) {
	return Object.entries(rules).map(([files, { vscode, dirs, node, why }]) => ({
		files: [files],
		rules: {
			'no-restricted-imports': ['error', {
				paths: vscode ? [{ name: 'vscode', message: why }] : [],
				patterns: [
					{ regex: `^(\\.\\./)+(${dirs.join('|')})/`, message: why },
					...node ? [{ regex: '^node:', message: why }] : [],
				],
			}],
		},
	}));
}

export default [{
	ignores: ['src/test/fixtures/**/*.mjs'],
}, {
	files: ['**/*.ts', '**/*.tsx'],
	plugins: {
		'@typescript-eslint': typescriptEslint.plugin,
	},
	languageOptions: {
		parser: typescriptEslint.parser,
		ecmaVersion: 2022,
		sourceType: 'module',
		parserOptions: {
			projectService: true,
			tsconfigRootDir: import.meta.dirname,
		},
	},
	rules: {
		'@typescript-eslint/naming-convention': ['warn', {
			selector: 'import',
			format: ['camelCase', 'PascalCase'],
		}],
		curly: 'warn',
		eqeqeq: 'warn',
		'no-throw-literal': 'warn',
		semi: 'warn',
		'@typescript-eslint/no-floating-promises': 'error',
		'@typescript-eslint/no-misused-promises': 'error',
	},
}, ...layers({
	'src/core/**': { vscode: true, dirs: ['vscode', 'project', 'webview'], node: true, why: 'core는 VS Code·UI·설치본 읽기에 의존하지 않는 순수 규칙이다' },
	'src/project/**': { vscode: true, dirs: ['vscode', 'webview'], why: 'project는 VS Code API 없이 설치본·프로젝트 파일만 읽는다' },
	'src/vscode/**': { dirs: ['webview'], why: '확장 호스트는 웹뷰 코드를 불러오지 않는다' },
	'src/webview/**': { vscode: true, dirs: ['vscode', 'project'], node: true, why: '웹뷰는 브라우저 번들이라 확장 호스트 코드를 불러오지 않는다' },
}), {
	files: ['src/webview/**/*.tsx', 'src/webview/**/*.ts'],
	plugins: {
		'react-hooks': reactHooks,
	},
	rules: {
		'react-hooks/rules-of-hooks': 'error',
		'react-hooks/exhaustive-deps': 'error',
	},
}];
