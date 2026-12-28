import { create } from 'zustand';
import type { DocumentPayload } from '../core/protocol';

interface EditorState {
	doc?: DocumentPayload;
	setDocument: (doc: DocumentPayload) => void;
}

export const useEditorStore = create<EditorState>(set => ({
	doc: undefined,
	setDocument: doc => set({ doc }),
}));
