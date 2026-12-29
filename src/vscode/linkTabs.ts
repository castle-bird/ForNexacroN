// From ForWebsquare5 2d25d28 (src/vscode/linkTabs.ts).
// 연결 탭 목록(모든 화면 공통, globalState)과 추가·이름 변경·삭제. 연결한 파일은 links.ts가 다룬다
import * as vscode from 'vscode';
import { LINK_EXTS, readLinkTabs, tabNameProblem, type LinkTab } from '../core/links';

const LINK_TABS = 'for-nexacro-n.linkTabs';

/** 등록하기 전에는 기본 탭을 쓴다 */
let globalState: vscode.Memento | undefined;
/** from: 탭을 추가한 화면(그 화면만 select 탭으로 넘어간다). removed: 지운 탭 */
const tabsChanged = new vscode.EventEmitter<{ from?: unknown; select?: string; removed?: string }>();
export const onTabsChanged = tabsChanged.event;

export function registerLinkTabs(context: Pick<vscode.ExtensionContext, 'globalState'>): void {
	({ globalState } = context);
}

export const linkTabs = () => readLinkTabs(globalState?.get(LINK_TABS));
export const linkTab = (id: string) => linkTabs().find(tab => tab.id === id);

async function saveLinkTabs(tabs: LinkTab[], change: { from?: unknown; select?: string; removed?: string } = {}): Promise<void> {
	await globalState?.update(LINK_TABS, tabs);
	tabsChanged.fire(change);
}

/** 이름 입력: 입력하는 동안 다른 화면에서 탭이 바뀌었을 수 있어, 확인 뒤 지금 목록으로 다시 검사한다 */
async function askName(options: vscode.InputBoxOptions, others: () => LinkTab[]): Promise<string | undefined> {
	const label = (await vscode.window.showInputBox({ ...options, validateInput: value => tabNameProblem(value, others()) }))?.trim();
	const problem = label && tabNameProblem(label, others());
	if (problem) {
		void vscode.window.showWarningMessage(problem);
	}
	return problem ? undefined : label;
}

/** + 버튼: 이름을 받아 모든 화면에 탭 추가, from 화면은 그 탭으로 */
export async function addLinkTab(from: unknown): Promise<void> {
	const label = await askName({ title: '연결 탭 추가', prompt: `탭 이름을 입력해 주세요. 연결할 수 있는 파일은 ${LINK_EXTS.join('·')}입니다.` }, linkTabs);
	if (label) {
		// 지운 탭의 id를 다시 쓰면 다른 작업 영역에 남은 옛 연결이 새 탭에 나타난다
		const id = crypto.randomUUID();
		await saveLinkTabs([...linkTabs(), { id, label }], { from, select: id });
	}
}

/** 이름 변경: 모든 화면에서 바뀌고 탭 자리와 연결은 그대로 */
export async function renameLinkTab(id: string): Promise<void> {
	const tab = linkTab(id);
	const others = () => linkTabs().filter(item => item.id !== id);
	const label = tab && await askName({ title: '탭 이름 변경', value: tab.label, valueSelection: [0, tab.label.length] }, others);
	if (label && label !== linkTab(id)?.label) {
		await saveLinkTabs(linkTabs().map(item => item.id === id ? { ...item, label } : item));
	}
}

/** 삭제: 모든 화면에서 탭과 연결 정보가 없어진다(파일은 그대로) */
export async function removeLinkTab(id: string): Promise<void> {
	const tab = linkTab(id);
	const pick = tab && await vscode.window.showWarningMessage(`'${tab.label}' 탭을 삭제할까요?`, {
		modal: true,
		detail: '모든 화면에서 이 탭과 연결 정보가 지워집니다. 연결했던 파일은 그대로이고, 저장하지 않은 변경은 VS Code 편집기로 열어 둡니다.',
	}, '삭제');
	if (pick === '삭제') {
		await saveLinkTabs(linkTabs().filter(item => item.id !== id), { removed: id });
	}
}
