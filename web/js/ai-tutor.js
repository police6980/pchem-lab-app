// 보일 AI 튜터 — createTutor(boyleConfig) 초기화(아래 DOMContentLoaded) + 분석 패널(ui.js)이 부르는 전역 함수 두 개.
//
// 대화·API 호출·Q4 질문 생성·대화 마무리·사용량(토큰·비용) 표시·보고서는 tutor.js createTutor 와 tutor-report-boyle.js 가 맡는다.
// 구조 정리 5단계(2026-11-27)에서 옛 IIFE(자체 Anthropic 호출·두 번째 docx 보고서·대화 상태와 렌더링 —
// Phase 5.7 (a-2) 이후 호출 경로가 없던 죽은 코드)를 지웠다. 남은 전역 (최상위 function → window 속성):
//   updateTabAvailability(n)  — ui.js 분석 패널 refresh 가 typeof 로 확인해 부름 (tools/e2e-smoke/contracts.json)
//   updateReportButtonState() — ui.js refresh · 아래 boyleConfig.onTokenUsage · runReportWithProgress 가 부름

// === Tab availability ===
function updateTabAvailability(datapointCount) {
    const count = typeof datapointCount === "number" ? datapointCount : 0;
    const hasEnoughData = count >= 3;
    [1, 2, 3, 4].forEach(q => {
        const tabBtn = document.querySelector(`.ai-sidebar .tab-btn[data-q="${q}"]`);
        if (!tabBtn) return;
        tabBtn.setAttribute("aria-disabled", String(!hasEnoughData));
    });
    const freeBtn = document.querySelector('.ai-sidebar .tab-btn[data-q="free"]');
    if (freeBtn) freeBtn.setAttribute("aria-disabled", "false");
    // 입력창 상태는 실제 사용 중인 createTutor 인스턴스가 판단 (Q4 게이팅은 위 루프가 유지).
    // 인스턴스가 아직 없을 때(부팅 중 분석 패널의 첫 refresh)는 탭만 맞춘다 — 입력창·전송 버튼은 HTML 에서
    // disabled 로 시작하고 곧이어 createTutor init 이 정한다.
    if (window.PchemBoyleTutor?.updateTabAvailability) {
        window.PchemBoyleTutor.updateTabAvailability(count);
    }
}

// === Report draft (analysis panel integration) ===
function updateReportButtonState() {
    const btn = document.getElementById("btn-generate-report");
    if (!btn) return;
    // 보고서 생성 중(아래 DOMContentLoaded 의 runReportWithProgress)에는 끝날 때까지 잠가 둔다
    // (생성 중 토큰 집계·측정 갱신이 이 함수를 불러 버튼을 다시 여는 것 방지)
    if (btn.dataset.busy === "1") { btn.disabled = true; return; }
    // (a-2) 회귀 정정: source = boyleTutor.getConversations() (createTutor closure) 우선,
    // fallback = 빈 대화 (인스턴스가 생기기 전 — 옛 IIFE 의 aiConversations 도 늘 비어 있었음)
    const convs = window.PchemBoyleTutor?.getConversations?.() ?? {};
    const visibleCount = (qid) => (convs[qid]?.messages
        .filter(m => !m.isPromptInternal).length ?? 0);
    const q1ok = visibleCount("1") > 0;
    const q2ok = visibleCount("2") > 0;
    const q3ok = visibleCount("3") > 0;
    btn.disabled = !(q1ok && q2ok && q3ok);
    btn.title = btn.disabled
        ? "Q1, Q2, Q3 탐구를 모두 진행한 후 활성화됩니다"
        : "탐구 보고서 초안 생성";
}

