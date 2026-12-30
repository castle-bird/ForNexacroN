// From ForWebsquare5 2d25d28 (src/core/sqlTables.ts).
// MyBatis 매퍼 XML을 SQL 파서가 읽을 수 있는 SQL로 펼치고, 파싱한 AST에서 CTE·조인 관계를 찾는다
import { parseDocument } from 'htmlparser2';
import { isTag, isText, isCDATA, type ChildNode, type Element } from 'domhandler';
import type { CrudKey } from './tables';

const STATEMENT_CRUD = new Map<string, CrudKey>([['select', 'R'], ['insert', 'C'], ['update', 'U'], ['delete', 'D']]);

/** 실제 DB 테이블이 아닌 가상 테이블·의사 컬럼 제외 목록 */
const IGNORED_TABLES = new Set(['dual', 'sysibm.sysdummy1']);

const MAX_INCLUDE_DEPTH = 8;

/** MyBatis 동적 태그를 SQL 파서가 읽을 수 있는 유효한 SQL 본문으로 펼친다 */
function flattenMyBatisNode(node: ChildNode, fragments: ReadonlyMap<string, Element>, depth: number): string {
	if (isText(node)) { return node.data; }
	if (isCDATA(node)) { return node.children.map(c => isText(c) ? c.data : '').join(''); }
	if (!isTag(node)) { return ''; }
	const tag = node.name.toLowerCase();
	if (tag === 'selectkey' || tag === 'bind') { return ''; }
	if (tag === 'include') {
		const refId = node.attribs.refid?.trim();
		const target = refId && depth < MAX_INCLUDE_DEPTH ? fragments.get(refId) : undefined;
		return target ? target.children.map(c => flattenMyBatisNode(c, fragments, depth + 1)).join('') : '';
	}
	if (tag === 'choose') {
		const branch = node.children.find(c => isTag(c) && (c.name.toLowerCase() === 'when' || c.name.toLowerCase() === 'otherwise'));
		return branch && isTag(branch) ? branch.children.map(c => flattenMyBatisNode(c, fragments, depth)).join('') : '';
	}
	const inner = node.children.map(c => flattenMyBatisNode(c, fragments, depth)).join('');
	if (tag === 'where') {
		const cleaned = inner.trim().replace(/^(?:AND|OR)\b\s*/i, '');
		return cleaned ? ` WHERE ${cleaned} ` : ' ';
	}
	if (tag === 'set') {
		const cleaned = inner.trim().replace(/,\s*$/, '');
		return cleaned ? ` SET ${cleaned} ` : ' ';
	}
	if (tag === 'trim') {
		let body = inner.trim();
		const prefixOver = (node.attribs.prefixOverrides ?? node.attribs.prefixoverrides)?.split('|').filter(s => s.trim()) ?? [];
		const suffixOver = (node.attribs.suffixOverrides ?? node.attribs.suffixoverrides)?.split('|').filter(s => s.trim()) ?? [];
		for (const raw of prefixOver) {
			const p = raw.trimStart();
			const esc = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+$/, '\\s+');
			const boundary = /\w$/.test(p) ? '\\b' : '';
			const re = new RegExp(`^${esc}${boundary}`, 'i');
			if (re.test(body)) { body = body.replace(re, '').trimStart(); break; }
		}
		for (const raw of suffixOver) {
			const s = raw.trimEnd();
			const esc = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/^\s+/, '\\s+');
			const boundary = /^\w/.test(s) ? '\\b' : '';
			const re = new RegExp(`${boundary}${esc}$`, 'i');
			if (re.test(body)) { body = body.replace(re, '').trimEnd(); break; }
		}
		if (!body) { return ' '; }
		return ` ${node.attribs.prefix ?? ''} ${body} ${node.attribs.suffix ?? ''} `;
	}
	if (tag === 'foreach') {
		const open = node.attribs.open ?? '';
		const close = node.attribs.close ?? '';
		const body = inner.trim() || `'1'`;
		return ` ${open}${body}${close} `;
	}
	return inner;
}

