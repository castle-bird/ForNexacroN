# ForNexacroN

> **비공식 확장 고지**: 이 프로젝트는 Nexacro N을 위한 **비공식 오픈소스 VS Code 확장**입니다. TOBESOFT 공식 제품이 아니며, TOBESOFT의 상표·제품 리소스(SDK·엔진·메타정보·테마·CLI 등)를 저장소나 VSIX에 포함하지 않습니다. 사용 권한이 있는 로컬 Nexacro N 설치본과 사용자 프로젝트 위에서 동작합니다.

Nexacro N(v24 기준) 화면(`.xfdl`)과 프로젝트 리소스를 VS Code에서 편집하기 위한 확장입니다.

## 개발 상태

XFDL Source·Script 편집, XJS 진단과 정의 이동, 로컬 Nexacro N 24 SDK 기반 QuickView를 지원합니다.

**Design** 탭에서 기본 레이아웃의 컴포넌트를 드래그해 이동하거나 선택 테두리의 핸들로 크기를 조절할 수 있습니다. 오른쪽 Property에서 위치와 표시 속성을 수정하면 Source에 반영됩니다. Enter로 입력을 적용하고 Esc로 취소합니다. Design과 Source는 실행 취소 기록을 공유합니다. QuickView 빌드에 성공하면 생성된 Desktop 테마 CSS를 적용합니다.

**Palette**에서 Button, Edit, Combo, Calendar, Tab, Grid 등 29종 중 하나를 고릅니다. 프로젝트의 `typedefinition.xml`에 등록된 컴포넌트만 표시합니다. Form, 내부 Div, Tabpage에서 십자 커서 옆에 선택한 이름이 표시되면 원하는 위치를 클릭해 추가합니다. Esc로 배치를 취소합니다.

Tab은 위쪽 탭 버튼을 클릭해 페이지를 바꾸고, Property의 **+ Tabpage**로 페이지를 추가합니다. 선택한 Tabpage는 Delete로 삭제합니다. Property 아래쪽에서 SDK가 제공하는 나머지 속성을 이름이나 설명으로 검색해 바꿀 수 있습니다.

| Design 단축키 | 동작 |
| --- | --- |
| Ctrl 또는 Shift + 클릭 | 같은 Layout의 선택 항목 추가·해제 |
| Ctrl+A | Form 최상위의 편집 가능한 표시 요소 전체 선택 |
| Ctrl+C / Ctrl+V | 현재 편집기에서 원래 Layout에 복제. 새 ID를 발급하고 함께 복사한 요소 간 상대좌표를 연결합니다. |
| Delete | 선택 항목 삭제. 남은 요소의 상대좌표, BindItem, Panel 또는 보조 Layout에서 참조하면 삭제를 보류합니다. |
| Ctrl+Z / Ctrl+Y | 실행 취소·다시 실행 |
| F12 | 선택한 컴포넌트의 Source 위치로 이동 |
| Space 또는 휠 버튼을 누른 채 끌기 | 캔버스 이동 |
| Ctrl + 휠 | 마우스 위치를 기준으로 확대·축소 |
| Alt + 마우스 올리기 | 선택한 컴포넌트와의 거리 표시. 빈 곳에서는 Form 가장자리까지 표시합니다. |

Source와 Script에서는 **F12** 또는 **Ctrl+클릭**으로 이동합니다. 컴포넌트 태그와 `this.Div00.form.Edit00` 같은 참조는 Design의 컴포넌트로, 이벤트 함수와 공통 함수는 정의로, `Base::Popup.xfdl` 같은 파일 주소는 해당 화면으로 이동합니다. Div와 Tabpage의 `url`은 Property의 **열기** 버튼으로도 열 수 있습니다.

복제한 요소는 원래 이벤트 핸들러를 공유합니다. 삭제 시 Script 코드는 유지되므로 코드에서 삭제한 ID를 참조하는지 확인해 주세요.

