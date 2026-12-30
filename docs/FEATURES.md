# 기능 설명

[README](../README.md)에 요약한 기능을 자세히 적은 문서입니다.

## 화면 구성

`.xfdl`을 열면 Design 탭이 먼저 열리며, Design, Script, Source, API, ERD 탭과 서버 파일을 연결하는 탭이 나옵니다. 오른쪽 위에는 Property·Event·Bind·Style이, 오른쪽 아래에는 Outline·Objects가 있습니다.

- 패널 사이의 선을 끌어 크기를 바꿉니다. 탭 줄 오른쪽 버튼으로 오른쪽 패널을 접고, 각 패널의 최대화 버튼이나 탭 줄의 빈 곳을 더블클릭해 한쪽만 크게 봅니다.
- 연결 탭은 끌어서 순서를 바꾸고, **+** 버튼으로 추가합니다. 이름 변경과 삭제는 우클릭 메뉴에 있습니다.
- 마우스의 뒤로·앞으로 버튼으로 이전에 보던 탭으로 돌아갑니다.
- 탭 줄의 **톱니바퀴**에서 환경 설정, 탭 줄 위치, 패널 글꼴, 애니메이션, 코드 테마, SQL 방언, 미니맵, Git blame을 바꿉니다. 모든 화면에 함께 적용됩니다.

## Design

기본 레이아웃의 컴포넌트를 끌어 옮기고, 선택 테두리의 핸들로 크기를 조절합니다. Design과 Source는 실행 취소 기록을 공유하므로 어느 쪽에서 고쳐도 Ctrl+Z로 되돌릴 수 있습니다. QuickView 빌드에 성공하면 생성된 Desktop 테마를 캔버스에 적용합니다.

- **안내선**: 끌거나 크기를 바꿀 때 다른 컴포넌트와 Form의 가장자리, 가운데에 맞으면 안내선이 나타나고 달라붙습니다. Ctrl을 누르고 있으면 달라붙지 않습니다.
- **여러 개 선택**: Ctrl 또는 Shift를 누른 채 클릭하거나 빈 곳을 끌어 상자로 고릅니다. 같은 Layout의 컴포넌트끼리만 함께 선택됩니다.
- **정렬**: 여러 개를 고르면 캔버스 위 도구 줄과 우클릭 메뉴에서 가장자리·가운데 맞춤, 같은 너비·높이, 같은 간격을 적용합니다. 처음 고른 컴포넌트가 기준입니다. 최소·최대 크기 때문에 맞출 수 없으면 바꾸지 않고 알려 드립니다.
- **상대좌표 연결(PositionBase)**: 단일 컴포넌트를 선택하면 가운데에 연결 핸들이 나타납니다. 핸들을 같은 Layout의 형제 컴포넌트로 끌면 방향에 맞춰 `left`·`right`·`top`·`bottom` 상대좌표가 연결되고, 인라인 간격 조절 바에서 `px`·`%` 값을 고치거나 연결을 해제할 수 있습니다. 기준 컴포넌트가 그리는 순서상 뒤에 있으면 확인 창 없이 앞으로 당겨 한 번의 실행 취소 단위로 적용하며, 순환 참조와 기준 순서를 깨는 Z-order 이동은 차단합니다. 선택한 컴포넌트가 참조하는 상대좌표는 빨간 실선(클릭해 편집)으로, 참조받는 상대좌표는 빨간 점선으로 표시됩니다.
- **보조 레이아웃(Multi-Layout)과 Step**: 캔버스 위 Layout 막대에서 보조 레이아웃을 추가하거나 전환해 기존 컴포넌트의 위치·속성 오버라이드를 편집할 수 있습니다. 보조 레이아웃에서는 신규 컴포넌트 삽입·삭제와 상대좌표 연결을 차단하고 상단 안내 배너에서 기본 레이아웃으로 돌아갈 수 있습니다. 기본 Layout에 `stepcount`가 2 이상이면 Step 전환 막대가 나타나며, `positionstep="-1"` 컴포넌트는 모든 Step에 고정 표시됩니다.
- **Panel과 Fluid Layout**: `<Layout type="horizontal|vertical|table">`과 `Panel`(비소유 `<PanelItem>` 참조)의 흐름·표 배치를 캔버스에 반영합니다. `spacing`·`horizontalgap`·`verticalgap`·정렬·`flexwrap`·`flexgrow`·`flexshrink`·`layoutorder`·`tabletemplate`·`tablecellarea`를 지원하며, Outline이나 캔버스에서 `Panel` 안팎으로 컴포넌트를 끌어 `PanelItem` 연결을 추가·해제·재정렬할 수 있습니다.
- **컨테이너 이동**: 컴포넌트를 끌어 `Div`·`PopupDiv`·열린 `Tabpage`·`Panel` 안으로 넣거나 바깥으로 뺄 수 있습니다. 이동하면 새 컨테이너 기준으로 좌표와 `BindItem`의 `compid` 경로를 함께 바꿉니다. 컨테이너 경계 밖으로 가려진 자식도 선택하거나 끌 때 윤곽이 표시됩니다.
- **순서**: 겹친 컴포넌트는 캔버스 위 도구 줄이나 우클릭 메뉴의 **순서**에서 앞이나 뒤로 보냅니다. Outline에서 끌어 순서나 소속 컨테이너를 바꿀 수도 있습니다.
- **글자 고치기**: Button, Static처럼 글자가 있는 컴포넌트를 고르고 Enter를 누르면 캔버스에서 바로 입력합니다.
- **배지**: 바인딩된 컴포넌트와 이벤트 함수가 연결된 컴포넌트에 작은 점이 표시됩니다.

