// =============================================================
// particles-ui.js — 입자운동론(심화 모드) 페이지 화면 부품: 정보 패널·AI 튜터(질문·학생 수준 안내·시스템 프롬프트·createTutor 설정)·
//   PV/nT 측정 패널·측정점 CSV
//   2026-11-27 구조 정리 8단계: ui.js 2154–2629행(8c36733)을 한 글자도 바꾸지 않고 옮김
//   (아래 주석의 'createInfoPanel/updateInfoPanel above'·'basic's createMeasurementPanel' 은 ui.js 에 남은 보일 패널,
//    'main.js 측' 은 옮기기 전 위치 — 이제 particles-app.js).
// =============================================================
// 제공 (최상위 전역):
//   function createAdvInfoPanel · updateAdvInfoPanel · createAdvAiTutor · createAdvMeasurementPanel
//     — particles-app.js initAdvancedMode 가 부름
//   const ADV_TUTOR_FREE_TEXT · ADV_TUTOR_QUESTION_TEXT · ADV_TUTOR_LEVEL_GUIDES · ADV_TUTOR_GAS_NAMES, function getAdvQuestionText
//     — 이 파일 안(createAdvAiTutor)에서만 씀
//   window.PchemParticlesTutor — createAdvAiTutor 가 만든 튜터 (createTutor 인스턴스)
// 기댐 (모두 호출 때 읽음 — 최상위 실행문은 문자열·객체 상수뿐):
//   ui.js      formatValueWithUnit · formatValueDual · kPaToAtm (updateAdvInfoPanel — 보일 정보 패널과 같이 쓰는 공통 도우미라 ui.js 에 남김)
//   logger.js  downloadCSV · formatTimestampForFilename (측정점 CSV advanced_pvnt_<시각>.csv)
//   tutor.js   window.PchemTutorModule.createTutor (typeof 확인 — 없으면 콘솔 오류 후 빈 튜터)
//   main.js·particles-app.js 의 이름은 쓰지 않음 (실험 상태는 initAdvancedMode 가 넘기는 getAdvState·onChange 로만 받음)
// 로드 순서 (particles.html, defer): … logger.js → tutor.js → ui.js → particles-ui.js → particles-app.js → main.js

// ============================================================
// Advanced-mode info panel — structural clone of createInfoPanel/
// updateInfoPanel above, with adv- prefixed ids. Kept as a copy on
// purpose: the basic pair is already wired into a dozen call sites and
// parameterising it would ripple further than this rework warrants.
// ============================================================
function createAdvInfoPanel() {
    const panel = document.createElement("div");
    panel.id = "adv-info-panel";
    panel.classList.add("info-panel-styled");  // hook for shared visual styling

    const measured = document.createElement("div");
    measured.className = "info-section";
    measured.innerHTML = `
        <div class="info-section-title">실측</div>
        <div class="info-row"><span class="info-label">온도</span><span class="info-value" id="adv-info-temp">—</span></div>
        <div class="info-row"><span class="info-label">압력</span><span class="info-value" id="adv-info-pressure">—</span></div>
    `;

    const simulated = document.createElement("div");
    simulated.className = "info-section";
    simulated.innerHTML = `
        <div class="info-section-title">시뮬레이션</div>
        <div class="info-row"><span class="info-label">평균 속도</span><span class="info-value" id="adv-info-speed">—</span></div>
        <div class="info-row"><span class="info-label">충돌/s (시뮬 시간)</span><span class="info-value" id="adv-info-hits">측정 중...</span></div>
        <div class="info-row"><span class="info-label">평균 운동에너지</span><span class="info-value" id="adv-info-kinetic">—</span></div>
    `;

    panel.appendChild(measured);
    panel.appendChild(simulated);
    document.getElementById("adv-info-panel-area").appendChild(panel);

    return panel;
}

