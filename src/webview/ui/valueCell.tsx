import { useRef, useState, type KeyboardEvent } from 'react';
import { clsx } from 'clsx';
import { classNames } from '../../core/xcss';
import { notify } from '../store';
import { ComboInput } from './combo';

export interface ValueCellProps {
	/** Accessible name, the same while reading and while editing. */
	label: string;
	value: string;
	/** Shown dimmed while there is no value, such as the default. */
	placeholder?: string;
	/** Values to pick from. Other values can still be typed unless `validate` rejects them. */
	options?: string[];
	/** The value is a list of names, such as `cssclass`. */
	words?: boolean;
	className?: string;
	validate?: (value: string) => string | undefined;
	commit: (value: string) => void;
}

/** Text that turns into an input on a click or keyboard focus, so a long table does not mount an input per row. */
export function ValueCell(props: ValueCellProps) {
	const { label, value, placeholder, options, className } = props;
	const [editing, setEditing] = useState(false);
	// A single-line input drops line breaks, so committing it would damage the source.
	const multiline = /[\r\n]/.test(value);
	if (editing) {
		return <CellInput {...props} close={() => setEditing(false)} />;
	}
	return (
		<div className={clsx('value', className, { 'has-list': options && !multiline, unset: !value, locked: multiline })}
			role="textbox" aria-label={label} aria-readonly={multiline} tabIndex={0}
			title={multiline ? '줄바꿈이 있는 값은 Source에서 수정해 주세요.' : value || placeholder}
			onClick={() => setEditing(!multiline)}
			onFocus={event => setEditing(!multiline && event.currentTarget.matches(':focus-visible'))}>
			{value || placeholder}
		</div>
	);
}

/** Enter and blur save once, Esc cancels. */
function CellInput({ label, value, placeholder, options, words, className, validate, commit, close }: ValueCellProps & { close: () => void }) {
	const start = words ? classNames(value).join(' ') : value;
	const [draft, setDraft] = useState(start);
	const input = useRef<HTMLInputElement>(null);
	const closed = useRef(false);

	function leave() {
		closed.current = true;
		close();
	}

	function save(text: string, leaving = false) {
		// Closing the input after Enter blurs it.
		if (closed.current) {
			return;
		}
		const next = words ? classNames(text).join(' ') : text;
		const problem = next === start ? undefined : validate?.(next);
		if (problem && !leaving) {
			input.current?.setCustomValidity(problem);
			input.current?.reportValidity();
			return;
		}
		leave();
		if (problem) {
			notify(problem, true);
		} else if (next !== start) {
			commit(next);
		}
	}

	function change(text: string) {
		input.current?.setCustomValidity('');
		setDraft(text);
	}

	const shared = {
		autoFocus: true,
		className: clsx('edit', className),
		'aria-label': label,
		placeholder,
		spellCheck: false,
		onFocus: () => input.current?.setSelectionRange(words ? draft.length : 0, draft.length),
		onBlur: () => save(draft, true),
		onKeyDown: (event: KeyboardEvent) => {
			event.stopPropagation();
			if (event.key === 'Escape') {
				event.preventDefault();
				leave();
			} else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
				event.preventDefault();
				save(draft);
			}
		},
	};
	if (!options) {
		return <input ref={input} type="text" {...shared} value={draft} onChange={event => change(event.target.value)} />;
	}
	return (
		<ComboInput inputRef={input} type="text" {...shared} value={draft} options={options} words={words} onValue={change}
			onPick={picked => {
				change(picked);
				if (!words) {
					save(picked);
				}
			}} />
	);
}
