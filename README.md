# ForNexacroN

> **비공식 확장 고지**: 이 프로젝트는 Nexacro N을 위한 **비공식 오픈소스 VS Code 확장**입니다. TOBESOFT 공식 제품이 아니며, TOBESOFT의 상표·제품 리소스(SDK·엔진·메타정보·테마·CLI 등)를 저장소나 VSIX에 포함하지 않습니다. 사용 권한이 있는 로컬 Nexacro N 설치본과 사용자 프로젝트 위에서 동작합니다.

Nexacro N(v24 기준) 화면(`.xfdl`)과 프로젝트 리소스를 VS Code에서 편집하기 위한 확장입니다.

## 개발 상태

XFDL Source·Script 편집, XJS 진단과 정의 이동, 로컬 Nexacro N 24 SDK 기반 QuickView를 지원합니다.

**Design** 탭에서 기본 레이아웃의 Button, Static, Edit, Div, Grid를 드래그해 이동하거나 선택 테두리의 핸들로 크기를 조절할 수 있습니다. 오른쪽 Property에서 위치와 표시 속성을 수정하면 Source에 반영됩니다. Enter로 입력을 적용하고 Esc로 취소합니다. Design과 Source는 실행 취소 기록을 공유합니다. QuickView 빌드에 성공하면 생성된 Desktop 테마 CSS를 적용합니다.

신뢰할 수 있는 로컬 Windows 작업 영역에서 `.xfdl`을 열고 상단의 **QuickView**를 누르면 현재 화면이 브라우저에 열립니다. 미리보기 중인 화면의 미저장 변경은 빌드용 복사본에만 반영합니다. 이후 파일을 저장하면 프로젝트를 다시 빌드합니다. 컴파일 오류는 VS Code의 문제 탭에서 확인할 수 있습니다.

Nexacro Studio에서 같은 화면을 열어 두면 파일 잠금(`EBUSY`)으로 저장이 실패할 수 있습니다. Studio에서 해당 화면을 닫은 뒤 VS Code에서 저장을 다시 시도해 주세요. Design에서는 폼 밖의 컴포넌트도 선택해 폼 안으로 옮길 수 있습니다.

백엔드 프록시는 사용자 설정 `for-nexacro-n.quickViewProxyOrigins`에 넣은 HTTP(S) 출처 중 프로젝트에 선언된 서비스에만 적용됩니다.

## 라이선스

[MIT](LICENSE)
