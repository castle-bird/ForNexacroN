import type { CSSProperties } from 'react';
import { splitTop } from '../../core/xcss';

const flex: Record<string, string> = { left: 'flex-start', top: 'flex-start', center: 'center', middle: 'center', right: 'flex-end', bottom: 'flex-end' };

// Show style attributes written on the component. Theme rules come from the compiled CSS.
export function inlineStyle(attrs: Record<string, string>): { box: CSSProperties; text: CSSProperties } {
	const get = (name: string) => attrs[name] || undefined;
	// Comma-separated sides follow the CSS shorthand order.
	const border = splitTop(attrs.border ?? '', ',');
	const side = (index: number) => border[index] ?? border[index - 2] ?? border[0];
	return {
		box: {
			background: get('background'), color: get('color'), font: get('font'), opacity: get('opacity'),
			borderTop: side(0), borderRight: side(1), borderBottom: side(2), borderLeft: side(3),
			borderRadius: get('borderRadius'), boxShadow: get('boxShadow'),
			letterSpacing: get('letterSpacing'), wordSpacing: get('wordSpacing'),
		},
		text: {
			justifyContent: flex[attrs.textAlign], alignItems: flex[attrs.verticalAlign],
			padding: get('textPadding') ?? get('padding'), boxSizing: 'border-box',
			textDecoration: get('textDecoration'), whiteSpace: ['char', 'english'].includes(attrs.wordWrap) ? 'pre-wrap' : undefined,
		},
	};
}
