/** Nexacro accepts both a bare resource name and the XCSS url(...) syntax. */
export function imageReference(value?: string): string {
	const text = value?.trim() ?? '';
	return /^url\(\s*(['"]?)(.*?)\1\s*\)$/i.exec(text)?.[2] ?? text;
}

export const imageUrls = /\burl\(\s*(['"]?)(.*?)\1\s*\)/gi;

/** Selectors that can target the designer's component boxes and captions. */
export const designSelector = /^(\.[\p{L}_][\p{L}\p{N}_-]*(?:\.[\p{L}\p{N}_-]+)*)(?:\[status=['"]?(enabled|disabled)['"]?\])?$/u;