| 단축키 | 동작 |
| --- | --- |
| Ctrl 또는 Shift + 클릭 | 선택 항목 추가·해제 |
| Ctrl+A | Form 최상위의 편집 가능한 표시 요소 모두 선택 |
| 방향키 / Shift + 방향키 | 1px / 10px 이동 |
| Enter | 글자 고치기 |
| F2 | 부모 선택(Outline에서 고른 뒤에는 ID 바꾸기) |
| Ctrl+X / Ctrl+C / Ctrl+V | 잘라내기, 복사, 선택한 컨테이너 안이나 형제로 붙여넣기 |
| Ctrl+D | 선택한 컴포넌트를 같은 Layout에 바로 복제 |
| Delete | 삭제 |
| Ctrl+Z / Ctrl+Y | 실행 취소, 다시 실행 |
| F12 | 선택한 컴포넌트나 셀의 Source 위치로 이동하고 해당 태그 범위를 선택 |
| Space 또는 휠 버튼을 누른 채 끌기 | 캔버스 이동 |
| Ctrl + 휠 | 마우스 위치를 기준으로 확대·축소 |
| Alt + 마우스 올리기 | 선택한 컴포넌트와의 거리 표시. 빈 곳에서는 Form 가장자리까지 표시 |
| Esc | 배치, 끌기, 상자 선택 취소 |

붙여 넣은 컴포넌트는 새 ID를 받고, 함께 복사한 컴포넌트 사이의 상대좌표는 새 ID로 연결됩니다. 원래 이벤트 함수는 함께 사용합니다. 남은 요소의 상대좌표, BindItem, Panel, 보조 Layout에서 참조하는 컴포넌트는 삭제하지 않고 이유를 알려 드립니다. 삭제해도 Script 코드는 그대로 두므로 삭제한 ID를 쓰는 코드가 있는지 확인해 주세요.

### Grid 편집

