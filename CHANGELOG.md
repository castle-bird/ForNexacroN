# 변경 이력

## 0.1.1

- **다른 화면으로 복사·붙여넣기**를 추가했습니다. 컴포넌트와 Dataset을 다른 `.xfdl`이나 다른 VS Code 창의 화면에 붙여 넣을 수 있습니다. 겹치지 않는 ID는 그대로 둡니다. Objects에서도 Dataset을 복사할 수 있습니다.
- **Combo·Radio의 목록 편집**을 추가했습니다. Bind 탭의 **목록 직접 입력**이나 우클릭 메뉴의 **목록 편집...**에서 컴포넌트 안의 목록을 표로 만들고 고칩니다.
- **`.xjs` 편집**을 지원합니다. VS Code 기본 편집기에서 문법 색상, 자동완성, 함수 설명, 인자 도움말, 정의 이동, 개요, 포맷을 사용할 수 있습니다. 탐색기 메뉴에 새 `.xjs` 만들기와 아이콘을 추가했습니다.
- **Source 탭**에서 XML 오류에 밑줄을 긋고 고칠 곳을 알려 줍니다. 속성에 마우스를 올리면 SDK 설명이 나옵니다. 포맷한 뒤 커서가 다른 곳으로 옮겨지거나 닫는 태그가 두 번 들어가던 문제도 수정했습니다.
- **Script 탭**에서 컴포넌트·Dataset 메서드와 화면·공통 함수에 마우스를 올리면 설명이 나옵니다. 프로젝트의 공통 함수를 자동완성, 정의 이동, JS API 패널에서 사용할 수 있습니다.
- 작업 폴더를 정션이나 짧은 경로로 열면 같은 공통 스크립트를 다른 파일로 보던 문제를 수정했습니다.
- 컴포넌트 우클릭 메뉴에 **CSS 보기**를 추가했습니다. 적용되는 XCSS 규칙을 강한 순서로 보여 주고, 고르면 원본 파일의 해당 줄을 엽니다. Grid 셀에서도 사용할 수 있습니다.
- 탐색기에서 `.xcss`에 CSS 아이콘을 표시합니다.
- VS Code 기본 편집기에서 `.xcss`를 열면 XML 태그와 스타일 영역에 문법 색상을 적용합니다. 스타일 영역은 현재 테마의 CSS 색상을 사용합니다.
- **Design 탭**에서 `PopupDiv`를 선언된 순서대로 표시합니다. 겹친 곳에 마우스를 올리면 가려진 컴포넌트의 윤곽과 이름이 나타나며, 이름을 눌러 선택할 수 있습니다. 화면을 열 때 프로젝트 XCSS의 색·글꼴·배경과 `ImageViewer`의 로컬 이미지를 불러옵니다.
- **QuickView**를 다시 열 때 바뀐 파일만 빌드하고, 바뀐 것이 없으면 빌드 없이 바로 엽니다. VS Code 밖에서 바뀐 파일과 저장하지 않은 편집, 되돌린 편집도 찾아 반영합니다. 같은 초에 두 번 저장한 파일이 이전 결과로 남거나, 테마 XCSS만 바꾸면 기본 스타일이 빠지던 문제도 QuickView와 Generate에서 함께 수정했습니다.
- **프로젝트 설정 · Generate 사이드바**를 추가하고 가독성을 정돈했습니다. 왼쪽 활동 막대의 ForNexacroN 아이콘에서 상단 Generate 버튼과 상태 줄, 자동 인식된 Tools·SDK 요약 행, 접을 수 있는 보조 설정(편집기·빌드 옵션, 백엔드·프록시)을 한눈에 확인하고 `settings.json`을 열지 않고 바꿀 수 있습니다. 현재 파일이나 전체 프로젝트를 `for-nexacro-n.generatePath` 폴더로 Generate하고 저장할 때 자동으로 실행하며, 출력 폴더의 다른 파일은 지우지 않고 스크립트 문법 오류가 있으면 이전 결과를 유지합니다.
- `gfnTransaction`처럼 `this.transaction()`을 대신 부르는 **공통 함수를 자동으로 인식**합니다. 함수 이름과 관계없이 프로젝트의 `.js`·`.xjs`·`.xadl`과 등록한 모듈에서 함수 본문을 읽어 서비스 ID, URL(본문에서 붙이는 `svc::` 포함), Dataset, 콜백, 기본값을 찾고 API 탭, ERD, Controller 이동에 사용합니다. 함수 이름과 인자 위치를 직접 넣던 `for-nexacro-n.transactionWrappers` 설정은 제거했습니다.
- **API 탭**을 추가하고 `ForWebsquare5`의 2분할 크기 조절 레이아웃·2구간 목록(`화면 API`·`공용 API`)·400ms 자동 저장·`Ctrl+Enter` 전송·응답 헤더 환경 변수 저장·쿠키 파싱 편집·탭 내부 팝업 UI/UX에 맞췄습니다. Script의 `transaction`(인자 7~9 `nDataType`·GET/POST 판별 포함)과 `DataObject`(`load`/`request`)에서 초안을 만들고, 빈 Dataset에 가짜 행을 넣지 않으며 `:N`/`:A`/`:U` 전송 필터, SSV `US` 구분 변수·`ErrorCode` 판정, Nexacro JSON 숫자 정밀도·`null` 보존, 쿠키 미리보기 일치를 반영했습니다.
- **ERD 탭**을 탭 줄 오른쪽 고정 아이콘(`type-hierarchy`)으로 배치했습니다. 화면이 쓰는 테이블, 메모, 도형을 그림으로 잇고, 연결한 MyBatis 매퍼의 SQL에서 테이블·컬럼·조인을 읽어 오거나 화면의 데이터 흐름(요청 Dataset, `transaction`·`DataObject`, 응답 Dataset·Grid·BindItem)을 Nexacro 전용 카드 색으로 그립니다. 캔버스 우상단 버튼으로 PNG 저장과 전체 화면을 실행할 수 있습니다.
- **연결 파일 언어 서버 연동과 정의 이동**을 확장했습니다. 연결 탭(Java·XML 등)에서 Ctrl+클릭·F12로 정의를 따라갈 때 현재 화면에 연결된 파일이면 해당 탭으로 바로 열고, 아니면 VS Code 편집기에서 엽니다. VS Code 언어 서버의 자동완성·호버·인자 도움말·진단(탭 오류 표시)·Java 붙여넣기 자동 import와 Script·Source Ctrl+호버 밑줄, 앞·뒤 이동 기록을 지원합니다.
- **SDK 메타정보 활용과 우측 패널 사용성**을 개선했습니다. Palette 기본 크기, `Bind` 대상(`ListView`·`DateRangePicker` 포함), Dataset 컬럼 타입, 속성 복합 열거형(`enuminfo2`·구분자)을 SDK `.info`에서 직접 읽고 `unused`/`deprecated` 메서드·이벤트를 새 제안에서 제외했습니다. 오른쪽 위·아래 패널 탭 순서를 끌어 바꿔 저장하며 Outline·Objects 전환 시 검색어와 선택 상태를 유지합니다.
- 미니맵이 긴 줄과 커서를 가리던 문제를 수정했습니다.
- **고급 레이아웃(Multi-Layout · Step · Panel · Fluid Layout)과 확장 컴포넌트**를 추가했습니다. 캔버스 위 Layout·Step 막대에서 보조 레이아웃을 추가·전환하고 위치·속성 오버라이드를 편집(신규 삽입 차단 안내 배너 포함)하며, `stepcount`가 2 이상인 화면에서 Step을 전환하고 `positionstep="-1"` 고정 컴포넌트를 표시합니다. `Panel`의 비소유 `PanelItem` 배치와 `horizontal`·`vertical`·`table` Fluid Layout(`spacing`·`horizontalgap`·`verticalgap`·정렬·래핑·`tabletemplate`·`tablecellarea`)을 캔버스에 반영하며, Palette와 캔버스에 `Panel`·`ListView`·`DateRangePicker`·차트 5종·`VideoPlayer`·`Sketch`·`GoogleMap` 등 11종(총 40종)을 추가했습니다.
- **화면 점검(Screen Check)**을 추가했습니다. Outline 검색 줄의 점검 배지와 행별 오류·경고 아이콘으로 중복 ID, 예약어 ID, 깨진 상대좌표·순환 참조·Z-order 역전, 없는 Dataset·컬럼·바인딩 대상, 끊어진 `PanelItem`, 기본 Layout에 없는 보조 Layout ID, Script 미정의 이벤트 핸들러를 실시간 검사하며, 점검 창에서 심각도 필터와 Design 선택·Source 이동을 지원합니다.
- **PositionBase(상대좌표) 시각적 연결**을 추가했습니다. 선택한 컴포넌트 중앙의 연결 핸들을 형제 컴포넌트로 끌어 `left`·`right`·`top`·`bottom` 상대좌표를 바로 연결하고, Codicon 아이콘과 고정폭 칩으로 구성한 인라인 간격 조절 바에서 `px`·`%` 값을 수정하거나 원클릭으로 해제할 수 있습니다. 선택한 컴포넌트의 참조(실선)·피참조(점선) 연결선을 표시하며, 기준 컴포넌트가 뒤에 있으면 확인 창 없이 그리는 순서를 자동 앞당겨 단일 실행 취소로 반영합니다.
- Grid 디자이너와 **Grid Contents Editor**를 추가했습니다. Grid를 더블클릭하거나 도구 줄·우클릭 메뉴의 **Grid 편집**에서 Nexacro Studio 스타일 전용 편집 창(확대 크기·최대화 버튼)을 열어 Format 탭 관리, `Head`·`Body`·`Summary` 다중 행 추가, 열·행 헤더 드래그·`Shift`/`Ctrl` 다중 선택과 일괄 크기·밴드 편집 및 삭제, 빨간 점선 크기 가이드, Cell·Column·Row·Band SDK 속성·설명 패널, 인라인 글자 편집, 화면 내 Dataset 선택 채우기, `Design Source`(`<Formats>` XML) 양방향 편집을 한 번의 실행 취소 단위로 적용할 수 있습니다.
- 캔버스에서도 `autofittype="col"` 비례 너비, 밴드(Head·Body·하단 Summary), 병합 구조, 라디오·트리 셀 표시, 라이트 스크롤바를 지원하며, 셀 범위 선택, 컬럼 너비 조정, Property·Style·Bind 탭 편집(셀별 바인딩·콤보 목록, Grid 바인딩 셀 목록), Dataset 컬럼 드롭을 할 수 있습니다. 우클릭 메뉴에서 `Summary 추가` 등을 하위 메뉴 없이 바로 실행하며, Excel 호환 셀 속성표와 캔버스 상단 Format 막대, Palette 3컬럼 즉시 생성을 지원합니다.
- 캔버스와 Outline에서 컴포넌트를 끌어 `Div`·`PopupDiv`·`Tabpage` 안팎으로 자유롭게 이동할 수 있습니다. 이동 시 새 컨테이너 기준 좌표와 `BindItem`의 `compid` 경로를 함께 갱신하며, 컨테이너 밖으로 가려진 자식도 선택·드래그 시 윤곽을 표시합니다.
- 복사·붙여넣기가 현재 선택한 컨테이너의 하위나 선택한 컴포넌트의 형제 위치로 들어가도록 고치고, Outline 단축키(`Ctrl+C`/`X`/`V`/`D`/`Delete`)와 `Ctrl+D` 즉시 복제를 추가했습니다.
- 화면 편집 사용성을 개선했습니다. `.xfdl`을 열면 Design 탭이 먼저 열리고, 탐색기에서 `.xfdl`·`.xadl`·`.xprj`에 XML 아이콘을 표시합니다. 캔버스 도구 줄에 앞·뒤 순서 변경 버튼을 추가하고, 선택 이름표를 고정폭 글꼴로 키웠으며, 소스 보기(F12)로 이동할 때 해당 요소 전체를 선택합니다.
- Script 탭에서 `this.` 뒤에 화면 컴포넌트·Dataset ID와 중첩 경로(`this.Grid00.`, `this.Div00.form.`), `set_formatid`/`formatid`의 Format ID 자동완성과 호버를 지원합니다. Script 본문에 `]]>`가 포함돼 CDATA가 분할된 파일(`]]]]><![CDATA[>`)의 편집을 지원하고, 블록 주석 들여쓰기나 따옴표 차이로 Script 포맷(`Ctrl+Alt+L`)이 거절되던 문제를 수정했습니다.

