// Vernier Go Direct bridge — godirect-js UMD CDN 의존 (@vernier/godirect@1.8.3).
// 단일 enabled 센서를 SensorSource frame shape (kPa)로 변환해 _emit.
// 연결 방식: 블루투스(Web Bluetooth, 기본) 또는 USB 케이블(WebHID).
//   godirect.selectDevice(true)  = navigator.bluetooth.requestDevice (namePrefix 'GDX')
//   godirect.selectDevice(false) = navigator.hid.requestDevice (Vernier vendorId 0x08f7)
// 멀티채널·캘리브는 1차 검증 범위 외.
// 전역 vernierDescribeError(err, transport) = 연결 오류 → 교사용 한국어 안내 (보일 ui.js initSensorPanel·증기 압력 vapor-mbl.js 공통).

// 시간 상한 — godirect 1.8.3 명령 응답 타임아웃은 명령당 5 s (Device.js _queueWriteCommand)
const VERNIER_CLOSE_TIMEOUT_MS = 1500;          // 정상 종료(측정 중지·DISCONNECT 명령)를 기다리는 최대 시간 — 넘으면 원시 장치를 직접 닫음
const VERNIER_BT_AVAILABILITY_WAIT_MS = 1000;   // getAvailability 응답 대기 상한 (클릭 직후라야 기기 선택 창이 열리므로 짧게)
const VERNIER_USB_IDS = { vendorId: 0x08f7, productId: 0x0010 };   // godirect selectDevice(false) 의 HID 필터와 같음

function vernierWithTimeout(promise, ms, fallbackValue) {
    return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(fallbackValue), ms);
        Promise.resolve(promise).then(
            (v) => { clearTimeout(timer); resolve(v); },
            () => { clearTimeout(timer); resolve(fallbackValue); },
        );
    });
}

// 교사에게 그대로 보여 줄 한국어 안내 오류 (vernierDescribeError 가 원문 표시 없이 그대로 돌려줌)
function vernierGuideError(message, name = "VernierGuideError") {
    const err = new Error(message);
    err.name = name;
    err.vernierGuide = true;
    return err;
}

// godirect 1.8.3 · Web Bluetooth · WebHID 연결 오류 → 교사용 한국어 안내 + 괄호 안 원문(진단용).
// 근거로 삼은 것만 구분한다:
//  - godirect 소스 문구: 'No device selected.'(USB 선택 창 취소 — WebHID 는 빈 목록을 돌려줌),
//    'Device Open Failed [<원래 오류>]'(createDevice 가 열기 실패를 감쌈), 'write command timed out after 5s'
//    (명령 응답 없음), 'Expected command and response characteristics not found'(블루투스 GATT 연결·서비스 실패),
//    'No Web Bluetooth support.'·'No Web HID support.'
//  - 명세의 DOMException 이름: requestDevice 의 NotFoundError(고른 기기 없음)·SecurityError(클릭 없이 호출·정책 차단),
//    HIDDevice.open() 의 InvalidStateError(이미 열림)·NotAllowedError(운영체제가 열기 거부), GATT 의 NetworkError.
// 브라우저별 영문 문구는 맞춰 보지 않는다 — 모르는 오류는 일반 안내 + 원문.
function vernierDescribeError(err, transport) {
    if (err && err.vernierGuide) return err.message;
    const name = (err && err.name) || "";
    const msg = String((err && err.message) || err || "");
    const raw = name && name !== "Error" && !msg.startsWith(name) ? `${name}: ${msg}` : msg;
    const withRaw = (text) => (raw ? `${text} (${raw})` : text);
    const usb = transport === "usb";

    if (/No device selected/i.test(msg)) {
        return withRaw("센서를 고르지 않았습니다. USB 케이블이 꽂혀 있고 센서가 켜져 있는지 확인한 뒤 다시 누르세요.");
    }
    if (/timed out/i.test(msg)) {
        return withRaw("센서가 응답하지 않습니다. 센서 전원을 껐다 켠 뒤(USB는 케이블을 다시 꽂고) 다시 연결하세요.");
    }
    if (/InvalidStateError/.test(name) || /InvalidStateError/.test(msg)) {
        return withRaw("센서가 아직 이 페이지에 열려 있습니다. 잠시 뒤 다시 누르고, 계속되면 측정 자료를 저장한 뒤 페이지를 새로고침하세요.");
    }
    if (/NotAllowedError/.test(name) || /NotAllowedError/.test(msg)) {
        return withRaw("센서를 열지 못했습니다. 센서를 쓰는 다른 프로그램(Graphical Analysis 등)을 닫고 USB 케이블을 다시 꽂은 뒤 다시 연결하세요.");
    }
    if (/characteristics not found/i.test(msg) || /NetworkError/.test(name) || /NetworkError/.test(msg)) {
        return withRaw("블루투스로 센서와 통신을 시작하지 못했습니다. 센서를 컴퓨터 가까이 두고 전원을 껐다 켠 뒤 다시 연결하세요. 휴대폰 등 다른 기기에 연결돼 있으면 먼저 끊으세요.");
    }
    if (name === "NotFoundError") {
        return withRaw("센서를 고르지 않았거나 찾지 못했습니다. 센서 전원과 컴퓨터의 블루투스가 켜져 있는지 확인하고 다시 누르세요. 블루투스로 안 되면 USB 케이블로 연결한 뒤 [🔌 USB로 연결]을 누르세요.");
    }
    if (name === "SecurityError") {
        return withRaw("브라우저가 센서 연결을 막았습니다. 연결 버튼을 다시 눌러 주세요. 계속 막히면 다른 연결 방식이나 다른 컴퓨터를 쓰세요.");
    }
    if (/No Web (Bluetooth|HID) support/i.test(msg)) {
        return withRaw("이 브라우저에서는 이 방식으로 센서를 연결할 수 없습니다. 컴퓨터의 크롬 또는 엣지를 쓰세요.");
    }
    if (/Device Open Failed/i.test(msg)) {
        return withRaw(usb
            ? "센서를 열지 못했습니다. USB 케이블을 다시 꽂고 센서 전원을 확인한 뒤 다시 연결하세요."
            : "센서를 열지 못했습니다. 센서 전원을 껐다 켠 뒤 다시 연결하세요.");
    }
    return withRaw("센서를 연결하지 못했습니다. 센서 전원을 껐다 켠 뒤 다시 연결하세요.");
}

