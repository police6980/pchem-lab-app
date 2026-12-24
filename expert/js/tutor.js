// =============================================================
// tutor.js — AI 튜터 통합 모듈 (Phase 5.7 트랙 6 별 브랜치)
// =============================================================
//
// 목적: 보일 (ai-tutor.js 모듈 전역) / 입자운동 (createAdvAiTutor closure)
// / 돌턴 (createDaltonTutor nested closure) 의 3 패턴 분산 통합 (통합 당시 구조).
// 단일 factory `createTutor(config)` + 공통 상수 + 헬퍼.
//
// 본 모듈 = factory + 공통 logic 만. 시뮬별 적용 (보일/입자/돌턴) 은
// 별 commit (단계 (a)/(b)/(c) 회귀 검증 후 진행).
//
// Phase 6.4 예약 → fixup 17a 실행 완료: vapor (증기 압력) factory 통합.
// initVaporApp 끝의 initVaporTutor 가 createTutor(vaporConfig) 호출 — vaporConfig 는
// vapor-tutor.js (2026-11-27 구조 정리 6단계 전 main.js) (학습 목표 4 + 절대 원칙 12 + 시뮬 시각 단서 활용 권장).
// tutor.js 자체 변경 0 — boyle/dalton/particles 와 동일 factory 재사용.
//
// 권위 비교 (변경 시 양쪽 동기화 필수 — 단계 (a)~(c) 진행 중 당시, 통합 완료):
//   - 보일: web/js/ai-tutor.js (1123 줄) → 지금 boyleConfig 182 줄 (옛 IIFE 는 2026-11-27 구조 정리 5단계에서 삭제)
//   - 입자운동: web/js/ui.js createAdvAiTutor (~500 줄) → 지금 web/js/particles-ui.js createAdvAiTutor (8단계)
//   - 돌턴: web/js/main.js createDaltonTutor (~500 줄) → 지금 web/js/dalton-app.js daltonConfig (트랙 6-c 대체, 8단계) · 증기 압력 = web/js/vapor-tutor.js (6단계)
//
// 분산 → 통합:
//   - MODEL_PRICING (3 곳 중복) → TUTOR_MODELS
//   - LEVEL_GUIDES / LEVEL_LABELS (3 곳 중복) → TUTOR_LEVELS / TUTOR_LEVEL_LABELS
//   - aiConversations 패턴 (3 곳) → factory closure state
//   - escapeHtml / renderMinimalMarkdown (3 곳) → 공통 헬퍼
//   - callAnthropicAPI (3 곳, 시그니처 약간 차이) → 단일
//   - computeCost / USD_TO_KRW (3 곳) → 공통

// =============================================================
// §1. 공통 상수
// =============================================================

// 단가 ($/MTok) — Anthropic 공식 가격표 기준 (2026-11 확인). Haiku 4.5 = $1/$5.
const TUTOR_MODELS = {
    "claude-sonnet-4-6": { inputPerMTok: 3,    outputPerMTok: 15, label: "Sonnet 4.6 (기본)" },
    "claude-opus-4-7":   { inputPerMTok: 5,    outputPerMTok: 25, label: "Opus 4.7 (정밀)" },
    "claude-haiku-4-5":  { inputPerMTok: 1,    outputPerMTok: 5,  label: "Haiku 4.5 (빠름)" },
};

const TUTOR_LEVELS = ["elem", "middle", "high", "univ"];
const TUTOR_LEVEL_LABELS = {
    elem:   "초등",
    middle: "중등",
    high:   "고등 (기본)",
    univ:   "대학",
};

const USD_TO_KRW = 1400;

// 앱 버전 — 대화 파일 머리말에 적는다. 교사 연구에서 체험 버전을 동결할 때 '판 날짜 (IRB 동결)' 꼴로
// 바꾸고 커밋한다(태그는 쓰지 않음 — 동결 버전 = main 커밋, docs/06 §2-J). 네 페이지 ?v= 와 같은 날짜로 시작하고,
// 바꾸면 tools/e2e-smoke/contracts.json·docs/05 '대화 파일' 절과 맞춘다.
const CAST_APP_VERSION = "2026-12-24 검토용 (연구 자료 아님)";
const SOFT_TURN_LIMIT = 8;       // [✓ 대화 마무리] 가 있는 탭(Q1~Q3) 학생 turn ≥ 8 시 소프트 경고 (block X)
const COST_WARN_THRESHOLDS = [100, 500];  // 원화 누적 경고 시점
const TAB_MIN_DATAPOINTS = 3;    // 보일·증기 압력 Q 탭을 여는 최소 측정점 수 (updateTabAvailability)

const SESSION_KEY_API   = "pchem_api_key";
const SESSION_KEY_LEVEL = "pchem_ai_level";   // 학생이 ⚙ 에서 직접 고른 수준만 저장 (자동 감지 수준은 저장 X)
const SESSION_KEY_MODEL = "pchem_ai_model";

// =============================================================
// §2. 공통 헬퍼
// =============================================================

// sessionStorage 접근 — 브라우저가 사이트 데이터 저장을 막으면 접근만으로 SecurityError 가 나므로 감싼다
// (튜터 초기화가 중간에 멈추지 않게. 저장이 안 되면 키 없음·기본값으로 동작)
function tutorStorageGet(key) {
    try { return window.sessionStorage.getItem(key); } catch (_) { return null; }
}
function tutorStorageSet(key, value) {
    try { window.sessionStorage.setItem(key, value); } catch (_) { /* 저장 불가 — 이 페이지에서만 유지 */ }
}
function tutorStorageRemove(key) {
    try { window.sessionStorage.removeItem(key); } catch (_) { /* 저장 불가 — 지울 것도 없음 */ }
}

function tutorEscapeHtml(text) {
    return String(text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

// **bold** + *italic* + 단락 \n\n + 줄바꿈 \n→<br> (3 패턴 공통 최소 markdown)
function tutorRenderMinimalMarkdown(text) {
    const escaped = tutorEscapeHtml(text);
    const paragraphs = escaped.split(/\n\n+/);
    return paragraphs.map(p => {
        const inline = p
            .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
            .replace(/\*(.+?)\*/g, "<em>$1</em>")
            .replace(/\n/g, "<br>");
        return `<p>${inline}</p>`;
    }).join("");
}

// Anthropic Messages API 호출 — 3 패턴 단일화. err.type / err.status 패턴 보존
//   - 응답 본문은 content 블록 중 type:"text" 만 이어 붙임 (content[0] 가정 X — refusal 시 빈 배열)
//   - stopReason 반환 (max_tokens 잘림 / refusal 구분용)
//   - timeoutMs 초과 시 { type: "timeout" } throw — pending 잠금이 영구화되지 않도록
async function tutorCallAnthropic({ apiKey, model, systemPrompt, messages, maxTokens = 1024, timeoutMs = 90000 }) {
    if (!apiKey) throw { type: "no_key" };
    const controller = (typeof AbortController !== "undefined") ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    let res;
    try {
        res = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-api-key": apiKey,
                "anthropic-version": "2023-06-01",
                "anthropic-dangerous-direct-browser-access": "true",
            },
            body: JSON.stringify({
                model,
                max_tokens: maxTokens,
                system: systemPrompt,
                messages,
            }),
            signal: controller?.signal,
        });
    } catch (e) {
        if (e?.name === "AbortError") throw { type: "timeout" };
        throw e;
    } finally {
        if (timer) clearTimeout(timer);
    }
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw { type: "api_error", status: res.status, err };
    }
    const data = await res.json();
    const blocks = Array.isArray(data?.content) ? data.content : [];
    const text = blocks
        .filter(b => b && b.type === "text" && typeof b.text === "string")
        .map(b => b.text)
        .join("");
    return {
        content: text,
        stopReason: data?.stop_reason ?? null,
        inputTokens:  data?.usage?.input_tokens ?? 0,
        outputTokens: data?.usage?.output_tokens ?? 0,
        model,
    };
}

// 대화 기록 → API messages 배열.
//   - isError (로컬 오류 말풍선) 제외 — "⚠️ 오류" 문구를 AI 발화처럼 보내지 않음
//   - excludeFromApi (AI 가 거절한 학생 문장) 제외 — 화면·대화 파일에는 남기되 다음 요청에 다시 보내지 않음
//   - isPromptInternal (화면에 안 보이는 user 프롬프트) 은 apiContent 로 포함 —
//     Q3 자동 질문 / Q4 메타 질문의 맥락 유지 + 첫 메시지가 assistant 로 시작하는 400 방지
//   - 빈 content 제외, 같은 role 연속은 하나로 병합, 맨 앞 assistant 는 제거
function tutorToApiMessages(messages) {
    const out = [];
    for (const m of messages || []) {
        if (!m || m.isError || m.isNotice || m.excludeFromApi) continue;
        const content = String(m.apiContent ?? m.content ?? "").trim();
        if (!content) continue;
        const last = out[out.length - 1];
        if (last && last.role === m.role) {
            // 오류 후 같은 문장을 다시 보낸 경우 (재시도) 는 중복 없이 하나로
            if (!last.content.endsWith(content)) last.content += "\n\n" + content;
        } else {
            out.push({ role: m.role, content });
        }
    }
    while (out.length && out[0].role !== "user") out.shift();
    return out;
}