function updateAdvInfoPanel(data) {
    if (data.temp_K !== undefined) {
        const celsius = (data.temp_K - 273.15).toFixed(0);
        document.getElementById("adv-info-temp").innerHTML =
            `${data.temp_K.toFixed(0)} <span class="info-unit">K</span>` +
            ` <span class="info-unit">(${celsius}°C)</span>`;
    }
    if (data.pressure_kPa !== undefined) {
        document.getElementById("adv-info-pressure").innerHTML =
            formatValueDual(data.pressure_kPa, 1, "kPa", kPaToAtm(data.pressure_kPa), 2, "atm");
    }
    if (data.avgSpeed !== undefined) {
        if (data.avgSpeedTheory !== undefined) {
            document.getElementById("adv-info-speed").innerHTML =
                `${data.avgSpeed.toFixed(0)} <span class="info-unit">px/s</span>` +
                ` <span class="info-unit">(이론 ~${data.avgSpeedTheory.toFixed(0)})</span>`;
        } else {
            document.getElementById("adv-info-speed").innerHTML =
                formatValueWithUnit(data.avgSpeed, 0, "px/s");
        }
    }
    if (data.hitsPerSec !== undefined) {
        document.getElementById("adv-info-hits").innerHTML =
            formatValueWithUnit(data.hitsPerSec, 0, "회/초");
    }
    if (data.kineticEnergy !== undefined) {
        if (data.kineticEnergyTheory !== undefined) {
            document.getElementById("adv-info-kinetic").innerHTML =
                `${data.kineticEnergy.toFixed(0)} <span class="info-unit">px²/s²</span>` +
                ` <span class="info-unit">(이론 ~${data.kineticEnergyTheory.toFixed(0)})</span>`;
        } else {
            document.getElementById("adv-info-kinetic").innerHTML =
                formatValueWithUnit(data.kineticEnergy, 0, "px²/s²");
        }
    }
}

