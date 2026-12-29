import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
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
	const text = useRef<HTMLDivElement>(null);
	/** Set while a key closes the input, so that the focus stays in the table without opening it again. */
	const returning = useRef(false);
	useLayoutEffect(() => {
		if (!editing && returning.current) {
			text.current?.focus();
			returning.current = false;
		}
	}, [editing]);
	// A single-line input drops line breaks, so committing it would damage the source.
	const multiline = /[\r\n]/.test(value);
	if (editing) {
		return <CellInput {...props} close={byKey => {
			returning.current = byKey;
			setEditing(false);
		}} />;
	}
	return (
		<div ref={text} className={clsx('value', className, { 'has-list': options && !multiline, unset: !value, locked: multiline })}
			role="textbox" aria-label={label} aria-readonly={multiline} tabIndex={0}
			title={multiline ? '줄바꿈이 있는 값은 Source에서 수정해 주세요.' : value || placeholder}
			onClick={() => setEditing(!multiline)}
			onFocus={event => setEditing(!multiline && !returning.current && event.currentTarget.matches(':focus-visible'))}
			onKeyDown={event => event.key === 'Enter' && setEditing(!multiline)}>
			{value || placeholder}
		</div>
	);
}

/** Enter and blur save once, Esc cancels. */
function CellInput({ label, value, placeholder, options, words, className, validate, commit, close }: ValueCellProps & { close: (byKey: boolean) => void }) {
	const start = words ? classNames(value).join(' ') : value;
	const [draft, setDraft] = useState(start);
	const input = useRef<HTMLInputElement>(null);
	const closed = useRef(false);

	function leave(byKey: boolean) {
		closed.current = true;
		close(byKey);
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
		leave(!leaving);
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
			// F1 shows the description of the row.
			if (event.key !== 'F1') {
				event.stopPropagation();
			}
			if (event.key === 'Escape') {
				event.preventDefault();
				leave(true);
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
