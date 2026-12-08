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
      this.indicatorConfig = options.indicatorConfig ? JSON.parse(JSON.stringify(options.indicatorConfig)) : null;
      this.indicators = Object.assign(
        { ma5: true, ma10: true, ma20: true, ma60: false, boll: true, vol: !this.compact, macd: false, rsi: false },
        options.indicators || {}
      );
      if (this.indicatorConfig && !this.compact) {
        this._syncIndicatorsFromConfig(this.indicatorConfig);
        if (options.indicators) {
          ["macd", "rsi", "vol", "boll"].forEach((k) => {
            if (options.indicators[k] === false) this.indicators[k] = false;
          });
        }
      }

      // Replay Multi-View Hover Sync State
      this.syncedHoverCutTime = null;
      this.replaySyncBlockedLabel = "";

      // Dual-Axis Market Index Overlay State
      this.indexOverlay = {
        enabled: false,
        code: "",
        name: "",
        color: "#f59e0b",
        lineWidth: 2.0,
        candles: [],
        aligned: [],
      };
      if (options.indexOverlay && options.indexOverlay.enabled) {
        this.indexOverlay = {
          enabled: true,
          code: String(options.indexOverlay.code || ""),
          name: String(options.indexOverlay.name || options.indexOverlay.code || "大盘指数"),
          color: options.indexOverlay.color || "#f59e0b",
          lineWidth: Math.max(0.8, Math.min(5, Number(options.indexOverlay.lineWidth) || 2.0)),
          candles: (options.indexOverlay.candles || []).map((b) => ({
            time: b.time,
            raw_time: String(b.raw_time || b.time || ""),
            open: Number(b.open ?? b.close ?? 0),
            high: Number(b.high ?? b.close ?? 0),
            low: Number(b.low ?? b.close ?? 0),
            close: Number(b.close ?? 0),
          })),
          aligned: [],
        };
      }
      this._lastPlotLeft = 0;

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
      return { ...sk, up, dn, isLight: Boolean(sk.lightMode) };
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

    _syncIndicatorsFromConfig(cfg) {
      if (!cfg) return;
      if (cfg.boll && typeof cfg.boll.enabled === "boolean") this.indicators.boll = cfg.boll.enabled;
      if (cfg.vol && typeof cfg.vol.enabled === "boolean") this.indicators.vol = cfg.vol.enabled;
      if (cfg.macd && typeof cfg.macd.enabled === "boolean") this.indicators.macd = cfg.macd.enabled;
      if (cfg.rsi && typeof cfg.rsi.enabled === "boolean") this.indicators.rsi = cfg.rsi.enabled;
      if (Array.isArray(cfg.mas)) {
        const enabledPeriods = new Set(
          cfg.mas.filter((m) => m && m.enabled !== false).map((m) => Math.round(Number(m.period)))
        );
        this.indicators.ma5 = enabledPeriods.has(5);
        this.indicators.ma10 = enabledPeriods.has(10);
        this.indicators.ma20 = enabledPeriods.has(20);
        this.indicators.ma60 = enabledPeriods.has(60);
      }
    }

    setIndicatorConfig(cfg) {
      this.indicatorConfig = cfg ? JSON.parse(JSON.stringify(cfg)) : null;
      if (this.indicatorConfig) {
        this._syncIndicatorsFromConfig(this.indicatorConfig);
      }
      this._recomputeIndicators();
      this.render();
      this._updateLegend(this.hoverIdx != null ? this.hoverIdx : this.rawCandles.length - 1);
    }

    _recomputeIndicators() {
      const src = this.chartType === "heikin" ? window.QTInd.heikinAshi(this.rawCandles) : this.rawCandles;
      this.plotCandles = src;
      const closes = this.rawCandles.map((c) => c.close);
      const vols = this.rawCandles.map((c) => c.volume);
      const cfg = this.indicatorConfig;

      const bollN = cfg?.boll?.n || 20;
      const bollK = cfg?.boll?.k || 2;
      const volMaP = cfg?.vol?.ma?.period || 5;
      const macdFast = cfg?.macd?.fast || 12;
      const macdSlow = cfg?.macd?.slow || 26;
      const macdSig = cfg?.macd?.signal || 9;
      const rsiP = cfg?.rsi?.period || 14;

      const customMAs =
        cfg && Array.isArray(cfg.mas)
          ? cfg.mas.map((m) => {
              const period = Math.max(1, Math.min(500, Math.round(Number(m.period) || 5)));
              const kind = String(m.kind || "SMA").toUpperCase() === "EMA" ? "EMA" : "SMA";
              const maFn = window.QTInd.ma
                ? window.QTInd.ma(closes, period, kind)
                : kind === "EMA" && window.QTInd.ema
                ? window.QTInd.ema(closes, period)
                : window.QTInd.sma(closes, period);
              return {
                ...m,
                period,
                kind,
                enabled: m.enabled !== false,
                width: Math.max(0.5, Math.min(6, Number(m.width) || 1.4)),
                values: maFn,
              };
            })
          : null;

      this.calc = {
        ma5: window.QTInd.sma(closes, 5),
        ma10: window.QTInd.sma(closes, 10),
        ma20: window.QTInd.sma(closes, 20),
        ma60: window.QTInd.sma(closes, 60),
        customMAs,
        boll: window.QTInd.boll(closes, bollN, bollK),
        volMa5: window.QTInd.sma(vols, volMaP),
        macd: window.QTInd.macd(closes, macdFast, macdSlow, macdSig),
        rsi: window.QTInd.rsi(closes, rsiP),
      };

      this._alignIndexOverlay();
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
      if (this.indicatorConfig && indMap) {
        if (typeof indMap.boll === "boolean" && this.indicatorConfig.boll) this.indicatorConfig.boll.enabled = indMap.boll;
        if (typeof indMap.vol === "boolean" && this.indicatorConfig.vol) this.indicatorConfig.vol.enabled = indMap.vol;
        if (typeof indMap.macd === "boolean" && this.indicatorConfig.macd) this.indicatorConfig.macd.enabled = indMap.macd;
        if (typeof indMap.rsi === "boolean" && this.indicatorConfig.rsi) this.indicatorConfig.rsi.enabled = indMap.rsi;
        if (Array.isArray(this.indicatorConfig.mas)) {
          [5, 10, 20, 60].forEach((p) => {
            const key = `ma${p}`;
            if (typeof indMap[key] === "boolean") {
              this.indicatorConfig.mas.forEach((m) => {
                if (Math.round(Number(m.period)) === p) m.enabled = indMap[key];
              });
            }
          });
          if (this.calc && Array.isArray(this.calc.customMAs)) {
            this.calc.customMAs.forEach((m, idx) => {
              if (this.indicatorConfig.mas[idx]) m.enabled = this.indicatorConfig.mas[idx].enabled !== false;
            });
          }
        }
      }
      this.render();
      this._updateLegend(this.hoverIdx != null ? this.hoverIdx : this.rawCandles.length - 1);
    }

    setTool(tool) {
      const prevTool = this.tool;
      this.tool = tool;
      this.canvas.style.cursor = tool === "crosshair" ? "crosshair" : "cell";
      if (prevTool === "replay_cut" && tool !== "replay_cut" && this.opts.onReplayHoverEnd) {
        this.opts.onReplayHoverEnd(this);
      }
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
        this.hoverX = this._idxToX(this.hoverIdx, g);
        this.hoverY = this._priceToY(this.rawCandles[this.hoverIdx].close, st, g);
      } else {
        const rightEdge = Math.min(n + 5, this.viewEnd);
        this.viewEnd = rightEdge;
        this.viewStart = rightEdge - newSpan;
      }
      this.render();
      if (this._hasDualAxis()) {
        this._updateLegend(this.hoverIdx != null ? this.hoverIdx : this.rawCandles.length - 1);
      }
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
      this.hoverX = this._idxToX(nextIdx, g);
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
      this.hoverX = this._idxToX(this.hoverIdx, g);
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

    setSyncedHoverCut(cutTime, blockedLabel = "") {
      this.syncedHoverCutTime = cutTime || null;
      this.replaySyncBlockedLabel = blockedLabel || "";
      this.render();
    }

    clearSyncedHoverCut() {
      if (this.syncedHoverCutTime == null && !this.replaySyncBlockedLabel) return;
      this.syncedHoverCutTime = null;
      this.replaySyncBlockedLabel = "";
      this.render();
    }

    setIndexOverlay(cfg) {
      if (!cfg || !cfg.enabled) {
        this.indexOverlay = {
          enabled: false,
          code: "",
          name: "",
          color: cfg?.color || this.indexOverlay?.color || "#f59e0b",
          lineWidth: Number(cfg?.lineWidth || this.indexOverlay?.lineWidth || 2.0),
          candles: [],
          aligned: [],
        };
        this.render();
        this._updateLegend(this.hoverIdx != null ? this.hoverIdx : this.rawCandles.length - 1);
        return;
      }
      const normCandles = (cfg.candles || []).map((b) => ({
        time: b.time,
        raw_time: String(b.raw_time || b.time || ""),
        open: Number(b.open ?? b.close ?? 0),
        high: Number(b.high ?? b.close ?? 0),
        low: Number(b.low ?? b.close ?? 0),
        close: Number(b.close ?? 0),
      }));
      this.indexOverlay = {
        enabled: true,
        code: String(cfg.code || ""),
        name: String(cfg.name || cfg.code || "大盘指数"),
        color: cfg.color || "#f59e0b",
        lineWidth: Math.max(0.8, Math.min(5, Number(cfg.lineWidth) || 2.0)),
        candles: normCandles,
        aligned: [],
      };
      this._alignIndexOverlay();
      this.render();
      this._updateLegend(this.hoverIdx != null ? this.hoverIdx : this.rawCandles.length - 1);
    }

    _hasDualAxis() {
      return (
        !this.compact &&
        Boolean(this.indexOverlay && this.indexOverlay.enabled && this.indexOverlay.candles && this.indexOverlay.candles.length > 0)
      );
    }

    _timePrecisionLen(targetStr) {
      const tf = String(this.timeframe || "D");
      const tLen = String(targetStr || "").trim().length;
      if (tf === "Y" || tf === "1Y" || tLen <= 4) return 4;
      if (tf === "M" || tLen <= 7) return 7;
      if (tf === "D" || tf === "W" || tLen <= 10) return 10;
      return 16;
    }

    _normTimeKey(str, prec) {
      const s = String(str || "").trim().replace("T", " ");
      if (!s) return "";
      if (prec <= 4) return s.slice(0, 4);
      if (prec <= 7) return s.slice(0, 7);
      if (prec <= 10) return s.slice(0, 10);
      return s.length <= 10 ? `${s} 15:00` : s.slice(0, 16);
    }

    _findBarIndexByTime(candles, cutoffTime, opts = {}) {
      if (!candles || !candles.length || !cutoffTime) return -1;
      const targetRaw = String(cutoffTime).trim();
      const prec = this._timePrecisionLen(targetRaw);
      const targetKey = this._normTimeKey(targetRaw, prec);
      if (!targetKey) return -1;

      const firstKey = this._normTimeKey(candles[0].raw_time || candles[0].time, prec);
      const lastKey = this._normTimeKey(candles[candles.length - 1].raw_time || candles[candles.length - 1].time, prec);
      if (opts.requireInRange && (targetKey < firstKey || targetKey > lastKey)) {
        return -1;
      }

      let matchIdx = -1;
      for (let i = 0; i < candles.length; i++) {
        const cmp = this._normTimeKey(candles[i].raw_time || candles[i].time, prec);
        if (cmp <= targetKey) matchIdx = i;
        else break;
      }
      return matchIdx;
    }

    _alignIndexOverlay() {
      if (!this.indexOverlay) return;
      const src = this.indexOverlay.candles;
      const bars = this.plotCandles;
      if (!this.indexOverlay.enabled || !src || !src.length || !bars || !bars.length) {
        this.indexOverlay.aligned = [];
        return;
      }
      const tf = String(this.timeframe || "D");
      const prec = tf === "Y" || tf === "1Y" ? 4 : tf === "M" ? 7 : tf === "D" || tf === "W" ? 10 : 16;
      const indexed = src
        .map((c) => ({ key: this._normTimeKey(c.raw_time || c.time, prec), bar: c }))
        .filter((x) => x.key)
        .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
      if (!indexed.length) {
        this.indexOverlay.aligned = [];
        return;
      }
      const exactMap = new Map();
      for (let j = 0; j < indexed.length; j++) {
        exactMap.set(indexed[j].key, indexed[j].bar);
      }

      const aligned = new Array(bars.length).fill(null);
      for (let i = 0; i < bars.length; i++) {
        const skey = this._normTimeKey(bars[i].raw_time || bars[i].time, prec);
        if (!skey) continue;
        const exact = exactMap.get(skey);
        if (exact) {
          aligned[i] = exact;
          continue;
        }
        // Binary search for nearest preceding index bar (strictly no future lookahead)
        let lo = 0;
        let hi = indexed.length - 1;
        let best = -1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (indexed[mid].key <= skey) {
            best = mid;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        aligned[i] = best >= 0 ? indexed[best].bar : null;
      }
      this.indexOverlay.aligned = aligned;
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

    setBarReplayCutoffTime(cutoffTime, opts = {}) {
      if (!this.fullCandles.length || !cutoffTime) return false;
      let matchIdx = this._findBarIndexByTime(this.fullCandles, cutoffTime, opts);
      if (matchIdx < 0) {
        if (opts && opts.requireInRange) return false;
        matchIdx = Math.min(this.fullCandles.length - 1, Math.max(0, Math.floor(this.fullCandles.length * 0.5)));
      }
      return this.setBarReplayCutIndex(matchIdx);
    }

    stepBarReplay() {
      if (this.cutIndex == null) return false;
      if (this.cutIndex < this.fullCandles.length - 1) {
        this.cutIndex += 1;
        this.rawCandles = this.fullCandles.slice(0, this.cutIndex + 1);
        this._recomputeIndicators();
        if (this.cutIndex >= this.viewEnd - 1) {
          const span = Math.max(12, this.viewEnd - this.viewStart);
          this.viewEnd = this.cutIndex + 2;
          this.viewStart = Math.max(0, this.viewEnd - span);
        }
        this.render();
        this._updateLegend(this.rawCandles.length - 1);
        return true;
      }
      return false;
    }

    exitBarReplay() {
      this.cutIndex = null;
      this.syncedHoverCutTime = null;
      this.replaySyncBlockedLabel = "";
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
      const hasDualAxis = this._hasDualAxis();
      const leftAxisW = hasDualAxis ? 66 : 0;
      const rightAxisW = this.compact ? 52 : 66;
      const bottomAxisH = this.compact ? 20 : 25;
      const plotLeft = leftAxisW;
      const plotW = Math.max(40, this.W - leftAxisW - rightAxisW);
      const plotRight = plotLeft + plotW;
      const totalPlotH = Math.max(40, this.H - bottomAxisH);
      this._lastPlotLeft = plotLeft;

      const hasMacd = !this.compact && Boolean(this.indicators.macd);
      const hasRsi = !this.compact && Boolean(this.indicators.rsi);
      const oscCount = (hasMacd ? 1 : 0) + (hasRsi ? 1 : 0);
      const subOscH = oscCount === 2 ? Math.round(totalPlotH * 0.3) : oscCount === 1 ? Math.round(totalPlotH * 0.23) : 0;
      const mainAndVolH = totalPlotH - subOscH;
      const volH = this.indicators.vol ? Math.round(mainAndVolH * (this.compact ? 0.16 : 0.19)) : 0;
      const priceH = mainAndVolH - volH;
      const macdTop = mainAndVolH;
      const macdH = hasMacd ? (oscCount === 2 ? Math.floor(subOscH / 2) : subOscH) : 0;
      const rsiTop = mainAndVolH + macdH;
      const rsiH = hasRsi ? subOscH - macdH : 0;

      return {
        hasDualAxis,
        leftAxisW,
        rightAxisW,
        bottomAxisH,
        plotLeft,
        plotW,
        plotRight,
        totalPlotH,
        priceTop: 0,
        priceH,
        volTop: priceH,
        volH,
        oscTop: mainAndVolH,
        oscH: subOscH,
        hasMacd,
        hasRsi,
        macdTop,
        macdH,
        rsiTop,
        rsiH,
      };
    }

    _visibleStats() {
      const n = this.plotCandles.length;
      if (!n) return { iStart: 0, iEnd: 0, minP: 0, maxP: 100, maxV: 1, baseP: 1, dualAxis: false };
      const iStart = Math.max(0, Math.floor(this.viewStart));
      const iEnd = Math.min(n - 1, Math.ceil(this.viewEnd));
      let minP = Infinity;
      let maxP = -Infinity;
      let maxV = 1;
      const baseP = this.plotCandles[iStart] ? this.plotCandles[iStart].close : 1;

      if (this._hasDualAxis()) {
        const aligned = this.indexOverlay.aligned || [];
        let baseIdx = iStart;
        for (let i = iStart; i <= iEnd; i++) {
          if (this.plotCandles[i] && this.plotCandles[i].close > 0 && aligned[i] && aligned[i].close > 0) {
            baseIdx = i;
            break;
          }
        }
        const stockBase = Math.max(this.plotCandles[baseIdx]?.close || baseP || 1, 1e-6);
        const indexBase = Math.max(aligned[baseIdx]?.close || this.indexOverlay.candles[0]?.close || 1, 1e-6);

        let maxStockPct = 0;
        let maxIdxPct = 0;
        for (let i = iStart; i <= iEnd; i++) {
          const b = this.plotCandles[i];
          if (b) {
            if (b.volume > maxV) maxV = b.volume;
            const hiPct = Math.abs(((b.high - stockBase) / stockBase) * 100);
            const loPct = Math.abs(((b.low - stockBase) / stockBase) * 100);
            if (hiPct > maxStockPct) maxStockPct = hiPct;
            if (loPct > maxStockPct) maxStockPct = loPct;
            if (this.indicators.boll && this.calc.boll) {
              const bu = this.calc.boll.up[i];
              const bd = this.calc.boll.lo[i];
              if (bu != null) maxStockPct = Math.max(maxStockPct, Math.abs(((bu - stockBase) / stockBase) * 100));
              if (bd != null) maxStockPct = Math.max(maxStockPct, Math.abs(((bd - stockBase) / stockBase) * 100));
            }
          }
          const ib = aligned[i];
          if (ib && ib.close > 0) {
            const cPct = Math.abs(((ib.close - indexBase) / indexBase) * 100);
            if (cPct > maxIdxPct) maxIdxPct = cPct;
          }
        }
        let maxAbsPct = Math.max(maxStockPct, maxIdxPct, 0.5) * 1.12;
        if (!this.autoScaleY) {
          maxAbsPct = Math.max(0.2, maxAbsPct * this.yZoomFactor);
        }
        minP = stockBase * (1 - maxAbsPct / 100);
        maxP = stockBase * (1 + maxAbsPct / 100);
        return {
          iStart,
          iEnd,
          minP,
          maxP,
          maxV,
          baseP: stockBase,
          dualAxis: true,
          baseIdx,
          stockBase,
          indexBase,
          maxAbsPct,
        };
      }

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
      return { iStart, iEnd, minP, maxP, maxV, baseP, dualAxis: false };
    }

    _idxToX(idx, plotWOrGeom) {
      const plotLeft = typeof plotWOrGeom === "object" && plotWOrGeom ? plotWOrGeom.plotLeft || 0 : this._lastPlotLeft || 0;
      const plotW = typeof plotWOrGeom === "object" && plotWOrGeom ? plotWOrGeom.plotW : plotWOrGeom;
      const span = Math.max(5, this.viewEnd - this.viewStart);
      return plotLeft + ((idx + 0.5 - this.viewStart) / span) * plotW;
    }

    _xToIdx(x, plotWOrGeom) {
      const plotLeft = typeof plotWOrGeom === "object" && plotWOrGeom ? plotWOrGeom.plotLeft || 0 : this._lastPlotLeft || 0;
      const plotW = typeof plotWOrGeom === "object" && plotWOrGeom ? plotWOrGeom.plotW : plotWOrGeom;
      const span = Math.max(5, this.viewEnd - this.viewStart);
      return Math.round(((x - plotLeft) / plotW) * span + this.viewStart - 0.5);
    }

    _priceToY(p, st, geom) {
      const top = geom.priceTop + 8;
      const h = Math.max(20, geom.priceH - 16);
      if (this.scaleMode === "log" && !st.dualAxis) {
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
      if (this.scaleMode === "log" && !st.dualAxis) {
        const lMin = Math.log(Math.max(st.minP, 1e-4));
        const lMax = Math.log(Math.max(st.maxP, 1e-3));
        return Math.exp(lMax - ratio * (lMax - lMin));
      }
      return st.maxP - ratio * (st.maxP - st.minP);
    }

    _syncLegendOffset(g) {
      if (!this.legendEl) return;
      if (g && g.plotLeft > 0) {
        this.legendEl.style.left = `${g.plotLeft + 10}px`;
        this.legendEl.style.maxWidth = `calc(100% - ${g.plotLeft + g.rightAxisW + 20}px)`;
      } else {
        this.legendEl.style.left = "";
        this.legendEl.style.maxWidth = "";
      }
    }

    _fillRoundRect(ctx, x, y, w, h, r = 5) {
      const rr = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.lineTo(x + w - rr, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
      ctx.lineTo(x + w, y + h - rr);
      ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
      ctx.lineTo(x + rr, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
      ctx.lineTo(x, y + rr);
      ctx.quadraticCurveTo(x, y, x + rr, y);
      ctx.closePath();
    }

    _formatPx(p) {
      if (!Number.isFinite(p)) return "—";
      if (Math.abs(p) >= 1000) return p.toFixed(1);
      if (Math.abs(p) >= 100) return p.toFixed(2);
      return Math.abs(p) < 5 ? p.toFixed(3) : p.toFixed(2);
    }

    _formatPct(v) {
      if (!Number.isFinite(v)) return "0.00%";
      if (Math.abs(v) < 0.005) return "0.00%";
      const sign = v > 0 ? "+" : "";
      const dec = Math.abs(v) >= 100 ? 1 : 2;
      return `${sign}${v.toFixed(dec)}%`;
    }

    _contrastText(hex) {
      const m = String(hex || "").trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
      if (!m) return "#ffffff";
      let h = m[1];
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      const r = parseInt(h.slice(0, 2), 16);
      const g = parseInt(h.slice(2, 4), 16);
      const b = parseInt(h.slice(4, 6), 16);
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      return lum > 0.62 ? "#0f172a" : "#ffffff";
    }

    render() {
      if (!this.ctx || !this.W || !this.H) return;
      const ctx = this.ctx;
      const sk = this.getSkin();
      const g = this._layoutGeometry();
      const st = this._visibleStats();
      this._syncLegendOffset(g);

      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      // 1. Background
      ctx.fillStyle = sk.bg;
      ctx.fillRect(0, 0, this.W, this.H);

      const n = this.plotCandles.length;
      const span = Math.max(5, this.viewEnd - this.viewStart);
      const barStep = g.plotW / span;
      const candleW = Math.max(1.2, Math.min(26, barStep * 0.72));
      const cfg = this.indicatorConfig;

      // 2. Grid lines (Horizontal & Vertical)
      const hSteps = this.compact ? 4 : 6;
      const dualRatios = [1, 2 / 3, 1 / 3, 0, -1 / 3, -2 / 3, -1];
      if (st.dualAxis) {
        dualRatios.forEach((r) => {
          const p = st.stockBase * (1 + (r * st.maxAbsPct) / 100);
          const y = Math.round(this._priceToY(p, st, g)) + 0.5;
          if (r === 0) {
            ctx.save();
            ctx.strokeStyle = sk.isLight ? "rgba(15, 23, 42, 0.45)" : "rgba(226, 232, 240, 0.42)";
            ctx.lineWidth = 1.2;
            ctx.setLineDash([5, 3]);
            ctx.beginPath();
            ctx.moveTo(g.plotLeft, y);
            ctx.lineTo(g.plotRight, y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
          } else {
            ctx.strokeStyle = sk.grid;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(g.plotLeft, y);
            ctx.lineTo(g.plotRight, y);
            ctx.stroke();
          }
        });
      } else {
        ctx.strokeStyle = sk.grid;
        ctx.lineWidth = 1;
        for (let k = 0; k <= hSteps; k++) {
          const p = st.minP + ((hSteps - k) / hSteps) * (st.maxP - st.minP);
          const y = Math.round(this._priceToY(p, st, g)) + 0.5;
          ctx.beginPath();
          ctx.moveTo(g.plotLeft, y);
          ctx.lineTo(g.plotRight, y);
          ctx.stroke();
        }
      }

      ctx.strokeStyle = sk.grid;
      ctx.lineWidth = 1;
      const maxXTicks = Math.max(1.6, g.plotW / 115);
      const minVStride = this.timeframe === "Y" || this.timeframe === "1Y" ? 1 : 6;
      const vStride = Math.max(minVStride, Math.round(span / maxXTicks));
      for (let i = Math.floor(st.iStart / vStride) * vStride; i <= st.iEnd; i += vStride) {
        if (i < 0 || i >= n) continue;
        const x = Math.round(this._idxToX(i, g)) + 0.5;
        if (x < g.plotLeft || x > g.plotRight) continue;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, g.totalPlotH);
        ctx.stroke();
      }

      // Clip to main plot region [g.plotLeft, g.plotRight]
      ctx.save();
      ctx.beginPath();
      ctx.rect(g.plotLeft, 0, g.plotW, g.totalPlotH);
      ctx.clip();

      // 3. Selected K-Line Segment Highlight Zone (选中K线段落问AI)
      if (this.selectedSegment && n > 0) {
        const s0 = Math.max(0, Math.min(this.selectedSegment.i0, this.selectedSegment.i1));
        const s1 = Math.min(n - 1, Math.max(this.selectedSegment.i0, this.selectedSegment.i1));
        const x0 = this._idxToX(s0, g) - barStep * 0.45;
        const x1 = this._idxToX(s1, g) + barStep * 0.45;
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
        const bc = cfg?.boll;
        const bollUpCol = bc?.up?.color || sk.bollLine;
        const bollUpW = Math.max(0.5, Math.min(6, Number(bc?.up?.width) || 1.1));
        const bollMidCol = bc?.mid?.color || "rgba(247, 183, 49, 0.55)";
        const bollMidW = Math.max(0.5, Math.min(6, Number(bc?.mid?.width) || 1.0));
        const bollLoCol = bc?.lo?.color || sk.bollLine;
        const bollLoW = Math.max(0.5, Math.min(6, Number(bc?.lo?.width) || 1.1));
        ctx.beginPath();
        let started = false;
        const lowerPts = [];
        for (let i = st.iStart; i <= st.iEnd; i++) {
          if (up[i] == null || lo[i] == null) continue;
          const x = this._idxToX(i, g);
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
          ctx.fillStyle = bc?.fill || sk.bollFill;
          ctx.fill();
        }
        this._drawSeriesLine(ctx, up, st, g, bollUpCol, bollUpW);
        this._drawSeriesLine(ctx, mid, st, g, bollMidCol, bollMidW, [3, 3]);
        this._drawSeriesLine(ctx, lo, st, g, bollLoCol, bollLoW);
      }

      // 5. Main Price Series (6 Chart Styles!)
      if (n > 0) {
        if (this.chartType === "area" || this.chartType === "line") {
          ctx.beginPath();
          let firstX = null;
          let lastX = null;
          for (let i = st.iStart; i <= st.iEnd; i++) {
            const b = this.plotCandles[i];
            const x = this._idxToX(i, g);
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
            const x = this._idxToX(i, g);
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

      // 6. Moving Averages (Custom Configurable or Legacy MA5/10/20/60) & Overlays
      if (this.calc) {
        if (Array.isArray(this.calc.customMAs)) {
          const fallbackPalette = [sk.maColors.ma5, sk.maColors.ma10, sk.maColors.ma20, sk.maColors.ma60, "#a855f7", "#10b981"];
          this.calc.customMAs.forEach((m, idx) => {
            if (!m.enabled) return;
            const col = m.color || fallbackPalette[idx % fallbackPalette.length];
            const w = Math.max(0.5, Math.min(6, Number(m.width) || 1.4));
            this._drawSeriesLine(ctx, m.values, st, g, col, w);
          });
        } else {
          if (this.indicators.ma5) this._drawSeriesLine(ctx, this.calc.ma5, st, g, sk.maColors.ma5, 1.7);
          if (this.indicators.ma10) this._drawSeriesLine(ctx, this.calc.ma10, st, g, sk.maColors.ma10, 1.35);
          if (this.indicators.ma20) this._drawSeriesLine(ctx, this.calc.ma20, st, g, sk.maColors.ma20, 1.35);
          if (this.indicators.ma60) this._drawSeriesLine(ctx, this.calc.ma60, st, g, sk.maColors.ma60, 1.35);
        }
      }

      // 6B. Dual-Axis Market Index Overlay Curve (zero-centered percentage synchronized)
      let lastVisibleIdxPt = null;
      if (st.dualAxis && this.indexOverlay && this.indexOverlay.enabled && this.indexOverlay.aligned && this.indexOverlay.aligned.length && n > 0) {
        const aligned = this.indexOverlay.aligned;
        const ovColor = this.indexOverlay.color || "#f59e0b";
        const ovWidth = Math.max(0.8, Math.min(5, Number(this.indexOverlay.lineWidth) || 2.0));
        ctx.save();
        ctx.beginPath();
        let started = false;
        for (let i = st.iStart; i <= st.iEnd; i++) {
          const ib = aligned[i];
          if (!ib || !(ib.close > 0)) continue;
          const idxPct = ((ib.close - st.indexBase) / st.indexBase) * 100;
          const mappedPrice = st.stockBase * (1 + idxPct / 100);
          const x = this._idxToX(i, g);
          const y = this._priceToY(mappedPrice, st, g);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
          lastVisibleIdxPt = { x, y, idxPct, close: ib.close };
        }
        ctx.strokeStyle = ovColor;
        ctx.lineWidth = ovWidth;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.stroke();

        if (lastVisibleIdxPt) {
          ctx.beginPath();
          ctx.arc(lastVisibleIdxPt.x, lastVisibleIdxPt.y, 5.2, 0, Math.PI * 2);
          ctx.fillStyle = `${ovColor}38`;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(lastVisibleIdxPt.x, lastVisibleIdxPt.y, 2.7, 0, Math.PI * 2);
          ctx.fillStyle = ovColor;
          ctx.fill();
          ctx.strokeStyle = sk.bg;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        ctx.restore();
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
          const x = this._idxToX(i, g);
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
            const x = this._idxToX(idx, g);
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
          const x = this._idxToX(idx, g);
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
        ctx.moveTo(g.plotLeft, ly);
        ctx.lineTo(g.plotRight, ly);
        ctx.stroke();
        ctx.setLineDash([]);

        if (st.iEnd >= n - 1) {
          const lx = this._idxToX(n - 1, g);
          if (lx >= g.plotLeft && lx <= g.plotRight) {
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
        ctx.strokeStyle = al.color || "#f59e0b";
        ctx.lineWidth = 1.1;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(g.plotLeft, ay);
        ctx.lineTo(g.plotRight, ay);
        ctx.stroke();
        ctx.setLineDash([]);
      });

      // 9. User Drawings (Trendlines, Horizontal Lines, Rectangles, Measure Ruler)
      const allDrawings = this.draftDrawing ? [...this.drawings, this.draftDrawing] : this.drawings;
      allDrawings.forEach((d) => this._renderDrawing(ctx, d, st, g));

      // 10. Volume Sub-pane
      if (g.volH > 0 && n > 0) {
        ctx.strokeStyle = sk.axisBorder;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(g.plotLeft, g.volTop + 0.5);
        ctx.lineTo(g.plotRight, g.volTop + 0.5);
        ctx.stroke();

        for (let i = st.iStart; i <= st.iEnd; i++) {
          const b = this.rawCandles[i];
          if (!b) continue;
          const x = this._idxToX(i, g);
          const vh = Math.max(1, (b.volume / Math.max(st.maxV, 1)) * (g.volH - 8) * (this.introProg ?? 1));
          const isUp = b.close >= b.open;
          ctx.fillStyle = isUp ? `${sk.up}88` : `${sk.dn}88`;
          ctx.fillRect(x - candleW / 2, g.volTop + g.volH - vh, candleW, vh);
        }
        // Volume MA line
        const volMaCfg = cfg?.vol?.ma;
        const showVolMa = volMaCfg ? volMaCfg.enabled !== false : true;
        if (showVolMa && this.calc && this.calc.volMa5) {
          ctx.beginPath();
          let started = false;
          for (let i = st.iStart; i <= st.iEnd; i++) {
            const mv = this.calc.volMa5[i];
            if (mv == null) continue;
            const x = this._idxToX(i, g);
            const y = g.volTop + g.volH - (mv / Math.max(st.maxV, 1)) * (g.volH - 8);
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
          ctx.strokeStyle = volMaCfg?.color || "#f7b731";
          ctx.lineWidth = Math.max(0.5, Math.min(5, Number(volMaCfg?.width) || 1.15));
          ctx.stroke();
        }
      }

      // 11. MACD & RSI Sub-panes (supports single or stacked dual oscillators)
      if (g.oscH > 0 && n > 0 && this.calc) {
        if (g.hasMacd && g.macdH > 0 && this.calc.macd) {
          ctx.strokeStyle = sk.axisBorder;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(g.plotLeft, g.macdTop + 0.5);
          ctx.lineTo(g.plotRight, g.macdTop + 0.5);
          ctx.stroke();

          const { dif, dea, hist } = this.calc.macd;
          let maxAbs = 0.01;
          for (let i = st.iStart; i <= st.iEnd; i++) {
            maxAbs = Math.max(maxAbs, Math.abs(dif[i] || 0), Math.abs(dea[i] || 0), Math.abs(hist[i] || 0));
          }
          const midY = g.macdTop + g.macdH / 2;
          const oy = (v) => midY - (v / maxAbs) * (g.macdH * 0.4);
          ctx.strokeStyle = sk.grid;
          ctx.beginPath();
          ctx.moveTo(g.plotLeft, Math.round(midY) + 0.5);
          ctx.lineTo(g.plotRight, Math.round(midY) + 0.5);
          ctx.stroke();

          for (let i = st.iStart; i <= st.iEnd; i++) {
            const hv = hist[i] || 0;
            const x = this._idxToX(i, g);
            const yv = oy(hv);
            ctx.fillStyle = hv >= 0 ? sk.up : sk.dn;
            ctx.fillRect(x - candleW * 0.4, Math.min(midY, yv), Math.max(1.2, candleW * 0.8), Math.max(1, Math.abs(yv - midY)));
          }
          const mc = cfg?.macd;
          this._drawOscLine(ctx, dif, st, g, oy, mc?.dif?.color || "#2962ff", Math.max(0.5, Math.min(5, Number(mc?.dif?.width) || 1.35)));
          this._drawOscLine(ctx, dea, st, g, oy, mc?.dea?.color || "#f7b731", Math.max(0.5, Math.min(5, Number(mc?.dea?.width) || 1.35)));

          ctx.save();
          ctx.fillStyle = sk.text;
          ctx.font = "10px -apple-system, Inter, monospace";
          ctx.textAlign = "left";
          ctx.fillText(`MACD(${mc?.fast || 12},${mc?.slow || 26},${mc?.signal || 9})`, g.plotLeft + 6, g.macdTop + 12);
          ctx.restore();
        }

        if (g.hasRsi && g.rsiH > 0 && this.calc.rsi) {
          ctx.strokeStyle = sk.axisBorder;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(g.plotLeft, g.rsiTop + 0.5);
          ctx.lineTo(g.plotRight, g.rsiTop + 0.5);
          ctx.stroke();

          const rsiArr = this.calc.rsi;
          const oy = (v) => g.rsiTop + g.rsiH - 6 - ((v || 50) / 100) * (g.rsiH - 12);
          ctx.save();
          ctx.strokeStyle = "rgba(139, 92, 246, 0.35)";
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          [30, 70].forEach((lvl) => {
            ctx.beginPath();
            ctx.moveTo(g.plotLeft, oy(lvl));
            ctx.lineTo(g.plotRight, oy(lvl));
            ctx.stroke();
          });
          ctx.setLineDash([]);
          ctx.restore();
          const rc = cfg?.rsi;
          this._drawOscLine(ctx, rsiArr, st, g, oy, rc?.line?.color || "#a78bfa", Math.max(0.5, Math.min(5, Number(rc?.line?.width) || 1.4)));

          ctx.save();
          ctx.fillStyle = sk.text;
          ctx.font = "10px -apple-system, Inter, monospace";
          ctx.textAlign = "left";
          ctx.fillText(`RSI(${rc?.period || 14})`, g.plotLeft + 6, g.rsiTop + 12);
          ctx.restore();
        }
      }

      // 11B. Replay Semi-Transparent Right-Half Hover Curtain + Multi-View Sync Preview
      {
        let previewIdx = null;
        let isPrimaryHover = false;
        if (this.tool === "replay_cut" && this.hoverIdx != null && this.rawCandles.length > 0) {
          previewIdx = Math.max(0, Math.min(this.rawCandles.length - 1, this.hoverIdx));
          isPrimaryHover = true;
        } else if (this.syncedHoverCutTime && !this.replaySyncBlockedLabel && this.rawCandles.length > 0) {
          const matched = this._findBarIndexByTime(this.rawCandles, this.syncedHoverCutTime, { requireInRange: true });
          if (matched >= 0) {
            previewIdx = matched;
            isPrimaryHover = false;
          }
        }

        if (previewIdx != null) {
          const cutX = Math.max(g.plotLeft, Math.min(g.plotRight, this._idxToX(previewIdx, g) + barStep * 0.5));
          const rightW = Math.max(0, g.plotRight - cutX);

          // Semi-transparent translucency veil turning right-half candles/bars semi-transparent
          if (rightW > 0) {
            ctx.save();
            ctx.fillStyle = sk.isLight ? "rgba(255, 255, 255, 0.62)" : "rgba(0, 0, 0, 0.62)";
            ctx.fillRect(cutX, g.priceTop, rightW, g.totalPlotH - g.priceTop);
            ctx.fillStyle = sk.isLight ? "rgba(41, 98, 255, 0.07)" : "rgba(41, 98, 255, 0.08)";
            ctx.fillRect(cutX, g.priceTop, rightW, g.totalPlotH - g.priceTop);
            ctx.restore();
          }

          // Crisp vertical cut line with subtle glow
          ctx.save();
          ctx.strokeStyle = "rgba(41, 98, 255, 0.28)";
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(cutX, g.priceTop);
          ctx.lineTo(cutX, g.totalPlotH);
          ctx.stroke();

          ctx.strokeStyle = "#2962ff";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(cutX, g.priceTop);
          ctx.lineTo(cutX, g.totalPlotH);
          ctx.stroke();

          // Top-of-line floating pill badge
          const cutBar = this.rawCandles[previewIdx];
          const rawCutT = String(cutBar?.raw_time || cutBar?.time || "");
          const dispCutT =
            this.timeframe === "Y" || this.timeframe === "1Y"
              ? rawCutT.slice(0, 4)
              : rawCutT.length > 16
              ? rawCutT.slice(0, 16)
              : rawCutT;
          const badgeTxt = isPrimaryHover ? `✂ 从 ${dispCutT} 开始回放` : `🔗 同步剪断 ${dispCutT}`;
          ctx.font = `600 ${this.compact ? 10 : 11}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
          const tw = ctx.measureText(badgeTxt).width;
          const badgeW = Math.ceil(tw + 18);
          const badgeH = this.compact ? 20 : 22;
          const bx = Math.max(g.plotLeft + 4, Math.min(g.plotRight - badgeW - 4, cutX - badgeW / 2));
          const by = g.priceTop + 6;

          this._fillRoundRect(ctx, bx, by, badgeW, badgeH, 6);
          ctx.fillStyle = isPrimaryHover ? "rgba(41, 98, 255, 0.94)" : "rgba(15, 23, 42, 0.9)";
          ctx.fill();
          ctx.strokeStyle = isPrimaryHover ? "rgba(147, 197, 253, 0.65)" : "#3b82f6";
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.fillStyle = "#ffffff";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(badgeTxt, bx + badgeW / 2, by + badgeH / 2 + 0.5);
          ctx.restore();
        }

        if (this.replaySyncBlockedLabel) {
          ctx.save();
          ctx.font = `600 ${this.compact ? 10 : 11}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
          const bTxt = `🔒 ${this.replaySyncBlockedLabel}`;
          const tw = ctx.measureText(bTxt).width;
          const bw = Math.ceil(tw + 16);
          const bh = this.compact ? 20 : 22;
          const bx = Math.max(g.plotLeft + 6, g.plotRight - bw - 8);
          const by = g.priceTop + 8;

          this._fillRoundRect(ctx, bx, by, bw, bh, 6);
          ctx.fillStyle = sk.isLight ? "rgba(241, 245, 249, 0.92)" : "rgba(15, 23, 42, 0.88)";
          ctx.fill();
          ctx.strokeStyle = sk.isLight ? "rgba(148, 163, 184, 0.7)" : "rgba(148, 163, 184, 0.45)";
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.fillStyle = sk.isLight ? "#334155" : "#cbd5e1";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(bTxt, bx + 8, by + bh / 2 + 0.5);
          ctx.restore();
        }
      }

      // 12. Crosshair Inside Plot
      if (
        this.hoverX != null &&
        this.hoverY != null &&
        this.hoverX >= g.plotLeft &&
        this.hoverX <= g.plotRight &&
        this.hoverY <= g.totalPlotH
      ) {
        ctx.strokeStyle = sk.crosshair;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(this.hoverX + 0.5, 0);
        ctx.lineTo(this.hoverX + 0.5, g.totalPlotH);
        ctx.moveTo(g.plotLeft, this.hoverY + 0.5);
        ctx.lineTo(g.plotRight, this.hoverY + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.restore(); // end plot clip

      // 13. Left Axis (Dual-Axis Concrete Price), Right Axis (Price or %) & Bottom X-Axis
      ctx.fillStyle = sk.axisBg;
      if (g.hasDualAxis) {
        ctx.fillRect(0, 0, g.leftAxisW, this.H);
      }
      ctx.fillRect(g.plotRight, 0, g.rightAxisW, this.H);
      ctx.fillRect(0, g.totalPlotH, this.W, g.bottomAxisH);

      ctx.strokeStyle = sk.axisBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (g.hasDualAxis) {
        ctx.moveTo(g.plotLeft - 0.5, 0);
        ctx.lineTo(g.plotLeft - 0.5, this.H);
      }
      ctx.moveTo(g.plotRight + 0.5, 0);
      ctx.lineTo(g.plotRight + 0.5, this.H);
      ctx.moveTo(0, g.totalPlotH + 0.5);
      ctx.lineTo(this.W, g.totalPlotH + 0.5);
      ctx.stroke();

      if (st.dualAxis) {
        // Symmetric Left (具体数额) & Right (百分比 with 0.00% exact center) Axes
        const axisFont = `${this.compact ? 10 : 11}px -apple-system, BlinkMacSystemFont, Inter, monospace`;
        const axisBoldFont = `bold ${this.compact ? 10 : 11}px -apple-system, Inter, monospace`;

        dualRatios.forEach((r) => {
          const pctVal = r * st.maxAbsPct;
          const pxVal = st.stockBase * (1 + pctVal / 100);
          const y = this._priceToY(pxVal, st, g);

          if (r === 0) {
            // Highlighted baseline price badge at exact vertical midpoint on LEFT axis
            ctx.save();
            ctx.fillStyle = sk.isLight ? "#e2e8f0" : "#1e293b";
            ctx.strokeStyle = sk.isLight ? "#94a3b8" : "#475569";
            ctx.lineWidth = 1;
            ctx.fillRect(2, y - 8.5, g.leftAxisW - 4, 17);
            ctx.strokeRect(2.5, y - 8, g.leftAxisW - 5, 16);
            ctx.fillStyle = sk.textStrong;
            ctx.font = axisBoldFont;
            ctx.textAlign = "right";
            ctx.fillText(this._formatPx(st.stockBase), g.plotLeft - 6, y + 3.5);

            // Highlighted 0.00% badge at exact vertical midpoint on RIGHT axis
            ctx.fillStyle = sk.isLight ? "#e2e8f0" : "#1e293b";
            ctx.fillRect(g.plotRight + 2, y - 8.5, g.rightAxisW - 4, 17);
            ctx.strokeRect(g.plotRight + 2.5, y - 8, g.rightAxisW - 5, 16);
            ctx.fillStyle = sk.textStrong;
            ctx.textAlign = "left";
            ctx.fillText("0.00%", g.plotRight + 6, y + 3.5);
            ctx.restore();
          } else {
            // Left axis: concrete stock price
            ctx.font = axisFont;
            ctx.textAlign = "right";
            ctx.fillStyle = sk.text;
            ctx.fillText(pxVal >= 0 ? this._formatPx(pxVal) : "—", g.plotLeft - 6, y + 3.5);

            // Right axis: signed percentage (+ up color above center, - down color below center)
            ctx.textAlign = "left";
            ctx.fillStyle = pctVal > 0 ? sk.up : sk.dn;
            ctx.fillText(this._formatPct(pctVal), g.plotRight + 6, y + 3.5);
          }
        });

        // Latest Stock Concrete Price Pill (Left) + Latest Stock % & Index % Pills (Right)
        if (n > 0) {
          const lastB = this.rawCandles[n - 1];
          const lastStockPct = ((lastB.close - st.stockBase) / st.stockBase) * 100;
          const ly = Math.max(10, Math.min(g.priceH - 10, this._priceToY(lastB.close, st, g)));
          const stockCol = lastStockPct >= 0 ? sk.up : sk.dn;

          // Left axis: latest concrete price
          ctx.fillStyle = stockCol;
          ctx.fillRect(1, ly - 9, g.leftAxisW - 2, 18);
          ctx.fillStyle = "#ffffff";
          ctx.font = axisBoldFont;
          ctx.textAlign = "right";
          ctx.fillText(this._formatPx(lastB.close), g.plotLeft - 5, ly + 4);

          // Right axis: latest index % pill (anti-overlap against stock pill)
          let idxLatestPct = null;
          const aligned = this.indexOverlay.aligned || [];
          for (let k = n - 1; k >= 0; k--) {
            if (aligned[k] && aligned[k].close > 0) {
              idxLatestPct = ((aligned[k].close - st.indexBase) / st.indexBase) * 100;
              break;
            }
          }
          if (idxLatestPct != null) {
            let iy = Math.max(10, Math.min(g.priceH - 10, this._priceToY(st.stockBase * (1 + idxLatestPct / 100), st, g)));
            if (Math.abs(iy - ly) < 19) {
              iy = iy >= ly ? Math.min(g.priceH - 10, ly + 19) : Math.max(10, ly - 19);
            }
            const ovCol = this.indexOverlay.color || "#f59e0b";
            ctx.fillStyle = ovCol;
            ctx.fillRect(g.plotRight + 1, iy - 9, g.rightAxisW - 2, 18);
            ctx.fillStyle = this._contrastText(ovCol);
            ctx.font = axisBoldFont;
            ctx.textAlign = "left";
            ctx.fillText(this._formatPct(idxLatestPct), g.plotRight + 5, iy + 4);
          }

          // Right axis: latest stock % pill
          ctx.fillStyle = stockCol;
          ctx.fillRect(g.plotRight + 1, ly - 9, g.rightAxisW - 2, 18);
          ctx.fillStyle = "#ffffff";
          ctx.font = axisBoldFont;
          ctx.textAlign = "left";
          ctx.fillText(this._formatPct(lastStockPct), g.plotRight + 5, ly + 4);
        }

        // Crosshair Dual-Axis Hover Pills (Concrete Price on Left + % on Right)
        if (
          this.hoverX != null &&
          this.hoverY != null &&
          this.hoverX >= g.plotLeft &&
          this.hoverX <= g.plotRight &&
          this.hoverY <= g.priceH
        ) {
          const hp = this._yToPrice(this.hoverY, st, g);
          const hPct = ((hp - st.stockBase) / st.stockBase) * 100;
          ctx.font = axisBoldFont;

          // Left concrete price hover pill
          ctx.fillStyle = "#2a3042";
          ctx.fillRect(1, this.hoverY - 9, g.leftAxisW - 2, 18);
          ctx.fillStyle = "#ffffff";
          ctx.textAlign = "right";
          ctx.fillText(hp >= 0 ? this._formatPx(hp) : "—", g.plotLeft - 5, this.hoverY + 4);

          // Right % hover pill
          ctx.fillStyle = "#2a3042";
          ctx.fillRect(g.plotRight + 1, this.hoverY - 9, g.rightAxisW - 2, 18);
          ctx.fillStyle = "#ffffff";
          ctx.textAlign = "left";
          ctx.fillText(this._formatPct(hPct), g.plotRight + 5, this.hoverY + 4);
        }
      } else {
        // Single-Axis Right Y-Axis (Unchanged classic layout)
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
          ctx.fillText(txt, g.plotRight + 6, y + 3.5);
        }

        // Current Latest Price Pill on Right Axis
        if (n > 0) {
          const lastB = this.rawCandles[n - 1];
          const prevC = n >= 2 ? this.rawCandles[n - 2].close : lastB.open;
          const ly = Math.max(10, Math.min(g.priceH - 10, this._priceToY(lastB.close, st, g)));
          ctx.fillStyle = lastB.close >= prevC ? sk.up : sk.dn;
          ctx.fillRect(g.plotRight + 1, ly - 9, g.rightAxisW - 2, 18);
          ctx.fillStyle = "#ffffff";
          ctx.font = `bold ${this.compact ? 10 : 11}px -apple-system, Inter, monospace`;
          ctx.fillText(lastB.close.toFixed(lastB.close < 5 ? 3 : 2), g.plotRight + 5, ly + 4);
        }

        // Crosshair Price Pill on Right Axis
        if (
          this.hoverX != null &&
          this.hoverY != null &&
          this.hoverX >= g.plotLeft &&
          this.hoverX <= g.plotRight &&
          this.hoverY <= g.priceH
        ) {
          const hp = this._yToPrice(this.hoverY, st, g);
          ctx.fillStyle = "#2a3042";
          ctx.fillRect(g.plotRight + 1, this.hoverY - 9, g.rightAxisW - 2, 18);
          ctx.fillStyle = "#ffffff";
          ctx.fillText(hp.toFixed(hp < 5 ? 3 : 2), g.plotRight + 5, this.hoverY + 4);
        }
      }

      // Bottom Time Labels
      ctx.fillStyle = sk.text;
      ctx.font = `${this.compact ? 10 : 11}px -apple-system, Inter, sans-serif`;
      ctx.textAlign = "center";
      for (let i = Math.floor(st.iStart / vStride) * vStride; i <= st.iEnd; i += vStride) {
        if (i < 0 || i >= n) continue;
        const x = this._idxToX(i, g);
        if (x < g.plotLeft + 24 || x > g.plotRight - 24) continue;
        const rt = String(this.rawCandles[i].raw_time || "");
        let lbl;
        if (this.timeframe === "Y" || this.timeframe === "1Y") {
          lbl = rt.slice(0, 4);
        } else if (this.timeframe === "M") {
          lbl = rt.slice(0, 7);
        } else {
          lbl = rt.length > 10 ? rt.slice(5, 16) : rt.slice(2, 10);
        }
        ctx.fillText(lbl, x, g.totalPlotH + (this.compact ? 14 : 16));
      }

      if (
        this.hoverIdx != null &&
        this.rawCandles[this.hoverIdx] &&
        this.hoverX != null &&
        this.hoverX >= g.plotLeft &&
        this.hoverX <= g.plotRight
      ) {
        const rawHT = String(this.rawCandles[this.hoverIdx].raw_time || "");
        const hTime = this.timeframe === "Y" || this.timeframe === "1Y" ? rawHT.slice(0, 4) : rawHT;
        const tw = Math.max(56, hTime.length * 6.8 + 10);
        const tx = Math.max(g.plotLeft + tw / 2, Math.min(g.plotRight - tw / 2, this.hoverX));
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
        const x = this._idxToX(i, g);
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

    _drawOscLine(ctx, arr, st, g, oyFn, color, width = 1.35) {
      ctx.save();
      ctx.beginPath();
      let started = false;
      for (let i = st.iStart; i <= st.iEnd; i++) {
        if (arr[i] == null) continue;
        const x = this._idxToX(i, g);
        const y = oyFn(arr[i]);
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

    _renderDrawing(ctx, d, st, g) {
      ctx.save();
      if (d.type === "hline") {
        const y = this._priceToY(d.p1, st, g);
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(g.plotLeft, y);
        ctx.lineTo(g.plotRight, y);
        ctx.stroke();
        ctx.fillStyle = "#0284c7";
        ctx.fillRect(g.plotRight - 58, y - 9, 56, 17);
        ctx.fillStyle = "#fff";
        ctx.font = "10.5px monospace";
        ctx.textAlign = "left";
        ctx.fillText(d.p1.toFixed(2), g.plotRight - 52, y + 3.5);
      } else if (d.type === "trendline") {
        const x1 = this._idxToX(d.i1, g);
        const y1 = this._priceToY(d.p1, st, g);
        const x2 = this._idxToX(d.i2, g);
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
        const x1 = this._idxToX(d.i1, g);
        const y1 = this._priceToY(d.p1, st, g);
        const x2 = this._idxToX(d.i2, g);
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
      const g = this._layoutGeometry();
      this._syncLegendOffset(g);
      const cls = chg >= 0 ? "up" : "dn";
      const textCol = sk.lightMode ? "#0f172a" : "#ffffff";

      const tfLabels = {
        "1m": "1分",
        "5m": "5分",
        "15m": "15分",
        "30m": "30分",
        "60m": "1小时",
        D: "1日",
        W: "1周",
        M: "1月",
        Y: "1年",
        "1Y": "1年",
      };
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
        if (Array.isArray(this.calc.customMAs)) {
          const fallbackPalette = [sk.maColors.ma5, sk.maColors.ma10, sk.maColors.ma20, sk.maColors.ma60, "#a855f7", "#10b981"];
          this.calc.customMAs.forEach((m, idx) => {
            if (!m.enabled || !m.values || m.values[i] == null) return;
            const col = m.color || fallbackPalette[idx % fallbackPalette.length];
            const prefix = m.kind === "EMA" ? "EMA" : "MA";
            indSpans.push(`<span style="color:${col}">${prefix}${m.period} <b>${m.values[i].toFixed(2)}</b></span>`);
          });
        } else {
          if (this.indicators.ma5 && this.calc.ma5[i] != null)
            indSpans.push(`<span style="color:${sk.maColors.ma5}">MA5 <b>${this.calc.ma5[i].toFixed(2)}</b></span>`);
          if (this.indicators.ma10 && this.calc.ma10[i] != null)
            indSpans.push(`<span style="color:${sk.maColors.ma10}">MA10 <b>${this.calc.ma10[i].toFixed(2)}</b></span>`);
          if (this.indicators.ma20 && this.calc.ma20[i] != null)
            indSpans.push(`<span style="color:${sk.maColors.ma20}">MA20 <b>${this.calc.ma20[i].toFixed(2)}</b></span>`);
          if (this.indicators.ma60 && this.calc.ma60[i] != null)
            indSpans.push(`<span style="color:${sk.maColors.ma60}">MA60 <b>${this.calc.ma60[i].toFixed(2)}</b></span>`);
        }

        if (this.indicators.boll && this.calc.boll && this.calc.boll.up[i] != null) {
          const bc = this.indicatorConfig?.boll;
          const uCol = bc?.up?.color || "#60a5fa";
          const mCol = bc?.mid?.color || "#f7b731";
          const lCol = bc?.lo?.color || "#60a5fa";
          const bn = bc?.n || 20;
          const bk = bc?.k || 2;
          indSpans.push(
            `<span class="muted">BOLL(${bn},${bk}) <b style="color:${mCol}">${this.calc.boll.mid[i].toFixed(2)}</b>/<b style="color:${uCol}">${this.calc.boll.up[i].toFixed(2)}</b>/<b style="color:${lCol}">${this.calc.boll.lo[i].toFixed(2)}</b></span>`
          );
        }

        if (this.indicators.macd && this.calc.macd && this.calc.macd.dif[i] != null) {
          const mc = this.indicatorConfig?.macd;
          const difCol = mc?.dif?.color || "#2962ff";
          const deaCol = mc?.dea?.color || "#f7b731";
          const difV = this.calc.macd.dif[i];
          const deaV = this.calc.macd.dea[i];
          const histV = this.calc.macd.hist[i];
          indSpans.push(
            `<span class="muted">MACD <b style="color:${difCol}">DIF ${difV.toFixed(2)}</b> <b style="color:${deaCol}">DEA ${deaV.toFixed(2)}</b> <b class="${histV >= 0 ? "up" : "dn"}">${histV >= 0 ? "+" : ""}${histV.toFixed(2)}</b></span>`
          );
        }

        if (this.indicators.rsi && this.calc.rsi && this.calc.rsi[i] != null) {
          const rc = this.indicatorConfig?.rsi;
          const rsiCol = rc?.line?.color || "#a78bfa";
          const rsiP = rc?.period || 14;
          indSpans.push(`<span style="color:${rsiCol}">RSI(${rsiP}) <b>${this.calc.rsi[i].toFixed(1)}</b></span>`);
        }
      }

      if (this._hasDualAxis()) {
        const st = this._visibleStats();
        const ib = this.indexOverlay.aligned?.[i];
        if (st.dualAxis && ib && ib.close > 0) {
          const idxPct = ((ib.close - st.indexBase) / st.indexBase) * 100;
          const stockPct = ((b.close - st.stockBase) / st.stockBase) * 100;
          const alpha = stockPct - idxPct;
          const idxClose = ib.close >= 100 ? ib.close.toFixed(2) : ib.close.toFixed(3);
          const idxPctStr = this._formatPct(idxPct);
          const stockPctStr = this._formatPct(stockPct);
          const alphaStr = this._formatPct(alpha);
          const ovCol = this.indexOverlay.color || "#f59e0b";
          const alphaCls = alpha >= 0 ? "up" : "dn";
          indSpans.push(
            `<span style="color:${ovCol};font-weight:600;">● 大盘叠加 ${this.indexOverlay.name}: ${idxClose} (${idxPctStr}) ｜ 个股 ${stockPctStr} ｜ 超额 <b class="${alphaCls}">${alphaStr}</b></span>`
          );
        }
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

      const g = this._layoutGeometry();
      const leftPx = Math.max(g.plotLeft + 12, Math.min(g.plotRight - 390, anchorX - 60));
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

        // Left or Right Y-axis vertical zoom drag
        if (x > g.plotRight || (g.leftAxisW > 0 && x < g.plotLeft)) {
          this.dragging = { mode: "yaxis", startY: y, initZoom: this.yZoomFactor };
          this.autoScaleY = false;
          return;
        }

        const idx = Math.max(0, Math.min(this.rawCandles.length - 1, this._xToIdx(x, g)));
        const price = this._yToPrice(y, st, g);

        // Replay Cut Tool (K线剪断回放)
        if (this.tool === "replay_cut") {
          if (!this.fullCandles.length || !this.rawCandles.length) return;
          this.cutIndex = idx;
          this.rawCandles = this.fullCandles.slice(0, idx + 1);
          this._recomputeIndicators();
          this.syncedHoverCutTime = null;
          this.replaySyncBlockedLabel = "";
          if (this.opts.onReplayHoverEnd) this.opts.onReplayHoverEnd(this);
          if (this.opts.onBarReplayCut) this.opts.onBarReplayCut(idx, this.rawCandles[idx]);
          this.setTool("crosshair");
          if (this.opts.onToolDone) this.opts.onToolDone();
          this._updateLegend(this.rawCandles.length - 1);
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
          if (x >= g.plotLeft && x <= g.plotRight && this.rawCandles.length) {
            this.hoverIdx = Math.max(0, Math.min(this.rawCandles.length - 1, this._xToIdx(x, g)));
            this._updateLegend(this.hoverIdx);
            if (this.tool === "replay_cut" && this.opts.onReplayHover) {
              this.opts.onReplayHover(this, this.hoverIdx, this.rawCandles[this.hoverIdx]);
            }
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
          const curIdx = Math.max(0, Math.min(this.rawCandles.length - 1, this._xToIdx(x, g)));
          this.selectedSegment = { i0: this.dragging.startIdx, i1: curIdx };
          this.render();
        } else if (this.dragging.mode === "draw" && this.draftDrawing) {
          const curIdx = Math.max(0, Math.min(this.rawCandles.length - 1, this._xToIdx(x, g)));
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
          if (this._hasDualAxis()) {
            this._updateLegend(this.hoverIdx != null ? this.hoverIdx : this.rawCandles.length - 1);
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
        if (this.tool === "replay_cut" && this.opts.onReplayHoverEnd) {
          this.opts.onReplayHoverEnd(this);
        }
        this._updateLegend(this.rawCandles.length - 1);
        this.render();
      });

      this.canvas.addEventListener("dblclick", (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const g = this._layoutGeometry();
        const x = e.clientX - rect.left;
        if (x > g.plotRight || (g.leftAxisW > 0 && x < g.plotLeft)) {
          this.resetAutoScale();
        }
      });

      this.canvas.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          const g = this._layoutGeometry();
          const rect = this.canvas.getBoundingClientRect();
          const relX = Math.max(0, Math.min(g.plotW, e.clientX - rect.left - g.plotLeft));
          const anchorRatio = relX / g.plotW;
          const span = this.viewEnd - this.viewStart;
          const factor = e.deltaY > 0 ? 1.14 : 0.88;
          const newSpan = Math.max(12, Math.min(Math.max(80, this.rawCandles.length + 25), span * factor));
          const anchorBar = this.viewStart + anchorRatio * span;
          this.viewStart = anchorBar - anchorRatio * newSpan;
          this.viewEnd = this.viewStart + newSpan;
          this.render();
          if (this._hasDualAxis()) {
            this._updateLegend(this.hoverIdx != null ? this.hoverIdx : this.rawCandles.length - 1);
          }
        },
        { passive: false }
      );
    }
  }

  window.SuperChart = SuperChart;
  window.CHART_SKINS = CHART_SKINS;
})();