// ============================================================
// Advanced-mode AI tutor — self-contained duplicate of the basic
// tutor's core chat loop. Shares the basic-mode API key via the
// common sessionStorage entry "pchem_api_key". Kept separate from
// basic's createAnalysisPanel closure because advanced has no
// measurement table / data points — the context fed to the model
// is the current V / P / T / N / gas, not a recorded point list.
// ============================================================
// 학생 수준(elem/middle/high/univ) × 질문 탭(1~4) 차등 본문.
// Q4 = 메타 탭 (📊 [질문 생성]) — 보일/돌턴 패턴과 동일.
// free 탭은 level 무관하므로 ADV_TUTOR_FREE_TEXT 별도 상수.
const ADV_TUTOR_FREE_TEXT = "자유 질문. 실험 중 궁금한 것을 물어보세요.";
const ADV_TUTOR_QUESTION_TEXT = {
    elem: {
        1: "박스 안 입자들이 움직이며 벽에 부딪혀요. 시뮬에서 입자 수(N)를 50에서 800으로 늘려보세요. 압력(P)이 어떻게 변하나요? 왜 그렇게 변할까요?",
        2: "온도(T)를 -100℃ 에서 500℃ 로 바꾸면 입자 색이 어떻게 변하나요? (입자는 빠를수록 빨강, 느릴수록 파랑) 평균 속도 표시도 같이 보세요.",
        3: "박스 부피(V)를 80 mL 에서 20 mL 로 줄이면 어떻게 될까요? 입자 움직임과 압력 변화를 시뮬에서 관찰하고 설명해보세요.",
        4: "📊 [질문 생성] 시뮬을 보며 \"이건 왜 이렇지?\" 떠오른 궁금증을 자유롭게 적어주세요. AI 가 함께 생각해줄 거예요.",
        free: ADV_TUTOR_FREE_TEXT,
    },
    middle: {
        1: "입자 수(N)를 두 배로 하면 압력(P)도 두 배가 되나요? 시뮬에서 다른 변수(T, V)는 고정하고 N만 바꿔서 확인해보세요. 결과를 PV/nT 컬럼으로도 확인할 수 있어요.",
        2: "온도(T)를 25℃ 에서 300℃ 로 바꾸면 (절대온도 약 2배) 평균 속도는 몇 배가 되나요? 시뮬의 평균 속도 표시로 확인하고, T 와 v 의 관계를 설명하세요.",
        3: "같은 온도에서 He 와 CO₂ 를 비교해보세요. 평균 속도가 어느 게 더 빠른가요? 왜 그럴까요? (힌트: He 는 분자량 4, CO₂ 는 44)",
        4: "📊 [질문 생성] 시뮬 결과 중 예상과 달랐던 부분, 또는 더 알아보고 싶은 점은 무엇인가요? 자기만의 탐구 질문을 만들어보세요.",
        free: ADV_TUTOR_FREE_TEXT,
    },
    high: {
        1: "P = (N/V)·k_B·T 식에서 N, V, T 가 압력에 어떻게 기여하는지, 시뮬의 PV/nT 값이 일정한지 확인하며 설명하세요. 이상기체 법칙이 잘 성립하나요?",
        2: "평균 운동에너지 KE_avg = (3/2)·k_B·T 와 평균 속도 v ∝ √T 를 시뮬에서 검증해보세요. T 를 4배 (예: 75K → 300K) 로 늘릴 때 평균 속도와 KE 가 각각 몇 배인지 측정하세요.",
        3: "같은 온도(T) 에서 He(M=4) 와 Ar(M=40) 의 평균 속도 비율 v_He / v_Ar 을 시뮬로 측정하세요. 이론값 √(M_Ar / M_He) = √10 ≈ 3.16 과 일치하나요? Graham 의 확산 법칙과 연결해보세요.",
        4: "📊 [질문 생성] 시뮬에서 관찰한 현상을 식이나 그래프로 일반화하는 질문을 만들어보세요. 가설 + 검증 방법까지 포함하면 좋습니다 (예: \"T 와 v 의 관계는 v ∝ √T 라고 가정하면, T = 100, 200, 400 K 에서 어떻게 검증할까?\").",
        free: ADV_TUTOR_FREE_TEXT,
    },
    univ: {
        1: "분자운동론에서 P = (1/3)·(N/V)·m·⟨v²⟩ 가 거시 PV=nRT 와 같음을 시뮬로 검증해보세요. 가스 종류 (He vs CO₂) 를 바꿔도 PV/nT 가 같은 값이 나오는 이유를 분자량 m 과 평균 속도 ⟨v²⟩ 의 관계로 설명하세요.",
        2: "Maxwell-Boltzmann 분포 (히스토그램 + 이론 곡선) 를 보며 T 변화 시 분포가 어떻게 이동·확산하는지 관찰하세요. 분포의 peak 위치 (v_p), 평균 (v_avg), RMS (v_rms) 가 √T 에 비례하는 이유를 등분배 정리로 설명해보세요.",
        3: "시뮬은 이상기체 모델 (탄성 충돌, 입자 부피 0) 가정. 실제 기체에서 이 가정이 깨지는 조건 (고압·저온, 분자간 인력) 과 보정 (van der Waals, virial expansion) 을 논의하세요. 시뮬의 PV/nT 가 항상 일정한 이유와 실제 기체의 어긋남을 비교해보세요.",
        4: "📊 [질문 생성] 시뮬 모델의 가정 (이상기체, 탄성 충돌, 균일 분포) 중 어느 것이 실제와 어떻게 다른지 비판적 질문을 만들어보세요. 또는 시뮬로 검증 불가능한 현상 (예: 응축, 임계점, 양자효과) 을 짚는 질문도 가능합니다.",
        free: ADV_TUTOR_FREE_TEXT,
    },
};

