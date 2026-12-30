// From ForWebsquare5 2d25d28 (src/core/sqlTables.ts).
// MyBatis 매퍼 XML의 SQL을 node-sql-parser로 분석해 ERD 사용 테이블·CRUD·컬럼·조인 관계를 추출한다.
// 방언별 파서(node-sql-parser/build/*)는 실제 실행할 때만 동적 import로 불러 초기 번들 크기를 늘리지 않는다
import type { Parser as SqlParser } from 'node-sql-parser';
import type { SqlDialect } from './codeOptions';
import { placeNewTables } from './erdLayout';
import { collectCtes, collectJoins, extractMerge, mapperStatements, tableNameOf } from './sqlExtract';
import { CRUD, type CrudKey, type TableLink, type UsedColumn, type UsedTable, type UsedTables } from './tables';

interface ExtractedTable {
	name: string;
	crud: CrudKey[];
	columns: string[];
}

interface ExtractedJoin {
	from: string;
	to: string;
	label: string;
}

export interface MapperExtractResult {
	tables: ExtractedTable[];
	joins: ExtractedJoin[];
	/** 분석한 SQL 구문 수 */
	parsed: number;
	/** 파싱에 실패해 건너뛴 구문 수 */
	failed: number;
}

const OP_CRUD: Record<string, CrudKey> = {
	select: 'R',
	insert: 'C',
	replace: 'C',
	update: 'U',
	delete: 'D',
};

/** 실제 DB 컬럼이 아닌 의사 컬럼 */
const IGNORED_COLUMNS = new Set([
	'sysdate', 'systimestamp', 'rownum', 'rowid', 'level',
	'current_date', 'current_timestamp', 'current_time', 'nextval', 'currval',
]);

type DialectBuild = 'postgresql' | 'mysql' | 'mariadb' | 'transactsql' | 'sqlite';

function dialectBuilds(dialect: SqlDialect): DialectBuild[] {
	switch (dialect) {
		case 'mysql': return ['mysql', 'postgresql'];
		case 'mariadb': return ['mariadb', 'mysql'];
		case 'mssql': return ['transactsql', 'postgresql'];
		case 'sqlite': return ['sqlite', 'postgresql'];
		case 'oracle':
		case 'postgresql':
		case 'standard':
		default:
			return ['postgresql', 'mysql'];
	}
}

type ParserCtor = new () => SqlParser;
type ParserModule = { Parser?: unknown; default?: { Parser?: unknown } };

function resolveParser(mod: ParserModule): SqlParser {
	const Ctor = (mod.Parser ?? mod.default?.Parser) as ParserCtor | undefined;
	if (!Ctor) { throw new Error('SQL 파서를 불러오지 못했습니다.'); }
	return new Ctor();
}

const parserCache = new Map<DialectBuild, Promise<SqlParser>>();

function loadParser(build: DialectBuild): Promise<SqlParser> {
	let cached = parserCache.get(build);
	if (!cached) {
		cached = (async () => {
			switch (build) {
				case 'mysql': return resolveParser(await import('node-sql-parser/build/mysql.js') as ParserModule);
				case 'mariadb': return resolveParser(await import('node-sql-parser/build/mariadb.js') as ParserModule);
				case 'transactsql': return resolveParser(await import('node-sql-parser/build/transactsql.js') as ParserModule);
				case 'sqlite': return resolveParser(await import('node-sql-parser/build/sqlite.js') as ParserModule);
				case 'postgresql': return resolveParser(await import('node-sql-parser/build/postgresql.js') as ParserModule);
			}
		})();
		parserCache.set(build, cached);
	}
	return cached;
}

/**
 * 하나 이상의 MyBatis 매퍼 XML 문자열에서 사용 테이블·CRUD·컬럼·조인 관계를 추출한다.
 * 방언 파서는 설정(sqlDialect)에 맞춰 지연 로드한다
 */
