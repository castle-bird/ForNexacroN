import { autocompletion } from '@codemirror/autocomplete';
import { javascript } from '@codemirror/lang-javascript';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import type { Extension } from '@codemirror/state';
import { hoverTooltip } from '@codemirror/view';
import type { SdkMetaIndex } from '../../core/metainfoTypes';
import type { IncludedScriptInfo, JsVersion, ToExtension } from '../../core/protocol';
import { scriptCompletions } from '../../core/scriptCompletion';
import { scriptHover, scriptSignature } from '../../core/scriptHelp';
import type { ScriptScope } from '../../core/scriptScope';
import { lintXscript, preprocessXscript } from '../../core/xscript';
import { helpDom } from './helpDom';
import { signatureHelp } from './signatureHelp';
import { transactionLinks } from './transactionLinks';

export function scriptExtensions(
	getMeta: () => SdkMetaIndex | undefined,
	getIncludes: () => readonly IncludedScriptInfo[],
	getFormXml: () => string | undefined,
	getJsVersion: () => JsVersion,
	post: (msg: ToExtension) => void,
): Extension[] {
	const scope = (): ScriptScope => ({ meta: getMeta(), includes: getIncludes(), formXml: getFormXml() });
	return [
		javascript({ typescript: true }),
		transactionLinks(post),
		lintGutter(),
		signatureHelp((view, pos) => scriptSignature(view.state.doc.toString(), pos, scope()),
			(_, text) => Object.assign(document.createElement('div'), { className: 'ws-doc-desc', textContent: text })),
		linter((view) => {
			const code = view.state.doc.toString();
			const pre = preprocessXscript(code);
			const issues = lintXscript(code, getJsVersion(), pre);
			const diags: Diagnostic[] = issues.map(issue => ({
				from: issue.from,
				to: Math.max(issue.to, issue.from),
				severity: issue.severity,
				message: issue.message,
			}));
			const includeMap = new Map(getIncludes().map(i => [i.specifier, i]));
			for (const inc of pre.includes) {
				const info = includeMap.get(inc.specifier);
				if (info && !info.resolvedPath) {
					diags.push({
						from: inc.specStart,
						to: inc.specEnd,
						severity: 'warning',
						message: `include 대상 파일을 프로젝트에서 찾지 못했습니다: ${inc.specifier}`,
					});
				}
			}
			return diags;
		}, { delay: 250 }),
		autocompletion({
			activateOnTyping: true,
			activateOnTypingDelay: 0,
			override: [context => scriptCompletions(context.state.doc.toString(), context.pos, scope(), context.explicit) ?? null],
		}),
		hoverTooltip((view, pos) => {
			const help = scriptHover(view.state.doc.toString(), pos, scope());
			return help ? { pos: help.from, end: help.to, above: true, create: () => ({ dom: helpDom(help) }) } : null;
		}),
	];
}