// level/tab → snippet 본문. level 미지정 또는 미지의 키 시 high 로 fallback.
function getAdvQuestionText(level, qid) {
    return ADV_TUTOR_QUESTION_TEXT[level]?.[qid]
        ?? ADV_TUTOR_QUESTION_TEXT.high?.[qid]
        ?? "";
}
const ADV_TUTOR_LEVEL_GUIDES = {
    elem: "초등학생. 입자를 공에 비유해 직관적으로. 수식 없이. 쉬운 단어, 칭찬 많이.",
    middle: "중학교 2-3학년 학생. 입자 운동으로 기체의 성질을 설명할 수 있으나 수식은 거의 쓰지 않음. 친근한 톤.",
    high: "고등학교 학생. 이상 기체 방정식(PV = nRT)을 다룰 수 있고 기체 분자 운동은 정성적으로 설명. 엄밀성 유지.",
    univ: "대학교 일반화학/물리화학. 맥스웰-볼츠만 분포, 반데르발스 방정식 수준 개념 사용 가능.",
};
const ADV_TUTOR_GAS_NAMES = { He: "헬륨 (He, 4 g/mol)", N2: "질소 (N₂, 28 g/mol)", Ar: "아르곤 (Ar, 40 g/mol)", CO2: "이산화탄소 (CO₂, 44 g/mol)" };

