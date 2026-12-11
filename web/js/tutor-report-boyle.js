// =============================================================
// tutor-report-boyle.js — 보일 탐구 보고서 docx 생성 (Phase 5.7 트랙 6-a-1)
// =============================================================
//
// 옛 `web/js/ai-tutor.js generateReport` (~272줄) 의 docx 조립 + AI prompt 분리 (옛 함수는 2026-11-27 구조 정리 5단계에서 삭제).
// createTutor(config) 의 reportConfig.generateAndDownload callback 으로 등록 (a-2).
//
// 본 파일 = 함수 작성만. 보일 페이지 적용은 (a-2) 별 turn (boyle.html script
// 추가 + ai-tutor.js DOMContentLoaded 변경).
//
// 의존성:
//   - docx 라이브러리 (boyle.html script 로드 — 2026-11-27 부터 web/vendor/docx@8.5.0, 그 전 CDN unpkg)
//   - window.PchemTutorModule.tutorCallAnthropic (tutor.js)
//   - window.PchemTutor.getDatapoints / getApiKey / getModel
//
// 시그니처:
//   generateBoyleReport(ctx, conversations, helpers) => Promise<void>
//   - ctx: { dataSource, tempC, tempK, N, meanPV, maxDev, points: [{num,P,V,PV,...}] }
//   - conversations: { 1: {messages:[...]}, 2: ..., 3: ..., 4: ..., free: ... }
//   - helpers.addTokens: createTutor 의 addTokens — 보고서 토큰을 튜터 합계(화면 사용량·비용 경고·대화 파일 머리말)에 넣음.
//     합계는 createTutor 한 곳 (2026-11-27 까지는 ui.js 화면 합계 PchemTutor.addTokens 가 따로 있었음). 없으면 집계하지 않음.
//   - 다운로드 자동 실행 (a.click() 패턴)
//   - 에러 시 alert + return (throw X)
//   - 생성 중 버튼 표시('⏳ 보고서 생성 중…')는 ai-tutor.js runReportWithProgress 가 맡음

