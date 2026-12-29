import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import type { SdkMetaIndex } from '../../core/metainfoTypes';
import type { IncludedScriptInfo } from '../../core/protocol';
import { signatureHelp } from './signatureHelp';

export function scriptSignature(meta: () => SdkMetaIndex | undefined, includes: () => readonly IncludedScriptInfo[]) {
	return signatureHelp((view, pos) => {
		const state = view.state;
		let list: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1);
		while (list && list.name !== 'ArgList') { list = list.parent; }
		if (!list || list.from >= pos || (list.lastChild?.name === ')' && list.to <= pos)) { return; }
		const call = state.sliceDoc(Math.max(0, list.from - 160), list.from);
		const name = /([\w$]+)\s*$/.exec(call)?.[1];
		if (!name) { return; }
		const active = list.getChildren(',').filter(c => c.to <= pos).length;
		const fn = includes().flatMap(i => i.symbols).find(s => s.name === name);
		const objects = meta()?.objects ?? {};
		const owner = /(\w+)\.\w+\s*$/.exec(call)?.[1];
		const preferred = objects['nexacro.' + (owner === 'this' ? 'Form' : owner === 'nexacro' ? 'NexacroAPI' : owner)];
		let method = preferred?.methods.find(m => m.name === name);
		if (!fn && !method) {
			for (const obj of Object.values(objects)) {
				method = obj.methods.find(m => m.name === name);
				if (method) { break; }
			}
		}
		if (!fn && !method) { return; }
		const names = fn?.params ?? method!.args.map(a => a.name);
		const label = (!fn && method?.syntax) || name + '(' + names.join(', ') + ')';
		let start = label.indexOf('(') + 1;
		const fields = names.length ? names : label.slice(start, label.lastIndexOf(')')).split(',').map(a => a.trim());
		const params = fields.map((arg): [number, number] => {
			const from = label.indexOf(arg, start);
			if (from < 0) { return [0, 0]; }
			start = from + arg.length;
			return [from, start];
		});
		return { label, params, active, count: 1, index: 1, doc: fn?.doc ?? method?.description,
			paramDoc: fn ? undefined : method?.args[active]?.description };
	}, (_, text) => Object.assign(document.createElement('div'), { className: 'ws-doc-desc', textContent: text }));
}
