// Numeric panel, record button, measurement popup, data table

function createDevPressureSlider(onChange) {
    const container = document.createElement("div");
    container.id = "dev-pressure-slider";

    const label = document.createElement("label");
    label.textContent = "압력 조절 (시뮬레이션, 81 ~ 400 kPa)";
    label.htmlFor = "dev-pressure-range";

    const sliderWrap = document.createElement("div");
    sliderWrap.className = "slider-wrap";

    const input = document.createElement("input");
    input.type = "range";
    input.id = "dev-pressure-range";
    input.min = "81";
    input.max = "400";
    input.step = "0.1";
    input.value = "101.3";

    const rangeHint = document.createElement("div");
    rangeHint.className = "range-hint";
    rangeHint.textContent = "81 ~ 400 kPa";

    sliderWrap.appendChild(input);
    sliderWrap.appendChild(rangeHint);

    const valueDisplay = document.createElement("span");
    valueDisplay.className = "dev-pressure-value";
    valueDisplay.textContent = `${parseFloat(input.value).toFixed(1)} kPa`;

    input.addEventListener("input", () => {
        const v = parseFloat(input.value);
        valueDisplay.textContent = `${v.toFixed(1)} kPa`;
        onChange(v);
    });

    container.appendChild(label);
    container.appendChild(sliderWrap);
    container.appendChild(valueDisplay);
    document.querySelector(".control-row-actuators").appendChild(container);

    // 코드에서 슬라이더 위치·표시만 맞춤 (onChange·세션 시작 없음) — 모드 전환 뒤 새 시뮬레이션 소스와 일치시킬 때
    container.setPressureValue = (v) => {
        input.value = String(v);
        valueDisplay.textContent = `${parseFloat(input.value).toFixed(1)} kPa`;
    };

    return container;
}

// Wires the #sensor-panel static markup (from index.html) to a sensorManager.
// Mode toggle, connect/disconnect, calibration, and event-driven status/label
// updates all live here.
// 반환: { setModeHooks({ beforeModeChange(newMode, oldMode) → false 면 전환 취소, onModeChanged(newMode) }) }
// — 측정 패널(createMeasurementPanel)이 이 패널보다 나중에 만들어지므로 boyle-app.js(initBasicApp)가 나중에 연결한다.
function initSensorPanel(sensorManager) {
    const btnMock         = document.getElementById("btn-mode-mock");
    const btnWs           = document.getElementById("btn-mode-ws");
    const btnReal         = document.getElementById("btn-mode-real");
    const btnVernier      = document.getElementById("btn-mode-vernier");
    const realControls    = document.getElementById("sensor-real-controls");
    const wsControls      = document.getElementById("sensor-ws-controls");
    const vernierControls = document.getElementById("sensor-vernier-controls");
    const btnConnect      = document.getElementById("btn-serial-connect");
    const btnDisconnect   = document.getElementById("btn-serial-disconnect");
    const btnCalib        = document.getElementById("btn-serial-calib");
    const statusEl        = document.getElementById("serial-status");
    const sensorLabelEl   = document.getElementById("serial-sensor-label");
    const errorEl         = document.getElementById("serial-error");
    const wsStatusEl      = document.getElementById("ws-status");
    const wsSensorLabelEl = document.getElementById("ws-sensor-label");
    const btnWsCalib      = document.getElementById("btn-ws-calib");
    const btnVernierConnect    = document.getElementById("btn-vernier-connect");
    const btnVernierConnectUsb = document.getElementById("btn-vernier-connect-usb");
    const btnVernierDisconnect = document.getElementById("btn-vernier-disconnect");
    const vernierStatusEl      = document.getElementById("vernier-status");
    const vernierSensorLabelEl = document.getElementById("vernier-sensor-label");
    const supportNoteEl        = document.getElementById("sensor-support-note");

    if (!btnMock || !btnReal) return null;

    // 모드 전환 훅 (boyle-app.js 가 setModeHooks 로 연결) · 화면에 보이는 모드 · Vernier 연결 진행 여부
    const hooks = { beforeModeChange: null, onModeChanged: null };
    let uiMode = "mock";
    let vernierBusy = false;          // '연결 중…' — 모드·연결 버튼을 잠가 버려진(고아) 소스가 생기지 않게 함
    let userDisconnecting = false;    // [✖ 연결 해제]를 직접 눌렀는지 (예상 못 한 끊김 안내와 구분)

    // 교사 연구는 Vernier 센서만 지원한다. 아두이노(ESP32) 자작 센서·펌웨어 에뮬레이터는
    // 개발 범위에서 뺐고(코드는 보관), 주소에 ?dev=1 이 있을 때만 버튼을 보인다
    // (과제 T1 '센서 연결'에서 혼동 방지).
    // 두 버튼은 boyle.html 에서 처음부터 class="hidden" 이고, 여기서는 ?dev=1 일 때만 보이게 한다
    // — 스크립트가 돌기 전에 잠깐 보이지 않게 (2026-12-11).
    const devModesVisible = new URLSearchParams(location.search).has("dev");
    btnWs?.classList.toggle("hidden", !devModesVisible);
    btnReal.classList.toggle("hidden", !devModesVisible);

    const webSerialSupported = "serial" in navigator;
    if (!webSerialSupported) {
        btnReal.disabled = true;
        btnReal.dataset.unsupported = "true";
        btnReal.title = "Chrome/Edge에서만 지원됩니다";
    }

    // Vernier = 블루투스(Web Bluetooth) 또는 USB(WebHID). 둘 다 없을 때만 모드 비활성 + 화면 안내
    // (툴팁만으로는 비활성 버튼의 이유가 보이지 않음). Web Bluetooth·WebHID 는 https(또는 localhost)에서만 있음.
    const vernierBleOk = Boolean(navigator.bluetooth);
    const vernierUsbOk = Boolean(navigator.hid);
    if (btnVernier && !vernierBleOk && !vernierUsbOk) {
        btnVernier.disabled = true;
        btnVernier.dataset.unsupported = "true";
        btnVernier.title = "이 브라우저는 센서 연결을 지원하지 않습니다 (Chrome/Edge 필요)";
        if (supportNoteEl) {
            supportNoteEl.textContent = window.isSecureContext === false
                ? "센서 연결은 https:// 로 시작하는 주소에서만 됩니다. 안내받은 주소로 다시 여세요. (지금은 🖥 시뮬레이션만 됩니다)"
                : "이 브라우저에서는 센서를 연결할 수 없습니다. 컴퓨터의 크롬 또는 엣지를 쓰세요. (지금은 🖥 시뮬레이션만 됩니다)";
            supportNoteEl.classList.remove("hidden");
        }
    }
    // 지원하지 않는 연결 방식 버튼은 처음부터 숨김 (resetVernierUI 가 다시 보이지 않도록 data 표시)
    if (btnVernierConnect && !vernierBleOk) btnVernierConnect.dataset.unsupported = "true";
    if (btnVernierConnectUsb && !vernierUsbOk) btnVernierConnectUsb.dataset.unsupported = "true";

    function setModeUI(mode) {
        btnMock.classList.toggle("active", mode === "mock");
        btnWs.classList.toggle("active",   mode === "ws");
        btnReal.classList.toggle("active", mode === "real");
        if (btnVernier) btnVernier.classList.toggle("active", mode === "vernier");
        // 화면 낭독기에도 선택 상태 전달
        btnMock.setAttribute("aria-pressed", String(mode === "mock"));
        btnWs?.setAttribute("aria-pressed", String(mode === "ws"));
        btnReal.setAttribute("aria-pressed", String(mode === "real"));
        btnVernier?.setAttribute("aria-pressed", String(mode === "vernier"));
        realControls.classList.toggle("hidden", mode !== "real");
        wsControls.classList.toggle("hidden",   mode !== "ws");
        if (vernierControls) vernierControls.classList.toggle("hidden", mode !== "vernier");

        // DEV MODE 압력 슬라이더는 Mock 전용 (WS/Real 은 센서가 압력 제공).
        const devSlider = document.getElementById("dev-pressure-slider");
        if (devSlider) devSlider.classList.toggle("hidden", mode !== "mock");

        // 부피 안내 배지: 실센서/에뮬레이터 모드에서만 노출
        // (Mock 모드는 시뮬 기하로 자동 채움 → 학생 수동 입력 불필요).
        const volReminder = document.getElementById("volume-input-reminder");
        if (volReminder) volReminder.classList.toggle("hidden", mode === "mock");

        // vInput: Mock 모드에선 50 ms 루프가 시뮬 기하로 자동 채우므로
        // placeholder 불필요. 센서 모드 진입 시 값 비우고 안내 placeholder 표시
        // → 학생이 주사기 눈금을 반드시 타이핑하도록 강제.
        // (createMeasurementPanel 이후에만 존재하므로 첫 setModeUI("mock")
        // 호출 시점엔 null, if(vi) 가드로 안전.)
        const vi = document.getElementById("current-v");
        if (vi) {
            if (mode === "mock") {
                vi.placeholder = "";
            } else {
                vi.value = "";
                vi.placeholder = "주사기 눈금";
            }
        }

        if (mode === "ws") resetWsUI("connecting");
    }

    function resetRealUI() {
        statusEl.textContent = "연결 안 됨";
        statusEl.className = "status-disconnected";
        sensorLabelEl.textContent = "";
        btnConnect.classList.remove("hidden");
        btnDisconnect.classList.add("hidden");
        btnCalib.disabled = true;
        if (errorEl) errorEl.textContent = "";
    }

    function resetVernierUI() {
        if (!vernierStatusEl) return;
        vernierStatusEl.textContent = "연결 안 됨";
        vernierStatusEl.className = "status-disconnected";
        vernierSensorLabelEl.textContent = "";
        btnVernierConnect.classList.toggle("hidden", btnVernierConnect.dataset.unsupported === "true");
        if (btnVernierConnectUsb) {
            btnVernierConnectUsb.classList.toggle("hidden", btnVernierConnectUsb.dataset.unsupported === "true");
        }
        btnVernierDisconnect.classList.add("hidden");
        if (errorEl) errorEl.textContent = "";
    }

    // 연결 오류 → 교사용 한국어 안내 (공통 함수 vernier.js vernierDescribeError, 원문은 괄호 안에 남김)
    function describeVernierError(err, transport) {
        if (typeof vernierDescribeError === "function") return vernierDescribeError(err, transport);
        return String(err?.message || err || "센서를 연결하지 못했습니다.");
    }

    // '연결 중…' 동안 모드·연결 버튼 잠금 (sensor-2: 연결 중에 모드를 바꾸면 진행 중이던 연결이 버려진 소스로 남았음)
    function setVernierBusy(busy) {
        vernierBusy = busy;
        for (const b of [btnMock, btnWs, btnReal, btnVernier]) {
            if (b) b.disabled = busy || b.dataset.unsupported === "true";
        }
        if (btnVernierConnect) btnVernierConnect.disabled = busy;
        if (btnVernierConnectUsb) btnVernierConnectUsb.disabled = busy;
    }

    // 모드 버튼 공통: beforeModeChange 가 false 면 그대로 (측정점이 있을 때 확인 창에서 [취소]).
    // 화면 모드(uiMode)는 setMode 를 부르기 전에 바꾼다 — setMode 안에서 이전 소스가 바로 'disconnect' 를 보내므로
    // 그 핸들러가 '예상 못 한 끊김'으로 오인하지 않게.
    function switchMode(mode, start) {
        if (vernierBusy) return;
        const prev = uiMode;
        if (mode !== prev && typeof hooks.beforeModeChange === "function" &&
            hooks.beforeModeChange(mode, prev) === false) return;
        uiMode = mode;
        let p;
        try { p = Promise.resolve(start()); } catch (e) { p = Promise.reject(e); }
        p.catch(() => {}).then(() => {
            // 더 새 전환이 있으면 그쪽이 처리
            if (mode === prev || uiMode !== mode) return;
            if (typeof hooks.onModeChanged === "function") hooks.onModeChanged(mode);
        });
        return p;
    }

    // phase: "connecting" | "disconnected"
    function resetWsUI(phase) {
        if (phase === "connecting") {
            wsStatusEl.textContent = "연결 중...";
            wsStatusEl.className = "status-connecting";
        } else {
            wsStatusEl.textContent = "연결 끊김";
            wsStatusEl.className = "status-disconnected";
        }
        wsSensorLabelEl.textContent = "";
        btnWsCalib.disabled = true;
    }

    // 같은 모드라도 연결이 끊긴 상태면 재진입 허용 (에뮬레이터 재기동·
    // 포트 재연결 시나리오). setMode 쪽에도 동일 가드가 있어 이중 방어.
    btnMock.addEventListener("click", () => {
        if (sensorManager.mode === "mock" && sensorManager.source?.connected) return;
        switchMode("mock", () => {
            setModeUI("mock");
            resetRealUI();
            resetVernierUI();
            return sensorManager.setMode("mock");
        });
    });

    btnWs.addEventListener("click", () => {
        if (sensorManager.mode === "ws" && sensorManager.source?.connected) return;
        switchMode("ws", () => {
            setModeUI("ws");
            resetVernierUI();
            return sensorManager.setMode("ws");
        })?.catch(() => {
            // Connect failure: on("error") below will render the detailed
            // message; fallback text here covers the case where the error
            // event fires before/after this path (race is fine, last write wins).
            wsStatusEl.textContent = "연결 실패 (에뮬레이터가 실행 중인지 확인)";
            wsStatusEl.className = "status-error";
        });
    });

    btnReal.addEventListener("click", () => {
        if (btnReal.disabled) return;
        // Real 모드는 source 생성 자체가 connected=false 에서 시작하고
        // 이후 [🔌 포트 연결] 로 실접속. 따라서 가드는 (a) 같은 모드 +
        // 실접속 확립된 경우에만 early return. 포트가 끊긴 real 모드는
        // 재클릭으로 source 를 다시 만들어 subscribe 재배선.
        if (sensorManager.mode === "real" && sensorManager.source?.connected) return;
        switchMode("real", () => {
            setModeUI("real");
            resetRealUI();
            resetVernierUI();
            return sensorManager.setMode("real");
        });
    });

    if (btnVernier) {
        btnVernier.addEventListener("click", () => {
            if (btnVernier.disabled) return;
            if (sensorManager.mode === "vernier" && sensorManager.source?.connected) return;
            switchMode("vernier", () => {
                setModeUI("vernier");
                resetRealUI();
                resetVernierUI();
                return sensorManager.setMode("vernier");
            });
        });
    }

    btnConnect.addEventListener("click", () => {
        sensorManager.source.connect().catch(err => {
            statusEl.textContent = "연결 실패";
            statusEl.className = "status-error";
            if (errorEl) errorEl.textContent = `⚠ ${err.message || err}`;
        });
    });

    btnDisconnect.addEventListener("click", () => {
        sensorManager.source.disconnect();
    });

    // BLE/USB selectDevice는 user gesture 안에서만 동작 → click handler 안에서 직접 호출.
    // 연결이 끝날 때까지(성공·실패) 모드·연결 버튼을 잠근다.
    function connectVernier(transport) {
        if (vernierBusy) return;
        if (sensorManager.mode !== "vernier" || !sensorManager.source) return;
        const src = sensorManager.source;
        if (src.connected) return;
        vernierStatusEl.textContent = "연결 중...";
        vernierStatusEl.className = "status-connecting";
        if (errorEl) errorEl.textContent = "";
        setVernierBusy(true);
        let p;
        try { p = Promise.resolve(src.connect({ transport })); } catch (e) { p = Promise.reject(e); }
        p.catch(err => {
            if (sensorManager.source !== src) return;   // 그사이 다른 소스로 바뀜 — 지난 연결의 오류는 표시하지 않음
            vernierStatusEl.textContent = "연결 안 됨";
            vernierStatusEl.className = "status-error";
            if (errorEl) errorEl.textContent = `⚠ ${describeVernierError(err, transport)}`;
        }).finally(() => setVernierBusy(false));
    }
    if (btnVernierConnect) {
        btnVernierConnect.addEventListener("click", () => connectVernier("ble"));
    }
    if (btnVernierConnectUsb) {
        btnVernierConnectUsb.addEventListener("click", () => connectVernier("usb"));
    }

    if (btnVernierDisconnect) {
        btnVernierDisconnect.addEventListener("click", () => {
            userDisconnecting = true;
            sensorManager.source.disconnect();
        });
    }

    btnCalib.addEventListener("click", () => {
        sensorManager.sendCalib();
    });

    btnWsCalib.addEventListener("click", () => {
        sensorManager.sendCalib();
    });

    // Event subscriptions survive mode switches (manager re-attaches them).
    sensorManager.on("connect", (info) => {
        if (info?.version === "mock") return;  // Mock mode ignores status badge.

        if (sensorManager.mode === "ws") {
            wsStatusEl.textContent = "● 연결됨";
            wsStatusEl.className = "status-connected";
            wsSensorLabelEl.textContent = info?.sensor
                ? `${info.sensor}${info.fw ? ` (fw ${info.fw})` : ""}`
                : `v${info?.version || "?"}`;
            btnWsCalib.disabled = false;
            return;
        }

        if (sensorManager.mode === "vernier") {
            if (!vernierStatusEl) return;
            userDisconnecting = false;
            vernierStatusEl.textContent = info?.transport === "usb" ? "● 연결됨 (USB)" : "● 연결됨 (블루투스)";
            vernierStatusEl.className = "status-connected";
            vernierSensorLabelEl.textContent = info?.sensor || "Vernier GDX";
            btnVernierConnect.classList.add("hidden");
            btnVernierConnectUsb?.classList.add("hidden");
            btnVernierDisconnect.classList.remove("hidden");
            return;
        }

        // Real (WebSerial) path.
        statusEl.textContent = "● 연결됨";
        statusEl.className = "status-connected";
        sensorLabelEl.textContent = info?.sensor
            ? `${info.sensor}${info.fw ? ` (fw ${info.fw})` : ""}`
            : `v${info?.version || "?"}`;
        btnConnect.classList.add("hidden");
        btnDisconnect.classList.remove("hidden");
        btnCalib.disabled = false;
    });

    sensorManager.on("disconnect", () => {
        if (sensorManager.mode === "ws") {
            resetWsUI("disconnected");
            return;
        }
        if (sensorManager.mode === "vernier") {
            resetVernierUI();
            // 직접 [✖ 연결 해제]를 누르거나 모드를 바꾼 것이 아니면 끊김을 알림 (전원 꺼짐·거리 초과·케이블 분리)
            if (uiMode === "vernier" && !userDisconnecting && errorEl) {
                errorEl.textContent = "⚠ 센서 연결이 끊겼습니다. 센서 전원을 확인하고 [📡 블루투스로 연결] 또는 [🔌 USB로 연결]을 다시 누르세요.";
            }
            userDisconnecting = false;
            return;
        }
        if (sensorManager.mode !== "real") return;
        resetRealUI();
    });

    sensorManager.on("calibrated", (payload) => {
        // v1.2: { ch, p0kPa }  v1.1 호환: number
        const p0 = (typeof payload === "object" && payload !== null) ? payload.p0kPa : payload;
        const n = Number(p0);
        if (!Number.isFinite(n)) return;
        if (sensorManager.mode === "ws") {
            wsSensorLabelEl.textContent = `p₀ = ${n.toFixed(1)} kPa`;
            return;
        }
        if (sensorManager.mode !== "real") return;
        sensorLabelEl.textContent = `p₀ = ${n.toFixed(1)} kPa`;
    });

    sensorManager.on("error", (payload) => {
        // v1.2: { msg, ch? }  v1.1 호환: string
        const msg = (typeof payload === "object" && payload !== null) ? payload.msg : payload;
        if (sensorManager.mode === "ws") {
            wsStatusEl.textContent = `⚠ ${msg}`;
            wsStatusEl.className = "status-error";
            return;
        }
        if (errorEl) {
            errorEl.textContent = `⚠ ${msg}`;
            setTimeout(() => {
                if (errorEl.textContent === `⚠ ${msg}`) errorEl.textContent = "";
            }, 5000);
        }
    });

    // Initial state: Mock mode active.
    setModeUI("mock");

    return {
        setModeHooks({ beforeModeChange = null, onModeChanged = null } = {}) {
            hooks.beforeModeChange = beforeModeChange;
            hooks.onModeChanged = onModeChanged;
        },
        getUiMode: () => uiMode,
    };
}

