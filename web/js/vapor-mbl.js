// =============================================================
// vapor-mbl.js — 증기 압력 페이지 센서(MBL) 측정
//   Vernier Go Direct 기체 압력 센서(GDX-GP) + 온도 센서(GDX-TMP 등) 연결 + 공기 분압 보정 + 온도별 측정점 기록
// =============================================================
//
// 실험 (2026-12-12 판 — 두 센서 필수, 온도 센서 끝은 플라스크 속 물. IRB 제출본(03 계획서·04 설명문)의 실측 방법과
// 같은 방식 — 물 온도 상한 60 °C, 직접 가열하지 않음):
//   물을 조금(온도 센서 끝이 잠길 만큼) 넣은 시험관을 센서의 고무마개로 막고, 온도 센서 끝을 시험관 속 물에 넣는다.
//   ① 실온 물에 담가 물 온도와 압력이 멈추면 그때 온도 T₀ 와 전체 압력 P₀ 를 기준으로 기록한다.
//   ② 지금보다 따뜻한 물(35–50 °C 권장 · 60 °C 이하)에 담그고, 물 온도와 압력이 더 오르지 않으면 그 순간의 물 온도로
//      기록한다. 다음 측정은 앞 측정점보다 5 °C 이상 높게 · 50 °C까지 권장 — 정해 둔 수조 온도는 없음. 측정점 3개 이상 권장 (ln P–1/T).
//   ③ (선택) 기준 온도 근처(T₀ ± 2 °C) 물로 되돌려 [마무리 점검] — 공기 양·부피가 그대로였는지 본다.
//   용기 이름 (2026-12-26): 교사 연구에서 시험관을 쓰므로 화면의 글을 '플라스크'에서 '시험관'으로 바꿈. 아래 주석의 '플라스크'와
//   함수·변수 이름의 flask 는 같은 용기를 가리킴. 입자 그림의 조건(250 mL · 물 10 mL)은 실제 용기와 다르므로 '용기'로 적음.
//
// 보정 (P_ref = 기준 증기 압력 표 params.vapor.liquids.<액체>.p_vap_table_celsius_to_kpa, 온도는 절대 온도):
//   P_air(T₀) = P₀ − P_ref(T₀)          — T₀ 에서 플라스크 속 공기가 이미 수증기로 포화되어 있다고 가정
//   P_air(T)  = P_air(T₀) × T / T₀      — 부피·공기 양 일정(새지 않음), 기체 온도 = 잰 물 온도
//   P_vap(T)  = P_total(T) − P_air(T)   — 화면의 '증기 압력 (측정)'은 이 보정값. 전체 압력은 '센서 압력' 줄에 늘 표시,
//                                          공기 분압은 '교사용 세부값'에만
//
// 화면 규칙 (2026-12-12 — 연구책임자 실측 피드백. 설계 docs/17 §19, 결정 docs/10 Phase 12):
//   '지금 할 일' 한 줄(vaporMblNextStep)이 상태마다 다음 행동을 말하고 누를 버튼을 테두리로 강조. 단계 막대(vaporMblSteps)
//   = 준비 · 센서 연결 · 실온 기준 · 측정 1·2·3 · 결과. 두 센서가 모두 연결돼야 기준·측정을 함 (남은 센서를 이름으로 안내,
//   센서가 없으면 시뮬레이션 모드로).
//   '다 데워짐' = 물 온도 1분 변화(vaporMblTempMinute) +0.2 °C 이하 + 압력이 더 오르지 않음 (vaporMblWaterReadiness — 압력 정점·
//   평탄은 VaporMblPeakTracker, 10분이 지나도 오르면 '지금 기록해도 됨'), 새 단계 = 앞 측정점(없으면 T₀)에서 물 온도 3 °C
//   (vaporMblWaterStep). 문턱은 모두 잠정값 — 실측으로 조정 (수치 모형 tools/vapor-twin 의 앱 규칙 RA 가 이 함수들을 돌림).
//   화면에는 잰 값만: 기준 표와의 비교 판정 — 기록 뒤 평가(vaporMblAssessPoint)·측정 이상(vaporMblCheckPvap)·압력이 거의
//   오르지 않음(vaporMblCheckNoRise)·센서 압력으로 계산한 플라스크 속 온도(vaporMblInferFlaskTemperature) — 은 화면에 쓰지 않고
//   AI 튜터 맥락(getContext)과 일부 CSV 열(측정점 `센서_시험관추정온도_C`, 센서 기록 `상태`)에만. 기준 표 값은 측정값 옆에
//   두지 않음 (P–T 그래프의 회색 점선·접힌 교사용 세부값에만).
//   안전·무결성 안내: 과압(센서 압력 − min(P₀, 101.3 kPa) ≥ 25 kPa)·물 62 °C 넘음·갑자기 떨어짐 (떠 있으면 '지금 할 일'이
//   그 안내를 먼저 보임). 마무리 점검(vaporMblClosingCheck — T₀ ± 2 °C 물에서 물 온도·압력이 멈춘 뒤, 화면에는 기준 때와 지금
//   압력 두 숫자만), 1 Hz 센서 기록 CSV. 측정점 CSV 20 열과 기록값의 정의는 그대로. 판정('다 데워짐'·압력 일정·기준 확인)은
//   기록을 막지 않고 확인 창으로 물음 — 막는 것은 값이 없을 때뿐 (기체 압력·온도 센서 값, 압력 값 5초 미만 — preRecordCheck).
//   화면이 부르지 않는 옛 경로 (2026-12-12 온도계 모드 없앰 — 정리 보류, docs/06 §2-L): vaporMblManualReadiness · 옛
//   vaporMblReadiness · vaporMblStallText · vaporMblIsReRead 와 온도계 전용 상수. 이전 판 (2026-12-11 — 수조 40·50·60 °C,
//   온도계 [적용]·확인 칸, 수조 온도와 계산한 플라스크 속 온도의 차이·압력 정점으로 '다 데워짐') 설명은 docs/17 §19 와 git log.
//
// 로드 순서: serial.js(createSensorManager) → vernier.js → vapor.js(vaporInterpolatePvap) → vapor-mbl.js → vapor-tutor.js → vapor-app.js → main.js
// §1 순수 함수·VaporMblSampleBuffer 는 DOM 을 쓰지 않음 — tests/vapor-mbl-test.js 가 vm 으로 직접 로드해 검증.
// §2 initVaporMbl 은 vapor.html 의 #vapor-mbl-* 요소를 연결 (vapor-app.js initVaporApp 이 호출 — 2026-11-27 구조 정리 6단계 전 main.js).

// =============================================================
// §1. 보정식·안정 판정 (순수)
// =============================================================

const VAPOR_MBL_KELVIN = 273.15;
const VAPOR_MBL_STABLE_WINDOW_SEC = 20;   // 안정 판정 창: 앞 10 s 평균 vs 뒤 10 s 평균
const VAPOR_MBL_STABLE_ENTER_KPA  = 0.10; // 두 평균 차이가 이보다 작으면 '일정'
const VAPOR_MBL_STABLE_EXIT_KPA   = 0.20; // 일정 상태에서 이보다 커지면 '변하는 중' (히스테리시스 — 노이즈 깜박임 방지)
const VAPOR_MBL_AVG_SEC           = 5;    // 기록값 = 최근 5 s 평균 압력
const VAPOR_MBL_DISPLAY_AVG_SEC   = 1;    // 화면 표시값 = 최근 1 s 평균
const VAPOR_MBL_MIN_RECORD_SEC    = 5;    // 데이터가 이보다 짧으면 기록 불가
const VAPOR_MBL_BUFFER_SEC        = 60;
const VAPOR_MBL_STALE_MS          = 2500; // 이보다 오래 새 값이 없으면 '센서 데이터 없음'
const VAPOR_MBL_T_MIN             = 0;
const VAPOR_MBL_T_MAX             = 100;
const VAPOR_MBL_SAME_T_TOL        = 1.0;  // |T − T₀| < 1 °C 이면 보정식상 기준값과 같아짐 → 확인
const VAPOR_MBL_WARN_FACTOR       = 1.5;  // docs/17 §4.5 가드: 보정값 < 0 또는 > 1.5 × 기준 표 값 → 측정 이상 안내
const VAPOR_MBL_BATH_MAX_C        = 60;   // 실험 절차의 수조 최고 온도 — 넘는 값은 적용 전 확인 창 (값을 깎지 않음)
const VAPOR_MBL_RECORD_COOLDOWN_MS = 1500; // 기록 직후 버튼 잠금 — 더블클릭으로 같은 측정점·기준이 두 번 기록되지 않게

// 2026-12-11 — '지금 할 일' 안내·1분 변화·'압력이 거의 오르지 않음' 진단 (안내·버튼 강조·경고·확인 창 이유에만 씀)
const VAPOR_MBL_MINUTE_LAG_SEC     = 60;  // '1분 전보다' = 최근 10 s 평균 − 60 s 전 10 s 평균
const VAPOR_MBL_MINUTE_AVG_SEC     = 10;
const VAPOR_MBL_MINUTE_HISTORY_SEC = 75;  // 1분 변화용 기록 — 판정 버퍼(20 s 창)와 따로, 온도를 바꿔도 지우지 않음
// 잠정값 — 실측으로 조정. 기준 기록 전에는 |1분 변화| 가 이 값 이하이고 '압력 일정 ✓'일 때만 [기준 기록]을 안내한다.
// 10초 판정은 앞·뒤 10초 평균 차이가 0.10 kPa 미만이면 '일정'이라, 1분에 약 0.6 kPa 보다 느리게 오르는 압력
// (물을 막 넣어 증발이 덜 끝난 플라스크 등)도 '일정'으로 본다 (2026-12-11 실측의 1.5배 경고 — 원인 후보: 포화 전에 기준 기록).
const VAPOR_MBL_BASELINE_SETTLE_KPA_PER_MIN = 0.05;
// 잠정값 — 실측으로 조정. 적용 온도가 T₀ 보다 10 °C 이상 높고 압력이 일정한데 전체 압력 상승이 기대 상승의 0.3 배보다 작으면
// 플라스크를 그 온도의 물에 담그지 않았거나, 플라스크 기체가 센서와 이어져 있지 않거나(밸브 닫힘·방향), 마개·관이 새는 것으로 본다
// (2026-12-11 실측: 55 °C 보정값 −15.6 kPa = 전체 압력이 P₀ 에서 거의 오르지 않은 값 — 그런데 '0보다 작음' 일반 경고만 뜸).
const VAPOR_MBL_NO_RISE_MIN_DT_C   = 10;
const VAPOR_MBL_NO_RISE_FRACTION   = 0.3;
const VAPOR_MBL_NO_RISE_SAME_KPA   = 0.5; // 진단 문구용 (판정에는 안 씀) — 기준과 이보다 덜 다르면 '아직 기준과 같습니다'
// 2026-12-12 실측 뒤 개편 — 정해 둔 수조 온도(40·50·60 °C)를 없앰 (물이 식어 그 온도를 맞추기 어려움). 모두 잠정값 — 실측으로 조정.
// 2026-12-16 2차 실측 뒤 첫 측정 권장 '40 °C 이상' → '35–50 °C' (60 °C 쯤 마개가 열림 · 35 °C 점의 기준 표 대비 비율이 40 °C 점과
// 비슷 — docs/17 §24.6). 상한 60 °C(VAPOR_MBL_BATH_MAX_C)는 그대로.
const VAPOR_MBL_WARM_HINT_C        = 35;  // 첫 측정 안내 '35–50 °C 권장'의 아래 끝 (목표 온도가 아님 — 25–30 °C 는 공기 팽창에 가려짐)
const VAPOR_MBL_WARM_HINT_MAX_C    = 50;  // 권장 위 끝 — 첫 측정 안내 '35–50 °C 권장', 다음 측정 안내 '50 °C까지 권장'
// 끝 단계 — 기록한 측정점이 이 온도 이상이면 '지금 할 일'이 [측정점 CSV 저장]을 권함 (권장 위 끝 50 °C 에서 2 °C 안).
// 35·40·45·50 °C 물로 잴 때 45 °C 물의 점(2차 실측 45.9 °C)에서 끝나지 않고 50 °C 물(50.5 °C)을 남김 (2026-12-16 2차 —
// 같은 날 앞서 '기록 온도 + 5 °C > 50' 이었음: 45 °C 넘게 기록하면 끝 단계)
const VAPOR_MBL_END_STAGE_C        = 48;
const VAPOR_MBL_NEXT_GAP_HINT_C    = 5;   // 다음 측정 안내 '앞 측정점보다 5 °C 이상 높게 권장'
const VAPOR_MBL_POINT_STEPS        = 3;   // 단계 막대의 측정 칸 수 (ln P–1/T 에는 측정점 3개 이상 권장 — 더 기록해도 됨)
// 온도 센서 = 플라스크 속 물에 잠긴 온도 센서 (2026-12-12). 물 온도의 1분 변화가 이보다 작으면 '물 온도가 더 오르지 않음'
const VAPOR_MBL_WATER_RISE_C_PER_MIN = 0.2;

// 2026-12-11 센서 모드 개편 — 플라스크 속 온도·'다 데워짐'·온도 센서(선택)·단계 막대·압력 그래프.
// 아래 문턱은 모두 잠정값 — 실측으로 조정. 안내·강조·확인 창 이유에만 쓰며 기록값·CSV 의 '압력 일정' 판정은 바꾸지 않는다.
const VAPOR_MBL_READY_GAP_C          = 0.5;  // |수조 − 플라스크 속| ≤ 0.5 °C 이고 압력 일정 ✓ → '다 데워짐'
const VAPOR_MBL_STALL_KPA_PER_MIN    = 0.1;  // 식히는 단계 '다 식음' = |1분 변화| ≤ 0.1 kPa (vaporMblWaterReadiness 'flat', 2026-12-12)·'아직 변하는 중' 문턱. 옛 vaporMblReadiness('차이 > 0.5 °C 인데 …')에도
const VAPOR_MBL_BATH_AVG_SEC         = 5;    // 온도 센서 — 수조 온도 = 최근 5 s 평균 (0.1 °C 로 반올림)
const VAPOR_MBL_BATH_DRIFT_SEC       = 30;   // 수조 온도 변화 빠르기 = 최근 30 s 최소제곱 기울기 (°C/분)
const VAPOR_MBL_BATH_DRIFT_C_PER_MIN = 0.3;  // 이보다 빠르면 '수조 온도가 변하는 중' (기준 기록 안내도 기다림)
const VAPOR_MBL_MOVED_KPA_PER_MIN    = 0.3;  // 온도계 모드 — [적용] 없이 1분에 0.3 kPa 넘게 수조 온도에서 멀어지면 '수조를 옮겼다면 …'
const VAPOR_MBL_MOVED_PAST_C        = 0.2;  // 그 수조에서 '다 데워짐'에 닿은 뒤에는 플라스크 속 온도가 수조를 0.2 °C 넘게 지나야 '옮김' (닿은 직후 1분 변화에 남은 오름은 아님)
const VAPOR_MBL_TEMP_BUFFER_SEC      = 120;  // 온도 센서 표본 기록 (평균·기울기용)
const VAPOR_MBL_GRAPH_SEC            = 600;  // 압력–시간 그래프 = 최근 10분 (1 s 평균)

// 2026-12-11 2단계 — 압력 정점 규칙·기록 순간의 온도.
// 아래는 모두 잠정값 — 수치 모형(tools/vapor-twin) 결과, 실측으로 조정. 안내·강조·확인 창 이유에만 쓰며 기록은 막지 않는다.
const VAPOR_MBL_PEAK_WINDOW_SEC      = 60;   // 기울기 창 (최소제곱, kPa/분)
const VAPOR_MBL_PEAK_ARM_KPA_PER_MIN = 0.3;  // 이 단계에서 이만큼 빠르게 오른 적이 있어야 정점을 봄 (담그지 않은 플라스크의 '그대로'를 정점으로 보지 않게)
const VAPOR_MBL_PEAK_GAP_WARN_C      = 2.0;  // 정점에서 |수조 − 플라스크 속| 이 이보다 크면 '가능한 원인' 안내 (온도 센서 모드). 이 안이면 오른 적이 없어도 정점을 봄 (늦은 [적용])
const VAPOR_MBL_PLATEAU_AFTER_SEC    = 600;  // 10분이 지나도 정점이 없을 때
const VAPOR_MBL_PLATEAU_KPA_PER_MIN  = 0.05; // … 기울기가 이 이하이면 '다 데워짐'으로 봄 (수조 온도가 거의 일정해 정점이 없는 경우)
const VAPOR_MBL_MOVE_JUMP_C          = 3;    // 온도 센서 — 30 s 안에 3 °C 이상 바뀌면 '수조를 옮김' (5 s 평균끼리 비교.
const VAPOR_MBL_MOVE_JUMP_SEC        = 30;   //   같은 수조가 몇 분에 걸쳐 식는 것은 옮김이 아님 — 60 °C 수조가 0.45 °C/분으로 식어도 30 s 에 0.2 °C)
const VAPOR_MBL_BATH_UNSETTLED_C     = 0.5;  // 온도 센서 값이 30 s 안에 이만큼 넘게 바뀌었으면 '수조가 변하는 중' — 그동안은 'stalled' 로 가지 않음
const VAPOR_MBL_SETTLE_GAP_C         = 1.0;  // 오른 적이 있고 |수조 − 플라스크 속| ≤ 1.0 °C 인데 아직 정점 전 → '거의 다 데워졌습니다'
const VAPOR_MBL_STALL_AFTER_SEC      = 60;   // 수조를 옮긴 지 60 s 안에는 '1분 넘게 그대로'(stalled)로 가지 않음
const VAPOR_MBL_REHEAT_HOLD_SEC      = 20;   // 기록·정점 뒤 기울기가 다시 ARM 이상으로 이만큼 이어지면 '새로 데우는 중' (관을 건드린 튐은 제외)
const VAPOR_MBL_MOVED_COOL_KPA_PER_MIN = 1.5; // 온도계 — 정점·기록 뒤에는 1분에 이만큼 넘게 내려가야 '수조를 옮겼다면 …' (수조가 저절로 식는 것은 1분에 약 0.6 kPa 이하)
const VAPOR_MBL_CONFIRM_FAR_C        = 5;    // 온도계 — 기록 순간에 넣은 값이 적용한 수조 온도와 이보다 더 다르면 칸 안에서 한 번 되물음
const VAPOR_MBL_BATH_FAST_COOL_C_PER_MIN = 1.0; // 온도 센서 — 기준 뒤에는 수조가 저절로 식는 것(1분에 0.3–0.5 °C)이 정상이라, 이보다 빨리 내려갈 때만 알림

// 2단계 — 기록한 값이 이 방법에서 '흔한 범위' 안인가 (vaporMblPointBand). 잠정값 — 수치 모형의 보통 반 90 % 범위보다 조금 넓게, 실측으로 조정.
const VAPOR_MBL_BAND_U_T_MANUAL_C    = 0.8;  // 온도 읽기 불확실성 — 온도계
const VAPOR_MBL_BAND_U_T_SENSOR_C    = 0.5;  // 온도 센서
const VAPOR_MBL_BAND_U_P_KPA         = 0.2;  // 압력
const VAPOR_MBL_BAND_DT_C            = 2.5;  // 기준 표 기울기 dP_ref/dT = ±2.5 °C 중앙 차분 (표 끝에서는 한쪽)

// 2단계 — 안전·무결성 안내 (차분하게, 기록은 막지 않음). 잠정값 — 실측으로 조정.
const VAPOR_MBL_OVERPRESSURE_KPA     = 25;   // 센서 압력 − min(기준 P₀, 101.3 kPa) 가 이 이상이면 '마개를 눌러 주거나 고정' 안내 (60 °C 단계에서는 정상적으로 뜸 — 약 +31 kPa)
const VAPOR_MBL_OVERPRESSURE_OFF_KPA = 24.5; // 안내를 거두는 값 (문턱 근처에서 깜박이지 않게)
const VAPOR_MBL_OVERPRESSURE_REF_KPA = 101.3; // 마개가 받는 차압은 바깥 대기압과의 차이 — 기준이 대기압보다 높게 잡혀도(마개를 끼울 때 눌림 등)
                                              // 문턱을 대기압 쪽으로 (= 25 − max(0, P₀ − 101.3), 2026-12-12 D4). P₀ ≤ 101.3 이면 전과 같음
const VAPOR_MBL_FLASK_HOT_C          = 62;   // 플라스크 속 물 온도(온도 센서 — 2026-12-12, 전에는 센서 압력으로 계산한 온도)가 이보다 높으면 '수조가 60 °C를 넘지 않았는지'
const VAPOR_MBL_FLASK_HOT_OFF_C      = 61.5;
const VAPOR_MBL_DROP_AVG_SEC         = 0.3;  // 갑자기 떨어짐 — 최근 0.3 s 평균이 직전 0.3 s 평균보다
const VAPOR_MBL_DROP_KPA             = 0.5;  //   0.5 kPa 이상 낮아지고 (열로는 0.3 s 에 0.25 kPa 를 넘기 어려움)
const VAPOR_MBL_DROP_CONFIRM_SEC     = 1.5;  //   1.5 s 뒤에도
const VAPOR_MBL_DROP_STAY_KPA        = 0.4;  //   떨어지기 전 수준(그 전 0.5–1.5 s 평균)보다 0.4 kPa 이상 낮으면 (잠깐 튄 것은 제외)
const VAPOR_MBL_DROP_GAP_MS          = 500;  //   표본이 이보다 오래 끊겼으면 그 앞뒤를 비교하지 않음 (확인 창이 열려 있던 동안·블루투스 끊김)
const VAPOR_MBL_DROP_QUIET_MS        = 500;  //   끊겼다 이어진 뒤 이만큼 판정을 쉼 (중앙값 거름에 남은 끊기기 전 값·밀려 들어온 표본)
const VAPOR_MBL_BASE_P_MIN_KPA       = 50;   // 기준 압력이 이 범위 밖이면 기준 기록 확인 창에 이유를 더함 — 고장으로밖에 볼 수 없는 값만
const VAPOR_MBL_BASE_P_MAX_KPA       = 150;  // (2026-12-12 D3: 전에는 90–106 kPa 라 마개를 끼울 때 눌린 정상 기준 106.65 kPa 에도 물었음)
const VAPOR_MBL_BASE_T_MIN_C         = 10;   // 기준 온도가 실온(10–30 °C) 밖이면 이유를 더함
const VAPOR_MBL_BASE_T_MAX_C         = 30;

// 2단계 — 마무리 점검 (선택 단계). 잠정값 — 수치 모형: 고장 없는 장치에서 −0.4 kPa 미만 0 %. 실측으로 조정.
const VAPOR_MBL_CLOSING_TOL_KPA      = 0.4;  // |센서 압력 − 기준 때 기대 압력| 이 이 안이면 '기준 때와 같음'
const VAPOR_MBL_CLOSING_NEAR_C       = 2;    // 기준 온도에서 이 안의 물에 담갔을 때만 점검 (2026-12-12 D5: 5 → 2 °C — 멀수록 '기체 = 물 온도' 가정에 기댐)
const VAPOR_MBL_COOL_STEP_NEAR_C     = 5;    // 식히는 새 단계 — 기준 온도 근처(이 안)로 식으면 30 s 사이 큰 변화가 없어도 새 단계 (vaporMblWaterStep)
const VAPOR_MBL_CLOSING_WAIT_MIN     = 6;    // 안내 문구의 기다리는 시간 (분)

// 2단계 — 센서 기록 CSV (1 Hz 원자료, 보조 파일)
const VAPOR_MBL_LOG_MAX_ROWS         = 14400; // 4시간 — 넘으면 오래된 것부터 버림
const VAPOR_MBL_LOG_HEADERS = [
    "시각", "경과_s", "센서압력_kPa", "수조온도_C", "온도출처", "시험관속온도_C", "압력기울기_kPa_per_min", "상태", "사건",
];

function vaporMblToKelvin(T_celsius) {
    return T_celsius + VAPOR_MBL_KELVIN;
}

// 표 범위 [Tmin, Tmax] (오류 안내용)
function vaporMblTableRange(table) {
    if (!Array.isArray(table) || table.length === 0) return null;
    return [table[0][0], table[table.length - 1][0]];
}

// 기준(T₀, P₀) 만들기 + 검증. interp 기본값 = vapor.js 의 vaporInterpolatePvap (표 보간 — 눈금 사이는 ln P 가 1/T 에 직선, 범위 밖 null).
// 반환: { ok: true, baseline } | { ok: false, error }
function vaporMblMakeBaseline({ T0_celsius, P0_kPa, table, interp }) {
    const lookup = interp || (typeof vaporInterpolatePvap === "function" ? vaporInterpolatePvap : null);
    if (!Number.isFinite(T0_celsius)) {
        return { ok: false, error: "시작 온도 T₀를 입력하고 [적용]을 누르세요." };
    }
    if (!Number.isFinite(P0_kPa) || P0_kPa <= 0) {
        return { ok: false, error: "센서 압력 값이 없습니다. 센서 연결을 확인하세요." };
    }
    const PvapT0 = lookup ? lookup(table, T0_celsius) : null;
    if (PvapT0 == null) {
        const r = vaporMblTableRange(table);
        return {
            ok: false,
            error: `T₀ = ${T0_celsius} °C 의 기준 증기 압력 값이 없습니다` +
                   (r ? ` (기준 표 범위 ${r[0]}–${r[1]} °C).` : "."),
        };
    }
    const PairT0 = P0_kPa - PvapT0;
    if (!(PairT0 > 0)) {
        return {
            ok: false,
            error: "센서 압력이 기준 증기 압력보다 작습니다. 센서 연결관과 마개를 확인하세요.",
        };
    }
    return {
        ok: true,
        baseline: { T0_celsius, P0_kPa, PvapT0_kPa: PvapT0, PairT0_kPa: PairT0 },
    };
}

// P_air(T) = (P₀ − P_ref(T₀)) × T / T₀  [K]
function vaporMblAirPressure(baseline, T_celsius) {
    return baseline.PairT0_kPa * vaporMblToKelvin(T_celsius) / vaporMblToKelvin(baseline.T0_celsius);
}

// P_vap(T) = P_total − P_air(T)
function vaporMblCorrectedPvap(baseline, P_total_kPa, T_celsius) {
    return P_total_kPa - vaporMblAirPressure(baseline, T_celsius);
}

// 보정값 가운데 기준 표에서 온 몫 (교사용 세부값 — 2026-12-11 물리 점검 D16).
// P_vap(T) = P_total − (P₀ − P_vap,표(T₀))·T/T₀ = (P_total − P₀·T/T₀) + P_vap,표(T₀)·T/T₀ — 뒤의 항은 잰 값이 아니라 기준 표에서 옴.
// 반환: null | { kPa: P_vap,표(T₀)·T/T₀, pct: 그 몫이 보정값에서 차지하는 % (보정값이 0 이하이거나 없으면 null) }
function vaporMblTableShare(baseline, T_celsius, P_vap_kPa) {
    if (!baseline || !Number.isFinite(T_celsius) || !Number.isFinite(baseline.PvapT0_kPa)) return null;
    const kPa = baseline.PvapT0_kPa * vaporMblToKelvin(T_celsius) / vaporMblToKelvin(baseline.T0_celsius);
    const pct = Number.isFinite(P_vap_kPa) && P_vap_kPa > 0 ? kPa / P_vap_kPa * 100 : null;
    return { kPa, pct };
}

// 측정 이상 가드 (docs/17 §4.5) — 반환: null (정상 범위) | 안내 문구 (화면 '⚠ 측정 이상 가능:' 뒤, 할 일 먼저 — 2026-12-11).
// 압력이 일정할 때만 의미가 있음 (수조를 옮긴 직후 기체가 덜 데워진 동안은 보정값이 음수인 것이 정상).
// 원인: 0 미만 = 적용한 온도가 실제 기체보다 높음(수조에서 꺼냄)·새는 곳·T₀ 를 실제보다 낮게 넣음,
//       1.5배 초과 = 적용한 온도가 실제보다 낮음(더 따뜻한 수조로 옮기고 [적용] 안 함)·기준을 포화 전에 기록·T₀ 를 실제보다 높게 넣음.
// opts (선택, 2026-12-11 개편): { T_flask, T_bath, source } — 플라스크 속 온도(센서 압력으로 계산)와 수조 온도를 알면
//   같은 경고를 온도로 말함 (0 미만 ⇔ 플라스크 속이 수조보다 낮음, 1.5배 초과 ⇔ 높음). source = "sensor"(온도 센서) | "manual"(온도계)
//   — 온도 센서면 [적용] 대신 센서 위치를 안내. opts 가 없으면 예전 문구 그대로.
function vaporMblCheckPvap(P_vap_kPa, Pref_kPa, opts) {
    if (!Number.isFinite(P_vap_kPa)) return null;
    const o = opts || {};
    const Tf = Number.isFinite(o.T_flask) ? o.T_flask : null;
    const Tb = Number.isFinite(o.T_bath) ? o.T_bath : null;
    const sensorT = o.source === "sensor";
    // withNumber = false → 화면 낭독기용 (계속 조금씩 바뀌는 두 온도를 뺌 — 같은 문장을 되풀이해 읽지 않게)
    const temps = o.withNumber === false ? "시험관 속 온도가 수조보다"
        : (Tf !== null && Tb !== null ? `시험관 속 온도(${Tf.toFixed(1)} °C)가 수조(${Tb} °C)보다` : "");
    if (P_vap_kPa < 0) {
        if (Tf !== null && Tb !== null) {
            return `${temps} 낮아 증기 압력이 0보다 작게 계산됩니다. ` +
                   (sensorT ? "시험관을 수조에서 꺼냈다면 다시 입구 바로 아래까지 담그세요. "
                            : "수조에서 꺼냈거나 더 찬 물로 옮겼다면 지금 온도를 넣고 [적용]을 누르세요. ") +
                   "그대로라면 기준을 잡을 때 시험관이 물 온도와 같았는지 먼저 확인하고, 마개·연결관이 헐겁지 않은지도 살펴보세요.";
        }
        return "증기 압력이 0보다 작습니다. 수조에서 꺼냈거나 더 찬 물로 옮겼다면 지금 온도를 넣고 [적용]을 누르세요. " +
               "그대로라면 기준 온도를 실제보다 낮게 넣지 않았는지 먼저 확인하고, 마개·연결관이 헐겁지 않은지도 살펴보세요.";
    }
    if (Number.isFinite(Pref_kPa) && Pref_kPa > 0 && P_vap_kPa > VAPOR_MBL_WARN_FACTOR * Pref_kPa) {
        if (Tf !== null && Tb !== null) {
            return `${temps} 높아 증기 압력이 기준 표 값의 ${VAPOR_MBL_WARN_FACTOR}배를 넘습니다. ` +
                   (sensorT ? "온도 센서가 시험관과 같은 수조에 있는지 확인하세요. 같은 수조라면 "
                            : "더 따뜻한 수조로 옮겼다면 그 수조 온도를 넣고 [적용]을 누르세요. 옮기지 않았다면 ") +
                   "기준을 너무 일찍 기록했거나 기준을 잡을 때 시험관이 물 온도와 달랐을 수 있으니, 숫자가 멈춘 뒤 [기준 다시 기록]을 누르세요.";
        }
        return `증기 압력이 기준 표 값의 ${VAPOR_MBL_WARN_FACTOR}배를 넘습니다. ` +
               "더 따뜻한 수조로 옮겼다면 그 수조 온도를 넣고 [적용]을 누르세요. " +
               "옮기지 않았다면 기준을 너무 일찍 기록했거나 기준 온도가 실제와 달랐을 수 있으니, 숫자가 멈춘 뒤 [기준 다시 기록]을 누르세요.";
    }
    return null;
}

