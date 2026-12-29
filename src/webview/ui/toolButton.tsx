import type { ComponentProps } from 'react';
import { clsx } from 'clsx';

/** Small button with an icon and a label. The label is an element so that CSS can center its letters on the icon. */
export function ToolButton({ icon, label, className, ...rest }: ComponentProps<'button'> & { icon?: string; label: string }) {
	return (
		<button type="button" {...rest} className={clsx('btn-tool', className)}>
			{icon && <span className={'codicon codicon-' + icon} aria-hidden="true" />}
			<span className="btn-label">{label}</span>
		</button>
	);
}
