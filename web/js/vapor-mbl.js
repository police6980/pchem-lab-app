// =============================================================
// vapor-mbl.js — 증기 압력 페이지 센서(MBL) 측정
//   Vernier Go Direct 기체 압력 센서(GDX-GP) 연결 + 공기 분압 보정 + 온도별 측정점 기록
// =============================================================
//
// 실험 (교사 연구 '증기 압력 실측 방법 설명 카드'와 같은 방식):
//   물을 조금(약 10 mL) 넣은 삼각 플라스크를 센서의 고무마개로 막는다.
//   ① 압력이 일정해지면 그때 온도 T₀ 와 전체 압력 P₀ 를 기준으로 기록한다.
//   ② 플라스크를 수조(약 40·50·60 °C)에 담그고, 온도마다 압력이 일정해지면 수조 온도와 함께 기록한다.
//
// 보정 (P_ref = 기준 증기 압력 표 params.vapor.liquids.<액체>.p_vap_table_celsius_to_kpa, 온도는 절대 온도):
//   P_air(T₀) = P₀ − P_ref(T₀)          — T₀ 에서 플라스크 속 공기가 이미 수증기로 포화되어 있다고 가정
//   P_air(T)  = P_air(T₀) × T / T₀      — 부피·공기 양 일정(새지 않음), 기체 온도 = 수조 온도
//   P_vap(T)  = P_total(T) − P_air(T)   — 학생 화면에는 이 보정값만 표시
//                                          (전체 압력·공기 분압은 기준 기록 전 준비 단계와 '교사용 세부값'에만)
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

function vaporMblToKelvin(T_celsius) {
    return T_celsius + VAPOR_MBL_KELVIN;
}

// 표 범위 [Tmin, Tmax] (오류 안내용)
function vaporMblTableRange(table) {
    if (!Array.isArray(table) || table.length === 0) return null;
    return [table[0][0], table[table.length - 1][0]];
}

// 기준(T₀, P₀) 만들기 + 검증. interp 기본값 = vapor.js 의 vaporInterpolatePvap (표 선형 보간, 범위 밖 null).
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

