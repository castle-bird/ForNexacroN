import { createRef } from 'react';
import type { CodeEditorHandle } from './codeEditor';

/** The Source and Script editors stay mounted, so any panel can edit or reveal through them. */
export const sourceEditor = createRef<CodeEditorHandle>();
export const scriptEditor = createRef<CodeEditorHandle>();
