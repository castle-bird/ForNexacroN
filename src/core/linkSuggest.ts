import type { LinkTab } from './links';

export interface LinkSuggestion {
	file: string;
	name: string;
	/** 화면에 보이는 폴더 */
	dir: string;
	/** 이름으로 읽은 역할(Controller·Service·ServiceImpl·Mapper·MyBatis·Validator·VO). 모르면 확장자 */
	role: string;
	/** 이 탭에 맞는 역할 */
	fit: boolean;
}

const SUGGEST_LIMIT = 10;
const SEARCH_LIMIT = 20;

/** 도메인 뒤 이름(구분 글자 뺀 소문자) → 역할. eGovFrame·Spring의 흔한 이름 규칙 */
const ROLE_OF: Record<string, string> = {
	controller: 'Controller', service: 'Service', serviceimpl: 'ServiceImpl', impl: 'ServiceImpl',
	mapper: 'Mapper', dao: 'Mapper', repository: 'Mapper', mapperxml: 'MyBatis', sql: 'MyBatis', sqlmap: 'MyBatis',
	validator: 'Validator', vo: 'VO', dto: 'VO', model: 'VO', entity: 'VO',
};
const ROLE_ORDER = ['Controller', 'Service', 'ServiceImpl', 'Mapper', 'MyBatis', 'Validator', 'VO'];

/** 탭 이름으로 고른 역할, 앞이 더 맞음 */
function wantedRoles({ label }: LinkTab): string[] {
	const name = label.toLowerCase();
	return name.includes('impl') ? ['ServiceImpl', 'Service']
		: name.includes('controller') ? ['Controller']
		: name.includes('service') ? ['Service', 'ServiceImpl']
		: /mybatis|sql|xml/.test(name) ? ['MyBatis']
		: /mapper|dao|repository/.test(name) ? ['Mapper', 'MyBatis']
		: name.includes('valid') ? ['Validator']
		: /vo|dto|model|entity/.test(name) ? ['VO'] : [];
}

/** 화면 이름 → 도메인: 앞의 `Form_`·`frm`과 끝의 번호를 뗀다(Form_User01 → User) */
export const screenDomain = (screen: string) => screen.replace(/^(?:[Ff]orm|[Ff]rm)(?:_|(?=[A-Z]))/, '').replace(/[\d_-]+$/, '');

function split(file: string): { name: string; dir: string; base: string; ext: string } {
	const name = file.split(/[\\/]/).pop() ?? file;
	const dot = name.lastIndexOf('.');
	return {
		name,
		dir: file.slice(0, file.length - name.length).replace(/[\\/]$/, ''),
		base: dot > 0 ? name.slice(0, dot) : name,
		ext: dot > 0 ? name.slice(dot).toLowerCase() : '',
	};
}

function roleOf(rest: string, ext: string): string {
	const role = ROLE_OF[rest.toLowerCase().replace(/[_\-.\s]/g, '')] ?? (ext.slice(1).toUpperCase() || '파일');
	return ext === '.xml' && role === 'Mapper' ? 'MyBatis' : role;
}

/**
 * 화면 이름의 도메인으로 시작하는 파일을 고른다. 이 탭에 맞는 역할이 먼저다.
 * 도메인 바로 뒤가 소문자(users)거나 다른 화면 번호(User02)면 뺀다.
 */
export function suggestLinks(screen: string, tab: LinkTab, files: readonly string[], limit = SUGGEST_LIMIT): LinkSuggestion[] {
	const domain = screenDomain(screen);
	if (!domain) {
		return [];
	}
	const prefixes = [...new Set([screen, domain])];
	const wanted = wantedRoles(tab);
	const found: Array<{ suggestion: LinkSuggestion; rank: number }> = [];
	for (const file of files) {
		const { name, dir, base, ext } = split(file);
		let rest: string | undefined;
		for (const prefix of prefixes) {
			if (!base.toLowerCase().startsWith(prefix.toLowerCase())) {
				continue;
			}
			const tail = base.slice(prefix.length);
			if (/^[a-z]/.test(tail) || (prefix !== screen && /^\d/.test(tail))) {
				continue;
			}
			rest = tail;
			break;
		}
		if (rest === undefined) {
			continue;
		}
		const role = roleOf(rest, ext);
		const fit = wanted.indexOf(role);
		const order = ROLE_ORDER.indexOf(role);
		found.push({
			suggestion: { file, name, dir, role, fit: fit >= 0 },
			rank: (fit >= 0 ? fit : 100) * 1000 + (order >= 0 ? order : 99) * 10 + (ext === '.java' ? 0 : 1),
		});
	}
	return found.sort((a, b) => a.rank - b.rank || a.suggestion.file.localeCompare(b.suggestion.file))
		.slice(0, limit).map(item => item.suggestion);
}

/** 검색어의 조각이 모두 경로에 있는 파일. 파일 이름이 검색어로 시작하는 것, 이름에 있는 것, 경로에만 있는 것 순 */
export function searchFiles(query: string, files: readonly string[], limit = SEARCH_LIMIT): LinkSuggestion[] {
	const words = query.toLowerCase().replaceAll('\\', '/').split(/\s+/).filter(Boolean);
	if (!words.length) {
		return [];
	}
	const found: Array<{ file: string; rank: number }> = [];
	for (const file of files) {
		const full = file.toLowerCase().replaceAll('\\', '/');
		if (!words.every(word => full.includes(word))) {
			continue;
		}
		const name = full.slice(full.lastIndexOf('/') + 1);
		found.push({ file, rank: name.startsWith(words[0]) ? 0 : words.every(word => name.includes(word)) ? 1 : 2 });
	}
	return found.sort((a, b) => a.rank - b.rank || a.file.length - b.file.length || a.file.localeCompare(b.file))
		.slice(0, limit)
		.map(({ file }) => {
			const { name, dir, base, ext } = split(file);
			const suffix = /(Controller|ServiceImpl|Service|Mapper|Dao|DAO|Repository|SQL|Sql|VO|Dto|DTO)$/.exec(base)?.[1] ?? '';
			return { file, name, dir, role: roleOf(suffix, ext), fit: false };
		});
}
