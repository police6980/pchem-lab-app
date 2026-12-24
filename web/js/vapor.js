// =============================================================
// vapor.js — 증기 압력 시뮬 본체
//
// ★ 2026-12-12 입자 그림 단순화 (연구책임자: '화면이 색·화살표·개수 때문에 너무 복잡함' → 비교 캡처 A–D 가운데
//   '화살표 빼고 수증기 점 절반도' = D 안). 물리 (사건 수·압력·속도) 는 그대로 — 그리기만 바뀜.
//   나온 이유: 2026-11-27 물리 보정 뒤 가시 사건이 25 °C 약 10 /s·65 °C 약 72 /s 로 늘어 (아래 '시각 강조' 설계 당시 약 3.5 /s),
//     표시 비율 0.4 (2026-12-11) 뒤에도 물 표면 띠에 화살표·번짐·퍼지는 고리가 겹쳤음 (57 °C 센서 그림 한 순간: 수증기 점 약 510 ·
//     화살표 40 · 번지는 노란 입자 26 · 고리 달린 분홍 자리 39, 색 7 가지 — 브라우저 측정).
//   · 화살표 (위 = 증발·아래 = 응축 — this.flashes·_addFlash·drawFlashes) 폐기.
//   · 표시 = 노란 입자 (방금 증발, 조금 크게) · 분홍 자리 (방금 응축) 두 가지만 — 굵은 테두리·퍼지는 고리 없이
//     평범한 점, mark_hold_sec 그대로 + mark_fade_sec 사라짐. 노란 입자는 노랑 → 흰색 → 하늘색 (곧장 섞으면 중간이 회색).
//   · 번쩍임 (같은 날 정정 — 연구책임자 '번쩍이는 효과는 있어야'): 사건 순간 mark_flash_sec (0.6 s) 동안만 빛 번짐
//     (shadowBlur mark_flash_glow_px → 0)·점이 잠깐 크고 밝음. 이전처럼 표시 시간 내내 번지지 않아, 57 °C 센서 그림에서
//     동시에 번쩍이는 표시 약 11 개 (이전: 번지는 노란 입자 26 + 고리 달린 분홍 39 + 화살표 40 — 브라우저 측정).
//   · 표면 입자의 운동 에너지 색 (빨강↔남색, 시각 KE random walk) 폐기 → 액체와 같은 색. 이 모형은 증발할 표면 입자를
//     무작위로 고르고 속도는 유출 MB 에서 새로 뽑으므로, 빨간 입자가 잘 증발하는 듯 보이는 색은 인과가 없었음.
//   · 증발·응축 속도 그래프 선 = 표시와 같은 색 계열 (rate_color_evap 노랑·rate_color_cond 분홍 — 이전 파랑·주황은
//     파랑 = 수증기 입자와 겹쳤음).
//   · 센서 모드 그림의 수증기 점 절반 — vapor-app.js 가 k (pressure_per_visible_gas_kPa) 를 2 배로 넘김 (같은 압력에서 가시 입자 절반).
//   · params 폐기 키: evap_flash_color·cond_flash_color·flash_*·gas_birth_*·condense_grid_*·condense_pulse_*·color_KE_*·
//     surface_opacity·surface_KE_visual_* → 새 키 evap_mark_color·cond_mark_color·mark_hold_sec·mark_fade_sec·mark_flash_sec·mark_flash_glow_px.
//   아래 이력 가운데 화살표·형광·표면 색 설명은 이 결정으로 대체 (이력은 보존).
//   · 2차 (같은 날, 연구책임자 '불평형일 때 증발과 응축 속도 차이가 많이 나 보이게' — 비교 캡처 ② 안):
//     증발·응축 속도 그래프의 두 곡선 사이 띠 = 더 많은 쪽 색 (노랑 = 증발이 많음, 분홍 = 응축이 많음 — 전에는 늘 분홍),
//     센서 모드 그래프는 최근 2분만·세로축 = 그 구간 범위 (drawVaporRateGraph2D opt.recentSec),
//     센서 모드 입자 모형은 포획 확률 × 0.4 (평형까지 시간 2.5 배 — vapor-app.js vaporSensorWorldConfig). 이 파일의 물리는 그대로.
//
// ★ 2026-11-27 재결정: 물리 보정 + 기준 표 정량 정합 (연구책임자 결정 "기준 표에 맞추고 물리도 고친다")
//   이전 결정 '정공법 회귀 — 시뮬 P 정량 정합 시도 폐기 (calibration 폐기)' (fixup 8) 와 아래 '활성 명세 — 시뮬 모델'
//   중 이 블록과 다른 항목은 이 재결정으로 대체한다 (이력은 아래에 보존).
//   고친 문제 (이전 모델, 코드로 확인):
//     ① 기체 생성 KE = [gas_spawn_KE_min, max] = [2, 4] 균등 — 온도를 올려도 기체 속력이 그대로
//     ② 기체 감속 0.9995·아래 중력 0.0005·천장 충돌 KE 손실 0.85 — 느려진 분자만 응축 (E_capture 문턱)
//        → '기체 분자는 느려져서 액체가 된다' 오개념 위험
//     ③ 액체 = 정적 격자 (온도에 따른 움직임 없음)
//     ④ 평형 압력 ≠ 기준 표 (25 °C 약 5.3 kPa vs 표 3.17, 65 °C 약 47 vs 25.03 — 하네스 측정, 표보다 66–95 % 큼)
//   새 모델:
//     · 기체: 온도 T 의 2D 맥스웰–볼츠만 분포. 속도 성분 표준편차 σ = gas_mb_sigma_px_per_s·√(T/T_ref),
//             평균 속력 v̄ = σ√(π/2) ∝ √T. 표면에서 나올 때는 유출(flux-weighted) 분포 (vaporSampleEffusionVelocity)
//             → 상자 안 기체 전체가 정확히 MB 분포. 감속·중력·천장 손실 없음 — 벽·천장 탄성(거울) 반사,
//             가시 입자끼리 등질량 탄성 충돌 (운동 에너지 보존).
//             온도를 바꾸면 모든 기체 속력 × √(T_new/T_old) (열평형 가정, setTemperature).
//     · 응축: 표면에 닿은 분자가 포획 확률 s (condensation_sticking_coefficient) 로 응축, 나머지는 탄성 반사.
//             속도와 무관한 s + 유출 MB 증발 = 상세 균형 (E_capture 문턱 폐기 — _evalCondensation 주석).
//     · 증발: 표면 입자당 사건률 r_e(T) = P_sat(T)·s·v̄ / (π·N_s·ρ·k·θ·H_ref) ∝ P_sat(T)/√T (Hertz–Knudsen).
//             P_sat(T) = 기준 표 (liquids.<액체>.p_vap_table_celsius_to_kpa) 보간, 표 밖은 Clausius–Clapeyron 외삽.
//             → "증발 속도는 온도가 높을수록 빨라지며, 그 크기는 실측 포화 증기 압력과 맞도록 정했다."
//     · 압력: 이상 기체 P = N·k_B·T/V → P = N·ρ·k·θ·(H_ref/H)
//             (N = 가시 + ghost, ρ = ghost_gas_visible_ratio, k = pressure_per_visible_gas_kPa, θ = T/T_ref,
//              H = 기체 영역 높이 = 액체 표면 판정선 − 천장, H_ref = 기본 부피의 H, 상자 폭 W 고정)
//     · 유도: 한 분자가 액체 표면을 치는 빈도 f = ⟨|v_y|⟩/(2H) = v̄/(π·H)  (2D MB: ⟨|v_y|⟩ = σ√(2/π))
//             응축 속도 s·f·N = 증발 속도 r_e·N_s  →  평형 N_eq = r_e·N_s/(s·f) = r_e·N_s·π·H/(s·v̄)
//             P_eq = N_eq·ρ·k·θ·H_ref/H = r_e·N_s·π·ρ·k·θ·H_ref/(s·v̄)  — H 가 지워짐 (V_liquid·V_flask 와 무관 = 세기 성질)
//             P_eq = P_sat(T) 로 두면 위 r_e(T). s 는 평형 압력에서 상쇄 — 도달 시간만 바꿈.
//     · 평형까지 시간 상수 τ = 1/(s·f) = π·H/(s·v̄) (기본 부피 25 °C 약 9.5 s; V_gas 가 클수록 길어짐 = docs/17 β)
//     · 액체 격자: 자리 고정 + 열진동 (진폭 ∝ √T = surface_jitter_amp_px·liquid_jitter_fraction·√θ), 표면 진동도 ∝ √T.
//     · ghost: 같은 물리 (유출 MB 생성·탄성 반사·포획 확률 s). 가시 입자의 위치 충돌 대신 같은 탄성 충돌 규칙을
//             입자당 ghost_collision_rate_per_s 로 무작위 짝에 적용 (속도 분포의 느린 꼬리 제거, _collideGhostGas).
//             ρ 0.7 → 0.05: 화면 입자 수는 k 가 정하고 (25 °C 약 90 개 — fixup 15k 의 93 개와 같은 밀도),
//             통계 표본 N = N_vis/ρ 를 키워 압력 잡음 (25 °C 약 2 %)·rate 잡음을 줄임.
//     · 평형 감지: 5-state 그대로 + 시작·온도 변경 뒤 equilibrium_warmup_sec 판정 대기 (_maybeTickRateAndLog).
//   그대로: public API (getter·메서드 이름과 의미), 평형 5-state, rate EMA·그래프, 화살표·형광 강조 (2026-12-12 폐기 — 맨 위), ghost 구조.
//   의미가 바뀐 것: evapRatePerParticlePerSec() = Hertz–Knudsen 값 (이전 Boltzmann factor),
//                   pressureKPa = 이상 기체 N·T/V (같은 N 에서도 T 에 비례 — 이전 N 만).
//   추가 getter (진단·시험용): ghostGasCount, saturationPressureKPa, gasSigmaPxPerSec, gasMeanSpeedPxPerSec,
//                   relaxationTimeSec.
//   검증: tests/vapor-sim-test.js (node:test — 기준 표 정합, √T, 에너지 보존, 세기 성질).
// -------------------------------------------------------------
// (이하 2026-11-27 이전 이력 — 보존)
// Phase 6.1-b finalization fixup 17d (system layout 1599→1199 + vapor flex 부모 — vapor.js 변경 0)
// Phase 6.1-b finalization fixup 17c (사이드바 dalton 패턴 복제 — vapor.js 변경 0, 17d 에서 폐기)
// Phase 6.1-b finalization fixup 17b (사이드바 layout 정공법 + init 누락 수정 — vapor.js 변경 0)
// Phase 6.1-b finalization fixup 17a (vapor AI 튜터 통합 — tutor.js factory 재사용)
// Phase 6.1-b finalization fixup 15s (P 영역 그래픽화 — SVG 압력계 + LCD 시계 + 입자 막대)
//
// 핵심 철학 (정공법):
//   학생 가시 = 실측 / 시뮬 = 미시 가시화 (정성적)
//   우측 상단 = "센서 영역" (T + P 카드 통합, fixup 12, 헤더 fixup 15f 단순화)
//     · mock 모드: T 입력 (number input + 5 프리셋, fixup 11+12 integrated) — P 영역 hidden (15f)
//     · real 모드 (Phase 6.3+): vapor-real-only hidden 토글로 P 영역 자동 부활
//                               T 실측 + P 실측 자동 표시 (DOM 보존)
//   화면 반응형 (fixup 11+12 integrated): 1024px / 768px 브레이크포인트
//   평형 판정 통일 (fixup 13): ratio = condEMA / evapEMA, [0.9, 1.1] band 5초 유지 → 평형
//     · 모든 평형 표지 동일 트리거: 시뮬 헤더 배지 + rate 그래프 ★ vertical line + 비율 zone 색
//     · mock 평형 배지 활성 (fixup 9 비공개 결정 일부 폐기)
//     · P 카드 + 측정점 표 비공개 유지 (정공법 회귀 흐름)
//   mock 모드: P 카드 placeholder / 측정점 표 / P-T 그래프 비공개 (평형 ★/배지/비율 zone 활성)
//   mock 학생 단서 = (1) rate 카드 third cell 비율 (cond/evap EMA + zone 색)
//                  (2) 화살표 매칭 상쇄 (위·아래 1쌍 캔슬 → 빈도 차 시각)
//                  (3) 색 강조 (노랑/핑크) — 사건 자체 가시화
//   real 모드 (Phase 6.3+): 실측 P 기반 활성, 정량 학습 활동
//
// 활성 명세:
//   ── 시뮬 모델 ── (2026-11-27 재결정으로 대체 — 맨 위 블록 참조. 반투명 단색·표면 색 매핑·Poisson 사건은 유지)
//     · Liquid lattice = 정적 격자, 반투명 단색 (#1E40AF / opacity 0.92)   → 격자 + 열진동 (∝ √T)
//     · SurfaceParticle = KE 시각용만 (smooth random walk, 색 매핑)
//     · 비동기 Poisson 사건 모델 (매 frame 독립 평가)   → 표면 전체 Poisson(r_e·N_s·dt)
//     · Boltzmann factor T 통합: rate(T) = base × exp(E_a × (1 - T_ref/T))   → Hertz–Knudsen (기준 표)
//     · base_evap_rate = 0.010 /입자/s (fixup 11 — 학교 실험 시간 정합, T=25 평형 ~5분)   → 평형 감지 약 40 s
//
//   ── Ghost 통계 안정성 (보일 패턴 재사용) ──
//     · ghost 표면 800 + visible 80 = 880, 모두 게이트 평가
//     · 매 evap 시 visible_ratio (=0.4, fixup 11 base 튜닝 보강) 로 visible vs ghost 분기   (→ 0.7 fixup 15k → 0.05 2026-11-27)
//     · 압력 / rate 통계 결합: total × 0.4 = visible-equivalent   (→ total × ρ, 압력은 × θ·H_ref/H 추가)
//
//   ── 시각 강조 (3계층 인지) ──
//     · 사건 자체 = 노랑 #FCD34D (가시 가스 birth) + 핑크 #F472B6 (격자 응결)
//                   둘 다 1.5s + 0.5s fade + glow blur 25 (별도 큐, 매칭 영향 X)
//     · 빈도 차 = evap 위 화살표 / cond 아래 화살표 (fixup 15a redo v4 — 매칭 폐기)
//                  _addFlash = 단순 push (매칭 / max cap 모두 폐기)
//                  drawFlashes = hold (flash_hold_sec=0.5초) 후 linear fade (flash_duration_sec=1.0)
//                  양쪽 독립 fade — 매칭 logic X
//                  학생 인지: 동시 visible 화살표 수 = 사건 빈도 비례 (양쪽 동시 visible 시 빈도 균형)
//                    · 시작 (응축 0): 위 화살표 ≈ 3.5개 동시 (raw 3.52/s × 1.0초)
//                    · 평형 (evap ≈ cond): 양쪽 동시 ≈ 3.5개씩 = 빈도 균형 시각
//     · 정량 절댓값 = rate 그래프 두 곡선 만남 (_evapWin / _condWin 카운터, 매칭 영향 X)
//
//   ── rate 그래프 (학습 단서, 우측 카드 별도 canvas) ──
//     · 시작부터 누적, x축 자동 스케일 (initial=180s, fixup 11 — 학교 시간 척도)
//     · 워밍업 = 첫 W tick (rate_warmup_ticks=2) 폐기 — 평균 시작 전 raw 폐기
//     · EMA prime = 워밍업 후 첫 N tick (rate_ema_prime_avg_ticks=5) raw 평균으로 초기화 (fixup 15a)
//                   → 잡음 σ √N 감소된 평균값 prime → 시작 직후 EMA 곡선 부자연 transient 회피
//     · prime 의도 = 시작 시점만 (EMA=0 워밍업 lag 차단). T 변경 시점 무관 (EMA 이미 정상값).
//     · T 변경 시 EMA 보존 (fixup 15e) — 자연 수렴 (alpha 0.05, τ=20s, ~60s)
//       raw buf reset (직전 T 잔재 회피)
//     · 학생 학습 = 두 곡선 만남 = 정성적 평형
//
//   ── rate 카드 third cell — 응축/증발 비율 (mock 학습 단서, fixup 11) ──
//     · ratio = condEMA / evapEMA, 텍스트 + zone 색 분기
//     · zone (zero/low/mid/eq/over), 1.0 도달 시 녹색 (eq) → 평형 인지
//
//   ── 평형 자동 감지 (fixup 15d — hysteresis 4-state, mock 활성) ──
//     · 4 상태: "none" / "near" / "reached" / "exited"
//     · 진입 zone [0.9, 1.1] holdSec=10초 → "reached" + _everReachedEquilibrium=true
//     · 도달 후 이탈 zone [0.85, 1.15] 안 = "reached" 유지 (hysteresis 잡음 보호)
//     · 이탈 zone 외 시 "exited" + _everReachedEquilibrium=false → 재도달 시 hold 다시
//     · 시뮬 헤더 배지 + rate 그래프 ★ + 비율 zone 색 모두 _equilibriumState 기반 동기화
//     · 직전 fixup 13 단일 metric ratio 0.9~1.1 / 5초 hold sticky 평형 폐기 (이탈 추적 부재)
//     · P_internal 변화율 평형 판정 폐기 (fixup 8~9), 진단용 _lastRelChange 보존
//     · equilibrium_change_threshold / equilibrium_warmup_sec 보존 (real 모드 재사용 의도)
//
//   ── setTemperature reset (fixup 10) ──
//     · _emaPrimed = false, _pressureSmoothedPrev = null 추가
//     · T 변경 시 evap 곡선 lag / relChange jump 회피
//
// 폐기 (fixup 누적 1~15f):
//   · KE 결정적 게이트 + 1초 동기 재샘플 (fixup 3)
//   · sliding window 60초 (fixup 6, 누적으로 변경)
//   · evap_rate_per_particle_per_sec (fixup 4, Boltzmann 으로 대체)
//   · pressure_to_evap_calibration (fixup 8, 시뮬 P 정량 정합 시도 폐기)
//   · 평형 P 카드 / 측정점 표 / P-T 그래프 학생 가시 (fixup 8)
//   · 평형 ★ + 평형도 % 학생 가시 (fixup 9, 정공법 완성)
//   · liquid_jitter_amp_px config + lattice amp/phase 필드 + update() 분기 (fixup 10)
//     (2026-11-27 재결정: 격자 열진동 부활 — liquid_jitter_fraction × surface_jitter_amp_px × √(T/T_ref))
//   · vapor-card-ratio 큰 카드 + ratio 막대 + 1.0 marker + axis labels (fixup 10 → 11 폐기)
//     ratio 자체는 rate 카드 third cell 로 이식 (텍스트 + zone 색)
//   · vapor-eq-percent DOM (fixup 9 hidden 상태였음, fixup 11 third cell 자체 비율로 교체 → 완전 폐기)
//   · 시뮬 캔버스 아래 T 슬라이더 + 프리셋 버튼 (fixup 12, 우측 카드 통합으로 이동)
//   · vapor-card-pvap (fixup 12, vapor-card-tp 안 P 영역으로 통합)
//   · T 셀렉트 (fixup 12 → 11+12 integrated, number input 으로 교체 — 학생 임의 T 직접 입력)
//   · 시작 직후 EMA prime 잡음 박힘 (fixup 9 부작용 → fixup 14 워밍업 + fixup 15a N tick 평균으로 해소)
//   · 화살표 매칭 logic 일체 폐기 (fixup 11 / 15a v1~v3 누적 시도 → v4 회귀, 매칭 로직 자체 폐기)
//   · _processFlashMatching 함수 + update() 호출 (redo v2/v3, redo v4 폐기)
//   · fading_flashes 큐 (redo v3, redo v4 폐기 — this.flashes 단일 큐)
//   · setTemperature 안 누적 화살표 fade 이동 (redo v3, redo v4 폐기 — T 변경 시 화살표 손대지 X)
//   · params.flash_arrow_match_cancel_fade_sec (15a v1) / match_min_hold_sec (v2) /
//     match_fade_sec / max_cap_per_dir / t_change_fade_sec (v3, v4 모두 폐기)
//   · fixup 13 sticky 평형 (단일 ratio band + 5초 hold, 이탈 추적 X) — fixup 15d 폐기
//   · equilibriumStartIdx 필드 (fixup 13, fixup 15d 폐기 — _equilibriumHoldStart ms 로 의미 이전)
//   · DOM data-state="yes"/"no" / data-zone "zero"/"low"/"mid"/"eq"/"over" (fixup 11~13)
//     fixup 15d 폐기 → 4 분기 (reached/exit/near/none) 통일
//   · setTemperature 안 EMA reset (fixup 10 + 15a, T 변경 시 prime 다시 의도)
//     fixup 15e 폐기 — 그래프 0 폭락 (mapY null) + spike 결함. EMA 보존으로 자연 수렴.
//     prime 의도 재정의: 시작 시점만 (EMA=0 워밍업 lag 차단), T 변경 무관.
//   · T+P 카드 P_vap mock placeholder 표시 (fixup 8/12, 사이드바 측정 모드 토글과 중복)
//     fixup 15f 폐기 — P 영역 vapor-real-only wrap → mock 단계 hidden, real 단계 자동 부활.
//     min-height 280 → 200, 카드 column gap 10 → 12 (UI 균형).
//     카드 헤더 "온도 / 증기압 (센서 영역)" → "센서 영역" (mock/real 양쪽 정합).
//
// 추가 (fixup 15g — UI 균형 다층, JS 로직 변동 X / HTML+CSS 만):
//   · 학습 목표 카드 신설 (Johnstone 3수준: 거시/입자/기호) — 상단 가로 행 위 3열 그리드.
//     의도: 학생이 페이지 진입 즉시 "무엇을 관찰해야 하는가" 인지 → 3 영역 (시뮬/카드/측정점)
//          관찰 행위에 의미 부여. mock 단계 빈 공간 (P 영역 hidden / 측정점 영역 hidden) 시각 보강.
//   · vapor-layout-v2 max-width 1400px + margin 0 auto — 1920+ 데스크톱 우측 회색 여백 차단.
//     배제: 100% width (회색 잉여) / 1600px+ (laptop 균형 손상).
//   · 시뮬 placeholder 강화 (icon + 본문 + hint 다층) — 시작 전 단계도 페이지 의도 전달.
//   · 분자 수 카드 footer "분자 수 = 동적 평형의 양적 지표" — 학습 단서 명시.
//   · 측정점 영역 placeholder padding 36 → 14 px (~140 → ~80px) — mock 단계 영역 비중 축소.
//
// 추가 (fixup 15h — 시뮬 중심 단순화, JS DOM dict / readout 정리 + HTML+CSS 대규모 재편):
//   · 사이드바 (.vapor-control-narrow 200px aside) 폐기 → 위쪽 가로 영역 (.vapor-top-control) 변신.
//     2 row layout: Row 1 = 실험 설정 (V_flask / V_liquid / 액체 / 시작·리셋 / 1입자≈X mmol),
//                  Row 2 = 측정 모드 (mock / WS / real / Vernier 4 button + help-text inline).
//     DOM ID 보존 (vFlaskSel / vLiquidIn / liquidTypeSel / btnStart / btnReset / mmolSpan
//                  / .vapor-mode-btn 4개) → JS 핸들러 변경 X.
//   · 시뮬 캔버스 표시 800 → 1100 (CSS scaling 1.375×). 모델 좌표 800×480 보존
//     (params.json canvas_width_px/canvas_height_px 무변동, 입자/격자/화살표 모두 좌표 그대로).
//     vapor-canvas-container max-width 800 → 1100, aspect-ratio 800/480 유지.
//     anti-alias 영향만 미세, 모델 retuning X.
//   · vapor-layout-v2 max-width 1400 → 1500 (canvas 1100 표시 수용).
//   · vapor-cards-region width 280 → 320 (가독성 ↑, 시뮬 660 정합).
//   · 카드 min-height: tp 200 → 300 (5 프리셋 + 입력 row + 가드 노트 여유),
//                    rate 220 → 340 (rate canvas 140 + readouts + note 여유).
//     컬럼 합산 = 300 + 12 + 340 = 652 ≈ 시뮬 660 정합.
//   · 시뮬 영역 (.vapor-sim-region) flex 0 0 824px → flex 1 1 auto + max-width 1124px
//     (사이드바 폐기 자리 활용, canvas 1100 + padding 24).
//
// 폐기 (fixup 15g 신규 → 15h 번복, 의사결정 reversal 패턴 — 논문 1차 자료 가치):
//   · 학습 목표 카드 (15g 신규: Johnstone 3수준 거시/입자/기호) — 15h 폐기.
//     사유: 시뮬 자체가 Johnstone 3수준 학습 단서를 충분히 제공 (입자 시각화 = 입자 수준,
//          비율 카드 = 기호 수준, 시뮬 자체 = 거시 수준) → 텍스트 중복.
//          시뮬 width ↑ 가 학습 가치에 직접 효과, 학습 목표 카드 자리 = 시뮬 자리.
//   · 분자 수 카드 (.vapor-card-counter, 표면/기체/액체 격자 3 row + 15g footer note) — 15h 폐기.
//     사유: rate 카드 + 평형 배지로 학생 인지 충분. 정량 표시 자체가 "시뮬 = 미시 가시화"
//          철학과 약간 충돌 (입자 수 = 정량 학습 단서). 시뮬 단순화 우선.
//     JS 정리: main.js dom dict 3 항목 (surfaceCount / gasCount / latticeCount) + readout
//             update + reset 모두 폐기. world.gasCount getter (vapor.js) 보존 (디버그 예비).
//   · vapor-control-narrow 사이드바 + .vapor-section + .vapor-field 등 사이드바 전용 CSS 일괄 폐기.
//   · .vapor-info-row 폐기 (사이드바 보조 정보 패널, .vapor-top-info 가 대체).
//   · .vapor-mode-toggle grid 2x2 → flex row (4 button 가로 정렬, 위쪽 가로 영역 정합).
//
// 추가 (fixup 15j — P 영역 부활 + 측정 기능 활성, 단일 측정값 모드별 source 분기 철학 회복):
//   · T+P 카드 P 영역 (.vapor-tp-pressure) vapor-real-only + hidden 속성 일괄 제거 → mock 모드 즉시 활성.
//     안 placeholder (vapor-tp-pressure-mock 아이콘+text+hint) 제거 / vapor-tp-pressure-real wrap 단순화.
//     이론값 메타 (vapor-pressure-theoretical) DOM 제거 — 단일 측정값 표시.
//     구분선 (.vapor-tp-divider) 의 vapor-real-only + hidden 제거 → 항상 표시.
//     신규 단순 구조: section-label + pvap-big + pressure-bar-wrap + pvap-meta (도달 시각만).
//   · measurement-region 안 .vapor-mock-placeholder-wide 통째 제거 → 측정 표 + 버튼 + P-T 그래프 즉시 활성.
//     기존 .vapor-real-only hidden wrap 제거 (mock 모드 활성 == real 모드 인프라 즉시 사용).
//   · 측정 표 thead 안 "이론 (kPa)" 컬럼 제거 (사용자 의도 정합: 시뮬일 때는 시뮬값만).
//     5 컬럼: # / T (°C) / P_vap (kPa) / 도달 (s) / 삭제. main.js renderMeasurementTable 정합 갱신.
//   · main.js readout: dom.pressureTheor 호출 폐기. dom.eqReachTime 포맷 "분/초" 화 (정량 인지 ↑).
//     measurementPoints 데이터 안 pt.Ptheor 보존 — P-T 그래프 회색 점선 (이론 곡선) 시각 비교용.
//   · world.pressureKPa getter (vapor.js:305) — 기존 코드 0 변동.
//     P 계산: total × ghostVisibleRatio × pressure_per_visible_gas_kPa = (가스+ghost) × 0.4 × 0.06.
//     mock 모드 입자 수 기반 자연 발생 양. real 모드 (Phase 6.3+) 진입 시 실측 변수로 자동 전환 디자인.
//   · recordEquilibrium / drawPTGraph (main.js 기존 구현) — hidden wrap 제거만으로 즉시 활성.
//     평형 도달 시 [기록] 버튼 자동 활성 (world.equilibriumReached === true 트리거, 15d 정합).
//
// 폐기 (의사결정 3단계 reversal — 논문 1차 자료 가치):
//   · fixup 15f P 영역 mock hidden (15c 사용자 비판 "딱딱 비어보이는" 해소 시도)
//   · fixup 15h hidden 유지 (시뮬 중심 단순화 흐름 정합 판단)
//   · fixup 15j 부활 (사용자 의도 "시뮬일 때는 시뮬값", 단일 측정값 모드별 source 분기 철학 회복)
//   3단계 reversal 패턴 자체가 본 프로젝트 정공법 회귀 의사결정 기록 가치 (논문 방법론 1차 자료).
//   사용자 명시: "이론값 시뮬값 나누지말고 시뮬일때는 시뮬값이 나오는거고 실제 실험할때는 실험값이 나오는거고"
//   → 단일 DOM, source 만 모드별 분기 (mock=world.pressureKPa / real=센서 실측, Phase 6.3+).
//
// 추가 (fixup 15k — 시뮬 시각 확대, 사용자 비판 "빈 공간 많은데" 해소):
//   · CSS scaling 1.375× → 1.625× (max-width 1500→1700, canvas-container 1100→1300).
//     모델 좌표 800×480 보존 (p5 internal 변경 X). cards-region 320 → 340.
//   · params.json ghost_gas_visible_ratio 0.4 → 0.7 (visible 입자 1.75× ↑).
//     T=25 평형 visible 53→93 / T=65 평형 417→730. sparse 인상 직접 ↓.
//   · params.json pressure_per_visible_gas_kPa 0.06 → 0.034 (P 정합 보존, 비례 조정).
//     world.pressureKPa = (visible+ghost) × ratio × k → (×) × 0.7 × 0.034 ≈ (×) × 0.024
//     ≈ 직전 (×) × 0.4 × 0.06 → P 값 직전과 거의 동일.
//   · 카드 min-height: tp 300→360 (P 영역 부활 height 흡수), card 기본 340→400.
//     카드 합산 360 + 12 + 400 = 772 ≈ 시뮬 ~780 정합.
//   · 트레이드오프: ghost 통계 √visible_ratio 잡음 흡수 효과 일부 손실
//     (√0.4≈0.63 → √0.7≈0.84, ghost 의존도 ↓). 학습 가치 (시각 밀도 ↑) 우선.
//   · regression 점검: rate EMA raw evap 1.75× ↑ (T=25 0.53/s → 0.93/s) — y축 자동 스케일 OK.
//                     평형 검출 (15d) ratio 기반, 입자 비율 변경 무관. 측정 기능 (15j) 영향 X.
//
// 추가 (fixup 15l — 여백 ↓ + rate 그래프 정렬 + 시뮬↔카드 height 정합, CSS only / JS 0 변동):
//   · max-width 1700 → 1900 (시뮬 좌우 여백 ~150 → ~20~40px 적정 도달).
//   · #vapor-rate-canvas max-width 256 폐기 → 100% (카드 폭 자동 채움, 좌측 치우침 해소).
//     drawVaporRateGraph2D 함수 W / H 인자 응답 → JS 0 변동 (canvas attr 256×140 보존,
//     CSS scaling ~1.22× 시각 정합). resizeObserver / 동적 attr 변경 X (단순).
//   · .vapor-card 기본 min-height 400 → 408 (카드 합산 360+12+408=780 ≈ 시뮬 box height 정확 정합).
//     사용자 비판: "시뮬 box vs cards-region height 미세 어긋남 → 시뮬 박스 끝 좌측 회색 여백" 해소.
//
// 추가 (fixup 15m — height 정합 옵션 C flex stretch + V_gas 칸 + 보조 정보 이동):
//   · 15l 정합 시도 (rate min-height 408) → 검증 실패 (실제 시뮬-region outer ~836 vs 카드 합산 780,
//     ~56px 어긋남). 사용자 보고 ~100~150px 어긋남 → 15m 옵션 C 구조적 정합.
//   · .vapor-top-row align-items flex-start → stretch (cards-region 자동 height 정합).
//     .vapor-card-tp flex 0 0 auto + min-height 360 보존 (5 프리셋 + 입력 + P 영역 정합).
//     .vapor-card-rate flex 1 1 auto + min-height 0 (cards-region 내 남은 height 자동 흡수).
//     → viewport-independent 구조적 정합 (1366 laptop / 1920 desktop / resize 모두 자동).
//   · V_gas 칸 form 변경: 가드 노트 "OK — V_gas = 200 mL" 텍스트 형태 → readonly input + 자동 채워짐.
//     vapor.html top-control Row 1 액체 부피 다음 신규 .vapor-top-field (input readonly tabindex=-1).
//     main.js validate(): error 시 vGasInput.value = "—" + 가드 메시지, OK 시 vGasInput.value = (vFlask-vLiquid)
//     + 가드 메시지 빈. CSS readonly 시각 (회색 배경).
//   · 보조 정보 (1 입자 ≈ X mmol) 위치 이동: top-control Row 1 우측 끝 .vapor-top-info 폐기.
//     시뮬 헤더 (.vapor-sim-header) 안 elapsed time 옆 inline (.vapor-sim-mmol-info 신규).
//     #vapor-mmol-per-particle ID 보존 → main.js 갱신 호출 site 0 변동.
//     학습 단서 정합 (시뮬 시작 직후 자연 인지) + top-control 너비 부담 ↓.
//
// 추가 (fixup 15n — 학생 평형 결정 메커니즘, 5-state machine, 시뮬 자동 → 학생 확정 분리):
//   · 사용자 비판: "평형도 감지하고 본인이 평형 결정하지말고, 평형에 도달한 것으로 보인다 평형 상태로
//                    지정? 정의? 뭐 하겠는지 물어보고" → 시뮬 자동 판정 폐기, 학생 결정 메커니즘 도입.
//   · 본 프로젝트 정공법 회귀: 측정 = 학생 결정 활동 (dual-layer = 시뮬 가시화 + 측정 활동 학생 발견).
//   · 4-state (none/near/reached/exited, 15d) → 5-state (none/near/detected/confirmed/exited, 15n).
//   · "detected" = 시뮬 hold 10초 자동 충족 (학생 확정 대기 상태).
//     "confirmed" = 학생 [평형 확정] 클릭 결정 (idx + reachedAtSec 이 시점에 set, 측정점 추가 트리거).
//   · 신규 method confirmEquilibrium() — detected 시점에 호출 가능, confirmed=true + idx + reachedAtSec set.
//     이미 confirmed 시 재호출 차단 (중복 측정점 방지).
//   · 신규 getter: equilibriumDetected / equilibriumConfirmed.
//     legacy alias: equilibriumReached → confirmed (drawVaporRateGraph2D ★ gate / main.js
//                  recordEquilibrium guard 등 backward compat 보존).
//   · hysteresis logic 변경:
//     - 미감지 / detected 후 이탈: 진입 band hold 충족 → state="detected" + _equilibriumDetected=true.
//                                    idx / reachedAtSec 는 confirm 시점에 set (여기서 X).
//     - detected 상태 + 이탈 zone 외: state="exited", _equilibriumDetected=false (재감지 가능),
//                                       _equilibriumConfirmed = X (애초에 confirmed X).
//     - confirmed 상태 + 이탈 zone 안: state="confirmed" (학생 결정 sticky 유지).
//     - confirmed 상태 + 이탈 zone 외: state="exited", confirmed/idx/reachedAtSec 보존 (★ 보존, 학생
//                                       결정 = historical record). T 변경 시만 reset.
//   · setTemperature reset: detected + confirmed + idx + reachedAtSec + _everReachedEquilibrium 모두 초기화.
//     T 변경 = 새 실험 조건 → 새 평형 도달 시 다시 [확정] 필요.
//   · main.js [평형 확정] 버튼 click handler: world.confirmEquilibrium() + recordEquilibrium() 통합 호출.
//     200ms readout: btnRecord.disabled = !equilibriumDetected || equilibriumConfirmed.
//     5-state 배지 분기: detected (옅은 녹 #dcfce7) / confirmed (진한 녹 #86efac + bold) 분리.
//
// 추가 (fixup 15o — T 잠금 확장 + 가스 입자 색 단일화, 사용자 비판 2건 단순 fix ~17줄):
//   · main.js dom.tPresets click handler — applyTemperature 자동 호출 폐기.
//     사용자 비판 "실험 중 온도 변경할 때 확인 안 눌러도 온도가 변해버린다" 직접 해소.
//     기존 흐름: 프리셋 클릭 → tInput.value 설정 + applyTemperature 자동 호출 (즉시 적용).
//     신규: 프리셋 클릭 = tInput.value 설정 + is-dirty class 추가 만. 학생 [입력] 클릭 또는
//          Enter 명시 확정 시 applyTemperature 호출 (pre-start / post-start 단일 메커니즘 통일).
//     tConfirmed flag 그대로 (분리 / 신규 flag 신설 X).
//   · drawMolecules 가스 입자 루프 KE 매핑 폐기 → 단일 색 cfg.gas_color (= #60a5fa, blue-400).
//     사용자 비판 "기체 입자 색깔 1가지 색으로, 물보다 약간 연한 색" 직접 해소.
//     액체 #1E40AF (blue-800) 보다 연한 파랑, 회색 배경 위 가시성 OK, 형광 노랑 lerp 자연.
//     params.json: gas_color 신규 키. color_KE_slow / fast / min / max 표면 입자 KE 매핑용으로 보존.
//     형광 노랑 birth flash (1.5s hold + 0.5s fade) / glow blur + stroke 보존.
//     vaporColorFromKE 함수 보존 (표면 입자에서만 사용).
//     가스 루프 안 KE 계산 (0.5×v²/ssq) + vaporColorFromKE 호출 폐기 → 단순화.
//
// 추가 (fixup 15q — 평형 배지 + [확정] 버튼 rate 카드 이동, 학습 흐름 정합, HTML+CSS only):
//   · 사용자 비판 2건:
//     - "평형 확정 버튼이 여기(rate 카드 영역) 있어야 할 것 같아"
//     - "이 메시지(평형 배지)도 속도 그래프 아래에 있어야 하고"
//   · 학습 흐름 정합: rate 그래프 두 선 만남 시각 단서 → 배지 색 변화 → [확정] 클릭 → 측정점 자동 추가.
//     인지 (rate 그래프) ↔ 액션 (확정) ↔ 결과 (배지 ★) 한 영역 통합.
//   · vapor.html .vapor-sim-header 안 #vapor-equilibrium-badge 제거 → .vapor-card-rate 안 그래프 직속 아래
//     신규 .vapor-rate-eq-row (배지 + [⊕ 평형 확정] 버튼 row) 추가.
//   · vapor.html measurement-region .vapor-measure-header 에서 #vapor-btn-record 제거 → [측정점 초기화] 단독.
//   · main.js: dom dict / click handler / disabled 조건 (15n) 모두 ID 보존, 0 변동.
//   · style.css: .vapor-rate-eq-row { flex space-between, 배지 + 버튼 } 추가.
//                .vapor-sim-mmol-info margin-left auto (배지 폐기 후 우측 정렬).
//   · 시뮬 헤더: 좌 ⏱ 경과 + 우 mmol 양측 정렬 (justify-content: space-between).
//
// 추가 (fixup 15r — rate 카드 배지+버튼 readouts 아래 이동 + spacing 균형, HTML+CSS only):
//   · 사용자 비판: "버튼과 알림 버튼(배지)을 숫자(readouts) 아래에 위치해주고 균형 있게 좀 떨어트려 놓고"
//   · vapor.html DOM 순서 (옵션 A — 자연):
//     15q: h4 → canvas → eq-row (배지+버튼) → readouts → note
//     15r: h4 → canvas → readouts → eq-row (배지+버튼) → note
//   · 학습 흐름 재정합: rate 그래프 시각 단서 → readouts 정량 확인 → 배지 색 변화 → [확정] 클릭.
//   · style.css spacing 균형: .vapor-rate-eq-row margin 8px → margin-top 16 + margin-bottom 12,
//                              gap 8 → 12, 버튼 padding 4×10 → 5×14, font 11 → 12 (CC 자율 균형값).
//
// 추가 (fixup 15p — 가스 입자 수 부활, T+P 카드 P 영역 하단 inline meta, 별도 카드 X):
//   · 사용자 비판: "압력 아래 빈 공간에 아까 삭제했던 입자 수 정보 여기 넣으면 되겠다"
//   · 의사결정 3단계 reversal:
//     - fixup 15g: 분자 수 카드 (.vapor-card-counter) 신규 (3 row: surface / gas / lattice + counts-note)
//     - fixup 15h: 분자 수 카드 통째 폐기 (시뮬 중심 단순화 흐름) + dom dict 3 항목 + readout 폐기
//     - fixup 15p: 가스 입자 수만 부활 (T+P 카드 P 영역 하단 inline, 별도 카드 X, surface/lattice 부활 X)
//   · 부활 위치: fixup 15m flex stretch + 15p P 영역 하단 inline → 빈 공간 자연 활용 (T+P 카드 height 자동).
//   · 학습 단서: 가스 입자 수 = 증기 압력 직접 source (정량 인지 보강). pressureKPa = total × ratio × k 식에서
//                 visible 입자 수가 학생에게 가시 정량값.
//   · vapor.html .vapor-pvap-particles 신규 (.vapor-pvap-meta 아래) + #vapor-gas-count strong.
//   · main.js dom dict gasCount 부활 + 200ms readout (world.gasParticles.length) + reset "—".
//   · style.css .vapor-pvap-particles small text + strong tabular-nums.
//   · world.gasCount getter (vapor.js, 15h 폐기 시 보존됨) 사용 가능 단 main.js 직접 world.gasParticles.length 호출.
//
// 추가 (fixup 15s — P 영역 그래픽화, 좌 SVG 압력계 + 우 LCD 시계 + 입자 막대, 시각 풍부 + Johnstone 통합):
//   · 사용자 비판: "뭔가 너무 비어보이는데 그래픽 써가면서 풍부하게"
//   · 사용자 명시: "입자 수와 압력을 동그란 아날로그 압력계로... 도달 시간은 전자시계 형태"
//   · Johnstone 3수준 통합 시각화: 시뮬 (입자 가시화) = 미시 / 측정 도구 (압력계 + 시계) = 거시 /
//                                    rate 그래프 + 비율 = 기호.
//   · vapor.html .vapor-tp-pressure 통째 교체:
//     - 폐기: .vapor-pvap-big / .vapor-pressure-bar-wrap / .vapor-pressure-bar / .vapor-pvap-meta /
//             .vapor-pvap-particles (15p 신규 → 15s 우측 영역으로 통합 이동).
//     - 신규: .vapor-tp-pressure-body (flex row 55:45) → .vapor-tp-pressure-left (SVG gauge) +
//             .vapor-tp-pressure-right (clock + particles).
//   · SVG 반원 압력계 (viewBox 200×120, 중심 pivot 100,105, arc radius 85):
//     - 배경 호 (회색 트랙) + 4 눈금 라벨 (0/10/20/30 kPa) + 바늘 + 중앙 큰 숫자.
//     - 바늘 동적 갱신: angle = (P/30)×180 - 90 clamp ±90° (CSS transform: rotate).
//     - 색: 호 #e2e8f0 / 바늘 #dc2626 (전통 압력계 정합) / pivot #1e293b / 라벨 #64748b.
//   · LCD 풍 전자시계 (어두운 배경 #0f172a + LED 진한 녹 #86efac + text-shadow 글로우):
//     - 형식 "MM:SS" padStart (예: "01:25"), 미도달 "—:—".
//     - monospace 폰트 + tabular-nums + 글자 spacing + 라벨 작은 대문자.
//   · 입자 수 막대 (정적 max 1000):
//     - 라벨 "가스 입자 N 개" (strong tabular-nums) + 막대 width = (n/1000)×100% clamp.
//     - 색 gradient #93c5fd → #60a5fa (가스 색 정합, 15o 단일 색).
//     - 정적 max 사유: 동적 max = visual jitter (입자 ↑↓ 시 막대 비례 흔들림) → 학습 가치 ↓.
//                      정적 1000 = T=65 평형 ~730 < 1000 안전 marg + 학생 T별 채움 시각 인지.
//   · main.js dom dict 변동: gaugeNeedle / particlesBar 신규, pressureBar 폐기.
//                            200ms readout: 바늘 angle + 시계 MM:SS + 막대 width 갱신.
//                            reset: 바늘 -90° + 시계 "—:—" + 막대 0% 정합.
//   · 768 미만 모바일 반응형: .vapor-tp-pressure-body flex-direction column (압력계 위 / 시계+막대 아래).
//   · 정공법 정합: 시각만 풍부, 데이터 source 그대로 (world.pressureKPa, world.equilibriumReachedAtSec,
//                  world.gasParticles.length). 모드 분기 (mock/real, 15j) 영향 X.
//
// docs/17 §6 참조.
// =============================================================