- 편집 화면을 새로 구성했습니다. 패널 크기를 끌어서 바꾸고 접거나 최대화할 수 있으며, 아이콘, 우클릭 메뉴, 알림, 설정 메뉴를 추가했습니다. 연결 탭은 추가하고 이름과 순서를 바꿀 수 있습니다.

- 캔버스에서 다른 컴포넌트에 맞춰 달라붙는 안내선, 정렬과 간격 맞춤, 상자로 여러 개 선택, 방향키 이동, 잘라내기, 그리는 순서 변경, 글자 바로 고치기를 사용할 수 있습니다.

- Palette를 묶음별로 정리하고 검색, 즐겨찾기, 캔버스로 끌어다 놓기를 추가했습니다.

- Property와 Event를 접고 펼 수 있는 표로 바꾸고 Key·Value 검색(정규식 가능)과 SDK 설명을 추가했습니다. 여러 컴포넌트의 속성과 스타일을 한 번에 바꾸고, 아무것도 선택하지 않으면 Form의 속성과 이벤트를 편집할 수 있습니다.

- Outline과 Objects에 검색, 모두 펼치기·접기, 방향키 이동, F2로 ID 바꾸기를 추가했습니다. Outline에서 항목을 끌면 그리는 순서가 바뀝니다. Dataset 편집 창은 캔버스를 쓰면서 열어 둘 수 있고, 컬럼 순서 변경과 Excel 표 붙여넣기를 지원합니다. 표가 컬럼보다 넓으면 값을 버리지 않고 알려 드립니다.

