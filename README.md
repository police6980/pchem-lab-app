# CAST — Chemistry AI-assisted Simulation & MBL Tools

> 공개 배포본 · 앱 버전 2026-12-24 (IRB 동결)

화학 수업에서 기체 압력 센서 측정, 입자 시뮬레이션, AI 튜터를 함께 쓰는 웹앱입니다. 이 저장소에는 앱을 실행하는 데 필요한 파일만 있습니다. 개발 문서와 연구 자료는 비공개 개발 저장소에서 관리합니다.

## 바로 열기

- 첫 화면: https://police6980.github.io/pchem-lab-app/
- 보일 법칙: https://police6980.github.io/pchem-lab-app/web/boyle.html
- 증기 압력의 동적 평형: https://police6980.github.io/pchem-lab-app/web/vapor.html

## 쓰기 전에

- 크롬 또는 엣지 브라우저를 씁니다.
- 센서: Vernier Go Direct 기체 압력 센서(GDX-GP)를 블루투스나 USB로 연결합니다. 증기 압력 실험에는 Go Direct 온도 센서(GDX-TMP)도 함께 연결해야 합니다(온도 센서 끝은 플라스크 속 물에 넣습니다). 센서가 없으면 증기 압력은 시뮬레이션 모드로 할 수 있습니다. 센서 연결은 https 주소에서만 됩니다.
- AI 튜터: 사용자 본인의 Anthropic API 키를 넣어 씁니다. 키는 이 브라우저의 세션 저장소에만 저장되고, 튜터 요청을 보낼 때 Anthropic API로만 전송됩니다.

## 버전

- 앱 버전 `2026-12-24 (IRB 동결)`: 저장한 대화 파일 머리말의 '앱 버전'과 같습니다. 이전 판 `2026-12-23 (IRB 동결)`·`2026-12-16c (IRB 동결)`·`2026-12-16b (IRB 동결)`·`2026-12-16 (IRB 동결)`·`2026-12-12c (IRB 동결)`·`2026-12-12b (IRB 동결)`·`2026-12-12 (IRB 동결)`·`2026-12-11 (IRB 동결)`·`2026-11-28 (IRB 동결)` 은 이 저장소의 git 기록에 있습니다.
- 개발 저장소 커밋 `eacb942` 의 `web/`·`index.html` 과 같은 파일입니다.
- `expert/` 는 측정값이 미리 입력되어 있어 실험하지 않고 AI 튜터와 대화해 볼 수 있는 검토용 웹앱이며 잠시 둡니다. 실제 실험에는 위의 '바로 열기' 주소를 씁니다.

## 함께 쓰는 라이브러리

| 라이브러리 | 버전 | 라이선스 | 라이선스 파일 |
|---|---|---|---|
| p5.js | 1.11.2 | GNU LGPL 2.1 | `web/vendor/p5@1.11.2/license.txt` |
| docx | 8.5.0 | MIT | `web/vendor/docx@8.5.0/LICENSE` |
| @vernier/godirect | 1.8.3 | BSD 3-Clause | `web/vendor/@vernier/godirect@1.8.3/LICENSE` |
