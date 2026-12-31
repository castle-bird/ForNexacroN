import type { MetaArgument } from './metainfoTypes';

/** 함수 바로 앞 `/** ... *\/`의 글. `*`와 들여쓰기는 빼고 줄은 그대로 둔다 */
export function precedingJsDoc(source: string, start: number): string {
	const before = source.slice(0, start).trimEnd();
	if (!before.endsWith('*/')) { return ''; }
	// 설명 안의 `/api/*`를 여는 기호로 보지 않게 앞 주석 뒤에서 줄 맨 앞의 것을 찾는다
	const previous = before.lastIndexOf('*/', before.length - 3) + 1;
	const line = /^[ \t]*\/\*/m.exec(before.slice(previous && previous + 1));
	const from = line ? (previous && previous + 1) + line.index + line[0].length - 2 : before.lastIndexOf('/*');
	if (from < 0 || before[from + 2] !== '*') {
		return '';
	}
	return before.slice(from + 3, -2).split(/\r?\n/).map(line => line.replace(/^\s*\*?\s?/, '').trimEnd())
		// 구분선만 있는 줄
		.filter(line => !/^[*=\-\s]+$/.test(line) || !line.trim()).join('\n').trim();
}

/** 설명과 `@param {형식} 이름 설명`을 나눈다. params에 없는 이름은 버린다 */
export function parseJsDoc(doc: string, params: readonly string[]): { description: string; args: MetaArgument[] } {
	const found = new Map<string, MetaArgument>();
	const rest: string[] = [];
	let current: MetaArgument | undefined;
	for (const line of doc.split('\n')) {
		const param = /^@(?:param|arg|argument)\s+(?:\{([^}]*)\}\s*)?\[?([\w$]+)[^\s\]]*\]?\s*[-:]?\s*(.*)$/.exec(line);
		if (param) {
			current = { name: param[2], type: param[1] ?? '', description: param[3] };
			found.set(current.name, current);
		} else if (current && line.trim() && !line.startsWith('@')) {
			current.description += '\n' + line.trim();
		} else {
			current = undefined;
			rest.push(line.replace(/^@returns?\s*/, '반환: ').replace(/^@(?:description|desc)\s*/, ''));
		}
	}
	const args = params.map(name => found.get(name) ?? { name, type: '', description: '' });
	return { description: rest.join('\n').trim(), args: found.size ? args : [] };
}
