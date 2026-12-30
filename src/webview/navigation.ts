import { useEffect } from 'react';
import { analyzeFormCalls } from '../core/calls';
import { locate, scriptDefinition, sourceDefinition, type Definition } from '../core/definition';
import { extractScriptBlock } from '../core/xfdl';
import { scriptEditor, sourceEditor } from './editor/handles';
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

function openDefinition(xml: string, script: string, target?: Definition) {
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
	}
	return Boolean(found);
}

export function openFromSource(xml: string, position: number) {
	return openDefinition(xml, extractScriptBlock(xml)?.text ?? '', sourceDefinition(xml, position));
}

export function openFromScript(script: string, position: number) {
	const xml = (currentText(useEditorStore.getState()) ?? '').replace(/\r\n/g, '\n');
	return openDefinition(xml, script, scriptDefinition(script, position));
}
