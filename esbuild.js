const esbuild = require('esbuild');
const fs = require('node:fs');
const path = require('node:path');

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

let building = 0;

const esbuildProblemMatcherPlugin = {
	name: 'esbuild-problem-matcher',
	setup(build) {
		build.onStart(() => {
			if (building++ === 0) {
				console.log('[watch] build started');
			}
		});
		build.onEnd((result) => {
			result.errors.forEach(({ text, location }) => {
				console.error(`✘ [ERROR] ${text}`);
				if (location) {
					console.error(`    ${location.file}:${location.line}:${location.column}:`);
				}
			});
			if (--building === 0) {
				console.log('[watch] build finished');
			}
		});
	},
};

async function main() {
	if (production) {
		fs.rmSync('dist', { recursive: true, force: true });
	} else {
		fs.rmSync(path.join('dist', 'chunks'), { recursive: true, force: true });
	}
	const common = {
		bundle: true,
		minify: production,
		sourcemap: !production,
		sourcesContent: false,
		logLevel: 'silent',
		plugins: [esbuildProblemMatcherPlugin],
		metafile: production,
	};
	const contexts = await Promise.all([
		esbuild.context({
			...common,
			entryPoints: ['src/extension.ts'],
			format: 'cjs',
			platform: 'node',
			outfile: 'dist/extension.js',
			external: ['vscode'],
			alias: { 'jsonc-parser': 'jsonc-parser/lib/esm/main.js' },
		}),
		esbuild.context({
			...common,
			entryPoints: { webview: 'src/webview/main.tsx', panel: 'src/webview/panel.tsx' },
			format: 'esm',
			splitting: true,
			platform: 'browser',
			jsx: 'automatic',
			loader: { '.ttf': 'file', '.svg': 'dataurl' },
			outdir: 'dist',
			chunkNames: 'chunks/[name]-[hash]',
		}),
	]);
	if (watch) {
		await Promise.all(contexts.map(ctx => ctx.watch()));
	} else {
		const results = await Promise.all(contexts.map(async ctx => {
			const result = await ctx.rebuild();
			await ctx.dispose();
			return result;
		}));
		if (production) {
			writeNotices(results.flatMap(r => Object.keys(r.metafile.inputs)));
		}
	}
}

function writeNotices(inputs) {
	const dirs = [...new Set(inputs.map(p => p.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1]).filter(Boolean))];
	const sections = dirs.map(dir => {
		const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
		const texts = fs.readdirSync(dir).filter(f => /^licen[cs]e/i.test(f)).map(f => fs.readFileSync(path.join(dir, f), 'utf8').trim());
		return {
			key: `${pkg.name}@${pkg.version}`,
			text: `${pkg.name}@${pkg.version} (${pkg.license ?? 'license field 없음'})\n\n${texts.join('\n\n') || '(라이선스 파일 없음)'}`,
		};
	}).sort((a, b) => a.key.localeCompare(b.key)).map(x => x.text);
	fs.writeFileSync(
		path.join('dist', 'THIRD-PARTY-NOTICES.txt'),
		`이 확장에 번들된 서드파티 소프트웨어와 라이선스 (${sections.length}개)\n\n` + sections.join(`\n\n${'-'.repeat(72)}\n\n`) + '\n',
	);
	console.log(`[notices] ${sections.length} packages`);
}

main().catch(e => {
	console.error(e);
	process.exit(1);
});