function tutorComputeCostUsd(model, inputTokens, outputTokens) {
    const p = TUTOR_MODELS[model];
    if (!p) return 0;
    return (inputTokens * p.inputPerMTok + outputTokens * p.outputPerMTok) / 1e6;
}

function tutorComputeCost(model, inputTokens, outputTokens) {
    return Math.round(tutorComputeCostUsd(model, inputTokens, outputTokens) * USD_TO_KRW);
}

// API 오류 → 한국어 안내 + 괄호 안 원문 (HTTP 상태: 영어 메시지).
// 분류는 Anthropic 오류 본문의 error.type 과 HTTP 상태로 한다:
//   402 billing_error · 401 authentication_error · 403 permission_error ·
//   404 not_found_error (이 앱은 주소가 하나뿐이라 = 모델 없음·제공 종료) ·
//   429 rate_limit_error (error.details.error_code = enforced_spend_limit_reached 이면 월 사용 한도 — 기다려도 안 풀림) ·
//   413 request_too_large · 529 overloaded_error · 500 api_error.
// 크레딧 부족은 다른 상태로 올 수도 있어, 확인된 원문 'credit balance is too low' 도 크레딧 안내로 묶는다.
// error = 응답 본문의 error 객체 ({ type, message, details }) — 없으면 상태만으로 판단.
function tutorFormatApiError(status, message, error) {
    const type = String(error?.type || "");
    const raw = String(message ?? error?.message ?? "").trim();
    const errorCode = String(error?.details?.error_code || "");
    if (status === 0) return "네트워크 연결을 확인해주세요.";
    let guide;
    if (type === "billing_error" || status === 402 || /credit balance is too low/i.test(raw)) {
        guide = "API 크레딧이 부족하거나 결제에 문제가 있습니다. Claude 콘솔의 결제(Billing) 화면을 확인하세요.";
    } else if (type === "authentication_error" || status === 401) {
        guide = "API 키가 유효하지 않습니다. 🏠 홈 페이지에서 키를 다시 확인해주세요.";
    } else if (type === "permission_error" || status === 403) {
        guide = "이 API 키로는 요청할 수 없습니다(권한 없음). Claude 콘솔에서 키 설정을 확인하세요.";
    } else if (type === "not_found_error" || status === 404) {
        guide = "설정한 튜터 모델을 쓸 수 없습니다(모델이 없거나 제공 종료). ⚙ 설정에서 다른 모델을 골라 보세요.";
    } else if (errorCode === "enforced_spend_limit_reached" || /reached your specified API usage limits/i.test(raw)) {
        // 2026-11-27 실제 응답 점검에서 받은 원문: HTTP 400 "You have reached your specified API usage limits.
        // You will regain access on <날짜> at 00:00 UTC." — 계정에 정한 사용 한도. 원문(괄호)에 다시 쓸 수 있는 날짜가 있음
        guide = "API 사용 한도에 도달했습니다. 기다려도 바로 풀리지 않으니 Claude 콘솔에서 사용 한도(Limits)를 확인하세요. 괄호 안 원문에 다시 쓸 수 있는 날짜가 있습니다.";
    } else if (type === "rate_limit_error" || status === 429) {
        guide = "요청이 많습니다. 잠시 후 다시 시도해주세요.";
    } else if (type === "overloaded_error" || status === 529) {
        guide = "서버가 혼잡합니다. 잠시 후 다시 시도해주세요.";
    } else if (type === "request_too_large" || status === 413) {
        guide = "보낸 내용이 너무 큽니다. 이 탭을 ↺로 초기화한 뒤 다시 시도해주세요.";
    } else if (type === "api_error" || status >= 500) {
        guide = "Anthropic 서버에 일시적인 문제가 있습니다. 잠시 후 다시 시도해주세요.";
    } else {
        guide = "요청을 처리하지 못했습니다.";
    }
    const original = raw ? `HTTP ${status}: ${raw}` : `HTTP ${status}${type ? ` ${type}` : ""}`;
    return `${guide} (${original})`;
}

// 호출 실패 → 학생에게 보일 한 줄 메시지 (sendMessage / closeConversation / 메타 질문 공통)
function tutorDescribeCallError(e, prefix = "") {
    if (e?.type === "no_key")    return "API 키가 설정되지 않았습니다. 🏠 홈 페이지에서 먼저 입력해주세요.";
    if (e?.type === "timeout")   return `${prefix}응답 시간이 초과되었습니다. 잠시 후 다시 시도해주세요.`;
    if (e?.type === "api_error") return prefix + tutorFormatApiError(e.status, e.err?.error?.message, e.err?.error);
    return `${prefix}네트워크 오류가 발생했습니다. 인터넷 연결을 확인하세요.`;
}

// [[LEVEL:xxx]] 마커 추출 — AI 응답 본문에서 학생 수준 자동 감지 (보일/돌턴 패턴)
function tutorExtractLevelMarker(text) {
    const m = String(text || "").match(/\[\[LEVEL:(elem|middle|high|univ)\]\]/i);
    return m ? m[1].toLowerCase() : null;
}

// =============================================================
// §3. createTutor factory — 통합 인터페이스
// =============================================================
//
// config schema:
//   simName: string                    필수 - 'boyle' | 'particles' | 'dalton'
//   sidebarSelector: string            필수 - '#ai-sidebar' | '#adv-ai-sidebar' | ...
//   tabIds: string[]                   필수 - ['1', '2', '3', '4', 'free']
//   metaTabId: string|null             필수 - '4' (보일/돌턴) | null (입자, free 가 메타 X)
//
//   getQuestionText: (level, qid) => string                필수 - 시뮬별 질문 본문
//   buildSystemPrompt: (level, qid, ctx, opts) => string   필수 - AI prompt 시스템
//       level = 지금 학생 수준 (수준 안내), opts.questionLevel = 이 탭 질문의 수준
//       (Q1~Q3 = 그 탭 첫 메시지 때 고정한 수준 — ↺ 전까지 그대로, 그 밖의 탭 = level)
//   buildDataContext: () => object                         필수 - 측정/시뮬 상태
//   getDatapointCount: () => number                        옵션 - 회색 탭 안내의 '지금 N개' (없으면 마지막 updateTabAvailability 값)
//
//   reportEnabled: boolean                                 옵션 - 보일 only true
//   reportConfig: { generateAndDownload: (ctx, conv, { addTokens }) => Promise } - reportEnabled 시
//       (보고서 호출 토큰도 addTokens 로 이 튜터 합계·비용 경고·대화 파일 머리말에 넣는다)
//
//   onLevelDetect: (level) => void                         옵션 - [[LEVEL:xxx]] 수신
//   onTokenUsage: (model, inputT, outputT, totalIn, totalOut, costKrw) => void 옵션 - API 응답(토큰 집계)마다 호출
//       (보일: 보고서 버튼 상태 갱신). 사용량 표시는 이 튜터가 domSelectors.tokensUsed·costEstimate 에 직접 함
//
//   transcriptTitle: string                                옵션 - 대화 파일 첫 줄 (예: "보일 법칙 — AI 튜터 대화 기록")
//   transcriptFilePrefix: string                           옵션 - 파일 이름 앞부분 (예: "boyle" → boyle_tutor_dialogue_<시각>.txt)
//   tabLabels: { [qid]: string }                           옵션 - 대화 파일의 탭 제목 (없으면 "Q1" / "자유 질문")
//   (사이드바에 #btn-save-conversation 이 있으면 [대화 저장] 버튼으로 자동 연결)
//
//   domSelectors: {                                        옵션 - 기본값 = boyle 패턴
//       settingsToggle, settingsPanel, levelSelect, modelSelect,
//       tokensUsed, costEstimate, tabBtns, tabResetBtns,
//       questionContext, questionSnippet, messagesList,
//       conversationEmpty, conversationEnd, btnEndConversation,
//       messageInput, btnSendMessage,
//   }
//
// returns: { init, switchToQuestion, sendMessage, getConversations,
//            downloadConversations, buildTranscriptText, hasUnsavedConversation,
//            resetAll, resetTab, generateReport, updateTabAvailability,
//            getTokenUsage, getActiveQuestion }