const VAPOR_DT_CAP = 0.05;
// 한 frame 을 나눠 돌리는 최대 횟수 (2026-11-28). 아래 vaporFrameSteps 참조.
const VAPOR_MAX_SUBSTEPS = 4;
const VAPOR_MARGIN_PX = 12;

// 한 frame 에 흐른 벽시계 시간(초) → world.update 에 차례로 넘길 dt 목록 (각 ≤ VAPOR_DT_CAP, 최대 VAPOR_MAX_SUBSTEPS 개, 같은 크기).
// 이유 (2026-11-28, tools/e2e-smoke/perf-probe.cjs 측정): 전에는 frame 마다 update(min(Δt, 0.05)) 한 번이라 20 fps 아래에서는
//   넘는 시간을 버려 시뮬레이션 시간이 벽시계보다 늦게 흘렀다 (CPU 6× 늦추기: 65 °C 10 fps → 0.50 배, 45 °C → 0.67 배).
//   평형 판정(1 s tick·판정 대기 20 s·유지 10 s)·'확정 시각'은 벽시계라, 그만큼 감지가 늦고(41 → 54–62 s) 덜 평형인 때
//   감지되어 확정 P 가 기준 표보다 낮았다(−0.8 → −2.3 ~ −4.0 %). 확정 시각·증발/응축 '/s' 도 기기마다 달라졌다.
//   이제 frame 을 0.05 s 이하 조각으로 나눠 돌려 5 fps 까지는 시뮬레이션 시간 = 벽시계.
// 20 fps 이상(Δt ≤ 0.05 s)이면 [Δt] 하나 = 예전과 같음. 상한(4 × 0.05 = 0.2 s)보다 긴 frame(탭 전환에서 돌아올 때 등)은
// 넘는 시간을 예전처럼 버린다 (한꺼번에 따라잡지 않음). Δt 가 수가 아니거나 0 이하면 [0] (예전 update(NaN·0) 과 같음).
function vaporFrameSteps(frameDtSec) {
    if (!Number.isFinite(frameDtSec) || frameDtSec <= 0) return [0];
    const total = Math.min(frameDtSec, VAPOR_DT_CAP * VAPOR_MAX_SUBSTEPS);
    const n = Math.max(1, Math.ceil(total / VAPOR_DT_CAP - 1e-9));
    return Array.from({ length: n }, () => total / n);
}