컴포넌트를 더블클릭하면 SDK에서 지정한 기본 이벤트 함수로 이동합니다. 함수가 없으면 Script에 생성하고 연결합니다. **Event** 탭에서는 이벤트명이나 함수명을 검색한 뒤 원하는 행을 클릭합니다. 기본 이벤트가 없는 컴포넌트는 더블클릭하면 Event 탭이 열립니다.

Property의 **id**를 바꾸면 상대좌표, BindItem, 보조 레이아웃 등 같은 폼의 XML 참조와 Script의 `this.Button00`, `this.Div00.form.Edit00` 형태의 참조가 함께 바뀝니다. `Button00_onclick`처럼 컴포넌트 이름으로 만든 이벤트 함수의 이름도 바뀝니다. 변수에 담아 둔 참조, 문자열, 다른 파일의 참조는 직접 확인해 주세요. Ctrl+Z 한 번으로 모두 되돌립니다.

**Outline**에서 기본 레이아웃의 컴포넌트를 ID 또는 유형으로 검색합니다. 항목을 선택하면 캔버스에서 해당 위치로 이동합니다. 내부 Div는 펼치거나 접을 수 있습니다. 숨김 요소와 읽기 전용 요소는 목록에 표시되며, 상단 Outline 버튼으로 목록을 닫을 수 있습니다.

**Objects** 탭(오른쪽 아래)에서 폼의 Dataset을 추가합니다. Dataset을 클릭하면 컬럼 목록이 펼쳐지고, 더블클릭하면 ID·컬럼·행을 편집하는 창이 열립니다. Dataset이나 컬럼의 ID를 바꾸면 BindItem과 Grid 셀 등 같은 폼의 XML 참조도 함께 바뀝니다. Dataset ID는 Script의 `this.Dataset00` 참조도 함께 바뀝니다. 문자열과 수식은 바꾸지 않으며, 이전 ID가 남아 있으면 알려 드립니다. 바인딩에서 사용 중인 Dataset과 컬럼은 삭제하지 않습니다. 전역 Dataset은 목록에서 확인만 할 수 있습니다.

**Bind** 탭에서 선택한 컴포넌트의 속성을 Dataset 컬럼에 연결합니다. **+ 바인딩 추가**를 누르고 컴포넌트 속성, Dataset, 컬럼을 고른 뒤 **연결**을 누릅니다. Grid는 `binddataset`, Combo, Radio, ListBox 등은 목록용 `innerdataset`·`codecolumn`·`datacolumn`도 지정할 수 있습니다. Grid를 연결해도 셀과 컬럼은 자동으로 만들지 않습니다.

**Style** 탭에서 선택한 컴포넌트의 `cssclass`와 배경, 글꼴, 테두리 같은 스타일 속성을 바꿉니다. 비워 둔 속성에는 테마 값이 흐리게 표시되고, 값을 지우면 테마 값으로 돌아갑니다. 아래 목록에는 테마와 `.xadl`에 등록한 `.xcss`에서 이 컴포넌트에 적용되는 규칙이 우선순위 순으로 나오며, 클릭하면 해당 줄로 이동합니다. `.xcss`를 저장하면 목록이 갱신됩니다. 캔버스에는 QuickView를 빌드한 뒤 테마가 반영됩니다.

**Objects**에서 펼친 컬럼을 캔버스의 컴포넌트로 끌어 놓아도 바인딩됩니다. Edit, Combo, Calendar 같은 입력 컴포넌트는 `value`에, Button과 Static은 `text`에, ProgressBar는 `pos`에, ImageViewer는 `image`에 연결합니다. 이미 연결된 속성이면 새 컬럼으로 바꾸고 알려 드립니다. Div, Tab, Grid에는 놓을 수 없습니다.

### 서버 파일 연결과 이동

Source 오른쪽의 **Controller**, **Service**, **ServiceImpl**, **Mapper**, **Mybatis** 탭에 서버 쪽 파일을 연결해 화면과 함께 편집합니다. 연결하지 않은 탭은 흐리게 표시됩니다. 탭을 열고 화면 이름으로 추천한 파일을 고르거나 파일 이름으로 검색해 주세요. 연결 정보는 프로젝트 파일이 아니라 이 PC의 VS Code 작업 영역 저장소에 화면별로 저장됩니다.

