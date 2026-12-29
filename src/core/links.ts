import type { TransactionWrapperConfig } from './calls';
import type { SqlDialect } from './codeOptions';
import type { LinkSuggestion } from './linkSuggest';
import type { MapperLinkMark } from './mapperLink';

/** 화면마다 연결하는 서버 쪽 파일 탭 */
export const LINK_TABS = [
	{ id: 'controller', label: 'Controller' },
	{ id: 'service', label: 'Service' },
	{ id: 'serviceImpl', label: 'ServiceImpl' },
	{ id: 'mapper', label: 'Mapper' },
	{ id: 'mybatis', label: 'Mybatis' },
] as const;
export type LinkTab = typeof LINK_TABS[number];
export type LinkKind = LinkTab['id'];
/** 편집기 탭 상태에서 `source`·`script`와 겹치지 않는 연결 탭 이름 */
export type LinkTarget = `link:${LinkKind}`;
export const linkTarget = (kind: LinkKind): LinkTarget => `link:${kind}`;

export const LINK_EXTS = ['.java', '.xml', '.sql', '.js', '.css'];

/** 경로 앞뒤 공백·따옴표 제거(Windows "경로로 복사"는 따옴표를 붙인다) */
export const cleanPath = (input: string) => input.trim().replace(/^(["'])(.*)\1$/, '$2').trim();

/** 0부터 시작하는 줄·글자 범위 */
export interface TextSpan {
	line: number;
	ch: number;
	endLine: number;
	endCh: number;
}

export type LinkToWebview =
	| { type: 'linkOptions'; sqlDialect: SqlDialect; transactionWrappers: TransactionWrapperConfig[] }
	/** path가 없으면 연결 안 함, text가 없으면 파일을 찾지 못함. token은 연결마다 다르고 파일 이름이 바뀌어도 그대로다 */
	| { type: 'linked'; kind: LinkKind; token?: number; path?: string; text?: string; version?: number; dirty?: boolean }
	/** 문서가 보낸 글과 다르면(거부, 그사이 밖에서 바뀜) text로 지금 내용을 같이 보내 웹뷰가 합친다 */
	| { type: 'linkAck'; kind: LinkKind; token: number; requestId: number; ok: boolean; version: number; text?: string }
	| { type: 'linkFiles'; kind: LinkKind; query: string; files: LinkSuggestion[]; suggestions: LinkSuggestion[] }
	| { type: 'mapperLinks'; kind: LinkKind; token: number; version: number; items: MapperLinkMark[] }
	| { type: 'revealLink'; kind: LinkKind; range: TextSpan }
	| { type: 'linkNotice'; message: string };

export type LinkToExtension =
	/** path가 없으면 파일 선택 창 */
	| { type: 'link'; kind: LinkKind; path?: string }
	| { type: 'unlink' | 'openLink' | 'saveLink'; kind: LinkKind; token: number }
	| { type: 'findLinkFiles'; kind: LinkKind; query: string }
	/** base는 웹뷰가 text를 고치기 시작한 내용(version의 글) */
	| { type: 'setLinkText'; kind: LinkKind; token: number; requestId: number; version: number; base: string; text: string }
	/** requestId의 확인을 기다리는 동안 더 입력한 최신 글. 웹뷰가 먼저 닫혀도 잃지 않게 바로 보낸다. text가 없으면 지운다 */
	| { type: 'linkDraft'; kind: LinkKind; token: number; requestId: number; text?: string }
	| { type: 'mapperJump'; kind: LinkKind; token: number; version: number; line: number; ch: number }
	| { type: 'openTransaction'; url: string; inDatasets?: string; outDatasets?: string };