// frame 하나 진행 (mountVaporSketch 의 p.draw 가 부름 — 시험도 이 함수로, 2026-11-28). frameDtSec = 지난 frame 뒤 벽시계 시간(초).
// vaporFrameSteps 조각마다 world.update 하고, 돌리지 못한 시간 (Δt − Σ조각 — 0.2 s 넘는 frame: 약 5 fps 아래,
// 숨긴 탭·가려진 창에서 돌아올 때) 은 world.shiftWallClock 으로 평형 판정·경과 시계에서 뺀다.
// 조각보다 먼저 빼야 이 frame 의 판정 (1 s tick·판정 대기·유지) 이 뺀 뒤의 시계를 본다. 반환: 돌린 시뮬레이션 시간(초).
function vaporAdvanceFrame(world, frameDtSec) {
    const steps = vaporFrameSteps(frameDtSec);
    let ran = 0;
    for (const dt of steps) ran += dt;
    const droppedSec = Number.isFinite(frameDtSec) ? frameDtSec - ran : 0;
    if (droppedSec > 1e-9) world.shiftWallClock(droppedSec * 1000);   // (조각 합의 부동소수 오차 ~1e-17 은 무시)
    for (const dt of steps) world.update(dt);
    return ran;
}
const VAPOR_KELVIN = 273.15;
// followTemperature (센서 모드 — 센서 압력으로 계산한 플라스크 속 온도를 따라감, 2026-12-11): 이보다 작은 변화는 무시.
// 센서 잡음(0.05 °C 안팎)마다 속력을 다시 맞추지 않게. 무시한 변화는 쌓여서 이 값을 넘을 때 한꺼번에 반영됨.
const VAPOR_FOLLOW_MIN_DT_C = 0.05;

// ── 이론 p_vap 보간 (실측 표 기반) ──
// 표 범위 밖은 null (이론값 없음). 이전엔 양 끝값으로 고정해 0 °C 에 25 °C 값(3.17 kPa),
// 90 °C 에 70 °C 값을 '이론값'으로 내보냈고 그 값이 AI 튜터 맥락에도 들어갔음.
// 눈금 사이 = ln P 가 1/T(K) 에 직선 (Clausius–Clapeyron 꼴, 2026-12-11). 표의 점에서는 표 값 그대로.
// 그 전에는 P 를 T 에 직선으로 이었는데, P(T) 가 아래로 볼록해서 눈금 가운데에서 값이 0.7–1.2 % 크게 나왔다
// (예: 43 °C 8.71 → 8.64 kPa, 22.5 °C 2.755 → 2.727 kPa — 물의 실제 값 8.65·2.73 에 가까워짐).
// 실측에서 수조 온도는 눈금(5 °C 간격)에 딱 맞지 않으므로, 그 차이가 '측정값이 기준보다 낮다'로 보이던 것을 없앰.
function vaporInterpolatePvap(table, T_celsius) {
    if (!Array.isArray(table) || table.length === 0) return null;
    if (!Number.isFinite(T_celsius)) return null;
    if (T_celsius < table[0][0] || T_celsius > table[table.length - 1][0]) return null;
    for (let i = 0; i < table.length - 1; i++) {
        const [T0, P0] = table[i];
        const [T1, P1] = table[i + 1];
        if (T_celsius >= T0 && T_celsius <= T1) {
            if (T_celsius === T0) return P0;                       // 표의 점 = 표 값 그대로 (exp(log P) 의 끝자리 오차 없이)
            if (T_celsius === T1) return P1;
            if (!(P0 > 0) || !(P1 > 0)) {                          // ln 을 쓸 수 없는 표 (0 이하 값) — 직선
                const t = (T_celsius - T0) / (T1 - T0);
                return P0 + t * (P1 - P0);
            }
            const x0 = 1 / (T0 + VAPOR_KELVIN), x1 = 1 / (T1 + VAPOR_KELVIN), x = 1 / (T_celsius + VAPOR_KELVIN);
            const t = (x - x0) / (x1 - x0);
            return Math.exp(Math.log(P0) + t * (Math.log(P1) - Math.log(P0)));
        }
    }
    return null;
}

