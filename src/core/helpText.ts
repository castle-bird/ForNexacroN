const entities: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: '\'' };

/** SDK help as plain text. The attribute values still contain XML entities, some of them escaped twice. */
export const helpText = (raw = '') => raw.replaceAll('&amp;', '&')
	.replace(/&#x([\da-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
	.replace(/&(lt|gt|quot|apos);/g, (_, name: string) => entities[name])
	.replaceAll('\r', '').trim();
