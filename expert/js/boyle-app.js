// =============================================================
// boyle-app.js — 보일 법칙 페이지 초기화 initBasicApp (입자 시뮬레이션·센서 모드·정보/측정/분석 패널·온도 조절·연속 로그 CSV)
//   2026-11-27 구조 정리 7단계: main.js 에서 한 글자도 바꾸지 않고 옮김 (아래 주석의 'main.js' 는 옮기기 전 위치).
// =============================================================
// 제공 (최상위 전역):
//   async function initBasicApp(params) — main.js 디스패처가 data-page="boyle"(또는 미지정)일 때 config/params.json 내용으로 부름
//   const REFERENCE_TEMP_K · REFERENCE_RMS · REFERENCE_KE · TRANSITION_TAU · DEBUG_DIAGNOSTICS
//     ui.js 가 호출 때 읽음 (2026-11-27 기준): createMeasurementPanel(1/V 이론선) → REFERENCE_TEMP_K.
//     이 패널은 initBasicApp 만 만들므로 보일 페이지에서만 실행된다 (다른 페이지에는 이 이름들이 없음)
//     (REFERENCE_V_ML·REFERENCE_P_KPA 는 읽던 ui.js buildAnalysisCSV 가 죽은 코드 정리(2dd036e)로 지워져 함께 삭제)
//   window._sensorManager — 디버그 핸들 (initBasicApp 실행 때)
// 기댐:
//   최상위 실행 때 (먼저 로드돼 있어야 함): simulation.js DEFAULT_SPEED_SCALE (REFERENCE_RMS 계산)
//   initBasicApp 실행 때 (DOMContentLoaded — defer 스크립트 모두 실행 뒤):
//     simulation.js  Box · ParticleSystem · BOX_INITIAL_X/Y/WIDTH/HEIGHT · DEFAULT_SPEED_SCALE · DT_CAP
//     renderer.js    createRenderer · getAndResetFrameCount (DEBUG_DIAGNOSTICS 일 때만)
//     serial.js      createSensorManager
//     logger.js      downloadCSV · formatTimestampForFilename (연속 로그 CSV)
//     ui.js          createDevPressureSlider · initSensorPanel · createInfoPanel · updateInfoPanel ·
//                    createMeasurementPanel · createAnalysisPanel · createTemperatureControl
//     ai-tutor.js    window.PchemBoyleTutor (떠나기 전 확인, ?. 로 읽음)
//     main.js        speedMultiplier · isPaused (렌더 콜백) · initPlaybackControls (끝에서 부름) — 입자운동과 공통이라 main.js 에 남김
//   입자운동·돌턴 코드(ADV_* · initAdvancedMode · initDaltonApp 등 — 구조 정리 8단계로 particles-*.js·dalton-app.js)·증기 압력 파일은 쓰지 않음
// 로드 순서 (boyle.html, defer): … logger.js → tutor.js → tutor-report-boyle.js → ai-tutor.js → ui.js → boyle-app.js → main.js

const REFERENCE_TEMP_K = 298.15;
const REFERENCE_RMS = DEFAULT_SPEED_SCALE * Math.sqrt(2);   // 2D M-B RMS at REFERENCE_TEMP_K
const REFERENCE_KE = 0.5 * REFERENCE_RMS * REFERENCE_RMS;
const TRANSITION_TAU = 0.3;

// 5초 주기 진단 로그(평균 속도·FPS·오버랩 등)의 on/off 플래그.
// 수업 배포용 기본 false — 학생 DevTools Console 에 잡음 안 찍힘.
// 개발 중 성능 튜닝·물리 검증 필요 시 true 로 잠시 바꾼다.
const DEBUG_DIAGNOSTICS = false;