// ── 포화 증기 압력 P_sat(T) — 시뮬 증발 속도를 정하는 값 (2026-11-27) ──
// 표 범위 안 = vaporInterpolatePvap 와 같은 값 (기준 표 정합).
// 표 범위 밖 (화면 입력은 0–100 °C, 표는 0–70 °C) = 가까운 끝 구간 두 점을 지나는 Clausius–Clapeyron 직선
// ln P = A − B/T 로 외삽 (70 → 100 °C 외삽값 ≈ 102 kPa, 실제 101.3 kPa). 시뮬 구동에만 쓰고,
// 화면·튜터의 '기준 표 값'(theoreticalPVap_kPa) 은 계속 표 범위 밖에서 null.
function vaporSaturationPressureKPa(table, T_celsius) {
    const inTable = vaporInterpolatePvap(table, T_celsius);
    if (inTable != null) return inTable;
    if (!Array.isArray(table) || table.length < 2 || !Number.isFinite(T_celsius)) return null;
    const below = T_celsius < table[0][0];
    const a = below ? table[0] : table[table.length - 2];
    const b = below ? table[1] : table[table.length - 1];
    const Ta = a[0] + VAPOR_KELVIN, Tb = b[0] + VAPOR_KELVIN, T = T_celsius + VAPOR_KELVIN;
    if (!(a[1] > 0 && b[1] > 0) || !(T > 0) || Ta === Tb) return null;
    const B = Math.log(b[1] / a[1]) / (1 / Ta - 1 / Tb);   // = ΔH_vap / R (K)
    return b[1] * Math.exp(-B * (1 / T - 1 / Tb));
}