- Grid를 더블클릭하거나 Format 막대의 **Grid 편집**, 우클릭 메뉴의 **Grid 편집...**을 누르면 **Grid Contents Editor**가 열립니다. 제목 줄의 버튼이나 더블클릭으로 최대화할 수 있고, 상단 Format 탭 바(`default`, `+` 등)에서 Format을 추가·복사·이름 변경·삭제·기본 지정합니다. 도구 줄의 **Head**·**Body**·**Summary** 버튼으로 각 밴드에 여러 행을 계속 추가할 수 있으며, 열(`col0`…)·행(`row0`…) 머리글을 클릭·드래그·`Shift+클릭`·`Ctrl+클릭`으로 여러 개 선택해 오른쪽 속성 표에서 `size`·`band`를 한꺼번에 바꾸거나 일괄 삭제할 수 있습니다. 셀을 더블클릭하거나 Enter를 누르면 글자를 바로 고칠 수 있고, **Dataset 채우기** 메뉴에서 화면의 Dataset을 골라 현재 Format을 구성할 수 있습니다. 하단 **Design Source** 탭에서 `<Formats>` XML을 직접 편집해 양방향으로 반영하며, **확인**을 누르면 Ctrl+Z 한 번으로 되돌릴 수 있게 적용됩니다.
- 캔버스에서도 직접 컬럼 너비(`autofittype="col"` 비례 맞춤 포함)와 행 높이, 병합 셀, Head·Body·하단 Summary와 좌우 고정 컬럼을 확인하고 편집할 수 있습니다. 너비가 0인 컬럼은 숨깁니다. 셀에 바인딩, 수식, 체크·라디오·콤보·트리 등 표시 유형과 하위 셀을 표시합니다.
- 선택한 Grid의 셀을 클릭하거나 Shift+클릭 또는 드래그로 범위를 선택합니다. 가장자리까지 끌면 자동 스크롤됩니다. 컬럼 오른쪽 경계를 끌어 너비를 바꾸고 Grid 이름표를 끌어 이동합니다. Esc 또는 F2로 Grid 선택에 돌아가고 F12로 Source의 해당 셀 태그로 이동합니다.
- Property와 Style에서 셀 여러 개를 한 번에 편집하고 Ctrl+Z 한 번으로 되돌립니다. Bind 탭에서는 Grid 선택 시 바인딩된 셀 목록을 보여 주며 클릭해 해당 셀로 이동할 수 있고, 셀 선택 시 `text` 컬럼 바인딩과 콤보 목록(`combodataset`·`combocodecol`·`combodatacol`)을 Dataset·컬럼 후보와 함께 편집합니다.
- 우클릭 메뉴에서 셀 병합·해제, 컬럼 삽입·이동·삭제, 행 삽입·삭제, `Summary 추가` 등 없는 밴드 추가를 바로 실행할 수 있습니다. 하위 셀이 있는 셀은 읽기 전용입니다.
- 캔버스 위 Format 막대에서 Format을 전환하거나 현재 Format을 복사해 추가할 수 있습니다. Format을 삭제하거나 기본 Format으로 지정할 수도 있습니다.
- **셀 속성표**에서 Head·Body·Summary를 편집합니다. 범위 선택, Excel과 TSV 복사·잘라내기·붙여넣기, 반복 채우기, 창 내부 실행 취소·다시 실행, Format 전환 및 **모든 속성 보기**를 지원합니다. 적용한 변경은 Ctrl+Z 한 번으로 되돌립니다.
- Palette에서 Grid를 배치하면 기본 3컬럼(Head·Body) Grid가 바로 추가됩니다. Dataset 컬럼에 맞춰 구성하려면 Objects의 Dataset을 Grid로 끌어 놓아 주세요.

### Palette

탭 줄 왼쪽 버튼으로 엽니다. 컴포넌트 40종(`Panel`·`ListView`·`DateRangePicker`·차트 5종·`VideoPlayer`·`Sketch`·`GoogleMap` 포함)을 이름이나 묶음으로 검색하고, 캔버스로 끌어다 놓거나 클릭한 뒤 원하는 위치를 클릭해 추가합니다. Form, 내부 Div, PopupDiv, Tabpage에 놓을 수 있습니다. 프로젝트의 `typedefinition.xml`에서 컴포넌트 목록을 읽으면 등록된 종류만 표시합니다. 목록이 비어 있거나 프로젝트를 찾지 못하면 40종을 모두 표시합니다. 별 아이콘으로 즐겨찾기에 추가하고 끌어서 순서를 바꿉니다.

