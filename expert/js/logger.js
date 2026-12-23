// Continuous log and measurement point log - CSV export

function downloadCSV(filename, headerArr, rowsArr) {
    const BOM = "﻿";
    // 칸에 쉼표·따옴표·줄바꿈이 있으면 "…" 로 감쌈 (RFC 4180 — 지금 측정 데이터에는 그런 칸이 없어 결과는 같음, 열 밀림 방어).
    // null·undefined 는 빈 칸 (예전 Array.join 과 같게). 2026-11-27
    const cell = (v) => (v === null || v === undefined) ? "" : csvEscape(v);
    const lines = [headerArr.map(cell).join(",")];
    for (const row of rowsArr) {
        lines.push(row.map(cell).join(","));
    }
    const content = BOM + lines.join("\n");
    const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // 바로 해제하면 일부 브라우저(Safari 등)에서 내려받기가 취소될 수 있어 조금 뒤에 해제 (tutor.js 대화 저장과 같은 방식, 2026-11-27)
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatTimestampForFilename(date) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_` +
           `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
}

function csvEscape(val) {
    const str = String(val);
    if (/[",\n\r]/.test(str)) {
        return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
}

function downloadRawCSV(filename, content) {
    const BOM = "﻿";
    const blob = new Blob([BOM + content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // 바로 해제하면 일부 브라우저(Safari 등)에서 내려받기가 취소될 수 있어 조금 뒤에 해제 (tutor.js 대화 저장과 같은 방식, 2026-11-27)
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
