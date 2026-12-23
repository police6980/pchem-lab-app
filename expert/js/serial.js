// Web Serial API communication with ESP32 firmware — v1.2 멀티채널 지원

const P_ATM_KPA = 101.325;  // 표준 대기압 (캘리브 기준값)

// ── ws/real outlier 가드 (Phase 5.4) ─────────────────────
// NaN / undefined → silent drop. 음수 → 이전 유효값 유지 (없으면 drop).
// saturation ≥ 1600 → clip. spike → 3-sample median filter.
// mock 영향 X (σ=0.1 kPa → 가드 발동 확률 0). silent — UI 알림 X.
const GUARD_NEGATIVE_THRESHOLD_KPA = 0;
const GUARD_SATURATION_KPA         = 1600;
const GUARD_MEDIAN_WINDOW          = 3;
const GUARD_WARN_INTERVAL_MS       = 1000;

// setMode 가 이전 소스의 disconnect() 를 기다리는 최대 시간 (그 뒤 새 소스를 만들고 정리는 뒤에서 계속)
const SET_MODE_DISCONNECT_WAIT_MS  = 300;

function median3(arr) {
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
}

class SensorSource {
    constructor() {
        this._callbacks = [];
        this._eventHandlers = {};
    }

    onData(callback) {
        this._callbacks.push(callback);
    }

    on(type, callback) {
        if (!this._eventHandlers[type]) this._eventHandlers[type] = [];
        this._eventHandlers[type].push(callback);
    }

    // 소비자(UI) 콜백 예외가 소스의 읽기 루프를 끊지 않도록 격리
    _emit(data) {
        for (const cb of this._callbacks) {
            try { cb(data); } catch (e) { console.error("[sensor] data callback error:", e); }
        }
    }

    _emitEvent(type, payload) {
        const handlers = this._eventHandlers[type];
        if (!handlers) return;
        for (const cb of handlers) {
            try { cb(payload); } catch (e) { console.error(`[sensor] "${type}" handler error:`, e); }
        }
    }

    async connect() {
        throw new Error("SensorSource.connect() must be implemented by subclass");
    }

    async disconnect() {
        throw new Error("SensorSource.disconnect() must be implemented by subclass");
    }

    async sendCalib(ch) { /* no-op by default */ }
    async sendConfig(rateMs) { /* no-op by default */ }
    getChannels() { return null; }
}

class MockSensorSource extends SensorSource {
    constructor(config = {}) {
        super();
        // config: number (하위 호환) 또는 { channels, intervalMs?, noiseSigma? }
        if (typeof config === "number") {
            this._channels = [{ ch: 0, pressure: config, label: "default" }];
        } else if (config.channels) {
            this._channels = config.channels.map(c => ({
                ch: c.ch ?? 0,
                pressure: c.pressure ?? 101.3,
                label: c.label ?? `ch${c.ch ?? 0}`,
            }));
        } else {
            this._channels = [{ ch: 0, pressure: config.initialPressure ?? 101.3, label: "default" }];
        }
        this._interval = null;
        // Phase 5.4 commit iv (e-4): params.dalton.sensor 외부화 (caller 가 전달)
        this._intervalMs = (typeof config === "object" && config.intervalMs != null) ? config.intervalMs : 50;
        this._noiseSigma = (typeof config === "object" && config.noiseSigma != null) ? config.noiseSigma : 0.1;
        this.connected = false;
    }

    setPressure(value, ch = 0) {
        const c = this._channels.find(x => x.ch === ch);
        if (c) c.pressure = value;
    }

    // Phase 5.4 commit iii: 일원화 — 시뮬 본체에서 매 frame 호출.
    // interval 우회, 즉시 1회 emit. 노이즈 추가 X (mock deterministic 보존).
    // 노이즈는 interval 경로 (_startInterval) 에서만 적용.
    setPressureImmediate(value, ch = 0) {
        const c = this._channels.find(x => x.ch === ch);
        if (c) c.pressure = value;
        this._emit({
            sensor: "pressure",
            value: value,
            unit: "kPa",
            timestamp: performance.now(),
            ch: ch,
        });
    }

