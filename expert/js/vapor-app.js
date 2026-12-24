// =============================================================
// vapor-app.js — 증기 압력 페이지 초기화 initVaporApp (시뮬·화면·측정점·P–T 그래프·측정점 CSV·측정 모드 전환)
//   2026-11-27 구조 정리 6단계: main.js 에서 한 글자도 바꾸지 않고 옮김 (아래 주석의 'main.js' 는 옮기기 전 위치).
// =============================================================
// 제공 (최상위 전역): function initVaporApp(params) — main.js 디스패처가 data-page="vapor" 일 때 config/params.json 내용으로 부름
//   + ln P–1/T 그래프 계산 (2026-11-27, DOM 없는 순수 함수 — tests/vapor-lnp-test.js 가 이 파일을 vm 으로 직접 로드):
//     const VAPOR_LNP_R_J_PER_MOL_K · VAPOR_LNP_KELVIN · VAPOR_LNP_MIN_POINTS · VAPOR_LNP_SOURCE_LABEL
//     function vaporLnPFit · vaporLnPEstimate · vaporLnPFormatT · vaporLnPEstimateText
//   + function vaporGraphCanvas(canvas, fluid) — 2D 그래프 캔버스(P–T·ln P–1/T·증발/응축 속도·수증기 입자 수)를 화면 밀도(DPR)에 맞춤
//     (2026-11-28, 아래 절 — 부를 때만 window·캔버스를 읽음)
//   + const VAPOR_SENSOR_VISIBLE_SCALE · VAPOR_SENSOR_STICKING_SCALE · VAPOR_SENSOR_RATE_EMA_ALPHA · function vaporSensorWorldConfig(cfg)
//     — 센서 모드 입자 그림 설정 (2026-12-12, 수증기 점 절반 · 2차 응축 늦춤 — 순수 함수, tests/vapor-sim-test.js 가 이 파일을 vm 으로 읽어 씀)
//   + window.PchemVaporSensor = { getContext } — initVaporApp 안에서 만듦 (2026-12-11 2단계). 센서 패널 맥락을 읽기만 하는 창구
//     (AI 튜터에 넘기는 것과 같은 객체 — 브라우저 시험 tools/e2e-smoke 가 읽음, 계약 tools/e2e-smoke/contracts.json globals)
// 기댐 (모두 initVaporApp 실행 때 읽음 — 최상위 실행문 없음):
//   vapor.js       VaporWorld · mountVaporSketch · drawVaporRateGraph2D · drawVaporCountGraph2D (수증기 입자 수 — 2026-12-12) (typeof 확인)
//   vapor-mbl.js   initVaporMbl (typeof 확인 — 없으면 센서 모드 버튼만 끔) · vaporMblFitCanvas (센서 모드 증발·응축 속도·수증기 입자 수 그래프, typeof 확인)
//   vapor-tutor.js initVaporTutor · vaporUpdateTabAvailability (측정점이 바뀔 때, typeof 확인 — 2026-12-23) · window.PchemVaporTutor (떠나기 전 확인, ?. 로 읽음)
//   logger.js      downloadCSV · formatTimestampForFilename (측정점 CSV)
//   main.js 의 공통 이름(speedMultiplier·isPaused·initPlaybackControls)·보일·돌턴·입자운동 파일·ui.js 는 쓰지 않음
// 로드 순서 (vapor.html, defer): … logger.js → tutor.js → ui.js → vapor.js → vapor-mbl.js → vapor-tutor.js → vapor-app.js → main.js

// ─────────────────────────────────────────────────────────────────────
// ln P – 1/T 그래프와 증발 엔탈피 추정 (2026-11-27, docs/17 §20) — 순수 함수 (DOM·다른 파일 전역 없음)
//   클라우지우스–클라페롱: ln(P/kPa) = −ΔH_vap/(R·T) + C   (가정: 그 온도 범위에서 ΔH_vap 일정, 기체 = 이상 기체, 액체 부피 무시)
//   → x = 1/T (K⁻¹), y = ln(P/kPa) 의 최소제곱 직선 기울기 m (단위 K) 에서 ΔH_vap ≈ −m·R.
//   출처(시뮬레이션·센서)는 섞지 않고 따로 계산한다 — 기준 표에 맞춰 보정한 시뮬레이션과 실제 플라스크는 다른 계라,
//   한 직선에 넣으면 기울기에 두 계의 차이(온도마다 다른 센서 오차)가 섞인다. 화면도 두 출처를 색·모양으로 나눠 그린다.
//   쓰는 점 = P–T 그래프에 그리는 점과 같게: 그래프 온도 범위 안, P > 0 (ln 이 있어야 함).
// ─────────────────────────────────────────────────────────────────────
const VAPOR_LNP_R_J_PER_MOL_K = 8.314;   // 기체 상수 R
const VAPOR_LNP_KELVIN = 273.15;
const VAPOR_LNP_MIN_POINTS = 3;          // 직선을 긋는 최소 측정점 수 (2개면 두 점을 잇는 선일 뿐 — 직선에 놓이는지 볼 수 없음)
const VAPOR_LNP_SOURCE_LABEL = { sim: "시뮬레이션", sensor: "센서" };   // 측정점 표 '출처' 칸과 같은 이름

// points: [{ T (°C), P (kPa) }, …] → 최소제곱 직선
//   { ok: true, n, slope_K, intercept, dH_kJ_per_mol, T_min_C, T_max_C }   (y = intercept + slope_K · (1/T[K]))
//   { ok: false, reason: "too-few", n } | { ok: false, reason: "same-temperature", n, T_min_C, T_max_C }
// T·P 가 수가 아니거나 P ≤ 0 인 점은 뺀다 (n 에도 넣지 않음).
function vaporLnPFit(points) {
    const pts = (Array.isArray(points) ? points : []).filter((p) =>
        p && Number.isFinite(p.T) && Number.isFinite(p.P) && p.P > 0 && p.T + VAPOR_LNP_KELVIN > 0);
    const n = pts.length;
    if (n < VAPOR_LNP_MIN_POINTS) return { ok: false, reason: "too-few", n };
    const xs = pts.map((p) => 1 / (p.T + VAPOR_LNP_KELVIN));
    const ys = pts.map((p) => Math.log(p.P));
    const mx = xs.reduce((a, b) => a + b, 0) / n;
    const my = ys.reduce((a, b) => a + b, 0) / n;
    let sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) {
        sxx += (xs[i] - mx) * (xs[i] - mx);
        sxy += (xs[i] - mx) * (ys[i] - my);
    }
    const T_min_C = Math.min(...pts.map((p) => p.T));
    const T_max_C = Math.max(...pts.map((p) => p.T));
    // 온도가 모두 같으면 (화면 표시 단위 0.1 °C 로 같으면) 기울기를 정할 수 없음
    if (Math.round(T_min_C * 10) === Math.round(T_max_C * 10) || !(sxx > 0)) {
        return { ok: false, reason: "same-temperature", n, T_min_C, T_max_C };
    }
    const slope_K = sxy / sxx;
    return {
        ok: true, n, slope_K,
        intercept: my - slope_K * mx,
        dH_kJ_per_mol: -slope_K * VAPOR_LNP_R_J_PER_MOL_K / 1000,
        T_min_C, T_max_C,
    };
}

// 출처 하나의 추정 — measurementPoints(initVaporApp 의 측정점 { source, T, P, … }) 중 그 출처·그래프 온도 범위 [T_min, T_max] 안의 점.
// source 가 없는 옛 점은 시뮬레이션으로 본다 (drawPTGraph 와 같음).
// 반환 { source, total(그 출처 전체), outOfRange(온도 범위 밖), nonPositive(범위 안이지만 P ≤ 0·값 없음), points(쓴 점), fit }
function vaporLnPEstimate(points, { source, T_min, T_max }) {
    const same = (Array.isArray(points) ? points : []).filter((p) => p && (p.source || "sim") === source);
    const inRange = same.filter((p) => Number.isFinite(p.T) && p.T >= T_min && p.T <= T_max);
    const usable = inRange.filter((p) => Number.isFinite(p.P) && p.P > 0);
    return {
        source,
        total: same.length,
        outOfRange: same.length - inRange.length,
        nonPositive: inRange.length - usable.length,
        points: usable,
        fit: vaporLnPFit(usable),
    };
}

// 온도 표시 — 소수 첫째 자리까지, 끝의 .0 은 뗌 (40, 40.5)
function vaporLnPFormatT(T) {
    return String(Number(T.toFixed(1)));
}

// 그래프 아래 한 줄 (#vapor-lnp-estimate). range = { T_min, T_max } — 범위 밖 측정점을 뺐다고 알릴 때 그래프 온도 범위
// 예: "센서: 기울기 −5.18 × 10³ K → ΔH_vap ≈ −기울기 × R = 43.1 kJ/mol (40–60 °C, 측정점 3개)"
function vaporLnPEstimateText(est, range = {}) {
    const label = VAPOR_LNP_SOURCE_LABEL[est.source] || String(est.source);
    const minus = (s) => s.replace(/^-/, "−");
    const f = est.fit;
    let text;
    if (f.ok) {
        text = `${label}: 기울기 ${minus((f.slope_K / 1000).toFixed(2))} × 10³ K → ` +
               `ΔH_vap ≈ −기울기 × R = ${minus(f.dH_kJ_per_mol.toFixed(1))} kJ/mol ` +
               `(${vaporLnPFormatT(f.T_min_C)}–${vaporLnPFormatT(f.T_max_C)} °C, 측정점 ${f.n}개)`;
    } else if (f.reason === "same-temperature") {
        text = `${label}: 온도가 서로 다른 측정점이 필요합니다 (지금 ${f.n}개 모두 ${vaporLnPFormatT(f.T_min_C)} °C)`;
    } else {
        text = `${label}: 측정점 ${VAPOR_LNP_MIN_POINTS}개 이상이면 기울기로 ΔH_vap를 추정합니다 (지금 ${f.n}개)`;
    }
    const left = [];
    if (est.outOfRange > 0) {
        const r = (Number.isFinite(range.T_min) && Number.isFinite(range.T_max))
            ? `(${vaporLnPFormatT(range.T_min)}–${vaporLnPFormatT(range.T_max)} °C) ` : "";
        left.push(`그래프 온도 범위 ${r}밖 ${est.outOfRange}개`);
    }
    if (est.nonPositive > 0) left.push(`P ≤ 0 인 ${est.nonPositive}개`);
    if (left.length) text += ` · 계산에서 뺀 측정점: ${left.join(", ")}`;
    return text;
}