function createTutor(config) {
    // --- config 검증 (필수 필드만)
    const required = ["simName", "sidebarSelector", "tabIds", "getQuestionText",
                      "buildSystemPrompt", "buildDataContext"];
    for (const k of required) {
        if (config[k] === undefined) {
            throw new Error(`createTutor: config.${k} 필수`);
        }
    }

    // --- closure state
    const conversations = {};
    for (const qid of config.tabIds) {
        conversations[qid] = {
            messages: [],
            tokensIn: 0,
            tokensOut: 0,
            contextSnapshot: null,
            isClosed: false,
            questionLevel: null,   // Q1~Q3: 이 탭 대화를 시작할 때의 수준 (질문 고정, ↺ 로 풀림)
        };
    }

    let activeQuestion = config.tabIds.includes("free") ? "free" : config.tabIds[0];
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    // 비용은 호출마다 그 호출의 모델 단가로 누적 (모델 선택을 바꿔도 과거 사용분이 재계산되지 않도록)
    let totalCostUsd = 0;
    let reportBusy = false;   // 보고서 생성 중복 클릭 방지
    const costWarningShown = {};
    for (const t of COST_WARN_THRESHOLDS) costWarningShown[t] = false;
    const tabNewFlags = {};   // { [qid]: bool } — cross-tab "new" 뱃지
    let lastDatapointCount = 0;   // 마지막 updateTabAvailability 값 (회색 탭 안내용)
    let shownLevel = null;        // 수준 select 의 직전 값 — 직접 바꿀 때 '어디서 어디로' 알림용

    // --- DOM refs (config.domSelectors 또는 기본값)
    const sidebar = document.querySelector(config.sidebarSelector);
    if (!sidebar) {
        console.error(`[tutor:${config.simName}] sidebar 못 찾음: ${config.sidebarSelector}`);
        return null;
    }

    const sel = config.domSelectors || {};
    const dom = {
        settingsToggle:    document.querySelector(sel.settingsToggle    || `${config.sidebarSelector} #btn-toggle-settings`),
        settingsPanel:     document.querySelector(sel.settingsPanel     || `${config.sidebarSelector} #ai-settings-panel`),
        levelSelect:       document.querySelector(sel.levelSelect       || `${config.sidebarSelector} #ai-student-level`),
        modelSelect:       document.querySelector(sel.modelSelect       || `${config.sidebarSelector} #ai-model`),
        tokensUsed:        document.querySelector(sel.tokensUsed        || `${config.sidebarSelector} #tokens-used`),
        costEstimate:      document.querySelector(sel.costEstimate      || `${config.sidebarSelector} #cost-estimate`),
        questionSnippet:   document.querySelector(sel.questionSnippet   || `${config.sidebarSelector} #question-snippet`),
        messagesList:      document.querySelector(sel.messagesList      || `${config.sidebarSelector} #messages-list`),
        conversationEmpty: document.querySelector(sel.conversationEmpty || `${config.sidebarSelector} #conversation-empty`),
        messageInput:      document.querySelector(sel.messageInput      || `${config.sidebarSelector} #message-input`),
        btnSendMessage:    document.querySelector(sel.btnSendMessage    || `${config.sidebarSelector} #btn-send-message`),
        // 대화 마무리 버튼 영역 (closeConfig 활성 시 visibility 토글) — Phase 5.7 (a-2) 회귀 신규
        endControls:       document.querySelector(sel.endControls       || `${config.sidebarSelector} #conversation-end-controls`),
        // [💾 대화 저장] — 모든 탭 대화를 .txt 로 내려받기 (교사 연구: 과제 T5·T6 제출 파일)
        btnSaveConversation: document.querySelector(sel.btnSaveConversation || `${config.sidebarSelector} #btn-save-conversation`),
        tabBtns:           sidebar.querySelectorAll(sel.tabBtns         || ".tab-btn"),
        tabResetBtns:      sidebar.querySelectorAll(sel.tabResetBtns    || ".tab-reset"),
    };

    // --- 핵심 함수
    function getApiKey()    { return tutorStorageGet(SESSION_KEY_API); }
    function getLevel()     { return dom.levelSelect?.value || tutorStorageGet(SESSION_KEY_LEVEL) || "high"; }
    function getModel()     { return dom.modelSelect?.value || tutorStorageGet(SESSION_KEY_MODEL) || "claude-sonnet-4-6"; }
    function getActiveQuestion() { return activeQuestion; }

    // --- 탭 질문 고정 (Q1~Q3): 그 탭에 처음 메시지가 보일 때(첫 학생 전송·자동 첫 질문)의 수준으로 질문을
    //     정하고, ↺ 로 초기화할 때까지 '현재 대화 주제'·빈 화면·시스템 프롬프트·대화 파일·마무리 요약이 모두
    //     그 수준의 질문을 쓴다. 수준이 바뀌면(자동 [[LEVEL]]·직접) 수준 안내만 바뀌고, 아직 시작하지 않은 탭부터
    //     새 수준의 질문이 나온다. 자유·메타(Q4) 탭은 고정하지 않는다.
    function isStructuredTab(qid) { return qid !== "free" && qid !== config.metaTabId; }
    function questionLevelFor(qid) { return conversations[qid]?.questionLevel || getLevel(); }
    function questionTextFor(qid)  { return config.getQuestionText(questionLevelFor(qid), qid); }
    function lockQuestionLevel(conv, qid) {
        if (conv && isStructuredTab(qid) && !conv.questionLevel) conv.questionLevel = getLevel();
    }
    function hasVisibleMessages(qid) {
        return (conversations[qid]?.messages || []).some(m => !m.isPromptInternal);
    }
    // 수준 값 → 설정 칸에 보이는 이름 (예: "고등학생"). 대화 파일 머리말의 '학생 수준 설정'과 같은 표기
    function levelOptionText(level) {
        const opt = Array.from(dom.levelSelect?.options || []).find(o => o.value === level);
        return opt?.textContent?.trim() || levelLabelPlain(level);
    }
    function getConversations()  { return conversations; }
    function getTokenUsage()     { return { inputTokens: totalInputTokens, outputTokens: totalOutputTokens }; }

    function getCostKrw() { return Math.round(totalCostUsd * USD_TO_KRW); }

    // 누적 비용 경고 배너 (사이드바 상단, 닫기 가능) — 옛 ai-tutor.js 레거시 showCostBanner 와 동일 마크업/CSS (그 코드는 2026-11-27 구조 정리 5단계에서 삭제)
    function showCostBanner(msg, cls) {
        document.getElementById("cost-warning-banner")?.remove();
        const banner = document.createElement("div");
        banner.id = "cost-warning-banner";
        banner.className = `cost-warning-banner ${cls}`;
        const span = document.createElement("span");
        span.textContent = msg;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.setAttribute("aria-label", "닫기");
        btn.textContent = "✕";
        btn.addEventListener("click", () => banner.remove());
        banner.append(span, btn);
        sidebar.prepend(banner);
    }

    function updateUsageDisplay() {
        if (dom.tokensUsed) {
            dom.tokensUsed.textContent = (totalInputTokens + totalOutputTokens).toLocaleString("en-US");
        }
        const cost = getCostKrw();
        if (dom.costEstimate) dom.costEstimate.textContent = cost;
        // 누적 비용 경고 — 100원 / 500원 시점 (한 번씩만)
        for (const t of COST_WARN_THRESHOLDS) {
            if (!costWarningShown[t] && cost >= t) {
                costWarningShown[t] = true;
                console.warn(`[tutor:${config.simName}] 비용 ${cost}원 (≥ ${t}원) 도달`);
                showCostBanner(
                    t >= 500 ? `⚠️ 누적 비용이 ${t}원을 넘었습니다. API 사용량을 확인하세요.`
                             : `💡 누적 비용이 ${t}원을 넘었습니다.`,
                    t >= 500 ? "cost-warn-red" : "cost-warn-orange");
            }
        }
        // onTokenUsage 는 addTokens 안에서 호출 (deltaIn/deltaOut 정확 전달)
    }

    function addTokens(inputT, outputT, model = getModel()) {
        totalInputTokens += inputT;
        totalOutputTokens += outputT;
        totalCostUsd += tutorComputeCostUsd(model, inputT, outputT);
        updateUsageDisplay();
        // onTokenUsage callback — 이번 호출분(deltaIn/deltaOut)과 합계를 함께 넘김
        if (typeof config.onTokenUsage === "function") {
            config.onTokenUsage(model, inputT, outputT, totalInputTokens, totalOutputTokens, getCostKrw());
        }
    }

    // 수준 자동 변경 알림: interpretReply 가 수준을 바꾸면 기록해 두고, 응답을 대화에 넣은 뒤
    // refreshAfterReply 가 그 탭에 알림 말풍선(isNotice — API 로는 보내지 않음)을 붙인다.
    let pendingLevelNotice = null;

    // 자동 감지 수준은 이 페이지의 select 에만 반영하고 sessionStorage 에는 쓰지 않는다
    // → 다음 모듈(보일 → 증기 압력)은 직접 고른 수준(없으면 '고등학생')으로 시작. 직접 고른 값은 init 의 change 에서 저장.
    function applyDetectedLevel(level) {
        const prev = getLevel();
        if (dom.levelSelect) dom.levelSelect.value = level;
        shownLevel = getLevel();
        if (dom.questionSnippet) {
            dom.questionSnippet.textContent = questionTextFor(activeQuestion);   // 시작한 탭은 고정 질문 그대로
        }
        if (prev !== level) pendingLevelNotice = { from: prev, to: level };
        if (typeof config.onLevelDetect === "function") config.onLevelDetect(level);
    }

    function levelLabelPlain(level) {
        return String(TUTOR_LEVEL_LABELS[level] || level).replace(/\s*\(기본\)\s*/, "");
    }

    // 수준 변경 알림에 붙이는 한 문장 — 질문을 고정한 탭(Q1~Q3)에서만
    function levelNoticeTabNote(qid) {
        return isStructuredTab(qid) && conversations[qid]?.questionLevel
            ? " 이 탭의 질문은 그대로이며, ↺로 초기화하면 바뀐 수준의 질문이 나옵니다."
            : "";
    }

    // ⚙ 에서 수준을 직접 바꾼 경우 — 대화 중인 탭에 알림 말풍선 (대화 파일에 '언제 바뀌었는지' 남김, API 로는 보내지 않음)
    function noteManualLevelChange(from, to) {
        const conv = conversations[activeQuestion];
        if (!conv || conv.isClosed || !hasVisibleMessages(activeQuestion)) return;   // 마무리한 대화에는 붙이지 않음
        conv.messages.push({
            role: "assistant", isNotice: true, timestamp: Date.now(),
            content: `ℹ️ 튜터 설정에서 학생 수준을 '${levelLabelPlain(from)}'에서 '${levelLabelPlain(to)}'(으)로 바꿨습니다.${levelNoticeTabNote(activeQuestion)}`,
        });
    }

    // API 응답 → 표시 본문. [[LEVEL]] 마커 제거·반영, refusal/빈 응답 = 오류, max_tokens 잘림 표시.
    // (토큰은 이미 과금되었으므로 오류여도 호출 측에서 누적)
    // refusal: 거절된 요청을 고쳐 쓰라고 권하지 않는다 (안전 — 거절된 문장은 sendMessage 가 다음 요청에서 뺌)
    function interpretReply(result) {
        if (result.stopReason === "refusal") {
            return { ok: false, refusal: true, text: "⚠️ 이 요청에는 답할 수 없어요. 실험 안전이나 고민이 있으면 선생님께 말씀드리세요." };
        }
        let text = String(result.content || "");
        const detected = tutorExtractLevelMarker(text);
        if (detected) applyDetectedLevel(detected);
        text = text.replace(/\[\[LEVEL:[^\]]+\]\]/gi, "").trim();
        if (!text) return { ok: false, text: "⚠️ AI 응답이 비어 있습니다. 다시 시도해주세요." };
        if (result.stopReason === "max_tokens") text += "\n\n*(응답이 길이 제한으로 잘렸습니다.)*";
        return { ok: true, text };
    }

    function updateInputAvailability() {
        const hasKey = Boolean(getApiKey());
        const hasText = (dom.messageInput?.value || "").trim().length > 0;
        const conv = conversations[activeQuestion];
        const closed = conv?.isClosed;
        const pending = Boolean(conv?.pending);
        // 8턴 마무리 권장은 [✓ 대화 마무리] 버튼이 보이는 탭(closeConfig + Q1~Q3)에서만
        const suggestClose = Boolean(config.closeConfig) && isStructuredTab(activeQuestion)
            && countStudentTurns(activeQuestion) >= SOFT_TURN_LIMIT;
        if (dom.messageInput) {
            dom.messageInput.disabled = !hasKey || closed;
            dom.messageInput.placeholder = !hasKey
                ? "🏠 홈 페이지에서 API 키를 먼저 입력하세요"
                : closed
                    ? "이 대화는 마무리되었습니다. [↺ 초기화] 후 새로 시작하세요."
                    : pending
                        ? "튜터가 답하는 중입니다… 답이 오면 보낼 수 있습니다."
                        : suggestClose
                            ? `대화가 ${SOFT_TURN_LIMIT}턴을 넘었습니다. [✓ 대화 마무리] 권장.`
                            : "메시지 입력 (Enter 전송, Shift+Enter 줄바꿈) — 이름·학교 같은 개인정보는 쓰지 마세요";
        }
        if (dom.btnSendMessage) {
            // 응답 대기 중 (pending) 에는 전송 차단 — 입력창은 열어 두어 다음 메시지 작성 가능
            dom.btnSendMessage.disabled = !hasKey || !hasText || closed || pending;
        }
    }

    // 학생이 직접 보낸 턴 수 (숨은 프롬프트 — Q3 자동 질문·Q4 생성·마무리 요청 — 제외)
    function countStudentTurns(qid) {
        return (conversations[qid]?.messages || []).filter(m => m.role === "user" && !m.isPromptInternal).length;
    }

    // 대화 마무리 버튼 영역 visibility — closeConfig 활성 + structured 탭 + 메시지 ≥ 1 + !isClosed
    // (옛 ai-tutor.js dead code updateEndControlsVisibility:310-318 패턴 통합 — 그 코드는 2026-11-27 구조 정리 5단계에서 삭제)
    function updateEndControlsVisibility() {
        if (!dom.endControls) return;
        if (!config.closeConfig) { dom.endControls.hidden = true; return; }
        const qid = activeQuestion;
        const conv = conversations[qid];
        const isStructured = isStructuredTab(qid);
        const visibleCount = conv ? conv.messages.filter(m => !m.isPromptInternal).length : 0;
        const show = isStructured && visibleCount > 0 && !conv.isClosed;
        dom.endControls.hidden = !show;
    }

    // empty state default HTML — config.emptyStateBuilder 로 override 가능
    function defaultEmptyStateHtml(qid) {
        if (qid === "free") {
            return '실험하다 궁금한 게 생겼나요?<br>'
                 + '아래 입력창에 자유롭게 질문해보세요.<br><br>'
                 + '<small style="color:#999">예: "왜 입자 색깔이 다른가요?"<br>'
                 + '"온도가 더 높으면 어떻게 되나요?"</small>';
        }
        if (qid === config.metaTabId) {
            // 버튼 이름 = 질문 문구·화면 단서·IRB 대화 카드의 '📊 질문 생성'과 같게
            return '<p>AI가 내 측정 데이터를 분석해서<br>탐구 질문을 만들어줍니다.</p>'
                 + '<button id="btn-generate-q4" class="btn-generate-question">📊 질문 생성</button>';
        }
        // Q1~Q3 default — prompt-question + question-full (시작한 탭은 고정 수준의 질문)
        const qText = questionTextFor(qid);
        return '<div class="prompt-question">'
             + `<strong>Q${qid}</strong>에 대한 생각을 아래 입력창에 작성하세요.<br>`
             + 'AI 튜터가 함께 깊이 있게 탐구합니다.'
             + '</div>'
             + `<div class="question-full">${qText}</div>`;
    }

    function renderConversation() {
        const conv = conversations[activeQuestion];
        if (!dom.messagesList) return;
        dom.messagesList.innerHTML = "";
        const visible = conv.messages.filter(m => !m.isPromptInternal);
        if (visible.length === 0 && dom.conversationEmpty) {
            // empty state innerHTML 동적 생성 (보일 패턴 — Q1~Q3 question-full / Q4 [질문 생성] / free 안내)
            const html = (typeof config.emptyStateBuilder === "function")
                ? config.emptyStateBuilder(activeQuestion, questionLevelFor(activeQuestion), config.getQuestionText)
                : defaultEmptyStateHtml(activeQuestion);
            dom.conversationEmpty.innerHTML = html;
            dom.conversationEmpty.style.display = "";
        } else if (dom.conversationEmpty) {
            dom.conversationEmpty.style.display = "none";
        }
        for (const msg of visible) {
            const wrap = document.createElement("div");
            wrap.className = `message ${msg.role === "user" ? "user-message" : "ai-message"}${msg.isError ? " is-error" : ""}${msg.isNotice ? " is-notice" : ""}`;
            const avatar = document.createElement("div");
            avatar.className = "avatar";
            avatar.textContent = msg.role === "user" ? "👤" : (msg.isNotice ? "ℹ️" : "🤖");
            const bubble = document.createElement("div");
            bubble.className = "bubble";
            bubble.innerHTML = tutorRenderMinimalMarkdown(msg.content);
            wrap.appendChild(avatar);
            wrap.appendChild(bubble);
            dom.messagesList.appendChild(wrap);
        }
        // 이 탭이 응답을 기다리는 중이면 '입력 중' 표시를 다시 그림 (다른 탭에 다녀와도 보이도록)
        if (conv.pending) showTypingIndicator();
        // auto-scroll
        if (dom.messagesList.parentElement) {
            dom.messagesList.parentElement.scrollTop = dom.messagesList.parentElement.scrollHeight;
        }
    }

    function switchToQuestion(qid) {
        if (!conversations[qid]) return;
        activeQuestion = qid;
        // 탭 active 토글 + new 뱃지 clear
        dom.tabBtns.forEach(b => b.classList.toggle("active", b.dataset.q === qid));
        clearTabNew(qid);
        // 본문 snippet 갱신 (시작한 Q1~Q3 탭은 고정 수준의 질문)
        if (dom.questionSnippet) {
            dom.questionSnippet.textContent = questionTextFor(qid);
        }
        renderConversation();
        updateInputAvailability();
        updateEndControlsVisibility();
        // 자동 질문 생성 (config.autoQuestionTabIds 활성 시) — 첫 진입 시만
        if (config.autoQuestionTabIds?.includes(qid)) {
            const conv = conversations[qid];
            if (conv && conv.messages.length === 0 && getApiKey()) {
                generateAutoQuestion(qid);
            }
        }
    }

    function markTabNew(qid) {
        if (qid === activeQuestion) return;
        tabNewFlags[qid] = true;
        const btn = sidebar.querySelector(`.tab-btn[data-q="${qid}"]`);
        if (btn) btn.classList.add("has-new");
    }

    function clearTabNew(qid) {
        tabNewFlags[qid] = false;
        const btn = sidebar.querySelector(`.tab-btn[data-q="${qid}"]`);
        if (btn) btn.classList.remove("has-new");
    }

    // === Typing indicator (sendMessage / closeConversation / generateMetaQuestion 공통) ===
    function showTypingIndicator() {
        if (!dom.messagesList) return;
        if (dom.messagesList.querySelector(".typing-indicator")) return;
        const wrap = document.createElement("div");
        wrap.className = "message ai-message typing-indicator";
        wrap.innerHTML = `
            <div class="avatar">🤖</div>
            <div class="bubble typing-dots"><span></span><span></span><span></span></div>
        `;
        dom.messagesList.appendChild(wrap);
        if (dom.messagesList.parentElement) {
            dom.messagesList.parentElement.scrollTop = dom.messagesList.parentElement.scrollHeight;
        }
    }

    function hideTypingIndicator() {
        if (!dom.messagesList) return;
        const ind = dom.messagesList.querySelector(".typing-indicator");
        if (ind) ind.remove();
    }

    // 짧은 안내 줄 — '눌러도 아무 반응 없음'을 막는다 (회색 탭·응답 대기 중 전송·대화 저장 시작).
    // anchor 의 뒤(after) 또는 앞(before)에 붙였다가 ms 뒤에 지움. 한 번에 하나만.
    function flashHint(text, anchor, { place = "after", info = false, ms = 2500 } = {}) {
        if (!anchor) return;
        sidebar.querySelectorAll(".tab-disabled-hint").forEach(el => el.remove());
        const hint = document.createElement("div");
        hint.className = `tab-disabled-hint${info ? " is-info" : ""}`;
        hint.setAttribute("role", "status");
        hint.textContent = text;
        if (place === "before") anchor.before(hint); else anchor.after(hint);
        setTimeout(() => hint.remove(), ms);
    }

    // 회색(aria-disabled) Q 탭을 눌렀을 때 — 왜 열리지 않는지 (필요한 측정점 수와 지금 개수)
    function showDisabledTabHint() {
        const n = (typeof config.getDatapointCount === "function")
            ? Number(config.getDatapointCount()) || 0
            : lastDatapointCount;
        flashHint(`측정점을 ${TAB_MIN_DATAPOINTS}개 이상 기록한 뒤 사용할 수 있습니다 (지금 ${n}개).`,
                  sidebar.querySelector(".question-tabs"));
    }

    // 회색 탭에 마우스를 올리면 이유가 보이도록 title 동기화 (Q4 잠금은 보일 = ai-tutor.js updateTabAvailability, 증기 압력 = vapor-tutor.js vaporUpdateTabAvailability 가 함께 관리)
    function syncDisabledTabTitles() {
        dom.tabBtns.forEach(b => {
            if (b.getAttribute("aria-disabled") === "true") b.title = `측정점을 ${TAB_MIN_DATAPOINTS}개 이상 기록하면 열립니다`;
            else b.removeAttribute("title");
        });
    }

    function resetTab(qid) {
        if (!conversations[qid]) return;
        // 진행 중 호출이 있으면 그 결과는 옛 conv 객체에 쌓이고 버려짐 (새 객체로 교체). 질문 고정도 풀림.
        conversations[qid] = { messages: [], tokensIn: 0, tokensOut: 0, contextSnapshot: null, isClosed: false, questionLevel: null };
        if (qid === activeQuestion) {
            hideTypingIndicator();
            renderConversation();
        }
        updateInputAvailability();
        updateEndControlsVisibility();
    }

    // 모든 탭 대화 초기화. 누적 토큰·비용은 실제 지출이므로 유지 (옛 ai-tutor.js resetAllConversations 와 동일 — 2026-11-27 구조 정리 5단계에서 삭제).
    function resetAll() {
        for (const qid of config.tabIds) {
            resetTab(qid);
            clearTabNew(qid);
        }
        renderConversation();
    }

    // 호출 결과(성공/오류) 를 대화에 반영한 뒤 화면 갱신 — 다른 탭이면 new 뱃지
    function refreshAfterReply(qid) {
        const levelChanged = Boolean(pendingLevelNotice);
        if (pendingLevelNotice && conversations[qid]) {
            const { from, to } = pendingLevelNotice;
            conversations[qid].messages.push({
                role: "assistant", isNotice: true, timestamp: Date.now(),
                content: `ℹ️ 대화 내용을 보고 학생 수준 설정을 '${levelLabelPlain(from)}'에서 '${levelLabelPlain(to)}'(으)로 바꿨습니다. 튜터 설정에서 다시 바꿀 수 있습니다.${levelNoticeTabNote(qid)}`,
            });
        }
        pendingLevelNotice = null;
        if (activeQuestion === qid) {
            renderConversation();
            updateInputAvailability();
            updateEndControlsVisibility();
        } else {
            markTabNew(qid);
            // 다른 탭 응답으로 수준이 바뀌었으면 지금 탭의 빈 화면 질문도 새 수준으로 (시작한 탭은 고정 질문 그대로)
            if (levelChanged) renderConversation();
        }
    }

    // 거절(refusal)된 학생 문장은 화면·대화 파일에는 남기고 다음 API 요청에서는 뺀다.
    // 직전 정상 AI 응답 뒤에 쌓인 학생 문장 전체 — 오류 뒤 다시 보낸 문장도 같은 요청에 합쳐져 거절됐으므로.
    function excludeRefusedTurn(conv) {
        for (let i = conv.messages.length - 1; i >= 0; i--) {
            const m = conv.messages[i];
            if (m.role === "user") { m.excludeFromApi = true; continue; }
            if (m.isError || m.isNotice) continue;
            break;
        }
    }

    async function sendMessage(content) {
        if (!content || !content.trim()) return;
        const startQid = activeQuestion;  // ★ 회귀 4 정정: 호출 시점 탭 캡처. await 중 탭 전환 시 누수 회피
        const conv = conversations[startQid];
        if (!conv || conv.isClosed) return;
        // pending: 같은 탭 응답 대기 중 재전송 차단 (Enter 연타 → 중복 과금·문맥 꼬임 방지). 입력값은 보존하고 이유를 보여 줌.
        if (conv.pending) {
            flashHint("튜터가 답하는 중입니다. 답이 오면 보내 주세요.",
                      dom.messageInput?.closest(".message-input-area") || dom.messageInput, { place: "before", info: true });
            return;
        }
        conv.pending = true;
        try {
            // Q1~Q3: 이 탭의 첫 메시지면 지금 수준으로 질문 고정 (↺ 전까지)
            lockQuestionLevel(conv, startQid);
            // user 말풍선 추가 — 현재 탭 시점에만 즉시 렌더 (다른 탭이면 messages 만 push)
            conv.messages.push({ role: "user", content: content.trim(), timestamp: Date.now() });
            if (activeQuestion === startQid) {
                renderConversation();
                if (dom.messageInput) dom.messageInput.value = "";
                updateInputAvailability();
                updateEndControlsVisibility();
            }

            // 시스템 prompt + 데이터 컨텍스트 — level = 지금 수준(수준 안내), questionLevel = 이 탭 질문의 수준
            const ctx = config.buildDataContext();
            const level = getLevel();
            const systemPrompt = config.buildSystemPrompt(level, startQid, ctx, { questionLevel: conv.questionLevel || level });

            // contextSnapshot 첫 turn 만 저장 (보고서 등 후속 사용)
            if (!conv.contextSnapshot) conv.contextSnapshot = ctx;

            // typing indicator (현재 탭에서만 표시) + 호출
            if (activeQuestion === startQid) showTypingIndicator();
            let result;
            try {
                result = await tutorCallAnthropic({
                    apiKey: getApiKey(),
                    model: getModel(),
                    systemPrompt,
                    messages: tutorToApiMessages(conv.messages),
                });
            } catch (e) {
                if (activeQuestion === startQid) hideTypingIndicator();
                conv.messages.push({ role: "assistant", content: `⚠️ ${tutorDescribeCallError(e)}`, timestamp: Date.now(), isError: true });
                return;
            }
            if (activeQuestion === startQid) hideTypingIndicator();

            conv.tokensIn  += result.inputTokens;
            conv.tokensOut += result.outputTokens;
            addTokens(result.inputTokens, result.outputTokens, result.model);

            const reply = interpretReply(result);
            if (reply.refusal) excludeRefusedTurn(conv);
            conv.messages.push(reply.ok
                ? { role: "assistant", content: reply.text, timestamp: Date.now(), model: result.model,
                    tokensIn: result.inputTokens, tokensOut: result.outputTokens }
                : { role: "assistant", content: reply.text, timestamp: Date.now(), isError: true });
        } finally {
            conv.pending = false;
            // ★ 회귀 1 정정: 다른 탭으로 전환했으면 startQid 에 has-new 뱃지
            refreshAfterReply(startQid);
        }
    }

    // === closeConversation — 대화 마무리 [✓] (config.closeConfig 활성 시) ===
    // 옛 ai-tutor.js closeQuestion (~83줄) 통합. AI 호출 → 2~3줄 요약 → conv.isClosed = true.
    async function closeConversation(qid = activeQuestion) {
        if (!config.closeConfig) return;
        const conv = conversations[qid];
        if (!conv || conv.isClosed || conv.pending) return;
        const visibleCount = conv.messages.filter(m => !m.isPromptInternal).length;
        if (visibleCount === 0) return;

        // (tools/tutor-eval/eval.cjs 가 아래 두 기본 문장을 정규식으로 읽는다 — 'config.closeConfig.… ?? "…"' 꼴 유지)
        const closingSystemBase = config.closeConfig.systemPrompt
            ?? "당신은 학생의 과학 탐구를 돕는 튜터입니다. 학생과의 탐구 대화를 마무리합니다. 2~3줄로 정리하세요. 첫째, 이번 대화에서 학생이 실제로 말한 생각만 '확인한 것'으로 적고, 학생이 말하지 않은 결론이나 '핵심 개념에 도달·근접했다' 같은 평가 표현은 쓰지 마세요. 둘째, 남은 오개념이나 열린 문제는 정답 설명 없이 질문 꼴로 '더 생각해 볼 점'에 적으세요. 용어는 화면 표기(보일 법칙, 증기 압력, 증발·응축)를 따르세요. 한국어로 답변하세요.";
        const closingUserPrompt = config.closeConfig.userPrompt
            ?? "지금까지의 탐구 대화를 2~3줄로 짧게 정리해주세요.";
        // 요약이 무엇에 대한 대화인지 알도록 이 탭의 (고정) 질문 한 줄을 붙인다 — 측정 데이터 블록은 넣지 않음
        const tabQuestion = isStructuredTab(qid) ? questionTextFor(qid) : "";
        const closingSystem = tabQuestion ? `${closingSystemBase}\n\n이 탭의 질문: ${tabQuestion}` : closingSystemBase;

        conv.pending = true;
        if (qid === activeQuestion) updateInputAvailability();
        try {
            // 가짜 user 메시지 (API 송신용, 표시 X)
            conv.messages.push({
                role: "user", content: "", apiContent: closingUserPrompt,
                timestamp: Date.now(), isPromptInternal: true,
            });

            if (qid === activeQuestion) showTypingIndicator();
            let result;
            try {
                result = await tutorCallAnthropic({
                    apiKey: getApiKey(), model: getModel(),
                    systemPrompt: closingSystem, messages: tutorToApiMessages(conv.messages),
                });
            } catch (e) {
                if (qid === activeQuestion) hideTypingIndicator();
                conv.messages.pop();  // 가짜 user 롤백
                conv.messages.push({ role: "assistant", content: `⚠️ ${tutorDescribeCallError(e, "요약 오류 — ")}`, timestamp: Date.now(), isError: true });
                return;
            }
            if (qid === activeQuestion) hideTypingIndicator();

            conv.tokensIn  += result.inputTokens;
            conv.tokensOut += result.outputTokens;
            addTokens(result.inputTokens, result.outputTokens, result.model);

            const reply = interpretReply(result);
            if (!reply.ok) {
                conv.messages.pop();  // 가짜 user 롤백 — 다시 [✓ 마무리] 가능
                conv.messages.push({ role: "assistant", content: reply.text, timestamp: Date.now(), isError: true });
                return;
            }
            conv.messages.push({
                role: "assistant",
                content: "📝 **대화 요약**\n\n" + reply.text,
                timestamp: Date.now(),
                tokensIn: result.inputTokens, tokensOut: result.outputTokens,
                model: result.model, isClosing: true,
            });
            conv.isClosed = true;
        } finally {
            conv.pending = false;
            refreshAfterReply(qid);
        }
    }

    // 메타 질문 생성 실패 — 오류 말풍선 대신 빈 상태(질문 생성 버튼) 아래에 안내 → 버튼으로 바로 재시도
    function showEmptyStateError(text) {
        if (!dom.conversationEmpty) return;
        const p = document.createElement("p");
        p.className = "empty-state-error";
        p.style.color = "#a00";
        p.style.marginTop = "12px";
        p.textContent = text;
        dom.conversationEmpty.appendChild(p);
    }

    // === generateMetaQuestion — Q4 메타 [질문 생성] (config.metaTabId 활성 시) ===
    // 옛 ai-tutor.js generateQ4Question (~90줄) 통합. AI 호출 → 가짜 user prompt + 응답.
    async function generateMetaQuestion() {
        if (!config.metaTabId) return;
        const qid = config.metaTabId;
        const conv = conversations[qid];
        if (!conv || conv.pending) return;
        if (conv.messages.some(m => !m.isError)) return;   // 이미 질문이 생성된 대화

        const ctx = config.buildDataContext();
        const level = getLevel();
        const systemPrompt = config.buildSystemPrompt(level, qid, ctx, { questionLevel: level });
        const userMsgContent = config.metaUserPromptBuilder
            ? config.metaUserPromptBuilder(ctx, level)
            : "위 데이터를 바탕으로 학생이 추가로 탐구하면 좋을 질문을 1개 제안해주세요. 학생 측정값의 실제 숫자를 인용하고, 법칙 이름·기대 결과·원인 후보와 답은 쓰지 마세요.";

        conv.pending = true;
        if (qid === activeQuestion) updateInputAvailability();
        const genBtn = document.getElementById("btn-generate-q4");
        if (genBtn) genBtn.disabled = true;
        let errorText = null;
        try {
            // 가짜 user 메시지 (API 송신용, 표시 X)
            conv.messages.push({
                role: "user", content: "", apiContent: userMsgContent,
                timestamp: Date.now(), isPromptInternal: true,
            });
            conv.contextSnapshot = ctx;

            if (qid === activeQuestion) showTypingIndicator();
            let result;
            try {
                result = await tutorCallAnthropic({
                    apiKey: getApiKey(), model: getModel(),
                    systemPrompt, messages: [{ role: "user", content: userMsgContent }],
                });
            } catch (e) {
                if (qid === activeQuestion) hideTypingIndicator();
                conv.messages.pop();  // 가짜 user 롤백
                errorText = `⚠️ ${tutorDescribeCallError(e, "질문 생성 오류 — ")}`;
                return;
            }
            if (qid === activeQuestion) hideTypingIndicator();

            conv.tokensIn  += result.inputTokens;
            conv.tokensOut += result.outputTokens;
            addTokens(result.inputTokens, result.outputTokens, result.model);

            const reply = interpretReply(result);
            if (!reply.ok) {
                conv.messages.pop();
                errorText = reply.text;
                return;
            }
            conv.messages.push({
                role: "assistant", content: reply.text,
                timestamp: Date.now(),
                tokensIn: result.inputTokens, tokensOut: result.outputTokens,
                model: result.model,
            });
        } finally {
            conv.pending = false;
            refreshAfterReply(qid);
            // (기다리는 동안 ↺ 로 초기화했으면 새 빈 화면에는 옛 오류를 붙이지 않음)
            if (errorText && qid === activeQuestion && conversations[qid] === conv) showEmptyStateError(errorText);
        }
    }

    // === generateAutoQuestion — config.autoQuestionTabIds 안의 탭 첫 진입 시 AI 자동 질문 생성 ===
    // 보일 Q3 패턴 — 측정 데이터 기반 탐구 질문 자동 생성. config.autoQuestionTabIds=['3'] 시 활성.
    async function generateAutoQuestion(qid) {
        if (!config.autoQuestionTabIds?.includes(qid)) return;
        // (a-2) 회귀 2차 방어: aria-disabled 탭은 자동 질문도 차단 (외부 호출 안전망)
        const tabBtn = sidebar.querySelector(`.tab-btn[data-q="${qid}"]`);
        if (tabBtn?.getAttribute("aria-disabled") === "true") return;
        const conv = conversations[qid];
        if (!conv || conv.pending || conv.messages.length > 0) return;  // 이미 conversation 있으면 skip

        const ctx = config.buildDataContext();
        const level = getLevel();
        lockQuestionLevel(conv, qid);   // 자동 첫 질문도 이 탭 대화의 시작 — 이때 수준으로 질문 고정
        const systemPrompt = config.buildSystemPrompt(level, qid, ctx, { questionLevel: conv.questionLevel || level });
        const userMsgContent = config.autoQuestionPromptBuilder
            ? config.autoQuestionPromptBuilder(qid, ctx, level)
            : "위 데이터를 바탕으로 학생이 답변할 첫 탐구 질문 1개를 제안해주세요.";

        conv.pending = true;
        if (qid === activeQuestion) updateInputAvailability();
        let errorText = null;
        try {
            conv.messages.push({
                role: "user", content: "", apiContent: userMsgContent,
                timestamp: Date.now(), isPromptInternal: true,
            });
            conv.contextSnapshot = ctx;

            if (qid === activeQuestion) showTypingIndicator();
            let result;
            try {
                result = await tutorCallAnthropic({
                    apiKey: getApiKey(), model: getModel(),
                    systemPrompt, messages: [{ role: "user", content: userMsgContent }],
                });
            } catch (e) {
                if (qid === activeQuestion) hideTypingIndicator();
                conv.messages.pop();  // 가짜 user 롤백 — 재진입 시 다시 시도
                errorText = `⚠️ ${tutorDescribeCallError(e, "질문 생성 오류 — ")}`;
                return;
            }
            if (qid === activeQuestion) hideTypingIndicator();

            conv.tokensIn  += result.inputTokens;
            conv.tokensOut += result.outputTokens;
            addTokens(result.inputTokens, result.outputTokens, result.model);

            const reply = interpretReply(result);
            if (!reply.ok) { conv.messages.pop(); errorText = reply.text; return; }
            conv.messages.push({
                role: "assistant", content: reply.text, timestamp: Date.now(),
                tokensIn: result.inputTokens, tokensOut: result.outputTokens, model: result.model,
            });
        } finally {
            // 실패로 보이는 메시지가 없으면 질문 고정도 풀어 둔다 (다음 시도·첫 학생 답 때 다시 고정)
            if (errorText && !conv.messages.some(m => !m.isPromptInternal)) conv.questionLevel = null;
            conv.pending = false;
            refreshAfterReply(qid);
            // 실패 이유 안내 — 빈 화면의 기본 질문에 바로 답하거나, 탭에 다시 들어오면 다시 만든다
            if (errorText && qid === activeQuestion && conversations[qid] === conv) {
                showEmptyStateError(`${errorText} 위 질문에 바로 답하거나, 다른 탭을 눌렀다가 돌아오면 다시 만듭니다.`);
            }
        }
    }

    async function generateReport() {
        if (!config.reportEnabled || !config.reportConfig?.generateAndDownload) {
            console.warn(`[tutor:${config.simName}] reportEnabled=false — generateReport 호출 무시`);
            return;
        }
        if (reportBusy) return;   // 생성 중 재클릭 → 중복 API 호출·중복 다운로드 방지
        reportBusy = true;
        try {
            const ctx = config.buildDataContext();
            // 보고서 호출 토큰도 이 튜터 합계에 넣는다 → 화면 사용량·비용 경고·대화 파일 머리말이 같은 합계 하나
            return await config.reportConfig.generateAndDownload(ctx, conversations, { addTokens });
        } finally {
            reportBusy = false;
        }
    }

    // === 대화 파일 저장 (.txt) — 교사 연구 과제 T5·T6: 측정 자료와 함께 연구책임자에게 이메일로 제출 ===
    // 화면에 보이는 말풍선만 기록 (숨은 프롬프트 isPromptInternal 제외). 오류 말풍선은 '시스템 오류'로 표시.
    // 마지막 저장 시점의 대화 서명 (말풍선 수 + 가장 최근 말풍선 시각) — 탭 초기화 뒤 새 대화도 '저장 안 함'으로 판정
    let savedSignature = "";

    function conversationSignature() {
        let n = 0, latest = 0;
        for (const qid of config.tabIds) {
            for (const m of conversations[qid]?.messages || []) {
                if (m.isPromptInternal) continue;
                n++;
                if ((m.timestamp || 0) > latest) latest = m.timestamp || 0;
            }
        }
        return { n, sig: `${n}:${latest}` };
    }

    function hasUnsavedConversation() {
        const { n, sig } = conversationSignature();
        return n > 0 && sig !== savedSignature;
    }

    function buildTranscriptText() {
        const labels = config.tabLabels || {};
        const levelText = dom.levelSelect?.selectedOptions?.[0]?.textContent?.trim() || getLevel();
        const models = new Set();
        for (const qid of config.tabIds) {
            for (const m of conversations[qid]?.messages || []) if (m.model) models.add(m.model);
        }
        const lines = [];
        lines.push(`=== ${config.transcriptTitle || "AI 튜터 대화 기록"} ===`);
        lines.push(`저장 시각: ${new Date().toLocaleString("ko-KR")}`);
        lines.push(`앱 버전: ${CAST_APP_VERSION}`);
        lines.push(`학생 수준 설정(저장 시점): ${levelText}`);
        lines.push(`사용 모델: ${models.size ? [...models].join(", ") : getModel()}`);
        lines.push(`이 화면에서 쓴 토큰: ${(totalInputTokens + totalOutputTokens).toLocaleString("en-US")} ` +
                   `(입력 ${totalInputTokens.toLocaleString("en-US")} / 출력 ${totalOutputTokens.toLocaleString("en-US")}, ` +
                   `약 ${getCostKrw()}원 — 단가표 기준 추정)`);
        lines.push("");
        let hasAny = false;
        for (const qid of config.tabIds) {
            const visible = (conversations[qid]?.messages || []).filter(m => !m.isPromptInternal);
            if (visible.length === 0) continue;
            hasAny = true;
            const title = labels[qid] || (qid === "free" ? "자유 질문" : `Q${qid}`);
            lines.push("=".repeat(40));
            lines.push(title);
            if (isStructuredTab(qid)) {
                // 화면에 보인 질문 = 이 탭 대화를 시작할 때의 수준으로 고정한 질문 (저장 시점 수준이 아님)
                const qText = questionTextFor(qid);
                if (qText) lines.push(`질문: ${qText}`);
                const startLevel = conversations[qid]?.questionLevel;
                if (startLevel) lines.push(`대화 시작 때 학생 수준: ${levelOptionText(startLevel)}`);
            }
            lines.push("=".repeat(40));
            for (const m of visible) {
                const speaker = m.isError ? "시스템 오류" : m.isNotice ? "알림" : (m.role === "user" ? "학생" : "AI 튜터");
                const time = m.timestamp ? new Date(m.timestamp).toLocaleTimeString("ko-KR") : "";
                lines.push(`[${speaker}]${time ? ` (${time})` : ""}`);
                lines.push(String(m.content ?? ""));
                lines.push("");
            }
        }
        return hasAny ? lines.join("\n") : null;
    }

    // 반환: true = 파일 저장 시작, false = 저장할 대화 없음
    function downloadConversations() {
        const text = buildTranscriptText();
        if (!text) {
            alert("저장할 대화가 없습니다. AI 튜터와 대화한 뒤 저장하세요.");
            return false;
        }
        const pad = (n) => String(n).padStart(2, "0");
        const d = new Date();
        const stamp = (typeof formatTimestampForFilename === "function")
            ? formatTimestampForFilename(d)
            : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
        const prefix = config.transcriptFilePrefix || config.simName;
        const fileName = `${prefix}_tutor_dialogue_${stamp}.txt`;
        // BOM — 오래된 메모장에서도 한글이 깨지지 않도록
        const blob = new Blob(["﻿" + text], { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        savedSignature = conversationSignature().sig;
        // 내려받기 성공 여부는 페이지가 알 수 없으므로, 찾을 파일 이름을 알려 확인하게 한다
        flashHint(`💾 ${fileName} 저장을 시작했습니다. 다운로드 폴더에 파일이 생겼는지 확인하세요.`,
                  dom.btnSaveConversation?.closest(".tutor-save-row"), { place: "before", info: true, ms: 6000 });
        return true;
    }

    // 외부에서 측정점 변경 시 호출 — 탭 활성/비활성 처리 (Q1~Q3 ≥ 3 datapoints 등)
    // 이미 대화가 있는 탭은 측정점이 줄어 회색이 되어도 계속 열고 대화할 수 있다 (탭 click 처리기 참조)
    function updateTabAvailability(datapointCount) {
        lastDatapointCount = Number(datapointCount) || 0;
        const ready = lastDatapointCount >= TAB_MIN_DATAPOINTS;
        for (const qid of config.tabIds) {
            if (!isStructuredTab(qid)) continue;  // free / meta 는 항상 활성
            const btn = sidebar.querySelector(`.tab-btn[data-q="${qid}"]`);
            if (btn) btn.setAttribute("aria-disabled", ready ? "false" : "true");
        }
        syncDisabledTabTitles();
        updateInputAvailability();
    }

    // --- init: DOM wiring (settings 패널 / 탭 / 입력창 / level/model select)
    function init() {
        // level/model 초기값 + change 핸들러
        // 수준: 직접 고른 값(sessionStorage)만 이어받고, 없으면 '고등학생'. 자동 감지 값은 저장되지 않는다.
        if (dom.levelSelect) {
            const storedLevel = tutorStorageGet(SESSION_KEY_LEVEL);
            dom.levelSelect.value = TUTOR_LEVELS.includes(storedLevel) ? storedLevel : "high";
            if (!dom.levelSelect.value) dom.levelSelect.value = "high";
            shownLevel = dom.levelSelect.value;
            dom.levelSelect.addEventListener("change", () => {
                const prev = shownLevel;
                const next = dom.levelSelect.value;
                shownLevel = next;
                tutorStorageSet(SESSION_KEY_LEVEL, next);
                if (dom.questionSnippet) {
                    dom.questionSnippet.textContent = questionTextFor(activeQuestion);   // 시작한 탭은 고정 질문 그대로
                }
                if (prev && prev !== next) noteManualLevelChange(prev, next);
                renderConversation();   // 알림 말풍선 / 아직 시작하지 않은 탭의 빈 화면 질문 갱신
            });
        }
        if (dom.modelSelect) {
            dom.modelSelect.value = tutorStorageGet(SESSION_KEY_MODEL) || "claude-sonnet-4-6";
            dom.modelSelect.addEventListener("change", () => {
                tutorStorageSet(SESSION_KEY_MODEL, dom.modelSelect.value);
                updateUsageDisplay();
            });
        }

        // [키 삭제] — 실험 화면 ⚙ 설정에서도 이 탭에 저장된 API 키를 지울 수 있게 (공용 컴퓨터)
        const keyForgetBtn = sidebar.querySelector("#btn-key-forget");
        const updateKeyForgetButton = () => {
            if (!keyForgetBtn) return;
            const has = Boolean(getApiKey());
            keyForgetBtn.disabled = !has;
            keyForgetBtn.title = has ? "이 브라우저 탭에 저장된 API 키를 지웁니다" : "저장된 API 키가 없습니다";
        };
        if (keyForgetBtn) {
            keyForgetBtn.addEventListener("click", () => {
                if (!getApiKey()) return;
                if (!window.confirm("저장된 API 키를 지울까요? 지우면 🏠 홈에서 다시 입력해야 AI 튜터를 쓸 수 있습니다.")) return;
                tutorStorageRemove(SESSION_KEY_API);
                updateKeyForgetButton();
                updateInputAvailability();
            });
            updateKeyForgetButton();
        }

        // settings 토글 + 진입 시 항상 펼침 (Phase 5.5 결정)
        if (dom.settingsToggle && dom.settingsPanel) {
            dom.settingsToggle.addEventListener("click", () => {
                dom.settingsPanel.classList.toggle("open");
            });
            dom.settingsPanel.classList.add("open");
        }

        // 탭 click
        dom.tabBtns.forEach(btn => {
            btn.addEventListener("click", (e) => {
                if (e.target.classList.contains("tab-reset")) return;  // reset 버튼 분리 (↺ 가 탭 안 span 인 옛 마크업)
                const q = btn.dataset.q;
                // 회색 탭(측정점 부족): 새 대화는 열지 않고 이유를 보여 줌. 이미 대화가 있는 탭은 계속 쓸 수 있음.
                if (btn.getAttribute("aria-disabled") === "true" && !hasVisibleMessages(q)) {
                    showDisabledTabHint();
                    return;
                }
                if (q && q !== activeQuestion) switchToQuestion(q);
            });
        });
        syncDisabledTabTitles();

        // tab reset 버튼 — 탭 옆 형제 <button data-reset-q> (키보드로도 누를 수 있음) 또는 옛 마크업의 탭 안 span
        dom.tabResetBtns.forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                const q = btn.dataset.resetQ || btn.dataset.q || btn.closest(".tab-btn")?.dataset.q;
                if (!q) return;
                const hasMessages = (conversations[q]?.messages || []).some(m => !m.isPromptInternal);
                if (hasMessages && !window.confirm("이 탭의 대화를 지울까요? 지운 대화는 되돌릴 수 없습니다. 필요하면 먼저 [💾 대화 저장]을 누르세요.")) return;
                resetTab(q);
            });
        });

        // 입력창
        if (dom.messageInput) {
            dom.messageInput.addEventListener("input", updateInputAvailability);
            dom.messageInput.addEventListener("keydown", (e) => {
                // 한글 IME 조합 중 Enter = 조합 확정용 → 전송하지 않음 (마지막 글자 중복 전송 방지)
                if (e.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage(dom.messageInput.value);
                }
            });
        }
        if (dom.btnSendMessage) {
            dom.btnSendMessage.addEventListener("click", () => sendMessage(dom.messageInput?.value || ""));
        }
        if (dom.btnSaveConversation) {
            dom.btnSaveConversation.addEventListener("click", () => downloadConversations());
        }

        // 첫 탭 활성
        switchToQuestion(activeQuestion);
        updateUsageDisplay();
        updateInputAvailability();
    }

    return {
        init,
        switchToQuestion,
        sendMessage,
        closeConversation,
        generateMetaQuestion,
        generateAutoQuestion,
        generateReport,
        getConversations,
        downloadConversations,
        buildTranscriptText,
        hasUnsavedConversation,
        resetAll,
        resetTab,
        updateTabAvailability,
        getTokenUsage,
        getActiveQuestion,
        getApiKey,
        getLevel,
        getModel,
        markTabNew,
        clearTabNew,
        addTokens,
    };
}

// =============================================================
// §4. 전역 노출 (브라우저 <script> 패턴 — ESM 미사용)
// =============================================================
//
// 본 모듈은 web/js/tutor.js 로 <script> 로드. 모듈 시스템 X.
// 시뮬별 적용 코드 (보일/입자/돌턴) 는 다음 단계 (a)/(b)/(c) commit.

if (typeof window !== "undefined") {
    window.PchemTutorModule = {
        createTutor,
        TUTOR_MODELS,
        TUTOR_LEVELS,
        TUTOR_LEVEL_LABELS,
        CAST_APP_VERSION,
        USD_TO_KRW,
        SOFT_TURN_LIMIT,
        tutorEscapeHtml,
        tutorRenderMinimalMarkdown,
        tutorCallAnthropic,
        tutorToApiMessages,
        tutorComputeCost,
        tutorComputeCostUsd,
        tutorFormatApiError,
        tutorExtractLevelMarker,
    };
}
