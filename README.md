# ForNexacroN

> **비공식 확장 고지**: 이 프로젝트는 Nexacro N을 위한 **비공식 오픈소스 VS Code 확장**입니다. TOBESOFT 공식 제품이 아니며, TOBESOFT의 상표·제품 리소스(SDK·엔진·메타정보·테마·CLI 등)를 저장소나 VSIX에 포함하지 않습니다. 사용 권한이 있는 로컬 Nexacro N 설치본과 사용자 프로젝트 위에서 동작합니다.

Nexacro N(v24 기준) 화면(`.xfdl`)과 프로젝트 리소스를 VS Code에서 편집하기 위한 확장입니다.

## 개발 상태

XFDL Source·Script 편집, XJS 진단과 정의 이동, 로컬 Nexacro N 24 SDK 기반 QuickView를 지원합니다.

신뢰할 수 있는 로컬 Windows 작업 영역에서 `.xfdl`을 열고 상단의 **QuickView**를 누르면 현재 화면이 브라우저에 열립니다. 미리보기 중인 화면의 미저장 변경은 빌드용 복사본에만 반영합니다. 이후 파일을 저장하면 프로젝트를 다시 빌드합니다. 컴파일 오류는 VS Code의 문제 탭에서 확인할 수 있습니다.

Nexacro Studio에서 같은 화면을 열어 두면 파일 잠금(`EBUSY`)으로 저장이 실패할 수 있습니다. Studio에서 해당 화면을 닫은 뒤 VS Code에서 저장을 다시 시도해 주세요.

백엔드 프록시는 사용자 설정 `for-nexacro-n.quickViewProxyOrigins`에 넣은 HTTP(S) 출처 중 프로젝트에 선언된 서비스에만 적용됩니다.

## 라이선스

[MIT](LICENSE)