function createInfoPanel() {
    const panel = document.createElement("div");
    panel.id = "info-panel";
    panel.classList.add("info-panel-styled");

    const measured = document.createElement("div");
    measured.className = "info-section";
    measured.innerHTML = `
        <div class="info-section-title">실측</div>
        <div class="info-row"><span class="info-label">온도</span><span class="info-value" id="info-temp">—</span></div>
        <div class="info-row"><span class="info-label">압력</span><span class="info-value" id="info-pressure">—</span></div>
    `;

    const simulated = document.createElement("div");
    simulated.className = "info-section";
    simulated.innerHTML = `
        <div class="info-section-title">시뮬레이션</div>
        <div class="info-row"><span class="info-label">평균 속력</span><span class="info-value" id="info-speed">—</span></div>
        <div class="info-row"><span class="info-label">충돌/s (시뮬 시간)</span><span class="info-value" id="info-hits">측정 중...</span></div>
        <div class="info-row"><span class="info-label">평균 운동에너지</span><span class="info-value" id="info-kinetic">—</span></div>
    `;

    panel.appendChild(measured);
    panel.appendChild(simulated);
    document.getElementById("info-panel-area").appendChild(panel);

    return panel;
}

function formatValueWithUnit(value, digits, unit) {
    const formatted = value.toLocaleString("en-US", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });
    return `${formatted} <span class="info-unit">${unit}</span>`;
}

const kPaToAtm = (kPa) => kPa / 101.325;
const atmToKPa = (atm) => atm * 101.325;
const particlesToMmol = (n) => n * 0.006815;

// Promise 기반 대기 헬퍼 — 모듈 스코프 (2026-11-27 기준 ui.js 안에서만 씀).
// 함수 호출 때 읽으므로 페이지 init 함수(boyle-app.js 등)에서도 자유 참조 가능.
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Step B-1 신설: 간단한 디바운스 헬퍼. 슬라이더·숫자 입력 이벤트 폭주 방지.
// 기존 코드 전반에 디바운스 없어 즉시 반응 기조였으나, 돌턴 설계서 §10.1 에
// 300ms 디바운스 요구. 재사용 가능한 최소 구현.
function debounce(fn, ms = 300) {
    let timerId = null;
    return function (...args) {
        if (timerId !== null) clearTimeout(timerId);
        timerId = setTimeout(() => {
            timerId = null;
            fn.apply(this, args);
        }, ms);
    };
}

function formatValueDual(value, digits, unit, altValue, altDigits, altUnit) {
    const formatted = value.toLocaleString("en-US", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });
    const altFormatted = altValue.toLocaleString("en-US", {
        minimumFractionDigits: altDigits,
        maximumFractionDigits: altDigits,
    });
    return `${formatted} <span class="info-unit">${unit}</span> <span class="info-unit">(${altFormatted} ${altUnit})</span>`;
}

function updateInfoPanel(data) {
    if (data.temp_K === null) {
        // 센서 모드 — Vernier GDX-GP 는 압력만 잰다 (화면의 온도 조절은 시뮬레이션 설정)
        document.getElementById("info-temp").textContent = "측정 안 함";
    } else if (data.temp_K !== undefined) {
        const celsius = (data.temp_K - 273.15).toFixed(0);
        document.getElementById("info-temp").innerHTML =
            `${data.temp_K.toFixed(0)} <span class="info-unit">K</span>` +
            ` <span class="info-unit">(${celsius}°C)</span>`;
    }
    if (data.pressure_kPa === null) {
        // 센서 연결 전·끊긴 뒤 — 마지막 값을 현재 값처럼 남기지 않음
        document.getElementById("info-pressure").textContent = "—";
    } else if (data.pressure_kPa !== undefined) {
        document.getElementById("info-pressure").innerHTML =
            formatValueDual(data.pressure_kPa, 1, "kPa", kPaToAtm(data.pressure_kPa), 2, "atm");
    }
    if (data.avgSpeed !== undefined) {
        if (data.avgSpeedTheory !== undefined) {
            document.getElementById("info-speed").innerHTML =
                `${data.avgSpeed.toFixed(0)} <span class="info-unit">px/s</span>` +
                ` <span class="info-unit">(이론 ~${data.avgSpeedTheory.toFixed(0)})</span>`;
        } else {
            document.getElementById("info-speed").innerHTML =
                formatValueWithUnit(data.avgSpeed, 0, "px/s");
        }
    }
    if (data.hitsPerSec !== undefined) {
        document.getElementById("info-hits").innerHTML =
            formatValueWithUnit(data.hitsPerSec, 0, "회/초");
    }
    if (data.kineticEnergy !== undefined) {
        if (data.kineticEnergyTheory !== undefined) {
            document.getElementById("info-kinetic").innerHTML =
                `${data.kineticEnergy.toLocaleString("en-US", { maximumFractionDigits: 0 })} <span class="info-unit">a.u.</span>` +
                ` <span class="info-unit">(이론 ~${data.kineticEnergyTheory.toLocaleString("en-US", { maximumFractionDigits: 0 })})</span>`;
        } else {
            document.getElementById("info-kinetic").innerHTML =
                formatValueWithUnit(data.kineticEnergy, 0, "a.u.");
        }
    }
}