function createAdvAiTutor({ getAdvState }) {
    // --- DOM refs ---
    const collapseBtn = document.getElementById("adv-btn-ai-collapse");
    const reopenBtn   = document.getElementById("adv-ai-reopen-btn");

    // Sidebar collapse / reopen (scoped via body.adv-sidebar-collapsed) — createTutor 영역 외, 보존
    collapseBtn.addEventListener("click", () => document.body.classList.add("adv-sidebar-collapsed"));
    reopenBtn.addEventListener("click", () => document.body.classList.remove("adv-sidebar-collapsed"));

    // (Phase 5.7 트랙 6-b) 기존 init 영역 (level/model change, settings 토글, tabBtns click,
    // sidebar focusin/click, setActiveTab)·대화 상태·렌더링·전송은 모두 createTutor 가 처리.
    // 아래 buildContext / buildSystemPrompt 만 particlesConfig 가 씀 (옛 render / send 등은 구조 정리 5단계에서 지움).

    // --- Context + prompt construction ---
    function buildContext() {
        const s = getAdvState();
        let ctx = `[현재 실험 조건]
부피(V): ${s.V_mL.toFixed(0)} mL
압력(P): ${s.P_kPa.toFixed(1)} kPa (P = P₀·V₀/V·T/T₀·N/N₀ 로 자동 계산)
온도(T): ${s.tempK.toFixed(0)} K (${(s.tempK - 273.15).toFixed(0)}°C)
입자 수: ${s.particleCount}개 (유령입자 없음)
기체: ${ADV_TUTOR_GAS_NAMES[s.gas] || s.gas}
평균 속도(RMS): ${s.avgSpeed.toFixed(0)} px/s`;

        // Measurement table context — only useful once ≥2 rows exist.
        const dp = Array.isArray(s.datapoints) ? s.datapoints : [];
        if (dp.length >= 2) {
            const vals = dp.map(d => d.pvnt);
            const mean = vals.reduce((a, v) => a + v, 0) / vals.length;
            const maxDev = Math.max(...vals.map(v => Math.abs(v - mean))) / mean * 100;
            const rows = dp.map(d =>
                `  ${d.id}. ${ADV_TUTOR_GAS_NAMES[d.gas] || d.gas}, T=${d.tempK.toFixed(0)}K, V=${d.V_mL.toFixed(0)}mL, N=${d.N}, P=${d.P_kPa.toFixed(1)}kPa, PV/nT=${d.pvnt.toFixed(4)}`
            ).join("\n");
            ctx += `\n\n[기록된 측정점 ${dp.length}개]
평균 PV/nT = ${mean.toFixed(4)}, 최대 편차 ${maxDev.toFixed(2)}%
${rows}`;
        }
        return ctx;
    }

    function buildSystemPrompt(level, qid) {
        const focus = qid === "free"
            ? "자유 질문 모드. 직접 답해도 되지만 마지막에 한 단계 깊은 탐구 방향을 한 문장 제안. 400자 이내."
            : `현재 질문: ${getAdvQuestionText(level, qid)}`;
        return `당신은 학생의 과학 탐구를 돕는 튜터입니다.

대상 학생: ${ADV_TUTOR_LEVEL_GUIDES[level] || ADV_TUTOR_LEVEL_GUIDES.high}
현재 탐구: 심화 모드 — 부피/온도/기체 종류/입자 수를 자유롭게 바꿔가며 분자 운동론, 맥스웰-볼츠만 분포, 이상기체 법칙을 탐구.
${focus}

원칙:
1. 학생 답변을 인정하고 한 단계 깊은 질문을 던지세요. 정답을 먼저 알려주지 마세요.
2. 학생이 언급한 구체적 조건 (온도/기체/부피)을 반드시 인용하세요.
3. 실험 UI에서 직접 확인할 수 있는 조작을 제안하세요. 예: "CO₂에서 He로 바꿔보면 어떻게 달라질까요?"
4. 250자 이내 (자유 모드는 400자). 한 피드백에 한 가지 핵심만.
5. 마지막에 다음에 생각해볼 질문 1개로 마무리.

한국어로 답변하세요.`;
    }

    // === createTutor 호출 — particlesConfig ===
    // 폴링 패턴 (PchemTutorModule 도착 대기) — tutor.js script 가 ui.js 보다 먼저 로드되나
    // defer 순서 보장. 단 의존성 안전 위해 가드.
    if (typeof window.PchemTutorModule === "undefined") {
        console.error("[particles tutor] PchemTutorModule 미로드 — tutor.js script 누락?");
        return { refresh: () => {} };
    }

    const particlesConfig = {
        simName: "particles",
        sidebarSelector: "#adv-ai-sidebar",
        tabIds: ["1", "2", "3", "4", "free"],
        metaTabId: null,                 // 입자운동 메타 X
        autoQuestionTabIds: [],          // 자동 질문 X
        closeConfig: null,               // 대화 마무리 X
        reportEnabled: false,            // 보고서 X
        // 대화 파일 저장 — 사이드바 [💾 대화 저장 (.txt)] (2026-11-27). 보일·증기 압력과 같은 규칙:
        // 제목 = '<모듈 이름> — AI 튜터 대화 기록' (모듈 이름 = 페이지 제목), 파일 = <simName>_tutor_dialogue_<시각>.txt (페이지 particles.html 이름 —
        // 측정 CSV 의 옛 이름 advanced_pvnt_ 는 따르지 않음). 탭 제목(tabLabels)은 두지 않음 → tutor.js 기본 'Q1'~'Q4'·'자유 질문'
        transcriptTitle: "입자운동론 탐구 — AI 튜터 대화 기록",
        transcriptFilePrefix: "particles",
        getQuestionText:   (level, qid) => getAdvQuestionText(level, qid),  // 16 질문 차등 보존
        // 현재 실험 조건 + 기록된 측정점 블록을 매 호출 시스템 프롬프트 끝에 붙임 (factory 가 ctx 전달).
        // (이전: ctx 를 받지 않아 [현재 실험 조건] 이 API 에 전혀 전달되지 않았음)
        buildSystemPrompt: (level, qid, ctx) => ctx?.raw
            ? `${buildSystemPrompt(level, qid)}\n\n${ctx.raw}`
            : buildSystemPrompt(level, qid),
        buildDataContext:  ()             => ({ raw: buildContext() }),     // closure 안 함수
        onLevelDetect: (level) => {
            console.log(`[particles tutor] 학생 수준 자동 감지: ${level}`);
            const sel = document.getElementById("adv-ai-student-level");
            if (sel) sel.value = level;
        },
        domSelectors: {
            settingsToggle:    "#adv-btn-toggle-settings",
            settingsPanel:     "#adv-ai-settings-panel",
            levelSelect:       "#adv-ai-student-level",
            modelSelect:       "#adv-ai-model",
            questionSnippet:   "#adv-question-snippet",
            messagesList:      "#adv-messages-list",
            conversationEmpty: "#adv-conversation-empty",
            messageInput:      "#adv-message-input",
            btnSendMessage:    "#btn-send-message",
            endControls:       "#__particles_no_end_controls__",  // 부재
            // particles.html 사이드바에 사용량 표시 (#adv-tokens-used / #adv-cost-estimate) 가 있으므로 연결
            tokensUsed:        "#adv-tokens-used",
            costEstimate:      "#adv-cost-estimate",
        },
    };

    const particlesTutor = window.PchemTutorModule.createTutor(particlesConfig);
    if (!particlesTutor) {
        console.error("[particles tutor] createTutor 실패");
        return { refresh: () => {} };
    }
    window.PchemParticlesTutor = particlesTutor;
    particlesTutor.init();

    // 저장하지 않은 대화가 있으면 새로고침·페이지 이동 전에 브라우저 확인 창 (2026-11-27 — 보일·증기 압력과 같은 보호).
    // 대화만 본다: 입자운동 측정점은 [측정점 CSV 저장] 여부를 따로 세지 않음. 대화는 페이지에만 있어 새로고침하면 사라짐.
    window.addEventListener("beforeunload", (e) => {
        if (particlesTutor.hasUnsavedConversation()) {
            e.preventDefault();
            e.returnValue = "";
        }
    });

    // refreshTutor (main.js 측 외부 호출용) — 입자운동은 측정점 게이팅이 없어 탭이 상시 활성.
    // (이전 구현 updateTabAvailability(0) 은 호출되면 Q1~Q3 을 비활성화했음)
    return { refresh: () => {} };
}

