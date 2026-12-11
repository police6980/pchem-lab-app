// Vernier Go Direct bridge — godirect-js UMD 로컬 사본 의존 (web/vendor/@vernier/godirect@1.8.3, 페이지가 이 파일보다 먼저 로드).
// 단일 enabled 센서를 SensorSource frame shape 로 변환해 _emit — 기본은 기체 압력(kPa).
// new VernierBridgeSensorSource({ kind: "temperature" }) = 온도 센서(°C) 소스 (2026-12-11 — 증기 압력 센서 모드에서
// 압력 센서와 함께 수조 온도를 잼). 소스 하나 = 기기 하나, 두 소스를 따로 연결·해제한다.
// 연결 방식: 블루투스(Web Bluetooth, 기본) 또는 USB 케이블(WebHID).
//   godirect.selectDevice(true)  = navigator.bluetooth.requestDevice (namePrefix 'GDX')
//   godirect.selectDevice(false) = navigator.hid.requestDevice (Vernier vendorId 0x08f7)
// 멀티채널·캘리브는 1차 검증 범위 외.
// 전역 vernierDescribeError(err, transport) = 연결 오류 → 교사용 한국어 안내 (보일 ui.js initSensorPanel·증기 압력 vapor-mbl.js 공통).
// 다른 소스(줄)에 이미 연결한 기기를 또 고르면 (2026-12-11 2단계 — 증기 압력 페이지의 압력·온도 두 줄) 그 기기를 닫지 않고
// "이 기기는 이미 … 로 연결되어 있습니다" 로 안내한다 (err.vernierInUse) — 아래 VERNIER_NATIVE_OWNER.

// 시간 상한 — godirect 1.8.3 명령 응답 타임아웃은 명령당 5 s (Device.js _queueWriteCommand)
const VERNIER_CLOSE_TIMEOUT_MS = 1500;          // 정상 종료(측정 중지·DISCONNECT 명령)를 기다리는 최대 시간 — 넘으면 원시 장치를 직접 닫음
const VERNIER_BT_AVAILABILITY_WAIT_MS = 1000;   // getAvailability 응답 대기 상한 (클릭 직후라야 기기 선택 창이 열리므로 짧게)
const VERNIER_USB_IDS = { vendorId: 0x08f7, productId: 0x0010 };   // godirect selectDevice(false) 의 HID 필터와 같음
const VERNIER_SHARED_SETTLE_MS = 1500;          // 이미 쓰는 기기를 또 골랐을 때, 두 번째 Device 가 보내던 명령이 끝나기를 기다리는 최대 시간
const VERNIER_SAMPLE_PERIOD_MS = 100;           // 측정 주기 10 Hz (GDX-GP 최대 50 Hz 안)

// 센서 종류 (2026-12-11) — kind → 내보내는 값의 이름·단위, 안내에 쓰는 기기 이름
const VERNIER_KINDS = {
    pressure:    { sensor: "pressure",    unit: "kPa", device: "기체 압력 센서(Go Direct Gas Pressure, GDX-GP)" },
    temperature: { sensor: "temperature", unit: "°C",  device: "Go Direct 온도 센서(GDX-TMP 등)" },
};

// 센서 단위 → "pressure" | "temperature" | null. 기기·펌웨어마다 표기가 조금씩 달라 ('°C'·'C'·'degC'·'℃') 묶어서 본다
function vernierUnitKind(unit) {
    const u = String(unit ?? "").trim().toLowerCase().replace(/[\s.]/g, "").replace(/º/g, "°");
    if (u === "kpa") return "pressure";
    if (["°c", "c", "degc", "℃", "celsius", "degcelsius", "degreesc", "degreescelsius"].includes(u)) return "temperature";
    return null;
}

// 이 페이지의 소스가 지금 USB 로 쥐고 있는 HIDDevice — 다른 소스의 'USB 열기 실패 정리'가 닫지 않게 (압력·온도 두 기기를 함께 쓸 때)
const VERNIER_HID_IN_USE = new Set();