// godirect Device 닫기. 정상 종료(측정 중지·DISCONNECT)는 응답 없는 기기에서 명령당 5 s 까지 걸리므로
// VERNIER_CLOSE_TIMEOUT_MS 만 기다리고, 그래도 안 끝나면 원시 장치(HIDDevice·GATT)를 직접 닫는다
// — USB 핸들이 열린 채 남으면 같은 페이지에서 다시 연결할 때 'already open'(InvalidStateError)로 계속 실패함.
// godirect 1.8.3 내부 구조 사용: Device.deviceWriteInterval(10 ms 쓰기 타이머), Device.device(전송 어댑터)
//   .webUsbNativeDevice(HIDDevice) / .webBluetoothNativeDevice(BluetoothDevice).
async function vernierReleaseDevice(device) {
    if (!device) return;
    let closed = false;
    try {
        if (typeof device.close === "function") {
            closed = await vernierWithTimeout(Promise.resolve(device.close()).then(() => true), VERNIER_CLOSE_TIMEOUT_MS, false);
        }
    } catch (_) {}
    if (closed) return;
    try { clearInterval(device.deviceWriteInterval); } catch (_) {}
    const adapter = device.device;
    try {
        const hid = adapter && adapter.webUsbNativeDevice;
        if (hid && hid.opened && typeof hid.close === "function") await vernierWithTimeout(hid.close(), 1000, null);
    } catch (_) {}
    try {
        const gatt = adapter && adapter.webBluetoothNativeDevice && adapter.webBluetoothNativeDevice.gatt;
        if (gatt && gatt.connected && typeof gatt.disconnect === "function") gatt.disconnect();
    } catch (_) {}
}

// godirect createDevice 는 열기(open)에 실패하면 Device 를 버리고 오류만 던진다 → 이미 연 HIDDevice 가 열린 채 남음.
// 이 페이지에 허용된 Vernier HID 장치 가운데 열린 것을 닫아 다음 [🔌 USB로 연결]이 되게 한다
// (한 페이지에서 Vernier 연결은 한 번에 하나뿐이라 다른 연결을 닫을 일은 없음).
async function vernierCloseOpenedUsbDevices() {
    try {
        if (typeof navigator === "undefined" || !navigator.hid || typeof navigator.hid.getDevices !== "function") return;
        const devices = await vernierWithTimeout(navigator.hid.getDevices(), 1000, []);
        for (const d of devices || []) {
            if (d && d.opened && d.vendorId === VERNIER_USB_IDS.vendorId && d.productId === VERNIER_USB_IDS.productId) {
                try { await vernierWithTimeout(d.close(), 1000, null); } catch (_) {}
            }
        }
    } catch (_) {}
}

