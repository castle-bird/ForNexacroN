// API 탭: 화면의 transaction·DataObject 호출을 바로 보내 본다. 왼쪽 얇은 목록(화면 API·공용 API), 오른쪽 요청·응답 카드.
// 전송과 저장은 확장 호스트가 한다(vscode/apiTest.ts). 다른 탭에 다녀와도 작성 중인 요청과 응답이 남는다(keepMounted)
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Group, Panel, Separator, usePanelRef, type PanelImperativeHandle } from 'react-resizable-panels';
import { clsx } from 'clsx';
import { emptyRequest, resolveRequest } from '../../core/apiTest';
import { parseCurl } from '../../core/apiCurl';
import { transactionDrafts } from '../../core/apiDrafts';
import { errorMessage } from '../../core/errors';
import { extractFormDatasets, formScopes } from '../../core/nexacroData';
import { extractScriptBlock } from '../../core/xfdl';
import { useLinkStore } from '../linkStore';
import { isUndoRedo } from '../keys';
import { currentText, notify, useEditorStore } from '../store';
import { CookiePop, CurlImportPop, EnvPop } from './apiDialogs';
import { ApiRequestPane } from './apiRequestPane';
import type { ApiScope } from './apiRequestStore';
import { ApiResponsePane } from './apiResponsePane';
import { useApiSession } from './apiSession';
import { ApiSidebar, pathOf, type ApiPopupName, type Renaming } from './apiSidebar';

/** 화면 원문에서 읽은 호출 초안과 Dataset. 원문 하나를 한 번만 해석해 같이 쓴다 */
function useFormRequests() {
	const formXml = useEditorStore(currentText) ?? '';
	const docScript = useEditorStore(state => state.doc?.scriptText) ?? '';
	const project = useEditorStore(state => state.project);
	const wrappers = useLinkStore(state => state.transactionWrappers);
	const form = useMemo(() => {
		const scopes = formScopes(formXml);
		return { scopes, datasets: extractFormDatasets(scopes) };
	}, [formXml]);
	const drafts = useMemo(() => transactionDrafts(formXml, extractScriptBlock(formXml)?.text ?? docScript, {
		wrappers, serviceUrls: project?.serviceUrls, formServiceUri: project?.formServiceUri, globalDatasets: project?.globalDatasets, ...form,
	}), [docScript, form, formXml, project, wrappers]);
	return { drafts, datasets: form.datasets };
}

/** 이보다 좁으면 요청 카드 자리가 모자라 목록을 접는다 */
const NARROW = 480;

