interface TextFieldProps {
	value: string;
	commit: (value: string) => void;
	validate?: (value: string) => string | undefined;
	label?: string;
	placeholder?: string;
	list?: string;
}

// Enter or blur commits once and Esc restores the current value.
export function TextField({ value, commit, validate, label, placeholder, list }: TextFieldProps) {
	// A single-line input drops line breaks, so committing it would damage the source.
	const multiline = /[\r\n]/.test(value);
	return (
		<input
			key={value}
			aria-label={label}
			defaultValue={value}
			placeholder={placeholder}
			list={list}
			readOnly={multiline}
			title={multiline ? '줄바꿈이 있는 값은 Source에서 수정해 주세요.' : undefined}
			spellCheck={false}
			onKeyDown={event => {
				event.stopPropagation();
				if (event.key === 'Escape') {
					event.preventDefault();
					event.currentTarget.setCustomValidity('');
					event.currentTarget.value = value;
					event.currentTarget.blur();
				} else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
					event.currentTarget.blur();
				}
			}}
			onInput={event => event.currentTarget.setCustomValidity('')}
			onBlur={event => {
				const input = event.currentTarget;
				if (multiline || input.value === value) {
					return;
				}
				const problem = validate?.(input.value);
				if (problem) {
					input.setCustomValidity(problem);
					input.reportValidity();
					return;
				}
				commit(input.value);
			}}
		/>
	);
}

export function Choice({ value, options, commit, label, empty }: {
	value: string;
	options: readonly string[];
	commit: (value: string) => void;
	label: string;
	empty: string;
}) {
	return (
		<select aria-label={label} value={value} onChange={event => commit(event.target.value)}>
			<option value="">{empty}</option>
			{[...new Set(value ? [...options, value] : options)].map(option => <option key={option}>{option}</option>)}
		</select>
	);
}