// ============================================================
// Advanced-mode measurement panel — "PV / nT" ideal-gas verification.
// Independent from basic's createMeasurementPanel because the column set,
// record semantics (just snapshot current state), and plot series are
// different. Returns { getDatapoints } so the caller can expose the list
// to the AI tutor.
// ============================================================
function createAdvMeasurementPanel({ getAdvState, onChange }) {
    const ADV_GAS_LABELS = { He: "He", N2: "N₂", Ar: "Ar", CO2: "CO₂" };

    let datapoints = [];
    let nextId = 1;
    let showTheoryLine = true;

    const container = document.getElementById("adv-section-measurements");
    container.innerHTML = `
        <div id="adv-measurement-panel">
            <div class="section-head">
                <span class="section-title">측정 기록 · PV/nT 검증</span>
                <div class="section-actions">
                    <button id="adv-btn-export-pvnt" disabled>측정점 CSV 저장</button>
                    <button id="adv-btn-clear-pvnt" disabled>전체 삭제</button>
                </div>
            </div>
            <table id="adv-pvnt-table">
                <thead>
                    <tr>
                        <th>#</th>
                        <th>기체</th>
                        <th class="num-col">T (K)</th>
                        <th class="num-col">V (mL)</th>
                        <th class="num-col">N</th>
                        <th class="num-col">P (kPa)</th>
                        <th class="num-col">PV / nT</th>
                        <th></th>
                    </tr>
                </thead>
                <tbody id="adv-pvnt-tbody"></tbody>
            </table>
            <div id="adv-pvnt-summary" class="summary">측정점을 기록하세요</div>
        </div>
        <div id="adv-pvnt-plot-area">
            <div class="plot-toggles">
                <label><input type="checkbox" id="adv-toggle-theory" checked> 이론선 (평균값)</label>
            </div>
            <div id="adv-pvnt-plot-wrap"></div>
        </div>
    `;

    const tbodyEl   = document.getElementById("adv-pvnt-tbody");
    const summaryEl = document.getElementById("adv-pvnt-summary");
    const exportBtn = document.getElementById("adv-btn-export-pvnt");
    const clearBtn  = document.getElementById("adv-btn-clear-pvnt");
    const plotWrap  = document.getElementById("adv-pvnt-plot-wrap");

    document.getElementById("adv-toggle-theory").addEventListener("change", e => {
        showTheoryLine = e.target.checked;
        redrawPlot();
    });

    document.getElementById("adv-btn-record").addEventListener("click", () => {
        const s = getAdvState();
        // PV / (N · T). Units: kPa·mL / (particle·K). At baseline state
        // (P₀=101.3, V₀=50, N₀=300, T₀=298.15) this is ≈ 0.0566.
        const pvnt = (s.P_kPa * s.V_mL) / (s.particleCount * s.tempK);
        datapoints.push({
            id: nextId++,
            timestamp: Date.now(),
            gas: s.gas,
            tempK: s.tempK,
            V_mL: s.V_mL,
            N: s.particleCount,
            P_kPa: s.P_kPa,
            pvnt,
        });
        refresh();
    });

    clearBtn.addEventListener("click", () => {
        if (datapoints.length === 0) return;
        if (!window.confirm("모든 측정점을 삭제합니다. 계속?")) return;
        datapoints = [];
        nextId = 1;
        refresh();
    });

    exportBtn.addEventListener("click", exportCSV);

    function deletePoint(id) {
        datapoints = datapoints.filter(d => d.id !== id);
        refresh();
    }

    function refresh() {
        renderTable();
        renderSummary();
        redrawPlot();
        const hasData = datapoints.length > 0;
        exportBtn.disabled = !hasData;
        clearBtn.disabled = !hasData;
        if (onChange) onChange();
    }

    function renderTable() {
        if (datapoints.length === 0) {
            tbodyEl.innerHTML = `<tr><td colspan="8" style="color:#aaa; text-align:center; padding:16px">기록된 측정점이 없습니다</td></tr>`;
            return;
        }
        tbodyEl.innerHTML = datapoints.map(d => `
            <tr>
                <td class="num">${d.id}</td>
                <td>${ADV_GAS_LABELS[d.gas] || d.gas}</td>
                <td class="num">${d.tempK.toFixed(0)}</td>
                <td class="num">${d.V_mL.toFixed(0)}</td>
                <td class="num">${d.N}</td>
                <td class="num">${d.P_kPa.toFixed(1)}</td>
                <td class="num pvnt">${d.pvnt.toFixed(4)}</td>
                <td><button class="btn-delete" data-id="${d.id}" aria-label="삭제">×</button></td>
            </tr>
        `).join("");
        tbodyEl.querySelectorAll(".btn-delete").forEach(btn => {
            btn.addEventListener("click", () => deletePoint(parseInt(btn.dataset.id, 10)));
        });
    }

    function renderSummary() {
        const n = datapoints.length;
        if (n < 2) {
            summaryEl.innerHTML = n === 0
                ? "측정점을 기록하세요"
                : `측정점 <strong>1</strong>개 · 2개 이상 기록하면 편차가 계산됩니다`;
            return;
        }
        const vals = datapoints.map(d => d.pvnt);
        const mean = vals.reduce((s, v) => s + v, 0) / n;
        const maxDev = Math.max(...vals.map(v => Math.abs(v - mean))) / mean * 100;
        summaryEl.innerHTML = `
            측정점 <strong>${n}</strong>개 ·
            평균 PV/nT = <strong>${mean.toFixed(4)}</strong> ·
            최대 편차 <strong>${maxDev.toFixed(2)}%</strong>
        `;
    }

    function redrawPlot() {
        const W = 400, H = 260;
        const m = { l: 56, r: 12, t: 14, b: 30 };
        const plotW = W - m.l - m.r;
        const plotH = H - m.t - m.b;
        const n = datapoints.length;
        const vals = datapoints.map(d => d.pvnt);

        // y-axis runs 0 → mean·2 (or first-point·2 when n=1) so variations
        // around the ideal-gas constant show up small rather than filling
        // the panel. Flat-looking bars = "PV/nT is a constant" visually.
        const mean = n > 0 ? vals.reduce((s, v) => s + v, 0) / n : 0;
        const yHi = n === 0 ? 1 : (n === 1 ? vals[0] * 2 : mean * 2);
        const yLo = 0;

        const xBandW = plotW / Math.max(n, 1);
        const barW = Math.min(36, xBandW * 0.7);
        const xCenter = (i) => m.l + (i - 0.5) * xBandW;
        const yPos = (v) => m.t + ((yHi - v) / (yHi - yLo)) * plotH;

        let svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;

        // y-axis gridlines + tick labels (0 / ½mean / mean / 1½mean / 2mean).
        for (let i = 0; i <= 4; i++) {
            const v = yLo + (yHi - yLo) * (i / 4);
            const py = yPos(v);
            svg += `<line x1="${m.l}" y1="${py}" x2="${m.l + plotW}" y2="${py}" stroke="#eee"/>`;
            svg += `<text x="${m.l - 6}" y="${py + 3}" text-anchor="end" font-size="9" fill="#888">${v.toFixed(3)}</text>`;
        }
        // axis lines
        svg += `<line x1="${m.l}" y1="${m.t}" x2="${m.l}" y2="${m.t + plotH}" stroke="#bbb"/>`;
        svg += `<line x1="${m.l}" y1="${m.t + plotH}" x2="${m.l + plotW}" y2="${m.t + plotH}" stroke="#bbb"/>`;

        // x-axis tick labels (measurement numbers; thin when many).
        const xStep = n <= 10 ? 1 : Math.ceil(n / 10);
        for (let i = 1; i <= n; i++) {
            if (i % xStep !== 0 && i !== n && i !== 1) continue;
            svg += `<text x="${xCenter(i)}" y="${m.t + plotH + 14}" text-anchor="middle" font-size="9" fill="#888">${i}</text>`;
        }
        svg += `<text x="${m.l + plotW / 2}" y="${H - 4}" text-anchor="middle" font-size="10" fill="#666">측정 번호</text>`;
        svg += `<text x="14" y="${m.t + plotH / 2}" text-anchor="middle" font-size="10" fill="#666" transform="rotate(-90 14 ${m.t + plotH / 2})">PV / nT</text>`;

        if (n === 0) {
            svg += `<text x="${m.l + plotW / 2}" y="${m.t + plotH / 2}" text-anchor="middle" font-size="11" fill="#bbb">[기록] 버튼으로 측정점을 추가하세요</text></svg>`;
            plotWrap.innerHTML = svg;
            return;
        }

        // Bars — drawn before the theory line so the line sits on top.
        datapoints.forEach((dp, i) => {
            const cx = xCenter(i + 1);
            const yTop = yPos(dp.pvnt);
            const h = (m.t + plotH) - yTop;
            svg += `<rect x="${cx - barW / 2}" y="${yTop}" width="${barW}" height="${h}" fill="#4a8ed8" stroke="#2a6cb8" stroke-width="1"/>`;
        });

        // Theory line = mean across points (horizontal, dashed red).
        if (showTheoryLine && n >= 1) {
            const py = yPos(mean);
            svg += `<line x1="${m.l}" y1="${py}" x2="${m.l + plotW}" y2="${py}" stroke="#c04040" stroke-width="1.2" stroke-dasharray="4,3"/>`;
            svg += `<text x="${m.l + plotW - 4}" y="${py - 4}" text-anchor="end" font-size="9" fill="#c04040">평균 ${mean.toFixed(3)}</text>`;
        }

        svg += `</svg>`;
        plotWrap.innerHTML = svg;
    }

    function exportCSV() {
        if (datapoints.length === 0) return;
        const headers = ["번호", "기체", "온도_K", "부피_mL", "입자수", "압력_kPa", "PV_nT"];
        const rows = datapoints.map(d => [
            d.id,
            ADV_GAS_LABELS[d.gas] || d.gas,
            d.tempK.toFixed(2),
            d.V_mL.toFixed(2),
            d.N,
            d.P_kPa.toFixed(2),
            d.pvnt.toFixed(6),
        ]);
        const filename = `advanced_pvnt_${formatTimestampForFilename(new Date())}.csv`;
        downloadCSV(filename, headers, rows);
    }

    refresh();
    return { getDatapoints: () => datapoints.slice() };
}