Tab은 위쪽 탭 버튼을 클릭해 페이지를 바꿉니다. Tab이나 탭 버튼의 우클릭 메뉴에서 페이지를 추가하고 삭제합니다.

## Property · Event · Bind · Style

속성과 이벤트를 KEY·VALUE 표로 보여 줍니다. 파란 선이 있는 줄은 화면에 직접 적은 값입니다. 아무것도 고르지 않으면 Form의 속성과 이벤트를 편집합니다.

- **검색**: Key 또는 Value를 여러 낱말이나 정규식으로 찾습니다. SDK가 제공하는 모든 속성이 대상입니다.
- **설명**: Key를 클릭하거나 값에서 F1을 누르면 SDK의 설명을 보여 줍니다.
- **값 입력**: 고를 수 있는 값은 목록으로 나오며 직접 입력할 수도 있습니다. Enter나 다른 곳을 클릭하면 적용하고 Esc로 취소합니다.
- **여러 개 선택**: 공통 속성과 스타일을 한 번에 바꿉니다. 값이 서로 다르면 따로 표시합니다.
- **ID 바꾸기**: 상대좌표, BindItem, 보조 레이아웃 등 같은 화면의 XML 참조와 Script의 `this.Button00`, `this.Div00.form.Edit00` 형태의 참조가 함께 바뀝니다. `Button00_onclick`처럼 컴포넌트 이름으로 만든 이벤트 함수의 이름도 바뀝니다. 변수에 담아 둔 참조, 문자열, 다른 파일의 참조는 직접 확인해 주세요. Ctrl+Z 한 번으로 모두 되돌립니다.

**Event**에서 이벤트 오른쪽의 코드 버튼을 누르면 함수로 이동합니다. 함수가 없으면 Script에 만들고 연결합니다. 함수 이름을 직접 입력할 수도 있습니다. 캔버스에서 컴포넌트를 더블클릭하면 SDK가 정한 기본 이벤트를 열고, 우클릭 메뉴의 **이벤트**에서도 고를 수 있습니다.

**Bind**에서 컴포넌트의 속성을 Dataset 컬럼에 연결합니다. Combo, Radio, ListBox 등은 목록용 `innerdataset`·`codecolumn`·`datacolumn`도 지정합니다. Grid는 `binddataset`과 바인딩된 셀 목록을 보여 주며, 셀을 선택하면 해당 셀의 컬럼 바인딩과 콤보 목록을 바로 편집합니다. 셀 구조를 한꺼번에 만들려면 Objects의 Dataset을 Grid로 끌어 놓아 주세요.

**Style**에서 `cssclass`와 배경, 글꼴, 테두리를 바꿉니다. 비워 둔 속성에는 테마 값이 흐리게 표시되고, 값을 지우면 테마 값으로 돌아갑니다. 아래 목록에는 테마와 `.xadl`에 등록한 `.xcss`에서 적용되는 규칙이 우선순위 순으로 나오며, 클릭하면 해당 줄로 이동합니다.

## Outline · Objects

두 트리 모두 검색, 모두 펼치기·접기, 방향키 이동을 지원합니다.

**Outline**에서 컴포넌트를 ID, 유형, `cssclass`로 검색합니다. 항목을 클릭하면 캔버스가 해당 위치로 이동하고, 더블클릭하면 기본 이벤트(Grid는 **Grid Contents Editor**)를 엽니다. 항목을 끌어 같은 Layout의 그리는 순서를 바꾸거나 다른 컨테이너(`Form`·`Div`·`PopupDiv`·`Tabpage`·`Panel`) 안팎으로 옮길 수 있으며, `Ctrl+C`/`X`/`V`/`D`와 `Delete` 단축키·우클릭 메뉴는 캔버스와 같습니다.

