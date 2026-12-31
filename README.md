<div align="center">

<img src="media/logo.png" alt="ForNexacroN" width="160" />

# ForNexacroN

**Nexacro N 화면을 VS Code에서 편집하세요**

`.xfdl` 화면을 눈으로 보면서 고치는 무료 오픈소스 확장입니다.

[![Stars](https://img.shields.io/github/stars/castle-bird/ForNexacroN?label=stars&logo=github&style=flat&labelColor=3b4252&color=0f766e)](https://github.com/castle-bird/ForNexacroN)
[![Installs](https://vsmarketplacebadges.dev/installs-short/castle-bird.for-nexacro-n.svg?label=installs&labelColor=3b4252&color=0f766e)](https://marketplace.visualstudio.com/items?itemName=castle-bird.for-nexacro-n)
[![Version](https://vsmarketplacebadges.dev/version-short/castle-bird.for-nexacro-n.svg?label=version&labelColor=3b4252&color=0f766e)](https://marketplace.visualstudio.com/items?itemName=castle-bird.for-nexacro-n)
[![License: MIT](https://img.shields.io/github/license/castle-bird/ForNexacroN?style=flat&labelColor=3b4252&color=0f766e)](LICENSE)

[주요 기능](#주요-기능) · [설치](#설치) · [시작하기](#시작하기) · [문제 해결](#문제-해결) · [전체 기능](docs/FEATURES.md)

<br />

<img src="images/design.gif" alt="팔레트에서 버튼을 놓고 안내선에 맞춰 옮긴 뒤 글자와 스타일을 바꾸고 Source에서 태그를 확인하는 모습" />

*TOBESOFT의 공식 제품이 아닌 비공식 확장입니다. 지금은 미리보기 버전입니다.*

</div>

## 주요 기능

### 화면을 보면서 편집

프로젝트 XCSS를 적용한 화면에서 컴포넌트를 고르고, 옮기고, 속성·이벤트·바인딩·스타일을 바로 고칩니다. 팔레트에서 컴포넌트 40종을 끌어다 놓고, Grid는 셀 병합과 셀 속성표로 편집합니다. 바꾼 부분만 원문에 반영하므로 나머지 태그와 주석은 그대로 남습니다.

### Script

Nexacro N API와 프로젝트 공통 함수를 자동완성하고, 설명과 파라미터를 바로 보여 줍니다. 정의·기호 이동, Git 인라인 비교, 코드 테마도 지원합니다. `.xjs` 파일에서도 자동완성과 포맷을 쓸 수 있습니다.

<img src="images/script.gif" alt="Script 탭에서 공통 함수를 자동완성하고 파라미터 설명을 보는 모습" />

### 연결 파일과 API 테스트

- **Java · MyBatis**: 화면과 연결된 Controller·Service·Mapper·MyBatis를 탭에서 편집합니다. `transaction` 주소에서 Controller로, Mapper에서 SQL로 이동합니다.
- **API 테스트**: `transaction`으로 요청을 만들어 보내고, SSV·XML·JSON 응답의 Dataset과 `ErrorCode`를 확인합니다. 쿠키와 환경 변수를 쓰고, Chrome에서 복사한 cURL도 가져옵니다.

### 데이터 흐름과 ERD

`transaction`마다 어떤 Dataset을 보내고 받는지 그림으로 정리합니다. 매퍼 SQL에서 사용 테이블을 뽑아 ERD도 그립니다.

### 이런 것도 됩니다

| 기능 | 설명 |
| --- | --- |
| **QuickView** | 로컬 SDK로 빌드한 실제 화면을 브라우저에서 보고, 저장하면 자동으로 새로 고칩니다 |
| **Generate** | 사이드바에서 현재 파일이나 전체 프로젝트를 지정한 폴더로 Generate합니다 |
| **Dataset 편집** | 컬럼과 행을 표로 고치고 Excel에서 복사한 값을 붙여 넣습니다 |
| **다른 화면으로 복사** | 컴포넌트와 Dataset을 다른 `.xfdl`에 붙여 넣습니다 |
| **XML 원문** | Source 탭에서 직접 고치고, `F12`로 디자인과 태그 사이를 오갑니다 |
| **ID 바꾸기** | 컴포넌트 ID를 바꾸면 Script의 참조와 이벤트 함수 이름도 함께 바뀝니다 |
| **화면 점검** | 중복 ID, 깨진 좌표 참조, 없는 Dataset과 이벤트 함수를 찾아 줍니다 |

저장(`Ctrl+S`)과 실행 취소(`Ctrl+Z`)는 VS Code와 똑같이 동작합니다. 더 자세한 내용은 [전체 기능](docs/FEATURES.md)에서 볼 수 있습니다.

## 필요 환경

- **Windows와 VS Code 1.125 이상**
- **Nexacro N 24 설치본**: 컴포넌트 정보와 빌드 도구를 PC에 설치된 Nexacro N에서 읽습니다. 사용 권한이 있는 설치본을 사용해 주세요. 설치본이 없어도 화면과 코드는 편집할 수 있지만 QuickView, Generate, 속성 설명, API 자동완성은 사용할 수 없습니다.
- **Nexacro N 프로젝트**: 프로젝트 안에 `.xprj`가 있어야 합니다.

## 설치

1. [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=castle-bird.for-nexacro-n)에서 설치하거나, VS Code 확장 탭(`Ctrl+Shift+X`)에서 **ForNexacroN**을 검색해 설치합니다.
2. 직접 설치하려면 [Releases](https://github.com/castle-bird/ForNexacroN/releases)에서 `.vsix` 파일을 받은 뒤, 확장 탭 오른쪽 위 `...` 메뉴에서 **VSIX에서 설치...** 를 선택합니다.

## 시작하기

1. VS Code에서 `.xprj`가 있는 Nexacro N 프로젝트 폴더를 엽니다.
2. 탐색기에서 `.xfdl` 파일을 엽니다. Design 탭이 먼저 열리고, 설치된 SDK를 자동으로 찾아 적용합니다.
3. 자동으로 찾지 못하면 왼쪽 활동 막대의 **ForNexacroN** 아이콘을 눌러 Tools와 SDK 폴더를 지정해 주세요.

프로젝트를 Git으로 관리한다면 Nexacro Studio가 만드는 `$Geninfo$.geninfo`를 `.gitignore`에 추가하는 것을 권장합니다. 이 파일에는 PC의 경로가 들어 있습니다.

### 새 화면 만들기

탐색기에서 폴더를 우클릭하고 **새 Nexacro N 화면...** 을 선택합니다. 공통 스크립트는 **새 Nexacro N 스크립트(.xjs)...** 로 만듭니다.

## 문제 해결

<details>
<summary><b>저장이 되지 않을 때</b></summary>

Nexacro Studio에서 같은 화면을 열어 두면 파일이 잠겨 저장하지 못할 수 있습니다. Studio에서 해당 화면을 닫은 뒤 다시 저장해 주세요.

</details>

<details>
<summary><b>QuickView를 사용할 수 없을 때</b></summary>

- 화면이 있는 폴더가 `typedefinition.xml`에 form 서비스로 등록되어 있어야 합니다.
- 신뢰할 수 있는 작업 영역이어야 합니다. VS Code가 물어보면 폴더를 신뢰한다고 선택해 주세요.
- 화면에서 서버를 호출한다면 `for-nexacro-n.quickViewProxyOrigins` 설정에 서버 주소를 추가해 주세요.

</details>

<details>
<summary><b>Design 탭의 모습이 실제 화면과 다를 때</b></summary>

QuickView를 한 번 실행하면 빌드된 테마가 Design 탭에도 적용됩니다. Design 탭은 자체 미리보기라 실제 엔진 화면과 조금 다를 수 있습니다.

</details>

## 더 알아보기

- 상세 기능: [기능 설명](docs/FEATURES.md)
- 변경 이력: [CHANGELOG.md](CHANGELOG.md)
- 의견·버그 제보: [Issues](https://github.com/castle-bird/ForNexacroN/issues)

## 고지·라이선스

Nexacro N은 TOBESOFT의 제품이며, 이 확장은 공식 제품이 아닙니다.
TOBESOFT의 SDK·엔진·테마 파일을 포함하지 않고, 사용자의 Nexacro N 설치본과 프로젝트를 참조합니다.

[MIT License](LICENSE)