    _startInterval() {
        if (this._interval !== null) return;
        this._interval = setInterval(() => {
            for (const c of this._channels) {
                const noisy = c.pressure + this._gaussianNoise() * this._noiseSigma;
                this._emit({
                    sensor: "pressure",
                    value: noisy,
                    unit: "kPa",
                    timestamp: performance.now(),
                    ch: c.ch,
                });
            }
        }, this._intervalMs);
    }

    _stopInterval() {
        if (this._interval !== null) {
            clearInterval(this._interval);
            this._interval = null;
        }
    }

    async connect() {
        if (this.connected) return;
        this._startInterval();
        this.connected = true;
        const info = { version: "mock", sensor: "MockSensor", fw: "mock" };
        if (this._channels.length > 1) {
            info.channels = this._channels.map(c => ({ ch: c.ch, sensor: "MockSensor", label: c.label }));
        }
        this._emitEvent("connect", info);
    }

    async disconnect() {
        if (!this.connected) return;
        this._stopInterval();
        this.connected = false;
        this._emitEvent("disconnect");
    }

    async sendCalib(ch) {
        if (typeof ch === "number") {
            const c = this._channels.find(x => x.ch === ch);
            if (c) this._emitEvent("calibrated", { ch: c.ch, p0kPa: c.pressure });
        } else {
            for (const c of this._channels) {
                this._emitEvent("calibrated", { ch: c.ch, p0kPa: c.pressure });
            }
        }
    }

    async sendConfig(rateMs) {
        const r = Math.max(10, Math.min(2000, Number(rateMs) || 50));
        this._intervalMs = r;
        if (this.connected) {
            this._stopInterval();
            this._startInterval();
        }
    }

    getChannels() {
        return this._channels.map(c => ({ ch: c.ch, sensor: "MockSensor", label: c.label }));
    }

    _gaussianNoise() {
        const u1 = Math.random() || 1e-9;
        const u2 = Math.random();
        return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    }
}

class WebSerialSensorSource extends SensorSource {
    static BAUD_RATE = 115200;
    static HELLO_TIMEOUT_MS = 3000;
    static PING_INTERVAL_MS = 2000;
    static LINE_BUFFER_MAX = 4096;

    constructor() {
        super();
        this._port = null;
        this._reader = null;
        this._writer = null;
        this._readLoopPromise = null;
        this._pingTimer = null;
        this._helloTimer = null;
        this._lineBuffer = "";
        this._decoder = new TextDecoder();
        this._encoder = new TextEncoder();

        this.connected = false;
        this.sensorLabel = null;
        this.firmwareVer = null;
        this.isV11 = false;
        this._channels = null;
        this.p0 = null;
        this._framesSeen = 0;          // hello 없이도 데이터가 오는지 (v1.0 fallback 판단)
        this._connectEmitted = false;  // "connect" 이벤트 1회 보장
    }

    async connect() {
        if (!("serial" in navigator)) {
            throw new Error("Web Serial API가 지원되지 않는 브라우저입니다. Chrome/Edge 최신 버전을 사용하���요.");
        }

        try {
            this._port = await navigator.serial.requestPort();
        } catch (e) {
            if (e.name === "NotFoundError") return;
            throw e;
        }

        await this._port.open({ baudRate: WebSerialSensorSource.BAUD_RATE, bufferSize: 4096 });
        this.connected = true;
        this._framesSeen = 0;
        this._connectEmitted = false;
        this._writer = this._port.writable.getWriter();

        this._readLoopPromise = this._readLoop();

        // hello 미수신 3 s: 데이터 프레임이 오고 있으면 v1.0 으로 간주해 연결 표시,
        // 아무것도 안 오면 "연결됨" 대신 오류 안내 (잘못된 포트·보드 미동작 구분).
        this._helloTimer = setTimeout(() => {
            this._helloTimer = null;
            if (this.isV11 || !this.connected) return;
            if (this._framesSeen > 0) {
                this._emitConnectOnce({ version: "1.0", sensor: null, fw: null });
            } else {
                this._emitEvent("error", { msg: "3초 동안 센서 데이터가 없습니다 — 포트 선택·보드 전원·펌웨어를 확인하세요." });
            }
        }, WebSerialSensorSource.HELLO_TIMEOUT_MS);

        this._pingTimer = setInterval(() => {
            this.sendPing().catch(err =>
                this._emitEvent("error", { msg: `ping failed: ${err.message || err}` })
            );
        }, WebSerialSensorSource.PING_INTERVAL_MS);
    }