- **화면 점검**: Outline 검색 줄 오른쪽의 점검 배지에 현재 화면의 오류·경고 수가 표시되며, 문제가 있는 컴포넌트 행에도 아이콘이 붙습니다. 배지를 누르면 중복 ID, 예약어 ID, 깨진 상대좌표·순환 참조·Z-order 역전, 없는 Dataset·컬럼·바인딩 대상, 끊어진 `PanelItem`, 기본 Layout에 없는 보조 Layout ID, Script 미정의 이벤트 핸들러 목록을 전체·오류·경고로 걸러 보고, 항목을 클릭해 Design에서 선택하거나 코드 아이콘으로 Source 위치로 바로 이동할 수 있습니다.

**Objects**에서 폼의 Dataset을 관리합니다.

- 클릭하면 컬럼이 펼쳐지고 더블클릭하면 편집 창이 열립니다. 창을 열어 둔 채 캔버스를 사용할 수 있습니다.
- 편집 창에서 컬럼의 ID·형식·크기·순서와 행을 편집합니다. Enter는 아래 칸, Tab은 오른쪽 칸으로 이동하고 마지막 칸에서 Tab을 누르면 행이 추가됩니다. Excel에서 복사한 표는 선택한 칸부터 붙여 넣고, 선택한 칸이나 행이 없으면 마지막 행 아래에 추가합니다. 줄바꿈이나 주석이 있는 칸은 Source에서 수정합니다.
- 컬럼을 캔버스의 컴포넌트로 끌어 놓으면 바인딩됩니다. 입력 컴포넌트는 `value`, Button과 Static은 `text`, ProgressBar는 `pos`, ImageViewer는 `image`에 연결합니다. 이미 연결된 속성이면 새 컬럼으로 바꿉니다. Div와 Tab에는 놓을 수 없습니다. Grid 셀에 놓으면 Body와 Summary는 컬럼에 바인딩하고 Head는 컬럼 이름을 표시합니다. `binddataset`이 비어 있으면 해당 Dataset을 연결합니다.
- Dataset을 Grid로 끌어 놓으면 어디까지 만들지 고르는 창이 열립니다. 내용이 있는 Grid는 **바인드만 업데이트**가, 빈 Grid는 **신규 생성**이 먼저 선택됩니다. Ctrl+Z 한 번으로 되돌립니다.

  | 옵션 | 바뀌는 것 |
  | --- | --- |
  | 신규 생성 | 컬럼, 헤더, 바디를 Dataset 컬럼에 맞춰 새로 만듦 |
  | 헤더만 업데이트 | 헤더 글자를 컬럼 ID로 바꿈 |
  | 바디만 업데이트 | 바디 셀을 컬럼에 연결 |
  | 모두 업데이트 | 헤더와 바디를 함께 바꾸고 컬럼 너비는 유지 |
  | 바인드만 업데이트 | `binddataset`만 바꿈 |

  바디를 바꿀 때 같은 컬럼을 표시하던 셀의 속성은 유지합니다. **summary**를 선택하면 빈 합계 행을 함께 만듭니다.
- ID를 바꾸면 BindItem과 Grid 셀 등 같은 화면의 참조도 함께 바뀝니다. 바인딩에서 사용 중인 Dataset과 컬럼은 삭제하지 않습니다.
- 애플리케이션의 전역 Dataset은 확인하고 바인딩만 할 수 있습니다. 같은 ID의 폼 Dataset이 있으면 바인딩할 수 없습니다.

## Script · Source

