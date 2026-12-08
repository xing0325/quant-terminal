/* ==========================================================================
   SuperChart · 60fps HiDPI HTML5 Canvas K-Line Engine (superchart.js)
   - 6 Chart Types: candles, hollow, bars (OHLC), heikin, area, line
   - 6 Visual Skins: tv_obsidian, ths_classic, bloomberg_amber, cyber_neon, paper_light, warm_slate
   - Interactive Tools: crosshair, segment_ai (选中K线段落问AI + Shift+Drag), trendline, hline, rect, measure, replay_cut
   - Sub-panes: Volume + MA5, MACD(12,26,9), RSI(14)
   - Overlays: MA5/10/20/60, BOLL(20,2), Compare %, Quant Lab Strategy Signals & Overlays, Alert Lines
   ========================================================================== */
(function () {
  "use strict";

  const CHART_SKINS = {
    tv_obsidian: {
      id: "tv_obsidian",
      name: "TradingView 曜石黑",
      desc: "纯黑画布 · 高对比专业盯盘",
      bg: "#000000",
      grid: "#11141c",
      axisBg: "#000000",
      axisBorder: "#1e222d",
      text: "#8b909e",
      textStrong: "#e6e9f0",
      crosshair: "#6a7185",
      maColors: { ma5: "#f7b731", ma10: "#2962ff", ma20: "#ec407a", ma60: "#26c6da" },
      bollLine: "rgba(41, 98, 255, 0.72)",
      bollFill: "rgba(41, 98, 255, 0.07)",
    },
    ths_classic: {
      id: "ths_classic",
      name: "同花顺深空蓝",
      desc: "经典看盘配色 · 空心阳线风格",
      bg: "#131722",
      grid: "#1d2230",
      axisBg: "#131722",
      axisBorder: "#2a2e39",
      text: "#868b98",
      textStrong: "#ffffff",
      crosshair: "#787b86",
      hollowUpDefault: true,
      maColors: { ma5: "#ffffff", ma10: "#f7b731", ma20: "#e040fb", ma60: "#00e676" },
      bollLine: "rgba(255, 193, 7, 0.65)",
      bollFill: "rgba(255, 193, 7, 0.06)",
    },
    bloomberg_amber: {
      id: "bloomberg_amber",
      name: "彭博终端琥珀",
      desc: "Bloomberg 机构琥珀青调",
      bg: "#070709",
      grid: "#1a1508",
      axisBg: "#0a0906",
      axisBorder: "#2e2410",
      text: "#c79a3b",
      textStrong: "#ffca28",
      crosshair: "#ffb300",
      customUp: "#ff9800",
      customDn: "#00e5ff",
      maColors: { ma5: "#ffe082", ma10: "#40c4ff", ma20: "#ff80ab", ma60: "#b388ff" },
      bollLine: "rgba(255, 179, 0, 0.65)",
      bollFill: "rgba(255, 179, 0, 0.06)",
    },
    cyber_neon: {
      id: "cyber_neon",
      name: "赛博暗夜霓虹",
      desc: "电光青与洋红高饱和度",
      bg: "#070a14",
      grid: "#11192e",
      axisBg: "#080c18",
      axisBorder: "#1e2946",
      text: "#7c8db5",
      textStrong: "#f8fafc",
      crosshair: "#38bdf8",
      customUp: "#ff2a85",
      customDn: "#00f5d4",
      maColors: { ma5: "#fde047", ma10: "#38bdf8", ma20: "#c084fc", ma60: "#4ade80" },
      bollLine: "rgba(56, 189, 248, 0.72)",
      bollFill: "rgba(56, 189, 248, 0.08)",
    },
    paper_light: {
      id: "paper_light",
      name: "极简素雅白昼",
      desc: "清爽研报白底主题",
      bg: "#ffffff",
      grid: "#eef1f6",
      axisBg: "#f8fafc",
      axisBorder: "#e2e8f0",
      text: "#64748b",
      textStrong: "#0f172a",
      crosshair: "#475569",
      lightMode: true,
      maColors: { ma5: "#d97706", ma10: "#2563eb", ma20: "#db2777", ma60: "#0891b2" },
      bollLine: "rgba(37, 99, 235, 0.65)",
      bollFill: "rgba(37, 99, 235, 0.06)",
    },
    warm_slate: {
      id: "warm_slate",
      name: "护眼暖灰松石",
      desc: "夜间长时间复盘低疲劳",
      bg: "#171a1f",
      grid: "#22262e",
      axisBg: "#171a1f",
      axisBorder: "#2d323d",
      text: "#8e96a4",
      textStrong: "#e5e9f0",
      crosshair: "#94a3b8",
      customUp: "#ff7043",
      customDn: "#4db6ac",
      maColors: { ma5: "#ffd54f", ma10: "#64b5f6", ma20: "#ba68c8", ma60: "#81c784" },
      bollLine: "rgba(100, 181, 246, 0.65)",
      bollFill: "rgba(100, 181, 246, 0.06)",
    },
  };

  class SuperChart {
    constructor(container, options = {}) {
      this.container = container;
      this.opts = options;
      this.compact = Boolean(options.compact);

      this.box = document.createElement("div");
      this.box.className = "chart-pane-box";
      this.canvas = document.createElement("canvas");
      this.canvas.className = "chart-pane-canvas";
      this.box.appendChild(this.canvas);

      this.legendEl = document.createElement("div");
      this.legendEl.className = "tv-pane-legend";
      this.box.appendChild(this.legendEl);

      this.segCardEl = document.createElement("div");
      this.segCardEl.className = "ai-seg-card hidden";
      this.box.appendChild(this.segCardEl);

      container.replaceChildren(this.box);
      this.ctx = this.canvas.getContext("2d");

      // State
      this.rawCandles = [];
      this.plotCandles = [];
      this.fullCandles = []; // Full uncut candles when in bar-cut replay
      this.calc = {};
      this.cutIndex = null;
      this.code = "";
      this.name = "";
      this.exchange = "SZSE";
      this.timeframe = options.timeframe || "D";
      this.quote = {};
      this.compareCandles = null;
      this.compareName = "";
      this.strategySignals = [];
      this.strategyOverlays = [];
      this.alertLines = [];
      this.drawings = [];
      this.draftDrawing = null;

      // View & Appearance
      this.skinId = options.skinId || "tv_obsidian";
      this.chartType = options.chartType || "candles";
      this.scaleMode = "normal"; // normal | pct | log
      this.autoScaleY = true;
      this.yZoomFactor = 1.0;
      this.yPanPriceOffset = 0.0;
      this.indicators = Object.assign(
        { ma5: true, ma10: true, ma20: true, ma60: false, boll: true, vol: !this.compact, macd: false, rsi: false },
        options.indicators || {}
      );

      // Visible bar range [startIdx, endIdx] (fractional allowed for smooth pan)
      this.viewStart = 0;
      this.viewEnd = 100;
      this.tool = "crosshair";

      // Pointer, Crosshair & 60fps Physics State
      this.hoverX = null;
      this.hoverY = null;
      this.hoverIdx = null;
      this.dragging = null;
      this.selectedSegment = null; // { i0, i1 }
      this.introProg = 1.0;
      this._introRaf = null;
      this._camRaf = null;
      this._inertiaRaf = null;
      this._panVel = 0;
      this._lastPanX = 0;
      this._lastPanTs = 0;

      this._bindEvents();
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(this.box);
      this.resize();
    }

    destroy() {
      this._destroyed = true;
      if (this._ro) this._ro.disconnect();
      if (this._introRaf) cancelAnimationFrame(this._introRaf);
      if (this._camRaf) cancelAnimationFrame(this._camRaf);
      if (this._inertiaRaf) cancelAnimationFrame(this._inertiaRaf);
      if (this._onWinMove) window.removeEventListener("mousemove", this._onWinMove);
      if (this._onWinUp) window.removeEventListener("mouseup", this._onWinUp);
    }

    _stopMotionLoops() {
      if (this._camRaf) {
        cancelAnimationFrame(this._camRaf);
        this._camRaf = null;
      }
      if (this._inertiaRaf) {
        cancelAnimationFrame(this._inertiaRaf);
        this._inertiaRaf = null;
      }
      this._panVel = 0;
    }

    _startIntroAnim(duration = 260) {
      if (this._introRaf) cancelAnimationFrame(this._introRaf);
      const t0 = performance.now();
      this.introProg = 0.18;
      const step = (now) => {
        if (this._destroyed) return;
        const p = Math.min(1, (now - t0) / duration);
        this.introProg = 0.18 + 0.82 * (1 - Math.pow(1 - p, 3));
        this.render();
        if (p < 1) {
          this._introRaf = requestAnimationFrame(step);
        } else {
          this.introProg = 1.0;
          this._introRaf = null;
        }
      };
      this._introRaf = requestAnimationFrame(step);
    }

    animateViewportTo(targetStart, targetEnd, duration = 310) {
      this._stopMotionLoops();
      const s0 = this.viewStart;
      const e0 = this.viewEnd;
      if (Math.abs(targetStart - s0) < 0.5 && Math.abs(targetEnd - e0) < 0.5) {
        this.viewStart = targetStart;
        this.viewEnd = targetEnd;
        this.render();
        return;
      }
      const t0 = performance.now();
      const step = (now) => {
        if (this._destroyed) return;
        const p = Math.min(1, (now - t0) / duration);
        const ease = 1 - Math.pow(1 - p, 4);
        this.viewStart = s0 + (targetStart - s0) * ease;
        this.viewEnd = e0 + (targetEnd - e0) * ease;
        this.render();
        if (p < 1) {
          this._camRaf = requestAnimationFrame(step);
        } else {
          this._camRaf = null;
        }
      };
      this._camRaf = requestAnimationFrame(step);
    }

    _startInertia() {
      if (this._inertiaRaf) cancelAnimationFrame(this._inertiaRaf);
      if (Math.abs(this._panVel) < 0.08) return;
      const step = () => {
        if (this._destroyed || this.dragging) return;
        const n = this.rawCandles.length;
        const span = this.viewEnd - this.viewStart;
        const nextStart = Math.max(-10, Math.min(n - 4, this.viewStart + this._panVel));
        if (Math.abs(nextStart - this.viewStart) < 1e-4) {
          this._panVel = 0;
          return;
        }
        this.viewStart = nextStart;
        this.viewEnd = this.viewStart + span;
        this._panVel *= 0.87;
        this.render();
        if (Math.abs(this._panVel) >= 0.045) {
          this._inertiaRaf = requestAnimationFrame(step);
        } else {
          this._inertiaRaf = null;
        }
      };
      this._inertiaRaf = requestAnimationFrame(step);
    }

    getSkin() {
      const sk = CHART_SKINS[this.skinId] || CHART_SKINS.tv_obsidian;
      const isIntl = document.body.classList.contains("intl-polarity");
      const up = sk.customUp || (isIntl ? "#089981" : "#f23645");
      const dn = sk.customDn || (isIntl ? "#f23645" : "#089981");
      return { ...sk, up, dn };
    }

    setData(payload, preserveViewport = false) {
      const incoming = (payload.candles || []).map((b) => ({
        time: b.time,
        raw_time: b.raw_time || String(b.time),
        open: Number(b.open),
        high: Number(b.high),
        low: Number(b.low),
        close: Number(b.close),
        volume: Number(b.volume || 0),
        amount: Number(b.amount || 0),
        turnover_ratio: Number(b.turnover_ratio || 0),
        change_pct: b.change_pct != null ? Number(b.change_pct) : null,
      }));
      const symbolChanged = payload.code && payload.code !== this.code;
      this.code = payload.code || this.code;
      this.name = payload.name || this.name;
      this.exchange = payload.exchange || this.exchange;
      this.timeframe = payload.timeframe || this.timeframe;
      this.quote = payload.quote || this.quote || {};

      this.fullCandles = incoming;
      if (symbolChanged) {
        this.cutIndex = null;
        this.selectedSegment = null;
        this.hideSegmentCard();
      }
      this.rawCandles =
        this.cutIndex != null ? this.fullCandles.slice(0, Math.min(this.fullCandles.length, this.cutIndex + 1)) : incoming;

      this._recomputeIndicators();

      const n = this.rawCandles.length;
      const shouldIntro = (!preserveViewport || symbolChanged) && n > 0;
      if (!preserveViewport || symbolChanged || this.viewEnd <= 0) {
        const vis = this.compact ? Math.min(n, 65) : Math.min(n, 115);
        this.viewStart = Math.max(0, n - vis);
        this.viewEnd = Math.max(10, n + (this.compact ? 2 : 5));
        this.autoScaleY = true;
        this.yZoomFactor = 1.0;
        this.yPanPriceOffset = 0.0;
      } else {
        // Keep trailing edge pinned if user was watching latest bar
        const span = Math.max(12, this.viewEnd - this.viewStart);
        if (this.viewEnd >= n - 6) {
          this.viewEnd = n + (this.compact ? 2 : 5);
          this.viewStart = Math.max(0, this.viewEnd - span);
        }
      }
      if (shouldIntro) {
        this._startIntroAnim(this.compact ? 220 : 270);
      } else {
        this.render();
      }
      this._updateLegend(this.hoverIdx != null ? this.hoverIdx : this.rawCandles.length - 1);
    }

    _recomputeIndicators() {
      const src = this.chartType === "heikin" ? window.QTInd.heikinAshi(this.rawCandles) : this.rawCandles;
      this.plotCandles = src;
      const closes = this.rawCandles.map((c) => c.close);
      const vols = this.rawCandles.map((c) => c.volume);
      this.calc = {
        ma5: window.QTInd.sma(closes, 5),
        ma10: window.QTInd.sma(closes, 10),
        ma20: window.QTInd.sma(closes, 20),
        ma60: window.QTInd.sma(closes, 60),
        boll: window.QTInd.boll(closes, 20, 2),
        volMa5: window.QTInd.sma(vols, 5),
        macd: window.QTInd.macd(closes, 12, 26, 9),
        rsi: window.QTInd.rsi(closes, 14),
      };
    }

    setSkin(skinId) {
      this.skinId = skinId;
      this.render();
      this._updateLegend(this.hoverIdx != null ? this.hoverIdx : this.rawCandles.length - 1);
    }

    setChartType(chartType) {
      this.chartType = chartType;
      this._recomputeIndicators();
      this.render();
    }

    setIndicators(indMap) {
      this.indicators = { ...this.indicators, ...indMap };
      this.render();
      this._updateLegend(this.hoverIdx != null ? this.hoverIdx : this.rawCandles.length - 1);
    }

    setTool(tool) {
      this.tool = tool;
      this.canvas.style.cursor = tool === "crosshair" ? "crosshair" : "cell";
      this.render();
    }

    setScaleMode(mode) {
      this.scaleMode = mode;
      this.render();
    }

    resetAutoScale() {
      this.autoScaleY = true;
      this.yZoomFactor = 1.0;
      this.yPanPriceOffset = 0.0;
      this.render();
    }

    zoomByFactor(factor = 0.82) {
      const n = this.rawCandles.length;
      if (!n) return;
      this._stopMotionLoops();
      const span = Math.max(12, this.viewEnd - this.viewStart);
      const newSpan = Math.max(12, Math.min(Math.max(80, n + 25), span * factor));
      // Anchor on hovered bar if crosshair is active, otherwise keep right edge pinned
      if (this.hoverIdx != null && this.hoverIdx >= 0 && this.hoverIdx < n) {
        const ratio = Math.max(0.1, Math.min(0.95, (this.hoverIdx - this.viewStart) / span));
        this.viewStart = this.hoverIdx - ratio * newSpan;
        this.viewEnd = this.viewStart + newSpan;
        const g = this._layoutGeometry();
        const st = this._visibleStats();
        this.hoverX = this._idxToX(this.hoverIdx, g.plotW);
        this.hoverY = this._priceToY(this.rawCandles[this.hoverIdx].close, st, g);
      } else {
        const rightEdge = Math.min(n + 5, this.viewEnd);
        this.viewEnd = rightEdge;
        this.viewStart = rightEdge - newSpan;
      }
      this.render();
    }

    stepCrosshair(delta = -1) {
      const n = this.rawCandles.length;
      if (!n) return;
      this._stopMotionLoops();
      const span = Math.max(12, this.viewEnd - this.viewStart);
      let nextIdx;
      if (this.hoverIdx == null) {
        nextIdx = delta < 0 ? Math.min(n - 1, Math.floor(this.viewEnd) - 1) : Math.max(0, Math.ceil(this.viewStart));
        nextIdx = Math.max(0, Math.min(n - 1, nextIdx));
      } else {
        nextIdx = Math.max(0, Math.min(n - 1, this.hoverIdx + delta));
      }
      // Keep stepped candle cleanly inside viewport
      const pad = Math.min(5, Math.max(2, Math.floor(span * 0.08)));
      if (nextIdx < this.viewStart + pad) {
        this.viewStart = Math.max(-2, nextIdx - pad);
        this.viewEnd = this.viewStart + span;
      } else if (nextIdx > this.viewEnd - pad) {
        this.viewEnd = Math.min(n + 5, nextIdx + pad);
        this.viewStart = this.viewEnd - span;
      }
      this.hoverIdx = nextIdx;
      const g = this._layoutGeometry();
      const st = this._visibleStats();
      this.hoverX = this._idxToX(nextIdx, g.plotW);
      this.hoverY = this._priceToY(this.rawCandles[nextIdx].close, st, g);
      this._updateLegend(nextIdx);
      this.render();
    }

    jumpCrosshair(edge = "end") {
      const n = this.rawCandles.length;
      if (!n) return;
      this._stopMotionLoops();
      const span = Math.max(12, this.viewEnd - this.viewStart);
      if (edge === "start") {
        this.viewStart = 0;
        this.viewEnd = Math.min(n + 5, span);
        this.hoverIdx = 0;
      } else {
        this.viewEnd = n + 4;
        this.viewStart = Math.max(0, this.viewEnd - span);
        this.hoverIdx = n - 1;
      }
      const g = this._layoutGeometry();
      const st = this._visibleStats();
      this.hoverX = this._idxToX(this.hoverIdx, g.plotW);
      this.hoverY = this._priceToY(this.rawCandles[this.hoverIdx].close, st, g);
      this._updateLegend(this.hoverIdx);
      this.render();
    }

    clearCrosshair() {
      this.hoverIdx = null;
      this.hoverX = null;
      this.hoverY = null;
      this._updateLegend(this.rawCandles.length - 1);
      this.render();
    }

    setRangePreset(preset) {
      const n = this.rawCandles.length;
      if (!n) return;
      const mapBars = { "5D": 15, "1M": 23, "3M": 66, "6M": 130, YTD: 220, "1Y": 250, "5Y": 1250, ALL: n };
      const cnt = mapBars[preset] || 120;
      this.autoScaleY = true;
      this.yZoomFactor = 1.0;
      this.yPanPriceOffset = 0.0;
      this.animateViewportTo(Math.max(0, n - cnt), n + 4, 300);
    }

    setAlertLines(lines) {
      this.alertLines = lines || [];
      this.render();
    }

    setStrategyResult(signals, overlays) {
      this.strategySignals = signals || [];
      this.strategyOverlays = overlays || [];
      this.render();
    }

    setCompare(name, candles) {
      this.compareName = name || "";
      this.compareCandles = candles || null;
      this.render();
    }

    clearDrawings() {
      this.drawings = [];
      this.selectedSegment = null;
      this.hideSegmentCard();
      this.render();
    }

    getCurrentCutTime() {
      if (this.cutIndex == null || !this.fullCandles.length) return "";
      const b = this.fullCandles[Math.min(this.fullCandles.length - 1, Math.max(0, this.cutIndex))];
      return String(b?.raw_time || b?.time || "");
    }

    setBarReplayCutIndex(idx) {
      if (!this.fullCandles.length) return false;
      const clamped = Math.max(0, Math.min(this.fullCandles.length - 1, Number(idx || 0)));
      this.cutIndex = clamped;
      this.rawCandles = this.fullCandles.slice(0, clamped + 1);
      this._recomputeIndicators();
      const span = Math.max(20, Math.min(this.rawCandles.length, Math.round(this.viewEnd - this.viewStart) || 90));
      this.viewEnd = this.rawCandles.length;
      this.viewStart = Math.max(0, this.viewEnd - span);
      this.render();
      this._updateLegend(this.rawCandles.length - 1);
      return true;
    }

    setBarReplayCutoffTime(cutoffTime) {
      if (!this.fullCandles.length || !cutoffTime) return false;
      const target = String(cutoffTime).trim();
      const isDateOnly = target.length <= 10;
      let matchIdx = -1;
      for (let i = 0; i < this.fullCandles.length; i++) {
        const raw = String(this.fullCandles[i].raw_time || this.fullCandles[i].time || "");
        const cmp = isDateOnly ? raw.slice(0, 10) : raw.length <= 10 ? `${raw} 15:00` : raw.slice(0, target.length);
        if (cmp <= target) matchIdx = i;
        else break;
      }
      if (matchIdx < 0) matchIdx = Math.min(this.fullCandles.length - 1, Math.max(0, Math.floor(this.fullCandles.length * 0.5)));
      return this.setBarReplayCutIndex(matchIdx);
    }

    stepBarReplay() {
      if (this.cutIndex == null) return false;
      if (this.cutIndex < this.fullCandles.length - 1) {
        this.cutIndex += 1;
        this.rawCandles = this.fullCandles.slice(0, this.cutIndex + 1);
        this._recomputeIndicators();
        this.render();
        this._updateLegend(this.rawCandles.length - 1);
        return true;
      }
      return false;
    }

    exitBarReplay() {
      this.cutIndex = null;
      this.rawCandles = this.fullCandles.slice();
      this._recomputeIndicators();
      this.render();
      this._updateLegend(this.rawCandles.length - 1);
    }

    exportPNG() {
      return this.canvas.toDataURL("image/png");
    }

    resize() {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(100, this.box.clientWidth);
      const h = Math.max(80, this.box.clientHeight);
      this.W = w;
      this.H = h;
      this.dpr = dpr;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.render();
    }

    _layoutGeometry() {
      const rightAxisW = this.compact ? 52 : 66;
      const bottomAxisH = this.compact ? 20 : 25;
      const plotW = Math.max(40, this.W - rightAxisW);
      const totalPlotH = Math.max(40, this.H - bottomAxisH);

      const hasSubOsc = !this.compact && (this.indicators.macd || this.indicators.rsi);
      const subOscH = hasSubOsc ? Math.round(totalPlotH * 0.23) : 0;
      const mainAndVolH = totalPlotH - subOscH;
      const volH = this.indicators.vol ? Math.round(mainAndVolH * (this.compact ? 0.16 : 0.19)) : 0;
      const priceH = mainAndVolH - volH;

      return {
        rightAxisW,
        bottomAxisH,
        plotW,
        totalPlotH,
        priceTop: 0,
        priceH,
        volTop: priceH,
        volH,
        oscTop: mainAndVolH,
        oscH: subOscH,
      };
    }

    _visibleStats() {
      const n = this.plotCandles.length;
      if (!n) return { iStart: 0, iEnd: 0, minP: 0, maxP: 100, maxV: 1, baseP: 1 };
      const iStart = Math.max(0, Math.floor(this.viewStart));
      const iEnd = Math.min(n - 1, Math.ceil(this.viewEnd));
      let minP = Infinity;
      let maxP = -Infinity;
      let maxV = 1;
      const baseP = this.plotCandles[iStart] ? this.plotCandles[iStart].close : 1;

      for (let i = iStart; i <= iEnd; i++) {
        const b = this.plotCandles[i];
        if (!b) continue;
        if (b.low < minP) minP = b.low;
        if (b.high > maxP) maxP = b.high;
        if (b.volume > maxV) maxV = b.volume;
        if (this.indicators.boll && this.calc.boll) {
          const bu = this.calc.boll.up[i];
          const bd = this.calc.boll.lo[i];
          if (bu != null && bu > maxP) maxP = bu;
          if (bd != null && bd < minP) minP = bd;
        }
      }
      if (!Number.isFinite(minP) || !Number.isFinite(maxP)) {
        minP = 0;
        maxP = 100;
      }
      const pad = Math.max((maxP - minP) * 0.09, maxP * 0.01, 0.05);
      minP -= pad;
      maxP += pad;

      if (!this.autoScaleY) {
        const mid = (minP + maxP) / 2 + this.yPanPriceOffset;
        const half = ((maxP - minP) / 2) * this.yZoomFactor;
        minP = mid - half;
        maxP = mid + half;
      }
      return { iStart, iEnd, minP, maxP, maxV, baseP };
    }

    _idxToX(idx, plotW) {
      const span = Math.max(5, this.viewEnd - this.viewStart);
      return ((idx + 0.5 - this.viewStart) / span) * plotW;
    }

    _xToIdx(x, plotW) {
      const span = Math.max(5, this.viewEnd - this.viewStart);
      return Math.round((x / plotW) * span + this.viewStart - 0.5);
    }

    _priceToY(p, st, geom) {
      const top = geom.priceTop + 8;
      const h = Math.max(20, geom.priceH - 16);
      if (this.scaleMode === "log") {
        const lp = Math.log(Math.max(p, 1e-4));
        const lMin = Math.log(Math.max(st.minP, 1e-4));
        const lMax = Math.log(Math.max(st.maxP, 1e-3));
        return top + ((lMax - lp) / Math.max(lMax - lMin, 1e-6)) * h;
      }
      return top + ((st.maxP - p) / Math.max(st.maxP - st.minP, 1e-6)) * h;
    }

    _yToPrice(y, st, geom) {
      const top = geom.priceTop + 8;
      const h = Math.max(20, geom.priceH - 16);
      const ratio = (y - top) / h;
      if (this.scaleMode === "log") {
        const lMin = Math.log(Math.max(st.minP, 1e-4));
        const lMax = Math.log(Math.max(st.maxP, 1e-3));
        return Math.exp(lMax - ratio * (lMax - lMin));
      }
      return st.maxP - ratio * (st.maxP - st.minP);
    }

    render() {
      if (!this.ctx || !this.W || !this.H) return;
      const ctx = this.ctx;
      const sk = this.getSkin();
      const g = this._layoutGeometry();
      const st = this._visibleStats();

      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      // 1. Background
      ctx.fillStyle = sk.bg;
      ctx.fillRect(0, 0, this.W, this.H);

      const n = this.plotCandles.length;
      const span = Math.max(5, this.viewEnd - this.viewStart);
      const barStep = g.plotW / span;
      const candleW = Math.max(1.2, Math.min(26, barStep * 0.72));

      // 2. Grid lines (Horizontal & Vertical)
      ctx.strokeStyle = sk.grid;
      ctx.lineWidth = 1;
      const hSteps = this.compact ? 4 : 6;
      for (let k = 0; k <= hSteps; k++) {
        const p = st.minP + ((hSteps - k) / hSteps) * (st.maxP - st.minP);
        const y = Math.round(this._priceToY(p, st, g)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(g.plotW, y);
        ctx.stroke();
      }

      const maxXTicks = Math.max(1.6, g.plotW / 115);
      const vStride = Math.max(6, Math.round(span / maxXTicks));
      for (let i = Math.floor(st.iStart / vStride) * vStride; i <= st.iEnd; i += vStride) {
        if (i < 0 || i >= n) continue;
        const x = Math.round(this._idxToX(i, g.plotW)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, g.totalPlotH);
        ctx.stroke();
      }

      // Clip to main plot region
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, g.plotW, g.totalPlotH);
      ctx.clip();

      // 3. Selected K-Line Segment Highlight Zone (选中K线段落问AI)
      if (this.selectedSegment && n > 0) {
        const s0 = Math.max(0, Math.min(this.selectedSegment.i0, this.selectedSegment.i1));
        const s1 = Math.min(n - 1, Math.max(this.selectedSegment.i0, this.selectedSegment.i1));
        const x0 = this._idxToX(s0, g.plotW) - barStep * 0.45;
        const x1 = this._idxToX(s1, g.plotW) + barStep * 0.45;
        const grad = ctx.createLinearGradient(x0, 0, x1, 0);
        grad.addColorStop(0, "rgba(139, 92, 246, 0.19)");
        grad.addColorStop(1, "rgba(41, 98, 255, 0.19)");
        ctx.fillStyle = grad;
        ctx.fillRect(x0, 0, Math.max(4, x1 - x0), g.priceH + g.volH);

        ctx.strokeStyle = "#8b5cf6";
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(x0, 0);
        ctx.lineTo(x0, g.priceH + g.volH);
        ctx.moveTo(x1, 0);
        ctx.lineTo(x1, g.priceH + g.volH);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 4. Bollinger Band Shaded Channel
      if (this.indicators.boll && this.calc && this.calc.boll && n > 1) {
        const { up, mid, lo } = this.calc.boll;
        ctx.beginPath();
        let started = false;
        const lowerPts = [];
        for (let i = st.iStart; i <= st.iEnd; i++) {
          if (up[i] == null || lo[i] == null) continue;
          const x = this._idxToX(i, g.plotW);
          const yu = this._priceToY(up[i], st, g);
          const yl = this._priceToY(lo[i], st, g);
          if (!started) {
            ctx.moveTo(x, yu);
            started = true;
          } else {
            ctx.lineTo(x, yu);
          }
          lowerPts.push([x, yl]);
        }
        for (let j = lowerPts.length - 1; j >= 0; j--) {
          ctx.lineTo(lowerPts[j][0], lowerPts[j][1]);
        }
        if (started) {
          ctx.closePath();
          ctx.fillStyle = sk.bollFill;
          ctx.fill();
        }
        this._drawSeriesLine(ctx, up, st, g, sk.bollLine, 1.1);
        this._drawSeriesLine(ctx, mid, st, g, "rgba(247, 183, 49, 0.55)", 1.0, [3, 3]);
        this._drawSeriesLine(ctx, lo, st, g, sk.bollLine, 1.1);
      }

      // 5. Main Price Series (6 Chart Styles!)
      if (n > 0) {
        if (this.chartType === "area" || this.chartType === "line") {
          ctx.beginPath();
          let firstX = null;
          let lastX = null;
          for (let i = st.iStart; i <= st.iEnd; i++) {
            const b = this.plotCandles[i];
            const x = this._idxToX(i, g.plotW);
            const y = this._priceToY(b.close, st, g);
            if (firstX == null) {
              firstX = x;
              ctx.moveTo(x, y);
            } else {
              ctx.lineTo(x, y);
            }
            lastX = x;
          }
          ctx.strokeStyle = "#2962ff";
          ctx.lineWidth = 2;
          ctx.stroke();
          if (this.chartType === "area" && firstX != null && lastX != null) {
            ctx.lineTo(lastX, g.priceH);
            ctx.lineTo(firstX, g.priceH);
            ctx.closePath();
            const ag = ctx.createLinearGradient(0, 0, 0, g.priceH);
            ag.addColorStop(0, "rgba(41, 98, 255, 0.34)");
            ag.addColorStop(1, "rgba(41, 98, 255, 0.0)");
            ctx.fillStyle = ag;
            ctx.fill();
          }
        } else {
          const midY = g.priceTop + g.priceH * 0.5;
          const ip = this.introProg ?? 1.0;
          const easeY = (yv) => (ip < 0.999 ? midY + (yv - midY) * ip : yv);

          for (let i = st.iStart; i <= st.iEnd; i++) {
            const b = this.plotCandles[i];
            if (!b) continue;
            const x = this._idxToX(i, g.plotW);
            const yo = easeY(this._priceToY(b.open, st, g));
            const yh = easeY(this._priceToY(b.high, st, g));
            const yl = easeY(this._priceToY(b.low, st, g));
            const yc = easeY(this._priceToY(b.close, st, g));
            const isUp = b.close >= b.open;
            const col = isUp ? sk.up : sk.dn;

            ctx.strokeStyle = col;
            ctx.fillStyle = col;
            ctx.lineWidth = 1.2;

            if (this.chartType === "bars") {
              // OHLC Bar
              const tickW = Math.max(2, candleW * 0.52);
              ctx.beginPath();
              ctx.moveTo(x, yh);
              ctx.lineTo(x, yl);
              ctx.moveTo(x - tickW, yo);
              ctx.lineTo(x, yo);
              ctx.moveTo(x, yc);
              ctx.lineTo(x + tickW, yc);
              ctx.stroke();
            } else {
              // Wick
              ctx.beginPath();
              ctx.moveTo(x, yh);
              ctx.lineTo(x, yl);
              ctx.stroke();

              const top = Math.min(yo, yc);
              const bh = Math.max(1.4, Math.abs(yc - yo));
              const hollow = (this.chartType === "hollow" || sk.hollowUpDefault) && isUp && candleW >= 3;
              if (hollow) {
                ctx.fillStyle = sk.bg;
                ctx.fillRect(x - candleW / 2, top, candleW, bh);
                ctx.strokeRect(x - candleW / 2 + 0.5, top + 0.5, Math.max(1, candleW - 1), Math.max(1, bh - 1));
              } else {
                ctx.fillRect(x - candleW / 2, top, candleW, bh);
              }
            }
          }
        }
      }

      // 6. Moving Averages & Compare Overlay
      if (this.calc) {
        if (this.indicators.ma5) this._drawSeriesLine(ctx, this.calc.ma5, st, g, sk.maColors.ma5, 1.7);
        if (this.indicators.ma10) this._drawSeriesLine(ctx, this.calc.ma10, st, g, sk.maColors.ma10, 1.35);
        if (this.indicators.ma20) this._drawSeriesLine(ctx, this.calc.ma20, st, g, sk.maColors.ma20, 1.35);
        if (this.indicators.ma60) this._drawSeriesLine(ctx, this.calc.ma60, st, g, sk.maColors.ma60, 1.35);
      }

      if (this.compareCandles && this.compareCandles.length > 2 && n > 2) {
        // Normalize compare series to current st.baseP at st.iStart
        const cLen = this.compareCandles.length;
        const cStartIdx = Math.max(0, cLen - (n - st.iStart));
        const cBase = this.compareCandles[cStartIdx] ? this.compareCandles[cStartIdx].close : 1;
        ctx.beginPath();
        let started = false;
        for (let i = st.iStart; i <= st.iEnd; i++) {
          const ci = cLen - (n - i);
          if (ci < 0 || ci >= cLen) continue;
          const mappedP = st.baseP * (this.compareCandles[ci].close / Math.max(cBase, 1e-6));
          const x = this._idxToX(i, g.plotW);
          const y = this._priceToY(mappedP, st, g);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 7. Quant Lab Strategy Overlays & Buy/Sell Markers
      if (this.strategyOverlays && this.strategyOverlays.length) {
        const timeMap = new Map();
        this.rawCandles.forEach((b, idx) => timeMap.set(b.raw_time, idx));
        this.strategyOverlays.forEach((ov) => {
          ctx.beginPath();
          let started = false;
          ov.data.forEach((pt) => {
            const idx = timeMap.get(pt.time);
            if (idx == null || idx < st.iStart || idx > st.iEnd) return;
            const x = this._idxToX(idx, g.plotW);
            const y = this._priceToY(pt.value, st, g);
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          });
          ctx.strokeStyle = ov.color || "#10b981";
          ctx.lineWidth = 1.9;
          ctx.stroke();
        });
      }

      if (this.strategySignals && this.strategySignals.length) {
        this.strategySignals.forEach((sig) => {
          const idx = sig.bar_idx;
          if (idx == null || idx < st.iStart || idx > st.iEnd || !this.plotCandles[idx]) return;
          const b = this.plotCandles[idx];
          const x = this._idxToX(idx, g.plotW);
          const isBuy = sig.type === "buy";
          const y = isBuy ? this._priceToY(b.low, st, g) + 14 : this._priceToY(b.high, st, g) - 14;
          ctx.fillStyle = isBuy ? "#2962ff" : "#ec407a";
          ctx.beginPath();
          if (isBuy) {
            ctx.moveTo(x, y - 8);
            ctx.lineTo(x - 5.5, y + 2);
            ctx.lineTo(x + 5.5, y + 2);
          } else {
            ctx.moveTo(x, y + 8);
            ctx.lineTo(x - 5.5, y - 2);
            ctx.lineTo(x + 5.5, y - 2);
          }
          ctx.closePath();
          ctx.fill();
        });
      }

      // 8. Alert Horizontal Lines, Latest Price Dashed Line & Live Edge Beacon
      if (n > 0) {
        const lastC = this.rawCandles[n - 1].close;
        const prevC = n >= 2 ? this.rawCandles[n - 2].close : this.rawCandles[0].open;
        const ly = Math.round(this._priceToY(lastC, st, g)) + 0.5;
        const edgeCol = lastC >= prevC ? sk.up : sk.dn;
        ctx.strokeStyle = edgeCol;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(0, ly);
        ctx.lineTo(g.plotW, ly);
        ctx.stroke();
        ctx.setLineDash([]);

        if (st.iEnd >= n - 1) {
          const lx = this._idxToX(n - 1, g.plotW);
          if (lx >= 0 && lx <= g.plotW) {
            ctx.beginPath();
            ctx.arc(lx, ly, this.compact ? 4.5 : 6, 0, Math.PI * 2);
            ctx.fillStyle = `${edgeCol}33`;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(lx, ly, this.compact ? 2 : 2.6, 0, Math.PI * 2);
            ctx.fillStyle = edgeCol;
            ctx.fill();
          }
        }
      }

      this.alertLines.forEach((al) => {
        if (!al.price) return;
        const ay = Math.round(this._priceToY(al.price, st, g)) + 0.5;
        if (ay < 0 || ay > g.priceH) return;
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 1.1;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(0, ay);
        ctx.lineTo(g.plotW, ay);
        ctx.stroke();
        ctx.setLineDash([]);
      });

      // 9. User Drawings (Trendlines, Horizontal Lines, Rectangles, Measure Ruler)
      const allDrawings = this.draftDrawing ? [...this.drawings, this.draftDrawing] : this.drawings;
      allDrawings.forEach((d) => this._renderDrawing(ctx, d, st, g));

      // 10. Volume Sub-pane
      if (g.volH > 0 && n > 0) {
        ctx.strokeStyle = sk.axisBorder;
        ctx.beginPath();
        ctx.moveTo(0, g.volTop + 0.5);
        ctx.lineTo(g.plotW, g.volTop + 0.5);
        ctx.stroke();

        for (let i = st.iStart; i <= st.iEnd; i++) {
          const b = this.rawCandles[i];
          if (!b) continue;
          const x = this._idxToX(i, g.plotW);
          const vh = Math.max(1, (b.volume / Math.max(st.maxV, 1)) * (g.volH - 8) * (this.introProg ?? 1));
          const isUp = b.close >= b.open;
          ctx.fillStyle = isUp ? `${sk.up}88` : `${sk.dn}88`;
          ctx.fillRect(x - candleW / 2, g.volTop + g.volH - vh, candleW, vh);
        }
        // Volume MA5 line
        if (this.calc && this.calc.volMa5) {
          ctx.beginPath();
          let started = false;
          for (let i = st.iStart; i <= st.iEnd; i++) {
            const mv = this.calc.volMa5[i];
            if (mv == null) continue;
            const x = this._idxToX(i, g.plotW);
            const y = g.volTop + g.volH - (mv / Math.max(st.maxV, 1)) * (g.volH - 8);
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
          ctx.strokeStyle = "#f7b731";
          ctx.lineWidth = 1.15;
          ctx.stroke();
        }
      }

      // 11. MACD / RSI Sub-pane
      if (g.oscH > 0 && n > 0 && this.calc) {
        ctx.strokeStyle = sk.axisBorder;
        ctx.beginPath();
        ctx.moveTo(0, g.oscTop + 0.5);
        ctx.lineTo(g.plotW, g.oscTop + 0.5);
        ctx.stroke();

        if (this.indicators.macd && this.calc.macd) {
          const { dif, dea, hist } = this.calc.macd;
          let maxAbs = 0.01;
          for (let i = st.iStart; i <= st.iEnd; i++) {
            maxAbs = Math.max(maxAbs, Math.abs(dif[i] || 0), Math.abs(dea[i] || 0), Math.abs(hist[i] || 0));
          }
          const midY = g.oscTop + g.oscH / 2;
          const oy = (v) => midY - (v / maxAbs) * (g.oscH * 0.42);
          for (let i = st.iStart; i <= st.iEnd; i++) {
            const hv = hist[i] || 0;
            const x = this._idxToX(i, g.plotW);
            const yv = oy(hv);
            ctx.fillStyle = hv >= 0 ? sk.up : sk.dn;
            ctx.fillRect(x - candleW * 0.4, Math.min(midY, yv), Math.max(1.2, candleW * 0.8), Math.max(1, Math.abs(yv - midY)));
          }
          this._drawOscLine(ctx, dif, st, g, oy, "#2962ff");
          this._drawOscLine(ctx, dea, st, g, oy, "#f7b731");
        } else if (this.indicators.rsi && this.calc.rsi) {
          const rsiArr = this.calc.rsi;
          const oy = (v) => g.oscTop + g.oscH - 6 - ((v || 50) / 100) * (g.oscH - 12);
          ctx.strokeStyle = "rgba(139, 92, 246, 0.35)";
          ctx.setLineDash([3, 3]);
          [30, 70].forEach((lvl) => {
            ctx.beginPath();
            ctx.moveTo(0, oy(lvl));
            ctx.lineTo(g.plotW, oy(lvl));
            ctx.stroke();
          });
          ctx.setLineDash([]);
          this._drawOscLine(ctx, rsiArr, st, g, oy, "#a78bfa");
        }
      }

      // 12. Crosshair Inside Plot
      if (this.hoverX != null && this.hoverY != null && this.hoverX <= g.plotW && this.hoverY <= g.totalPlotH) {
        ctx.strokeStyle = sk.crosshair;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(this.hoverX + 0.5, 0);
        ctx.lineTo(this.hoverX + 0.5, g.totalPlotH);
        ctx.moveTo(0, this.hoverY + 0.5);
        ctx.lineTo(g.plotW, this.hoverY + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.restore(); // end plot clip

      // 13. Right Y-Axis & Bottom X-Axis
      ctx.fillStyle = sk.axisBg;
      ctx.fillRect(g.plotW, 0, g.rightAxisW, this.H);
      ctx.fillRect(0, g.totalPlotH, this.W, g.bottomAxisH);

      ctx.strokeStyle = sk.axisBorder;
      ctx.beginPath();
      ctx.moveTo(g.plotW + 0.5, 0);
      ctx.lineTo(g.plotW + 0.5, this.H);
      ctx.moveTo(0, g.totalPlotH + 0.5);
      ctx.lineTo(this.W, g.totalPlotH + 0.5);
      ctx.stroke();

      ctx.fillStyle = sk.text;
      ctx.font = `${this.compact ? 10 : 11}px -apple-system, BlinkMacSystemFont, Inter, monospace`;
      ctx.textAlign = "left";
      for (let k = 0; k <= hSteps; k++) {
        const p = st.minP + ((hSteps - k) / hSteps) * (st.maxP - st.minP);
        const y = this._priceToY(p, st, g);
        const txt =
          this.scaleMode === "pct"
            ? `${(((p - st.baseP) / Math.max(st.baseP, 1e-6)) * 100).toFixed(1)}%`
            : p.toFixed(p >= 100 ? 2 : p < 5 ? 3 : 2);
        ctx.fillText(txt, g.plotW + 6, y + 3.5);
      }

      // Current Latest Price Pill on Right Axis
      if (n > 0) {
        const lastB = this.rawCandles[n - 1];
        const prevC = n >= 2 ? this.rawCandles[n - 2].close : lastB.open;
        const ly = Math.max(10, Math.min(g.priceH - 10, this._priceToY(lastB.close, st, g)));
        ctx.fillStyle = lastB.close >= prevC ? sk.up : sk.dn;
        ctx.fillRect(g.plotW + 1, ly - 9, g.rightAxisW - 2, 18);
        ctx.fillStyle = "#ffffff";
        ctx.font = `bold ${this.compact ? 10 : 11}px -apple-system, Inter, monospace`;
        ctx.fillText(lastB.close.toFixed(lastB.close < 5 ? 3 : 2), g.plotW + 5, ly + 4);
      }

      // Crosshair Price & Time Pills on Axes
      if (this.hoverX != null && this.hoverY != null && this.hoverX <= g.plotW && this.hoverY <= g.priceH) {
        const hp = this._yToPrice(this.hoverY, st, g);
        ctx.fillStyle = "#2a3042";
        ctx.fillRect(g.plotW + 1, this.hoverY - 9, g.rightAxisW - 2, 18);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(hp.toFixed(hp < 5 ? 3 : 2), g.plotW + 5, this.hoverY + 4);
      }

      // Bottom Time Labels
      ctx.fillStyle = sk.text;
      ctx.font = `${this.compact ? 10 : 11}px -apple-system, Inter, sans-serif`;
      ctx.textAlign = "center";
      for (let i = Math.floor(st.iStart / vStride) * vStride; i <= st.iEnd; i += vStride) {
        if (i < 0 || i >= n) continue;
        const x = this._idxToX(i, g.plotW);
        if (x < 24 || x > g.plotW - 24) continue;
        const rt = this.rawCandles[i].raw_time || "";
        const lbl = rt.length > 10 ? rt.slice(5, 16) : rt.slice(2, 10);
        ctx.fillText(lbl, x, g.totalPlotH + (this.compact ? 14 : 16));
      }

      if (this.hoverIdx != null && this.rawCandles[this.hoverIdx] && this.hoverX != null && this.hoverX <= g.plotW) {
        const hTime = this.rawCandles[this.hoverIdx].raw_time;
        const tw = Math.max(68, hTime.length * 6.5);
        const tx = Math.max(tw / 2, Math.min(g.plotW - tw / 2, this.hoverX));
        ctx.fillStyle = "#2a3042";
        ctx.fillRect(tx - tw / 2, g.totalPlotH + 2, tw, g.bottomAxisH - 4);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(hTime, tx, g.totalPlotH + 15);
      }

      ctx.restore();
    }

    _drawSeriesLine(ctx, arr, st, g, color, width = 1.4, dash = null) {
      if (!arr) return;
      ctx.save();
      ctx.beginPath();
      if (dash) ctx.setLineDash(dash);
      let started = false;
      for (let i = st.iStart; i <= st.iEnd; i++) {
        const v = arr[i];
        if (v == null) continue;
        const x = this._idxToX(i, g.plotW);
        const y = this._priceToY(v, st, g);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
      ctx.restore();
    }

    _drawOscLine(ctx, arr, st, g, oyFn, color) {
      ctx.beginPath();
      let started = false;
      for (let i = st.iStart; i <= st.iEnd; i++) {
        if (arr[i] == null) continue;
        const x = this._idxToX(i, g.plotW);
        const y = oyFn(arr[i]);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.35;
      ctx.stroke();
    }

    _renderDrawing(ctx, d, st, g) {
      ctx.save();
      if (d.type === "hline") {
        const y = this._priceToY(d.p1, st, g);
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(g.plotW, y);
        ctx.stroke();
        ctx.fillStyle = "#0284c7";
        ctx.fillRect(g.plotW - 58, y - 9, 56, 17);
        ctx.fillStyle = "#fff";
        ctx.font = "10.5px monospace";
        ctx.fillText(d.p1.toFixed(2), g.plotW - 52, y + 3.5);
      } else if (d.type === "trendline") {
        const x1 = this._idxToX(d.i1, g.plotW);
        const y1 = this._priceToY(d.p1, st, g);
        const x2 = this._idxToX(d.i2, g.plotW);
        const y2 = this._priceToY(d.p2, st, g);
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        [
          [x1, y1],
          [x2, y2],
        ].forEach(([cx, cy]) => {
          ctx.beginPath();
          ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
          ctx.fillStyle = "#f59e0b";
          ctx.fill();
        });
      } else if (d.type === "rect" || d.type === "measure") {
        const x1 = this._idxToX(d.i1, g.plotW);
        const y1 = this._priceToY(d.p1, st, g);
        const x2 = this._idxToX(d.i2, g.plotW);
        const y2 = this._priceToY(d.p2, st, g);
        const rx = Math.min(x1, x2);
        const ry = Math.min(y1, y2);
        const rw = Math.abs(x2 - x1);
        const rh = Math.abs(y2 - y1);
        const isUp = d.p2 >= d.p1;
        ctx.fillStyle = d.type === "measure" ? (isUp ? "rgba(41,98,255,0.18)" : "rgba(242,54,69,0.18)") : "rgba(56,189,248,0.12)";
        ctx.strokeStyle = d.type === "measure" ? (isUp ? "#3b82f6" : "#f23645") : "#38bdf8";
        ctx.lineWidth = 1.3;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);

        if (d.type === "measure") {
          const diff = d.p2 - d.p1;
          const pct = (diff / Math.max(d.p1, 1e-6)) * 100;
          const barsCnt = Math.abs(d.i2 - d.i1) + 1;
          const lbl = `${diff >= 0 ? "+" : ""}${diff.toFixed(2)} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%) · ${barsCnt}根K线`;
          ctx.fillStyle = "#1e293b";
          ctx.fillRect(rx + rw / 2 - 84, ry - 22, 168, 19);
          ctx.fillStyle = "#fff";
          ctx.font = "11px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(lbl, rx + rw / 2, ry - 9);
        }
      }
      ctx.restore();
    }

    _updateLegend(idx) {
      if (!this.legendEl) return;
      const n = this.rawCandles.length;
      if (!n) {
        this.legendEl.innerHTML = "";
        return;
      }
      const i = Math.max(0, Math.min(n - 1, idx != null ? idx : n - 1));
      const b = this.rawCandles[i];
      const prevBar = i > 0 ? this.rawCandles[i - 1] : null;
      const prev = prevBar ? prevBar.close : b.open;
      const chg = b.close - prev;
      const pct = prev > 0 ? (chg / prev) * 100 : 0;

      if (this.opts.onHoverBar && !this.compact) {
        this.opts.onHoverBar({
          bar: b,
          prevBar,
          idx: i,
          candles: this.rawCandles,
          calc: this.calc,
          code: this.code,
          name: this.name,
          timeframe: this.timeframe,
          quote: this.quote,
        });
      }
      const sk = this.getSkin();
      const cls = chg >= 0 ? "up" : "dn";
      const textCol = sk.lightMode ? "#0f172a" : "#ffffff";

      const tfLabels = { "1m": "1分", "5m": "5分", "15m": "15分", "30m": "30分", "60m": "1小时", D: "1日", W: "1周", M: "1月" };
      const tfTxt = tfLabels[this.timeframe] || this.timeframe;
      const volM = b.volume >= 1e8 ? `${(b.volume / 1e8).toFixed(2)}亿` : `${(b.volume / 1e4).toFixed(0)}万`;

      if (this.compact) {
        this.legendEl.innerHTML = `
          <div class="tv-ohlc-line" style="color:${textCol};font-size:11.5px;">
            <span style="font-weight:700;">${this.name || this.code}</span>
            <span class="muted">${tfTxt}</span>
            <span class="num ${cls}" style="font-weight:700;">${b.close.toFixed(2)} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)</span>
          </div>
        `;
        return;
      }

      const bid1 = this.quote.bids && this.quote.bids[0] ? this.quote.bids[0].price : b.close;
      const ask1 = this.quote.asks && this.quote.asks[0] ? this.quote.asks[0].price : b.close;
      const spread = Math.max(0, ask1 - bid1).toFixed(2);

      const indSpans = [];
      if (this.calc) {
        if (this.indicators.ma5 && this.calc.ma5[i] != null)
          indSpans.push(`<span style="color:${sk.maColors.ma5}">MA5 <b>${this.calc.ma5[i].toFixed(2)}</b></span>`);
        if (this.indicators.ma10 && this.calc.ma10[i] != null)
          indSpans.push(`<span style="color:${sk.maColors.ma10}">MA10 <b>${this.calc.ma10[i].toFixed(2)}</b></span>`);
        if (this.indicators.ma20 && this.calc.ma20[i] != null)
          indSpans.push(`<span style="color:${sk.maColors.ma20}">MA20 <b>${this.calc.ma20[i].toFixed(2)}</b></span>`);
        if (this.indicators.boll && this.calc.boll.up[i] != null)
          indSpans.push(
            `<span style="color:#60a5fa">BOLL(${this.calc.boll.mid[i].toFixed(2)} / ${this.calc.boll.up[i].toFixed(2)} / ${this.calc.boll.lo[i].toFixed(2)})</span>`
          );
      }
      if (this.compareName) {
        indSpans.push(`<span style="color:#f59e0b">对比: ${this.compareName}</span>`);
      }

      this.legendEl.innerHTML = `
        <div class="tv-ohlc-line" style="color:${textCol};">
          <span class="tv-leg-sym">● ${this.name || this.code} · ${tfTxt} · ${this.exchange}</span>
          <span class="num muted">开=<span class="${cls}">${b.open.toFixed(2)}</span> 高=<span class="${cls}">${b.high.toFixed(2)}</span> 低=<span class="${cls}">${b.low.toFixed(2)}</span> 收=<span class="${cls}">${b.close.toFixed(2)}</span></span>
          <span class="num ${cls}" style="font-weight:600;">${chg >= 0 ? "+" : ""}${chg.toFixed(2)} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)</span>
        </div>
        <div class="tv-sell-buy-row">
          <div class="sb-btn sell" title="快速以此卖一价创建提醒" data-quickpx="${bid1}">
            <b class="num">${Number(bid1).toFixed(2)}</b><span>卖出</span>
          </div>
          <span class="muted num" style="font-size:10.5px;">${spread}</span>
          <div class="sb-btn buy" title="快速以此买一价创建提醒" data-quickpx="${ask1}">
            <b class="num">${Number(ask1).toFixed(2)}</b><span>买入</span>
          </div>
        </div>
        <div class="tv-ind-chips num">
          <span class="muted">成交量 <b class="${cls}">${volM}</b></span>
          ${indSpans.join("")}
        </div>
      `;

      this.legendEl.querySelectorAll("[data-quickpx]").forEach((btn) => {
        btn.onclick = (ev) => {
          ev.stopPropagation();
          if (this.opts.onQuickAlertPrice) this.opts.onQuickAlertPrice(Number(btn.dataset.quickpx));
        };
      });
    }

    showSegmentCard(i0, i1, anchorX) {
      const s0 = Math.max(0, Math.min(i0, i1));
      const s1 = Math.min(this.rawCandles.length - 1, Math.max(i0, i1));
      if (s1 - s0 < 1) return;
      const slice = this.rawCandles.slice(s0, s1 + 1);
      const base = s0 > 0 ? this.rawCandles[s0 - 1].close : slice[0].open;
      const endC = slice[slice.length - 1].close;
      const retPct = base > 0 ? ((endC / base - 1) * 100).toFixed(2) : "0.00";
      const hi = Math.max(...slice.map((b) => b.high)).toFixed(2);
      const lo = Math.min(...slice.map((b) => b.low)).toFixed(2);
      const tStart = slice[0].raw_time;
      const tEnd = slice[slice.length - 1].raw_time;

      const leftPx = Math.max(12, Math.min(this.W - 400, anchorX - 60));
      this.segCardEl.style.left = `${leftPx}px`;
      this.segCardEl.style.top = "64px";
      this.segCardEl.classList.remove("hidden");

      this.segCardEl.innerHTML = `
        <div class="ai-seg-hdr">
          <span class="ai-seg-badge">✨ 已选中 K 线段落 (${slice.length} 根)</span>
          <button class="icon-close" id="seg-card-close" title="关闭框选">×</button>
        </div>
        <div class="ai-seg-stats num">
          <span>${tStart.slice(0, 10)} → ${tEnd.slice(0, 10)}</span>
          <b class="${Number(retPct) >= 0 ? "up" : "dn"}">${Number(retPct) >= 0 ? "+" : ""}${retPct}%</b>
          <span class="muted">高 ${hi} / 低 ${lo}</span>
        </div>
        <div class="ai-seg-presets">
          <button class="seg-p-btn" data-q="为什么这段K线出现这样的涨跌？结合同期公告和板块分析">为什么这样走？</button>
          <button class="seg-p-btn" data-q="深度拆解这段K线的量价配合与主力资金意图">量价与主力行为</button>
          <button class="seg-p-btn" data-q="基于这段箱体/波段结构，推演接下来的支撑位与突破压力位">后续支撑与压力推演</button>
        </div>
        <div class="ai-seg-input-row">
          <input id="seg-q-input" type="text" placeholder="针对这段K线提问 AI，回车发送..." />
          <button id="seg-q-send" class="tv-btn primary sm">问 AI</button>
        </div>
        <div id="seg-ai-result" class="ai-seg-answer hidden selectable"></div>
      `;

      const closeBtn = this.segCardEl.querySelector("#seg-card-close");
      if (closeBtn) {
        closeBtn.onclick = () => {
          this.selectedSegment = null;
          this.hideSegmentCard();
          this.render();
        };
      }

      const askNow = async (questionText) => {
        const resBox = this.segCardEl.querySelector("#seg-ai-result");
        if (!resBox) return;
        resBox.classList.remove("hidden");
        resBox.textContent = "⏳ 正在结合该段落量价形态与同期公司公告分析...";
        if (this.opts.onAskSegmentAI) {
          const answer = await this.opts.onAskSegmentAI({
            code: this.code,
            timeframe: this.timeframe,
            start_time: tStart,
            end_time: tEnd,
            bars: slice,
            question: questionText,
          });
          resBox.innerHTML = String(answer || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/\*\*(.+?)\*\*/g, '<strong style="color:#fff;">$1</strong>');
        }
      };

      this.segCardEl.querySelectorAll(".seg-p-btn").forEach((b) => {
        b.onclick = () => askNow(b.dataset.q);
      });
      const inp = this.segCardEl.querySelector("#seg-q-input");
      const sendBtn = this.segCardEl.querySelector("#seg-q-send");
      if (sendBtn && inp) {
        sendBtn.onclick = () => askNow(inp.value.trim());
        inp.onkeydown = (e) => {
          if (e.key === "Enter") askNow(inp.value.trim());
        };
        setTimeout(() => inp.focus(), 30);
      }
    }

    hideSegmentCard() {
      if (this.segCardEl) this.segCardEl.classList.add("hidden");
    }

    _bindEvents() {
      this.canvas.addEventListener("mousedown", (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const g = this._layoutGeometry();
        const st = this._visibleStats();

        if (this.opts.onFocusPane) this.opts.onFocusPane(this);

        // Right Y-axis vertical zoom drag
        if (x > g.plotW) {
          this.dragging = { mode: "yaxis", startY: y, initZoom: this.yZoomFactor };
          this.autoScaleY = false;
          return;
        }

        const idx = Math.max(0, Math.min(this.rawCandles.length - 1, this._xToIdx(x, g.plotW)));
        const price = this._yToPrice(y, st, g);

        // Replay Cut Tool (K线剪断回放)
        if (this.tool === "replay_cut") {
          this.cutIndex = idx;
          this.rawCandles = this.fullCandles.slice(0, idx + 1);
          this._recomputeIndicators();
          if (this.opts.onBarReplayCut) this.opts.onBarReplayCut(idx, this.rawCandles[idx]);
          this.setTool("crosshair");
          return;
        }

        // Segment AI Selection: either tool === "segment_ai" OR Shift + Drag anytime!
        if (this.tool === "segment_ai" || e.shiftKey) {
          this.selectedSegment = { i0: idx, i1: idx };
          this.hideSegmentCard();
          this.dragging = { mode: "segment", startIdx: idx };
          this.render();
          return;
        }

        if (this.tool === "hline") {
          this.drawings.push({ type: "hline", p1: price });
          if (this.opts.onToolDone) this.opts.onToolDone();
          this.setTool("crosshair");
          return;
        }

        if (this.tool === "trendline" || this.tool === "rect" || this.tool === "measure") {
          this.draftDrawing = { type: this.tool, i1: idx, p1: price, i2: idx, p2: price };
          this.dragging = { mode: "draw" };
          this.render();
          return;
        }

        // Default Pan (with kinetic inertia tracking)
        this._stopMotionLoops();
        this._lastPanX = x;
        this._lastPanTs = performance.now();
        this.dragging = {
          mode: "pan",
          startX: x,
          startY: y,
          initStart: this.viewStart,
          initEnd: this.viewEnd,
          initYOffset: this.yPanPriceOffset,
          priceSpan: st.maxP - st.minP,
        };
      });

      this._onWinMove = (e) => {
        if (this._destroyed) return;
        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const inside = x >= 0 && x <= this.W && y >= 0 && y <= this.H;
        const g = this._layoutGeometry();
        const st = this._visibleStats();

        if (inside) {
          this.hoverX = x;
          this.hoverY = y;
          if (x <= g.plotW && this.rawCandles.length) {
            this.hoverIdx = Math.max(0, Math.min(this.rawCandles.length - 1, this._xToIdx(x, g.plotW)));
            this._updateLegend(this.hoverIdx);
          }
        }

        if (!this.dragging) {
          if (inside) this.render();
          return;
        }

        if (this.dragging.mode === "pan") {
          const dx = x - this.dragging.startX;
          const span = this.dragging.initEnd - this.dragging.initStart;
          const dBars = (dx / g.plotW) * span;
          const n = this.rawCandles.length;
          const prevStart = this.viewStart;
          this.viewStart = Math.max(-10, Math.min(n - 4, this.dragging.initStart - dBars));
          this.viewEnd = this.viewStart + span;

          const nowTs = performance.now();
          const dt = Math.max(8, nowTs - (this._lastPanTs || nowTs));
          const instVel = ((this.viewStart - prevStart) / dt) * 16.6;
          this._panVel = this._panVel * 0.4 + instVel * 0.6;
          this._lastPanX = x;
          this._lastPanTs = nowTs;

          if (!this.autoScaleY) {
            const dy = y - this.dragging.startY;
            this.yPanPriceOffset = this.dragging.initYOffset + (dy / Math.max(40, g.priceH)) * this.dragging.priceSpan;
          }
          this.render();
        } else if (this.dragging.mode === "yaxis") {
          const dy = y - this.dragging.startY;
          this.yZoomFactor = Math.max(0.2, Math.min(5.0, this.dragging.initZoom * (1 + dy * 0.006)));
          this.render();
        } else if (this.dragging.mode === "segment") {
          const curIdx = Math.max(0, Math.min(this.rawCandles.length - 1, this._xToIdx(x, g.plotW)));
          this.selectedSegment = { i0: this.dragging.startIdx, i1: curIdx };
          this.render();
        } else if (this.dragging.mode === "draw" && this.draftDrawing) {
          const curIdx = Math.max(0, Math.min(this.rawCandles.length - 1, this._xToIdx(x, g.plotW)));
          this.draftDrawing.i2 = curIdx;
          this.draftDrawing.p2 = this._yToPrice(y, st, g);
          this.render();
        }
      };
      window.addEventListener("mousemove", this._onWinMove);

      this._onWinUp = (e) => {
        if (this._destroyed) return;
        if (!this.dragging) return;
        const mode = this.dragging.mode;
        this.dragging = null;

        if (mode === "pan") {
          if (performance.now() - (this._lastPanTs || 0) < 90) {
            this._startInertia();
          } else {
            this._panVel = 0;
          }
        } else if (mode === "segment" && this.selectedSegment) {
          const { i0, i1 } = this.selectedSegment;
          if (Math.abs(i1 - i0) >= 1) {
            const rect = this.canvas.getBoundingClientRect();
            this.showSegmentCard(i0, i1, e.clientX - rect.left);
          } else {
            this.selectedSegment = null;
          }
          if (this.opts.onToolDone) this.opts.onToolDone();
          this.setTool("crosshair");
        } else if (mode === "draw" && this.draftDrawing) {
          if (Math.abs(this.draftDrawing.i2 - this.draftDrawing.i1) >= 1 || Math.abs(this.draftDrawing.p2 - this.draftDrawing.p1) > 0) {
            this.drawings.push(this.draftDrawing);
          }
          this.draftDrawing = null;
          if (this.opts.onToolDone) this.opts.onToolDone();
          this.setTool("crosshair");
        }
      };
      window.addEventListener("mouseup", this._onWinUp);

      this.canvas.addEventListener("mouseleave", () => {
        this.hoverX = null;
        this.hoverY = null;
        this.hoverIdx = null;
        this._updateLegend(this.rawCandles.length - 1);
        this.render();
      });

      this.canvas.addEventListener("dblclick", (e) => {
        const rect = this.canvas.getBoundingClientRect();
        if (e.clientX - rect.left > this._layoutGeometry().plotW) {
          this.resetAutoScale();
        }
      });

      this.canvas.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          const g = this._layoutGeometry();
          const rect = this.canvas.getBoundingClientRect();
          const x = Math.max(0, Math.min(g.plotW, e.clientX - rect.left));
          const anchorRatio = x / g.plotW;
          const span = this.viewEnd - this.viewStart;
          const factor = e.deltaY > 0 ? 1.14 : 0.88;
          const newSpan = Math.max(12, Math.min(Math.max(80, this.rawCandles.length + 25), span * factor));
          const anchorBar = this.viewStart + anchorRatio * span;
          this.viewStart = anchorBar - anchorRatio * newSpan;
          this.viewEnd = this.viewStart + newSpan;
          this.render();
        },
        { passive: false }
      );
    }
  }

  window.SuperChart = SuperChart;
  window.CHART_SKINS = CHART_SKINS;
})();