연결 탭에서 **Ctrl+S**를 누르면 화면이 아니라 연결한 파일을 저장합니다. 저장하지 않은 파일은 탭에 ●로 표시됩니다. 저장하기 전에 연결을 해제하거나 화면을 닫으면 편집한 내용을 VS Code 편집기로 열어 둡니다. 다른 프로그램이 같은 위치를 바꾸면 최신 내용을 표시하고 알려 드리며, 방금 입력한 내용은 Ctrl+Z로 되찾을 수 있습니다.

| 위치 | F12 또는 Ctrl+클릭 |
| --- | --- |
| Script의 `this.transaction(...)` 또는 `transactionWrappers`에 등록한 함수의 URL 인자 | 요청을 처리하는 Spring Controller 메서드 |
| Mapper 인터페이스의 메서드 또는 인터페이스 이름 | 매퍼 XML의 문 `id` 또는 `namespace` |
| 매퍼 XML의 문 `id` 또는 `namespace` | Mapper 인터페이스의 메서드 또는 인터페이스 이름 |

URL의 `서비스::경로`는 `typedefinition.xml`의 서비스 주소로 풀고, 서버 주소, 컨텍스트 경로, 쿼리와 `.do` 같은 확장자를 뺀 뒤 `@RequestMapping`, `@GetMapping` 등의 경로와 비교합니다. 맞는 메서드가 여럿이면 `@ParamDataSet` 이름이 많이 겹치는 순서로 보여 드립니다. 문자열을 이어 붙인 URL은 지원하지 않습니다. 이동할 파일이 연결되어 있으면 그 탭에서, 아니면 VS Code 편집기에서 엽니다.

Mapper 이동은 연결 탭의 줄 옆 **M** 아이콘과 VS Code 편집기의 CodeLens에서도 사용할 수 있습니다.

| 설정 | 설명 |
| --- | --- |
| `for-nexacro-n.backendRoots` | 작업 영역 밖에 있는 서버 소스 폴더 목록 |
| `for-nexacro-n.sqlDialect` | 연결 탭의 SQL 색상과 키워드 자동완성 방언(`standard`, `oracle`, `mysql`, `mariadb`, `postgresql`, `mssql`, `sqlite`) |

파일을 찾을 때 `node_modules`, `target`, `build`, `bin`, `out`, `dist`와 Nexacro 생성 결과 폴더는 제외합니다.

### 화면 생성과 미리보기

탐색기에서 폴더를 우클릭하고 **새 Nexacro N 화면...**을 선택하면 빈 `.xfdl`을 만듭니다. 명령 팔레트에서도 실행할 수 있습니다. `typedefinition.xml`에 form 서비스로 등록되지 않은 폴더에서는 QuickView를 사용할 수 없으므로 안내를 표시합니다.

신뢰할 수 있는 로컬 Windows 작업 영역에서 `.xfdl`을 열고 상단의 **QuickView**를 누르면 현재 화면이 브라우저에 열립니다. 미리보기 중인 화면의 미저장 변경은 빌드용 복사본에만 반영합니다. 이후 파일을 저장하면 프로젝트를 다시 빌드합니다. 컴파일 오류는 VS Code의 문제 탭에서 확인할 수 있습니다.

Nexacro Studio에서 같은 화면을 열어 두면 파일 잠금(`EBUSY`)으로 저장이 실패할 수 있습니다. Studio에서 해당 화면을 닫은 뒤 VS Code에서 저장을 다시 시도해 주세요. Design에서는 폼 밖의 컴포넌트도 선택해 폼 안으로 옮길 수 있습니다.

백엔드 프록시는 사용자 설정 `for-nexacro-n.quickViewProxyOrigins`에 넣은 HTTP(S) 출처 중 프로젝트에 선언된 서비스에만 적용됩니다.

## 라이선스

[MIT](LICENSE)
