# web/vendor — 앱에 함께 두는 외부 라이브러리

> 최종 수정: 2026-11-27
> 변경 이력:
> - 2026-11-27 신규 — CDN(cdn.jsdelivr.net·unpkg.com)에서 불러오던 세 라이브러리를 같은 출처에서 제공하도록 옮김

## 왜 CDN 대신 여기에 두나

- **학교망 차단**: 참여 교사의 학교 네트워크가 unpkg.com·cdn.jsdelivr.net 을 막으면 시뮬레이션(p5)이나 Vernier 연결(godirect)이 작동하지 않는다. 같은 주소에서 받으면 앱 주소만 열리면 된다.
- **API 키 보호**: Anthropic API 키는 같은 출처의 sessionStorage 에 있다. 외부 CDN 스크립트가 변조되면 키를 읽을 수 있다(동결 전 전수 점검 security-2·sensor-7). 같은 출처 파일은 저장소 커밋으로 바이트가 고정된다.
- **동결 재현성**: 동결 커밋에 라이브러리 바이트까지 함께 남는다.

## 파일 (npm 패키지 원본 그대로 — 수정하지 말 것)

| 경로 | npm 패키지 | 라이선스 | sha384 (base64) |
|---|---|---|---|
| `p5@1.11.2/lib/p5.min.js` | `p5@1.11.2` | LGPL-2.1 (`p5@1.11.2/license.txt`) | `fN6ZTti0XTr3VpiB6wpl+XOK8SAd8oa3WaMuDrOIQh7x1KuAXYjsp8nQag3IQ5xR` |
| `docx@8.5.0/build/index.umd.js` | `docx@8.5.0` | MIT (`docx@8.5.0/LICENSE`) | `4xaIisuLEy2lo2HkB2C4rEf7v8jbTb2kuogX6TkuEt9feTWKBSFSOzsqNNbV+sKh` |
| `@vernier/godirect@1.8.3/dist/godirect.min.umd.js` | `@vernier/godirect@1.8.3` | BSD-3-Clause (`@vernier/godirect@1.8.3/LICENSE`) | `W8GhcYPSLMJYBTgMDZHgUXDMaPnGJEh4ThfFH0bqVouQfePV4/g/zN3FODCDVRet` |

- 원본 소스: npm 레지스트리(`npm pack <패키지>@<버전>`). p5.js 소스는 https://github.com/processing/p5.js (LGPL-2.1 — 수정하지 않은 라이브러리를 그대로 배포하고, 라이선스와 원본 소스 위치를 함께 둔다).
- 경로에 `패키지@버전` 을 남겨 둔 것은 의도다: 시험 도구(`tools/e2e-smoke/e2e.cjs`·`study.cjs`·`perf-probe.cjs`, `tools/tutor-eval/eval.cjs`·`prompt-golden.cjs`)가 `**/p5@1.11.2/lib/p5.min.js`·`**/@vernier/godirect@1.8.3/**`·`**/docx@8.5.0/**` 경로를 가로채 가짜 센서·빈 docx 를 넣는다.
- 줄바꿈 변환 금지: 저장소 루트 `.gitattributes` 의 `web/vendor/** -text` (윈도에서 CRLF 로 바뀌면 바이트가 달라진다).

## 버전을 바꿀 때

1. `npm pack <패키지>@<새 버전>` → 압축을 풀어 같은 경로 규칙(`패키지@버전/...`)으로 복사, 라이선스 파일도 함께
2. 이 표의 버전·sha384 갱신: `openssl dgst -sha384 -binary <파일> | openssl base64 -A`
3. `web/*.html` 의 `<script src="vendor/...">` 경로, 시험 도구의 가로채기 경로, `tests/` 를 함께 갱신
4. 교사 연구 동결 뒤 1차 기간에는 바꾸지 않는다

## 캐시 무효화와 vendor (2026-11-27)

앱의 로컬 `js/*.js`·`css/*.css` 주소에는 `?v=<값>` 을 붙이지만, vendor 주소에는 붙이지 않는다 — 경로에 버전(`p5@1.11.2` 등)이 있어 필요 없고, 브라우저 시험·튜터 점검 도구의 가로채기 패턴이 쿼리 없는 주소에만 맞기 때문이다. `tests/page-boot-test.js` 가 vendor 주소의 쿼리를 실패로 잡는다.