/** MyBatis 파라미터(#{}, ${})와 Oracle 특유 구문을 표준 파서가 이해할 수 있게 전처리한다 */
function sanitizeSql(raw: string): string {
	// 문자열 리터럴 밖의 주석(/*...*/, --...)을 제거하고, 파라미터(#{}, ${})를 위치에 맞는 안전한 토큰으로 치환
	let out = '';
	let inQuote = false;
	for (let i = 0; i < raw.length; i++) {
		const ch = raw[i];
		if (ch === '\'') {
			if (inQuote && raw[i + 1] === '\'') {
				out += '\'\'';
				i++;
				continue;
			}
			inQuote = !inQuote;
			out += ch;
			continue;
		}
		if (!inQuote && ch === '/' && raw[i + 1] === '*') {
			const end = raw.indexOf('*/', i + 2);
			out += ' ';
			i = end < 0 ? raw.length : end + 1;
			continue;
		}
		if (!inQuote && ch === '-' && raw[i + 1] === '-') {
			i += 2;
			while (i < raw.length && raw[i] !== '\n' && raw[i] !== '\r') { i++; }
			out += ' ';
			continue;
		}
		if ((ch === '#' || ch === '$') && raw[i + 1] === '{') {
			const end = raw.indexOf('}', i + 2);
			if (end > i) {
				if (inQuote) {
					out += 'p';
				} else if (ch === '$') {
					const before = out.trimEnd();
					const after = raw.slice(end + 1).trimStart();
					// FROM/JOIN/테이블 접두사나 ORDER/GROUP BY 자리면 식별자로, 아니면 리터럴로
					out += /(?:FROM|JOIN|INTO|UPDATE|ORDER\s+BY|GROUP\s+BY)\s*$/i.test(before) || after.startsWith('.') ? '_param' : `'1'`;
				} else {
					out += `'1'`;
				}
				i = end;
				continue;
			}
		}
		out += ch;
	}
	const sql = stripHierarchicalClauses(out.replace(/\(\s*\+\s*\)/g, ''))
		.replace(/\bORDER\s+SIBLINGS\s+BY\b/gi, 'ORDER BY')
		// 빈 쉼표·연속 AND/OR 정리(ORDER_NO처럼 키워드로 시작하는 컬럼 앞 쉼표는 둔다)
		.replace(/,\s*(?=(?:FROM|WHERE|SET|GROUP|ORDER|HAVING|LIMIT)\b|\)|$)/gi, ' ')
		.replace(/\bWHERE\s+(?:AND|OR)\b/gi, 'WHERE')
		.trim()
		.replace(/;+$/, '');
	return sql;
}

/** start의 따옴표로 연 문자열·인용 식별자가 끝난 다음 자리(겹쓴 따옴표는 글자) */
function quotedEnd(sql: string, start: number): number {
	for (let i = start + 1; i < sql.length; i++) {
		if (sql[i] !== sql[start]) { continue; }
		if (sql[i + 1] !== sql[start]) { return i + 1; }
		i++;
	}
	return sql.length;
}

/** Oracle START WITH / CONNECT BY 절을 괄호 깊이를 추적해 제거한다(함수 괄호·인용 식별자 안 `)`는 통과, 바깥 서브쿼리 `)`에서 멈춤) */
function stripHierarchicalClauses(sql: string): string {
	const isQuote = (ch: string) => ch === '\'' || ch === '"';
	const clauseRe = /\b(?:START\s+WITH|CONNECT\s+BY)\b/iy;
	const stopRe = /\b(?:ORDER|GROUP|UNION)\b/iy;
	let out = '';
	for (let i = 0; i < sql.length;) {
		if (isQuote(sql[i])) {
			const end = quotedEnd(sql, i);
			out += sql.slice(i, end);
			i = end;
			continue;
		}
		clauseRe.lastIndex = i;
		if (!clauseRe.test(sql)) {
			out += sql[i++];
			continue;
		}
		let depth = 0;
		for (i = clauseRe.lastIndex; i < sql.length;) {
			if (isQuote(sql[i])) { i = quotedEnd(sql, i); continue; }
			stopRe.lastIndex = i;
			if (depth === 0 && (sql[i] === ')' || stopRe.test(sql))) { break; }
			if (sql[i] === '(') { depth++; } else if (sql[i] === ')') { depth--; }
			i++;
		}
		out += ' ';
	}
	return out;
}

