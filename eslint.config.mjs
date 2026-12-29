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

/** 빈 줄과 주석을 뺀 줄 수. 넘으면 책임을 나눠 새 파일로 옮긴다 */
const maxLines = max => ({ 'max-lines': ['error', { max, skipBlankLines: true, skipComments: true }] });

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
		'no-restricted-syntax': ['error', {
			selector: 'JSXOpeningElement[name.name="input"]:not(:has(JSXAttribute[name.name="type"][value.value="color"])) > JSXAttribute[name.name="defaultValue"]',
			message: '한 줄 입력칸은 값의 줄바꿈을 지운다. ValueCell이나 datasetCell의 CellInput을 쓴다',
		}],
	},
}, {
	// 줄바꿈이 있는 값을 읽기 전용으로 막는 입력칸
	files: ['src/webview/ui/datasetCell.tsx', 'src/webview/design/captionInput.tsx'],
	rules: { 'no-restricted-syntax': 'off' },
}, {
	files: ['src/**/*.ts', 'src/**/*.tsx', 'scripts/**/*.mjs'],
	rules: maxLines(350),
}, ...Object.entries({
	// 기준을 만들기 전부터 큰 파일. 지금보다 커질 수 없고, 나누면 여기서 지운다
	'src/vscode/links.ts': 505,
	'src/vscode/screenSession.ts': 450,
	'src/project/metainfo.ts': 405,
	'src/webview/editor/changes.ts': 610,
	'src/test/vscode/links.test.ts': 475,
}).map(([file, max]) => ({ files: [file], rules: maxLines(max) }))];
