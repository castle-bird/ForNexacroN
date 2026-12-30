import type { TransactionWrapperConfig } from './calls';
import type { CodeOptions } from './codeOptions';
import type { LinkSuggestion } from './linkSuggest';
import type { MapperLinkMark } from './mapperLink';

/** 화면마다 서버 쪽 파일을 연결하는 탭. 탭 목록은 모든 화면이 같이 쓰고, 연결한 파일은 화면마다 다르다 */
export interface LinkTab {
	/** 연결 정보와 메시지에 쓰는 고정 값 */
	id: LinkKind;
	/** 화면에 보이는 이름 */
	label: string;
}
export type LinkKind = string;

export const DEFAULT_LINK_TABS: readonly LinkTab[] = [
	{ id: 'controller', label: 'Controller' },
	{ id: 'service', label: 'Service' },
	{ id: 'serviceImpl', label: 'ServiceImpl' },
	{ id: 'mapper', label: 'Mapper' },
	{ id: 'mybatis', label: 'Mybatis' },
];
/** 편집기 탭 상태에서 `source`·`script`와 겹치지 않는 연결 탭 이름 */
export type LinkTarget = `link:${LinkKind}`;
export const linkTarget = (kind: LinkKind): LinkTarget => `link:${kind}`;

const isLinkTab = (value: unknown): value is LinkTab => {
	const tab = value as LinkTab | null;
	return typeof tab?.id === 'string' && typeof tab.label === 'string';
};

/** 저장된 탭 목록. 없거나 모양이 틀리면 기본 탭 */
export const readLinkTabs = (stored: unknown): LinkTab[] =>
	Array.isArray(stored) && stored.every(isLinkTab) ? stored.map(({ id, label }) => ({ id, label })) : [...DEFAULT_LINK_TABS];

/** 새 탭 이름으로 쓸 수 없으면 이유. 대소문자만 다른 이름도 겹친다 */
export function tabNameProblem(input: string, tabs: readonly LinkTab[]): string | undefined {
	const name = input.trim();
	if (!name) {
		return '탭 이름을 입력해 주세요.';
	}
	if (name.length > 30) {
		return '탭 이름은 30자까지 쓸 수 있습니다.';
	}
	return ['Design', 'Script', 'Source', 'API', 'ERD', ...tabs.map(tab => tab.label)].some(other => other.toLowerCase() === name.toLowerCase())
		? `이미 있는 탭 이름입니다: ${name}` : undefined;
}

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
	/** select는 방금 추가해 바로 보여 줄 탭 */
	| { type: 'linkTabs'; tabs: LinkTab[]; select?: LinkKind }
	| ({ type: 'linkOptions'; transactionWrappers: TransactionWrapperConfig[] } & CodeOptions)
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
	| { type: 'addTab' }
	| { type: 'renameTab' | 'removeTab'; kind: LinkKind }
	| { type: 'unlink' | 'openLink' | 'saveLink'; kind: LinkKind; token: number }
	| { type: 'findLinkFiles'; kind: LinkKind; query: string }
	/** base는 웹뷰가 text를 고치기 시작한 내용(version의 글) */
	| { type: 'setLinkText'; kind: LinkKind; token: number; requestId: number; version: number; base: string; text: string }
	/** requestId의 확인을 기다리는 동안 더 입력한 최신 글. 웹뷰가 먼저 닫혀도 잃지 않게 바로 보낸다. text가 없으면 지운다 */
	| { type: 'linkDraft'; kind: LinkKind; token: number; requestId: number; text?: string }
	| { type: 'mapperJump'; kind: LinkKind; token: number; version: number; line: number; ch: number }
	| { type: 'openTransaction'; url: string; inDatasets?: string; outDatasets?: string };