    async disconnect() {
        this.connected = false;

        if (this._pingTimer) { clearInterval(this._pingTimer); this._pingTimer = null; }
        if (this._helloTimer) { clearTimeout(this._helloTimer); this._helloTimer = null; }

        if (this._reader) {
            try { await this._reader.cancel(); } catch (_) {}
            try { this._reader.releaseLock(); } catch (_) {}
            this._reader = null;
        }
        if (this._writer) {
            try { await this._writer.close(); } catch (_) {}
            try { this._writer.releaseLock(); } catch (_) {}
            this._writer = null;
        }
        if (this._readLoopPromise) {
            try { await this._readLoopPromise; } catch (_) {}
            this._readLoopPromise = null;
        }
        if (this._port) {
            try { await this._port.close(); } catch (_) {}
            this._port = null;
        }

        this.sensorLabel = null;
        this.firmwareVer = null;
        this.isV11 = false;
        this._channels = null;
        this.p0 = null;
        this._lineBuffer = "";
        this._decoder = new TextDecoder();   // 끊긴 멀티바이트 잔여 상태 제거
        this._framesSeen = 0;
        this._connectEmitted = false;

        this._emitEvent("disconnect");
    }

    // Web Serial 규약: break/framing/parity/overrun 같은 비치명 오류 뒤에는 port.readable 이
    // 새 스트림으로 바뀌므로 reader 를 다시 얻어 계속 읽는다. USB 분리 같은 치명 오류 뒤에는
    // readable 이 null → 루프 종료 후 disconnect() 로 정리하고 "disconnect" 이벤트를 낸다
    // (이전: 루프만 멈추고 connected=true 로 남아 UI 가 '연결됨'·마지막 값으로 고정되던 문제).
    async _readLoop() {
        while (this.connected && this._port?.readable) {
            this._reader = this._port.readable.getReader();
            try {
                for (;;) {
                    const { value, done } = await this._reader.read();
                    if (done) break;
                    if (value) this._processChunk(value);
                }
            } catch (err) {
                if (this.connected) {
                    this._emitEvent("error", { msg: `read loop: ${err.message || err}` });
                }
            } finally {
                try { this._reader?.releaseLock(); } catch (_) {}
                this._reader = null;
            }
        }
        // disconnect() 가 이 promise 를 await 하므로 여기서는 await 하지 않음
        if (this.connected) this.disconnect();
    }

    _emitConnectOnce(info) {
        if (this._connectEmitted) return;
        this._connectEmitted = true;
        this._emitEvent("connect", info);
    }

    _processChunk(uint8Array) {
        this._lineBuffer += this._decoder.decode(uint8Array, { stream: true });

        if (this._lineBuffer.length > WebSerialSensorSource.LINE_BUFFER_MAX) {
            this._emitEvent("error", { msg: "line buffer overflow, reset" });
            this._lineBuffer = "";
            return;
        }

        let idx;
        while ((idx = this._lineBuffer.indexOf("\n")) !== -1) {
            const line = this._lineBuffer.slice(0, idx).trim();
            this._lineBuffer = this._lineBuffer.slice(idx + 1);
            if (line) this._parseLine(line);
        }
    }

