// =============================================================
// particles-app.js — 입자운동론(심화 모드) 페이지 초기화 initAdvancedMode (실린더 입자 시뮬레이션·입자 추적·속력 분포 히스토그램·조절 막대)
//   2026-11-27 구조 정리 8단계: main.js 47–541행(8c36733)을 한 글자도 바꾸지 않고 옮김
//   (아래 주석의 'createAdvInfoPanel / updateAdvInfoPanel from ui.js' 는 옮기기 전 위치 — 이제 particles-ui.js).
// =============================================================
// 제공 (최상위 전역):
//   function initAdvancedMode(params) — main.js 디스패처가 data-page="particles" 일 때 config/params.json 내용으로 부름
//   const ADV_PX_PER_ML · ADV_V0_ML · ADV_INITIAL_PARTICLES · ADV_INITIAL_CELSIUS · ADV_TEMP_MIN · ADV_TEMP_MAX ·
//     ADV_REFERENCE_TEMP_K · ADV_REFERENCE_GAS_MASS · ADV_GAS_MASSES · ADV_HIST_CANVAS_W · ADV_HIST_CANVAS_H · ADV_HIST_X ·
//     ADV_HIST_Y · ADV_HIST_W · ADV_HIST_H · ADV_HIST_BINS · ADV_SIGMA_MAX · ADV_V_MAX_X · ADV_BIN_WIDTH · ADV_HIST_Y_HEADROOM
//     — 이 파일 안(initAdvancedMode)에서만 씀
// 기댐:
//   최상위 실행 때 (먼저 로드돼 있어야 함): simulation.js DEFAULT_SPEED_SCALE (ADV_SIGMA_MAX) ·
//     renderer.js HIST_CANVAS_WIDTH · HIST_CANVAS_HEIGHT (ADV_HIST_CANVAS_W/H)
//   initAdvancedMode 실행 때 (DOMContentLoaded — defer 스크립트 모두 실행 뒤):
//     simulation.js   Box · ParticleSystem · BOX_INITIAL_X · BOX_INITIAL_Y · BOX_INITIAL_HEIGHT · DEFAULT_SPEED_SCALE · DT_CAP
//     renderer.js     SIM_CANVAS_WIDTH · SIM_CANVAS_HEIGHT · drawCylinderShell · drawPiston · drawParticlesHSB · Flash
//     particles-ui.js createAdvInfoPanel · updateAdvInfoPanel · createAdvMeasurementPanel · createAdvAiTutor
//     ui.js           kPaToAtm · particlesToMmol (공통 도우미 묶음이라 ui.js 에 남김)
//     main.js         speedMultiplier · isPaused (p5 그리기 콜백) · initPlaybackControls (끝에서 부름) — 보일과 공통이라 main.js 에 남김
//     vendor p5       new p5(…) ×3 (시뮬레이션·입자 추적·히스토그램 캔버스)
//   돌턴·보일·증기 압력 파일은 쓰지 않음
// 로드 순서 (particles.html, defer): p5 → simulation.js → renderer.js → protocol.js → serial.js → logger.js → tutor.js → ui.js →
//   particles-ui.js → particles-app.js → main.js

// ============================================================
// Advanced mode — mirrors basic mode's layout and reuses its drawing
// primitives (drawCylinderShell / drawPiston / drawParticlesHSB from
// renderer.js, createAdvInfoPanel / updateAdvInfoPanel from ui.js).
// Histogram math is rewritten per spec with FIXED x-range and y-scale.
// ============================================================

// Canvas / box geometry — matches basic (SIM_CANVAS_WIDTH etc. live in renderer.js).
const ADV_PX_PER_ML = 9;             // V=80 mL → 720 px wide; fits CYLINDER_RIGHT=810.
const ADV_V0_ML = 50;
const ADV_INITIAL_PARTICLES = 300;
const ADV_INITIAL_CELSIUS = 25;
const ADV_TEMP_MIN = -100;
const ADV_TEMP_MAX = 500;
const ADV_REFERENCE_TEMP_K = 298.15;
const ADV_REFERENCE_GAS_MASS = 28;   // N₂ — matches DEFAULT_SPEED_SCALE baseline.
const ADV_GAS_MASSES = { He: 4, N2: 28, Ar: 40, CO2: 44 };