export async function extractMapperTables(xmls: string[], dialect: SqlDialect = 'standard'): Promise<MapperExtractResult> {
	const tableMap = new Map<string, { name: string; crud: Set<CrudKey>; columns: Map<string, string> }>();
	const joinMap = new Map<string, ExtractedJoin>();
	let parsed = 0;
	let failed = 0;

	const ensureTable = (name: string) => {
		const key = name.toLowerCase();
		let entry = tableMap.get(key);
		if (!entry) {
			entry = { name, crud: new Set(), columns: new Map() };
			tableMap.set(key, entry);
		}
		return entry;
	};
	const addColumn = (table: string, col: string) => {
		const clean = col.replace(/^[`"\[]|[`"\]]$/g, '').trim();
		if (!clean || clean === '(.*)' || clean === '*' || clean.startsWith('_param') || IGNORED_COLUMNS.has(clean.toLowerCase())) { return; }
		const entry = ensureTable(table);
		const key = clean.toLowerCase();
		if (!entry.columns.has(key)) { entry.columns.set(key, clean); }
	};
	const addJoin = (a: string, b: string, label: string) => {
		const ka = a.toLowerCase(), kb = b.toLowerCase();
		if (ka === kb) { return; }
		const key = ka < kb ? `${ka}\0${kb}` : `${kb}\0${ka}`;
		const existing = joinMap.get(key);
		if (!existing) {
			joinMap.set(key, { from: ensureTable(a).name, to: ensureTable(b).name, label });
		} else if (!existing.label && label) {
			existing.label = label;
		}
	};

	const builds = dialectBuilds(dialect);
	const parseSql = async (sql: string) => {
		for (const build of builds) {
			try {
				const parser = await loadParser(build);
				return parser.parse(sql);
			} catch {
				// 다음 호환 방언으로 재시도
			}
		}
		return undefined;
	};

	const ingestParsed = (res: ReturnType<SqlParser['parse']>, fallbackCrud: CrudKey) => {
		const ctes = new Set<string>();
		collectCtes(res.ast, ctes);
		const stmtTables = new Map<string, string>();
		for (const entry of res.tableList) {
			const [op = '', db = '', rawTable = ''] = entry.split('::');
			const name = tableNameOf(db, rawTable);
			if (!name || ctes.has(name.toLowerCase())) { continue; }
			const t = ensureTable(name);
			t.crud.add(OP_CRUD[op.toLowerCase()] ?? fallbackCrud);
			stmtTables.set(name.toLowerCase(), t.name);
			const short = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : name;
			stmtTables.set(short.toLowerCase(), t.name);
		}
		const distinctTables = [...new Set(stmtTables.values())];
		for (const entry of res.columnList) {
			const [, rawTable = '', col = ''] = entry.split('::');
			if (!col || col === '(.*)') { continue; }
			const table = rawTable && rawTable !== 'null'
				? stmtTables.get(rawTable.toLowerCase())
				: distinctTables.length === 1 ? distinctTables[0] : undefined;
			if (table) { addColumn(table, col); }
		}
		collectJoins(res.ast, ctes, addJoin);
	};

	for (const xml of xmls) {
		for (const { crud, sql } of mapperStatements(xml)) {
			const res = await parseSql(sql);
			if (res) {
				ingestParsed(res, crud);
				parsed++;
				continue;
			}
			const merge = extractMerge(sql);
			if (merge) {
				const t = ensureTable(merge.target);
				merge.ops.forEach(op => t.crud.add(op));
				if (merge.usingTable) { ensureTable(merge.usingTable).crud.add('R'); }
				if (merge.usingSql) {
					const sub = await parseSql(merge.usingSql);
					if (sub) { ingestParsed(sub, 'R'); }
				}
				parsed++;
				continue;
			}
			failed++;
		}
	}

	const tables: ExtractedTable[] = [...tableMap.values()].map(t => ({
		name: t.name,
		crud: CRUD.map(([k]) => k).filter(k => t.crud.has(k)),
		columns: [...t.columns.values()],
	}));
	return { tables, joins: [...joinMap.values()], parsed, failed };
}

/**
 * 추출한 테이블·CRUD·컬럼·조인을 기존 ERD(UsedTables)에 병합한다.
 * 이미 있는 테이블(대소문자 무시)은 자리·설명·기존 컬럼을 유지하고 CRUD와 빠진 컬럼만 추가하며,
 * 새 테이블은 기존 그림과 겹치지 않는 오른쪽 빈자리에 배치한다
 */
export function applyMapperTables(
	current: UsedTables,
	extracted: MapperExtractResult,
	makeId: () => string = () => crypto.randomUUID(),
): { data: UsedTables; added: number; updated: number; linksAdded: number; ids: string[] } {
	if (!extracted.tables.length) {
		return { data: current, added: 0, updated: 0, linksAdded: 0, ids: [] };
	}
	const existingByName = new Map(current.tables.map(t => [t.name.trim().toLowerCase(), t]));
	const updatedTables = new Map<string, UsedTable>();
	const newTables: UsedTable[] = [];
	const idByName = new Map<string, string>();
	const ids: string[] = [];
	let updated = 0;

	for (const item of extracted.tables) {
		const key = item.name.trim().toLowerCase();
		const prev = existingByName.get(key);
		if (prev) {
			idByName.set(key, prev.id);
			const nextCrud = CRUD.map(([k]) => k).filter(k => prev.crud.includes(k) || item.crud.includes(k));
			const existingCols = new Set(prev.columns.map(c => c.name.trim().toLowerCase()));
			const extraCols: UsedColumn[] = item.columns
				.filter(col => !existingCols.has(col.toLowerCase()))
				.map(name => ({ id: makeId(), name, desc: '', type: '', pk: false }));
			const crudChanged = nextCrud.length !== prev.crud.length || nextCrud.some((k, i) => k !== prev.crud[i]);
			if (crudChanged || extraCols.length) {
				updatedTables.set(prev.id, { ...prev, crud: nextCrud, columns: [...prev.columns, ...extraCols] });
				updated++;
				ids.push(prev.id);
			}
		} else {
			const id = makeId();
			idByName.set(key, id);
			ids.push(id);
			newTables.push({
				id,
				name: item.name,
				desc: '',
				crud: item.crud,
				columns: item.columns.map(name => ({ id: makeId(), name, desc: '', type: '', pk: false })),
				keysOnly: false,
				color: '',
				x: 0,
				y: 0,
			});
		}
	}

	const pairKey = (a: string, b: string) => a < b ? `${a}\0${b}` : `${b}\0${a}`;
	const existingPairs = new Set(current.links.map(l => pairKey(l.from, l.to)));
	const newLinks: TableLink[] = [];
	for (const j of extracted.joins) {
		const from = idByName.get(j.from.toLowerCase());
		const to = idByName.get(j.to.toLowerCase());
		if (!from || !to || from === to) { continue; }
		const pk = pairKey(from, to);
		if (existingPairs.has(pk)) { continue; }
		existingPairs.add(pk);
		newLinks.push({ from, to, arrow: 'none', label: j.label });
	}

	const placedNew = placeNewTables(current, newTables, newLinks);
	const tables = [...current.tables.map(t => updatedTables.get(t.id) ?? t), ...placedNew];
	const links = [...current.links, ...newLinks];

	return {
		data: newTables.length || updated || newLinks.length ? { ...current, tables, links } : current,
		added: newTables.length,
		updated,
		linksAdded: newLinks.length,
		ids,
	};
}
