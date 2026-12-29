const SQL_DIALECTS = ['standard', 'oracle', 'mysql', 'mariadb', 'postgresql', 'mssql', 'sqlite'] as const;
export type SqlDialect = typeof SQL_DIALECTS[number];

/** 설정값이 목록에 없으면 standard */
export const readSqlDialect = (value: unknown): SqlDialect => SQL_DIALECTS.find(d => d === value) ?? 'standard';