- **이동**: F12 또는 Ctrl+클릭으로 컴포넌트 태그와 `this.Div00.form.Edit00` 같은 참조는 Design의 컴포넌트로, 이벤트 함수와 공통 함수는 정의로, `Base::Popup.xfdl` 같은 주소는 해당 화면으로 이동합니다.
- **자동완성과 설명**: `this.` 뒤에 현재 화면의 컴포넌트·Dataset ID와 하위 멤버(`this.Grid00.`, `this.Div00.form.`), `set_formatid`/`formatid`의 Format ID를 우선 제안하고, SDK의 속성·메서드·이벤트와 include한 `.xjs` 함수를 함께 제안합니다. 함수의 인자를 입력하는 동안 설명을 보여 줍니다.
- **JS API 패널**: Script 탭 오른쪽에서 화면에 있는 컴포넌트의 메서드를 찾아 넣습니다. 즐겨찾기를 지원합니다.
- **기호로 이동**(Ctrl+Shift+O): 현재 파일의 함수, 메서드, SQL ID를 검색해 이동합니다.
- **포맷**(Ctrl+Alt+L): Script와 연결 파일의 코드를 정리합니다. 코드의 뜻이 달라지거나 매퍼 XML에 여러 줄에 걸친 SQL 문자열이 있으면 적용하지 않습니다. Source는 태그의 줄바꿈과 들여쓰기만 맞추고 속성, 값, Script 본문은 바꾸지 않습니다.
- **Git**: 스테이지와 달라진 줄을 표시하고, 표시를 클릭하면 이전 내용과 비교해 되돌릴 수 있습니다. 현재 줄을 마지막으로 고친 사람과 시각도 표시합니다.
- **코드 테마**: VS Code 테마를 따르거나 내장 테마 6종 중에서 고릅니다. VS Code 테마 `.json`을 가져오고 색을 따로 바꿀 수 있습니다.

## 서버 파일 연결과 이동

**Controller**, **Service**, **ServiceImpl**, **Mapper**, **Mybatis** 탭에 서버 쪽 파일을 연결해 화면과 함께 편집합니다. 연결하지 않은 탭은 흐리게 표시됩니다. 탭을 열고 화면 이름으로 추천한 파일을 고르거나 파일 이름으로 검색해 주세요. 연결 정보는 프로젝트 파일이 아니라 이 PC의 VS Code 작업 영역 저장소에 화면별로 저장됩니다.

연결 탭에서 **Ctrl+S**를 누르면 화면이 아니라 연결한 파일을 저장합니다. 저장하지 않은 파일은 탭에 ●로 표시됩니다. 저장하기 전에 연결을 해제하거나 화면을 닫으면 편집한 내용을 VS Code 편집기로 열어 둡니다. 다른 프로그램이 같은 위치를 바꾸면 최신 내용을 표시하고 알려 드리며, 방금 입력한 내용은 Ctrl+Z로 되찾을 수 있습니다.

| 위치 | F12 또는 Ctrl+클릭 |
| --- | --- |
| Script의 `this.transaction(...)` 또는 `transactionWrappers`에 등록한 함수의 URL 인자 | 요청을 처리하는 Spring Controller 메서드 |
| Mapper 인터페이스의 메서드 또는 인터페이스 이름 | 매퍼 XML의 문 `id` 또는 `namespace` |
| 매퍼 XML의 문 `id` 또는 `namespace` | Mapper 인터페이스의 메서드 또는 인터페이스 이름 |

URL의 `서비스::경로`는 `typedefinition.xml`의 서비스 주소로 풀고, 서버 주소, 컨텍스트 경로, 쿼리와 `.do` 같은 확장자를 뺀 뒤 `@RequestMapping`, `@GetMapping` 등의 경로와 비교합니다. 맞는 메서드가 여럿이면 `@ParamDataSet` 이름이 많이 겹치는 순서로 보여 드립니다. 문자열을 이어 붙인 URL은 지원하지 않습니다. 이동할 파일이 연결되어 있으면 그 탭에서, 아니면 VS Code 편집기에서 엽니다.

Mapper 이동은 연결 탭의 줄 옆 **M** 아이콘과 VS Code 편집기의 CodeLens에서도 사용할 수 있습니다. 파일을 찾을 때 `node_modules`, `target`, `build`, `bin`, `out`, `dist`와 Nexacro 생성 결과 폴더는 제외합니다.

## API

Script의 `transaction`(`transactionWrappers`에 등록한 함수 포함)과 URL이 있는 `DataObject` 호출을 읽어 왼쪽 목록에 요청 초안을 만듭니다. `서비스::경로`는 `typedefinition.xml`의 서비스 주소로 풀고, 입력 Dataset은 본문에 넣습니다.