- Script, Source, 연결 탭에 미니맵, Git 변경 비교와 blame, 기호로 이동(Ctrl+Shift+O), 포맷(Ctrl+Alt+L), 코드 테마를 추가했습니다. Source 포맷은 태그의 줄바꿈과 들여쓰기만 맞춥니다. Script 탭에서는 함수를 호출할 때 인자 설명을 볼 수 있고, JS API 패널에서 컴포넌트의 메서드를 찾아 넣을 수 있습니다.

- 단축키가 포커스가 있는 곳에서만 동작합니다. 팝업이나 속성 값에서 누른 Delete, 방향키, Ctrl+Z가 뒤쪽 캔버스의 컴포넌트를 바꾸지 않습니다.

- 저장할 수 없는 글자(`]]>`)를 입력했다가 빠르게 지우면 다음 입력 전까지 문서에 반영되지 않던 문제를 수정했습니다.

- 화면마다 Controller, Service, ServiceImpl, Mapper, Mybatis 파일을 연결해 탭에서 바로 편집할 수 있습니다. 화면 이름으로 파일을 추천하고, 밖에서 바뀐 내용을 반영하며, 저장하지 않은 편집은 연결을 해제해도 VS Code 편집기에 남습니다.

- Script의 `transaction` URL에서 F12 또는 Ctrl+클릭으로 Spring Controller 메서드를 열 수 있습니다. 작업 영역 밖의 백엔드 소스는 `for-nexacro-n.backendRoots` 설정에 추가합니다.