// Histogram layout — matches basic mode (HIST_CANVAS_WIDTH/HEIGHT = 560/260)
// so the histogram area + info panel can sit side-by-side in a flex row
// inside the advanced-mode main container (which is already narrowed by the
// 380px AI sidebar).
const ADV_HIST_CANVAS_W = HIST_CANVAS_WIDTH;   // 560
const ADV_HIST_CANVAS_H = HIST_CANVAS_HEIGHT;  // 260
const ADV_HIST_X = 36;                         // left margin for y-axis count labels
const ADV_HIST_Y = 5;
const ADV_HIST_W = ADV_HIST_CANVAS_W - ADV_HIST_X - 5;     // 519
const ADV_HIST_H = ADV_HIST_CANVAS_H - ADV_HIST_Y - 10;    // 245
const ADV_HIST_BINS = 40;

// Histogram axes are BOTH fixed so temperature / gas changes read as the
// distribution moving and spreading, not as the plot rescaling around it.
//
//   x-axis: 0 → 4·σ_max, where σ_max is the fastest reachable state
//           (He at ADV_TEMP_MAX). 4σ captures the full tail.
//   y-axis: probability density / (theoretical peak at current σ).
//           The theoretical peak of 2-D Maxwell-Boltzmann is (1/σ)·e^(-0.5)
//           at v=σ, so this ratio is always 1 at the peak regardless of
//           state. Bars fluctuate around the curve; the curve itself never
//           moves vertically.
const ADV_SIGMA_MAX = DEFAULT_SPEED_SCALE
    * Math.sqrt(ADV_REFERENCE_GAS_MASS / ADV_GAS_MASSES.He)
    * Math.sqrt((ADV_TEMP_MAX + 273.15) / ADV_REFERENCE_TEMP_K);
const ADV_V_MAX_X = 5.5 * ADV_SIGMA_MAX;
const ADV_BIN_WIDTH = ADV_V_MAX_X / ADV_HIST_BINS;
const ADV_HIST_Y_HEADROOM = 1.2;   // bars above the theoretical peak get 20% room