- **본문**: SSV, Platform XML, Nexacro JSON은 **Dataset** 탭에서 표로 편집하고 **Body** 탭에서 원문을 확인합니다. 형식을 바꾸면 Dataset과 변수를 새 형식으로 옮깁니다. 일반 JSON, XML, 폼, 원문도 보낼 수 있습니다. **화면 Dataset 넣기**에서 현재 화면의 Dataset을 추가합니다.
- **응답**: Dataset을 표로 보여 주고, HTTP 200이어도 `ErrorCode`가 음수면 `ErrorMsg`와 함께 오류로 표시합니다. 본문은 20MB까지 표시하고, 더 크면 전체를 파일로 엽니다. 압축 형식(`nDataType=1`)은 지원하지 않습니다.
- **요청 목록**: 요청을 **화면 API**나 같은 작업 영역의 모든 화면이 함께 쓰는 **공용 API**로 저장합니다. 초안을 고친 내용은 따로 기억하며 원래대로 되돌릴 수 있습니다. **cURL 가져오기**로 Bash와 Windows cmd 형식의 명령을 요청으로 바꿉니다.
- **환경 변수**: 환경마다 변수와 공통 헤더를 두고 `{{baseUrl}}`처럼 씁니다. 환경과 저장한 요청은 프로젝트 파일이 아니라 이 PC의 VS Code 비밀 저장소에 보관합니다. 응답으로 받은 쿠키는 VS Code를 켜 둔 동안만 유지하고 다음 요청에 보냅니다.

## ERD

화면이 쓰는 DB 테이블과 메모, 그룹, 도형을 그림 위에 놓고 선으로 잇습니다. 숫자 키나 도구 줄에서 종류를 고른 뒤 빈 곳을 클릭해 놓고, 글자를 더블클릭해 고칩니다. 옆 점에서 끌면 연결되고, 색·화살표·삭제는 우클릭 메뉴에 있습니다. 전체 조작은 도구 줄의 **도움말**에서 볼 수 있습니다.

- **매퍼에서 추출**: Mybatis 탭에 연결한 매퍼 XML의 SQL에서 테이블, 컬럼, CRUD, 조인을 읽어 그립니다.
- **데이터 흐름**: 화면의 요청 Dataset, `transaction`·`DataObject`, 응답 Dataset을 순서대로 그립니다. Controller 도형의 우클릭 메뉴에서 해당 메서드로 이동합니다.
- **저장**: 화면마다 JSON 파일 하나로 이 PC의 고른 폴더에 저장하며 화면의 `.xfdl`은 바꾸지 않습니다. JSON을 밖에서 고치면 그림에 반영합니다. ERD의 Ctrl+Z는 그림만 되돌립니다. **PNG 저장**으로 그림 전체를 이미지로 저장합니다.

## 화면 생성과 미리보기

탐색기에서 폴더를 우클릭하고 **새 Nexacro N 화면...**을 선택하면 빈 `.xfdl`을 만듭니다. 명령 팔레트에서도 실행할 수 있습니다. `typedefinition.xml`에 form 서비스로 등록되지 않은 폴더에서는 QuickView를 사용할 수 없으므로 안내를 표시합니다.

신뢰할 수 있는 로컬 Windows 작업 영역에서 `.xfdl`을 열고 탭 줄의 **QuickView**(▷)를 누르면 현재 화면이 브라우저에 열립니다. 저장하지 않은 변경은 빌드용 복사본에만 반영하며, 파일을 저장하면 다시 빌드하고 새로 고칩니다. 컴파일 오류는 VS Code의 문제 탭에 표시됩니다.

백엔드 프록시는 `for-nexacro-n.quickViewProxyOrigins`에 넣은 HTTP(S) 출처 중 프로젝트에 선언된 서비스에만 적용됩니다.

Nexacro Studio에서 같은 화면을 열어 두면 파일 잠금(`EBUSY`)으로 저장이 실패할 수 있습니다. Studio에서 해당 화면을 닫은 뒤 VS Code에서 다시 저장해 주세요.

## 프로젝트 설정과 Generate