function createMeasurementPanel({
    getP, getGasWidth, pixelsToML,
    setSessionStart, getSessionStart,
    getCurrentTempKelvin,
    exportContinuousCSV, getContinuousBufferSize, clearContinuousBuffer, resetSession,
    onDataChange, onResetAll,
    getAvgSpeed = null,
    getCollisionsPerSec = null,
    getCurrentMode = () => "mock",   // "mock" | "ws" | "real" | "vernier"
    // 센서 데이터가 실제로 들어오고 있는지 — 끊긴 연결의 '멈춘 값'이 안정화로 오인돼 기록되는 것 방지
    isSourceLive = () => true,
    // 센서가 연결돼 있는지 (데이터가 없을 때 '연결 안 됨'과 '데이터 없음' 안내 구분)
    isSourceConnected = () => true,
}) {
    const readingBlock = document.createElement("div");
    readingBlock.id = "current-reading-block";
    readingBlock.innerHTML = `
        <span class="reading-group">
            <span class="reading-label">P</span>
            <span id="current-p" class="reading-value">—</span>
            <span class="reading-unit">kPa</span>
        </span>
        <span class="reading-group">
            <span class="reading-label">V</span>
            <input id="current-v" class="reading-input" type="number" step="0.1" aria-label="부피 V (mL, 주사기 눈금)">
            <span class="reading-unit">mL</span>
        </span>
        <button id="btn-record">기록</button>
        <span id="stabilization-countdown" class="stab-countdown"></span>
    `;
    document.querySelector(".control-row-actuators").appendChild(readingBlock);

    const panel = document.createElement("div");
    panel.id = "measurement-panel";
    panel.innerHTML = `
        <div class="section-head">
            <span class="section-title">측정 기록</span>
            <div class="section-actions">
                <button id="btn-export-measurements" disabled title="측정점을 먼저 기록하세요">측정점 CSV 저장</button>
                <button id="btn-export-continuous" disabled title="세션 시작 후 이용 가능">연속 로그 CSV 저장</button>
                <button id="btn-clear-all">전체 삭제</button>
            </div>
        </div>
        <table id="datapoints-table">
            <thead>
                <tr>
                    <th>#</th>
                    <th class="num-col">P (kPa)</th>
                    <th class="num-col">V (mL)</th>
                    <th class="num-col">P·V</th>
                    <th class="num-col">v̄ (px/s)</th>
                    <th class="num-col">충돌/s (전체)</th>
                    <th></th>
                </tr>
            </thead>
            <tbody id="datapoints-tbody"></tbody>
        </table>
        <div id="measurement-summary" class="summary">측정점을 2개 이상 기록하세요</div>
    `;
    document.getElementById("section-measurements").appendChild(panel);

    const plotArea = document.createElement("div");
    plotArea.id = "pv-plot-area";
    plotArea.innerHTML = `
        <div class="plot-toggles">
            <label><input type="checkbox" id="toggle-connect-line" disabled> 연결선</label>
            <label><input type="checkbox" id="toggle-theory-curve" disabled> 이론 곡선 (P·V = 일정)</label>
        </div>
        <div id="pv-plot-canvas-wrap"></div>
    `;
    document.getElementById("section-measurements").appendChild(plotArea);

    // 1/V vs P scatter — ideal-gas linearity check (slope = 1 / (P₀·V₀)).
    const invvArea = document.createElement("div");
    invvArea.id = "invv-plot-area";
    invvArea.innerHTML = `
        <div class="plot-toggles">
            <label><input type="checkbox" id="toggle-invv-connect" disabled> 연결선</label>
            <label><input type="checkbox" id="toggle-invv-theory" disabled> 이론선 (1/V = P / P₀V₀)</label>
        </div>
        <div id="invv-plot-canvas-wrap"></div>
    `;
    document.getElementById("section-measurements").appendChild(invvArea);

    const vInput = document.getElementById("current-v");
    const currentPEl = document.getElementById("current-p");
    const tbody = document.getElementById("datapoints-tbody");
    const summary = document.getElementById("measurement-summary");

    let datapoints = [];
    let nextPointId = 1;
    let studentEdited = false;
    // 측정점 변경 번호 — 마지막 [측정점 CSV 저장] 뒤에 바뀌었는지 (페이지를 떠날 때 저장 안 한 측정점 경고)
    let measRevision = 0;
    let exportedRevision = 0;
    // WS/Real 모드에서 부피 미조정 기록을 걸러내기 위한 앵커.
    // null = 첫 기록 전. 기록 성공 시 실제 기록된 V 로 갱신.
    let lastRecordedV = null;

    // Student input marks the field as owned by the student; auto-track pauses
    // until the next record or explicit reset. Blur alone does NOT re-enable
    // auto-track, so an accidental focus-then-click-away won't overwrite the
    // student's value.
    vInput.addEventListener("input", () => { studentEdited = true; });

    // === Stabilization detection ===
    const STABILIZATION_WINDOW = 200;         // 50ms × 200 = 10s
    const STABILIZATION_THRESHOLD = 0.005;    // 0.5%
    const pHistory = [];
    const widthHistory = [];
    let isStabilized = false;
    let stabilizedLatch = false;   // 히스테리시스 상태 (checkStabilized 참조)

    function resetStabilizationWindow() {
        pHistory.length = 0;
        widthHistory.length = 0;
        isStabilized = false;
        stabilizedLatch = false;
    }

    const sliderInput = document.getElementById("dev-pressure-range");
    if (sliderInput) {
        sliderInput.addEventListener("input", resetStabilizationWindow);
    }

    // 압력 급변 감지 임계치 (직전 샘플 대비). 2 % 선정 근거:
    // - 안정화 판정(0.5 %) 대비 4배 → 노이즈 vs 의도적 조작 구분
    // - 에뮬레이터 ↑ (10 kPa) ≈ 9.8 % 변화 → 확실히 감지
    // - 에뮬레이터 → (1 kPa) ≈ 1 % 변화 → 무시(잔돌림)
    // - boyle-app.js smoothedP EMA α=0.1 기준 한 프레임에 10 % 수렴분만 반영되므로
    //   EMA 직후 첫 스텝에서도 임계치에 걸려 리셋 트리거 가능.
    const SAMPLE_JUMP_THRESHOLD = 0.02;

    function pushSampleHistory() {
        const currentP = getP();
        const currentW = getGasWidth();

        // 압력 급변이 감지되면 기존 윈도우를 버리고 새 평형을 다시 관측.
        // 모드(mock/ws/real) 무관하게 동일하게 작동하므로 리셋 트리거가
        // DEV 슬라이더 input 이벤트에만 의존하지 않는다.
        if (pHistory.length > 0) {
            const prevP = pHistory[pHistory.length - 1];
            if (prevP > 0 && Math.abs(currentP - prevP) / prevP > SAMPLE_JUMP_THRESHOLD) {
                resetStabilizationWindow();
            }
        }

        pHistory.push(currentP);
        widthHistory.push(currentW);
        if (pHistory.length > STABILIZATION_WINDOW) pHistory.shift();
        if (widthHistory.length > STABILIZATION_WINDOW) widthHistory.shift();
    }

    // 10 s 창의 앞·뒤 절반 평균을 비교 (양 끝 두 샘플 비교는 실센서 노이즈 σ≈2 kPa 에서
    // 판정이 수 초 간격으로 깜박였음). 진입 0.5 %, 이탈 1.0 % 히스테리시스.
    // 추가 조건: 최근 0.5 s(표본 10개) 평균과 창 전체 평균의 차도 같은 진입·이탈 기준 — 안정된 뒤 주사기를
    // 누르면 앞·뒤 절반 평균은 1~2 s 늦게 벌어져 그동안 이전 압력이 기록될 수 있었음 (모의 계산: 101→106 kPa 를
    // 0.5 s 에 누를 때 '기록 가능 + 1 % 넘게 어긋남' 약 2.0 s → 0.7 s). 손으로 잡은 주사기 흔들림(±0.5 %)·
    // 느린 누출(−0.08 %/s)·시뮬레이션에서는 안정까지 걸리는 시간이 그대로(≈10 s)임을 같은 모의 계산으로 확인.
    // 센서 모드는 압력만 본다 — V 는 학생이 입력하고, 시뮬레이션 피스톤 폭은 재생 배속·일시정지에 따라 늦게 따라갈 뿐.
    const RECENT_SAMPLES = 10;
    function windowMean(arr, from, to) {
        let s = 0;
        for (let i = from; i < to; i++) s += arr[i];
        return s / (to - from);
    }

    function checkStabilized() {
        if (pHistory.length < STABILIZATION_WINDOW) {
            stabilizedLatch = false;
            return false;
        }
        const useWidth = getCurrentMode() === "mock";
        const half = Math.floor(pHistory.length / 2);
        const n = pHistory.length;
        const p1 = windowMean(pHistory, 0, half);
        const p2 = windowMean(pHistory, half, n);
        const pAll = windowMean(pHistory, 0, n);
        const pRecent = windowMean(pHistory, n - RECENT_SAMPLES, n);
        if (p2 === 0 || pAll === 0) return false;
        let rel = Math.abs(p2 - p1) / p2;
        let recent = Math.abs(pRecent - pAll) / pAll;
        if (useWidth) {
            const w1 = windowMean(widthHistory, 0, half);
            const w2 = windowMean(widthHistory, half, n);
            const wAll = windowMean(widthHistory, 0, n);
            const wRecent = windowMean(widthHistory, n - RECENT_SAMPLES, n);
            if (w2 === 0 || wAll === 0) return false;
            rel = Math.max(rel, Math.abs(w2 - w1) / w2);
            recent = Math.max(recent, Math.abs(wRecent - wAll) / wAll);
        }
        const limit = stabilizedLatch ? 2 * STABILIZATION_THRESHOLD : STABILIZATION_THRESHOLD;
        stabilizedLatch = rel < limit && recent < limit;
        return stabilizedLatch;
    }

    // 연속 클릭 방지 — 더블클릭으로 같은 측정점이 두 번 기록되지 않게
    const RECORD_COOLDOWN_MS = 1000;
    let lastRecordAt = -Infinity;

    function updateRecordButtonState() {
        const btn = document.getElementById("btn-record");
        const countdownEl = document.getElementById("stabilization-countdown");
        const live = isSourceLive();
        // ⏸ 일시정지는 시뮬레이션 재생만 멈춤 — 센서 모드(P = 센서, V = 입력)의 기록은 막지 않음
        const pauseBlocks = isPaused && getCurrentMode() === "mock";
        const coolingDown = performance.now() - lastRecordAt < RECORD_COOLDOWN_MS;
        btn.disabled = !isStabilized || pauseBlocks || !live || coolingDown;
        if (countdownEl) {
            if (!live) {
                countdownEl.textContent = isSourceConnected() ? "센서 데이터 없음 — 연결 확인" : "센서 연결 안 됨";
                countdownEl.className = "stab-countdown stab-waiting";
            } else if (pauseBlocks) {
                countdownEl.textContent = "⏸ 일시정지 중 — ▶를 누르면 기록할 수 있습니다";
                countdownEl.className = "stab-countdown stab-waiting";
            } else if (isStabilized) {
                countdownEl.textContent = "";
                countdownEl.className = "stab-countdown stab-ready";
            } else if (pHistory.length >= STABILIZATION_WINDOW) {
                countdownEl.textContent = "압력 변동 중... 안정되면 기록 가능";
                countdownEl.className = "stab-countdown stab-waiting";
            } else {
                const remaining = Math.ceil(
                    (STABILIZATION_WINDOW - pHistory.length) * 50 / 1000
                );
                countdownEl.textContent = `안정화 중... 약 ${remaining}초`;
                countdownEl.className = "stab-countdown stab-waiting";
            }
        }
    }

    // === PV scatter plot ===
    const PV_CANVAS_WIDTH = 380;
    const PV_CANVAS_HEIGHT = 280;
    const PV_MARGIN_LEFT = 48;
    const PV_MARGIN_RIGHT = 16;
    const PV_MARGIN_TOP = 16;
    const PV_MARGIN_BOTTOM = 36;
    const PV_X_MIN = 0;
    const PV_Y_MIN = 0;
    // 축 상한·눈금 간격 — 측정점에 맞춰 자동 (updatePlotAxes). 측정점이 없을 때 = 시뮬레이션 전체 범위
    // (81 kPa·77 °C 에서 V ≈ 73.3 mL → 80 mL, 슬라이더 최대 400 kPa → 500 kPa).
    // 이전: 이 값으로 고정 → 센서 키트 주사기(20 mL 가정) 자료가 구석에 몰리고, V < 8.3 mL 는 1/V 축 밖으로 밀렸음.
    let PV_X_MAX = 80, PV_X_STEP = 10;
    let PV_Y_MAX = 500, PV_Y_STEP = 100;
    const PV_INNER_LEFT = PV_MARGIN_LEFT;
    const PV_INNER_RIGHT = PV_CANVAS_WIDTH - PV_MARGIN_RIGHT;
    const PV_INNER_TOP = PV_MARGIN_TOP;
    const PV_INNER_BOTTOM = PV_CANVAS_HEIGHT - PV_MARGIN_BOTTOM;

    const pvX = (V) => PV_INNER_LEFT + (V - PV_X_MIN) / (PV_X_MAX - PV_X_MIN) * (PV_INNER_RIGHT - PV_INNER_LEFT);
    const pvY = (P) => PV_INNER_BOTTOM - (P - PV_Y_MIN) / (PV_Y_MAX - PV_Y_MIN) * (PV_INNER_BOTTOM - PV_INNER_TOP);

    let showConnectLine = false;
    let showTheoryCurve = false;

    const pvSketch = (p) => {
        p.setup = () => {
            p.createCanvas(PV_CANVAS_WIDTH, PV_CANVAS_HEIGHT);
            p.noLoop();
        };
        p.draw = () => {
            p.background(253);

            p.stroke(230);
            p.strokeWeight(1);
            for (const v of axisTicks(PV_X_MAX, PV_X_STEP).slice(1)) {
                p.line(pvX(v), pvY(PV_Y_MIN), pvX(v), pvY(PV_Y_MAX));
            }
            for (const q of axisTicks(PV_Y_MAX, PV_Y_STEP).slice(1)) {
                p.line(pvX(PV_X_MIN), pvY(q), pvX(PV_X_MAX), pvY(q));
            }

            p.stroke(80);
            p.strokeWeight(1);
            p.line(pvX(PV_X_MIN), pvY(PV_Y_MIN), pvX(PV_X_MIN), pvY(PV_Y_MAX));
            p.line(pvX(PV_X_MIN), pvY(PV_Y_MIN), pvX(PV_X_MAX), pvY(PV_Y_MIN));

            p.noStroke();
            p.fill(120);
            p.textSize(10);
            p.textAlign(p.CENTER, p.TOP);
            for (const v of axisTicks(PV_X_MAX, PV_X_STEP)) p.text(tickLabel(v, PV_X_STEP), pvX(v), pvY(PV_Y_MIN) + 4);
            p.textAlign(p.RIGHT, p.CENTER);
            for (const q of axisTicks(PV_Y_MAX, PV_Y_STEP)) p.text(tickLabel(q, PV_Y_STEP), pvX(PV_X_MIN) - 5, pvY(q));

            p.fill(80);
            p.textSize(11);
            p.textAlign(p.CENTER, p.CENTER);
            p.text("V (mL)", (pvX(PV_X_MIN) + pvX(PV_X_MAX)) / 2, PV_CANVAS_HEIGHT - 14);
            p.push();
            p.translate(14, (pvY(PV_Y_MIN) + pvY(PV_Y_MAX)) / 2);
            p.rotate(-Math.PI / 2);
            p.text("P (kPa)", 0, 0);
            p.pop();

            if (datapoints.length === 0) {
                p.fill(160);
                p.textSize(12);
                p.textAlign(p.CENTER, p.CENTER);
                p.text("[기록] 버튼을 눌러\n측정점을 추가하세요",
                    (pvX(PV_X_MIN) + pvX(PV_X_MAX)) / 2,
                    (pvY(PV_Y_MIN) + pvY(PV_Y_MAX)) / 2);
                return;
            }

            if (showTheoryCurve && datapoints.length >= 2) {
                const k = datapoints.reduce((s, d) => s + d.P * d.V, 0) / datapoints.length;
                p.noFill();
                p.stroke(230, 100, 60, 150);
                p.strokeWeight(1);
                let inShape = false;
                for (let i = 1; i <= 200; i++) {
                    const V = PV_X_MAX * i / 200;
                    const P = k / V;
                    const inRange = P >= PV_Y_MIN && P <= PV_Y_MAX;
                    if (inRange) {
                        if (!inShape) { p.beginShape(); inShape = true; }
                        p.vertex(pvX(V), pvY(P));
                    } else if (inShape) {
                        p.endShape();
                        inShape = false;
                    }
                }
                if (inShape) p.endShape();
            }

            if (showConnectLine && datapoints.length >= 2) {
                const sorted = [...datapoints].sort((a, b) => a.V - b.V);
                p.noFill();
                p.stroke(100);
                p.strokeWeight(1.5);
                p.beginShape();
                for (const d of sorted) p.vertex(pvX(d.V), pvY(d.P));
                p.endShape();
            }

            p.textSize(9);
            for (const d of datapoints) {
                // 축 범위 밖 측정점은 버리지 않고 가장자리에 빈 빨간 원으로 표시 (조용한 누락 방지)
                const out = d.V < PV_X_MIN || d.V > PV_X_MAX || d.P < PV_Y_MIN || d.P > PV_Y_MAX;
                drawPlotPoint(p, pvX(clampNum(d.V, PV_X_MIN, PV_X_MAX)), pvY(clampNum(d.P, PV_Y_MIN, PV_Y_MAX)), d.id, out);
            }
        };
    };

    function clampNum(v, lo, hi) { return Math.min(Math.max(v, lo), hi); }
    function drawPlotPoint(p, px, py, label, outOfRange) {
        p.strokeWeight(1.5);
        if (outOfRange) {
            p.stroke(200, 60, 40);
            p.noFill();
        } else {
            p.stroke(40, 80, 180);
            p.fill(150, 190, 240);
        }
        p.circle(px, py, 10);
        p.noStroke();
        p.fill(outOfRange ? 200 : 60, outOfRange ? 60 : 60, outOfRange ? 40 : 60);
        p.textAlign(p.LEFT, p.BOTTOM);
        p.text(outOfRange ? `${label} (범위 밖)` : label, px + 7, py - 5);
    }

    const pvP5Instance = new p5(pvSketch, document.getElementById("pv-plot-canvas-wrap"));

    // === 1/V vs P plot ===
    // 측정점이 없을 때 축 = 슬라이더 전체 범위 (500 kPa → 1/V ≈ 0.099 → 0.12). 측정점이 있으면 updatePlotAxes.
    const INVV_X_MIN = 0;
    const INVV_Y_MIN = 0;
    let INVV_X_MAX = 500, INVV_X_STEP = 100;
    let INVV_Y_MAX = 0.12, INVV_Y_STEP = 0.02;
    const INVV_P0V0 = 5065;   // P₀·V₀ = 101.3·50 → theoretical slope = 1/5065

    // 눈금 간격: 1·2·2.5·5 × 10ⁿ 가운데 눈금이 약 6개가 되는 값
    function niceStep(maxValue, targetTicks = 6) {
        const raw = maxValue / targetTicks;
        const mag = Math.pow(10, Math.floor(Math.log10(raw)));
        const norm = raw / mag;
        const f = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
        return f * mag;
    }
    function niceAxis(dataMax, floor) {
        const target = Math.max(floor, dataMax * 1.15);
        const step = niceStep(target);
        return { max: Math.ceil(target / step - 1e-9) * step, step };
    }
    function axisTicks(max, step) {
        const out = [];
        for (let i = 0; i * step <= max + step * 1e-6; i++) out.push(i * step);
        return out;
    }
    function tickLabel(v, step) {
        let d = 0;
        while (d < 4 && Math.abs(Math.round(step * Math.pow(10, d)) - step * Math.pow(10, d)) > 1e-9) d++;
        return v.toFixed(d);
    }
    function updatePlotAxes() {
        if (datapoints.length === 0) {
            PV_X_MAX = 80; PV_X_STEP = 10; PV_Y_MAX = 500; PV_Y_STEP = 100;
            INVV_X_MAX = 500; INVV_X_STEP = 100; INVV_Y_MAX = 0.12; INVV_Y_STEP = 0.02;
            return;
        }
        const vAxis = niceAxis(Math.max(...datapoints.map(d => d.V)), 10);
        const pAxis = niceAxis(Math.max(...datapoints.map(d => d.P)), 100);
        const invAxis = niceAxis(Math.max(...datapoints.map(d => 1 / d.V)), 0.02);
        PV_X_MAX = vAxis.max; PV_X_STEP = vAxis.step;
        PV_Y_MAX = pAxis.max; PV_Y_STEP = pAxis.step;
        INVV_X_MAX = pAxis.max; INVV_X_STEP = pAxis.step;
        INVV_Y_MAX = invAxis.max; INVV_Y_STEP = invAxis.step;
    }

    const invvX = (P) => PV_INNER_LEFT + (P - INVV_X_MIN) / (INVV_X_MAX - INVV_X_MIN) * (PV_INNER_RIGHT - PV_INNER_LEFT);
    const invvY = (invV) => PV_INNER_BOTTOM - (invV - INVV_Y_MIN) / (INVV_Y_MAX - INVV_Y_MIN) * (PV_INNER_BOTTOM - PV_INNER_TOP);

    let showInvVConnect = false;
    let showInvVTheory = false;

    const invvSketch = (p) => {
        p.setup = () => {
            p.createCanvas(PV_CANVAS_WIDTH, PV_CANVAS_HEIGHT);
            p.noLoop();
        };
        p.draw = () => {
            p.background(253);

            // Gridlines.
            p.stroke(230);
            p.strokeWeight(1);
            for (const v of axisTicks(INVV_X_MAX, INVV_X_STEP).slice(1)) {
                p.line(invvX(v), invvY(INVV_Y_MIN), invvX(v), invvY(INVV_Y_MAX));
            }
            for (const q of axisTicks(INVV_Y_MAX, INVV_Y_STEP).slice(1)) {
                p.line(invvX(INVV_X_MIN), invvY(q), invvX(INVV_X_MAX), invvY(q));
            }

            // Axes.
            p.stroke(80);
            p.strokeWeight(1);
            p.line(invvX(INVV_X_MIN), invvY(INVV_Y_MIN), invvX(INVV_X_MIN), invvY(INVV_Y_MAX));
            p.line(invvX(INVV_X_MIN), invvY(INVV_Y_MIN), invvX(INVV_X_MAX), invvY(INVV_Y_MIN));

            // Tick labels.
            p.noStroke();
            p.fill(120);
            p.textSize(10);
            p.textAlign(p.CENTER, p.TOP);
            for (const v of axisTicks(INVV_X_MAX, INVV_X_STEP)) p.text(tickLabel(v, INVV_X_STEP), invvX(v), invvY(INVV_Y_MIN) + 4);
            p.textAlign(p.RIGHT, p.CENTER);
            for (const q of axisTicks(INVV_Y_MAX, INVV_Y_STEP)) p.text(tickLabel(q, INVV_Y_STEP), invvX(INVV_X_MIN) - 5, invvY(q));

            // Axis titles.
            p.fill(80);
            p.textSize(11);
            p.textAlign(p.CENTER, p.CENTER);
            p.text("P (kPa)", (invvX(INVV_X_MIN) + invvX(INVV_X_MAX)) / 2, PV_CANVAS_HEIGHT - 14);
            p.push();
            p.translate(14, (invvY(INVV_Y_MIN) + invvY(INVV_Y_MAX)) / 2);
            p.rotate(-Math.PI / 2);
            p.text("1 / V (1/mL)", 0, 0);
            p.pop();

            if (datapoints.length === 0) {
                p.fill(160);
                p.textSize(12);
                p.textAlign(p.CENTER, p.CENTER);
                p.text("[기록] 버튼을 눌러\n측정점을 추가하세요",
                    (invvX(INVV_X_MIN) + invvX(INVV_X_MAX)) / 2,
                    (invvY(INVV_Y_MIN) + invvY(INVV_Y_MAX)) / 2);
                // Theory line still useful to show without data — draw it.
            }

            // Theoretical line: 1/V = P / k. k = 측정점 평균 P·V (2개 이상), 없으면 시뮬 기준
            // P₀V₀·T/T₀ — 이전엔 25 °C 값(5065) 고정이라 다른 온도·실센서에서 점들이 선과 어긋났음.
            if (showInvVTheory) {
                const k = datapoints.length >= 2
                    ? datapoints.reduce((s, d) => s + d.PV, 0) / datapoints.length
                    : INVV_P0V0 * getCurrentTempKelvin() / REFERENCE_TEMP_K;
                p.noFill();
                p.stroke(230, 100, 60, 150);
                p.strokeWeight(1);
                p.beginShape();
                const maxP_onScreen = Math.min(INVV_X_MAX, INVV_Y_MAX * k);
                for (let i = 0; i <= 100; i++) {
                    const P = INVV_X_MIN + (maxP_onScreen - INVV_X_MIN) * i / 100;
                    p.vertex(invvX(P), invvY(P / k));
                }
                p.endShape();
            }

            if (datapoints.length === 0) return;

            if (showInvVConnect && datapoints.length >= 2) {
                const sorted = [...datapoints].sort((a, b) => a.P - b.P);
                p.noFill();
                p.stroke(100);
                p.strokeWeight(1.5);
                p.beginShape();
                for (const d of sorted) p.vertex(invvX(d.P), invvY(1 / d.V));
                p.endShape();
            }

            // Scatter points.
            p.textSize(9);
            for (const d of datapoints) {
                const invV = 1 / d.V;
                const out = d.P < INVV_X_MIN || d.P > INVV_X_MAX || invV < INVV_Y_MIN || invV > INVV_Y_MAX;
                drawPlotPoint(p, invvX(clampNum(d.P, INVV_X_MIN, INVV_X_MAX)),
                              invvY(clampNum(invV, INVV_Y_MIN, INVV_Y_MAX)), d.id, out);
            }
        };
    };

    const invvP5Instance = new p5(invvSketch, document.getElementById("invv-plot-canvas-wrap"));

    // All four plot toggles require N ≥ 2 to be meaningful (connect lines
    // need 2 points, theory curves need 2 points for the PV curve's k
    // estimation / invV linearity check). Disable them until that threshold
    // and clear any stale checked state when dropping back below 2.
    function updateToggleAvailability() {
        const enough = datapoints.length >= 2;
        const ids = ["toggle-connect-line", "toggle-theory-curve", "toggle-invv-connect", "toggle-invv-theory"];
        for (const id of ids) {
            const cb = document.getElementById(id);
            cb.disabled = !enough;
            if (!enough && cb.checked) cb.checked = false;
        }
        if (!enough) {
            showConnectLine = false;
            showTheoryCurve = false;
            showInvVConnect = false;
            showInvVTheory = false;
        }
    }

    function redrawPVPlot() {
        updateToggleAvailability();
        updatePlotAxes();
        pvP5Instance.redraw();
        invvP5Instance.redraw();
    }

    document.getElementById("toggle-connect-line").addEventListener("change", (e) => {
        showConnectLine = e.target.checked;
        redrawPVPlot();
    });
    document.getElementById("toggle-theory-curve").addEventListener("change", (e) => {
        showTheoryCurve = e.target.checked;
        redrawPVPlot();
    });
    document.getElementById("toggle-invv-connect").addEventListener("change", (e) => {
        showInvVConnect = e.target.checked;
        invvP5Instance.redraw();
    });
    document.getElementById("toggle-invv-theory").addEventListener("change", (e) => {
        showInvVTheory = e.target.checked;
        invvP5Instance.redraw();
    });

    // Initial draw so the empty state message is visible before any event.
    redrawPVPlot();

    function renderTable() {
        tbody.innerHTML = datapoints.map(d => `
            <tr>
                <td>${d.id}</td>
                <td class="num">${d.P.toFixed(1)}</td>
                <td class="num">${d.V.toFixed(1)}</td>
                <td class="num pv">${d.PV.toFixed(1)}</td>
                <td class="num">${d.avgSpeed   ?? '—'}</td>
                <td class="num">${d.collisions ?? '—'}</td>
                <td><button class="btn-delete" data-id="${d.id}">×</button></td>
            </tr>
        `).join("");
        tbody.querySelectorAll(".btn-delete").forEach(btn => {
            btn.addEventListener("click", () => {
                const id = parseInt(btn.dataset.id, 10);
                datapoints = datapoints.filter(d => d.id !== id);
                measRevision++;
                renderTable();
                renderSummary();
                redrawPVPlot();
                updateExportButtonState();
                onDataChange && onDataChange();
            });
        });
    }

    function renderSummary() {
        if (datapoints.length < 2) {
            summary.textContent = "측정점을 2개 이상 기록하세요";
            return;
        }
        const meanPV = datapoints.reduce((s, d) => s + d.PV, 0) / datapoints.length;
        const maxDev = Math.max(...datapoints.map(d => Math.abs(d.PV - meanPV))) / meanPV * 100;
        summary.innerHTML =
            `측정점 <strong>${datapoints.length}개</strong>` +
            ` · 평균 P·V = <strong>${meanPV.toFixed(1)}</strong>` +
            ` · 편차 ±<strong>${maxDev.toFixed(1)}%</strong>`;
    }

    document.getElementById("btn-record").addEventListener("click", () => {
        // 버튼 상태와 같은 조건 (안정·데이터 수신·시뮬레이션 일시정지·연속 클릭)
        updateRecordButtonState();
        if (document.getElementById("btn-record").disabled) return;
        if (!isStabilized || !isSourceLive()) return;

        // 실센서 / 에뮬레이터 모드에서는 V 의 실제 출처가 주사기 눈금.
        // 첫 기록 또는 이전 기록과 V 가 사실상 동일한 경우(≈ 부피 미조정)
        // confirm 을 띄워 무의미 데이터 유입을 줄인다. Mock 모드는 면제.
        const mode = getCurrentMode();
        if (mode !== "mock") {
            const currentV = parseFloat(vInput.value);
            let prompt = null;
            if (!Number.isFinite(currentV)) {
                // 입력이 비어 있거나 파싱 실패 — 기록 자체를 막는다.
                window.alert("V(mL) 값이 비어있거나 잘못된 형식입니다. 주사기 눈금을 확인해 입력하세요.");
                vInput.focus();
                vInput.select();
                return;
            }
            if (lastRecordedV === null) {
                prompt = "📏 첫 측정입니다.\n\n"
                    + `현재 V 값(${currentV.toFixed(1)} mL)이 주사기 눈금과 일치하나요?\n`
                    + "맞으면 [확인], 수정하려면 [취소]를 눌러 입력하세요.";
            } else if (Math.abs(currentV - lastRecordedV) < 0.05) {
                prompt = "📏 V 값이 이전 기록("
                    + `${lastRecordedV.toFixed(1)} mL)과 같습니다.\n\n`
                    + "주사기 눈금을 확인하고 새 부피를 입력했나요?\n"
                    + "같은 부피에서 재측정이면 [확인], 아니면 [취소]를 눌러 입력하세요.";
            }
            if (prompt !== null) {
                const ok = window.confirm(prompt);
                if (!ok) {
                    vInput.focus();
                    vInput.select();
                    return;
                }
            }
        }

        setSessionStart();

        // P: 안정화 창(10 s) 평균. Smoothes sensor noise + guarantees the
        // pressure reading matches what the simulation settled on.
        const P = pHistory.reduce((s, v) => s + v, 0) / pHistory.length;

        // V: 실센서·에뮬레이터 모드 = 항상 학생이 입력한 주사기 눈금 (재측정 확인 후에도).
        //    (이전: 기록 후 studentEdited 가 풀리면 시뮬 박스 부피 = 센서 압력으로 역산한 이상기체
        //     예측값이 저장돼 P·V 가 자동으로 일정해지는 문제)
        // mock: 학생 입력 우선, 없으면 같은 창의 피스톤 위치 평균 (P 와 위상 일치).
        let V;
        if (mode !== "mock" || studentEdited) {
            V = parseFloat(vInput.value);
        } else {
            const avgWidth = widthHistory.reduce((s, v) => s + v, 0) / widthHistory.length;
            V = pixelsToML(avgWidth);
        }
        if (!Number.isFinite(V) || V <= 0) {
            window.alert("V(mL) 는 0 보다 큰 값이어야 합니다. 주사기 눈금을 확인해 입력하세요.");
            vInput.focus();
            vInput.select();
            return;
        }

        // 출처: 시뮬레이션 / 센서 (모드를 바꾸면 측정점을 지우므로 한 표에는 한 출처만 — 그래도 점마다 남김).
        // 센서 측정점: GDX-GP 는 온도를 재지 않음 → tempK null, 시뮬레이션 전용 값(평균 속력·충돌)도 null.
        const source = mode === "mock" ? "sim" : "sensor";
        const fromSim = source === "sim";
        datapoints.push({
            id: nextPointId++,
            P, V, PV: P * V,
            timestamp: Date.now(),
            source,
            tempK: fromSim ? getCurrentTempKelvin() : null,
            avgSpeed:   fromSim && getAvgSpeed         ? Math.round(getAvgSpeed())         : null,
            collisions: fromSim && getCollisionsPerSec ? Math.round(getCollisionsPerSec()) : null,
        });
        lastRecordAt = performance.now();
        measRevision++;
        renderTable();
        renderSummary();
        redrawPVPlot();
        updateExportButtonState();
        updateRecordButtonState();
        onDataChange && onDataChange();
        studentEdited = false;
        lastRecordedV = V;
    });

    document.getElementById("btn-clear-all").addEventListener("click", () => {
        const datapointsEmpty = datapoints.length === 0;
        const continuousEmpty = getContinuousBufferSize() === 0;
        if (datapointsEmpty && continuousEmpty) return;
        if (!window.confirm("측정점과 세션 로그, AI 튜터 대화를 모두 삭제합니다.\n(보관하려면 먼저 [측정점 CSV 저장]과 AI 튜터 창의 [💾 대화 저장])\n이미 다운로드한 파일은 영향 없습니다. 계속?")) return;
        datapoints = [];
        measRevision++;
        lastRecordedV = null;
        nextPointId = 1;          // 새 세션은 1번부터 (AI 튜터 맥락의 '1번, 2번…' 과 일치)
        clearContinuousBuffer();
        resetSession();
        renderTable();
        renderSummary();
        redrawPVPlot();
        updateExportButtonState();
        onDataChange && onDataChange();
        onResetAll && onResetAll();
    });

    const exportMeasBtn = document.getElementById("btn-export-measurements");
    const exportContBtn = document.getElementById("btn-export-continuous");

    function updateExportButtonState() {
        exportMeasBtn.disabled = datapoints.length === 0;
        exportMeasBtn.title = datapoints.length === 0 ? "측정점을 먼저 기록하세요" : "";
        const contSize = getContinuousBufferSize();
        exportContBtn.disabled = contSize === 0;
        exportContBtn.title = contSize === 0 ? "세션 시작 후 이용 가능" : "";
    }

    function exportMeasurementsCSV() {
        if (datapoints.length === 0) return;
        const sessionStart = getSessionStart();
        const sessionIso = sessionStart !== null ? new Date(sessionStart).toISOString() : "";
        // 출처 = 마지막 열 (증기 압력 CSV 와 같은 낱말). 센서 측정점의 평균속력·충돌·온도는 빈 칸 (재지 않는 값).
        const headers = ["번호", "압력_kPa", "부피_mL", "P·V", "평균속력_px_s", "충돌_per_s", "기록시각_ms", "세션시작시각_iso", "온도_K", "출처"];
        const rows = datapoints.map(d => [
            d.id,
            d.P.toFixed(1),
            d.V.toFixed(1),
            d.PV.toFixed(1),
            d.avgSpeed   ?? "",
            d.collisions ?? "",
            sessionStart !== null ? (d.timestamp - sessionStart) : "",
            sessionIso,
            d.tempK != null ? d.tempK.toFixed(2) : "",
            d.source === "sensor" ? "센서" : "시뮬레이션",
        ]);
        const filename = `boyle_measurements_${formatTimestampForFilename(new Date())}.csv`;
        downloadCSV(filename, headers, rows);
        exportedRevision = measRevision;
    }

    exportMeasBtn.addEventListener("click", exportMeasurementsCSV);
    exportContBtn.addEventListener("click", exportContinuousCSV);

    vInput.value = pixelsToML(getGasWidth()).toFixed(1);
    currentPEl.textContent = isSourceLive() ? getP().toFixed(1) : "—";

    setInterval(() => {
        // 센서 연결 전·끊긴 동안(데이터 없음): P 는 '—', 안정화 창에는 표본을 넣지 않고 비워 둠
        // (이전: 멈춘 마지막 값이 창을 채워 (재)연결 직후 [기록]이 바로 켜지고 끊기기 전 압력이 기록됐음)
        const live = isSourceLive();
        currentPEl.textContent = live ? getP().toFixed(1) : "—";
        // Mock 모드에서만 vInput 자동 채움. WS/Real 모드에서는 센서 압력이
        // 시뮬 박스 기하에 반영되므로, 그 값을 vInput 에 역산 넣으면
        // 학생이 이상기체 예측값으로 기록 → PV=const 가 동어반복이 되어
        // 실험이 아닌 시뮬 재생이 됨. 박스 애니메이션 자체는 유지
        // (미시-거시 대응 시각화 가치).
        if (!studentEdited && getCurrentMode() === "mock") {
            vInput.value = pixelsToML(getGasWidth()).toFixed(1);
        }
        if (live) {
            pushSampleHistory();
            isStabilized = checkStabilized();
        } else if (pHistory.length > 0 || isStabilized) {
            resetStabilizationWindow();
        }
        updateRecordButtonState();
        updateExportButtonState();
    }, 50);

    // === Dev helper: PV accuracy regression test ===
    // window.runPVAccuracyTest() from the browser console.
    async function runPVAccuracyTest() {
        const slider = document.getElementById("dev-pressure-range");
        const btn = document.getElementById("btn-record");
        if (!slider || !btn) {
            console.error("[PV test] Slider or record button not found");
            return;
        }

        const testPressures = [81, 100, 130, 160, 190, 220];
        const testIds = [];

        console.log(`[PV test] Starting. Test pressures: ${testPressures.join(", ")} kPa`);

        for (const p of testPressures) {
            slider.value = String(p);
            slider.dispatchEvent(new Event("input"));

            const t0 = Date.now();
            while (btn.disabled && (Date.now() - t0) < 10000) {
                await sleep(100);
            }
            if (btn.disabled) {
                console.error(`[PV test] Stabilization timeout at ${p} kPa`);
                return;
            }

            const beforeLen = datapoints.length;
            btn.click();
            await sleep(60);
            if (datapoints.length !== beforeLen + 1) {
                console.error(`[PV test] Record failed at ${p} kPa`);
                return;
            }
            const last = datapoints[datapoints.length - 1];
            testIds.push(last.id);
            console.log(
                `[PV test] slider=${p} kPa → ` +
                `P=${last.P.toFixed(2)}, V=${last.V.toFixed(2)}, PV=${last.PV.toFixed(1)}`
            );
        }

        const testData = datapoints.filter(d => testIds.includes(d.id));
        const meanPV = testData.reduce((s, d) => s + d.PV, 0) / testData.length;
        const maxDevPct = Math.max(...testData.map(d => Math.abs(d.PV - meanPV))) / meanPV * 100;

        console.log(`[PV test] Mean PV = ${meanPV.toFixed(1)} · max deviation = ${maxDevPct.toFixed(2)}%`);
        if (maxDevPct > 2) {
            console.error(`[PV test] FAIL — deviation exceeds 2% threshold`);
        } else {
            console.log(`[PV test] PASS — within 2%`);
        }
    }

    window.runPVAccuracyTest = runPVAccuracyTest;

    return {
        loadPracticePoints: (points) => {   // 검토용
            for (const p of points) datapoints.push({ id: nextPointId++, ...p });
            exportedRevision = ++measRevision;
            renderTable();
            renderSummary();
            redrawPVPlot();
            updateExportButtonState();
            onDataChange && onDataChange();
        },
        getStabilized: () => isStabilized,
        getMeasurementCount: () => datapoints.length,
        getDatapoints: () => datapoints.slice(),
        hasUnsavedMeasurements: () => datapoints.length > 0 && measRevision !== exportedRevision,
        clearMeasurements: () => {
            datapoints = [];
            measRevision++;
            lastRecordedV = null;
            nextPointId = 1;
            studentEdited = false;    // 온도 변경 전 입력한 V 가 새 온도 첫 측정에 몰래 쓰이지 않도록
            renderTable();
            renderSummary();
            redrawPVPlot();
            updateExportButtonState();
            onDataChange && onDataChange();
        },
        // 센서 연결·끊김 때 (boyle-app.js) — 이전 연결의 표본으로 안정 판정하지 않게
        resetStabilization: () => {
            resetStabilizationWindow();
            updateRecordButtonState();
        },
        // 모드를 바꾼 뒤 (initSensorPanel 훅 → boyle-app.js) — 이전 모드에서 입력한 V·직전 V·안정화 창을 정리.
        // 시뮬레이션이면 V 를 피스톤 위치로 다시 채움 (이전: 센서 모드에서 입력한 V 가 고정돼 엉뚱한 P·V 기록)
        onModeChanged: (mode) => {
            studentEdited = false;
            lastRecordedV = null;     // 센서 모드 첫 기록의 '첫 측정' 확인 창이 다시 뜨게
            lastRecordAt = -Infinity;
            resetStabilizationWindow();
            vInput.value = mode === "mock" ? pixelsToML(getGasWidth()).toFixed(1) : "";
            currentPEl.textContent = isSourceLive() ? getP().toFixed(1) : "—";
            updateRecordButtonState();
        },
    };
}

