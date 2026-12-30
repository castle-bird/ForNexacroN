import type { ComponentProps, ReactNode } from 'react';
import { clsx } from 'clsx';

/** Small button with an icon, which can be the name of a codicon, and a label. The label is an element so that CSS can center its letters on the icon. */
export function ToolButton({ icon, label, className, children, ...rest }: ComponentProps<'button'> & { icon?: ReactNode; label: string }) {
	return (
		<button type="button" {...rest} className={clsx('btn-tool', className)}>
			{typeof icon === 'string' ? <span className={'codicon codicon-' + icon} aria-hidden="true" /> : icon}
			<span className="btn-label">{label}</span>
			{children}
		</button>
	);
}