왼쪽 활동 막대의 **ForNexacroN** 아이콘을 누르면 사이드바가 열립니다. **경로**에서 Tools, SDK, `.xprj`, Generate 출력 경로가 실제로 어디로 인식됐는지 확인하고 바꿉니다. 한 작업 영역에 `.xprj`가 여럿이면 목록에서 고릅니다.

- **현재 파일 Generate**: 편집기에 열린 `.xfdl`, `.xjs`, `.xcss`를 저장한 뒤 그 파일의 결과만 출력 폴더에 넣습니다. VS Code를 켠 뒤 첫 실행은 전체 프로젝트를 빌드하므로 더 오래 걸립니다.
- **전체 Generate**: 프로젝트 전체 결과를 출력 폴더에 넣습니다. 저장하지 않은 편집은 포함하지 않습니다.
- **저장 시 자동 Generate**: 세 종류의 파일을 저장할 때마다 현재 파일 Generate를 실행합니다.

빌드는 복사본에서 하므로 프로젝트의 `$Geninfo$.geninfo`를 바꾸지 않습니다. 출력 폴더에서는 같은 이름의 파일만 덮어쓰고 다른 파일은 지우지 않습니다. Generate한 적 없는 폴더에 `index.html` 같은 파일이 이미 있으면 덮어쓸지 묻습니다. 드라이브 최상위와 `.xprj`가 있는 폴더는 출력 경로로 쓸 수 없습니다. 컴파일 오류가 있으면 출력 폴더를 바꾸지 않고 문제 탭에 표시합니다. 이때 오류는 현재 파일이 아닌 프로젝트의 다른 파일에 있을 수도 있습니다.

프로젝트 안의 `output`, `outputs`, `dist`, `node_modules`와 점으로 시작하는 폴더는 빌드에서 제외합니다. 신뢰할 수 있는 로컬 Windows 작업 영역에서만 사용할 수 있습니다.

## 설정

사이드바에서 `codeThemeCustomizations`를 뺀 모든 설정을 바꿀 수 있습니다. `sdkPath`, `toolsPath`, `quickViewProxyOrigins`는 사용자 설정에, 나머지는 작업 영역 설정에 저장합니다. 톱니바퀴 메뉴의 SQL 방언은 사용자 설정에 저장하므로, 사이드바에서 정한 작업 영역 값이 있으면 그 값이 먼저 적용됩니다.

| 설정 | 설명 |
| --- | --- |
| `for-nexacro-n.sdkPath` | `nexacrolib`과 `generate`가 있는 SDK 폴더. 비워 두면 자동으로 찾습니다. |
| `for-nexacro-n.toolsPath` | `nexacrodeploy.exe`가 있는 Tools 폴더. 비워 두면 자동으로 찾습니다. |
| `for-nexacro-n.generatePath` | Generate 결과를 넣을 폴더. 상대 경로는 작업 영역 폴더(없으면 `.xprj` 폴더)를 기준으로 합니다. |
| `for-nexacro-n.autoGenerateOnSave` | `.xfdl`, `.xjs`, `.xcss`를 저장할 때 자동으로 Generate |
| `for-nexacro-n.metaLanguage` | SDK 설명 언어(`KOR`, `ENG`, `JPN`) |
| `for-nexacro-n.jsVersion` | Script 호환성 검사와 Generate의 기준(`es5`, `es2015`) |
| `for-nexacro-n.transactionWrappers` | 공통 호출 함수의 이름과 서비스 ID, URL, 입력·출력 Dataset의 인자 위치(0부터 시작) |
| `for-nexacro-n.backendRoots` | 작업 영역 밖에 있는 서버 소스 폴더 목록 |
| `for-nexacro-n.sqlDialect` | 연결 탭의 SQL 색상과 키워드 자동완성 방언(`standard`, `oracle`, `mysql`, `mariadb`, `postgresql`, `mssql`, `sqlite`) |
| `for-nexacro-n.codeThemeCustomizations` | 코드 테마 위에 덮어쓸 색. `[테마 이름]` 안에 넣으면 해당 테마에만 적용 |
| `for-nexacro-n.quickViewProxyOrigins` | QuickView에서 요청을 전달할 서버 주소 |