    _parseLine(line) {
        let helloInfo = null;
        const emitEvent = (type, payload) => {
            if (type === "connect" && payload &&
                (payload.version === "1.1" || payload.version === "1.2")) {
                helloInfo = payload;
                this._connectEmitted = true;
            }
            this._emitEvent(type, payload);
        };
        const { isHello } = parseV11Line(
            line,
            (frame) => {
                this._framesSeen++;
                // hello 없이 시작한 보드 (이미 동작 중) — 타임아웃 후 첫 프레임에 v1.0 연결 표시
                if (!this.isV11 && !this._helloTimer) {
                    this._emitConnectOnce({ version: "1.0", sensor: null, fw: null });
                }
                this._emit(frame);
            },
            emitEvent
        );
        if (isHello) {
            this.isV11 = true;
            this.sensorLabel = helloInfo?.sensor || null;
            this.firmwareVer = helloInfo?.fw || null;
            this._channels = helloInfo?.channels || null;
            if (this._helloTimer) {
                clearTimeout(this._helloTimer);
                this._helloTimer = null;
            }
        }
    }

    async _sendJson(obj) {
        if (!this._writer) throw new Error("not connected");
        await this._writer.write(this._encoder.encode(JSON.stringify(obj) + "\n"));
    }

    async sendPing() {
        return this._sendJson({ t: "ping" });
    }

    async sendCalib(ch) {
        const msg = { t: "calib" };
        if (typeof ch === "number") msg.ch = ch;
        return this._sendJson(msg);
    }

    async sendConfig(rateMs) {
        return this._sendJson({ t: "cfg", rate: rateMs });
    }

    getChannels() { return this._channels; }
}

// WebSocketSensorSource — 개발용 펌웨어 에뮬레이터 연결
class WebSocketSensorSource extends SensorSource {
    static DEFAULT_URL = "ws://localhost:8787";
    static HELLO_TIMEOUT_MS = 3000;
    static PING_INTERVAL_MS = 2000;

    constructor(url = WebSocketSensorSource.DEFAULT_URL) {
        super();
        this._url = url;
        this._ws = null;
        this._pingTimer = null;
        this._helloTimer = null;
        this.connected = false;
        this.isV11 = false;
        this.sensorLabel = null;
        this.firmwareVer = null;
        this._channels = null;
        this.p0 = null;
    }

    async connect() {
        return new Promise((resolve, reject) => {
            let settled = false;
            try {
                this._ws = new WebSocket(this._url);
            } catch (e) {
                reject(new Error(`WebSocket 생성 실패: ${e.message || e}`));
                return;
            }

            this._helloTimer = setTimeout(() => {
                if (!this.isV11 && this.connected) {
                    this._emitEvent("connect", { version: "1.0", sensor: null, fw: null });
                }
            }, WebSocketSensorSource.HELLO_TIMEOUT_MS);

            this._ws.onopen = () => {
                this.connected = true;
                this._pingTimer = setInterval(() => {
                    this._sendJson({ t: "ping" });
                }, WebSocketSensorSource.PING_INTERVAL_MS);
                settled = true;
                resolve();
            };

            this._ws.onmessage = (event) => {
                const line = (typeof event.data === "string" ? event.data : "").trim();
                if (!line) return;
                let helloInfo = null;
                const emitEvent = (type, payload) => {
                    if (type === "connect" && payload &&
                        (payload.version === "1.1" || payload.version === "1.2")) {
                        helloInfo = payload;
                    }
                    this._emitEvent(type, payload);
                };
                const { isHello } = parseV11Line(
                    line,
                    (frame) => this._emit(frame),
                    emitEvent
                );
                if (isHello) {
                    this.isV11 = true;
                    this.sensorLabel = helloInfo?.sensor || null;
                    this.firmwareVer = helloInfo?.fw || null;
                    this._channels = helloInfo?.channels || null;
                    if (this._helloTimer) {
                        clearTimeout(this._helloTimer);
                        this._helloTimer = null;
                    }
                }
            };

            this._ws.onclose = () => {
                const wasConnected = this.connected;
                this._clearTimers();
                this.connected = false;
                this._ws = null;
                if (wasConnected) this._emitEvent("disconnect");
            };

            this._ws.onerror = () => {
                this._clearTimers();
                const msg = `WebSocket 연결 실패 (${this._url})`;
                if (!settled) {
                    settled = true;
                    reject(new Error(msg));
                } else {
                    this._emitEvent("error", { msg });
                }
            };
        });
    }

