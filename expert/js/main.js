// Entry point - boot and overall orchestration

// Responsive Step 1 — 좁은 화면(1600px 미만)에서 AI 튜터 창을 접어 둔다. 네 페이지의 <body> 바로 뒤 인라인 스크립트가
// 같은 기준으로 먼저 접고 (defer 인 이 파일은 첫 화면이 그려진 뒤에 돌 수 있어 창이 잠깐 보였다 접혔음 — 2026-12-11),
// 여기서는 같은 상태를 다시 맞춘다. 기준을 바꾸면 네 HTML 의 인라인도 함께 (tests/page-boot-test.js 가 어긋남을 잡음).
const _narrowViewport = window.innerWidth < 1600;
document.body.classList.toggle("sidebar-collapsed", _narrowViewport);
document.body.classList.toggle("adv-sidebar-collapsed", _narrowViewport);

// Playback controls — shared global state across basic/advanced tabs.
// dt scaling is applied at update-loop entry only; physics code (simulation.js,
// renderer.js) is untouched. 2x is deferred because simulation.js:200 clamps
// dt at DT_CAP=0.05, which would silently cancel a 2x multiplier.
let speedMultiplier = 1;   // 0.25 / 0.5 / 1
let isPaused = false;

// Playback controls — wire speed buttons + pause. 보일·입자운동 두 페이지 공통
// (이전: initBasicApp 안에만 있어 particles.html 의 ⏸ / 0.25x / 0.5x 버튼이 동작하지 않았음).
// querySelectorAll 로 페이지의 모든 버튼을 묶어 `.active` 상태를 동기화.
function initPlaybackControls() {
    document.querySelectorAll(".playback-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const newSpeed = parseFloat(btn.dataset.speed);
            speedMultiplier = newSpeed;
            document.querySelectorAll(".playback-btn").forEach(b => {
                b.classList.toggle("active", parseFloat(b.dataset.speed) === newSpeed);
            });
        });
    });
    document.querySelectorAll(".pause-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            isPaused = !isPaused;
            document.querySelectorAll(".pause-btn").forEach(b => {
                b.classList.toggle("active", isPaused);
                b.textContent = isPaused ? "▶" : "⏸";
            });
            // Advanced record button has no stabilization-driven setter,
            // so pause state is the only gate here. Basic record button is
            // managed by ui.js's updateRecordButtonState (runs every 50ms)
            // which reads isPaused via the shared script scope.
            const advRecordBtn = document.getElementById("adv-btn-record");
            if (advRecordBtn) advRecordBtn.disabled = isPaused;
        });
    });
}

// 페이지 디스패처 — body.dataset.page 값으로 어느 초기화를 실행할지 결정.
// boyle.html(기본 실험)은 data-page="boyle", particles.html(입자운동론)은
// data-page="particles", dalton.html(돌턴 부분압력)은 data-page="dalton",
// vapor.html(증기 압력)은 data-page="vapor".
// 랜딩(index.html)은 이 main.js 를 로드하지 않는다.
// 부팅 실패 시 학생에게 보이는 안내 (콘솔 오류만 남고 빈 화면이 되던 문제)
function showBootError(message) {
    const banner = document.createElement("div");
    banner.setAttribute("role", "alert");
    banner.style.cssText = "margin:16px;padding:14px 18px;border:1px solid #e55;border-radius:8px;" +
        "background:#f8d7da;color:#842029;font-size:15px;line-height:1.6;";
    banner.textContent = message;
    document.body.prepend(banner);
}