async function generateBoyleReport(ctx, conversations, helpers = {}) {
    if (typeof docx === "undefined") {
        alert("⚠️ 보고서 파일(.docx)을 만드는 프로그램을 불러오지 못했습니다. 측정점과 대화를 먼저 저장한 뒤 페이지를 새로고침하고 다시 시도하세요.");
        return;
    }
    if (typeof window.PchemTutorModule === "undefined") {
        alert("⚠️ AI 튜터 프로그램을 불러오지 못했습니다. 측정점을 먼저 저장한 뒤 페이지를 새로고침하고 다시 시도하세요.");
        return;
    }

    const T = window.PchemTutor;
    const { tutorCallAnthropic, tutorFormatApiError } = window.PchemTutorModule;
    const addTokens = (typeof helpers?.addTokens === "function") ? helpers.addTokens : () => {};

    // === 1. AI prompt — markdown 보고서 본문 생성 ===
    const datapoints = T?.getDatapoints ? T.getDatapoints() : [];

    // 옛 ai-tutor.js getConversationSummary 패턴 — visible messages 만 (closing 요약 포함, 옛 함수는 구조 정리 5단계에서 삭제)
    function getConvSummary() {
        const out = {};
        for (const [qid, conv] of Object.entries(conversations)) {
            out[qid] = (conv.messages || [])
                // 오류 말풍선·앱 알림(학생 수준 변경 등)은 학생·튜터 발화가 아니므로 보고서 근거에서 제외
                .filter(m => !m.isPromptInternal && !m.isError && !m.isNotice)
                .map(m => ({ role: m.role, content: m.content }));
        }
        return out;
    }
    const convSummary = getConvSummary();

    const LABELS = { "1": "Q1", "2": "Q2", "3": "Q3", "4": "Q4", "free": "자유 질문" };
    let convText = "";
    for (const [qid, msgs] of Object.entries(convSummary)) {
        convText += `\n[${LABELS[qid] || qid} 대화]\n`;
        msgs.forEach(m => {
            convText += `${m.role === "user" ? "학생" : "AI 튜터"}: ${m.content}\n`;
        });
    }
    const pointsText = (ctx.points || []).map(p =>
        `  ${p.num}번: P=${p.P}kPa, V=${p.V}mL, P·V=${p.PV}`
    ).join("\n");

    const systemPrompt = `당신은 학생의 과학 탐구 보고서 작성을 돕는 도우미입니다.
학생의 실험 데이터와 AI 튜터와의 탐구 대화를 바탕으로 탐구 보고서 초안을 작성하세요.

반드시 아래 ## 헤딩 형식 그대로 사용하세요:
## 1. 탐구 제목
## 2. 탐구 목표
## 3. 실험 조건
## 4. 데이터 분석
## 5. 결론
## 6. 더 탐구하고 싶은 것

원칙:
- 섹션 4 앞에는 [표와 그래프 자동 삽입] 이라는 텍스트를 출력하지 마세요. 표와 그래프는 코드가 자동으로 삽입합니다.
- 학생이 대화에서 직접 말한 표현을 최대한 인용하세요.
- 5·6절에는 학생이 대화에서 직접 말한 생각과 측정 숫자만 학생 표현으로 옮기세요. 학생이 말하지 않은 결론이나 설명은 쓰지 말고, 그 자리는 '(학생이 직접 작성)'으로 비워 두세요.
- 맥락의 통계값(평균 P·V, 평균 P·V 대비 최대 편차)의 뜻을 바꿔 쓰지 마세요.
- 각 섹션 100자 내외로 간결하게.
- 한국어로 작성하세요.`;

    const userPrompt = `[실험 데이터]
[데이터 소스] ${ctx.dataSource}
온도: ${ctx.tempMeasured === false ? "재지 않음 (실온 — 실험하는 동안 일정하다고 가정)" : `${ctx.tempC}°C (${ctx.tempK}K)`}
측정점: ${ctx.N}개
평균 P·V: ${ctx.meanPV} kPa·mL
평균 P·V 대비 최대 편차: ${ctx.maxDev}%

측정점 상세:
${pointsText}
${convText}
위 데이터와 탐구 대화를 바탕으로 탐구 보고서 초안을 작성해주세요.`;

    let reportText = "";
    try {
        // 6 섹션 × 100자 내외 (한국어) — 1024 토큰이면 마지막 섹션이 잘릴 수 있어 2048
        const result = await tutorCallAnthropic({
            apiKey: T.getApiKey(),
            model: T.getModel(),
            systemPrompt,
            messages: [{ role: "user", content: userPrompt }],
            maxTokens: 2048,
            timeoutMs: 120000,
        });
        addTokens(result.inputTokens, result.outputTokens, result.model);
        if (result.stopReason === "refusal") {
            alert("⚠️ 보고서 생성 실패: 이 요청에는 답할 수 없어요. 실험 안전이나 고민이 있으면 선생님께 말씀드리세요.");
            return;
        }
        if (!String(result.content || "").trim()) {
            alert("⚠️ 보고서 생성 실패: AI 응답이 비어 있습니다. 잠시 후 다시 시도하세요.");
            return;
        }
        reportText = result.content;
        if (result.stopReason === "max_tokens") {
            reportText += "\n\n(※ 응답 길이 제한으로 보고서 일부가 잘렸을 수 있습니다.)";
        }
    } catch (e) {
        // API 오류는 튜터와 같은 한국어 안내 + 원문 (크레딧·키·모델·사용 한도·혼잡 구분)
        // tutor.js tutorDescribeCallError — 튜터 대화와 같은 문장 (다음에 할 일 포함). 없으면 아래 짧은 문장
        const msg = typeof tutorDescribeCallError === "function"
            ? tutorDescribeCallError(e)
            : e.type === "no_key"
                ? "API 키가 설정되지 않았습니다. 🏠 홈 페이지에서 먼저 입력해주세요."
                : e.type === "timeout"
                    ? "응답 시간이 초과되었습니다. 잠시 후 다시 시도해주세요."
                    : e.type === "api_error"
                        ? (typeof tutorFormatApiError === "function"
                            ? tutorFormatApiError(e.status, e.err?.error?.message, e.err?.error)
                            : `API 오류 (HTTP ${e.status})`)
                        : "네트워크 오류가 발생했습니다. 인터넷 연결을 확인하세요.";
        alert("⚠️ 보고서 생성 실패: " + msg);
        return;
    }

    // === 2. docx 조립 ===

    async function svgToPngArrayBuffer(svgEl) {
        return new Promise((resolve) => {
            try {
                const bb = svgEl.getBoundingClientRect();
                const w = Math.max(bb.width || 400, 100);
                const h = Math.max(bb.height || 200, 100);
                const svgData = new XMLSerializer().serializeToString(svgEl);
                const svgBlob = new Blob([svgData], { type: "image/svg+xml;charset=utf-8" });
                const url = URL.createObjectURL(svgBlob);
                const img = new Image();
                img.onload = () => {
                    const canvas = document.createElement("canvas");
                    canvas.width = w * 2;
                    canvas.height = h * 2;
                    const c = canvas.getContext("2d");
                    c.fillStyle = "#ffffff";
                    c.fillRect(0, 0, canvas.width, canvas.height);
                    c.scale(2, 2);
                    c.drawImage(img, 0, 0, w, h);
                    URL.revokeObjectURL(url);
                    canvas.toBlob(blob => {
                        if (!blob) { resolve(null); return; }
                        const fr = new FileReader();
                        fr.onload = () => resolve(fr.result);
                        fr.onerror = () => resolve(null);
                        fr.readAsArrayBuffer(blob);
                    }, "image/png");
                };
                img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
                img.src = url;
            } catch (err) { resolve(null); }
        });
    }

    const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
            ImageRun, HeadingLevel, AlignmentType, WidthType } = docx;

    function parseSections(text) {
        const map = {};
        const lines = text.split("\n");
        let current = null;
        let buf = [];
        const flush = () => { if (current) map[current] = buf.join("\n").trim(); };
        for (const line of lines) {
            const m = line.match(/^##\s+(\d+)\.\s+/);
            if (m) { flush(); current = m[1]; buf = []; }
            else if (current) { buf.push(line); }
        }
        flush();
        return map;
    }

    function textToParas(text) {
        const out = [];
        if (!text) return out;
        for (const line of text.split("\n")) {
            if (line.trim()) {
                out.push(new Paragraph({
                    children: [new TextRun({ text: line })],
                }));
            } else {
                out.push(new Paragraph(""));
            }
        }
        return out;
    }

    const sections = parseSections(reportText);
    const docChildren = [];

    docChildren.push(new Paragraph({
        text: "탐구 보고서",
        heading: HeadingLevel.HEADING_1,
        alignment: AlignmentType.CENTER,
    }));
    docChildren.push(new Paragraph({
        children: [new TextRun({
            text: `작성 일시: ${new Date().toLocaleString("ko-KR")}`,
            size: 18, color: "888888",
        })],
        alignment: AlignmentType.CENTER,
    }));
    // AI 초안임을 문서 첫머리에 밝힌다 — 학생이 자기 말로 고쳐 쓰고 AI 도움을 밝히도록 (docs/18 §3.3)
    docChildren.push(new Paragraph({
        children: [new TextRun({
            text: "※ AI가 만든 초안입니다. 제출하기 전에 자기 말로 고쳐 쓰고, '(학생이 직접 작성)' 칸을 채우고, AI 도움을 받은 부분은 선생님이 안내한 방식대로 밝히세요.",
            size: 18, color: "B45309",
        })],
    }));
    docChildren.push(new Paragraph(""));

    // §1-3 from AI (탐구 제목 / 탐구 목표 / 실험 조건)
    const aiLeadSections = [
        { num: "1", title: "1. 탐구 제목" },
        { num: "2", title: "2. 탐구 목표" },
        { num: "3", title: "3. 실험 조건" },
    ];
    for (const s of aiLeadSections) {
        docChildren.push(new Paragraph({
            text: s.title,
            heading: HeadingLevel.HEADING_2,
        }));
        docChildren.push(...textToParas(sections[s.num] || ""));
    }

    // §4 실험 결과 (code-inserted: measurement table + chart images)
    docChildren.push(new Paragraph({
        text: "4. 실험 결과",
        heading: HeadingLevel.HEADING_2,
    }));
    if (datapoints.length > 0) {
        const headers = ["#", "P (kPa)", "V (mL)", "P·V", "v̄ (px/s)", "충돌/s"];
        const headerRow = new TableRow({
            children: headers.map(h => new TableCell({
                children: [new Paragraph({
                    children: [new TextRun({ text: h, bold: true })],
                    alignment: AlignmentType.CENTER,
                })],
            })),
        });
        // '#' = 화면 측정점 표·AI 본문('n번')과 같은 측정점 번호 (행을 지워도 다시 매기지 않음)
        const dataRows = datapoints.map((d, i) => new TableRow({
            children: [
                String(d.id ?? i + 1),
                d.P.toFixed(1),
                d.V.toFixed(1),
                d.PV.toFixed(1),
                d.avgSpeed != null ? String(d.avgSpeed) : "—",
                d.collisions != null ? String(d.collisions) : "—",
            ].map(v => new TableCell({
                children: [new Paragraph({
                    children: [new TextRun({ text: v })],
                    alignment: AlignmentType.CENTER,
                })],
            })),
        }));
        docChildren.push(new Table({
            rows: [headerRow, ...dataRows],
            width: { size: 100, type: WidthType.PERCENTAGE },
        }));
        docChildren.push(new Paragraph(""));
    }
    const svgEls = document.querySelectorAll(".chart-wrap svg");
    for (const svg of svgEls) {
        const ab = await svgToPngArrayBuffer(svg);
        if (!ab) continue;
        docChildren.push(new Paragraph({
            children: [new ImageRun({
                data: ab,
                transformation: { width: 320, height: 160 },
            })],
            alignment: AlignmentType.CENTER,
        }));
        docChildren.push(new Paragraph(""));
    }

    // §5-7 remapped from AI's §4-6 (데이터 분석 / 결론 / 더 탐구하고 싶은 것)
    const aiTailSections = [
        { title: "5. 데이터 분석", srcIdx: "4" },
        { title: "6. 결론", srcIdx: "5" },
        { title: "7. 더 탐구하고 싶은 것", srcIdx: "6" },
    ];
    for (const s of aiTailSections) {
        docChildren.push(new Paragraph({
            text: s.title,
            heading: HeadingLevel.HEADING_2,
        }));
        docChildren.push(...textToParas(sections[s.srcIdx] || ""));
    }

    // §8 반성 (code-inserted guidance)
    docChildren.push(new Paragraph({
        text: "8. 반성",
        heading: HeadingLevel.HEADING_2,
    }));
    docChildren.push(new Paragraph({
        children: [new TextRun({
            text: "이 실험 결과로부터 알게 된 것, 생각이 변한 것 등을 자유롭게 써보세요.",
            italics: true,
            color: "AAAAAA",
        })],
    }));

    try {
        const doc = new Document({ sections: [{ children: docChildren }] });
        const blob = await Packer.toBlob(doc);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        // 파일 이름 날짜는 현지 시각 — toISOString() 은 UTC 라 한국 시각 00–09시에 만들면 전날 날짜가 붙었음 (2026-11-27)
        const now = new Date();
        const pad2 = (n) => String(n).padStart(2, "0");
        a.download = `탐구보고서_${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}.docx`;
        a.click();
        // 바로 해제하면 일부 브라우저(Safari 등)에서 내려받기가 취소될 수 있어 조금 뒤에 해제 (2026-11-27)
        const href = a.href;
        setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (err) {
        alert("⚠️ 보고서 파일(.docx)을 만드는 중 오류가 났습니다. 다시 시도해도 같으면 [💾 대화 저장]으로 대화를 남겨 두세요. (" + err.message + ")");
    }
}

// 전역 노출
if (typeof window !== "undefined") {
    window.PchemBoyleReport = { generateBoyleReport };
}