/** 좁아질 때 목록을 접고 다시 넓어지면 편다. 그 사이 사용자가 직접 펴고 접는 것은 그대로 둔다 */
function useNarrowCollapse(root: RefObject<HTMLElement | null>, side: RefObject<PanelImperativeHandle | null>) {
	useEffect(() => {
		const element = root.current;
		if (!element) { return; }
		let narrow = false, collapsed = false;
		const observer = new ResizeObserver(() => {
			const width = element.clientWidth, panel = side.current;
			// 다른 탭에 가 있는 동안은 폭이 0이다
			if (!width || !panel || (width < NARROW) === narrow) { return; }
			narrow = width < NARROW;
			if (narrow) { collapsed = !panel.isCollapsed(); panel.collapse(); } else if (collapsed) { panel.expand(); }
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, [root, side]);
}

export function TestPane() {
	const { drafts, datasets } = useFormRequests();
	const api = useApiSession(drafts);
	const { config, req, source, key } = api;
	const [popup, setPopup] = useState<ApiPopupName>();
	const [renaming, setRenaming] = useState<Renaming>();
	const [sideOpen, setSideOpen] = useState(true);
	const root = useRef<HTMLElement>(null);
	const side = usePanelRef();
	const urlInput = useRef<HTMLInputElement>(null);
	useNarrowCollapse(root, side);

	const sendCurrent = useRef(() => {});
	useLayoutEffect(() => {
		sendCurrent.current = () => { if (req) { api.send(source, req, api.title); } };
	});

	const closePopup = () => setPopup(undefined);
	const focusUrl = () => {
		setTimeout(() => {
			const input = urlInput.current;
			input?.focus();
			input?.setSelectionRange(input.value.length, input.value.length);
		}, 0);
	};
	const rename = (name?: string, entered?: boolean) => {
		if (!renaming) { return; }
		if (name?.trim()) { api.rename(renaming.scope, renaming.id, name.trim()); }
		setRenaming(undefined);
		if (entered && renaming.where === 'title') { focusUrl(); }
	};
	/** 목록 끝에 넣고 연 뒤 이름부터 정하게 한다 */
	const add = (scope: ApiScope) => setRenaming({ scope, id: api.add(scope), where: 'title' });
	const importCurl = (text: string) => {
		try {
			const { request, insecure } = parseCurl(text.trim());
			api.add('saved', { ...emptyRequest(), ...request, ...insecure && { insecure } }, `${request.method} ${pathOf(request.url).split('?')[0]}`);
			notify('cURL 명령을 화면 API에 추가했습니다.');
			closePopup();
			focusUrl();
		} catch (error) { notify(`cURL을 가져오지 못했습니다. ${errorMessage(error)}`, true); }
	};
	const retryInsecure = () => {
		const next = api.update({ insecure: true });
		if (next) { api.send(source, next, api.title); }
	};
	/** Ctrl+Enter: 본문 편집기의 빈 줄 넣기보다 먼저 받아 보낸다 */
	const sendByKey = (event: KeyboardEvent) => {
		const target = event.target instanceof HTMLInputElement ? event.target : undefined;
		if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.altKey || event.nativeEvent.isComposing || popup || !req
			|| target?.matches('.api-card-rename, .api-item-rename')) { return; }
		event.preventDefault();
		event.stopPropagation();
		if (api.sending || event.repeat) { return; }
		// Dataset 표의 이름 칸은 포커스를 잃을 때 저장한다. 입력하던 값까지 보내게 먼저 저장한다
		const field = target?.closest('.api-dataset') ? target : undefined;
		if (field) { flushSync(() => field.blur()); }
		sendCurrent.current();
		field?.focus();
	};

	const { result } = api;
	return <section ref={root} className="api-test" aria-label="API 테스트" tabIndex={-1} onKeyDownCapture={sendByKey} onKeyDown={event => {
		if (isUndoRedo(event.nativeEvent)) { event.stopPropagation(); }
		if (event.key === 'Escape' && popup) { event.stopPropagation(); closePopup(); }
	}}>
		<Group orientation="horizontal" className="api-test-layout">
			<Panel id="api-test-side" panelRef={side} defaultSize={240} minSize={170} maxSize="45%" collapsible collapsedSize={0}
				onResize={size => setSideOpen(size.asPercentage > 0)}>
				<ApiSidebar api={api} open={sideOpen} popup={popup} renaming={renaming} onPopup={name => setPopup(old => old === name ? undefined : name)}
					onRenaming={setRenaming} onRename={rename} onAdd={add} />
			</Panel>
			<Separator className={clsx('resizer', { collapsed: !sideOpen })} />
			<Panel id="api-test-main" minSize={260}>
				<Group orientation="vertical" className="api-main">
					<Panel id="api-test-request" defaultSize="58%" minSize={150}>
						<ApiRequestPane api={api} datasets={datasets} urlInput={urlInput} sideOpen={sideOpen} onOpenEnv={() => setPopup('env')}
							onSide={() => { if (side.current?.isCollapsed()) { side.current.expand(); } else { side.current?.collapse(); } }}
							renaming={renaming?.where === 'title' && 'id' in source && source.kind === renaming.scope && source.id === renaming.id}
							onRenaming={() => { if (source.kind === 'saved' || source.kind === 'shared') { setRenaming({ scope: source.kind, id: source.id, where: 'title' }); } }}
							onRename={rename} />
					</Panel>
					<Separator className="resizer" />
					<Panel id="api-test-response" minSize={100}>
						<ApiResponsePane api={api} onRetryInsecure={retryInsecure}
							canRetryInsecure={!!result?.error && !!req && !req.insecure && result.sent === JSON.stringify([key, req, api.env])} />
					</Panel>
				</Group>
			</Panel>
		</Group>
		{popup === 'env' && config && <EnvPop config={config} onClose={closePopup} onSave={next => { api.saveConfig(next); closePopup(); }} />}
		{popup === 'cookies' && <CookiePop cookies={api.cookies} url={req ? resolveRequest(req, api.env).url : ''} onClose={closePopup} />}
		{popup === 'curl' && <CurlImportPop onClose={closePopup} onImport={importCurl} />}
	</section>;
}