// 측정 이상 가드 (docs/17 §4.5) — 반환: null (정상 범위) | 안내 문구.
// 압력이 일정할 때만 의미가 있음 (수조를 옮긴 직후 기체가 덜 데워진 동안은 보정값이 음수인 것이 정상).
function vaporMblCheckPvap(P_vap_kPa, Pref_kPa) {
    if (!Number.isFinite(P_vap_kPa)) return null;
    if (P_vap_kPa < 0) {
        return "보정값이 0보다 작습니다. 마개·연결관이 새거나, 적용한 온도가 실제 기체 온도보다 높을 수 있습니다.";
    }
    if (Number.isFinite(Pref_kPa) && Pref_kPa > 0 && P_vap_kPa > VAPOR_MBL_WARN_FACTOR * Pref_kPa) {
        return `보정값이 기준 표 값의 ${VAPOR_MBL_WARN_FACTOR}배를 넘습니다. 적용한 온도가 실제보다 낮거나, ` +
               "기준(T₀·P₀)을 압력이 일정해지기 전에 기록했을 수 있습니다.";
    }
    return null;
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
// deps:
//   getTable(): 현재 액체의 기준 증기 압력 표
//   onTemperatureApplied(T): [적용] 한 온도 → 시뮬레이션 온도 동기화 (initVaporApp) — 같은 값을 다시 적용해도 호출
//   onRecordPoint(data): 측정점 추가 → 측정점 번호 반환 (initVaporApp 의 표·그래프·CSV)
//   getSensorPointCount(): 이미 기록된 센서 측정점 수 (기준 다시 기록 확인용)
//   onTick(display): 250 ms 마다 화면 값 전달 (T+P 카드 갱신용)
//
// 반환 API: { enter, isConnected, hasBaseline, getDisplay, getContext }

function initVaporMbl(deps) {
    const $ = (id) => document.getElementById(id);
    const dom = {
        panel:         $("vapor-mbl-panel"),
        btnBle:        $("vapor-mbl-connect-ble"),
        btnUsb:        $("vapor-mbl-connect-usb"),
        btnDisconnect: $("vapor-mbl-disconnect"),
        status:        $("vapor-mbl-status"),
        device:        $("vapor-mbl-device"),
        error:         $("vapor-mbl-error"),
        tInput:        $("vapor-mbl-t-input"),
        tApply:        $("vapor-mbl-t-apply"),
        tApplied:      $("vapor-mbl-t-applied"),
        ptotalWrap:    $("vapor-mbl-ptotal-wrap"),
        ptotal:        $("vapor-mbl-ptotal"),
        btnBaseline:   $("vapor-mbl-btn-baseline"),
        baselineInfo:  $("vapor-mbl-baseline-info"),
        pvap:          $("vapor-mbl-pvap"),
        pref:          $("vapor-mbl-pref"),
        btnRecord:     $("vapor-mbl-btn-record"),
        recordInfo:    $("vapor-mbl-record-info"),
        warn:          $("vapor-mbl-warn"),
        stab:          $("vapor-mbl-stab"),
        dPtotal:       $("vapor-mbl-detail-ptotal"),
        dPair:         $("vapor-mbl-detail-pair"),
        dT0:           $("vapor-mbl-detail-t0"),
        dP0:           $("vapor-mbl-detail-p0"),
        dPvapT0:       $("vapor-mbl-detail-pvapt0"),
    };
    for (const [k, v] of Object.entries(dom)) {
        if (!v) {
            console.error(`[vapor mbl] DOM 누락: ${k}`);
            return null;
        }
    }

    const buffer = new VaporMblSampleBuffer();
    let manager = null;          // createSensorManager — Vernier 모드 첫 진입 때 생성
    let connected = false;
    let transport = null;        // "ble" | "usb"
    let deviceName = "";
    let lastSampleMs = 0;
    let appliedT = null;         // [적용] 한 온도 (°C) — 기준 T₀·측정 T 로 사용
    let baseline = null;         // { T0_celsius, P0_kPa, PvapT0_kPa, PairT0_kPa, recordedAt, stable, drift_kPa }
    let lastStab = { state: "empty", drift: null, remainingSec: VAPOR_MBL_STABLE_WINDOW_SEC };
    let tickTimer = null;
    let lastRecordMs = -Infinity;    // 마지막 측정점 기록 (performance.now) — 더블클릭 방지
    let lastBaselineMs = -Infinity;  // 마지막 기준 기록

    const bleOk = typeof VernierBridgeSensorSource === "function"
        ? VernierBridgeSensorSource.supports("ble") : Boolean(navigator.bluetooth);
    const usbOk = typeof VernierBridgeSensorSource === "function"
        ? VernierBridgeSensorSource.supports("usb") : Boolean(navigator.hid);
    dom.btnBle.hidden = !bleOk;
    dom.btnUsb.hidden = !usbOk;

    const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : "—");
    const isLive = () => connected && (performance.now() - lastSampleMs) < VAPOR_MBL_STALE_MS;

    function setError(msg) {
        dom.error.textContent = msg ? `⚠ ${msg}` : "";
    }

    function setStatus(state, text) {
        dom.status.dataset.state = state;
        dom.status.textContent = text;
    }

    function describeConnectError(err, transport) {
        // 공통 안내 (vernier.js vernierDescribeError — godirect·Web Bluetooth·WebHID 오류를 교사용 한국어로, 원문은 괄호 안)
        if (typeof vernierDescribeError === "function") return vernierDescribeError(err, transport);
        const msg = String(err?.message || err || "");
        if (err?.name === "NotFoundError" || /cancel|No device selected/i.test(msg)) {
            return "기기 선택이 취소되었습니다. 센서 전원을 켠 뒤 다시 눌러 주세요.";
        }
        if (err?.name === "SecurityError") {
            return "브라우저가 센서 접근을 막았습니다. 버튼을 직접 눌러 연결하세요.";
        }
        return msg || "센서를 연결하지 못했습니다.";
    }

    function ensureManager() {
        if (manager) return manager;
        if (typeof createSensorManager !== "function") {
            setError("센서 모듈(serial.js)을 불러오지 못했습니다. 새로고침하세요.");
            return null;
        }
        manager = createSensorManager(101.3);
        manager.onChannelData(0, (data) => {
            const now = performance.now();
            lastSampleMs = now;
            buffer.push(now, data.value);
        });
        manager.on("connect", (info) => {
            connected = true;
            transport = info?.transport || "ble";
            deviceName = info?.sensor || "Vernier GDX";
            buffer.clear();
            setError("");
            refresh();
        });
        manager.on("disconnect", () => {
            const wasConnected = connected;
            connected = false;
            transport = null;
            buffer.clear();
            if (wasConnected) {
                setError(baseline
                    ? "센서 연결이 끊겼습니다. 플라스크를 열지 않았다면 다시 연결해 같은 기준으로 계속할 수 있습니다."
                    : "센서 연결이 끊겼습니다. 다시 연결하세요.");
            }
            refresh();
        });
        // Vernier 소스는 연결 버튼(user gesture)에서 connect — setMode 는 소스만 만든다 (기존 소스 없음 → 동기 생성)
        manager.setMode("vernier");
        return manager;
    }

    function connect(kind) {
        const m = ensureManager();
        if (!m || !m.source) return;
        if (connected) return;
        setError("");
        setStatus("connecting", "연결 중… (기기 선택 창에서 센서를 고르세요)");
        // 선택 창은 user gesture 안에서만 열림 → await 없이 클릭 핸들러에서 바로 호출
        m.source.connect({ transport: kind }).catch((err) => {
            setError(describeConnectError(err, kind));
            refresh();
        });
    }

    dom.btnBle.addEventListener("click", () => connect("ble"));
    dom.btnUsb.addEventListener("click", () => connect("usb"));
    dom.btnDisconnect.addEventListener("click", () => {
        if (manager?.source) manager.source.disconnect();
    });

    // ── 온도 입력 ([적용] / Enter) ──
    function parseTInput() {
        const v = parseFloat(dom.tInput.value);
        return Number.isFinite(v) && v >= VAPOR_MBL_T_MIN && v <= VAPOR_MBL_T_MAX ? v : null;
    }
    function isTInputDirty() {
        const v = parseTInput();
        return dom.tInput.value.trim() !== "" && (v === null || v !== appliedT);
    }
    // 반환: true = 적용됨 (또는 이미 같은 값)
    function applyTemperature() {
        const v = parseTInput();
        if (v === null) {
            setError(`온도는 ${VAPOR_MBL_T_MIN}–${VAPOR_MBL_T_MAX} °C 사이의 숫자로 입력하세요.`);
            dom.tInput.focus();
            return false;
        }
        // 실험 절차의 수조 최고 온도(60 °C)를 넘으면 확인 — 값을 깎지 않고, 입력한 값이 맞으면 그대로 적용
        if (v > VAPOR_MBL_BATH_MAX_C && v !== appliedT && !window.confirm(
            `${v} °C 는 이 실험의 수조 최고 온도(${VAPOR_MBL_BATH_MAX_C} °C)보다 높습니다.\n` +
            "마개를 막은 플라스크가 더 뜨거워지면 속 압력이 커져 마개가 튀거나 뜨거운 물이 튈 수 있으니 " +
            `수조를 ${VAPOR_MBL_BATH_MAX_C} °C 이하로 맞추세요.\n입력한 값이 맞으면 [확인]을 눌러 그대로 적용합니다.`)) {
            dom.tInput.focus();
            return false;
        }
        setError("");
        // 수조를 바꿨다면(1 °C 이상 변화) 압력이 새로 일정해질 때까지 '일정' 판정 다시 시작
        if (appliedT !== null && Math.abs(v - appliedT) >= VAPOR_MBL_SAME_T_TOL) {
            buffer.restartWindow(performance.now());
        }
        appliedT = v;
        dom.tInput.classList.remove("is-dirty");
        // 같은 값을 다시 적용해도 시뮬레이션 온도를 다시 확정 — [리셋]으로 풀린 시뮬 온도를 센서 패널에서 되살릴 수 있게
        // (initVaporApp syncSimTemperatureFromSensor 는 이미 같은 상태면 아무것도 하지 않음)
        if (typeof deps.onTemperatureApplied === "function") deps.onTemperatureApplied(v);
        refresh();
        return true;
    }
    dom.tInput.addEventListener("input", () => {
        dom.tInput.classList.toggle("is-dirty", isTInputDirty());
    });
    dom.tInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            applyTemperature();
        }
    });
    dom.tApply.addEventListener("click", applyTemperature);

    // 기록 전 공통 확인: 연결·데이터·온도. 입력만 바꾸고 [적용]을 안 눌렀으면 적용부터.
    function preRecordCheck() {
        if (!isLive()) {
            setError("센서 데이터가 들어오지 않습니다. 센서 연결을 확인하세요.");
            return false;
        }
        setError("");   // 이전 시도의 안내는 지움 (이번 시도의 결과가 새로 표시)
        if (isTInputDirty()) {
            const prevT = appliedT;
            if (!applyTemperature()) return false;
            // 1 °C 이상 바뀐 온도를 여기서 적용했으면 수조를 옮긴 것으로 보고 '압력 일정' 판정을 다시 시작했으므로
            // (applyTemperature) 이번 클릭은 기록하지 않는다. 그대로 이어 가면 이미 일정했던 압력도 '아직 일정하지
            // 않음' 확인 창이 뜨고, 확인하면 '일정하기 전에 기록'(CSV 센서_압력일정 = 아니오)으로 남았음.
            if (prevT !== null && Math.abs(appliedT - prevT) >= VAPOR_MBL_SAME_T_TOL) {
                setError(`입력한 ${appliedT} °C 를 적용했습니다. 압력 일정 판정을 새로 시작하니 '압력 일정 ✓'가 뜨면 다시 눌러 주세요.`);
                return false;
            }
        }
        if (appliedT === null) {
            setError("온도계 값을 입력하고 [적용]을 누르세요.");
            dom.tInput.focus();
            return false;
        }
        if (buffer.spanSec(performance.now()) < VAPOR_MBL_MIN_RECORD_SEC) {
            setError(`압력 값을 ${VAPOR_MBL_MIN_RECORD_SEC}초 이상 모은 뒤 기록할 수 있습니다.`);
            return false;
        }
        return true;
    }

    // st = 버튼을 누른 순간의 판정 (takeSnapshot) — 확인 창이 열려 있던 시간에 영향받지 않게 다시 계산하지 않음
    function confirmIfUnstable(what, st) {
        if (st.state === "stable") return true;
        const detail = st.state === "changing"
            ? `최근 10초 사이 압력이 ${st.drift > 0 ? "+" : ""}${st.drift.toFixed(2)} kPa 변했습니다.`
            : `압력이 일정한지 판단할 만큼 값이 모이지 않았습니다 (약 ${st.remainingSec}초 더 필요).`;
        return window.confirm(`압력이 아직 일정하지 않습니다. ${detail}\n그래도 ${what}할까요?`);
    }

    // 누른 순간의 기록값·판정 — 확인 창(window.confirm)보다 먼저 잡는다 (vaporMblSnapshot 설명 참조)
    function takeSnapshot() {
        const snap = vaporMblSnapshot(buffer, performance.now());
        snap.wallMs = Date.now();   // 기록시각 = 버튼을 누른 시각 (확인 창을 닫은 시각이 아님)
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
        if (baseline && (deps.getSensorPointCount?.() ?? 0) > 0) {
            const ok = window.confirm(
                "기준을 다시 기록하면 이후 측정점부터 새 기준으로 보정합니다.\n" +
                "이미 기록한 측정점은 기록할 때의 기준값을 그대로 유지합니다. 계속할까요?");
            if (!ok) return;
        }
        if (!confirmIfUnstable("기준을 기록", snap.stability)) return;
        const res = vaporMblMakeBaseline({ T0_celsius: appliedT, P0_kPa: snap.P_mean_kPa, table: deps.getTable() });
        if (!res.ok) {
            setError(res.error);
            return;
        }
        const st = snap.stability;
        baseline = {
            ...res.baseline,
            recordedAt: snap.wallMs,
            stable: st.state === "stable",   // 기준을 압력이 일정할 때 기록했는지 → 측정점 sensor.baselineStable · CSV 기준_압력일정
            drift_kPa: st.drift,
        };
        lastBaselineMs = performance.now();
        setError("");
        console.log(`[vapor mbl] 기준 기록 — T0=${baseline.T0_celsius}°C P0=${baseline.P0_kPa.toFixed(2)} kPa ` +
            `P_ref(T0)=${baseline.PvapT0_kPa.toFixed(2)} → P_air(T0)=${baseline.PairT0_kPa.toFixed(2)} kPa` +
            (baseline.stable ? "" : " (압력이 일정하기 전)"));
        refresh();
    });

    dom.btnRecord.addEventListener("click", () => {
        if (performance.now() - lastRecordMs < VAPOR_MBL_RECORD_COOLDOWN_MS) return;   // 더블클릭으로 같은 측정점 두 번 방지
        if (!baseline) {
            setError("먼저 ① 기준을 기록하세요.");
            return;
        }
        if (!preRecordCheck()) return;
        const snap = takeSnapshot();
        const P_total = snap.P_mean_kPa;
        if (!Number.isFinite(P_total)) {
            setError(NO_SAMPLE_MSG);
            return;
        }
        const T = appliedT;
        if (Math.abs(T - baseline.T0_celsius) < VAPOR_MBL_SAME_T_TOL) {
            const ok = window.confirm(
                `지금 온도(${T} °C)가 기준 온도 T₀(${baseline.T0_celsius} °C)와 거의 같습니다.\n` +
                "이 온도에서는 보정식에 따라 증기 압력이 기준 표 값과 같게 나옵니다. 그래도 기록할까요?");
            if (!ok) return;
        }
        if (!confirmIfUnstable("측정점을 기록", snap.stability)) return;
        const st = snap.stability;
        const P_air = vaporMblAirPressure(baseline, T);
        const P_vap = P_total - P_air;
        const table = deps.getTable();
        const Pref = (typeof vaporInterpolatePvap === "function") ? vaporInterpolatePvap(table, T) : null;
        const anomaly = vaporMblCheckPvap(P_vap, Pref);
        if (anomaly && !window.confirm(`${anomaly}\n(지금 보정값 ${P_vap.toFixed(2)} kPa)\n그래도 측정점을 기록할까요?`)) return;
        const idx = deps.onRecordPoint?.({
            source: "sensor",
            T,
            P: P_vap,
            Ptheor: Pref,
            recordedAt: snap.wallMs,
            sensor: {
                P_total_kPa: P_total,
                P_air_kPa: P_air,
                stable: st.state === "stable",
                drift_kPa: st.drift,
                T0_celsius: baseline.T0_celsius,
                P0_kPa: baseline.P0_kPa,
                PvapT0_kPa: baseline.PvapT0_kPa,
                baselineStable: Boolean(baseline.stable),   // 이 점을 보정한 기준을 압력이 일정할 때 기록했는지 (CSV 기준_압력일정)
                transport,
            },
        });
        lastRecordMs = performance.now();
        setError("");
        dom.recordInfo.textContent = `측정점 #${idx ?? "?"} 기록: ${T} °C · ${P_vap.toFixed(2)} kPa`;
        console.log(`[vapor mbl] 측정점 — T=${T}°C P_total=${P_total.toFixed(2)} P_air=${P_air.toFixed(2)} → P_vap=${P_vap.toFixed(2)} kPa (기준 표 ${Pref != null ? Pref.toFixed(2) : "—"})`);
        refresh();
    });

    // ── 화면 값 ──
    function getDisplay() {
        const now = performance.now();
        const live = isLive();
        const Pnow = live ? buffer.meanOver(VAPOR_MBL_DISPLAY_AVG_SEC, now) : null;
        const T = appliedT;
        const P_air = (baseline && T !== null) ? vaporMblAirPressure(baseline, T) : null;
        const P_vap = (Pnow != null && P_air != null) ? Pnow - P_air : null;
        const table = deps.getTable();
        const Pref = (T !== null && typeof vaporInterpolatePvap === "function") ? vaporInterpolatePvap(table, T) : null;
        return {
            connected, live, transport, deviceName,
            T_celsius: T,
            hasBaseline: Boolean(baseline),
            baseline,
            P_total_kPa: Pnow,
            P_air_kPa: P_air,
            P_vap_kPa: P_vap,
            Pref_kPa: Pref,
            stability: lastStab,
        };
    }

    function stabilityText(st, live) {
        if (!connected) return { state: "none", text: "—" };
        if (!live) return { state: "warn", text: "센서 데이터 없음 — 연결 확인" };
        switch (st.state) {
            case "stable":
                return { state: "ok", text: `압력 일정 ✓ (10초 사이 ${st.drift >= 0 ? "+" : ""}${st.drift.toFixed(2)} kPa)` };
            case "changing":
                return { state: "wait", text: `압력 변하는 중 (10초 사이 ${st.drift >= 0 ? "+" : ""}${st.drift.toFixed(2)} kPa)` };
            default:
                return { state: "wait", text: `압력 확인 중… 약 ${st.remainingSec}초` };
        }
    }

    function refresh() {
        const now = performance.now();
        const live = isLive();
        lastStab = live ? buffer.stability(now) : { state: "empty", drift: null, remainingSec: VAPOR_MBL_STABLE_WINDOW_SEC };
        const d = getDisplay();

        // 연결 상태
        if (connected) {
            setStatus(live ? "on" : "warn",
                live ? (transport === "usb" ? "● 연결됨 (USB)" : "● 연결됨 (블루투스)") : "⚠ 센서 데이터 없음");
            dom.device.textContent = deviceName;
        } else if (dom.status.dataset.state !== "connecting" || dom.error.textContent) {
            setStatus("off", "연결 안 됨");
            dom.device.textContent = "";
        }
        dom.btnBle.hidden = connected || !bleOk;
        dom.btnUsb.hidden = connected || !usbOk;
        dom.btnDisconnect.hidden = !connected;
        if (!bleOk && !usbOk && !dom.error.textContent) {
            setError("이 브라우저에서는 센서를 연결할 수 없습니다. 컴퓨터의 크롬 또는 엣지를 쓰세요.");
        }

        // 온도 (수조 최고 온도 초과, 입력칸에 아직 적용하지 않은 값이 있으면 함께 표시)
        if (appliedT === null) {
            dom.tApplied.textContent = "아직 적용한 온도가 없습니다.";
        } else {
            const notes = [];
            if (appliedT > VAPOR_MBL_BATH_MAX_C) notes.push(`수조 최고 온도 ${VAPOR_MBL_BATH_MAX_C} °C 초과`);
            if (isTInputDirty()) notes.push("입력한 값은 아직 적용 전");
            dom.tApplied.textContent = `적용한 온도: ${appliedT} °C` + (notes.length ? ` (${notes.join(" · ")})` : "");
        }
        dom.tApplied.dataset.state = (appliedT !== null && appliedT > VAPOR_MBL_BATH_MAX_C) ? "warn" : "";

        // ① 기준 — 기준 기록 전에만 센서 전체 압력 표시 (P₀ 를 정하는 준비 단계)
        dom.ptotalWrap.hidden = Boolean(baseline);
        dom.ptotal.textContent = fmt(d.P_total_kPa);
        dom.btnBaseline.textContent = baseline ? "기준 다시 기록" : "기준 기록";
        dom.btnBaseline.disabled = !live || (now - lastBaselineMs < VAPOR_MBL_RECORD_COOLDOWN_MS);
        // 기준을 압력이 일정할 때 기록했는지 함께 표시 (측정점 CSV 기준_압력일정 과 같은 값)
        dom.baselineInfo.textContent = baseline
            ? `기준: T₀ = ${baseline.T0_celsius} °C · ` +
              (baseline.stable ? "압력이 일정할 때 기록" : "⚠ 압력이 일정하기 전에 기록") +
              ` (${new Date(baseline.recordedAt).toLocaleTimeString("ko-KR")})`
            : "플라스크를 막고 압력이 일정해지면 그때의 온도를 적용한 뒤 기록합니다.";

        // ② 측정
        dom.pvap.textContent = fmt(d.P_vap_kPa);
        dom.pref.textContent = fmt(d.Pref_kPa);
        dom.btnRecord.disabled = !live || !baseline || (now - lastRecordMs < VAPOR_MBL_RECORD_COOLDOWN_MS);

        // 측정 이상 가드 — 압력이 일정할 때만 표시 (데워지는 중의 일시적 음수는 정상)
        const anomaly = (baseline && live && lastStab.state === "stable")
            ? vaporMblCheckPvap(d.P_vap_kPa, d.Pref_kPa) : null;
        if (anomaly) {
            dom.warn.textContent = `⚠ 측정 이상 가능: ${anomaly}`;
            dom.warn.dataset.kind = "warn";
        } else if (baseline && live && lastStab.state !== "stable") {
            // 일정해지기 전: 수조를 옮긴 직후의 작거나 음수인 증기 압력을 설명 (docs/17 §4.5 — 정상 동작)
            dom.warn.textContent = "압력이 일정해지기 전 값입니다. 수조를 옮긴 직후에는 기체가 아직 덜 데워져 " +
                "증기 압력이 작거나 0보다 작게 보일 수 있습니다.";
            dom.warn.dataset.kind = "info";
        } else {
            dom.warn.textContent = "";
            dom.warn.dataset.kind = "";
        }

        // 안정 표시
        const s = stabilityText(lastStab, live);
        dom.stab.dataset.state = s.state;
        dom.stab.textContent = s.text;

        // 교사용 세부값
        dom.dPtotal.textContent = fmt(d.P_total_kPa);
        dom.dPair.textContent = fmt(d.P_air_kPa);
        dom.dT0.textContent = baseline ? String(baseline.T0_celsius) : "—";
        dom.dP0.textContent = baseline ? fmt(baseline.P0_kPa) : "—";
        dom.dPvapT0.textContent = baseline ? fmt(baseline.PvapT0_kPa) : "—";

        if (typeof deps.onTick === "function") deps.onTick(d);
    }

    // Vernier 모드 진입 — 소스 준비 + 화면 갱신 주기 시작 (모드를 바꿔도 연결·기준은 유지)
    function enter() {
        ensureManager();
        if (!tickTimer) tickTimer = setInterval(refresh, 250);
        refresh();
    }

    // AI 튜터 맥락 — 학생 화면과 같게 보정된 증기 압력만 (전체 압력·공기 분압 수치는 넣지 않음)
    function getContext() {
        const d = getDisplay();
        return {
            connected: d.connected,
            live: d.live,
            transport: d.transport,
            T_celsius: d.T_celsius,
            hasBaseline: d.hasBaseline,
            T0_celsius: baseline ? baseline.T0_celsius : null,
            P_vap_kPa: d.P_vap_kPa,
            Pref_kPa: d.Pref_kPa,
            stability: lastStab.state,
            // 기준(T₀·P₀)을 압력이 일정할 때 기록했는지 (true/false, 기준 없으면 null) — CSV 기준_압력일정 과 같은 값
            baselineStable: baseline ? Boolean(baseline.stable) : null,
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