/** 매퍼 XML 하나의 select·insert·update·delete를 전처리한 SQL로 펼친다. SQL이 빈 구문은 뺀다 */
export function mapperStatements(xml: string): { crud: CrudKey; sql: string }[] {
	const fragments = new Map<string, Element>();
	const statements: { crud: CrudKey; element: Element }[] = [];
	const walk = (nodes: ChildNode[]) => {
		for (const node of nodes.filter(isTag)) {
			const crud = STATEMENT_CRUD.get(node.name.toLowerCase());
			if (node.name.toLowerCase() === 'sql' && node.attribs.id) {
				fragments.set(node.attribs.id.trim(), node);
			} else if (crud) {
				statements.push({ crud, element: node });
			} else {
				walk(node.children);
			}
		}
	};
	walk(parseDocument(xml, { xmlMode: true }).children);
	return statements.map(({ crud, element }) => ({
		crud, sql: sanitizeSql(element.children.map(node => flattenMyBatisNode(node, fragments, 0)).join('')),
	})).filter(({ sql }) => sql);
}

interface AstNode {
	type?: string;
	with?: { name?: string | { value?: string } }[] | null;
	from?: FromItem[] | null;
	where?: AstNode | null;
	left?: AstNode | null;
	right?: AstNode | null;
	operator?: string;
	table?: string | null;
	column?: string | { expr?: { value?: string } } | null;
}

interface FromItem {
	db?: string | null;
	schema?: string | null;
	table?: string | null;
	as?: string | null;
	on?: AstNode | null;
	/** 방언에 따라 글자이거나 { value } */
	using?: (string | { value: string })[] | null;
}

