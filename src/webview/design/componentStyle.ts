import type { CSSProperties } from 'react';
import { designSelector, imageUrls } from '../../core/designResources';
import { splitTop, type XcssFile } from '../../core/xcss';

const flex: Record<string, string> = { left: 'flex-start', top: 'flex-start', center: 'center', middle: 'center', right: 'flex-end', bottom: 'flex-end' };
const boxProperties = new Set(['background', 'background-color', 'background-image', 'color', 'font', 'font-family', 'font-size', 'font-style',
	'font-weight', 'line-height', 'letter-spacing', 'word-spacing', 'opacity', 'box-shadow', 'border-radius', 'border-top', 'border-right', 'border-bottom', 'border-left']);

function resolveImages(value: string, images: Record<string, string>) {
	return value.replace(imageUrls, (_raw, _quote: string, ref: string) =>
		Object.hasOwn(images, ref) ? `url("${images[ref]}")` : 'url("data:,")');
}

function borders(value: string) {
	const parts = splitTop(value, ',');
	const side = (index: number) => parts[index] ?? parts[index - 2] ?? parts[0];
	return [side(0), side(1), side(2), side(3)];
}

// Design uses source styles as soon as the project opens, including in screens without a QuickView build.
export function sourceStyles(files: readonly XcssFile[], images: Record<string, string>): string {
	const css: string[] = [];
	for (const file of files) {
		for (const { selectors, values } of file.rules) {
			for (const selector of selectors) {
				const match = designSelector.exec(selector);
				if (!match) {
					continue;
				}
				const [, own, status] = match;
				const target = '#nexacontainer' + (own === '.Form' || own.startsWith('.Form.') ? '' : ' ') + own
					+ (status ? `[data-status=${status}]` : '');
				const box: string[] = [];
				const caption: string[] = [];
				for (const [raw, value] of values) {
					if (/[{};]/.test(value)) {
						continue;
					}
					const name = raw.toLowerCase().replace(/^-nexa-/, '');
					if (name === 'border') {
						borders(value).forEach((border, index) => box.push(`border-${['top', 'right', 'bottom', 'left'][index]}:${border}`));
					} else if (boxProperties.has(name)) {
						box.push(name + ':' + resolveImages(value, images));
					} else if (name === 'padding' || name === 'text-padding' || name === 'text-decoration') {
						caption.push((name === 'text-padding' ? 'padding' : name) + ':' + value);
					} else if (name === 'text-align' || name === 'vertical-align') {
						caption.push((name === 'text-align' ? 'justify-content:' : 'align-items:') + flex[value]);
					}
				}
				if (box.length) {
					css.push(`${target} { ${box.join(';')} }`);
				}
				if (caption.length) {
					css.push(`${target} > span { ${caption.join(';')} }`);
				}
			}
		}
	}
	return css.join('\n');
}

export function inlineStyle(attrs: Record<string, string>, images: Record<string, string>): { box: CSSProperties; text: CSSProperties } {
	const get = (name: string) => attrs[name] || undefined;
	// Comma-separated sides follow the CSS shorthand order.
	const [borderTop, borderRight, borderBottom, borderLeft] = borders(attrs.border ?? '');
	return {
		box: {
			background: attrs.background ? resolveImages(attrs.background, images) : undefined, color: get('color'), font: get('font'), opacity: get('opacity'),
			borderTop, borderRight, borderBottom, borderLeft,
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