// 부호 붙은 수 — 화면 표시용 (+0.12 / −0.08, 반올림해 0 이면 부호 없이 0.00)
function vaporMblSigned(v, digits = 2) {
    const r = Number(v.toFixed(digits));
    if (r === 0) return (0).toFixed(digits);
    return (r < 0 ? "−" : "+") + Math.abs(r).toFixed(digits);
}

// 값 그대로의 수 — 화면 표시용. 음수만 빼기표 '−'(U+2212 — 화면 글의 다른 음수와 같은 표기, ASCII '-' 를 쓰지 않음),
// 반올림해 0 이면 부호 없이 0.00 (2026-12-11)
function vaporMblNum(v, digits = 2) {
    const r = Number(v.toFixed(digits));
    if (r === 0) return (0).toFixed(digits);
    return (r < 0 ? "−" : "") + Math.abs(r).toFixed(digits);
}

// 기대 상승 (kPa) — 보정식의 가정이 맞다면 적용 온도 T 에서 센서 압력이 기준 P₀ 보다 이만큼 높아야 함: P_air(T) + P_ref(T) − P₀.
// P_ref(T) 를 모르면(기준 표 밖) P_ref(T₀) 로 셈 (증기 압력은 온도와 함께 커지므로 데울 때 기대 상승을 작게 잡는 쪽).
function vaporMblExpectedRise(baseline, T_celsius, Pref_kPa) {
    const PrefT = Number.isFinite(Pref_kPa) ? Pref_kPa : baseline.PvapT0_kPa;
    return vaporMblAirPressure(baseline, T_celsius) + PrefT - baseline.P0_kPa;
}

// 기대 상승 표시 — 10 kPa 이상은 정수(+17), 그 아래는 소수 한 자리(+3.4)
function vaporMblRoundRise(v) {
    return Math.abs(v) >= 10 ? (v < 0 ? "−" : "+") + Math.round(Math.abs(v)) : vaporMblSigned(v, 1);
}

// 센서 압력 옆 (기준 뒤): '기준보다 +0.1 kPa' — 그 온도에서 올라야 할 양은 화면에 쓰지 않음 (2026-12-12: 화면은 잰 값만 —
// 이론과의 비교는 AI 튜터에게 물어보게. 기대 상승은 vaporMblExpectedRise 로 그대로 계산할 수 있음).
// T_celsius·Pref_kPa 는 예전 호출과 맞추려고 받기만 함. 기준이나 센서 값이 없으면 ""
function vaporMblRiseText(baseline, T_celsius, P_total_kPa) {
    if (!baseline || !Number.isFinite(P_total_kPa)) return "";
    return `기준보다 ${vaporMblSigned(P_total_kPa - baseline.P0_kPa, 1)} kPa`;
}

// '압력이 거의 오르지 않음' 진단 — 보정식이 맞다면 전체 압력이 기대 상승(vaporMblExpectedRise)만큼 올라야 함.
// 조건: 기준 있음 + 적용 온도 ≥ T₀ + 10 °C + 압력 일정 + 실제 상승(P_total − P₀) < 0.3 × 기대 상승 (문턱은 잠정값 — 위 상수).
// T_flask_celsius (선택, 2026-12-11) = 센서 압력으로 계산한 플라스크 속 온도 — 결과에 그대로 실어 문구를 온도로 말하게 함 (판정에는 안 씀)
// 반환: null | { rise_kPa, expected_kPa, P0_kPa, P_total_kPa, T_celsius[, T_flask_celsius] }
function vaporMblCheckNoRise({ baseline, T_celsius, P_total_kPa, Pref_kPa, stable, T_flask_celsius }) {
    if (!baseline || !stable || !Number.isFinite(T_celsius) || !Number.isFinite(P_total_kPa)) return null;
    if (T_celsius - baseline.T0_celsius < VAPOR_MBL_NO_RISE_MIN_DT_C) return null;
    const expected = vaporMblExpectedRise(baseline, T_celsius, Pref_kPa);
    if (!(expected > 0)) return null;
    const rise = P_total_kPa - baseline.P0_kPa;
    if (!(rise < VAPOR_MBL_NO_RISE_FRACTION * expected)) return null;
    const out = { rise_kPa: rise, expected_kPa: expected, P0_kPa: baseline.P0_kPa, P_total_kPa, T_celsius };
    if (Number.isFinite(T_flask_celsius)) out.T_flask_celsius = T_flask_celsius;
    return out;
}

// 진단 문구 (화면 '⚠ 측정 이상 가능:' 뒤·[측정점 기록] 확인 창). 가장 흔한 원인 = 플라스크를 그 온도의 물에 담그지 않음
// (2026-12-11: 플라스크를 데우지 않고 온도 칸만 43 °C 로 바꿔 [적용] → 보정값 −5.4 kPa 가 '압력 일정 ✓'와 함께 그대로 남음) —
// 그래서 담갔는지 먼저, 밸브·마개·관은 그다음. 밸브 방향은 기호로 단정하지 않고 일반적으로.
// 예: '센서 압력이 아직 기준과 같습니다(101.1 kPa, +0.0). 43 °C면 약 115 kPa(+14)까지 올라야 합니다. 시험관을 43 °C 물에 …'
// withNumber = false → 화면 낭독기용 (계속 조금씩 바뀌는 센서 압력·상승량을 빼고 '거의 오르지 않았습니다'로)
// 2026-12-11 개편: 플라스크 속 온도(noRise.T_flask_celsius)를 알면 온도로 말함 —
//   '시험관 속 온도가 아직 20.0 °C입니다(수조 43.0 °C). 시험관을 43 °C 물에 입구 바로 아래까지 담갔는지 먼저 확인하세요. …'
//   (모르면 — 기준 표 범위 밖 등 — 위의 센서 압력 문구 그대로)
// withBath = false → 수조 온도와 그 온도의 기대 압력도 뺌 (온도 센서 모드의 낭독 문구 — 센서가 재는 수조 온도는 계속 바뀜)
function vaporMblNoRiseText(noRise, { withNumber = true, withBath = true } = {}) {
    const n = noRise || {};
    if (Number.isFinite(n.T_flask_celsius)) {
        const T = (withBath && Number.isFinite(n.T_celsius)) ? `${n.T_celsius} °C` : "수조";
        const bath = Number.isFinite(n.T_celsius) ? `수조 ${n.T_celsius.toFixed(1)} °C` : "수조";
        const head = withNumber
            ? `시험관 속 온도가 아직 ${n.T_flask_celsius.toFixed(1)} °C입니다(${bath})`
            : "시험관 속 온도가 수조 온도보다 한참 낮습니다";
        return `${head}. 시험관을 ${T} 물에 입구 바로 아래까지 담갔는지 먼저 확인하세요. ` +
               "담갔다면 시험관과 센서 사이의 밸브가 열려 있는지, 마개·관 연결이 헐겁지 않은지 확인하세요. " +
               "마개나 밸브를 열었다면 ① 기준부터 다시 기록하세요.";
    }
    let head = "센서 압력이 기준에서 거의 오르지 않았습니다";
    if (withNumber && Number.isFinite(n.rise_kPa) && Number.isFinite(n.P_total_kPa)) {
        const state = Math.abs(n.rise_kPa) < VAPOR_MBL_NO_RISE_SAME_KPA ? "아직 기준과 같습니다"
            : n.rise_kPa < 0 ? "기준보다 낮습니다" : "기준보다 조금밖에 오르지 않았습니다";
        head = `센서 압력이 ${state}(${n.P_total_kPa.toFixed(1)} kPa, ${vaporMblSigned(n.rise_kPa, 1)})`;
    }
    const T = (withBath && Number.isFinite(n.T_celsius)) ? `${n.T_celsius} °C` : "수조";
    const expect = withBath && Number.isFinite(n.T_celsius) && Number.isFinite(n.expected_kPa) && Number.isFinite(n.P0_kPa)
        ? `${T}면 약 ${Math.round(n.P0_kPa + n.expected_kPa)} kPa(${vaporMblRoundRise(n.expected_kPa)})까지 올라야 합니다. ` : "";
    return `${head}. ${expect}시험관을 ${T} 물에 입구 바로 아래까지 담갔는지 먼저 확인하세요. ` +
           "담갔다면 시험관과 센서 사이의 밸브가 열려 있는지, 마개·관 연결이 헐겁지 않은지 확인하세요. " +
           "마개나 밸브를 열었다면 ① 기준부터 다시 기록하세요.";
}

// [t0, t1] (ms) 사이 표본 평균과 개수
function vaporMblMeanBetween(samples, t0, t1) {
    let s = 0, n = 0;
    for (let i = samples.length - 1; i >= 0; i--) {
        const [t, p] = samples[i];
        if (t < t0) break;
        if (t <= t1) { s += p; n++; }
    }
    return { mean: n > 0 ? s / n : null, n };
}

// 1분 변화 = 최근 10 s 평균 − 60 s 전 10 s 평균 (kPa). history = VaporMblSampleBuffer (bufferSec ≥ 70 — 판정 버퍼와 따로)
// 반환: { ready: true, delta_kPa, remainingSec: 0 } | { ready: false, delta_kPa: null, remainingSec } (기록이 약 70 s 안 됨)
function vaporMblMinuteChange(history, nowMs) {
    const avgMs = VAPOR_MBL_MINUTE_AVG_SEC * 1000;
    const lagMs = VAPOR_MBL_MINUTE_LAG_SEC * 1000;
    const from = nowMs - lagMs - avgMs;
    const samples = history ? history.samples : [];
    const firstT = samples.length ? samples[0][0] : nowMs;
    const recent = vaporMblMeanBetween(samples, nowMs - avgMs, nowMs);
    const past = vaporMblMeanBetween(samples, from, nowMs - lagMs);
    if (firstT > from || recent.n < 3 || past.n < 3) {
        return { ready: false, delta_kPa: null, remainingSec: Math.max(1, Math.ceil((firstT - from) / 1000)) };
    }
    return { ready: true, delta_kPa: recent.mean - past.mean, remainingSec: 0 };
}

// 기준 기록 전 — [기준 기록]을 안내해도 되는가 (안내·버튼 강조에만. 10초 판정·확인 창·CSV 기준_압력일정 은 그대로)
// 반환: "ready" | "measuring"(1분 변화 재는 중) | "rising" | "falling" | "unsteady"(1분 변화는 작지만 '압력 일정 ✓' 아님)
function vaporMblBaselineSettle(stabilityState, minute) {
    if (!minute || !minute.ready || !Number.isFinite(minute.delta_kPa)) return "measuring";
    if (minute.delta_kPa > VAPOR_MBL_BASELINE_SETTLE_KPA_PER_MIN) return "rising";
    if (minute.delta_kPa < -VAPOR_MBL_BASELINE_SETTLE_KPA_PER_MIN) return "falling";
    return stabilityState === "stable" ? "ready" : "unsteady";
}

// '압력 일정 ✓' 대신 '천천히 오르는/내려가는 중'을 보일 때인가 (2026-12-11).
// 10초 판정은 1분에 약 0.6 kPa 보다 느린 변화를 '일정'으로 본다. 그래서 '지금 할 일'이 아직 기다리라고 하는 동안에도 ✓ 가 떠,
// 화면의 두 글이 서로 다른 말을 했다 (AI 튜터도 "일정함"으로 알았다). 안내가 기다리라고 하는 동안에는 ✓ 를 보이지 않는다:
//   기준 전                     |1분 변화| > VAPOR_MBL_BASELINE_SETTLE_KPA_PER_MIN (vaporMblBaselineSettle 의 rising·falling 과 같은 조건)
//   데우는 단계 · 정점 전        1분 변화 > +0.05 (vaporMblEarlyRecordReason '아직 오르는 중'과 같은 조건) 또는 < −VAPOR_MBL_STALL_KPA_PER_MIN
//   데우는 단계 · 정점(기록) 뒤  1분 변화 ≥ +VAPOR_MBL_MOVED_KPA_PER_MIN (다시 오름 — 더 따뜻한 수조). 정점 뒤 천천히 내려가는 것은 정상이라 ✓
//   그 밖 (식히는 단계·기준 직후)  판정이 데워지는·식는 중이고 |1분 변화| > VAPOR_MBL_STALL_KPA_PER_MIN
// 표시 글과 AI 튜터 맥락에만 — 10초 판정(lastStab)·확인 창의 '일정하지 않음'·CSV 센서_압력일정 은 그대로.
// 반환: null (10초 판정 그대로 표시) | { dir: 1 | -1, delta_kPa }
function vaporMblSlowDrift({ stability, minute, hasBaseline, tempDir, peak, readiness }) {
    if (stability !== "stable" || !minute || !minute.ready || !Number.isFinite(minute.delta_kPa)) return null;
    const d = minute.delta_kPa;
    const out = (on) => (on ? { dir: d > 0 ? 1 : -1, delta_kPa: d } : null);
    if (!hasBaseline) return out(Math.abs(d) > VAPOR_MBL_BASELINE_SETTLE_KPA_PER_MIN);
    if (tempDir > 0 && peak) {
        if (peak.peaked || peak.plateau || peak.recorded) return out(d >= VAPOR_MBL_MOVED_KPA_PER_MIN);
        return out(d > VAPOR_MBL_PLATEAU_KPA_PER_MIN || d < -VAPOR_MBL_STALL_KPA_PER_MIN);
    }
    const st = readiness ? readiness.state : "unknown";
    return out((st === "heating" || st === "cooling") && Math.abs(d) > VAPOR_MBL_STALL_KPA_PER_MIN);
}

// 측정값 칸의 '압력 일정' 표시 — { state: "none" | "warn" | "ok" | "wait", text }. st = 10초 판정, slow = vaporMblSlowDrift
function vaporMblStabilityChip({ connected, live, st, slow = null }) {
    if (!connected) return { state: "none", text: "—" };
    if (!live) return { state: "warn", text: "센서 데이터 없음 — 연결 확인" };
    if (slow) {
        return { state: "wait", text: `압력 천천히 ${slow.dir > 0 ? "오르는" : "내려가는"} 중 (1분에 ${vaporMblSigned(slow.delta_kPa)} kPa)` };
    }
    switch (st ? st.state : "") {
        case "stable":
            return { state: "ok", text: `압력 일정 ✓ (10초 사이 ${vaporMblSigned(st.drift)} kPa)` };
        case "changing":
            return { state: "wait", text: `압력 변하는 중 (10초 사이 ${vaporMblSigned(st.drift)} kPa)` };
        default:
            return { state: "wait", text: `압력 확인 중… 약 ${st ? st.remainingSec : 0}초` };
    }
}

// ② 옆 글 — 표의 센서 측정점에서 다시 계산 (2026-12-11: 기준을 다시 기록하거나 측정점을 지운 뒤에도 지난 기준의
// '측정점 #2 기록: 55 °C · −15.63 kPa' 가 남아 있었음). 지금 기준으로 기록한 점 = 측정점에 함께 저장된 기준 T₀·P₀ 가 같은 점.
// points = 표의 센서 측정점 (기록 순서), rebased = 기준을 두 번 이상 기록함
// 반환: { text, last (지금 기준으로 기록한 마지막 점 | null), current (지금 기준 점 수), old (이전 기준 점 수) }
function vaporMblRecordSummary(points, baseline, { rebased = false } = {}) {
    const list = Array.isArray(points) ? points.filter(Boolean) : [];
    if (!baseline) return { text: "", last: null, current: 0, old: list.length };
    const mine = list.filter((p) => p.sensor &&
        p.sensor.T0_celsius === baseline.T0_celsius && p.sensor.P0_kPa === baseline.P0_kPa);
    const old = list.length - mine.length;
    const last = mine.length ? mine[mine.length - 1] : null;
    let text = "";
    if (last) {
        text = `측정점 #${last.idx} 기록: ${last.T} °C · ${vaporMblNum(Number(last.P))} kPa` +
               (old > 0 ? ` (표에 이전 기준 측정점 ${old}개도 있음)` : "");
    } else if (rebased || old > 0) {
        text = "새 기준 — 측정점 아직 없음" +
               (old > 0 ? ` (이전 기준 측정점 ${old}개는 표에 남아 있습니다 — 필요 없으면 [측정점 초기화])` : "");
    }
    return { text, last, current: mine.length, old };
}

// '압력이 아직 일정하지 않음' 이유 (확인 창) — st = 기록 버튼을 누른 순간의 판정. 일정하면 null
function vaporMblUnstableReason(st) {
    if (!st || st.state === "stable") return null;
    const detail = st.state === "changing"
        ? `최근 10초 사이 압력이 ${vaporMblSigned(st.drift)} kPa 변했습니다.`
        : `압력이 일정한지 판단할 만큼 값이 모이지 않았습니다 (약 ${st.remainingSec}초 더 필요).`;
    return `압력이 아직 일정하지 않습니다. ${detail}`;
}

// [측정점 기록] 확인 창 — 이유(같은 온도·일정하지 않음·측정 이상)를 창 하나에 (2026-12-11: 전에는 이유마다 창이 따로 떴음).
// 이유가 없으면 null (확인 창 없이 기록)
// question (2단계) = 마지막 줄의 물음 — 기준 기록('그래도 기준을 기록할까요?')·마무리 점검도 같은 모양으로
function vaporMblRecordConfirmText(reasons, question = "그래도 측정점을 기록할까요?") {
    const list = (reasons || []).filter(Boolean);
    if (list.length === 0) return null;
    const body = list.length === 1
        ? list[0]
        : "확인할 점이 있습니다.\n" + list.map((r, i) => `${i + 1}) ${r}`).join("\n");
    return `${body}\n${question}`;
}

// ─────────────────────────────────────────────────────────────
// 2026-12-11 센서 모드 개편 — 플라스크 속 온도·'다 데워짐'·온도 센서·단계 막대 (순수)
// ─────────────────────────────────────────────────────────────

// 센서 압력이 기준 표 맨 위 온도의 기대 압력(공기 몫 + 기준 표 증기 압력)보다 높은가 — 플라스크 속 온도가 표 위쪽 밖 (뜨거움)
function vaporMblFlaskAboveTable(baseline, P_total_kPa, table, interp) {
    const lookup = interp || (typeof vaporInterpolatePvap === "function" ? vaporInterpolatePvap : null);
    const range = vaporMblTableRange(table);
    if (!baseline || !lookup || !range || !Number.isFinite(P_total_kPa)) return false;
    const Ptop = lookup(table, range[1]);
    if (!Number.isFinite(Ptop)) return false;
    return P_total_kPa > vaporMblAirPressure(baseline, range[1]) + Ptop;
}