class VernierBridgeSensorSource extends SensorSource {
    constructor() {
        super();
        this._device = null;
        this._sensor = null;
        this._onValueChanged = null;
        this._onDeviceClosed = null;
        this._onHidDisconnect = null;
        this._connecting = false;
        this._abortRequested = false;   // 연결 진행 중 disconnect() 요청 — 기기 선택·열기가 끝나면 닫고 AbortError
        this.transport = null;   // "ble" | "usb" — 연결된 방식
        this.connected = false;
    }

    // 브라우저 지원 여부 (UI 버튼 표시용)
    static supports(transport) {
        if (typeof navigator === "undefined") return false;
        return transport === "usb" ? Boolean(navigator.hid) : Boolean(navigator.bluetooth);
    }

    // options.transport: "ble"(기본) | "usb". 반드시 클릭 핸들러 안에서 호출 (기기 선택 창 = user gesture 필요).
    async connect({ transport = "ble" } = {}) {
        if (this.connected || this._connecting) return;   // 중복 클릭 — 두 번째 기기 선택 창/이중 연결 방지

        // 가드 1: UMD 로드 확인 (defer script 미로딩 / CDN 차단 / 이름 mismatch 대비).
        const gd = window.godirect ?? window.GoDirect ?? window.goDirect;
        if (!gd || typeof gd.selectDevice !== "function") {
            throw vernierGuideError(
                "Vernier 연결 라이브러리(godirect)를 불러오지 못했습니다. " +
                "인터넷 연결이나 학교 네트워크의 unpkg.com 차단 여부를 확인한 뒤 새로고침하세요."
            );
        }

        // 가드 2: 브라우저 지원 확인.
        const useUsb = transport === "usb";
        if (useUsb && !navigator.hid) {
            throw vernierGuideError(
                "이 브라우저는 USB 센서 연결(WebHID)을 지원하지 않습니다. " +
                "컴퓨터의 크롬 또는 엣지에서 실행하세요."
            );
        }
        if (!useUsb && !navigator.bluetooth) {
            throw vernierGuideError(
                "이 브라우저는 블루투스 센서 연결(Web Bluetooth)을 지원하지 않습니다. " +
                "크롬 또는 엣지에서 실행하세요 (iOS Safari, Firefox 미지원)."
            );
        }

        this._connecting = true;
        this._abortRequested = false;
        let device = null;
        let sensor = null;
        try {
            // 가드 3: 이 컴퓨터에서 블루투스를 쓸 수 있는지 (Web Bluetooth getAvailability — 블루투스 장치가 없거나
            // 사용이 막혀 있으면 false). 이때 requestDevice 는 선택 창 없이 NotFoundError 로 끝나 '선택 취소'처럼 보이므로 먼저 확인.
            // 선택 창은 클릭 직후에만 열리므로 응답을 오래 기다리지 않는다 (모르면 그대로 진행).
            if (!useUsb && typeof navigator.bluetooth.getAvailability === "function") {
                const available = await vernierWithTimeout(
                    navigator.bluetooth.getAvailability(), VERNIER_BT_AVAILABILITY_WAIT_MS, true);
                if (available === false) {
                    throw vernierGuideError(
                        "이 컴퓨터에서는 블루투스를 쓸 수 없습니다(블루투스 장치가 없거나 사용이 막혀 있음). " +
                        "USB 케이블로 센서를 연결한 뒤 [🔌 USB로 연결]을 누르세요."
                    );
                }
            }
            if (this._abortRequested) throw vernierGuideError("센서 연결을 취소했습니다.", "AbortError");

            // godirect 1.8.3: 인자 없음/true = 블루투스, false = USB(WebHID).
            // 선택 후 open + 기본 센서 측정 시작까지 수행된 Device 를 돌려준다.
            device = await gd.selectDevice(!useUsb);
            // 기다리는 동안 이 소스가 버려졌으면(모드 전환) 센서를 쥔 채 남지 않게 닫고 끝냄
            if (this._abortRequested) throw vernierGuideError("센서 연결을 취소했습니다.", "AbortError");
            sensor = device.sensors.find(s => s.enabled) ?? device.sensors[0];
            if (!sensor) {
                throw vernierGuideError("Vernier 기기에 사용할 수 있는 센서가 없습니다.");
            }

            // 단위 검증 — 다운스트림이 kPa 하드코딩이라 silent bug 방지.
            if (sensor.unit !== "kPa") {
                throw vernierGuideError(
                    `Vernier 센서 단위가 'kPa'가 아닙니다 (실제: '${sensor.unit}'). ` +
                    `기체 압력 센서(Go Direct Gas Pressure, GDX-GP)를 연결하세요.`
                );
            }

            this._onValueChanged = (s) => {
                this._emit({
                    sensor: "pressure",
                    value: s.value,
                    unit: "kPa",
                    timestamp: performance.now(),
                    ch: 0,
                    raw: { vernierName: s.name, vernierUnit: s.unit },
                });
            };
            sensor.on("value-changed", this._onValueChanged);

            // 연결 끊김 감지.
            //  - 블루투스(전원 꺼짐·거리 초과): godirect Device 가 "device-closed" emit.
            //  - USB 케이블 분리: godirect 는 알리지 않으므로 navigator.hid 의 disconnect 이벤트로 감지.
            // 구독하지 않으면 connected=true 로 남아 UI 가 마지막 값을 계속 표시함.
            this._onDeviceClosed = () => { if (this.connected) this.disconnect(); };
            device.on("device-closed", this._onDeviceClosed);
            if (useUsb && navigator.hid?.addEventListener) {
                const nativeHid = device.device?.webUsbNativeDevice ?? null;
                this._onHidDisconnect = (e) => {
                    if (!this.connected) return;
                    if (!nativeHid || e.device === nativeHid) this.disconnect();
                };
                navigator.hid.addEventListener("disconnect", this._onHidDisconnect);
            }

            // 수집값 배열 누적 끄기 — 기본(keepValues=true)은 측정 내내 sensor.values 에 쌓임 (긴 증기 압력 측정 대비)
            device.keepValues = false;
            device.start(100);  // 10 Hz, GDX-GP 50 Hz max 한도 내.

            this._device = device;
            this._sensor = sensor;
            this.transport = useUsb ? "usb" : "ble";
            this.connected = true;
        } catch (err) {
            // 선택 취소(NotFoundError) 포함 — 열린 기기가 있으면 닫고 오류 전달
            if (this._onHidDisconnect && navigator.hid?.removeEventListener) {
                navigator.hid.removeEventListener("disconnect", this._onHidDisconnect);
            }
            this._onHidDisconnect = null;
            try {
                if (sensor && this._onValueChanged && typeof sensor.off === "function") {
                    sensor.off("value-changed", this._onValueChanged);
                }
            } catch (_) {}
            try {
                if (device && this._onDeviceClosed && typeof device.off === "function") {
                    device.off("device-closed", this._onDeviceClosed);
                }
            } catch (_) {}
            this._onValueChanged = null;
            this._onDeviceClosed = null;
            if (device) {
                await vernierReleaseDevice(device);
            } else if (useUsb) {
                // 열다 실패한 HIDDevice 는 godirect 가 돌려주지 않으므로 직접 찾아 닫음 (같은 페이지 재연결 'already open' 방지)
                await vernierCloseOpenedUsbDevices();
            }
            throw err;
        } finally {
            this._connecting = false;
            this._abortRequested = false;
        }

        this._emitEvent("connect", {
            version: "vernier",
            sensor: device.name || this._sensor?.name || "Vernier GDX",
            fw: null,
            transport: this.transport,
        });
    }

