// 검토용 웹앱 전용 — 앱에는 없는 파일. build.cjs 가 앱의 사본에 넣는다.
//
// 하는 일
//   1) 측정값을 채운다 (값은 build.cjs 가 practice-data.js 로 넣음)
//   2) 증기 압력은 그 측정이 끝난 화면으로 시작한다 — 앱의 시뮬레이션을 실제로 돌리되 시계를 앞당겨 한 번에 돌린다
//   3) AI 튜터 창을 펼치고 Q1 탭·학생 수준을 맞추고, 예시로 쓸 첫마디를 버튼으로 입력하게 한다
//   4) 측정값을 지우거나 바꾸는 버튼은 눌러도 움직이지 않게 막는다 (튜터가 늘 같은 측정값을 받게)
// 저장하지 않은 대화가 있을 때 화면을 떠나면 앱이 하던 대로 '사이트에서 나가시겠습니까?'를 묻는다 (대화는 화면을 떠나면 사라짐).
// 튜터의 지시문·모델·API 호출은 건드리지 않는다. API 키도 앱과 같은 방식(이 탭의 sessionStorage)으로만 읽는다.
(function () {
  "use strict";
  const DATA = window.CAST_PRACTICE;
  const page = document.body.dataset.page;
  const S = DATA && DATA[page];
  if (!S) return;
  const $ = (s) => document.querySelector(s);

  // 앱(tutor.js)이 학생 수준을 읽기 전에 정해 둔다. 열쇠 이름은 tutor.js 의 SESSION_KEY_LEVEL 과 같아야 한다 (check.cjs 가 확인)
  try { sessionStorage.setItem("pchem_ai_level", S.level); } catch (_) { /* 저장 공간이 막힌 브라우저 — 앱 기본값 */ }
  document.body.classList.remove("sidebar-collapsed", "adv-sidebar-collapsed");   // 좁은 화면에서도 튜터 창을 펼친 채로

  // ── 측정값과 화면 상태 ──
  window.CastPractice = {
    boyle({ loadPoints, setPressure, tempK }) {
      whenReady("PchemBoyleTutor", (tutor) => {
        loadPoints(S.points.map((p) => ({ ...p, timestamp: Date.now(), source: "sim", tempK })));
        setPressure(S.points[S.points.length - 1].P);
        openTutor(tutor);
      });
    },
    vapor({ loadPoints, setTemperature, start }) {
      whenReady("PchemVaporTutor", (tutor) => {
        loadPoints(S.points);
        setTemperature(S.points[0].T);
        const world = start();
        if (world) replay(world, setTemperature);
        openTutor(tutor);
      });
    },
  };

  // 튜터가 만들어진 뒤에 측정값을 넣는다 (보일의 튜터는 앱이 조금 늦게 만든다) — 그래야 탭이 열린다
  function whenReady(name, run, tries = 0) {
    if (window[name]) { run(window[name]); return; }
    if (tries > 300) { toast("AI 튜터를 불러오지 못했습니다. 새로고침해 주세요."); return; }
    setTimeout(() => whenReady(name, run, tries + 1), 50);
  }

  // 실험한 차례 그대로: 첫 온도 → 확정한 시각마다 다음 온도 → 마지막 온도에서 평형 확정 → S.elapsed_s 까지.
  // 시뮬레이션은 난수를 쓰므로 지금 화면의 압력·입자 수는 열 때마다 조금 다르다 (표에 채운 측정값은 그대로).
  function replay(world, setTemperature) {
    const STEP_MS = 50;   // 앱의 한 조각 상한(VAPOR_DT_CAP 0.05 s)과 같음
    const pts = S.points;
    const now = performance.now();
    const t0 = now - S.elapsed_s * 1000;
    for (const k of ["startT", "_conditionChangedAt", "_lastUpdateT", "_lastStatsT"]) world[k] = t0;
    let t = t0, i = 0;
    performance.now = () => t;   // 이 안에서만 쓰는 시계 (앱이 벽시계로 재는 평형 판정·경과 시간이 맞게)
    try {
      while (t < now) {
        t += STEP_MS;
        const sec = (t - t0) / 1000;
        if (i < pts.length - 1 && sec >= pts[i].t) setTemperature(pts[++i].T);
        world.update(STEP_MS / 1000);
        if (i === pts.length - 1 && sec >= pts[i].t && !world.equilibriumConfirmed) world.confirmEquilibrium();
      }
    } finally {
      delete performance.now;
    }
    if (world.equilibriumConfirmed) return;
    const wait = setInterval(() => {   // 드물게 아직 평형 감지 전이면 감지되는 대로 확정
      if (world.equilibriumDetected) world.confirmEquilibrium();
      if (world.equilibriumConfirmed) clearInterval(wait);
    }, 300);
  }

  // ── AI 튜터 창 ──
  function openTutor(tutor) {
    $("#ai-settings-panel").classList.remove("open");   // 설정은 맞춰 두었으므로 접음 (⚙ 로 펼치면 쓴 비용이 보임)
    $('.tab-btn[data-q="1"]').click();
    addFirstLine();
    $({ boyle: "#section-measurements", vapor: "#vapor-sim-row" }[page]).scrollIntoView();   // 질문이 가리키는 곳(측정값 표 · 입자 그림과 그 아래 속도 그래프)부터 보이게
  }

  function addFirstLine() {
    const box = document.createElement("div");
    box.className = "practice-first";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "practice-fill";
    btn.textContent = "예시 입력";
    const say = document.createElement("span");
    box.append(btn, say);
    $(".message-input-area").before(box);
    const input = $("#message-input");
    btn.addEventListener("click", () => {
      if (input.disabled) { toast("첫 화면에서 API 키를 먼저 입력해 주세요."); return; }
      input.value = S.firstUtterance;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
    });
    const list = $("#messages-list");
    const refresh = () => {
      const first = $('.tab-btn[data-q="1"]').classList.contains("active") && list.children.length === 0;
      btn.hidden = !first;
      say.textContent = first ? "누른 뒤 Enter를 누르세요." : `${S.who}이 할 만한 말을 이어서 입력해 보세요.`;
    };
    new MutationObserver(refresh).observe(list, { childList: true });
    document.querySelectorAll(".tab-btn").forEach((b) => b.addEventListener("click", () => setTimeout(refresh, 0)));
    refresh();
  }

  // ── 맨 위 띠와 알림 ── (앱의 제목 줄을 그대로 쓰고 글만 바꾼다 — 화면 높이가 줄지 않게)
  const nav = $(".page-nav");
  nav.classList.add("practice-nav");
  const title = nav.querySelector(".page-title");
  const tag = document.createElement("b");
  tag.textContent = "검토용";
  const text = document.createElement("span");
  text.innerHTML = `측정값이 미리 입력되어 있습니다. <strong>${S.who} 입장에서</strong> 오른쪽 AI 튜터와 대화해 보세요.`;
  title.replaceChildren(tag, document.createTextNode(S.name), text);
  const link = document.createElement("a");
  link.href = S.other.file;
  link.textContent = `${S.other.name}으로 →`;
  nav.append(link);

  let toastTimer = null;
  function toast(message) {
    let el = $(".practice-toast");
    if (!el) {
      el = document.createElement("div");
      el.className = "practice-toast";
      el.setAttribute("role", "status");
      document.body.append(el);
    }
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
  }

  // ── 측정값 지키기 — 사람이 누른 것만 막고, 위의 자동 시작(코드가 누르는 것)은 지나가게 둔다 ──
  const LOCKED = {
    boyle: ["#sensor-mode-toggle button", ".control-row-temperature button", "#btn-record", "#btn-clear-all", ".btn-delete"],
    vapor: [".vapor-mode-btn", "#vapor-t-apply", ".vapor-t-preset-btn", "#vapor-btn-start", "#vapor-btn-reset",
            "#vapor-btn-record", "#vapor-btn-clear-points", "[data-del-idx]"],
  }[page].join(",");
  document.addEventListener("click", (e) => {
    if (!e.isTrusted || !(e.target instanceof Element) || !e.target.closest(LOCKED)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    toast("검토용 웹앱에서는 측정값을 바꿀 수 없습니다. 오른쪽 AI 튜터와 대화해 보세요.");
  }, true);
  document.addEventListener("keydown", (e) => {   // 온도 칸에서 Enter
    if (e.isTrusted && e.key === "Enter" && e.target.id === "temp-custom-input") { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
})();
