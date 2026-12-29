import { useEffect, useRef, type ComponentProps, type KeyboardEvent } from 'react';
import { sourceEditor } from '../editor/handles';
import { isUndoRedo } from '../keys';
import { notify } from '../store';

/** How far a key moves in the table: rows, then columns. */
function step({ key, shiftKey, ctrlKey, metaKey, altKey }: KeyboardEvent): [number, number] | undefined {
	const back = shiftKey ? -1 : 1;
	return ctrlKey || metaKey || altKey ? undefined
		: ({ Enter: [back, 0], ArrowDown: [1, 0], ArrowUp: [-1, 0], Tab: [0, back] } as Record<string, [number, number]>)[key];
}

interface CellInputProps extends Omit<ComponentProps<'input'>, 'value'> {
	label: string;
	value: string;
	/** Only Source can change the value. */
	locked?: boolean;
	validate?: (value: string) => string | undefined;
	/** Writes the value to the source and tells whether it was accepted. */
	commit: (value: string) => boolean;
	/** Moves the focus. Returns false to leave the key to the browser. */
	move?: (rows: number, columns: number) => boolean;
	/** Replaces Tab in the last cell of a table. The value is not written yet. */
	append?: (value: string) => void;
}

/** A cell that is written when it loses the focus. Esc restores the value and returns to the window. */
export function CellInput({ label, value, locked, validate, commit, move, append, ...rest }: CellInputProps) {
	const input = useRef<HTMLInputElement>(null);
	const written = useRef(value);
	// A single-line input drops line breaks, so writing it would damage the source.
	const readOnly = locked || /[\r\n]/.test(value);

	useEffect(() => {
		written.current = value;
		input.current!.value = value;
	}, [value]);

	function write(draft: string) {
		const problem = draft === written.current || readOnly ? undefined : validate?.(draft);
		if (problem) {
			notify(problem, true);
			return false;
		}
		if (draft === written.current || readOnly) {
			return true;
		}
		const before = written.current;
		written.current = draft;
		if (!commit(draft)) {
			written.current = before;
			return false;
		}
		return true;
	}

	function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
		const { key, shiftKey, nativeEvent } = event;
		// The browser removed the line breaks from what the input shows.
		const draft = readOnly ? value : event.currentTarget.value;
		if (key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			event.currentTarget.value = written.current;
			event.currentTarget.closest('dialog')?.focus();
		} else if (isUndoRedo(nativeEvent) && draft === written.current) {
			// Nothing is being typed, so the key belongs to the document.
			event.preventDefault();
			event.stopPropagation();
			sourceEditor.current?.historyStep(shiftKey || key.toLowerCase() === 'y');
		} else if (append && key === 'Tab' && !shiftKey) {
			event.preventDefault();
			written.current = draft;
			append(draft);
		} else {
			const by = nativeEvent.isComposing ? undefined : move && step(event);
			if (by && (!write(draft) || move!(...by) || key !== 'Tab')) {
				event.preventDefault();
			}
		}
	}

	return (
		<input {...rest} ref={input} aria-label={label} defaultValue={value} readOnly={readOnly} spellCheck={false}
			title={readOnly ? '줄바꿈이나 주석이 있는 값은 Source에서 수정해 주세요.' : undefined}
			onKeyDown={onKeyDown} onBlur={event => {
				if (!write(event.currentTarget.value)) {
					event.currentTarget.value = written.current;
				}
			}} />
	);
}