    async disconnect() {
        if (this._connecting && !this.connected) {
            // 연결 진행 중(선택 창·열기) — 끝나는 대로 connect() 가 기기를 닫고 AbortError 로 끝낸다
            // (이전: 그대로 연결이 완료돼 버려진 소스가 센서를 쥔 채 '연결됨'을 알렸음)
            this._abortRequested = true;
            return;
        }
        if (!this.connected) return;
        this.connected = false;
        const device = this._device;
        const sensor = this._sensor;
        try {
            // godirect EventEmitter: off(eventName, handler)
            if (sensor && this._onValueChanged && typeof sensor.off === "function") {
                sensor.off("value-changed", this._onValueChanged);
            }
        } catch (_) {}
        try {
            if (device && this._onDeviceClosed && typeof device.off === "function") {
                device.off("device-closed", this._onDeviceClosed);
            }
        } catch (_) {}
        try {
            if (this._onHidDisconnect && navigator.hid?.removeEventListener) {
                navigator.hid.removeEventListener("disconnect", this._onHidDisconnect);
            }
        } catch (_) {}
        this._device = null;
        this._sensor = null;
        this._onValueChanged = null;
        this._onDeviceClosed = null;
        this._onHidDisconnect = null;
        this.transport = null;
        // UI 에 먼저 '연결 끊김' 반영 — 응답 없는 기기(분리된 USB 등)의 close() 는
        // godirect 명령 타임아웃(명령당 5 s)까지 걸릴 수 있어 그 뒤에 알리면 화면이 수 초간 '연결됨'으로 남음.
        this._emitEvent("disconnect");
        // 닫기는 최대 VERNIER_CLOSE_TIMEOUT_MS 만 기다리고, 안 끝나면 원시 장치를 직접 닫음 (재연결 'already open' 방지)
        if (device) await vernierReleaseDevice(device);
    }
}
