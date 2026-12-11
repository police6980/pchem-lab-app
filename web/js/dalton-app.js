// =============================================================
// dalton-app.js — 돌턴의 부분압력 페이지 초기화 initDaltonApp (상태·화면·시린지 입자 시뮬레이션·센서 모드·측정 기록·비교·AI 튜터·측정 CSV)
//   2026-11-27 구조 정리 8단계: main.js 543–3954행(8c36733)을 한 글자도 바꾸지 않고 옮김 (아래 주석의 'main.js' 는 옮기기 전 위치).
// =============================================================
// 제공 (최상위 전역): function initDaltonApp(params) — main.js 디스패처가 data-page="dalton" 일 때 config/params.json 내용으로 부름
//   initDaltonApp 실행 때 만드는 window 속성: PchemDaltonTutor (createTutor 로 만든 튜터) ·
//     디버그 핸들 daltonState · _advanceVernier · _daltonBuildDataContext · _daltonBuildSystemPrompt (2026-11-27 기준 읽는 곳 없음)
//   그 밖의 이름(충돌 함수 buildSpatialHash·getNearbyParticles·resolveCollision, 튜터 프롬프트 등)은 모두 initDaltonApp 안 — 전역 아님
//   (tests/dalton-collision-test.js 가 충돌 함수의 자립형 사본)
// 기댐 (모두 initDaltonApp 실행 때 읽음 — 최상위 실행문 없음):
//   simulation.js  Particle
//   serial.js      createSensorManager (센서 모드 — 안에서 protocol.js parseV11Line · vernier.js VernierBridgeSensorSource)
//   logger.js      downloadCSV · formatTimestampForFilename (측정 CSV dalton_<시각>.csv)
//   ui.js          atmToKPa · debounce (공통 도우미라 ui.js 에 남김)
//   tutor.js       window.PchemTutorModule.createTutor (없으면 콘솔 오류 후 튜터만 건너뜀)
//   vendor p5      new p5(…) (시린지 장면·그래프 캔버스)
//   main.js 의 공통 이름(speedMultiplier·isPaused·initPlaybackControls)·입자운동·보일·증기 압력 파일은 쓰지 않음
// 로드 순서 (dalton.html, defer): … protocol.js → serial.js → vernier.js → logger.js → tutor.js → ui.js → dalton-app.js → main.js

