/* ==========================================================================
   Interactive SVG & Canvas Financial Visualization Suite (charts_ui.js)
   With 60fps Spring Motion, Path Draw-In, Needle Sweep & Magnetic Scrubbing:
   - Global Responsive Tooltip (响应式交互: 050100.png)
   - Animated Semi-Circle Gauges with Spring Needle Sweep (044350 & 051338)
   - Animated Donut Rings with Sweep-In & Glow Hover
   - Staggered Waterfall & Bar+Line+Forecast Charts
   - Multi-Line Curves with Path Draw-In & Interactive Crosshair Scrubbing
   - Squarified Treemap with Ripple Entrance & Hover Lift
   - Smooth KPI Number Count-Up Utility
   ========================================================================== */
(function () {
  "use strict";

  const tipEl = () => document.getElementById("qt-tooltip");
  const isLightTheme = () => document.body.classList.contains("tv-light");

  function showTip(ev, html) {
    const el = tipEl();
    if (!el) return;
    el.innerHTML = html;
    el.classList.remove("hidden");
    const r = el.getBoundingClientRect();
    let x = ev.clientX + 14;
    let y = ev.clientY - r.height - 10;
    if (x + r.width > window.innerWidth - 10) x = ev.clientX - r.width - 14;
    if (y < 8) y = ev.clientY + 16;
    el.style.left = `${Math.max(8, x)}px`;
    el.style.top = `${Math.max(8, y)}px`;
  }

  function hideTip() {
    const el = tipEl();
    if (el) el.classList.add("hidden");
  }

  function fmtNum(v, digits = 2) {
    if (v == null || Number.isNaN(Number(v))) return "—";
    return Number(v).toLocaleString("zh-CN", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }

  function fmtYi(v) {
    if (v == null || Number.isNaN(Number(v))) return "—";
    const n = Number(v);
    if (Math.abs(n) >= 10000) return `${(n / 10000).toFixed(2)} 万亿`;
    return `${n.toFixed(2)} 亿`;
  }

  function polylineLen(coords) {
    let len = 0;
    for (let i = 1; i < coords.length; i++) {
      const dx = coords[i][0] - coords[i - 1][0];
      const dy = coords[i][1] - coords[i - 1][1];
      len += Math.hypot(dx, dy);
    }
    return Math.max(40, Math.ceil(len));
  }

  /* Smooth KPI Count-Up Animation */
  function animateNumbers(root, duration = 420) {
    if (!root) return;
    const els = root.querySelectorAll("[data-countup]");
    els.forEach((el) => {
      const target = Number(el.dataset.countup);
      if (Number.isNaN(target)) return;
      const decimals = Number(el.dataset.decimals ?? 2);
      const prefix = el.dataset.prefix || "";
      const suffix = el.dataset.suffix || "";
      const t0 = performance.now();
      const startVal = target * 0.72;
      function tick(now) {
        const p = Math.min(1, (now - t0) / duration);
        const eased = 1 - Math.pow(1 - p, 3);
        const cur = startVal + (target - startVal) * eased;
        el.textContent = `${prefix}${fmtNum(cur, decimals)}${suffix}`;
        if (p < 1) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
  }

  /* 1. TradingView Semi-Circle Gauge with Spring Needle Sweep (044350 & 051338) */
  function renderGauge(container, opts) {
    if (!container) return;
    const score = Math.max(-1, Math.min(1, Number(opts.score || 0)));
    const label = opts.label || "中立";
    const subTitle = opts.title || "";
    const size = opts.size || 200;
    const cx = size / 2;
    const cy = size * 0.56;
    const r = size * 0.41;

    const segs = opts.analyst
      ? ["#f97316", "#f59e0b", "#6b7280", "#10b981", "#059669"]
      : ["#f23645", "#fb7185", "#7c8191", "#60a5fa", "#2962ff"];

    function polar(deg, rad) {
      const a = (deg * Math.PI) / 180;
      return [cx + rad * Math.cos(a), cy - rad * Math.sin(a)];
    }

    const arcLen = Math.ceil((Math.PI * r) / 5);
    let paths = "";
    for (let i = 0; i < 5; i++) {
      const a1 = 180 - i * 36 - 1.8;
      const a2 = 180 - (i + 1) * 36 + 1.8;
      const [x1, y1] = polar(a1, r);
      const [x2, y2] = polar(a2, r);
      paths += `<path class="qt-svg-line-draw" style="--len:${arcLen};--d:${i * 45}ms;" d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${segs[i]}" stroke-width="5.5" stroke-linecap="round"/>`;
    }

    // Needle drawn pointing straight up (12 o'clock) and rotated via CSS spring from -78deg to score*78deg
    const targetRotDeg = score * 78;
    const needleTipY = cy - (r - 12);
    const light = isLightTheme();
    const lblColor =
      label.includes("买") ? "#2563eb" : label.includes("卖") ? "#f23645" : light ? "#1e293b" : "#e2e8f0";
    const needleCol = light ? "#1e293b" : "#e2e8f0";
    const hubCol = light ? "#475569" : "#d1d4dc";

    container.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;">
        <svg width="${size}" height="${Math.round(size * 0.63)}" viewBox="0 0 ${size} ${Math.round(size * 0.63)}">
          ${paths}
          <g class="qt-gauge-needle-g" style="transform-origin:${cx}px ${cy}px;transform:rotate(-78deg);transition:transform 0.82s cubic-bezier(0.22, 1, 0.36, 1);">
            <line x1="${cx}" y1="${cy}" x2="${cx}" y2="${needleTipY.toFixed(1)}" stroke="${needleCol}" stroke-width="3.2" stroke-linecap="round"/>
            <circle cx="${cx}" cy="${needleTipY.toFixed(1)}" r="2.2" fill="${lblColor}"/>
          </g>
          <circle cx="${cx}" cy="${cy}" r="5" fill="${hubCol}"/>
        </svg>
        ${subTitle ? `<div class="muted" style="font-size:12px;margin-top:-2px;">${subTitle}</div>` : ""}
        <div style="font-size:${opts.compact ? 17 : 20}px;font-weight:700;color:${lblColor};margin-top:2px;transition:color 0.3s ease;">${label}</div>
      </div>
    `;

    const gNeedle = container.querySelector(".qt-gauge-needle-g");
    if (gNeedle) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          gNeedle.style.transform = `rotate(${targetRotDeg.toFixed(1)}deg)`;
        });
      });
    }
  }

  /* 2. Interactive SVG Donut Chart with Sweep-In Motion */
  function renderDonut(container, slices, opts = {}) {
    if (!container) return;
    const size = opts.size || 156;
    const strokeW = opts.thickness || 19;
    const r = (size - strokeW) / 2 - 4;
    const cx = size / 2;
    const cy = size / 2;
    const circ = 2 * Math.PI * r;
    const total = slices.reduce((s, it) => s + Math.max(0, Number(it.value || 0)), 0) || 1;

    let offset = 0;
    const circles = slices
      .map((it, idx) => {
        const val = Math.max(0, Number(it.value || 0));
        const len = (val / total) * circ;
        const visLen = Math.max(0, len - 1.5);
        const dash = `${visLen.toFixed(2)} ${circ.toFixed(2)}`;
        const rot = (offset / circ) * 360 - 90;
        offset += len;
        return `<circle class="donut-seg" data-idx="${idx}" data-dash="${dash}" cx="${cx}" cy="${cy}" r="${r}" fill="none"
          stroke="${it.color}" stroke-width="${strokeW}" stroke-dasharray="0 ${circ.toFixed(2)}"
          transform="rotate(${rot.toFixed(2)} ${cx} ${cy})"
          style="cursor:pointer;transition:stroke-dasharray ${0.58 + idx * 0.08}s cubic-bezier(0.16, 1, 0.3, 1), stroke-width 0.16s ease, filter 0.16s ease;"/>`;
      })
      .join("");

    const light = isLightTheme();
    const ringTrack = light ? "#e2e8f0" : "#222633";
    const centerTxtCol = opts.centerColor || (light ? "#0f172a" : "#fff");

    container.innerHTML = `
      <div style="position:relative;width:${size}px;height:${size}px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">
        <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${ringTrack}" stroke-width="${strokeW}"/>
          ${circles}
        </svg>
        <div style="position:absolute;text-align:center;pointer-events:none;animation:qtFadeUp 0.35s cubic-bezier(0.16,1,0.3,1) both;">
          <div class="num" style="font-size:${opts.centerSize || 15}px;font-weight:700;color:${centerTxtCol};">${opts.centerText || ""}</div>
          ${opts.centerSub ? `<div class="muted" style="font-size:10.5px;">${opts.centerSub}</div>` : ""}
        </div>
      </div>
    `;

    const segEls = container.querySelectorAll(".donut-seg");
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        segEls.forEach((el) => {
          el.setAttribute("stroke-dasharray", el.dataset.dash);
        });
      });
    });

    segEls.forEach((el) => {
      const it = slices[Number(el.dataset.idx)];
      el.addEventListener("mouseenter", () => {
        el.setAttribute("stroke-width", String(strokeW + 3.5));
        el.style.filter = "brightness(1.18)";
      });
      el.addEventListener("mousemove", (e) => {
        const pct = ((Number(it.value || 0) / total) * 100).toFixed(1);
        showTip(
          e,
          `<div style="display:flex;align-items:center;gap:6px;">
             <span style="width:8px;height:8px;border-radius:50%;background:${it.color};"></span>
             <span>${it.label}</span>
             <b class="num">${it.display || fmtNum(it.value)} (${pct}%)</b>
           </div>`
        );
      });
      el.addEventListener("mouseleave", () => {
        el.setAttribute("stroke-width", String(strokeW));
        el.style.filter = "none";
        hideTip();
      });
    });
  }

  /* 3. Interactive Waterfall Chart with Staggered Bar Grow (050100.png & 045504.png) */
  function renderWaterfall(container, steps, opts = {}) {
    if (!container || !steps || !steps.length) return;
    const W = opts.width || container.clientWidth || 440;
    const H = opts.height || 215;
    const pad = { l: 10, r: 58, t: 18, b: 36 };
    const cw = W - pad.l - pad.r;
    const ch = H - pad.t - pad.b;

    let running = 0;
    const bars = steps.map((st) => {
      const v = Number(st.value || 0);
      let y0, y1;
      if (st.type === "total" || st.type === "subtotal" || st.type === undefined) {
        if (st.type === undefined) {
          if (st.label.includes("企业价值")) {
            y0 = 0;
            y1 = v;
          } else if (st.label.includes("总市值")) {
            y0 = 0;
            y1 = v;
            running = v;
          } else {
            y0 = running;
            y1 = running + v;
            running = y1;
          }
        } else {
          y0 = 0;
          y1 = v;
          running = v;
        }
      } else {
        y0 = running;
        y1 = running + v;
        running = y1;
      }
      return { ...st, y0, y1, top: Math.max(y0, y1), bot: Math.min(y0, y1) };
    });

    const maxV = Math.max(...bars.map((b) => b.top), 1) * 1.08;
    const minV = Math.min(0, ...bars.map((b) => b.bot));
    const span = Math.max(maxV - minV, 1e-6);
    const yPx = (v) => pad.t + ((maxV - v) / span) * ch;

    const colW = cw / bars.length;
    const barW = Math.min(46, colW * 0.56);

    let gridSvg = "";
    for (let g = 0; g <= 4; g++) {
      const gv = minV + ((4 - g) / 4) * span;
      const gy = yPx(gv);
      gridSvg += `<line x1="${pad.l}" y1="${gy.toFixed(1)}" x2="${W - pad.r}" y2="${gy.toFixed(1)}" stroke="#1b1f2b" stroke-width="1"/>
                  <text x="${W - pad.r + 6}" y="${(gy + 4).toFixed(1)}" fill="#7c8191" font-size="10.5" class="num">${gv.toFixed(0)}亿</text>`;
    }

    let barsSvg = "";
    bars.forEach((b, i) => {
      const xCenter = pad.l + (i + 0.5) * colW;
      const bx = xCenter - barW / 2;
      const yt = yPx(b.top);
      const yb = yPx(b.bot);
      const bh = Math.max(2.5, yb - yt);
      if (i > 0) {
        const prevX = pad.l + (i - 0.5) * colW + barW / 2;
        const connY = yPx(bars[i - 1].y1);
        barsSvg += `<line x1="${prevX.toFixed(1)}" y1="${connY.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${connY.toFixed(1)}" stroke="#52586a" stroke-dasharray="2.5 2.5" style="opacity:0;animation:qtFadeOnly 0.4s ease forwards ${i * 55 + 120}ms;"/>`;
      }
      barsSvg += `
        <g class="wf-col" data-idx="${i}" style="cursor:pointer;">
          <rect class="wf-hover-bg" x="${(pad.l + i * colW).toFixed(1)}" y="${pad.t}" width="${colW.toFixed(1)}" height="${ch}" fill="transparent" style="transition:fill 0.15s ease;"/>
          <rect class="qt-svg-bar ${b.value < 0 ? "neg" : ""}" style="--d:${i * 50}ms;" x="${bx.toFixed(1)}" y="${yt.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="2.5" fill="${b.color}"/>
          <text x="${xCenter.toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="#8b91a2" font-size="10.5">${b.label.slice(0, 5)}</text>
        </g>
      `;
    });

    container.innerHTML = `<svg width="100%" height="${H}" viewBox="0 0 ${W} ${H}">${gridSvg}${barsSvg}</svg>`;
    container.querySelectorAll(".wf-col").forEach((gEl) => {
      const b = bars[Number(gEl.dataset.idx)];
      const bg = gEl.querySelector(".wf-hover-bg");
      gEl.addEventListener("mouseenter", () => bg.setAttribute("fill", "rgba(255,255,255,0.05)"));
      gEl.addEventListener("mousemove", (e) => {
        const disp = b.display_value != null ? b.display_value : b.value;
        showTip(
          e,
          `<div style="display:flex;align-items:center;gap:7px;">
             <span style="width:8px;height:8px;border-radius:50%;background:${b.color};"></span>
             <span>${b.label}</span>
             <b class="num">${fmtYi(disp)}</b>
           </div>`
        );
      });
      gEl.addEventListener("mouseleave", () => {
        bg.setAttribute("fill", "transparent");
        hideTip();
      });
    });
  }

  /* 4. Grouped / Stacked Bar + Dual-Axis Line + Hatched Forecast Zone with Spring Grow & Line Draw */
  function renderBarLineChart(container, cfg) {
    if (!container || !cfg || !cfg.periods || !cfg.periods.length) return;
    const W = cfg.width || container.clientWidth || 560;
    const H = cfg.height || 220;
    const hasLeftAxis = Boolean(cfg.lineSeries && cfg.lineSeries.values && cfg.lineSeries.values.length);
    const pad = { l: hasLeftAxis ? 42 : 12, r: 56, t: 18, b: 30 };
    const cw = Math.max(80, W - pad.l - pad.r);
    const ch = Math.max(60, H - pad.t - pad.b);
    const periods = cfg.periods;
    const series = cfg.barSeries || [];
    const stacked = Boolean(cfg.stacked);

    let allVals = [0];
    if (stacked) {
      periods.forEach((_, pi) => {
        let posSum = 0;
        series.forEach((s) => {
          const v = Number(s.values[pi] || 0);
          if (v > 0) posSum += v;
        });
        allVals.push(posSum);
      });
    } else {
      series.forEach((s) => {
        (s.values || []).forEach((v) => {
          if (v != null && !Number.isNaN(Number(v))) allVals.push(Number(v));
        });
      });
    }

    let maxV = Math.max(...allVals, 1) * 1.12;
    let minV = Math.min(0, ...allVals) * 1.12;
    if (maxV === minV) maxV = minV + 1;
    const span = maxV - minV;
    const yPx = (v) => pad.t + ((maxV - v) / span) * ch;
    const yZero = yPx(0);

    const colW = cw / periods.length;
    const patId = `hatch_${Math.random().toString(36).slice(2, 8)}`;

    const light = isLightTheme();
    const hatchStroke = light ? "rgba(15,23,42,0.08)" : "rgba(255,255,255,0.08)";
    const fcBg = light ? "#f1f5f9" : "#181c26";
    const fcBorder = light ? "#cbd5e1" : "#2d3345";
    const fcTxt = light ? "#334155" : "#cbd5e1";
    const gridStroke = light ? "#e2e8f0" : "#191d28";
    const zeroStroke = light ? "#94a3b8" : "#353c4f";

    let defs = `
      <defs>
        <pattern id="${patId}" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
          <line x1="0" y1="0" x2="0" y2="8" stroke="${hatchStroke}" stroke-width="2"/>
        </pattern>
      </defs>
    `;

    let forecastSvg = "";
    if (cfg.forecastFromIdx != null && cfg.forecastFromIdx < periods.length) {
      const fx = pad.l + cfg.forecastFromIdx * colW;
      const fw = (periods.length - cfg.forecastFromIdx) * colW;
      forecastSvg = `
        <rect x="${fx.toFixed(1)}" y="${pad.t}" width="${fw.toFixed(1)}" height="${ch}" fill="url(#${patId})"/>
        <rect x="${(fx + fw / 2 - 18).toFixed(1)}" y="${pad.t + ch - 24}" width="36" height="18" rx="4" fill="${fcBg}" stroke="${fcBorder}"/>
        <text x="${(fx + fw / 2).toFixed(1)}" y="${pad.t + ch - 11}" text-anchor="middle" fill="${fcTxt}" font-size="10">预测</text>
      `;
    }

    let gridSvg = "";
    for (let g = 0; g <= 4; g++) {
      const gv = minV + ((4 - g) / 4) * span;
      const gy = yPx(gv);
      const unitTxt = cfg.unit === "" ? gv.toFixed(2) : `${gv.toFixed(gv >= 100 ? 0 : 1)}${cfg.unit ?? "亿"}`;
      gridSvg += `<line x1="${pad.l}" y1="${gy.toFixed(1)}" x2="${W - pad.r}" y2="${gy.toFixed(1)}" stroke="${gridStroke}" stroke-width="1"/>
                  <text x="${W - pad.r + 6}" y="${(gy + 3.5).toFixed(1)}" fill="#7c8191" font-size="10.5" class="num">${unitTxt}</text>`;
    }
    if (minV < 0) {
      gridSvg += `<line x1="${pad.l}" y1="${yZero.toFixed(1)}" x2="${W - pad.r}" y2="${yZero.toFixed(1)}" stroke="${zeroStroke}" stroke-width="1"/>`;
    }

    let barsSvg = "";
    periods.forEach((pLbl, pi) => {
      const gx = pad.l + pi * colW;
      const delayMs = Math.min(260, pi * 32);
      if (stacked) {
        const bw = Math.min(48, colW * 0.56);
        const bx = gx + (colW - bw) / 2;
        let curTop = 0;
        series.forEach((s, si) => {
          const v = Math.max(0, Number(s.values[pi] || 0));
          if (v <= 0) return;
          const y1 = yPx(curTop + v);
          const y0 = yPx(curTop);
          curTop += v;
          barsSvg += `<rect class="qt-svg-bar" style="--d:${delayMs + si * 18}ms;" x="${bx.toFixed(1)}" y="${y1.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1.5, y0 - y1).toFixed(1)}" fill="${s.color}"/>`;
        });
      } else if (series.length) {
        const groupW = Math.min(colW * 0.72, series.length * 24);
        const bw = Math.max(4, (groupW - (series.length - 1) * 3) / series.length);
        const startX = gx + (colW - groupW) / 2;
        series.forEach((s, si) => {
          const rawV = s.values[pi];
          if (rawV == null) return;
          const v = Number(rawV);
          const bx = startX + si * (bw + 3);
          const yVal = yPx(v);
          const top = Math.min(yVal, yZero);
          const bh = Math.max(2, Math.abs(yZero - yVal));
          barsSvg += `<rect class="qt-svg-bar ${v < 0 ? "neg" : ""}" style="--d:${delayMs + si * 16}ms;" x="${bx.toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${s.color}"/>`;
        });
      }
      barsSvg += `<text x="${(gx + colW / 2).toFixed(1)}" y="${H - 9}" text-anchor="middle" fill="#8b91a2" font-size="10.5">${pLbl}</text>`;
      barsSvg += `<rect class="bl-col-hit" data-pi="${pi}" x="${gx.toFixed(1)}" y="${pad.t}" width="${colW.toFixed(1)}" height="${ch}" fill="transparent" style="cursor:pointer;transition:fill 0.14s ease;"/>`;
    });

    let lineSvg = "";
    if (hasLeftAxis) {
      const lv = cfg.lineSeries.values.map((x) => Number(x || 0));
      let lMin = Math.min(...lv);
      let lMax = Math.max(...lv);
      const lPad = Math.max((lMax - lMin) * 0.2, 1);
      lMin -= lPad;
      lMax += lPad;
      const lSpan = Math.max(lMax - lMin, 1e-6);
      const lyPx = (v) => pad.t + ((lMax - v) / lSpan) * ch;

      for (let g = 0; g <= 3; g++) {
        const gv = lMin + ((3 - g) / 3) * lSpan;
        const gy = lyPx(gv);
        lineSvg += `<text x="${pad.l - 6}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" fill="#7c8191" font-size="10" class="num">${gv.toFixed(1)}${cfg.lineSeries.suffix || "%"}</text>`;
      }
      const coords = lv.map((v, pi) => [pad.l + (pi + 0.5) * colW, lyPx(v)]);
      const pts = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`);
      const pLen = polylineLen(coords);
      lineSvg += `<polyline class="qt-svg-line-draw" style="--len:${pLen};--d:90ms;" points="${pts.join(" ")}" fill="none" stroke="${cfg.lineSeries.color || "#f97316"}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
      coords.forEach(([cx, cy], pi) => {
        lineSvg += `<circle class="qt-svg-dot-pop" style="--d:${150 + pi * 35}ms;" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.4" fill="#0b0d12" stroke="${cfg.lineSeries.color || "#f97316"}" stroke-width="2"/>`;
      });
    }

    const legendItems = [
      ...series.map((s) => `<span style="display:inline-flex;align-items:center;gap:5px;"><i style="width:8px;height:8px;border-radius:50%;background:${s.color};display:inline-block;"></i>${s.label}</span>`),
      ...(hasLeftAxis
        ? [`<span style="display:inline-flex;align-items:center;gap:5px;"><i style="width:8px;height:8px;border-radius:50%;background:${cfg.lineSeries.color || "#f97316"};display:inline-block;"></i>${cfg.lineSeries.label}</span>`]
        : []),
    ];

    container.innerHTML = `
      <svg width="100%" height="${H}" viewBox="0 0 ${W} ${H}">${defs}${gridSvg}${forecastSvg}${barsSvg}${lineSvg}</svg>
      ${legendItems.length ? `<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:14px;font-size:11.5px;color:#9ca3af;margin-top:4px;">${legendItems.join("")}</div>` : ""}
    `;

    container.querySelectorAll(".bl-col-hit").forEach((el) => {
      const pi = Number(el.dataset.pi);
      el.addEventListener("mouseenter", () => el.setAttribute("fill", "rgba(255,255,255,0.045)"));
      el.addEventListener("mousemove", (e) => {
        const lines = series
          .filter((s) => s.values[pi] != null)
          .map(
            (s) =>
              `<div style="display:flex;justify-content:space-between;gap:14px;">
                 <span style="color:#cbd5e1;"><i style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${s.color};margin-right:5px;"></i>${s.label}</span>
                 <b class="num">${fmtNum(s.values[pi])}${cfg.unit ?? "亿"}</b>
               </div>`
          );
        if (hasLeftAxis && cfg.lineSeries.values[pi] != null) {
          lines.push(
            `<div style="display:flex;justify-content:space-between;gap:14px;">
               <span style="color:#cbd5e1;"><i style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${cfg.lineSeries.color};margin-right:5px;"></i>${cfg.lineSeries.label}</span>
               <b class="num">${fmtNum(cfg.lineSeries.values[pi])}${cfg.lineSeries.suffix || "%"}</b>
             </div>`
          );
        }
        showTip(e, `<div style="font-weight:700;margin-bottom:4px;">${periods[pi]}</div>${lines.join("")}`);
      });
      el.addEventListener("mouseleave", () => {
        el.setAttribute("fill", "transparent");
        hideTip();
      });
    });
  }

  /* 5. EPS / Revenue Actual vs Estimate Dot Chart with Spring Pop & Surprise Tooltip (044323 & 045513) */
  function renderDotChart(container, cfg) {
    if (!container || !cfg || !cfg.periods) return;
    const W = cfg.width || container.clientWidth || 300;
    const H = cfg.height || 155;
    const pad = { l: 10, r: 42, t: 16, b: 28 };
    const cw = W - pad.l - pad.r;
    const ch = H - pad.t - pad.b;
    const vals = [...(cfg.reported || []), ...(cfg.estimate || [])].filter((v) => v != null).map(Number);
    const maxV = Math.max(...vals, 1) * 1.18;
    const minV = Math.min(0, ...vals);
    const span = Math.max(maxV - minV, 1e-6);
    const yPx = (v) => pad.t + ((maxV - v) / span) * ch;
    const colW = cw / cfg.periods.length;

    let grid = "";
    for (let g = 0; g <= 3; g++) {
      const gv = minV + ((3 - g) / 3) * span;
      const gy = yPx(gv);
      grid += `<line x1="${pad.l}" y1="${gy.toFixed(1)}" x2="${W - pad.r}" y2="${gy.toFixed(1)}" stroke="#1b1f2b"/>
               <text x="${W - pad.r + 5}" y="${(gy + 3.5).toFixed(1)}" fill="#7c8191" font-size="10.5" class="num">${gv.toFixed(2)}</text>`;
    }

    let dots = "";
    cfg.periods.forEach((p, i) => {
      const x = pad.l + (i + 0.5) * colW;
      const est = cfg.estimate[i];
      const rep = cfg.reported[i];
      if (est != null && rep != null) {
        dots += `<line x1="${x.toFixed(1)}" y1="${yPx(est).toFixed(1)}" x2="${x.toFixed(1)}" y2="${yPx(rep).toFixed(1)}" stroke="rgba(148,163,184,0.35)" stroke-dasharray="2 2"/>`;
      }
      if (est != null) {
        dots += `<circle class="qt-svg-dot-pop" style="--d:${i * 55 + 40}ms;" cx="${x.toFixed(1)}" cy="${yPx(est).toFixed(1)}" r="6.5" fill="none" stroke="#9ca3af" stroke-width="1.7"/>`;
      }
      if (rep != null) {
        const beat = est == null || Number(rep) >= Number(est);
        dots += `<circle class="qt-svg-dot-pop" style="--d:${i * 55 + 95}ms;" cx="${x.toFixed(1)}" cy="${yPx(rep).toFixed(1)}" r="6.8" fill="${beat ? "#14b8a6" : "#f43f5e"}"/>`;
      }
      dots += `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#8b91a2" font-size="10.5">${p}</text>`;
      dots += `<rect class="dot-col-hit" data-i="${i}" x="${(pad.l + i * colW).toFixed(1)}" y="${pad.t}" width="${colW.toFixed(1)}" height="${ch}" fill="transparent" style="cursor:pointer;"/>`;
    });

    container.innerHTML = `
      <svg width="100%" height="${H}" viewBox="0 0 ${W} ${H}">${grid}${dots}</svg>
      <div style="display:flex;justify-content:center;gap:14px;font-size:11px;color:#9ca3af;">
        <span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#14b8a6;margin-right:4px;"></i>公布值</span>
        <span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;border:1.5px solid #9ca3af;margin-right:4px;"></i>市场预估</span>
      </div>
    `;

    container.querySelectorAll(".dot-col-hit").forEach((el) => {
      const i = Number(el.dataset.i);
      el.addEventListener("mouseenter", () => el.setAttribute("fill", "rgba(255,255,255,0.04)"));
      el.addEventListener("mousemove", (e) => {
        const est = cfg.estimate[i];
        const rep = cfg.reported[i];
        let surpHtml = "";
        if (est != null && rep != null && Math.abs(Number(est)) > 1e-6) {
          const sp = ((Number(rep) - Number(est)) / Math.abs(Number(est))) * 100;
          surpHtml = `<div style="display:flex;justify-content:space-between;gap:14px;"><span>惊喜度</span><b class="num ${sp >= 0 ? "up" : "dn"}">${sp >= 0 ? "+" : ""}${sp.toFixed(2)}%</b></div>`;
        }
        showTip(
          e,
          `<div style="font-weight:700;margin-bottom:4px;">${cfg.periods[i]}</div>
           ${rep != null ? `<div style="display:flex;justify-content:space-between;gap:14px;"><span>公布值</span><b class="num">${fmtNum(rep)}</b></div>` : ""}
           ${est != null ? `<div style="display:flex;justify-content:space-between;gap:14px;"><span>一致预期</span><b class="num">${fmtNum(est)}</b></div>` : ""}
           ${surpHtml}`
        );
      });
      el.addEventListener("mouseleave", () => {
        el.setAttribute("fill", "transparent");
        hideTip();
      });
    });
  }

  /* 6. Multi-Series Line Chart with Path Draw-In & Interactive Magnetic Crosshair Scrubbing */
  function renderMultiLine(container, cfg) {
    if (!container || !cfg || !cfg.series || !cfg.series.length) return;
    const W = cfg.width || container.clientWidth || 580;
    const H = cfg.height || 240;
    const pad = { l: 12, r: 58, t: 16, b: 30 };
    const cw = Math.max(80, W - pad.l - pad.r);
    const ch = Math.max(60, H - pad.t - pad.b);

    let allY = [];
    let maxLen = 0;
    cfg.series.forEach((s) => {
      maxLen = Math.max(maxLen, (s.points || []).length);
      (s.points || []).forEach((p) => {
        if (p.y != null && !Number.isNaN(Number(p.y))) allY.push(Number(p.y));
      });
    });
    if (!allY.length) return;

    let minY = Math.min(...allY);
    let maxY = Math.max(...allY);
    if (cfg.includeZero) {
      minY = Math.min(0, minY);
      maxY = Math.max(0, maxY);
    }
    const padY = Math.max((maxY - minY) * 0.1, 0.2);
    minY -= padY;
    maxY += padY;
    const spanY = Math.max(maxY - minY, 1e-6);
    const yPx = (v) => pad.t + ((maxY - v) / spanY) * ch;

    let grid = "";
    for (let g = 0; g <= 4; g++) {
      const gv = minY + ((4 - g) / 4) * spanY;
      const gy = yPx(gv);
      grid += `<line x1="${pad.l}" y1="${gy.toFixed(1)}" x2="${W - pad.r}" y2="${gy.toFixed(1)}" stroke="#191d28"/>
               <text x="${W - pad.r + 6}" y="${(gy + 3.5).toFixed(1)}" fill="#7c8191" font-size="10.5" class="num">${gv.toFixed(cfg.decimals ?? 2)}${cfg.suffix || ""}</text>`;
    }
    if (minY < 0 && maxY > 0) {
      grid += `<line x1="${pad.l}" y1="${yPx(0).toFixed(1)}" x2="${W - pad.r}" y2="${yPx(0).toFixed(1)}" stroke="#4b5563" stroke-width="1"/>`;
    }

    const seriesCoords = [];
    let paths = "";
    cfg.series.forEach((s, si) => {
      const pts = s.points || [];
      if (!pts.length) {
        seriesCoords.push([]);
        return;
      }
      const coords = pts.map((p, idx) => {
        const rx = p.xRatio != null ? p.xRatio : pts.length > 1 ? idx / (pts.length - 1) : 0.5;
        return [pad.l + rx * cw, yPx(Number(p.y)), Number(p.y), p.label || ""];
      });
      seriesCoords.push(coords);
      const poly = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
      if (s.area) {
        const baseY = cfg.zeroBaseline && minY < 0 && maxY > 0 ? yPx(0) : pad.t + ch;
        const areaPts = `${coords[0][0].toFixed(1)},${baseY.toFixed(1)} ${poly} ${coords[coords.length - 1][0].toFixed(1)},${baseY.toFixed(1)}`;
        paths += `<polygon class="qt-svg-area-fade" points="${areaPts}" fill="${s.areaColor || "rgba(41,98,255,0.14)"}"/>`;
      }
      if (s.dashed) {
        paths += `<polyline points="${poly}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2}" stroke-dasharray="4 3" style="opacity:0;animation:qtFadeOnly 0.55s ease forwards ${si * 50 + 80}ms;"/>`;
      } else {
        const pLen = polylineLen(coords);
        paths += `<polyline class="qt-svg-line-draw" style="--len:${pLen};--d:${si * 55}ms;" points="${poly}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2}" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      if (s.dots) {
        coords.forEach(([x, y], di) => {
          paths += `<circle class="qt-svg-dot-pop" style="--d:${120 + di * 28}ms;" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.1" fill="#0b0d12" stroke="${s.color}" stroke-width="2"/>`;
        });
      }
      if (cfg.endTags && coords.length) {
        const [, ly, lv] = coords[coords.length - 1];
        paths += `<g style="opacity:0;animation:qtFadeOnly 0.4s ease forwards 0.45s;">
                    <rect x="${W - pad.r + 2}" y="${(ly - 8).toFixed(1)}" width="${pad.r - 4}" height="16" rx="3" fill="${s.color}"/>
                    <text x="${W - pad.r / 2}" y="${(ly + 3.5).toFixed(1)}" text-anchor="middle" fill="#fff" font-size="9.5" font-weight="700" class="num">${Number(lv).toFixed(1)}${cfg.suffix || ""}</text>
                  </g>`;
      }
    });

    let xLbls = "";
    if (cfg.xLabels && cfg.xLabels.length) {
      cfg.xLabels.forEach((lbl, idx) => {
        const x = pad.l + (cfg.xLabels.length > 1 ? (idx / (cfg.xLabels.length - 1)) * cw : cw / 2);
        xLbls += `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#8b91a2" font-size="10.5">${lbl}</text>`;
      });
    }

    const scrubDots = cfg.series
      .map(
        (s, si) =>
          `<circle class="ml-scrub-dot" data-si="${si}" cx="-20" cy="-20" r="4.5" fill="${s.color}" stroke="#ffffff" stroke-width="1.6" style="opacity:0;pointer-events:none;transition:opacity 0.12s ease;"/>`
      )
      .join("");

    const leg = cfg.hideLegend
      ? ""
      : `<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:12px;font-size:11px;color:#9ca3af;margin-top:4px;">
           ${cfg.series.map((s) => `<span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${s.color};margin-right:4px;"></i>${s.label}</span>`).join("")}
         </div>`;

    container.innerHTML = `
      <svg class="ml-svg-stage" width="100%" height="${H}" viewBox="0 0 ${W} ${H}">
        ${grid}${paths}${xLbls}
        <line class="ml-scrub-line" x1="0" y1="${pad.t}" x2="0" y2="${pad.t + ch}" stroke="rgba(148,163,184,0.45)" stroke-width="1" stroke-dasharray="3 3" style="opacity:0;pointer-events:none;"/>
        ${scrubDots}
        <rect class="ml-scrub-hit" x="${pad.l}" y="${pad.t}" width="${cw}" height="${ch}" fill="transparent" style="cursor:crosshair;"/>
      </svg>${leg}`;

    const svgEl = container.querySelector(".ml-svg-stage");
    const hitEl = container.querySelector(".ml-scrub-hit");
    const lineEl = container.querySelector(".ml-scrub-line");
    const dotEls = Array.from(container.querySelectorAll(".ml-scrub-dot"));

    if (hitEl && svgEl) {
      hitEl.addEventListener("mousemove", (e) => {
        const rect = svgEl.getBoundingClientRect();
        const scaleX = W / Math.max(1, rect.width);
        const relX = Math.max(0, Math.min(cw, (e.clientX - rect.left) * scaleX - pad.l));
        const ratio = cw > 0 ? relX / cw : 0;

        let snapX = pad.l + relX;
        const rowsHtml = [];
        let headerTxt = "";

        cfg.series.forEach((s, si) => {
          const coords = seriesCoords[si];
          const dot = dotEls[si];
          if (!coords || !coords.length || !dot) return;
          // Find closest point by X
          let best = coords[0];
          let bestDist = Math.abs(coords[0][0] - (pad.l + relX));
          let bestIdx = 0;
          for (let k = 1; k < coords.length; k++) {
            const d = Math.abs(coords[k][0] - (pad.l + relX));
            if (d < bestDist) {
              bestDist = d;
              best = coords[k];
              bestIdx = k;
            }
          }
          if (si === 0) {
            snapX = best[0];
            if (best[3]) headerTxt = best[3];
            else if (cfg.xLabels && cfg.xLabels.length === coords.length) headerTxt = cfg.xLabels[bestIdx];
            else headerTxt = `进度 ${Math.round(ratio * 100)}%`;
          }
          dot.setAttribute("cx", best[0].toFixed(1));
          dot.setAttribute("cy", best[1].toFixed(1));
          dot.style.opacity = "1";
          rowsHtml.push(
            `<div style="display:flex;justify-content:space-between;gap:14px;">
               <span style="color:#cbd5e1;"><i style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${s.color};margin-right:5px;"></i>${s.label}</span>
               <b class="num">${fmtNum(best[2], cfg.decimals ?? 2)}${cfg.suffix || ""}</b>
             </div>`
          );
        });

        lineEl.setAttribute("x1", snapX.toFixed(1));
        lineEl.setAttribute("x2", snapX.toFixed(1));
        lineEl.style.opacity = "1";
        if (rowsHtml.length) {
          showTip(e, `<div style="font-weight:700;margin-bottom:4px;color:#93c5fd;">${headerTxt}</div>${rowsHtml.join("")}`);
        }
      });

      hitEl.addEventListener("mouseleave", () => {
        lineEl.style.opacity = "0";
        dotEls.forEach((d) => (d.style.opacity = "0"));
        hideTip();
      });
    }
  }

  /* 7. Squarified Treemap for Stock Heatmap & ETF Heatmap with Ripple Entrance (051941.png) */
  function squarify(items, rect) {
    const out = [];
    const total = items.reduce((s, it) => s + it.size, 0);
    if (!items.length || total <= 0 || rect.w <= 0 || rect.h <= 0) return out;
    let { x, y, w, h } = rect;
    const scale = (w * h) / total;
    const areas = items.map((it) => it.size * scale);
    let row = [];
    let sum = 0;
    let i = 0;

    const worst = (r, s, side) => {
      let mx = -Infinity;
      let mn = Infinity;
      for (const a of r) {
        if (a > mx) mx = a;
        if (a < mn) mn = a;
      }
      const s2 = side * side;
      const sum2 = s * s;
      return Math.max((s2 * mx) / sum2, sum2 / (s2 * mn));
    };

    const flush = () => {
      const start = i - row.length;
      if (w >= h) {
        const rw = sum / h;
        let cy = y;
        row.forEach((a, k) => {
          const rh = a / rw;
          out.push({ item: items[start + k], x, y: cy, w: rw, h: rh });
          cy += rh;
        });
        x += rw;
        w -= rw;
      } else {
        const rh = sum / w;
        let cx = x;
        row.forEach((a, k) => {
          const rw = a / rh;
          out.push({ item: items[start + k], x: cx, y, w: rw, h: rh });
          cx += rw;
        });
        y += rh;
        h -= rh;
      }
      row = [];
      sum = 0;
    };

    while (i < items.length) {
      const side = Math.min(w, h);
      const a = areas[i];
      if (!row.length || worst(row.concat(a), sum + a, side) <= worst(row, sum, side)) {
        row.push(a);
        sum += a;
        i++;
      } else {
        flush();
      }
    }
    if (row.length) flush();
    return out;
  }

  function hexRgb(hex) {
    const n = parseInt(hex.replace("#", ""), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function renderTreemap(container, data, opts = {}) {
    if (!container || !data || !data.groups) return;
    const W = container.clientWidth || 800;
    const H = container.clientHeight || 520;
    if (W < 30 || H < 30) return;

    const isIntl = document.body.classList.contains("intl-polarity");
    const upHex = isIntl ? "#089981" : "#c92a35";
    const dnHex = isIntl ? "#c92a35" : "#08846f";
    const neutral = [40, 44, 56];

    const isStocks = data.level === "stocks";
    const limit = isStocks ? 5 : 3;
    const sizeKey = opts.sizeBy || (isStocks ? "cap" : "amt");

    function tileColor(pct) {
      if (pct == null || Number.isNaN(pct) || Math.abs(pct) < 0.02) return `rgb(${neutral.join(",")})`;
      const t = Math.min(1, Math.abs(pct) / limit);
      const target = hexRgb(pct > 0 ? upHex : dnHex);
      const rgb = neutral.map((v, k) => Math.round(v + (target[k] - v) * (0.25 + 0.75 * t)));
      return `rgb(${rgb.join(",")})`;
    }

    const totalRaw = data.groups.reduce(
      (s, g) => s + g.items.reduce((acc, it) => acc + Math.max(0, Number(it[sizeKey] || it.amt || 1)), 0),
      0
    );
    const floor = totalRaw > 0 ? totalRaw * 0.0004 : 1;

    const groups = data.groups
      .map((g) => {
        const items = g.items
          .map((it) => ({ ...it, size: Math.max(Number(it[sizeKey] || it.amt || 0), floor) }))
          .sort((a, b) => b.size - a.size);
        return { name: g.name, items, size: items.reduce((s, it) => s + it.size, 0) };
      })
      .filter((g) => g.items.length)
      .sort((a, b) => b.size - a.size);

    const frag = document.createDocumentFragment();
    const single = groups.length === 1;
    let tileOrder = 0;

    for (const gr of squarify(groups, { x: 0, y: 0, w: W, h: H })) {
      const g = gr.item;
      const box = document.createElement("div");
      box.className = "hm-group";
      box.style.cssText = `left:${gr.x}px;top:${gr.y}px;width:${gr.w}px;height:${gr.h}px`;

      const head = !single && gr.h > 42 && gr.w > 46 ? 18 : 0;
      if (head) {
        const nm = document.createElement("div");
        nm.className = "hm-gname";
        nm.textContent = `${g.name} ›`;
        box.appendChild(nm);
      }

      const pad = single ? 0.5 : 1.5;
      for (const r of squarify(g.items, {
        x: pad,
        y: head + pad,
        w: gr.w - pad * 2,
        h: gr.h - head - pad * 2,
      })) {
        const it = r.item;
        const tile = document.createElement("div");
        tile.className = "hm-tile";
        const tw = Math.max(0, r.w - 1);
        const th = Math.max(0, r.h - 1);
        const delayMs = Math.min(240, tileOrder * 5);
        tileOrder++;
        tile.style.cssText = `--d:${delayMs}ms;left:${r.x}px;top:${r.y}px;width:${tw}px;height:${th}px;background:${tileColor(it.pct)}`;

        const fs = Math.min(18, (tw - 6) / Math.max(it.name.length * 1.05, 3.2), th / 2.6);
        if (fs >= 8.5) {
          const nEl = document.createElement("span");
          nEl.className = "hm-n";
          nEl.style.fontSize = `${fs.toFixed(1)}px`;
          nEl.textContent = it.name;
          tile.appendChild(nEl);
          if (th >= 28) {
            const pEl = document.createElement("span");
            pEl.className = "hm-p num";
            pEl.style.fontSize = `${Math.max(9.5, fs * 0.8).toFixed(1)}px`;
            pEl.textContent = `${it.pct > 0 ? "+" : ""}${Number(it.pct || 0).toFixed(2)}%`;
            tile.appendChild(pEl);
          }
        }

        tile.addEventListener("mousemove", (e) => {
          showTip(
            e,
            `<div style="font-weight:700;margin-bottom:4px;">${it.name} <span class="muted num">${isStocks ? it.code : g.name}</span></div>
             <div style="display:flex;justify-content:space-between;gap:16px;"><span>涨跌幅</span><b class="num ${it.pct >= 0 ? "up" : "dn"}">${it.pct > 0 ? "+" : ""}${Number(it.pct || 0).toFixed(2)}%</b></div>
             ${it.last ? `<div style="display:flex;justify-content:space-between;gap:16px;"><span>最新价</span><b class="num">${it.last}</b></div>` : ""}
             <div style="display:flex;justify-content:space-between;gap:16px;"><span>成交额</span><b class="num">${fmtYi((it.amt || 0) / 1e8)}</b></div>
             ${it.cap ? `<div style="display:flex;justify-content:space-between;gap:16px;"><span>规模/市值</span><b class="num">${fmtYi((it.cap || 0) / 1e8)}</b></div>` : ""}`
          );
        });
        tile.addEventListener("mouseleave", hideTip);
        tile.addEventListener("click", () => {
          hideTip();
          if (opts.onTileClick) opts.onTileClick(it, isStocks, g.name);
        });
        box.appendChild(tile);
      }
      frag.appendChild(box);
    }
    container.replaceChildren(frag);
  }

  window.QTCharts = {
    showTip,
    hideTip,
    fmtNum,
    fmtYi,
    animateNumbers,
    renderGauge,
    renderDonut,
    renderWaterfall,
    renderBarLineChart,
    renderDotChart,
    renderMultiLine,
    renderTreemap,
  };
})();