- MyBatis Mapper 인터페이스와 매퍼 XML 사이를 F12, Ctrl+클릭, 줄 옆 M 아이콘, CodeLens로 이동할 수 있습니다. `for-nexacro-n.sqlDialect` 설정으로 연결 탭의 SQL 방언을 고릅니다.

- F12와 Ctrl+클릭으로 Source, Design, Script 사이를 이동하고 `url`과 `nexacro.open`에 적은 화면을 엽니다. 캔버스를 끌어 옮기고, Ctrl+휠로 확대하고, Alt로 컴포넌트 사이의 거리를 잴 수 있습니다. 탭을 바꿔도 선택이 유지됩니다.

- 편집할 수 있는 컴포넌트를 10종에서 29종으로 늘렸습니다. Tab의 페이지를 캔버스에서 열어 내부 컴포넌트를 편집하고, 우클릭 메뉴에서 페이지를 추가하거나 삭제하고, Property에서 SDK의 모든 속성을 검색해 바꿀 수 있습니다. Panel이 사용 중인 컴포넌트를 삭제하면 끊어진 PanelItem이 남던 문제를 수정했습니다.

- Style 탭에서 스타일 속성과 `cssclass`를 편집하고, 적용되는 `.xcss` 규칙의 줄로 이동할 수 있습니다. 캔버스가 컴포넌트에 직접 지정한 스타일, 쉼표로 구분한 `cssclass`, `.xadl`에 등록한 `.xcss`를 표시합니다.