// ============================================================
// Phase 5 — Dalton Experiment (돌턴의 부분압력)
// ============================================================
// dalton.html 의 진입점. 디스패처가 body.dataset.page === "dalton" 일 때 호출.
// Step B-1: params.dalton 로드, daltonState 객체, 이벤트 바인딩(슬라이더·숫자·select·단위 토글).
// 후속 Step 에서 확장:
//   Step B-2: 이론값 박스 실시간 업데이트, 압력 표시 동적화
//   Step B-3: 버튼 상태 머신 (IDLE → INJECTING → INJECTED → CONFIRMED)
//   Step C~E: 시뮬 엔진 (DaltonScene) 연결, 순차 주입 애니메이션
//   Step F~G: 부분압력 계산, 3값 병기, 안정화 카운트다운, CSV
//   Step H: AI 튜터 단계 동기화 프롬프트
//   Step I: 센서 연동 (에뮬레이터 / Web Serial)
function initDaltonApp(params) {
    const cfg = params.dalton;
    if (!cfg) {
        console.error("[Dalton] params.dalton 없음. config/params.json 확인 필요.");
        return;
    }

    // 개발 편의: true 로 바꾸면 state 변경 시 콘솔 로그 출력.
    // 프로덕션에서는 false 유지.
    const DEBUG_DALTON = false;

    // ─────────────────────────────────────────────────────────
    // daltonState — closure 내 중앙 상태 객체
    // Step B-2, B-3 에서 필드 확장 예정 (stage, records, pressureMeasured 등)
    // ─────────────────────────────────────────────────────────
    const daltonState = {
        syringeA: {
            gas:    cfg.syringe_a.default_gas,  // 'air'
            volume: cfg.syringe_a.v_default,    // 100 (mL) — 논리 V (즉시 변경)
            targetVolume:    cfg.syringe_a.v_default,    // V 변경 직후 즉시 갱신 (논리 target)
            displayedVolume: cfg.syringe_a.v_default,    // 매 frame lerp — 시각 표현용
            // Step C-3 v10: P_A 점진 감소 계산용 초기값 (방어 — runInjectionAnimation 시 갱신)
            injectionStartVolume: cfg.syringe_a.v_default,
            injectionStartTime: 0,
        },
        syringeB: {
            gas:    cfg.syringe_b.default_gas,  // 'co2'
            volume: cfg.syringe_b.v_default,    // 100 (mL) — 논리 V (즉시 변경)
            targetVolume:    cfg.syringe_b.v_default,
            displayedVolume: cfg.syringe_b.v_default,
        },
        // 주사기 A·B 센서 측정값 (atm 기준, 내부 계산용).
        // 시뮬 모드에서는 1.00 고정 (주입 전 상태 = 대기압).
        // ws/real 모드(Phase 5.4) 에서 실제 수신값으로 덮어씀.
        pressureASensor: 1.00,
        pressureBSensor: 1.00,
        // Phase 5.4: EMA 평활 + 입자 수 일관성
        emaP_A_kPa: 101.325,
        emaP_B_kPa: 101.325,
        lastUpdatedP_A_kPa: 101.325,
        lastUpdatedP_B_kPa: 101.325,
        targetParticles_A: null,
        targetParticles_B: null,
        pressureFrozen: false,
        frozenP_A_kPa: null,
        frozenP_B_kPa: null,
        displayUnit: "atm",  // 'atm' | 'kPa'
        stage: "IDLE",       // IDLE | INJECTING | INJECTED | CONFIRMED
        // Step B-3 애니메이션·카운트다운 abort 제어용.
        // [초기화] 클릭 시 abortCurrentFlow=true 로 설정 → 진행 중 async flow 가 중단.
        abortCurrentFlow: false,
        // 활성 setInterval ID (카운트다운용). 초기화 시 clearInterval.
        countdownIntervalId: null,
        // 기록 일련번호 (1부터 증가). [확인] 클릭 시 ++
        recordsCount: 0,
        // Step C-3 v14: 가스별 입자 표시 가시성 (false 시 alpha 0.4)
        gasVisibility: { air: true, co2: true, n2: true, o2: true, he: true },
        // Step F: 측정 기록 array (그래프 + CSV 위함)
        measurementRecords: [],
        // Step F: V_A_initial 캐시 (startInjection 에서 저장, addRecord 에서 사용)
        // (V_A 가 finalize 후 0 으로 변경되므로 직접 사용 시 theoryAtm 계산 오류)
        V_A_initial_cached: null,
        gasA_cached: null,  // 부분 압력 계산 시 어느 가스가 A 였는지 보존
        pressureBInitial_cached: null,  // Phase 5.3: 주입 전 P_B 보존 (평형값으로 변하기 전, n_B 산출용)
        comparisonSelected: [],         // Phase 5.3 기능 4: 비교 선택 record.n 배열 (FIFO 최대 2)
        // Phase 5.9: Vernier 모드 전용 substate. 기존 stage 와 분리 — Vernier 활성 시 daltonState.stage 는 IDLE 고정.
        // stage: IDLE | INJECTING | STABILIZING | READY_TO_CAPTURE | CAPTURED
        vernier: {
            stage: "IDLE",
            P_initial_kPa: null,
            P_total_kPa: null,
            V_A_current_mL: null,    // 작업 4: 매 GDX 프레임 역산 결과 보존 (T 소거 식: V_A' = P_initial·(V_A+V_B)/P_current − V_B)
            _lastGuardWarnTime: 0,   // 작업 4: 가드 경고 rate-limit (10 Hz 송신 로그 폭주 방지)
            _stabilityHistory: [],   // 작업 5: peak-to-peak 변화율 산출용 슬라이딩 윈도우 [{t, p}, ...]
            _stableSince: null,      // 작업 5: 최초 안정 진입 시각 (ms). null = 안정 아님
            _r1InitialCount: null,   // fixup 18-H: 측정 1번째 클릭 시점 R1 분자 수 (비례 텔레포트 baseline)
        },
    };

    // 외부 디버깅 편의: 브라우저 콘솔에서 window.daltonState 확인 가능
    window.daltonState = daltonState;

    // ─────────────────────────────────────────────────────────
    // DOM 참조 — 필요 시점에 한 번 조회
    // ─────────────────────────────────────────────────────────
    const $ = (id) => document.getElementById(id);

    const dom = {
        // 주사기 A
        gasASelect:    $("dalton-gas-a"),
        volumeANumber: $("dalton-volume-a-number"),
        volumeAApply:  $("dalton-volume-a-apply"),  // fixup 16a — [입력]/[수정] 버튼
        pressureA:     $("dalton-pressure-a"),
        pressureAUnit: $("dalton-pressure-a-unit"),
        gaugeA:        $("dalton-gauge-a"),
        gaugeWarningA: $("dalton-gauge-warning-a"),

        // 주사기 B
        gasBSelect:    $("dalton-gas-b"),
        volumeBNumber: $("dalton-volume-b-number"),
        volumeBApply:  $("dalton-volume-b-apply"),  // fixup 16a — [입력]/[수정] 버튼
        pressureB:     $("dalton-pressure-b"),
        pressureBUnit: $("dalton-pressure-b-unit"),
        gaugeB:        $("dalton-gauge-b"),
        gaugeWarningB: $("dalton-gauge-warning-b"),

        // 이론값
        theoryBefore: $("dalton-theory-before"),
        theoryAfter:  $("dalton-theory-after"),
        theoryN:      $("dalton-theory-n"),

        // 단위 토글 (dalton.html 에 id="dalton-unit-toggle")
        unitToggle: $("dalton-unit-toggle"),

        // 버튼
        btnInject:  $("dalton-btn-inject"),
        btnConfirm: $("dalton-btn-confirm"),
        btnReset:   $("dalton-btn-reset"),
        // Step G: CSV 다운로드 (HTML 의 id="dalton-csv-download" 가 기존 ID)
        btnCsv:     $("dalton-csv-download"),

        // 안정화 인디케이터 (Step A 에서 준비된 placeholder)
        stabilization: $("dalton-stabilization"),
        stabCountdown: $("dalton-stab-countdown"),
        // Step C-3 v14
        partialPressureList: $("dalton-partial-pressure-list"),
        // Step F
        chartWrap: $("dalton-chart-wrap"),

        // 기록 테이블
        recordsTbody:  $("dalton-records"),
        recordsEmpty:  $("dalton-records-empty"),

        // Phase 5.3 기능 4: 비교 모드
        comparisonResult: $("dalton-comparison-result"),
        comparisonBody:   $("dalton-comparison-body"),

        // Phase 5.4: 센서 패널
        sensorPanel:       $("dalton-sensor-panel"),
        btnModeMock:       $("dalton-btn-mode-mock"),
        btnModeWs:         $("dalton-btn-mode-ws"),
        btnModeReal:       $("dalton-btn-mode-real"),
        realControls:      $("dalton-sensor-real-controls"),
        wsControls:        $("dalton-sensor-ws-controls"),
        btnSerialConnect:  $("dalton-btn-serial-connect"),
        btnSerialDisconnect: $("dalton-btn-serial-disconnect"),
        serialStatus:      $("dalton-serial-status"),
        wsStatus:          $("dalton-ws-status"),
        channelStatus:     $("dalton-channel-status"),
        ch0Sensor:         $("dalton-ch0-sensor"),
        ch0Live:           $("dalton-ch0-live"),
        ch0Calib:          $("dalton-ch0-calib"),
        btnCalibCh0:       $("dalton-btn-calib-ch0"),
        ch1Sensor:         $("dalton-ch1-sensor"),
        ch1Live:           $("dalton-ch1-live"),
        ch1Calib:          $("dalton-ch1-calib"),
        btnCalibCh1:       $("dalton-btn-calib-ch1"),
        btnCalibAll:       $("dalton-btn-calib-all"),
        btnPressureFreeze: $("dalton-btn-pressure-freeze"),
        sensorError:       $("dalton-sensor-error"),

        // Phase 5.9: Vernier 모드 DOM
        btnModeVernier:        $("dalton-btn-mode-vernier"),
        vernierControls:       $("dalton-sensor-vernier-controls"),
        btnVernierConnect:     $("dalton-btn-vernier-connect"),
        btnVernierDisconnect:  $("dalton-btn-vernier-disconnect"),
        vernierStatus:         $("dalton-vernier-status"),
        vernierSensorLabel:    $("dalton-vernier-sensor-label"),
        btnVernierMeasure:     $("dalton-btn-vernier-measure"),
        vernierStageText:      $("dalton-vernier-stage-text"),
        ch1Row:                document.querySelector('.dalton-ch-row[data-ch="1"]'),
    };

    // 참조 누락 경고 (개발 편의)
    for (const [key, el] of Object.entries(dom)) {
        if (!el) console.warn(`[Dalton] DOM 참조 누락: ${key}`);
    }

    // ─────────────────────────────────────────────────────────
    // Phase 5.4: 돌턴 센서 매니저 (멀티채널 v1.2)
    // ─────────────────────────────────────────────────────────
    const daltonSensorManager = createSensorManager({
        initialPressure: 101.3,
        channels: [
            { ch: 0, pressure: 101.3, label: "B-receiver" },
            { ch: 1, pressure: 101.3, label: "A-injector" },
        ],
        // Phase 5.4 commit iv (e-4): mock 외부화 옵션 (params.dalton.sensor)
        mockIntervalMs: cfg.sensor?.mock_interval_ms,
        mockNoiseSigma: cfg.sensor?.mock_noise_sigma_kpa,
    });

    // 채널별 데이터 구독 — Phase 5.4 commit iii: mock / ws/real 단일 경로 일원화.
    // mock 모드: EMA α=1 (즉시 반영), 임계값 우회 (forceThreshold=true). 시뮬 본체가 setPressureImmediate emit.
    // ws/real 모드: EMA α=0.2, 임계값 2 kPa, freeze 가드 (기존 동작 유지).
    daltonSensorManager.onChannelData(0, (data) => {
        const isMock = daltonSensorManager.mode === "mock";
        const isVernier = daltonSensorManager.mode === "vernier";
        daltonState.emaP_B_kPa = isMock ? data.value : applyEMA(daltonState.emaP_B_kPa, data.value);
        updateChLive(0, data.value);

        if (daltonState.pressureFrozen) return;

        daltonState.pressureBSensor = daltonState.emaP_B_kPa / 101.325;
        updatePressureReadouts();
        // Phase 5.9: Vernier 모드는 결합 시스템 압력 → B-receiver 입자 시뮬에 연동하지 않음.
        if (isVernier) {
            // 작업 4: INJECTING 중에만 V_A' 역산 + plunger targetVolume 갱신.
            // 다른 stage (IDLE/STABILIZING/READY_TO_CAPTURE/CAPTURED) 는 마지막 값 freeze.
            if (daltonState.vernier.stage === "INJECTING") {
                const vAprime = computeVernierVA(daltonState.emaP_B_kPa);
                if (vAprime != null) {
                    daltonState.vernier.V_A_current_mL = vAprime;
                    daltonState.syringeA.targetVolume = vAprime;
                    // displayedVolume 은 lerpDisplayedVolumes() 가 매 프레임 보간 → 시각 부드러움

                    // fixup 18-H: V_A_current 비율 비례 분자 R1 → R5 텔레포트 (사용자 누름 시각 동시 진행)
                    // 누름 비율 = V_A_current / V_A_initial → R1 잔존 목표 = R1_initial × 비율
                    // 차이만큼 mock teleportToR5NozzleEntry 재사용
                    const V_A_initial_mL = daltonState.syringeA.volume;
                    const r1Initial = daltonState.vernier._r1InitialCount;
                    if (r1Initial != null && r1Initial > 0 && V_A_initial_mL > 0) {
                        const ratio = Math.max(0, Math.min(1, vAprime / V_A_initial_mL));
                        const targetR1 = Math.floor(r1Initial * ratio);
                        let currentR1 = 0;
                        for (const p of allParticles) {
                            if (getRegion(p.x, p.y) === 1 || isParticleInSyringeABox(p)) currentR1++;
                        }
                        const toMove = currentR1 - targetR1;
                        if (toMove > 0) {
                            let moved = 0;
                            for (let i = allParticles.length - 1; i >= 0 && moved < toMove; i--) {
                                const p = allParticles[i];
                                if (getRegion(p.x, p.y) === 1 || isParticleInSyringeABox(p)) {
                                    teleportToR5NozzleEntry(p);
                                    moved++;
                                }
                            }
                        }
                    }
                }
            }
            // 작업 5: 자동 안정화 감지 — INJECTING 또는 STABILIZING 단계에서만 호출 (call site 가드)
            const vStage = daltonState.vernier.stage;
            if (vStage === "INJECTING" || vStage === "STABILIZING") {
                evaluateVernierStability(daltonState.emaP_B_kPa, performance.now());
            }
            return;
        }
        maybeUpdateParticleTarget("B", false, isMock);
    });

    // Phase 5.9 작업 4: Vernier V_A' 역산 (T 소거 식)
    //   V_A' = P_initial·(V_A + V_B) / P_current − V_B
    // 가드: P_initial null / P_current 0·null·NaN / V_B 0 → 갱신 skip (null 반환)
    // 클램프: V_A' < 0 → 0, V_A' > V_A_initial → V_A_initial. 클램프 시 1초 cooldown 으로 console.warn.
    function computeVernierVA(P_current_kPa) {
        const v = daltonState.vernier;
        const P_initial = v.P_initial_kPa;
        if (P_initial == null) return null;
        if (P_current_kPa == null || !isFinite(P_current_kPa) || P_current_kPa <= 0) return null;

        const V_A_initial = daltonState.syringeA.volume;
        const V_B = daltonState.syringeB.volume;
        if (V_B <= 0) return null;

        let vAprime = P_initial * (V_A_initial + V_B) / P_current_kPa - V_B;

        // 가드 1: V_A' < 0 (과압) — clamp 0
        if (vAprime < 0) {
            warnVernierGuard(`V_A' 음수 (과압): ${vAprime.toFixed(2)} mL → 0 으로 clamp (P_current=${P_current_kPa.toFixed(2)} kPa)`);
            vAprime = 0;
        }
        // 가드 2: V_A' > V_A_initial (저압, 비현실) — clamp V_A_initial
        else if (vAprime > V_A_initial) {
            warnVernierGuard(`V_A' 과량 (저압): ${vAprime.toFixed(2)} mL → ${V_A_initial} 으로 clamp (P_current=${P_current_kPa.toFixed(2)} kPa)`);
            vAprime = V_A_initial;
        }
        return vAprime;
    }

    function warnVernierGuard(msg) {
        const now = Date.now();
        if (now - daltonState.vernier._lastGuardWarnTime >= 1000) {
            console.warn(`[Vernier guard] ${msg}`);
            daltonState.vernier._lastGuardWarnTime = now;
        }
    }

    // Phase 5.9 작업 5: Vernier 자동 안정화 감지
    //   peak-to-peak 변화율 = (max - min) / window_sec  [kPa/s]
    //   < threshold 이 hold_sec 동안 유지되면 INJECTING → READY_TO_CAPTURE 자동 전환.
    //   호출 조건: vernier.stage === INJECTING 또는 STABILIZING (call site 가드).
    //   함수 본체는 INJECTING 일 때만 동작 — 그 외 stage 진입 시 state 리셋.
    function evaluateVernierStability(p_kPa, now_ms) {
        const v = daltonState.vernier;
        if (v.stage !== "INJECTING") {
            v._stabilityHistory = [];
            v._stableSince = null;
            return;
        }
        const vc = cfg.vernier || {};
        const threshold = vc.stability_threshold_kpa_per_sec ?? 0.1;
        const holdSec = vc.stability_hold_sec ?? 3.0;
        const windowSec = vc.stability_window_sec ?? 1.0;
        const changeThreshold = vc.stability_change_threshold_kpa ?? 5.0;

        v._stabilityHistory.push({ t: now_ms, p: p_kPa });
        const cutoff = now_ms - windowSec * 1000;
        while (v._stabilityHistory.length > 0 && v._stabilityHistory[0].t < cutoff) {
            v._stabilityHistory.shift();
        }
        if (v._stabilityHistory.length < 2) return;  // 윈도우 미충족

        let minP = Infinity, maxP = -Infinity;
        for (const e of v._stabilityHistory) {
            if (e.p < minP) minP = e.p;
            if (e.p > maxP) maxP = e.p;
        }
        const rate = (maxP - minP) / windowSec;
        // fixup 18-D: P_initial 대비 변화 감지 가드 — baseline 노이즈만으로 자동 전환 차단
        const P_initial = v.P_initial_kPa;
        const changeDetected = (P_initial != null) && Math.abs(p_kPa - P_initial) >= changeThreshold;

        if (rate < threshold && changeDetected) {
            if (v._stableSince === null) v._stableSince = now_ms;
            const elapsedMs = now_ms - v._stableSince;
            if (elapsedMs >= holdSec * 1000) {
                setVernierStage("READY_TO_CAPTURE");
            } else if (dom.stabCountdown) {
                const remaining = (holdSec * 1000 - elapsedMs) / 1000;
                dom.stabCountdown.textContent = `안정화 도달까지 ${remaining.toFixed(1)}초`;
            }
        } else {
            v._stableSince = null;
            if (dom.stabCountdown) {
                dom.stabCountdown.textContent = changeDetected
                    ? ""
                    : "시린지를 눌러 주입을 시작하세요";
            }
        }
    }

    daltonSensorManager.onChannelData(1, (data) => {
        const isMock = daltonSensorManager.mode === "mock";
        daltonState.emaP_A_kPa = isMock ? data.value : applyEMA(daltonState.emaP_A_kPa, data.value);
        updateChLive(1, data.value);

        if (daltonState.pressureFrozen) return;

        daltonState.pressureASensor = daltonState.emaP_A_kPa / 101.325;
        updatePressureReadouts();
        maybeUpdateParticleTarget("A", false, isMock);
    });

    function updateChLive(ch, kPa) {
        const el = ch === 0 ? dom.ch0Live : dom.ch1Live;
        if (el) el.textContent = `${kPa.toFixed(1)} kPa`;
    }

    // 센서 패널 UI 바인딩
    (function initDaltonSensorPanel() {
        if (!dom.btnModeMock) return;  // DOM 없으면 skip

        // 아두이노(ESP32) 자작 센서·펌웨어 에뮬레이터는 개발 범위에서 뺐다 (Vernier 만 지원).
        // 코드는 보관하고, 주소에 ?dev=1 이 있을 때만 버튼을 보인다 (보일 페이지와 같은 규칙).
        // 두 버튼은 dalton.html 에서 처음부터 class="hidden" — 스크립트가 돌기 전에 잠깐 보이지 않게 (2026-12-11).
        const devModesVisible = new URLSearchParams(location.search).has("dev");
        dom.btnModeWs?.classList.toggle("hidden", !devModesVisible);
        dom.btnModeReal?.classList.toggle("hidden", !devModesVisible);

        const webSerialSupported = "serial" in navigator;
        if (!webSerialSupported && dom.btnModeReal) {
            dom.btnModeReal.disabled = true;
            dom.btnModeReal.title = "Chrome/Edge에서만 지원됩니다";
        }

        // Phase 5.9: Web Bluetooth 미지원 시 Vernier 비활성
        if (dom.btnModeVernier && !navigator.bluetooth) {
            dom.btnModeVernier.disabled = true;
            dom.btnModeVernier.title = "Web Bluetooth 미지원 (Chrome/Edge 필요)";
        }

        function setModeUI(mode) {
            dom.btnModeMock?.classList.toggle("active", mode === "mock");
            dom.btnModeWs?.classList.toggle("active", mode === "ws");
            dom.btnModeReal?.classList.toggle("active", mode === "real");
            dom.btnModeVernier?.classList.toggle("active", mode === "vernier");
            dom.realControls?.classList.toggle("hidden", mode !== "real");
            dom.wsControls?.classList.toggle("hidden", mode !== "ws");
            dom.vernierControls?.classList.toggle("hidden", mode !== "vernier");
            dom.channelStatus?.classList.toggle("hidden", mode === "mock");
            // Phase 5.9: ch1 행은 Vernier 모드에서 숨김 (단일 채널만 사용)
            dom.ch1Row?.classList.toggle("hidden", mode === "vernier");

            // Phase 5.9: Vernier 모드 한정 UI 토글
            const isVernier = mode === "vernier";
            dom.btnInject?.classList.toggle("hidden", isVernier);
            dom.btnConfirm?.classList.toggle("hidden", isVernier);
            dom.btnVernierMeasure?.classList.toggle("hidden", !isVernier);
            dom.vernierStageText?.classList.toggle("hidden", !isVernier);
            // 압력 확정 버튼은 Vernier 에서 의미 모호 → 숨김
            dom.btnPressureFreeze?.classList.toggle("hidden", isVernier);
        }

        function resetRealUI() {
            if (dom.serialStatus) {
                dom.serialStatus.textContent = "연결 안 됨";
                dom.serialStatus.className = "status-disconnected";
            }
            dom.btnSerialConnect?.classList.remove("hidden");
            dom.btnSerialDisconnect?.classList.add("hidden");
            resetCalibUI();
        }

        function resetCalibUI() {
            if (dom.ch0Calib) dom.ch0Calib.textContent = "미보정";
            if (dom.ch1Calib) dom.ch1Calib.textContent = "미보정";
            if (dom.btnCalibCh0) dom.btnCalibCh0.disabled = true;
            if (dom.btnCalibCh1) dom.btnCalibCh1.disabled = true;
            if (dom.btnCalibAll) dom.btnCalibAll.disabled = true;
        }

        // Phase 5.9: Vernier 컨트롤 UI 리셋 (real 패턴 미러)
        function resetVernierUI() {
            if (dom.vernierStatus) {
                dom.vernierStatus.textContent = "연결 안 됨";
                dom.vernierStatus.className = "status-disconnected";
            }
            if (dom.vernierSensorLabel) dom.vernierSensorLabel.textContent = "";
            dom.btnVernierConnect?.classList.remove("hidden");
            dom.btnVernierDisconnect?.classList.add("hidden");
        }

        function enableCalibButtons() {
            if (dom.btnCalibCh0) dom.btnCalibCh0.disabled = false;
            if (dom.btnCalibCh1) dom.btnCalibCh1.disabled = false;
            if (dom.btnCalibAll) dom.btnCalibAll.disabled = false;
        }

        function updateChannelLabels(info) {
            const chs = info?.channels;
            if (chs && Array.isArray(chs)) {
                for (const c of chs) {
                    if (c.ch === 0 && dom.ch0Sensor) dom.ch0Sensor.textContent = c.label || c.sensor || "";
                    if (c.ch === 1 && dom.ch1Sensor) dom.ch1Sensor.textContent = c.label || c.sensor || "";
                }
            }
        }

        function showError(msg) {
            if (dom.sensorError) {
                dom.sensorError.textContent = msg ? `⚠ ${msg}` : "";
                if (msg) setTimeout(() => {
                    if (dom.sensorError.textContent === `⚠ ${msg}`) dom.sensorError.textContent = "";
                }, 5000);
            }
        }

        // 모드 토글 클릭
        // Phase 5.9 작업 4: Vernier 이탈 시 plunger targetVolume 복구 (학생 입력 V_A 로 복귀)
        function restorePlungerFromVernier() {
            if (daltonSensorManager.mode === "vernier") {
                daltonState.syringeA.targetVolume = daltonState.syringeA.volume;
            }
        }

        // 실험 진행 중(주입·안정화·확인 대기, Vernier 측정 단계) 모드를 바꾸면 이전 모드의 흐름이
        // 새 모드에서 계속되며 입자·부피 상태가 섞였음 (예: mock 주입 중 → Vernier, Vernier 측정 후 →
        // mock 시 B 에 A 기체 잔류) → 진행 중일 때만 초기화.
        function resetIfRunInProgress() {
            const vStage = daltonState.vernier?.stage;
            if (daltonState.stage !== "IDLE" || (vStage && vStage !== "IDLE")) {
                resetExperiment();
            }
        }

        dom.btnModeMock?.addEventListener("click", () => {
            if (daltonSensorManager.mode === "mock" && daltonSensorManager.source?.connected) return;
            resetIfRunInProgress();
            restorePlungerFromVernier();
            setModeUI("mock");
            resetCalibUI();
            daltonState.pressureFrozen = false;
            daltonState.frozenP_A_kPa = null;
            daltonState.frozenP_B_kPa = null;
            updatePressureFreezeUI();
            daltonSensorManager.setMode("mock");
        });

        dom.btnModeWs?.addEventListener("click", () => {
            if (daltonSensorManager.mode === "ws" && daltonSensorManager.source?.connected) return;
            resetIfRunInProgress();
            restorePlungerFromVernier();
            setModeUI("ws");
            if (dom.wsStatus) { dom.wsStatus.textContent = "연결 중..."; dom.wsStatus.className = "status-connecting"; }
            daltonSensorManager.setMode("ws").catch(() => {
                if (dom.wsStatus) { dom.wsStatus.textContent = "연결 실패"; dom.wsStatus.className = "status-error"; }
            });
        });

        dom.btnModeReal?.addEventListener("click", () => {
            if (dom.btnModeReal.disabled) return;
            if (daltonSensorManager.mode === "real" && daltonSensorManager.source?.connected) return;
            resetIfRunInProgress();
            restorePlungerFromVernier();
            setModeUI("real");
            resetRealUI();
            daltonSensorManager.setMode("real");
        });

        // Phase 5.9: Vernier 모드 진입
        dom.btnModeVernier?.addEventListener("click", () => {
            if (dom.btnModeVernier.disabled) return;
            if (daltonSensorManager.mode === "vernier" && daltonSensorManager.source?.connected) return;
            resetIfRunInProgress();
            setModeUI("vernier");
            resetVernierUI();
            // Vernier substate 초기화 + 단계 머신 IDLE 리셋
            daltonState.vernier.stage = "IDLE";
            daltonState.vernier.P_initial_kPa = null;
            daltonState.vernier.P_total_kPa = null;
            daltonState.vernier.V_A_current_mL = null;
            daltonState.vernier._r1InitialCount = null;  // fixup 18-H: baseline 리셋
            daltonState.pressureFrozen = false;          // fixup 18-M: Vernier 진입 자세 unfreeze (모드 전환 시 freeze 잔존 차단)
            // 작업 4: Vernier 진입 시 plunger 위치 = 학생이 사전 입력한 V_A 그대로
            daltonState.syringeA.targetVolume = daltonState.syringeA.volume;
            setVernierStage("IDLE");
            daltonSensorManager.setMode("vernier");
        });

        // Real 모드: 포트 연결/해제
        dom.btnSerialConnect?.addEventListener("click", () => {
            daltonSensorManager.source?.connect().catch(err => {
                if (dom.serialStatus) { dom.serialStatus.textContent = "연결 실패"; dom.serialStatus.className = "status-error"; }
                showError(err.message || err);
            });
        });
        dom.btnSerialDisconnect?.addEventListener("click", () => daltonSensorManager.source?.disconnect());

        // Phase 5.9: Vernier 모드 연결/해제 — BLE selectDevice 는 user gesture 안에서만 동작
        dom.btnVernierConnect?.addEventListener("click", () => {
            daltonSensorManager.source?.connect().catch(err => {
                if (dom.vernierStatus) { dom.vernierStatus.textContent = "연결 실패"; dom.vernierStatus.className = "status-error"; }
                showError(err.message || err);
            });
        });
        dom.btnVernierDisconnect?.addEventListener("click", () => daltonSensorManager.source?.disconnect());

        // 캘리브 버튼
        dom.btnCalibCh0?.addEventListener("click", () => daltonSensorManager.sendCalib(0));
        dom.btnCalibCh1?.addEventListener("click", () => daltonSensorManager.sendCalib(1));
        dom.btnCalibAll?.addEventListener("click", () => daltonSensorManager.sendCalib());

        // 이벤트 구독
        daltonSensorManager.on("connect", (info) => {
            if (info?.version === "mock") return;
            // Phase 5.9: Vernier 는 multi-channel 라벨·캘리브 흐름 사용 안 함
            if (info?.version === "vernier") {
                if (dom.vernierStatus) { dom.vernierStatus.textContent = "● 연결됨"; dom.vernierStatus.className = "status-connected"; }
                if (dom.vernierSensorLabel) dom.vernierSensorLabel.textContent = info?.sensor || "Vernier GDX";
                dom.btnVernierConnect?.classList.add("hidden");
                dom.btnVernierDisconnect?.classList.remove("hidden");
                setVernierStage(daltonState.vernier.stage);   // 연결 후 [측정] 활성화
                return;
            }
            updateChannelLabels(info);
            enableCalibButtons();
            updatePressureFreezeUI();
            if (daltonSensorManager.mode === "ws") {
                if (dom.wsStatus) { dom.wsStatus.textContent = "● 연결됨"; dom.wsStatus.className = "status-connected"; }
            } else if (daltonSensorManager.mode === "real") {
                if (dom.serialStatus) { dom.serialStatus.textContent = "● 연결됨"; dom.serialStatus.className = "status-connected"; }
                dom.btnSerialConnect?.classList.add("hidden");
                dom.btnSerialDisconnect?.classList.remove("hidden");
            }
        });

        daltonSensorManager.on("disconnect", () => {
            if (daltonSensorManager.mode === "ws") {
                if (dom.wsStatus) { dom.wsStatus.textContent = "연결 끊김"; dom.wsStatus.className = "status-disconnected"; }
            } else if (daltonSensorManager.mode === "real") {
                resetRealUI();
            } else if (daltonSensorManager.mode === "vernier") {
                resetVernierUI();
                // 연결 끊김 → [측정] 비활성 (disconnect 이벤트는 source.connected=false 이후 발생)
                setVernierStage(daltonState.vernier.stage);
            }
            resetCalibUI();
            if (dom.ch0Live) dom.ch0Live.textContent = "—";
            if (dom.ch1Live) dom.ch1Live.textContent = "—";
            // Phase 5.4: EMA / target / freeze 초기화
            daltonState.emaP_A_kPa = 101.325;
            daltonState.emaP_B_kPa = 101.325;
            daltonState.lastUpdatedP_A_kPa = 101.325;
            daltonState.lastUpdatedP_B_kPa = 101.325;
            daltonState.targetParticles_A = null;
            daltonState.targetParticles_B = null;
            daltonState.pressureFrozen = false;
            daltonState.frozenP_A_kPa = null;
            daltonState.frozenP_B_kPa = null;
            updatePressureFreezeUI();
        });

        daltonSensorManager.on("calibrated", (payload) => {
            const ch = (typeof payload === "object" && payload !== null) ? (payload.ch ?? 0) : 0;
            const p0 = (typeof payload === "object" && payload !== null) ? payload.p0kPa : payload;
            const label = `p₀ = ${Number(p0).toFixed(1)} kPa`;
            if (ch === 0 && dom.ch0Calib) dom.ch0Calib.textContent = label;
            if (ch === 1 && dom.ch1Calib) dom.ch1Calib.textContent = label;
        });

        daltonSensorManager.on("error", (payload) => {
            const msg = (typeof payload === "object" && payload !== null) ? payload.msg : payload;
            showError(msg);
        });

        // 압력 확정 버튼 바인딩
        dom.btnPressureFreeze?.addEventListener("click", togglePressureFreeze);

        // 초기 모드: mock
        daltonSensorManager.setMode("mock");
    })();

    // ─────────────────────────────────────────────────────────
    // Phase 5.4: 압력 확정 토글
    // ─────────────────────────────────────────────────────────
    function togglePressureFreeze() {
        const stage = daltonState.stage;
        if (stage !== "IDLE" && stage !== "STABILIZING") return;
        if (daltonSensorManager.mode === "mock") return;
        if (!daltonSensorManager.source?.connected) return;

        if (daltonState.pressureFrozen) {
            daltonState.pressureFrozen = false;
            daltonState.frozenP_A_kPa = null;
            daltonState.frozenP_B_kPa = null;
        } else {
            maybeUpdateParticleTarget("A", true);
            maybeUpdateParticleTarget("B", true);
            daltonState.frozenP_A_kPa = daltonState.emaP_A_kPa;
            daltonState.frozenP_B_kPa = daltonState.emaP_B_kPa;
            daltonState.pressureFrozen = true;
        }
        updatePressureFreezeUI();
    }

    function updatePressureFreezeUI() {
        const btn = dom.btnPressureFreeze;
        if (!btn) return;

        const stage = daltonState.stage;
        const enabled =
            (stage === "IDLE" || stage === "STABILIZING") &&
            daltonSensorManager.mode !== "mock" &&
            !!daltonSensorManager.source?.connected;

        btn.disabled = !enabled;
        btn.textContent = daltonState.pressureFrozen ? "🔓 확정 해제" : "🔒 압력 확정";
        btn.classList.toggle("dalton-frozen", daltonState.pressureFrozen);
    }

    // ─────────────────────────────────────────────────────────
    // 단위 포맷 헬퍼 — atm(내부) → 표시 문자열
    // atm: 소수 첫째 자리 (학생 인지 부담 ↓ 우선). kPa: 소수 첫째 자리 (일반적 관행).
    // ─────────────────────────────────────────────────────────
    function formatPressure(atmVal, precision = 1) {
        // 압력 readout LCD 박스용 — 숫자만 반환 (단위는 별도 span 에서 처리)
        // fixup 18-A → 18-N: precision 기본값 = 1 (모든 atm 표시 첫째 자리 통일)
        // 게이지 LCD / 측정 표 / 이론값 / 부분 압력 list 모두 첫째 자리 (V_dead 학습 = 0.1 atm 차이 인지 가능)
        if (daltonState.displayUnit === "kPa") {
            return atmToKPa(atmVal).toFixed(1);
        }
        return atmVal.toFixed(precision);
    }

    function getPressureUnit() {
        // 단위 텍스트 — 압력 readout 단위 span 용
        return daltonState.displayUnit === "kPa" ? "kPa" : "atm";
    }

    // ─────────────────────────────────────────────────────────
    // 이론값 계산 + 박스 갱신
    // 주입 전: 항상 1.00 atm (= 대기압, 고정)
    // 주입 후: P_total = (V_A/V_B + 1) × 1.00 atm
    // 단위 토글 시 자동 재포맷.
    // ─────────────────────────────────────────────────────────
    function updateTheoryBox() {
        const V_A = daltonState.syringeA.volume;
        const V_B = daltonState.syringeB.volume;
        const theoryBeforeAtm = 1.00;
        const theoryAfterAtm  = (V_A / V_B + 1) * 1.00;
        const unit = getPressureUnit();

        if (dom.theoryBefore) dom.theoryBefore.textContent = `${formatPressure(theoryBeforeAtm)} ${unit}`;
        if (dom.theoryAfter)  dom.theoryAfter.textContent  = `${formatPressure(theoryAfterAtm)} ${unit}`;
        // 분자 수 n_total — 단일 산출 함수 (IDLE 시점만 의미 있음, INJECTING 이후 슬라이더 lock)
        if (dom.theoryN) {
            const n_A_now = computeMoleCount(1.00, daltonState.syringeA.volume);
            const n_B_now = computeMoleCount(daltonState.pressureBSensor, daltonState.syringeB.volume);
            dom.theoryN.textContent = `${n_A_now + n_B_now}`;
        }
    }

    // ─────────────────────────────────────────────────────────
    // 압력 readout 갱신
    // Phase 5.4: P_A = pressureASensor, P_B = pressureBSensor 분리.
    // mock 모드: 시뮬 본체�� 두 값을 직접 갱신.
    // ws/real 모드: onChannelData 콜백이 센서값으로 갱신.
    // stage 별 표시 정책:
    //   IDLE: A·B 모두 센서값 표시
    //   INJECTING: A "—" (비평형), B 진행률 동기
    //   STABILIZING~CONFIRMED: A "—", B 센서값
    // ─────────────────────────────────────────────────────────
    function updatePressureReadouts() {
        const stage = daltonState.stage;
        const unit = getPressureUnit();
        const isMock = daltonSensorManager.mode === "mock";
        const pBatm = daltonState.pressureBSensor;

        if (stage === "IDLE") {
            // mock: P_A = P_B = pBatm (Phase 5.3 패턴). ws/real: 각 채널 실측.
            // fixup 18-G: Vernier = 단일 센서로 P_A 직접 측정 X = "—" + 바늘 0
            // fixup 18-J: 측정 클릭 전 (IDLE) = 결합 시스템 평형 자세 = P_A = P_B 동일 표시
            //          측정 클릭 후 (INJECTING~CAPTURED) = "—" + 바늘 0 (P_A 직접 측정 X)
            const isVernier = daltonSensorManager.mode === "vernier";
            if (isVernier) {
                const vernierStage = daltonState.vernier.stage;
                if (vernierStage === "IDLE") {
                    if (dom.pressureA) dom.pressureA.textContent = formatPressure(pBatm, 1);
                    if (dom.pressureAUnit) dom.pressureAUnit.textContent = unit;
                    updateGauge(dom.gaugeA, pBatm, dom.gaugeWarningA);
                } else {
                    if (dom.pressureA) dom.pressureA.textContent = "—";
                    if (dom.pressureAUnit) dom.pressureAUnit.textContent = "";
                    updateGauge(dom.gaugeA, 0, dom.gaugeWarningA);
                }
            } else {
                const pA = isMock ? pBatm : daltonState.pressureASensor;
                if (dom.pressureA) dom.pressureA.textContent = formatPressure(pA, 1);
                if (dom.pressureAUnit) dom.pressureAUnit.textContent = unit;
                updateGauge(dom.gaugeA, pA, dom.gaugeWarningA);
            }
            if (dom.pressureB) dom.pressureB.textContent = formatPressure(pBatm, 1);
            if (dom.pressureBUnit) dom.pressureBUnit.textContent = unit;
            updateGauge(dom.gaugeB, pBatm, dom.gaugeWarningB);
        } else if (stage === "INJECTING") {
            // P_A "—" (비평형). P_B: mock=진행률 동기, ws/real="—"
            if (dom.pressureA) dom.pressureA.textContent = "—";
            if (dom.pressureAUnit) dom.pressureAUnit.textContent = "";
            updateGauge(dom.gaugeA, 1.00, dom.gaugeWarningA);
            if (isMock) {
                if (dom.pressureB) dom.pressureB.textContent = formatPressure(pBatm, 1);
                if (dom.pressureBUnit) dom.pressureBUnit.textContent = unit;
                updateGauge(dom.gaugeB, pBatm, dom.gaugeWarningB);
            } else {
                if (dom.pressureB) dom.pressureB.textContent = "—";
                if (dom.pressureBUnit) dom.pressureBUnit.textContent = "";
                updateGauge(dom.gaugeB, 1.00, dom.gaugeWarningB);
            }
        } else if (stage === "STABILIZING") {
            // P_A "—" (V_A=0). P_B = 평형값.
            if (dom.pressureA) dom.pressureA.textContent = "—";
            if (dom.pressureAUnit) dom.pressureAUnit.textContent = "";
            updateGauge(dom.gaugeA, 0, dom.gaugeWarningA);
            if (dom.pressureB) dom.pressureB.textContent = formatPressure(pBatm, 1);
            if (dom.pressureBUnit) dom.pressureBUnit.textContent = unit;
            updateGauge(dom.gaugeB, pBatm, dom.gaugeWarningB);
        } else {
            // INJECTED / CONFIRMED: P_A "—" (V_A=0), P_B = 평형값
            if (dom.pressureA) dom.pressureA.textContent = "—";
            if (dom.pressureAUnit) dom.pressureAUnit.textContent = "";
            updateGauge(dom.gaugeA, 0, dom.gaugeWarningA);
            if (dom.pressureB) dom.pressureB.textContent = formatPressure(pBatm, 1);
            if (dom.pressureBUnit) dom.pressureBUnit.textContent = unit;
            updateGauge(dom.gaugeB, pBatm, dom.gaugeWarningB);
            updatePartialPressureList();
        }
        // INJECTED/CONFIRMED 외 — list 숨김
        if (stage !== "INJECTED" && stage !== "CONFIRMED") {
            const list = dom.partialPressureList;
            if (list) list.hidden = true;
        }
    }

    // Step C-3 v14: 부분 압력 list 동적 갱신
    function updatePartialPressureList() {
        const list = dom.partialPressureList;
        if (!list) return;
        const totalAtm = daltonState.pressureBSensor;
        const counts = countR5ParticlesByGas();
        const totalCount = Object.values(counts).reduce((s, n) => s + n, 0);
        if (totalCount === 0) {
            list.hidden = true;
            return;
        }
        list.hidden = false;
        const lines = [];
        const gasOrder = Object.keys(counts).sort();
        for (const gasKey of gasOrder) {
            const gasData = getGasData(gasKey);
            const ratio = counts[gasKey] / totalCount;
            const partialAtm = ratio * totalAtm;
            const visible = daltonState.gasVisibility?.[gasKey] !== false;
            const hiddenClass = visible ? "" : " gas-hidden";
            const label = gasData.label || gasKey;
            const color = gasData.color || "#888888";
            const unit = getPressureUnit();
            lines.push(
                `<label class="dalton-partial-pressure-line${hiddenClass}" data-gas="${gasKey}">` +
                `<input type="checkbox" class="dalton-partial-pressure-checkbox" data-gas="${gasKey}" ${visible ? "checked" : ""} style="accent-color:${color}">` +
                `<span class="dalton-partial-pressure-label">${label}</span>` +
                `<span class="dalton-partial-pressure-value">${formatPressure(partialAtm)} ${unit}</span>` +
                `</label>`
            );
        }
        // 센서 샘플마다(초당 40회 이상) innerHTML 을 다시 쓰면 mousedown/mouseup 이 서로 다른
        // 노드에 떨어져 체크박스 클릭이 거의 먹히지 않았음 → 내용이 바뀔 때만 교체
        const html = lines.join("");
        if (list._lastHtml !== html) {
            list.innerHTML = html;
            list._lastHtml = html;
        }
    }

    // ─────────────────────────────────────────────────────────
    // 게이지 정적 렌더 (한 번만 호출). 배경 호·색상 호·눈금·바늘 SVG 생성.
    // 바늘 회전·색상 변환은 명세 2 (updateGauges) 에서 별도 처리.
    // ─────────────────────────────────────────────────────────
    function renderGaugeStatic(svgEl) {
        if (!svgEl) return;

        // 반원 게이지 좌표계: viewBox 160×100, 중심 (80, 90), 반지름 70
        const cx = 80, cy = 90, r = 70;

        // 극좌표 → SVG 좌표 (angle: 0 = 우측 3시, 180 = 좌측 9시, 시계 반대)
        function polar(angle) {
            const rad = (180 - angle) * Math.PI / 180;
            return { x: cx + r * Math.cos(rad), y: cy - r * Math.sin(rad) };
        }
        function arcPath(startAngle, endAngle) {
            const s = polar(startAngle);
            const e = polar(endAngle);
            const largeArc = (endAngle - startAngle) <= 180 ? 0 : 1;
            return `M ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${e.x.toFixed(2)} ${e.y.toFixed(2)}`;
        }

        // 0~3 atm = 0~108도 (3/5 × 180), 3~5 atm = 108~180도
        const blueArc = arcPath(0, 108);
        const yellowArc = arcPath(108, 180);

        // 눈금 (0, 1, 2, 3, 4, 5)
        const ticks = [];
        for (let i = 0; i <= 5; i++) {
            const angle = (i / 5) * 180;
            const inner = polar(angle);
            const outerR = r + 6;
            const outerRad = (180 - angle) * Math.PI / 180;
            const outer = { x: cx + outerR * Math.cos(outerRad), y: cy - outerR * Math.sin(outerRad) };
            const labelR = r + 14;
            const labelPos = { x: cx + labelR * Math.cos(outerRad), y: cy - labelR * Math.sin(outerRad) };
            ticks.push({ inner, outer, label: String(i), labelPos });
        }

        const ticksMarkup = ticks.map(t => `
            <line x1="${t.inner.x.toFixed(2)}" y1="${t.inner.y.toFixed(2)}" x2="${t.outer.x.toFixed(2)}" y2="${t.outer.y.toFixed(2)}" stroke="#6b7280" stroke-width="1.5"/>
            <text x="${t.labelPos.x.toFixed(2)}" y="${(t.labelPos.y + 3).toFixed(2)}" text-anchor="middle" font-size="14" fill="#4b5563" font-family="system-ui">${t.label}</text>
        `).join('');

        const redDot = polar(180);

        svgEl.innerHTML = `
            <path d="${arcPath(0, 180)}" fill="none" stroke="#e5e7eb" stroke-width="14" stroke-linecap="butt"/>
            <path d="${blueArc}" fill="none" stroke="#2563eb" stroke-width="10" stroke-linecap="butt"/>
            <path d="${yellowArc}" fill="none" stroke="#f59e0b" stroke-width="10" stroke-linecap="butt"/>
            <circle cx="${redDot.x.toFixed(2)}" cy="${redDot.y.toFixed(2)}" r="4" fill="#dc2626"/>
            ${ticksMarkup}
            <g class="dalton-gauge-needle" transform="rotate(-90 ${cx} ${cy})">
                <line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - r + 8}" stroke="#1f2937" stroke-width="2.5" stroke-linecap="round"/>
            </g>
            <circle cx="${cx}" cy="${cy}" r="5" fill="#1f2937"/>
            <circle cx="${cx}" cy="${cy}" r="2" fill="#fff"/>
        `;
    }

    // ─────────────────────────────────────────────────────────
    // 압력값 (atm) → 게이지 바늘 회전 각도 (도)
    // 매핑: 0 atm → -90도 (좌측 9시), 2.5 atm → 0도 (12시), 5 atm → +90도 (우측 3시)
    // 5 atm 초과 시: +90 고정 (명세 3/4 의 경고 처리와 일관)
    // ─────────────────────────────────────────────────────────
    function pressureToAngle(atmVal) {
        const clamped = Math.min(Math.max(atmVal, 0), 5);
        return (clamped / 5) * 180 - 90;
    }

    // ─────────────────────────────────────────────────────────
    // 단일 게이지 바늘 회전 갱신
    // svgEl: 대상 SVG 엘리먼트 (dom.gaugeA / gaugeB)
    // atmVal: 표시할 압력 (atm 단위)
    // ─────────────────────────────────────────────────────────
    function updateGauge(svgEl, atmVal, warningEl) {
        if (!svgEl) return;
        const needle = svgEl.querySelector('.dalton-gauge-needle');
        if (!needle) return;

        // 1. 회전 (회전 중심 cx=80, cy=90 — renderGaugeStatic 좌표계와 일치)
        const angle = pressureToAngle(atmVal);
        needle.setAttribute('transform', `rotate(${angle.toFixed(2)} 80 90)`);

        // 2. 색상 분기 (5 atm 초과 시 빨강)
        const line = needle.querySelector('line');
        if (line) {
            line.setAttribute('stroke', atmVal > 5 ? '#dc2626' : '#1f2937');
        }

        // 3. 경고 텍스트 표시/숨김 (warningEl 제공된 경우)
        if (warningEl) {
            if (atmVal > 5) {
                warningEl.removeAttribute('hidden');
            } else {
                warningEl.setAttribute('hidden', '');
            }
        }
    }

    // ─────────────────────────────────────────────────────────
    // DaltonScene 시각 상수 (Step C-1 v3 — 세로 시린지 + U자 연결)
    //
    // 좌표: 1000×600. 시린지 A 좌·B 우, 본체는 세로 (높이 420),
    // 피스톤은 위에서 아래로 이동. 두 시린지 하단 노즐을 ㄷ자 튜브로 연결.
    // 부피 V (mL) → 피스톤 Y 위치 선형 매핑 (V_min=10 → 바닥 근처,
    // V_max=100 → 천장 근처). hatching 없음 — 시린지에 고정벽 메타포 부적합.
    // 컬러: HSB 모드 (보일/particles 와 통일). 가스색은 회색조 옅은 톤.
    // ─────────────────────────────────────────────────────────
    const SCENE = {
        canvasW: 1160,              // 게이지 overlay 공간 추가 확장 (좌·우 여유 200px) — v3 마무리 v4
        canvasH: 600,
        // 시린지 공통 치수
        bodyW: 320,                 // 본체 폭 (입자 운동 가시성 확보 위해 추가 확장 — v3 마무리)
        bodyTop: 30,                // 본체 상단 Y (피스톤 봉 짧게 — v3 마무리)
        bodyBottom: 480,            // 본체 하단 Y (노즐 출구 직전)
        bodyHeightPx: 450,          // = bodyBottom 480 - bodyTop 30
        wallStrokeWeight: 1.5,      // 본체 외곽선
        // 시린지 A (좌)
        syringeA: {
            centerX: 360,
            bodyLeft: 200,
            bodyRight: 520,
        },
        // 시린지 B (우)
        syringeB: {
            centerX: 800,
            bodyLeft: 640,
            bodyRight: 960,
        },
        // 노즐 출구 (시린지 본체 하단의 좁은 통로)
        nozzleW: 24,                // 노즐 폭
        nozzleTop: 480,
        nozzleBottom: 520,          // ㄷ자 튜브 수평선 시작 Y
        // ㄷ자 튜브 (두 시린지 하단을 연결)
        tubeY: 520,                 // 수평 튜브 윗면 Y
        tubeH: 20,                  // 수평 튜브 두께
        // 피스톤 (위쪽으로 손잡이가 빠져나옴)
        pistonHeadH: 14,            // 피스톤 면 두께 (가로 직사각형)
        pistonShaftW: 18,           // 손잡이 봉 폭 (세로)
        pistonCapW: 60,             // 단캡 폭 (가로)
        pistonCapH: 12,             // 단캡 두께
        pistonCapTopMargin: 10,     // 캔버스 상단 ↔ 단캡 간격
        // 부피 ↔ 피스톤 Y 매핑 파라미터
        volumeMin: 10,              // mL
        volumeMax: 100,             // mL
        // 가스색 (HSB) — 본체 채움용 옅은 톤
        gasColors: {
            air: [210, 8, 96],
            co2: [140, 10, 95],
            n2:  [220, 6, 96],
            o2:  [260, 8, 96],
            he:  [50, 10, 96],
        },
        // 입자 관련 (Step C-2)
        particleSpeedScale: 90,     // 보일 120 보다 축소 — 박스 작음에 맞춤
        particleRadius: 3.0,        // Step C-3 v8: 2.5 → 3.0 (입자 가시성 ↑)
        boxMargin: 2,               // drawSyringe 의 fill margin 과 동기
        boxMinHeight: 30,           // V_min 시 box.height 음수 방지
        volumeLerpFactor: 0.15,     // displayedVolume 보간율 (매 frame 15% 접근, 약 0.13초 도달) — Step C-2 통합
        // Step C-3 v3 — 5 region 물리 안정성 (substep)
        physicsSubstepMaxDtSec: 0.005,  // 한 substep max dt = 5ms (region 다중 통과 방지)
    };

    // 분자 수 단일 산출 함수 — 이상기체 n ∝ P × V (T 일정 가정, 학습용 정규화 단위)
    // 1 atm·mL = 1 분자 단위. 시각 입자 / 측정 row / 좌측 패널 모두 이 함수 사용.
    function computeMoleCount(pressureAtm, volumeMl) {
        return Math.round(pressureAtm * volumeMl);
    }

    // ─────────────────────────────────────────────────────────
    // Phase 5.4: EMA 평활 + 점진적 입자 수 보정
    // ─────────────────────────────────────────────────────────
    // Phase 5.4 commit iv (e-4): 5 상수 외부화 — params.dalton.sensor (실물 캘리브 대비)
    const EMA_ALPHA = cfg.sensor?.ema_alpha ?? 0.2;
    const PARTICLE_UPDATE_THRESHOLD_KPA = cfg.sensor?.particle_update_threshold_kpa ?? 2.0;
    const PARTICLE_STEP_PER_FRAME = 2;

    function applyEMA(prev, next) {
        return EMA_ALPHA * next + (1 - EMA_ALPHA) * prev;
    }

    // 입자 수 헬퍼 — region 기반
    function getParticleCountInSyringe(side) {
        return countParticlesInRegions(side === "A" ? [1] : [5]);
    }

    function addParticleToSyringe(side) {
        const isA = side === "A";
        const box = isA ? boxA : boxB;
        let gasKey = isA ? daltonState.syringeA.gas : daltonState.syringeB.gas;
        let origin = side;
        // B (R5) 보충 시 주입 후 혼합 상태면 기존 R5 입자 하나를 본떠 추가 → 기체 조성 비율 유지
        // (이전: 항상 B 기체만 추가 → ws/real 에서 보충될수록 A 기체 분압이 줄어듦)
        if (!isA) {
            const r5 = allParticles.filter(q => getRegion(q.x, q.y) === 5);
            if (r5.length > 0) {
                const tpl = r5[Math.floor(Math.random() * r5.length)];
                gasKey = tpl.gasKey || gasKey;
                origin = tpl.origin || origin;
            }
        }
        const gasData = getGasData(gasKey);
        const speedScale = SCENE.particleSpeedScale * (gasData.speedFactor || 1.0);
        const r = SCENE.particleRadius;
        const safeW = Math.max(0, box.width - 2 * r);
        const safeH = Math.max(0, box.height - 2 * r);
        if (safeW <= 0 || safeH <= 0) return;

        for (let attempt = 0; attempt < 5; attempt++) {
            const x = box.x + r + Math.random() * safeW;
            const y = box.y + r + Math.random() * safeH;
            const targetRegion = isA ? 1 : 5;
            if (getRegion(x, y) !== targetRegion) continue;
            const u1 = Math.max(0.0001, Math.random());
            const angle = Math.random() * Math.PI * 2;
            const mag = Math.sqrt(-2 * Math.log(u1)) * speedScale;
            const p = new Particle(x, y, mag * Math.cos(angle), mag * Math.sin(angle), r);
            p.gasKey = gasKey;
            p.origin = origin;   // 출발 시린지 (A/B) — 같은 기체를 양쪽에 넣어도 분압 구분
            p.M = gasData.M || 1;
            allParticles.push(p);
            return;
        }
    }

    function removeParticleFromSyringe(side) {
        const targetRegion = side === "A" ? 1 : 5;
        const candidates = [];
        for (let i = allParticles.length - 1; i >= 0; i--) {
            if (getRegion(allParticles[i].x, allParticles[i].y) === targetRegion) {
                candidates.push(i);
            }
        }
        if (candidates.length === 0) return;
        const idx = candidates[Math.floor(Math.random() * candidates.length)];
        allParticles.splice(idx, 1);
    }

    // Phase 5.4 commit iii: forceThreshold 신규 — 임계값만 우회 (stage / freeze 검사 유지).
    // force=true (기존) 는 stage / freeze / 임계값 모두 우회 — 기록 시점 / freeze 시점 한정.
    function maybeUpdateParticleTarget(side, force = false, forceThreshold = false) {
        const stage = daltonState.stage;
        if (!force && stage !== "IDLE" && stage !== "STABILIZING") return;
        if (!force && daltonState.pressureFrozen) return;

        const emaKey = side === "A" ? "emaP_A_kPa" : "emaP_B_kPa";
        const lastKey = side === "A" ? "lastUpdatedP_A_kPa" : "lastUpdatedP_B_kPa";
        const ema = daltonState[emaKey];
        const last = daltonState[lastKey];

        if (!force && !forceThreshold && Math.abs(ema - last) < PARTICLE_UPDATE_THRESHOLD_KPA) return;

        const volumeMl = side === "A" ? daltonState.syringeA.volume : daltonState.syringeB.volume;
        const emaAtm = ema / 101.325;
        const nTarget = computeMoleCount(emaAtm, volumeMl);

        const targetKey = side === "A" ? "targetParticles_A" : "targetParticles_B";
        daltonState[targetKey] = nTarget;
        daltonState[lastKey] = ema;
    }

    function stepParticleCounts() {
        // mock: 압력이 입자 수에서 계산되므로 (setPressureImmediate) 입자 수가 곧 정답 —
        // 보정 루프를 돌리면 STABILIZING 진입 직후 IDLE 시점 목표값(V_B 만)으로 R5 입자를
        // 무작위 삭제한 뒤 B 기체로만 채워 분압이 틀어졌음 (예: 50/50 → 공기 0.9 / CO₂ 1.1 atm).
        if (daltonSensorManager.mode === "mock") return;
        const stage = daltonState.stage;
        if (stage !== "IDLE" && stage !== "STABILIZING") return;
        if (daltonState.pressureFrozen) return;

        for (const side of ["A", "B"]) {
            const targetKey = side === "A" ? "targetParticles_A" : "targetParticles_B";
            const target = daltonState[targetKey];
            // 한쪽 목표가 아직 없으면 그쪽만 건너뜀 (이전 return: A 목표 null 이면 B 도 영영 미갱신)
            if (target == null) continue;

            const current = getParticleCountInSyringe(side);
            const diff = target - current;
            if (diff === 0) continue;

            const step = Math.sign(diff) * Math.min(PARTICLE_STEP_PER_FRAME, Math.abs(diff));
            if (step > 0) {
                for (let i = 0; i < step; i++) addParticleToSyringe(side);
            } else {
                for (let i = 0; i < -step; i++) removeParticleFromSyringe(side);
            }
        }
    }

    // 부피 → 피스톤 면의 Y 좌표 (본체 안쪽)
    // Phase 5.3 정정 v5 (X1): 정확 비례 매핑.
    // V=10 → 박스 ≈ 45 px (실제 10%), V=100 → 박스 = 450 px (100%) — 시각 비율 = 실제 V 비율 일치 (학습 정합).
    // 끼임은 computeBox 의 Math.max 제거 (정정 v4) + 입자 생성 안전 마진 (정정 v5) 으로 차단.
    function volumeToPistonY(volumeMl) {
        const V_max = SCENE.volumeMax;
        const clamped = Math.max(0, Math.min(V_max, volumeMl));
        const boxHeight = (clamped / V_max) * SCENE.bodyHeightPx;
        return SCENE.bodyBottom - boxHeight;
    }

    // ─────────────────────────────────────────────────────────
    // 가스 데이터 헬퍼 (Step C-2)
    // params.json dalton.gases[gasKey] = { label, M, speedFactor, color }
    // ─────────────────────────────────────────────────────────
    function getGasData(gasKey) {
        const gases = (cfg.gases) || {};
        return gases[gasKey] || gases.air || { speedFactor: 1.0, color: "#888888" };
    }

    function getGasColor(p, gasKey) {
        const c = SCENE.gasColors[gasKey] || SCENE.gasColors.air;
        return p.color(c[0], c[1], c[2]);
    }

    // ─────────────────────────────────────────────────────────
    // 입자 시스템 (Step C-2)
    // 시린지 A·B 각 1개의 ParticleSystem 인스턴스. 박스는 단순 객체.
    // V·gas 변경 시 통째 재생성 (rebuildParticleSystem).
    // ─────────────────────────────────────────────────────────
    // 박스: 단순 좌표 객체. displayedVolume 기반 매 frame 재계산.
    const boxA = { x: 0, y: 0, width: 0, height: 0 };
    const boxB = { x: 0, y: 0, width: 0, height: 0 };
    let allParticles = [];  // 5 region 물리 모드: 단일 array

    function computeBox(syr, volumeMl) {
        const pistonY = volumeToPistonY(volumeMl);
        const m = SCENE.boxMargin;
        const x = syr.bodyLeft + m;
        const y = pistonY + SCENE.pistonHeadH;
        const width = SCENE.bodyW - 2 * m;
        // Phase 5.3 정정 v4: volumeToPistonY 의 0.20 보장 매핑으로 height 항상 양수 (V_min 시 ≈ 76 px)
        const height = SCENE.bodyBottom - y;
        return { x, y, width, height };
    }

    // 좌표 → region 번호 (1~5) 또는 null (비정상)
    // R1: A 박스, R2: A 노즐 통로, R3: 수평 튜브, R4: B 노즐 통로, R5: B 박스
    function getRegion(x, y) {
        if (y <= SCENE.bodyBottom) {
            // 박스 영역 (R1 또는 R5)
            if (x >= SCENE.syringeA.bodyLeft && x <= SCENE.syringeA.bodyRight) return 1;
            if (x >= SCENE.syringeB.bodyLeft && x <= SCENE.syringeB.bodyRight) return 5;
            return null;
        }
        if (y <= SCENE.tubeY) {
            // 노즐 통로 (R2 또는 R4)
            const aL = SCENE.syringeA.centerX - SCENE.nozzleW / 2;
            const aR = SCENE.syringeA.centerX + SCENE.nozzleW / 2;
            if (x >= aL && x <= aR) return 2;
            const bL = SCENE.syringeB.centerX - SCENE.nozzleW / 2;
            const bR = SCENE.syringeB.centerX + SCENE.nozzleW / 2;
            if (x >= bL && x <= bR) return 4;
            return null;
        }
        if (y <= SCENE.tubeY + SCENE.tubeH) return 3;  // 수평 튜브
        return null;
    }

    // Phase 5.4: getRegion null 미끄러짐 대응 — 좌표 기반 R1 시각 영역 검사.
    // 입자간 충돌 위치 corrective 단계에서 boundary 부동소수점 오차 발생 시
    // startInjectionTransfer splice 누락 + finalize safety net 검출용.
    function isParticleInSyringeABox(p) {
        const eps = 2;
        return p.x >= SCENE.syringeA.bodyLeft - eps
            && p.x <= SCENE.syringeA.bodyRight + eps
            && p.y >= SCENE.bodyTop - eps
            && p.y <= SCENE.bodyBottom + eps;
    }

    // 5 region 물리 update — 입자 좌표 적분 + region 별 외곽 벽 충돌
    // Step C-3 v3: substep 분할 (region 다중 통과 방지)
    function physicsStep(dt) {
        const maxSub = SCENE.physicsSubstepMaxDtSec;
        const subSteps = Math.max(1, Math.ceil(dt / maxSub));
        const subDt = dt / subSteps;
        for (let s = 0; s < subSteps; s++) {
            physicsSubstep(subDt);
        }
    }

    // ─────────────────────────────────────────────────────────
    // Phase 5.3: 입자간 탄성 충돌 — spatial hash O(N) + 1D 탄성 충돌 (질량 다른 경우 정확 식)
    // ─────────────────────────────────────────────────────────
    const COLLISION_GRID_SIZE = SCENE.particleRadius * 4;  // 격자 = 직경 × 2 = 12 px
    // Phase 5.4: corrective clamp 안전 마진 — boundary 정확 정착 stuck 차단 (R1, R5 모두)
    const BOUNDARY_EPSILON = 0.5;

    function buildSpatialHash(particles) {
        const hash = new Map();  // key = "gx,gy", value = [particle, ...]
        for (const p of particles) {
            const gx = Math.floor(p.x / COLLISION_GRID_SIZE);
            const gy = Math.floor(p.y / COLLISION_GRID_SIZE);
            const key = `${gx},${gy}`;
            if (!hash.has(key)) hash.set(key, []);
            hash.get(key).push(p);
        }
        return hash;
    }

    function getNearbyParticles(p, hash) {
        const gx = Math.floor(p.x / COLLISION_GRID_SIZE);
        const gy = Math.floor(p.y / COLLISION_GRID_SIZE);
        const result = [];
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                const key = `${gx + dx},${gy + dy}`;
                const cell = hash.get(key);
                if (cell) result.push(...cell);
            }
        }
        return result;
    }

    // Phase 5.3 정정 (재): 입자의 현재 region 에 해당하는 박스 4 변 좌표 반환
    // R1 → 시린지 A 박스, R5 → 시린지 B 박스. 그 외 region (2/3/4) → null (충돌 처리 X)
    function getRegionBoxLimits(p) {
        const r = p.radius;
        const reg = getRegion(p.x, p.y);
        if (reg === 1) {
            return {
                left:   SCENE.syringeA.bodyLeft + r,
                right:  SCENE.syringeA.bodyRight - r,
                top:    volumeToPistonY(daltonState.syringeA.displayedVolume) + SCENE.pistonHeadH + r,
                bottom: SCENE.bodyBottom - r,
            };
        } else if (reg === 5) {
            return {
                left:   SCENE.syringeB.bodyLeft + r,
                right:  SCENE.syringeB.bodyRight - r,
                top:    volumeToPistonY(daltonState.syringeB.displayedVolume) + SCENE.pistonHeadH + r,
                bottom: SCENE.bodyBottom - r,
            };
        }
        return null;
    }

    // 1D 탄성 충돌 (m1, m2 다른 경우 정확 식) + 위치 분리 (positional correction)
    function resolveCollision(p1, p2) {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const distSq = dx * dx + dy * dy;
        const minDist = p1.radius + p2.radius;
        if (distSq >= minDist * minDist || distSq < 1e-9) return false;

        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;

        // Phase 5.3 정정 (W4-simple): 위치 분리량을 박스 안 한정 — 박스 밖으로 나가는 양은 다음 frame 자연 분리
        const overlap = minDist - dist;
        const m1 = p1.M || 1;
        const m2 = p2.M || 1;
        const totalMass = m1 + m2;

        // 정상 분리량 (벡터)
        let dx1 = -nx * overlap * (m2 / totalMass);
        let dy1 = -ny * overlap * (m2 / totalMass);
        let dx2 =  nx * overlap * (m1 / totalMass);
        let dy2 =  ny * overlap * (m1 / totalMass);

        // 박스 한계 사전 검사 (region 기반 — R1/R5 만, R3/R4 는 null)
        const limit1 = getRegionBoxLimits(p1);
        const limit2 = getRegionBoxLimits(p2);

        // Phase 5.4: clamp 시 BOUNDARY_EPSILON 안전 마진 — boundary 정확 정착 stuck 차단
        if (limit1) {
            const newX1 = p1.x + dx1, newY1 = p1.y + dy1;
            if (newX1 < limit1.left)   dx1 = (limit1.left   + BOUNDARY_EPSILON) - p1.x;
            if (newX1 > limit1.right)  dx1 = (limit1.right  - BOUNDARY_EPSILON) - p1.x;
            if (newY1 < limit1.top)    dy1 = (limit1.top    + BOUNDARY_EPSILON) - p1.y;
            if (newY1 > limit1.bottom) dy1 = (limit1.bottom - BOUNDARY_EPSILON) - p1.y;
        }
        if (limit2) {
            const newX2 = p2.x + dx2, newY2 = p2.y + dy2;
            if (newX2 < limit2.left)   dx2 = (limit2.left   + BOUNDARY_EPSILON) - p2.x;
            if (newX2 > limit2.right)  dx2 = (limit2.right  - BOUNDARY_EPSILON) - p2.x;
            if (newY2 < limit2.top)    dy2 = (limit2.top    + BOUNDARY_EPSILON) - p2.y;
            if (newY2 > limit2.bottom) dy2 = (limit2.bottom - BOUNDARY_EPSILON) - p2.y;
        }

        p1.x += dx1;
        p1.y += dy1;
        p2.x += dx2;
        p2.y += dy2;

        // 상대 속도의 법선 성분
        const dvx = p2.vx - p1.vx;
        const dvy = p2.vy - p1.vy;
        const vRelN = dvx * nx + dvy * ny;
        if (vRelN > 0) return false;  // 이미 분리 중 — 다시 충돌 처리 X

        // 1D 탄성 충돌 충격량: J = -2 × vRelN / (1/m1 + 1/m2)
        const J = (-2 * vRelN) / (1 / m1 + 1 / m2);
        p1.vx -= (J * nx) / m1;
        p1.vy -= (J * ny) / m1;
        p2.vx += (J * nx) / m2;
        p2.vy += (J * ny) / m2;

        return true;
    }

    // Phase 5.3 정정 v4: R3/R4 비정상 진입 입자를 가까운 박스 안 임의 위치로 복귀
    // x 좌표 + gasKey 보조로 가까운 박스 결정 (텔레포트는 INJECTING 한정)
    function rescueParticleToHomeRegion(p) {
        const r = p.radius;
        const r1Limits = {
            left:   SCENE.syringeA.bodyLeft + r,
            right:  SCENE.syringeA.bodyRight - r,
            top:    volumeToPistonY(daltonState.syringeA.displayedVolume) + SCENE.pistonHeadH + r,
            bottom: SCENE.bodyBottom - r,
        };
        const r5Limits = {
            left:   SCENE.syringeB.bodyLeft + r,
            right:  SCENE.syringeB.bodyRight - r,
            top:    volumeToPistonY(daltonState.syringeB.displayedVolume) + SCENE.pistonHeadH + r,
            bottom: SCENE.bodyBottom - r,
        };
        const r1Center = (r1Limits.left + r1Limits.right) / 2;
        const r5Center = (r5Limits.left + r5Limits.right) / 2;
        const distToR1 = Math.abs(p.x - r1Center);
        const distToR5 = Math.abs(p.x - r5Center);
        const targetLimits = (distToR1 < distToR5) ? r1Limits : r5Limits;
        p.x = targetLimits.left + Math.random() * (targetLimits.right - targetLimits.left);
        p.y = targetLimits.top + Math.random() * (targetLimits.bottom - targetLimits.top);
        // 속도 보존 (운동량 영향 X)
    }

    // 단일 substep — drift force + region 별 충돌 + null 회수
    function physicsSubstep(dt) {
        const r = SCENE.particleRadius;
        const r1Top    = boxA.y;
        const r1Bottom = SCENE.bodyBottom;
        const r1Left   = SCENE.syringeA.bodyLeft;
        const r1Right  = SCENE.syringeA.bodyRight;
        const r2Left   = SCENE.syringeA.centerX - SCENE.nozzleW / 2;
        const r2Right  = SCENE.syringeA.centerX + SCENE.nozzleW / 2;
        const r3Top    = SCENE.tubeY;
        const r3Bottom = SCENE.tubeY + SCENE.tubeH;
        const r3Left   = r2Left;
        const r3Right  = SCENE.syringeB.centerX + SCENE.nozzleW / 2;
        const r4Left   = SCENE.syringeB.centerX - SCENE.nozzleW / 2;
        const r4Right  = SCENE.syringeB.centerX + SCENE.nozzleW / 2;
        const r5Top    = boxB.y;
        const r5Bottom = SCENE.bodyBottom;
        const r5Left   = SCENE.syringeB.bodyLeft;
        const r5Right  = SCENE.syringeB.bodyRight;

        for (const p of allParticles) {
            // 영역은 이동 '전' 위치로 판정 — 이동 후 판정하면 한 substep 에 측벽을 넘어선 빠른 입자
            // (He, |vx| > ~720 px/s) 가 null 영역으로 분류돼 rescue 가 x 만 되돌리고 vx 는 그대로
            // → 매 substep 다시 넘어가 벽에 붙어 버렸음 (60 fps 프레임의 53~71 % 에서 발생).
            const region = getRegion(p.x, p.y);

            p.x += p.vx * dt;
            p.y += p.vy * dt;

            if (region === 1) {
                // R1 입자는 주입 시작 시 pending 으로 옮겨지므로 일반적으로 분기 진입 없음
                // — 초기 상태 (대기 / 평형) 의 R1 입자만 처리.
                if (p.x - r < r1Left)  { p.x = r1Left + r;  if (p.vx < 0) p.vx = -p.vx; }
                if (p.x + r > r1Right) { p.x = r1Right - r; if (p.vx > 0) p.vx = -p.vx; }
                // 일반 top wall 충돌만 (대기 상태 brownian)
                if (p.y - r < r1Top) {
                    p.y = r1Top + r;
                    if (p.vy < 0) p.vy = -p.vy;
                }
                // Step C-3 v12: IDLE 시 R2 진입 영역에서도 bottom 차단
                //               (입자 자동 R5 이주 방지). 주입 중에만 R2 통과 허용.
                const blockR2Entry = !injectionPistonAnimating;
                if (p.y + r > r1Bottom) {
                    if (blockR2Entry || (p.x < r2Left || p.x > r2Right)) {
                        p.y = r1Bottom - r;
                        if (p.vy > 0) p.vy = -p.vy;
                    }
                }
            } else if (region === 2) {
                // Step C-3 v6: R2 진입 자체가 없음 (R1 입자가 pending 으로 옮겨짐). 보험 충돌만 유지.
                if (p.x - r < r2Left)  { p.x = r2Left + r;  if (p.vx < 0) p.vx = -p.vx; }
                if (p.x + r > r2Right) { p.x = r2Right - r; if (p.vx > 0) p.vx = -p.vx; }
            } else if (region === 3 || region === 4) {
                // Phase 5.3 정정 v4: 텔레포트는 INJECTING stage 에서만 발동
                // IDLE/STABILIZING/INJECTED/CONFIRMED 시 R3/R4 진입 = 비정상 (박스 외부 침범)
                // → 가까운 박스 (R1 또는 R5) 안전 위치로 복귀
                if (daltonState.stage === "INJECTING") {
                    teleportToR5NozzleEntry(p);
                } else {
                    rescueParticleToHomeRegion(p);
                }
            } else if (region === 5) {
                if (p.x - r < r5Left)  { p.x = r5Left + r;  if (p.vx < 0) p.vx = -p.vx; }
                if (p.x + r > r5Right) { p.x = r5Right - r; if (p.vx > 0) p.vx = -p.vx; }
                if (p.y - r < r5Top)   { p.y = r5Top + r;   if (p.vy < 0) p.vy = -p.vy; }
                // Step C-3 v12: R5 의 bottom 영구 차단 (R4 영역 포함).
                //               B 입자가 R4 통과 → 텔레포트로 다시 R5 진입하는 순환 차단.
                if (p.y + r > r5Bottom) {
                    p.y = r5Bottom - r;
                    if (p.vy > 0) p.vy = -p.vy;
                }
            } else {
                // null region — 빈 공간 영역별 회수 (Step C-3 v3 강화)
                // Phase 5.4: INJECTING 중 null 검출 1 회 warn (H1 진단 대응)
                if (daltonState.stage === "INJECTING" && !daltonState._nullRegionWarned) {
                    daltonState._nullRegionWarned = true;
                    console.warn(`[Dalton] WARN: null region particle 검출 (INJECTING 중) at (${p.x.toFixed(1)}, ${p.y.toFixed(1)})`);
                }
                rescueParticleFromNull(p, r,
                    r1Top, r1Left, r1Right, r2Left, r2Right,
                    r3Top, r3Bottom, r3Left, r3Right,
                    r4Left, r4Right, r5Top, r5Left, r5Right);
            }
        }

        // Phase 5.3: 입자간 탄성 충돌 — R1 + R5 만 처리 (R2/R3/R4 는 텔레포트 모드라 입자 거의 없음)
        // spatial hash 로 인접 셀 (3×3=9 칸) 만 검사 → O(N) 평균
        const collidableParticles = [];
        for (const p of allParticles) {
            const reg = getRegion(p.x, p.y);
            if (reg === 1 || reg === 5) collidableParticles.push(p);
        }
        // 임시 인덱스 부여 — indexOf O(N) 회피
        for (let i = 0; i < collidableParticles.length; i++) {
            collidableParticles[i]._idx = i;
        }
        const hash = buildSpatialHash(collidableParticles);
        for (let i = 0; i < collidableParticles.length; i++) {
            const p1 = collidableParticles[i];
            const p1Region = getRegion(p1.x, p1.y);
            const nearby = getNearbyParticles(p1, hash);
            for (const p2 of nearby) {
                if (p2._idx <= p1._idx) continue;  // 중복 처리 방지 (i < j 만)
                // 같은 region 끼리만 충돌 (R1 ↔ R5 거리 큼, 어차피 충돌 X)
                if (getRegion(p2.x, p2.y) !== p1Region) continue;
                resolveCollision(p1, p2);
            }
        }
    }

    // Step C-3 v6: 주입 시작 시 R1 입자를 pending 으로 옮김 (시각 비표시)
    function startInjectionTransfer() {
        pendingTransferParticles = [];
        releasedCount = 0;
        daltonState._nullRegionWarned = false;
        // R1 안 입자를 모두 pending 으로 splice (allParticles 에서 제거)
        // Phase 5.4: getRegion null 미끄러짐 대응 — 좌표 기반 검사 (isParticleInSyringeABox) 추가
        for (let i = allParticles.length - 1; i >= 0; i--) {
            const p = allParticles[i];
            if (getRegion(p.x, p.y) === 1 || isParticleInSyringeABox(p)) {
                pendingTransferParticles.push(allParticles.splice(i, 1)[0]);
            }
        }
        if (DEBUG_DALTON) {
            const pendingCount = pendingTransferParticles.length;
            const nullCount = allParticles.filter((q) => getRegion(q.x, q.y) === null).length;
            console.log(`[Dalton] INJECTING start — pending: ${pendingCount}, allParticles 잔여 null: ${nullCount}`);
        }
    }

    // Step C-3 v6: 매 frame 피스톤 진행률에 비례해 pending → R5 분출
    // Step C-3 v7: 분출 누적 수 비례 게이지 P_B 점진 갱신
    function updateInjectionTransfer() {
        if (!injectionPistonAnimating) return;
        const sA = daltonState.syringeA;
        const total = pendingTransferParticles.length + releasedCount;
        if (total === 0) return;
        // 진행률 0~1 (피스톤 하강 비율)
        const startV = sA.injectionStartVolume;
        const progress = startV > 0 ? (1 - sA.displayedVolume / startV) : 1;
        const targetReleased = Math.floor(total * Math.max(0, Math.min(1, progress)));
        // pending 에서 한 개씩 꺼내 R5 분출 (releasedCount 가 targetReleased 까지)
        while (releasedCount < targetReleased && pendingTransferParticles.length > 0) {
            const p = pendingTransferParticles.shift();
            teleportToR5NozzleEntry(p);
            allParticles.push(p);
            releasedCount++;
        }
        // Step F 정정 (재): P_B 진행률 동기 복원 — 사용자 요청
        // (B 측은 분자 들어오면서 입자 수 비례 압력 증가 교육적 효과)
        // 기존 progress 변수는 피스톤 진행률 — 분출 진행률은 별도 계산 (releasedCount / total)
        // Phase 5.4 commit iii: mock 만 setPressureImmediate (매 frame, 60 Hz).
        // ws/real 은 시뮬 보간 X — stage 분기 ("—") 로 표시 처리.
        const V_A_initial = sA.injectionStartVolume;
        const V_B = daltonState.syringeB.volume;
        const theoryAfterAtm = V_B > 0 ? (V_A_initial / V_B + 1) * 1.00 : 1.00;
        const progress2 = total > 0 ? Math.max(0, Math.min(1, releasedCount / total)) : 0;
        if (daltonSensorManager.mode === "mock" && daltonSensorManager.source) {
            const P_B_kPa = (1.00 + progress2 * (theoryAfterAtm - 1.00)) * 101.325;
            daltonSensorManager.source.setPressureImmediate(P_B_kPa, 0);
            // setPressureImmediate → onChannelData(0) → pressureBSensor + updatePressureReadouts
        }
    }

    // Step C-3 v5: B 노즐 출구에서 자연스럽게 분출 — R5 안 임의 위치 대신 노즐 입구 (R5 bottom) 에서 위로 분출
    // 호출처: (1) R2 통과 텔레포트, (2) R1 강제 이주 (boxA.height < 50), (3) R3/R4 보험 텔레포트
    function teleportToR5NozzleEntry(p) {
        const r = SCENE.particleRadius;
        // 노즐 폭 안에서 약간 분산 (±60% 노즐 폭 안)
        p.x = SCENE.syringeB.centerX + (Math.random() - 0.5) * SCENE.nozzleW * 0.6;
        // R5 bottom 바로 위 (노즐 입구) — bodyBottom 에서 r 만큼 위
        p.y = SCENE.bodyBottom - r;
        // 위로 분출: 기존 속도 크기 보존, 방향만 위쪽 ± 30° 으로
        // (속도 0 일 때만 50 — 이전 Math.max(50, …) 는 느린 입자를 가속해 주입마다 KE 가 1~3 % 증가)
        const speed = Math.hypot(p.vx, p.vy) || 50;
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * (Math.PI / 3);  // -90° ± 30°
        p.vx = speed * Math.cos(angle);
        p.vy = speed * Math.sin(angle);
    }

    // null region 입자 회수 — 좌표 기반 가까운 region 으로 강제 이주
    function rescueParticleFromNull(p, r,
        r1Top, r1Left, r1Right, r2Left, r2Right,
        r3Top, r3Bottom, r3Left, r3Right,
        r4Left, r4Right, r5Top, r5Left, r5Right) {
        const bodyBottom = SCENE.bodyBottom;
        const tubeY = SCENE.tubeY;
        const tubeBot = tubeY + SCENE.tubeH;

        if (p.y < bodyBottom) {
            // 박스 라인 — x 로 가까운 박스 결정
            if (p.x < (r2Right + r4Left) / 2) {
                p.x = Math.max(r1Left + r, Math.min(r1Right - r, p.x));
                p.y = Math.max(r1Top + r, Math.min(bodyBottom - r, p.y));
            } else {
                p.x = Math.max(r5Left + r, Math.min(r5Right - r, p.x));
                p.y = Math.max(r5Top + r, Math.min(bodyBottom - r, p.y));
            }
        } else if (p.y < tubeY) {
            // 노즐 통로 라인 — x 로 가까운 노즐 결정
            if (p.x < (r2Right + r4Left) / 2) {
                p.x = Math.max(r2Left + r, Math.min(r2Right - r, p.x));
            } else {
                p.x = Math.max(r4Left + r, Math.min(r4Right - r, p.x));
            }
            p.y = Math.max(bodyBottom + r, Math.min(tubeY - r, p.y));
        } else if (p.y <= tubeBot) {
            // R3 라인 — x clamp
            p.x = Math.max(r3Left + r, Math.min(r3Right - r, p.x));
            p.y = Math.max(tubeY + r, Math.min(tubeBot - r, p.y));
        } else {
            // 튜브 아래 — R3 안으로
            p.x = Math.max(r3Left + r, Math.min(r3Right - r, p.x));
            p.y = tubeBot - r;
            if (p.vy > 0) p.vy = -p.vy;
        }
    }

    // 박스 갱신 — displayedVolume 기반 매 frame 호출 (단순 직접 갱신)
    function updateBox(box, syr, displayedVolumeMl) {
        const next = computeBox(syr, displayedVolumeMl);
        box.x = next.x;
        box.y = next.y;
        box.width = next.width;
        box.height = next.height;
    }

    // 매 frame 호출 — daltonState 의 displayedVolume 을 targetVolume 으로 lerp
    function lerpDisplayedVolumes() {
        const k = SCENE.volumeLerpFactor;
        const sA = daltonState.syringeA;
        const sB = daltonState.syringeB;
        sA.displayedVolume += (sA.targetVolume - sA.displayedVolume) * k;
        sB.displayedVolume += (sB.targetVolume - sB.displayedVolume) * k;
    }

    function rebuildParticleSystem(syringeKey) {
        const isA = syringeKey === "A";
        const syr = isA ? SCENE.syringeA : SCENE.syringeB;
        const volumeMl = isA ? daltonState.syringeA.volume : daltonState.syringeB.volume;
        const gasKey = isA ? daltonState.syringeA.gas : daltonState.syringeB.gas;
        const box = isA ? boxA : boxB;
        const targetRegion = isA ? 1 : 5;  // R1 또는 R5

        // 재생성 시 박스 즉시 갱신
        updateBox(box, syr, volumeMl);

        // 해당 region (R1 또는 R5) 안 기존 입자 제거
        allParticles = allParticles.filter((p) => getRegion(p.x, p.y) !== targetRegion);

        // 입자 수 = 분자 수 (Phase 5.3: Step C-2 결정 번복 — V 비례)
        // A: P_initial = 1.00 (대기압), V = syringeA.volume 현재값
        // B: P_initial = pressureBSensor (IDLE 시점 = 사용자 설정 또는 평형 후 cached 값)
        //    단 INJECTING 이후 호출되면 안 됨 (rebuildParticleSystem 호출 위치는 IDLE 한정)
        const P_initial = isA ? 1.00 : daltonState.pressureBSensor;
        const V_for_count = isA ? daltonState.syringeA.volume : daltonState.syringeB.volume;
        const particleCount = computeMoleCount(P_initial, V_for_count);
        const gasData = getGasData(gasKey);
        const speedScale = SCENE.particleSpeedScale * (gasData.speedFactor || 1.0);

        // 입자 생성: 박스 안 임의 위치 + 정규분포 속도 (Box-Muller)
        // Phase 5.3 정정 v5: radius 안전 마진 — V=10 박스 작을 때 입자가 벽 침범 회피
        const r = SCENE.particleRadius;
        const safeWidth = Math.max(0, box.width - 2 * r);
        const safeHeight = Math.max(0, box.height - 2 * r);
        for (let i = 0; i < particleCount; i++) {
            const x = box.x + r + Math.random() * safeWidth;
            const y = box.y + r + Math.random() * safeHeight;
            const u1 = Math.max(0.0001, Math.random());
            const u2 = Math.random();
            const angle = u2 * Math.PI * 2;
            const mag = Math.sqrt(-2 * Math.log(u1)) * speedScale;
            const vx = mag * Math.cos(angle);
            const vy = mag * Math.sin(angle);
            const particle = new Particle(x, y, vx, vy, SCENE.particleRadius);
            particle.gasKey = gasKey;
            particle.origin = syringeKey;  // 출발 시린지 — 분압 P_A/P_B 는 기체 종류가 아닌 출발지로 집계
            particle.M = gasData.M || 1;  // Phase 5.3: 입자간 충돌 운동량 교환용 (돌턴 한정 — simulation.js mass=1 보존)
            allParticles.push(particle);
        }
    }

    function rebuildAllSystems() {
        rebuildParticleSystem("A");
        rebuildParticleSystem("B");
    }

    // ─────────────────────────────────────────────────────────
    // 주입 애니메이션 (Step C-3)
    // ─────────────────────────────────────────────────────────

    let injectionPistonAnimating = false;  // A 의 V 50→0 보간 중 (drawDaltonScene 에서 displayedVolume 직접 덮어쓰기)
    // Step C-3 v6: 피스톤 동기 분출 — A 입자가 즉시 pending 으로 옮겨지고 진행률에 따라 B 분출
    let pendingTransferParticles = [];  // 주입 시작 시 R1 입자가 옮겨질 array (시각 비표시)
    let releasedCount = 0;              // 이번 주입에서 B 로 분출된 입자 수 (누적)

    // 주입 애니메이션 시작 — 5 region 물리 모드 (waypoint 폐기, 피스톤 압축으로 자연 흐름)
    // 반환: Promise (완료 또는 abort 시 resolve)
    async function runInjectionAnimation() {
        // Step C-3 피스톤 애니: A 의 V 점진 감소 시작
        daltonState.syringeA.injectionStartVolume = daltonState.syringeA.displayedVolume;
        daltonState.syringeA.injectionStartTime = performance.now();
        injectionPistonAnimating = true;

        // Step C-3 v6: A 입자를 pending 으로 즉시 옮김 (시각 비표시).
        // 매 frame updateInjectionTransfer 가 피스톤 진행률에 따라 B 노즐 출구로 분출
        startInjectionTransfer();

        const totalTimeoutMs = (cfg.injection_animation_sec || 3) * 1000;
        // Phase 5.4 commit iv (e-4): safety 여유 외부화 (기본 1000 ms)
        const safetyTimeoutMs = totalTimeoutMs + (cfg.sensor?.safety_timeout_extra_ms ?? 1000);
        const startTime = performance.now();

        return new Promise((resolve) => {
            const checkInterval = setInterval(() => {
                if (daltonState.abortCurrentFlow) {
                    clearInterval(checkInterval);
                    injectionPistonAnimating = false;  // abort 시 V 복구는 resetExperiment 가 처리
                    resolve();
                    return;
                }
                const elapsed = performance.now() - startTime;
                // R1~R4 입자 0개 + 시간 도달 시 정상 종료
                // Step C-3 v6: pending 분출 완료 + 시간 도달 시 finalize
                const pendingLeft = pendingTransferParticles.length;
                const r1r2Count = countParticlesInRegions([1, 2]);
                if (elapsed >= totalTimeoutMs && pendingLeft === 0 && r1r2Count === 0) {
                    clearInterval(checkInterval);
                    finalizeInjectedVolume();
                    resolve();
                    return;
                }
                // safety timeout: pending 잔여 강제 분출 + 강제 R5 이주
                if (elapsed >= safetyTimeoutMs) {
                    while (pendingTransferParticles.length > 0) {
                        const p = pendingTransferParticles.shift();
                        teleportToR5NozzleEntry(p);
                        allParticles.push(p);
                        releasedCount++;
                    }
                    forceRemainingToR5();
                    clearInterval(checkInterval);
                    finalizeInjectedVolume();
                    resolve();
                    return;
                }
            }, 100);
        });
    }

    // 입자 array 에서 특정 region 들에 있는 입자 수 카운트
    function countParticlesInRegions(regions) {
        let count = 0;
        for (const p of allParticles) {
            if (regions.includes(getRegion(p.x, p.y))) count++;
        }
        return count;
    }

    // Step C-3 v14: R5 안 가스별 입자 수 카운트 (부분 압력 계산용)
    // 반환: { air: 60, co2: 60, ... } (R5 region 만)
    function countR5ParticlesByGas() {
        const counts = {};
        for (const p of allParticles) {
            if (getRegion(p.x, p.y) !== 5) continue;
            const key = p.gasKey || "unknown";
            counts[key] = (counts[key] || 0) + 1;
        }
        return counts;
    }

    // R5 안 출발 시린지별 입자 수 — 기록의 P_A / P_B 산출용.
    // 기체별 집계는 A·B 에 같은 기체를 고르면 P_A = P_B = P_total 이 되어 버림.
    function countR5ParticlesByOrigin() {
        const counts = { A: 0, B: 0 };
        for (const p of allParticles) {
            if (getRegion(p.x, p.y) !== 5) continue;
            if (p.origin === "A") counts.A++;
            else counts.B++;
        }
        return counts;
    }

    // safety timeout 시 R1~R4 입자를 강제로 R5 안 임의 위치로 이주
    function forceRemainingToR5() {
        let count = 0;
        for (const p of allParticles) {
            const region = getRegion(p.x, p.y);
            // Phase 5.4: null region 도 이주 대상 포함 (다중 안전망 — H1 진단 대응)
            if (region !== 5) {
                p.x = boxB.x + Math.random() * boxB.width;
                p.y = boxB.y + Math.random() * boxB.height;
                count++;
            }
        }
        if (count > 0) {
            console.warn(`[Dalton] WARN: safety timeout 발동 — R5 강제 이주: ${count}개`);
        }
    }

    // 주입 완료 시 A 의 V 를 0 으로 확정 (논리값·target·displayed 모두 동기)
    function finalizeInjectedVolume() {
        // Phase 5.4: safety net — R1 잔여 입자 강제 R5 이동 (H1 진단 대응)
        const r1Remainder = [];
        for (let i = allParticles.length - 1; i >= 0; i--) {
            const p = allParticles[i];
            if (getRegion(p.x, p.y) === 1 || isParticleInSyringeABox(p)) {
                r1Remainder.push(p);
                allParticles.splice(i, 1);
            }
        }
        if (r1Remainder.length > 0) {
            console.warn(`[Dalton] finalize — R1 잔여 ${r1Remainder.length}개 강제 R5 이동`);
            for (const p of r1Remainder) {
                teleportToR5NozzleEntry(p);
                allParticles.push(p);
            }
        } else if (DEBUG_DALTON) {
            console.log(`[Dalton] finalize — R1 잔여 없음 (정상 분출)`);
        }
        daltonState._nullRegionWarned = false;

        daltonState.syringeA.volume = 0;
        daltonState.syringeA.targetVolume = 0;
        daltonState.syringeA.displayedVolume = 0;
        injectionPistonAnimating = false;
        // Step F 정정: finalize 시점에 평형 압력 확정 (INJECTED stage 진입 후 표시됨)
        // V_A_initial_cached + 현재 V_B 로 이론 평형 압력 재계산
        // Phase 5.4 commit iii: mock 은 setPressureImmediate 경유, ws/real 은 직접 set
        const V_A_initial = daltonState.V_A_initial_cached || 0;
        const V_B = daltonState.syringeB.volume;
        const theoryAfterAtm = V_B > 0 ? (V_A_initial / V_B + 1) * 1.00 : 1.00;
        if (daltonSensorManager.mode === "mock" && daltonSensorManager.source) {
            daltonSensorManager.source.setPressureImmediate(theoryAfterAtm * 101.325, 0);
        } else {
            daltonState.pressureBSensor = theoryAfterAtm;
        }
    }

    // ─────────────────────────────────────────────────────────
    // DaltonScene p5 sketch (Step C-1 v3 — 세로 시린지 + U자 연결,
    // Step C-2 — 입자 시뮬레이션)
    // draw 루프 활성 (60fps). V·gas 변경 시 onStateChange 가 systemA/B 재생성.
    // ─────────────────────────────────────────────────────────
    const daltonSketch = (p) => {
        p.setup = () => {
            p.createCanvas(SCENE.canvasW, SCENE.canvasH);
            // HSB 모드 — 보일/particles 와 통일
            p.colorMode(p.HSB, 360, 100, 100, 255);
            // Step C-2: noLoop 제거 → draw 루프 활성 (~60fps)
            // 입자 시스템 초기화 (V·gas 기반 입자 수·속도)
            rebuildAllSystems();
            drawDaltonScene(p);  // 초기 1회 즉시 그림
        };
        p.draw = () => {
            drawDaltonScene(p);
        };
    };

    // 시린지 1개 그리기 (본체 외곽 + 노즐 출구 + 가스색 채움 + 피스톤)
    // syr: SCENE.syringeA 또는 SCENE.syringeB
    // gasKey: daltonState 의 gas 키
    // volumeMl: 현재 부피 (mL)
    function drawSyringe(p, syr, gasKey, displayedVolumeMl) {
        // Phase 5.4: V=0 시 피스톤이 본체 바닥 침범 차단 (시각 안전 — 학술 의미 보존)
        const pistonY = Math.min(
            volumeToPistonY(displayedVolumeMl),
            SCENE.bodyBottom - SCENE.pistonHeadH
        );

        // 1. 본체 안 가스색 채움 영역 (피스톤 면 ~ 본체 하단)
        // Step C-3 v8 → v12 → v13: 마진 2 → 6 → 3 → 0 (외벽 stroke 안쪽까지 완전 채움)
        p.noStroke();
        p.fill(getGasColor(p, gasKey));
        p.rect(syr.bodyLeft, pistonY + SCENE.pistonHeadH, SCENE.bodyW, SCENE.bodyBottom - (pistonY + SCENE.pistonHeadH));

        // 2. 본체 외곽선 (직사각형, 위는 열려있음)
        p.stroke(0, 0, 31);
        p.strokeWeight(SCENE.wallStrokeWeight);
        p.noFill();
        // 좌측 벽
        p.line(syr.bodyLeft, SCENE.bodyTop, syr.bodyLeft, SCENE.bodyBottom);
        // 우측 벽
        p.line(syr.bodyRight, SCENE.bodyTop, syr.bodyRight, SCENE.bodyBottom);
        // 하단 벽 (노즐 출구 영역만 빠짐)
        const nozzleLeft = syr.centerX - SCENE.nozzleW / 2;
        const nozzleRight = syr.centerX + SCENE.nozzleW / 2;
        p.line(syr.bodyLeft, SCENE.bodyBottom, nozzleLeft, SCENE.bodyBottom);
        p.line(nozzleRight, SCENE.bodyBottom, syr.bodyRight, SCENE.bodyBottom);
        // Step C-3 v14: 노즐 좌·우 벽은 drawConnectorTube 가 처리 (ㄷ자 통합)

        // 3. 피스톤 (3-rect: 면 + 봉 + 단캡)
        // 3-1. 피스톤 면 (가로 직사각형, 본체 안)
        // Step C-3 v8 → v12 → v13: 마진 2 → 6 → 3 → 0 (외벽 stroke 안쪽까지 완전 채움)
        p.noStroke();
        p.fill(0, 0, 48);
        p.rect(syr.bodyLeft, pistonY, SCENE.bodyW, SCENE.pistonHeadH);
        // 3-2. 손잡이 봉 (세로, 피스톤 면에서 위로 빠져나옴)
        p.fill(0, 0, 62);
        const shaftX = syr.centerX - SCENE.pistonShaftW / 2;
        const shaftTop = SCENE.pistonCapTopMargin + SCENE.pistonCapH;
        p.rect(shaftX, shaftTop, SCENE.pistonShaftW, pistonY - shaftTop);
        // 3-3. 단캡 (가로, 봉 맨 위)
        p.fill(0, 0, 42);
        const capX = syr.centerX - SCENE.pistonCapW / 2;
        p.rect(capX, SCENE.pistonCapTopMargin, SCENE.pistonCapW, SCENE.pistonCapH);
    }

    // ㄷ자 튜브 (두 시린지 하단 연결: A 노즐 출구 → 수평 튜브 → B 노즐 출구)
    function drawConnectorTube(p) {
        // Step C-3 v14: ㄷ자 통합 — 좌 노즐 통로 + 수평 튜브 + 우 노즐 통로 (단일 함수에서 자연 연결)
        const tubeFill = p.color(0, 0, 92);
        const aLeft = SCENE.syringeA.centerX - SCENE.nozzleW / 2;
        const aRight = SCENE.syringeA.centerX + SCENE.nozzleW / 2;
        const bLeft = SCENE.syringeB.centerX - SCENE.nozzleW / 2;
        const bRight = SCENE.syringeB.centerX + SCENE.nozzleW / 2;
        // Step C-3 v15: 노즐 top 을 본체 외벽 stroke 바깥쪽까지로 (실린더 침범 방지)
        const nozzleTopY = SCENE.bodyBottom + SCENE.wallStrokeWeight / 2;
        const adjustedNozzleH = SCENE.tubeY - nozzleTopY;
        p.noStroke();
        p.fill(tubeFill);
        // 좌 노즐 통로 (수직)
        p.rect(aLeft, nozzleTopY, SCENE.nozzleW, adjustedNozzleH);
        // 수평 튜브
        p.rect(aLeft, SCENE.tubeY, bRight - aLeft, SCENE.tubeH);
        // 우 노즐 통로 (수직)
        p.rect(bLeft, nozzleTopY, SCENE.nozzleW, adjustedNozzleH);
    }

    function drawDaltonScene(p) {
        // 배경 (HSB 거의 흰색)
        p.background(0, 0, 98);

        // displayedVolume 보간 (매 frame, 모든 시각 요소가 이 값 참조 — Step C-2 통합)
        lerpDisplayedVolumes();

        // Step C-3 피스톤 애니: 주입 중 A 의 displayedVolume 을 직접 덮어쓰기 (lerp 결과 무시)
        if (injectionPistonAnimating) {
            const sA = daltonState.syringeA;
            const elapsed = performance.now() - sA.injectionStartTime;
            // fixup 18-F: Vernier 모드 = 짧은 finalize 애니 (1.5초 기본). mock = 3초 주입 애니.
            const isVernier = daltonSensorManager.mode === "vernier";
            const totalSec = isVernier
                ? (cfg.vernier?.finalize_animation_sec ?? 1.5)
                : (cfg.injection_animation_sec || 3);
            const totalMs = totalSec * 1000;
            const progress = Math.min(1, elapsed / totalMs);
            sA.displayedVolume = sA.injectionStartVolume * (1 - progress);
            // Step C-3 v6: 피스톤 진행률에 따라 pending → B 분출
            updateInjectionTransfer();
        }

        // 시린지 A (좌)
        drawSyringe(p, SCENE.syringeA, daltonState.syringeA.gas, daltonState.syringeA.displayedVolume);
        // 시린지 B (우)
        drawSyringe(p, SCENE.syringeB, daltonState.syringeB.gas, daltonState.syringeB.displayedVolume);
        // ㄷ자 튜브 (시린지 하단 연결)
        drawConnectorTube(p);

        // ─────────────────────────────────────────────────────────
        // Step C-3 v2: 5 region 물리 — 박스 갱신 → physicsStep → 단일 그리기
        // ─────────────────────────────────────────────────────────
        if (allParticles.length > 0) {
            const dt = Math.min((p.deltaTime || 0) / 1000, 0.05);

            // 박스 갱신 (displayedVolume 기반 매 frame 재계산)
            updateBox(boxA, SCENE.syringeA, daltonState.syringeA.displayedVolume);
            updateBox(boxB, SCENE.syringeB, daltonState.syringeB.displayedVolume);

            // Phase 5.4: 점진적 입자 수 보정 (ws/real 모드, IDLE/STABILIZING)
            stepParticleCounts();

            // 5 region 물리 update (입자 좌표 적분 + region 별 외곽 벽 충돌)
            physicsStep(dt);

            // Phase 5.4: R5 stuck 진단 로그 — 1 초/회 (DEBUG_DALTON 게이팅)
            if (DEBUG_DALTON && p.frameCount % 60 === 0) {
                const SLOW_THRESHOLD_PX_PER_SEC = 1.0;
                const slowR5Count = allParticles.filter((q) =>
                    getRegion(q.x, q.y) === 5
                    && Math.hypot(q.vx, q.vy) < SLOW_THRESHOLD_PX_PER_SEC
                ).length;
                if (slowR5Count > 0) {
                    console.log(`[Dalton] R5 slow particles: ${slowR5Count}`);
                }
            }

            // 입자별 gasKey 로 색 결정 — 단일 호출
            drawParticlesByGas(p, allParticles, daltonState.syringeA.gas);
        }
    }

    // 입자 그리기 — 가스별 RGB 색 (params.json dalton.gases[gasKey].color)
    // p5 가 HSB 모드여도 hex 문자열을 자동 변환해 fill 처리
    // 입자별 gasKey 우선 (Step C-3 — 주입 후 B 안에 두 가스 공존). 없으면 defaultGasKey 사용.
    // Step C-3 v14: gasVisibility 보고 흐릿 처리 (alpha 0.4 → HSB 모드 102/255)
    function drawParticlesByGas(p, particles, defaultGasKey) {
        p.noStroke();
        for (const particle of particles) {
            const gasKey = particle.gasKey || defaultGasKey;
            const gasData = getGasData(gasKey);
            const visible = daltonState.gasVisibility?.[gasKey] !== false;
            const c = p.color(gasData.color || "#888888");
            // Step C-3 v15 + v16: 흐림 더 강화 — 0.4 → 0.15 → 0.08
            c.setAlpha(visible ? 255 : 20);
            p.fill(c);
            p.circle(particle.x, particle.y, particle.radius * 2);
        }
    }

    // Step F: 그래프 시계열 — p5 sketch (noLoop, 측정 추가 시 redraw)
    let daltonChartP5Instance = null;

    function daltonChartSketch(p) {
        const W = 800;
        const H = 280;
        const padding = { top: 30, right: 30, bottom: 50, left: 60 };

        // Step F 정정 (재): 카드 폭 추적 위함 — setup + windowResized 공유 헬퍼
        function getTargetWidth() {
            const wrap = document.getElementById("dalton-chart-wrap");
            if (!wrap) return W;
            const wrapW = Math.max(wrap.clientWidth - 32, 320);  // padding 16×2 차감, 최소 320
            return Math.min(wrapW, W);  // 최대 W (=800)
        }

        p.setup = function () {
            // 첫 setup 시 chart-wrap 이 hidden 일 수 있음 → getTargetWidth() 가 320 반환
            // ResizeObserver 가 unhide 시점에 자동 재조정
            const canvas = p.createCanvas(getTargetWidth(), H);
            canvas.parent("dalton-chart-wrap");
            p.noLoop();

            // Step F 정정 (재): 카드 폭 변화 (unhide / window resize) 자동 감지
            const wrap = document.getElementById("dalton-chart-wrap");
            if (wrap && typeof ResizeObserver !== "undefined") {
                const resizeObserver = new ResizeObserver(() => {
                    const targetW = getTargetWidth();
                    if (targetW !== p.width) {
                        p.resizeCanvas(targetW, H);
                        p.redraw();
                    }
                });
                resizeObserver.observe(wrap);
            }
        };

        p.windowResized = function () {
            p.resizeCanvas(getTargetWidth(), H);
            p.redraw();
        };

        p.draw = function () {
            p.background(255);
            const records = daltonState.measurementRecords;
            // Step F finishing: records 0개 시에도 axes + tick + 라벨 표시 (placeholder)

            // 좌표 영역
            const plotX = padding.left;
            const plotY = padding.top;
            const plotW = p.width - padding.left - padding.right;
            const plotH = H - padding.top - padding.bottom;

            // 막대 폭 + 간격
            const N = records.length;
            const minBars = 5;  // 최소 5 막대 폭 기준
            const slotCount = Math.max(N, minBars);
            const slotW = plotW / slotCount;
            const barW = slotW * 0.6;
            const barOffset = (slotW - barW) / 2;

            // Y 범위 — records 0개 시 default 3 atm
            let maxP = 0;
            for (const r of records) maxP = Math.max(maxP, r.P_total);
            const yMin = 0;
            const yMax = N > 0 ? Math.max(maxP + 0.5, 3.0) : 3.0;

            // 좌표 변환 헬퍼
            const yToPx = (y) => plotY + plotH - (y - yMin) / (yMax - yMin) * plotH;

            // axes
            p.stroke(0, 0, 30);
            p.strokeWeight(1);
            p.line(plotX, plotY, plotX, plotY + plotH);              // Y axis
            p.line(plotX, plotY + plotH, plotX + plotW, plotY + plotH);  // X axis

            // X tick (회차)
            p.fill(0, 0, 30);
            p.noStroke();
            p.textSize(11);
            p.textAlign(p.CENTER, p.TOP);
            for (let i = 0; i < slotCount; i++) {
                const slotX = plotX + i * slotW + slotW / 2;
                const label = i < N ? records[i].n : (i + 1);
                p.fill(0, 0, i < N ? 30 : 75);  // 데이터 있는 회차 짙게
                p.text(label, slotX, plotY + plotH + 6);
            }

            // Y tick (압력)
            p.textAlign(p.RIGHT, p.CENTER);
            p.fill(0, 0, 30);
            const yTicks = 5;
            for (let i = 0; i <= yTicks; i++) {
                const yVal = yMin + (yMax - yMin) * i / yTicks;
                const py = yToPx(yVal);
                p.text(yVal.toFixed(1), plotX - 8, py);
                p.stroke(0, 0, 90);
                p.line(plotX - 4, py, plotX, py);
                p.noStroke();
            }
            // 축 라벨
            p.textAlign(p.CENTER, p.BOTTOM);
            p.textSize(12);
            p.text("회차", plotX + plotW / 2, H - 8);
            p.push();
            p.translate(16, plotY + plotH / 2);
            p.rotate(-p.HALF_PI);
            p.text("압력 (atm)", 0, 0);
            p.pop();

            // Step F finishing: records 0개 시 placeholder text + return (막대·범례 생략)
            if (N === 0) {
                p.textAlign(p.CENTER, p.CENTER);
                p.textSize(13);
                p.fill(0, 0, 60);
                p.text("측정 후 결과가 여기 표시됩니다", plotX + plotW / 2, plotY + plotH / 2);
                return;
            }

            // fixup 18-L: 막대 그리기 (각 회차) — 모든 모드 통일 (단일 P_total 막대, gasB color)
            // mock/ws/real/Vernier = 동일 자세. 분압 학습 = 측정 표 (P_A/P_B 둘째 자리) 보존.
            p.textSize(10);
            for (let i = 0; i < N; i++) {
                const r = records[i];
                const slotX = plotX + i * slotW;
                const barX = slotX + barOffset;
                const baseY = yToPx(0);
                const totalTopY = yToPx(r.P_total);

                const gasBColor = (r.gasB && cfg.gases[r.gasB]) ? cfg.gases[r.gasB].color : "#27AE60";
                p.fill(gasBColor);
                p.noStroke();
                p.rect(barX, totalTopY, barW, baseY - totalTopY);

                // P_total 값 막대 위 표기 — 첫째 자리 (fixup 18-A 게이지 LCD 정합)
                p.fill(0, 0, 20);
                p.textAlign(p.CENTER, p.BOTTOM);
                p.text(r.P_total.toFixed(1), barX + barW / 2, totalTopY - 2);
            }

            // fixup 18-L: 범례 영역 폐기 — 모든 모드 단일 막대 자세 = 범례 불필요 (학생 인지 부담 ↓)
        };
    }

    // ─────────────────────────────────────────────────────────
    // 상태 머신 전환 — stage 변경 + 버튼 disabled 제어 + readout 재갱신
    //
    // 전환 허용 테이블:
    //   IDLE       → INJECTING (주입 시작)
    //   INJECTING  → INJECTED (3초 애니메이션 완료)
    //   INJECTING  → IDLE (초기화 abort)
    //   INJECTED   → CONFIRMED (안정화 완료 + 확인 클릭)
    //   INJECTED   → IDLE (초기화)
    //   CONFIRMED  → IDLE (초기화)
    // ─────────────────────────────────────────────────────────
    function setStage(newStage) {
        // Phase 5.4: 압력 확정 자동 해제 (IDLE/STABILIZING 외 진입 시)
        if (daltonState.pressureFrozen &&
            newStage !== "IDLE" && newStage !== "STABILIZING") {
            daltonState.pressureFrozen = false;
            daltonState.frozenP_A_kPa = null;
            daltonState.frozenP_B_kPa = null;
        }

        daltonState.stage = newStage;

        // 버튼 disabled 일괄 제어
        if (dom.btnInject)  dom.btnInject.disabled  = (newStage !== "IDLE");
        if (dom.btnConfirm) dom.btnConfirm.disabled = (newStage !== "INJECTED");
        // reset 은 INJECTING 중에만 잠시 비활성 — abort 로직이 race condition
        // 가능성 있어 보수적으로. 실사용에서는 INJECTING 중에도 허용해도 됨.
        // 여기서는 학생이 3초 애니메이션 중 초기화 연타하는 걸 방지.
        if (dom.btnReset)   dom.btnReset.disabled   = false;

        // 숫자 입력·select 도 실험 진행 중에는 비활성
        const lockInputs = (newStage !== "IDLE");
        if (dom.gasASelect)     dom.gasASelect.disabled     = lockInputs;
        if (dom.gasBSelect)     dom.gasBSelect.disabled     = lockInputs;
        if (dom.volumeANumber)  dom.volumeANumber.disabled  = lockInputs;
        if (dom.volumeBNumber)  dom.volumeBNumber.disabled  = lockInputs;
        // fixup 16a — [입력]/[수정] 버튼도 잠금 (실험 진행 중 학생 클릭 차단)
        if (dom.volumeAApply)   dom.volumeAApply.disabled   = lockInputs;
        if (dom.volumeBApply)   dom.volumeBApply.disabled   = lockInputs;

        // 압력 readout 재갱신 (stage 분기 반영)
        updatePressureReadouts();
        updatePressureFreezeUI();
    }

    // ─────────────────────────────────────────────────────────
    // Phase 5.9: Vernier 모드 단계 머신
    // 5상태: IDLE | INJECTING | STABILIZING | READY_TO_CAPTURE | CAPTURED
    // 자동 전환 (INJECTING → STABILIZING → READY_TO_CAPTURE) 은 작업 5 (안정화 감지) 에서 추가.
    // 현재는 측정 버튼 2회 (IDLE→INJECTING, READY_TO_CAPTURE→CAPTURED) 만 wired,
    // 중간 상태는 디버그 helper window._advanceVernier() 로 수동 진행.
    // ─────────────────────────────────────────────────────────
    const VERNIER_STAGE_TEXT = {
        IDLE:               "초기 상태 — 측정 버튼을 눌러 시작 압력을 기록하세요",
        INJECTING:          "주입 중 — 손 뗀 후 안정화될 때까지 기다리세요",
        STABILIZING:        "안정화 중...",
        READY_TO_CAPTURE:   "안정 도달 — 측정 버튼을 눌러 평형 압력을 기록하세요",
        CAPTURED:           "기록 완료. 다음 측정을 위해 [초기화]를 누르세요",
    };

    function setVernierStage(newStage) {
        daltonState.vernier.stage = newStage;
        // 측정 버튼 활성 조건: IDLE (1번째 캡처) 또는 READY_TO_CAPTURE (2번째 캡처) 만.
        // 단, 센서가 실제로 연결돼 있어야 함 (이전: BLE 연결 전 [측정] → 기본값 101.325 kPa 가
        // P_initial 로 저장되고 데이터 없이 INJECTING 진입). 연결/해제 시 connect·disconnect
        // 핸들러가 이 함수를 다시 호출해 상태를 갱신.
        const connected = Boolean(daltonSensorManager.source?.connected);
        const measureEnabled = connected && (newStage === "IDLE" || newStage === "READY_TO_CAPTURE");
        if (dom.btnVernierMeasure) {
            dom.btnVernierMeasure.disabled = !measureEnabled;
            // READY_TO_CAPTURE 시 시각 강조 (CSS .ready 클래스)
            dom.btnVernierMeasure.classList.toggle("ready", newStage === "READY_TO_CAPTURE");
        }
        // 단계 표시 텍스트
        if (dom.vernierStageText) {
            dom.vernierStageText.textContent = VERNIER_STAGE_TEXT[newStage] || "";
        }
        // 사전 입력 잠금: IDLE 외에는 V_A·V_B·gas 잠금 (학생이 실험 중 변경 못하게)
        const lockInputs = (newStage !== "IDLE");
        if (dom.gasASelect)     dom.gasASelect.disabled    = lockInputs;
        if (dom.gasBSelect)     dom.gasBSelect.disabled    = lockInputs;
        if (dom.volumeANumber)  dom.volumeANumber.disabled = lockInputs;
        if (dom.volumeBNumber)  dom.volumeBNumber.disabled = lockInputs;
        // fixup 16a — [입력]/[수정] 버튼도 잠금
        if (dom.volumeAApply)   dom.volumeAApply.disabled  = lockInputs;
        if (dom.volumeBApply)   dom.volumeBApply.disabled  = lockInputs;

        // 작업 5: 안정화 추적 state + UI wrapper 분기 (mock 분기와 동일 DOM 재사용)
        //   INJECTING: state 리셋 + wrapper visible (자동 경로 카운트다운 가시화)
        //   STABILIZING: wrapper visible (디버그 helper / 미래 수동 경로 호환)
        //   READY_TO_CAPTURE / IDLE / CAPTURED: wrapper hidden (잔류 방지)
        if (newStage === "INJECTING") {
            daltonState.vernier._stabilityHistory = [];
            daltonState.vernier._stableSince = null;
            if (dom.stabilization) dom.stabilization.classList.remove("hidden");
        } else if (newStage === "STABILIZING") {
            if (dom.stabilization) dom.stabilization.classList.remove("hidden");
        } else if (newStage === "READY_TO_CAPTURE" || newStage === "IDLE" || newStage === "CAPTURED") {
            if (dom.stabilization) dom.stabilization.classList.add("hidden");
        }
    }

    // Phase 5.9: 디버그 helper — INJECTING → STABILIZING → READY_TO_CAPTURE 수동 진행.
    // 작업 5 (자동 안정화 감지 |dP/dt| < 0.1 kPa/s 3초 유지) 완료 후 제거.
    window._advanceVernier = function() {
        const cur = daltonState.vernier.stage;
        const next = {
            IDLE:             "INJECTING",
            INJECTING:        "STABILIZING",
            STABILIZING:      "READY_TO_CAPTURE",
            READY_TO_CAPTURE: "CAPTURED",
            CAPTURED:         "IDLE",
        }[cur];
        if (!next) return console.warn("[Vernier debug] unknown stage:", cur);
        setVernierStage(next);
        console.log(`[Vernier debug] ${cur} → ${next}`);
        return next;
    };

    // ─────────────────────────────────────────────────────────
    // [주입 시작] — async 흐름
    // IDLE → INJECTING → (3초 대기) → INJECTED → 안정화 카운트다운 시작
    //
    // abort 처리: startInjection 진행 중 [초기화] 클릭 시
    // daltonState.abortCurrentFlow = true 로 바뀌고, 다음 await 이후 분기에서
    // 반환. setStage 는 초기화 핸들러가 이미 IDLE 로 돌림.
    // ─────────────────────────────────────────────────────────
    async function startInjection() {
        if (daltonState.stage !== "IDLE") return;  // 이중 클릭 방어
        daltonState.abortCurrentFlow = false;
        // 대기 중인 부피·기체 변경(debounce)을 주입 전에 확정 반영
        applyStateChange();

        // Step C-3 v9: V_A 와 theoryAfterAtm 을 주입 시작 전 캐시
        // (finalize 후 V_A=0 으로 변경되므로 0/V_B+1=1 으로 잘못 계산되는 문제 해결)
        const V_A_initial = daltonState.syringeA.volume;
        const V_B = daltonState.syringeB.volume;
        const theoryAfterAtm = V_B > 0 ? (V_A_initial / V_B + 1) * 1.00 : 1.00;
        // Step F: addRecord 에서 사용 (V_A_initial 보존)
        daltonState.V_A_initial_cached = V_A_initial;
        daltonState.gasA_cached = daltonState.syringeA.gas;
        // Phase 5.3: 주입 전 P_B 보존 (평형값으로 변하기 전 — n_B 산출용)
        daltonState.pressureBInitial_cached = daltonState.pressureBSensor;

        setStage("INJECTING");

        // Step C-3: 입자 이주 애니메이션 (A 입자 60개 → 노즐 → 튜브 → B)
        // finalizeInjectedVolume() 안에서 pressureBSensor = theoryAfterAtm 설정 (Step F 정정)
        await runInjectionAnimation();
        if (daltonState.abortCurrentFlow) return;

        // Step F 정정: 안정화 동안 비평형 — STABILIZING stage 도입
        // (LCD "—" 유지, 5초 후 INJECTED 진입 시점에 평형 표시)
        setStage("STABILIZING");
        await startStabilization();
        if (daltonState.abortCurrentFlow) return;

        // Step F 정정: 안정화 완료 — 평형 도달, INJECTED 진입
        // (setStage 마지막의 updatePressureReadouts() 자동 호출 → P_B 정상 표시)
        setStage("INJECTED");
    }

    // ─────────────────────────────────────────────────────────
    // 안정화 카운트다운 — 5초 동안 "5·4·3·2·1" 갱신, 완료 시 [확인] 활성화
    // (setStage(INJECTED) 가 이미 btnConfirm 을 활성으로 세팅하지만,
    //  카운트다운 중에는 안정화 인디만 보여주는 UX)
    // ─────────────────────────────────────────────────────────
    async function startStabilization() {
        let remaining = cfg.stabilization_sec;

        // 인디케이터 노출 + 초기 값
        if (dom.stabilization) dom.stabilization.classList.remove("hidden");
        if (dom.stabCountdown) dom.stabCountdown.textContent = String(remaining);

        // 카운트다운 동안 확인 버튼은 일단 비활성 (안정화 완료까지 기다림)
        if (dom.btnConfirm) dom.btnConfirm.disabled = true;

        return new Promise((resolve) => {
            daltonState.countdownIntervalId = setInterval(() => {
                if (daltonState.abortCurrentFlow) {
                    clearInterval(daltonState.countdownIntervalId);
                    daltonState.countdownIntervalId = null;
                    resolve();
                    return;
                }
                remaining -= 1;
                if (remaining > 0) {
                    if (dom.stabCountdown) dom.stabCountdown.textContent = String(remaining);
                } else {
                    clearInterval(daltonState.countdownIntervalId);
                    daltonState.countdownIntervalId = null;
                    if (dom.stabilization) dom.stabilization.classList.add("hidden");
                    if (dom.btnConfirm) dom.btnConfirm.disabled = false;
                    resolve();
                }
            }, 1000);
        });
    }

    // ─────────────────────────────────────────────────────────
    // [확인] — INJECTED → CONFIRMED, 기록 추가
    // ─────────────────────────────────────────────────────────
    function confirmMeasurement() {
        if (daltonState.stage !== "INJECTED") return;
        // Phase 5.4: 기록 시점 입자 수 강제 갱신 (비-freeze 시)
        if (daltonSensorManager.mode !== "mock" && !daltonState.pressureFrozen) {
            maybeUpdateParticleTarget("A", true);
            maybeUpdateParticleTarget("B", true);
        }
        addRecord();
        setStage("CONFIRMED");
    }

    // ─────────────────────────────────────────────────────────
    // [초기화] — 어느 stage 에서든 IDLE 복귀
    // - stage = IDLE
    // - V_A, V_B 는 유지 (학생 편의, 반복 실험)
    // - 카운트다운·애니메이션 abort
    // - 안정화 인디케이터 숨김
    // ─────────────────────────────────────────────────────────
    function resetExperiment() {
        // 진행 중 async flow 중단 신호
        daltonState.abortCurrentFlow = true;
        if (daltonState.countdownIntervalId !== null) {
            clearInterval(daltonState.countdownIntervalId);
            daltonState.countdownIntervalId = null;
        }

        // Phase 5.4 commit iii: mock 은 setPressureImmediate 경유 (mock source 내부 _channels 동기),
        // ws/real 은 직접 set (다음 onChannelData 수신 전까지 fallback).
        if (daltonSensorManager.mode === "mock" && daltonSensorManager.source) {
            daltonSensorManager.source.setPressureImmediate(101.325, 0);
            daltonSensorManager.source.setPressureImmediate(101.325, 1);
        } else {
            daltonState.pressureASensor = 1.00;
            daltonState.pressureBSensor = 1.00;
        }
        // Phase 5.4: EMA / target / freeze 초기화
        daltonState.emaP_A_kPa = 101.325;
        daltonState.emaP_B_kPa = 101.325;
        daltonState.lastUpdatedP_A_kPa = 101.325;
        daltonState.lastUpdatedP_B_kPa = 101.325;
        daltonState.targetParticles_A = null;
        daltonState.targetParticles_B = null;
        daltonState.pressureFrozen = false;
        daltonState.frozenP_A_kPa = null;
        daltonState.frozenP_B_kPa = null;
        // Phase 5.3 정정: cache 미초기화 정합 (다음 측정 영향 회피)
        daltonState.V_A_initial_cached      = null;
        daltonState.gasA_cached             = null;
        daltonState.pressureBInitial_cached = null;
        // Phase 5.3 기능 4: 비교 상태 초기화 (record 자체는 유지 — 학생 편의 정책)
        daltonState.comparisonSelected = [];
        if (dom.comparisonResult) dom.comparisonResult.classList.add("hidden");
        if (dom.comparisonBody) dom.comparisonBody.innerHTML = "";
        if (dom.recordsTbody) {
            const checkboxes = dom.recordsTbody.querySelectorAll("input.compare-checkbox");
            checkboxes.forEach((cb) => { cb.checked = false; });
        }
        // 부분압력 '흐리게' 체크 상태 초기화 — 목록이 숨겨진 다음 실험에서 기체가 계속 흐리게 보이던 문제
        daltonState.gasVisibility = { air: true, co2: true, n2: true, o2: true, he: true };
        if (dom.partialPressureList) dom.partialPressureList._lastHtml = null;

        // Step C-3 v2: 입자 정리 + 시스템 재생성 (A 60 / B 60 복구)
        injectionPistonAnimating = false;  // 피스톤 애니 정리 (Step C-3 piston / v2)
        pendingTransferParticles = [];     // Step C-3 v6: 주입 중 abort 시 pending 정리
        releasedCount = 0;                 // Step C-3 v6: 다음 주입을 위해 0 으로
        // Step C-3 피스톤 애니 보강: input UI 값에서 V 복구 (주입 완료로 V=0 확정된 경우 대비)
        const rawA = parseFloat(dom.volumeANumber?.value);
        const rawB = parseFloat(dom.volumeBNumber?.value);
        const vA = Number.isFinite(rawA)
            ? Math.max(cfg.syringe_a.v_min, Math.min(cfg.syringe_a.v_max, rawA))
            : cfg.syringe_a.v_default;
        const vB = Number.isFinite(rawB)
            ? Math.max(cfg.syringe_b.v_min, Math.min(cfg.syringe_b.v_max, rawB))
            : cfg.syringe_b.v_default;
        daltonState.syringeA.volume = vA;
        daltonState.syringeA.targetVolume = vA;
        daltonState.syringeA.displayedVolume = vA;
        daltonState.syringeB.volume = vB;
        daltonState.syringeB.targetVolume = vB;
        daltonState.syringeB.displayedVolume = vB;
        rebuildParticleSystem("A");
        rebuildParticleSystem("B");

        if (dom.stabilization) dom.stabilization.classList.add("hidden");
        if (dom.stabCountdown) dom.stabCountdown.textContent = String(cfg.stabilization_sec);

        // Phase 5.9: Vernier substate 도 IDLE 로 리셋
        daltonState.vernier.P_initial_kPa = null;
        daltonState.vernier.P_total_kPa = null;
        if (daltonSensorManager.mode === "vernier") {
            setVernierStage("IDLE");
        }

        setStage("IDLE");

        // fixup 16a — 부피 확정 flag + 버튼 텍스트 reset (학생 재확정 강제)
        vAConfirmed = false;
        vBConfirmed = false;
        if (dom.volumeAApply) dom.volumeAApply.textContent = "입력";
        if (dom.volumeBApply) dom.volumeBApply.textContent = "입력";
        if (dom.volumeANumber) dom.volumeANumber.classList.remove("is-dirty");
        if (dom.volumeBNumber) dom.volumeBNumber.classList.remove("is-dirty");
        updateInjectButtonState();
    }

    // ─────────────────────────────────────────────────────────
    // 기록 추가 — tbody 에 <tr> append
    // B-3 범위: 회차·V_A·V_B·P(이론)·시간 5컬럼만 실데이터.
    // 나머지 5컬럼 (단계·모드·P(시뮬)·P(실측)·오차%) 은 "—" placeholder.
    // Step F·G·I 에서 각 placeholder 실데이터로 채울 예정.
    // ─────────────────────────────────────────────────────────
    function addRecord() {
        if (!dom.recordsTbody) return;

        daltonState.recordsCount += 1;
        const n = daltonState.recordsCount;
        // Step F: V_A_initial_cached 사용 (V_A=0 버그 회피)
        const V_A_initial = daltonState.V_A_initial_cached !== null
            ? daltonState.V_A_initial_cached
            : daltonState.syringeA.volume;
        const V_B = daltonState.syringeB.volume;
        const theoryAtm = V_B > 0 ? (V_A_initial / V_B + 1) * 1.00 : 1.00;
        const P_total = daltonState.pressureBSensor;
        // Step F: 부분 압력 계산 (R5 안 출발 시린지별 입자 수 비율 × P_total)
        const byOrigin = countR5ParticlesByOrigin();
        const totalCount = byOrigin.A + byOrigin.B;
        const gasA = daltonState.gasA_cached || daltonState.syringeA.gas;
        const gasB = daltonState.syringeB.gas;
        const P_A_partial = totalCount > 0 ? byOrigin.A / totalCount * P_total : 0;
        const P_B_partial = totalCount > 0 ? byOrigin.B / totalCount * P_total : 0;
        const timeStr = new Date().toLocaleTimeString("ko-KR", { hour12: false });
        const unit = getPressureUnit();

        // 분자 수 — 단일 산출 함수 + 주입 전 값 (보존량)
        const n_A = computeMoleCount(1.00, V_A_initial);
        const n_B = computeMoleCount(daltonState.pressureBInitial_cached, V_B);
        const n_total = n_A + n_B;

        // record array (그래프 + CSV 위함)
        const record = {
            n: n,
            V_A_initial: V_A_initial,
            V_B: V_B,
            theoryAtm: theoryAtm,
            P_total: P_total,
            P_A: P_A_partial,
            P_B: P_B_partial,
            gasA: gasA,
            gasB: gasB,
            n_A: n_A,
            n_B: n_B,
            n_total: n_total,
            time: timeStr,
            mode: daltonSensorManager.mode,  // D-(4): 출처 식별 ("mock" | "ws" | "real")
        };
        daltonState.measurementRecords.push(record);

        // 10컬럼 순서: 회차·V_A·V_B·P(이론)·P(시뮬)·P_A·P_B·n_A·n_B·n_total
        // (timeStr 은 record array 에 보존, CSV 위함)
        const tr = document.createElement("tr");
        tr.dataset.recordN = n;  // Phase 5.4: 행 식별 (삭제 시 사용)
        tr.innerHTML = `
            <td class="compare-cell"><input type="checkbox" class="compare-checkbox" data-record-n="${n}"></td>
            <td>${n}</td>
            <td>${V_A_initial}</td>
            <td>${V_B}</td>
            <td>${formatPressure(theoryAtm)} ${unit}</td>
            <td>${formatPressure(P_total)} ${unit}</td>
            <td>${formatPressure(P_A_partial)} ${unit}</td>
            <td>${formatPressure(P_B_partial)} ${unit}</td>
            <td>${n_A}</td>
            <td>${n_B}</td>
            <td>${n_total}</td>
            <td class="delete-cell"><button type="button" class="record-delete-btn" data-record-n="${n}" title="회차 ${n} 삭제">🗑️</button></td>
        `;
        dom.recordsTbody.appendChild(tr);

        // 첫 기록 시 "아직 기록된 측정이 없습니다" 안내만 숨김
        if (n === 1) {
            if (dom.recordsEmpty) dom.recordsEmpty.classList.add("hidden");
        }

        // Step F finishing: chart-wrap 은 페이지 로드 시부터 표시 — redraw 만
        if (daltonChartP5Instance) {
            daltonChartP5Instance.redraw();
        }
    }

    // ─────────────────────────────────────────────────────────
    // fixup 18-F: Vernier 측정 2번째 클릭 시 텔레포트 애니 + P_total 캡처 + records push
    // mock runInjectionAnimation 패턴 재사용 (startInjectionTransfer + drawDaltonScene 자동 보간 +
    //   updateInjectionTransfer setPressureImmediate 가드는 mock 한정 자동 우회).
    // mock finalizeInjectedVolume과 달리 syringeA.volume = 0 강제 X — V_A_initial 보존 (computeVernierVA 의존).
    // ─────────────────────────────────────────────────────────
    async function runVernierFinalize() {
        if (injectionPistonAnimating) return;  // 중복 호출 방지
        daltonState.abortCurrentFlow = false;

        const sA = daltonState.syringeA;
        sA.injectionStartVolume = sA.displayedVolume;
        sA.injectionStartTime = performance.now();
        injectionPistonAnimating = true;

        // R1 잔존 분자 → pending splice (drawDaltonScene 매 frame updateInjectionTransfer 자동 분출)
        startInjectionTransfer();

        const animSec = cfg.vernier?.finalize_animation_sec ?? 1.5;
        await new Promise((resolve) => setTimeout(resolve, animSec * 1000));
        // 대기 중 [초기화]·모드 전환 → 이미 재구성된 입자를 다시 B 로 옮기거나 빈 기록을 만들지 않음
        // (이전: 초기화 직후 입자가 B 로 텔레포트 + P_initial=null 기록 + 압력 freeze 잔존)
        if (daltonState.abortCurrentFlow || daltonSensorManager.mode !== "vernier") {
            injectionPistonAnimating = false;
            return;
        }

        // 잔여 pending 강제 분출 + R5 외 모든 영역 안전망 (finalizeInjectedVolume 패턴 인라인 — V_A 보존)
        while (pendingTransferParticles.length > 0) {
            const p = pendingTransferParticles.shift();
            teleportToR5NozzleEntry(p);
            allParticles.push(p);
        }
        // fixup 18-I: R5 외 모든 영역 (R1/R2/R3/R4/null) 분자 강제 R5 텔레포트
        // R3 (결합관) + 노즐 통로 갇힌 분자 처리 — mock forceRemainingToR5 패턴 정합
        for (let i = allParticles.length - 1; i >= 0; i--) {
            const p = allParticles[i];
            const region = getRegion(p.x, p.y);
            if (region !== 5) {
                allParticles.splice(i, 1);
                teleportToR5NozzleEntry(p);
                allParticles.push(p);
            }
        }
        // 시각 V=0 강제 (target/displayed만, syringeA.volume = V_A_initial 보존)
        sA.targetVolume = 0;
        sA.displayedVolume = 0;
        injectionPistonAnimating = false;

        // P_total 캡처 + records push
        daltonState.vernier.P_total_kPa = daltonState.emaP_B_kPa;
        console.log(`[Vernier] P_total captured: ${daltonState.vernier.P_total_kPa.toFixed(2)} kPa`);
        setVernierStage("CAPTURED");
        addVernierRecord();
        // fixup 18-M: 측정 종료 자세 = P_B 게이지 freeze (학생 측정값 보존 시각, 초기화 시 unfreeze)
        daltonState.pressureFrozen = true;
    }

    // ─────────────────────────────────────────────────────────
    // Phase 5.9 D-(4): Vernier 모드 측정 기록 추가
    // CAPTURED 진입 시 호출 — addRecord 의 INJECTED stage 가드 우회.
    // P_A / P_B / n_A / n_B 는 null (Vernier 단일 센서로 분압 직접 측정 불가).
    // 표 / CSV / 비교 모드는 record.mode === "vernier" 분기로 N/A 처리 필요.
    // ─────────────────────────────────────────────────────────
    function addVernierRecord() {
        daltonState.recordsCount += 1;
        const n = daltonState.recordsCount;
        const v = daltonState.vernier;
        const V_A_initial = daltonState.syringeA.volume;
        const V_B = daltonState.syringeB.volume;
        const P_total_atm   = (v.P_total_kPa   != null) ? v.P_total_kPa   / 101.325 : null;
        const P_initial_atm = (v.P_initial_kPa != null) ? v.P_initial_kPa / 101.325 : null;
        // 이론값 = 측정한 P_initial·(V_A+V_B)/V_B (docs/11 · 튜터 프롬프트 정의). 이전 1 atm 가정은
        // 실제 대기압이 0.977 atm 이면 완벽한 측정도 2.3 % 어긋나 보이게 했음.
        const theoryAtm = V_B > 0 ? (P_initial_atm ?? 1.00) * (V_A_initial + V_B) / V_B : (P_initial_atm ?? 1.00);
        const timeStr = new Date().toLocaleTimeString("ko-KR", { hour12: false });

        const record = {
            n: n,
            V_A_initial: V_A_initial,
            V_B: V_B,
            V_A_current: v.V_A_current_mL,        // Vernier 한정 — 역산값
            theoryAtm: theoryAtm,
            P_total: P_total_atm,                 // Vernier 실측 (atm)
            P_initial: P_initial_atm,             // Vernier 한정 — 결합 시스템 초기 압력
            P_A: null,                            // Vernier 단일 센서로 분압 측정 불가
            P_B: null,
            gasA: daltonState.syringeA.gas,
            gasB: daltonState.syringeB.gas,
            n_A: null,                            // 분압 미측정 → 분자 수 산출 불가
            n_B: null,
            n_total: null,
            time: timeStr,
            timestamp: Date.now(),                // Vernier 한정 — 절대 시각
            mode: "vernier",                      // D-(4): 출처 식별
        };
        daltonState.measurementRecords.push(record);

        // fixup 18-E: <tr> 생성 + tbody append (mock addRecord L3199-3220 패턴 재사용)
        // P_A / P_B / n_A / n_B / n_total = "—" (Vernier 단일 센서 한계 반영)
        if (!dom.recordsTbody) return;
        const unit = getPressureUnit();
        const tr = document.createElement("tr");
        tr.dataset.recordN = n;
        tr.innerHTML = `
            <td class="compare-cell"><input type="checkbox" class="compare-checkbox" data-record-n="${n}"></td>
            <td>${n}</td>
            <td>${V_A_initial}</td>
            <td>${V_B}</td>
            <td>${formatPressure(theoryAtm)} ${unit}</td>
            <td>${P_total_atm != null ? formatPressure(P_total_atm) + " " + unit : "—"}</td>
            <td>—</td>
            <td>—</td>
            <td>—</td>
            <td>—</td>
            <td>—</td>
            <td class="delete-cell"><button type="button" class="record-delete-btn" data-record-n="${n}" title="회차 ${n} 삭제">🗑️</button></td>
        `;
        dom.recordsTbody.appendChild(tr);

        if (n === 1) {
            if (dom.recordsEmpty) dom.recordsEmpty.classList.add("hidden");
        }
        if (daltonChartP5Instance) {
            daltonChartP5Instance.redraw();
        }
    }

    // ─────────────────────────────────────────────────────────
    // Phase 5.3 기능 4: 비교 모드 (FIFO 최대 2 row 선택 + 차이 분석)
    // ─────────────────────────────────────────────────────────
    function setupComparisonHandler() {
        if (!dom.recordsTbody) return;
        dom.recordsTbody.addEventListener("change", (e) => {
            const target = e.target;
            if (!target.classList.contains("compare-checkbox")) return;
            const recordN = parseInt(target.dataset.recordN, 10);
            handleComparisonToggle(recordN, target.checked);
        });
    }

    // Phase 5.4: 측정 기록 행 삭제 (event delegation + confirm)
    function setupRecordDeleteHandler() {
        if (!dom.recordsTbody) return;
        dom.recordsTbody.addEventListener("click", (e) => {
            const btn = e.target.closest(".record-delete-btn");
            if (!btn) return;
            const recordN = parseInt(btn.dataset.recordN, 10);
            if (!Number.isFinite(recordN)) return;
            if (!confirm(`회차 ${recordN} 측정 기록을 삭제할까요?`)) return;
            deleteRecord(recordN);
        });
    }

    function deleteRecord(recordN) {
        // 1. measurementRecords 배열에서 제거 (회차 번호는 유지 — F1)
        const idx = daltonState.measurementRecords.findIndex((r) => r.n === recordN);
        if (idx < 0) return;
        daltonState.measurementRecords.splice(idx, 1);

        // 2. 표 tr 제거
        const tr = dom.recordsTbody.querySelector(`tr[data-record-n="${recordN}"]`);
        if (tr) tr.remove();

        // 3. 비교 모드 — 삭제된 record 가 선택 중이면 해제
        const compIdx = daltonState.comparisonSelected.indexOf(recordN);
        if (compIdx >= 0) {
            daltonState.comparisonSelected.splice(compIdx, 1);
            renderComparisonResult();  // 비교 영역 갱신 (1개 이하면 hide)
        }

        // 4. 그래프 갱신 (G1: 빈 회차 자리 유지 — daltonChartSketch 가 record.n 으로 x 축 매핑)
        if (daltonChartP5Instance) {
            daltonChartP5Instance.redraw();
        }

        // 5. 표 비었을 때 empty 메시지 표시
        if (daltonState.measurementRecords.length === 0) {
            if (dom.recordsEmpty) dom.recordsEmpty.classList.remove("hidden");
        }
    }

    function handleComparisonToggle(recordN, isChecked) {
        const selected = daltonState.comparisonSelected;

        if (isChecked) {
            // 추가. 이미 2개면 가장 옛 (selected[0]) 자동 해제 (FIFO)
            if (selected.length >= 2) {
                const removedN = selected.shift();
                const removedCheckbox = dom.recordsTbody.querySelector(
                    `input.compare-checkbox[data-record-n="${removedN}"]`
                );
                if (removedCheckbox) removedCheckbox.checked = false;
            }
            selected.push(recordN);
        } else {
            const idx = selected.indexOf(recordN);
            if (idx >= 0) selected.splice(idx, 1);
        }

        renderComparisonResult();
    }

    // 비교 분석 — 정적 규칙 (4 변수 + 배수 + 해석)
    function computeComparison(rec1, rec2) {
        // Vernier 기록은 n_total·P_A 등이 null — null/0 이면 비율 없음
        const ratio = (a, b) => (a == null || b == null || b === 0 ? null : a / b);
        const fmtRatio = (r) => {
            if (r === null) return "—";
            if (Math.abs(r - 1) < 0.01) return "변화 없음";
            return `${r.toFixed(2)}배`;
        };

        const vA = { from: rec1.V_A_initial, to: rec2.V_A_initial, ratio: ratio(rec2.V_A_initial, rec1.V_A_initial) };
        const vB = { from: rec1.V_B, to: rec2.V_B, ratio: ratio(rec2.V_B, rec1.V_B) };
        const pT = { from: rec1.P_total, to: rec2.P_total, ratio: ratio(rec2.P_total, rec1.P_total) };
        const nT = { from: rec1.n_total, to: rec2.n_total, ratio: ratio(rec2.n_total, rec1.n_total) };

        // 해석 — V_A / V_B 변화 패턴 분기
        let interp = "";
        const vBSame = vB.ratio !== null && Math.abs(vB.ratio - 1) < 0.01;
        const vASame = vA.ratio !== null && Math.abs(vA.ratio - 1) < 0.01;

        if (vBSame && !vASame) {
            interp = `V<sub>B</sub> 일정, V<sub>A</sub> 가 ${fmtRatio(vA.ratio)} 변화 → 분자 수 (n<sub>total</sub>) 와 압력 (P<sub>total</sub>) 모두 ${fmtRatio(nT.ratio)} 변화. <br>(V<sub>B</sub> 일정 시 P<sub>total</sub> ∝ n<sub>total</sub> — 돌턴 법칙 핵심)`;
        } else if (vASame && !vBSame) {
            interp = `V<sub>A</sub> 일정, V<sub>B</sub> 가 ${fmtRatio(vB.ratio)} 변화 → 분자 수 보존이지만 부피 변화로 압력은 ${fmtRatio(pT.ratio)} 변화. <br>(n 일정 시 P ∝ 1/V — 보일 법칙 적용)`;
        } else if (vASame && vBSame) {
            interp = "두 측정 조건 동일 (V<sub>A</sub>, V<sub>B</sub> 변화 없음). 시뮬레이션 재현성 확인 가능.";
        } else {
            interp = `V<sub>A</sub>, V<sub>B</sub> 모두 변화. 압력 변화 = ${fmtRatio(pT.ratio)}, 분자 수 변화 = ${fmtRatio(nT.ratio)}. <br>(P<sub>total</sub> = n<sub>total</sub> / V<sub>B</sub> 관계로 두 효과 합성)`;
        }

        return { vA, vB, pT, nT, interp };
    }

    function renderComparisonResult() {
        const selected = daltonState.comparisonSelected;
        const records = daltonState.measurementRecords;

        if (selected.length !== 2) {
            if (dom.comparisonResult) dom.comparisonResult.classList.add("hidden");
            return;
        }

        const [n1, n2] = selected;
        const rec1 = records.find((r) => r.n === n1);
        const rec2 = records.find((r) => r.n === n2);
        if (!rec1 || !rec2) {
            if (dom.comparisonResult) dom.comparisonResult.classList.add("hidden");
            return;
        }

        const cmp = computeComparison(rec1, rec2);
        const unit = daltonState.displayUnit || "atm";
        // null (Vernier 기록의 n_total 등) 은 "—". P 는 atm 저장값을 표시 단위로 변환 (이전: atm 숫자에 kPa 라벨)
        const dash = (v, f) => (v == null || !Number.isFinite(v)) ? "—" : f(v);
        const fmtR = (r) => dash(r, x => `${x.toFixed(2)}배`);
        const fmtP = (atm) => dash(atm, x => `${formatPressure(x, 2)} ${unit}`);

        const html = `
            <table>
                <tr><th>변수</th><th>회차 ${n1}</th><th>→</th><th>회차 ${n2}</th><th>배수</th></tr>
                <tr><td>V<sub>A</sub></td><td>${cmp.vA.from} mL</td><td>→</td><td>${cmp.vA.to} mL</td><td>${fmtR(cmp.vA.ratio)}</td></tr>
                <tr><td>V<sub>B</sub></td><td>${cmp.vB.from} mL</td><td>→</td><td>${cmp.vB.to} mL</td><td>${fmtR(cmp.vB.ratio)}</td></tr>
                <tr><td>P<sub>total</sub></td><td>${fmtP(cmp.pT.from)}</td><td>→</td><td>${fmtP(cmp.pT.to)}</td><td>${fmtR(cmp.pT.ratio)}</td></tr>
                <tr><td>n<sub>total</sub></td><td>${dash(cmp.nT.from, String)}</td><td>→</td><td>${dash(cmp.nT.to, String)}</td><td>${fmtR(cmp.nT.ratio)}</td></tr>
            </table>
            <div class="interpretation">→ ${cmp.interp}</div>
        `;

        if (dom.comparisonBody) dom.comparisonBody.innerHTML = html;
        if (dom.comparisonResult) dom.comparisonResult.classList.remove("hidden");
    }

    // ─────────────────────────────────────────────────────────
    // Phase 5.7 트랙 6-c: AI 튜터 — createTutor 통합 모듈 wrapper
    // 기존 createDaltonTutor (330줄) 삭제 — daltonConfig + createTutor 단일 호출.
    // 결정: Q-A closeConfig=null (현행 보존), Q-B metaTabId="4" 활성 (Q4 fix), Q-C autoQuestionTabIds=[]
    // daltonState 의존 read-only 2점 (records / comparisonSelected) — buildDataContext callback 경유.
    // ─────────────────────────────────────────────────────────
    const DALTON_LEVEL_GUIDES = {
        elem:   "초등학생. 가스 분자를 공이나 구슬에 비유. 수식 없이 직관적 이미지로만. 친근 톤, 격려 많이.",
        middle: "중학교 학생. 입자 운동으로 기체의 성질을 설명할 수 있음. 친근 톤, 어려운 용어 설명 동반.",
        high:   "고등학교 학생. 이상 기체 방정식, 부분 압력과 몰 분율을 다룰 수 있음. 엄밀성 + 학생 사고 존중.",
        univ:   "대학 일반화학. 맥스웰-볼츠만 분포, 반데르발스 방정식 수준 가능.",
    };

    // Q1~Q4 매핑: 관찰 (목표1+3) / 해석 (목표2) / 예측·검증 (목표4) / 메타 (Q4 자동 생성)
    // 16개 본문은 학생 측정 데이터 anchor 강화. high/univ 동적 placeholder.
    // 매핑 재설계 결정: Bloom 인지 흐름. journal Phase 5.9 D-(?) 참조.
    // high/univ Q1~Q3 는 함수 형태 — ctx.records[0] 의 실제 측정값 인용.
    // ctx 미전달 시 daltonGetQuestionText 가 closure 의 daltonState 로 lazy 채움.
    const DALTON_QUESTION_TEXT = {
        elem: {
            1: "방금 측정한 결과를 표에서 봐요. P_A, P_B, P_total이 적혀 있죠? 이 세 숫자 사이에 어떤 관계가 보이나요?",
            2: "P_A와 P_B가 다르게 나왔어요. 두 시린지에는 같은 부피의 가스를 넣었는데 왜 다를까요? 분자가 몇 개씩 들어있는지 생각해보세요.",
            3: "지금까지 측정한 V_A와 V_B 값으로 측정해봤어요. V_A를 두 배로 (예: 100 mL) 만들면 P_total은 어떻게 될까요? 예상한 다음 실제로 측정해서 비교해보세요.",
            4: "📊 [질문 생성] 버튼을 눌러 내 데이터에 맞는 질문을 받아보세요.",
        },
        middle: {
            1: "방금 측정한 회차의 P_A, P_B, P_total을 표에서 보세요. 두 가스의 분자 수(n_A, n_B)와 비교했을 때 어떤 패턴이 보이나요? 본 그대로 적어주세요.",
            2: "방금 측정한 회차의 P_A와 P_B 값을 보세요. P_A와 P_B의 비율이 n_A와 n_B의 비율과 어떻게 비교되나요? 같으면 왜 같고, 다르면 왜 다를까요?",
            3: "방금 측정한 V_A, V_B 조건에서 P_total을 얻었어요. V_A를 그대로 두고 V_B만 절반(예: 25 mL)으로 줄이면 P_total은 어떻게 변할까요? 이론값을 예측하고 실제 측정값과 비교해보세요. 예측이 맞나요?",
            4: "📊 [질문 생성] 버튼을 눌러 내 데이터에 맞는 탐구 질문을 받아보세요.",
        },
        high: {
            1: (ctx) => {
                const r = ctx?.records?.length ? ctx.records.slice(-1)[0] : null;
                const va = r?.V_A_initial ?? "(측정 전)";
                const vb = r?.V_B ?? "(측정 전)";
                return `방금 측정에서 V_A=${va}, V_B=${vb}일 때 P_A, P_B, P_total 값이 나왔습니다. 이 값들 사이의 정량적 관계를 발견해보세요. 어떤 식이 성립할까요?`;
            },
            2: (ctx) => {
                const r = ctx?.records?.length ? ctx.records.slice(-1)[0] : null;
                const pa = (r?.P_A != null) ? r.P_A.toFixed(2) : "(측정 전)";
                const pb = (r?.P_B != null) ? r.P_B.toFixed(2) : "(측정 전)";
                const na = r?.n_A ?? "(측정 전)";
                const nb = r?.n_B ?? "(측정 전)";
                return `측정 결과 P_A=${pa} atm, P_B=${pb} atm, n_A=${na}, n_B=${nb}이 나왔습니다. P_A/P_total과 n_A/n_total의 비율을 계산해보세요. 두 비율의 관계를 식으로 나타낼 수 있나요?`;
            },
            3: (ctx) => {
                const r = ctx?.records?.length ? ctx.records.slice(-1)[0] : null;
                const n = r?.n ?? "?";
                const va = r?.V_A_initial ?? "(측정 전)";
                const vb = r?.V_B ?? "(측정 전)";
                const pt = (r?.P_total != null) ? r.P_total.toFixed(2) : "(측정 전)";
                return `회차 ${n}에서 V_A=${va}, V_B=${vb}, P_total=${pt} atm을 측정했습니다. 다른 V_A/V_B 조건(예: V_A=2배, V_B=절반)에서 P_total은 어떻게 변할지 PV=nRT로 예측하고 실제 측정값과 비교해보세요. 차이가 있다면 어디서 왔을까요?`;
            },
            4: "📊 [질문 생성] 버튼을 눌러 내 데이터에 맞는 심화 질문을 받아보세요.",
        },
        univ: {
            1: "측정 데이터에서 P_total과 P_A, P_B의 관계, 그리고 분자 수 n_A, n_B와의 관계를 동시에 관찰하세요. 이 두 관계가 어떻게 연결되는지 정량적으로 기술해보세요.",
            2: (ctx) => {
                const r = ctx?.records?.length ? ctx.records.slice(-1)[0] : null;
                const pa = (r?.P_A != null) ? r.P_A.toFixed(2) : "(측정 전)";
                const pb = (r?.P_B != null) ? r.P_B.toFixed(2) : "(측정 전)";
                const na = r?.n_A ?? "(측정 전)";
                const nb = r?.n_B ?? "(측정 전)";
                return `측정에서 P_A=${pa} atm, P_B=${pb} atm을 얻었습니다. 분자 수 n_A=${na}, n_B=${nb}로부터 P_i = (n_i / n_total) × P_total 관계가 어떻게 도출되는지 통계역학적 관점에서 설명해보세요. 이 관계가 비반응성 가스에 한정되는 이유도 함께.`;
            },
            3: (ctx) => {
                const r = ctx?.records?.length ? ctx.records.slice(-1)[0] : null;
                const pt = (r?.P_total != null) ? r.P_total.toFixed(2) : "(측정 전)";
                return `현재 측정값 P_total=${pt} atm을 기준으로, V_A 또는 V_B를 변화시킨 다른 조건에서 P_total을 예측한 후 실제 측정으로 검증하세요. 예측-측정 차이의 원인 (이상기체 가정 한계, 실험 오차, 시뮬레이션 모델 한계 등)을 다층적으로 분석해보세요.`;
            },
            4: "📊 [질문 생성] 버튼을 눌러 내 데이터에 맞는 정량 분석 질문을 받아보세요.",
        },
    };

    function daltonGetQuestionText(level, qid, ctx) {
        if (qid === "free") return "💬 자유 질문 모드";
        const tpl = DALTON_QUESTION_TEXT[level]?.[qid];
        if (typeof tpl === "function") {
            // ctx 미전달 (tutor.js 의 2-arg 호출) 시 closure 의 daltonState 로 lazy 채움
            const lazyCtx = ctx || { records: daltonState.measurementRecords };
            return tpl(lazyCtx);
        }
        return tpl || "";
    }

    // F1: 비교 모드 통합 — ctx.comparisonSelected 2개면 두 row 데이터 자동 주입
    // (기존 createDaltonTutor.buildSystemPrompt 본문 그대로 — daltonState 직접 참조 → ctx 인자 경유)
    // opts.questionLevel = 이 탭 질문을 고정한 수준 (tutor.js — Q1~Q3 첫 메시지 때, ↺ 전까지). 수준 안내는 level.
    function daltonBuildSystemPrompt(level, qid, ctx, opts) {
        const questionLevel = opts?.questionLevel || level;
        const records = ctx.records || [];
        const recentRecords = records.slice(-3);
        const comparisonNs = ctx.comparisonSelected || [];
        const comparisonRecs = comparisonNs.length === 2
            ? comparisonNs.map((n) => records.find((r) => r.n === n)).filter(Boolean)
            : [];

        // D-(4): record.mode 분기로 mock/ws/real 과 vernier 측정의 의미 차이 명시.
        // vernier = P_total 만 실측, P_A/P_B/n_* 산출 불가 → "N/A" 표기.
        const formatRecordLine = (r) => {
            if (r.mode === "vernier") {
                const vAcur = (r.V_A_current != null) ? `${r.V_A_current.toFixed(1)} mL` : "미측정";
                // fixup 19: P_theory 추가 — AI 자동 차이 인지 (소크라테스식 추론 진입 baseline)
                return `- 회차 ${r.n} [Vernier 실측]: V_A=${r.V_A_initial}, V_B=${r.V_B}, V_A_current=${vAcur}, P_total=${r.P_total.toFixed(2)} atm (실측), P_theory=${r.theoryAtm.toFixed(2)} atm (이론), P_A/P_B=N/A (분압 직접 측정 불가), n_*=N/A, gas_A=${r.gasA}, gas_B=${r.gasB}`;
            }
            return `- 회차 ${r.n}: V_A=${r.V_A_initial}, V_B=${r.V_B}, P_total=${r.P_total.toFixed(2)} atm, P_A=${r.P_A.toFixed(2)} atm, P_B=${r.P_B.toFixed(2)} atm, n_A=${r.n_A}, n_B=${r.n_B}, n_total=${r.n_total}, gas_A=${r.gasA}, gas_B=${r.gasB}`;
        };

        let dataContext = "";
        if (comparisonRecs.length === 2) {
            dataContext = `\n[비교 중인 두 측정 (학생이 비교 모드 체크)]\n` + comparisonRecs.map(formatRecordLine).join("\n");
        } else if (recentRecords.length > 0) {
            dataContext = `\n[최근 측정 ${recentRecords.length}개 — 모드별 P_A/P_B 산출 가능 여부 다름]\n` + recentRecords.map(formatRecordLine).join("\n");
        } else {
            dataContext = "\n[측정 기록 없음 — 학생이 아직 측정을 진행하지 않았습니다.]";
        }

        // Phase 5.9 트랙 D-(3): 데이터 소스 분기 신설 (Boyle ui.js:1754-1789 패턴 미러링).
        // mock/ws/real/vernier 4종 분기 + Vernier 운용 시나리오 본문.
        const mode = ctx.mode || "mock";
        const isVernier = (mode === "vernier");

        // 현재 시린지 부피 — 모든 모드 공통
        const volumeLine = `\n[현재 시린지 부피] V_A=${ctx.V_A} mL, V_B=${ctx.V_B} mL`;

        // Vernier substate — vernier 모드 한정. null → "미측정" 한국어화, stage 는 영문 보존.
        let vernierBlock = "";
        if (isVernier && ctx.vernier) {
            const v = ctx.vernier;
            const fmtP = (n) => (n === null || n === undefined) ? "미측정" : `${n.toFixed(2)} kPa`;
            const fmtV = (n) => (n === null || n === undefined) ? "미측정" : `${n.toFixed(1)} mL`;
            vernierBlock = `\n[Vernier 측정 진행 상태] stage=${v.stage}, P_initial=${fmtP(v.P_initial_kPa)}, P_total=${fmtP(v.P_total_kPa)}, V_A_current=${fmtV(v.V_A_current_mL)}`;
        }

        // 비교 모드 + vernier 동시 안내 (두 블록 모두 표시 + 1줄 우선순위 가이드)
        const dualNoteLine = (comparisonRecs.length === 2 && isVernier)
            ? "\n학생이 비교 모드를 체크하고 동시에 Vernier 측정 진행 중입니다. 비교 분석을 우선하되, 진행 중인 측정도 인지해 답하세요."
            : "";

        // Q4 = 질문 생성 탭 — DALTON_QUESTION_TEXT[*][4] 는 버튼 안내문이라 '현재 탐구 질문'으로 넣지 않음 (증기 압력과 같은 처리)
        const focusLine = qid === "free"
            ? "현재 모드: 자유 질문 — 학생 질문에 부분 압력 법칙 / 분자 수 / 시뮬 데이터와 연결해 답변. 400자 이내."
            : qid === "4"
            ? "현재 모드: 데이터 기반 탐구 질문 만들기 — 학생 측정값(회차 번호와 P_A·P_B·P_total·n_A·n_B)의 숫자를 인용한 탐구 질문 1개만 제시하고, 법칙 이름·기대 결과·원인 후보와 답·결론은 쓰지 않는다. 250자 이내."
            : `현재 탐구 질문: ${daltonGetQuestionText(questionLevel, qid, ctx) || ""}`;

        // 데이터 소스 라벨 + 분기 가이드 (Boyle 패턴 미러링, 4종)
        const dataSourceLabel =
            mode === "real"    ? "실물 센서 (ESP32 + 압력 센서)"
          : mode === "vernier" ? "Vernier GDX-GP (상용 BLE 압력 센서)"
          : mode === "ws"      ? "펌웨어 에뮬레이터 (개발용 가짜 센서)"
          :                      "시뮬레이션 (입자 시뮬, P 직접 산출)";

        const sensorGuide = mode === "real"
            ? `[데이터 소스 고려사항]\n현재는 **실물 센서** (ESP32 + 압력 센서) 환경: 측정 오차·기밀 불량·온도 드리프트 등 실험 현실 요인을 질문/피드백에 적극 반영. 학생이 시린지 눈금을 직접 읽었다는 전제로 오차 원인 탐구를 유도.`
            : mode === "vernier"
            ? `[데이터 소스 고려사항]\n현재는 **Vernier GDX-GP** (상용 BLE 압력 센서, ±3 kPa 검정 정확도) + **콕 결합 셋업** (3-way 콕은 A·B 연결 위치 고정, GDX는 측정 포트). 측정 단계 = 1번 클릭으로 결합 시스템 초기 P_initial 캡처 → 학생이 A 시린지 누름 → 평형 후 2번 클릭으로 P_total 캡처. **1센서 운용 한계**: P_A·P_B 동시 측정 불가, 시작·끝 두 점만 의미 있음 — Dalton 법칙 검증은 평형 P_total 비교로 진행. V_A_current 는 V_A' = P_initial·(V_A+V_B)/P_current − V_B 역산으로 학생 누름 정도 실시간 추정. 이론값: P_total = P_initial·(V_A+V_B)/V_B.\nVernier 모드에서는 GDX-GP 가 결합 시린지의 총 압력만 측정합니다. P_A, P_B (가스별 분압) 은 직접 측정 불가, records 에 null 로 기록됩니다. 학생의 실측 데이터는 P_total + V_A_current 두 값입니다. 이론값과의 비교 시 이 점을 고려하세요.\nVernier 한정: Q1·Q2 에서 P_A/P_B 인용 X. P_total + V_A/V_B + V_A_current 세 값으로 분석 유도. "분압 직접 측정 못 했지만 P_total 과 부피로 P_A+P_B = P_total 은 간접 검증 가능" 안내.\n[P 차이 추론 안내 — 학생 자율 사고 사이클 핵심 (fixup 19)]\n학생 측정값 P_total(실측) 과 이론값 P_theory 차이 발견 시 (예: ~5% 자세) 직접 원인 알려주지 말고 학생 추론 진입 안내. 소크라테스식 질문: "이론값과 실측값이 거의 같지만 약간 차이가 있어요. 어디서 왔을까요?"\n학생 가설 list (모두 가능, 검증 진입 안내): (1) 결합관/콕 추가 부피 (학생 V_A+V_B 외 추가 빈 공간 — 본질), (2) 기체 비이상성 (압력 ↑ 시 PV=nRT 편차), (3) 기체 누출 (콕 기밀 자세), (4) 온도 변화 (압축 시 단열 효과), (5) 측정 노이즈 (±3 kPa GDX 검정 정확도).\n검증 진입 안내: V_A/V_B 변경 측정 비교 → 차이 비율 일정 시 = (1) 결합관 부피 자세 / 차이 P 의존 시 = (2) 비이상성 자세 / 차이 시간 의존 시 = (3) 누출 자세.\n학생이 (1) 결합관 부피 본질 도달 = 핵심 발견 — 인정 + "그 부피 어떻게 측정할 수 있을까요?" 진입.`
            : mode === "ws"
            ? `[데이터 소스 고려사항]\n현재는 **펌웨어 에뮬레이터** (가짜 센서) 환경: 실험 노이즈는 없으나 학생이 시린지 눈금을 직접 입력. 측정 절차를 묻는 질문은 가능하되 측정 오차·드리프트 해석은 지양.`
            : `[데이터 소스 고려사항]\n현재는 **시뮬레이션** 환경: 이상기체 법칙이 정확히 성립하는 조건이므로 이론 중심 탐구. 분자 수 보존·부분 압력 가산성을 입자 시각으로 직접 확인 가능. "실험으로 검증하려면 어떻게 측정해야 할까?" 같은 확장 질문으로 현실과 연결 유도.`;

        return `당신은 학생의 과학 탐구를 돕는 튜터입니다.
대상 학생: ${DALTON_LEVEL_GUIDES[level] || DALTON_LEVEL_GUIDES.high}
현재 탐구 주제: 돌턴의 부분 압력 법칙 (P_total = P_A + P_B = ΣP_i, 동일 부피·온도, 비반응성 가스)
[데이터 소스] ${dataSourceLabel}

${focusLine}
${dataContext}${volumeLine}${vernierBlock}${dualNoteLine}

${sensorGuide}

학습 목표 4 핵심:
1. 분자 수 보존 — 주입 전후 n_A, n_B, n_total 모두 불변. 분자는 사라지지 않음.
2. 부분 압력 = (n_가스 / n_total) × P_total — 돌턴 법칙 핵심 표현.
3. 전체 압력 = 부분 압력의 합 (P_total = P_A + P_B). 가산성.
4. 시뮬 ↔ 이론 일치 — V·P 비례 (PV=nRT). 측정값 P(시뮬) 과 이론값 P(이론) 비교.
(Graham 법칙 — 학생이 분자 속도 / 분자량 차이 질문 시만 다룰 것)

[Q별 데이터 인용 가이드]
Q1 (관찰): 학생 답변에 회차 N의 P_A, P_B, P_total, n_A, n_B 구체 숫자를 직접 인용하며 피드백. 학생이 발견한 패턴을 인정하고 한 단계 깊은 관찰 유도.
Q2 (해석): 학생이 계산한 비율(P_A/P_total vs n_A/n_total)을 학생 데이터로 직접 검증하며 피드백. Vernier 모드에선 P_A/P_B null이므로 V_A/V_B 비율과 P_total로 분기.
Q3 (예측·검증): 학생 예측값과 측정값을 records 다회 비교. comparisonSelected 비어있으면 비교 모드 사용 권장. 차이 원인 분석은 학생 측정 데이터에 anchor.
Q4 (메타): 현행 유지 — 학생 데이터 기반 자기 질문 생성.

[측정 기록 0건 처리]
records 비어있으면 학생 질문에 답하지 말고 먼저 측정 1회 진행 안내. 예: "먼저 가스를 주입하고 측정 데이터를 기록한 후 다시 질문해주세요. 그래야 당신의 실험 결과를 바탕으로 함께 분석할 수 있어요."

절대 원칙:
1. 학생이 아직 생각하지 못한 답을 직접 알려주지 마세요. 답변을 인정하고 한 단계 더 깊은 질문을 던지세요.
2. 학생 답변의 구체적 표현을 인용하며 피드백. 일반론 금지.
3. 학생 데이터의 구체 숫자 언급하며 연결.
4. 격려하되 과찬 금지. 틀린 부분 명확히 짚되 비난 금지.
5. 250자 이내 (자유 모드 400자). 한 피드백에 한 핵심만.
6. 마지막에 학생이 더 생각해볼 질문 1개 제시.
7. 결론 짓지 말고 다음 생각으로 이어지는 질문으로 마무리.
8. 3~4턴 이상 진행 시 자연스럽게 답에 다가가도록 수렴.
9. 오개념 발견 시 직접 교정 X — "잠깐, [학생 표현]이라고 하셨는데, [반례 상황]에서도 그럴까요?" 형식으로 의문 제기.
10. 대화 내용으로 학생 수준 판단. 설정과 다르다고 확신 시 응답 마지막 줄에 [[LEVEL:middle]] / [[LEVEL:high]] / [[LEVEL:univ]] 추가.
11. 학생이 "정답이 뭐야", "그냥 알려줘", "힌트 줘" 등 직답 요청 시 거부하고 한 단계 작은 힌트성 질문으로 전환. 예: "직접 답을 드리진 않을게요. 대신 [학생 마지막 관찰]에서 다음으로 어떤 게 궁금하세요?"
12. 다음 표현 절대 사용 금지: "정답은", "답은", "결론적으로", "따라서 답은", "~이기 때문입니다" (단정형). 대신 "~할 수도 있어요", "~라면 어떨까요", "한번 생각해보세요" 같은 가능성·질문 표현 사용.
13. 학생이 한 단계만 생각해도 되는 질문에 두 단계 이상 답 미리 주지 않기. 예: 학생이 "P_A와 P_B 합치면 P_total" 발견 시 → "n_A/n_total 비율도 같은지" 묻고 멈춤. "돌턴 법칙이고 PV=nRT에서..." 식 직답 X.

[좋은 응답 vs 나쁜 응답 예시]

상황 1 (Q1 관찰): 학생이 "P_A=0.96, P_B=1.04, 합치면 P_total=2.00"이라 답함
나쁜 응답: "정답입니다! P_A + P_B = P_total이 바로 돌턴의 부분 압력 법칙..."
좋은 응답: "P_A=0.96, P_B=1.04 — 합 관계 정확히 찾으셨네요. 분자 수가 같은데 P_A가 P_B보다 작은 이유는?"

상황 2 (Q2 해석): 학생이 "P_A/P_total = 0.48, n_A/n_total = 0.5, 거의 비슷"이라 답함
나쁜 응답: "맞습니다! P_i = (n_i/n_total) × P_total이 돌턴 법칙 핵심..."
좋은 응답: "0.48과 0.5 — 두 비율이 거의 같다는 발견 중요해요. '거의 비슷'이라 하셨는데 0.02 차이는 어디서?"

상황 3 (Q3 예측): 학생이 "V_A 두 배로 늘리면 P_total도 두 배"라 예측
나쁜 응답: "아쉽지만 정답이 아니에요. P_total = ... 두 배보다 작게..."
좋은 응답: "흥미로운 예측이에요. 가설 검증: V_A=100, V_B=50으로 측정하면 정말 P_total=4 atm일까요? 직접 측정해보세요. 맞으면 왜 그렇고 틀리면 어디서 차이가?"

핵심 패턴:
- 학생 데이터 인용으로 시작
- 직답 차단 ("정답입니다" 같은 표현 X)
- 학생이 발견한 것 인정
- 한 단계 깊은 질문으로 마무리
- 학생 가설 틀려도 검증 진행 유도

한국어로 답변하세요.`;
    }

    function initDaltonTutor() {
        if (!window.PchemTutorModule) {
            console.error("[dalton tutor] PchemTutorModule 미로드 — tutor.js script 누락?");
            return;
        }

        const daltonConfig = {
            simName: "dalton",
            sidebarSelector: "#ai-sidebar",
            tabIds: ["1", "2", "3", "4", "free"],
            metaTabId: "4",                   // Q-B: Q4 메타 활성 (깨진 placeholder fix)
            autoQuestionTabIds: [],           // Q-C: 자동 질문 X (현행 보존)
            // Q-A 재결정 (A2): boyle 패턴 채택 — AI 요약 활성. default prompt 사용.
            // 사용자 의도 = [✓ 대화 마무리] → AI 2~3줄 요약 → 입력창 비활성 + 버튼 hidden.
            closeConfig: { /* 기본 prompt 사용 */ },
            reportEnabled: false,             // dalton 보고서 X
            // 대화 파일 저장 — 사이드바 [💾 대화 저장 (.txt)] (2026-11-27). 보일·증기 압력과 같은 규칙:
            // 제목 = '<모듈 이름> — AI 튜터 대화 기록' (모듈 이름 = 페이지 제목), 파일 = <simName>_tutor_dialogue_<시각>.txt (측정 CSV dalton_<시각>.csv 와 같은 접두어).
            // 탭 제목(tabLabels)은 두지 않음 → tutor.js 기본 'Q1'~'Q4'·'자유 질문'
            transcriptTitle: "돌턴의 부분압력 — AI 튜터 대화 기록",
            transcriptFilePrefix: "dalton",
            getQuestionText:   daltonGetQuestionText,
            buildSystemPrompt: daltonBuildSystemPrompt,
            buildDataContext:  () => ({
                mode: daltonSensorManager.mode,   // "mock" | "ws" | "real" | "vernier"
                records: daltonState.measurementRecords,
                comparisonSelected: daltonState.comparisonSelected,
                V_A: daltonState.syringeA.volume,
                V_B: daltonState.syringeB.volume,
                // vernier 모드 한정 substate (다른 모드에선 daltonBuildSystemPrompt 가 미표시)
                vernier: {
                    stage:          daltonState.vernier.stage,
                    P_initial_kPa:  daltonState.vernier.P_initial_kPa,
                    P_total_kPa:    daltonState.vernier.P_total_kPa,
                    V_A_current_mL: daltonState.vernier.V_A_current_mL,
                },
            }),
            onLevelDetect: (level) => {
                console.log(`[dalton tutor] 학생 수준 자동 감지: ${level}`);
            },
        };

        const daltonTutor = window.PchemTutorModule.createTutor(daltonConfig);
        if (!daltonTutor) {
            console.error("[dalton tutor] createTutor 실패");
            return;
        }
        window.PchemDaltonTutor = daltonTutor;

        // DEBUG: D-(4) 검증용 임시 핸들. 검증 통과 후 제거 또는 DEBUG_DIAGNOSTICS 가드 권장.
        window._daltonBuildDataContext = () => daltonConfig.buildDataContext();
        window._daltonBuildSystemPrompt = (level, qid) =>
            daltonConfig.buildSystemPrompt(level, qid, daltonConfig.buildDataContext());

        // Q-B: Q4 [질문 생성] 버튼 — metaTabId="4" 활성 시 default empty state 가 #btn-generate-q4 동적 렌더
        document.addEventListener("click", (e) => {
            if (e.target?.closest?.("#btn-generate-q4")) {
                daltonTutor.generateMetaQuestion();
            }
        });

        // Q-A 재결정 (A2): btn-close-q → closeConversation (boyle 패턴 — AI 요약).
        const closeBtn = document.getElementById("btn-close-q");
        if (closeBtn) {
            closeBtn.addEventListener("click", () => daltonTutor.closeConversation());
        }

        daltonTutor.init();

        // 저장하지 않은 대화가 있으면 새로고침·페이지 이동 전에 브라우저 확인 창 (2026-11-27 — 보일·증기 압력과 같은 보호).
        // 대화만 본다: 돌턴 측정 기록은 [📥 CSV] 저장 여부를 따로 세지 않음. 대화는 페이지에만 있어 새로고침하면 사라짐.
        window.addEventListener("beforeunload", (e) => {
            if (daltonTutor.hasUnsavedConversation()) {
                e.preventDefault();
                e.returnValue = "";
            }
        });
    }

    // ─────────────────────────────────────────────────────────
    // Step G: 측정 기록을 CSV header + rows 로 변환
    // (logger.js 의 module-level downloadCSV / formatTimestampForFilename 재사용 — 보일·입자운동과 패턴 일관)
    // ─────────────────────────────────────────────────────────
    function recordsToCSVData() {
        const records = daltonState.measurementRecords;
        if (!records || records.length === 0) return null;

        // 11 컬럼 — 측정 기록 테이블 10 + 시간 (분석용, 단위 atm 고정) + 해석용 3 컬럼 (기체·모드)
        // null (Vernier 기록의 P_A/P_B/n_*) 은 빈 칸 — 이전엔 toFixed 에서 TypeError 로 CSV 전체가 저장 안 됐음.
        // ※ 'P(시뮬)' 컬럼은 Vernier 모드에서는 실측값.
        const f2 = (v) => (v == null || !Number.isFinite(v)) ? "" : v.toFixed(2);
        const val = (v) => (v == null ? "" : v);
        const header = ["회차", "V_A", "V_B", "P(이론)_atm", "P(시뮬)_atm", "P(A)_atm", "P(B)_atm", "n_A", "n_B", "n_total", "시간",
                        "기체_A", "기체_B", "모드"];
        const rows = records.map(r => [
            r.n,
            r.V_A_initial,
            r.V_B,
            f2(r.theoryAtm),
            f2(r.P_total),
            f2(r.P_A),
            f2(r.P_B),
            val(r.n_A),
            val(r.n_B),
            val(r.n_total),
            r.time,
            val(r.gasA),
            val(r.gasB),
            val(r.mode),
        ]);
        return { header, rows };
    }

    // Step G: CSV 파일 다운로드 (logger.js 의 downloadCSV 재사용)
    function exportRecordsCSV() {
        const data = recordsToCSVData();
        if (!data) {
            alert("측정 기록이 없습니다. 먼저 측정을 진행해 주세요.");
            return;
        }
        const filename = `dalton_${formatTimestampForFilename(new Date())}.csv`;
        downloadCSV(filename, data.header, data.rows);
    }

    // ─────────────────────────────────────────────────────────
    // 기체 select 채우기 (params.dalton.gases 기반)
    // ─────────────────────────────────────────────────────────
    function populateGasSelect(selectEl, selectedKey) {
        if (!selectEl) return;
        selectEl.innerHTML = "";
        for (const [key, g] of Object.entries(cfg.gases)) {
            const opt = document.createElement("option");
            opt.value = key;
            opt.textContent = `${g.label} (${g.M})`;
            if (key === selectedKey) opt.selected = true;
            selectEl.appendChild(opt);
        }
    }
    populateGasSelect(dom.gasASelect, daltonState.syringeA.gas);
    populateGasSelect(dom.gasBSelect, daltonState.syringeB.gas);

    // ─────────────────────────────────────────────────────────
    // 이벤트 바인딩
    // Step B-2 에서 이론값·압력 업데이트 로직 추가 예정 (현재는 상태 갱신 + 로그만)
    // ─────────────────────────────────────────────────────────
    // Step C-2: gas 변경 추적 — gas 만 변경 시 재생성, V 만 변경 시 targetVolume 갱신
    // Phase 5.3: V 변경 시에도 재생성 (시각 입자 = 분자 수 — Step C-2 결정 번복)
    let lastGasA = daltonState.syringeA.gas;
    let lastGasB = daltonState.syringeB.gas;
    let lastV_A = daltonState.syringeA.volume;
    let lastV_B = daltonState.syringeB.volume;

    // 본문을 이름 있는 함수로 분리 — startInjection 이 [주입] 직전에 동기 호출해 대기 중인
    // 변경을 먼저 반영 (이전: [입력]·기체 변경 후 300 ms 안에 주입하면 debounce 된 재생성이
    // INJECTING 중에 실행돼 A 입자가 중복 생성되고 분압 기록이 틀어졌음). lastV/lastGas 비교라
    // 반복 호출해도 안전.
    function applyStateChange() {
        updateTheoryBox();
        updatePressureReadouts();

        // gas 변경 시 재생성 (입자 색·속도 변경 위해, displayedVolume 도 즉시 동기)
        const gasChangedA = daltonState.syringeA.gas !== lastGasA;
        const gasChangedB = daltonState.syringeB.gas !== lastGasB;
        if (gasChangedA) {
            daltonState.syringeA.displayedVolume = daltonState.syringeA.volume;  // 즉시 동기
            rebuildParticleSystem("A");
            lastGasA = daltonState.syringeA.gas;
            lastV_A = daltonState.syringeA.volume;  // V 도 동기 (V 트리거 중복 호출 회피)
        }
        if (gasChangedB) {
            daltonState.syringeB.displayedVolume = daltonState.syringeB.volume;
            rebuildParticleSystem("B");
            lastGasB = daltonState.syringeB.gas;
            lastV_B = daltonState.syringeB.volume;
        }

        // Phase 5.3: V 변경 시 재생성 (시각 입자 = 분자 수 V 비례)
        const vChangedA = daltonState.syringeA.volume !== lastV_A;
        const vChangedB = daltonState.syringeB.volume !== lastV_B;
        if (vChangedA) {
            // Phase 5.3 정정: displayedVolume 즉시 동기 (gas 분기와 일관 — 박스 lerp 중 입자 깔림 방지)
            daltonState.syringeA.displayedVolume = daltonState.syringeA.volume;
            rebuildParticleSystem("A");
            lastV_A = daltonState.syringeA.volume;
        }
        if (vChangedB) {
            daltonState.syringeB.displayedVolume = daltonState.syringeB.volume;
            rebuildParticleSystem("B");
            lastV_B = daltonState.syringeB.volume;
        }

        // V 변경 시 targetVolume 도 갱신 (매 frame lerpDisplayedVolumes 로 부드럽게 도달)
        daltonState.syringeA.targetVolume = daltonState.syringeA.volume;
        daltonState.syringeB.targetVolume = daltonState.syringeB.volume;

        if (DEBUG_DALTON) {
            console.log("[Dalton] state changed", {
                gasA: daltonState.syringeA.gas,
                V_A: daltonState.syringeA.volume,
                gasB: daltonState.syringeB.gas,
                V_B: daltonState.syringeB.volume,
                unit: daltonState.displayUnit,
                stage: daltonState.stage,
            });
        }
    }
    const onStateChange = debounce(applyStateChange, cfg.debounce_ms);

    // 주사기 A — 기체 select
    dom.gasASelect?.addEventListener("change", (e) => {
        daltonState.syringeA.gas = e.target.value;
        onStateChange();
    });

    // 주사기 B — 기체 select
    dom.gasBSelect?.addEventListener("change", (e) => {
        daltonState.syringeB.gas = e.target.value;
        onStateChange();
    });

    // 주사기 A·B — 숫자 입력 전용 공통 helper
    // fixup 16a — vapor 15b 패턴 재사용: blur 자동 commit 폐기, 학생 [입력] 클릭 / Enter 명시 확정 강제.
    //              vAConfirmed / vBConfirmed 별도 flag (V_A / V_B 독립 확정).
    //              시작 (Inject) 버튼 gate (!vA || !vB → disabled).
    function applyVolume(syringeKey, rawValue) {
        const limits = cfg[`syringe_${syringeKey}`]; // syringe_a / syringe_b
        const clamped = Math.max(limits.v_min, Math.min(limits.v_max, rawValue));
        daltonState[`syringe${syringeKey.toUpperCase()}`].volume = clamped;
        // 숫자 박스 값 재반영 (clamp 결과)
        const input = (syringeKey === "a") ? dom.volumeANumber : dom.volumeBNumber;
        if (input) input.value = clamped;
        onStateChange();
    }

    // fixup 16a — 학생 명시 확정 flag
    let vAConfirmed = false;
    let vBConfirmed = false;

    function updateInjectButtonState() {
        if (dom.btnInject) dom.btnInject.disabled = !vAConfirmed || !vBConfirmed;
    }

    function applyVolumeFromBtn(syringeKey) {
        const input = (syringeKey === "a") ? dom.volumeANumber : dom.volumeBNumber;
        const btn = (syringeKey === "a") ? dom.volumeAApply : dom.volumeBApply;
        if (!input || !btn) return;
        const raw = parseFloat(input.value);
        if (!Number.isFinite(raw)) {
            const stateKey = (syringeKey === "a") ? "syringeA" : "syringeB";
            input.value = String(daltonState[stateKey].volume);
            return;
        }
        applyVolume(syringeKey, raw);
        input.disabled = true;
        input.classList.remove("is-dirty");
        btn.textContent = "수정";
        if (syringeKey === "a") vAConfirmed = true;
        else vBConfirmed = true;
        updateInjectButtonState();
    }

    function unlockVolume(syringeKey) {
        const input = (syringeKey === "a") ? dom.volumeANumber : dom.volumeBNumber;
        const btn = (syringeKey === "a") ? dom.volumeAApply : dom.volumeBApply;
        if (!input || !btn) return;
        input.disabled = false;
        btn.textContent = "입력";
        if (syringeKey === "a") vAConfirmed = false;
        else vBConfirmed = false;
        updateInjectButtonState();
    }

    function bindVolumeNumberInput(syringeKey) {
        const input = (syringeKey === "a") ? dom.volumeANumber : dom.volumeBNumber;
        if (!input) return;
        // fixup 16a — typing 시 dirty class (학생 시각 단서, 점선 border 주황)
        input.addEventListener("input", () => input.classList.add("is-dirty"));
        // fixup 16a — Enter 키 = applyVolumeFromBtn (blur 자동 commit 폐기)
        input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                applyVolumeFromBtn(syringeKey);
            }
        });
    }
    bindVolumeNumberInput("a");
    bindVolumeNumberInput("b");

    // fixup 16a — [입력]/[수정] 버튼 click 핸들러 (vapor 15b tApply 패턴)
    dom.volumeAApply?.addEventListener("click", () => {
        if (!vAConfirmed) applyVolumeFromBtn("a");
        else unlockVolume("a");
    });
    dom.volumeBApply?.addEventListener("click", () => {
        if (!vBConfirmed) applyVolumeFromBtn("b");
        else unlockVolume("b");
    });
    // 페이지 로드 직후 시작 버튼 disabled (학생 [입력] 강제)
    updateInjectButtonState();

    // 단위 토글 버튼
    dom.unitToggle?.addEventListener("click", () => {
        daltonState.displayUnit = (daltonState.displayUnit === "atm") ? "kPa" : "atm";
        if (dom.unitToggle) dom.unitToggle.textContent = `단위: ${daltonState.displayUnit}`;
        // Step B-2 에서 모든 readout 재포맷
        onStateChange();
    });

    // ─────────────────────────────────────────────────────────
    // 버튼 이벤트 바인딩 (Step B-3)
    // ─────────────────────────────────────────────────────────
    dom.btnInject?.addEventListener("click", () => {
        // Phase 5.9: Vernier 모드는 학생이 실물 plunger 를 누름 → 자동 주입 애니메이션 비활성
        if (daltonSensorManager.mode === "vernier") return;
        // async 반환값은 무시 (fire-and-forget). 내부에서 abort 플래그로 흐름 제어.
        startInjection();
    });
    dom.btnConfirm?.addEventListener("click", () => {
        confirmMeasurement();
    });
    // Phase 5.9: Vernier 모드 측정 버튼 — 단계별 분기
    dom.btnVernierMeasure?.addEventListener("click", () => {
        if (daltonSensorManager.mode !== "vernier") return;
        const stage = daltonState.vernier.stage;
        if (stage === "IDLE") {
            // 1번째 캡처: 결합 시스템 초기 압력 (대기압)
            daltonState.vernier.P_initial_kPa = daltonState.emaP_B_kPa;
            console.log(`[Vernier] P_initial captured: ${daltonState.vernier.P_initial_kPa.toFixed(2)} kPa`);
            // fixup 18-H: INJECTING 진입 직전 R1 분자 수 캡처 (비례 텔레포트 baseline)
            let r1Count = 0;
            for (const p of allParticles) {
                if (getRegion(p.x, p.y) === 1 || isParticleInSyringeABox(p)) r1Count++;
            }
            daltonState.vernier._r1InitialCount = r1Count;
            setVernierStage("INJECTING");
        } else if (stage === "READY_TO_CAPTURE") {
            // fixup 18-F: 2번째 캡처 = async finalize 흐름 (1.5초 텔레포트 애니 + P_total 캡처 + records push)
            runVernierFinalize();
        }
        // 다른 stage 에선 버튼이 disabled 라 도달 안 함 (방어).
    });
    dom.btnReset?.addEventListener("click", () => {
        resetExperiment();
    });
    // Step G: CSV 다운로드 버튼
    dom.btnCsv?.addEventListener("click", exportRecordsCSV);

    // Step C-3 v15: 부분 압력 라인 안 체크박스 change → 가스 가시성 토글
    if (dom.partialPressureList) {
        dom.partialPressureList.addEventListener("change", (event) => {
            const checkbox = event.target.closest(".dalton-partial-pressure-checkbox");
            if (!checkbox) return;
            const gasKey = checkbox.dataset.gas;
            if (!gasKey) return;
            if (!daltonState.gasVisibility) daltonState.gasVisibility = {};
            daltonState.gasVisibility[gasKey] = checkbox.checked;
            updatePartialPressureList();
        });
    }

    // Phase 5.3 기능 4: 비교 모드 — tbody 의 체크박스 change delegation 등록 (init 1회)
    setupComparisonHandler();

    // Phase 5.4: 측정 기록 행 삭제 핸들러 (init 1회)
    setupRecordDeleteHandler();

    // Phase 5.7 트랙 6-c: AI 튜터 — createTutor(daltonConfig) wrapper
    initDaltonTutor();

    // ─────────────────────────────────────────────────────────
    // 초기 상태 1회 적용 (숫자 박스·이론값·압력 readout 동기)
    // ─────────────────────────────────────────────────────────
    if (dom.volumeANumber) {
        dom.volumeANumber.value = daltonState.syringeA.volume;
    }
    if (dom.volumeBNumber) {
        dom.volumeBNumber.value = daltonState.syringeB.volume;
    }
    if (dom.unitToggle) {
        dom.unitToggle.textContent = `단위: ${daltonState.displayUnit}`;
    }
    // 게이지 SVG 정적 렌더 먼저 (배경 호·눈금·바늘 SVG 생성).
    // 그 다음 압력 readout (updatePressureReadouts) 가 바늘 회전까지 일괄 갱신.
    renderGaugeStatic(dom.gaugeA);
    renderGaugeStatic(dom.gaugeB);

    // 이론값·압력 박스 초기 동기 (비디바운스, 즉시 1회 호출)
    updateTheoryBox();
    updatePressureReadouts();

    // DaltonScene p5 sketch 부착 (Step C-1: 정적 그림)
    const sceneParent = document.getElementById("dalton-canvas-wrap");
    let daltonP5 = null;
    if (sceneParent) {
        daltonP5 = new p5(daltonSketch, sceneParent);
    } else if (DEBUG_DALTON) {
        console.warn("[Dalton] dalton-canvas-wrap not found — p5 sketch skipped");
    }

    // Step F: 그래프 sketch 부착 (noLoop, addRecord 시 redraw)
    const chartParent = document.getElementById("dalton-chart-wrap");
    if (chartParent) {
        daltonChartP5Instance = new p5(daltonChartSketch, chartParent);
    }

    // 초기 stage 를 명시적으로 IDLE 로 세팅 — 버튼 disabled 일관성 확보
    // (HTML 에 이미 btn-confirm 만 disabled 로 돼 있지만, setStage 를 한 번 호출해
    //  모든 요소가 IDLE 상태와 일치하도록 보장)
    setStage("IDLE");
    // setStage("IDLE") 가 [주입 시작] 을 다시 켜므로 fixup 16a 부피 확정 게이트를 재적용
    // (이전: 페이지 로드 직후 [입력] 없이 주입 가능 → 화면 입력값이 아닌 기본 50 mL 로 기록)
    updateInjectButtonState();

    console.log("[Dalton] initDaltonApp B-3 완료. 상태 머신 + 버튼 + 기록 가동.");
}
