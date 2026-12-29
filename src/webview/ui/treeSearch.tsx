// Adapted from ForWebsquare5 2d25d28 (src/webview/ui/tree.tsx).

/** Search box above a tree. Esc clears it. Enter and ↓ go to the first hit. */
export function TreeSearch({ value, placeholder, label, onChange, onPick }: {
	value: string;
	placeholder: string;
	label: string;
	onChange: (value: string) => void;
	onPick: () => void;
}) {
	return (
		<div className="palette-search tree-search">
			<input type="search" value={value} placeholder={placeholder} aria-label={label}
				onChange={event => onChange(event.target.value)}
				onKeyDown={event => {
					if (event.key === 'Escape' && value) {
						event.stopPropagation();
						event.preventDefault();
						onChange('');
					} else if ((event.key === 'Enter' || event.key === 'ArrowDown') && !event.nativeEvent.isComposing) {
						event.preventDefault();
						onPick();
					}
				}} />
		</div>
	);
}