// ─────────────────────────────────────────────────────────────────────
// 2D 그래프 캔버스 화면 밀도(DPR) 맞춤 (2026-11-28, docs/17 §20) — P–T·ln P–1/T·증발/응축 속도·수증기 입자 수 그래프 (initVaporApp 이 씀)
//   devicePixelRatio > 1 (Windows 화면 배율 125·150 %, Mac 레티나, 브라우저 확대)에서 캔버스 픽셀 수가 CSS 크기 그대로면
//   브라우저가 그 그림을 늘려 보여 눈금 글자·선이 흐림 → 캔버스 픽셀(backing store) = CSS 크기 × DPR (반올림).
//   그리기 좌표 = '논리 크기' — P–T·ln P 는 HTML width·height 속성 (처음 한 번 읽음, 380×240).
//   fit() 이 ctx.setTransform(캔버스 픽셀 / 논리 크기) 를 걸므로 그리는 코드는 W×H 좌표 그대로 (canvas.width 를 쓰지 않음).
//   - P–T·ln P: CSS 크기 = 논리 크기 380×240 → 변환 = DPR 배 (DPR 1 = 단위 행렬, 예전과 같은 그림).
//   - fluid = true (증발/응축 속도·수증기 입자 수 그래프, 2026-12-24 — 입자 그림 아래 넓은 칸으로 옮김): 논리 크기도 CSS 크기를 따라감
//     → 폭이 바뀌어도 글자·선이 늘어나지 않음 (센서 모드 그래프의 vaporMblFitCanvas 와 같은 방식). W·H 는 fit() 뒤에 읽음.
//     전: 카드 폭 312 px 에 논리 256 px 그림을 가로로 늘려 그림 (fixup 15l).
//   그릴 때마다 fit() 을 부름 — 창을 DPR 이 다른 모니터로 옮기거나 확대 비율·창 크기를 바꾸면 다음 그리기에서 다시 맞춤.
//   크기가 같으면 width·height 를 다시 넣지 않음 (넣으면 그림·상태가 지워짐). 숨겨져 CSS 크기가 0 이면 (ln P 그래프는 숨긴 채로도
//   그려 둠) 마지막으로 잰 CSS 크기를 씀 — 처음엔 논리 크기 (P–T·ln P 는 CSS 크기 = 논리 크기).
//   stale() = 캔버스 픽셀 수가 지금 CSS 크기 × DPR 와 다름 (그리기 없이 DPR 이 바뀌었을 때 다시 그릴지 판단 — initVaporApp).
// ─────────────────────────────────────────────────────────────────────
function vaporGraphCanvas(canvas, fluid = false) {
    const attrW = canvas.width;     // HTML width·height 속성
    const attrH = canvas.height;
    const ctx = canvas.getContext("2d");
    let cssW = attrW, cssH = attrH;     // 마지막으로 잰 CSS 크기 (테두리 뺀 내용 상자)
    function targetSize() {     // 맞출 캔버스 픽셀 수 [가로, 세로]
        const dpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
        if (canvas.clientWidth > 0 && canvas.clientHeight > 0) {
            cssW = canvas.clientWidth;
            cssH = canvas.clientHeight;
        }
        return [Math.max(1, Math.round(cssW * dpr)), Math.max(1, Math.round(cssH * dpr))];
    }
    return {
        ctx,
        get W() { return fluid ? cssW : attrW; },     // 논리 크기 (그리기 좌표)
        get H() { return fluid ? cssH : attrH; },
        stale() {
            const [bw, bh] = targetSize();
            return canvas.width !== bw || canvas.height !== bh;
        },
        fit() {
            const [bw, bh] = targetSize();
            if (canvas.width !== bw || canvas.height !== bh) {
                canvas.width = bw;
                canvas.height = bh;
            }
            ctx.setTransform(bw / this.W, 0, 0, bh / this.H, 0, 0);
            return ctx;
        },
    };
}

// ─────────────────────────────────────────────────────────────────────
// 센서 모드 입자 그림 설정 (2026-12-12, 연구책임자 '화살표 빼고 수증기 점 절반도' — vapor.js 맨 위) — 순수 함수
//   센서 그림의 수증기 점 = 시뮬레이션 모드의 VAPOR_SENSOR_VISIBLE_SCALE 배 (절반). k (pressure_per_visible_gas_kPa, 가시 1 입자가
//   내는 압력) 를 1/scale 배로 넘기면 증발 사건률이 그만큼 맞춰져 (VaporWorld._computeEvapRate — r_e ∝ 1/k) 같은 온도에서 가시 입자·
//   노란·분홍 표시·증발/응축 속도 숫자가 모두 scale 배, 압력은 그대로 기준 표. 받은 cfg 는 바꾸지 않음 (시뮬레이션 모드가 같은 cfg 를 씀).
// 응축 늦춤 (2026-12-12 2차, 연구책임자 '불평형일 때 증발과 응축 속도 차이가 많이 나 보이게' — ② 안):
//   포획 확률 s (condensation_sticking_coefficient) × VAPOR_SENSOR_STICKING_SCALE (0.4). s 는 평형 압력·입자 수에 영향 없음
//   (r_e ∝ s 로 상쇄 — vapor.js _computeEvapRate) — 평형까지의 시간 상수 τ = π·H/(s·v̄) 만 1/0.4 = 2.5 배 (250 mL · 물 10 mL,
//   25 °C 약 11 s → 약 28 s). 실제 플라스크에서 수증기 분압이 따라오는 시간 상수의 추정 τ_v 30 s (tools/vapor-twin, 추정 —
//   실측 아님) 와 비슷해짐. 플라스크 속 물이 천천히 데워지는 동안 증발 − 응축 ≈ τ × (평형 입자 수가 느는 비율) 이라
//   데우는 중 증발이 응축보다 더 앞섬 (물 시간 상수 90 s (추정) 의 가상 수조로 돌려 본 값: 40 °C 수조에 넣고 약 80 s 에 증발/응축 약 1.1 → 약 1.3 배).
//   사건이 0.4 배로 줄므로 표시 비율 event_mark_fraction 을 1/0.4 배 (최대 1) — 노란·분홍 표시 수는 늦추기 전과 같음.
//   사건이 줄어 속도 숫자가 흔들리므로 속도 EMA 를 VAPOR_SENSOR_RATE_EMA_ALPHA (0.08, 시뮬레이션 0.15) 로 — 센서 모드에는
//   평형 판정·배지가 없어 판정 시간과 무관. 시뮬레이션 모드 (평형 감지 시간) 는 그대로.
// ─────────────────────────────────────────────────────────────────────
const VAPOR_SENSOR_VISIBLE_SCALE = 0.5;
const VAPOR_SENSOR_STICKING_SCALE = 0.4;
const VAPOR_SENSOR_RATE_EMA_ALPHA = 0.08;
function vaporSensorWorldConfig(cfg, scale = VAPOR_SENSOR_VISIBLE_SCALE, stickingScale = VAPOR_SENSOR_STICKING_SCALE) {
    const k = Number.isFinite(cfg?.pressure_per_visible_gas_kPa) ? cfg.pressure_per_visible_gas_kPa : 0.034;
    const sc = (Number.isFinite(scale) && scale > 0) ? scale : 1;
    const s = Number.isFinite(cfg?.condensation_sticking_coefficient) ? cfg.condensation_sticking_coefficient : 0.85;
    const ss = (Number.isFinite(stickingScale) && stickingScale > 0) ? stickingScale : 1;
    const q = Number.isFinite(cfg?.event_mark_fraction) ? cfg.event_mark_fraction : 1;
    return {
        ...cfg,
        pressure_per_visible_gas_kPa: k / sc,
        condensation_sticking_coefficient: s * ss,
        event_mark_fraction: Math.min(1, q / ss),
        rate_ema_alpha: VAPOR_SENSOR_RATE_EMA_ALPHA,
    };
}

