import { ValueCell } from './valueCell';

/** A value that has to be one of the options. An optional one can also be cleared. */
export function ListCell({ label, value, options, optional, placeholder = optional ? undefined : '선택', commit }: {
	label: string;
	value: string;
	options: string[];
	optional?: boolean;
	placeholder?: string;
	commit: (value: string) => void;
}) {
	return (
		<ValueCell label={label} value={value} placeholder={placeholder} options={options} commit={commit}
			validate={next => options.includes(next) || (optional && !next) ? undefined : '목록에 있는 값을 골라 주세요.'} />
	);
}