- Objects의 Dataset 컬럼을 캔버스의 컴포넌트로 끌어 놓아 바인딩할 수 있습니다. Dataset을 Grid로 끌어 놓으면 컬럼에 맞춰 헤더와 셀을 만들거나 연결만 바꿉니다.

- 탐색기 폴더 메뉴와 명령 팔레트에서 빈 Nexacro N 화면(`.xfdl`)을 만들 수 있습니다.

- Property에서 컴포넌트 ID를 바꾸면 같은 폼의 XML 참조, Script 참조와 이벤트 함수 이름이 함께 바뀝니다. Dataset ID를 바꿀 때도 Script 참조를 갱신합니다.

- Objects에서 Dataset을 클릭하면 컬럼 목록이 펼쳐지고 더블클릭하면 편집 창이 열립니다. Bind 탭은 항목 이름을 표시하고 연결 버튼으로 바인딩을 추가합니다. Grid 셀의 목록용 Dataset(`combodataset` 등)이 ID 변경과 삭제 검사에서 빠지던 문제를 수정했습니다.

- Bind 탭에서 컴포넌트 속성과 Grid·Combo·Radio 목록을 폼 또는 전역 Dataset에 연결할 수 있습니다. 바인딩된 내부 Div 요소를 삭제하면 끊어진 BindItem이 남던 문제를 수정했습니다.

- Objects 탭에서 폼 Dataset의 컬럼과 행을 편집할 수 있습니다. Property에서 줄바꿈이 있는 값을 클릭하기만 해도 줄바꿈이 사라지던 문제를 수정했습니다.

- Outline에서 내부 Div의 계층과 숨김 요소를 확인하고 ID·유형으로 검색해 캔버스 위치로 이동할 수 있습니다.

- Design에서 컴포넌트를 더블클릭하거나 Event 탭에서 이벤트를 선택해 핸들러를 생성하고 Script로 이동할 수 있습니다.

- 팔레트에서 선택한 컴포넌트의 이름을 커서 옆에 표시합니다. 드래그를 마친 직후 문서 동기화 중에 이전 위치가 잠깐 보이던 문제를 수정했습니다.

- Palette에서 10종의 컴포넌트를 추가하고 같은 Layout의 여러 요소를 함께 이동, 복사, 붙여넣기, 삭제할 수 있습니다.
- Design에서 기본 레이아웃을 확인하고 컴포넌트 위치·크기·속성을 편집할 수 있습니다. Source와 실행 취소 기록을 공유합니다.

- QuickView에서 저장 전 화면을 격리 빌드하고, 저장 후 자동으로 새로고침합니다. 컴파일 오류와 파일 잠금을 표시하고 사용자 설정으로 백엔드 프록시를 연결할 수 있습니다.

- 초기 프로젝트 골격(Phase 0): 4계층 구조, `*.xfdl` Custom Editor, 언어 등록(`xfdl`·`xjs`·`xcss`·`xadl`·`xprj`), 빌드·린트·Knip·SDK-free 3단계 테스트 하네스, VSIX 허용 목록 검증
- Phase 1a: Windows Uninstall 레지스트리 기반 듀얼 설치본 탐색, `.xprj`/`environment.xml`/`typedefinition.xml`/`appvariables.xml`/`.xadl` 프로젝트 모델, SDK `.info` 메타정보 파서·JSON 캐시, `.xfdl`/`.xjs`(XML 래퍼) 원문 보존 CDATA 편집, Lezer 기반 `xscript5.1` 전처리·호환성 린트, `this.transaction()`/래퍼/팝업 호출 분석, CodeMirror 6 Source/Script 편집기·자동완성·호버·JS API 패널·`.xjs` 독립 언어 지원
