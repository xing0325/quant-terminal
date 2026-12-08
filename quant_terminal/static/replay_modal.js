/* ==========================================================================
   QTReplayModal · Floating Draggable Replay Popup & Smart Multi-View Sync Engine
   ==========================================================================
   Public API exported on window.QTReplayModal:
     - normalizeTf(tf)
     - tfLabel(tf)
     - getChartTimeBounds(chart)
     - isTimeInChartRange(chart, cutTime)
     - getCompatibleCharts(sourceChart, allCharts, cutTime = null)
     - speedToIntervalMs(spd)
     - open(ctx)
     - refresh(patchCtx?)
     - close(opts?)
     - isOpen()
   ========================================================================== */
(function (global) {
  "use strict";

  const TF_ALIAS_MAP = {
    "1m": "1m",
    "1min": "1m",
    "m1": "1m",
    "min": "1m",
    "5m": "5m",
    "5min": "5m",
    "15m": "15m",
    "15min": "15m",
    "30m": "30m",
    "30min": "30m",
    "60m": "60m",
    "60min": "60m",
    "1h": "60m",
    "1H": "60m",
    "2h": "2h",
    "2H": "2h",
    "4h": "4h",
    "4H": "4h",
    "D": "D",
    "1D": "D",
    "d": "D",
    "1d": "D",
    "day": "D",
    "DAY": "D",
    "W": "W",
    "1W": "W",
    "w": "W",
    "1w": "W",
    "week": "W",
    "WEEK": "W",
    "M": "M",
    "1M": "M",
    "mo": "M",
    "month": "M",
    "MONTH": "M",
    "Y": "Y",
    "1Y": "Y",
    "y": "Y",
    "1y": "Y",
    "year": "Y",
    "YEAR": "Y",
  };

  const TF_LABELS = {
    "1m": "分时",
    "5m": "5分",
    "15m": "15分",
    "30m": "30分",
    "60m": "1时",
    "2h": "2时",
    "4h": "4时",
    "D": "日线",
    "W": "周线",
    "M": "月线",
    "Y": "年线",
  };

  const DATE_ONLY_TFS = new Set(["D", "W", "M", "Y"]);

  const SPEED_OPTIONS = [
    { spd: 1, label: "1x" },
    { spd: 2, label: "2x" },
    { spd: 5, label: "5x" },
    { spd: 10, label: "10x" },
    { spd: 30, label: "30x" },
    { spd: 60, label: "60x" },
    { spd: 0, label: "MAX" },
  ];

  const SPEED_INTERVAL_MS = {
    1: 1000,
    2: 550,
    5: 260,
    10: 150,
    30: 75,
    60: 45,
    0: 22,
  };

  const INTRADAY_SEEKS = ["09:30", "10:30", "13:00", "14:30"];

  /* ------------------------------------------------------------------------
     1. Timeframe Normalization & Time-Range Compatibility Engine
     ------------------------------------------------------------------------ */
  function normalizeTf(tf) {
    if (tf == null) return "D";
    const s = String(tf).trim();
    if (!s) return "D";
    if (Object.prototype.hasOwnProperty.call(TF_ALIAS_MAP, s)) {
      return TF_ALIAS_MAP[s];
    }
    return s;
  }

  function tfLabel(tf) {
    const norm = normalizeTf(tf);
    return TF_LABELS[norm] || norm || "";
  }

  function _pad2(n) {
    return n < 10 ? `0${n}` : `${n}`;
  }

  function _formatUnixSecUtc(sec) {
    const dt = new Date(sec * 1000);
    if (Number.isNaN(dt.getTime())) return "";
    return (
      `${dt.getUTCFullYear()}-${_pad2(dt.getUTCMonth() + 1)}-${_pad2(dt.getUTCDate())} ` +
      `${_pad2(dt.getUTCHours())}:${_pad2(dt.getUTCMinutes())}`
    );
  }

  function _normalizeTimestamp(barOrTime, tf) {
    if (barOrTime == null) return "";
    let raw = barOrTime;
    if (typeof barOrTime === "object") {
      raw = barOrTime.raw_time != null && String(barOrTime.raw_time).trim() !== ""
        ? barOrTime.raw_time
        : barOrTime.time;
    }
    if (raw == null) return "";

    let s = "";
    if (typeof raw === "number" && Number.isFinite(raw)) {
      s = _formatUnixSecUtc(raw);
    } else {
      s = String(raw).trim().replace("T", " ");
      if (/^\d{9,11}$/.test(s)) {
        s = _formatUnixSecUtc(Number(s));
      }
    }
    if (!s) return "";

    const normTf = normalizeTf(tf);
    if (DATE_ONLY_TFS.has(normTf)) {
      if (/^\d{4}$/.test(s)) return `${s}-01-01`;
      if (/^\d{4}-\d{2}$/.test(s)) return `${s}-01`;
      return s.slice(0, 10);
    }
    // Intraday: YYYY-MM-DD HH:MM (or YYYY-MM-DD if only date supplied)
    return s.length >= 16 ? s.slice(0, 16) : s.slice(0, 10);
  }

  function _granularityKey(normTs, normTf) {
    if (!normTs) return "";
    if (normTf === "Y") return normTs.slice(0, 4);
    if (normTf === "M") return normTs.slice(0, 7);
    if (normTf === "D" || normTf === "W") return normTs.slice(0, 10);
    return normTs;
  }

  function getChartTimeBounds(chart) {
    if (!chart) return null;
    const candles =
      Array.isArray(chart.fullCandles) && chart.fullCandles.length
        ? chart.fullCandles
        : Array.isArray(chart.rawCandles) && chart.rawCandles.length
        ? chart.rawCandles
        : null;
    if (!candles || !candles.length) return null;

    const normTf = normalizeTf(chart.timeframe || "D");
    const first = _normalizeTimestamp(candles[0], normTf);
    const last = _normalizeTimestamp(candles[candles.length - 1], normTf);
    if (!first || !last) return null;
    return first <= last ? { first, last } : { first: last, last: first };
  }

  function isTimeInChartRange(chart, cutTime) {
    if (!chart || cutTime == null) return false;
    const rawCut = String(cutTime).trim();
    if (!rawCut) return false;
    const bounds = getChartTimeBounds(chart);
    if (!bounds) return false;

    const normTf = normalizeTf(chart.timeframe || "D");
    const target = _normalizeTimestamp(rawCut, normTf);
    if (!target) return false;

    if (normTf === "Y") {
      const t = _granularityKey(target, "Y");
      const f = _granularityKey(bounds.first, "Y");
      const l = _granularityKey(bounds.last, "Y");
      return Boolean(t) && t >= f && t <= l;
    }
    if (normTf === "M") {
      const t = _granularityKey(target, "M");
      const f = _granularityKey(bounds.first, "M");
      const l = _granularityKey(bounds.last, "M");
      return Boolean(t) && t >= f && t <= l;
    }
    if (normTf === "D" || normTf === "W") {
      const t = _granularityKey(target, normTf);
      const f = _granularityKey(bounds.first, normTf);
      const l = _granularityKey(bounds.last, normTf);
      return Boolean(t) && t >= f && t <= l;
    }

    // Intraday: prefix-matched timestamp comparison
    const cmpLen = Math.min(target.length, bounds.first.length, bounds.last.length);
    if (cmpLen < 10) return false;
    const t = target.slice(0, cmpLen);
    const f = bounds.first.slice(0, cmpLen);
    const l = bounds.last.slice(0, cmpLen);
    return t >= f && t <= l;
  }

  function _boundsOverlap(boundsA, boundsB, normTf) {
    if (!boundsA || !boundsB) return true;
    if (normTf === "Y" || normTf === "M" || normTf === "D" || normTf === "W") {
      const a0 = _granularityKey(boundsA.first, normTf);
      const a1 = _granularityKey(boundsA.last, normTf);
      const b0 = _granularityKey(boundsB.first, normTf);
      const b1 = _granularityKey(boundsB.last, normTf);
      return !(b1 < a0 || b0 > a1);
    }
    const cmpLen = Math.min(
      boundsA.first.length,
      boundsA.last.length,
      boundsB.first.length,
      boundsB.last.length
    );
    if (cmpLen < 10) return true;
    const a0 = boundsA.first.slice(0, cmpLen);
    const a1 = boundsA.last.slice(0, cmpLen);
    const b0 = boundsB.first.slice(0, cmpLen);
    const b1 = boundsB.last.slice(0, cmpLen);
    return !(b1 < a0 || b0 > a1);
  }

  function getCompatibleCharts(sourceChart, allCharts, cutTime = null) {
    const sourceTf = normalizeTf(sourceChart?.timeframe || "D");
    const sourceLbl = tfLabel(sourceTf);
    const compatible = [];
    const incompatible = [];

    if (!sourceChart) {
      return { compatible, incompatible, sourceTf, tfLabel: sourceLbl };
    }

    const hasCutTime = cutTime != null && String(cutTime).trim() !== "";
    const sourceBounds = getChartTimeBounds(sourceChart);
    const seen = new Set();
    const list = Array.isArray(allCharts) ? allCharts : [];

    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!c || seen.has(c)) continue;
      seen.add(c);

      if (c === sourceChart) {
        compatible.push(c);
        continue;
      }

      const cTf = normalizeTf(c.timeframe || "D");
      const cLbl = tfLabel(cTf);
      if (cTf !== sourceTf) {
        incompatible.push({ chart: c, reason: "different_tf", tfLabel: cLbl });
        continue;
      }

      if (hasCutTime) {
        if (isTimeInChartRange(c, cutTime)) {
          compatible.push(c);
        } else {
          incompatible.push({ chart: c, reason: "out_of_range", tfLabel: cLbl });
        }
      } else {
        const cBounds = getChartTimeBounds(c);
        if (sourceBounds && cBounds && !_boundsOverlap(sourceBounds, cBounds, sourceTf)) {
          incompatible.push({ chart: c, reason: "out_of_range", tfLabel: cLbl });
        } else {
          compatible.push(c);
        }
      }
    }

    return { compatible, incompatible, sourceTf, tfLabel: sourceLbl };
  }

  function speedToIntervalMs(spd) {
    const n = Number(spd);
    if (Object.prototype.hasOwnProperty.call(SPEED_INTERVAL_MS, n)) {
      return SPEED_INTERVAL_MS[n];
    }
    if (!Number.isFinite(n) || n <= 0) return 22;
    return Math.max(22, Math.min(1500, Math.round(1000 / Math.pow(n, 0.78))));
  }

  /* ------------------------------------------------------------------------
     2. Floating Draggable Replay Popup Modal Controller
     ------------------------------------------------------------------------ */
  let _el = null;
  let _refs = null;
  let _ctx = null;
  let _open = false;
  let _draggedPos = null; // { left, top } once dragged
  let _scrubbing = false;
  let _globalListenersBound = false;

  function _readCtxState() {
    const ctx = _ctx || {};
    const dyn = typeof ctx.getState === "function" ? ctx.getState() || {} : {};

    const rawAllCharts =
      dyn.allCharts ??
      (typeof ctx.getAllCharts === "function"
        ? ctx.getAllCharts()
        : typeof ctx.getCharts === "function"
        ? ctx.getCharts()
        : ctx.allCharts);
    const allCharts = Array.isArray(rawAllCharts) ? rawAllCharts.filter(Boolean) : [];

    const sourceChart =
      dyn.sourceChart ??
      dyn.primaryChart ??
      (typeof ctx.getSourceChart === "function"
        ? ctx.getSourceChart()
        : typeof ctx.getPrimaryChart === "function"
        ? ctx.getPrimaryChart()
        : ctx.sourceChart ?? ctx.primaryChart) ??
      allCharts[0] ??
      null;

    const isBarCut = Boolean(
      dyn.isBarCut ??
        dyn.barCutMode ??
        (typeof ctx.isBarCut === "function" ? ctx.isBarCut() : ctx.isBarCut) ??
        ((sourceChart && sourceChart.cutIndex != null) ||
          allCharts.some((c) => c && c.cutIndex != null))
    );

    const isArming = Boolean(
      dyn.isArming ??
        dyn.cutArming ??
        dyn.isCutArmed ??
        (typeof ctx.isArming === "function" ? ctx.isArming() : ctx.isArming) ??
        ((sourceChart && sourceChart.tool === "replay_cut") ||
          allCharts.some((c) => c && c.tool === "replay_cut"))
    );

    const isServerReplay = Boolean(
      dyn.isServerReplay ??
        (dyn.mode === "replay") ??
        (dyn.snapshot && dyn.snapshot.mode === "replay") ??
        (typeof ctx.isServerReplay === "function" ? ctx.isServerReplay() : ctx.isServerReplay)
    );

    let isPlaying =
      dyn.isPlaying ??
      (typeof ctx.isPlaying === "function" ? ctx.isPlaying() : ctx.isPlaying);
    if (isPlaying == null) {
      if (isBarCut) {
        isPlaying = Boolean(dyn.barCutPlaying ?? dyn.barCutTimer);
      } else if (isServerReplay) {
        if (dyn.paused != null) isPlaying = !dyn.paused;
        else if (dyn.snapshot && dyn.snapshot.paused != null) isPlaying = !dyn.snapshot.paused;
        else isPlaying = false;
      } else {
        isPlaying = false;
      }
    }

    const speedVal =
      dyn.speed ??
      (typeof ctx.getSpeed === "function" ? ctx.getSpeed() : ctx.speed) ??
      (dyn.snapshot ? dyn.snapshot.speed : undefined);
    const speed = speedVal != null && Number.isFinite(Number(speedVal)) ? Number(speedVal) : 10;

    const cutTime = String(
      dyn.cutTime ??
        dyn.barCutTime ??
        (typeof ctx.getCutTime === "function" ? ctx.getCutTime() : ctx.cutTime) ??
        (sourceChart && typeof sourceChart.getCurrentCutTime === "function"
          ? sourceChart.getCurrentCutTime()
          : "") ??
        ""
    ).trim();

    const clock = String(
      dyn.clock ??
        dyn.marketClock ??
        dyn.market_clock ??
        (dyn.snapshot ? dyn.snapshot.market_clock : "") ??
        (typeof ctx.getClock === "function" ? ctx.getClock() : "") ??
        ""
    ).trim();

    let pct = 0;
    let counterText = "0%";

    if (isBarCut) {
      const total = Math.max(
        0,
        Number(
          dyn.totalBars ??
            dyn.total ??
            (sourceChart && Array.isArray(sourceChart.fullCandles)
              ? sourceChart.fullCandles.length
              : 0)
        ) || 0
      );
      let cur = 0;
      if (dyn.currentBar != null) {
        cur = Number(dyn.currentBar);
      } else if (dyn.cutIndex != null) {
        cur = Number(dyn.cutIndex) + 1;
      } else if (dyn.currentIndex != null) {
        cur = Number(dyn.currentIndex) + 1;
      } else if (sourceChart && sourceChart.cutIndex != null) {
        cur = Number(sourceChart.cutIndex) + 1;
      } else if (dyn.current != null) {
        cur = Number(dyn.current);
      } else {
        cur = total;
      }
      cur = Math.max(0, Math.min(total, cur));
      pct = total > 0 ? (cur / total) * 100 : 0;
      counterText = total > 0 ? `${cur} / ${total}` : "0 / 0";
    } else if (isServerReplay) {
      const rawPct =
        dyn.progressPct ??
        dyn.progress_pct ??
        (dyn.snapshot ? dyn.snapshot.progress_pct : undefined) ??
        (dyn.fraction != null ? Number(dyn.fraction) * 100 : 0);
      pct = Math.max(0, Math.min(100, Number(rawPct) || 0));
      counterText = `${Math.round(pct)}%`;
    } else {
      const total =
        sourceChart && Array.isArray(sourceChart.fullCandles)
          ? sourceChart.fullCandles.length
          : sourceChart && Array.isArray(sourceChart.rawCandles)
          ? sourceChart.rawCandles.length
          : 0;
      pct = 0;
      counterText = total > 0 ? `${total} 根` : "--";
    }

    return {
      allCharts,
      sourceChart,
      isBarCut,
      isArming,
      isServerReplay,
      isPlaying: Boolean(isPlaying),
      speed,
      cutTime,
      clock,
      pct: Math.max(0, Math.min(100, pct)),
      counterText,
    };
  }

  function _clampPosition(left, top) {
    if (!_el) return { left, top };
    const pad = 8;
    const w = _el.offsetWidth || 420;
    const h = _el.offsetHeight || 82;
    const maxL = Math.max(pad, global.innerWidth - w - pad);
    const maxT = Math.max(pad, global.innerHeight - h - pad);
    return {
      left: Math.max(pad, Math.min(maxL, Math.round(left))),
      top: Math.max(pad, Math.min(maxT, Math.round(top))),
    };
  }

  function _applyDraggedPos(left, top) {
    if (!_el) return;
    const pos = _clampPosition(left, top);
    _draggedPos = pos;
    _el.classList.add("is-dragged");
    _el.style.left = `${pos.left}px`;
    _el.style.top = `${pos.top}px`;
    _el.style.bottom = "auto";
    _el.style.transform = "none";
  }

  function _resetPositionToDefault() {
    if (!_el) return;
    _draggedPos = null;
    _el.classList.remove("is-dragged");
    _el.style.left = "";
    _el.style.top = "";
    _el.style.bottom = "";
    _el.style.transform = "";
  }

  function _ensureDOM() {
    if (_el) return _el;

    const existing = global.document.getElementById("replay-popup-modal");
    if (existing) existing.remove();

    const root = global.document.createElement("div");
    root.id = "replay-popup-modal";
    root.className = "qt-rp-modal hidden";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "false");
    root.setAttribute("aria-label", "回放控制弹窗");

    // --- Header Row ---
    const header = global.document.createElement("div");
    header.className = "qt-rp-header";

    const dragHandle = global.document.createElement("span");
    dragHandle.className = "qt-rp-drag";
    dragHandle.title = "拖动移动回放弹窗（双击复位至底部居中）";
    const dots = global.document.createElement("span");
    dots.className = "qt-rp-drag-dots";
    dots.textContent = "⋮⋮";
    const dragTxt = global.document.createElement("span");
    dragTxt.textContent = "回放控制";
    dragHandle.appendChild(dots);
    dragHandle.appendChild(dragTxt);

    const statusPill = global.document.createElement("span");
    statusPill.className = "qt-rp-status";
    statusPill.textContent = "✂️ 请点击图上K线选择回放起点";

    const syncWrap = global.document.createElement("span");
    syncWrap.className = "qt-rp-sync-wrap hidden";
    const syncBadge = global.document.createElement("span");
    syncBadge.className = "qt-rp-sync-badge";
    const syncSkip = global.document.createElement("span");
    syncSkip.className = "qt-rp-sync-skip hidden";
    syncWrap.appendChild(syncBadge);
    syncWrap.appendChild(syncSkip);

    const spacer = global.document.createElement("span");
    spacer.className = "qt-rp-spacer";

    const closeBtn = global.document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "qt-rp-close";
    closeBtn.title = "关闭回放弹窗 (Esc)";
    closeBtn.setAttribute("aria-label", "关闭回放弹窗");
    closeBtn.textContent = "×";

    header.appendChild(dragHandle);
    header.appendChild(statusPill);
    header.appendChild(syncWrap);
    header.appendChild(spacer);
    header.appendChild(closeBtn);

    // --- Controls Row ---
    const body = global.document.createElement("div");
    body.className = "qt-rp-body";

    const transportGroup = global.document.createElement("div");
    transportGroup.className = "qt-rp-group";

    const armBtn = global.document.createElement("button");
    armBtn.type = "button";
    armBtn.className = "qt-rp-btn";
    armBtn.dataset.rpAct = "arm";
    armBtn.title = "点击后悬停在K线图上预览并选择回放起点";
    armBtn.textContent = "✂️ 选点剪断";

    const playBtn = global.document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "qt-rp-btn primary";
    playBtn.dataset.rpAct = "play";
    playBtn.textContent = "▶ 播放";

    const stepBtn = global.document.createElement("button");
    stepBtn.type = "button";
    stepBtn.className = "qt-rp-btn";
    stepBtn.dataset.rpAct = "step";
    stepBtn.title = "单步前进一根K线或一组逐笔";
    stepBtn.textContent = "▶| 单步";

    transportGroup.appendChild(armBtn);
    transportGroup.appendChild(playBtn);
    transportGroup.appendChild(stepBtn);

    const speedGroup = global.document.createElement("div");
    speedGroup.className = "qt-rp-speed-group";
    speedGroup.setAttribute("role", "group");
    speedGroup.setAttribute("aria-label", "回放倍速");
    const speedBtns = [];
    SPEED_OPTIONS.forEach(({ spd, label }) => {
      const b = global.document.createElement("button");
      b.type = "button";
      b.className = "qt-rp-spd";
      b.dataset.rpSpeed = String(spd);
      b.textContent = label;
      b.addEventListener("click", () => {
        if (_ctx && typeof _ctx.onSetSpeed === "function") {
          _ctx.onSetSpeed(spd);
        }
        refresh();
      });
      speedGroup.appendChild(b);
      speedBtns.push(b);
    });

    const seekGroup = global.document.createElement("div");
    seekGroup.className = "qt-rp-seek-group hidden";
    seekGroup.setAttribute("role", "group");
    seekGroup.setAttribute("aria-label", "盘中时间快跳");
    INTRADAY_SEEKS.forEach((hhmm) => {
      const b = global.document.createElement("button");
      b.type = "button";
      b.className = "qt-rp-seek";
      b.dataset.rpSeek = `${hhmm}:00`;
      b.textContent = hhmm;
      b.addEventListener("click", () => {
        if (_ctx && typeof _ctx.onSeekTime === "function") {
          _ctx.onSeekTime(`${hhmm}:00`);
        }
      });
      seekGroup.appendChild(b);
    });

    const scrubber = global.document.createElement("div");
    scrubber.className = "qt-rp-scrubber";
    const track = global.document.createElement("div");
    track.className = "qt-rp-track";
    track.setAttribute("role", "slider");
    track.setAttribute("tabindex", "0");
    track.setAttribute("aria-label", "回放进度条");
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", "100");
    track.setAttribute("aria-valuenow", "0");
    const fill = global.document.createElement("div");
    fill.className = "qt-rp-fill";
    const thumb = global.document.createElement("div");
    thumb.className = "qt-rp-thumb";
    track.appendChild(fill);
    track.appendChild(thumb);

    const counter = global.document.createElement("span");
    counter.className = "qt-rp-counter";
    counter.textContent = "0%";
    scrubber.appendChild(track);
    scrubber.appendChild(counter);

    const exitBtn = global.document.createElement("button");
    exitBtn.type = "button";
    exitBtn.className = "qt-rp-btn danger hidden";
    exitBtn.dataset.rpAct = "exit";
    exitBtn.title = "退出K线剪断并恢复完整历史K线";
    exitBtn.textContent = "✕ 退出剪断";

    body.appendChild(transportGroup);
    body.appendChild(speedGroup);
    body.appendChild(seekGroup);
    body.appendChild(scrubber);
    body.appendChild(exitBtn);

    root.appendChild(header);
    root.appendChild(body);
    global.document.body.appendChild(root);

    // --- Bind Button Actions ---
    armBtn.addEventListener("click", () => {
      if (_ctx && typeof _ctx.onArmCut === "function") _ctx.onArmCut();
      refresh();
    });
    playBtn.addEventListener("click", () => {
      if (_ctx && typeof _ctx.onTogglePlay === "function") _ctx.onTogglePlay();
      refresh();
    });
    stepBtn.addEventListener("click", () => {
      if (_ctx && typeof _ctx.onStep === "function") _ctx.onStep();
      refresh();
    });
    exitBtn.addEventListener("click", () => {
      if (_ctx && typeof _ctx.onExitReplay === "function") _ctx.onExitReplay();
      refresh();
    });
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      close({ reason: "close_button" });
    });

    // --- Pointer Events Dragging on Header ---
    let dragState = null;
    header.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (e.target && e.target.closest("button, input, select, a")) return;
      const rect = root.getBoundingClientRect();
      dragState = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originLeft: rect.left,
        originTop: rect.top,
      };
      root.classList.add("is-dragging");
      try {
        header.setPointerCapture(e.pointerId);
      } catch (_) {}
      e.preventDefault();
    });

    header.addEventListener("pointermove", (e) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      const nextL = dragState.originLeft + (e.clientX - dragState.startX);
      const nextT = dragState.originTop + (e.clientY - dragState.startY);
      _applyDraggedPos(nextL, nextT);
    });

    const endDrag = (e) => {
      if (!dragState || (e.pointerId != null && e.pointerId !== dragState.pointerId)) return;
      dragState = null;
      root.classList.remove("is-dragging");
      try {
        if (header.hasPointerCapture(e.pointerId)) {
          header.releasePointerCapture(e.pointerId);
        }
      } catch (_) {}
    };
    header.addEventListener("pointerup", endDrag);
    header.addEventListener("pointercancel", endDrag);

    dragHandle.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      _resetPositionToDefault();
    });

    // --- Pointer Events Interactive Scrubber (Click + Drag + Keyboard) ---
    const seekFromClientX = (clientX) => {
      const rect = track.getBoundingClientRect();
      const fraction = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const pctStr = `${(fraction * 100).toFixed(2)}%`;
      fill.style.width = pctStr;
      thumb.style.left = pctStr;
      track.setAttribute("aria-valuenow", String(Math.round(fraction * 100)));
      if (_ctx && typeof _ctx.onSeekPct === "function") {
        _ctx.onSeekPct(fraction);
      }
    };

    let scrubPointerId = null;
    track.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      _scrubbing = true;
      scrubPointerId = e.pointerId;
      track.classList.add("scrubbing");
      try {
        track.setPointerCapture(e.pointerId);
      } catch (_) {}
      seekFromClientX(e.clientX);
      e.preventDefault();
    });

    track.addEventListener("pointermove", (e) => {
      if (!_scrubbing || e.pointerId !== scrubPointerId) return;
      seekFromClientX(e.clientX);
    });

    const endScrub = (e) => {
      if (!_scrubbing || (e.pointerId != null && e.pointerId !== scrubPointerId)) return;
      _scrubbing = false;
      scrubPointerId = null;
      track.classList.remove("scrubbing");
      try {
        if (track.hasPointerCapture(e.pointerId)) {
          track.releasePointerCapture(e.pointerId);
        }
      } catch (_) {}
      refresh();
    };
    track.addEventListener("pointerup", endScrub);
    track.addEventListener("pointercancel", endScrub);

    track.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const st = _readCtxState();
      const delta = e.key === "ArrowRight" ? 0.02 : -0.02;
      const nextFrac = Math.max(0, Math.min(1, st.pct / 100 + delta));
      if (_ctx && typeof _ctx.onSeekPct === "function") {
        _ctx.onSeekPct(nextFrac);
      }
      refresh();
    });

    // --- Global Escape & Resize Handlers (bound once) ---
    if (!_globalListenersBound) {
      _globalListenersBound = true;
      global.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || !_open) return;
        const target = e.target;
        const tag = target && target.tagName ? target.tagName.toUpperCase() : "";
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        const st = _readCtxState();
        if (st.isArming && _ctx && typeof _ctx.onCancelArm === "function") {
          _ctx.onCancelArm();
          refresh();
          return;
        }
        close({ reason: "escape" });
      });

      global.addEventListener("resize", () => {
        if (_open && _draggedPos) {
          _applyDraggedPos(_draggedPos.left, _draggedPos.top);
        }
      });
    }

    _el = root;
    _refs = {
      statusPill,
      syncWrap,
      syncBadge,
      syncSkip,
      armBtn,
      playBtn,
      stepBtn,
      speedBtns,
      seekGroup,
      track,
      fill,
      thumb,
      counter,
      exitBtn,
    };
    return _el;
  }

  function _formatSkipSummary(incompatible) {
    if (!incompatible || !incompatible.length) return "";
    const counts = new Map();
    const order = [];
    for (let i = 0; i < incompatible.length; i++) {
      const it = incompatible[i];
      const reasonTxt = it.reason === "out_of_range" ? "不在区间" : "不同周期";
      const lbl = it.tfLabel || tfLabel(it.chart?.timeframe || "");
      const key = `${lbl}|${reasonTxt}`;
      if (!counts.has(key)) {
        counts.set(key, { lbl, reasonTxt, count: 0 });
        order.push(key);
      }
      counts.get(key).count += 1;
    }
    const parts = order.map((k) => {
      const item = counts.get(k);
      const qty = item.count > 1 ? `×${item.count}` : "";
      return `${item.lbl}${qty}(${item.reasonTxt})`;
    });
    return `跳过: ${parts.join("、")}`;
  }

  function refresh(patchCtx) {
    if (patchCtx && typeof patchCtx === "object") {
      _ctx = Object.assign({}, _ctx || {}, patchCtx);
    }
    if (!_el || !_refs) return;

    const st = _readCtxState();
    const {
      statusPill,
      syncWrap,
      syncBadge,
      syncSkip,
      armBtn,
      playBtn,
      speedBtns,
      seekGroup,
      track,
      fill,
      thumb,
      counter,
      exitBtn,
    } = _refs;

    // 1. Status Pill
    statusPill.classList.remove("state-arming", "state-server");
    if (st.isArming) {
      statusPill.classList.add("state-arming");
      statusPill.textContent = "✂️ 请点击图上K线选择回放起点";
    } else if (st.isBarCut) {
      const displayTime = st.cutTime
        ? st.cutTime.length > 16
          ? st.cutTime.slice(0, 16)
          : st.cutTime
        : "";
      statusPill.textContent = displayTime
        ? `✂️ K线回放中 · ${displayTime}`
        : "✂️ K线回放中";
    } else if (st.isServerReplay) {
      statusPill.classList.add("state-server");
      const shortClk = st.clock
        ? st.clock.length > 10
          ? st.clock.slice(-8)
          : st.clock
        : "--:--:--";
      statusPill.textContent = `⏪ 逐笔回放 · ${shortClk}`;
    } else {
      statusPill.classList.add("state-arming");
      statusPill.textContent = "✂️ 请点击图上K线选择回放起点";
    }

    // 2. Auto-detected Multi-View Sync Badge (only when allCharts.length > 1)
    if (st.allCharts.length > 1 && st.sourceChart) {
      const syncInfo = getCompatibleCharts(
        st.sourceChart,
        st.allCharts,
        st.isBarCut && st.cutTime ? st.cutTime : null
      );
      const total = st.allCharts.length;
      const synced = syncInfo.compatible.length;
      syncWrap.classList.remove("hidden");
      syncBadge.classList.toggle("is-solo", synced <= 1);
      if (synced > 1) {
        syncBadge.textContent = `🔗 已识别多视图 · 自动同步 ${synced}/${total} 个同周期(${syncInfo.tfLabel})`;
      } else {
        syncBadge.textContent = `🔗 已识别多视图 · 仅当前周期(${syncInfo.tfLabel}) 1/${total}`;
      }

      const skipTxt = _formatSkipSummary(syncInfo.incompatible);
      if (skipTxt) {
        syncSkip.textContent = skipTxt;
        syncSkip.title = skipTxt;
        syncSkip.classList.remove("hidden");
      } else {
        syncSkip.textContent = "";
        syncSkip.classList.add("hidden");
      }
    } else {
      syncWrap.classList.add("hidden");
    }

    // 3. Controls State
    armBtn.classList.toggle("armed", st.isArming);
    playBtn.textContent = st.isPlaying ? "⏸ 暂停" : "▶ 播放";
    exitBtn.classList.toggle("hidden", !st.isBarCut);
    seekGroup.classList.toggle("hidden", !(st.isServerReplay && !st.isBarCut));

    // 4. Active Speed Pill
    for (let i = 0; i < speedBtns.length; i++) {
      const b = speedBtns[i];
      b.classList.toggle("active", Number(b.dataset.rpSpeed) === st.speed);
    }

    // 5. Progress Scrubber (avoid jitter while pointer actively scrubbing)
    if (!_scrubbing) {
      const pctStr = `${st.pct.toFixed(2)}%`;
      fill.style.width = pctStr;
      thumb.style.left = pctStr;
      track.setAttribute("aria-valuenow", String(Math.round(st.pct)));
    }
    counter.textContent = st.counterText;

    // 6. Keep dragged modal inside viewport if content width changed
    if (_open && _draggedPos) {
      _applyDraggedPos(_draggedPos.left, _draggedPos.top);
    }
  }

  function open(ctx) {
    _ctx = ctx || _ctx || {};
    const el = _ensureDOM();
    _open = true;
    el.classList.remove("hidden");
    refresh();
    if (_draggedPos) {
      _applyDraggedPos(_draggedPos.left, _draggedPos.top);
    }
    return el;
  }

  function close(opts) {
    if (!_open) return;
    _open = false;
    _scrubbing = false;
    if (_el) {
      _el.classList.add("hidden");
      _el.classList.remove("is-dragging");
    }
    if (_ctx && typeof _ctx.onClose === "function") {
      _ctx.onClose(opts);
    }
  }

  function isOpen() {
    return _open;
  }

  global.QTReplayModal = {
    normalizeTf,
    tfLabel,
    getChartTimeBounds,
    isTimeInChartRange,
    getCompatibleCharts,
    speedToIntervalMs,
    open,
    refresh,
    close,
    isOpen,
  };
})(typeof window !== "undefined" ? window : globalThis);