// ── 난수 표본 (모두 Math.random 사용 — 시험에서 시드 고정 가능) ──
// 표준 정규 분포 (Box–Muller)
function vaporSampleGaussian() {
    const u1 = Math.random() || 1e-12;
    const u2 = Math.random();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// 액체 표면에서 나오는 분자의 속도 (2D 유출 분포 = flux-weighted 맥스웰–볼츠만, 2026-11-27).
//   표면에 수직(위) 성분 |v_y| ~ Rayleigh(σ): 빠른 분자일수록 단위 시간에 표면을 더 많이 지나가므로 v_y 가중
//   표면에 나란한 성분 v_x ~ N(0, σ²)
// 이 분포로 내보내고 응축 확률이 속도와 무관하면, 상자 안 기체 전체는 정확히 온도 T 의 2D MB 분포가 된다
// (상세 균형: 평형에서 '표면을 떠나는 분자 흐름' = '표면에 닿아 붙는 분자 흐름', 속도 분포까지 같음).
// σ = √(kT/m) → 평균 속력 v̄ = σ√(π/2) ∝ √T.
function vaporSampleEffusionVelocity(sigma) {
    return {
        vx: sigma * vaporSampleGaussian(),
        vy: -sigma * Math.sqrt(-2 * Math.log(1 - Math.random())),   // 화면 좌표: 위 = −y
    };
}

// 푸아송 난수 (Knuth 곱셈법, λ 가 크면 25 씩 나눠 합산 — 평균·분산 정확)
function vaporSamplePoisson(lambda) {
    if (!(lambda > 0)) return 0;
    let k = 0;
    let rest = lambda;
    while (rest > 0) {
        const lam = Math.min(rest, 25);
        rest -= lam;
        const L = Math.exp(-lam);
        let p = Math.random();
        while (p > L) {
            k++;
            p *= Math.random();
        }
    }
    return k;
}

class VaporWorld {
    constructor(cfg, vFlaskMl, vLiquidMl, liquidType) {
        this.cfg = cfg;
        this.canvasW = cfg.canvas_width_px;
        this.canvasH = cfg.canvas_height_px;
        this.vFlaskMl = vFlaskMl;
        this.vLiquidMl = vLiquidMl;
        this.liquidType = liquidType || "water";

        // ── T 상태 ──
        this.T_celsius = cfg.T_default_celsius ?? 25.0;
        this.T_ref_K = (cfg.reference_T_celsius ?? 25.0) + VAPOR_KELVIN;

        // ── 캔버스 = 시뮬 영역 전체 (rate 그래프는 별도 우측 카드 canvas 로 이동) ──
        this.box = {
            x: VAPOR_MARGIN_PX,
            y: VAPOR_MARGIN_PX,
            w: this.canvasW - 2 * VAPOR_MARGIN_PX,
            h: this.canvasH - 2 * VAPOR_MARGIN_PX,
        };

        const ratio = vLiquidMl / vFlaskMl;
        const liquidH = this.box.h * ratio;
        this.liquidTopY = this.box.y + this.box.h - liquidH;

        // ── 기체 비행 경계 (입자 중심 기준) ──
        // 바닥 = 액체 표면 판정선 (이전 '_evalCondensation 의 liquidTopY − 5' 와 같은 선, 반지름 4 기준).
        // H = 기체가 표면과 천장 사이를 오가는 높이 — 압력(밀도)·평형 입자 수·도달 시간 식의 H.
        const gr = cfg.gas_particle_radius_px ?? 4;
        this.gasRadius = gr;
        this._gasLeft = this.box.x + gr;
        this._gasRight = this.box.x + this.box.w - gr;
        this._gasTop = this.box.y + gr;
        this._gasFloor = this.liquidTopY - gr - 1;
        this._gasH = Math.max(1, this._gasFloor - this._gasTop);
        // 기준 기하 (V_flask_default·V_liquid_default) 의 H — 압력 = 기체 '밀도' × kT (기본 화면에서 H_ref/H = 1)
        const refRatio = (cfg.V_liquid_default_mL ?? 50) / (cfg.V_flask_default_mL ?? 250);
        this._gasHRef = Math.max(1, (this.box.y + this.box.h * (1 - refRatio) - gr - 1) - this._gasTop);

        const r = cfg.molecule_radius_px ?? 4;
        this.r = r;
        const cellSize = 2 * r;
        const cols = Math.max(1, Math.floor(this.box.w / cellSize));

        const totalRows = Math.max(1, Math.floor(liquidH / cellSize));
        const liquidRows = Math.max(0, totalRows - 1);
        const surfaceRowIdx = liquidRows;

        // ── Liquid lattice (격자 자리 고정 + 열진동, 2026-11-27) ──
        // 자리(x0, y0) 는 그대로, 위치만 작은 2D 진동 (진폭 ∝ √T, _applyTemperatureState).
        // 입자마다 위상·진동수(0.7–1.3 Hz)를 달리해 격자 전체가 한꺼번에 출렁이지 않게 함.
        this.liquidLattice = [];
        for (let cy = 0; cy < liquidRows; cy++) {
            for (let cx = 0; cx < cols; cx++) {
                const x0 = this.box.x + (cx + 0.5) * cellSize;
                const y0 = this.box.y + this.box.h - (cy + 0.5) * cellSize;
                this.liquidLattice.push({
                    x0, y0, x: x0, y: y0,
                    phx: Math.random() * Math.PI * 2,
                    phy: Math.random() * Math.PI * 2,
                    wx: 2 * Math.PI * (0.7 + 0.6 * Math.random()),
                    wy: 2 * Math.PI * (0.7 + 0.6 * Math.random()),
                });
            }
        }

        // ── SurfaceParticle (좌우 진동 — 액체와 같은 색, 증발 사건과는 독립. 운동 에너지 색은 2026-12-12 폐기) ──
        this.surfaceParticles = [];
        for (let cx = 0; cx < cols; cx++) {
            const x0 = this.box.x + (cx + 0.5) * cellSize;
            const y0 = this.box.y + this.box.h - (surfaceRowIdx + 0.5) * cellSize;
            this.surfaceParticles.push(this._makeSurfaceParticle(x0, y0));
        }

        // ── Gas (시작 0, 증발만으로 생성) ──
        this.gasParticles = [];
        // 응축 포획 확률 s — 표면에 닿은 분자가 액체에 붙을 확률 (속도와 무관, 나머지는 탄성 반사)
        this.stickingCoefficient = Math.min(1, Math.max(0.01, cfg.condensation_sticking_coefficient ?? 0.85));

        // ── Ghost (보일 패턴 — 통계 안정성, 렌더 X) ──
        // 증발 사건마다 visible_ratio ρ 로 가시/ghost 분기. ghost 도 같은 물리 (MB 생성·탄성 반사·포획 확률 s),
        // 위치로 찾는 충돌 대신 같은 탄성 충돌 규칙을 무작위 짝에 적용 (_collideGhostGas).
        // 압력·rate 통계 = (가시 + ghost) × ρ = 가시 등가 → 잡음 ∝ 1/√(N_vis/ρ).
        // 표면 사건 자리 수 N_s = 가시 표면 + ghost 표면 (ghost_surface_count) — 증발 사건률 식의 N_s.
        this.ghostVisibleRatio = Math.min(1, Math.max(1e-3, cfg.ghost_gas_visible_ratio ?? 0.05));
        // 표면 사건 표시 비율 q (2026-12-11, event_mark_fraction) — 가시 증발·응축 사건 가운데 표시
        //   (막 나온 노란 입자, 응축한 분홍 자리) 를 붙이는 비율. 동시에 보이는 표시 수 = 사건률 × 표시 시간이라
        //   전부 표시하면 55 °C 위에서 표면이 화살표 벽·분홍 띠가 됐음 (65 °C 측정: 화살표 약 145·분홍 약 140·노란 입자 약 100 개.
        //   화살표는 2026-12-12 폐기 — 맨 위).
        //   · 모든 온도에서 같은 비율 → 표시 수는 그대로 사건률에 비례 (뜨거울수록 표시가 많음)
        //   · 증발·응축에 같은 비율 → 평형에서 노란 입자·분홍 자리 수가 같음
        //   · 입자 수·압력·증발/응축 속도(숫자·그래프)는 표시와 무관 — 모든 사건을 그대로 셈
        //   · 난수를 쓰지 않고 사건마다 q 를 더해 1 을 넘을 때 표시 → 물리 난수열이 q 와 무관 (같은 시드 = 같은 궤적)
        //   키가 없으면 1 (전부 표시, 2026-11-28 동결본과 같음). 처음 사건은 표시되게 1 − q 에서 시작.
        this.eventMarkFraction = Math.min(1, Math.max(0, Number(cfg.event_mark_fraction ?? 1)));
        if (!Number.isFinite(this.eventMarkFraction)) this.eventMarkFraction = 1;
        this._evapMarkAcc = 1 - this.eventMarkFraction;
        this._condMarkAcc = 1 - this.eventMarkFraction;
        this.ghostSurfaceCount = Math.max(0, Math.round(cfg.ghost_surface_count ?? 800));
        this.ghostGasParticles = [];
        this._ghostEvapWin = 0;
        this._ghostCondWin = 0;

        // ── 응축한 자리 표시 (분홍 점, mark_hold_sec + mark_fade_sec — drawCondenseHighlights).
        //    화살표 큐 (this.flashes, fixup 15a redo v4) 는 2026-12-12 폐기 ──
        this.condenseHighlights = [];

        // 시뮬 경과 시간 (학교 실험 정합 표시용)
        // performance.now() 기준 시각들은 시뮬레이션이 돌지 못한 시간만큼 shiftWallClock 이 뒤로 미룸 (2026-11-28)
        this.startT = performance.now();
        this._conditionChangedAt = this.startT;   // 시작·온도 변경 시각 (평형 판정 대기 기준)
        this._lastUpdateT = this.startT;          // 마지막 update 시각 — 경과 시간은 여기까지 셈 (elapsedSec, 2026-11-28)

        // 사건 누적
        this._evapWin = 0;
        this._condWin = 0;
        this._lastStatsT = performance.now();

        // 3초 raw rate 평활 버퍼 (rate_calc_window_sec)
        this._rateRawEvapBuf = [];
        this._rateRawCondBuf = [];

        // ── Rate 추적 (학습 핵심) ──
        this.rateHistory = [];          // {evap_raw, cond_raw, evap_ema, cond_ema, gas_eq (수증기 입자 수 가시 등가, 2026-12-12)}
        this.evapEMA = null;            // fixup 14: 워밍업 동안 null
        this.condEMA = null;
        this._emaPrimed = false;        // fixup 9: 첫 정상 tick 에 EMA prime (워밍업 lag 차단)
        this._ratePrimeBuf = null;      // fixup 15a: 첫 N tick raw 누적 → 평균 prime (잡음 prime 회피)
        // 평형 hysteresis 5-state (fixup 15d 4-state → fixup 15n 5-state, 학생 결정 분리)
        // state: "none" / "near" / "detected" (시뮬 hold 충족 자동) / "confirmed" (학생 [확정] 클릭) / "exited"
        this._equilibriumState = "none";
        this._equilibriumDetected = false;        // hold 10초 충족 = true (자동 감지)
        this._equilibriumConfirmed = false;       // 학생 [확정] 클릭 = true (학습 결정, 측정점 추가 트리거)
        this.equilibriumIdx = null;               // confirmed 시점에 set (rate ★ vertical line)
        this._equilibriumReachedAtSec = null;     // confirmed 시점에 set (도달 시각 표시)
        this._everReachedEquilibrium = false;     // boolean — 현재 detected 상태 (이탈 후 재감지 가능 위해 false)
        this._equilibriumHoldStart = null;        // 진입 zone hold 시작 시각 (performance.now ms)
        this._pressureSmoothed = 0;
        this._pressureSmoothedPrev = null;
        this._lastRelChange = 1.0;

        // mmol 계산
        this.N_total = this.liquidLattice.length + this.surfaceParticles.length;

        // 온도에 따라 정해지는 값 (σ, 진동 진폭, P_sat, 증발 사건률)
        this._applyTemperatureState();
    }

    // ── 외부 노출용 게터 (vapor-app.js DOM 갱신, real 모드 진입 시 사용 — 2026-11-27 구조 정리 6단계 전 main.js) ──
    // 압력 = 이상 기체 P = N·k_B·T / V (2D: V → 기체 영역 넓이 W·H, W 고정).
    //   P = (가시 + ghost) × ρ × k × (T/T_ref) × (H_ref/H)
    //   k = pressure_per_visible_gas_kPa: 기준 온도·기본 부피에서 가시 1 입자(등가)가 내는 압력.
    //   평형에서 P = P_sat(T) 가 되도록 증발 사건률을 정함 (evapRatePerParticlePerSec 유도 참조).
    //   H 로 나누므로 '개수'가 아니라 '밀도'에 비례 — 증기 압력은 액체·플라스크 부피와 무관 (세기 성질, docs/17 β).
    get pressureKPa() {
        const k = this.cfg.pressure_per_visible_gas_kPa ?? 0.034;
        const total = this.gasParticles.length + this.ghostGasParticles.length;
        return total * this.ghostVisibleRatio * k * this._theta * (this._gasHRef / this._gasH);
    }
    get pressureBarPct() {
        const max = this.cfg.pressure_gauge_max_kPa ?? 30;
        return Math.min(100, (this.pressureKPa / max) * 100);
    }
    get surfaceCount() { return this.surfaceParticles.length; }
    get gasCount() { return this.gasParticles.length; }
    get ghostGasCount() { return this.ghostGasParticles.length; }
    // 화면에 적는 수증기 입자 수 (2026-12-24b) — '온도와 증기 압력' 카드의 '기체 입자 N 개'·막대와 튜터 맥락.
    // 수증기 입자 수 그래프의 오른쪽 위 숫자와 같은 수: 마지막 1 s 칸의 gas_eq = (가시 + ghost) × ρ 반올림. 첫 칸이 생기기 전 = null (둘 다 "—").
    // 전에는 그림에 그려진 입자만 셈 (gasParticles.length) — 그려진 입자끼리는 크기가 있어 서로 부딪치므로 붐빌수록 기체에
    // 적게 남아, 전체 입자로 셈하는 압력·그래프보다 적었음 (평형에서 45 °C 약 6 %, 65 °C 약 13 %).
    get gasCountShown() {
        const last = this.rateHistory[this.rateHistory.length - 1];
        return last && Number.isFinite(last.gas_eq) ? Math.round(last.gas_eq) : null;
    }
    // 경과 시간 = [실험 시작] 뒤 시뮬레이션이 돈 시간 (2026-11-28) — '확정 시각'·CSV 시뮬_평형도달_s·⏱ 표시·튜터 맥락.
    // 마지막 update 시각까지만 셈 (frame 사이나 rAF 가 멈춘 숨긴 탭 동안 늘지 않음), 돌지 못한 시간은 shiftWallClock 이 뺌.
    // 이전: 지금 벽시계 − startT (숨긴 탭·5 fps 아래에서 시뮬레이션이 멈춘 시간도 들어감).
    get elapsedSec() { return (this._lastUpdateT - this.startT) / 1000; }
    get elapsedFormatted() {
        const sec = Math.max(0, Math.floor(this.elapsedSec));
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        return `${m}분 ${String(s).padStart(2, "0")}초`;
    }
    // 진단용 (2026-11-27): 시뮬을 움직이는 포화 증기 압력 (표 밖은 외삽), 기체 속도 척도, 평형 시간 상수
    get saturationPressureKPa() { return this._pSat; }
    get gasSigmaPxPerSec() { return this._sigma; }                       // 속도 성분 표준편차 σ ∝ √T
    get gasMeanSpeedPxPerSec() { return this._sigma * Math.sqrt(Math.PI / 2); }   // 2D MB 평균 속력 v̄
    // 기체 수 N 이 평형값으로 다가가는 시간 상수 τ = 1/(s·f) = π·H/(s·v̄) (가시 입자 충돌·속도 분포 꼬리 무시)
    get relaxationTimeSec() {
        return Math.PI * this._gasH / (this.stickingCoefficient * this.gasMeanSpeedPxPerSec);
    }

    // 온도에 따라 정해지는 값 갱신 (생성자·setTemperature)
    _applyTemperatureState() {
        const cfg = this.cfg;
        const theta = (this.T_celsius + VAPOR_KELVIN) / this.T_ref_K;   // T/T_ref (절대 온도 비)
        this._theta = theta;
        this._sigma = (cfg.gas_mb_sigma_px_per_s ?? 110) * Math.sqrt(theta);
        // 열진동 진폭 ∝ √T (조화 진동자 등분배: ½·k·A² ~ k_B·T) — 기준 온도에서 surface_jitter_amp_px
        const amp = (cfg.surface_jitter_amp_px ?? 2) * Math.sqrt(theta);
        this._surfaceJitterPx = amp;
        this._latticeJitterPx = amp * (cfg.liquid_jitter_fraction ?? 0.5);
        const tbl = cfg.liquids?.[this.liquidType]?.p_vap_table_celsius_to_kpa;
        this._pSat = vaporSaturationPressureKPa(tbl, this.T_celsius);
        this._evapRate = this._computeEvapRate();
    }

    // 표면 입자 1개당 증발 사건률 r_e(T) [/s] — Hertz–Knudsen (2026-11-27 재결정, 이전 Boltzmann factor 대체)
    //   유도 (2D 상자, 폭 W 고정, 기체 = 온도 T 의 2D MB):
    //     ① 한 분자가 액체 표면을 치는 빈도  f = ⟨|v_y|⟩/(2H) = v̄/(π·H)   (⟨|v_y|⟩ = σ√(2/π), v̄ = σ√(π/2))
    //     ② 응축 속도 = s·f·N,  증발 속도 = r_e·N_s  →  평형 N_eq = r_e·N_s/(s·f) = r_e·N_s·π·H/(s·v̄)
    //     ③ P_eq = N_eq·ρ·k·θ·(H_ref/H) = r_e·N_s·π·ρ·k·θ·H_ref/(s·v̄)   — H 가 지워짐 (세기 성질)
    //     ④ P_eq = P_sat(T) (기준 표) 로 두면  r_e = P_sat·s·v̄ / (π·N_s·ρ·k·θ·H_ref)
    //   v̄ ∝ √T, θ ∝ T 이므로 r_e ∝ s·P_sat(T)/√T — 증발 플럭스 J = s·P_sat/√(2π·m·k_B·T) (Hertz–Knudsen).
    //   → "증발 속도는 온도가 높을수록 빨라지며, 그 크기는 실측 포화 증기 압력과 맞도록 정했다."
    //   s 는 평형 압력에 영향 없음 (r_e 에 s 가 곱해져 상쇄) — 평형까지 걸리는 시간(τ)만 바꿈.
    _computeEvapRate() {
        const Psat = this._pSat;
        if (!(Psat > 0)) return 0;
        const k = this.cfg.pressure_per_visible_gas_kPa ?? 0.034;
        const Ns = this.surfaceParticles.length + this.ghostSurfaceCount;
        const vbar = this._sigma * Math.sqrt(Math.PI / 2);
        return Psat * this.stickingCoefficient * vbar /
            (Math.PI * Math.max(1, Ns) * this.ghostVisibleRatio * k * this._theta * this._gasHRef);
    }

    // T 변경 (시뮬 리셋 X — 입자 그대로, 새 plateau 자연 도달)
    setTemperature(T_celsius) {
        const T = Number(T_celsius);
        if (!Number.isFinite(T) || T + VAPOR_KELVIN <= 0) return;
        // 열평형 가정 (2026-11-27): 수조가 플라스크 속 기체를 곧바로 새 온도로 맞춘다고 보고,
        // 모든 기체 분자(가시 + ghost) 속도를 √(T_new/T_old) 배 — MB 분포 모양 유지, 평균 KE ∝ T.
        // 그 순간 압력은 T_new/T_old 배 (같은 N, P ∝ N·T), 이후 증발·응축으로 새 평형 N 에 다가감.
        const scale = Math.sqrt((T + VAPOR_KELVIN) / (this.T_celsius + VAPOR_KELVIN));
        this.T_celsius = T;
        if (scale !== 1) {
            for (const g of this.gasParticles) { g.vx *= scale; g.vy *= scale; }
            for (const g of this.ghostGasParticles) { g.vx *= scale; g.vy *= scale; }
        }
        this._applyTemperatureState();
        this._conditionChangedAt = performance.now();
        // 평형 5-state reset (fixup 15n, T 변경 = 새 실험 조건 → detected + confirmed 모두 초기화)
        this._equilibriumState = "none";
        this._equilibriumDetected = false;
        this._equilibriumConfirmed = false;
        this.equilibriumIdx = null;
        this._equilibriumReachedAtSec = null;
        this._everReachedEquilibrium = false;
        this._equilibriumHoldStart = null;
        // fixup 15e: EMA 보존 (자연 수렴) — 시작 시점 prime 의도 (워밍업 lag 차단) 와
        // T 변경 시점 무관. 직전 EMA 가 rate_ema_alpha 로 새 raw 향해 점진 수렴 → 그래프 0 폭락 / spike 회피.
        // 폐기: _emaPrimed / _ratePrimeBuf / evapEMA / condEMA reset (fixup 10 + 15a 재결정)
        // raw buf reset — 직전 T 잡음 잔재 회피 (3초 rolling buf 새 T 만 채움)
        this._rateRawEvapBuf = [];
        this._rateRawCondBuf = [];
        // fixup 10: relChange 점프 차단 (이전 T P 잔재 X)
        this._pressureSmoothedPrev = null;
        // pressure EMA 자체는 그대로 — 새 plateau 도달까지 자연 추적
    }

    // 온도를 조금씩 따라가기 (센서 모드, 2026-12-11) — 앱이 약 2 Hz 로 '센서 압력으로 계산한 플라스크 속 온도'를 넘김.
    // setTemperature 와 같은 물리 (기체 속력 × √(T_new/T_old), 온도에 따른 값 갱신) 이지만
    // 평형 판정 상태·판정 대기 시각·증발/응결 속도 버퍼는 건드리지 않는다 — 매번 지우면 온도가 천천히 오르는 동안
    // 속도 곡선이 끊기고 판정이 영영 다시 시작됨. |ΔT| < VAPOR_FOLLOW_MIN_DT_C 는 무시 (잡음).
    // 반환: 반영했으면 true. setTemperature 의 뜻(시뮬레이션 모드의 '새 실험 조건')은 그대로.
    followTemperature(T_celsius) {
        const T = Number(T_celsius);
        if (!Number.isFinite(T) || T + VAPOR_KELVIN <= 0) return false;
        if (Math.abs(T - this.T_celsius) < VAPOR_FOLLOW_MIN_DT_C) return false;
        const scale = Math.sqrt((T + VAPOR_KELVIN) / (this.T_celsius + VAPOR_KELVIN));
        this.T_celsius = T;
        for (const g of this.gasParticles) { g.vx *= scale; g.vy *= scale; }
        for (const g of this.ghostGasParticles) { g.vx *= scale; g.vy *= scale; }
        this._applyTemperatureState();
        return true;
    }

    // 표면 입자 1개당 증발 사건률 [/s] (vapor-app.js 콘솔 로그에서 사용). 2026-11-27: Hertz–Knudsen 값 (위 유도).
    evapRatePerParticlePerSec() {
        return this._evapRate;
    }

    // 이론 p_vap (현재 T 와 액체 종류 기반 표 보간)
    get theoreticalPVap_kPa() {
        const tbl = this.cfg.liquids?.[this.liquidType]?.p_vap_table_celsius_to_kpa;
        return vaporInterpolatePvap(tbl, this.T_celsius);
    }

    // 평형도 % — ratio 기반 (fixup 13, 평형 판정 통일과 동일 metric)
    // 1.0 일 때 100%, ratio band 외 일수록 감소. 보존 (real 모드 재사용 가능).
    get equilibriumPercent() {
        if (this.evapEMA == null || this.evapEMA <= 0.05) return 0;
        const ratio = this.condEMA / this.evapEMA;
        const dist = Math.abs(ratio - 1.0);
        const band = Math.max(
            (this.cfg.equilibrium_ratio_max ?? 1.1) - 1.0,
            1.0 - (this.cfg.equilibrium_ratio_min ?? 0.9)
        );
        return Math.max(0, Math.min(100, (1 - dist / band) * 100));
    }

    // 평형 도달 시간 (학생 [확정] 시점 기록 — fixup 15n 학생 결정)
    get equilibriumReachedAtSec() {
        return this._equilibriumReachedAtSec ?? null;
    }
    // fixup 15n — 5-state getter (학생 결정 메커니즘)
    get equilibriumDetected() { return this._equilibriumDetected; }
    get equilibriumConfirmed() { return this._equilibriumConfirmed; }
    // legacy alias — drawVaporRateGraph2D ★ gate / vapor-app.js recordEquilibrium guard 등 backward compat.
    // 의미 = "학생 결정한 평형 시점" (confirmed=true, idx + reachedAtSec 모두 set 된 시점).
    get equilibriumReached() { return this._equilibriumConfirmed; }

    // 학생 [평형 확정] 클릭 핸들러 (fixup 15n).
    // 시뮬 detected 상태 (hold 10초 자동 충족) 일 때만 확정 가능.
    // 클릭 시: state="confirmed" + idx + reachedAtSec set → ★ 표시 + 측정점 추가 트리거.
    confirmEquilibrium() {
        if (!this._equilibriumDetected) return false;
        if (this._equilibriumConfirmed) return false;  // 이미 확정 시 재클릭 차단
        this._equilibriumState = "confirmed";
        this._equilibriumConfirmed = true;
        this.equilibriumIdx = this.rateHistory.length - 1;
        this._equilibriumReachedAtSec = this.elapsedSec;
        return true;
    }

    _makeSurfaceParticle(x0, y0) {
        return {
            x0, y0,
            x: x0, y: y0,
            phase: Math.random() * Math.PI * 2,
        };
    }

    // 시뮬레이션이 돌지 않은 벽시계 시간 ms 만큼 performance.now() 기준 시각을 모두 뒤로 미룸 (2026-11-28 — vaporAdvanceFrame 이 부름).
    // 이유: 0.2 s 넘게 걸린 frame (약 5 fps 아래·숨긴 탭·가려진 창에서 돌아올 때) 은 넘는 시간을 버리는데 (vaporFrameSteps),
    //   평형 판정 (1 s tick·판정 대기 equilibrium_warmup_sec·유지 equilibrium_hold_sec) 과 '확정 시각' 은 벽시계로 재어
    //   그동안에도 흘렀음 → 돌아온 직후 판정 대기·유지가 이미 채워져 덜 평형인 상태에서 감지될 수 있었고, 첫 tick 의
    //   증발/응축 '/s' 는 사건 수를 빈 시간까지 나눠 거의 0 이 됐음. 기준 시각을 버린 만큼 미루면 이 시간들이 모두
    //   '시뮬레이션이 돈 시간' 이 됨 (확정 시각·CSV 시뮬_평형도달_s 포함).
    // 미루는 것: startT·_lastUpdateT (경과·확정 시각), _conditionChangedAt (판정 대기), _equilibriumHoldStart (유지 — 시작했을 때만),
    //   _lastStatsT (1 s tick), 그리기 시각 (노란 입자·분홍 자리 표시 — 사건 빈도와 같은 시간으로 보이게).
    // 0 이하·수가 아닌 값은 무시. (frame 사이에 setTemperature 로 바뀐 _conditionChangedAt 도 같은 양을 미뤄, 5 fps 아래에서는
    //   판정 대기가 최대 한 frame 만큼 길어질 수 있음 — 늦어지는 쪽이라 그대로 둠)
    shiftWallClock(ms) {
        const d = Number(ms);
        if (!Number.isFinite(d) || d <= 0) return;
        this.startT += d;
        this._lastUpdateT += d;
        if (this._conditionChangedAt != null) this._conditionChangedAt += d;
        if (this._equilibriumHoldStart != null) this._equilibriumHoldStart += d;
        this._lastStatsT += d;
        for (const g of this.gasParticles) if (g.birth_time != null) g.birth_time += d;
        for (const c of this.condenseHighlights) c.t_start += d;
    }

    update(dt) {
        const cap = Number.isFinite(dt) ? Math.max(0, Math.min(dt, VAPOR_DT_CAP)) : 0;
        const nowMs = performance.now();
        this._lastUpdateT = nowMs;
        const tSec = nowMs / 1000;

        // 1) 액체 격자 열진동 + 표면 입자 진동
        this._updateLiquidVisual(tSec);

        // 2) 증발 — 표면 전체 사건 수 ~ Poisson(r_e·N_s·dt), 사건마다 ρ 로 가시/ghost 분기
        this._evaporate(cap);

        // 3) 기체 자유 비행 + 벽·천장 탄성 반사
        this._updateGas(cap);

        // 4) 응축 — 표면에 닿은 분자: 확률 s 로 응축, 아니면 탄성 반사
        //    (충돌보다 먼저: 표면을 넘은 분자가 같은 frame 의 충돌로 방향만 바뀌어 판정을 건너뛰지 않게)
        this._evalCondensation();

        // 5) 분자끼리 탄성 충돌 (가시 = 위치 격자로 실제 접촉, ghost = 같은 규칙을 무작위 짝에 ghost_collision_rate_per_s 로)
        this._collideVisibleGas();
        this._collideGhostGas(cap);

        // 6) 매 frame P_internal EMA (평형 검출용 잡음 흡수)
        const P_alpha = this.cfg.p_internal_ema_alpha ?? 0.05;
        this._pressureSmoothed = P_alpha * this.pressureKPa + (1 - P_alpha) * this._pressureSmoothed;

        // 7) 매 1초: rate 샘플 + stats log
        this._maybeTickRateAndLog();
    }

    _updateLiquidVisual(tSec) {
        // 액체 격자 — 자리 고정 + 열진동 (2026-11-27, 진폭 ∝ √T)
        const aL = this._latticeJitterPx;
        if (aL > 0) {
            for (const m of this.liquidLattice) {
                m.x = m.x0 + aL * Math.cos(m.wx * tSec + m.phx);
                m.y = m.y0 + aL * Math.sin(m.wy * tSec + m.phy);
            }
        }
        // 표면 입자 — 좌우 진동 (진폭 ∝ √T). 운동 에너지 색 (시각 KE random walk) 은 2026-12-12 폐기 — 맨 위
        const aS = this._surfaceJitterPx;
        for (const sp of this.surfaceParticles) {
            sp.x = sp.x0 + aS * Math.cos(2 * Math.PI * tSec + sp.phase);
        }
    }

    // 이번 가시 사건에 표시(노란 입자·분홍 자리)를 붙일지 — 누적값에 q 를 더해 1 을 넘으면 표시하고 1 을 뺌
    // (q = 0.4 → 5 사건에 2 번, 고르게). accKey = "_evapMarkAcc" | "_condMarkAcc" (증발·응축 따로 셈).
    _takeMark(accKey) {
        const q = this.eventMarkFraction;
        if (q >= 1) return true;
        if (q <= 0) return false;
        const v = this[accKey] + q;
        if (v >= 1 - 1e-9) {
            this[accKey] = v - 1;
            return true;
        }
        this[accKey] = v;
        return false;
    }

    // 증발 — 표면 사건 자리 N_s 개가 각각 사건률 r_e 의 독립 Poisson 과정 = 전체 Poisson(r_e·N_s·dt).
    // (이전: 매 frame 880 자리마다 Bernoulli 게이트 — 같은 과정, dt 가 크면 사건 수가 조금 모자랐음)
    _evaporate(dt) {
        const nSurf = this.surfaceParticles.length;
        const lambda = this._evapRate * (nSurf + this.ghostSurfaceCount) * dt;
        const n = vaporSamplePoisson(lambda);
        for (let i = 0; i < n; i++) {
            if (nSurf > 0 && Math.random() < this.ghostVisibleRatio) {
                this._spawnGasFromSurface(Math.floor(Math.random() * nSurf));   // 가시 — 표면 입자 자리에서
            } else {
                this._spawnGasGhost();
            }
        }
    }

    // Ghost 가스 spawn (렌더 X, flash X, birth_time X) — 가시와 같은 유출 MB 분포
    _spawnGasGhost() {
        const { vx, vy } = vaporSampleEffusionVelocity(this._sigma);
        const x = this._gasLeft + Math.random() * (this._gasRight - this._gasLeft);
        this.ghostGasParticles.push({ x, y: this._gasFloor, vx, vy });
        this._ghostEvapWin++;
    }

    // 가시 Gas spawn — 표면 입자 자리에서 유출 MB 분포로 (2026-11-27: 이전 [gas_spawn_KE_min, max] 균등·T 무관)
    // 떠난 자리는 액체 속 다른 분자가 채운 것으로 보고 표면 입자를 새로 만듦 (색·위상 새로).
    // 표시(노란 입자 = birth_time)는 사건의 event_mark_fraction 만 — 나머지는 birth_time null (보통 색으로 나옴).
    _spawnGasFromSurface(idx) {
        const sp = this.surfaceParticles[idx];
        const { vx, vy } = vaporSampleEffusionVelocity(this._sigma);
        const marked = this._takeMark("_evapMarkAcc");
        this.gasParticles.push({
            x: sp.x, y: sp.y - this.gasRadius - 1,
            vx, vy,
            birth_time: marked ? performance.now() : null,
        });
        this._evapWin++;
        this.surfaceParticles[idx] = this._makeSurfaceParticle(sp.x0, sp.y0);
    }

    // 기체 운동 (2026-11-27): 감속·중력·천장 KE 손실 폐기 → 등속 직선 운동 + 벽·천장 탄성(거울) 반사.
    // 반사는 넘어간 거리만큼 되접음 (위치 clamp 로 비행 거리를 잃지 않게) — 운동 에너지 정확 보존.
    _updateGas(dt) {
        const left = this._gasLeft, right = this._gasRight, top = this._gasTop;
        const move = (arr) => {
            for (let i = 0, n = arr.length; i < n; i++) {
                const g = arr[i];
                g.x += g.vx * dt;
                g.y += g.vy * dt;
                if (g.x < left) {
                    g.x = 2 * left - g.x;
                    if (g.vx < 0) g.vx = -g.vx;
                } else if (g.x > right) {
                    g.x = 2 * right - g.x;
                    if (g.vx > 0) g.vx = -g.vx;
                }
                if (g.y < top) {
                    g.y = 2 * top - g.y;
                    if (g.vy < 0) g.vy = -g.vy;
                }
                // 바닥(액체 표면) 은 _evalCondensation 에서 처리
            }
        };
        move(this.gasParticles);
        move(this.ghostGasParticles);
    }

    // ghost 끼리의 충돌 — 가시 입자와 같은 2D hard disk 탄성 충돌 규칙을 확률적으로 적용 (DSMC 의 NTC 방식, 2026-11-27).
    // ghost 는 위치로 이웃을 찾지 않으므로 무작위 짝을 고르고, 입자당 평균 충돌 빈도 = ghost_collision_rate_per_s
    // (채택 확률 ∝ 상대 속력 |g|, 충돌 변수 b 균일) — 운동량·운동 에너지 보존.
    // 이유: 충돌이 없으면 거의 수평으로 나는 ghost 가 표면에 거의 닿지 않아 수십 분 남는 '느린 꼬리' 가 생기고,
    //       압력이 평형값의 마지막 몇 % 를 아주 느리게 따라감 (시험: 25 °C 150–300 s 평균이 표보다 −3 %).
    //       충돌로 속도 방향이 섞이면 시간 상수 τ 로 다가감. 평형 값(MB 분포·압력)은 충돌 빈도와 무관.
    // 빈도를 가시 입자의 실제 충돌 빈도(밀도 비례, 65 °C 약 4/s, 100 °C 약 16/s) 로 두지 않은 이유:
    //       frame 마다 '이동 → 표면 판정 → 충돌' 을 나눠 처리하는 오차가 frame 당 충돌 확률에 비례해 압력을
    //       키움 (시험: 100 °C 에서 +4 %, 빈도 4 배면 +15 %). 1/s (frame 당 2 %) 면 오차 < 0.5 %.
    _collideGhostGas(dt) {
        const gh = this.ghostGasParticles;
        const n = gh.length;
        if (n < 2 || !(dt > 0)) return;
        const nu = this.cfg.ghost_collision_rate_per_s ?? 1.0;
        if (!(nu > 0)) return;
        const gMax = 4 * this._sigma;
        // 후보 짝 수 = N·ν·(g_max/⟨|g|⟩)·dt/2, 채택 확률 |g|/g_max → 기대 충돌 수 = N·ν·dt/2 (짝마다 2 입자)
        // (⟨|g|⟩ = √π·σ: 2D MB 두 입자 상대 속력의 평균)
        const mean = n * nu * (gMax / (Math.sqrt(Math.PI) * this._sigma)) * dt / 2;
        let m = Math.floor(mean + Math.random());
        while (m-- > 0) {
            const i = Math.floor(Math.random() * n);
            let j = Math.floor(Math.random() * (n - 1));
            if (j >= i) j++;
            const a = gh[i], b = gh[j];
            const gx = b.vx - a.vx, gy = b.vy - a.vy;
            const g = Math.sqrt(gx * gx + gy * gy);
            if (!(g > 0) || Math.random() * gMax >= g) continue;
            // 중심선 n̂ = (−ĝ) 를 α 만큼 회전, sin α = b/d ~ U(−1, 1)
            const sinA = 2 * Math.random() - 1;
            const cosA = Math.sqrt(1 - sinA * sinA);
            const ux = -gx / g, uy = -gy / g;
            const nx = cosA * ux - sinA * uy, ny = sinA * ux + cosA * uy;
            const vn = gx * nx + gy * ny;   // < 0 (다가오는 중)
            a.vx += vn * nx; a.vy += vn * ny;
            b.vx -= vn * nx; b.vy -= vn * ny;
        }
    }

    // hard sphere 충돌 (등질량 탄성 impulse) — 가시 가스끼리 위치로 실제 접촉 판정 (ghost 는 _collideGhostGas).
    // 균일 격자 (칸 = 지름) 로 이웃 칸만 검사 → O(N) (이전 O(N²) 전수 검사와 같은 충돌 규칙).
    _collideVisibleGas() {
        const gas = this.gasParticles;
        const n = gas.length;
        if (n < 2) return;
        const minD = 2 * this.gasRadius;
        const minD2 = minD * minD;
        const bx = this.box.x, by = this.box.y;
        const cols = Math.max(1, Math.ceil(this.box.w / minD));
        const rows = Math.max(1, Math.ceil(this.box.h / minD));
        const nCells = cols * rows;
        if (!this._gridHead || this._gridHead.length !== nCells) this._gridHead = new Int32Array(nCells);
        if (!this._gridNext || this._gridNext.length < n) this._gridNext = new Int32Array(Math.max(256, 2 * n));
        const head = this._gridHead, next = this._gridNext;
        head.fill(-1);
        for (let i = 0; i < n; i++) {
            const g = gas[i];
            let cx = Math.floor((g.x - bx) / minD);
            let cy = Math.floor((g.y - by) / minD);
            if (cx < 0) cx = 0; else if (cx >= cols) cx = cols - 1;
            if (cy < 0) cy = 0; else if (cy >= rows) cy = rows - 1;
            const c = cy * cols + cx;
            next[i] = head[c];
            head[c] = i;
        }
        const collide = (a, b) => {
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const d2 = dx * dx + dy * dy;
            if (d2 >= minD2 || d2 <= 1e-9) return;
            const d = Math.sqrt(d2);
            const nx = dx / d, ny = dy / d;
            const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
            if (vn >= 0) return;   // 멀어지는 중
            a.vx += vn * nx; a.vy += vn * ny;
            b.vx -= vn * nx; b.vy -= vn * ny;
            const overlap = (minD - d) * 0.5;
            a.x -= nx * overlap; a.y -= ny * overlap;
            b.x += nx * overlap; b.y += ny * overlap;
        };
        for (let cy = 0; cy < rows; cy++) {
            for (let cx = 0; cx < cols; cx++) {
                const c = cy * cols + cx;
                for (let i = head[c]; i !== -1; i = next[i]) {
                    const a = gas[i];
                    for (let j = next[i]; j !== -1; j = next[j]) collide(a, gas[j]);          // 같은 칸
                    if (cx + 1 < cols) for (let j = head[c + 1]; j !== -1; j = next[j]) collide(a, gas[j]);
                    if (cy + 1 < rows) {
                        const c2 = c + cols;
                        if (cx > 0) for (let j = head[c2 - 1]; j !== -1; j = next[j]) collide(a, gas[j]);
                        for (let j = head[c2]; j !== -1; j = next[j]) collide(a, gas[j]);
                        if (cx + 1 < cols) for (let j = head[c2 + 1]; j !== -1; j = next[j]) collide(a, gas[j]);
                    }
                }
            }
        }
    }

    // 응축 (2026-11-27): 표면에 닿은 분자는 포획 확률 s 로 응축, 아니면 탄성 반사.
    // KE 문턱 (E_capture, '느린 분자만 응축') 폐기 — 문턱이 있으면 빠른 분자만 기체에 남아 기체가 T 보다
    // 뜨거운 분포가 되고, 감속 장치(천장 손실 등)가 있어야만 응축이 일어나는 구조였음 ('느려져서 액체가 된다' 오개념).
    // 속도와 무관한 s + 유출 MB 증발 = 상세 균형 → 평형 기체 = 온도 T 의 MB 분포.
    _evalCondensation() {
        const floor = this._gasFloor;
        const s = this.stickingCoefficient;
        const cellSize = 2 * this.r;

        // Visible 가스 — 응축한 자리 표시 (분홍, 제자리 압축, 순서 유지). 표시는 _takeMark 가 고른 사건만
        const gas = this.gasParticles;
        let w = 0;
        for (let i = 0; i < gas.length; i++) {
            const g = gas[i];
            if (g.vy > 0 && g.y >= floor) {
                if (Math.random() < s) {
                    this._condWin++;
                    if (this._takeMark("_condMarkAcc")) {   // 표시(분홍 자리)는 사건의 event_mark_fraction 만
                        const colIdx = Math.floor((g.x - this.box.x) / cellSize);
                        const sp = this.surfaceParticles[
                            Math.max(0, Math.min(this.surfaceParticles.length - 1, colIdx))
                        ];
                        if (sp) {
                            this.condenseHighlights.push({
                                x: sp.x0, y: sp.y0,
                                t_start: performance.now(),
                            });
                        }
                    }
                    continue;
                }
                g.y = 2 * floor - g.y;   // 응축하지 않은 분자 = 탄성 반사
                g.vy = -g.vy;
            }
            gas[w++] = g;
        }
        gas.length = w;

        // Ghost 가스 — 통계만 (flash X, marker X)
        const ghosts = this.ghostGasParticles;
        w = 0;
        for (let i = 0; i < ghosts.length; i++) {
            const g = ghosts[i];
            if (g.vy > 0 && g.y >= floor) {
                if (Math.random() < s) {
                    this._ghostCondWin++;
                    continue;
                }
                g.y = 2 * floor - g.y;
                g.vy = -g.vy;
            }
            ghosts[w++] = g;
        }
        ghosts.length = w;
    }

    _maybeTickRateAndLog() {
        const now = performance.now();
        const elapsed = now - this._lastStatsT;
        if (elapsed < 1000) return;
        const elapsedSec = elapsed / 1000;
        // 통계 결합 — visible + ghost 모두 포함, visible-equivalent 로 정규화 (× visibleRatio)
        // 잡음 √visibleRatio (≈0.32) 만큼 감소
        const totalEvap = this._evapWin + this._ghostEvapWin;
        const totalCond = this._condWin + this._ghostCondWin;
        const evap1s = totalEvap * this.ghostVisibleRatio / elapsedSec;
        const cond1s = totalCond * this.ghostVisibleRatio / elapsedSec;
        // 수증기 입자 수 (가시 등가 = (가시 + ghost) × ρ, 2026-12-12) — 아래 세 곳 모두 rateHistory 에 gas_eq 로 넣음 (워밍업 칸 포함).
        // 증발 − 응축 이 쌓인 결과라, 천천히 데울 때 두 속도 곡선이 겹쳐 보여도 이 수는 늚 (drawVaporCountGraph2D)
        const gasEq = Math.round((this.gasParticles.length + this.ghostGasParticles.length) * this.ghostVisibleRatio * 10) / 10;

        // 3초 rolling 평균 (rate_calc_window_sec) → 들쭉날쭉 평활
        const calcWin = Math.max(1, Math.round(this.cfg.rate_calc_window_sec ?? 3.0));
        this._rateRawEvapBuf.push(evap1s);
        this._rateRawCondBuf.push(cond1s);
        while (this._rateRawEvapBuf.length > calcWin) this._rateRawEvapBuf.shift();
        while (this._rateRawCondBuf.length > calcWin) this._rateRawCondBuf.shift();
        const evapRaw = this._rateRawEvapBuf.reduce((s, v) => s + v, 0) / this._rateRawEvapBuf.length;
        const condRaw = this._rateRawCondBuf.reduce((s, v) => s + v, 0) / this._rateRawCondBuf.length;

        // 워밍업 — 첫 W tick 폐기 (rate_warmup_ticks, 평균 시작 전 폐기, fixup 15a 의미 갱신)
        const warmupTicks = this.cfg.rate_warmup_ticks ?? 2;
        if (this.rateHistory.length < warmupTicks) {
            this.rateHistory.push({
                evap_raw: evapRaw, cond_raw: condRaw,
                evap_ema: null, cond_ema: null,
                gas_eq: gasEq,
            });
            this._evapWin = 0; this._condWin = 0;
            this._ghostEvapWin = 0; this._ghostCondWin = 0;
            this._lastStatsT = now;
            return;
        }

        // EMA prime — 첫 N tick raw 평균으로 초기화 (fixup 15a — 잡음 prime 회피)
        // 평균 누적 동안 EMA null, N 도달 시 평균값으로 prime + 통상 push 진행
        if (!this._emaPrimed) {
            const primeTicks = this.cfg.rate_ema_prime_avg_ticks ?? 5;
            if (!this._ratePrimeBuf) this._ratePrimeBuf = { evap: [], cond: [] };
            this._ratePrimeBuf.evap.push(evapRaw);
            this._ratePrimeBuf.cond.push(condRaw);

            if (this._ratePrimeBuf.evap.length < primeTicks) {
                // 누적 중 — EMA null 유지
                this.rateHistory.push({
                    evap_raw: evapRaw, cond_raw: condRaw,
                    evap_ema: null, cond_ema: null,
                    gas_eq: gasEq,
                });
                this._evapWin = 0; this._condWin = 0;
                this._ghostEvapWin = 0; this._ghostCondWin = 0;
                this._lastStatsT = now;
                return;
            }
            // N tick 도달 — 평균으로 prime
            const evapAvg = this._ratePrimeBuf.evap.reduce((s, v) => s + v, 0) / primeTicks;
            const condAvg = this._ratePrimeBuf.cond.reduce((s, v) => s + v, 0) / primeTicks;
            this.evapEMA = evapAvg;
            this.condEMA = condAvg;
            this._emaPrimed = true;
            this._ratePrimeBuf = null;
        } else {
            const alpha = this.cfg.rate_ema_alpha ?? 0.1;
            this.evapEMA = alpha * evapRaw + (1 - alpha) * this.evapEMA;
            this.condEMA = alpha * condRaw + (1 - alpha) * this.condEMA;
        }

        // 누적 (sliding window 폐기) — 시작부터 max_time_sec 까지 보관
        this.rateHistory.push({
            evap_raw: evapRaw,
            cond_raw: condRaw,
            evap_ema: this.evapEMA,
            cond_ema: this.condEMA,
            gas_eq: gasEq,
        });
        const maxTime = this.cfg.rate_graph_max_time_sec ?? 1800;
        while (this.rateHistory.length > maxTime) {
            this.rateHistory.shift();
            // index 무관 (eq line 은 max 도달 후에는 이미 한참 지난 시점이라 시각 영향 X)
        }

        // 평형 5-state (fixup 15n) — 진입 [0.9, 1.1] / 이탈 [0.85, 1.15] hysteresis 보존.
        // 5 상태: none / near / detected (시뮬 hold 자동) / confirmed (학생 결정) / exited.
        // detected → confirmed 는 학생 [확정] 클릭으로만 (confirmEquilibrium method).
        // confirmed = sticky (T 변경까지 학생 결정 보존). exit zone 외 시 state="exited" (★ 보존).
        // P_internal 변화율 보존 (real 모드 재사용 — 변경 X).
        const eqMin = this.cfg.equilibrium_ratio_min ?? 0.9;
        const eqMax = this.cfg.equilibrium_ratio_max ?? 1.1;
        const eqExitMin = this.cfg.equilibrium_exit_ratio_min ?? 0.85;
        const eqExitMax = this.cfg.equilibrium_exit_ratio_max ?? 1.15;
        const holdSec = this.cfg.equilibrium_hold_sec ?? 10;
        const ratio = (this.evapEMA != null && this.evapEMA > 0.05) ? (this.condEMA / this.evapEMA) : null;
        // 판정 대기 (2026-11-27): 시작·온도 변경 뒤 equilibrium_warmup_sec 동안은 hold 를 시작하지 않음.
        // 이유: T 변경 시 EMA 를 보존하므로 (fixup 15e) 작은 온도 변화(예: 60 → 65 °C) 에서는 비율이 진입 band 를
        //       한 번도 벗어나지 않아, hold 10 s 만 채우고 기체 수가 새 평형의 일부만 따라온 채 '감지' 되었음
        //       (시험: 그 순간 압력이 새 기준 표 값보다 −5 ~ −8 %). 대기 시간 ≈ 평형 시간 상수의 2 배.
        const warmupSec = this.cfg.equilibrium_warmup_sec ?? 20;
        const settled = (now - (this._conditionChangedAt ?? this.startT)) / 1000 >= warmupSec;

        // 진단용 P 변화율 보존 (real 모드 재사용)
        const dP = this._pressureSmoothed - (this._pressureSmoothedPrev ?? this._pressureSmoothed);
        this._lastRelChange = this._pressureSmoothed > 0.01
            ? Math.abs(dP) / this._pressureSmoothed
            : 1.0;
        this._pressureSmoothedPrev = this._pressureSmoothed;

        const inEnterBand = ratio != null && ratio >= eqMin && ratio <= eqMax;
        const inExitBand = ratio != null && ratio >= eqExitMin && ratio <= eqExitMax;

        if (this._equilibriumConfirmed) {
            // 학생 결정 후 sticky — exit zone 안 = "confirmed" 유지, 외 = "exited" (★ 보존)
            this._equilibriumState = inExitBand ? "confirmed" : "exited";
            // _equilibriumDetected / idx / reachedAtSec 모두 confirmed 시점에 set, 변동 X.
        } else if (!this._everReachedEquilibrium) {
            // 미감지 또는 detected 후 이탈 → 재시도 모드
            if (inEnterBand && settled) {
                if (this._equilibriumHoldStart == null) {
                    this._equilibriumHoldStart = now;
                }
                const heldSec = (now - this._equilibriumHoldStart) / 1000;
                if (heldSec >= holdSec) {
                    // 자동 감지 충족 — 학생 [확정] 대기 상태
                    this._equilibriumState = "detected";
                    this._equilibriumDetected = true;
                    this._everReachedEquilibrium = true;
                    // idx / reachedAtSec 는 confirm 시점에 set, 여기서 X.
                } else {
                    this._equilibriumState = "near";
                }
            } else if (inExitBand) {   // (판정 대기 중 진입 band 안 포함)
                this._equilibriumHoldStart = null;
                this._equilibriumState = "near";
            } else {
                this._equilibriumHoldStart = null;
                this._equilibriumState = "none";
            }
        } else {
            // detected 상태 (자동 감지, 학생 미확정) — 이탈 band 안 시 유지, 외 시 "exited"
            if (inExitBand) {
                this._equilibriumState = "detected";  // 학생 확정 대기 유지
            } else {
                this._equilibriumState = "exited";
                this._everReachedEquilibrium = false;
                this._equilibriumDetected = false;  // 재감지 가능
                this._equilibriumHoldStart = null;
                // confirmed X 였으므로 idx / reachedAtSec 도 null 그대로.
            }
        }

        // 1 s 진단 줄 ([Vapor] T=… evap=… cond=…) — 주소에 ?debug(=1) 이 있을 때만 (2026-12-11: 기본은 끔 — 참여자 화면의
        // 개발자 도구 콘솔이 1 초에 한 줄씩 차던 것. 코드는 보관 — 성능·물리 점검 때 켬)
        if (this._statsLog === undefined) {
            this._statsLog = typeof location !== "undefined" && /[?&]debug(=|&|$)/.test(String(location.search || ""));
        }
        if (this._statsLog) {
            // 콘솔 — 가시 기체 평균 속력 (이론 v̄ = σ√(π/2) ∝ √T 와 비교용)
            let dbg = "";
            if (this.gasParticles.length > 0) {
                let sum = 0;
                for (const g of this.gasParticles) sum += Math.hypot(g.vx, g.vy);
                dbg = ` · v̄=${(sum / this.gasParticles.length).toFixed(0)}px/s (MB ${this.gasMeanSpeedPxPerSec.toFixed(0)})`;
            }
            const eqTag = (this._equilibriumState === "confirmed") ? " · 평형 확정 ★"
                        : (this._equilibriumState === "detected") ? " · 평형 감지"
                        : (this._equilibriumState === "exited")   ? " · 평형 이탈"
                        : (this._equilibriumState === "near")     ? " · 평형 근접"
                        : "";
            const Pth = this.theoreticalPVap_kPa;
            const PthTag = (typeof Pth === "number") ? ` (기준 표 ${Pth.toFixed(2)})` : "";
            console.log(`[Vapor] T=${this.T_celsius.toFixed(0)}°C · evap=${evapRaw.toFixed(2)}/s (ema=${this.evapEMA.toFixed(2)}) · cond=${condRaw.toFixed(2)}/s (ema=${this.condEMA.toFixed(2)}) · gas=${this.gasParticles.length}+ghost ${this.ghostGasParticles.length} · P=${this.pressureKPa.toFixed(2)}kPa${PthTag}${dbg}${eqTag}`);
        }

        this._evapWin = 0;
        this._condWin = 0;
        this._ghostEvapWin = 0;
        this._ghostCondWin = 0;
        this._lastStatsT = now;
    }

    drawWalls(p) {
        p.noFill();
        p.stroke(180);
        p.strokeWeight(1);
        p.rect(this.box.x, this.box.y, this.box.w, this.box.h);

        p.stroke(120, 150, 200, 140);
        p.strokeWeight(1);
        if (p.drawingContext && typeof p.drawingContext.setLineDash === "function") {
            p.drawingContext.setLineDash([4, 4]);
            p.line(this.box.x, this.liquidTopY, this.box.x + this.box.w, this.liquidTopY);
            p.drawingContext.setLineDash([]);
        } else {
            p.line(this.box.x, this.liquidTopY, this.box.x + this.box.w, this.liquidTopY);
        }
    }

    // 입자 그림 (2026-12-12 단순화 — 맨 위): 액체·표면 = liquid_color, 기체 = gas_color, 표시는 두 가지만 —
    //   방금 증발 = 노란 입자 (evap_mark_color, 여기) · 방금 응축 = 분홍 자리 (cond_mark_color, drawCondenseHighlights).
    //   사건 순간 mark_flash_sec 동안만 번쩍 (빛 번짐 shadowBlur mark_flash_glow_px → 0, 점이 잠깐 크고 밝음), 그 뒤 평범한 점으로
    //   mark_hold_sec 까지 + mark_fade_sec 사라짐. 테두리·고리·화살표 없음. 그린 뒤 shadowBlur 0 으로 되돌림 (다음 그림에 번짐이 새지 않게).
    drawMolecules(p) {
        const cfg = this.cfg;
        const r = this.r;
        const liquidColor = p.color(cfg.liquid_color || "#1E40AF");
        const liquidOpacity = cfg.liquid_opacity ?? 1.0;
        liquidColor.setAlpha(Math.max(0, Math.min(255, Math.round(liquidOpacity * 255))));

        // 액체 격자 + 표면 입자 — 같은 색
        p.noStroke();
        p.fill(liquidColor);
        for (const m of this.liquidLattice) p.circle(m.x, m.y, r * 2);
        for (const sp of this.surfaceParticles) p.circle(sp.x, sp.y, r * 2);

        // 기체 — 보통 입자를 먼저 한 색으로 그리고, 방금 증발한 (표시가 붙은) 입자는 그 위에 노랑으로
        const gasR = this.gasRadius;
        const gasColor = p.color(cfg.gas_color || "#60a5fa");
        const markHex = cfg.evap_mark_color || "#EAB308";
        const markColor = p.color(markHex);
        const white = p.color(255);
        const holdMs = (cfg.mark_hold_sec ?? 1.5) * 1000;
        const fadeMs = Math.max(1, (cfg.mark_fade_sec ?? 0.5) * 1000);
        const flashMs = Math.max(0, (cfg.mark_flash_sec ?? 0.6) * 1000);
        const glowPx = cfg.mark_flash_glow_px ?? 26;
        const ctx = p.drawingContext;
        const now = performance.now();
        const marked = [];   // [입자, 나이 ms, 입자, 나이 ms, …]
        p.fill(gasColor);
        for (const g of this.gasParticles) {
            const age = (g.birth_time == null) ? Infinity : now - g.birth_time;
            if (age < holdMs + fadeMs) { marked.push(g, age); continue; }
            p.circle(g.x, g.y, gasR * 2);
        }
        // 사라질 때 노랑 → 흰색 → 하늘색 (곧장 섞으면 중간이 회색), 크기 +3 px → 보통.
        // 막 나온 순간 (나이 < flashMs) 은 번쩍 — f = 1 → 0 만큼 빛 번짐·크기 (+5 px)·밝기 (흰색 쪽으로 0.6)
        for (let i = 0; i < marked.length; i += 2) {
            const g = marked[i];
            const age = marked[i + 1];
            const t = age <= holdMs ? 0 : Math.min(1, (age - holdMs) / fadeMs);
            const f = age < flashMs ? 1 - age / flashMs : 0;
            if (ctx) { ctx.shadowColor = markHex; ctx.shadowBlur = glowPx * f; }
            const col = t < 0.5 ? p.lerpColor(markColor, white, t * 2) : p.lerpColor(white, gasColor, t * 2 - 1);
            p.fill(f > 0 ? p.lerpColor(col, white, 0.6 * f) : col);
            p.circle(g.x, g.y, gasR * 2 + 3 * (1 - t) + 5 * f);
        }
        if (ctx) ctx.shadowBlur = 0;
    }

    // 방금 응축한 자리 — 분홍 점 (cond_mark_color, 표면 입자보다 조금 크게). 응축한 순간 mark_flash_sec 동안 번쩍 (노란 입자와 같은 방식),
    // mark_hold_sec 까지 그대로 + mark_fade_sec 투명해짐. 다 사라진 표시는 여기서 큐에서 뺌 (그리지 않는 시험에서는 쌓임 = 붙은 표시 수).
    drawCondenseHighlights(p) {
        const cfg = this.cfg;
        const holdMs = (cfg.mark_hold_sec ?? 1.5) * 1000;
        const fadeMs = Math.max(1, (cfg.mark_fade_sec ?? 0.5) * 1000);
        const flashMs = Math.max(0, (cfg.mark_flash_sec ?? 0.6) * 1000);
        const glowPx = cfg.mark_flash_glow_px ?? 26;
        const colorStr = cfg.cond_mark_color || "#EC4899";
        const diameter = (this.r + 1.5) * 2;
        const ctx = p.drawingContext;
        const white = p.color(255);
        const now = performance.now();
        const remain = [];
        p.noStroke();
        for (const ch of this.condenseHighlights) {
            const elapsed = now - ch.t_start;
            if (elapsed >= holdMs + fadeMs) continue;
            const a = elapsed <= holdMs ? 1 : 1 - (elapsed - holdMs) / fadeMs;
            const f = elapsed < flashMs ? 1 - elapsed / flashMs : 0;
            if (ctx) { ctx.shadowColor = colorStr; ctx.shadowBlur = glowPx * f; }
            const col = f > 0 ? p.lerpColor(p.color(colorStr), white, 0.6 * f) : p.color(colorStr);
            col.setAlpha(Math.round(a * 255));
            p.fill(col);
            p.circle(ch.x, ch.y, diameter + 5 * f);
            remain.push(ch);
        }
        if (ctx) ctx.shadowBlur = 0;
        this.condenseHighlights = remain;
    }

}

// ── RateMiniGraph (학습 핵심: evap=일정, cond=점진 증가, 평형=만남) ──
// 우측 카드 안 별도 <canvas> 에 Canvas 2D API 로 직접 렌더 (sim 캔버스와 분리).
function vaporHexToRgba(hex, alpha) {
    const m = (hex || "#000000").replace("#", "");
    const r = parseInt(m.substring(0, 2), 16);
    const g = parseInt(m.substring(2, 4), 16);
    const b = parseInt(m.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// 범례 = 증발·응축 (시뮬레이션 모드·센서 모드 같은 말 — 2026-12-11 2단계에서 센서 모드의 '응결'을 '응축'으로 통일)
// 두 곡선 사이 띠 = 더 많은 쪽 색 (2026-12-12 2차, 연구책임자 '불평형일 때 증발과 응축 속도 차이가 많이 나 보이게') —
//   노랑 (evap_mark_color) = 증발이 많음 (수증기 늘어남), 분홍 (cond_mark_color) = 응축이 많음 (줄어듦). 곡선이 엇갈리는 칸은
//   만나는 점에서 나눠 칠함. 색마다 경로 하나로 한 번에 칠함 (칸마다 칠하면 이음매가 비침). 전에는 늘 분홍 (증발이 많을 때도).
// opt.recentSec (센서 모드, 2026-12-12 2차): 최근 recentSec 초만 — 오른쪽 끝 = 지금 (기록이 짧으면 오른쪽부터 채움),
//   세로축 = 그 구간 두 곡선의 범위 (0 에서 시작하지 않음, 최소 폭 = 평균 × VAPOR_RATE_RECENT_MIN_SPAN, 위아래 10 % 여유),
//   숫자 = 오른쪽 여백 (선 끝과 겹치지 않게). 까닭: 센서 모드는 플라스크 속 물이 천천히 데워져 증발 − 응축 이 속도의
//   몇 % ~ 20 % 라, 처음부터 0 기준으로 그리면 두 곡선이 겹쳐 보임. 수증기 입자 수 그래프 (아래) 는 처음부터 그대로.
//   시뮬레이션 모드 (opt 없음) = 처음부터 누적, 0 기준 (그대로).
const VAPOR_RATE_RECENT_MIN_SPAN = 0.4;
function drawVaporRateGraph2D(ctx, world, cfg, W, H, opt) {
    const evapColor = cfg.rate_color_evap || "#B8860B";   // 진한 노랑 (2026-12-12 — 그림의 노란 입자와 같은 계열, 배경 #f8fafc 대비 3:1 이상)
    const condColor = cfg.rate_color_cond || "#DB2777";   // 분홍 (그림의 분홍 자리와 같은 계열, 배경 대비 3:1 이상)
    const evapFill = cfg.evap_mark_color || "#EAB308";    // 띠 — 그림의 노란 입자·분홍 자리와 같은 색 (반투명)
    const condFill = cfg.cond_mark_color || "#EC4899";
    const yMinFloor = cfg.rate_y_min ?? 1.0;
    const scaleFactor = cfg.rate_y_auto_scale_factor ?? 1.2;
    const initialX = cfg.rate_graph_initial_x_sec ?? 60;
    const recent = (opt && Number.isFinite(opt.recentSec) && opt.recentSec >= 10) ? Math.round(opt.recentSec) : 0;
    const hist = world.rateHistory || [];
    const n = hist.length;
    // 그리는 칸 = [from, n) — 최근 구간이면 마지막 recent 칸
    const from = recent ? Math.max(0, n - recent) : 0;

    // 배경
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, W, H);

    const padL = 8, padR = recent ? 30 : 8, padT = 22, padB = 14;
    const innerX = padL;
    const innerY = padT;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    // 중간 보조선
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(innerX, innerY + innerH / 2);
    ctx.lineTo(innerX + innerW, innerY + innerH / 2);
    ctx.stroke();

    // 범례
    ctx.fillStyle = evapColor;
    ctx.fillRect(8, 7, 10, 4);
    ctx.fillStyle = "#1e293b";
    ctx.font = "11px sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("증발", 22, 4);

    ctx.fillStyle = condColor;
    ctx.fillRect(56, 7, 10, 4);
    ctx.fillStyle = "#1e293b";
    ctx.fillText("응축", 70, 4);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "10px sans-serif";
    ctx.fillText(recent ? `최근 ${recent % 60 === 0 ? `${recent / 60}분` : `${recent}초`}` : "rate /s (EMA)", 110, 5);

    // 데이터 부족 — 기록 없음 또는 (그리는 구간이) 전부 워밍업 (fixup 14 — evap_ema/cond_ema null)
    let firstIdx = from;
    while (firstIdx < n && hist[firstIdx].evap_ema == null) firstIdx++;
    if (n < 1 || firstIdx >= n) {
        ctx.fillStyle = "#94a3b8";
        ctx.font = "10px sans-serif";
        ctx.textAlign = "right";
        ctx.fillText("데이터 수집 중...", W - 8, 5);
        return;
    }

    // 세로축
    let lo = 0, hi;
    if (recent) {
        let mn = Infinity, mx = -Infinity, sum = 0, cnt = 0;
        for (let i = firstIdx; i < n; i++) {
            for (const v of [hist[i].evap_ema, hist[i].cond_ema]) {
                if (!Number.isFinite(v)) continue;
                if (v < mn) mn = v;
                if (v > mx) mx = v;
                sum += v;
                cnt++;
            }
        }
        const span = Math.max(0.5, VAPOR_RATE_RECENT_MIN_SPAN * (cnt ? sum / cnt : 0));
        if (mx - mn < span) {
            const mid = (mx + mn) / 2;
            mn = mid - span / 2;
            mx = mid + span / 2;
        }
        const pad = 0.1 * (mx - mn);
        lo = Math.max(0, mn - pad);
        hi = mx + pad;
    } else {
        // y 자동 스케일 (fixup 14 — 워밍업 동안 EMA null skip)
        let peak = 0;
        if (world.evapEMA != null) peak = Math.max(peak, world.evapEMA);
        if (world.condEMA != null) peak = Math.max(peak, world.condEMA);
        for (const r of hist) {
            if (r.evap_ema != null) peak = Math.max(peak, r.evap_ema);
            if (r.cond_ema != null) peak = Math.max(peak, r.cond_ema);
        }
        hi = Math.max(yMinFloor, peak * scaleFactor);
    }

    // 가로축 — 시뮬레이션: 칸 i (= 절대 시간 초) 를 0 ~ max(initialX, n) 로 (sliding window 폐기, 시작부터 누적 — n 이 initialX
    //   보다 작으면 빈 영역 포함). 최근 구간: 오른쪽 끝 = 마지막 칸 (지금), 왼쪽 끝 = recent 칸 전
    const xMaxSec = Math.max(initialX, n);
    const mapX = recent
        ? (i) => innerX + (innerW * (i - (n - recent))) / Math.max(1, recent - 1)
        : (i) => innerX + (innerW * i) / Math.max(1, xMaxSec - 1);
    const mapY = (rate) => innerY + innerH - (innerH * (Math.min(Math.max(rate, lo), hi) - lo)) / (hi - lo);

    // 두 곡선 사이 띠 — 더 많은 쪽 색 (위 머리말)
    const quad = (xa, ea, ca, xb, eb, cb) => {
        ctx.moveTo(xa, mapY(ea));
        ctx.lineTo(xb, mapY(eb));
        ctx.lineTo(xb, mapY(cb));
        ctx.lineTo(xa, mapY(ca));
        ctx.closePath();
    };
    for (const evapSide of [true, false]) {
        ctx.beginPath();
        for (let i = firstIdx; i < n - 1; i++) {
            const a = hist[i], b = hist[i + 1];
            const da = a.evap_ema - a.cond_ema, db = b.evap_ema - b.cond_ema;
            const xa = mapX(i), xb = mapX(i + 1);
            if ((da >= 0) === (db >= 0)) {
                if ((da >= 0) === evapSide) quad(xa, a.evap_ema, a.cond_ema, xb, b.evap_ema, b.cond_ema);
            } else {
                // 엇갈림 — 만나는 점 (두 곡선 값이 같은 곳) 에서 나눔
                const f = da / (da - db);
                const xm = xa + (xb - xa) * f;
                const vm = a.evap_ema + (b.evap_ema - a.evap_ema) * f;
                if ((da >= 0) === evapSide) quad(xa, a.evap_ema, a.cond_ema, xm, vm, vm);
                else quad(xm, vm, vm, xb, b.evap_ema, b.cond_ema);
            }
        }
        ctx.fillStyle = vaporHexToRgba(evapSide ? evapFill : condFill, 0.45);
        ctx.fill();
    }

    // Evap 곡선
    ctx.strokeStyle = evapColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mapX(firstIdx), mapY(hist[firstIdx].evap_ema));
    for (let i = firstIdx + 1; i < n; i++) {
        ctx.lineTo(mapX(i), mapY(hist[i].evap_ema));
    }
    ctx.stroke();

    // Cond 곡선
    ctx.strokeStyle = condColor;
    ctx.beginPath();
    ctx.moveTo(mapX(firstIdx), mapY(hist[firstIdx].cond_ema));
    for (let i = firstIdx + 1; i < n; i++) {
        ctx.lineTo(mapX(i), mapY(hist[i].cond_ema));
    }
    ctx.stroke();

    // 평형 vertical line (그리는 구간 안일 때만)
    if (world.equilibriumReached && world.equilibriumIdx != null && world.equilibriumIdx >= from && world.equilibriumIdx < n) {
        const ex = mapX(world.equilibriumIdx);
        ctx.strokeStyle = "#16a34a";
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(ex, innerY);
        ctx.lineTo(ex, innerY + innerH);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#16a34a";
        ctx.font = "10px sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText("평형 도달", ex + 4, innerY + 2);
    }

    // y 라벨 — 오른쪽 위 = 최댓값, 오른쪽 아래 = 0 (최근 구간이면 그 구간 아래 끝 값). 시뮬레이션: 0 은 그림 칸 안 바닥선 바로 위
    //   (2026-12-12: 바닥선 아래에 두면 오른쪽 아래 시간 숫자와 붙어 "270s0" 처럼 읽혔음). 최근 구간: 오른쪽 여백에
    ctx.fillStyle = "#94a3b8";
    ctx.font = "9px sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillText(`${hi.toFixed(1)}`, W - 4, innerY - 1);
    ctx.textBaseline = "bottom";
    ctx.fillText(recent ? lo.toFixed(1) : "0", W - 4, innerY + innerH + (recent ? 1 : -1));

    // x 라벨 (시간축) — 시뮬레이션: 0s ~ 누적 초, 최근 구간: 'N분 전' ~ '지금'
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillText(recent ? (recent % 60 === 0 ? `${recent / 60}분 전` : `${recent}초 전`) : "0s", innerX, innerY + innerH + 11);
    ctx.textAlign = "right";
    ctx.fillText(recent ? "지금" : `${Math.round(xMaxSec)}s`, innerX + innerW, innerY + innerH + 11);
}

// 수증기 입자 수 그래프 (2026-12-12) — 증발·응축 속도 그래프 바로 옆 캔버스 (좁으면 아래. 시뮬레이션 #vapor-count-canvas · 센서 #vapor-mbl-count-canvas).
//   천천히 데울 때 (약 1 °C/분) 증발 − 응축 은 속도의 약 1 % (약 0.1/s, 속도 약 13/s) 로 EMA 차이의 잡음 (약 0.2/s) 보다 작아
//   두 속도 곡선이 겹쳐 보임 → 차이를 칠하지 않고, 차이가 쌓인 결과 = rateHistory[i].gas_eq (가시 등가 입자 수) 를 그림.
//   x = 속도 그래프와 같은 시간축 (칸 하나 = 1 s, 0 ~ max(rate_graph_initial_x_sec, n), 같은 좌우 여백) — 위아래로 시각이 맞음.
//   (센서 모드는 2026-12-12 2차부터 속도 그래프만 최근 2분 — 이 그래프는 처음부터 그대로라 센서 모드에서는 시각이 맞지 않음)
//   y = 자료 범위 (0 에서 시작하지 않음), 최소 폭 max(20, 평균 × 0.2) — 평형의 잡음 (180 근처 약 ±3) 은 평평하게 보임.
//   눈금·오른쪽 위 숫자 = 그 입자 수 그대로 (과장 없음). 물리·params 와 무관 (그리기만).
function drawVaporCountGraph2D(ctx, world, cfg, W, H) {
    const lineColor = "#0f766e";   // 청록 — 증발(노랑)·응축(분홍) 곡선과 다른 색
    const initialX = cfg.rate_graph_initial_x_sec ?? 60;
    const hist = (world && Array.isArray(world.rateHistory)) ? world.rateHistory : [];
    const n = hist.length;
    const xMaxSec = Math.max(initialX, n);

    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, W, H);
    const padL = 8, padR = 8, padT = 20, padB = 14;   // 좌우 = 속도 그래프와 같음 (시간축 맞춤)
    const innerX = padL, innerY = padT;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    ctx.fillStyle = "#1e293b";
    ctx.font = "11px sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("수증기 입자 수 (개)", 8, 4);

    // gas_eq 가 수인 칸만 (이 필드가 없는 기록은 건너뜀)
    let firstIdx = -1, lastIdx = -1, lo = Infinity, hi = -Infinity, sum = 0, cnt = 0;
    for (let i = 0; i < n; i++) {
        const v = hist[i] && hist[i].gas_eq;
        if (!Number.isFinite(v)) continue;
        if (firstIdx < 0) firstIdx = i;
        lastIdx = i;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
        sum += v;
        cnt++;
    }
    // y 범위는 시작 직후 빈 플라스크가 채워지는 처음 30 s 를 빼고 잡음 (기록이 90 s 를 넘을 때) — 그 뒤의 작은 오름도
    // 높이를 넉넉히 씀. 빼 낸 구간의 선은 그림 칸 밖으로 나갈 수 있어 아래에서 그림 칸으로 잘라 그림 (2026-12-12 2차)
    if (n > 90) {
        let lo2 = Infinity, hi2 = -Infinity, sum2 = 0, cnt2 = 0;
        for (let i = 30; i < n; i++) {
            const v = hist[i] && hist[i].gas_eq;
            if (!Number.isFinite(v)) continue;
            if (v < lo2) lo2 = v;
            if (v > hi2) hi2 = v;
            sum2 += v;
            cnt2++;
        }
        if (cnt2) { lo = lo2; hi = hi2; sum = sum2; cnt = cnt2; }
    }
    // 지금 값 (오른쪽 위, 반올림)
    ctx.font = "bold 12px sans-serif";
    ctx.textAlign = "right";
    ctx.fillStyle = cnt ? lineColor : "#94a3b8";
    ctx.fillText(cnt ? String(Math.round(hist[lastIdx].gas_eq)) : "—", W - 8, 3);
    if (!cnt) return;

    // y 범위 — 자료 범위, 최소 폭 max(20, 평균 × 0.2), 위아래 8 % 여유, 0 아래로는 내려가지 않음
    const minSpan = Math.max(20, 0.2 * (sum / cnt));
    if (hi - lo < minSpan) {
        const mid = (hi + lo) / 2;
        lo = mid - minSpan / 2;
        hi = mid + minSpan / 2;
    }
    const yPad = 0.08 * (hi - lo);
    lo = Math.max(0, lo - yPad);
    hi += yPad;
    const mapY = (v) => innerY + innerH - (innerH * (v - lo)) / (hi - lo);
    const denom = Math.max(1, xMaxSec - 1);
    const mapX = (i) => innerX + (innerW * i) / denom;

    // 정수 눈금 2–3 개 (보조선 + 왼쪽 숫자). 눈금 사이가 TICK_GAP_PX 보다 좁으면 그 간격은 건너뜀 — 위·아래로 붙는 9px 숫자가
    // 겹치지 않게 (2026-12-12: 센서 화면 캔버스가 80 px 로 낮아져 600·400 이 겹쳤음). 2개를 못 놓으면 눈금 1개
    const NICE = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];
    const TICK_GAP_PX = 20;
    const ticksOf = (s) => Math.floor(hi / s) - Math.ceil(lo / s) + 1;
    const roomy = (s) => (innerH * s) / (hi - lo) >= TICK_GAP_PX;
    let step = NICE.find((s) => ticksOf(s) >= 2 && ticksOf(s) <= 3 && roomy(s)) ||
        NICE.find((s) => ticksOf(s) >= 1 && roomy(s)) || NICE[NICE.length - 1];
    ctx.font = "9px sans-serif";
    ctx.textAlign = "left";
    ctx.lineWidth = 1;
    for (let t = Math.ceil(lo / step) * step, k = 0; t <= hi && k < 4; t += step, k++) {
        const y = mapY(t);
        ctx.strokeStyle = "#e2e8f0";
        ctx.beginPath();
        ctx.moveTo(innerX, y);
        ctx.lineTo(innerX + innerW, y);
        ctx.stroke();
        ctx.fillStyle = "#94a3b8";
        const above = y - innerY >= 10;   // 맨 위 눈금은 선 아래에 숫자 (제목 줄과 겹치지 않게)
        ctx.textBaseline = above ? "bottom" : "top";
        ctx.fillText(String(t), innerX + 2, above ? y - 1 : y + 1);
    }

    // 선 + 지금 점 — 그림 칸으로 잘라 그림 (y 범위에서 뺀 처음 30 s 가 아래로 나가지 않게)
    ctx.save();
    ctx.beginPath();
    ctx.rect(innerX, innerY - 3, innerW, innerH + 6);
    ctx.clip();
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.beginPath();
    let started = false;
    for (let i = firstIdx; i <= lastIdx; i++) {
        const v = hist[i] && hist[i].gas_eq;
        if (!Number.isFinite(v)) continue;
        if (started) ctx.lineTo(mapX(i), mapY(v));
        else { ctx.moveTo(mapX(i), mapY(v)); started = true; }
    }
    ctx.stroke();
    ctx.fillStyle = lineColor;
    ctx.beginPath();
    ctx.arc(mapX(lastIdx), mapY(hist[lastIdx].gas_eq), 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // x 라벨 (속도 그래프와 같은 시간축)
    ctx.fillStyle = "#94a3b8";
    ctx.font = "9px sans-serif";
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillText("0s", innerX, innerY + innerH + 11);
    ctx.textAlign = "right";
    ctx.fillText(`${Math.round(xMaxSec)}s`, innerX + innerW, innerY + innerH + 11);
}