// 이 페이지의 소스가 지금 쥐고 있는 원래 기기(native device — 블루투스 BluetoothDevice · USB HIDDevice) → 그 소스 (2026-12-11 2단계).
// 다른 줄에 이미 연결한 기기를 또 고르면:
//  - 블루투스: Web Bluetooth 가 같은 BluetoothDevice 를 돌려주고 godirect 가 그것을 감싼 새 Device 를 연다. 그 Device 를 close() 하면
//    STOP_MEASUREMENTS·DISCONNECT·gatt.disconnect() 로 먼저 연결한 쪽까지 끊긴다 → 여기서 알아보고 닫지 않는다 (vernierQuietSharedDevice).
//  - USB: 이미 열린 HIDDevice 의 open() 이 InvalidStateError 로 거절돼 godirect 가 Device 를 돌려주지 않는다 (먼저 연결한 쪽은 그대로).
// 연결 경로(godirect.selectDevice)는 그대로 둔다 — 고른 뒤에야 알 수 있음. 실물 확인 필요 (docs/19 §12 대상).
const VERNIER_NATIVE_OWNER = new Map();

// godirect 1.8.3 Device → 원래 기기 (전송 어댑터 Device.device 의 webBluetoothNativeDevice / webUsbNativeDevice). 없으면 null
function vernierNativeOf(device) {
    const adapter = device && device.device;
    return (adapter && (adapter.webBluetoothNativeDevice || adapter.webUsbNativeDevice)) || null;
}

// 다른 소스가 이미 쓰는 기기를 골랐을 때의 안내 (그대로 화면에 보임). ownerKind = 그 기기를 쓰는 소스의 종류, wantKind = 지금 연결하려던 종류
const VERNIER_KIND_SHORT = {
    pressure:    { as: "기체 압력 센서", pick: "기체 압력 센서(GDX-GP)" },
    temperature: { as: "온도 센서",      pick: "온도 센서(GDX-TMP 등)" },
};
function vernierInUseText(ownerKind, wantKind, usb = false) {
    const o = VERNIER_KIND_SHORT[ownerKind];
    const w = VERNIER_KIND_SHORT[wantKind];
    const known = Boolean(o && w && ownerKind !== wantKind);
    // USB 는 '어느 기기를 골랐는지'를 돌려받지 못해 (열기 실패) 정황으로 판단 — 문장을 '이미 이 페이지에서 쓰는 기기' 로 시작
    if (usb) return known ? `이미 이 페이지에서 쓰는 기기입니다 (${o.as}로 연결됨). ${w.pick}를 고르세요.` : "이미 이 페이지에서 쓰는 기기입니다.";
    return known ? `이 기기는 이미 ${o.as}로 연결되어 있습니다. ${w.pick}를 고르세요.` : "이 기기는 이미 이 페이지에 연결되어 있습니다.";
}
function vernierInUseError(ownerKind, wantKind, { usb = false } = {}) {
    const err = vernierGuideError(vernierInUseText(ownerKind, wantKind, usb));
    err.vernierInUse = true;
    err.vernierWrongKind = ownerKind === wantKind ? null : ownerKind;   // 페이지의 '다른 칸에서 연결' 덧붙임과 같은 자리 (vernierInUse 면 덧붙이지 않음)
    return err;
}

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
        // '새로고침' 은 권하지 않음 — 증기 압력 센서 모드의 기준·측정점이 사라짐 (2026-12-11 2단계)
        const fix = usb ? "USB 케이블을 뽑았다 다시 꽂은 뒤 다시 연결하세요." : "센서 전원을 껐다 켠 뒤 다시 연결하세요.";
        // 같은 페이지의 다른 줄이 기기를 쓰는 중일 때만 '다시 고르지 않았는지'를 먼저 (그 기기를 뽑으면 그 줄이 끊김).
        // 쓰는 기기가 없으면(보일 화면처럼 센서 줄이 하나이거나 아직 아무것도 연결하지 않음) 기기 쪽 안내만 (2026-12-11 검토 B-F7)
        if (VERNIER_NATIVE_OWNER.size > 0) {
            return withRaw("이미 이 페이지에서 쓰는 기기입니다. 연결해 둔 센서를 다시 고르지 않았는지 확인하세요. 아니라면 " + fix);
        }
        return withRaw("센서가 아직 이 페이지에 열려 있습니다 (앞서 연결했다 끊긴 것일 수 있음). " + fix);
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

