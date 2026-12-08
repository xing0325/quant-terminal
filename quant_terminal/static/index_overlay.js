/* ==========================================================================
   iFinD Supercharts · Left-Rail Market Index Overlay Controller & Popover
   - Public API: window.QTIndexOverlay
   - Persistent state in localStorage["qt_index_overlay_v1"]
   - 5 Core A-Share Indices (same timeline, left price axis, right centered 0% pct axis)
   ========================================================================== */
(function () {
  "use strict";

  const STORAGE_KEY = "qt_index_overlay_v1";
  const CACHE_TTL_MS = 8000;
  const MAX_CACHE_ENTRIES = 32;
  const POPOVER_ID = "index-overlay-pop";

  const INDICES = Object.freeze([
    Object.freeze({ code: "000001.SH", name: "上证指数", short: "上证", color: "#f59e0b" }),
    Object.freeze({ code: "000300.SH", name: "沪深300", short: "沪300", color: "#38bdf8" }),
    Object.freeze({ code: "399001.SZ", name: "深证成指", short: "深成", color: "#a78bfa" }),
    Object.freeze({ code: "399006.SZ", name: "创业板指", short: "创业", color: "#f472b6" }),
    Object.freeze({ code: "000688.SH", name: "科创50", short: "科创", color: "#34d399" }),
  ]);

  const TF_LABELS = Object.freeze({
    "1m": "分时",
    "5m": "5分",
    "15m": "15分",
    "30m": "30分",
    "60m": "1时",
    "1h": "1时",
    D: "日线",
    "1D": "日线",
    W: "周线",
    "1W": "周线",
    M: "月线",
    "1M": "月线",
  });

  const DEFAULT_STATE = Object.freeze({
    enabled: false,
    indexCode: "000001.SH",
    color: "#f59e0b",
    lineWidth: 2.0,
  });

  function getIndexMeta(code) {
    return INDICES.find((item) => item.code === code) || INDICES[0];
  }

  function isValidHexColor(val) {
    return typeof val === "string" && /^#[0-9a-fA-F]{6}$/.test(val.trim());
  }

  function clampLineWidth(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return DEFAULT_STATE.lineWidth;
    const snapped = Math.round(n * 2) / 2;
    return Math.min(4.0, Math.max(1.0, snapped));
  }

  function escHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function loadPersistedState() {
    let parsed = null;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) parsed = JSON.parse(raw);
    } catch (_) {
      parsed = null;
    }
    const meta = getIndexMeta(parsed?.indexCode);
    const color = isValidHexColor(parsed?.color) ? parsed.color.trim().toLowerCase() : meta.color;
    return {
      enabled: Boolean(parsed?.enabled),
      indexCode: meta.code,
      color,
      lineWidth: clampLineWidth(parsed?.lineWidth),
    };
  }

  const state = loadPersistedState();
  let isCustomColor = state.color.toLowerCase() !== getIndexMeta(state.indexCode).color.toLowerCase();

  let hooks = {
    buttonEl: null,
    getActiveCharts: null,
    getPrimaryChart: null,
    getCurrentTf: null,
    onStateChange: null,
  };

  let popoverEl = null;
  let isOpen = false;
  let isLoading = false;
  let lastError = "";
  let lastSyncInfo = null; // { code, name, tf, count, ts }
  let globalListenersBound = false;
  let boundButtonEl = null;

  // Lightweight 8s TTL cache + in-flight request deduplication keyed by `${indexCode}|${tf}`
  const candleCache = new Map();
  const inflightMap = new Map();
  // Per-chart monotonic sequence token to discard stale out-of-order async responses
  const chartSeqMap = new WeakMap();

  function saveState() {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          enabled: Boolean(state.enabled),
          indexCode: state.indexCode,
          color: state.color,
          lineWidth: state.lineWidth,
        })
      );
    } catch (_) {
      // Ignore quota / private browsing storage restrictions
    }
  }

  function getStateSnapshot() {
    const meta = getIndexMeta(state.indexCode);
    return {
      enabled: Boolean(state.enabled),
      indexCode: state.indexCode,
      color: state.color,
      lineWidth: state.lineWidth,
      indexMeta: meta,
    };
  }

  function notifyStateChange() {
    if (typeof hooks.onStateChange === "function") {
      try {
        hooks.onStateChange(getStateSnapshot());
      } catch (err) {
        console.warn("[QTIndexOverlay] onStateChange callback error:", err);
      }
    }
  }

  function resolvePrimaryChart() {
    if (typeof hooks.getPrimaryChart === "function") {
      try {
        const c = hooks.getPrimaryChart();
        if (c && !c._destroyed) return c;
      } catch (_) {}
    }
    if (typeof hooks.getActiveCharts === "function") {
      try {
        const list = hooks.getActiveCharts();
        if (Array.isArray(list)) {
          const first = list.find((c) => c && !c._destroyed);
          if (first) return first;
        }
      } catch (_) {}
    }
    return null;
  }

  function resolveTargetCharts() {
    const out = [];
    const seen = new Set();
    const push = (c) => {
      if (c && !c._destroyed && !seen.has(c)) {
        seen.add(c);
        out.push(c);
      }
    };
    if (typeof hooks.getPrimaryChart === "function") {
      try {
        push(hooks.getPrimaryChart());
      } catch (_) {}
    }
    if (typeof hooks.getActiveCharts === "function") {
      try {
        const list = hooks.getActiveCharts();
        if (Array.isArray(list)) list.forEach(push);
      } catch (_) {}
    }
    return out;
  }

  function resolveCurrentTf(chart) {
    if (chart && chart.timeframe) return String(chart.timeframe);
    if (typeof hooks.getCurrentTf === "function") {
      try {
        const tf = hooks.getCurrentTf();
        if (tf) return String(tf);
      } catch (_) {}
    }
    const primary = resolvePrimaryChart();
    if (primary && primary.timeframe) return String(primary.timeframe);
    return "D";
  }

  async function fetchIndexData(indexCode, tf, forceRefresh = false) {
    const normTf = String(tf || "D");
    const key = `${indexCode}|${normTf}`;
    const now = Date.now();

    if (!forceRefresh) {
      const cached = candleCache.get(key);
      if (cached && now - cached.ts < CACHE_TTL_MS) {
        return cached.data;
      }
      const pending = inflightMap.get(key);
      if (pending) {
        return pending;
      }
    }

    const url = `/api/chart?code=${encodeURIComponent(indexCode)}&tf=${encodeURIComponent(normTf)}&limit=600`;
    const promise = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (!data || data.error) {
          throw new Error(data?.error || "指数行情数据为空");
        }
        if (candleCache.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = candleCache.keys().next().value;
          if (oldestKey !== undefined) candleCache.delete(oldestKey);
        }
        candleCache.set(key, { ts: Date.now(), data });
        return data;
      })
      .finally(() => {
        if (inflightMap.get(key) === promise) {
          inflightMap.delete(key);
        }
      });

    inflightMap.set(key, promise);
    return promise;
  }

  async function syncForChart(chart, opts) {
    if (!chart || chart._destroyed) return false;

    const seq = (chartSeqMap.get(chart) || 0) + 1;
    chartSeqMap.set(chart, seq);

    if (!state.enabled) {
      if (typeof chart.setIndexOverlay === "function") {
        chart.setIndexOverlay({ enabled: false });
      }
      isLoading = false;
      lastError = "";
      if (isOpen) renderPopoverState();
      return true;
    }

    const tf = resolveCurrentTf(chart);
    const reqCode = state.indexCode;
    const idxMeta = getIndexMeta(reqCode);
    const forceRefresh = Boolean(opts && opts.forceRefresh);

    const cacheKey = `${reqCode}|${tf}`;
    const hasWarmCache =
      !forceRefresh &&
      candleCache.has(cacheKey) &&
      Date.now() - candleCache.get(cacheKey).ts < CACHE_TTL_MS;

    if (!hasWarmCache) {
      isLoading = true;
      lastError = "";
      if (isOpen) renderPopoverState();
    }

    try {
      const data = await fetchIndexData(reqCode, tf, forceRefresh);

      // Discard stale response if chart was destroyed, superseded, disabled, or index changed
      if (
        chart._destroyed ||
        chartSeqMap.get(chart) !== seq ||
        !state.enabled ||
        state.indexCode !== reqCode
      ) {
        return false;
      }

      const candles = Array.isArray(data?.candles) ? data.candles : [];
      if (typeof chart.setIndexOverlay === "function") {
        chart.setIndexOverlay({
          enabled: true,
          code: state.indexCode,
          name: idxMeta.name,
          short: idxMeta.short,
          color: state.color,
          lineWidth: state.lineWidth,
          candles,
        });
      }

      isLoading = false;
      lastError = "";
      lastSyncInfo = {
        code: state.indexCode,
        name: idxMeta.name,
        tf,
        count: candles.length,
        ts: Date.now(),
      };
      if (isOpen) renderPopoverState();
      return true;
    } catch (err) {
      if (chartSeqMap.get(chart) === seq && state.enabled && state.indexCode === reqCode) {
        isLoading = false;
        lastError = err && err.message ? String(err.message) : "指数行情加载失败";
        if (isOpen) renderPopoverState();
      }
      console.warn("[QTIndexOverlay] Failed to load index overlay:", err);
      return false;
    }
  }

  async function syncActiveCharts(opts) {
    const targets = resolveTargetCharts();
    if (!targets.length) {
      isLoading = false;
      if (isOpen) renderPopoverState();
      return [];
    }
    return Promise.all(targets.map((c) => syncForChart(c, opts)));
  }

  function syncButtonUI() {
    const btn = hooks.buttonEl || document.getElementById("btn-index-overlay");
    if (!btn) return;
    const meta = getIndexMeta(state.indexCode);
    btn.classList.toggle("active", Boolean(state.enabled));
    btn.classList.toggle("idx-ov-open", Boolean(isOpen));
    btn.style.setProperty("--idx-ov-accent", state.color);
    btn.dataset.indexCode = state.indexCode;
    btn.setAttribute("aria-pressed", String(Boolean(state.enabled)));
    btn.setAttribute("aria-expanded", String(Boolean(isOpen)));
    btn.setAttribute("aria-haspopup", "dialog");
    btn.setAttribute("aria-controls", POPOVER_ID);
    btn.title = state.enabled
      ? `大盘指数叠加：已开启 ${meta.name} (${meta.code}) · 左轴价格 / 右轴涨跌幅% (0%居中)`
      : "大盘指数叠加对比（左轴个股价格 · 右轴涨跌幅% · 0%居中）";
  }

  function buildPopoverMarkup() {
    const pillsHtml = INDICES.map((idx) => {
      return `
        <button type="button" class="idx-ov-pill" data-index-code="${escHtml(idx.code)}" role="radio" aria-checked="false">
          <span class="idx-ov-pill-left">
            <span class="idx-ov-swatch" style="--swatch:${escHtml(idx.color)}"></span>
            <span class="idx-ov-pill-name">${escHtml(idx.name)}</span>
            <span class="idx-ov-pill-code num">${escHtml(idx.code)}</span>
          </span>
          <span class="idx-ov-pill-right">
            <span class="idx-ov-same-badge hidden">当前主图</span>
            <span class="idx-ov-check" aria-hidden="true">
              <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M3.5 8.5l3 3 6-6.5"/>
              </svg>
            </span>
          </span>
        </button>
      `;
    }).join("");

    return `
      <span class="idx-ov-caret" aria-hidden="true"></span>
      <div class="idx-ov-inner">
        <div class="idx-ov-hdr">
        <div class="idx-ov-title-wrap">
          <span class="idx-ov-title-ico" aria-hidden="true">
            <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
              <path d="M2.5 14.5l4-4.5 3.5 2.5 4.5-6 3 2"/>
              <path d="M2.5 10h15" stroke-dasharray="2 2" opacity="0.55"/>
            </svg>
          </span>
          <span class="idx-ov-title">大盘指数叠加对比</span>
          <span id="idx-ov-state-pill" class="idx-ov-state-pill">未开启</span>
        </div>
        <label class="idx-ov-switch" title="开启或关闭大盘指数同轴叠加">
          <input type="checkbox" id="idx-ov-master-toggle" class="idx-ov-switch-input" role="switch" aria-label="开启或关闭大盘指数叠加" />
          <span class="idx-ov-switch-track"><span class="idx-ov-switch-thumb"></span></span>
          <span id="idx-ov-switch-lbl" class="idx-ov-switch-lbl">关闭</span>
        </label>
      </div>

      <div class="idx-ov-axis-card">
        <svg class="idx-ov-diagram" viewBox="0 0 284 54" role="img" aria-label="双轴示意：左轴显示个股具体价格，右轴显示涨跌幅百分比且0%居中上正下负">
          <rect x="44" y="3" width="194" height="24" class="idx-diag-pos-bg" rx="2"/>
          <rect x="44" y="27" width="194" height="24" class="idx-diag-neg-bg" rx="2"/>
          <line x1="44" y1="3" x2="44" y2="51" class="idx-diag-axis"/>
          <line x1="238" y1="3" x2="238" y2="51" class="idx-diag-axis"/>
          <line x1="44" y1="27" x2="238" y2="27" class="idx-diag-zero"/>
          <polyline points="48,38 78,31 108,34 140,21 174,15 206,19 234,9" class="idx-diag-stock"/>
          <polyline id="idx-diag-index-line" points="48,32 78,28 108,30 140,25 174,21 206,24 234,17" class="idx-diag-index"/>
          <text x="40" y="10" text-anchor="end" class="idx-diag-lbl">¥185</text>
          <text x="40" y="30" text-anchor="end" class="idx-diag-lbl">¥172</text>
          <text x="40" y="50" text-anchor="end" class="idx-diag-lbl">¥160</text>
          <text x="242" y="10" text-anchor="start" class="idx-diag-pos">+5%</text>
          <rect x="241" y="20.5" width="38" height="13" rx="3" class="idx-diag-zero-pill"/>
          <text x="260" y="29.8" text-anchor="middle" class="idx-diag-zero-txt">0% 居中</text>
          <text x="242" y="50" text-anchor="start" class="idx-diag-neg">-5%</text>
        </svg>
        <div class="idx-ov-axis-note">
          左轴: 个股具体价格 <span class="idx-ov-axis-sep">｜</span> 右轴: 涨跌幅 %（<strong>0% 居中</strong> · 上正下负）
        </div>
      </div>

      <div id="idx-ov-same-hint" class="idx-ov-same-hint hidden" role="status">
        <div class="idx-ov-same-text" id="idx-ov-same-text"></div>
        <button type="button" id="idx-ov-same-alt-btn" class="idx-ov-same-alt-btn"></button>
      </div>

      <div class="idx-ov-section">
        <div class="idx-ov-sec-hdr">
          <span>选择叠加大盘指数</span>
          <span id="idx-ov-tf-badge" class="idx-ov-tf-badge num">周期: 日线</span>
        </div>
        <div id="idx-ov-list" class="idx-ov-list" role="radiogroup" aria-label="大盘指数列表">
          ${pillsHtml}
        </div>
      </div>

      <div class="idx-ov-style-box">
        <div class="idx-ov-sec-hdr">
          <span>指数曲线样式</span>
          <span id="idx-ov-preview-bar" class="idx-ov-preview-bar" aria-hidden="true"></span>
        </div>
        <div class="idx-ov-style-row">
          <span class="idx-ov-style-lbl">曲线颜色</span>
          <div class="idx-ov-color-ctrls">
            <label class="idx-ov-color-picker" title="自定义指数曲线颜色">
              <span id="idx-ov-color-dot" class="idx-ov-color-dot"></span>
              <input type="color" id="idx-ov-color" class="idx-ov-color-input" aria-label="选择指数曲线颜色" />
              <span id="idx-ov-color-hex" class="idx-ov-color-hex num">#F59E0B</span>
            </label>
            <button type="button" id="idx-ov-color-reset" class="idx-ov-reset-btn hidden" title="恢复该指数默认配色">默认色</button>
          </div>
        </div>
        <div class="idx-ov-style-row">
          <span class="idx-ov-style-lbl">线条粗细</span>
          <div class="idx-ov-width-ctrls">
            <input type="range" id="idx-ov-width" class="idx-ov-range" min="1" max="4" step="0.5" value="2" aria-label="指数曲线线条粗细" />
            <span id="idx-ov-width-val" class="idx-ov-width-val num">2.0px</span>
          </div>
        </div>
      </div>

      <div id="idx-ov-status" class="idx-ov-status hidden" role="status" aria-live="polite"></div>

      <div id="idx-ov-footer" class="idx-ov-footer hidden">
        <button type="button" id="idx-ov-disable-btn" class="idx-ov-disable-btn">
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">
            <path d="M4 4l8 8M12 4l-8 8"/>
          </svg>
          <span>关闭叠加恢复单轴</span>
        </button>
      </div>
      </div>
    `;
  }

  function ensurePopoverEl() {
    if (popoverEl && document.body.contains(popoverEl)) return popoverEl;
    const existing = document.getElementById(POPOVER_ID);
    if (existing) existing.remove();

    const el = document.createElement("div");
    el.id = POPOVER_ID;
    el.className = "idx-ov-popover hidden";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "大盘指数叠加对比设置");
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = buildPopoverMarkup();
    document.body.appendChild(el);
    popoverEl = el;
    bindPopoverEvents(el);
    return el;
  }

  function bindPopoverEvents(el) {
    const masterToggle = el.querySelector("#idx-ov-master-toggle");
    if (masterToggle) {
      masterToggle.addEventListener("change", () => {
        setEnabled(masterToggle.checked);
      });
    }

    const listEl = el.querySelector("#idx-ov-list");
    if (listEl) {
      listEl.addEventListener("click", (ev) => {
        const pill = ev.target.closest(".idx-ov-pill[data-index-code]");
        if (!pill) return;
        const nextCode = pill.dataset.indexCode;
        selectIndex(nextCode);
      });
    }

    const altBtn = el.querySelector("#idx-ov-same-alt-btn");
    if (altBtn) {
      altBtn.addEventListener("click", () => {
        const altCode = altBtn.dataset.altCode;
        if (altCode) selectIndex(altCode);
      });
    }

    const colorInput = el.querySelector("#idx-ov-color");
    if (colorInput) {
      const handleColor = () => {
        const nextColor = colorInput.value;
        if (!isValidHexColor(nextColor)) return;
        state.color = nextColor.toLowerCase();
        isCustomColor = state.color !== getIndexMeta(state.indexCode).color.toLowerCase();
        saveState();
        syncButtonUI();
        renderPopoverState();
        notifyStateChange();
        if (state.enabled) {
          syncActiveCharts();
        }
      };
      colorInput.addEventListener("input", handleColor);
      colorInput.addEventListener("change", handleColor);
    }

    const colorResetBtn = el.querySelector("#idx-ov-color-reset");
    if (colorResetBtn) {
      colorResetBtn.addEventListener("click", () => {
        const meta = getIndexMeta(state.indexCode);
        state.color = meta.color;
        isCustomColor = false;
        saveState();
        syncButtonUI();
        renderPopoverState();
        notifyStateChange();
        if (state.enabled) {
          syncActiveCharts();
        }
      });
    }

    const widthInput = el.querySelector("#idx-ov-width");
    if (widthInput) {
      const handleWidth = () => {
        state.lineWidth = clampLineWidth(widthInput.value);
        saveState();
        renderPopoverState();
        notifyStateChange();
        if (state.enabled) {
          syncActiveCharts();
        }
      };
      widthInput.addEventListener("input", handleWidth);
      widthInput.addEventListener("change", handleWidth);
    }

    const disableBtn = el.querySelector("#idx-ov-disable-btn");
    if (disableBtn) {
      disableBtn.addEventListener("click", () => {
        setEnabled(false);
        closePopover();
      });
    }

    const statusEl = el.querySelector("#idx-ov-status");
    if (statusEl) {
      statusEl.addEventListener("click", (ev) => {
        if (ev.target.closest(".idx-ov-retry-btn")) {
          syncActiveCharts({ forceRefresh: true });
        }
      });
    }
  }

  function renderPopoverState() {
    if (!popoverEl) return;

    const meta = getIndexMeta(state.indexCode);
    const primary = resolvePrimaryChart();
    const activeCode = primary && (primary.code || primary.symbol) ? String(primary.code || primary.symbol).toUpperCase() : "";
    const tf = resolveCurrentTf(primary);
    const tfLabel = TF_LABELS[tf] || tf;

    popoverEl.style.setProperty("--idx-ov-accent", state.color);
    popoverEl.classList.toggle("is-enabled", Boolean(state.enabled));

    // Master switch & state pill
    const masterToggle = popoverEl.querySelector("#idx-ov-master-toggle");
    if (masterToggle) masterToggle.checked = Boolean(state.enabled);

    const switchLbl = popoverEl.querySelector("#idx-ov-switch-lbl");
    if (switchLbl) switchLbl.textContent = state.enabled ? "开启" : "关闭";

    const statePill = popoverEl.querySelector("#idx-ov-state-pill");
    if (statePill) {
      statePill.textContent = state.enabled ? `已叠加 · ${meta.short}` : "未开启";
      statePill.classList.toggle("active", Boolean(state.enabled));
    }

    // Mini diagram index line color & width
    const diagLine = popoverEl.querySelector("#idx-diag-index-line");
    if (diagLine) {
      diagLine.style.stroke = state.color;
      diagLine.style.strokeWidth = `${Math.max(1.4, Math.min(3.0, state.lineWidth))}px`;
    }

    // Timeframe badge
    const tfBadge = popoverEl.querySelector("#idx-ov-tf-badge");
    if (tfBadge) {
      tfBadge.textContent = `同轴周期: ${tfLabel}`;
    }

    // Same-symbol hint banner
    const sameHint = popoverEl.querySelector("#idx-ov-same-hint");
    const sameText = popoverEl.querySelector("#idx-ov-same-text");
    const sameAltBtn = popoverEl.querySelector("#idx-ov-same-alt-btn");
    const isSameAsMain = Boolean(activeCode && activeCode === state.indexCode);
    if (sameHint && sameText && sameAltBtn) {
      if (isSameAsMain) {
        const alt = state.indexCode === "000001.SH" ? getIndexMeta("000300.SH") : getIndexMeta("000001.SH");
        sameText.textContent = `当前主图已是「${meta.name} (${meta.code})」，叠加同标的两线会重合。`;
        sameAltBtn.textContent = `改叠 ${alt.name}`;
        sameAltBtn.dataset.altCode = alt.code;
        sameHint.classList.remove("hidden");
      } else {
        sameHint.classList.add("hidden");
      }
    }

    // 5 Index pills
    popoverEl.querySelectorAll(".idx-ov-pill[data-index-code]").forEach((pill) => {
      const code = pill.dataset.indexCode;
      const isSelected = code === state.indexCode;
      const isMainSym = Boolean(activeCode && activeCode === code);
      pill.classList.toggle("selected", isSelected);
      pill.classList.toggle("active", Boolean(state.enabled && isSelected));
      pill.classList.toggle("is-main-symbol", isMainSym);
      pill.setAttribute("aria-checked", String(Boolean(isSelected)));
      const sameBadge = pill.querySelector(".idx-ov-same-badge");
      if (sameBadge) sameBadge.classList.toggle("hidden", !isMainSym);
    });

    // Line style controls
    const colorInput = popoverEl.querySelector("#idx-ov-color");
    if (colorInput && colorInput.value.toLowerCase() !== state.color.toLowerCase()) {
      colorInput.value = state.color;
    }
    const colorDot = popoverEl.querySelector("#idx-ov-color-dot");
    if (colorDot) colorDot.style.background = state.color;

    const colorHex = popoverEl.querySelector("#idx-ov-color-hex");
    if (colorHex) colorHex.textContent = state.color.toUpperCase();

    const colorReset = popoverEl.querySelector("#idx-ov-color-reset");
    if (colorReset) {
      colorReset.classList.toggle("hidden", !isCustomColor);
    }

    const widthInput = popoverEl.querySelector("#idx-ov-width");
    if (widthInput && Number(widthInput.value) !== state.lineWidth) {
      widthInput.value = String(state.lineWidth);
    }
    const widthVal = popoverEl.querySelector("#idx-ov-width-val");
    if (widthVal) widthVal.textContent = `${state.lineWidth.toFixed(1)}px`;

    const previewBar = popoverEl.querySelector("#idx-ov-preview-bar");
    if (previewBar) {
      previewBar.style.setProperty("--preview-color", state.color);
      previewBar.style.setProperty("--preview-width", `${state.lineWidth}px`);
    }

    // Status / error line
    const statusEl = popoverEl.querySelector("#idx-ov-status");
    if (statusEl) {
      if (isLoading && state.enabled) {
        statusEl.className = "idx-ov-status loading";
        statusEl.innerHTML = `<span class="idx-ov-spinner" aria-hidden="true"></span><span>正在加载 ${escHtml(meta.name)} (${escHtml(tfLabel)}) 指数行情...</span>`;
      } else if (lastError && state.enabled) {
        statusEl.className = "idx-ov-status error";
        statusEl.innerHTML = `
          <span class="idx-ov-err-msg">加载失败：${escHtml(lastError)}</span>
          <button type="button" class="idx-ov-retry-btn">重试</button>
        `;
      } else if (state.enabled && lastSyncInfo && lastSyncInfo.code === state.indexCode) {
        const syncTfLbl = TF_LABELS[lastSyncInfo.tf] || lastSyncInfo.tf;
        statusEl.className = "idx-ov-status synced";
        statusEl.innerHTML = `
          <span class="idx-ov-sync-dot" aria-hidden="true"></span>
          <span>已叠加 ${escHtml(meta.name)} · ${escHtml(lastSyncInfo.count)} 根K线 (${escHtml(syncTfLbl)})</span>
        `;
      } else {
        statusEl.className = "idx-ov-status hidden";
        statusEl.innerHTML = "";
      }
    }

    // Quick disable footer
    const footerEl = popoverEl.querySelector("#idx-ov-footer");
    if (footerEl) {
      footerEl.classList.toggle("hidden", !state.enabled);
    }

    if (isOpen) {
      positionPopover();
    }
  }

  function positionPopover() {
    if (!popoverEl || !isOpen || popoverEl.classList.contains("hidden")) return;
    const btn = hooks.buttonEl || document.getElementById("btn-index-overlay");
    if (!btn) return;

    const btnRect = btn.getBoundingClientRect();
    const rail = document.getElementById("sc-draw-rail");
    const railRect = rail ? rail.getBoundingClientRect() : btnRect;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 10;
    const topMin = vh > 480 ? 44 : pad;

    const popW = popoverEl.offsetWidth || 316;
    const popH = popoverEl.offsetHeight || 420;

    let left = Math.round(Math.max(btnRect.right, railRect.right) + 8);
    let clampedHoriz = false;
    if (left + popW > vw - pad) {
      left = Math.max(pad, Math.round(vw - popW - pad));
      clampedHoriz = true;
    }

    let top = Math.round(btnRect.top - 12);
    if (top + popH > vh - pad) {
      top = Math.round(vh - popH - pad);
    }
    if (top < topMin) {
      top = topMin;
    }

    popoverEl.style.left = `${left}px`;
    popoverEl.style.top = `${top}px`;

    const caret = popoverEl.querySelector(".idx-ov-caret");
    if (caret) {
      if (clampedHoriz) {
        caret.classList.add("hidden");
      } else {
        caret.classList.remove("hidden");
        const rawArrowY = btnRect.top + btnRect.height / 2 - top;
        const clampedArrowY = Math.max(16, Math.min(popH - 16, Math.round(rawArrowY)));
        popoverEl.style.setProperty("--arrow-top", `${clampedArrowY}px`);
      }
    }
  }

  function openPopover() {
    ensurePopoverEl();
    isOpen = true;
    renderPopoverState();
    popoverEl.classList.remove("hidden");
    popoverEl.setAttribute("aria-hidden", "false");
    positionPopover();
    syncButtonUI();
  }

  function closePopover(restoreFocus = false) {
    if (!isOpen) return;
    isOpen = false;
    if (popoverEl) {
      popoverEl.classList.add("hidden");
      popoverEl.setAttribute("aria-hidden", "true");
    }
    syncButtonUI();
    if (restoreFocus && hooks.buttonEl && typeof hooks.buttonEl.focus === "function") {
      hooks.buttonEl.focus();
    }
  }

  function setEnabled(nextEnabled) {
    const flag = Boolean(nextEnabled);
    state.enabled = flag;
    if (!flag) {
      isLoading = false;
      lastError = "";
    }
    saveState();
    syncButtonUI();
    if (isOpen) {
      renderPopoverState();
      positionPopover();
    }
    notifyStateChange();
    return syncActiveCharts();
  }

  function selectIndex(indexCode) {
    const nextMeta = getIndexMeta(indexCode);
    const prevMeta = getIndexMeta(state.indexCode);
    const wasUsingDefaultColor =
      !isCustomColor || state.color.toLowerCase() === prevMeta.color.toLowerCase();

    state.enabled = true;
    state.indexCode = nextMeta.code;
    if (wasUsingDefaultColor) {
      state.color = nextMeta.color;
      isCustomColor = false;
    }
    lastError = "";
    saveState();
    syncButtonUI();
    if (isOpen) {
      renderPopoverState();
      positionPopover();
    }
    notifyStateChange();
    return syncActiveCharts();
  }

  function toggle(forceState) {
    const next = typeof forceState === "boolean" ? forceState : !state.enabled;
    return setEnabled(next);
  }

  function isEnabled() {
    return Boolean(state.enabled);
  }

  function handleButtonClick(ev) {
    ev.preventDefault();
    if (isOpen) {
      closePopover();
    } else {
      openPopover();
    }
  }

  function bindGlobalListenersOnce() {
    if (globalListenersBound) return;
    globalListenersBound = true;

    document.addEventListener("pointerdown", (ev) => {
      if (!isOpen) return;
      const target = ev.target;
      const btn = hooks.buttonEl || document.getElementById("btn-index-overlay");
      if (popoverEl && popoverEl.contains(target)) return;
      if (btn && btn.contains(target)) return;
      closePopover();
    });

    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && isOpen) {
        const insidePop = popoverEl && popoverEl.contains(document.activeElement);
        closePopover(Boolean(insidePop));
      }
    });

    window.addEventListener("resize", () => {
      if (isOpen) positionPopover();
    });
  }

  function init(options) {
    const opts = options && typeof options === "object" ? options : {};
    const resolvedBtn =
      typeof opts.buttonEl === "string"
        ? document.querySelector(opts.buttonEl)
        : opts.buttonEl || document.getElementById("btn-index-overlay");

    hooks = {
      buttonEl: resolvedBtn || null,
      getActiveCharts: typeof opts.getActiveCharts === "function" ? opts.getActiveCharts : null,
      getPrimaryChart: typeof opts.getPrimaryChart === "function" ? opts.getPrimaryChart : null,
      getCurrentTf: typeof opts.getCurrentTf === "function" ? opts.getCurrentTf : null,
      onStateChange: typeof opts.onStateChange === "function" ? opts.onStateChange : null,
    };

    if (boundButtonEl && boundButtonEl !== hooks.buttonEl) {
      boundButtonEl.removeEventListener("click", handleButtonClick);
      boundButtonEl = null;
    }

    if (hooks.buttonEl && boundButtonEl !== hooks.buttonEl) {
      hooks.buttonEl.addEventListener("click", handleButtonClick);
      boundButtonEl = hooks.buttonEl;
    }

    ensurePopoverEl();
    bindGlobalListenersOnce();
    syncButtonUI();
    renderPopoverState();

    // If overlay was already persisted as enabled, sync any mounted charts immediately
    if (state.enabled) {
      syncActiveCharts();
    }

    return window.QTIndexOverlay;
  }

  window.QTIndexOverlay = {
    INDICES,
    init,
    syncForChart,
    isEnabled,
    toggle,
    setIndex: selectIndex,
    getState: getStateSnapshot,
    openPopover,
    closePopover,
    clearCache() {
      candleCache.clear();
    },
  };
})();