// === Init === (Phase 5.7 트랙 6-a-2 — Hybrid wrapper)
//
// 기존 wiring (탭 click / sendMessage / closeQuestion / generate-report click
// delegation 등) 모두 제거. createTutor(boyleConfig) 단일 호출로 대체.
//
// PchemTutor (ui.js createAnalysisPanel closure) / PchemTutorModule (tutor.js) /
// PchemBoyleReport (tutor-report-boyle.js) 도착 폴링.
document.addEventListener("DOMContentLoaded", () => {
    // 회귀 1 정정 — 설정 패널 즉시 펼침 (Phase 5.5 보존, tutor.js init 의 add 와 무관 보강)
    document.getElementById("ai-settings-panel")?.classList.add("open");

    let initAttempts = 0;
    function tryInitBoyleTutor() {
        if (!window.PchemTutorModule || !window.PchemBoyleReport || !window.PchemTutor) {
            // 부팅 실패 (params.json·p5 로드 실패 등) 시 50 ms 폴링이 영구히 돌지 않도록 ~15 s 상한
            if (++initAttempts > 300) {
                console.error("[boyle tutor] 초기화 대기 시간 초과 — 페이지 초기화 실패 여부 확인");
                return;
            }
            setTimeout(tryInitBoyleTutor, 50);
            return;
        }
        const T = window.PchemTutor;

        const boyleConfig = {
            simName: "boyle",
            sidebarSelector: "#ai-sidebar",
            tabIds: ["1", "2", "3", "4", "free"],
            metaTabId: "4",
            // 대화 파일 저장 (사이드바 [💾 대화 저장] + 분석 패널 [💬 대화 내려받기] 공통)
            transcriptTitle: "보일 법칙 — AI 튜터 대화 기록",
            transcriptFilePrefix: "boyle",
            tabLabels: {
                "1": "Q1 — 메커니즘 설명",
                "2": "Q2 — 극단 조건 외삽",
                "3": "Q3 — 다음 실험 설계",
                "4": "Q4 — AI 탐구 질문",
                "free": "자유 질문",
            },
            autoQuestionTabIds: ["3"],   // Q3 첫 진입 시 자동 질문 (보일 패턴)
            closeConfig: { /* 기본 prompt 사용 */ },  // 대화 마무리 활성
            reportEnabled: true,
            reportConfig: {
                // helpers.addTokens = createTutor 합계 (보고서 토큰도 화면 사용량·비용 경고·대화 파일 머리말에 포함)
                generateAndDownload: (ctx, conv, helpers) =>
                    window.PchemBoyleReport.generateBoyleReport(ctx, conv, helpers),
            },
            // 자유 탭 '현재 대화 주제' = 증기 압력·돌턴과 같은 표시 (QUESTION_TEXT 에 free 가 없어 빈칸이었음)
            getQuestionText:   (level, qid) => qid === "free" ? "💬 자유 질문 모드" : (T.getQuestionText?.(level, qid) ?? ""),
            // 회색 Q 탭을 눌렀을 때 안내의 '지금 N개'
            getDatapointCount: () => T.getDatapoints?.().length ?? 0,
            // 시스템 프롬프트 + [실험 데이터] 블록 (+ Q1~Q3 은 현재 질문 본문). factory 가 매 호출 ctx 전달.
            // (이전: ctx 를 버려 학생 측정값·질문 본문이 API 에 전혀 전달되지 않았음 — 원칙 3 "학생 데이터의
            //  구체 숫자 언급" 위반. 레거시는 buildUserPrompt 로 첫 턴에 포함했음, docs/07 §4.4)
            // opts.questionLevel = 이 탭 질문을 고정한 수준 (tutor.js) — 질문 본문은 이 수준, 수준 안내는 level.
            buildSystemPrompt: (level, qid, ctx, opts) => {
                const questionLevel = opts?.questionLevel || level;
                const base = T.buildSystemPrompt?.(level, qid, { questionLevel }) ?? "";
                const dataBlock = T.buildDataBlock?.(ctx) ?? "";
                const isStructured = qid !== "free" && qid !== "4";
                const qText = isStructured ? (T.getQuestionText?.(questionLevel, qid) ?? "") : "";
                return [base, dataBlock, qText ? `[현재 질문]\n${qText}` : ""]
                    .filter(Boolean).join("\n\n");
            },
            // Q4 메타 질문 — 레거시 generateQ4Question 과 동일 프롬프트 (데이터 인용 + 답 비공개 지시)
            metaUserPromptBuilder: (ctx, level) =>
                T.buildUserPrompt?.("4_generate", null, ctx, level)
                ?? "위 데이터를 바탕으로 학생이 추가로 탐구하면 좋을 질문을 1개 제안해주세요.",
            buildDataContext:  ()             => T.buildDataContext?.() ?? {},
            onLevelDetect: (level) => {
                console.log(`[boyle tutor] 학생 수준 자동 감지: ${level}`);
                const sel = document.getElementById("ai-student-level");
                if (sel) sel.value = level;
            },
            // API 응답마다 (createTutor 가 그 호출의 토큰을 합계에 더할 때) — (a-2) 회귀 정정: sendMessage 후 보고서 버튼 활성 갱신.
            // 토큰·비용 합계와 #tokens-used·#cost-estimate 표시는 createTutor 기본 선택자 그대로 (증기 압력·돌턴과 같음).
            // 2026-11-27 까지는 여기서 ui.js 의 두 번째 합계(PchemTutor.addTokens)로 넘기고 createTutor 표시는 없는 선택자로 돌려 두었다.
            onTokenUsage: () => updateReportButtonState(),
        };

        const boyleTutor = window.PchemTutorModule.createTutor(boyleConfig);
        if (!boyleTutor) {
            console.error("[boyle] createTutor 실패");
            return;
        }
        window.PchemBoyleTutor = boyleTutor;

        // [✓ 대화 마무리] 버튼 wiring (sidebar 안 #btn-close-q)
        const closeBtn = document.getElementById("btn-close-q");
        if (closeBtn) {
            closeBtn.addEventListener("click", () => boyleTutor.closeConversation());
        }
        // [📄 탐구 보고서 초안 생성] — 생성(최대 120 초) 동안 버튼을 잠그고 '생성 중'으로 표시, 끝나면 되돌림
        async function runReportWithProgress(btn) {
            if (btn.disabled || btn.dataset.busy === "1") return;
            const label = btn.textContent;
            btn.dataset.busy = "1";
            btn.disabled = true;
            btn.setAttribute("aria-busy", "true");
            btn.textContent = "⏳ 보고서 생성 중…";
            try {
                await boyleTutor.generateReport();
            } finally {
                delete btn.dataset.busy;
                btn.removeAttribute("aria-busy");
                btn.textContent = label;
                updateReportButtonState();
            }
        }

        // Q4 [질문 생성] 버튼 wiring — ui.js / sidebar HTML 의 #btn-generate-q4
        document.addEventListener("click", (e) => {
            if (e.target?.closest?.("#btn-generate-q4")) {
                boyleTutor.generateMetaQuestion();
            } else if (e.target?.closest?.("#btn-generate-report")) {
                runReportWithProgress(e.target.closest("#btn-generate-report"));
            } else if (e.target?.closest?.("#btn-download-conversations")) {
                // 사이드바 [💾 대화 저장] 과 같은 형식으로 저장 (factory).
                boyleTutor.downloadConversations();
            }
        });

        boyleTutor.init();
    }
    tryInitBoyleTutor();
});