// ─────────────────────────────────────────────────────────────────────
// Phase 6.1-a — Vapor pressure track (skeleton)
//
// vapor.html (data-page="vapor") 진입 시 호출. 시뮬 본체 + AI 튜터 통합.
// fixup 17a — AI 튜터 통합 완료 (tutor.js createTutor factory 재사용,
// boyle/dalton/particles 와 동일 패턴, vaporConfig main.js 안 신설).
// fixup 17b — vaporTutor.init() 호출 누락 수정 (17a regression).
// dalton:3492 동일 위치 패턴 — settings 토글 / 탭 / 입력 / select 모두 부활.
// fixup 17c — main.js 변경 0. 17b init() 효과 보존. layout 은 style.css 만 수정 (17d 폐기).
// fixup 17d — main.js 변경 0. 17b init() 효과 보존. layout 시스템 재설계 (style.css + vapor.html).
// ─────────────────────────────────────────────────────────────────────
function initVaporApp(params) {
    const cfg = params?.vapor;
    if (!cfg) {
        console.error("[Vapor] params.vapor 부재 — params.json 확인 필요.");
        return;
    }
    console.log("[Vapor] initVaporApp 시작 (Phase 6.1-b finalization + 6.2). params.vapor keys:", Object.keys(cfg));

    const dom = {
        vFlaskSel:        document.getElementById("vapor-v-flask"),
        vLiquidIn:        document.getElementById("vapor-v-liquid"),
        vGasInput:        document.getElementById("vapor-v-gas"),  // fixup 15m — readonly auto-fill display
        liquidTypeSel:    document.getElementById("vapor-liquid-type"),
        btnStart:         document.getElementById("vapor-btn-start"),
        btnReset:         document.getElementById("vapor-btn-reset"),
        guardNote:        document.getElementById("vapor-v-liquid-guard"),
        mmolSpan:         document.getElementById("vapor-mmol-per-particle"),
        canvasCt:         document.getElementById("vapor-canvas-container"),
        pressureVal:      document.getElementById("vapor-pressure-val"),
        // fixup 15j — pressureTheor DOM 폐기 (P 영역 이론 메타 제거, 단일 측정값 정합)
        // fixup 15s — pressureBar 폐기 (SVG 압력계 바늘이 시각 대체), gaugeNeedle / particlesBar 신규
        gaugeNeedle:      document.getElementById("vapor-gauge-needle"),
        particlesBar:     document.getElementById("vapor-tp-particles-bar"),
        eqReachTime:      document.getElementById("vapor-eq-reach-time"),
        evapRateEl:       document.getElementById("vapor-evap-rate"),
        condRateEl:       document.getElementById("vapor-cond-rate"),
        ratioVal:         document.getElementById("vapor-ratio-val"),
        // fixup 15h — surfaceCount / gasCount / latticeCount DOM 폐기 (분자 수 카드 제거)
        // fixup 15p — gasCount 부활 (T+P 카드 P 영역 하단 inline, 학생 정량 단서)
        gasCount:         document.getElementById("vapor-gas-count"),
        eqBadge:          document.getElementById("vapor-equilibrium-badge"),
        elapsedTime:      document.getElementById("vapor-elapsed-time"),
        tInput:           document.getElementById("vapor-t-input"),
        tApply:           document.getElementById("vapor-t-apply"),
        tInputRow:        document.querySelector(".vapor-tp-input-row"),
        tPresets:         document.getElementById("vapor-t-presets"),
        tGuard:           document.getElementById("vapor-t-guard"),
        btnRecord:        document.getElementById("vapor-btn-record"),
        btnClearPoints:   document.getElementById("vapor-btn-clear-points"),
        btnExportCsv:     document.getElementById("vapor-btn-export-csv"),
        measureTbody:     document.getElementById("vapor-measure-tbody"),
        ptCanvas:         document.getElementById("vapor-pt-graph-canvas"),
        // ln P–1/T 그래프 (2026-11-27) — P–T 그래프와 같은 자리, [P–T]·[ln P–1/T] 버튼으로 전환
        graphTitle:       document.getElementById("vapor-graph-title"),
        graphViewPt:      document.getElementById("vapor-graph-view-pt"),
        graphViewLnp:     document.getElementById("vapor-graph-view-lnp"),
        graphRef:         document.getElementById("vapor-graph-ref"),   // '기준 표 값 보기' 체크 (2026-12-16)
        ptNote:           document.getElementById("vapor-pt-graph-note"),
        lnpCanvas:        document.getElementById("vapor-lnp-graph-canvas"),
        lnpNote:          document.getElementById("vapor-lnp-graph-note"),
        lnpEstimate:      document.getElementById("vapor-lnp-estimate"),
        rateCanvas:       document.getElementById("vapor-rate-canvas"),
        countCanvas:      document.getElementById("vapor-count-canvas"),   // 수증기 입자 수 (2026-12-12, drawVaporCountGraph2D)
        // 측정 모드 (시뮬레이션 / Vernier 센서) — 센서 패널 본체는 vapor-mbl.js initVaporMbl
        modeHelp:         document.getElementById("vapor-mode-help"),
        mblPanel:         document.getElementById("vapor-mbl-panel"),
        tpPressureLabel:  document.getElementById("vapor-tp-pressure-label"),
        // 센서 모드에서 숨기는 시뮬레이션 전용 줄 (실험 설정·시뮬레이션 + 카드) — 2026-12-11
        setupRow:         document.getElementById("vapor-setup-row"),
        simRow:           document.getElementById("vapor-sim-row"),
        // 센서 모드 입자 그림 (플라스크 속 온도를 따라감) + 그 증발·응축 속도 (입자 모형 — 센서가 잰 값 아님) — 2026-12-11
        mblCanvasCt:      document.getElementById("vapor-mbl-canvas-ct"),
        mblRateCanvas:    document.getElementById("vapor-mbl-rate-canvas"),
        mblCountCanvas:   document.getElementById("vapor-mbl-count-canvas"),   // 입자 모형의 수증기 입자 수 (2026-12-12)
        mblEvap:          document.getElementById("vapor-mbl-evap"),
        mblCond:          document.getElementById("vapor-mbl-cond"),
    };
    for (const [k, v] of Object.entries(dom)) {
        if (!v) {
            console.error(`[Vapor] DOM 누락: ${k}`);
            return;
        }
    }
    const placeholderEl = dom.canvasCt.querySelector(".vapor-canvas-placeholder");
    // 2D 그래프 캔버스 — 그리기 좌표 = 논리 크기 (P–T·ln P 는 HTML width·height 속성), 캔버스 픽셀 = CSS 크기 × DPR
    // (그리기 직전 fit() — 최상위 vaporGraphCanvas, 2026-11-28)
    const ptGraph = vaporGraphCanvas(dom.ptCanvas);
    const lnpGraph = vaporGraphCanvas(dom.lnpCanvas);
    // 입자 그림 아래의 두 그래프는 칸 폭이 창에 따라 달라짐 — 그리기 좌표도 CSS 크기를 따라감 (2026-12-24)
    const rateGraph = vaporGraphCanvas(dom.rateCanvas, true);
    const countGraph = vaporGraphCanvas(dom.countCanvas, true);
    const ptCtx = ptGraph.ctx;
    const lnpCtx = lnpGraph.ctx;

    if (cfg.V_flask_default_mL)  dom.vFlaskSel.value = String(cfg.V_flask_default_mL);
    if (cfg.V_liquid_default_mL) dom.vLiquidIn.value = String(cfg.V_liquid_default_mL);

    // T 초기값 (fixup 15b — number input + 5 프리셋 + 입력 버튼 확정 잠금 패턴)
    const T_default = cfg.T_default_celsius ?? 25;
    const T_MIN_INPUT = 0;
    const T_MAX_INPUT = 100;
    dom.tInput.min = String(T_MIN_INPUT);
    dom.tInput.max = String(T_MAX_INPUT);
    dom.tInput.value = String(T_default);
    let lastValidT = T_default;
    let tConfirmed = false;  // fixup 15b — 학생 명시 확정 강제 (페이지 로드 직후 시작 disabled)
    {
        const buttons = dom.tPresets.querySelectorAll(".vapor-t-preset-btn");
        buttons.forEach(b => b.classList.toggle("is-active", Number(b.dataset.temp) === T_default));
    }

    let p5Handle = null;
    let world = null;
    let readoutTimer = null;
    // 측정점 — 시뮬레이션 [⊕ 평형 확정] 과 센서 [측정점 기록] 을 한 표·그래프·CSV 에 모음.
    //   { idx, source: "sim"|"sensor", T, P(=P_vap, 센서는 보정값),
    //     t(시뮬: [실험 시작]부터 [⊕ 평형 확정]을 누를 때까지 시뮬레이션이 돈 s — 화면 '확정 시각', 숨긴 탭 등 멈춘 시간 제외 2026-11-28), Ptheor(기준 표),
    //     recordedAt(ms), sim: {vFlask, vLiquid}|null,
    //     sensor: {P_total_kPa, P_air_kPa, stable, drift_kPa, T0_celsius, P0_kPa, PvapT0_kPa, baselineStable, transport,
    //              T_flask_celsius(센서 압력으로 계산한 플라스크 속 온도), T_source("sensor" 온도 센서 — 2026-12-11. 2026-12-12 2차부터
    //              늘 "sensor": 온도계 모드 없앰. 측정점은 페이지에만 있어 "manual" 은 더 생기지 않음 — CSV 의 '온도계' 값은 형식 호환으로만 남김)}|null }
    const measurementPoints = [];
    let measureCounter = 0;
    let exportedRevision = 0;       // 마지막 CSV 저장 시점의 측정점 변경 번호 (저장 안 한 측정점 경고용)
    let pointsRevision = 0;
    let currentMode = "mock";       // "mock"(시뮬레이션) | "vernier"(센서)
    let mbl = null;                 // initVaporMbl API (아래에서 생성)

    const getInputs = () => ({
        vFlask:  Number(dom.vFlaskSel.value),
        vLiquid: Number(dom.vLiquidIn.value),
        liquid:  dom.liquidTypeSel.value,
    });

    function validate() {
        // fixup 15b — V_liquid + tConfirmed 둘 다 OK 시만 시작 enable
        // fixup 15m — V_gas 칸 자동 채워짐 (OK 시 vGasInput.value 설정, error 시 "—")
        //             가드 노트 = error 시만 텍스트 (OK 시 V_gas 칸이 시각화)
        const { vFlask, vLiquid } = getInputs();
        const maxLiquid = 0.5 * vFlask;
        dom.vLiquidIn.max = String(maxLiquid);
        let liquidOk;
        if (!Number.isFinite(vLiquid) || vLiquid <= 0) {
            dom.guardNote.textContent = "액체 부피는 0 보다 커야 합니다.";
            dom.guardNote.dataset.state = "error";
            dom.vGasInput.value = "—";
            liquidOk = false;
        } else if (vLiquid > maxLiquid) {
            dom.guardNote.textContent = `액체 부피 상한 ${maxLiquid} mL 초과 (V_liquid ≤ 0.5·V_flask).`;
            dom.guardNote.dataset.state = "error";
            dom.vGasInput.value = "—";
            liquidOk = false;
        } else {
            dom.guardNote.textContent = "";
            dom.guardNote.dataset.state = "ok";
            dom.vGasInput.value = String(vFlask - vLiquid);
            liquidOk = true;
        }
        // 시뮬 실행 중(world 존재)에는 항상 비활성 — 이전: 시작 직후 applyTemperature → validate 가
        // 버튼을 다시 켜서 두 번 누르면 시뮬이 2개 겹쳐 생성되고 [초기화]로도 하나가 남았음
        dom.btnStart.disabled = Boolean(world) || !tConfirmed || !liquidOk;
        return liquidOk;
    }

    // fixup 15b — T 카드 가드 메시지 갱신 (tConfirmed 기반)
    function updateGuardMessage() {
        if (!tConfirmed) {
            dom.tGuard.textContent = "온도를 입력하세요";
            dom.tGuard.dataset.state = "error";
        } else {
            dom.tGuard.textContent = "";
            dom.tGuard.dataset.state = "ok";
        }
    }

    // fixup 15b — T 잠금 해제 (수정 또는 재설정 트리거)
    function unlockTemperature() {
        tConfirmed = false;
        dom.tInput.disabled = false;
        const buttons = dom.tPresets.querySelectorAll(".vapor-t-preset-btn");
        buttons.forEach(b => b.disabled = false);
        dom.tApply.textContent = "입력";
        if (dom.tInputRow) dom.tInputRow.classList.remove("is-dirty");
        updateGuardMessage();
        validate();
    }

    dom.vFlaskSel.addEventListener("change", validate);
    dom.vLiquidIn.addEventListener("input",  validate);

    // ── 측정 모드 (🖥 시뮬레이션 / 📡 Vernier 센서) ──
    // 모드 전환 = 화면 전환. 센서 연결·기준(T₀·P₀)은 시뮬레이션 화면에 갔다 와도 유지 (해제는 센서 패널의 [연결 해제]).
    // Vernier 센서 모드 (2026-12-11 개편): 실험 설정 줄·시뮬레이션 + 카드 줄을 숨기고 센서 패널 하나만 —
    //   패널 왼쪽의 입자 그림(sensorWorld — 250 mL 플라스크 · 물 10 mL 로 그림. 실제 플라스크 크기와는 무관)이 온도 센서가 잰
    //   플라스크 속 물 온도를 따라 저절로 돎 ([실험 시작] 없음). 시뮬레이션 모드의 시뮬레이션(world)과는 따로 — 서로의 온도를 바꾸지 않음.
    //   2026-12-12 2차: 기체 압력 센서와 온도 센서 둘 다 필요 (온도계 모드 없앰)
    const MODE_HELP = {
        mock: "시뮬레이션: 온도를 입력하고 [실험 시작]을 누르세요.",
        vernier: "Vernier 센서: 기체 압력 센서(GDX-GP)로 플라스크 속 압력을, 온도 센서(GDX-TMP)로 플라스크 속 물 온도를 잽니다 " +
                 "(두 센서 모두 필요 · 컴퓨터의 크롬·엣지). 아래 '지금 할 일'을 따라가세요.",
    };

    // T+P 카드 압력 칸 이름 — '평형'은 [⊕ 평형 확정] 뒤(배지 '평형 확정 ★')에만 붙임.
    // 그 전 시뮬 값은 0에서 오르는 중인 순간 압력이라 '평형 증기 압력'으로 부르면 오개념 소지 (prompts-17).
    let pressureLabelShown = "";
    function refreshPressureLabel() {
        let html;
        if (world && world._equilibriumState === "confirmed") html = "증기 압력 P<sub>vap</sub> (시뮬레이션 · 평형)";
        else html = "증기 압력 P<sub>vap</sub> (시뮬레이션)";
        if (html !== pressureLabelShown) {
            dom.tpPressureLabel.innerHTML = html;
            pressureLabelShown = html;
        }
    }

    function setGauge(p) {
        if (Number.isFinite(p)) {
            dom.pressureVal.textContent = p.toFixed(2);
            // fixup 15s — 압력계 바늘 angle (P/30×180-90 clamp ±90°)
            const angle = Math.max(-90, Math.min(90, (p / 30) * 180 - 90));
            dom.gaugeNeedle.style.transform = `rotate(${angle}deg)`;
        } else {
            dom.pressureVal.textContent = "—";
            dom.gaugeNeedle.style.transform = "rotate(-90deg)";
        }
    }

    // T+P 카드 — 시뮬레이션 P (이 카드는 시뮬레이션 모드에만 보임 — 센서 모드의 측정값은 센서 패널에, 2026-12-11)
    function refreshPressureCard() {
        setGauge(world ? world.pressureKPa : null);
    }

    // ── 센서 모드 입자 그림 (2026-12-11) — 250 mL 플라스크 · 물 10 mL 로 그림 (실제 플라스크 크기를 주장하지 않음 —
    //    증기 압력은 크기와 무관). vapor-mbl.js 가 250 ms 마다 넘기는
    //    display.simT_celsius (온도 센서가 잰 플라스크 속 물 온도 — 값이 끊기면 마지막 값)를 2 Hz 이하로 따라감
    //    (VaporWorld.followTemperature — 평형 판정·속도 버퍼를 지우지 않음). 처음 온도가 들어올 때 만들고 저절로 돎.
    //    입자 = 수증기만 (공기는 센서 패널의 압력 막대 '공기 몫'). 이 시뮬레이션의 압력 값은 화면에 내지 않음 (측정값만).
    const SENSOR_SIM_FLASK_ML = 250;
    const SENSOR_SIM_LIQUID_ML = 10;
    const SENSOR_SIM_LIQUID = "water";
    const SENSOR_SIM_FOLLOW_MS = 500;
    const SENSOR_SIM_RATE_MS = 500;
    const SENSOR_RATE_RECENT_SEC = 120;   // 증발·응축 속도 그래프 = 최근 2분 (2026-12-12 2차)
    let sensorWorld = null;
    let sensorP5 = null;
    let sensorFollowAt = -Infinity;
    let sensorRateAt = -Infinity;
    const mblPlaceholderEl = dom.mblCanvasCt.querySelector(".vapor-canvas-placeholder");

    // 보이지 않는 쪽 입자 그림은 멈춤 (CPU 절약). 다시 돌리면 멈춘 동안의 시간은 vaporAdvanceFrame 이 평형 판정·경과 시계에서 뺌
    function setSketchRunning(handle, on) {
        if (!handle) return;
        try {
            if (on) handle.loop(); else handle.noLoop();
        } catch (_) { /* p5 인스턴스가 이미 제거됨 */ }
    }

    function followSensorTemperature(d) {
        const T = d ? d.simT_celsius : null;
        if (!Number.isFinite(T)) return;
        const Tc = Math.min(T_MAX_INPUT, Math.max(T_MIN_INPUT, T));
        const now = performance.now();
        if (!sensorWorld) {
            // 수증기 점 = 시뮬레이션 모드의 절반 (2026-12-12, vaporSensorWorldConfig — 위 절)
            sensorWorld = new VaporWorld(vaporSensorWorldConfig(cfg), SENSOR_SIM_FLASK_ML, SENSOR_SIM_LIQUID_ML, SENSOR_SIM_LIQUID);
            sensorWorld.setTemperature(Tc);
            if (mblPlaceholderEl) mblPlaceholderEl.style.display = "none";
            sensorP5 = mountVaporSketch(sensorWorld, dom.mblCanvasCt);
            setSketchRunning(sensorP5, currentMode === "vernier");
            sensorFollowAt = now;
            console.log(`[Vapor] 센서 모드 입자 그림 시작 — ${SENSOR_SIM_FLASK_ML} mL · 물 ${SENSOR_SIM_LIQUID_ML} mL · T=${Tc.toFixed(1)}°C`);
            return;
        }
        if (now - sensorFollowAt < SENSOR_SIM_FOLLOW_MS) return;
        sensorFollowAt = now;
        sensorWorld.followTemperature(Tc);
    }

    function refreshSensorRate() {
        if (!sensorWorld) return;
        const now = performance.now();
        if (now - sensorRateAt < SENSOR_SIM_RATE_MS) return;
        sensorRateAt = now;
        dom.mblEvap.textContent = (sensorWorld.evapEMA == null) ? "—" : sensorWorld.evapEMA.toFixed(2);
        dom.mblCond.textContent = (sensorWorld.condEMA == null) ? "—" : sensorWorld.condEMA.toFixed(2);
        if (typeof drawVaporRateGraph2D === "function" && typeof vaporMblFitCanvas === "function") {
            const fit = vaporMblFitCanvas(dom.mblRateCanvas);   // 그리기 좌표 = CSS 픽셀 (캔버스 폭 = 패널 폭)
            // 범례 = 증발·응축 (시뮬레이션 모드와 같은 말). 최근 2분만, 세로축 = 그 구간 범위 (2026-12-12 2차 — 천천히 데울 때의
            // 작은 차이가 0 기준 긴 그래프에서는 겹쳐 보임, drawVaporRateGraph2D 머리말)
            if (fit) drawVaporRateGraph2D(fit.ctx, sensorWorld, cfg, fit.W, fit.H, { recentSec: SENSOR_RATE_RECENT_SEC });
        }
        if (typeof drawVaporCountGraph2D === "function" && typeof vaporMblFitCanvas === "function") {   // 수증기 입자 수 (2026-12-12)
            const fitN = vaporMblFitCanvas(dom.mblCountCanvas);
            if (fitN) drawVaporCountGraph2D(fitN.ctx, sensorWorld, cfg, fitN.W, fitN.H);
        }
    }

    function setMode(mode) {
        currentMode = mode;
        document.querySelectorAll(".vapor-mode-btn").forEach((b) => {
            b.classList.toggle("is-active", b.dataset.mode === mode);
            b.setAttribute("aria-pressed", String(b.dataset.mode === mode));   // 화면 낭독기용 선택 상태
        });
        const sensor = mode === "vernier";
        dom.mblPanel.hidden = !sensor;
        dom.setupRow.hidden = sensor;
        dom.simRow.hidden = sensor;
        dom.modeHelp.textContent = MODE_HELP[mode] || "";
        refreshPressureLabel();
        // 보이는 쪽 입자 그림만 돌림 (시뮬레이션 모드 = world, 센서 모드 = sensorWorld)
        setSketchRunning(p5Handle, !sensor);
        setSketchRunning(sensorP5, sensor);
        if (sensor && mbl) mbl.enter();
        refreshPressureCard();
    }

    document.querySelectorAll(".vapor-mode-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            if (btn.disabled || btn.dataset.mode === currentMode) return;
            setMode(btn.dataset.mode);
        });
    });

    // ── T 컨트롤 (fixup 15b — number input + 5 프리셋 + 입력/수정 토글 + 잠금) ──
    function applyTemperature(rawT) {
        const parsed = parseFloat(rawT);
        let T;
        if (!Number.isFinite(parsed) || parsed < T_MIN_INPUT || parsed > T_MAX_INPUT) {
            T = lastValidT;
            dom.tInput.value = String(T);
        } else {
            T = parsed;
            lastValidT = T;
        }
        const buttons = dom.tPresets.querySelectorAll(".vapor-t-preset-btn");
        buttons.forEach(b => {
            b.classList.toggle("is-active", Number(b.dataset.temp) === T);
        });
        if (dom.tInputRow) dom.tInputRow.classList.remove("is-dirty");
        if (world) {
            world.setTemperature(T);
            console.log(`[Vapor] T 변경 = ${T}°C · evap_rate = ${world.evapRatePerParticlePerSec().toFixed(4)}/입자/s`);
        }
        // fixup 15b — 확정 후 잠금 + 라벨 토글 + 가드 + 시작 enable
        tConfirmed = true;
        dom.tInput.disabled = true;
        buttons.forEach(b => b.disabled = true);
        dom.tApply.textContent = "수정";
        updateGuardMessage();
        validate();
    }
    // 직접 입력 = dirty 표시만, 확정 X (입력 버튼 또는 Enter 시 확정)
    dom.tInput.addEventListener("input", () => {
        if (dom.tInputRow) dom.tInputRow.classList.add("is-dirty");
    });
    dom.tInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            if (!tConfirmed) applyTemperature(dom.tInput.value);
        }
    });
    // 입력/수정 토글 (fixup 15b)
    dom.tApply.addEventListener("click", () => {
        if (!tConfirmed) {
            applyTemperature(dom.tInput.value);
        } else {
            unlockTemperature();
        }
    });
    // 프리셋 = 즉시 반영 (잠금 시 disabled 라 자연 차단)
    dom.tPresets.addEventListener("click", (e) => {
        const btn = e.target.closest(".vapor-t-preset-btn");
        if (!btn || btn.disabled || tConfirmed) return;
        dom.tInput.value = String(btn.dataset.temp);
        if (dom.tInputRow) dom.tInputRow.classList.add("is-dirty");
        // fixup 15o — applyTemperature 자동 호출 폐기. 학생 [입력] 클릭 / Enter 명시 확정 강제.
    });

    // ── 측정점 표 + P-T 그래프 ──
    function renderMeasurementTable() {
        const n = measurementPoints.length;
        dom.btnClearPoints.disabled = n === 0;
        dom.btnExportCsv.disabled = n === 0;
        dom.btnExportCsv.title = n === 0 ? "측정점을 먼저 기록하세요" : "측정점 전체를 CSV 파일로 저장";
        if (n === 0) {
            dom.measureTbody.innerHTML =
                `<tr class="vapor-measure-empty"><td colspan="6">아직 측정점이 없습니다. 시뮬레이션은 [⊕ 평형 확정], 센서는 [측정점 기록]으로 추가합니다.</td></tr>`;
            return;
        }
        // fixup 15j — 이론 컬럼 폐기 (단일 측정값). pt.Ptheor 는 P-T 그래프 회색 점선·CSV 용 보존.
        const rows = measurementPoints.map((pt) => {
            const isSensor = pt.source === "sensor";
            const tStr = (!isSensor && pt.t != null) ? pt.t.toFixed(0) : "—";
            const unstable = isSensor && pt.sensor && !pt.sensor.stable;
            const srcCell = isSensor
                ? `센서${unstable ? ' <span class="vapor-src-flag" title="압력이 일정하기 전에 기록함">*</span>' : ""}`
                : "시뮬레이션";
            return `<tr data-pt-idx="${pt.idx}" class="vapor-row-${isSensor ? "sensor" : "sim"}">
                <td>${pt.idx}</td>
                <td class="vapor-src-cell">${srcCell}</td>
                <td>${pt.T.toFixed(1)}</td>
                <td>${pt.P.toFixed(2)}</td>
                <td>${tStr}</td>
                <td><button type="button" class="vapor-row-delete-btn" data-del-idx="${pt.idx}">삭제</button></td>
            </tr>`;
        }).join("");
        dom.measureTbody.innerHTML = rows;
    }

    function pointsChanged() {
        pointsRevision += 1;
        renderMeasurementTable();
        drawPTGraph();
        drawLnPGraph();   // 숨겨져 있어도 그림 — 버튼으로 바꾸면 바로 보이게
        // 측정점 3개부터 AI 튜터 Q1–Q4 탭이 열림 (vapor-tutor.js — 튜터 파일이 없어도 측정은 그대로 되게 typeof 로 확인)
        if (typeof vaporUpdateTabAvailability === "function") vaporUpdateTabAvailability(measurementPoints.length);
    }

    dom.measureTbody.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-del-idx]");
        if (!btn) return;
        const idx = Number(btn.dataset.delIdx);
        const pos = measurementPoints.findIndex(p => p.idx === idx);
        if (pos >= 0) {
            measurementPoints.splice(pos, 1);
            pointsChanged();
        }
    });

    function recordEquilibrium() {
        // fixup 15n — confirm 직후 호출 (equilibriumReached = legacy alias = confirmed)
        if (!world || !world.equilibriumConfirmed) return;
        measureCounter += 1;
        const { vFlask, vLiquid } = getInputs();   // 시뮬 실행 중에는 입력이 잠겨 있어 시뮬 조건과 같음
        const pt = {
            idx: measureCounter,
            source: "sim",
            T: world.T_celsius,
            P: world.pressureKPa,
            t: world.equilibriumReachedAtSec,
            Ptheor: world.theoreticalPVap_kPa,
            recordedAt: Date.now(),
            sim: { vFlask, vLiquid },
            sensor: null,
        };
        measurementPoints.push(pt);
        pointsChanged();
        console.log(`[Vapor] 측정점 추가 — #${pt.idx} T=${pt.T} P=${pt.P.toFixed(2)} t=${pt.t?.toFixed(0)}s`);
    }

    // 센서 [측정점 기록] (vapor-mbl.js) → 측정점 번호 반환
    function addSensorPoint(data) {
        measureCounter += 1;
        const pt = {
            idx: measureCounter,
            source: "sensor",
            T: data.T,
            P: data.P,
            t: null,
            Ptheor: data.Ptheor ?? null,
            recordedAt: data.recordedAt ?? Date.now(),   // [측정점 기록]을 누른 시각 (확인 창을 닫은 시각이 아님)
            sim: null,
            sensor: data.sensor || null,
        };
        measurementPoints.push(pt);
        pointsChanged();
        return pt.idx;
    }

    // ── 측정점 CSV 저장 (보일 '측정점 CSV 저장'과 같은 logger.js downloadCSV, BOM 포함) ──
    // 센서 행: 증기 압력 = 보정값, 전체 압력·공기 분압·기준(T₀·P₀)도 함께 기록 (보정 재계산·검토용)
    function formatLocalDateTime(ms) {
        const d = new Date(ms);
        const pad = (v) => String(v).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
               `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    }
    function exportMeasurementsCsv() {
        if (measurementPoints.length === 0) return;
        const num = (v, digits) => (Number.isFinite(v) ? v.toFixed(digits) : "");
        const headers = [
            "번호", "출처", "온도_C", "증기압력_kPa", "기준표_증기압력_kPa", "기록시각",
            "시뮬_평형도달_s", "시뮬_플라스크_mL", "시뮬_액체_mL",
            "센서_전체압력_kPa", "센서_공기분압_kPa", "센서_압력일정", "센서_10초변화_kPa",
            "기준_T0_C", "기준_P0_kPa", "기준표_증기압력_T0_kPa", "센서_연결방식",
            "기준_압력일정",   // 18열 (2026-11-27 추가): 그 행을 보정한 기준(T₀·P₀)을 압력이 일정할 때 기록했는지
            "센서_플라스크추정온도_C",   // 19열 (2026-12-11): 기록할 때 센서 압력으로 계산한 플라스크 속 온도 (계산 못 하면 빈 칸)
            "센서_온도출처",             // 20열 (2026-12-11): 온도_C(물 온도)를 어디서 얻었나 — 온도 센서 (2026-12-12 2차부터 늘. '온도계'는 그 전 측정점)
        ];
        const rows = measurementPoints.map((pt) => {
            const s = pt.sensor;
            const sim = pt.sim;
            return [
                pt.idx,
                pt.source === "sensor" ? "센서" : "시뮬레이션",
                num(pt.T, 1),
                num(pt.P, 2),
                num(pt.Ptheor, 2),
                pt.recordedAt ? formatLocalDateTime(pt.recordedAt) : "",
                sim ? num(pt.t, 0) : "",
                sim ? num(sim.vFlask, 0) : "",
                sim ? num(sim.vLiquid, 0) : "",
                s ? num(s.P_total_kPa, 2) : "",
                s ? num(s.P_air_kPa, 2) : "",
                s ? (s.stable ? "예" : "아니오") : "",
                s ? num(s.drift_kPa, 2) : "",
                s ? num(s.T0_celsius, 1) : "",
                s ? num(s.P0_kPa, 2) : "",
                s ? num(s.PvapT0_kPa, 2) : "",
                s ? (s.transport === "usb" ? "USB" : "블루투스") : "",
                (s && typeof s.baselineStable === "boolean") ? (s.baselineStable ? "예" : "아니오") : "",
                s ? num(s.T_flask_celsius, 1) : "",
                s ? (s.T_source === "sensor" ? "온도 센서" : s.T_source === "manual" ? "온도계" : "") : "",
            ];
        });
        downloadCSV(`vapor_measurements_${formatTimestampForFilename(new Date())}.csv`, headers, rows);
        exportedRevision = pointsRevision;
    }
    dom.btnExportCsv.addEventListener("click", exportMeasurementsCsv);
    // fixup 15n — [평형 확정] 클릭 = world.confirmEquilibrium() + recordEquilibrium() 통합 (단일 학습 액션)
    dom.btnRecord.addEventListener("click", () => {
        if (!world) return;
        const ok = world.confirmEquilibrium();
        if (ok) recordEquilibrium();
    });
    dom.btnClearPoints.addEventListener("click", () => {
        if (measurementPoints.length === 0) return;
        const unsaved = pointsRevision !== exportedRevision;
        const ok = window.confirm(`측정점 ${measurementPoints.length}개를 모두 지울까요?` +
            (unsaved ? "\nCSV로 저장하지 않은 측정점은 되살릴 수 없습니다." : ""));
        if (!ok) return;
        measurementPoints.length = 0;
        measureCounter = 0;
        pointsChanged();
    });

    // '기준 표 값 보기' (2026-12-16) — 두 그래프(P–T·ln P–1/T) 같이. 처음 = 꺼짐 (새로 고침 때 브라우저가 체크를 되살리지 않게
    // autocomplete="off" + 여기서 한 번 더 끔). 바꾸면 두 그래프를 다시 그림.
    dom.graphRef.checked = false;
    const refCurveOn = () => dom.graphRef.checked;
    dom.graphRef.addEventListener("change", () => {
        drawPTGraph();
        drawLnPGraph();
    });

    function drawPTGraph() {
        const W = ptGraph.W;   // 논리 크기 380×240 (캔버스 픽셀이 아님 — DPR 은 fit() 의 변환이 맡음)
        const H = ptGraph.H;
        ptGraph.fit();
        const T_min = cfg.pt_graph_T_min_celsius ?? 20;
        const T_max = cfg.pt_graph_T_max_celsius ?? 70;
        const P_min = cfg.pt_graph_P_min_kpa ?? 0;
        const P_max = cfg.pt_graph_P_max_kpa ?? 35;
        const padL = 42, padR = 12, padT = 14, padB = 30;
        const innerW = W - padL - padR;
        const innerH = H - padT - padB;

        ptCtx.clearRect(0, 0, W, H);
        ptCtx.fillStyle = "#fff";
        ptCtx.fillRect(0, 0, W, H);

        const mapX = (T) => padL + ((T - T_min) / (T_max - T_min)) * innerW;
        const mapY = (P) => padT + innerH - ((P - P_min) / (P_max - P_min)) * innerH;

        // axes
        ptCtx.strokeStyle = "#cbd5e1";
        ptCtx.lineWidth = 1;
        ptCtx.beginPath();
        ptCtx.moveTo(padL, padT);
        ptCtx.lineTo(padL, padT + innerH);
        ptCtx.lineTo(padL + innerW, padT + innerH);
        ptCtx.stroke();

        // ticks + labels
        ptCtx.fillStyle = "#94a3b8";
        ptCtx.font = "10px sans-serif";
        ptCtx.textAlign = "center";
        ptCtx.textBaseline = "top";
        for (let T = 30; T <= 70; T += 10) {
            const x = mapX(T);
            ptCtx.beginPath();
            ptCtx.moveTo(x, padT + innerH);
            ptCtx.lineTo(x, padT + innerH + 3);
            ptCtx.stroke();
            ptCtx.fillText(`${T}`, x, padT + innerH + 5);
        }
        ptCtx.textAlign = "right";
        ptCtx.textBaseline = "middle";
        for (let P = 5; P <= 30; P += 5) {
            const y = mapY(P);
            ptCtx.beginPath();
            ptCtx.moveTo(padL - 3, y);
            ptCtx.lineTo(padL, y);
            ptCtx.stroke();
            ptCtx.fillText(`${P}`, padL - 5, y);
        }
        ptCtx.fillStyle = "#475569";
        ptCtx.textAlign = "center";
        ptCtx.textBaseline = "alphabetic";
        ptCtx.fillText("T (°C)", padL + innerW / 2, H - 8);
        ptCtx.save();
        ptCtx.translate(12, padT + innerH / 2);
        ptCtx.rotate(-Math.PI / 2);
        ptCtx.fillText("P_vap (kPa)", 0, 0);
        ptCtx.restore();

        // 기준 표 곡선 (점선) — 표가 그래프 T 범위보다 넓으므로 범위 안 첫 점에서 시작.
        // '기준 표 값 보기'에 체크했을 때만 (2026-12-16 — 처음에는 학생 측정점만 보고, 비교할 때 켬)
        const liquid = (world?.liquidType) ?? dom.liquidTypeSel.value ?? "water";
        const tbl = cfg.liquids?.[liquid]?.p_vap_table_celsius_to_kpa;
        if (refCurveOn() && Array.isArray(tbl) && tbl.length >= 2) {
            ptCtx.strokeStyle = "#94a3b8";
            ptCtx.setLineDash([4, 4]);
            ptCtx.lineWidth = 1.4;
            ptCtx.beginPath();
            let started = false;
            for (let i = 0; i < tbl.length; i++) {
                const [T, P] = tbl[i];
                if (T < T_min || T > T_max) continue;
                const x = mapX(T);
                const y = mapY(Math.min(P, P_max));
                if (!started) { ptCtx.moveTo(x, y); started = true; }
                else ptCtx.lineTo(x, y);
            }
            ptCtx.stroke();
            ptCtx.setLineDash([]);
        }

        // 측정점 + 연결선 — 출처별 (시뮬레이션 = 파랑 원, 센서 = 주황 사각). 그래프 T 범위 밖 점은 표·CSV 에만.
        const minPtsForCurve = cfg.pt_graph_min_points_for_curve ?? 4;
        const clampP = (P) => Math.max(P_min, Math.min(P, P_max));
        const SERIES = [
            { source: "sim",    line: "#2563eb", dot: "#1d4ed8", square: false },
            { source: "sensor", line: "#ea580c", dot: "#c2410c", square: true },
        ];
        for (const s of SERIES) {
            const pts = measurementPoints
                .filter((p) => (p.source || "sim") === s.source && Number.isFinite(p.P) && p.T >= T_min && p.T <= T_max)
                .sort((a, b) => a.T - b.T);
            if (pts.length === 0) continue;
            if (pts.length >= minPtsForCurve) {
                ptCtx.strokeStyle = s.line;
                ptCtx.lineWidth = 1.6;
                ptCtx.beginPath();
                pts.forEach((pt, i) => {
                    const x = mapX(pt.T);
                    const y = mapY(clampP(pt.P));
                    if (i === 0) ptCtx.moveTo(x, y);
                    else ptCtx.lineTo(x, y);
                });
                ptCtx.stroke();
            }
            ptCtx.fillStyle = s.dot;
            for (const pt of pts) {
                const x = mapX(pt.T);
                const y = mapY(clampP(pt.P));
                ptCtx.beginPath();
                if (s.square) ptCtx.rect(x - 4, y - 4, 8, 8);
                else ptCtx.arc(x, y, 4, 0, Math.PI * 2);
                ptCtx.fill();
            }
        }
    }
    drawPTGraph();

    // ── ln P – 1/T 그래프 (2026-11-27, docs/17 §20) ──
    // P–T 그래프와 같은 측정점·같은 온도 범위(pt_graph_T_min/max_celsius)·같은 색과 모양.
    // x = 1/T (10⁻³ K⁻¹ — 왼쪽이 높은 온도, 위쪽에 °C 보조 눈금), y = ln(P/kPa) (0 = 1 kPa … ln pt_graph_P_max_kpa).
    // 같은 출처 측정점이 3개 이상이면 최소제곱 직선(같은 색)을 긋고, 그래프 아래 #vapor-lnp-estimate 에 출처별 기울기·ΔH_vap.
    // 계산은 위 최상위 순수 함수 (vaporLnPEstimate → vaporLnPFit, 글은 vaporLnPEstimateText).
    function drawLnPGraph() {
        const LNP_SERIES = [   // drawPTGraph 의 SERIES 와 같은 색·모양 (시뮬레이션 = 파랑 원, 센서 = 주황 사각)
            { source: "sim",    line: "#2563eb", dot: "#1d4ed8", square: false },
            { source: "sensor", line: "#ea580c", dot: "#c2410c", square: true },
        ];
        const W = lnpGraph.W;   // 논리 크기 380×240 (drawPTGraph 와 같음)
        const H = lnpGraph.H;
        lnpGraph.fit();
        const T_min = cfg.pt_graph_T_min_celsius ?? 20;
        const T_max = cfg.pt_graph_T_max_celsius ?? 70;
        const P_max = cfg.pt_graph_P_max_kpa ?? 35;
        const xOfT = (T) => 1000 / (T + VAPOR_LNP_KELVIN);   // 10⁻³ K⁻¹
        const X_min = xOfT(T_max), X_max = xOfT(T_min);
        const Y_min = 0, Y_max = Math.log(P_max);
        const padL = 42, padR = 12, padT = 24, padB = 30;    // 위쪽 10 px 더 = °C 보조 눈금 자리 (P–T 그래프 padT 14)
        const innerW = W - padL - padR;
        const innerH = H - padT - padB;
        const mapX = (x) => padL + ((x - X_min) / (X_max - X_min)) * innerW;
        const mapY = (y) => padT + innerH - ((y - Y_min) / (Y_max - Y_min)) * innerH;
        const clampY = (y) => Math.max(Y_min, Math.min(y, Y_max));
        const c = lnpCtx;

        c.clearRect(0, 0, W, H);
        c.fillStyle = "#fff";
        c.fillRect(0, 0, W, H);

        // axes
        c.strokeStyle = "#cbd5e1";
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(padL, padT);
        c.lineTo(padL, padT + innerH);
        c.lineTo(padL + innerW, padT + innerH);
        c.stroke();

        // x 눈금 (0.1 × 10⁻³ K⁻¹ 간격)
        c.fillStyle = "#94a3b8";
        c.font = "10px sans-serif";
        c.textAlign = "center";
        c.textBaseline = "top";
        for (let k = Math.ceil(X_min * 10 - 1e-9); k <= Math.floor(X_max * 10 + 1e-9); k++) {
            const x = mapX(k / 10);
            c.beginPath();
            c.moveTo(x, padT + innerH);
            c.lineTo(x, padT + innerH + 3);
            c.stroke();
            c.fillText((k / 10).toFixed(1), x, padT + innerH + 5);
        }
        // 위쪽 °C 보조 눈금 — 1/T 축은 오른쪽으로 갈수록 온도가 낮음. 범위 양 끝(20·70 °C)은 축 끝과 겹치므로 뺌
        c.textBaseline = "bottom";
        for (let T = Math.floor(T_min / 10) * 10 + 10; T < T_max; T += 10) {
            c.fillText(`${T} °C`, mapX(xOfT(T)), padT - 6);
        }
        // y 눈금 (ln P 0.5 간격)
        c.textAlign = "right";
        c.textBaseline = "middle";
        for (let k = 1; k * 0.5 <= Y_max + 1e-9; k++) {
            const y = mapY(k * 0.5);
            c.beginPath();
            c.moveTo(padL - 3, y);
            c.lineTo(padL, y);
            c.stroke();
            c.fillText((k * 0.5).toFixed(1), padL - 5, y);
        }
        c.fillStyle = "#475569";
        c.textAlign = "center";
        c.textBaseline = "alphabetic";
        c.fillText("1/T (10⁻³ K⁻¹)", padL + innerW / 2, H - 8);
        // 세로축 이름 'ln(P/kPa)' — 'ln' 만 세리프 (산세리프에서는 소문자 l 이 대문자 I 와 같아 보여 'In' 으로 읽힘.
        // 제목·버튼의 .vapor-ln 과 같은 처리). 두 글꼴 폭을 재서 가운데 맞춤
        const LN_FONT = "11px 'Times New Roman', Times, serif";
        const AXIS_FONT = "10px sans-serif";
        c.save();
        c.translate(12, padT + innerH / 2);
        c.rotate(-Math.PI / 2);
        c.textAlign = "left";
        c.font = LN_FONT;
        const wLn = c.measureText("ln").width;
        c.font = AXIS_FONT;
        const x0 = -(wLn + c.measureText("(P/kPa)").width) / 2;
        c.font = LN_FONT;
        c.fillText("ln", x0, 0);
        c.font = AXIS_FONT;
        c.fillText("(P/kPa)", x0 + wLn, 0);
        c.restore();

        // 기준 표 (회색 점선) — drawPTGraph 와 같은 표, 그래프 온도 범위 안의 행. '기준 표 값 보기'에 체크했을 때만 (2026-12-16)
        const liquid = (world?.liquidType) ?? dom.liquidTypeSel.value ?? "water";
        const tbl = cfg.liquids?.[liquid]?.p_vap_table_celsius_to_kpa;
        if (refCurveOn() && Array.isArray(tbl) && tbl.length >= 2) {
            c.strokeStyle = "#94a3b8";
            c.setLineDash([4, 4]);
            c.lineWidth = 1.4;
            c.beginPath();
            let started = false;
            for (const [T, P] of tbl) {
                if (T < T_min || T > T_max || !(P > 0)) continue;
                const x = mapX(xOfT(T));
                const y = mapY(clampY(Math.log(P)));
                if (!started) { c.moveTo(x, y); started = true; }
                else c.lineTo(x, y);
            }
            c.stroke();
            c.setLineDash([]);
        }

        // 출처별 최소제곱 직선 (그래프 안쪽만 — clip, 쓴 점의 1/T 범위를 양쪽으로 조금 늘림) → 측정점
        const estimates = LNP_SERIES.map((s) => ({
            s, est: vaporLnPEstimate(measurementPoints, { source: s.source, T_min, T_max }),
        }));
        c.save();
        c.beginPath();
        c.rect(padL, padT, innerW, innerH);
        c.clip();
        for (const { s, est } of estimates) {
            const f = est.fit;
            if (!f.ok) continue;
            const ext = 0.02;   // 10⁻³ K⁻¹ (약 13 px)
            const xa = xOfT(f.T_max_C) - ext, xb = xOfT(f.T_min_C) + ext;
            const lnPAt = (x) => f.intercept + f.slope_K * (x / 1000);   // x (10⁻³ K⁻¹) → 1/T (K⁻¹) = x/1000
            c.strokeStyle = s.line;
            c.lineWidth = 1.6;
            c.beginPath();
            c.moveTo(mapX(xa), mapY(lnPAt(xa)));
            c.lineTo(mapX(xb), mapY(lnPAt(xb)));
            c.stroke();
        }
        c.restore();
        for (const { s, est } of estimates) {
            c.fillStyle = s.dot;
            for (const pt of est.points) {
                const x = mapX(xOfT(pt.T));
                const y = mapY(clampY(Math.log(pt.P)));
                c.beginPath();
                if (s.square) c.rect(x - 4, y - 4, 8, 8);
                else c.arc(x, y, 4, 0, Math.PI * 2);
                c.fill();
            }
        }
        renderLnPEstimate(estimates, { T_min, T_max });
    }

    // 그래프 아래 ΔH_vap 추정 — 측정점이 있는 출처마다 한 줄 (시뮬레이션 → 센서 순서), 없으면 안내 한 줄
    function renderLnPEstimate(estimates, range) {
        const el = dom.lnpEstimate;
        el.textContent = "";
        const shown = estimates.filter(({ est }) => est.total > 0);
        if (shown.length === 0) {
            appendWithVapSub(el, `같은 출처(시뮬레이션·센서 따로)의 측정점이 ${VAPOR_LNP_MIN_POINTS}개 이상이면 ` +
                                 "최소제곱 직선의 기울기로 ΔH_vap를 추정합니다.");
            return;
        }
        for (const { s, est } of shown) {
            const line = document.createElement("span");
            line.className = `vapor-lnp-est-line vapor-lnp-est-${s.source}`;
            appendWithVapSub(line, vaporLnPEstimateText(est, range));
            el.appendChild(line);
        }
    }

    // 글 속 'ΔH_vap' 를 ΔH<sub>vap</sub> 로 넣음 (측정점 표 머리 P<sub>vap</sub>·아래 범례와 같은 표기 — 밑줄 표기는 화면에 안 보이게).
    // 글을 만드는 vaporLnPEstimateText 는 그대로 'ΔH_vap' (단위 시험이 읽음). 화면 textContent 는 'ΔHvap'
    function appendWithVapSub(parent, text) {
        text.split("ΔH_vap").forEach((part, i) => {
            if (i > 0) {
                const sub = document.createElement("sub");
                sub.textContent = "vap";
                parent.append("ΔH", sub);
            }
            if (part) parent.append(part);
        });
    }

    // [P–T]·[ln P–1/T] — 같은 자리에서 그래프만 바꿈 (두 그래프는 측정점이 바뀔 때마다 함께 그려 둠). 처음 = P–T
    function setGraphView(view) {
        const ln = view === "lnp";
        dom.ptCanvas.hidden = ln;
        dom.ptNote.hidden = ln;
        dom.lnpCanvas.hidden = !ln;
        dom.lnpNote.hidden = !ln;
        dom.lnpEstimate.hidden = !ln;
        // 제목 — 'ln' 은 세리프 span(.vapor-ln, 버튼과 같음 — 산세리프에서 l 이 I 처럼 보임). textContent 는 'ln P–1/T 그래프' 그대로
        if (ln) {
            const lnSpan = document.createElement("span");
            lnSpan.className = "vapor-ln";
            lnSpan.textContent = "ln";
            dom.graphTitle.replaceChildren(lnSpan, " P–1/T 그래프");
        } else {
            dom.graphTitle.textContent = "P-T 그래프";
        }
        for (const [btn, on] of [[dom.graphViewPt, !ln], [dom.graphViewLnp, ln]]) {
            btn.classList.toggle("is-active", on);
            btn.setAttribute("aria-pressed", String(on));   // 화면 낭독기용 선택 상태 (측정 모드 버튼과 같음)
        }
    }
    dom.graphViewPt.addEventListener("click", () => setGraphView("pt"));
    dom.graphViewLnp.addEventListener("click", () => setGraphView("lnp"));
    setGraphView("pt");
    drawLnPGraph();

    // 화면 밀도(DPR)가 바뀌면 (창을 DPR 이 다른 모니터로 옮김·브라우저 확대·축소) P–T·ln P–1/T 그래프를 새 밀도로 다시 그림 (2026-11-28).
    // 이 둘은 측정점이 바뀔 때만 그리므로 여기서 다시 그림 (속도 그래프는 시뮬레이션 실행 중 0.2 s 마다 그리며 그때 fit() 이 맞춤).
    // 신호 둘 — matchMedia (resolution: Ndppx) 의 change: 그 DPR 에서만 맞는 조건이라 바뀔 때마다 새 DPR 로 다시 걺 (창 크기가 그대로인
    // 모니터 이동도 잡음) · window resize (확대·축소). 캔버스 픽셀 수가 이미 맞으면 다시 그리지 않음. 둘 다 오지 않는 브라우저에서도
    // 다음 그리기에서 fit() 이 맞춤.
    function refitPointGraphs() {
        if (ptGraph.stale() || lnpGraph.stale()) {
            drawPTGraph();
            drawLnPGraph();
        }
    }
    function watchDprChange() {
        if (typeof window.matchMedia !== "function") return;
        const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
        const onChange = () => {
            if (mq.removeEventListener) mq.removeEventListener("change", onChange);
            else if (mq.removeListener) mq.removeListener(onChange);
            refitPointGraphs();
            watchDprChange();
        };
        if (mq.addEventListener) mq.addEventListener("change", onChange);
        else if (mq.addListener) mq.addListener(onChange);   // 옛 Safari (MediaQueryList 에 addEventListener 없음)
    }
    watchDprChange();
    window.addEventListener("resize", refitPointGraphs);

    // ── 시작 ──
    dom.btnStart.addEventListener("click", () => {
        if (world) return;   // 이미 실행 중 — 중복 시뮬 생성 차단
        // fixup 15b — 이중 안전망 (disabled 우회 시 차단)
        if (!tConfirmed) return;
        if (!validate()) return;
        const { vFlask, vLiquid, liquid } = getInputs();

        dom.vFlaskSel.disabled = true;
        dom.vLiquidIn.disabled = true;
        dom.liquidTypeSel.disabled = true;
        dom.btnStart.disabled = true;
        dom.btnReset.disabled = false;

        if (placeholderEl) placeholderEl.style.display = "none";

        world = new VaporWorld(cfg, vFlask, vLiquid, liquid);
        world.setTemperature(Number(dom.tInput.value));
        p5Handle = mountVaporSketch(world, dom.canvasCt);

        const molPerMl = (liquid === "water") ? cfg.water_mol_per_mL : 0;
        const totalMmol = vLiquid * molPerMl * 1000;
        const Nlattice = world.N_total ?? 1;
        const mmolPerParticle = totalMmol / Math.max(Nlattice, 1);
        dom.mmolSpan.textContent = mmolPerParticle.toFixed(3);
        // fixup 15h — latticeCount DOM 폐기 (분자 수 카드 제거)

        applyTemperature(Number(dom.tInput.value));

        console.log(`[Vapor] 시뮬 시작 — V_flask=${vFlask}mL · V_liquid=${vLiquid}mL · liquid=${liquid} · N_lattice=${Nlattice} · T=${world.T_celsius}°C · evap_rate=${world.evapRatePerParticlePerSec().toFixed(4)}/입자/s`);

        if (readoutTimer) clearInterval(readoutTimer);
        readoutTimer = setInterval(() => {
            if (!world) return;
            if (currentMode === "vernier") return;   // 센서 모드에서는 이 카드들이 숨겨짐 — 돌아오면 다음 주기에 갱신
            setGauge(world.pressureKPa);
            refreshPressureLabel();   // [⊕ 평형 확정] 뒤에만 '(시뮬레이션 · 평형)'
            // fixup 15j — 이론값 readout 폐기 (단일 측정값, P-T 그래프 회색 점선만 비교 단서)
            // fixup 15s — 전자시계 풍 "MM:SS" 형식 (LCD/LED 풍 시각 정합)
            const tEq = world.equilibriumReachedAtSec;
            if (tEq != null) {
                const m = Math.floor(tEq / 60);
                const s = Math.floor(tEq % 60);
                dom.eqReachTime.textContent = `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
            } else {
                dom.eqReachTime.textContent = "—:—";
            }
            // fixup 14 — 워밍업 동안 EMA null, "—" 표시
            dom.evapRateEl.textContent = (world.evapEMA == null) ? "—" : world.evapEMA.toFixed(2);
            dom.condRateEl.textContent = (world.condEMA == null) ? "—" : world.condEMA.toFixed(2);
            // 응축/증발 비율 + zone 색 4 상태 (fixup 15d — state 우선, ratio band 차순)
            const evapEma = world.evapEMA;
            const eqState = world._equilibriumState ?? "none";
            if (evapEma != null && evapEma > 0.05) {
                const ratio = world.condEMA / evapEma;
                dom.ratioVal.textContent = ratio.toFixed(2);
                let zone;
                // fixup 15n — state 우선 5 분기 (confirmed / detected 동일 zone, ratio band 차순)
                if (eqState === "confirmed") {
                    zone = "confirmed";
                } else if (eqState === "detected") {
                    zone = "detected";
                } else if (eqState === "exited") {
                    zone = "exit";
                } else if (ratio >= 0.85 && ratio <= 1.15) {
                    // 비율이 1.0 근처여도 평형 감지 전(배지 '평형 근접'·[⊕ 평형 확정] 비활성)에는 노랑 —
                    // 녹색은 배지가 '평형 감지'·'평형 확정'일 때만 (이전: 0.9–1.1 이면 녹색이라 배지·버튼과 어긋났음)
                    zone = "near";
                } else {
                    zone = "none";
                }
                dom.ratioVal.dataset.zone = zone;
            } else {
                dom.ratioVal.textContent = "—";
                dom.ratioVal.dataset.zone = "none";
            }
            // fixup 15h — surfaceCount / gasCount / latticeCount readout 폐기 → 15p gasCount 부활
            // fixup 15s — particlesBar width 갱신 (정적 max 1000, gasCount/1000×100% clamp)
            const nGas = world.gasParticles.length;
            dom.gasCount.textContent = String(nGas);
            dom.particlesBar.style.width = `${Math.min(100, (nGas / 1000) * 100).toFixed(1)}%`;
            // fixup 15n — 5 상태 배지 (none / near / detected / confirmed / exited)
            switch (eqState) {
                case "confirmed":
                    dom.eqBadge.textContent = "평형 확정 ★";
                    dom.eqBadge.dataset.state = "confirmed";
                    break;
                case "detected":
                    dom.eqBadge.textContent = "평형 감지 — 확정 대기";
                    dom.eqBadge.dataset.state = "detected";
                    break;
                case "exited":
                    dom.eqBadge.textContent = "평형 이탈";
                    dom.eqBadge.dataset.state = "exit";
                    break;
                case "near":
                    dom.eqBadge.textContent = "평형 근접";
                    dom.eqBadge.dataset.state = "near";
                    break;
                default:
                    dom.eqBadge.textContent = "평형 비도달";
                    dom.eqBadge.dataset.state = "none";
            }
            dom.elapsedTime.textContent = world.elapsedFormatted;
            // fixup 15n — detected 상태 (자동 감지) + confirmed X 일 때만 [평형 확정] 활성
            dom.btnRecord.disabled = !world.equilibriumDetected || world.equilibriumConfirmed;
            // rate 그래프 (입자 그림 아래) 재렌더 — 데이터는 1초마다 갱신, 5fps 충분
            if (typeof drawVaporRateGraph2D === "function") {
                rateGraph.fit();   // 캔버스 픽셀 = CSS 크기 × DPR (창 크기·DPR 이 바뀌었으면 여기서 다시 맞춤)
                drawVaporRateGraph2D(rateGraph.ctx, world, cfg, rateGraph.W, rateGraph.H);
            }
            if (typeof drawVaporCountGraph2D === "function") {   // 수증기 입자 수 — 같은 rateHistory·시간축 (2026-12-12)
                countGraph.fit();
                drawVaporCountGraph2D(countGraph.ctx, world, cfg, countGraph.W, countGraph.H);
            }
        }, 200);
    });

    dom.btnReset.addEventListener("click", () => {
        if (p5Handle) {
            try { p5Handle.remove(); } catch (_) {}
            p5Handle = null;
        }
        if (readoutTimer) {
            clearInterval(readoutTimer);
            readoutTimer = null;
        }
        world = null;

        dom.vFlaskSel.disabled = false;
        dom.vLiquidIn.disabled = false;
        dom.liquidTypeSel.disabled = false;
        dom.btnReset.disabled = true;

        if (placeholderEl) placeholderEl.style.display = "";
        dom.mmolSpan.textContent = "—";
        // 압력계 — "—"·바늘 0 (-90°)
        refreshPressureCard();
        // fixup 15j — pressureTheor reset 폐기 (DOM 자체 제거)
        // fixup 15s — eqReachTime "—:—" 형식 (LCD 풍 정합)
        dom.eqReachTime.textContent = "—:—";
        dom.evapRateEl.textContent = "—";
        dom.condRateEl.textContent = "—";
        dom.ratioVal.textContent = "—";
        dom.ratioVal.dataset.zone = "none";
        // fixup 15h reset 폐기 → fixup 15p gasCount 부활 → fixup 15s 막대 width reset 추가
        dom.gasCount.textContent = "—";
        dom.particlesBar.style.width = "0%";
        dom.eqBadge.textContent = "평형 비도달";
        dom.eqBadge.dataset.state = "none";
        dom.elapsedTime.textContent = "—";
        dom.btnRecord.disabled = true;
        // rate 그래프 캔버스 클리어
        for (const g of [rateGraph, countGraph]) {   // 수증기 입자 수 그래프도 (2026-12-12)
            g.fit();
            g.ctx.clearRect(0, 0, g.W, g.H);
            g.ctx.fillStyle = "#f8fafc";
            g.ctx.fillRect(0, 0, g.W, g.H);
        }
        // fixup 15b — 재설정 시 T 잠금 해제 (수정 / 재설정 둘 다 unlock 트리거)
        unlockTemperature();
        refreshPressureLabel();
        console.log("[Vapor] 시뮬 리셋. 입력 재오픈 (측정점 표는 유지).");
    });

    updateGuardMessage();
    validate();

    // ── Vernier 센서 패널 (vapor-mbl.js) — 기준(T₀·P₀) + 공기 분압 보정 + 측정점 기록 ──
    // 기준 표 = 실제 플라스크의 액체 (물) — 시뮬레이션 모드의 액체 선택과 따로 (지금은 둘 다 물뿐)
    const getSensorTable = () => cfg.liquids?.[SENSOR_SIM_LIQUID]?.p_vap_table_celsius_to_kpa;
    mbl = (typeof initVaporMbl === "function")
        ? initVaporMbl({
            getTable: getSensorTable,
            onRecordPoint: addSensorPoint,
            getSensorPointCount: () => measurementPoints.filter((p) => p.source === "sensor").length,
            // 표의 센서 측정점 (읽기만) — 패널의 마지막 기록 글·단계 막대·그래프 표시를 표에서 다시 계산 ([측정점 초기화]·행 삭제·기준 다시 기록 뒤, 2026-12-11)
            getSensorPoints: () => measurementPoints.filter((p) => p.source === "sensor"),
            // 결과 단계의 [측정점 CSV 저장] = 측정점 영역의 같은 버튼 · 저장했고 그 뒤 바뀐 것 없음 (단계 막대 '결과' ✓)
            onExport: exportMeasurementsCsv,
            isExported: () => measurementPoints.length > 0 && pointsRevision === exportedRevision,
            // 250 ms 마다 — 입자 그림이 플라스크 속 온도를 따라감 (2 Hz 이하) + 그 증발·응축 속도 (센서 모드에서만 그림)
            onTick: (d) => {
                followSensorTemperature(d);
                if (currentMode === "vernier") refreshSensorRate();
            },
            // '연결 중…' 동안 모드 버튼 잠금 (2026-12-11 — 보일 ui.js setVernierBusy 와 같음, 연결이 끝나면 풂)
            onBusyChange: (busy) => {
                document.querySelectorAll(".vapor-mode-btn").forEach((b) => { b.disabled = busy; });
            },
        })
        : null;
    // 센서 패널 맥락을 읽는 창구 (읽기만 — AI 튜터에 넘기는 것과 같은 객체. 브라우저 시험 tools/e2e-smoke 가 읽음, 2026-12-11 2단계)
    window.PchemVaporSensor = { getContext: () => (mbl ? mbl.getContext() : null) };
    if (!mbl) {
        console.error("[Vapor] 센서 패널 초기화 실패 — vapor-mbl.js 로드 / #vapor-mbl-* 마크업 확인");
        const vbtn = document.querySelector('.vapor-mode-btn[data-mode="vernier"]');
        if (vbtn) { vbtn.disabled = true; vbtn.title = "센서 모듈을 불러오지 못했습니다"; }
    }
    setMode("mock");

    // 저장하지 않은 측정점·대화가 있으면 새로고침·페이지 이동 전에 브라우저 확인 창
    // (측정점·대화는 페이지에만 있어 새로고침하면 사라짐 — 참여자 안내의 '창을 닫기 전에 저장' 보호)
    // 센서 기준(T₀·P₀)을 기록했으면 측정점이 없어도 확인 — 플라스크가 수조에 들어간 뒤에는 실온 기준을 다시 잡을 수 없음.
    // (연결만 된 상태는 버튼 한 번으로 다시 연결되므로 묻지 않음)
    window.addEventListener("beforeunload", (e) => {
        const unsavedPoints = measurementPoints.length > 0 && pointsRevision !== exportedRevision;
        const unsavedChat = Boolean(window.PchemVaporTutor?.hasUnsavedConversation?.());
        const sensorBaseline = Boolean(mbl?.hasBaseline?.());
        if (unsavedPoints || unsavedChat || sensorBaseline) {
            e.preventDefault();
            e.returnValue = "";
        }
    });

    // ─────────────────────────────────────────────────────────
    // fixup 17a — AI 튜터 통합 (tutor.js createTutor factory 재사용).
    // boyle/dalton 동일 패턴: vaporConfig + window.PchemTutorModule.createTutor 호출.
    // 학생 평형 결정 메커니즘 (15n) + 시뮬 시각 단서 (15s) 통합 컨텍스트 자동 주입.
    // 센서 모드: 측정 모드·센서 상태(보정된 증기 압력만)도 맥락에 포함.
    // ─────────────────────────────────────────────────────────
    // 센서 모드: 맥락의 시뮬레이션 = 센서 패널의 입자 그림 (250 mL · 물 10 mL, 플라스크 속 온도를 따라감 — 2026-12-11)
    initVaporTutor({
        cfg,
        getInputs: () => (currentMode === "vernier"
            ? { vFlask: SENSOR_SIM_FLASK_ML, vLiquid: SENSOR_SIM_LIQUID_ML, liquid: SENSOR_SIM_LIQUID }
            : getInputs()),
        getMeasurementPoints: () => measurementPoints,
        getWorld: () => (currentMode === "vernier" ? sensorWorld : world),
        getMode: () => currentMode,
        getSensorContext: () => (mbl ? mbl.getContext() : null),
    });

    window.CastPractice?.vapor({   // 검토용
        loadPoints: (points) => {
            const { vFlask, vLiquid, liquid } = getInputs();
            const table = cfg.liquids?.[liquid]?.p_vap_table_celsius_to_kpa;
            for (const p of points) {
                measureCounter += 1;
                measurementPoints.push({
                    idx: measureCounter, source: "sim", T: p.T, P: p.P, t: p.t,
                    Ptheor: vaporInterpolatePvap(table, p.T), recordedAt: Date.now(),
                    sim: { vFlask, vLiquid }, sensor: null,
                });
            }
            pointsChanged();
            exportedRevision = pointsRevision;
        },
        setTemperature: (T) => {
            if (tConfirmed) unlockTemperature();
            dom.tInput.value = String(T);
            applyTemperature(T);
        },
        start: () => { dom.btnStart.click(); return world; },
    });
}
