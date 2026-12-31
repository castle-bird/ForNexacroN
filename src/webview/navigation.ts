import { useEffect } from 'react';
import { analyzeFormCalls } from '../core/calls';
import { locate, scriptDefinition, sourceDefinition, type Definition } from '../core/definition';
import { extractScriptBlock } from '../core/xfdl';
import { scriptEditor, sourceEditor } from './editor/handles';
import { jumped } from './editor/jumps';
import { post } from './host';
import { currentText, useEditorStore } from './store';

export function openFile(specifier: string, line?: number) {
	post({ type: 'openInclude', specifier, line });
}

export function showSource(xml: string, offset: number, end?: number) {
	useEditorStore.getState().setActiveTab('source');
	// The editor can only scroll once its panel is visible.
	requestAnimationFrame(() => sourceEditor.current?.reveal(xml, offset, end));
}

/** Opens Script at the cursor once the editor has received the new code. */
export function showScript(jump: { script: string; cursor: number }) {
	useEditorStore.setState({ jump });
}

export function useScriptJump() {
	const jump = useEditorStore(state => state.jump);
	const script = useEditorStore(state => state.doc?.scriptText);
	useEffect(() => {
		if (!jump || script?.replace(/\r\n/g, '\n') !== jump.script) {
			return;
		}
		useEditorStore.getState().setActiveTab('script');
		const frame = requestAnimationFrame(() => {
			scriptEditor.current?.reveal(jump.script, jump.cursor);
			useEditorStore.setState({ jump: undefined });
		});
		return () => cancelAnimationFrame(frame);
	}, [script, jump]);
}

const sourceText = () => (currentText(useEditorStore.getState()) ?? '').replace(/\r\n/g, '\n');
const scriptText = () => (useEditorStore.getState().doc?.scriptText ?? '').replace(/\r\n/g, '\n');

/** A jump inside one editor is a step of the back and forward buttons. A jump to another tab already is one. */
function recordJump(tab: 'source' | 'script', from: number, to: number) {
	// The text may have changed since, so the place is looked up in the text of that moment.
	const place = (offset: number) => () => {
		if (tab === 'script') {
			const script = scriptText();
			showScript({ script, cursor: Math.min(offset, script.length) });
		} else {
			const xml = sourceText();
			showSource(xml, Math.min(offset, xml.length));
		}
	};
	jumped(place(from), place(to));
}

function openDefinition(xml: string, script: string, from: { tab: 'source' | 'script'; position: number }, target?: Definition) {
	if (!target) {
		return false;
	}
	if ('uri' in target) {
		openFile(target.uri);
		return true;
	}
	const own = analyzeFormCalls(script).symbols.find(symbol => symbol.name === target.path);
	if (own) {
		showScript({ script, cursor: own.start });
		if (from.tab === 'script') {
			recordJump('script', from.position, own.start);
		}
		return true;
	}
	const { includes, setSelected, setActiveTab } = useEditorStore.getState();
	for (const file of includes) {
		const symbol = file.symbols.find(entry => entry.name === target.path);
		if (symbol) {
			openFile(file.specifier, symbol.line);
			return true;
		}
	}
	const found = locate(xml, target.path);
	if (found?.key) {
		setSelected([found.key]);
		setActiveTab('design');
	} else if (found) {
		showSource(xml, found.start);
		if (from.tab === 'source') {
			recordJump('source', from.position, found.start);
		}
	}
	return Boolean(found);
}

export function openFromSource(xml: string, position: number) {
	return openDefinition(xml, extractScriptBlock(xml)?.text ?? '', { tab: 'source', position }, sourceDefinition(xml, position));
}

export function openFromScript(script: string, position: number) {
	return openDefinition(sourceText(), script, { tab: 'script', position }, scriptDefinition(script, position));
}