document.addEventListener("DOMContentLoaded", async () => {
    if (typeof p5 === "undefined") {
        // 2026-11-27 부터 p5 는 같은 출처 web/vendor/ 에서 받는다 (CDN 아님) — 실패하면 배포에서 vendor 폴더가 빠졌거나 연결 문제
        showBootError("시뮬레이션 라이브러리(p5.js)를 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침하세요. " +
            "계속되면 웹앱 주소를 알려 준 연구진에게 알려 주세요(앱 파일 web/vendor/ 누락 가능).");
        return;
    }
    let params;
    try {
        // cache: "no-cache" — 브라우저 캐시를 쓰되 매번 서버에 바뀌었는지 확인 (새 페이지 파일 + 캐시된 옛 설정이 섞이지 않게,
        // js·css 는 HTML 의 ?v= 로 같은 일을 함 — 2026-11-27 구조 정리 10단계)
        const res = await fetch("config/params.json", { cache: "no-cache" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        params = await res.json();
    } catch (e) {
        console.error("[boot] params.json 로드 실패:", e);
        showBootError("설정 파일(config/params.json)을 불러오지 못했습니다. HTML 파일을 직접 열었다면(file://) " +
            "로컬 웹 서버나 배포 주소로 접속하세요.");
        return;
    }
    const page = document.body.dataset.page;
    try {
        if (page === "particles") {
            // 입자운동 코드는 js/particles-ui.js·js/particles-app.js (구조 정리 8단계, main.js 보다 먼저 로드) — 못 불러왔으면 빈 화면 대신 안내
            if (typeof initAdvancedMode !== "function") {
                console.error("[boot] initAdvancedMode 없음 — js/particles-app.js 를 불러오지 못함 (파일 누락·문법 오류·옛 particles.html 캐시)");
                showBootError("입자운동론 페이지 파일(js/particles-app.js)을 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침하세요. " +
                    "계속되면 웹앱 주소를 알려 준 연구진에게 알려 주세요(앱 파일 web/js/particles-app.js 누락·오류 가능).");
                return;
            }
            initAdvancedMode(params);
        } else if (page === "dalton") {
            // 돌턴 코드는 js/dalton-app.js (구조 정리 8단계, main.js 보다 먼저 로드) — 못 불러왔으면 빈 화면 대신 안내
            if (typeof initDaltonApp !== "function") {
                console.error("[boot] initDaltonApp 없음 — js/dalton-app.js 를 불러오지 못함 (파일 누락·문법 오류·옛 dalton.html 캐시)");
                showBootError("돌턴의 부분압력 페이지 파일(js/dalton-app.js)을 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침하세요. " +
                    "계속되면 웹앱 주소를 알려 준 연구진에게 알려 주세요(앱 파일 web/js/dalton-app.js 누락·오류 가능).");
                return;
            }
            initDaltonApp(params);
        } else if (page === "vapor") {
            // 증기 압력 코드는 js/vapor-tutor.js·js/vapor-app.js (구조 정리 6단계, main.js 보다 먼저 로드) — 못 불러왔으면 빈 화면 대신 안내
            if (typeof initVaporApp !== "function") {
                console.error("[boot] initVaporApp 없음 — js/vapor-app.js 를 불러오지 못함 (파일 누락·문법 오류·옛 vapor.html 캐시)");
                showBootError("증기 압력 페이지 파일(js/vapor-app.js)을 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침하세요. " +
                    "계속되면 웹앱 주소를 알려 준 연구진에게 알려 주세요(앱 파일 web/js/vapor-app.js 누락·오류 가능).");
                return;
            }
            initVaporApp(params);
        } else {
            // 기본값: boyle (data-page 미지정 시 하위 호환)
            // 보일 코드는 js/boyle-app.js (구조 정리 7단계, main.js 보다 먼저 로드) — 못 불러왔으면 빈 화면 대신 안내
            if (typeof initBasicApp !== "function") {
                console.error("[boot] initBasicApp 없음 — js/boyle-app.js 를 불러오지 못함 (파일 누락·문법 오류·옛 boyle.html 캐시)");
                showBootError("보일 법칙 페이지 파일(js/boyle-app.js)을 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침하세요. " +
                    "계속되면 웹앱 주소를 알려 준 연구진에게 알려 주세요(앱 파일 web/js/boyle-app.js 누락·오류 가능).");
                return;
            }
            await initBasicApp(params);
        }
    } catch (e) {
        console.error("[boot] 초기화 실패:", e);
        showBootError(`페이지 초기화 중 오류가 발생했습니다: ${e?.message || e}. 새로고침한 뒤에도 되풀이되면 웹앱 주소를 알려 준 연구진에게 알려 주세요.`);
    }
});