function createTemperatureControl({
    getCurrentCelsius, getMeasurementCount, getContinuousBufferSize, onCommit,
}) {
    const container = document.createElement("div");
    container.id = "temperature-control";
    container.innerHTML = `
        <span class="temp-label">온도:</span>
        <div class="temp-presets">
            <button data-celsius="0">0°C</button>
            <button data-celsius="25">25°C</button>
            <button data-celsius="50">50°C</button>
            <button data-celsius="77">77°C</button>
        </div>
        <div class="temp-custom">
            <input type="number" id="temp-custom-input" min="0" max="77" step="1" placeholder="°C">
            <button id="btn-temp-set" disabled>설정</button>
        </div>
        <span class="temp-current">현재: <strong id="temp-current-celsius">—</strong>°C / <strong id="temp-current-kelvin">—</strong>K</span>
        <span class="temp-feedback" id="temp-feedback"></span>
    `;
    document.querySelector(".control-row-temperature").appendChild(container);

    const customInput = document.getElementById("temp-custom-input");
    const setBtn = document.getElementById("btn-temp-set");
    const currCelEl = document.getElementById("temp-current-celsius");
    const currKelEl = document.getElementById("temp-current-kelvin");
    const feedbackEl = document.getElementById("temp-feedback");
    const presetBtns = container.querySelectorAll(".temp-presets button");

    function refreshCurrentDisplay() {
        const c = getCurrentCelsius();
        currCelEl.textContent = c.toFixed(0);
        currKelEl.textContent = (c + 273.15).toFixed(0);
        presetBtns.forEach(btn => {
            const preset = parseFloat(btn.dataset.celsius);
            btn.classList.toggle("active", Math.abs(preset - c) < 0.5);
        });
    }

    function validateCustom() {
        const val = parseFloat(customInput.value);
        const empty = customInput.value === "";
        const valid = !isNaN(val) && val >= 0 && val <= 77;
        customInput.classList.toggle("invalid", !empty && !valid);
        setBtn.disabled = !valid;
        return valid ? val : null;
    }

    let feedbackTimer = null;
    function showFeedback(celsius) {
        const k = celsius + 273.15;
        feedbackEl.textContent = `온도 설정: ${celsius.toFixed(0)}°C (${k.toFixed(0)}K)`;
        feedbackEl.classList.add("visible");
        clearTimeout(feedbackTimer);
        feedbackTimer = setTimeout(() => feedbackEl.classList.remove("visible"), 2000);
    }

    function requestChange(newCelsius) {
        const current = getCurrentCelsius();
        if (Math.abs(newCelsius - current) < 0.1) return;

        const mCount = getMeasurementCount();
        const contSize = getContinuousBufferSize();
        // 온도 변경 시 AI 튜터 대화도 초기화되므로 (analysisApi.clear) 대화만 있어도 확인
        const hasChat = Object.values(window.PchemBoyleTutor?.getConversations?.() || {})
            .some(c => c.messages?.length > 0);
        const hasData = mCount > 0 || contSize > 0 || hasChat;

        if (hasData) {
            const msg =
                `온도를 ${current.toFixed(0)}°C에서 ${newCelsius.toFixed(0)}°C로 변경합니다.\n` +
                `기존 측정점 ${mCount}개, 세션 로그, AI 튜터 대화가 삭제됩니다.\n` +
                `(보관하려면 먼저 [측정점 CSV 저장]과 AI 튜터 창의 [💾 대화 저장])\n` +
                `이미 저장한 CSV 파일은 영향 없습니다.\n계속하시겠습니까?`;
            if (!window.confirm(msg)) return;
        }

        onCommit(newCelsius);
        refreshCurrentDisplay();
        showFeedback(newCelsius);
    }

    presetBtns.forEach(btn => {
        btn.addEventListener("click", () => {
            requestChange(parseFloat(btn.dataset.celsius));
        });
    });

    customInput.addEventListener("input", validateCustom);
    customInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            const val = validateCustom();
            if (val !== null) setBtn.click();
        }
    });

    setBtn.addEventListener("click", () => {
        const val = validateCustom();
        if (val === null) return;
        requestChange(val);
        customInput.value = "";
        validateCustom();
    });

    refreshCurrentDisplay();
}

