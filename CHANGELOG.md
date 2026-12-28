# 변경 이력

## Unreleased

- 초기 프로젝트 골격(Phase 0): 4계층 구조, `*.xfdl` Custom Editor, 언어 등록(`xfdl`·`xjs`·`xcss`·`xadl`·`xprj`), 빌드·린트·Knip·SDK-free 3단계 테스트 하네스, VSIX 허용 목록 검증
- Phase 1a: Windows Uninstall 레지스트리 기반 듀얼 설치본 탐색, `.xprj`/`environment.xml`/`typedefinition.xml`/`appvariables.xml`/`.xadl` 프로젝트 모델, SDK `.info` 메타정보 파서·JSON 캐시, `.xfdl`/`.xjs`(XML 래퍼) 원문 보존 CDATA 편집, Lezer 기반 `xscript5.1` 전처리·호환성 린트, `this.transaction()`/래퍼/팝업 호출 분석, CodeMirror 6 Source/Script 편집기·자동완성·호버·JS API 패널·`.xjs` 독립 언어 지원
