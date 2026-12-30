# ForNexacroN

> **비공식 확장 고지**: 이 프로젝트는 Nexacro N을 위한 **비공식 오픈소스 VS Code 확장**입니다. TOBESOFT 공식 제품이 아니며, TOBESOFT의 상표·제품 리소스(SDK·엔진·메타정보·테마·CLI 등)를 저장소나 VSIX에 포함하지 않습니다. 사용 권한이 있는 로컬 Nexacro N 설치본과 사용자 프로젝트 위에서 동작합니다.

Nexacro N(v24 기준) 화면(`.xfdl`)과 프로젝트 리소스를 VS Code에서 편집하기 위한 확장입니다.

## 주요 기능

- **화면을 보면서 편집**: Design 탭에서 컴포넌트 40종을 끌어다 놓고 옮기며 크기를 바꿉니다. 안내선에 맞추고, 여러 개를 정렬하고, 속성·이벤트·바인딩·스타일을 오른쪽 패널에서 고칩니다. 바꾼 부분만 Source에 반영되고 실행 취소 기록을 공유합니다.
- **Outline과 Dataset**: 컴포넌트를 트리에서 찾고 순서를 바꿉니다. Dataset의 컬럼과 행을 표로 편집하고 Excel에서 복사한 값을 붙여 넣습니다. 컬럼을 컴포넌트로 끌어 놓으면 바인딩됩니다.
- **Script와 Source**: 로컬 SDK와 공통 `.xjs`를 바탕으로 자동완성, 설명, 정의 이동을 지원합니다. Git 변경 비교, 코드 테마, 미니맵, 포맷도 사용할 수 있습니다.
- **서버 파일 연결**: Controller, Service, Mapper, MyBatis XML을 화면과 함께 탭에서 편집합니다. `transaction` URL에서 Spring Controller로, Mapper와 매퍼 XML 사이로 이동합니다.
- **API 테스트**: 화면의 `transaction`에서 요청 초안을 만들어 보내고, SSV·XML·JSON 응답의 Dataset과 `ErrorCode`를 확인합니다.
- **ERD**: 화면이 쓰는 테이블과 데이터 흐름을 그림으로 정리합니다. MyBatis 매퍼의 SQL에서 테이블을 읽어 올 수 있습니다.
- **QuickView**: 로컬 Nexacro N SDK로 빌드한 실제 화면을 브라우저에서 확인하고, 저장하면 자동으로 새로 고칩니다.
- **Generate**: 사이드바에서 현재 파일이나 전체 프로젝트를 지정한 폴더로 Generate하고, 프로젝트 설정을 한곳에서 바꿉니다.

단축키와 자세한 사용법은 [기능 설명](docs/FEATURES.md)에 있습니다.

## 필요한 환경

- Windows, VS Code 1.125 이상, 사용 권한이 있는 Nexacro N 24 설치본
- `.xprj`가 있는 Nexacro N 프로젝트

설치 경로는 자동으로 찾습니다. 찾지 못하면 왼쪽 활동 막대의 ForNexacroN 사이드바에서 지정해 주세요. SDK가 없어도 화면과 코드를 편집할 수 있지만 QuickView, Generate, 속성 설명, API 자동완성은 사용할 수 없습니다.

프로젝트를 Git으로 관리한다면 Nexacro Studio가 만드는 `$Geninfo$.geninfo`를 프로젝트의 `.gitignore`에 추가하는 것을 권장합니다.

## 라이선스

[MIT](LICENSE)