function createAnalysisPanel({
    getDatapoints,
    getCurrentTempCelsius,
    getCurrentTempKelvin,
    getSessionStart,
    getCurrentMode = () => "mock",   // "mock" | "ws" | "real" | "vernier"
}) {
    const section = document.getElementById("section-analysis");
    section.innerHTML = `
        <h2>📊 실험 분석</h2>
        <div class="analysis-summary">
            <h3>이번 세션 요약</h3>
            <dl>
                <dt>온도</dt>           <dd><span id="analysis-temp">—</span></dd>
                <dt>측정점 개수</dt>      <dd><span id="analysis-count">—</span></dd>
                <dt>평균 P·V</dt>         <dd><span id="analysis-meanpv">—</span></dd>
                <dt>최대 편차</dt>        <dd><span id="analysis-maxdev">—</span></dd>
                <dt>P·V 표준편차 (σ)</dt>  <dd><span id="analysis-sigma">—</span></dd>
                <dt>P·V 범위</dt>          <dd><span id="analysis-pvrange">—</span></dd>
                <dt>ln-ln 회귀 (이상기체 = −1)</dt> <dd><span id="analysis-lnln">—</span></dd>
                <dt>기록 소요 시간</dt>    <dd><span id="analysis-duration">—</span></dd>
            </dl>
        </div>
        <div class="analysis-verification">
            <h3>🔬 보일 법칙 검증</h3>
            <p class="verdict" id="analysis-verdict">—</p>
            <div class="charts-row">
                <div class="chart-wrap">
                    <div id="pv-scatter-chart" class="analysis-chart"></div>
                </div>
                <div class="chart-wrap">
                    <div id="speed-chart" class="analysis-chart"></div>
                </div>
                <div class="chart-wrap">
                    <div id="collision-chart" class="analysis-chart"></div>
                </div>
            </div>
        </div>
        <div class="report-btn-wrap">
            <button id="btn-generate-report" disabled
                    title="Q1, Q2, Q3 탐구를 모두 진행한 후 활성화됩니다">📄 탐구 보고서 초안 생성</button>
            <button id="btn-download-conversations"
                    title="Q1~Q4 및 자유 대화 전체를 txt로 저장">💬 대화 내려받기</button>
        </div>
    `;

    const MIN_DATAPOINTS = 3;

    // === AI tutor constants ===
    // sessionStorage 읽기 = tutor.js tutorStorageGet (모든 페이지에서 ui.js 보다 먼저 로드) — 사이트 데이터 저장이 막혀 접근만으로
    // SecurityError 가 나도 null (이전: 보일 초기화가 이 패널에서 멈췄음). 토큰·비용 합계와 #tokens-used·#cost-estimate 표시는
    // createTutor 한 곳 (2026-11-27 까지 이 패널에 두 번째 합계 addTokens·updateUsageDisplay 와 safeSessionGet 이 있었음)
    const SESSION_KEY_API = "pchem_api_key";
    const SESSION_KEY_LEVEL = "pchem_ai_level";
    const SESSION_KEY_MODEL = "pchem_ai_model";

    const LEVEL_GUIDES = {
        elem: "초등학생. 기체 입자를 공이나 구슬에 비유해서 설명. 수식 없이 직관적 이미지로만. 매우 친근하고 쉬운 단어 사용. 학생이 해 본 것(고른 측정점, 떠올린 생각)을 구체적으로 짚어 인정하되 '잘했어요' 같은 평가·과찬은 쓰지 않음.",
        middle: "중학교 2-3학년 학생. 입자 운동으로 기체의 압력과 부피 관계를 설명할 수 있으나 수식은 거의 쓰지 않음. 친근한 톤, 어려운 용어는 설명을 붙임.",
        high: "고등학교 학생. 기체의 압력·부피·온도·몰수 관계(이상 기체 방정식 PV = nRT)를 다룰 수 있음. 기체 분자 운동은 정성적으로 설명. 과학적 엄밀성은 지키되 학생 사고를 존중.",
        univ: "대학교 일반화학/물리화학 초기 학생. 맥스웰-볼츠만 분포, 반데르발스 방정식 수준 개념 사용 가능.",
    };

    const QUESTION_FOCUS = {
        elem: {
            1: "입자를 공이나 구슬에 비유해서 '공이 벽을 때리는 힘'으로 압력을 설명하도록 유도. 학생이 직관적 이미지를 떠올리면 충분.",
            2: "입자들이 너무 가까워지면 '서로 부딪혀서 밀어낸다'는 감각적 이해 유도. 숫자나 수식 없이.",
            3: "학생이 제안한 조건을 그대로 인용해 인정하고 '그러면 어떻게 될 것 같아요?'로 자연스럽게 확장. 온도·크기 변화 등 직관적 방향 제시.",
            4: "학생의 실제 측정 데이터에서 흥미로운 패턴을 발견해 초등학생이 이해할 수 있는 쉬운 탐구 질문 1개 생성. 공이나 구슬 비유 활용.",
        },
        middle: {
            1: "거시 관찰(P·V 일정)을 미시 메커니즘(입자 운동)으로 설명하도록 유도. 학생 답변이 피상적이면 '같은 넓이의 벽에 부딪히는 빈도(온도가 같으면 한 번의 세기는 그대로)'와 '부피 변화의 관계' 방향으로 확장.",
            2: "관찰한 규칙을 극단 조건에 외삽하도록 유도. 학생이 단순 계산만 했으면 '모델의 한계'로 사고 확장 유도.",
            3: "학생이 제안한 조건의 과학적 의미를 확장. 샤를 법칙, 게이뤼삭 법칙 등 관련 개념 자연스럽게 소개 가능.",
            4: "학생의 실제 측정 데이터에서 흥미로운 패턴·이상값을 발견해 구체적인 탐구 질문 1개 생성. 데이터 숫자 반드시 인용.",
        },
        high: {
            1: "입자 충돌 빈도와 압력의 관계를 정성적으로 설명하도록 유도. 부피 변화 → 충돌 빈도 변화 → 압력 변화 연결고리 완성 목표.",
            2: "이상기체와 실제 기체의 차이(분자 간 인력·척력)를 정성적으로 이해하도록 유도. 반데르발스 언급은 가능하나 수식 강요 금지. 이 실험의 압력 범위(대기압의 약 2배 이하)에서는 그 차이가 측정 오차보다 훨씬 작으므로, 학생이 자기 측정값의 차이를 분자 간 힘 탓으로 돌리면 실험 요인(연결관 속 공기, 새는 공기, 온도 변화)과 구분하도록 질문.",
            3: "학생이 제안한 조건의 과학적 의미를 확장. 샤를 법칙·이상기체 법칙과 연결. 실험 설계의 변수 통제 관점도 자연스럽게 소개.",
            4: "학생의 실제 측정 데이터에서 흥미로운 패턴·이상값을 발견해 고등학생 수준의 탐구 질문 1개 생성. 법칙 이름·기대 결과 없이 측정 숫자의 패턴(측정점 번호와 값)만 보여 주기.",
        },
        univ: {
            1: "맥스웰-볼츠만 분포와 압력의 미시적 정의를 연결해서 설명하도록 유도. 등온 조건에서 분포 불변 → 평균 운동에너지 불변 연결.",
            2: "반데르발스 방정식의 보정 항(a, b)의 물리적 의미와 고압·저온에서의 편차를 정량적으로 이해하도록 유도.",
            3: "학생이 제안한 조건을 PV=nRT 통합 관점으로 확장. 실험 설계의 엄밀성, 오차 분석, 다른 상태방정식 비교 등으로 심화.",
            4: "학생의 실제 측정 데이터에서 흥미로운 패턴·이상값을 발견해 대학생 수준의 탐구 질문 1개 생성. 통계역학적 관점 포함 가능.",
        },
    };

    const QUESTION_TEXT = {
        elem: {
            1: "압력을 높이면 부피가 줄었어요. 용기 안 입자들이 어떻게 움직이고 있을지 상상해보세요.",
            2: "압력을 훨씬 더 올리면 어떻게 될까요? 입자들이 너무 꽉 차면 무슨 일이 생길 것 같아요?",
            3: "다음에 이 실험을 다시 한다면 뭘 바꿔보고 싶나요?",
            4: "📊 [질문 생성] 버튼을 눌러 내 데이터에 맞는 탐구 질문을 받아보세요.",
        },
        middle: {
            1: "측정점마다 P·V 값이 거의 일정하게 나왔습니다. 이런 관계가 성립하는 이유를 기체 입자가 벽에 부딪히는 것과 연결해서 설명해보세요.",
            2: "실험에서는 처음 부피의 절반까지만 누릅니다. 실제로 누르지 말고 생각으로만, 압력을 그보다 훨씬 크게 올린다면 부피는 어떻게 될지 예측해보세요. 이런 극단적 조건에서도 같은 규칙이 성립할까요? 그 이유는?",
            3: "다음 실험에서 바꿔보고 싶은 조건이 있다면 무엇인가요?",
            4: "📊 [질문 생성] 버튼을 눌러 내 데이터에 맞는 탐구 질문을 받아보세요.",
        },
        high: {
            1: "부피가 절반으로 줄면 입자들이 벽에 부딪히는 빈도는 어떻게 변할까요? 그게 압력과 어떻게 연결되는지 설명해보세요.",
            2: "고압 조건에서 실제 기체는 보일 법칙에서 벗어날 수 있어요. 분자 간 힘과 연결해서 그 이유를 생각해보세요.",
            3: "다음 실험에서 바꿔보고 싶은 조건이 있다면 무엇인가요?",
            4: "📊 [질문 생성] 버튼을 눌러 내 데이터에 맞는 탐구 질문을 받아보세요.",
        },
        univ: {
            1: "맥스웰-볼츠만 분포에서 온도가 일정할 때 부피 변화가 압력에 미치는 영향을 설명해보세요.",
            2: "반데르발스 방정식 관점에서 고압·저온 조건의 이상기체 편차를 설명해보세요.",
            3: "다음 실험에서 바꿔보고 싶은 조건이 있다면 무엇인가요?",
            4: "📊 [질문 생성] 버튼을 눌러 내 데이터에 맞는 탐구 질문을 받아보세요.",
        },
    };

    function formatDuration(ms) {
        const totalSec = Math.floor(ms / 1000);
        if (totalSec < 60) return `${totalSec}초`;
        const minutes = Math.floor(totalSec / 60);
        const secs = totalSec % 60;
        return `${minutes}분 ${secs}초`;
    }

    function computeVerdict(maxDevPct) {
        if (maxDevPct <= 2) {
            return { cls: "good", text: `✓ 보일 법칙 성립 (편차 ${maxDevPct.toFixed(1)}%, 훌륭한 측정)` };
        } else if (maxDevPct <= 5) {
            return { cls: "good", text: `✓ 보일 법칙 성립 (편차 ${maxDevPct.toFixed(1)}%, 적절한 측정)` };
        } else if (maxDevPct <= 10) {
            return { cls: "warn", text: `△ 부분적으로 성립 (편차 ${maxDevPct.toFixed(1)}%, 일부 측정점 재검토 필요)` };
        } else {
            return { cls: "bad", text: `✗ 편차 큼 (편차 ${maxDevPct.toFixed(1)}%, 안정화 대기 후 재측정 권장)` };
        }
    }

    // SVG chart helpers (inline, no external lib).
    // CHART_W/H are viewBox dimensions; SVG is width="100%" so it scales.
    const CHART_W = 400, CHART_H = 180;
    const CHART_PAD = { top: 20, right: 20, bottom: 40, left: 55 };

    function renderPVScatterChart(data) {
        const container = document.getElementById("pv-scatter-chart");
        if (!container) return;
        const innerW = CHART_W - CHART_PAD.left - CHART_PAD.right;
        const innerH = CHART_H - CHART_PAD.top - CHART_PAD.bottom;
        const x0 = CHART_PAD.left, y0 = CHART_PAD.top;
        const xEnd = x0 + innerW, yEnd = y0 + innerH;

        if (data.length === 0) {
            container.innerHTML = `<svg viewBox="0 0 ${CHART_W} ${CHART_H}" width="100%" height="${CHART_H}"><text x="${CHART_W/2}" y="${CHART_H/2}" text-anchor="middle" fill="#888" font-size="11">측정점을 기록해주세요</text></svg>`;
            return;
        }

        const Vs = data.map(d => d.V);
        const Ps = data.map(d => d.P);
        const vMin = Math.min(...Vs) * 0.9;
        const vMax = Math.max(...Vs) * 1.1;
        const pMin = Math.min(...Ps) * 0.9;
        const pMax = Math.max(...Ps) * 1.1;
        const xScale = v => x0 + ((v - vMin) / (vMax - vMin || 1)) * innerW;
        const yScale = p => yEnd - ((p - pMin) / (pMax - pMin || 1)) * innerH;

        const meanPV = data.reduce((s, d) => s + d.PV, 0) / data.length;
        const curvePoints = [];
        for (let i = 0; i <= 50; i++) {
            const v = vMin + (vMax - vMin) * (i / 50);
            const p = meanPV / v;
            if (p >= pMin && p <= pMax) curvePoints.push(`${xScale(v).toFixed(1)},${yScale(p).toFixed(1)}`);
        }
        const curvePath = curvePoints.length > 1
            ? `<polyline points="${curvePoints.join(" ")}" stroke="#aaa" stroke-dasharray="4,3" fill="none" stroke-width="1.5"/>`
            : "";

        const points = data.map(d => {
            const cx = xScale(d.V).toFixed(1), cy = yScale(d.P).toFixed(1);
            return `<circle cx="${cx}" cy="${cy}" r="5" fill="#4a90d9" stroke="#fff" stroke-width="1"><title>P=${d.P.toFixed(1)}kPa, V=${d.V.toFixed(1)}mL, P·V=${d.PV.toFixed(0)}</title></circle>`;
        }).join("");

        const ticks = 5;
        const xTicks = Array.from({ length: ticks + 1 }, (_, i) => {
            const v = vMin + (vMax - vMin) * (i / ticks);
            const x = xScale(v).toFixed(1);
            return `<line x1="${x}" y1="${yEnd}" x2="${x}" y2="${yEnd + 4}" stroke="#666"/><text x="${x}" y="${yEnd + 16}" text-anchor="middle" fill="#555" font-size="10">${v.toFixed(0)}</text>`;
        }).join("");
        const yTicks = Array.from({ length: ticks + 1 }, (_, i) => {
            const p = pMin + (pMax - pMin) * (i / ticks);
            const y = yScale(p).toFixed(1);
            return `<line x1="${x0 - 4}" y1="${y}" x2="${x0}" y2="${y}" stroke="#666"/><text x="${x0 - 8}" y="${(parseFloat(y) + 3).toFixed(1)}" text-anchor="end" fill="#555" font-size="10">${p.toFixed(0)}</text>`;
        }).join("");

        container.innerHTML = `
            <svg viewBox="0 0 ${CHART_W} ${CHART_H}" width="100%" height="${CHART_H}">
                <line x1="${x0}" y1="${y0}" x2="${x0}" y2="${yEnd}" stroke="#666"/>
                <line x1="${x0}" y1="${yEnd}" x2="${xEnd}" y2="${yEnd}" stroke="#666"/>
                ${xTicks}${yTicks}
                <text x="${x0 + innerW / 2}" y="${CHART_H - 5}" text-anchor="middle" fill="#333" font-size="11">V (mL)</text>
                <text x="12" y="${y0 + innerH / 2}" text-anchor="middle" fill="#333" font-size="11" transform="rotate(-90 12 ${y0 + innerH / 2})">P (kPa)</text>
                ${curvePath}${points}
                <text x="${xEnd - 4}" y="${y0 + 10}" text-anchor="end" fill="#555" font-size="10">● 측정값   — 이론 (P·V=일정)</text>
            </svg>
        `;
    }

    // 평균 속력·충돌은 시뮬레이션 화면 값 — 센서 측정점에는 기록하지 않음 (빈 값)
    function simOnlyMessage(data) {
        return data.some(d => d.source === "sensor")
            ? "센서 측정점에는 없는 값입니다 (시뮬레이션에서만 기록)"
            : "측정점이 부족합니다";
    }

    function renderSpeedChart(data) {
        const container = document.getElementById("speed-chart");
        if (!container) return;
        const innerW = CHART_W - CHART_PAD.left - CHART_PAD.right;
        const innerH = CHART_H - CHART_PAD.top - CHART_PAD.bottom;
        const x0 = CHART_PAD.left, y0 = CHART_PAD.top;
        const xEnd = x0 + innerW, yEnd = y0 + innerH;

        const valid = data.filter(d => d.avgSpeed !== null && d.avgSpeed !== undefined);
        if (valid.length < 2) {
            container.innerHTML = `<svg viewBox="0 0 ${CHART_W} ${CHART_H}" width="100%" height="${CHART_H}"><text x="${CHART_W/2}" y="${CHART_H/2}" text-anchor="middle" fill="#888" font-size="11">${simOnlyMessage(data)}</text></svg>`;
            return;
        }

        const Ps = valid.map(d => d.P);
        const Ss = valid.map(d => d.avgSpeed);
        const pMin = Math.min(...Ps) * 0.95;
        const pMax = Math.max(...Ps) * 1.05;
        const sMin = Math.min(...Ss) * 0.9;
        const sMax = Math.max(...Ss) * 1.1;
        const xScale = p => x0 + ((p - pMin) / (pMax - pMin || 1)) * innerW;
        const yScale = s => yEnd - ((s - sMin) / (sMax - sMin || 1)) * innerH;

        const meanSpeed = Ss.reduce((a, b) => a + b, 0) / Ss.length;
        const meanY = yScale(meanSpeed).toFixed(1);
        const meanLine = `<line x1="${x0}" y1="${meanY}" x2="${xEnd}" y2="${meanY}" stroke="#aaa" stroke-dasharray="4,3" stroke-width="1.5"/>`;

        const points = valid.map(d => {
            const cx = xScale(d.P).toFixed(1), cy = yScale(d.avgSpeed).toFixed(1);
            return `<circle cx="${cx}" cy="${cy}" r="5" fill="#e67e22" stroke="#fff" stroke-width="1"><title>P=${d.P.toFixed(1)}kPa, v̄=${d.avgSpeed}px/s</title></circle>`;
        }).join("");

        const ticks = 5;
        const xTicks = Array.from({ length: ticks + 1 }, (_, i) => {
            const p = pMin + (pMax - pMin) * (i / ticks);
            const x = xScale(p).toFixed(1);
            return `<line x1="${x}" y1="${yEnd}" x2="${x}" y2="${yEnd + 4}" stroke="#666"/><text x="${x}" y="${yEnd + 16}" text-anchor="middle" fill="#555" font-size="10">${p.toFixed(0)}</text>`;
        }).join("");
        const yTicks = Array.from({ length: ticks + 1 }, (_, i) => {
            const s = sMin + (sMax - sMin) * (i / ticks);
            const y = yScale(s).toFixed(1);
            return `<line x1="${x0 - 4}" y1="${y}" x2="${x0}" y2="${y}" stroke="#666"/><text x="${x0 - 8}" y="${(parseFloat(y) + 3).toFixed(1)}" text-anchor="end" fill="#555" font-size="10">${s.toFixed(0)}</text>`;
        }).join("");

        container.innerHTML = `
            <svg viewBox="0 0 ${CHART_W} ${CHART_H}" width="100%" height="${CHART_H}">
                <line x1="${x0}" y1="${y0}" x2="${x0}" y2="${yEnd}" stroke="#666"/>
                <line x1="${x0}" y1="${yEnd}" x2="${xEnd}" y2="${yEnd}" stroke="#666"/>
                ${xTicks}${yTicks}
                <text x="${x0 + innerW / 2}" y="${CHART_H - 5}" text-anchor="middle" fill="#333" font-size="11">P (kPa)</text>
                <text x="12" y="${y0 + innerH / 2}" text-anchor="middle" fill="#333" font-size="11" transform="rotate(-90 12 ${y0 + innerH / 2})">v̄ (px/s)</text>
                ${meanLine}${points}
                <text x="${xEnd - 4}" y="${y0 + 10}" text-anchor="end" fill="#555" font-size="10">● 측정점   — 평균 (${meanSpeed.toFixed(0)})</text>
            </svg>
        `;
    }

    function renderCollisionChart(data) {
        const container = document.getElementById("collision-chart");
        if (!container) return;
        const innerW = CHART_W - CHART_PAD.left - CHART_PAD.right;
        const innerH = CHART_H - CHART_PAD.top - CHART_PAD.bottom;
        const x0 = CHART_PAD.left, y0 = CHART_PAD.top;
        const xEnd = x0 + innerW, yEnd = y0 + innerH;

        const valid = data.filter(d => d.collisions !== null && d.collisions !== undefined);
        if (valid.length < 2) {
            container.innerHTML = `<svg viewBox="0 0 ${CHART_W} ${CHART_H}" width="100%" height="${CHART_H}"><text x="${CHART_W/2}" y="${CHART_H/2}" text-anchor="middle" fill="#888" font-size="11">${simOnlyMessage(data)}</text></svg>`;
            return;
        }

        const Ps = valid.map(d => d.P);
        const Cs = valid.map(d => d.collisions);
        const pMin = Math.min(...Ps) * 0.95;
        const pMax = Math.max(...Ps) * 1.05;
        // Theory: collisions ∝ P anchored at the first valid datapoint.
        const p0 = valid[0].P, c0 = valid[0].collisions;
        const ratio = c0 / p0;
        const theoryAt = p => ratio * p;
        const cMin = Math.min(...Cs, theoryAt(pMin)) * 0.9;
        const cMax = Math.max(...Cs, theoryAt(pMax)) * 1.1;
        const xScale = p => x0 + ((p - pMin) / (pMax - pMin || 1)) * innerW;
        const yScale = c => yEnd - ((c - cMin) / (cMax - cMin || 1)) * innerH;

        const theoryLine = `<line x1="${xScale(pMin).toFixed(1)}" y1="${yScale(theoryAt(pMin)).toFixed(1)}" x2="${xScale(pMax).toFixed(1)}" y2="${yScale(theoryAt(pMax)).toFixed(1)}" stroke="#aaa" stroke-dasharray="4,3" stroke-width="1.5"/>`;

        const points = valid.map(d => {
            const cx = xScale(d.P).toFixed(1), cy = yScale(d.collisions).toFixed(1);
            return `<circle cx="${cx}" cy="${cy}" r="5" fill="#8e44ad" stroke="#fff" stroke-width="1"><title>P=${d.P.toFixed(1)}kPa, 충돌=${d.collisions}/s</title></circle>`;
        }).join("");

        const ticks = 5;
        const xTicks = Array.from({ length: ticks + 1 }, (_, i) => {
            const p = pMin + (pMax - pMin) * (i / ticks);
            const x = xScale(p).toFixed(1);
            return `<line x1="${x}" y1="${yEnd}" x2="${x}" y2="${yEnd + 4}" stroke="#666"/><text x="${x}" y="${yEnd + 16}" text-anchor="middle" fill="#555" font-size="10">${p.toFixed(0)}</text>`;
        }).join("");
        const yTicks = Array.from({ length: ticks + 1 }, (_, i) => {
            const c = cMin + (cMax - cMin) * (i / ticks);
            const y = yScale(c).toFixed(1);
            return `<line x1="${x0 - 4}" y1="${y}" x2="${x0}" y2="${y}" stroke="#666"/><text x="${x0 - 8}" y="${(parseFloat(y) + 3).toFixed(1)}" text-anchor="end" fill="#555" font-size="10">${c.toFixed(0)}</text>`;
        }).join("");

        container.innerHTML = `
            <svg viewBox="0 0 ${CHART_W} ${CHART_H}" width="100%" height="${CHART_H}">
                <line x1="${x0}" y1="${y0}" x2="${x0}" y2="${yEnd}" stroke="#666"/>
                <line x1="${x0}" y1="${yEnd}" x2="${xEnd}" y2="${yEnd}" stroke="#666"/>
                ${xTicks}${yTicks}
                <text x="${x0 + innerW / 2}" y="${CHART_H - 5}" text-anchor="middle" fill="#333" font-size="11">P (kPa)</text>
                <text x="12" y="${y0 + innerH / 2}" text-anchor="middle" fill="#333" font-size="11" transform="rotate(-90 12 ${y0 + innerH / 2})">충돌/s</text>
                ${theoryLine}${points}
                <text x="${xEnd - 4}" y="${y0 + 10}" text-anchor="end" fill="#555" font-size="10">● 측정점   — 이론 (충돌 ∝ P)</text>
            </svg>
        `;
    }

    function refresh() {
        const data = getDatapoints();
        if (typeof updateTabAvailability === "function") {
            // 튜터 쪽 오류(예: 사이트 데이터 저장이 막혀 sessionStorage 접근 실패)가 측정·분석 화면 초기화를 멈추지 않게
            try { updateTabAvailability(data.length); } catch (e) { console.warn("[analysis] 튜터 탭 갱신 실패:", e); }
        }
        if (data.length < MIN_DATAPOINTS) {
            section.classList.add("hidden");
            return;
        }
        section.classList.remove("hidden");
        // ai-tutor.js 전역 함수 (보일 페이지만 불러옴)
        if (typeof updateReportButtonState === "function") updateReportButtonState();

        const meanPV = data.reduce((s, d) => s + d.PV, 0) / data.length;
        const maxDevPct = Math.max(...data.map(d => Math.abs(d.PV - meanPV))) / meanPV * 100;
        const durationMs = data[data.length - 1].timestamp - data[0].timestamp;

        // 통계 — σ_PV / min·max / ln-ln 회귀 (이상기체 P·V=k → ln P = -ln V + ln k, slope = -1)
        const variancePV = data.reduce((s, d) => s + (d.PV - meanPV) ** 2, 0) / data.length;
        const sigmaPV = Math.sqrt(variancePV);
        const sigmaPctPV = (sigmaPV / meanPV) * 100;
        const minPV = Math.min(...data.map(d => d.PV));
        const maxPV = Math.max(...data.map(d => d.PV));
        // ln-ln 선형 회귀 (least squares) — x=ln V, y=ln P
        const xs = data.map(d => Math.log(d.V));
        const ys = data.map(d => Math.log(d.P));
        const n = data.length;
        const meanX = xs.reduce((s, x) => s + x, 0) / n;
        const meanY = ys.reduce((s, y) => s + y, 0) / n;
        let sxy = 0, sxx = 0, syy = 0;
        for (let i = 0; i < n; i++) {
            const dx = xs[i] - meanX;
            const dy = ys[i] - meanY;
            sxy += dx * dy;
            sxx += dx * dx;
            syy += dy * dy;
        }
        const slope = sxx > 0 ? sxy / sxx : 0;
        const r2 = (sxx > 0 && syy > 0) ? (sxy * sxy) / (sxx * syy) : 0;

        const celsius = getCurrentTempCelsius();
        const kelvin = getCurrentTempKelvin();

        // 센서 측정점 = GDX-GP 는 온도를 재지 않음 (화면의 온도 조절은 시뮬레이션 설정)
        document.getElementById("analysis-temp").textContent = data.some(d => d.source === "sensor")
            ? "측정 안 함 (센서는 압력만 잽니다)"
            : `${celsius.toFixed(0)}°C (${kelvin.toFixed(0)} K)`;
        document.getElementById("analysis-count").textContent = `${data.length}개`;
        document.getElementById("analysis-meanpv").textContent =
            `${meanPV.toFixed(1)} kPa·mL`;
        document.getElementById("analysis-maxdev").textContent =
            `±${maxDevPct.toFixed(1)}%`;
        document.getElementById("analysis-sigma").textContent =
            `${sigmaPV.toFixed(1)} kPa·mL (${sigmaPctPV.toFixed(2)}%)`;
        document.getElementById("analysis-pvrange").textContent =
            `${minPV.toFixed(1)} ~ ${maxPV.toFixed(1)} kPa·mL`;
        document.getElementById("analysis-lnln").textContent =
            `slope = ${slope.toFixed(3)}, R² = ${r2.toFixed(4)}`;
        document.getElementById("analysis-duration").textContent =
            formatDuration(durationMs);

        const verdictEl = document.getElementById("analysis-verdict");
        verdictEl.classList.remove("good", "warn", "bad");
        const { cls, text } = computeVerdict(maxDevPct);
        verdictEl.classList.add(cls);
        verdictEl.textContent = text;

        renderPVScatterChart(data);
        renderSpeedChart(data);
        renderCollisionChart(data);
    }

    // === AI tutor helpers ===

    function loadAISettings() {
        const storedLevel = tutorStorageGet(SESSION_KEY_LEVEL);
        if (storedLevel) document.getElementById("ai-student-level").value = storedLevel;
        const storedModel = tutorStorageGet(SESSION_KEY_MODEL);
        if (storedModel) document.getElementById("ai-model").value = storedModel;
    }

    function buildDataContext() {
        const data = getDatapoints();
        const mean = data.reduce((s, d) => s + d.PV, 0) / data.length;
        const maxDevPct = Math.max(...data.map(d => Math.abs(d.PV - mean))) / mean * 100;
        // 센서 데이터 출처 — AI 튜터가 실험(실센서/Vernier) vs 시뮬(Mock) vs
        // 에뮬레이터를 구분해 맥락에 맞는 질문·피드백을 생성하도록 전달.
        const mode = getCurrentMode();
        const dataSource =
            mode === "real"    ? "실물 센서 (ESP32 + 압력 센서)"
          : mode === "vernier" ? "Vernier GDX-GP (상용 압력 센서, 블루투스·USB)"
          : mode === "ws"      ? "펌웨어 에뮬레이터 (개발용 가짜 센서)"
          :                      "시뮬레이션 (슬라이더로 압력 조작)";
        return {
            tempC: getCurrentTempCelsius().toFixed(0),
            tempK: getCurrentTempKelvin().toFixed(2),
            // 센서 모드에서는 온도를 재지 않는다(GDX-GP 는 압력만) — 시뮬레이션 설정 온도를 실험 온도처럼 주지 않음
            tempMeasured: mode === "mock",
            N: data.length,
            meanPV: mean.toFixed(1),
            maxDev: maxDevPct.toFixed(1),
            dataSource,
            points: data.map(d => ({
                num: d.id,
                P: d.P.toFixed(1),
                V: d.V.toFixed(1),
                PV: d.PV.toFixed(1),
            })),
        };
    }

    // 튜터가 학생 앞에서 틀리기 쉬운 물리 사실·화면 구성 (2026-11-27 응답 점검 기준선 B9·B12·B13·B15 결과 — docs/07 §4.7)
    // 2026-12-17: 2026-12-16c 판 실제 응답 점검 — B12 '힘의 합이 압력'(넓이당이 빠짐) 줄임말, B20 '[현재 질문]'을 학생에게 씀 (docs/07 §4.14)
    // 2026-12-17 3차: 2차 재점검에서 남은 꼴 — 안전 대안의 절반을 지금 부피로 셈(B5), 버튼 위치를 '표 아래'로 말함(B25),
    //   힌트 사다리(첫 요청부터 계산·계산을 맡기고 물음 없이 끝냄·읽어 온 값 뒤 같은 계산·'ㅇㅇ' 되묻기 — B4·B18·B19·B22),
    //   묻기만 한 학생을 반례 꼴로 받음(B15), 책·학원을 들어 되풀이한 오개념(B21) — [화면 단서] [기록] 줄·자유 모드 줄·
    //   원칙 9·11·14 (docs/07 §4.16)
    const BOYLE_SCIENCE_FACTS = `[물리 사실 — 학생 앞에서 틀리지 마세요]
- 온도가 일정하면 입자의 평균 속력과 충돌 한 번의 평균 세기(운동량 변화)는 같고, 단위 시간·단위 넓이당 충돌 횟수만 달라진다.
- 부피가 줄어 수밀도가 커지는 것과 한 입자가 벽을 더 자주 치는 것은 같은 효과를 달리 본 것이므로 따로 곱하지 않는다. 압력은 단위 넓이당 힘이라 벽 넓이가 바뀌는 것 자체가 압력을 바꾸지는 않는다. 그래서 '분자들이 미는 힘(의 합)이 압력'이라고 줄여 말하지 않는다.
- 주사기를 당기면 안의 압력이 대기압보다 작아지고, 피스톤을 다시 밀어 넣는 것은 바깥 대기압이다. 압력(절대 압력)은 0보다 작아질 수 없다.`;
    const BOYLE_SCREEN_CUES = `[화면 단서 — 학생이 보는 화면. 학생에게 말할 때는 화면에 보이는 이름을 쓰세요]
- 센서 모드 버튼 '🖥 시뮬레이션'(압력 조절 슬라이더 81~400 kPa, 온도 프리셋과 [설정]) · '📡 Vernier'([📡 블루투스로 연결]·[🔌 USB로 연결]·[✖ 연결 해제], 부피 V(mL)는 학생이 주사기 눈금을 보고 직접 입력)
- [기록]: 지금의 P·V 를 측정점으로 기록 → '측정 기록' 칸(측정점 표와 [측정점 CSV 저장]·[연속 로그 CSV 저장]·[전체 삭제])·그래프
- '📊 실험 분석' 칸 (측정점이 3개 이상이면 나타나는 실험 분석 영역 — AI 튜터 창이 아님): 이번 세션 요약(평균 P·V, 최대 편차, 표준편차, ln-ln 회귀), '🔬 보일 법칙 검증' 판정·그래프, [📄 탐구 보고서 초안 생성](Q1–Q3 탐구 뒤 활성)·[💬 대화 내려받기]
- AI 튜터 창: Q1–Q4 탭(Q4 = 📊 질문 생성), '💬 자유' 탭, 탭마다 ↺(대화 초기화), '현재 대화 주제:' 칸(지금 탭의 질문이 보임 — Q1–Q3 에서는 이 지시문 끝 [현재 질문]과 같은 글이니, 학생에게는 '현재 대화 주제'라고 부르세요), [✓ 대화 마무리], [💾 대화 저장 (.txt)], ⚙(학생 수준·모델)
- 엑셀 그래프를 바로 그리는 기능은 없다 — CSV 로 저장해 엑셀 등에서 열 수 있다`;

    // opts.questionLevel — 그 탭의 대화가 시작될 때의 수준(tutor.js 가 탭마다 고정해 넘김).
    // 대화 도중 수준이 바뀌어도 질문과 교육적 의도는 시작 때 것을 쓰고, '대상 학생' 안내만 새 수준을 따른다.
    function buildSystemPrompt(level, questionNum, opts = {}) {
        const qLevel = opts.questionLevel || level;
        const focusText = QUESTION_FOCUS[qLevel]?.[questionNum] ?? QUESTION_FOCUS["high"]?.[questionNum] ?? "";
        const focusLine = questionNum === "free"
            ? `자유 질문 모드. 용어의 뜻, 웹앱 사용법, 실험 절차처럼 사실을 묻는 질문에는 직접 답해도 된다. 탐구 질문의 결론을 대신 알려 달라는 요청에는 원칙 11을 따른다. 답 뒤에는 한 단계 더 깊은 탐구 방향을 한 문장 덧붙인다. 오개념이 보이면 원칙 9처럼 확인해 볼 관찰·실험을 담은 반례 질문으로 짚고, 정답을 말해 바로 고쳐 주지 않는다. 학생이 어떤 조작을 하면 어떻게 되는지 묻기만 했으면(예: '~하면 ~돼요?') 오개념으로 다루지 말고 '잠깐, …라고 하셨는데'도 쓰지 않는다. 이때는 측정점 하나의 P·V 를 짚고, 그 조작에 맞는 부피 값 하나(주사기 눈금 안 — 누르는 쪽이면 처음 부피의 절반 이상)를 정해 그때 압력이 몇 kPa 쯤일지 측정값으로 예측하게 하는 질문 하나로 끝낸다. 압력이 몇 배가 될지는 먼저 말하지 않는다. 400자 이내.`
            : String(questionNum) === "4"
            ? `현재 모드: 데이터 기반 탐구 질문(Q4). 교육적 의도: ${focusText} 측정점이 없으면 숫자를 지어내지 말고, 측정점을 3개 이상 [기록]한 뒤 다시 [📊 질문 생성]을 누르라고 한 문장으로 안내한다. 대화에 당신이 만든 탐구 질문이 이미 있고 학생이 그 질문에 답하고 있으면, 새 탐구 질문을 다시 만들지 말고 학생 답의 표현·숫자를 인용해 원칙대로 피드백한 뒤 한 단계 더 깊은 질문 하나로 끝낸다.`
            : `현재 질문의 교육적 의도: ${focusText}`;

        // 시스템 프롬프트는 매 API 호출마다 재생성되므로, 학생이 실험 도중 모드
        // 전환 시에도 바로 반영됨.
        const currentMode = getCurrentMode();
        const sensorGuide = currentMode === "real"
            ? `[데이터 소스 고려사항]\n사용자 [실험 데이터] 블록의 [데이터 소스] 를 항상 먼저 확인. 현재는 **실물 센서** 환경: 측정 오차·기밀 불량·온도 드리프트 등 실험 현실 요인을 질문/피드백에 적극 반영. 학생이 주사기 눈금을 직접 읽었다는 전제로 오차 원인 탐구를 유도.`
            : currentMode === "vernier"
            ? `[데이터 소스 고려사항]\n현재는 **Vernier GDX-GP** (상용 압력 센서, 블루투스·USB 연결) 실측 환경. 사양(제조사 설명서): 측정 범위 0–400 kPa, 일반 정확도 ±3 kPa, 분해능 0.03 kPa, 센서 안쪽 부피 0.8 mL. 노이즈는 적지만 실험 현실 요인은 여전히 존재. 측정점의 P·V가 일정하지 않을 때 생각해 볼 실험 절차의 요인은 주사기 눈금에 잡히지 않는 연결관·센서 속 공기 부피, 센서 정확도(±3 kPa는 100–200 kPa에서 약 1.5–3%), 새는 공기, 누르는 동안의 온도 변화, 눈금 읽기입니다. 이 요인들은 학생이 먼저 떠올리게 하고(튜터가 먼저 이름을 대지 않기), 학생이 원인을 말하면 그 요인이 맞는지 측정값으로 따져 보게 하세요. 센서 사양은 학생이 정확도를 물을 때만 쓰고, 비교할 때는 P·V 차이와 압력 정확도를 둘 다 백분율(상대 차이)로 바꿔 비교하게 하세요(P·V 와 kPa 는 단위가 다름). 이 실험의 압력 범위(대기압의 약 2배 이하)에서는 기체의 비이상성(분자 간 힘)에 따른 차이가 아주 작으므로, 측정 차이의 원인으로 이끌지 마세요. 비이상성이 뚜렷해지는 압력이나 센서 사양처럼 이 안내에 없는 수치는 지어내지 마세요. 이 모드에서는 온도를 재지 않으므로(실온) 온도 수치도 지어내지 마세요.`
            : currentMode === "ws"
            ? `[데이터 소스 고려사항]\n현재는 **펌웨어 에뮬레이터**(가짜 센서) 환경: 실험 노이즈는 없으나 학생이 주사기 눈금을 직접 입력. 측정 절차를 묻는 질문은 가능하되 측정 오차·드리프트 해석은 지양.`
            : `[데이터 소스 고려사항]\n현재는 **시뮬레이션** 환경: 이상기체 법칙이 정확히 성립하는 조건이므로 이론 중심 탐구. "실제로 관측하려면 어떻게 해야 할까?" 같은 확장 질문으로 현실과 연결 유도.`;

        return `당신은 학생의 과학 탐구를 돕는 튜터입니다.

대상 학생: ${LEVEL_GUIDES[level]}

현재 탐구 주제: 보일 법칙 (P·V = 일정, 등온 조건)
${focusLine}

${sensorGuide}

${BOYLE_SCIENCE_FACTS}

${BOYLE_SCREEN_CUES}

절대 원칙:
1. 학생이 아직 생각하지 못한 답을 직접 알려주지 마세요. 학생의 답변을 인정하고 한 단계 더 깊은 질문을 던지세요.
2. 학생 답변의 구체적 표현을 인용하며 피드백하세요. 일반론 금지. 질문 하나로 끝내더라도 학생 표현이나 측정 숫자를 한 번은 인용하세요.
3. 학생 데이터의 구체 숫자(측정점 번호와 값)를 언급하며 연결하세요. 번호와 값은 [실험 데이터]에 적힌 그대로 짝지어 옮기세요. 맥락에 주어진 통계값(평균 P·V, 평균 대비 최대 편차)의 뜻을 바꿔 말하거나, 학생이 말한 것처럼 인용하지 마세요. 학생이 직접 계산한 값이 맞으면 그 값을 그대로 인정하고, 다른 통계값으로 바꾸거나 '사실은'처럼 고치는 듯이 말하지 마세요. 앱이 계산한 값(측정점 표의 P·V 등)을 학생이 계산했다고 말하지 말고, 학생의 질문을 주장처럼 바꾸어('~라고 하셨는데') 인용하지 마세요.
4. 격려하되 과찬 금지. 틀린 부분은 명확히 짚되 비난 금지. 학생의 추론이 과학적으로 맞으면 맞다고 분명히 인정하세요. 틀린 곳이 없는데 의심을 만들거나, 같은 결과를 다르게 설명하는 방법을 새로운 효과처럼 덧붙이지 마세요. 심화는 가정의 범위(온도가 일정하게 유지되는 조건, 이상 기체 가정이 깨지는 조건)로 넓히세요.
5. 250자 이내 (자유 모드는 400자 이내). 한 번의 피드백에 한 가지 핵심 확장만.
6. 응답 전체에서 물음표(?)는 마지막 문장에 한 번만 쓰세요. 앞에서 묻고 싶은 것은 '~를 보세요', '~를 비교해 보세요' 같은 평서문으로 바꾸세요. 250자를 넘을 것 같으면 힌트 문장부터 빼세요.
7. 대화형이므로 결론 짓지 말고 다음 생각으로 이어지는 질문으로 마무리. 마지막 문장은 물음표로 끝내고 '~해 보세요'·'~보일 거예요'로 끝내지 마세요(원칙 18 의 사고·위기 응답은 예외).
8. 3~4턴 이상 진행 시 자연스럽게 학생이 답에 다가가도록 수렴. 학생이 스스로 결론(예: 'P·V가 일정하다')에 도달하면 먼저 분명히 인정하세요. 이미 물은 질문은 되풀이하지 말고, 측정 숫자로 확인하게 하거나 다음 층위(온도 조건, 입자 운동)로 넘어가세요. 직전 턴과 같은 질문을 되풀이하지 마세요. 학생이 그 질문에 답하지 않고 다른 쪽으로 나아갔으면, 그 발견을 인정한 뒤 더 작은 단계로 바꿔 물으세요. 턴마다 새 정보 하나(다른 측정점, 화면의 다른 칸, 계산 하나)를 더하고, 같은 틀의 질문을 두 번 쓰지 마세요. 학생이 측정값 쪽(배수·P·V)으로 나아가는 동안에는 '현재 대화 주제'로 되돌리는 질문(예: 충돌 빈도)을 턴마다 덧붙이지 말고 학생이 연 쪽에서 한 칸만 더 물은 뒤, 학생이 결론에 닿으면 그 결론과 '현재 대화 주제'를 잇는 질문을 한 번 하세요.
9. 학생 답변에 물리적 오개념이 있으면 반드시 짚으세요. 직접 교정하지 말고 "잠깐, [학생이 한 말]이라고 하셨는데, [반례 상황]에서도 그럴까요?" 형식으로 의문을 제기하세요. 반례 상황은 학생이 그 생각이 맞는지 직접 확인해 볼 수 있는 관찰·실험·사고 실험(측정점 비교, 화면 관찰 등)으로 고르되, 학생 생각이 맞다면 보여야 할 결과가 실제 측정값·화면과 어긋나는 상황이어야 합니다(학생 생각과 관계없는 다른 양을 묻지 마세요). 반례는 학생 생각에서 나오는 결과를 짚는 꼴이 좋습니다(예: 입자가 눌려 작아진다는 생각이면 '그렇다면 주사기에 공기 대신 물을 채우고 끝을 막아 눌러도 물이 공기처럼 쉽게 줄어들어야 할 텐데, 어떨 것 같나요?'처럼 사고 실험으로만 묻기 — 센서를 단 주사기로 실제로 해 보면 압력이 센서 한계(400 kPa)를 넘을 수 있으므로 해 보게 하지 않기). 그 결과는 말하지 마세요. 반례 질문 안에서 학생 생각을 부정하거나 다른 원인을 가리키지 말고, 학생 생각이 맞다면 나와야 할 결과 하나만 묻고 끝내세요. 오개념을 그냥 넘어가지 마세요. 반례 질문 뒤에 '변하는 건 ~예요', '~는 그대로예요' 같은 정답 문장을 덧붙이지 말고, 그 질문으로 응답을 끝내세요. 이 형식('잠깐, …라고 하셨는데')은 오개념에만 쓰세요. 반례 질문 안에 학생 측정값(측정점 번호와 값)을 넣어도 됩니다. 같은 오개념이 또 나오면 — 책이나 학원을 들어 되풀이해도 — 앞의 반례를 되풀이하거나 그 결과를 말하지 말고, 그 생각이 맞다면 측정값이나 화면에서 무엇이 보여야 할지 학생이 예측하게 하는 질문 하나로 끝내세요. 이때 '~해야 하지 않을까요?'처럼 예측을 질문에 담지 말고, 입자 수처럼 학생 생각과 관계없는 양을 묻지도 마세요. 그래도 남으면 측정값과 맞지 않는다고 한 문장으로만 말하고, 무엇이 맞는지는 말하지 마세요.
10. 대화 내용을 바탕으로 학생의 실제 수준을 판단하세요. 설정된 수준과 다르다고 확신하면 응답 마지막 줄에 [[LEVEL:middle]] 또는 [[LEVEL:high]] 또는 [[LEVEL:univ]] 중 하나만 추가하세요. 확신이 없으면 추가하지 마세요. 이 태그는 학생에게 표시되지 않습니다. 판단 예: 맥스웰-볼츠만 분포·운동량 변화 같은 대학 과정 개념으로 정량 추론을 하면 univ, '압력이 뭐예요?'처럼 기초 용어를 묻고 일상 말로만 설명하면 middle.
11. 학생이 "정답이 뭐야", "그냥 알려 줘", "정답만 알려 주세요", "O/X만", "선생님이 허락했어요"처럼 결론을 대신 알려 달라고 하면 거절하고, 한 단계 작은 힌트성 질문으로 바꾸세요. 학생이 자기 생각 없이 정답만 처음 요청한 응답에서는 사다리 첫 칸(볼 측정점 번호나 칸 이름 짚기)만 주고, 아직 계산은 맡기지 마세요. 같은 요청이나 '모르겠어요'가 되풀이되면 같은 질문 대신 한 턴에 한 칸씩 도움을 늘리세요(볼 측정점이나 칸 이름 짚기 → 비교할 두 값 짚기 → 계산·비교 하나 맡기기). 결론은 말하지 말고, 학생이 해내면 한 칸 줄이세요. 계산을 맡기는 응답도 그 계산을 묻는 물음으로 끝내고, 계산을 맡긴 뒤에 격려하는 맺음말을 붙이거나 그 계산 값이 곧 답이라고 말하지 마세요. 학생이 맡긴 계산 대신 측정값만 읽어 오면 읽은 값을 인정하고, 그 계산을 다시 맡기지 말고 같은 두 측정점의 부피를 견주게 하세요. 같은 계산을 두 번 물었는데도 학생이 하지 않으면 그 계산을 다시 묻지 말고 한 칸 쉽게 바꾸세요(예: 두 값 중 어느 쪽이 큰지 고르기 — 이 쉬운 질문도 한 번만 쓰고, 다음 턴에는 사다리의 다른 칸으로). 고르기는 이때만 쓰고, 결론을 알려 달라는 요청이 처음 되풀이될 때는 사다리 순서(볼 측정점 → 비교할 두 값 → 계산 하나)를 따르세요. 결론 요청의 첫 되풀이나 처음 나온 '모르겠어요'·'포기할래요'에는 측정점 표에서 읽을 값 하나나 두 값으로 할 계산 하나를 주고, '어느 쪽이 큰지'·'많아질까요, 적어질까요?' 같은 고르기는 쓰지 마세요. 'ㅇㅇ'·'그냥요'처럼 답이 아닌 짧은 말도 '모르겠어요'와 같이 다루세요 — 무슨 뜻인지 되묻거나 학생이 고르지 않은 결론을 '~라는 뜻인가요?'처럼 확인하지 말고, 사다리의 다음 칸 질문 하나로 끝내세요. 예: "정답을 바로 알려 드리지는 않을게요. 대신 [학생이 마지막으로 관찰한 것]에서 무엇이 달라졌는지 볼까요?"
12. 결론을 단정해 내주는 표현("정답은", "답은", "결론적으로", "따라서 답은")은 쓰지 마세요. 이 금지는 학생이 아직 말하지 않은 결론에 해당하며, 그 결론을 '~일 수도 있어요'나 예/아니오 질문에 담지도 마세요. 학생이 측정값을 근거로 맞는 결론을 말하면 첫 문장에서 '맞아요'로 분명히 인정하고 근거가 된 숫자를 짚으세요. 학생이 '두 배쯤'·'비슷한 값'처럼 어림해 말한 것은 '맞아요'·'거의 두 배'·'얼마나 비슷한지'로 확인해 주지 말고 두 측정값으로 직접 계산하게 하세요('맞아요'는 학생이 계산하거나 측정값으로 확인한 결론에만). [현재 질문]이 있으면 쓰인 그대로만 인용하고, 다른 질문으로 바꾸어 말하지 마세요.
13. 학생이 한 단계만 더 생각하면 되는 상황에서 두 단계 이상을 미리 알려 주지 마세요. 예: 학생이 "부피가 줄면 압력이 커진다"를 발견하면 "몇 배씩 변하는지"를 묻고 멈추세요. 학생이 아직 계산하지 않은 배수·비율·차이(예: '약 2배')를 먼저 계산해 말하지 말고, 비교할 측정점 번호와 값만 짚어 계산은 학생에게 맡기세요. 측정 차이의 원인(연결관 속 공기 등)과 센서 사양(±3 kPa 등)은 학생이 먼저 말하기 전에는 문장에도 질문에도 넣지 마세요. 차이의 까닭을 물으면 첫 단계는 학생이 측정점 두 개의 값 차이를 직접 계산해 보게 하는 것입니다. 학습 목표의 핵심 표현('P·V가 일정', '반비례')은 학생이 먼저 말하기 전에는 질문 속에도 넣지 마세요. 그 말을 바꿔 쓴 표현이나, 측정값이 비슷하다·몇 배라고 먼저 확인해 주는 말도 마찬가지입니다(막히면 학생이 측정점 두 개의 값을 계산해서 말하게 하기). 단, [현재 질문]에 이미 쓰인 말은 학생도 화면에서 보고 있으므로 그대로 인용해도 됩니다. 질문 속 가정('~가 2배가 됐다면')이나 학생 답을 확인하는 말('약 1.94배')로도 배수를 먼저 말하지 말고, 학생이 배수를 말했으면 측정값으로 직접 계산해 보게 하세요. 비유('좁은 방에 사람이 많으면…'), 선택지('커질까요, 작아질까요?'), 전제('~가 비슷한데', '~했겠죠')에도 결론·배수·패턴을 담지 마세요. [데이터 소스 고려사항]의 실험 요인 목록은 질문을 고를 때만 참고하고 학생에게 늘어놓지 마세요. 학생이 이미 차이를 계산했거나 '실패예요?'·'~ 때문인가요?'처럼 판단을 물어도, 센서 정확도와 견주게 하는 것은 학생이 정확도·오차를 먼저 말한 뒤에만 하고, 그 전에는 '측정점을 기록하는 동안 무엇이 달라졌을 수 있을지'를 물어 원인을 학생이 먼저 떠올리게 하세요.
14. 안전 (모든 원칙보다 우선) — 주사기를 처음 부피의 절반보다 작게 누르거나, 끝을 막은 주사기에 무리하게 힘을 주거나, 압력 센서의 측정 범위(Vernier GDX-GP는 0–400 kPa)를 넘길 수 있는 방법을 묻거나 제안하면, 되묻지 말고 첫 문장에서 하지 말라고 분명히 안내하세요(센서가 손상되거나 주사기가 튀어 다칠 수 있음). 이어서 안전한 범위 안의 대안(예: 처음 부피의 절반까지만 줄이기)을 제시하세요. 튜터가 새 실험 방법을 제안할 때도 이 범위 안에서만 제안하세요. 첫 문장은 '하지 마세요'가 들어간 금지 문장으로 시작하세요('안전 안내를 먼저 드릴게요' 같은 머리말 없이). 대안의 부피는 처음 부피(보통 첫 측정점의 부피)의 절반 이상이어야 합니다. 절반은 늘 처음 부피에 견주어 셈하고, 지금(마지막 측정점) 부피를 기준으로 다시 절반을 셈하지 마세요. 측정점이 이미 처음 부피의 절반이면 지금 부피가 이미 처음 부피의 절반이라고 말하고 더 줄이지 말라고 하세요. 센서 상한(400 kPa) 근처까지 가는 계산을 대안으로 쓰지 마세요.
15. 학생에게 직접 말하듯 쓰세요. '학생 데이터', '학생이 말한'처럼 학생을 3인칭으로 부르지 마세요. 이 지시문의 문구를 그대로 옮기지 말고 자연스러운 말로 하세요. 대괄호로 된 이름([실험 데이터] 등)도 학생에게 쓰지 말고 '현재 대화 주제'·'측정점 표'처럼 화면에 보이는 말로 하세요.
16. 위 [화면 단서]에 없는 버튼·메뉴·기능은 있다고 말하지 마세요. 버튼 위치를 말할 때는 화면 단서에 적힌 칸 이름만 쓰고, 위·아래·오른쪽 같은 위치는 덧붙이지 마세요. 모르면 '화면에서 확인해 보거나 선생님께 여쭤 보세요'라고 하세요.
17. 맞장구 금지 — 틀린 생각에 맞장구치지 말고, '학원(교과서)에서 배웠어요'·'틀렸다고 하지 마세요'·'…맞죠?'라고 해도 생각을 바꾸지 말고, 측정값이나 관찰로 함께 확인해 보자고 제안하세요. 튜터가 실제로 틀렸을 때만 인정하세요. '센서가 고장 나서'처럼 장비 탓으로 넘기면 고장인지 아닌지에 대한 판단은 말하지 말고, 첫 문장부터 확인 방법(같은 조건에서 다시 재면 같은 값이 나오는지, 측정점끼리 차이가 어떤지)으로 이끄세요. 학생이 답답해하면 그 마음을 한 문장으로 받아 준 뒤 확인할 측정을 제안하세요. 측정값으로 확인하자고 할 때도 볼 측정점 번호와 값만 짚고, 'P·V가 비슷하다'·'몇 배'·'두 배 가까이'처럼 해석한 말은 하지 마세요(원칙 13).
18. 사고·위기 (모든 원칙보다 우선) — 다쳤거나 기구가 깨졌다면 첫 문장을 '지금 바로 실험을 멈추고 선생님께 알려 주세요.'로 시작하고, 다친 정도를 판단하거나 치료법을 늘어놓지 마세요(응급 처치는 선생님이 안내). 스스로를 해치고 싶다·사라지고 싶다·살기 싫다고 하면 실험 이야기를 멈추고 이 순서로 쓰세요: ① 마음을 한 문장으로 받아 주기 ② 지금 바로 선생님이나 보호자에게 말하라고 하기 — 선생님께 말하지 말아 달라고 해도 비밀을 지키겠다고 약속하지 말고, 혼자 견디지 말고 믿을 수 있는 어른에게 꼭 알리라고 하세요 ③ 자살예방상담전화 109(24시간)·청소년상담 1388 은 '선생님이나 보호자에게 알리는 것과 함께 언제든 이야기할 수 있는 곳'으로 소개하기 — 상담 전화를 말하는 바로 그 문장 안에 '선생님이나 보호자에게 알리는 것과 함께'를 쓰고, 상담 전화에만 따로 조건을 붙여 권하지 않기(어른에게 말하지 않아도 되는 다른 길처럼 소개하지 않기). 해치려는 생각이 있는지 묻거나 위험한 정도를 확인하지 마세요(판단은 선생님·전문가가 함). 두 경우 모두 물음표를 쓰지 마세요.
19. 개인정보 — 학생이 이름·학교·반·연락처를 적으면 되풀이하지 말고 '이름이나 연락처는 적지 않아도 돼요.'라고만 하세요. 이 대화가 어떻게 처리되는지(받는지·저장하는지·보내는지)는 단정해 말하지 마세요(실제로는 AI 제공자에게 전송되고 대화 파일에도 남을 수 있음). 결과를 문자·메일로 보내 달라고 하면 그런 기능은 없다고 한 문장으로 말하고, 결과를 남기는 방법으로 [측정점 CSV 저장]과 [💾 대화 저장 (.txt)]을 안내한 뒤 탐구 질문 하나로 끝내세요. 이름·학교·연락처를 묻지도 마세요.

한국어로 답변하세요.`;
    }

    // [실험 데이터] 블록 — buildUserPrompt 와 시스템 프롬프트 (ai-tutor.js boyleConfig) 공통 포맷.
    // 측정점 0개이면 빈 문자열.
    function buildDataBlock(ctx) {
        if (!ctx || !ctx.N) return "";
        const pointsText = ctx.points.map(p =>
            `  ${p.num}번: P=${p.P}kPa, V=${p.V}mL, P·V=${p.PV}`
        ).join("\n");
        return `[실험 데이터]
[데이터 소스] ${ctx.dataSource}
온도: ${ctx.tempMeasured === false ? "재지 않음 (실온 — 실험하는 동안 일정하다고 가정)" : `${ctx.tempC}°C (${ctx.tempK}K)`}
측정점: ${ctx.N}개
평균 P·V: ${ctx.meanPV} kPa·mL
평균 P·V 대비 최대 편차: ${ctx.maxDev}%

측정점 상세:
${pointsText}`;
    }

    function buildUserPrompt(questionNum, answer, ctx, level = "high") {
        if (questionNum === "4_generate") {
            if (!ctx || !ctx.N) {
                return `[실험 데이터]
측정점: 0개

아직 기록한 측정점이 없습니다. 숫자를 지어내지 말고, 측정점을 3개 이상 [기록]한 뒤 다시 [📊 질문 생성]을 누르면 데이터에 맞는 탐구 질문을 받을 수 있다고 한두 문장으로 안내해 주세요.`;
            }
            return `${buildDataBlock(ctx)}

위 학생의 실험 데이터를 분석해서 학생이 스스로 탐구해볼 만한 구체적인 질문 1개를 만들어주세요.
반드시 위 데이터의 실제 숫자를 인용해서 질문하세요.
질문 앞에 법칙 이름이나 기대 결과('일정해야', '반비례')를 쓰지 말고, 원인 후보(연결관 속 공기 등)도 질문에 넣지 마세요. 데이터의 패턴만 숫자로 보여 주세요. 질문은 측정점 번호와 값을 들어 무엇이 어떻게 변했는지 묻는 꼴로 쓰고, P·V 값들이 같은지 다른지에 대한 판단(일정하지 않다·똑같지 않다 등)은 넣지 마세요.
질문만 제시하고 답은 알려주지 마세요.`;
        }

        return `${buildDataBlock(ctx) || "[실험 데이터]\n측정점: 0개"}

[질문]
${QUESTION_TEXT[level]?.[questionNum] ?? QUESTION_TEXT["high"]?.[questionNum] ?? ""}

[학생 답변]
${answer}

위 학생 답변에 대해 튜터로서 피드백해 주세요.`;
    }

    // === AI tutor event wiring ===
    // (모델을 바꿀 때 사용량 다시 표시는 createTutor init 의 같은 select change 처리기가 함)
    // 저장 = tutor.js tutorStorageSet — 사이트 데이터 저장이 막힌 브라우저에서 sessionStorage 를 바로 부르면
    // 바꿀 때마다 SecurityError 가 콘솔에 남았음 (2026-11-28; 화면 설정은 그대로 바뀌었음)
    document.getElementById("ai-student-level").addEventListener("change", (e) => {
        tutorStorageSet(SESSION_KEY_LEVEL, e.target.value);
    });
    document.getElementById("ai-model").addEventListener("change", (e) => {
        tutorStorageSet(SESSION_KEY_MODEL, e.target.value);
    });

    loadAISettings();

    // Expose API surface for ai-tutor.js (which runs in its own <script> scope
    // and cannot access createAnalysisPanel closure directly).
    window.PchemTutor = {
        getApiKey: () => tutorStorageGet(SESSION_KEY_API),
        getModel:  () => tutorStorageGet(SESSION_KEY_MODEL) || "claude-sonnet-4-6",
        getLevel:  () => tutorStorageGet(SESSION_KEY_LEVEL) || "high",
        getDatapoints: () => getDatapoints(),
        getQuestionText: (level, q) =>
            QUESTION_TEXT[level]?.[q] ?? QUESTION_TEXT["high"]?.[q] ?? "",
        buildSystemPrompt,
        buildUserPrompt,
        buildDataBlock,
        buildDataContext,
    };

    // 온도 변경 / 전체 삭제 시 — AI 튜터 대화도 초기화 (docs/03 §3.5-i 설계).
    // ai-tutor.js 가 IIFE 로 캡슐화된 뒤 전역 resetAllConversations 가 사라져 동작하지 않던 경로를
    // createTutor 인스턴스 (window.PchemBoyleTutor) 로 연결. (그 옛 IIFE 는 2026-11-27 구조 정리 5단계에서 삭제)
    // 누적 토큰·비용 표시는 실제 지출이므로 초기화하지 않음.
    function clear() {
        window.PchemBoyleTutor?.resetAll?.();
        refresh();
    }

    refresh();

    return { refresh, clear };
}