// 플라스크 속 온도 (°C) — 센서 압력(공기 + 수증기)으로 거꾸로 계산 (① 기준 뒤).
//   P_total = P_air(T₀)·T/T₀ + P_ref(T)  (절대 온도) 를 기준 표 범위 안에서 이분법으로 푼다 (좌변은 T 에 대해 늘기만 함).
//   가정 = 보정식과 같음 (T₀ 에서 포화, 부피·공기 양 일정) + 플라스크 속 수증기가 그 온도의 기준 표 값.
//   예 (T₀ 20 °C, P₀ 101.12 kPa → P_air(T₀) 98.78): 101.12 → 20.0, 112.90 → 40.0, 121.23 → 50.0, 132.18 → 60.0 °C.
//   반환: °C (반올림 전) | null (기준·압력 없음, 기준 표 범위 밖)
function vaporMblInferFlaskTemperature(baseline, P_total_kPa, table, interp) {
    if (!baseline || !Number.isFinite(P_total_kPa)) return null;
    const lookup = interp || (typeof vaporInterpolatePvap === "function" ? vaporInterpolatePvap : null);
    const range = vaporMblTableRange(table);
    if (!lookup || !range) return null;
    const f = (T) => vaporMblAirPressure(baseline, T) + lookup(table, T);
    let lo = range[0];
    let hi = range[1];
    const flo = f(lo);
    const fhi = f(hi);
    if (!Number.isFinite(flo) || !Number.isFinite(fhi)) return null;
    if (P_total_kPa < flo || P_total_kPa > fhi) return null;
    for (let i = 0; i < 48; i++) {
        const mid = (lo + hi) / 2;
        if (f(mid) < P_total_kPa) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
}

// '다 데워짐' 판정 (① 기준 뒤 — 안내·[측정점 기록] 강조·확인 창 이유에만. 기록값·CSV 센서_압력일정 은 그대로)
//   gap_C = 수조 − 플라스크 속 (°C, 화면처럼 0.1 °C 로 반올림한 두 값의 차. + = 플라스크가 아직 더 차가움)
//   "ready"    : |gap| ≤ 0.5 °C 이고 압력 일정 ✓
//   "settling" : |gap| ≤ 0.5 °C 인데 압력이 아직 일정 ✓ 아님
//   "stalled"  : |gap| > 0.5 °C 인데 압력이 1분 넘게 거의 그대로 (압력 일정 ✓ + |1분 변화| ≤ 0.1 kPa) — 기록은 허용, 차이를 설명
//   "heating" | "cooling" : 플라스크 속 온도가 수조 온도로 가는 중
//   "unknown"  : 수조 온도나 플라스크 속 온도를 모름 (기준 전·기준 표 범위 밖)
// minute = vaporMblMinuteChange 결과. 반환: { state, gap_C }
//
// 2단계 (2026-12-11) — 데우는 단계(peak.dir > 0)는 압력 정점 규칙으로 (peak = VaporMblPeakTracker 의 상태, 없으면 위 1단계 규칙 그대로):
//   정점(peaked)·plateau 가 섬 → 온도 센서(source "sensor"): |gap| ≤ 2.0 °C 면 "ready", 넘으면 "stalled"(가능한 원인 안내 + 기록 허용).
//                               온도계: "ready" (적용한 온도는 담글 때 읽은 낡은 값 — 차이는 기록 순간에 다시 읽은 온도로 따짐)
//   아직 아님 → 오른 적이 있고(armed) |gap| ≤ 1.0 °C 면 "settling", 아니면 "heating" (10분이 지나도 오르는 중이면 long: true)
//   오른 적이 없고(armed 아님) 압력이 1분 넘게 그대로인데 수조와 멀다 → "stalled" (1단계 뜻: 담갔는지·온도계 값 확인)
//   오른 적이 없고 압력이 1분에 0.1 kPa 넘게 내려가는 중 (수조를 옮긴 지 70 s 뒤 — 1분 변화가 이 단계 안의 값일 때) →
//     "stalled", rule "falling" (플라스크를 아직 이 수조에 넣지 않았거나, [적용]을 늦게 눌러 플라스크가 이미 다 데워진 뒤
//     수조와 함께 식는 중 — 전에는 '데워지는 중'으로 끝없이 기다리게 했음, 2026-12-11 검토)
//   — 수조를 옮긴 지 60 s 안(sinceSec)이나 온도 센서 값이 변하는 중(bathChanging)에는 stalled 로 가지 않음 (식히는 단계도 같음).
//   식히는 단계(dir < 0)·방향 모름(0) = 1단계 규칙 그대로. 데우는 단계의 결과에는 rule("peak" | "plateau" | "flat" | "falling")·long 이 더 붙음.
function vaporMblReadiness({ T_bath, T_flask, stable, minute, peak, source, sinceSec, bathChanging }) {
    if (!Number.isFinite(T_bath) || !Number.isFinite(T_flask)) return { state: "unknown", gap_C: null };
    const r1 = (v) => Math.round(v * 10) / 10;
    const gap = r1(r1(T_bath) - r1(T_flask));
    const flat = Boolean(stable && minute && minute.ready && Number.isFinite(minute.delta_kPa) &&
        Math.abs(minute.delta_kPa) <= VAPOR_MBL_STALL_KPA_PER_MIN);
    const mayStall = !(Number.isFinite(sinceSec) && sinceSec < VAPOR_MBL_STALL_AFTER_SEC) && !bathChanging;
    if (peak && peak.dir > 0) {
        if (peak.peaked || peak.plateau) {
            const rule = peak.peaked ? "peak" : "plateau";
            if (source === "sensor" && Math.abs(gap) > VAPOR_MBL_PEAK_GAP_WARN_C) return { state: "stalled", gap_C: gap, rule };
            return { state: "ready", gap_C: gap, rule };
        }
        const long = Boolean(peak.long);
        if (peak.armed) {
            const near = Boolean(peak.near) || Math.abs(gap) <= VAPOR_MBL_SETTLE_GAP_C;
            return { state: near ? "settling" : "heating", gap_C: gap, long };
        }
        if (flat && mayStall && Math.abs(gap) > VAPOR_MBL_READY_GAP_C) return { state: "stalled", gap_C: gap, rule: "flat" };
        const falling = Boolean(minute && minute.ready && Number.isFinite(minute.delta_kPa) &&
            minute.delta_kPa < -VAPOR_MBL_STALL_KPA_PER_MIN);
        if (falling && !bathChanging && Number.isFinite(sinceSec) &&
            sinceSec >= VAPOR_MBL_MINUTE_LAG_SEC + VAPOR_MBL_MINUTE_AVG_SEC && Math.abs(gap) > VAPOR_MBL_READY_GAP_C) {
            return { state: "stalled", gap_C: gap, rule: "falling" };
        }
        return { state: "heating", gap_C: gap, long };
    }
    if (Math.abs(gap) <= VAPOR_MBL_READY_GAP_C) return { state: stable ? "ready" : "settling", gap_C: gap };
    if (flat && mayStall) return { state: "stalled", gap_C: gap };
    return { state: gap > 0 ? "heating" : "cooling", gap_C: gap };
}

// 센서 압력의 기울기 (kPa/분) — 최근 windowSec(60 s) 표본의 최소제곱 기울기. samples = [[tMs, kPa], …] (시간순) 또는 VaporMblSampleBuffer.
// 창 전체가 notBeforeMs(수조를 옮긴 시각) 뒤이고 창이 다 찼을 때만 값 — 아니면 null (수치 모형 tools/vapor-twin 의 slopeOver 와 같은 정의:
// 옮기기 전의 표본이 섞인 기울기로 정점을 판단하지 않음). 표본이 창의 8할을 덮지 못해도(값이 끊김) null.
// 뒤에서부터 창의 시작까지만 훑음 — 지우지 않는 긴 배열을 넘겨도 한 번에 창 길이만큼만 계산.
function vaporMblSlopePerMin(samples, nowMs, windowSec = VAPOR_MBL_PEAK_WINDOW_SEC, notBeforeMs = -Infinity) {
    const list = Array.isArray(samples) ? samples : (samples && Array.isArray(samples.samples) ? samples.samples : null);
    if (!list || list.length === 0 || !Number.isFinite(nowMs) || !(windowSec > 0)) return null;
    const from = nowMs - windowSec * 1000;
    if ((Number.isFinite(notBeforeMs) && from < notBeforeMs) || list[0][0] > from) return null;
    let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, tMin = Infinity, tMax = -Infinity;
    for (let i = list.length - 1; i >= 0; i--) {
        const t = list[i][0];
        if (t > nowMs) continue;
        if (t < from) break;
        const v = list[i][1];
        if (!Number.isFinite(v)) continue;
        const x = (t - nowMs) / 60000;   // 분
        n++; sx += x; sy += v; sxx += x * x; sxy += x * v;
        if (t < tMin) tMin = t;
        if (t > tMax) tMax = t;
    }
    if (n < 5 || tMax - tMin < windowSec * 800) return null;
    const den = n * sxx - sx * sx;
    if (!(den > 0)) return null;
    return (n * sxy - sx * sy) / den;
}

// 압력 정점 추적기 — 데우는 단계에서 '다 데워짐'을 정하는 상태 (vaporMblReadiness 가 읽음). DOM 을 쓰지 않음.
//   reset(nowMs, dir)                 수조를 옮김·기준 기록. dir = +1 데움 / −1 식힘 / 0 모름. opts.armed = true 면 오른 것으로 시작
//                                     (같은 수조를 다시 데우는 중 — 이미 오르고 있음)
//   update({ nowMs, slope, gap_C })   250 ms 마다. slope = vaporMblSlopePerMin (kPa/분 | null), gap_C = 수조 − 플라스크 속 (°C | null)
//   markRecorded(nowMs)               이 단계에서 측정점을 기록함
//   state(nowMs)                      읽기만 (갱신 없음)
// 상태 (dir > 0 일 때만 서는 것: armed·peaked·plateau·long):
//   armed    이 단계에서 ARM(0.3 kPa/분) 이상으로 오른 적이 있음, 또는 |gap| ≤ 2.0 °C (늦게 [적용]해 이미 거의 데워진 경우)
//   near     armed 이고 |gap| ≤ 1.0 °C 에 닿은 적이 있음 (reset 까지 유지)
//   peaked   armed 이고 기울기가 처음 0 이하가 됨 — 한 번 서면 reset 까지 유지
//   plateau  armed 인데 정점 없이 10분이 지나고 기울기 ≤ 0.05 kPa/분 — peaked 와 같은 '다 데워짐' 취급, reset 까지 유지
//   long     10분이 지났는데 아직 0.05 kPa/분 넘게 오르는 중 (안내만 바뀜 — 수조를 계속 가열하는 경우)
//   reheating  측정점을 기록했거나 정점·plateau 뒤, 기울기가 ARM 아래로 내려왔다가 다시 ARM 이상으로 20 s 이어짐 = 새로 데우는 중
//              (온도 센서 모드는 이때 새 단계로 다시 시작, 온도계 모드는 '수조를 옮겼다면 … [적용]' 안내)
class VaporMblPeakTracker {
    constructor() {
        this.reset(0, 0);
    }

    reset(nowMs, dir, { armed = false } = {}) {
        this.sinceMs = nowMs;
        this.dir = dir > 0 ? 1 : dir < 0 ? -1 : 0;
        this.armed = Boolean(armed) && this.dir > 0;
        this.near = false;           // armed 이고 |gap| ≤ 1.0 °C 에 닿은 적이 있음 ('거의 다 데워졌습니다' — 경계에서 깜박이지 않게 유지)
        this.peaked = false;
        this.plateau = false;
        this.long = false;
        this.reheating = false;
        this.doneAtMs = null;        // peaked·plateau 가 선 시각
        this.recordedAtMs = null;
        this._calm = false;          // 기록·정점 뒤 기울기가 ARM 아래로 내려온 적이 있음
        this._reheatSinceMs = null;
    }

    markRecorded(nowMs) {
        this.recordedAtMs = nowMs;
        this._calm = false;
        this._reheatSinceMs = null;
        this.reheating = false;
    }

    update({ nowMs, slope, gap_C }) {
        const s = Number.isFinite(slope) ? slope : null;
        const sinceSec = (nowMs - this.sinceMs) / 1000;
        if (this.dir > 0) {
            if (!this.armed && ((s !== null && s >= VAPOR_MBL_PEAK_ARM_KPA_PER_MIN) ||
                (Number.isFinite(gap_C) && Math.abs(gap_C) <= VAPOR_MBL_PEAK_GAP_WARN_C))) {
                this.armed = true;
            }
            if (this.armed && Number.isFinite(gap_C) && Math.abs(gap_C) <= VAPOR_MBL_SETTLE_GAP_C) this.near = true;
            if (!this.peaked && !this.plateau && this.armed && s !== null) {
                if (s <= 0) {
                    this.peaked = true;
                    this.doneAtMs = nowMs;
                } else if (sinceSec >= VAPOR_MBL_PLATEAU_AFTER_SEC && s <= VAPOR_MBL_PLATEAU_KPA_PER_MIN) {
                    this.plateau = true;
                    this.doneAtMs = nowMs;
                }
            }
            this.long = !this.peaked && !this.plateau && sinceSec >= VAPOR_MBL_PLATEAU_AFTER_SEC &&
                s !== null && s > VAPOR_MBL_PLATEAU_KPA_PER_MIN;
        } else {
            this.long = false;
        }
        const after = this.peaked || this.plateau || this.recordedAtMs !== null;
        if (!after || s === null) {
            this._reheatSinceMs = null;
            this.reheating = false;
        } else if (s < VAPOR_MBL_PEAK_ARM_KPA_PER_MIN) {
            this._calm = true;
            this._reheatSinceMs = null;
            this.reheating = false;
        } else if (this._calm) {
            if (this._reheatSinceMs === null) this._reheatSinceMs = nowMs;
            this.reheating = (nowMs - this._reheatSinceMs) / 1000 >= VAPOR_MBL_REHEAT_HOLD_SEC;
        }
        return this.state(nowMs);
    }

    state(nowMs) {
        return {
            dir: this.dir,
            armed: this.armed,
            near: this.near,
            peaked: this.peaked,
            plateau: this.plateau,
            long: this.long,
            reheating: this.reheating,
            recorded: this.recordedAtMs !== null,
            sinceMs: this.sinceMs,
            sinceSec: Number.isFinite(nowMs) ? Math.max(0, (nowMs - this.sinceMs) / 1000) : 0,
        };
    }
}

// 정점 전에 [측정점 기록]을 눌렀을 때 확인 창의 이유 (데우는 단계만) — 없으면 null.
// 인용하는 숫자 = 화면의 '1분 변화'와 같은 값 (minute = vaporMblMinuteChange). 10분이 지나 '지금 기록해도 됩니다'(long)면 묻지 않음.
// 압력이 그대로인 경우(stalled·'거의 오르지 않음')는 다른 이유가 설명하므로 여기서는 null.
function vaporMblEarlyRecordReason({ peak, readiness, minute }) {
    if (!peak || !(peak.dir > 0) || peak.peaked || peak.plateau || peak.long) return null;
    const state = readiness ? readiness.state : null;
    if (state !== "heating" && state !== "settling") return null;
    if (minute && minute.ready && Number.isFinite(minute.delta_kPa) && minute.delta_kPa > VAPOR_MBL_PLATEAU_KPA_PER_MIN) {
        return `압력이 아직 오르는 중입니다(1분에 ${vaporMblSigned(minute.delta_kPa)} kPa). 압력이 더 오르지 않을 때 기록하세요.`;
    }
    return "압력이 더 오르지 않는지 아직 확인하지 못했습니다 (따뜻한 물에 담그고 1분쯤 지나야 알 수 있습니다). " +
           "압력이 더 오르지 않을 때 기록하세요.";
}

// 새 단계의 방향 (온도계 [적용]) — 적용한 물 온도가 바뀐 쪽 (2026-12-12: 센서 압력으로 계산한 플라스크 속 온도는 쓰지 않음 —
// 실측에서 그 값이 온도 센서보다 높게 나와 데우는 중에 '다 식을 때까지 기다리세요'가 떴음). 같은 물을 다시 읽은 작은 차이(3 °C 미만)는
// vaporMblIsReRead 가 먼저 걸러 새 단계를 시작하지 않음. 0.5 °C 안이면 앞 단계의 방향 그대로, 그것도 없으면 fallback 의 부호.
function vaporMblStepDirection({ prevT, newT, prevDir = 0, fallback = 0 }) {
    const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
    if (Number.isFinite(prevT) && Number.isFinite(newT) && Math.abs(newT - prevT) > VAPOR_MBL_READY_GAP_C) return sign(newT - prevT);
    return sign(prevDir) || sign(fallback);
}

// ── 2026-12-12 온도 센서 = 플라스크 속 물 (실측: GDX-TMP 끝을 플라스크 안 물에 넣음 — 수조 온도가 아님) ──

// 물 온도의 1분 변화 (°C) — 압력의 '1분 변화'와 같은 정의 (최근 10 s 평균 − 60 s 전 10 s 평균). samples = 온도 VaporMblSampleBuffer.
// 반환: { ready, delta_C (재는 중이면 null), remainingSec }
function vaporMblTempMinute(samples, nowMs) {
    const m = vaporMblMinuteChange(samples, nowMs);
    return { ready: m.ready, delta_C: m.ready ? m.delta_kPa : null, remainingSec: m.remainingSec };
}

// 온도 센서 — 새 단계를 시작하는가. refT = 앞 측정점의 온도 (측정점이 없으면 기준 온도 T₀).
//   데우는 단계(+1): 물 온도가 refT 보다 3 °C 이상 높아짐 (또는 30 s 안에 3 °C 넘게 올랐고 refT 보다 높음 — jump = vaporMblBathJump).
//   식히는 단계(−1): refT 보다 3 °C 이상 낮아졌고, 기준 온도 근처(5 °C 안 — VAPOR_MBL_COOL_STEP_NEAR_C)이거나 30 s 안에 3 °C 넘게 떨어짐
//                    (기록한 뒤 같은 물이 천천히 식는 것은 새 단계가 아님).
// 이미 그 방향의 단계이고 아직 기록하지 않았으면 0. 반환: +1 | −1 | 0 (새 단계 아님)
function vaporMblWaterStep({ T, refT, T0, dir = 0, recordedHere = false, jump = null }) {
    if (!Number.isFinite(T) || !Number.isFinite(refT)) return 0;
    const free = (d) => dir !== d || Boolean(recordedHere);
    const jumped = Boolean(jump && jump.moved && Number.isFinite(jump.delta_C));
    if (free(1) && (T >= refT + VAPOR_MBL_MOVE_JUMP_C || (jumped && jump.delta_C > 0 && T > refT))) return 1;
    const nearT0 = Number.isFinite(T0) && Math.abs(T - T0) <= VAPOR_MBL_COOL_STEP_NEAR_C;
    if (free(-1) && T <= refT - VAPOR_MBL_MOVE_JUMP_C && (nearT0 || (jumped && jump.delta_C < 0))) return -1;
    return 0;
}

// 온도 센서의 '다 데워짐' — 물 온도가 더 오르지 않고(1분 변화 ≤ +0.2 °C — 정점을 지나 내려가는 중도) 압력도 더 오르지 않을 때
// (압력 정점 — 정점 추적기의 peaked·plateau, 또는 압력 1분 변화 ≤ +0.05 kPa). 센서 압력으로 계산한 플라스크 속 온도는 쓰지 않음.
// 식히는 단계(dir < 0): 물 온도와 압력이 둘 다 멈춤 (|물 1분 변화| ≤ 0.2 °C · |압력 1분 변화| ≤ 0.1 kPa).
// tempMinute = vaporMblTempMinute, minute = 압력 vaporMblMinuteChange, peak = VaporMblPeakTracker.state() (dir 0 = 아직 기준 물 → "unknown")
// 반환: { state: "heating"(물 온도가 아직 오름·재는 중) | "settling"(물 온도는 멈췄는데 압력이 아직 오름) | "ready" | "cooling" | "unknown",
//         gap_C: null, rule?: "temp" | "peak" | "plateau" | "flat", long? }
function vaporMblWaterReadiness({ T_water, tempMinute, minute, peak }) {
    if (!Number.isFinite(T_water) || !peak || !peak.dir) return { state: "unknown", gap_C: null };
    const tm = (tempMinute && tempMinute.ready && Number.isFinite(tempMinute.delta_C)) ? tempMinute.delta_C : null;
    const pm = (minute && minute.ready && Number.isFinite(minute.delta_kPa)) ? minute.delta_kPa : null;
    if (peak.dir < 0) {
        if (tm === null || Math.abs(tm) > VAPOR_MBL_WATER_RISE_C_PER_MIN) return { state: "cooling", gap_C: null };
        if (pm !== null && Math.abs(pm) <= VAPOR_MBL_STALL_KPA_PER_MIN) return { state: "ready", gap_C: null, rule: "flat" };
        return { state: "settling", gap_C: null };
    }
    const long = Boolean(peak.long);
    if (tm === null || tm > VAPOR_MBL_WATER_RISE_C_PER_MIN) return { state: "heating", gap_C: null, rule: "temp", long };
    if (peak.peaked || peak.plateau) return { state: "ready", gap_C: null, rule: peak.peaked ? "peak" : "plateau" };
    if (pm !== null && pm <= VAPOR_MBL_PLATEAU_KPA_PER_MIN) return { state: "ready", gap_C: null, rule: "flat" };
    return { state: "settling", gap_C: null, long };
}

// 온도 센서 — 다 데워지기 전에 [측정점 기록]: 확인 창의 이유 (절차만 — 값이 어떻게 나올지는 말하지 않음). 반환: 문장 | null
function vaporMblWaterEarlyReason({ readiness, tempMinute, minute }) {
    const st = readiness ? readiness.state : null;
    if ((st !== "heating" && st !== "settling") || readiness.long) return null;
    const out = [];
    const tm = (tempMinute && tempMinute.ready && Number.isFinite(tempMinute.delta_C)) ? tempMinute.delta_C : null;
    if (st === "heating") {
        out.push(tm === null
            ? "시험관 속 물 온도가 더 오르지 않는지 아직 확인하지 못했습니다 (1분쯤 걸립니다)."
            : `시험관 속 물 온도가 아직 오르는 중입니다 (1분에 ${vaporMblSigned(tm, 1)} °C).`);
    }
    const pm = (minute && minute.ready && Number.isFinite(minute.delta_kPa)) ? minute.delta_kPa : null;
    if (pm !== null && pm > VAPOR_MBL_PLATEAU_KPA_PER_MIN) out.push(`압력이 아직 오르는 중입니다 (1분에 ${vaporMblSigned(pm)} kPa).`);
    if (out.length === 0) out.push("압력이 더 오르지 않는지 아직 확인하지 못했습니다.");
    return `${out.join(" ")} 물 온도와 압력이 더 오르지 않을 때 기록하세요.`;
}

// 온도계 모드의 '다 데워짐' (2026-12-12) — 데우는 단계는 압력 정점 규칙 그대로 (vaporMblReadiness — 센서 압력으로 계산한 플라스크 속
// 온도는 판정 안에서만 쓰고 화면에는 보이지 않음). 식히는 단계는 압력이 멈춤 (압력 일정 ✓ + |1분 변화| ≤ 0.1 kPa).
// 아직 기준 물 그대로(방향 0)는 "unknown". args = vaporMblReadiness 와 같음
function vaporMblManualReadiness(args) {
    const pk = args ? args.peak : null;
    if (!pk || !pk.dir) return { state: "unknown", gap_C: null };
    if (pk.dir > 0) return vaporMblReadiness(args);
    const m = args.minute;
    const flat = Boolean(args.stable && m && m.ready && Number.isFinite(m.delta_kPa) &&
        Math.abs(m.delta_kPa) <= VAPOR_MBL_STALL_KPA_PER_MIN);
    return { state: flat ? "ready" : "cooling", gap_C: null };
}

// 온도계 — [적용]한 값이 '같은 수조를 다시 읽은 값'인가 (새 단계를 시작하지 않고 수조 온도만 고침).
// ① 기준 뒤 · 이 단계에서 아직 기록하지 않음 · '수조를 옮겼다면 … [적용]' 안내가 떠 있지 않음(hinted) · 변화가 3 °C 미만
// (온도 센서가 '수조를 옮김'으로 보는 크기 VAPOR_MBL_MOVE_JUMP_C 와 같은 값 — 수조 사이 간격은 10 °C).
// 기록한 뒤의 변화는 1 °C 부터 새 단계 (같은 수조를 더 데워 다시 재는 경우).
function vaporMblIsReRead({ hasBaseline, recordedHere, hinted, prevT, newT, atPeakBox = false, T_flask = null }) {
    if (!hasBaseline || recordedHere || hinted) return false;
    if (!Number.isFinite(prevT) || !Number.isFinite(newT)) return false;
    if (Math.abs(newT - prevT) < VAPOR_MBL_MOVE_JUMP_C) return true;
    // 정점에서 열린 확인 칸이 떠 있는데 '온도계 값'에 지금 읽은 값을 넣고 [적용]함 — 처음 적용한 값과 3 °C 넘게 달라도
    // (담글 때 어림값을 넣었음) 플라스크 속 온도와 2 °C 안이면 같은 수조를 읽은 값 (새 단계로 치면 정점을 다시 기다려야 했음)
    return Boolean(atPeakBox) && Number.isFinite(T_flask) && Math.abs(newT - T_flask) <= VAPOR_MBL_PEAK_GAP_WARN_C;
}

// 정점(또는 기록) 뒤 센서 압력이 다시 오르는 중에 [측정점 기록] — 확인 창의 이유. 더 따뜻한 수조로 옮기고 [적용]을 잊은 경우:
// 추적기는 앞 수조의 정점을 쥐고 있어 '정점 전' 이유(vaporMblEarlyRecordReason)가 나오지 않는다.
// peak = VaporMblPeakTracker.state(), moved = vaporMblBathMoved 결과. 반환: 문장 | null
function vaporMblRisingAgainReason({ peak, moved, minute }) {
    if (!peak || !(peak.dir > 0) || !(peak.peaked || peak.plateau || peak.recorded)) return null;
    if (!(peak.reheating || moved === "warmer")) return null;
    const rate = (minute && minute.ready && Number.isFinite(minute.delta_kPa))
        ? `(1분에 ${vaporMblSigned(minute.delta_kPa)} kPa)` : "";
    return `압력이 다시 오르는 중입니다${rate}. 더 따뜻한 물로 옮겼다면 압력이 더 오르지 않을 때 기록하세요.`;
}

// 데우기 진행 (0–1) — 이 수조로 옮길 때의 플라스크 속 온도(T_from)에서 수조 온도까지 얼마나 왔나 (식힐 때도 같은 식).
// 수조와 T_from 이 1 °C 보다 덜 다르면 null (막대 없음)
function vaporMblHeatingProgress({ T_from, T_flask, T_bath }) {
    if (!Number.isFinite(T_from) || !Number.isFinite(T_flask) || !Number.isFinite(T_bath)) return null;
    const span = T_bath - T_from;
    if (Math.abs(span) < VAPOR_MBL_SAME_T_TOL) return null;
    return Math.min(1, Math.max(0, (T_flask - T_from) / span));
}

// 수조 온도 변화 빠르기 (°C/분) — 최근 windowSec(30 s) 표본의 최소제곱 기울기. samples = [[tMs, °C], …] 또는 VaporMblSampleBuffer.
// 표본이 5개보다 적거나 창의 절반(15 s)보다 짧게 쌓였으면 null
function vaporMblBathDrift(samples, nowMs, windowSec = VAPOR_MBL_BATH_DRIFT_SEC) {
    const list = Array.isArray(samples) ? samples : (samples && Array.isArray(samples.samples) ? samples.samples : []);
    const from = nowMs - windowSec * 1000;
    let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, tMin = Infinity, tMax = -Infinity;
    for (const [t, v] of list) {
        if (t < from || t > nowMs || !Number.isFinite(v)) continue;
        const x = (t - nowMs) / 60000;   // 분
        n++; sx += x; sy += v; sxx += x * x; sxy += x * v;
        if (t < tMin) tMin = t;
        if (t > tMax) tMax = t;
    }
    if (n < 5 || tMax - tMin < windowSec * 500) return null;
    const den = n * sxx - sx * sx;
    if (!(den > 0)) return null;
    return (n * sxy - sx * sy) / den;
}

// 온도 센서 — 수조를 옮겼는가 (2단계): 30 s 안의 3 °C 변화 (5 s 평균끼리). samples = 온도 표본 [[tMs, °C], …] 또는 VaporMblSampleBuffer.
//   to   = 지금의 5 s 평균
//   from = 30 s 전의 5 s 평균. 그 사이에 옮긴 것으로 이미 봤으면(sinceMs) 그때의 5 s 평균 — 같은 옮김을 한 번만 세되,
//          온도 센서가 새 수조 온도에 닿을 때까지 3 °C 마다 다시 옮김으로 봄 (판정을 그때부터 새로 시작하는 것이라 해가 없음)
// 같은 수조가 몇 분에 걸쳐 식는 것은 옮김이 아님 (1단계는 '단계 온도에서 3 °C' 라 60 °C 수조가 7분쯤 식으면 옮김으로 잘못 봄).
// 반환: null (표본이 모자람) | { from_C, to_C, delta_C, moved (|Δ| ≥ 3 °C), unsettled (|Δ| > 0.5 °C — 수조 온도가 변하는 중) }
function vaporMblBathJump(samples, nowMs, sinceMs = -Infinity) {
    const list = Array.isArray(samples) ? samples : (samples && Array.isArray(samples.samples) ? samples.samples : null);
    if (!list || list.length === 0 || !Number.isFinite(nowMs)) return null;
    const avgMs = VAPOR_MBL_BATH_AVG_SEC * 1000;
    const to = vaporMblMeanBetween(list, nowMs - avgMs, nowMs);
    if (to.n < 1) return null;
    const refEnd = Math.max(nowMs - VAPOR_MBL_MOVE_JUMP_SEC * 1000, Number.isFinite(sinceMs) ? sinceMs : -Infinity);
    let from = vaporMblMeanBetween(list, refEnd - avgMs, refEnd);
    if (from.n < 1) from = vaporMblMeanBetween(list, refEnd, Math.min(nowMs, refEnd + avgMs));   // 막 연결함 — 그 뒤 첫 5 s
    if (from.n < 1) return null;
    const delta = to.mean - from.mean;
    return {
        from_C: from.mean,
        to_C: to.mean,
        delta_C: delta,
        moved: Math.abs(delta) >= VAPOR_MBL_MOVE_JUMP_C,
        unsettled: Math.abs(delta) > VAPOR_MBL_BATH_UNSETTLED_C,
    };
}

// 온도계 모드 — [적용] 없이 수조를 옮긴 것 같은가. 센서 압력이 1분에 0.3 kPa 넘게 변하는데 그 방향이 [적용]한 수조 온도에서
// 멀어지는 쪽일 때 — 플라스크 속 온도가 수조보다 이미 0.5 °C 넘게 따뜻한데 더 오름 / 이미 차가운데 더 내려감. 이 수조 온도에서
// '다 데워짐'에 한 번 닿은 뒤(reached)에는 0.2 °C 만 지나도 (VAPOR_MBL_MOVED_PAST_C). 수조 쪽으로 가는 변화(닿은 직후에도
// 1분 변화에 남은 오름)는 정상이므로 묻지 않음. 반환: null | "warmer" | "cooler"
// 2단계: afterPeak = 데우는 단계에서 정점에 닿았거나 측정점을 기록한 뒤 — 수조가 저절로 식으며 압력이 내려가는 것은 정상이므로
//   (1분에 약 0.6 kPa 이하) 1분에 1.5 kPa 넘게 내려갈 때만 "cooler". reheating = 정점 추적기가 본 '새로 데우는 중' → "warmer".
// dir · sinceSec (선택) = 이 단계의 방향(+1 데움 / −1 식힘)과 [적용]한 지 몇 초. [적용]한 지 70 s 안에는 1분 변화에 앞 수조에서의
//   변화가 아직 섞여 있으므로 단계 방향과 반대쪽 변화는 묻지 않음 — 식어 가던 수조에서 더 뜨거운 수조 온도를 [적용]한 직후
//   '센서 압력이 내려가고 있습니다 … 수조를 옮겼다면' 이 몇 초 뜨던 것을 막음 (방금 [적용]한 사람에게 다시 [적용]하라고 하지 않게).
function vaporMblBathMoved({ T_bath, T_flask, minute, reached, afterPeak, reheating, dir, sinceSec }) {
    if (reheating) return "warmer";
    if (!Number.isFinite(T_bath) || !Number.isFinite(T_flask) || !minute || !minute.ready) return null;
    const d = minute.delta_kPa;
    if (!Number.isFinite(d)) return null;
    const gap = T_flask - T_bath;   // + = 플라스크가 수조보다 따뜻함
    const past = reached ? VAPOR_MBL_MOVED_PAST_C : VAPOR_MBL_READY_GAP_C;
    const young = Number.isFinite(sinceSec) && sinceSec < VAPOR_MBL_MINUTE_LAG_SEC + VAPOR_MBL_MINUTE_AVG_SEC;
    if (d >= VAPOR_MBL_MOVED_KPA_PER_MIN && gap > past && !(young && dir < 0)) return "warmer";
    const coolLimit = afterPeak ? VAPOR_MBL_MOVED_COOL_KPA_PER_MIN : VAPOR_MBL_MOVED_KPA_PER_MIN;
    if (d <= -coolLimit && gap < -past && !(young && dir > 0)) return "cooler";
    return null;
}

// '더 오르지 않음'(stalled) 설명 — 차이를 °C 로, 흔한 원인과 함께. 기록은 막지 않음.
// rule = "peak" | "plateau" (2단계 — 온도 센서 모드에서 압력은 정점에 닿았는데 플라스크 속 온도가 수조와 2 °C 넘게 다름):
//   '가능한 원인'으로 흔한 것부터, 마개·공기는 맨 뒤에.
// rule = "falling" (데우는 단계인데 오른 적 없이 내려가는 중): 온도 센서 — 플라스크가 센서와 같은 수조에 있는지,
//   온도계 — 차이가 2 °C 안이면: 아직 담그지 않았으면 담그고, 이미 몇 분 담가 두었으면 다 데워진 것이니 지금 읽어 기록.
//            2 °C 넘게 낮으면 담갔는지 먼저 (다 데워졌다면 플라스크 속 온도가 수조와 가까움 — 기록을 권하지 않음),
//            2 °C 넘게 높으면 온도계 값부터 (2026-12-11 비교 점검 — 전에는 11 °C 차이에도 기록을 권했음).
// 그 밖(1단계 뜻 — 오른 적 없이 1분 넘게 그대로): 2 °C 넘게 다르면 가장 흔한 원인(플라스크를 이 수조에 넣지 않음 — 다음 수조
//   온도를 먼저 [적용]했거나 온도 센서를 먼저 옮김)을 먼저 묻고 기록을 권하지 않음. 2 °C 안이면 확인할 것 + 기록해도 됨.
//   마개·관 연결은 맨 뒤에 부드럽게 (2026-12-11 검토 A-F4).
// minute (선택) = vaporMblMinuteChange 결과 — "falling" 문구의 '1분에 …' (화면의 '1분 전보다 …'와 같은 값)
// gap_C (선택) = vaporMblReadiness 의 gap_C — 넘기면 그 값으로 가름 (판정·낭독 문구와 같은 경계)
function vaporMblStallText({ T_flask, T_bath, source, rule, minute, gap_C = null }) {
    if (!Number.isFinite(T_flask) || !Number.isFinite(T_bath)) return "";
    const r1 = (v) => Math.round(v * 10) / 10;
    const shown = r1(T_bath - r1(T_flask));                       // 글에 적는 차이 = 글에 보이는 두 온도의 차이
    const gap = Number.isFinite(gap_C) ? gap_C : shown;           // 어느 안내인지 가르는 값
    const diff = `시험관 속 온도(${T_flask.toFixed(1)} °C)가 수조(${T_bath} °C)보다 ` +
                 `${Math.abs(shown).toFixed(1)} °C ${shown > 0 ? "낮습니다" : "높습니다"}`;
    const sensorT = source === "sensor";
    if (rule === "falling") {
        const rate = (minute && minute.ready && Number.isFinite(minute.delta_kPa)) ? `(1분에 ${vaporMblSigned(minute.delta_kPa)} kPa)` : "";
        const head = `압력이 오르지 않고 내려가는 중입니다${rate}.`;
        if (sensorT) return `${head} ${diff}. 시험관이 온도 센서와 같은 수조에 입구 바로 아래까지 담겨 있는지 확인하세요.`;
        if (gap > VAPOR_MBL_PEAK_GAP_WARN_C) {
            // 담근 플라스크의 압력이 내려가면 실제 수조가 플라스크보다 찬 것 — 적용한 온도가 실제보다 높을 수 있음 (비교 점검 s08b:
            // 이미 담근 학생에게 할 일이 없었음)
            return `${head} ${diff}. 시험관을 이 수조에 입구 바로 아래까지 담갔는지 먼저 확인하세요. 담그지 않았다면 지금 담그세요. ` +
                   "담갔다면 온도계 값이 실제 수조 온도와 같은지 확인하고, 다르면 지금 읽은 수조 온도를 넣고 [적용]을 누르세요.";
        }
        if (gap < -VAPOR_MBL_PEAK_GAP_WARN_C) {
            return `${head} ${diff}. 온도계 값이 실제 수조 온도와 같은지 먼저 확인하세요. 다르면 지금 읽은 수조 온도를 넣고 [적용]을 누르세요.`;
        }
        return `${head} 시험관을 아직 이 수조에 담그지 않았다면 입구 바로 아래까지 담그세요. ` +
               "이미 몇 분 담가 둔 뒤라면 다 데워진 것이니, 지금 온도계를 읽고 [측정점 기록]을 누르세요.";
    }
    if (rule === "peak" || rule === "plateau") {
        const causes = gap > 0
            ? "시험관 윗부분이나 연결관이 물 밖에 있어 기체 일부가 덜 데워짐 · 온도 센서가 시험관보다 따뜻한 곳에 있음 · " +
              "마개가 조금 밀렸거나 공기가 조금 빠져나감"
            : "온도 센서가 시험관과 떨어진 더 찬 곳에 있음 · 기준을 일찍 기록했거나 기준 온도가 실제와 달랐음";
        return `압력이 더 오르지 않는데 ${diff}. 가능한 원인: ${causes}. ` +
               "확인한 뒤 그대로 [측정점 기록]을 눌러도 됩니다.";
    }
    const thermo = sensorT ? "온도 센서가 시험관 옆 물에 잠겨 있는지" : "온도계 값이 실제 수조 온도와 같은지";
    const causes = gap > 0
        ? `${thermo}, 연결관이나 시험관 윗부분이 물 밖에 나와 있지 않은지 확인하세요. 드물게 마개·관 연결이 헐거운 경우도 있습니다.`
        : `${thermo}, 기준을 잡을 때 시험관이 물 온도와 같았는지 확인하세요.`;
    if (gap < -VAPOR_MBL_PEAK_GAP_WARN_C) {
        // 플라스크 속이 2 °C 넘게 높음 — 담그지 않은 탓이 아님: 적용한 온도(온도계)·온도 센서 자리 먼저, 그다음 기준
        return sensorT
            ? `압력이 1분 넘게 거의 그대로인데 ${diff}. 온도 센서가 시험관과 같은 수조에 있는지 먼저 확인하세요. ` +
              "같은 수조라면 기준을 잡을 때 시험관이 물 온도와 같았는지 확인하세요."
            : `압력이 1분 넘게 거의 그대로인데 ${diff}. 온도계 값이 실제 수조 온도와 같은지 먼저 확인하세요 — ` +
              "더 따뜻한 수조로 옮겼다면 그 수조 온도를 넣고 [적용]을 누르세요. 아니라면 기준을 잡을 때 시험관이 물 온도와 같았는지 확인하세요.";
    }
    if (gap > VAPOR_MBL_PEAK_GAP_WARN_C) {
        return `압력이 1분 넘게 거의 그대로인데 ${diff}. 시험관을 이 수조에 입구 바로 아래까지 담갔는지 먼저 확인하세요. 담갔다면 ${causes}`;
    }
    return `압력이 1분 넘게 거의 그대로인데 ${diff}. ${causes} 그대로 [측정점 기록]을 눌러도 됩니다.`;
}

// [측정점 기록] 확인 창의 이유 — 압력이 오르지 않았는데(1분 넘게 그대로·내려가는 중) 플라스크 속 온도가 기록할 수조 온도와
// 2 °C 넘게 다름: 플라스크를 이 수조에 넣지 않았을 수 있음 (2026-12-11 검토 A-F4 — 전에는 묻지 않고 기록했음). 아니면 null.
// readiness = 기록할 온도로 계산한 vaporMblReadiness 결과 (정점·plateau 의 2 °C 차이는 '가능한 원인' 안내가 이미 설명 — 묻지 않음)
function vaporMblNotImmersedReason({ readiness, T_flask, T_bath }) {
    const r = readiness || {};
    if (r.state !== "stalled" || r.rule === "peak" || r.rule === "plateau") return null;
    // 플라스크 속이 수조보다 낮을 때만 — 높으면 담그지 않은 탓이 아님 (적용한 온도·기준 쪽 — 기록 확인 창은 vaporMblCheckPvap 이유를 씀)
    if (!Number.isFinite(r.gap_C) || r.gap_C <= VAPOR_MBL_PEAK_GAP_WARN_C) return null;
    if (!Number.isFinite(T_flask) || !Number.isFinite(T_bath)) return null;
    return `시험관 속 온도(${T_flask.toFixed(1)} °C)가 수조(${T_bath} °C)보다 ${r.gap_C.toFixed(1)} °C 낮습니다. ` +
           "시험관을 이 수조에 입구 바로 아래까지 담갔는지 먼저 확인하세요. " +
           "담그지 않았다면 지금 기록하는 값은 이 온도의 증기 압력이 아닙니다.";
}

// ─────────────────────────────────────────────────────────────
// 2026-12-11 2단계 — 흔한 범위·가능한 원인·안전 안내·마무리 점검·센서 기록 (순수)
// ─────────────────────────────────────────────────────────────

// 기준 표의 기울기 dP_ref/dT (kPa/°C) — ±2.5 °C 중앙 차분, 표 끝에서는 표 안쪽 한쪽 차분. 표 밖·값 없음 = null
function vaporMblTableSlope(table, T_celsius, interp) {
    const lookup = interp || (typeof vaporInterpolatePvap === "function" ? vaporInterpolatePvap : null);
    const range = vaporMblTableRange(table);
    if (!lookup || !range || !Number.isFinite(T_celsius)) return null;
    const lo = Math.max(range[0], T_celsius - VAPOR_MBL_BAND_DT_C);
    const hi = Math.min(range[1], T_celsius + VAPOR_MBL_BAND_DT_C);
    if (!(hi > lo)) return null;
    const Plo = lookup(table, lo);
    const Phi = lookup(table, hi);
    if (!Number.isFinite(Plo) || !Number.isFinite(Phi)) return null;
    return (Phi - Plo) / (hi - lo);
}

// 이 방법에서 '흔한 범위'의 반폭 (kPa) — 온도 읽기와 압력의 불확실성이 증기 압력에 주는 영향:
//   (P_air(T₀)/T₀[K] + dP_ref/dT) · u_T + u_P      u_T = 온도계 0.8 °C · 온도 센서 0.5 °C, u_P = 0.2 kPa
//   (온도를 u_T 만큼 잘못 읽으면 공기 몫이 P_air(T₀)/T₀·u_T, 비교하는 이론값이 dP_ref/dT·u_T 만큼 어긋남)
// 예 (T₀ 20 °C · P₀ 101.1 kPa): 온도계 ±0.79 / 0.96 / 1.21 kPa (40 / 50 / 60 °C), 온도 센서 ±0.57 / 0.67 / 0.83.
// 잠정값 — 수치 모형(tools/vapor-twin)의 보통 반 90 % 범위보다 조금 넓게 잡음, 실측으로 조정. 반환: kPa | null
function vaporMblPointBand(baseline, T_celsius, table, source, interp) {
    if (!baseline || !Number.isFinite(T_celsius)) return null;
    const slope = vaporMblTableSlope(table, T_celsius, interp);
    if (slope === null) return null;
    const uT = source === "sensor" ? VAPOR_MBL_BAND_U_T_SENSOR_C : VAPOR_MBL_BAND_U_T_MANUAL_C;
    return (baseline.PairT0_kPa / vaporMblToKelvin(baseline.T0_celsius) + slope) * uT + VAPOR_MBL_BAND_U_P_KPA;
}

// 기록한 측정점 평가 — 이론값(기준 표)과의 차이가 흔한 범위 안인가, 밖이면 가능한 원인 (흔한 것부터 — 단정하지 않음,
// 마개·공기 빠짐은 맨 뒤에 부드럽게). 기록은 이미 된 뒤이며 CSV 에는 넣지 않음 (화면·getContext 만).
//   P_vap·Pref (kPa), band = vaporMblPointBand, T = 기록한 온도, T0 = 기준 온도,
//   gap_C = 기록한 온도 − 플라스크 속 온도(센서 압력으로 계산) (°C | null), source = "sensor" | "manual",
//   dir = 이 단계의 방향 (+1 데움 / −1 식힘 / 0 모름), earlyRecord = 정점 전에 기록함 (확인 창에서 그래도 기록)
// 반환: null (이론값 없음) | { level: "ok" | "outside" | "anomaly", diff_kPa, diff_pct, band_kPa, causes: [문장…], note }
//   anomaly = 기존 vaporMblCheckPvap 조건 (0 미만 · 1.5배 초과). causes 는 ok 일 때 비어 있음.
//   note = |gap_C| > 2.0 °C 일 때의 사실 한 줄 (원인 목록 앞에 보임) | null
function vaporMblAssessPoint({ P_vap, Pref, band, T, T0, gap_C, source, dir, earlyRecord }) {
    if (!Number.isFinite(P_vap) || !Number.isFinite(Pref) || !(Pref > 0)) return null;
    const diff = P_vap - Pref;
    const pct = diff / Pref * 100;
    const b = Number.isFinite(band) ? band : null;
    const anomaly = P_vap < 0 || P_vap > VAPOR_MBL_WARN_FACTOR * Pref;
    // 글에 보이는 자리(소수 둘째 자리)에서 비교 — 차이와 범위가 같게 보이면 '안' (검토 A-N9: '+0.96 … (±0.96 kPa) 밖' 이 나왔음)
    const outside = b !== null && Math.round(Math.abs(diff) * 100) > Math.round(b * 100);
    const level = anomaly ? "anomaly" : outside ? "outside" : "ok";
    const sensorT = source === "sensor";
    const causes = [];
    if (level !== "ok") {
        if (diff < 0) {
            // '다 데워지기 전' — 식히는 단계에서는 일찍 기록하면 값이 높게 나오므로 낮은 쪽 원인이 아님 (검토 A-N9)
            if (!(dir < 0)) {
                causes.push(earlyRecord
                    ? "다 데워지기 전에 기록했습니다 (기록할 때 압력이 아직 오르던 중). 물이 많으면 다 데워지는 데 더 오래 걸립니다."
                    : "다 데워지기 전에 기록했을 수 있습니다 (압력이 아직 오르던 중 — 물이 많으면 더 오래 걸립니다).");
            }
            causes.push(sensorT
                ? "온도 센서가 잰 곳이 시험관 둘레의 물보다 따뜻했을 수 있습니다 (온도 센서는 시험관 바로 옆에)."
                : "넣은 온도가 기록 순간의 수조 온도보다 높았을 수 있습니다 (수조가 그새 식음).");
            causes.push("시험관 윗부분이나 연결관이 물 밖에 있어 기체 일부가 덜 데워졌을 수 있습니다.");
            causes.push("마개가 조금 밀렸거나 공기가 조금 빠져나갔을 수 있습니다 — 마무리 점검으로 확인할 수 있습니다.");
        } else {
            causes.push("기준을 일찍 기록했을 수 있습니다 (마개를 막은 직후 압력이 아직 오르던 중).");
            causes.push("기준 온도가 실제 물 온도보다 높게 들어갔을 수 있습니다.");
            causes.push(sensorT
                ? "온도 센서가 잰 곳이 시험관 둘레의 물보다 차가웠을 수 있습니다 (온도 센서는 시험관 바로 옆에)."
                : "넣은 온도가 실제 수조 온도보다 낮았을 수 있습니다.");
            if (!(dir > 0)) causes.push("식히는 순서였다면 다 식기 전에 기록했을 수 있습니다.");
        }
    }
    let note = null;
    if (Number.isFinite(gap_C) && Number.isFinite(T) && Math.abs(gap_C) > VAPOR_MBL_PEAK_GAP_WARN_C) {
        const Tf = T - gap_C;
        note = `센서 압력으로 계산한 시험관 속 온도(${Tf.toFixed(1)} °C)가 기록한 온도(${T} °C)보다 ` +
               `${Math.abs(gap_C).toFixed(1)} °C ${gap_C > 0 ? "낮습니다" : "높습니다"}.`;
    }
    return { level, diff_kPa: diff, diff_pct: pct, band_kPa: b, causes, note };
}

// 이론값과의 차이 표기 — '−0.31 kPa (−2.5 %)' (10 % 이상은 정수: '−1.80 kPa (−14 %)')
function vaporMblDiffText(diff_kPa, diff_pct) {
    if (!Number.isFinite(diff_kPa)) return "";
    const pct = Number.isFinite(diff_pct)
        ? ` (${vaporMblSigned(diff_pct, Math.abs(diff_pct) >= 9.95 ? 0 : 1)} %)` : "";
    return `${vaporMblSigned(diff_kPa)} kPa${pct}`;
}

// 평가 한 줄 (늘 보임) — '이론값과의 차이 −0.31 kPa (−2.5 %) — 이 방법에서 흔한 범위(±0.96 kPa) 안입니다.'
function vaporMblAssessText(assess) {
    if (!assess) return "";
    const head = `이론값과의 차이 ${vaporMblDiffText(assess.diff_kPa, assess.diff_pct)}`;
    if (!Number.isFinite(assess.band_kPa)) return `${head}.`;
    const band = `이 방법에서 흔한 범위(±${assess.band_kPa.toFixed(2)} kPa)`;
    if (assess.level === "ok") return `${head} — ${band} 안입니다.`;
    if (assess.level === "anomaly") return `${head} — ${band}를 크게 벗어납니다.`;
    return `${head} — ${band} 밖입니다.`;
}

// 과압 안내 — 센서 압력이 min(기준 P₀, 101.3 kPa) 보다 25 kPa 이상 높음 (문턱 근처에서 깜박이지 않게 24.5 kPa 아래로 내려가야 거둠).
// prev = 지금 안내 중인가. 기준이 대기압보다 높게 잡히면(마개를 끼울 때 눌림 등) 마개가 받는 차압을 덜 보게 되므로 대기압 쪽을 씀
// (2026-12-12 D4 — 실측 P₀ 106.65 kPa: 문턱 131.65 → 126.30 kPa)
function vaporMblOverPressure({ baseline, P_total_kPa, prev = false }) {
    if (!baseline || !Number.isFinite(P_total_kPa) || !Number.isFinite(baseline.P0_kPa)) return false;
    const ref = Math.min(baseline.P0_kPa, VAPOR_MBL_OVERPRESSURE_REF_KPA);
    return P_total_kPa >= ref + (prev ? VAPOR_MBL_OVERPRESSURE_OFF_KPA : VAPOR_MBL_OVERPRESSURE_KPA);
}

// 플라스크 속 물 온도가 62 °C 를 넘음 (61.5 °C 아래로 내려가야 거둠). T_flask = 패널이 넘기는 온도 센서 값 (2026-12-12 — 전에는 센서 압력으로 계산한 온도).
// aboveTable = 센서 압력이 기준 표 맨 위 온도(70 °C)의 기대 압력보다 높음 — 그때는 플라스크 속 온도를 계산할 수 없지만(null)
// 분명히 뜨거우므로 안내를 유지 (전에는 바로 그때 안내가 사라졌음 — 검토 A-F9)
function vaporMblFlaskHot({ T_flask, prev = false, aboveTable = false }) {
    if (aboveTable) return true;
    if (!Number.isFinite(T_flask)) return false;
    return prev ? T_flask >= VAPOR_MBL_FLASK_HOT_OFF_C : T_flask > VAPOR_MBL_FLASK_HOT_C;
}

// 안전 안내 글 (차분한 안내 한 줄 — 경고색 아님, 기록은 막지 않음). 과압 안내는 60 °C 단계에서 정상적으로 뜸 (기준보다 약 +31 kPa).
// 마개가 빠지는 압력 수치는 쓰지 않음 (확인되지 않은 값). 문턱이 기준에 따라 달라지므로 글에 숫자를 쓰지 않음 (2026-12-12 D4)
function vaporMblOverPressureText() {
    return "시험관 속 압력이 많이 올랐습니다. 마개가 밀려 나오지 않게 손으로 눌러 주거나 고정하세요.";
}
// source = "sensor"(온도 센서가 잰 플라스크 속 물 온도로 판정) | 그 밖(온도계 — 센서 압력으로 계산한 온도로 판정, 그 숫자는 화면에 쓰지 않음)
function vaporMblFlaskHotText(source = null) {
    return source === "sensor"
        ? `시험관 속 물 온도가 ${VAPOR_MBL_FLASK_HOT_C} °C를 넘었습니다. 수조가 ${VAPOR_MBL_BATH_MAX_C} °C를 넘지 않았는지 확인하세요.`
        : `시험관이 ${VAPOR_MBL_FLASK_HOT_C} °C보다 뜨거워졌을 수 있습니다. 수조가 ${VAPOR_MBL_BATH_MAX_C} °C를 넘지 않았는지 확인하세요.`;
}

// 갑자기 떨어짐 감지 — 센서 관리자(createSensorManager)가 넘기는 10 Hz 값을 받음 (push 마다 한 번 판정). 실물 모드의 값은
// 3개 중앙값 거름을 지난 값이라, 끊겼다 이어진 직후 첫 값은 끊기기 전 값일 수 있음 (아래 '조용한 0.5 s').
//   ① 최근 0.3 s 평균이 직전 0.3 s 평균보다 0.5 kPa 이상 낮음 (열로는 0.3 s 에 0.25 kPa 를 넘기 어려움) → 후보.
//      떨어지기 전 수준 = 그때의 0.5–1.5 s 전 평균. 다만 그 앞 3.5 s 까지의 0.5 s 토막 평균 가운데 더 낮은 것이 있으면 그 값
//      (관을 눌러 잠깐 올랐다가 놓아 제자리로 돌아온 것을 '떨어짐'으로 세지 않게).
//   ② 1.5 s 뒤의 0.3 s 평균이 떨어지기 전 수준보다 여전히 0.4 kPa 이상 낮음 → 사건 (잠깐 내려갔다 돌아온 튐은 제외).
// 표본이 0.5 s 넘게 끊겼다 이어지면 앞의 표본을 버리고 0.5 s 동안 판정하지 않음 (끊긴 동안의 변화를 '갑자기 떨어짐'으로 세지
// 않게 — 확인 창이 떠 있던 동안·블루투스 끊김. 중앙값 거름에 남은 끊기기 전 값과, 한꺼번에 밀려 들어온 표본을 넘기려고).
// push 반환: null | { drop_kPa (떨어지기 전 수준 − 1.5 s 뒤 평균), atMs (처음 떨어진 때), before_kPa, after_kPa }
class VaporMblDropDetector {
    constructor() {
        this.samples = [];      // [tMs, kPa] — 최근 4 s
        this._pending = null;   // { atMs, before_kPa }
    }

    clear() {
        this.samples.length = 0;
        this._pending = null;
    }

    push(tMs, kPa) {
        if (!Number.isFinite(tMs) || !Number.isFinite(kPa)) return null;
        const list = this.samples;
        // 표본이 끊겼다 이어짐 (확인 창이 열려 있던 동안·블루투스 끊김) — 그 사이의 변화는 '갑자기'가 아니므로 앞의 표본을 버리고
        // 0.5 s 동안은 모으지도 판정하지도 않음 (마지막으로 받은 시각은 따로 둠 — clear() 뒤에는 목록이 비어 있으므로)
        const lastT = this._lastT;
        this._lastT = tMs;
        if (lastT !== undefined && tMs - lastT > VAPOR_MBL_DROP_GAP_MS) {
            this.clear();
            this._quietUntil = tMs + VAPOR_MBL_DROP_QUIET_MS;
        }
        if (this._quietUntil !== undefined && tMs < this._quietUntil) return null;
        list.push([tMs, kPa]);
        while (list.length && list[0][0] < tMs - 4000) list.shift();
        const avgMs = VAPOR_MBL_DROP_AVG_SEC * 1000;
        const recent = vaporMblMeanBetween(list, tMs - avgMs + 1, tMs);
        if (this._pending) {
            if (tMs - this._pending.atMs < VAPOR_MBL_DROP_CONFIRM_SEC * 1000) return null;
            const p = this._pending;
            this._pending = null;
            if (recent.n >= 2 && p.before_kPa - recent.mean >= VAPOR_MBL_DROP_STAY_KPA) {
                return { drop_kPa: p.before_kPa - recent.mean, atMs: p.atMs, before_kPa: p.before_kPa, after_kPa: recent.mean };
            }
            return null;
        }
        const prev = vaporMblMeanBetween(list, tMs - 2 * avgMs + 1, tMs - avgMs);
        if (recent.n < 2 || prev.n < 2 || prev.mean - recent.mean < VAPOR_MBL_DROP_KPA) return null;
        const b = vaporMblMeanBetween(list, tMs - 1500, tMs - 500);
        let before = b.n >= 3 ? b.mean : prev.mean;
        for (let end = tMs - 1500; end > tMs - 3500; end -= 500) {
            const blk = vaporMblMeanBetween(list, end - 500 + 1, end);
            if (blk.n >= 2 && blk.mean < before) before = blk.mean;
        }
        if (before - recent.mean < VAPOR_MBL_DROP_STAY_KPA) return null;
        this._pending = { atMs: tMs, before_kPa: before };
        return null;
    }
}

// 갑자기 떨어짐 안내 — 가벼운 설명 먼저, 마개·밸브는 그다음 (단정하지 않음)
function vaporMblDropText(drop_kPa) {
    const n = Number.isFinite(drop_kPa) ? `${Math.abs(drop_kPa).toFixed(1)} kPa ` : "";
    return `센서 압력이 갑자기 ${n}떨어졌습니다. 연결관을 건드렸거나 시험관을 들어 올린 것이면 괜찮습니다. ` +
           "마개나 밸브가 움직였다면 공기가 빠져나갔을 수 있으니 ① 기준부터 다시 기록하세요.";
}

// 갑자기 떨어짐 안내가 떠 있는 동안 [측정점 기록] — 확인 창의 이유 (마개·밸브가 움직였다면 그 뒤의 값은 이 기준으로 보정할 수 없음)
function vaporMblDropRecordReason(drop_kPa) {
    const n = Number.isFinite(drop_kPa) ? `${Math.abs(drop_kPa).toFixed(1)} kPa ` : "";
    return `센서 압력이 갑자기 ${n}떨어진 뒤입니다. 마개나 밸브가 움직였다면 ① 기준부터 다시 기록한 뒤 재세요.`;
}

// 기준 온도보다 차가운 물에서 [측정점 기록] — 확인 창의 이유 (T₀ − 1 °C 보다 차가울 때. 같은 온도(1 °C 안)는 따로 묻고,
// T₀ 위에서 식혀 재는 점은 묻지 않음). 반환: 문장 | null
function vaporMblColdReason(T, T0) {
    if (!Number.isFinite(T) || !Number.isFinite(T0) || !(T < T0 - VAPOR_MBL_SAME_T_TOL)) return null;
    return `지금 물 온도(${T} °C)가 기준 온도 T₀(${T0} °C)보다 차갑습니다. 측정점은 기준 온도보다 따뜻한 물에서 기록하세요.`;
}

// 기준이 그럴듯한가 — 기준 기록 확인 창에 더할 이유들 (없으면 빈 배열). 기록은 막지 않음.
// 압력은 50–150 kPa 밖일 때만 (밀봉한 플라스크의 P₀ 는 대기압이 아님 — 마개를 끼울 때 눌림·고기압·센서 영점 치우침, 2026-12-12 D3)
function vaporMblBaselineReasons({ T0_celsius, P0_kPa }) {
    const out = [];
    if (Number.isFinite(P0_kPa) && (P0_kPa < VAPOR_MBL_BASE_P_MIN_KPA || P0_kPa > VAPOR_MBL_BASE_P_MAX_KPA)) {
        out.push(`기준 압력 ${P0_kPa.toFixed(1)} kPa는 보통의 대기압(약 101 kPa)과 많이 다릅니다. 센서 연결과 밸브를 확인하세요.`);
    }
    if (Number.isFinite(T0_celsius) && (T0_celsius < VAPOR_MBL_BASE_T_MIN_C || T0_celsius > VAPOR_MBL_BASE_T_MAX_C)) {
        out.push(`기준 온도 ${T0_celsius} °C는 실온(${VAPOR_MBL_BASE_T_MIN_C}–${VAPOR_MBL_BASE_T_MAX_C} °C)이 아닙니다. ` +
            "기준은 실온 물에서 잡아야 정확합니다.");
    }
    return out;
}

// 마무리 점검 — 마지막 측정점 뒤 플라스크를 처음의 실온 물에 다시 담갔을 때 센서 압력이 기준 때의 기대 압력으로 돌아왔는가
// (데우는 동안 공기 양·부피가 그대로였는가). ΔP = P − [P_air(T₀)·T/T₀ + P_ref(T)] — 지금 물 온도에서 기대하는 압력과 비교.
// 허용 범위 band_kPa = 그 온도에서 이 방법의 흔한 범위 (vaporMblPointBand — 온도계 약 ±0.6 kPa, 온도 센서 약 ±0.45 kPa):
//   물 온도를 1 °C 다르게 읽어도 ΔP 가 0.5 kPa쯤 달라지므로 (2026-12-11 검토 A-F6 — 전에는 고정 ±0.4 kPa 라 온도 읽기
//   1 °C 차이만으로 '낮습니다'가 떴음). band_kPa 가 없으면(기준 표 밖) 0.4 kPa.
// 반환: null (값 없음) | { delta_kPa, band_kPa, source, level: "ok" (|ΔP| ≤ 범위) | "low" | "high" }
function vaporMblClosingCheck({ baseline, T_celsius, P_total_kPa, Pref_kPa, band_kPa = null, source = null }) {
    if (!baseline || !Number.isFinite(T_celsius) || !Number.isFinite(P_total_kPa) || !Number.isFinite(Pref_kPa)) return null;
    const delta = P_total_kPa - (vaporMblAirPressure(baseline, T_celsius) + Pref_kPa);
    const tol = Number.isFinite(band_kPa) && band_kPa > 0 ? band_kPa : VAPOR_MBL_CLOSING_TOL_KPA;
    const level = Math.abs(delta) <= tol ? "ok" : delta < 0 ? "low" : "high";
    return { delta_kPa: delta, band_kPa: tol, source, level,
             P_total_kPa, P0_kPa: baseline.P0_kPa, T0_celsius: baseline.T0_celsius, T_celsius };
}

// 마무리 점검 결과 글 (2026-12-12 — 숫자만 나란히, 판정 없음: 같음·낮음·높음과 원인은 AI 튜터 맥락에만 — level·delta_kPa 는 결과에 그대로)
function vaporMblClosingText(result) {
    if (!result || !Number.isFinite(result.P_total_kPa) || !Number.isFinite(result.P0_kPa)) return "";
    const t = (v) => (Number.isFinite(v) ? ` (${v} °C)` : "");
    return `마무리 점검: 기준 때 ${result.P0_kPa.toFixed(2)} kPa${t(result.T0_celsius)} · 지금 ${result.P_total_kPa.toFixed(2)} kPa${t(result.T_celsius)}`;
}

// 센서 기록 CSV 한 줄 — VAPOR_MBL_LOG_HEADERS 순서. 값이 없으면 빈 칸.
// e = { wallMs, elapsed_s, P_kPa, T_bath, T_source ("sensor" | "manual" | null), T_flask, slope, state, events: [이름…] }
function vaporMblLogRow(e) {
    const num = (v, d) => (Number.isFinite(v) ? v.toFixed(d) : "");
    return [
        Number.isFinite(e.wallMs) ? new Date(e.wallMs).toISOString() : "",
        num(e.elapsed_s, 0),
        num(e.P_kPa, 2),
        num(e.T_bath, 1),
        e.T_source === "sensor" ? "온도센서" : e.T_source === "manual" ? "온도계" : "",
        num(e.T_flask, 1),
        num(e.slope, 3),
        e.state || "",
        Array.isArray(e.events) ? e.events.join(";") : "",
    ];
}

// 센서 기록 CSV 의 '상태' 칸 — 판정 상태를 한 낱말로
function vaporMblLogState({ live, hasBaseline, recordedHere, noRise, readiness }) {
    if (!live) return "값없음";
    if (!hasBaseline) return "기준전";
    if (recordedHere) return "기록함";
    if (noRise) return "거의오르지않음";
    switch (readiness ? readiness.state : "unknown") {
        case "heating": return "데우는중";
        case "cooling": return "식히는중";
        case "settling": return "거의다됨";
        case "ready": return "다데워짐";
        case "stalled": return "그대로";
        default: return "모름";
    }
}

// 화면의 '증기 압력 (측정)' 칸과 압력 막대가 무엇을 보일지 (2026-12-12 — 화면은 잰 값만: 센서 압력으로 계산한 플라스크 속 온도·
// '압력이 거의 오르지 않음' 같은 판정은 쓰지 않음. 0 보다 작은 값도 잰 그대로 보임).
// 2026-12-16: 계산한 증기 압력은 늘 보임 — 데워지는·식는 중과 마무리 점검 차례에도 '—'로 가리지 않고 지금 값 + 옆 글
// ('데워지는 중 — 아직 변하는 값' · '식는 중 — 아직 변하는 값'). 전: '—' + '다 데워지면 표시'·'다 식으면 표시'·'마무리 점검 중에는 표시 안 함'.
//   number: "live"     지금 값 (센서 압력 − P_air(물 온도))
//           "changing" 지금 값 + note (새 단계에서 아직 기록하지 않았고 물이 데워지거나 식는 중 — 다 데워지기·식기 전이라 아직 변함)
//           "hidden"   숫자 대신 '—' + note (온도계 모드의 정점 뒤 지금 온도계 값을 넣기 전 — 온도계 모드는 2026-12-12 2차에 없앰, 갈래만 남음)
//           "recorded" 기록한 값 (온도계 모드 — 기록 뒤 물이 식어도 적용한 온도는 그대로라 지금 값이 어긋남. 같은 까닭으로 더 나오지 않음)
//   bar:    "measure"  공기 몫 = P_air(물 온도), 수증기 몫 = 센서 압력 − 공기 몫 (0 이상일 때만)
//           "total"    나누지 않음 (기준 전 · 온도계 모드에서 다 데워지기 전 — 적용한 온도는 다 데워진 뒤의 온도 · 수증기 몫이 0 보다 작음)
//   온도 센서는 플라스크 속 물 온도를 직접 재므로 데우는 중에도 막대를 나눔 (막대의 수증기 몫 = 증기 압력 칸의 숫자)
// s = { hasBaseline, live, readiness, source, heatingStep (peak.dir > 0), recordedHere, bathKnown, P_vap_kPa, tempDir, closingNear }
//   closingNear (마무리 점검 차례) 는 더 쓰지 않음 — 그때도 식히는 단계라 아래 규칙대로 (인자는 호환을 위해 받음)
function vaporMblPvapView(s) {
    const st = s.readiness ? s.readiness.state : "unknown";
    if (!s.hasBaseline || !s.live) return { number: "live", note: "", bar: "total", barNote: "" };
    const sensorT = s.source === "sensor";
    const splitOk = Boolean(s.bathKnown) && Number.isFinite(s.P_vap_kPa) && s.P_vap_kPa >= 0;
    const bar = (allow) => ({ bar: allow && splitOk ? "measure" : "total", barNote: "" });
    const stepped = Boolean(s.heatingStep) || s.tempDir < 0 || s.tempDir > 0;
    if (stepped && !s.recordedHere && (st === "heating" || st === "cooling" || st === "settling")) {
        const cooling = st === "cooling" || (!s.heatingStep && s.tempDir < 0);
        if (sensorT) {
            return { number: "changing", note: cooling ? "식는 중 — 아직 변하는 값" : "데워지는 중 — 아직 변하는 값", ...bar(true) };
        }
        return { number: "hidden", note: cooling ? "다 식으면 표시" : "다 데워지면 표시", ...bar(false) };
    }
    if (!sensorT && s.recordedHere) return { number: "recorded", note: "기록한 값", ...bar(true) };
    if (!sensorT && stepped) return { number: "hidden", note: "지금 온도계 값을 넣으면 계산", ...bar(false) };
    return { number: "live", note: "", ...bar(true) };
}

// 압력 막대의 두 몫과 범례 (2단계) — bar = vaporMblPvapView 의 bar ("measure" | "estimate"), barNote = 추정일 때 괄호 안 글.
//   "measure"  공기 몫 = P_air(수조 온도), 수증기 몫 = 센서 압력 − 공기 몫 ('증기 압력 (측정)'과 같은 값)
//   "estimate" 공기 몫 = P_air(플라스크 속 온도), 수증기 몫 = 나머지 (0 미만이면 0)
// 범례의 세 숫자는 소수 한 자리에서 더한 값이 맞게 — 공기 몫 = (반올림한 센서 압력) − (반올림한 수증기 몫).
// 반환: null (값 없음) | { air_kPa, vap_kPa, legend }
function vaporMblPressureSplit({ baseline, P_total_kPa, T_bath, T_flask, bar, barNote }) {
    if (!baseline || !Number.isFinite(P_total_kPa)) return null;
    const measure = bar === "measure";
    const Tsplit = measure ? T_bath : T_flask;
    if (!Number.isFinite(Tsplit)) return null;
    const air = vaporMblAirPressure(baseline, Tsplit);
    const vap = Math.max(0, P_total_kPa - air);
    const Pd = P_total_kPa.toFixed(1);
    const Vd = vap.toFixed(1);
    const Ad = (Number(Pd) - Number(Vd)).toFixed(1);
    const legend = measure
        ? `공기 몫 ${Ad} + 수증기 몫(측정) ${Vd} = 센서 압력 ${Pd} kPa`
        : `공기 몫 약 ${Ad} + 수증기 몫 약 ${Vd} = 센서 압력 ${Pd} kPa` + (barNote ? ` (${barNote})` : "");
    return { air_kPa: air, vap_kPa: vap, legend };
}

// 압력 막대 전체 (순수) — 두 몫·막대 아래 글. renderPressureBar 가 이 결과로 그리고, AI 튜터 맥락(getContext 의
// pressureBarText)과 응답 점검 도구(tools/tutor-eval/sensor-screen.cjs)가 같은 글을 씀.
// 2026-12-12: 나눔은 물 온도로만 ("measure") — 센서 압력으로 계산한 플라스크 속 온도로 나눈 추정과 '다 데워지면 약 … kPa' 세로선은 없앰.
// s = { connected, baseline, P_total_kPa, T_bath(물 온도 | null), view(vaporMblPvapView 결과) } (T_flask·tempDir·Pref_bath_kPa 는 받기만 함)
// 반환: { legend, split(null | vaporMblPressureSplit 결과), target_kPa: null, showTarget: false }
function vaporMblPressureBar(s) {
    const none = (legend) => ({ legend, split: null, target_kPa: null, showTarget: false });
    const P = s.P_total_kPa;
    if (!Number.isFinite(P)) {
        return none(s.connected ? "센서 값을 기다리는 중입니다." : "기체 압력 센서를 연결하면 압력이 보입니다.");
    }
    const view = s.view || { bar: "total" };
    const split = (s.baseline && view.bar === "measure") ? vaporMblPressureSplit({
        baseline: s.baseline, P_total_kPa: P, T_bath: s.T_bath, bar: "measure",
    }) : null;
    // 기준 뒤 나누지 않음 = 증기 압력이 0 보다 작음 · 물 온도를 모름 (2026-12-16 — 증기 압력 숫자는 늘 보이므로 괄호 끝을
    // '증기 압력이 표시되면 …' → '증기 압력이 0 이상이 되면 …')
    if (!split) {
        return none(s.baseline
            ? `센서 압력 ${P.toFixed(1)} kPa (공기 + 수증기 — 증기 압력이 0 이상이 되면 두 몫으로 나눠 보여 줍니다)`
            : `센서 압력 ${P.toFixed(1)} kPa — ① 기준을 기록하면 공기 몫과 수증기 몫으로 나눠 보여 줍니다.`);
    }
    return { legend: split.legend, split, target_kPa: null, showTarget: false };
}

// 온도 센서의 물 온도가 변하는 중인가 — #vapor-mbl-warn 한 줄 (숫자 없이: 화면 낭독기가 읽음. 빠르기는 온도 센서 값 옆에 따로 보임).
// 기준 전에만: 물 온도가 1분에 0.3 °C 넘게 변함 (기준은 멈춘 물에서). 2026-12-12: 온도 센서는 플라스크 속 물에 있으므로 기준 뒤에
// 물 온도가 오르내리는 것은 데우는·식는 과정 그 자체 — 알리지 않음 ('지금 할 일'이 기다리라고 함).
// drift = vaporMblBathDrift (°C/분 | null). 반환: null | { kind: "changing", text }
function vaporMblBathDriftNote({ drift, hasBaseline }) {
    if (!Number.isFinite(drift) || hasBaseline) return null;
    if (Math.abs(drift) <= VAPOR_MBL_BATH_DRIFT_C_PER_MIN) return null;
    return { kind: "changing", text: "물 온도가 변하는 중입니다. 온도 센서를 막 넣었다면 잠시 기다리세요." };
}

// 온도계 확인 칸 — 넣은 값이 적용한 수조 온도와 5 °C 넘게 다를 때 칸 안에서 한 번 되묻는 글
function vaporMblConfirmFarText(appliedT) {
    return `적용한 수조 온도(${appliedT} °C)와 ${VAPOR_MBL_CONFIRM_FAR_C} °C 넘게 다릅니다. ` +
           "지금 읽은 값이 맞으면 한 번 더 누르세요. 잘못 넣었다면 고쳐 넣으세요.";
}

// 마무리 점검 — 압력이나 물 온도가 아직 멈추지 않았을 때 확인 창의 이유 (둘 다 멈췄으면 null). settle = vaporMblBaselineSettle 결과,
// tempMinute = vaporMblTempMinute (물 온도 1분 변화 — |…| ≤ 0.2 °C 이면 멈춤, 식힘 '다 식음'과 같은 값. 2026-12-12 D5: 전에는 압력만 봐서
// 물이 아직 식는 중에 점검이 끝났음). 압력 이유가 먼저
function vaporMblClosingWaitReason(settle, minute, tempMinute = null) {
    const wait = `${VAPOR_MBL_CLOSING_WAIT_MIN}분쯤 기다린 뒤가 정확합니다.`;
    if (settle !== "ready") {
        if ((settle === "rising" || settle === "falling") && minute && Number.isFinite(minute.delta_kPa)) {
            return `아직 압력이 변하는 중입니다(1분에 ${vaporMblSigned(minute.delta_kPa)} kPa). ${wait}`;
        }
        return `압력이 멈췄는지 아직 확인하지 못했습니다. ${wait}`;
    }
    if (!tempMinute || !tempMinute.ready || !Number.isFinite(tempMinute.delta_C)) {
        return `물 온도가 멈췄는지 아직 확인하지 못했습니다. ${wait}`;
    }
    if (Math.abs(tempMinute.delta_C) > VAPOR_MBL_WATER_RISE_C_PER_MIN) {
        return `아직 물 온도가 변하는 중입니다(1분에 ${vaporMblSigned(tempMinute.delta_C, 1)} °C). ${wait}`;
    }
    return null;
}

// 마무리 점검을 누를 수 없을 때의 한 줄 — 기준 때와 비슷한 온도(T₀ ± 2 °C — VAPOR_MBL_CLOSING_NEAR_C)의 물에 담가야 함
// (2026-12-12 D5: 창을 좁히며 너비를 글에 — '약 22 °C' 만으로는 24 °C 물이 되는지 알 수 없음)
function vaporMblClosingHint({ T0_celsius, source }) {
    const T0 = Number.isFinite(T0_celsius) ? `(${T0_celsius} ± ${VAPOR_MBL_CLOSING_NEAR_C} °C)` : "";
    return `시험관을 기준 때와 비슷한 온도${T0}의 물에 담근 뒤 누르세요` +
           (source === "sensor" ? "." : " — 그 물 온도를 '온도계 값'에 넣어 [적용].");
}

// 단계 막대 (준비 → 센서 연결 → 실온 기준 → 측정 1 · 2 · 3 → 결과, 2026-12-12) — 정해 둔 온도 없음. 측정 칸은 기록하면 그 측정점의
// 온도를 보임 ('측정 1 · 43.2 °C'). 3개보다 더 기록해도 됨 — 마지막 칸이 '측정 3–5 · 58.1 °C'처럼 마지막 측정점을 보임.
// s = { prepDone(준비 점검을 모두 표시), connected(센서 연결 끝 — refresh 는 두 센서가 모두 연결됐을 때 true 를 넘김, 2026-12-12 2차),
//       anyConnected(센서 하나라도 연결됨 — 그러면 '준비'는 끝난 것으로, '센서 연결'이 지금 단계), hasBaseline,
//       pointTemps(지금 기준으로 기록한 센서 측정점 온도들 — 기록 순서), exported(측정점 CSV 를 저장했고 그 뒤 바뀐 것 없음) }
// 반환: [{ key, label, state: "done" | "current" | "todo" }]
function vaporMblSteps(s) {
    const pts = (s.pointTemps || []).map(Number).filter(Number.isFinite);
    const n = VAPOR_MBL_POINT_STEPS;
    const tText = (T) => `${Math.round(T * 10) / 10} °C`;
    const measure = [];
    for (let i = 1; i <= n; i++) {
        let label = `측정 ${i}`;
        if (i === n && pts.length > n) label = `측정 ${n}–${pts.length} · ${tText(pts[pts.length - 1])}`;
        else if (i <= pts.length) label = `측정 ${i} · ${tText(pts[i - 1])}`;
        measure.push({ key: `p${i}`, label, done: i <= pts.length });
    }
    const steps = [
        { key: "prep", label: "준비", done: Boolean(s.prepDone || s.connected || s.anyConnected || s.hasBaseline) },
        { key: "connect", label: "센서 연결", done: Boolean(s.connected) },
        { key: "base", label: "실온 기준", done: Boolean(s.hasBaseline) },
        ...measure,
        { key: "result", label: "결과", done: Boolean(s.exported && pts.length > 0) },
    ];
    let current = null;
    if (!steps[0].done) current = "prep";
    else if (!s.connected) current = "connect";
    else if (!s.hasBaseline) current = "base";
    else if (pts.length < n) current = `p${pts.length + 1}`;
    else if (!steps[steps.length - 1].done) current = "result";
    return steps.map((x) => ({
        key: x.key, label: x.label, state: x.key === current ? "current" : x.done ? "done" : "todo",
    }));
}

// '지금 할 일' 한 줄 (vapor.html #vapor-mbl-next) — 패널 상태 → { kind, text, live, target }
//   kind: "todo"(할 일) | "wait"(기다림) | "done"(기록 완료) | "warn"(경고)
//   text: 화면 문구, live: 화면 낭독기용 문구 (자주 바뀌는 숫자 없이 — 같은 문구면 다시 읽지 않음).
//         2026-12-12: 바뀌는 값(온도 센서가 재는 물 온도·1분 변화·남은 초)은 할 일 문장이 아니라 끝의 괄호 안에만 — 할 일의 대상으로
//         바뀌는 숫자를 쓰지 않음 (실측: '37.1 °C 수조에 담그고 …'의 숫자가 계속 바뀌었음)
//   target: 지금 누를 버튼 (테두리 강조 + 그 단계의 주 버튼)
//           "connect"(기체 압력 센서 연결) | "connectT"(온도 센서 연결) | "baseline" | "record" | "export" | "closing" | null
// s = { connecting, tConnecting, supported, ble, usb,
//       connected(기체 압력 센서), live, waitingFirst, lost(연결돼 있다가 끊김),
//       tConnected(온도 센서 — 끝을 플라스크 속 물에), tLost, tWaitingFirst,
//       T(물 온도 — 온도 센서 최근 5 s 평균, 값이 없으면 null),
//       hasBaseline, T0, stability(판정 state), minute(압력 vaporMblMinuteChange), tempMinute(물 온도 vaporMblTempMinute),
//       bathDrift(°C/분 | null — 기준 전), readiness(vaporMblWaterReadiness), tempDir(+1 데움·−1 식힘·0 기준 물),
//       peak(VaporMblPeakTracker 상태), recordedHere(이 단계에서 기록했음), recorded: { T },
//       lastT(지금 기준으로 기록한 마지막 측정점의 온도 | null), sensorPoints, exported,
//       closing: { near(측정점을 기록한 뒤 기준 때와 비슷한 온도의 물로 되돌림), done(마무리 점검을 했음), offer(선택 안내) } }
// 2026-12-12 개편: 정해 둔 수조 온도(40·50·60 °C) 없음 — '지금보다 따뜻한 물'·'앞 측정점보다 따뜻한 물'. 측정 이상·이론과의 비교는
//   말하지 않음 (화면은 잰 값만 — AI 튜터 맥락에는 있음).
// 2026-12-12 (2차): 두 센서 모두 필요 — 온도계 모드(온도계 값 [적용]·'지금 온도계 값' 칸)를 없앰. 기체 압력 센서와 온도 센서를
//   같은 꼴로 안내 (남은 센서를 이름으로 · 끊기면 다시 연결해 같은 기준으로 계속). 센서가 없으면 시뮬레이션 모드로 (IRB 제출본의
//   대체 경로와 같음). §1 의 온도계 전용 함수(vaporMblManualReadiness 등)는 나중 정리 때까지 남아 있으나 여기서는 쓰지 않음.
// 우선순위: 연결 중 → 브라우저 → 60 °C 초과 → 끊김 (기체 압력 → 온도) → 연결 전 → 값 없음 (기체 압력 → 온도) → 순서대로 할 일
function vaporMblNextStep(s) {
    const st = (kind, text, target = null, live = text) => ({ kind, text, live, target });
    const connectBtns = [s.ble !== false ? "[📡 블루투스로 연결]" : null, s.usb !== false ? "[🔌 USB로 연결]" : null]
        .filter(Boolean).join(" 또는 ");
    const T = Number.isFinite(s.T) ? s.T : null;
    const WAIT = "숫자가 거의 멈출 때까지 기다리세요";
    const MAX = VAPOR_MBL_BATH_MAX_C;
    const SIM = "센서가 없으면 위의 [🖥 시뮬레이션] 모드로 계속할 수 있습니다.";
    const m = s.minute;
    // 문구에 인용하는 '1분 변화' = 화면의 '1분 전보다 …' 와 같은 값·같은 자릿수
    const rate = (m && m.ready && Number.isFinite(m.delta_kPa)) ? `1분에 ${vaporMblSigned(m.delta_kPa)} kPa` : null;
    const now = rate ? `지금 ${rate}` : "1분 변화 재는 중";
    const tm = s.tempMinute;
    const tRate = (tm && tm.ready && Number.isFinite(tm.delta_C)) ? `1분에 ${vaporMblSigned(tm.delta_C, 1)} °C` : "1분 변화 재는 중";
    const r = s.readiness || { state: "unknown", gap_C: null };
    const pk = s.peak || null;
    // 데우는 단계 = 정점 추적기의 방향 (추적기가 없으면 tempDir — refresh 에서는 둘이 늘 같음)
    const heatingStep = pk && pk.dir ? pk.dir > 0 : s.tempDir > 0;

    if (s.connecting) return st("wait", "기기 선택 창에서 기체 압력 센서(GDX-GP)를 고르세요.");
    if (s.tConnecting) return st("wait", "기기 선택 창에서 온도 센서(GDX-TMP 등)를 고르세요 (GDX-GP 는 기체 압력 센서입니다).");
    if (!s.supported && !(s.connected && s.tConnected)) {
        return st("warn", `이 브라우저에서는 센서를 연결할 수 없습니다. 컴퓨터의 크롬 또는 엣지를 쓰세요. ${SIM}`);
    }
    // 최고 온도 초과 — 온도 센서가 재는 플라스크 속 물 온도 (수조 온도는 앱이 모름 — 준비 점검의 '수조는 60 °C 이하'가 그 안내)
    if (T !== null && T > MAX) {
        return st("warn", `시험관 속 물 온도(${T} °C)가 이 실험의 최고 ${MAX} °C를 넘습니다. 수조에 찬물을 섞어 ${MAX} °C 이하로 맞추세요.`, null,
            `시험관 속 물 온도가 이 실험의 최고 ${MAX} °C를 넘습니다. 수조에 찬물을 섞어 ${MAX} °C 이하로 맞추세요.`);
    }
    // 끊김 — 두 센서 같은 꼴 (기준이 있으면 같은 기준으로 계속할 수 있음). 기체 압력 센서 먼저
    if (!s.connected && s.lost) {
        return st("warn", s.hasBaseline
            ? `기체 압력 센서 연결이 끊겼습니다. 시험관을 열지 않았다면 다시 연결해 같은 기준으로 계속할 수 있습니다. 기체 압력 센서의 ${connectBtns}을 누르세요.`
            : `기체 압력 센서 연결이 끊겼습니다. 센서 전원을 확인하고 기체 압력 센서의 ${connectBtns}을 다시 누르세요.`, "connect");
    }
    if (!s.tConnected && s.tLost) {
        return st("warn", s.hasBaseline
            ? `온도 센서 연결이 끊겼습니다. 시험관을 그대로 두고 다시 연결하면 같은 기준으로 계속할 수 있습니다. 온도 센서의 ${connectBtns}을 누르세요.`
            : `온도 센서 연결이 끊겼습니다. 센서 전원을 확인하고 온도 센서의 ${connectBtns}을 다시 누르세요.`, "connectT");
    }
    // 연결 전 — 남은 센서를 이름으로 (연결 순서는 강제하지 않지만 안내는 기체 압력 센서부터 — 같은 기기를 두 줄에서 고르는 것은 vernier.js 가 막음)
    if (!s.connected) {
        return st("todo", s.tConnected
            ? `기체 압력 센서(GDX-GP)도 연결하세요 — 전원을 켜고 기체 압력 센서의 ${connectBtns}을 누르세요. ${SIM}`
            : `두 센서를 모두 연결하세요 — 먼저 기체 압력 센서(GDX-GP) 전원을 켜고 기체 압력 센서의 ${connectBtns}을 누르세요. ${SIM}`, "connect");
    }
    if (!s.tConnected) {
        return st("todo", `온도 센서(GDX-TMP)도 연결하세요 — 전원을 켜고 온도 센서의 ${connectBtns}을 누르세요. ${SIM}`, "connectT");
    }
    if (!s.live) {
        return s.waitingFirst
            ? st("wait", "기체 압력 센서 값을 기다리는 중입니다.")
            : st("warn", "기체 압력 센서 값이 들어오지 않습니다. 센서 전원과 연결을 확인하세요.");
    }
    if (T === null) {
        return s.tWaitingFirst
            ? st("wait", "온도 센서 값을 기다리는 중입니다.")
            : st("warn", "온도 센서 값이 들어오지 않습니다. 온도 센서 전원과 연결을 확인하세요.");
    }

    // ① 기준 전 — 마개를 막은 플라스크를 실온 물(①)에 담가 압력과 물 온도가 멈추면 기록
    if (!s.hasBaseline) {
        const drift = s.bathDrift;
        if (Number.isFinite(drift) && Math.abs(drift) > VAPOR_MBL_BATH_DRIFT_C_PER_MIN) {
            return st("wait", `물 온도가 아직 변하는 중입니다(1분에 ${vaporMblSigned(drift, 1)} °C). 멈출 때까지 기다리세요.`, null,
                "물 온도가 아직 변하는 중입니다. 멈출 때까지 기다리세요.");
        }
        switch (vaporMblBaselineSettle(s.stability, m)) {
            case "ready":
                return st("todo", `압력과 물 온도(${T} °C)가 멈췄습니다. [① 실온 기준 기록]을 누르세요.`, "baseline",
                    "압력과 물 온도가 멈췄습니다. [① 실온 기준 기록]을 누르세요.");
            case "rising":
                return st("wait", `아직 오르는 중(1분에 ${vaporMblSigned(m.delta_kPa)} kPa) — ${WAIT}. ` +
                    "물을 막 넣었다면 몇 분 걸릴 수 있습니다.", null,
                    `압력이 아직 오르는 중입니다. ${WAIT}.`);
            case "falling":
                return st("wait", `아직 내려가는 중(1분에 ${vaporMblSigned(m.delta_kPa)} kPa) — ${WAIT}.`, null,
                    `압력이 아직 내려가는 중입니다. ${WAIT}.`);
            case "unsteady":
                return st("wait", "거의 멈췄습니다. '압력 일정 ✓'가 뜰 때까지 기다리세요.");
            default:
                return st("wait", `${WAIT} (1분 사이 변화를 재는 중, 약 ${m && m.remainingSec ? m.remainingSec : VAPOR_MBL_MINUTE_LAG_SEC + VAPOR_MBL_MINUTE_AVG_SEC}초). ` +
                    "물을 막 넣었다면 몇 분 걸릴 수 있습니다.", null,
                    `${WAIT}. 1분 사이 변화를 재는 중입니다.`);
        }
    }

    // ② 기준 뒤
    const cl = s.closing || null;
    // 갑자기 떨어짐 안내가 떠 있음 — 그 안내가 먼저 (기록·점검 안내와 버튼 강조를 함께 보이면 반대 지시가 됨 — 2026-12-12 실측:
    // '① 기준부터 다시 기록하세요'와 '다 식었습니다. [측정점 기록]'이 함께 보였음). 마무리 점검을 마친 뒤의 떨어짐은 결과를 가리지 않음
    if (s.drop && !(cl && cl.done)) {
        return st("warn", "아래의 '갑자기 떨어짐' 안내를 먼저 보세요 — 연결관을 건드렸거나 시험관을 들어 올린 것뿐이면 [닫기]를 누르고 이어서 재세요. " +
            "마개나 밸브가 움직였다면 ① 기준부터 다시 기록하세요.");
    }
    // 마무리 점검 (선택) — 측정점을 기록한 뒤 플라스크를 기준 때와 비슷한 온도(T₀ ± 2 °C)의 물로 되돌렸을 때.
    // 마친 뒤에는 물이 그 창 밖으로 더 식어도 '마쳤습니다' 그대로 (2026-12-12 실측: 17.1 °C 에서 마친 뒤 14.1 °C 로 식자 '[측정점 기록]'을 권했음)
    if (cl && (cl.near || (cl.done && s.tempDir < 0))) {
        if (cl.done) {
            return s.exported
                ? st("done", "마무리 점검을 마쳤습니다 (결과는 아래 '마무리 점검' 줄). 측정점 CSV를 저장했습니다.")
                : st("done", "마무리 점검을 마쳤습니다 (결과는 아래 '마무리 점검' 줄). 다 쟀으면 [측정점 CSV 저장]을 누르세요.", "export");
        }
        // 압력과 물 온도가 둘 다 멈춰야 (D5 — 물 1분 변화 ≤ 0.2 °C, 식힘 '다 식음'과 같은 값. 전에는 압력만 봤음)
        const waterStill = Boolean(tm && tm.ready && Number.isFinite(tm.delta_C) &&
            Math.abs(tm.delta_C) <= VAPOR_MBL_WATER_RISE_C_PER_MIN);
        if (vaporMblBaselineSettle(s.stability, m) === "ready" && waterStill) {
            return st("todo", "물 온도와 압력이 멈췄습니다. [마무리 점검]을 누르세요.", "closing");
        }
        const wait = "시험관이 다 식어 물 온도와 압력이 멈출 때까지 기다린 뒤 [마무리 점검]을 누르세요";
        const detail = waterStill ? now : `지금 ${T.toFixed(1)} °C · ${tRate}`;
        return st("wait", `${wait} (${detail} · ${VAPOR_MBL_CLOSING_WAIT_MIN}분쯤).`, null, `${wait}.`);
    }
    // 측정점을 기록한 뒤 기준 온도보다 차가운 물로 식힘 — 기록 안내 대신 마무리 점검 자리를 알림 (T₀ 는 기록해 둔 고정값 — 변하는 목표가
    // 아님). 측정점은 기준 온도보다 따뜻한 물에서 ([측정점 기록]을 누르면 확인 창 — vaporMblColdReason). T₀ 위에서 식혀 재는 점은 그대로
    if ((s.sensorPoints || 0) > 0 && !s.recordedHere && s.tempDir < 0 && Number.isFinite(s.T0) &&
        T < s.T0 - VAPOR_MBL_CLOSING_NEAR_C) {
        const save = s.exported ? "" : " 다 쟀으면 [측정점 CSV 저장]을 누르세요.";
        return st("todo", `물이 기준 온도 T₀(${s.T0} °C)보다 차갑습니다. 마무리 점검(선택)은 시험관을 기준 때와 비슷한 온도` +
            `(${s.T0} ± ${VAPOR_MBL_CLOSING_NEAR_C} °C)의 물에 담근 뒤 [마무리 점검]을 누르세요.${save}`, null,
            `물이 기준 온도보다 차갑습니다. 마무리 점검(선택)은 시험관을 기준 때와 비슷한 온도의 물에 담근 뒤 [마무리 점검]을 누르세요.${save}`);
    }
    // D7 (2026-12-12): 측정점이 하나뿐이면 '… 아래에 한 점 더 남길 수 있게' — 실측은 44.7 → 57.3 °C 로 올려 세 번째 자리가 없었음.
    // 2026-12-16: 그 자리와 끝 단계(아래 Trec 조건)를 상한 60 °C 대신 권장 위 끝 50 °C(VAPOR_MBL_WARM_HINT_MAX_C)로 —
    // 2차 실측에서 60 °C 쯤 마개가 열림 (docs/17 §24.6). 상한 60 °C 안내·경고는 그대로. 끝 단계 = 기록 온도 48 °C 이상
    // (VAPOR_MBL_END_STAGE_C — 2026-12-16 2차)
    const TOP = VAPOR_MBL_WARM_HINT_MAX_C;
    const warmText = (fromT, n = 0) => {
        if (fromT === null) return `지금보다 따뜻한 물을 준비해 시험관을 입구 바로 아래까지 담그세요 (${VAPOR_MBL_WARM_HINT_C}–${TOP} °C 권장 · ${MAX} °C 이하).`;
        const lead = `앞 측정점(${fromT} °C)보다 따뜻한 물에 시험관을 입구 바로 아래까지 담그세요 (`;
        // 앞 측정점이 권장 위 끝 가까이 (45 °C 넘게 — 48 °C 이상을 기록한 직후라면 끝 단계) — '5 °C 이상 높게'는 50 °C 를 넘으므로 빼고 범위만
        if (fromT + VAPOR_MBL_NEXT_GAP_HINT_C > TOP) return lead + `${TOP} °C까지 권장 · ${MAX} °C 이하).`;
        return lead + (n === 1 && VAPOR_MBL_POINT_STEPS > 2
            ? `${VAPOR_MBL_NEXT_GAP_HINT_C} °C 이상 높게 권장 · ${TOP} °C 아래에 한 점 더 남길 수 있게).`
            : `${VAPOR_MBL_NEXT_GAP_HINT_C} °C 이상 높게 · ${TOP} °C까지 권장 · ${MAX} °C 이하).`);
    };
    // 아직 기준 물 그대로 (또는 앞 측정점 뒤 새 단계 전) — 따뜻한 물로 옮길 차례 (처음부터 다시 할 필요 없음)
    if (!s.recordedHere && !(s.tempDir > 0) && !(s.tempDir < 0)) {
        const lastT = Number.isFinite(s.lastT) ? s.lastT : null;
        const head = lastT === null ? "기준 기록 완료 — 처음부터 다시 하지 않아도 됩니다. " : "";
        return st("todo", head + warmText(lastT, s.sensorPoints || 0));
    }
    if (s.recordedHere) {
        // 문장의 온도 = 기록한 측정점의 온도 (물이 그 뒤 식어도 그대로)
        const Trec = (s.recorded && Number.isFinite(s.recorded.T)) ? s.recorded.T : T;
        const n = s.sensorPoints || 0;
        const head = `${Trec} °C 기록 완료 (센서 측정점 ${n}개). `;
        const more = n < VAPOR_MBL_POINT_STEPS ? ` ln P–1/T 그래프에는 측정점 ${VAPOR_MBL_POINT_STEPS}개 이상을 권합니다.` : "";
        const save = s.exported ? " 측정점 CSV를 저장했습니다." : " 다 쟀으면 [측정점 CSV 저장]을 누르세요.";
        if (Trec >= VAPOR_MBL_END_STAGE_C) {
            // 권장 위 끝(50 °C) 가까이까지 기록함 (2026-12-16 2차 — 같은 날 앞서 '+ 5 °C > 50', 그 전: '+ 5 °C > 60') — 측정점이 모자라면 식혀서 한 점 더
            // (정해 둔 온도 없이 길만, D7). 식혀 재는 점은 기준 온도보다 따뜻해야 함
            const cool = !more ? ""
                : n >= 2 ? " 기록한 두 온도 사이의 물로 옮겨 식혀 한 번 더 기록할 수 있습니다."
                : " 기준 온도와 기록한 온도 사이의 물로 옮겨 식혀 한 번 더 기록할 수 있습니다.";
            const opt = (cl && cl.offer)
                ? ` 선택: 시험관을 처음의 실온 물에 다시 담그고 ${VAPOR_MBL_CLOSING_WAIT_MIN}분쯤 뒤 [마무리 점검]을 누르면 기준 때와 지금의 압력을 나란히 보여 줍니다.`
                : "";
            return st("done", (head + more + cool + save).replace(/ {2,}/g, " ").trim() + opt, s.exported ? null : "export");
        }
        return st("done", head + warmText(Trec, n) + more + save);
    }

    // 데우는 단계 — 플라스크 속 물 온도와 압력이 둘 다 더 오르지 않을 때 (vaporMblWaterReadiness)
    if (heatingStep) {
        if (r.state === "ready") {
            return st("todo", "물 온도와 압력이 더 오르지 않습니다 — 다 데워졌습니다. [측정점 기록]을 누르세요.", "record");
        }
        if (pk && pk.long) {
            const min = Math.round(VAPOR_MBL_PLATEAU_AFTER_SEC / 60);
            const tail = "물을 계속 데우고 있다면 멈추세요. 지금 기록해도 됩니다.";
            return st("todo", `${min}분이 지났는데 아직 오르는 중입니다${rate ? `(${rate})` : ""}. ${tail}`, "record",
                `${min}분이 지났는데 압력이 아직 오르는 중입니다. ${tail}`);
        }
        if (r.state === "settling") {
            const base = "물 온도는 더 오르지 않습니다. 압력이 더 오르지 않을 때까지 기다리세요";
            return st("wait", `${base} (${now}).`, null, `${base}.`);
        }
        const base = "시험관 속 물 온도와 압력이 더 오르지 않을 때까지 기다리세요";
        return st("wait", `${base} (지금 ${T.toFixed(1)} °C · ${tRate}).`, null, `${base}.`);
    }

    // 식히는 단계 — 물 온도와 압력이 멈출 때
    if (r.state === "ready") {
        return st("todo", "물 온도와 압력이 멈췄습니다 — 다 식었습니다. [측정점 기록]을 누르세요.", "record");
    }
    const base = "시험관 속 물 온도와 압력이 멈출 때까지 기다리세요";
    return st("wait", `${base} (지금 ${T.toFixed(1)} °C · ${tRate}).`, null, `${base}.`);
}

// 센서 표본 버퍼 — 평균값과 '압력이 일정한가' 판정 (보일 안정화 판정과 같은 앞·뒤 절반 평균 비교 + 히스테리시스)
class VaporMblSampleBuffer {
    constructor({
        windowSec = VAPOR_MBL_STABLE_WINDOW_SEC,
        enterKPa = VAPOR_MBL_STABLE_ENTER_KPA,
        exitKPa = VAPOR_MBL_STABLE_EXIT_KPA,
        bufferSec = VAPOR_MBL_BUFFER_SEC,
    } = {}) {
        this.windowSec = windowSec;
        this.enterKPa = enterKPa;
        this.exitKPa = exitKPa;
        this.bufferSec = Math.max(bufferSec, windowSec);
        this.samples = [];   // [tMs, kPa]
        this._latched = false;
        this._notBeforeMs = -Infinity;   // restartWindow 이후 표본만 안정 판정에 사용
    }

    // 안정 판정 다시 시작 — 수조를 옮겨 온도를 바꾼 직후, 이전 온도의 '일정' 판정으로 기록되지 않도록.
    // 표본은 지우지 않음 (화면 평균값은 계속 표시) — 판정만 nowMs 이후 표본으로 새 창이 찰 때까지 보류.
    restartWindow(nowMs) {
        this._notBeforeMs = nowMs;
        this._latched = false;
    }

    push(tMs, kPa) {
        if (!Number.isFinite(tMs) || !Number.isFinite(kPa)) return;
        this.samples.push([tMs, kPa]);
        const cutoff = tMs - this.bufferSec * 1000;
        let drop = 0;
        while (drop < this.samples.length && this.samples[drop][0] < cutoff) drop++;
        if (drop > 0) this.samples.splice(0, drop);
    }

    clear() {
        this.samples.length = 0;
        this._latched = false;
        this._notBeforeMs = -Infinity;
    }

    lastTime() {
        return this.samples.length ? this.samples[this.samples.length - 1][0] : null;
    }

    // 버퍼가 덮는 시간 (s) — 첫 표본부터 nowMs 까지
    spanSec(nowMs) {
        return this.samples.length ? (nowMs - this.samples[0][0]) / 1000 : 0;
    }

    // 최근 sec 초 평균 (표본 없으면 null)
    meanOver(sec, nowMs) {
        const from = nowMs - sec * 1000;
        let s = 0, n = 0;
        for (let i = this.samples.length - 1; i >= 0; i--) {
            const [t, p] = this.samples[i];
            if (t < from) break;
            if (t <= nowMs) { s += p; n++; }
        }
        return n > 0 ? s / n : null;
    }

    // { state: "empty" | "filling" | "stable" | "changing", drift (뒤 절반 평균 − 앞 절반 평균, kPa), remainingSec }
    // 호출할 때마다 히스테리시스 상태가 갱신됨 — UI 주기(250 ms)로 호출.
    stability(nowMs) {
        if (this.samples.length === 0) {
            this._latched = false;
            return { state: "empty", drift: null, remainingSec: this.windowSec };
        }
        const W = this.windowSec * 1000;
        const start = nowMs - W;
        const half = start + W / 2;
        const firstT = Math.max(this.samples[0][0], this._notBeforeMs);
        let s1 = 0, n1 = 0, s2 = 0, n2 = 0;
        for (let i = this.samples.length - 1; i >= 0; i--) {
            const [t, p] = this.samples[i];
            if (t < start || t < this._notBeforeMs) break;
            if (t > nowMs) continue;
            if (t < half) { s1 += p; n1++; } else { s2 += p; n2++; }
        }
        // 창 전체를 덮을 만큼 쌓이지 않았거나, 한쪽 절반이 비어 있으면 (데이터 끊김) 판정 보류
        if (firstT > start || n1 < 3 || n2 < 3) {
            this._latched = false;
            const remainingSec = Math.max(1, Math.ceil((firstT - start) / 1000));
            return { state: "filling", drift: null, remainingSec };
        }
        const drift = s2 / n2 - s1 / n1;
        const mag = Math.abs(drift);
        this._latched = this._latched ? mag < this.exitKPa : mag < this.enterKPa;
        return { state: this._latched ? "stable" : "changing", drift, remainingSec: 0 };
    }
}

// 기록 스냅숏 — 버튼을 누른 순간의 기록값(최근 5 s 평균)과 '압력 일정' 판정.
// window.confirm 이 열려 있는 동안에는 페이지가 멈춰 센서 값이 버퍼에 들어오지 않는다.
// 그래서 확인 창을 띄우기 전에 이 값을 잡아 두고 확인 뒤에도 이 값을 쓴다
// (창을 닫은 뒤 다시 계산하면, 창을 5 s 넘게 읽었을 때 '최근 5 s'가 비어 기록이 실패했음).
function vaporMblSnapshot(buffer, nowMs) {
    return {
        atMs: nowMs,
        P_mean_kPa: buffer.meanOver(VAPOR_MBL_AVG_SEC, nowMs),
        stability: buffer.stability(nowMs),
    };
}

// =============================================================
// §2. 센서 패널 UI (vapor.html #vapor-mbl-*)
// =============================================================
//
// 화면 (2026-12-11 개편 — 한 화면에서 입자 모습과 실측을 함께, 늘 '다음에 할 일' 하나. 2026-12-12 화면 줄임·2차 반영):
//   단계 막대 (준비 → 센서 연결 → 실온 기준 → 측정 1·2·3 → 결과 — 정해 둔 수조 온도 없음)
//   [왼쪽] 플라스크 속 입자 (vapor-app.js 가 #vapor-mbl-canvas-ct 에 그림 — 이 파일은 따라갈 온도 display.simT_celsius 만 줌)
//          · 압력 막대(공기 몫 + 수증기 몫) · 입자 모형의 증발·응축 속도(최근 2분) · 수증기 입자 수 (2026-12-12)
//   [오른쪽] '지금 할 일' + 그 단계의 버튼 하나 + 안전 안내 + 센서 연결(기체 압력·온도 센서 같은 꼴, 둘 다 연결되면 한 줄 요약으로 접음)
//            + 물 온도(온도 센서) + 핵심 값 + 마무리 점검 + 준비 점검 + 교사용 세부값
//   아래: 센서 압력–시간 그래프 (최근 10분 — ◆ 기준 · ● 측정점) + [센서 기록 CSV 저장]
//
// 2단계 (2026-12-11):
//   데우는 단계 = 압력 정점 규칙 (VaporMblPeakTracker — refresh 가 250 ms 마다 60 s 기울기로 갱신) + 물 온도가 더 오르지 않음
//   (vaporMblWaterReadiness). 그 밖에 안전 안내(과압·62 °C·갑자기 떨어짐), 마무리 점검, 1 Hz 센서 기록 CSV.
//   '이 단계에서 기록함'은 기록할 때 잠그고 물을 옮길 때(온도 센서 — vaporMblWaterStep)·새 기준에서만 풂.
//   2026-12-12: 기록 뒤 평가·가능한 원인은 화면에서 뺌 (AI 튜터 맥락에만).
//   2026-12-12 (2차): 기체 압력 센서와 온도 센서 둘 다 필요 — 온도계 모드(온도계 값 [적용]·'지금 온도계 값' 칸)를 없앰.
//
// deps:
//   getTable(): 현재 액체의 기준 증기 압력 표
//   onRecordPoint(data): 측정점 추가 → 측정점 번호 반환 (initVaporApp 의 표·그래프·CSV)
//   getSensorPointCount(): 이미 기록된 센서 측정점 수 (기준 다시 기록 확인용)
//   onTick(display): 250 ms 마다 화면 값 전달 (vapor-app.js — 플라스크 속 입자가 display.simT_celsius 를 따라감)
//   onBusyChange(busy): (선택) 기기 선택 창을 연 동안 (압력·온도 어느 기기든) — 그동안 모드 버튼 잠금
//                       (보일 ui.js setVernierBusy 와 같은 보호: 연결 도중 다른 버튼으로 두 번째 선택 창을 열거나 모드를 바꾸지 않게)
//   getSensorPoints(): (선택) 표의 센서 측정점 배열 (읽기만) — 마지막 기록 글·'기록 완료' 안내·단계 막대·그래프 표시·평가 줄을 표에서 다시 확인
//                      (기준을 다시 기록하거나 [측정점 초기화]·행 삭제 뒤 지난 글이 남지 않게, 2026-12-11)
//   onExport(): (선택) 결과 단계의 [측정점 CSV 저장] — 측정점 영역의 같은 이름 버튼과 같은 동작
//   isExported(): (선택) 측정점을 CSV 로 저장했고 그 뒤 바뀐 것이 없음 (단계 막대 '결과' 완료·마지막 안내)
//
// 반환 API: { enter, isConnected, hasBaseline, getDisplay, getContext }

// 캔버스 픽셀 = CSS 크기 × 화면 밀도(DPR), 그리기 좌표 = CSS 픽셀 — 폭이 바뀌어도 글자가 늘어나지 않게 (압력–시간 그래프,
// vapor-app.js 의 센서 모드 증발·응축 속도 그래프). 숨겨져 크기가 0 이면 null (다음에 보일 때 다시 그림)
function vaporMblFitCanvas(canvas) {
    if (!canvas) return null;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!(w > 0 && h > 0)) return null;
    const dpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
    const bw = Math.max(1, Math.round(w * dpr));
    const bh = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(bw / w, 0, 0, bh / h, 0, 0);
    return { ctx, W: w, H: h };
}