export function tableNameOf(db: string | null | undefined, table: string | null | undefined): string | undefined {
	const clean = table?.replace(/^[`"\[]|[`"\]]$/g, '').trim();
	if (!clean || clean === 'null' || clean.startsWith('_param')) { return undefined; }
	const cleanDb = db?.replace(/^[`"\[]|[`"\]]$/g, '').trim();
	const full = cleanDb && cleanDb !== 'null' && !cleanDb.startsWith('_param') ? `${cleanDb}.${clean}` : clean;
	return IGNORED_TABLES.has(full.toLowerCase()) || IGNORED_TABLES.has(clean.toLowerCase()) ? undefined : full;
}

function columnNameOf(col: AstNode['column']): string | undefined {
	if (typeof col === 'string') { return col; }
	const val = col?.expr?.value;
	return typeof val === 'string' ? val : undefined;
}

/** AST 전체에서 CTE(WITH 절) 이름을 수집한다(실제 DB 테이블에서 제외하기 위해) */
export function collectCtes(node: unknown, out: Set<string>): void {
	if (!node || typeof node !== 'object') { return; }
	if (Array.isArray(node)) { node.forEach(item => collectCtes(item, out)); return; }
	const a = node as AstNode;
	if (Array.isArray(a.with)) {
		for (const w of a.with) {
			const name = typeof w?.name === 'string' ? w.name : w?.name?.value;
			if (name) { out.add(name.toLowerCase()); }
		}
	}
	for (const v of Object.values(a)) {
		if (v && typeof v === 'object') { collectCtes(v, out); }
	}
}

/** ON·WHERE 식 안의 `a.col1 = b.col2` 동등 조건에서 서로 다른 두 테이블 간 조인을 수집한다 */
function collectEquiJoins(expr: AstNode | null | undefined, aliases: Map<string, string>, addJoin: (a: string, b: string, label: string) => void): void {
	if (!expr || typeof expr !== 'object') { return; }
	if (expr.type === 'binary_expr') {
		if (expr.operator === '=' && expr.left?.type === 'column_ref' && expr.right?.type === 'column_ref') {
			const lt = expr.left.table ? aliases.get(expr.left.table.toLowerCase()) : undefined;
			const rt = expr.right.table ? aliases.get(expr.right.table.toLowerCase()) : undefined;
			const lc = columnNameOf(expr.left.column);
			const rc = columnNameOf(expr.right.column);
			if (lt && rt && lt.toLowerCase() !== rt.toLowerCase()) {
				const label = lc && rc ? (lc.toLowerCase() === rc.toLowerCase() ? lc : `${lc} = ${rc}`) : '';
				addJoin(lt, rt, label);
			}
			return;
		}
		collectEquiJoins(expr.left, aliases, addJoin);
		collectEquiJoins(expr.right, aliases, addJoin);
	}
}

/** AST에서 명시적 JOIN(ON/USING)과 쉼표 조인(WHERE a.k = b.k) 관계를 추출한다 */
export function collectJoins(node: unknown, ctes: Set<string>, addJoin: (a: string, b: string, label: string) => void): void {
	if (!node || typeof node !== 'object') { return; }
	if (Array.isArray(node)) { node.forEach(item => collectJoins(item, ctes, addJoin)); return; }
	const a = node as AstNode;
	if (Array.isArray(a.from) && a.from.length > 1) {
		const aliases = new Map<string, string>();
		const realTables: string[] = [];
		for (const f of a.from) {
			const t = tableNameOf(f.db ?? f.schema, f.table);
			if (!t || ctes.has(t.toLowerCase())) { continue; }
			realTables.push(t);
			aliases.set(t.toLowerCase(), t);
			const short = t.includes('.') ? t.slice(t.lastIndexOf('.') + 1) : t;
			aliases.set(short.toLowerCase(), t);
			if (f.as) { aliases.set(f.as.toLowerCase(), t); }
		}
		for (let i = 0; i < a.from.length; i++) {
			const f = a.from[i];
			if (f.on) { collectEquiJoins(f.on, aliases, addJoin); }
			if (Array.isArray(f.using) && f.using.length && i > 0) {
				const cur = tableNameOf(f.db ?? f.schema, f.table);
				const prev = realTables[0];
				if (cur && prev && cur.toLowerCase() !== prev.toLowerCase()) {
					addJoin(prev, cur, f.using.map(column => typeof column === 'string' ? column : column.value).join(', '));
				}
			}
		}
		if (a.where) { collectEquiJoins(a.where, aliases, addJoin); }
	}
	for (const v of Object.values(a)) {
		if (v && typeof v === 'object') { collectJoins(v, ctes, addJoin); }
	}
}

/** Oracle MERGE INTO target USING source 구문 분해(node-sql-parser가 MERGE를 직접 지원하지 않는 경우 보조) */
export function extractMerge(sql: string): { target: string; ops: CrudKey[]; usingSql?: string; usingTable?: string } | undefined {
	const m = /^\s*MERGE\s+INTO\s+([A-Za-z_][\w.$]*)\b/i.exec(sql);
	if (!m) { return undefined; }
	const target = tableNameOf(undefined, m[1]);
	if (!target) { return undefined; }
	const ops: CrudKey[] = [];
	if (/\bTHEN\s+INSERT\b/i.test(sql)) { ops.push('C'); }
	if (/\bTHEN\s+UPDATE\b/i.test(sql)) { ops.push('U'); }
	if (/\b(?:THEN\s+DELETE|DELETE\s+WHERE)\b/i.test(sql)) { ops.push('D'); }
	if (!ops.length) { ops.push('U'); }
	const usingIdx = /\bUSING\b/i.exec(sql);
	let usingSql: string | undefined;
	let usingTable: string | undefined;
	if (usingIdx) {
		const rest = sql.slice(usingIdx.index + usingIdx[0].length).trimStart();
		if (rest.startsWith('(')) {
			let depth = 0, end = -1;
			for (let i = 0; i < rest.length; i++) {
				if (rest[i] === '(') { depth++; }
				else if (rest[i] === ')' && --depth === 0) { end = i; break; }
			}
			if (end > 1) { usingSql = rest.slice(1, end).trim(); }
		} else {
			const tm = /^([A-Za-z_][\w.$]*)/.exec(rest);
			usingTable = tm ? tableNameOf(undefined, tm[1]) : undefined;
		}
	}
	return { target, ops, usingSql, usingTable };
}