// 기본 실험(boyle.html) 초기화 래퍼. DOMContentLoaded 에서
// body.dataset.page 값이 "boyle" 이면 호출. 본문은 원래의 DOMContentLoaded
// 핸들러 내용 그대로 — 페이지 분기를 추가하기 위해 함수로 감싸기만 했다.
async function initBasicApp(params) {
    const box = new Box(BOX_INITIAL_X, BOX_INITIAL_Y, BOX_INITIAL_WIDTH, BOX_INITIAL_HEIGHT);
    const system = new ParticleSystem(params.particle_count, box, DEFAULT_SPEED_SCALE, params.ghost_count);
    const V0_REFERENCE_AREA = box.getArea();
    let V0_current = V0_REFERENCE_AREA;
    const P0 = params.initial_pressure_kPa;
    let smoothedP = P0;
    let sessionStartMs = null;
    let currentTempCelsius = 25;
    const currentTempKelvin = () => currentTempCelsius + 273.15;
    const recomputeV0Current = () => {
        V0_current = V0_REFERENCE_AREA * currentTempKelvin() / REFERENCE_TEMP_K;
    };
    // 화면·측정점·CSV 의 '평균 속력' = 입자 속력의 산술 평균 Σ|v|/N (이전: RMS 를 '평균 속도'로 표시 — 2D 맥스웰–볼츠만에서
    // RMS 는 평균 속력보다 약 12.8 % 큼). 이론값 = σ·√(π/2) (σ = DEFAULT_SPEED_SCALE·√(T/T₀)).
    const REFERENCE_MEAN_SPEED = DEFAULT_SPEED_SCALE * Math.sqrt(Math.PI / 2);
    const theoreticalSpeed = () =>
        REFERENCE_MEAN_SPEED * Math.sqrt(currentTempKelvin() / REFERENCE_TEMP_K);
    const theoreticalKE = () =>
        REFERENCE_KE * (currentTempKelvin() / REFERENCE_TEMP_K);

    // Velocity transition state (Step 3 of T-change smoothing).
    let targetSpeedRatio = 1;
    let currentSpeedRatio = 1;
    let lastAppliedRatio = 1;
    let transitionStartTime = null;
    const setSessionStart = () => {
        if (sessionStartMs === null) sessionStartMs = Date.now();
    };

    const continuousBuffer = [];
    const CONTINUOUS_MAX_ROWS = 10000;
    const CONTINUOUS_SAMPLE_INTERVAL_MS = 250;
    let continuousHitsAccumulator = 0;
    let continuousOverflowWarned = false;

    const sensorManager = createSensorManager(params.initial_pressure_kPa);
    const devSlider = createDevPressureSlider(v => {
        setSessionStart();
        // Slider only affects the mock source; in real mode it's orphaned.
        if (typeof sensorManager.source?.setPressure === "function") {
            sensorManager.source.setPressure(v);
        }
    });
    // 보일 = 단일 채널(ch0). onData 는 2채널 소스(에뮬레이터 dalton 모드 등)가 붙으면 두 채널을 섞음.
    let lastSensorDataMs = 0;
    // 새 소스(모드 전환·센서 연결)의 첫 표본으로 smoothedP 를 시작 — 이전 모드의 마지막 값(예: 시뮬레이션 101.3 kPa)에서
    // EMA 가 출발해 몇 초 동안 두 값 사이를 표시하지 않게
    let snapNextSample = true;
    // 센서 모드 압력 경고 — 안전 기준: 주사기를 처음 부피의 절반보다 작게 누르지 않는다
    // (대기압에서 시작하면 절반 부피 ≈ 200 kPa). Vernier GDX-GP 측정 범위는 0–400 kPa.
    // 시뮬레이션 모드에는 물리적 위험이 없으므로 표시하지 않는다.
    // 켜는 값과 끄는 값을 다르게 둔다(히스테리시스) — 경계에서 손으로 버틸 때 10 Hz 로 깜박이며 role="alert" 가
    // 되풀이해 읽히지 않게. 문구에는 그때그때 바뀌는 숫자를 넣지 않는다(이전: 처음 넘은 순간 값에 고정돼 남았음).
    const PRESSURE_WARN_HALF_VOLUME_KPA = 190;
    const PRESSURE_WARN_SENSOR_MAX_KPA  = 380;
    const PRESSURE_WARN_RELEASE_KPA = 5;   // 단계마다 이만큼 내려가야 해제 (185 / 375 kPa)
    const pressureWarningEl = document.getElementById("pressure-warning");
    let pressureWarningLevel = 0;   // 0 = 없음, 1 = 절반 부피 근접, 2 = 센서 상한 근접
    const updatePressureWarning = (pKpa) => {
        if (!pressureWarningEl) return;
        const prev = pressureWarningLevel;
        const level = sensorManager.mode === "mock" || !Number.isFinite(pKpa) ? 0
            : pKpa >= PRESSURE_WARN_SENSOR_MAX_KPA ||
              (prev === 2 && pKpa >= PRESSURE_WARN_SENSOR_MAX_KPA - PRESSURE_WARN_RELEASE_KPA) ? 2
            : pKpa >= PRESSURE_WARN_HALF_VOLUME_KPA ||
              (prev >= 1 && pKpa >= PRESSURE_WARN_HALF_VOLUME_KPA - PRESSURE_WARN_RELEASE_KPA) ? 1 : 0;
        if (level === prev) return;
        pressureWarningLevel = level;
        pressureWarningEl.classList.toggle("hidden", level === 0);
        pressureWarningEl.classList.toggle("is-severe", level === 2);
        pressureWarningEl.textContent = level === 2
            ? "⚠ 압력이 센서 측정 범위(최대 400 kPa)에 가까워졌습니다. 더 누르지 말고 주사기를 천천히 놓아 주세요."
            : level === 1
            ? "⚠ 처음 부피의 절반 가까이 눌렀습니다(약 200 kPa). 이보다 작게 누르지 마세요(센서와 주사기 보호)."
            : "";
    };
    sensorManager.onChannelData(0, data => {
        lastSensorDataMs = performance.now();
        if (snapNextSample) {
            smoothedP = data.value;
            snapNextSample = false;
        } else {
            smoothedP += (data.value - smoothedP) * 0.1;
        }
        box.setTargetFromPressure(smoothedP, P0, V0_current);
        updateInfoPanel({ pressure_kPa: smoothedP });
        updatePressureWarning(Math.max(smoothedP, data.value));
    });
    // mock = 항상 활성. 센서 모드 = 연결 + 최근 1.5 s 안에 데이터 수신 (5~10 Hz 송신 기준)
    const isSourceLive = () =>
        sensorManager.mode === "mock" ||
        (Boolean(sensorManager.source?.connected) && performance.now() - lastSensorDataMs < 1500);
    const sensorPanel = initSensorPanel(sensorManager);
    sensorManager.setMode("mock");
    window._sensorManager = sensorManager; // DEBUG: cfg/calib 콘솔 검증용 (Phase 3 RX 처리 검증)


    let pistonHitsAccumulator = 0;
    // Snapshot of the values currently shown in the info panel. Measurement
    // table reads these via getAvgSpeed/getCollisionsPerSec so the numbers
    // stored on record are identical to what the student sees on screen.
    let lastDisplayAvgSpeed = 0;
    let lastDisplayHitsPerSec = 0;
    // EMA-smoothed hitsPerSec for display. Updated every 250ms from raw
    // continuous-log samples. α=0.15 gives τ≈1.5s — strong smoothing to
    // suppress Poisson jitter (~14% per 250ms sample with 300 particles),
    // response time aligned with the 2s stabilization window.
    let smoothedHitsPerSec = 0;
    // 실제로 적용된 시뮬레이션 시간 누적 — 충돌/s 를 벽시계가 아닌 시뮬 시간으로 나누기 위함
    // (일시정지·백그라운드 탭·20 fps 미만(dt 상한)에서 충돌/s 가 0 쪽으로 왜곡되던 문제)
    let continuousSimTime = 0;
    const renderer = createRenderer(box, system, params, (dt) => {
        if (isPaused) {
            // 정지 중엔 지난 프레임 충돌로 섬광이 매 프레임 재생성되지 않도록 비움
            system.lastPistonCollisions.length = 0;
            return;
        }
        const scaledDt = dt * speedMultiplier;
        system.update(scaledDt);
        box.update(scaledDt, params.volume_tau_seconds);
        system.clampParticlesIntoBox();
        continuousSimTime += Math.min(scaledDt, DT_CAP);
        const tickHits = system.getTotalPistonCollisionCount();
        pistonHitsAccumulator += tickHits;
        continuousHitsAccumulator += tickHits;

        if (transitionStartTime !== null) {
            currentSpeedRatio += (targetSpeedRatio - currentSpeedRatio) * (scaledDt / TRANSITION_TAU);

            const elapsed = (performance.now() - transitionStartTime) / 1000;
            const relError = Math.abs(targetSpeedRatio - currentSpeedRatio) / targetSpeedRatio;
            if (elapsed > 10 || relError < 0.001) {
                currentSpeedRatio = targetSpeedRatio;
                transitionStartTime = null;
            }

            const frameRatio = currentSpeedRatio / lastAppliedRatio;
            system.scaleVelocities(frameRatio);
            lastAppliedRatio = currentSpeedRatio;
        }
    });

    const meanSpeed = () => {
        const ps = system.getParticles();
        if (!ps.length) return 0;
        let sum = 0;
        for (const q of ps) sum += Math.hypot(q.vx, q.vy);
        return sum / ps.length;
    };

    createInfoPanel();
    lastDisplayAvgSpeed = meanSpeed();
    updateInfoPanel({
        temp_K: currentTempKelvin(),
        avgSpeed: lastDisplayAvgSpeed,
        avgSpeedTheory: theoreticalSpeed(),
        kineticEnergy: system.getAverageKineticEnergy(),
        kineticEnergyTheory: theoreticalKE(),
    });
    // 정보 패널 '실측' 온도 — 센서 모드는 '측정 안 함' (GDX-GP 는 압력만 잼; 온도 조절은 시뮬레이션 설정)
    const refreshInfoTemp = () =>
        updateInfoPanel({ temp_K: sensorManager.mode === "mock" ? currentTempKelvin() : null });

    const pixelsToML = (gasWidth) =>
        (gasWidth / params.baseline_gas_width_px) * params.baseline_volume_mL;

    let analysisApi = null;

    const measApi = createMeasurementPanel({
        getP: () => smoothedP,
        getGasWidth: () => box.width,
        pixelsToML,
        setSessionStart,
        getSessionStart: () => sessionStartMs,
        getCurrentTempKelvin: currentTempKelvin,
        onDataChange: () => { if (analysisApi) analysisApi.refresh(); },
        onResetAll: () => { if (analysisApi) analysisApi.clear(); },
        exportContinuousCSV: () => {
            if (continuousBuffer.length === 0) return;
            const headers = [
                "timestamp_ms", "P_kPa", "V_mL", "box_width_px",
                "mean_speed_px_per_s", "piston_collisions_per_s", "stabilized",
                "temperature_K",
            ];
            // 센서 모드 행의 시뮬레이션 값(부피·피스톤 폭·속력·충돌·온도)은 null → 빈 칸
            const fix = (v, d) => (typeof v === "number" && Number.isFinite(v) ? v.toFixed(d) : "");
            const rows = continuousBuffer.map(r => [
                r.timestamp_ms,
                fix(r.P_kPa, 2),
                fix(r.V_mL, 2),
                fix(r.box_width_px, 1),
                fix(r.mean_speed_px_per_s, 1),
                fix(r.piston_collisions_per_s, 1),
                r.stabilized,
                fix(r.temperature_K, 2),
            ]);
            const filename = `boyle_continuous_${formatTimestampForFilename(new Date())}.csv`;
            downloadCSV(filename, headers, rows);
        },
        getContinuousBufferSize: () => continuousBuffer.length,
        clearContinuousBuffer: () => {
            continuousBuffer.length = 0;
            continuousOverflowWarned = false;
        },
        resetSession: () => { sessionStartMs = null; },
        getAvgSpeed:        () => lastDisplayAvgSpeed,
        getCollisionsPerSec: () => lastDisplayHitsPerSec,
        getCurrentMode:      () => sensorManager.mode,
        isSourceLive,
        isSourceConnected:   () => sensorManager.mode === "mock" || Boolean(sensorManager.source?.connected),
    });

    // 센서 연결·끊김 — 안정화 창을 비우고 첫 표본부터 다시 (이전 연결의 표본·멈춘 값으로 '안정' 판정하지 않게)
    sensorManager.on("connect", (info) => {
        if (info?.version === "mock") return;
        snapNextSample = true;
        measApi.resetStabilization();
    });
    sensorManager.on("disconnect", () => {
        lastSensorDataMs = 0;   // 다시 연결해도 새 표본이 올 때까지는 '데이터 없음'
        measApi.resetStabilization();
        if (sensorManager.mode !== "mock") {
            updateInfoPanel({ pressure_kPa: null });
            updatePressureWarning(NaN);
        }
    });

    // 모드 전환 (initSensorPanel 의 모드 버튼 → 여기). 측정점이 있으면 먼저 확인 — 시뮬레이션 측정점과 센서 측정점이
    // 한 표·통계·CSV·튜터 맥락에 섞이지 않게 지우고 바꾼다 (온도 변경과 같은 방식). [취소]면 지금 모드 유지.
    const MODE_NAMES = { mock: "🖥 시뮬레이션", vernier: "📡 Vernier 센서", ws: "🔌 에뮬레이터", real: "⚡ 실센서" };
    sensorPanel?.setModeHooks({
        beforeModeChange: (newMode) => {
            const n = measApi.getMeasurementCount();
            if (n > 0) {
                const ok = window.confirm(
                    `${MODE_NAMES[newMode] || newMode} 모드로 바꾸면 지금까지 기록한 측정점 ${n}개와 세션 로그를 지웁니다.\n` +
                    `(시뮬레이션 측정점과 센서 측정점이 한 표에 섞이지 않게 하려는 것입니다)\n` +
                    `보관하려면 [취소]를 누른 뒤 먼저 [측정점 CSV 저장]을 누르세요.\n계속할까요?`);
                if (!ok) return false;
                measApi.clearMeasurements();
            }
            // 모드마다 세션을 새로 시작 — 연속 로그·세션 시작 시각이 두 모드에 걸치지 않게 (연속 로그 머리글에 모드 열 없음)
            continuousBuffer.length = 0;
            continuousOverflowWarned = false;
            sessionStartMs = null;
            return true;
        },
        onModeChanged: (mode) => {
            snapNextSample = true;
            if (mode !== "mock") lastSensorDataMs = 0;
            measApi.onModeChanged(mode);
            if (mode === "mock") {
                // 새 시뮬레이션 소스는 초기 압력으로 시작 → 슬라이더 위치·표시도 맞춤 (이전: '150.0 kPa' 표시 · 실제 101.3 kPa)
                devSlider?.setPressureValue?.(params.initial_pressure_kPa);
                sensorManager.source?.setPressure?.(params.initial_pressure_kPa);
            }
            refreshInfoTemp();
            if (!isSourceLive()) {
                updateInfoPanel({ pressure_kPa: null });
                updatePressureWarning(NaN);
            }
        },
    });

    // 센서 데이터가 없는 동안(연결 전·끊김) 정보 패널 '실측 압력'은 '—', 압력 경고는 숨김 — 마지막 값을 현재 값처럼 남기지 않음
    setInterval(() => {
        if (isSourceLive()) return;
        updateInfoPanel({ pressure_kPa: null });
        updatePressureWarning(NaN);
    }, 250);

    // 저장하지 않은 측정점·대화가 있으면 새로고침·페이지 이동 전에 브라우저 확인 창
    // (측정점·대화는 페이지에만 있어 새로고침하면 사라짐 — 교사 연구 과제 T5 '측정 자료와 대화 저장' 보호)
    window.addEventListener("beforeunload", (e) => {
        const unsavedPoints = Boolean(measApi.hasUnsavedMeasurements?.());
        const unsavedChat = Boolean(window.PchemBoyleTutor?.hasUnsavedConversation?.());
        if (unsavedPoints || unsavedChat) {
            e.preventDefault();
            e.returnValue = "";
        }
    });

    setInterval(() => {
        // 충돌/s = 이 구간 충돌 수 ÷ 이 구간에 실제 진행된 시뮬 시간 (재생 배속·프레임 상한 자동 반영).
        // 시뮬 시간이 0 (일시정지·백그라운드 탭) 이면 표시값을 갱신하지 않고, 시뮬레이션 모드는 연속 로그도 쓰지 않음.
        const simDt = continuousSimTime;
        continuousSimTime = 0;
        const hits = continuousHitsAccumulator;
        continuousHitsAccumulator = 0;
        const simMode = sensorManager.mode === "mock";
        let hitsPerSec = null;
        if (simDt > 0) {
            hitsPerSec = hits / simDt;
            smoothedHitsPerSec += (hitsPerSec - smoothedHitsPerSec) * 0.15;
            lastDisplayHitsPerSec = smoothedHitsPerSec;
            updateInfoPanel({ hitsPerSec: smoothedHitsPerSec });
        } else if (simMode) {
            return;
        }

        if (sessionStartMs === null) return;
        // 센서 데이터가 없는 동안(연결 전·끊김)은 멈춘 압력을 기록하지 않음
        if (!simMode && !isSourceLive()) return;

        // 센서 모드: 부피는 연속으로 재지 않음(학생 입력은 [기록] 때만) — 피스톤 폭·부피는 센서 압력으로 거꾸로 계산한
        // 시뮬레이션 화면 값이라 P·V 가 저절로 일정해지므로 쓰지 않는다. 속력·충돌·온도도 시뮬레이션 값이라 빈 칸.
        const row = {
            timestamp_ms: Date.now() - sessionStartMs,
            P_kPa: smoothedP,
            V_mL: simMode ? pixelsToML(box.width) : null,
            box_width_px: simMode ? box.width : null,
            mean_speed_px_per_s: simMode ? meanSpeed() : null,
            piston_collisions_per_s: simMode ? hitsPerSec : null,
            stabilized: measApi.getStabilized(),
            temperature_K: simMode ? currentTempKelvin() : null,
        };

        if (continuousBuffer.length >= CONTINUOUS_MAX_ROWS) {
            continuousBuffer.shift();
            if (!continuousOverflowWarned) {
                console.warn("[Continuous log] Buffer full (10000 rows). Dropping oldest samples.");
                continuousOverflowWarned = true;
            }
        }
        continuousBuffer.push(row);
    }, CONTINUOUS_SAMPLE_INTERVAL_MS);

    analysisApi = createAnalysisPanel({
        getDatapoints: () => measApi.getDatapoints(),
        getCurrentTempCelsius: () => currentTempCelsius,
        getCurrentTempKelvin: currentTempKelvin,
        getSessionStart: () => sessionStartMs,
        getCurrentMode: () => sensorManager.mode,
    });

    createTemperatureControl({
        getCurrentCelsius: () => currentTempCelsius,
        getMeasurementCount: () => measApi.getMeasurementCount(),
        getContinuousBufferSize: () => continuousBuffer.length,
        onCommit: (newCelsius) => {
            // Snap any in-flight transition so oldTempK reflects the real state.
            if (transitionStartTime !== null) {
                const frameRatio = targetSpeedRatio / lastAppliedRatio;
                system.scaleVelocities(frameRatio);
                transitionStartTime = null;
            }

            const oldTempK = currentTempKelvin();
            currentTempCelsius = newCelsius;
            const newTempK = currentTempKelvin();

            // Freeze the current histogram as ghost overlay before velocities shift.
            renderer.snapshotHistogramForGhost();

            // Smooth velocity transition toward new T (1s-ish).
            targetSpeedRatio = Math.sqrt(newTempK / oldTempK);
            currentSpeedRatio = 1;
            lastAppliedRatio = 1;
            transitionStartTime = performance.now();

            recomputeV0Current();
            box.setTargetFromPressure(smoothedP, P0, V0_current);

            refreshInfoTemp();
            measApi.clearMeasurements();
            continuousBuffer.length = 0;
            continuousOverflowWarned = false;
            sessionStartMs = null;
            analysisApi.clear();
        },
    });

    setInterval(() => {
        lastDisplayAvgSpeed = meanSpeed();
        updateInfoPanel({
            avgSpeed: lastDisplayAvgSpeed,
            avgSpeedTheory: theoreticalSpeed(),
            kineticEnergy: system.getAverageKineticEnergy(),
            kineticEnergyTheory: theoreticalKE(),
        });
    }, 1000);

    // 5초 주기 진단 로그 — DEBUG_DIAGNOSTICS 플래그로 완전 제어.
    // 플래그가 false 면 setInterval 자체를 안 걸어 getAndResetFrameCount/
    // getAndResetOverlapPairCount 등 불필요 계산·누적기 리셋도 피한다.
    if (DEBUG_DIAGNOSTICS) {
        setInterval(() => {
            const hitsPer5s = pistonHitsAccumulator;
            const hitsPerSec = hitsPer5s / 5;
            pistonHitsAccumulator = 0;

            const frames = getAndResetFrameCount();
            const fps = frames / 5;
            const overlapTotal = system.getAndResetOverlapPairCount();
            const overlapAvg = frames > 0 ? overlapTotal / frames : 0;

            const avgSpeed = system.getAverageSpeed();
            const initialSpeed = system.getInitialAverageSpeed();
            const speedRel = avgSpeed / initialSpeed;
            const widthRel = box.width / BOX_INITIAL_WIDTH;
            const particleCount = system.getParticles().length;
            console.log(
                `Avg speed: ${avgSpeed.toFixed(1)} (×${speedRel.toFixed(2)}), ` +
                `Box width: ${box.width.toFixed(0)} (×${widthRel.toFixed(2)}), ` +
                `Particles: ${particleCount}, ` +
                `Piston hits (last 5s): ${hitsPer5s} (≈${hitsPerSec.toFixed(0)}/s), ` +
                `FPS: ${fps.toFixed(1)}, ` +
                `Overlap pairs (avg): ${overlapAvg.toFixed(1)} /frame`
            );
        }, 5000);
    }

    initPlaybackControls();

    window.CastPractice?.boyle({   // 검토용
        loadPoints: measApi.loadPracticePoints,
        setPressure: (v) => { devSlider.setPressureValue(v); sensorManager.source?.setPressure?.(v); },
        tempK: currentTempKelvin(),
    });
}