// 다른 소스가 쓰는 원래 기기를 감싼 두 번째 godirect Device 를 '닫지 않고' 내려놓는다 (close() 는 먼저 연결한 쪽까지 끊음).
// godirect 1.8.3 을 읽어 확인한 것: selectDevice 는 새 Device 를 열면서 INIT 를 보내고, 기다리지 않는 start() 로 측정 주기 설정·
// START_MEASUREMENTS 를 쓰기 대기열(writeQueue)에 넣은 채 돌려준다 (그 주기는 기기 기본값). 그래서
//   ① 그 대기열이 빌 때까지 기다린 뒤 (최대 VERNIER_SHARED_SETTLE_MS) 쓰기 타이머를 멈추고 값 쌓기를 끔 — 중간에 멈추면 측정이 꺼진 채 남을 수 있음
//   ② 먼저 연결한 쪽의 측정을 start(10 Hz) 로 다시 건다 — 평소 연결 때 selectDevice 직후에 부르는 것과 같은 명령.
// 두 번째 Device 가 응답 알림에 건 리스너는 godirect 안의 이름 없는 함수라 떼지 못한다 (값만 받아 버림 — 연결이 끝나면 함께 사라짐).
// 실물 확인 필요: INIT 가 진행 중인 측정에 미치는 영향, 같은 BluetoothDevice 객체가 돌아오는지.
async function vernierQuietSharedDevice(device, owner) {
    if (!device) return;
    try { device.keepValues = false; } catch (_) {}
    const t0 = Date.now();
    while (Array.isArray(device.writeQueue) && device.writeQueue.length > 0 && Date.now() - t0 < VERNIER_SHARED_SETTLE_MS) {
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    try { clearInterval(device.deviceWriteInterval); } catch (_) {}
    try {
        const first = owner && owner.connected ? owner._device : null;
        if (first && typeof first.start === "function") first.start(VERNIER_SAMPLE_PERIOD_MS);
    } catch (_) {}
}

// godirect createDevice 는 열기(open)에 실패하면 Device 를 버리고 오류만 던진다 → 이미 연 HIDDevice 가 열린 채 남음.
// 이 페이지에 허용된 Vernier HID 장치 가운데 열린 것을 닫아 다음 [🔌 USB로 연결]이 되게 한다.
// 다른 소스가 연결해 쓰고 있는 장치(VERNIER_HID_IN_USE — 증기 압력 페이지의 압력·온도 두 기기)는 닫지 않는다
// (2026-12-11 — 전에는 한 페이지에서 Vernier 연결이 하나뿐이라 열린 것을 모두 닫았음).
// 돌려주는 값 = 닫은 장치 수 (열린 채 남아 있던 것이 있었는지 — 호출한 쪽이 'already open' 의 까닭을 가릴 때 씀).
async function vernierCloseOpenedUsbDevices() {
    let closed = 0;
    try {
        if (typeof navigator === "undefined" || !navigator.hid || typeof navigator.hid.getDevices !== "function") return closed;
        const devices = await vernierWithTimeout(navigator.hid.getDevices(), 1000, []);
        for (const d of devices || []) {
            if (VERNIER_HID_IN_USE.has(d)) continue;
            if (d && d.opened && d.vendorId === VERNIER_USB_IDS.vendorId && d.productId === VERNIER_USB_IDS.productId) {
                try { await vernierWithTimeout(d.close(), 1000, null); } catch (_) {}
                closed++;
            }
        }
    } catch (_) {}
    return closed;
}

class VernierBridgeSensorSource extends SensorSource {
    // options.kind: "pressure"(기본 — 보일·증기 압력의 GDX-GP) | "temperature"(증기 압력 페이지의 수조 온도, 2026-12-11)
    constructor({ kind = "pressure" } = {}) {
        super();
        this.kind = VERNIER_KINDS[kind] ? kind : "pressure";
        this._device = null;
        this._nativeHid = null;         // USB 로 연결했을 때 쥔 HIDDevice (VERNIER_HID_IN_USE 에 등록)
        this._native = null;            // 쥐고 있는 원래 기기 — 블루투스·USB 모두 (VERNIER_NATIVE_OWNER 에 등록)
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

        // 가드 1: UMD 로드 확인 (defer script 미로딩 / 파일 경로 오류 / 이름 mismatch 대비 — 2026-11-27 부터 같은 출처 web/vendor, CDN 안 씀).
        const gd = window.godirect ?? window.GoDirect ?? window.goDirect;
        if (!gd || typeof gd.selectDevice !== "function") {
            throw vernierGuideError(
                "센서 연결 프로그램(godirect)을 불러오지 못했습니다. 페이지를 새로고침하세요. " +
                "계속되면 웹앱 주소를 알려 준 연구진에게 알려 주세요."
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
        let sharedWith = null;   // 고른 기기를 이미 쓰고 있는 다른 소스 (있으면 그 기기는 닫지 않음)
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
            // 다른 줄(소스)에 이미 연결한 기기를 골랐는지 — 원래 기기가 같으면 이 Device 는 닫지 않고 안내만 (아래 catch)
            const picked = vernierNativeOf(device);
            const owner = picked ? VERNIER_NATIVE_OWNER.get(picked) : null;
            if (owner && owner !== this) {
                sharedWith = owner;
                throw vernierInUseError(owner.kind, this.kind);
            }
            // 기다리는 동안 이 소스가 버려졌으면(모드 전환) 센서를 쥔 채 남지 않게 닫고 끝냄
            if (this._abortRequested) throw vernierGuideError("센서 연결을 취소했습니다.", "AbortError");
            const want = this.kind;
            const spec = VERNIER_KINDS[want];
            const sensors = Array.isArray(device.sensors) ? device.sensors : [];
            // 이 소스의 종류와 단위가 맞는 센서 — 켜진 것 먼저, 없으면 꺼진 것을 켬 (여러 채널 기기). 맞는 것이 없으면 아래 안내
            sensor = sensors.find(s => s.enabled && vernierUnitKind(s.unit) === want) ??
                     sensors.find(s => vernierUnitKind(s.unit) === want) ?? null;
            if (sensor && !sensor.enabled && typeof sensor.setEnabled === "function") sensor.setEnabled(true);
            if (!sensor) {
                const first = sensors.find(s => s.enabled) ?? sensors[0];
                if (!first) {
                    throw vernierGuideError("Vernier 기기에 사용할 수 있는 센서가 없습니다.");
                }
                // 단위 검증 — 다운스트림이 kPa·°C 하드코딩이라 silent bug 방지. 다른 종류의 기기를 고른 경우는 따로 안내
                const got = vernierUnitKind(first.unit);
                const err = got === "temperature"
                    ? vernierGuideError(`이 기기는 온도 센서입니다 (단위 '${first.unit}'). ${spec.device}를 고르세요.`)
                    : got === "pressure"
                    ? vernierGuideError(`이 기기는 기체 압력 센서입니다 (단위 '${first.unit}'). ${spec.device}를 고르세요.`)
                    : want === "pressure"
                    ? vernierGuideError(
                        `Vernier 센서 단위가 'kPa'가 아닙니다 (실제: '${first.unit}'). ` +
                        `기체 압력 센서(Go Direct Gas Pressure, GDX-GP)를 연결하세요.`)
                    : vernierGuideError(`Vernier 센서 단위가 '°C'가 아닙니다 (실제: '${first.unit}'). ${spec.device}를 연결하세요.`);
                err.vernierWrongKind = got;   // 페이지가 '그 기기는 다른 칸에서 연결' 같은 안내를 덧붙일 수 있게
                throw err;
            }

            this._onValueChanged = (s) => {
                this._emit({
                    sensor: spec.sensor,
                    value: s.value,
                    unit: spec.unit,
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
            const nativeHid = useUsb ? (device.device?.webUsbNativeDevice ?? null) : null;
            if (nativeHid) {
                this._nativeHid = nativeHid;
                VERNIER_HID_IN_USE.add(nativeHid);
            }
            if (picked) {
                this._native = picked;
                VERNIER_NATIVE_OWNER.set(picked, this);
            }
            if (useUsb && navigator.hid?.addEventListener) {
                this._onHidDisconnect = (e) => {
                    if (!this.connected) return;
                    if (!nativeHid || e.device === nativeHid) this.disconnect();
                };
                navigator.hid.addEventListener("disconnect", this._onHidDisconnect);
            }

            // 수집값 배열 누적 끄기 — 기본(keepValues=true)은 측정 내내 sensor.values 에 쌓임 (긴 증기 압력 측정 대비)
            device.keepValues = false;
            device.start(VERNIER_SAMPLE_PERIOD_MS);  // 10 Hz, GDX-GP 50 Hz max 한도 내.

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
            if (this._nativeHid) VERNIER_HID_IN_USE.delete(this._nativeHid);
            this._nativeHid = null;
            if (this._native && VERNIER_NATIVE_OWNER.get(this._native) === this) VERNIER_NATIVE_OWNER.delete(this._native);
            this._native = null;
            if (device && sharedWith) {
                // 다른 줄이 쓰는 기기 — 닫으면 그쪽까지 끊김. 닫지 않고 내려놓음
                await vernierQuietSharedDevice(device, sharedWith);
            } else if (device) {
                await vernierReleaseDevice(device);
            } else if (useUsb) {
                // 열다 실패한 HIDDevice 는 godirect 가 돌려주지 않으므로 직접 찾아 닫음 (같은 페이지 재연결 'already open' 방지)
                const closedStale = await vernierCloseOpenedUsbDevices();
                // 'already open'(InvalidStateError)인데 열린 채 남아 있던 장치가 없고 다른 소스가 USB 기기를 쓰는 중 = 그 기기를 또 고른 것
                // (열린 장치는 '다른 소스가 쓰는 것' 아니면 '남아 있던 것' 뿐) → 새로고침 대신 무엇을 고를지 안내
                const openFailedInUse = /InvalidStateError/.test(String((err && err.name) || "")) ||
                    /InvalidStateError/.test(String((err && err.message) || err || ""));
                if (openFailedInUse && closedStale === 0) {
                    let usbOwner = null;
                    for (const [native, src] of VERNIER_NATIVE_OWNER) {
                        if (src !== this && src.connected && src.transport === "usb" && VERNIER_HID_IN_USE.has(native)) { usbOwner = src; break; }
                    }
                    if (usbOwner) throw vernierInUseError(usbOwner.kind, this.kind, { usb: true });
                }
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
            kind: this.kind,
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
        if (this._nativeHid) VERNIER_HID_IN_USE.delete(this._nativeHid);
        this._nativeHid = null;
        if (this._native && VERNIER_NATIVE_OWNER.get(this._native) === this) VERNIER_NATIVE_OWNER.delete(this._native);
        this._native = null;
        // UI 에 먼저 '연결 끊김' 반영 — 응답 없는 기기(분리된 USB 등)의 close() 는
        // godirect 명령 타임아웃(명령당 5 s)까지 걸릴 수 있어 그 뒤에 알리면 화면이 수 초간 '연결됨'으로 남음.
        this._emitEvent("disconnect");
        // 닫기는 최대 VERNIER_CLOSE_TIMEOUT_MS 만 기다리고, 안 끝나면 원시 장치를 직접 닫음 (재연결 'already open' 방지)
        if (device) await vernierReleaseDevice(device);
    }
}
