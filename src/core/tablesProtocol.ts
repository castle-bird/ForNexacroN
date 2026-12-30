// ERD 사용 테이블 저장소와 웹뷰가 주고받는 메시지
import type { UsedTables } from './tables';

export type TablesToExtension =
	| { type: 'loadUsedTables' }
	/** folder: 웹뷰가 보고 있던 저장 폴더. 그사이 폴더가 바뀌었으면 저장하지 않는다 */
	| { type: 'saveUsedTables'; data: UsedTables; folder?: string }
	/** pick: 폴더 고르기 창, 아니면 기본 위치(확장 저장 폴더) */
	| { type: 'chooseTablesFolder'; pick: boolean }
	/** ERD 그림 PNG(data URL): 저장 위치를 물어 저장 */
	| { type: 'saveTablesImage'; dataUrl: string };

/** external: 바깥에서 고친 JSON을 다시 읽은 것 */
export type TablesToWebview = { type: 'usedTables'; folder?: string; file?: string; data?: UsedTables; error?: string; external?: boolean };