function initVaporMbl(deps) {
    const $ = (id) => document.getElementById(id);
    const dom = {
        panel:         $("vapor-mbl-panel"),
        steps:         $("vapor-mbl-steps"),
        // 기체 압력 센서
        btnBle:        $("vapor-mbl-connect-ble"),
        btnUsb:        $("vapor-mbl-connect-usb"),
        btnDisconnect: $("vapor-mbl-disconnect"),
        status:        $("vapor-mbl-status"),
        device:        $("vapor-mbl-device"),
        pError:        $("vapor-mbl-perror"),
        // 센서 연결 묶음 (2026-12-12 2차 — 두 센서 같은 꼴, 둘 다 연결되면 한 줄 요약으로 접음)
        sensors:       $("vapor-mbl-sensors"),
        sensorsSumP:   $("vapor-mbl-sensors-sum-p"),
        sensorsSumT:   $("vapor-mbl-sensors-sum-t"),
        // 기록·기준 오류 (연결 오류는 각 센서 줄 아래)
        error:         $("vapor-mbl-error"),
        // '지금 할 일' + 단계 버튼
        next:          $("vapor-mbl-next"),
        nextText:      $("vapor-mbl-next-text"),
        nextLive:      $("vapor-mbl-next-live"),
        btnBaseline:   $("vapor-mbl-btn-baseline"),
        btnRecord:     $("vapor-mbl-btn-record"),
        btnExport:     $("vapor-mbl-btn-export"),
        // 안전 안내 (2단계)
        notePressure:  $("vapor-mbl-note-pressure"),
        noteHot:       $("vapor-mbl-note-hot"),
        noteDrop:      $("vapor-mbl-note-drop"),
        noteDropText:  $("vapor-mbl-note-drop-text"),
        noteDropClose: $("vapor-mbl-note-drop-close"),
        // 온도 센서 (끝을 플라스크 속 물에 — 2026-12-12 2차: 필수, 온도계 칸 없앰)
        tSensorVal:    $("vapor-mbl-tsensor-val"),
        tSensorDrift:  $("vapor-mbl-tsensor-drift"),
        tBtnBle:       $("vapor-mbl-tsensor-connect-ble"),
        tBtnUsb:       $("vapor-mbl-tsensor-connect-usb"),
        tBtnDisconnect: $("vapor-mbl-tsensor-disconnect"),
        tStatus:       $("vapor-mbl-tsensor-status"),
        tDevice:       $("vapor-mbl-tsensor-device"),
        tError:        $("vapor-mbl-tsensor-error"),
        // 왼쪽 — 플라스크 속
        pbarAir:       $("vapor-mbl-pbar-air"),
        pbarVap:       $("vapor-mbl-pbar-vap"),
        pbarTheory:    $("vapor-mbl-pbar-theory"),
        pbarLegend:    $("vapor-mbl-pbar-legend"),
        // 핵심 값
        ptotalWrap:    $("vapor-mbl-ptotal-wrap"),
        ptotal:        $("vapor-mbl-ptotal"),
        ptotalRise:    $("vapor-mbl-ptotal-rise"),
        stab:          $("vapor-mbl-stab"),
        minute:        $("vapor-mbl-minute"),
        pvap:          $("vapor-mbl-pvap"),
        pvapNote:      $("vapor-mbl-pvap-note"),
        gaugeNeedle:   $("vapor-mbl-gauge-needle"),   // 증기 압력 압력계 바늘 (시뮬레이션 모드 압력계와 같은 꼴 — 2026-12-16)
        baselineInfo:  $("vapor-mbl-baseline-info"),
        recordInfo:    $("vapor-mbl-record-info"),
        warn:          $("vapor-mbl-warn"),
        // 마무리 점검 (2단계, 선택)
        closing:       $("vapor-mbl-closing"),
        btnClosing:    $("vapor-mbl-btn-closing"),
        closingHint:   $("vapor-mbl-closing-hint"),
        closingResult: $("vapor-mbl-closing-result"),
        // 준비 점검 · 그래프 · 센서 기록 · 교사용
        checklist:     $("vapor-mbl-checklist"),
        checkCount:    $("vapor-mbl-checklist-count"),
        graphCanvas:   $("vapor-mbl-graph-canvas"),
        btnLog:        $("vapor-mbl-btn-log"),
        pref:          $("vapor-mbl-pref"),
        dPtotal:       $("vapor-mbl-detail-ptotal"),
        dPair:         $("vapor-mbl-detail-pair"),
        dT0:           $("vapor-mbl-detail-t0"),
        dP0:           $("vapor-mbl-detail-p0"),
        dPvapT0:       $("vapor-mbl-detail-pvapt0"),
        dShare:        $("vapor-mbl-detail-share"),
        dSharePct:     $("vapor-mbl-detail-share-pct"),
    };
    for (const [k, v] of Object.entries(dom)) {
        if (!v) {
            console.error(`[vapor mbl] DOM 누락: ${k}`);
            return null;
        }
    }
    const checks = Array.from(dom.checklist.querySelectorAll("input.vapor-mbl-check"));
    const stepItems = Array.from(dom.steps.querySelectorAll("[data-step]"));

    const buffer = new VaporMblSampleBuffer();
    // 1분 변화·60 s 기울기용 기록 (판정 버퍼와 따로 — 온도를 바꿔도 지우지 않음, 연결·끊김 때만 비움)
    const history = new VaporMblSampleBuffer({ bufferSec: VAPOR_MBL_MINUTE_HISTORY_SEC });
    const dropDetector = new VaporMblDropDetector();
    let manager = null;          // createSensorManager — Vernier 모드 첫 진입 때 생성
    let connected = false;
    let connecting = false;      // 연결 버튼을 누른 뒤 연결·실패·취소까지 — 연결·모드 버튼 잠금
    let lostConnection = false;  // 연결돼 있다가 끊김 ('지금 할 일'이 다시 연결을 안내) — [✖ 연결 해제] 로 끊은 것은 아님
    let userDisconnect = false;  // [✖ 연결 해제] 를 누름 (끊김 안내 없이 '연결하세요'로)
    let transport = null;        // "ble" | "usb"
    let deviceName = "";
    let lastSampleMs = 0;
    // 확인 창(window.confirm) — 열려 있는 동안 페이지가 멈춰 센서 값이 들어오지 않으므로, 닫은 뒤 화면이 '센서 데이터 없음'으로
    // 잠깐 바뀌지 않게 마지막 표본 시각을 막혀 있던 만큼 미룸 (검토 B-F3). 정말 끊겼으면 그만큼 늦게 알 뿐
    function askConfirm(text) {
        const t0 = performance.now();
        const ok = window.confirm(text);
        const blocked = performance.now() - t0;
        if (blocked > 0) {
            if (lastSampleMs > 0) lastSampleMs += blocked;
            if (tLastSampleMs > 0) tLastSampleMs += blocked;
        }
        return ok;
    }
    let connectedAtMs = 0;       // 연결된 시각 — 그 뒤 첫 값이 오기 전이면 '센서 값을 기다리는 중'
    let baseline = null;         // { T0_celsius, P0_kPa, PvapT0_kPa, PairT0_kPa, recordedAt, stable, drift_kPa, T_source }
    let lastStab = { state: "empty", drift: null, remainingSec: VAPOR_MBL_STABLE_WINDOW_SEC };
    let tickTimer = null;
    let lastRecordMs = -Infinity;    // 마지막 측정점 기록 (performance.now) — 더블클릭 방지
    let lastBaselineMs = -Infinity;  // 마지막 기준 기록
    let baselineCount = 0;           // 기준을 기록한 횟수 — 2 이상이면 '새 기준 — 측정점 아직 없음'
    let tempDir = 0;                 // 마지막으로 수조를 옮긴 방향 (+1 데움·−1 식힘, 기준 기록 때 0)

    // 온도 센서 (2026-12-11, 2026-12-12 2차부터 필수) — 물 온도 = 최근 5 s 평균. 압력 센서와 따로 연결·해제
    const tBuffer = new VaporMblSampleBuffer({ bufferSec: VAPOR_MBL_TEMP_BUFFER_SEC });
    let tSource = null;          // VernierBridgeSensorSource({ kind: "temperature" }) — 처음 연결할 때 생성
    let tConnected = false;
    let tConnecting = false;
    let tLost = false;           // 연결돼 있다가 끊김 — 다시 연결하기 전까지 '지금 할 일'이 안내 (같은 기준으로 계속할 수 있음)
    let tUserDisconnect = false; // [✖ 연결 해제] 로 끊음 (끊김 안내 없이 '온도 센서도 연결하세요'로)
    let tTransport = null;
    let tDeviceName = "";
    let tLastSampleMs = 0;
    let tConnectedAtMs = 0;
    let tJumpFromMs = -Infinity;   // 온도 센서 — 이 시각 뒤의 변화만 '수조를 옮김'으로 셈 (같은 옮김을 한 번만)
    let tDriftFromMs = -Infinity;  // 온도 센서 — 수조 온도 변화 빠르기를 이 시각 뒤의 값으로만 (옮길 때의 뜀을 '변하는 중'으로 세지 않게)
    let tPrevBathT;                // 온도 센서를 다시 연결함 — 끊기기 전 마지막 5 s 평균. 첫 값이 3 °C 이상 다르면 다른 물로 옮긴 것
    let tLastMean = null;          // 온도 센서가 끊길 때의 마지막 5 s 평균 (다시 연결하면 tPrevBathT 로 넘김)
    let lastSensorsReady = null;   // 센서 연결 묶음을 접고 펴는 기준 — 두 센서가 연결돼 값이 들어옴 (바뀔 때만 접거나 폄)

    // 단계 (수조를 옮길 때마다 새로 시작 — startStep)
    const peak = new VaporMblPeakTracker();   // 압력 정점 추적기 (데우는 단계의 '다 데워짐')
    let slopeFromMs = -Infinity; // 60 s 기울기 창은 이 시각(수조를 옮긴 때) 뒤의 표본으로만
    let heatFromT = null;        // 이 수조로 옮길 때의 플라스크 속 온도 (데우기 막대 시작점)
    let recordedStep = null;     // 이 수조에서 기록한 측정점 { idx, recordedAt, T, P } — 기록할 때 잠그고 수조를 옮길 때만 풂
    let readyLogged = false;     // 이 단계의 '다데워짐' 사건을 센서 기록에 남겼음
    let lastMoveLogMs = -Infinity;
    // 마지막 refresh 의 판정 (버튼 핸들러가 씀)
    let last = { readiness: { state: "unknown", gap_C: null }, noRise: null, minute: null, slope: null, view: null };
    let lastSimT = null;         // 입자 시뮬레이션이 따라갈 온도 (센서 값이 잠깐 끊겨도 마지막 값 유지)
    let checklistClosedOnce = false;
    // 안전·무결성 안내
    let overPressure = false;
    let flaskHot = false;
    let dropNote = null;         // { drop_kPa } — 다음 수조로 옮기거나 기준을 다시 기록하거나 [닫기]까지 보임
    // 기록 뒤 평가 · 마무리 점검
    let lastAssessment = null;   // { idx, recordedAt, level, diff_kPa, diff_pct, band_kPa, causes, note }
    let closing = null;          // { delta_kPa, level, T_celsius, wallMs }
    // 초점 — 숨는 버튼 대신 그 자리에 나타나는 버튼으로 (그 버튼이 아직 꺼져 있으면 켜질 때까지 잠깐 기다림)
    let pendingFocus = null;     // { el, untilMs }
    let focusAfterConnect = false;   // 연결될 때 초점이 연결 버튼에 있었음 — '연결 중…' 잠금이 풀린 뒤('지금 할 일'이 그때 정해짐) 옮김

    // 압력–시간 그래프 — 1 s 마다 최근 1 s 평균 (최근 10분) + 기준·측정점 표시
    const graphPts = [];         // [tMs(performance.now), P_kPa] (2026-12-12: '다 데워졌을 때의 압력' 점선은 없앰)
    const graphMarks = [];       // { tMs, P, kind: "base" | "point", idx, recordedAt }
    let lastGraphSec = -1;

    // 센서 기록 (1 Hz) — 압력 센서를 처음 연결한 때부터, 최대 VAPOR_MBL_LOG_MAX_ROWS 줄 (넘으면 오래된 것부터 버림)
    const logRows = [];          // vaporMblLogRow 의 입력 객체
    let logEvents = [];          // 다음 줄에 적을 사건
    let logStartMs = null;

    const bleOk = typeof VernierBridgeSensorSource === "function"
        ? VernierBridgeSensorSource.supports("ble") : Boolean(navigator.bluetooth);
    const usbOk = typeof VernierBridgeSensorSource === "function"
        ? VernierBridgeSensorSource.supports("usb") : Boolean(navigator.hid);
    dom.btnBle.hidden = !bleOk;
    dom.btnUsb.hidden = !usbOk;
    dom.tBtnBle.hidden = !bleOk;
    dom.tBtnUsb.hidden = !usbOk;

    const fmt = (v, d = 2) => (Number.isFinite(v) ? vaporMblNum(v, d) : "—");   // 음수는 '−' (vaporMblNum)
    const r1 = (v) => Math.round(v * 10) / 10;
    const isLive = () => connected && (performance.now() - lastSampleMs) < VAPOR_MBL_STALE_MS;
    const tempLive = () => tConnected && (performance.now() - tLastSampleMs) < VAPOR_MBL_STALE_MS;
    const busy = () => connecting || tConnecting;
    const interp = (table, T) => ((typeof vaporInterpolatePvap === "function" && Number.isFinite(T))
        ? vaporInterpolatePvap(table, T) : null);

    function setError(msg) {
        dom.error.textContent = msg ? `⚠ ${msg}` : "";
    }
    function setPError(msg) {
        dom.pError.textContent = msg ? `⚠ ${msg}` : "";
    }
    function setTError(msg) {
        dom.tError.textContent = msg ? `⚠ ${msg}` : "";
    }
    function setStatus(el, state, text) {
        if (el.dataset.state !== state) el.dataset.state = state;
        if (el.textContent !== text) el.textContent = text;
    }
    function setText(el, text) {
        if (el.textContent !== text) el.textContent = text;
    }
    function setHidden(el, hidden) {
        if (el.hidden !== hidden) el.hidden = hidden;
    }
    // 증기 압력 압력계 바늘 — 시뮬레이션 모드 압력계와 같은 눈금 (0–30 kPa → −90°…+90°, 범위 밖은 끝에 멈춤. 값이 없으면 0)
    let gaugeAngle = null;
    function setGauge(p) {
        const angle = Number.isFinite(p) ? Math.max(-90, Math.min(90, (p / 30) * 180 - 90)) : -90;
        const a = Math.round(angle * 10) / 10;
        if (a === gaugeAngle) return;
        gaugeAngle = a;
        dom.gaugeNeedle.style.transform = `rotate(${a}deg)`;
    }

    // ── 초점 ──
    // 지금 초점이 '비어 있는가' — body, 꺼진·숨은 요소, 또는 allowed 에 든 요소(방금 누른 버튼)
    function focusIsFree(allowed = []) {
        const a = document.activeElement;
        if (!a || a === document.body || a === document.documentElement) return true;
        if (allowed.includes(a) || a.disabled === true) return true;
        return typeof a.closest === "function" && a.closest("[hidden]") !== null;
    }
    function canFocus(el) {
        return Boolean(el) && !dom.panel.hidden && !el.disabled &&
            !(typeof el.closest === "function" && el.closest("[hidden]"));
    }
    // el 로 초점을 옮김 — 아직 꺼져 있거나 숨어 있으면 켜질 때까지 (최대 5 s, 그 사이 사용자가 다른 곳으로 가면 그만둠)
    function requestFocus(el) {
        if (!el) return;
        if (canFocus(el)) {
            el.focus();
            pendingFocus = null;
        } else {
            pendingFocus = { el, untilMs: performance.now() + 5000 };
        }
    }
    function servePendingFocus(now) {
        if (!pendingFocus) return;
        if (now > pendingFocus.untilMs || dom.panel.hidden || !focusIsFree()) {
            pendingFocus = null;
        } else if (canFocus(pendingFocus.el)) {
            pendingFocus.el.focus();
            pendingFocus = null;
        }
    }
    const firstVisible = (...els) => els.find((el) => el && !el.hidden) || null;

    // ── 센서 기록 (1 Hz) ──
    function logEvent(name) {
        if (name) logEvents.push(name);
    }
    function pushLogRow(entry) {
        logRows.push(entry);
        if (logRows.length > VAPOR_MBL_LOG_MAX_ROWS) logRows.splice(0, logRows.length - VAPOR_MBL_LOG_MAX_ROWS);
    }
    // 값 없이 사건만 한 줄 (끊긴 순간처럼 1 s 줄이 더 오지 않을 때)
    function pushEventRow(name) {
        if (logStartMs === null) return;
        const now = performance.now();
        const events = logEvents.concat(name ? [name] : []);
        logEvents = [];
        pushLogRow({
            wallMs: Date.now(), elapsed_s: (now - logStartMs) / 1000, P_kPa: null, T_bath: null, T_source: null,
            T_flask: null, slope: null, state: "값없음", events,
        });
    }

    function describeConnectError(err, transport) {
        // 공통 안내 (vernier.js vernierDescribeError — godirect·Web Bluetooth·WebHID 오류를 교사용 한국어로, 원문은 괄호 안).
        // vapor.html 은 vernier.js 를 이 파일보다 먼저 로드하므로 아래 대체 문구는 vernier.js 를 못 불러왔을 때만 쓰임
        if (typeof vernierDescribeError === "function") return vernierDescribeError(err, transport);
        const raw = String(err?.message || err || "");
        return "센서를 연결하지 못했습니다. 센서 전원을 껐다 켠 뒤 다시 연결하세요." + (raw ? ` (${raw})` : "");
    }

    // 물 온도 — 온도 센서(끝을 플라스크 속 물에)의 최근 5 s 평균 (0.1 °C). 연결 안 됨·값이 끊기면 null.
    // source 는 늘 "sensor" (2026-12-12 2차 — 온도계 모드 없앰. 기준·측정점의 T_source·CSV 센서_온도출처 열은 그대로 둠)
    function bathNow(now) {
        const m = tempLive() ? tBuffer.meanOver(VAPOR_MBL_BATH_AVG_SEC, now) : null;
        return { T: m == null ? null : r1(m), source: "sensor" };
    }

    // 화면의 센서 압력 = 마지막 표본까지의 1 s 평균 — 표본이 1–2.5 s 비어도 살아 있는 동안은 값이 '—' 로 바뀌지 않게
    // (전에는 '지금'까지의 1 s 평균이라 블루투스가 1 s 남짓 끊기면 값·플라스크 속 온도·안내 문장이 잠깐 바뀌었다 돌아옴)
    function displayPressure() {
        return isLive() ? buffer.meanOver(VAPOR_MBL_DISPLAY_AVG_SEC, lastSampleMs) : null;
    }

    // 지금 플라스크 속 온도 (① 기준 뒤에만) — 화면에 보이는 센서 압력(1 s 평균)으로 계산해 압력 막대의 합과 맞춤.
    // 기록하는 측정점은 기록값(5 s 평균)으로 다시 계산 (recordPoint).
    function flaskTemperature() {
        if (!baseline) return null;
        return vaporMblInferFlaskTemperature(baseline, displayPressure(), deps.getTable());
    }

    // 새 단계 — 다른 물로 옮김 (온도 센서 — vaporMblWaterStep · 다시 연결했을 때 3 °C 이상), 또는 같은 물을 다시 데움 (reheat).
    // '압력 일정' 판정·정점 추적을 새로 시작하고, 데우기 막대의 시작점을 잡고, '이 수조에서 기록함'을 풂.
    // reheat = 이미 오르는 중이므로 기울기 창은 그대로 두고 '오른 적 있음'(armed)으로 시작.
    function startStep(now, dir, fromT, { reheat = false } = {}) {
        buffer.restartWindow(now);
        tempDir = dir > 0 ? 1 : dir < 0 ? -1 : 0;
        const Tf = flaskTemperature();
        heatFromT = Number.isFinite(Tf) ? Tf : fromT;
        peak.reset(now, tempDir, { armed: reheat });
        if (!reheat) slopeFromMs = now;
        recordedStep = null;
        readyLogged = false;
        dropNote = null;
        // 온도 센서는 새 수조 온도에 닿을 때까지 3 °C 마다 다시 옮김으로 봄 — 센서 기록에는 30 s 에 한 번만
        if (reheat || now - lastMoveLogMs > VAPOR_MBL_MOVE_JUMP_SEC * 1000) {
            logEvent(reheat ? "다시데움" : "수조옮김");
            lastMoveLogMs = now;
        }
    }

    // 센서를 연결한 뒤 초점 — '지금 할 일'이 강조하는 버튼으로 (기체 압력·온도 센서 같게). 강조할 버튼이 없으면 그 단계의 버튼
    function focusNextTarget() {
        const el = {
            connect: firstVisible(dom.btnBle, dom.btnUsb), connectT: firstVisible(dom.tBtnBle, dom.tBtnUsb),
            baseline: dom.btnBaseline, record: dom.btnRecord, closing: dom.btnClosing, export: dom.btnExport,
        }[last.nextTarget];
        requestFocus(el || (baseline ? dom.btnRecord : dom.btnBaseline));
    }
    // 연결 이벤트는 연결 버튼의 '연결 중…' 잠금이 풀리기 전에 옴 — 그동안 '지금 할 일'은 '기기 선택 창에서 …를 고르세요'라
    // 옮길 곳이 없음 (기체 압력 센서를 먼저 연결하면 [① 실온 기준 기록]은 숨어 있어 초점이 body 로 빠졌음). 잠금이 풀린 뒤 옮김
    function focusAfterConnecting() {
        if (connecting || tConnecting) focusAfterConnect = true;
        else focusNextTarget();
    }
    function serveFocusAfterConnect() {
        if (!focusAfterConnect || busy()) return;
        focusAfterConnect = false;
        if (focusIsFree([dom.btnBle, dom.btnUsb, dom.tBtnBle, dom.tBtnUsb])) focusNextTarget();
    }

    function ensureManager() {
        if (manager) return manager;
        if (typeof createSensorManager !== "function") {
            setPError("센서 모듈(serial.js)을 불러오지 못했습니다. 새로고침하세요.");
            return null;
        }
        manager = createSensorManager(101.3);
        manager.onChannelData(0, (data) => {
            const now = performance.now();
            lastSampleMs = now;
            buffer.push(now, data.value);
            history.push(now, data.value);
            // 갑자기 떨어짐 (관리자가 넘긴 값 — 실물은 3개 중앙값) — 센서 기록에는 늘, 화면 안내는 ① 기준 뒤에만 (기준 전에는 마개를 만지는 것이 정상)
            const drop = dropDetector.push(now, data.value);
            if (drop) {
                logEvent(`갑자기떨어짐(-${drop.drop_kPa.toFixed(2)}kPa)`);
                if (baseline) dropNote = { drop_kPa: drop.drop_kPa };
            }
        });
        manager.on("connect", (info) => {
            connected = true;
            lostConnection = false;
            userDisconnect = false;
            connectedAtMs = performance.now();
            transport = info?.transport || "ble";
            deviceName = info?.sensor || "Vernier GDX";
            buffer.clear();
            history.clear();
            dropDetector.clear();
            if (logStartMs === null) logStartMs = connectedAtMs;
            logEvent(`연결(${transport === "usb" ? "USB" : "블루투스"})`);
            setPError("");
            // 연결 버튼은 연결되면 숨음 — 초점이 거기 있었으면 '지금 할 일'이 강조하는 버튼으로
            const moveFocus = focusIsFree([dom.btnBle, dom.btnUsb]);
            refresh();
            if (moveFocus) focusAfterConnecting();
        });
        manager.on("disconnect", () => {
            const wasConnected = connected;
            const byUser = userDisconnect;
            userDisconnect = false;
            connected = false;
            transport = null;
            buffer.clear();
            history.clear();
            dropDetector.clear();
            // 끊김 안내는 '지금 할 일' 줄에 (vaporMblNextStep — 기준이 있으면 '같은 기준으로 계속할 수 있습니다').
            // [✖ 연결 해제] 를 직접 누른 것은 '끊김'이 아님
            if (wasConnected) {
                lostConnection = !byUser;
                pushEventRow(byUser ? "연결해제" : "끊김");
            }
            const moveFocus = byUser || document.activeElement === dom.btnDisconnect;
            refresh();
            if (moveFocus && focusIsFree([dom.btnDisconnect])) requestFocus(firstVisible(dom.btnBle, dom.btnUsb));
        });
        // Vernier 소스는 연결 버튼(user gesture)에서 connect — setMode 는 소스만 만든다 (기존 소스 없음 → 동기 생성)
        manager.setMode("vernier");
        return manager;
    }

    function ensureTempSource() {
        if (tSource) return tSource;
        if (typeof VernierBridgeSensorSource !== "function") {
            setTError("센서 모듈(vernier.js)을 불러오지 못했습니다. 새로고침하세요.");
            return null;
        }
        tSource = new VernierBridgeSensorSource({ kind: "temperature" });
        tSource.onData((frame) => {
            const v = Number(frame && frame.value);
            if (!Number.isFinite(v)) return;
            const now = performance.now();
            tLastSampleMs = now;
            tBuffer.push(now, v);
        });
        tSource.on("connect", (info) => {
            tPrevBathT = tLastMean;   // 끊기기 전 마지막 5 s 평균 (처음 연결이면 null) — 첫 값과 견줌 (refresh)
            tLastMean = null;
            tConnected = true;
            tLost = false;
            tConnectedAtMs = performance.now();
            tTransport = info?.transport || "ble";
            tDeviceName = info?.sensor || "Vernier GDX";
            tBuffer.clear();
            tJumpFromMs = tConnectedAtMs;
            tDriftFromMs = tConnectedAtMs;
            const moveFocus = focusIsFree([dom.tBtnBle, dom.tBtnUsb]);
            logEvent("온도센서연결");
            setTError("");
            refresh();
            if (moveFocus) focusAfterConnecting();
        });
        tSource.on("disconnect", () => {
            const was = tConnected;
            const byUser = tUserDisconnect;
            const lastMean = tBuffer.meanOver(VAPOR_MBL_BATH_AVG_SEC, tLastSampleMs);
            tConnected = false;
            tTransport = null;
            tPrevBathT = undefined;
            tBuffer.clear();
            if (was) {
                // 마지막 5 s 평균을 보관 — 다시 연결했을 때 첫 값과 견줘 다른 물로 옮겼는지 봄 (온도계 값으로 넘기지 않음 — 2026-12-12 2차.
                // 끊긴 동안 물 온도는 '—', 기준·기록 버튼은 꺼짐, '지금 할 일'이 다시 연결을 안내)
                tLastMean = Number.isFinite(lastMean) ? r1(lastMean) : null;
                tLost = !byUser;
                logEvent(byUser ? "온도센서해제" : "온도센서끊김");
            }
            tUserDisconnect = false;
            const moveFocus = byUser || document.activeElement === dom.tBtnDisconnect;
            refresh();
            if (moveFocus && focusIsFree([dom.tBtnDisconnect])) requestFocus(firstVisible(dom.tBtnBle, dom.tBtnUsb));
        });
        return tSource;
    }

    // 기기 선택 창이 열린 동안 (압력·온도 어느 쪽이든) 연결 버튼 4개·모드 버튼 잠금. 연결·실패·취소로 끝나면 풂
    function updateBusy() {
        const b = busy();
        for (const btn of [dom.btnBle, dom.btnUsb, dom.tBtnBle, dom.tBtnUsb]) btn.disabled = b;
        if (typeof deps.onBusyChange === "function") deps.onBusyChange(b);
    }
    function setConnecting(on) {
        connecting = on;
        updateBusy();
        refresh();
        serveFocusAfterConnect();
    }
    function setTConnecting(on) {
        tConnecting = on;
        updateBusy();
        refresh();
        serveFocusAfterConnect();
    }

    function connect(kind) {
        const m = ensureManager();
        if (!m || !m.source) return;
        if (connected || busy()) return;
        setPError("");
        setConnecting(true);
        // 선택 창은 user gesture 안에서만 열림 → await 없이 클릭 핸들러에서 바로 호출
        let p;
        try { p = Promise.resolve(m.source.connect({ transport: kind })); } catch (e) { p = Promise.reject(e); }
        p.catch((err) => {
            let msg = describeConnectError(err, kind);
            // 다른 줄에 이미 연결한 기기를 고른 경우(vernierInUse)는 안내가 이미 다 말함
            if (err && err.vernierWrongKind === "temperature" && !err.vernierInUse) {
                msg += " 온도 센서는 '온도 센서' 줄의 연결 버튼으로 연결하세요.";
            }
            setPError(msg);
        }).finally(() => setConnecting(false));
    }
    function connectTemp(kind) {
        const src = ensureTempSource();
        if (!src || tConnected || busy()) return;
        setTError("");
        setTConnecting(true);
        let p;
        try { p = Promise.resolve(src.connect({ transport: kind })); } catch (e) { p = Promise.reject(e); }
        p.catch((err) => {
            let msg = describeConnectError(err, kind);
            if (err && err.vernierWrongKind === "pressure" && !err.vernierInUse) {
                msg += " 기체 압력 센서는 '기체 압력 센서' 줄의 연결 버튼으로 연결하세요.";
            }
            setTError(msg);
        }).finally(() => setTConnecting(false));
    }

    dom.btnBle.addEventListener("click", () => connect("ble"));
    dom.btnUsb.addEventListener("click", () => connect("usb"));
    dom.btnDisconnect.addEventListener("click", () => {
        if (!manager?.source || !connected) return;
        userDisconnect = true;
        manager.source.disconnect();
    });
    dom.tBtnBle.addEventListener("click", () => connectTemp("ble"));
    dom.tBtnUsb.addEventListener("click", () => connectTemp("usb"));
    dom.tBtnDisconnect.addEventListener("click", () => {
        if (!tSource) return;
        tUserDisconnect = true;
        tSource.disconnect();
    });

    // 기록 전 공통 확인: 두 센서의 값·최소 수집 시간 (버튼은 두 값이 들어올 때만 켜지지만, 누르는 사이 끊긴 경우)
    function preRecordCheck() {
        if (!isLive()) {
            setError("기체 압력 센서 값이 들어오지 않습니다. 센서 연결을 확인하세요.");
            return false;
        }
        setError("");   // 이전 시도의 안내는 지움 (이번 시도의 결과가 새로 표시)
        if (bathNow(performance.now()).T === null) {
            setError("온도 센서 값이 들어오지 않습니다. 온도 센서 연결을 확인하세요.");
            return false;
        }
        if (buffer.spanSec(performance.now()) < VAPOR_MBL_MIN_RECORD_SEC) {
            setError(`압력 값을 ${VAPOR_MBL_MIN_RECORD_SEC}초 이상 모은 뒤 기록할 수 있습니다.`);
            return false;
        }
        return true;
    }

    // 누른 순간의 기록값·판정 — 확인 창(window.confirm)보다 먼저 잡는다 (vaporMblSnapshot 설명 참조).
    // 연결 방식도 함께 잡음 (확인하는 사이 끊기면 transport 가 비어 CSV 가 '블루투스'로 적혔음)
    function takeSnapshot() {
        const snap = vaporMblSnapshot(buffer, performance.now());
        snap.wallMs = Date.now();   // 기록시각 = 버튼을 누른 시각 (확인 창을 닫은 시각이 아님)
        snap.transport = transport;
        lastStab = snap.stability;
        return snap;
    }
    const NO_SAMPLE_MSG = "센서 값을 받지 못했습니다. 잠시 뒤 다시 눌러 주세요.";

    dom.btnBaseline.addEventListener("click", () => {
        if (performance.now() - lastBaselineMs < VAPOR_MBL_RECORD_COOLDOWN_MS) return;   // 더블클릭
        if (!preRecordCheck()) return;
        const snap = takeSnapshot();
        if (!Number.isFinite(snap.P_mean_kPa)) {
            setError(NO_SAMPLE_MSG);
            return;
        }
        const bath = bathNow(snap.atMs);   // T₀ = 온도 센서 5 s 평균 (플라스크 속 물)
        // 확인할 이유를 창 하나에 (전에는 다시 기록할 때 창이 두 번 떴음 — 검토 B-F6) — 이미 측정점이 있음 · 압력이 일정하지 않음 ·
        // 10초 판정은 일정이지만 1분에 0.05 kPa 넘게 천천히 오르거나 내려감(화면에 '압력 일정 ✓'가 없음 — 검토 A-F10) ·
        // 기준 압력이 대기압과 많이 다름 · 기준 온도가 실온이 아님 (기록은 막지 않음)
        const again = Boolean(baseline) && (deps.getSensorPointCount?.() ?? 0) > 0;
        const minute0 = vaporMblMinuteChange(history, snap.atMs);
        const settle0 = vaporMblBaselineSettle(snap.stability.state, minute0);
        const drifting = snap.stability.state === "stable" && (settle0 === "rising" || settle0 === "falling");
        const reasons = [
            again ? "기준을 다시 기록하면 이후 측정점부터 새 기준으로 보정합니다. 이미 기록한 측정점은 기록할 때의 기준값을 그대로 유지합니다." : null,
            vaporMblUnstableReason(snap.stability),
            drifting ? `압력이 아직 천천히 ${settle0 === "rising" ? "오르는" : "내려가는"} 중입니다(1분에 ${vaporMblSigned(minute0.delta_kPa)} kPa). ` +
                "멈춘 뒤 기록해야 측정점이 정확합니다." : null,
            ...vaporMblBaselineReasons({ T0_celsius: bath.T, P0_kPa: snap.P_mean_kPa }),
        ].filter(Boolean);
        const onlyAgain = again && reasons.length === 1;
        const confirmText = vaporMblRecordConfirmText(reasons, onlyAgain ? "계속할까요?" : "그래도 기준을 기록할까요?");
        if (confirmText && !askConfirm(confirmText)) return;
        const res = vaporMblMakeBaseline({ T0_celsius: bath.T, P0_kPa: snap.P_mean_kPa, table: deps.getTable() });
        if (!res.ok) {
            setError(res.error);
            return;
        }
        const st = snap.stability;
        baseline = {
            ...res.baseline,
            recordedAt: snap.wallMs,
            // 기준을 압력이 일정할 때 기록했는지 → 측정점 sensor.baselineStable · CSV 기준_압력일정. 10초 판정이 일정이어도 1분에
            // 0.05 kPa 넘게 천천히 변하는 중(화면에 '압력 일정 ✓' 대신 '천천히 오르는/내려가는 중')이면 일정하지 않음으로 둠
            stable: st.state === "stable" && !drifting,
            drift_kPa: st.drift,
            T_source: bath.source,
        };
        const now = performance.now();
        lastBaselineMs = now;
        baselineCount++;
        // 새 기준 — 단계·'기록함'·평가·마무리 점검·안내를 처음으로
        tempDir = 0;
        heatFromT = bath.T;
        peak.reset(now, 0);
        slopeFromMs = now;
        tJumpFromMs = now;
        recordedStep = null;
        readyLogged = false;
        lastAssessment = null;
        closing = null;
        dropNote = null;
        overPressure = false;
        flaskHot = false;
        graphMarks.push({ tMs: snap.atMs, P: snap.P_mean_kPa, kind: "base", idx: null, recordedAt: snap.wallMs });
        logEvent("기준기록");
        // 준비 점검은 기준을 처음 기록하면 접음 (다시 펼칠 수 있음)
        if (!checklistClosedOnce) {
            checklistClosedOnce = true;
            dom.checklist.open = false;
        }
        setError("");
        console.log(`[vapor mbl] 기준 기록 — T0=${baseline.T0_celsius}°C (온도 센서) ` +
            `P0=${baseline.P0_kPa.toFixed(2)} kPa P_ref(T0)=${baseline.PvapT0_kPa.toFixed(2)} → P_air(T0)=${baseline.PairT0_kPa.toFixed(2)} kPa` +
            (baseline.stable ? "" : " (압력이 일정하기 전)"));
        refresh();
    });

    // [측정점 기록] — 누른 순간의 5 s 평균 압력 + 5 s 평균 물 온도(온도 센서)로 바로 기록 (확인할 이유가 있으면 확인 창 하나).
    //   2026-12-12 2차: 온도계의 '지금 온도계 값' 칸은 없앰
    dom.btnRecord.addEventListener("click", () => {
        if (performance.now() - lastRecordMs < VAPOR_MBL_RECORD_COOLDOWN_MS) return;   // 더블클릭으로 같은 측정점 두 번 방지
        if (!baseline) {
            setError("먼저 ① 기준을 기록하세요.");
            return;
        }
        if (!preRecordCheck()) return;
        const snap = takeSnapshot();
        if (!Number.isFinite(snap.P_mean_kPa)) {
            setError(NO_SAMPLE_MSG);
            return;
        }
        recordPoint(snap, bathNow(snap.atMs).T);
    });

    // 측정점 기록 — snap = [측정점 기록]을 누른 순간의 5 s 평균·판정, T = 그 순간의 물 온도 (온도 센서 5 s 평균).
    // 반환: true = 기록함 (false = 확인 창에서 취소)
    function recordPoint(snap, T) {
        const tempSource = "sensor";   // 측정점 sensor.T_source·CSV 센서_온도출처 (2026-12-12 2차 — 늘 온도 센서, 열은 그대로)
        const P_total = snap.P_mean_kPa;
        const st = snap.stability;
        const table = deps.getTable();
        const P_air = vaporMblAirPressure(baseline, T);
        const P_vap = P_total - P_air;
        const Pref = interp(table, T);
        // 센서 압력으로 계산한 플라스크 속 온도 — 화면·확인 창에는 쓰지 않음 (CSV 센서_시험관추정온도_C·AI 튜터 맥락의 평가에만)
        const T_flask = vaporMblInferFlaskTemperature(baseline, P_total, table);
        const stable = st.state === "stable";
        const minute = vaporMblMinuteChange(history, snap.atMs);
        const pk = peak.state(snap.atMs);
        const heatingStep = pk.dir > 0;
        const readiness = vaporMblWaterReadiness({ T_water: T, tempMinute: last.tempMinute, minute, peak: pk });
        // 데우는 단계 — 다 데워지기 전에 기록하려 함 (확인 창은 절차만 말함 — 값이 어떻게 나올지는 말하지 않음, 2026-12-12)
        const early = heatingStep ? vaporMblWaterEarlyReason({ readiness, tempMinute: last.tempMinute, minute }) : null;
        const peakDone = heatingStep && !early && (readiness.state === "ready" || Boolean(readiness.long));
        // 확인할 이유를 모아 확인 창 하나로. 기록하는 값은 기록 순간 그대로.
        const reasons = [];
        if (Math.abs(T - baseline.T0_celsius) < VAPOR_MBL_SAME_T_TOL) {
            // 보정식상 이 온도의 값 ≈ 기준 표 값 + (지금 센서 압력 − P₀) — 기준 표와 같게 나오는 것은 센서 압력이 기준 때와 같을 때뿐
            // (물리 점검 D6: '같게 나옵니다'는 틀린 이유였음). 공기가 그대로인지 보려면 [마무리 점검]이 그 일을 함
            // 끝 문장은 '마무리 점검 (선택)' 칸이 보일 때만 (칸 = dom.closing — 버튼 자체는 숨기지 않음. 전에는 버튼을 봐서 늘 붙었음, 2026-12-12c)
            const closingOn = !dom.closing.hidden;
            reasons.push(`지금 온도(${T} °C)가 기준 온도 T₀(${baseline.T0_celsius} °C)와 거의 같습니다. ` +
                "이 온도의 증기 압력은 보정식상 기준 표 값에 기준 때와 달라진 센서 압력만큼 더해진 값이라, 증기 압력을 잰 값으로 보기 어렵습니다." +
                (closingOn ? " 공기 양이 그대로였는지 보려는 것이라면 [마무리 점검]을 누르세요." : ""));
        }
        // '압력이 아직 일정하지 않음' — 데우는 단계에서 다 데워졌으면(안내대로 기록하는 것) 묻지 않고, 그 전이면 아래 이유가 대신함
        if (!peakDone && !early) reasons.push(vaporMblUnstableReason(st));
        if (early) reasons.push(early);
        // 기준 온도보다 차가운 물 (2026-12-12 §6.3 (b) — 측정점은 기준 온도보다 따뜻한 물에서)
        const cold = vaporMblColdReason(T, baseline.T0_celsius);
        if (cold) reasons.push(cold);
        // 갑자기 떨어짐 안내가 떠 있음 (2026-12-12 §6.3 (a) — 전에는 확인 없이 기록됐음)
        if (dropNote) reasons.push(vaporMblDropRecordReason(dropNote.drop_kPa));
        const confirmText = vaporMblRecordConfirmText(reasons);
        if (confirmText && !askConfirm(confirmText)) return false;
        closing = null;   // 새 측정점 뒤에는 앞서 한 마무리 점검 결과가 낡음 (다시 점검)
        // 기록 뒤 평가 — 이론값과의 차이가 이 방법에서 흔한 범위 안인가 (화면·getContext·측정점의 튜터 맥락만, CSV 는 그대로).
        // 화면에는 마지막 측정점의 평가만 남으므로, 그때 화면에 나온 한 줄을 측정점에도 실어 둠 (AI 튜터가 앞 측정점도 알 수 있게)
        const Tf1 = Number.isFinite(T_flask) ? r1(T_flask) : null;
        const assess = vaporMblAssessPoint({
            P_vap, Pref, band: vaporMblPointBand(baseline, T, table, tempSource), T, T0: baseline.T0_celsius,
            gap_C: Tf1 === null ? null : r1(T - Tf1), source: tempSource, dir: pk.dir, earlyRecord: Boolean(early),
        });
        const idx = deps.onRecordPoint?.({
            source: "sensor",
            T,
            P: P_vap,
            Ptheor: Pref,
            recordedAt: snap.wallMs,
            sensor: {
                P_total_kPa: P_total,
                P_air_kPa: P_air,
                stable,
                drift_kPa: st.drift,
                T0_celsius: baseline.T0_celsius,
                P0_kPa: baseline.P0_kPa,
                PvapT0_kPa: baseline.PvapT0_kPa,
                baselineStable: Boolean(baseline.stable),   // 이 점을 보정한 기준을 압력이 일정할 때 기록했는지 (CSV 기준_압력일정)
                transport: snap.transport || transport,                      // 기록 순간의 연결 방식 (CSV 센서_연결방식)
                T_flask_celsius: Number.isFinite(T_flask) ? T_flask : null,   // 센서 압력으로 계산한 플라스크 속 온도 (CSV 센서_시험관추정온도_C)
                T_source: tempSource,                                        // 수조 온도 출처 (CSV 센서_온도출처)
                early: Boolean(early),                                       // 센서 압력이 아직 오르는 중에 기록함 (확인 창에서 그래도 기록) — AI 튜터 맥락용, CSV 열 없음
                assessLevel: assess ? assess.level : null,                   // 기록 직후 화면의 평가 ("ok" | "outside" | "anomaly") — AI 튜터 맥락용, CSV 열 없음
                assessText: assess ? vaporMblAssessText(assess) : null,      // 그 한 줄 ('이론값과의 차이 … — 이 방법에서 흔한 범위 … 안/밖입니다.')
            },
        });
        const now = performance.now();
        lastRecordMs = now;
        // '이 수조에서 기록함' — 여기서 잠그고 수조를 옮길 때만 풂 (수조가 그 뒤 천천히 식어도 그대로)
        recordedStep = { idx: idx ?? null, recordedAt: snap.wallMs, T, P: P_vap };
        peak.markRecorded(now);
        graphMarks.push({ tMs: snap.atMs, P: P_total, kind: "point", idx: idx ?? null, recordedAt: snap.wallMs });
        lastAssessment = assess ? { idx: idx ?? null, recordedAt: snap.wallMs, ...assess } : null;
        logEvent(`측정점기록(#${idx ?? "?"})`);
        setError("");
        // 마지막 기록 글 '측정점 #n 기록: …' 은 refresh 가 표(getSensorPoints)에서 다시 계산 — 표가 없으면 여기서 한 번 씀
        if (typeof deps.getSensorPoints !== "function") {
            dom.recordInfo.textContent = `측정점 #${idx ?? "?"} 기록: ${T} °C · ${vaporMblNum(P_vap)} kPa`;
        }
        console.log(`[vapor mbl] 측정점 — T=${T}°C (온도 센서) P_total=${P_total.toFixed(2)} ` +
            `P_air=${P_air.toFixed(2)} → P_vap=${P_vap.toFixed(2)} kPa (기준 표 ${Pref != null ? Pref.toFixed(2) : "—"}, ` +
            `시험관 속 ${Number.isFinite(T_flask) ? T_flask.toFixed(1) : "—"} °C)`);
        refresh();
        return true;
    }

    dom.btnExport.addEventListener("click", () => {
        if (typeof deps.onExport === "function") deps.onExport();
        refresh();
    });
    for (const c of checks) c.addEventListener("change", () => refresh());

    // ── 안전 안내: 갑자기 떨어짐 [닫기] ──
    dom.noteDropClose.addEventListener("click", () => {
        const hadFocus = document.activeElement === dom.noteDropClose;
        dropNote = null;
        refresh();
        if (hadFocus) requestFocus(firstVisible(dom.btnRecord, dom.btnBaseline));
    });

    // ── 마무리 점검 (선택) — 마지막 측정점 뒤 플라스크를 처음의 실온 물에 다시 담갔을 때 ──
    dom.btnClosing.addEventListener("click", () => {
        if (!baseline) return;
        if (!isLive()) {
            setError("기체 압력 센서 값이 들어오지 않습니다. 센서 연결을 확인하세요.");
            return;
        }
        setError("");
        const snap = takeSnapshot();
        const bath = bathNow(snap.atMs);
        if (!Number.isFinite(snap.P_mean_kPa) || bath.T === null) {
            setError(NO_SAMPLE_MSG);
            return;
        }
        if (Math.abs(bath.T - baseline.T0_celsius) > VAPOR_MBL_CLOSING_NEAR_C) {
            setError(vaporMblClosingHint({ T0_celsius: baseline.T0_celsius, source: bath.source }));
            return;
        }
        const minute = vaporMblMinuteChange(history, snap.atMs);
        const tMinute = tempLive() ? vaporMblTempMinute(tBuffer, snap.atMs) : null;   // 물 온도도 멈췄는지 (2026-12-12 D5)
        const wait = vaporMblClosingWaitReason(vaporMblBaselineSettle(snap.stability.state, minute), minute, tMinute);
        const waitText = vaporMblRecordConfirmText([wait], "그래도 지금 점검할까요?");
        if (waitText && !askConfirm(waitText)) return;
        const table = deps.getTable();
        const res = vaporMblClosingCheck({
            baseline, T_celsius: bath.T, P_total_kPa: snap.P_mean_kPa, Pref_kPa: interp(table, bath.T),
            band_kPa: vaporMblPointBand(baseline, bath.T, table, bath.source), source: bath.source,
        });
        if (!res) {
            setError("이 온도의 기준 증기 압력 값이 없어 점검할 수 없습니다.");
            return;
        }
        closing = { ...res, T_celsius: bath.T, wallMs: snap.wallMs };
        const word = res.level === "ok" ? "같음" : res.level === "low" ? "낮음" : "높음";
        logEvent(`마무리점검(차이=${res.delta_kPa.toFixed(2)}kPa·${word})`);
        refresh();
    });

    // ── 센서 기록 CSV 저장 (1 Hz 원자료 — 측정점 CSV 와 같은 방식: logger.js downloadCSV, BOM 포함) ──
    dom.btnLog.addEventListener("click", () => {
        if (logRows.length === 0 || typeof downloadCSV !== "function" || typeof formatTimestampForFilename !== "function") return;
        // 파일 이름·머리글 상수·행 함수는 계약(tools/e2e-smoke/contracts.json csv)과 맞춰 봄 — 바꾸면 계약·docs/05 도 같은 커밋에서
        downloadCSV(`vapor_sensor_log_${formatTimestampForFilename(new Date())}.csv`, VAPOR_MBL_LOG_HEADERS, logRows.map(vaporMblLogRow));
    });

    // ── 화면 값 ──
    function getDisplay() {
        const now = performance.now();
        const live = isLive();
        const Pnow = displayPressure();
        const bath = bathNow(now);
        const T = bath.T;
        const table = deps.getTable();
        const P_air = (baseline && T !== null) ? vaporMblAirPressure(baseline, T) : null;
        const P_vap = (Pnow != null && P_air != null) ? Pnow - P_air : null;
        const Pref = T !== null ? interp(table, T) : null;
        const T_flask = flaskTemperature();
        return {
            connected, live, transport, deviceName,
            T_celsius: T,                       // 물 온도 (온도 센서 5 s 평균 — 연결 안 됨·끊김이면 null)
            T_source: bath.source,              // 늘 "sensor" (2026-12-12 2차 — 온도계 모드 없앰)
            tempConnected: tConnected,
            tempLive: tempLive(),
            hasBaseline: Boolean(baseline),
            baseline,
            P_total_kPa: Pnow,
            P_air_kPa: P_air,
            P_vap_kPa: P_vap,
            Pref_kPa: Pref,
            T_flask_celsius: Number.isFinite(T_flask) ? T_flask : null,
            simT_celsius: lastSimT,             // 입자 시뮬레이션이 따라갈 온도 (refresh 가 정함)
            stability: lastStab,
        };
    }

    // 압력 막대 — 센서 압력 = 공기 몫 + 수증기 몫 (vaporMblPressureSplit). view = vaporMblPvapView:
    //   "measure"  측정과 같은 분해 (공기 몫 = P_air(수조 온도)) — 수증기 몫이 '증기 압력 (측정)'과 같은 숫자
    //   "estimate" 플라스크 속 온도로 나눈 추정 (데워지는·식는 중 — 입자 그림과 같은 온도)
    //   "total"    나누지 않음 (기준 전·플라스크 속 온도를 모름)
    // 세로선 = 수조 온도에서 다 데워졌을 때의 센서 압력.
    // 압력 막대 — 계산·글은 vaporMblPressureBar (순수), 여기서는 그리기만. 반환 = 막대 아래 글 (AI 튜터 맥락에 그대로)
    function renderPressureBar(d, T, view) {
        const P = d.P_total_kPa;
        const setW = (el, frac) => { el.style.width = `${(Math.max(0, Math.min(1, frac)) * 100).toFixed(2)}%`; };
        const bar = vaporMblPressureBar({
            connected, baseline, P_total_kPa: P, T_bath: T, T_flask: d.T_flask_celsius, view, tempDir,
            Pref_bath_kPa: Number.isFinite(T) ? interp(deps.getTable(), T) : null,
        });
        setText(dom.pbarLegend, bar.legend);
        if (!Number.isFinite(P)) {
            setW(dom.pbarAir, 0);
            setW(dom.pbarVap, 0);
            dom.pbarTheory.hidden = true;
            return bar.legend;
        }
        if (!bar.split) {
            const scale = P * 1.04;
            dom.pbarAir.dataset.kind = "total";
            setW(dom.pbarAir, P / scale);
            setW(dom.pbarVap, 0);
            dom.pbarTheory.hidden = true;
            return bar.legend;
        }
        const scale = Math.max(P, bar.target_kPa ?? 0) * 1.04;
        dom.pbarAir.dataset.kind = "air";
        setW(dom.pbarAir, bar.split.air_kPa / scale);
        setW(dom.pbarVap, bar.split.vap_kPa / scale);
        // 세로선 = 이 수조에서 다 데워졌을(식었을) 때의 센서 압력 — 수조를 옮긴 뒤에만
        dom.pbarTheory.hidden = !bar.showTarget;
        if (bar.showTarget) dom.pbarTheory.style.left = `${((bar.target_kPa / scale) * 100).toFixed(2)}%`;
        return bar.legend;
    }

    // 압력–시간 그래프 (최근 10분) — 실선 = 센서 압력(1 s 평균), ◆ 기준 · ● 측정점 (2026-12-12: '다 데워졌을 때의 압력' 점선은 없앰)
    function drawGraph(now) {
        const fit = vaporMblFitCanvas(dom.graphCanvas);
        if (!fit) return;
        const { ctx, W, H } = fit;
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, W, H);
        const padL = 46, padR = 14, padT = 22, padB = 24;
        const iw = Math.max(10, W - padL - padR);
        const ih = Math.max(10, H - padT - padB);
        const spanMs = VAPOR_MBL_GRAPH_SEC * 1000;
        const t0 = now - spanMs;
        const pts = graphPts.filter((p) => p[0] >= t0);
        // ● 측정점 표시는 표에 남아 있는 측정점만 — 기록 시각으로 짝지음 (번호는 [측정점 초기화] 뒤 다시 1 부터라
        // 번호로 짝지으면 지운 측정점의 표시가 새 #1 과 함께 다시 나타났음)
        const alive = typeof deps.getSensorPoints === "function"
            ? new Set((deps.getSensorPoints() || []).map((p) => p.recordedAt)) : null;
        const marks = graphMarks.filter((m) => m.tMs >= t0 && Number.isFinite(m.P) &&
            (m.kind === "base" || !alive || alive.has(m.recordedAt)));
        const mapX = (t) => padL + ((t - t0) / spanMs) * iw;
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, padT);
        ctx.lineTo(padL, padT + ih);
        ctx.lineTo(padL + iw, padT + ih);
        ctx.stroke();
        ctx.font = "11px sans-serif";
        ctx.fillStyle = "#475569";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        for (let m = VAPOR_MBL_GRAPH_SEC / 60; m >= 0; m -= 2) {
            const x = mapX(now - m * 60000);
            ctx.beginPath();
            ctx.moveTo(x, padT + ih);
            ctx.lineTo(x, padT + ih + 3);
            ctx.stroke();
            ctx.fillText(m === 0 ? "지금" : `−${m}분`, x, padT + ih + 5);
        }
        let lo = Infinity, hi = -Infinity;
        for (const p of pts) {
            const v = p[1];
            if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
        }
        for (const m of marks) { lo = Math.min(lo, m.P); hi = Math.max(hi, m.P); }
        if (!(hi >= lo)) {
            ctx.fillStyle = "#64748b";
            ctx.font = "12px sans-serif";
            ctx.textBaseline = "middle";
            ctx.fillText("기체 압력 센서를 연결하면 센서 압력이 여기에 그려집니다.", padL + iw / 2, padT + ih / 2);
            return;
        }
        if (hi - lo < 1) {
            const c = (hi + lo) / 2;
            lo = c - 0.5;
            hi = c + 0.5;
        }
        const step = [0.2, 0.5, 1, 2, 5, 10, 20, 50].find((s) => (hi - lo) / s <= 5) || 50;
        lo = Math.floor(lo / step) * step;
        hi = Math.ceil(hi / step) * step;
        if (hi <= lo) hi = lo + step;
        const mapY = (v) => padT + ih - ((v - lo) / (hi - lo)) * ih;
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        for (let v = lo; v <= hi + step / 1000; v += step) {
            const y = mapY(v);
            ctx.strokeStyle = "#f1f5f9";
            ctx.beginPath();
            ctx.moveTo(padL + 1, y);
            ctx.lineTo(padL + iw, y);
            ctx.stroke();
            ctx.fillStyle = "#475569";
            ctx.fillText(step < 1 ? v.toFixed(1) : String(Math.round(v)), padL - 5, y);
        }
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText("kPa", 6, 3);
        const series = (k, color, dash, width) => {
            ctx.save();
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.setLineDash(dash);
            ctx.beginPath();
            let pen = false;
            let prevT = null;
            for (const p of pts) {
                const v = p[k];
                if (prevT !== null && p[0] - prevT > 3000) pen = false;   // 센서 값이 끊긴 구간은 잇지 않음
                prevT = p[0];
                if (!Number.isFinite(v)) { pen = false; continue; }
                const x = mapX(p[0]);
                const y = mapY(v);
                if (pen) ctx.lineTo(x, y); else ctx.moveTo(x, y);
                pen = true;
            }
            ctx.stroke();
            ctx.restore();
        };
        series(1, "#1d4ed8", [], 2);
        for (const m of marks) {
            const x = mapX(m.tMs);
            const y = mapY(m.P);
            ctx.beginPath();
            if (m.kind === "base") {
                ctx.moveTo(x, y - 6); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 6); ctx.lineTo(x - 6, y); ctx.closePath();
                ctx.fillStyle = "#0f172a";
            } else {
                ctx.arc(x, y, 5, 0, Math.PI * 2);
                ctx.fillStyle = "#c2410c";
            }
            ctx.fill();
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 1.5;
            ctx.stroke();
        }
    }
    window.addEventListener("resize", () => drawGraph(performance.now()));

    function refresh() {
        const now = performance.now();
        const live = isLive();
        lastStab = live ? buffer.stability(now) : { state: "empty", drift: null, remainingSec: VAPOR_MBL_STABLE_WINDOW_SEC };
        const tLive = tempLive();

        // ── 표의 센서 측정점 — 마지막 기록 글·'이 단계에서 기록함'·새 단계의 기준점(앞 측정점)을 표와 맞춤 ──
        const sensorPts = typeof deps.getSensorPoints === "function" ? (deps.getSensorPoints() || []) : null;
        const summary = sensorPts ? vaporMblRecordSummary(sensorPts, baseline, { rebased: baselineCount > 1 }) : null;
        const mine = (sensorPts && baseline) ? sensorPts.filter((p) => p && p.sensor &&
            p.sensor.T0_celsius === baseline.T0_celsius && p.sensor.P0_kPa === baseline.P0_kPa) : [];
        const inTable = (x) => !sensorPts || mine.some((p) => p.idx === x.idx && p.recordedAt === x.recordedAt);
        if (recordedStep && !inTable(recordedStep)) recordedStep = null;   // 그 측정점을 표에서 지움 → '기록함'도 풂
        if (lastAssessment && !inTable(lastAssessment)) lastAssessment = null;
        const T0 = baseline ? baseline.T0_celsius : null;
        const lastPt = mine.length ? mine[mine.length - 1] : (recordedStep && !sensorPts ? recordedStep : null);
        const lastPtT = lastPt && Number.isFinite(Number(lastPt.T)) ? Number(lastPt.T) : null;

        // ── 온도 센서(플라스크 속 물, 2026-12-12): 새 단계 — 물 온도가 앞 측정점(없으면 T₀)보다 3 °C 이상 높아짐 등 (vaporMblWaterStep).
        //    방향은 잰 물 온도로만 (센서 압력으로 계산한 플라스크 속 온도는 쓰지 않음) ──
        const bath0 = bathNow(now);
        let jump = null;
        if (bath0.T !== null) {
            if (tPrevBathT !== undefined) {
                // 온도 센서를 다시 연결함 — 끊기기 전 마지막 물 온도와 3 °C 이상 다르면 다른 물로 옮긴 것
                const prev = tPrevBathT;
                tPrevBathT = undefined;
                if (baseline && Number.isFinite(prev) && Math.abs(bath0.T - prev) >= VAPOR_MBL_MOVE_JUMP_C) {
                    startStep(now, Math.sign(bath0.T - prev), prev);
                    tJumpFromMs = now;
                    tDriftFromMs = now;
                }
            }
            jump = vaporMblBathJump(tBuffer, now, tJumpFromMs);
            if (baseline) {
                const refT = lastPtT !== null ? lastPtT : T0;
                const dirNew = vaporMblWaterStep({ T: bath0.T, refT, T0, dir: tempDir, recordedHere: Boolean(recordedStep), jump });
                if (dirNew) {
                    startStep(now, dirNew, refT);
                    tJumpFromMs = now;
                    tDriftFromMs = now;
                }
            }
        }
        const recordedHere = Boolean(recordedStep);
        const exported = typeof deps.isExported === "function" ? Boolean(deps.isExported()) : false;
        const d = getDisplay();
        const T = d.T_celsius;   // 물 온도 (온도 센서 5 s 평균 — 연결 안 됨·값이 끊기면 null)
        // 센서 압력으로 계산한 플라스크 속 온도 — 화면에는 보이지 않음 (CSV·AI 튜터 맥락에만, 2026-12-12)
        const Tf = d.T_flask_celsius;
        const minute = live ? vaporMblMinuteChange(history, now) : null;
        const tempMinute = tLive ? vaporMblTempMinute(tBuffer, now) : null;
        const bathDrift = tLive
            ? vaporMblBathDrift(tBuffer.samples.filter((smp) => smp[0] >= tDriftFromMs), now) : null;
        const driftNote = vaporMblBathDriftNote({ drift: bathDrift, hasBaseline: Boolean(baseline) });

        // ── 압력 정점 추적 — 60 s 기울기, 창 전체가 단계를 시작한 뒤일 때만 ──
        const slope = live ? vaporMblSlopePerMin(history, now, VAPOR_MBL_PEAK_WINDOW_SEC, slopeFromMs) : null;
        const pk = (baseline && live) ? peak.update({ nowMs: now, slope, gap_C: null }) : peak.state(now);
        const heatingStep = pk.dir > 0;
        const stableNow = live && lastStab.state === "stable";
        // '압력이 거의 오르지 않음' — 화면에는 보이지 않음 (센서 기록 CSV 의 상태 칸·AI 튜터 맥락에만, 2026-12-12)
        const steady = Boolean(baseline && stableNow);
        const noRise = steady ? vaporMblCheckNoRise({
            baseline, T_celsius: T, P_total_kPa: d.P_total_kPa, Pref_kPa: d.Pref_kPa, stable: true, T_flask_celsius: Tf,
        }) : null;
        const readiness = (baseline && live)
            ? vaporMblWaterReadiness({ T_water: T, tempMinute, minute, peak: pk })
            : { state: "unknown", gap_C: null };
        if (readiness.state === "ready" && !readyLogged && baseline && live) {
            readyLogged = true;
            logEvent(heatingStep ? "다데워짐" : tempDir < 0 ? "다식음" : "압력멈춤");
        }

        // 입자 시뮬레이션이 따라갈 온도 — 온도 센서가 잰 플라스크 속 물 온도. 값이 끊기면 마지막 값
        const simT = T !== null ? T : lastSimT;
        if (Number.isFinite(simT)) lastSimT = simT;
        d.simT_celsius = lastSimT;

        // 마무리 점검 차례인가 — 측정점을 기록한 뒤 플라스크를 기준 때와 비슷한 온도의 물로 되돌림
        // ('지금 할 일'·증기 압력 칸·AI 튜터 맥락이 같은 값을 씀)
        const nearT0 = Boolean(baseline) && T !== null && Math.abs(T - T0) <= VAPOR_MBL_CLOSING_NEAR_C;
        const closingNear = Boolean(baseline) && mine.length > 0 && nearT0 && tempDir < 0;
        const view = vaporMblPvapView({
            hasBaseline: Boolean(baseline), live, readiness, source: d.T_source, heatingStep, recordedHere,
            bathKnown: T !== null, P_vap_kPa: d.P_vap_kPa, tempDir, closingNear,
        });
        last = { readiness, noRise, minute, tempMinute, slope, view, closingNear };

        // ── 기기 상태 — 두 센서 같은 꼴 (2026-12-12 2차): 연결 안 됨 · 연결 중… · ● 연결됨 · 값을 기다리는 중… · ⚠ 데이터 없음 · ⚠ 연결 끊김 ──
        const devStatus = (el, { on, liveNow, waiting, busyNow, lostNow, name, noData }) => {
            if (on) {
                setStatus(el, liveNow ? "on" : "warn", liveNow ? (on === "usb" ? "● 연결됨 (USB)" : "● 연결됨 (블루투스)")
                    : waiting ? "값을 기다리는 중…" : noData);
            } else if (busyNow) {
                setStatus(el, "connecting", `연결 중… (기기 선택 창에서 ${name}를 고르세요)`);
            } else {
                setStatus(el, lostNow ? "warn" : "off", lostNow ? "⚠ 연결 끊김" : "연결 안 됨");
            }
        };
        devStatus(dom.status, {
            on: connected ? (transport || "ble") : null, liveNow: live, waiting: lastSampleMs < connectedAtMs,
            busyNow: connecting, lostNow: lostConnection, name: "기체 압력 센서", noData: "⚠ 센서 데이터 없음",
        });
        devStatus(dom.tStatus, {
            on: tConnected ? (tTransport || "ble") : null, liveNow: tLive, waiting: tLastSampleMs < tConnectedAtMs,
            busyNow: tConnecting, lostNow: tLost, name: "온도 센서", noData: "⚠ 온도 센서 데이터 없음",
        });
        setText(dom.device, connected ? deviceName : "");
        dom.btnBle.hidden = connected || !bleOk;
        dom.btnUsb.hidden = connected || !usbOk;
        dom.btnDisconnect.hidden = !connected;
        setText(dom.tDevice, tConnected ? tDeviceName : "");
        dom.tBtnBle.hidden = tConnected || !bleOk;
        dom.tBtnUsb.hidden = tConnected || !usbOk;
        dom.tBtnDisconnect.hidden = !tConnected;
        // 센서 연결 묶음 — 두 센서가 연결돼 첫 값이 들어오면 한 줄 요약으로 접고, 하나라도 연결이 빠지면 다시 폄 (바뀔 때만 —
        // 학생이 직접 펴거나 접은 것은 그대로. 값이 잠깐 끊기는 것은 요약의 ⚠ 로만 알림)
        const sensorsReady = connected && tConnected && lastSampleMs >= connectedAtMs && tLastSampleMs >= tConnectedAtMs;
        if (sensorsReady !== lastSensorsReady) {
            lastSensorsReady = sensorsReady;
            dom.sensors.open = !sensorsReady;
        }
        const sumState = (on, liveNow, lostNow) => (on ? (liveNow ? "on" : "warn") : lostNow ? "warn" : "off");
        const sumMark = { on: "●", warn: "⚠", off: "○" };
        const sumP = sumState(connected, live, lostConnection);
        const sumT = sumState(tConnected, tLive, tLost);
        setText(dom.sensorsSumP, `${sumMark[sumP]} 기체 압력 센서`);
        setText(dom.sensorsSumT, `${sumMark[sumT]} 온도 센서`);
        if (dom.sensorsSumP.dataset.state !== sumP) dom.sensorsSumP.dataset.state = sumP;
        if (dom.sensorsSumT.dataset.state !== sumT) dom.sensorsSumT.dataset.state = sumT;

        // ── 물 온도 — 온도 센서 값 (연결 안 됨·끊김 = '—') ──
        setText(dom.tSensorVal, T !== null ? T.toFixed(1) : "—");
        setText(dom.tSensorDrift, Number.isFinite(bathDrift) ? `1분에 ${vaporMblSigned(bathDrift, 1)} °C` : "");
        dom.tSensorDrift.dataset.state = driftNote ? "warn" : "";

        // ── 왼쪽: 압력 막대 (2026-12-12 — 센서 압력으로 계산한 플라스크 속 온도는 화면에 보이지 않음. 왼쪽의 큰 물 온도·
        //    '입자는 … 따라 움직입니다' 한 줄·데우기 줄은 뺌 — 물 온도는 오른쪽 '물 온도' 한 곳, '다 데워짐'은 '지금 할 일'이 말함) ──
        last.barText = renderPressureBar(d, T, view);

        // ── 핵심 값 ──
        // 센서 압력 — 기준 뒤에도 늘 표시하고 기준보다 얼마나 올랐는지 함께 (올라야 할 양은 쓰지 않음 — 2026-12-12)
        setText(dom.ptotal, fmt(d.P_total_kPa));
        const riseText = (baseline && live) ? vaporMblRiseText(baseline, T, d.P_total_kPa) : "";
        last.riseText = riseText;
        setText(dom.ptotalRise, riseText || "");   // 센서 압력 칸 아래 한 줄 (2026-12-16 — 전: 같은 줄 '· 기준보다 …')
        setText(dom.btnBaseline, baseline ? "기준 다시 기록" : "① 실온 기준 기록");
        dom.btnBaseline.disabled = !live || T === null || (now - lastBaselineMs < VAPOR_MBL_RECORD_COOLDOWN_MS);
        // 기준 한 줄 — 마지막 기록 글과 같은 줄 (2026-12-12: 기록 시각·'압력이 일정할 때 기록'은 뺌. 압력이 일정하기 전에
        // 기록했을 때만 ⚠ — 측정점 CSV 기준_압력일정 과 같은 값). 기준 전에는 비움 ('지금 할 일'이 할 일을 말함)
        setText(dom.baselineInfo, baseline
            ? `기준 T₀ = ${baseline.T0_celsius} °C` + (baseline.stable ? "" : " · ⚠ 압력이 일정하기 전에 기록")
            : "");
        // 증기 압력 (측정) — 늘 지금 값 (2026-12-16 — 전: 데워지는·식는 중에는 '—'). 데워지는·식는 중에는 옆 글
        //   '데워지는 중 — 아직 변하는 값'·'식는 중 — 아직 변하는 값' (vaporMblPvapView "changing" — 숫자는 흐리게 하지 않음).
        //   이론값과의 차이는 쓰지 않음 (2026-12-12 — AI 튜터 맥락에만). 압력계 바늘도 같은 값 (0–30 kPa)
        let pvapText = fmt(d.P_vap_kPa);
        let pvapNote = "";
        let pvapDim = false;
        if (view.number === "changing") {
            pvapNote = view.note;
        } else if (view.number === "hidden") {
            pvapText = "—";
            pvapNote = view.note;
        } else if (view.number === "recorded") {
            pvapText = fmt(recordedStep ? recordedStep.P : null);
            pvapNote = view.note;
        } else if (baseline && live) {
            if (readiness.state === "unknown" && lastStab.state !== "stable") {
                pvapDim = true;
                pvapNote = "일정해지는 중…";
            }
        }
        setText(dom.pvap, pvapText);
        dom.pvap.classList.toggle("is-settling", pvapDim);
        setText(dom.pvapNote, pvapNote);
        setGauge(view.number === "hidden" ? null : view.number === "recorded" ? (recordedStep ? recordedStep.P : null) : d.P_vap_kPa);
        // 그 온도의 기준 표 값은 화면 숫자로 쓰지 않음 (2026-12-12 — P–T 그래프의 회색 점선·교사용 세부값·AI 튜터 맥락에만)
        dom.btnRecord.disabled = !live || T === null || !baseline || (now - lastRecordMs < VAPOR_MBL_RECORD_COOLDOWN_MS);

        // 측정 이상(0 미만·1.5배·'거의 오르지 않음')은 화면에 보이지 않음 (2026-12-12 — 잰 값은 잰 그대로. 이론과의 비교는 AI 튜터에게)
        // #vapor-mbl-warn (role=status) — 기준 전 온도 센서의 물 온도가 변하는 중. 숫자는 넣지 않음 (빠르기는 온도 센서 값 옆에)
        setText(dom.warn, driftNote ? driftNote.text : "");
        dom.warn.dataset.kind = driftNote ? "warn" : "";

        // 안전·무결성 안내 (차분하게 — 기록은 막지 않음)
        overPressure = live ? vaporMblOverPressure({ baseline, P_total_kPa: d.P_total_kPa, prev: overPressure }) : false;
        // 온도 센서가 잰 플라스크 속 물 온도로 (값이 끊긴 동안은 거둠 — '지금 할 일'이 다시 연결을 안내)
        flaskHot = live ? vaporMblFlaskHot({ T_flask: T, prev: flaskHot }) : false;
        if (overPressure && dom.notePressure.hidden) logEvent("과압안내");
        setText(dom.notePressure, overPressure ? vaporMblOverPressureText() : "");
        setText(dom.noteHot, flaskHot ? vaporMblFlaskHotText(d.T_source) : "");
        setHidden(dom.notePressure, !overPressure);
        setHidden(dom.noteHot, !flaskHot);
        if (!baseline) dropNote = null;
        setHidden(dom.noteDrop, !dropNote);
        setHidden(dom.noteDropClose, !dropNote);   // [닫기]는 알림 영역 밖에 따로 있음 (검토 B-F9)
        setText(dom.noteDropText, dropNote ? vaporMblDropText(dropNote.drop_kPa) : "");

        // 안정 표시 + 1분 변화 (최근 10 s 평균 − 1분 전 10 s 평균 — 안내 문구가 인용하는 '1분에 …'와 같은 값)
        // ✓ 는 '지금 할 일'이 기다리라고 하지 않을 때만 (vaporMblSlowDrift) — 10초 판정 lastStab 자체는 그대로
        const slow = vaporMblSlowDrift({
            stability: lastStab.state, minute, hasBaseline: Boolean(baseline), tempDir, peak: pk, readiness,
        });
        const s = vaporMblStabilityChip({ connected, live, st: lastStab, slow });
        last.stabText = connected ? s.text : null;
        dom.stab.dataset.state = s.state;
        dom.stab.hidden = !connected;
        setText(dom.stab, s.text);
        setText(dom.minute, !minute ? ""
            : minute.ready ? `1분 전보다 ${vaporMblSigned(minute.delta_kPa)} kPa`
            : `1분 변화: 재는 중 (약 ${minute.remainingSec}초)`);

        // 마지막 기록 글 — 표의 센서 측정점에서 다시 계산 (기준을 다시 기록·[측정점 초기화]·행 삭제 뒤 지난 글이 남지 않게)
        if (summary) setText(dom.recordInfo, summary.text);
        // 기록 뒤 평가(흔한 범위 안/밖·가능한 원인)는 화면에 보이지 않음 (2026-12-12 — lastAssessment 는 AI 튜터 맥락에만)

        // ── 마무리 점검 (선택) (T0·nearT0·closingNear 는 위 증기 압력 칸 앞에서 셈) ──
        // 2026-12-12: 데우며 재는 동안에는 숨김 — 측정점을 기록한 뒤 '지금 할 일'이 마무리 점검을 권하는 끝 단계
        // (가장 따뜻한 측정점을 기록함 — vaporMblNextStep 의 끝 조건과 같음: 2026-12-16 부터 기록 온도 48 °C 이상 `VAPOR_MBL_END_STAGE_C`), 플라스크를 식히는 물로 옮긴 뒤, 점검 결과가 있을 때만 보임
        const recT = recordedStep && Number.isFinite(recordedStep.T) ? recordedStep.T : T;
        const endStage = recordedHere && Number.isFinite(recT) && recT >= VAPOR_MBL_END_STAGE_C;
        setHidden(dom.closing, !(baseline && (closing || (mine.length > 0 && (endStage || tempDir < 0)))));
        dom.btnClosing.disabled = !(baseline && live && nearT0);
        setText(dom.closingHint, (!baseline || nearT0) ? "" : vaporMblClosingHint({ T0_celsius: T0, source: d.T_source }));
        setText(dom.closingResult, closing ? vaporMblClosingText(closing) : "");   // 숫자만 나란히 (판정 없음 — 2026-12-12)

        // '지금 할 일' 한 줄 + 지금 누를 버튼 (문구·낭독 문구는 바뀔 때만 다시 씀 — 화면 낭독기가 같은 말을 반복하지 않게)
        const next = vaporMblNextStep({
            connecting,
            tConnecting,
            supported: bleOk || usbOk,
            ble: bleOk,
            usb: usbOk,
            connected,
            live,
            waitingFirst: connected && lastSampleMs < connectedAtMs,
            lost: lostConnection,
            tConnected,
            tLost,
            tWaitingFirst: tConnected && tLastSampleMs < tConnectedAtMs,
            T,
            hasBaseline: Boolean(baseline),
            T0,
            stability: lastStab.state,
            minute,
            tempMinute,
            bathDrift,
            readiness,
            tempDir,
            peak: pk,
            recordedHere,
            recorded: recordedStep ? { T: recordedStep.T } : null,
            lastT: lastPtT,
            sensorPoints: summary ? summary.current : 0,
            exported,
            drop: dropNote ? { kPa: dropNote.drop_kPa } : null,   // 갑자기 떨어짐 안내가 떠 있음 — '지금 할 일'이 그 안내를 먼저 (2026-12-12)
            closing: {
                near: closingNear,
                done: Boolean(closing),
                offer: !closing,
            },
        });
        last.nextText = next.text;
        last.nextTarget = next.target || null;
        setText(dom.nextText, next.text);
        setText(dom.nextLive, next.live);
        if (dom.next.dataset.kind !== next.kind) dom.next.dataset.kind = next.kind;

        // 단계 버튼 — 그 행동을 권할 때만 주 버튼 모양 + 고리 (next.target). 연결 전 = 그 센서 줄의 연결 버튼, 기준 전 = [① 실온 기준 기록]
        // (두 센서가 모두 연결돼야 나타남), 기준 뒤 = [측정점 기록] (+ 작은 [기준 다시 기록]), 결과 = [측정점 CSV 저장], 마무리 = [마무리 점검]
        const anySensorPts = sensorPts ? sensorPts.length > 0 : false;
        dom.btnBaseline.hidden = !(connected && tConnected);
        dom.btnRecord.hidden = !baseline;
        dom.btnExport.hidden = !anySensorPts;
        dom.btnBaseline.classList.toggle("vapor-mbl-btn-small", Boolean(baseline));
        const targets = {
            connect: [dom.btnBle, dom.btnUsb], connectT: [dom.tBtnBle, dom.tBtnUsb], baseline: [dom.btnBaseline],
            record: [dom.btnRecord], export: [dom.btnExport], closing: [dom.btnClosing],
        }[next.target] || [];
        // 강조할 연결 버튼이 접힌 묶음 안에 있으면 폄 (학생이 접었어도 — 지금 할 일이 그 버튼)
        if ((next.target === "connect" || next.target === "connectT") && !dom.sensors.open) dom.sensors.open = true;
        for (const b of [dom.btnBle, dom.btnUsb, dom.tBtnBle, dom.tBtnUsb, dom.btnBaseline, dom.btnRecord, dom.btnExport, dom.btnClosing]) {
            b.classList.toggle("is-next", targets.includes(b));
            b.classList.toggle("vapor-mbl-btn-primary", targets.includes(b));
        }

        // ── 단계 막대 ──
        const nDone = checks.filter((c) => c.checked).length;
        setText(dom.checkCount, String(nDone));
        const steps = vaporMblSteps({
            prepDone: checks.length > 0 && nDone === checks.length,
            connected: connected && tConnected,   // '센서 연결' 단계 = 두 센서 모두 (2026-12-12 2차)
            anyConnected: connected || tConnected,
            hasBaseline: Boolean(baseline),
            pointTemps: mine.map((p) => p.T),
            exported,
        });
        for (const li of stepItems) {
            const stp = steps.find((x) => x.key === li.dataset.step);
            const state = stp ? stp.state : "todo";
            if (stp && li.textContent !== stp.label) li.textContent = stp.label;
            if (li.dataset.state !== state) li.dataset.state = state;
            if (state === "current") li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
        }

        // ── 교사용 세부값 ──
        setText(dom.dPtotal, fmt(d.P_total_kPa));
        setText(dom.dPair, fmt(d.P_air_kPa));
        setText(dom.pref, fmt(d.Pref_kPa));
        setText(dom.dT0, baseline ? String(baseline.T0_celsius) : "—");
        setText(dom.dP0, baseline ? fmt(baseline.P0_kPa) : "—");
        setText(dom.dPvapT0, baseline ? fmt(baseline.PvapT0_kPa) : "—");
        const share = vaporMblTableShare(baseline, T, d.P_vap_kPa);
        setText(dom.dShare, share ? fmt(share.kPa) : "—");
        setText(dom.dSharePct, share && share.pct !== null ? share.pct.toFixed(0) : "—");

        // ── 1 s 마다: 압력–시간 그래프 한 점 + 센서 기록 한 줄 ──
        const sec = Math.floor(now / 1000);
        if (sec !== lastGraphSec) {
            lastGraphSec = sec;
            const p1 = live ? buffer.meanOver(1, now) : null;
            if (live && Number.isFinite(p1)) graphPts.push([now, p1]);
            while (graphPts.length && graphPts[0][0] < now - VAPOR_MBL_GRAPH_SEC * 1000) graphPts.shift();
            while (graphMarks.length && graphMarks[0].tMs < now - VAPOR_MBL_GRAPH_SEC * 1000) graphMarks.shift();
            if (!dom.panel.hidden) drawGraph(now);
            // 센서 기록 — 압력 센서가 연결돼 있는 동안 1 s 에 한 줄 (값이 끊긴 동안에도 '값없음' 줄).
            // 기울기 = 최근 60 s 최소제곱 (수조를 옮긴 직후에도 그대로 적음 — 판정은 옮긴 뒤 60 s 가 지나야 이 값을 씀)
            if (connected && logStartMs !== null) {
                const events = logEvents;
                logEvents = [];
                pushLogRow({
                    wallMs: Date.now(),
                    elapsed_s: (now - logStartMs) / 1000,
                    P_kPa: Number.isFinite(p1) ? p1 : d.P_total_kPa,
                    T_bath: T,
                    T_source: T === null ? null : d.T_source,
                    T_flask: Tf,
                    slope: live ? vaporMblSlopePerMin(history, now, VAPOR_MBL_PEAK_WINDOW_SEC) : null,
                    state: vaporMblLogState({ live, hasBaseline: Boolean(baseline), recordedHere, noRise, readiness }),
                    events,
                });
            }
        }
        dom.btnLog.disabled = logRows.length === 0;

        servePendingFocus(now);
        if (typeof deps.onTick === "function") deps.onTick(d);
    }

    // Vernier 모드 진입 — 소스 준비 + 화면 갱신 주기 시작 (모드를 바꿔도 연결·기준은 유지)
    function enter() {
        ensureManager();
        if (!tickTimer) tickTimer = setInterval(refresh, 250);
        refresh();
        drawGraph(performance.now());
    }

    // AI 튜터 맥락 — 학생 화면에 보이는 값과 글 (vapor-tutor.js vaporBuildSystemPrompt 의 [현재 센서 측정 상태]가 읽음).
    // T_celsius = 물 온도 (온도 센서 — 플라스크 속 물, 연결 안 됨·끊김이면 null). 공기 분압 수치는 넣지 않음 (화면에서는 접힌 '교사용: 보정 세부값'에만).
    // P_vap_kPa 는 화면의 '증기 압력 (측정)' 칸과 같은 값 — 데워지는·식는 중에도 지금 값 (pvapShown "changing" — 2026-12-16, 전: null).
    // 2026-12-12 2차: 온도계 모드 없앰 — T_source 는 늘 "sensor", 온도계 확인 칸(confirming)은 없앰. tempConnected 를 더함.
    // 필드를 더하거나 뜻을 바꾸면 tools/tutor-eval/sensor-screen.cjs·eval.cjs vaporCtx(점검 시나리오용 사본)도 맞출 것.
    function getContext() {
        const d = getDisplay();
        const view = last.view;
        const shown = view ? view.number : "live";
        const pk = peak.state(performance.now());
        const a = lastAssessment;
        return {
            connected: d.connected,
            live: d.live,
            transport: d.transport,
            T_celsius: d.T_celsius,
            hasBaseline: d.hasBaseline,
            T0_celsius: baseline ? baseline.T0_celsius : null,
            P_vap_kPa: shown === "hidden" ? null : shown === "recorded" ? (recordedStep ? recordedStep.P : null) : d.P_vap_kPa,
            Pref_kPa: d.Pref_kPa,
            stability: lastStab.state,                      // 10초 판정 그대로 ("stable" | "changing" | "filling" | "empty")
            stabilityText: last.stabText || null,           // 화면의 '압력 일정 ✓ …' 칸 글 그대로 (천천히 오르는 중에는 ✓ 가 아님 — vaporMblSlowDrift)
            // 기준(T₀·P₀)을 압력이 일정할 때 기록했는지 (true/false, 기준 없으면 null) — CSV 기준_압력일정 과 같은 값
            baselineStable: baseline ? Boolean(baseline.stable) : null,
            T_source: d.T_source,                           // 늘 "sensor" (필드는 남김 — 튜터·점검 도구 호환)
            tempConnected: tConnected,                      // 온도 센서가 연결돼 있음 (값이 끊겨도 연결은 그대로일 수 있음 — T_celsius 가 null)
            T_flask_celsius: d.T_flask_celsius,
            // ── 2단계 ──
            pvapShown: shown,                               // "live" | "changing" (지금 값 + '데워지는 중 — 아직 변하는 값' 등, 2026-12-16) | "hidden" | "recorded" (뒤 둘은 온도계 모드 갈래 — 더 나오지 않음)
            heatState: last.readiness.state,                // vaporMblWaterReadiness (2026-12-12): "heating" | "cooling" | "settling" | "ready" | "unknown" ("stalled" 없음)
            heatRule: last.readiness.rule || null,          // heating = "temp" · 데우는 단계의 ready = "peak" | "plateau" | "flat" · 식히는 단계의 ready = "flat"
            peak: baseline ? {
                dir: pk.dir, armed: pk.armed, peaked: pk.peaked, plateau: pk.plateau, long: pk.long,
                since_sec: Math.round(pk.sinceSec),
            } : null,
            slope_kPa_per_min: last.slope,                  // 60 s 기울기 (수조를 옮긴 뒤 60 s 가 지나기 전에는 null)
            minute_kPa: (last.minute && last.minute.ready) ? last.minute.delta_kPa : null,   // 화면의 '1분 전보다 …'
            recordedHere: Boolean(recordedStep),
            recorded_T_celsius: recordedStep ? recordedStep.T : null,
            lastAssessment: a ? { idx: a.idx, level: a.level, diff_kPa: a.diff_kPa, diff_pct: a.diff_pct, band_kPa: a.band_kPa } : null,
            // 마무리 점검 판정 (화면에는 숫자만 — 2026-12-12. 같음·낮음·높음은 여기에만)
            closingCheck: closing ? { delta_kPa: closing.delta_kPa, level: closing.level, T_celsius: closing.T_celsius,
                band_kPa: closing.band_kPa } : null,
            closingNear: Boolean(last.closingNear),         // 마무리 점검 차례 (측정점을 기록한 뒤 기준 때와 비슷한 온도의 물로 되돌림)
            overPressure,
            flaskHot,
            suddenDrop_kPa: dropNote ? dropNote.drop_kPa : null,
            // ── 화면에 보이는 글·값 그대로 (2026-12-11) — 튜터가 화면과 어긋난 말을 하지 않게. 마지막으로 그린 화면 기준 ──
            P_total_kPa: d.P_total_kPa,                     // '센서 압력' (공기 + 수증기, 1 s 평균)
            P0_kPa: baseline ? baseline.P0_kPa : null,      // 기준 압력
            riseText: last.riseText || null,                // 센서 압력 옆 '기준보다 +x.x kPa' (2026-12-12 — 올라야 할 양은 없음)
            pressureBarText: last.barText || null,          // 압력 막대 아래 글 (vaporMblPressureBar legend)
            nextStepText: last.nextText || null,            // '지금 할 일' 한 줄 (vaporMblNextStep text)
            // 화면이 지금 테두리로 강조하는 버튼 — "connect" | "connectT" | "baseline" | "record" | "export" | "closing" | null
            nextTarget: last.nextTarget || null,
            noRise: Boolean(last.noRise),                   // '압력이 거의 오르지 않음' 판정 (2026-12-12 — 화면에는 보이지 않음, 튜터 맥락에만)
            assessText: a ? vaporMblAssessText(a) : null,   // 기록 뒤 평가 한 줄 (2026-12-12 — 화면에는 보이지 않음, 튜터 맥락에만)
            closingText: closing ? vaporMblClosingText(closing) : null,   // 마무리 점검 결과 글
            // 떠 있는 안내 글 (과압·플라스크 과열·압력 급락) — 화면 문장 그대로
            notices: [
                overPressure ? vaporMblOverPressureText() : null,
                flaskHot ? vaporMblFlaskHotText(d.T_source) : null,
                dropNote ? vaporMblDropText(dropNote.drop_kPa) : null,
            ].filter(Boolean),
        };
    }

    refresh();
    return {
        enter,
        isConnected: () => connected,
        hasBaseline: () => Boolean(baseline),   // 떠나기 전 확인 (initVaporApp beforeunload)
        getDisplay,
        getContext,
    };
}