    async disconnect() {
        this._clearTimers();
        if (this._ws) {
            try { this._ws.close(); } catch (_) {}
            this._ws = null;
        }
        if (this.connected) {
            this.connected = false;
            this._emitEvent("disconnect");
        }
        this.isV11 = false;
        this.sensorLabel = null;
        this.firmwareVer = null;
        this._channels = null;
        this.p0 = null;
    }

    _clearTimers() {
        if (this._pingTimer) { clearInterval(this._pingTimer); this._pingTimer = null; }
        if (this._helloTimer) { clearTimeout(this._helloTimer); this._helloTimer = null; }
    }

    _sendJson(obj) {
        if (!this._ws || this._ws.readyState !== WebSocket.OPEN) return;
        try { this._ws.send(JSON.stringify(obj)); } catch (_) {}
    }

    async sendPing()          { this._sendJson({ t: "ping" }); }
    async sendCalib(ch) {
        const msg = { t: "calib" };
        if (typeof ch === "number") msg.ch = ch;
        this._sendJson(msg);
    }
    async sendConfig(rateMs)  { this._sendJson({ t: "cfg", rate: rateMs }); }
    getChannels() { return this._channels; }
}

// Manager wraps a swappable SensorSource with calibration pipeline.
// Persists onData / on(...) subscriptions across mode switches.
// v1.2: 멀티채널 지원 + 캘리브 후처리 (zero offset).
function createSensorManager(config = 101.3) {
    // config: number (하위 호환) 또는 { initialPressure, channels: [...], mockIntervalMs?, mockNoiseSigma? }
    const isLegacy = typeof config === "number";
    const initialPressure = isLegacy ? config : (config.initialPressure ?? 101.3);
    const channelConfig = isLegacy ? null : (config.channels || null);
    // Phase 5.4 commit iv (e-4): MockSensorSource 외부화 옵션 pass-through
    const mockIntervalMs = isLegacy ? null : (config.mockIntervalMs ?? null);
    const mockNoiseSigma = isLegacy ? null : (config.mockNoiseSigma ?? null);

    const manager = {
        source: null,
        mode: null,
        _dataCallbacks: [],
        _channelCallbacks: {},   // { [ch]: [cb, ...] }
        _eventCallbacks: {},
        _calibOffsets: {},       // { [ch]: offset_kPa }
        _initialPressure: initialPressure,
        _channelConfig: channelConfig,
        // Phase 5.4: outlier 가드 state (채널별)
        _lastValidValue: {},     // { [ch]: lastValidKPa }
        _medianBuffer: {},       // { [ch]: [v1, v2, v3] }
        _lastWarnTime: {},       // { [ch_type]: timestampMs }

        _rateLimitedWarn(ch, type, msg) {
            const key = `${ch}_${type}`;
            const now = Date.now();
            const last = this._lastWarnTime[key] || 0;
            if (now - last >= GUARD_WARN_INTERVAL_MS) {
                console.warn(`[outlier guard] ${msg}`);
                this._lastWarnTime[key] = now;
            }
        },

        // 가드 → 캘리브 순서 (clean 값에 캘리브). 반환 null = silent drop.
        _applyOutlierGuard(rawData) {
            const ch = rawData.ch ?? 0;

            // 1. NaN / undefined / null — silent drop
            if (rawData.value == null || isNaN(rawData.value)) {
                return null;
            }

            // 2. 음수 (≤ 0 kPa) — 이전 유효값 유지, 없으면 drop
            if (rawData.value <= GUARD_NEGATIVE_THRESHOLD_KPA) {
                this._rateLimitedWarn(ch, "negative",
                    `ch${ch} 음수 reject: ${rawData.value.toFixed(2)} kPa`);
                if (this._lastValidValue[ch] != null) {
                    rawData.value = this._lastValidValue[ch];
                } else {
                    return null;
                }
            }

            // 3. saturation (≥ 1600 kPa) clip
            if (rawData.value >= GUARD_SATURATION_KPA) {
                this._rateLimitedWarn(ch, "saturation",
                    `ch${ch} saturation clip: ${rawData.value.toFixed(2)} → ${GUARD_SATURATION_KPA} kPa`);
                rawData.value = GUARD_SATURATION_KPA;
            }

            // 4. median(3) spike filter
            if (!this._medianBuffer[ch]) this._medianBuffer[ch] = [];
            this._medianBuffer[ch].push(rawData.value);
            if (this._medianBuffer[ch].length > GUARD_MEDIAN_WINDOW) {
                this._medianBuffer[ch].shift();
            }
            if (this._medianBuffer[ch].length === GUARD_MEDIAN_WINDOW) {
                rawData.value = median3(this._medianBuffer[ch]);
            }

            // 5. 마지막 유효값 갱신
            this._lastValidValue[ch] = rawData.value;
            return rawData;
        },

        _applyCalibration(data) {
            const ch = data.ch ?? 0;
            const offset = this._calibOffsets[ch] ?? 0;
            if (offset === 0) return data;
            return {
                ...data,
                raw_kPa: data.value,
                value: data.value - offset,
            };
        },

        _dispatchData(rawData) {
            // mock = 시뮬 본체가 만든 값 → outlier 가드(특히 median(3) 의 1-샘플 지연) 우회.
            // setPressureImmediate 직후 같은 프레임에서 값을 읽는 경로(돌턴 resetExperiment →
            // rebuildParticleSystem)가 이전 값을 읽어 입자 수가 틀어지던 문제 방지. NaN 만 차단.
            const guarded = (this.mode === "mock")
                ? ((rawData.value == null || isNaN(rawData.value)) ? null : rawData)
                : this._applyOutlierGuard(rawData);
            if (guarded == null) return;  // silent drop
            const data = this._applyCalibration(guarded);
            for (const cb of this._dataCallbacks) cb(data);
            const ch = data.ch ?? 0;
            const chCbs = this._channelCallbacks[ch];
            if (chCbs) {
                for (const cb of chCbs) cb(data);
            }
        },

        _handleCalibrated(payload) {
            // v1.2: { ch, p0kPa }  v1.1 호환: number
            const ch = (typeof payload === "object" && payload !== null) ? (payload.ch ?? 0) : 0;
            const p0 = (typeof payload === "object" && payload !== null) ? payload.p0kPa : payload;
            if (typeof p0 === "number") {
                this._calibOffsets[ch] = p0 - P_ATM_KPA;
            }
        },

        _resetChannelState() {
            this._calibOffsets = {};
            // Phase 5.4: outlier 가드 state 리셋 (이전 잔재 방지)
            this._lastValidValue = {};
            this._medianBuffer = {};
            this._lastWarnTime = {};
        },

        _modeGen: 0,

        async setMode(mode) {
            if (this.mode === mode && this.source?.connected) return;
            // 세대 번호 — await 중 더 새 setMode 가 들어오면 이 호출은 소스를 만들지 않고 종료
            // (이전: 빠른 연속 클릭 시 소스가 2개 생겨 버려진 mock 이 계속 데이터를 보내던 문제)
            const gen = ++this._modeGen;
            if (this.source) {
                // 이전 소스 정리는 SET_MODE_DISCONNECT_WAIT_MS 까지만 기다린다 — 응답 없는 Vernier 의 close() 는
                // 명령 타임아웃(명령당 5 s)까지 걸려, 그동안 새 소스가 없으면 시뮬레이션 슬라이더가 반응하지 않았음.
                // 나머지 정리는 뒤에서 계속되고, 교체된 소스의 이벤트·데이터는 아래 필터로 막힘.
                let closing;
                try { closing = Promise.resolve(this.source.disconnect()); } catch (_) { closing = Promise.resolve(); }
                await Promise.race([
                    closing.catch(() => {}),
                    new Promise((r) => setTimeout(r, SET_MODE_DISCONNECT_WAIT_MS)),
                ]);
            }
            if (gen !== this._modeGen) return;

            let src;
            if (mode === "real") {
                src = new WebSerialSensorSource();
            } else if (mode === "ws") {
                src = new WebSocketSensorSource();
            } else if (mode === "vernier") {
                src = new VernierBridgeSensorSource();
            } else {
                // Phase 5.4 commit iv (e-4): mockIntervalMs / mockNoiseSigma 전달
                const mockOpts = {};
                if (mockIntervalMs != null) mockOpts.intervalMs = mockIntervalMs;
                if (mockNoiseSigma != null) mockOpts.noiseSigma = mockNoiseSigma;
                src = channelConfig
                    ? new MockSensorSource({ channels: channelConfig, ...mockOpts })
                    : new MockSensorSource(typeof this._initialPressure === "number"
                        ? this._initialPressure
                        : { initialPressure: this._initialPressure, ...mockOpts });
            }
            this.source = src;
            this.mode = mode;
            this._resetChannelState();

            // Data callbacks: route through calibration pipeline (현재 소스만 — 교체된 소스의 잔여 emit 무시)
            src.onData((rawData) => { if (this.source === src) this._dispatchData(rawData); });

            // Intercept calibrated events for offset computation
            src.on("calibrated", (payload) => { if (this.source === src) this._handleCalibrated(payload); });

            // 연결이 끊기면 (USB 분리·재연결 포함) 캘리브 offset·가드 상태도 초기화 —
            // UI 의 '미보정' 표시와 일치시키고, 다른 센서에 이전 offset 이 적용되지 않게 함.
            // 외부 구독보다 먼저 등록 → UI disconnect 핸들러가 초기화된 상태를 봄.
            src.on("disconnect", () => { if (this.source === src) this._resetChannelState(); });

            // Re-attach persisted event subscriptions (except calibrated, handled above).
            // 현재 소스의 이벤트만 UI 로 — 교체된 소스(예: 연결 중에 버려진 Vernier)가 나중에 보내는
            // 'connect'·'disconnect' 가 새 모드 화면을 '연결됨'/'연결 안 됨'으로 바꾸지 않게 (데이터 경로와 같은 확인)
            for (const [type, cbs] of Object.entries(this._eventCallbacks)) {
                for (const cb of cbs) src.on(type, (payload) => { if (this.source === src) cb(payload); });
            }

            if (mode === "mock") {
                await src.connect();
            } else if (mode === "ws") {
                await src.connect();
            }
            // Real / Vernier: wait for user gesture (포트 선택 / BLE selectDevice).
        },

        // 모든 채널 데이터 수신 (보일 하위 호환)
        onData(cb) {
            this._dataCallbacks.push(cb);
        },

        // 특정 채널만 필터링하여 수신
        onChannelData(ch, cb) {
            if (!this._channelCallbacks[ch]) this._channelCallbacks[ch] = [];
            this._channelCallbacks[ch].push(cb);
        },

        on(type, cb) {
            if (!this._eventCallbacks[type]) this._eventCallbacks[type] = [];
            this._eventCallbacks[type].push(cb);
            const src = this.source;
            if (src) src.on(type, (payload) => { if (this.source === src) cb(payload); });
        },

        async sendCalib(ch) {
            if (this.source) return this.source.sendCalib(ch);
        },

        async sendConfig(rateMs) {
            if (this.source) return this.source.sendConfig(rateMs);
        },

        getChannels() {
            return this.source?.getChannels() || null;
        },

        getCalibOffset(ch = 0) {
            return this._calibOffsets[ch] ?? 0;
        },

        isCalibrated(ch = 0) {
            return ch in this._calibOffsets;
        },
    };
    return manager;
}