function initAdvancedMode(params) {
    const P0 = params.initial_pressure_kPa;

    // Color scale — pinned to the INITIAL state (N₂ at 25 °C), same convention
    // as basic mode's `vMaxColor = initialAvgSpeed × v_max_color_factor`.
    // This makes heating/lighter gases read as "redder particles" visually,
    // the same feedback the basic tab gives when the student raises T.
    const ADV_VMAX_COLOR =
        DEFAULT_SPEED_SCALE * Math.sqrt(2) * params.v_max_color_factor;

    let currentGasMass = ADV_GAS_MASSES.N2;
    let currentTempK = ADV_INITIAL_CELSIUS + 273.15;
    const currentSpeedScale = () =>
        DEFAULT_SPEED_SCALE
        * Math.sqrt(currentTempK / ADV_REFERENCE_TEMP_K)
        * Math.sqrt(ADV_REFERENCE_GAS_MASS / currentGasMass);
    const theoreticalSpeed = () => currentSpeedScale() * Math.sqrt(2);
    // 상대 분자 질량 (N₂ = 1). 시뮬 입자 질량은 1 이고 속도만 √(M_ref/M) 로 조정되므로,
    // 운동에너지는 m_rel 을 곱해야 같은 온도에서 기체 종류와 무관해진다 (에너지 등분배).
    // (이전: m=1 로 계산 → 25 °C 에서 He 의 KE 가 N₂ 의 7 배로 표시되는 오개념 유발)
    const massRel = () => currentGasMass / ADV_REFERENCE_GAS_MASS;
    const theoreticalKE = () => {
        const s = currentSpeedScale();
        return 0.5 * massRel() * 2 * s * s;  // <v²> = 2σ² for 2-D MB → KE = m_rel·σ² (기체 무관)
    };

    const box = new Box(BOX_INITIAL_X, BOX_INITIAL_Y, ADV_V0_ML * ADV_PX_PER_ML, BOX_INITIAL_HEIGHT);
    // `system` is reassigned on particle-count changes; p5 closures read the
    // latest value each frame because they reference the outer `let` by name.
    let system = new ParticleSystem(ADV_INITIAL_PARTICLES, box, currentSpeedScale(), 0);

    // --- DOM refs ---
    const volSlider    = document.getElementById("adv-volume-slider");
    const volValue     = document.getElementById("adv-volume-value");
    const pressValue   = document.getElementById("adv-pressure-value");
    const partSlider   = document.getElementById("adv-particle-slider");
    const partValue    = document.getElementById("adv-particle-value");
    const gasSelect    = document.getElementById("adv-gas-select");
    const tempInput    = document.getElementById("adv-temp-custom-input");
    const tempSetBtn   = document.getElementById("adv-btn-temp-set");
    const tempCelEl    = document.getElementById("adv-temp-current-celsius");
    const tempKelEl    = document.getElementById("adv-temp-current-kelvin");
    const tempPresets  = document.querySelectorAll(".adv-temp-presets button");

    createAdvInfoPanel();

    // Snapshot of the current advanced-mode state. Used by both the
    // measurement panel (for a new row) and the AI tutor (for context).
    const getAdvState = () => {
        const V = parseFloat(volSlider.value);
        return {
            V_mL: V,
            P_kPa: computeAdvPressure(),
            tempK: currentTempK,
            particleCount: system.getParticles().length,
            gas: gasSelect.value,
            avgSpeed: system.getAverageSpeed(),
        };
    };

    // Measurement panel (PV/nT verification table + chart).
    const measPanel = createAdvMeasurementPanel({ getAdvState });

    // AI tutor sidebar — shares API key/level/model via sessionStorage with basic.
    // Datapoints are piped in so the tutor can reference recorded measurements
    // once the student has logged at least two points.
    const advTutor = createAdvAiTutor({
        getAdvState: () => {
            return {
                ...getAdvState(),
                datapoints: measPanel.getDatapoints(),
            };
        },
    });

    // Histogram header — prepended before p5 mounts so it sits above the canvas.
    const histHeader = document.createElement("div");
    histHeader.className = "adv-hist-header";
    histHeader.innerHTML = `실입자 수: <strong id="adv-hist-n">${ADV_INITIAL_PARTICLES}</strong>개`;
    document.getElementById("adv-histogram-area").appendChild(histHeader);
    const histNEl = document.getElementById("adv-hist-n");

    // --- Control handlers ---
    // Ideal-gas pressure: P = P₀ · (V₀/V) · (T/T₀) · (N/N₀).
    // N₀ = ADV_INITIAL_PARTICLES so the reference state (V₀, T₀, N₀, N₂)
    // reads P₀ exactly. Changing any of V / T / N is reflected immediately.
    function computeAdvPressure() {
        const V = parseFloat(volSlider.value);
        const N = parseInt(partSlider.value, 10);
        return P0
            * (ADV_V0_ML / V)
            * (currentTempK / ADV_REFERENCE_TEMP_K)
            * (N / ADV_INITIAL_PARTICLES);
    }
    function updatePressureReadout() {
        const pKpa = computeAdvPressure();
        const pAtm = kPaToAtm(pKpa);
        pressValue.textContent = `${pKpa.toFixed(1)} kPa (${pAtm.toFixed(2)} atm)`;
    }

    function applyVolume(V_mL) {
        box.targetWidth = V_mL * ADV_PX_PER_ML;
        volValue.textContent = `${V_mL.toFixed(0)} mL`;
        updatePressureReadout();
    }
    volSlider.addEventListener("input", () => applyVolume(parseFloat(volSlider.value)));
    applyVolume(ADV_V0_ML);

    partSlider.addEventListener("input", () => {
        const n = parseInt(partSlider.value, 10);
        const mmol = particlesToMmol(n);
        partValue.textContent = `${n}개 (${mmol.toFixed(2)} mmol)`;
        histNEl.textContent = n;
        // Rebuild instead of calling a setParticleCount method — keeps
        // simulation.js untouched and gets a correct, fresh MB draw.
        system = new ParticleSystem(n, box, currentSpeedScale(), 0);
        updatePressureReadout();
    });

    // Phase 5.5: 가스 비교 — 변경 직전 스냅샷 + 평균속도 비율 표시 (Graham 법칙 직관 학습)
    let prevGasSnapshot = null;
    const gasComparisonEl = document.createElement("div");
    gasComparisonEl.id = "adv-gas-comparison";
    gasComparisonEl.style.cssText = "margin-top:8px;padding:6px 10px;background:#f3f4f6;border-radius:4px;font-size:0.85em;color:#374151;display:none;";
    gasSelect.parentElement?.appendChild(gasComparisonEl);

    gasSelect.addEventListener("change", () => {
        const oldScale = currentSpeedScale();
        const oldGas = Object.keys(ADV_GAS_MASSES).find(k => ADV_GAS_MASSES[k] === currentGasMass) || "?";
        const oldAvgSpeed = system.getAverageSpeed();
        const oldM = currentGasMass;

        currentGasMass = ADV_GAS_MASSES[gasSelect.value];
        system.scaleVelocities(currentSpeedScale() / oldScale);

        const newGas = gasSelect.value;
        const newM = currentGasMass;
        const newAvgSpeed = system.getAverageSpeed();
        prevGasSnapshot = { gas: oldGas, avgSpeed: oldAvgSpeed, M: oldM };

        // Graham 법칙 — v̄_new / v̄_old = √(M_old / M_new)
        const expectedRatio = Math.sqrt(oldM / newM);
        const actualRatio = oldAvgSpeed > 0 ? newAvgSpeed / oldAvgSpeed : 0;
        gasComparisonEl.style.display = "block";
        gasComparisonEl.innerHTML =
            `<strong>가스 비교 (Graham)</strong>: ${oldGas} (M=${oldM}) → ${newGas} (M=${newM})<br>` +
            `v̄ 비율 측정 = ${actualRatio.toFixed(3)} · 이론 √(${oldM}/${newM}) = ${expectedRatio.toFixed(3)}`;
    });

    function applyTemperature(celsius) {
        const oldScale = currentSpeedScale();
        currentTempK = celsius + 273.15;
        system.scaleVelocities(currentSpeedScale() / oldScale);
        tempCelEl.textContent = celsius.toFixed(0);
        tempKelEl.textContent = currentTempK.toFixed(0);
        tempPresets.forEach(btn => {
            btn.classList.toggle("active", Math.abs(parseFloat(btn.dataset.celsius) - celsius) < 0.5);
        });
        updatePressureReadout();
    }
    tempPresets.forEach(btn => {
        btn.addEventListener("click", () => applyTemperature(parseFloat(btn.dataset.celsius)));
    });

    function validateTempInput() {
        const val = parseFloat(tempInput.value);
        const empty = tempInput.value === "";
        const valid = !isNaN(val) && val >= ADV_TEMP_MIN && val <= ADV_TEMP_MAX;
        tempInput.classList.toggle("invalid", !empty && !valid);
        tempSetBtn.disabled = !valid;
        return valid ? val : null;
    }
    tempInput.addEventListener("input", validateTempInput);
    tempInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            const val = validateTempInput();
            if (val !== null) tempSetBtn.click();
        }
    });
    tempSetBtn.addEventListener("click", () => {
        const val = validateTempInput();
        if (val === null) return;
        applyTemperature(val);
        tempInput.value = "";
        validateTempInput();
    });

    // Main uses basic-mode native resolution (1000×360). Tracker uses a
    // smaller native canvas and p.scale to shrink drawing — same pattern as
    // basic renders, just with an extra scale factor. No canvas.style() or
    // CSS width:100%/height:auto — those caused the rendering issues.
    const ADV_TRACKER_CANVAS_W = 400;
    const ADV_TRACKER_CANVAS_H = 144;                // preserves 1000:360 aspect
    const ADV_TRACKER_SCALE = ADV_TRACKER_CANVAS_W / SIM_CANVAS_WIDTH;  // 0.4
    const ADV_TRAIL_LEN = 45;

    let hitsAccumulator = 0;
    let advSimTime = 0;      // 실제 적용된 시뮬 시간 (충돌/s 분모 — 기본 모드와 동일 방식)
    let advFlashes = [];

    // Main sim sketch — pattern mirrors basic renderer's simSketch exactly.
    const simSketch = (p) => {
        p.setup = () => {
            p.createCanvas(SIM_CANVAS_WIDTH, SIM_CANVAS_HEIGHT);
            p.colorMode(p.HSB, 360, 100, 100, 255);
            p.background(0, 0, 98);
        };
        p.draw = () => {
            const dt = Math.min((p.deltaTime || 0) / 1000, 0.05);
            if (isPaused) return;
            const scaledDt = dt * speedMultiplier;

            box.update(scaledDt, params.volume_tau_seconds);
            system.update(scaledDt);
            system.clampParticlesIntoBox();
            advSimTime += Math.min(scaledDt, DT_CAP);
            hitsAccumulator += system.getTotalPistonCollisionCount();

            // Flash on every piston hit (right wall), same as basic mode.
            for (const c of system.getLastPistonCollisions()) {
                const ratio = Math.min(c.speed / ADV_VMAX_COLOR, 1.0);
                const hue = 240 - 240 * ratio;
                advFlashes.push(new Flash(c.x, c.y, c.momentumTransfer, hue, params.flash_duration_sec));
            }
            for (const f of advFlashes) f.update(scaledDt);
            advFlashes = advFlashes.filter(f => !f.isDead());

            p.background(0, 0, 98);
            drawCylinderShell(p);
            drawPiston(p, box.x + box.width);
            drawParticlesHSB(p, system.getParticles(), ADV_VMAX_COLOR);
            for (const f of advFlashes) f.draw(p);
        };
    };

    // Tracker sketch — smaller native canvas (400×144) + p.scale(0.4) so the
    // cylinder still uses world coords (CYLINDER_* constants) but fits a
    // compact panel. Same clean pattern as basic, plus one scale factor.
    const trackerSketch = (p) => {
        let trail = [];
        let lastTrackedRef = null;

        p.setup = () => {
            p.createCanvas(ADV_TRACKER_CANVAS_W, ADV_TRACKER_CANVAS_H);
            p.colorMode(p.HSB, 360, 100, 100, 255);
            p.background(0, 0, 98);
        };
        p.draw = () => {
            p.background(0, 0, 98);

            const particles = system.getParticles();
            if (particles.length === 0) return;

            const tracked = particles[0];
            const trackedSpeed = Math.sqrt(tracked.vx * tracked.vx + tracked.vy * tracked.vy);
            if (tracked !== lastTrackedRef) {
                trail = [];
                lastTrackedRef = tracked;
            }
            // Store speed alongside position so each trail segment can be
            // coloured by the speed it had at that moment.
            trail.push({ x: tracked.x, y: tracked.y, speed: trackedSpeed });
            if (trail.length > ADV_TRAIL_LEN) trail.shift();

            p.push();
            p.scale(ADV_TRACKER_SCALE);

            drawCylinderShell(p);
            drawPiston(p, box.x + box.width);
            drawParticlesHSB(p, particles.slice(1), ADV_VMAX_COLOR, 40);

            // Trail polyline — speed-based HSB colour, alpha fades from
            // oldest (low) to newest (high). Thicker at world scale since
            // p.scale shrinks it.
            if (trail.length >= 2) {
                p.noFill();
                p.strokeWeight(7);
                for (let i = 1; i < trail.length; i++) {
                    const t = i / (trail.length - 1);
                    const tr = trail[i];
                    const r = Math.min(tr.speed / ADV_VMAX_COLOR, 1.0);
                    const hue = 240 - 240 * r;
                    const sat = 40 + 60 * r;
                    const bri = 70 + 30 * r;
                    const alpha = 30 + 200 * t;
                    p.stroke(hue, sat, bri, alpha);
                    p.line(trail[i - 1].x, trail[i - 1].y, tr.x, tr.y);
                }
            }

            // Tracked particle — HSB color + dark outline + 3× radius.
            const ratio = Math.min(trackedSpeed / ADV_VMAX_COLOR, 1.0);
            const hue = 240 - 240 * ratio;
            const sat = 40 + 60 * ratio;
            const bri = 70 + 30 * ratio;
            p.stroke(0, 0, 20);
            p.strokeWeight(5);
            p.fill(hue, sat, bri);
            p.circle(tracked.x, tracked.y, tracked.radius * 6);

            p.pop();
        };
    };

    // --- Histogram sketch — peak-normalized, fixed axes, no EMA ---
    //
    // Math:
    //   p(v)           = (v/σ²)·exp(-v²/(2σ²))              2-D M-B density
    //   peak_p(σ)      = (1/σ)·exp(-0.5)                    at v = σ
    //   empirical_p(i) = count[i] / (N · BIN_WIDTH)         per bin
    //   normalized(i)  = empirical_p(i) / peak_p(σ)         ≈ 1 at the peak
    //
    // The y-axis shows `normalized` with 20% headroom (so bars that
    // momentarily exceed 1.0 stay on-canvas). The theory curve computed from
    // the same σ always peaks at exactly 1.0, so it never moves vertically.
    const histSketch = (p) => {
        p.setup = () => {
            p.createCanvas(ADV_HIST_CANVAS_W, ADV_HIST_CANVAS_H);
            p.colorMode(p.HSB, 360, 100, 100, 255);
            p.textFont("ui-monospace, monospace");
        };
        p.draw = () => {
            p.background(0, 0, 98);

            const N = system.getParticles().length;
            const sigma = currentSpeedScale();
            if (N === 0 || sigma <= 0) return;

            const theoreticalPeak = (1 / sigma) * Math.exp(-0.5);
            const yFromNorm = (norm) =>
                ADV_HIST_Y + ADV_HIST_H * (1 - Math.min(norm, ADV_HIST_Y_HEADROOM) / ADV_HIST_Y_HEADROOM);

            // Bars — raw each frame (no EMA); fluctuation size is the point.
            // Speed-based HSB color (basic-mode formula via binCenter/vMaxColor).
            const rawBins = system.getVelocityHistogram(ADV_HIST_BINS, ADV_V_MAX_X);
            const binPxW = ADV_HIST_W / ADV_HIST_BINS;
            p.noStroke();
            for (let i = 0; i < rawBins.length; i++) {
                const empiricalDensity = rawBins[i].count / (N * ADV_BIN_WIDTH);
                const normalized = empiricalDensity / theoreticalPeak;
                const yTop = yFromNorm(normalized);
                const h = ADV_HIST_Y + ADV_HIST_H - yTop;
                if (h <= 0) continue;

                const binCenter = (rawBins[i].binMin + rawBins[i].binMax) / 2;
                const cRatio = Math.min(binCenter / ADV_VMAX_COLOR, 1.0);
                const hue = 240 - 240 * cRatio;
                const sat = 40 + 60 * cRatio;
                const bri = 70 + 30 * cRatio;
                p.fill(hue, sat, bri, 200);
                p.rect(ADV_HIST_X + i * binPxW, yTop, binPxW - 1, h);
            }

            // Theoretical 2-D Rayleigh — peak always sits at y=1.0.
            p.noFill();
            p.stroke(0, 0, 30, 220);
            p.strokeWeight(2);
            p.beginShape();
            for (let i = 0; i <= 200; i++) {
                const v = (i / 200) * ADV_V_MAX_X;
                const pv = (v / (sigma * sigma)) * Math.exp(-v * v / (2 * sigma * sigma));
                const normalized = pv / theoreticalPeak;
                const x = ADV_HIST_X + (v / ADV_V_MAX_X) * ADV_HIST_W;
                p.vertex(x, yFromNorm(normalized));
            }
            p.endShape();

            // y-axis ticks at the physically meaningful values 0 / 0.5 / 1.0
            // (the theoretical peak position). 1.0 label sits at 1/1.2 = 83%
            // of the plot height so the 20% headroom shows above it.
            p.noStroke();
            p.fill(0, 0, 35);
            p.textSize(11);
            p.textAlign(p.RIGHT, p.CENTER);
            for (const v of [0, 0.5, 1.0]) {
                p.text(v.toFixed(1), ADV_HIST_X - 6, yFromNorm(v));
            }
        };
    };

    // --- Info panel refresh (basic mode's cadence: hits every 250ms, stats 1s) ---
    let smoothedHitsPerSec = 0;
    setInterval(() => {
        // 충돌 수 ÷ 실제 진행된 시뮬 시간 (기본 모드와 동일). 정지 중이면 표시값 유지.
        const simDt = advSimTime;
        advSimTime = 0;
        const hits = hitsAccumulator;
        hitsAccumulator = 0;
        if (simDt > 0) smoothedHitsPerSec += (hits / simDt - smoothedHitsPerSec) * 0.15;
        updateAdvInfoPanel({
            temp_K: currentTempK,
            pressure_kPa: computeAdvPressure(),
            hitsPerSec: smoothedHitsPerSec,
        });
    }, 250);

    setInterval(() => {
        updateAdvInfoPanel({
            avgSpeed: system.getAverageSpeed(),
            avgSpeedTheory: theoreticalSpeed(),
            kineticEnergy: massRel() * system.getAverageKineticEnergy(),
            kineticEnergyTheory: theoreticalKE(),
        });
    }, 1000);

    // --- Tracked-particle speed gauge (100 ms refresh) ---
    // Bar length = v_tracked / ADV_V_MAX_X (same scale as the histogram x-axis
    // so the gauge position is directly comparable). Bar colour uses the
    // basic-mode HSB ratio keyed to ADV_VMAX_COLOR. The dark vertical mark
    // shows where the overall mean speed sits on the same scale.
    const gaugeFillEl   = document.getElementById("adv-gauge-bar-fill");
    const gaugeMeanEl   = document.getElementById("adv-gauge-mean-mark");
    const gaugeCurEl    = document.getElementById("adv-gauge-current");
    const gaugeMeanValEl = document.getElementById("adv-gauge-mean-value");
    setInterval(() => {
        const ps = system.getParticles();
        if (ps.length === 0) return;
        const tracked = ps[0];
        const trackedSpeed = Math.sqrt(tracked.vx * tracked.vx + tracked.vy * tracked.vy);
        const meanSpeed = system.getAverageSpeed();
        const curPct = Math.min(trackedSpeed / ADV_V_MAX_X, 1) * 100;
        const meanPct = Math.min(meanSpeed / ADV_V_MAX_X, 1) * 100;
        const ratio = Math.min(trackedSpeed / ADV_VMAX_COLOR, 1);
        const hue = 240 - 240 * ratio;
        const sat = 40 + 60 * ratio;
        const bri = 70 + 30 * ratio;
        gaugeFillEl.style.width = `${curPct.toFixed(1)}%`;
        gaugeFillEl.style.background = `hsl(${hue}, ${sat}%, ${bri - 30}%)`;
        gaugeMeanEl.style.left = `${meanPct.toFixed(1)}%`;
        gaugeCurEl.textContent = `${trackedSpeed.toFixed(0)} px/s`;
        gaugeMeanValEl.textContent = `${meanSpeed.toFixed(0)} px/s`;
    }, 100);

    // Pattern matches basic renderer: pass the parent element directly so
    // p5 appends the canvas there — no canvas.parent() / canvas.style()
    // fight afterwards.
    const simP5 = new p5(simSketch, document.getElementById("adv-sim-canvas-container"));
    const trackerP5 = new p5(trackerSketch, document.getElementById("adv-tracker-canvas-container"));
    const histP5 = new p5(histSketch, document.getElementById("adv-histogram-area"));

    initPlaybackControls();

    return {
        refreshTutor: () => advTutor.refresh(),
        pause: () => { simP5.noLoop(); trackerP5.noLoop(); histP5.noLoop(); },
        resume: () => { simP5.loop(); trackerP5.loop(); histP5.loop(); },
    };
}