function mountVaporSketch(world, container) {
    const sketch = (p) => {
        let lastT = performance.now();
        p.setup = () => {
            // 캔버스 픽셀 = CSS 픽셀 (2026-11-28): p5 기본값은 Math.ceil(devicePixelRatio) 라 Windows 화면 배율 125·150 % 에서 2 →
            // 픽셀 4 배. frame 시간 대부분이 입자 그리기 래스터화 (원 약 1,700 개 + 형광 glow — 2026-12-12 부터 glow 는 사건 순간 mark_flash_sec 만) 라 픽셀 수에 비례해 느려짐
            // (perf-probe CPU 6× 65 °C: DPR 1 → 1.25·1.5 에서 fps·시뮬레이션/벽시계가 떨어짐 — docs/17 §21).
            // 입자 점은 고해상도 선명함이 필요 없음. 그래프 캔버스 (rate·P–T·ln P–1/T) 는 따로 그리므로 이 설정과 무관.
            p.pixelDensity(1);
            p.createCanvas(world.canvasW, world.canvasH);
            p.frameRate(50);
        };
        p.draw = () => {
            const now = performance.now();
            const frameDt = (now - lastT) / 1000;
            lastT = now;
            // 느린 frame 은 0.05 s 이하 조각으로 나눠 돌리고 (vaporFrameSteps — 20 fps 이상이면 한 번 = 예전과 같음),
            // 0.2 s 를 넘어 버린 시간은 평형 판정·경과 시계에서 뺌 (vaporAdvanceFrame → world.shiftWallClock, 2026-11-28)
            vaporAdvanceFrame(world, frameDt);
            p.background(248, 250, 252);
            world.drawWalls(p);
            world.drawMolecules(p);
            world.drawCondenseHighlights(p);
            // rate 그래프는 우측 카드 별도 canvas (drawVaporRateGraph2D) 로 이동.
        };
    };
    return new p5(sketch, container);
}
