/* ==========================================================================
   iFinD Supercharts · Master Application Controller (app.js)
   - Browser-Style Multi-Tab Chrome (像是浏览器一样的标签页)
   - Persistent Right Watchlist + Collapsible Multi-Pane Inspector (watchlist自选表一直常驻)
   - 6 Built-in Professional Layouts (单图 / 2x2多周期 / 3x3全球雷达 / 主图+上下文 / 板块轮动 / 量化实验室)
   - K-Line Skins & Chart Types (k线换皮肤), Alerts & Bar/Tick Replay (警报与回放)
   - Selected K-Line Segment Ask AI (重要功能：选中k线段落问ai)
   - Live SSE Stream + Sound Packs + Global Keyboard Shortcuts
   ========================================================================== */
(function () {
  "use strict";

  const LAYOUT_META = {
    single: { id: "single", name: "单图标准", badge: "1×1", desc: "全屏高清K线 · AI段落框选 · 多副图" },
    mtf: { id: "mtf", name: "01. 多周期分析", badge: "2×2", desc: "周线 / 日线 / 1小时 / 15分 四周期联动" },
    radar: { id: "radar", name: "02. 全球市场雷达", badge: "3×3", desc: "标普 · 纳指 · 沪深300 · 恒科 · 美债 · 汇率" },
    focus_context: { id: "focus_context", name: "03. 主视图与上下文", badge: "1+3", desc: "左侧个股主图 + 右侧宽基指数与同业龙头" },
    sector_rotation: { id: "sector_rotation", name: "04. 板块轮动全景", badge: "轮动", desc: "全市场热力图 + 8大板块K线 + 相对强弱曲线" },
    quant_lab: { id: "quant_lab", name: "05. 量化实验室", badge: "回测", desc: "Pine策略脚本 · 买卖点标记 · 资金回撤与绩效" },
  };

  const TAB_TITLES = {
    newtab: "新标签页",
    financials: "财务指标",
    seasonality: "季节性",
    technicals: "技术指标",
    options: "期权",
    bonds: "债券",
    screener: "股票筛选器",
    heatmap_stock: "热图 · 股票",
    heatmap_etf: "热图 · ETF",
    calendar: "日历",
    news: "新闻流",
    portfolio: "投资组合",
    yield_curve: "收益率曲线",
    market: "市场总览",
  };

  const SOUND_PACKS = [
    { id: "glass", name: "晶莹玻璃 Glass", notify: "/static/sounds/glass_notify.mp3", warn: "/static/sounds/glass_warn.mp3" },
    { id: "studio", name: "录音室监听 Studio", notify: "/static/sounds/studio_notify.mp3", warn: "/static/sounds/studio_warn.mp3" },
    { id: "minimal", name: "极简脉冲 Minimal", notify: "/static/sounds/minimal_notify.mp3", warn: "/static/sounds/glass_warn.mp3" },
    { id: "zen", name: "禅意空灵 Zen", notify: "/static/sounds/zen_notify.mp3", warn: "/static/sounds/studio_warn.mp3" },
    { id: "organic", name: "自然木音 Organic", notify: "/static/sounds/organic_notify.mp3", warn: "/static/sounds/glass_warn.mp3" },
  ];

  // Persistent preferences
  const savedPrefs = (() => {
    try {
      return JSON.parse(localStorage.getItem("qt_supercharts_prefs") || "{}");
    } catch (_) {
      return {};
    }
  })();

  function savePrefs(patch) {
    Object.assign(savedPrefs, patch);
    try {
      localStorage.setItem("qt_supercharts_prefs", JSON.stringify(savedPrefs));
    } catch (_) {}
  }

  const state = {
    selectedCode: savedPrefs.selectedCode || "300033.SZ",
    selectedName: "同花顺",
    polarity: savedPrefs.polarity || "cn", // cn (红涨绿跌) | intl (绿涨红跌)
    skinId: savedPrefs.skinId || "tv_obsidian",
    chartType: savedPrefs.chartType || "candles",
    indicators: Object.assign(
      { ma5: true, ma10: true, ma20: true, ma60: false, boll: true, vol: true, macd: false, rsi: false },
      savedPrefs.indicators || {}
    ),
    compareActive: false,
    compareCache: null,
    scaleMode: "normal", // normal | pct | log

    // Browser Tabs
    tabs: [
      { id: "tab_1", type: "superchart", code: savedPrefs.selectedCode || "300033.SZ", name: "同花顺", tf: "D", layout: "single" },
      { id: "tab_2", type: "newtab", title: "新标签页" },
    ],
    activeTabId: "tab_1",
    tabSeq: 3,

    // Right Sidebar & Inspector
    collapsedGroups: new Set(),
    watchlistGroups: [],
    quoteMap: new Map(),
    overviewCache: new Map(),
    activePane: "details", // details | ai | alerts | orderbook | memo
    alertSubTab: "log", // log | rules
    sidebarCollapsed: false,

    // Active SuperChart instances in current layout
    primaryChart: null,
    subCharts: [],
    layoutCleanups: [],

    // Replay & Alerts
    serverSnapshot: null,
    barCutMode: false,
    barCutTimer: null,
    seenAlertIds: new Set(),
    sound: Object.assign({ enabled: true, pack: "glass", volume: 0.65 }, savedPrefs.sound || {}),

    // Search Modal Mode: "select" | "open_chart" | "add_watchlist"
    searchMode: "select",
    searchCat: "ALL",
  };

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function avatarColor(code) {
    const palette = ["#2962ff", "#089981", "#8b5cf6", "#e11d48", "#d97706", "#0284c7", "#4f46e5"];
    let h = 0;
    const s = String(code || "");
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return palette[h % palette.length];
  }

  function avatarChar(name, code) {
    const clean = String(name || code || "?").replace(/^\*?ST/, "");
    return clean.charAt(0) || "股";
  }

  async function apiGet(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }

  async function apiPost(url, body) {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    return r.json();
  }

  function activeTab() {
    return state.tabs.find((t) => t.id === state.activeTabId) || state.tabs[0];
  }

  /* ========================================================================
     1. SOUND ENGINE & URGENT TOASTS
     ======================================================================== */
  function playAlertSound(isUrgent = false) {
    if (!state.sound.enabled) return;
    const pack = SOUND_PACKS.find((p) => p.id === state.sound.pack) || SOUND_PACKS[0];
    try {
      const audio = new Audio(isUrgent ? pack.warn : pack.notify);
      audio.volume = Math.max(0.05, Math.min(1, Number(state.sound.volume || 0.65)));
      audio.play().catch(() => {});
    } catch (_) {}
  }

  function pushToast(title, body, code = "", level = "INFO") {
    const stack = $("#urgent-toast-stack");
    if (!stack) return;
    const el = document.createElement("div");
    el.className = "urgent-toast";
    if (level === "WARN" || level === "CRITICAL") {
      el.style.borderLeftColor = "#f59e0b";
    }
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
        <b style="font-size:12.5px;color:#fff;">${esc(title)}</b>
        <button class="icon-close" style="font-size:15px;">×</button>
      </div>
      <div style="font-size:12px;color:#cbd5e1;line-height:1.45;">${esc(body)}</div>
    `;
    el.querySelector(".icon-close").onclick = (e) => {
      e.stopPropagation();
      el.remove();
    };
    if (code) {
      el.style.cursor = "pointer";
      el.onclick = () => {
        openOrFocusSuperchart(code);
        el.remove();
      };
    }
    stack.prepend(el);
    while (stack.children.length > 4) stack.lastElementChild.remove();
    setTimeout(() => el.remove(), 6500);
  }

  /* ========================================================================
     2. BROWSER-STYLE MULTI-TAB TOP BAR (像是浏览器一样的标签页)
     ======================================================================== */
  function formatTabInner(tab) {
    if (tab.type === "superchart") {
      const q = state.quoteMap.get(tab.code);
      const shortCode = (tab.code || "").split(".")[0];
      const layLbl = LAYOUT_META[tab.layout]?.badge || "1×1";
      if (q && q.latest) {
        const pct = Number(q.change_pct || 0);
        const cls = pct > 0 ? "up" : pct < 0 ? "dn" : "muted";
        const arrow = pct > 0 ? "▲" : pct < 0 ? "▼" : "•";
        return `
          <span class="b-tab-dot" style="background:${pct >= 0 ? "var(--up)" : "var(--dn)"};"></span>
          <span class="b-tab-title">
            <b class="num" style="color:#fff;">${esc(shortCode)}</b>
            <span class="num ${cls}">${arrow} ${Number(q.latest).toFixed(2)} ${pct > 0 ? "+" : ""}${pct.toFixed(2)}%</span>
            <span class="muted" style="font-size:10.5px;">/ ${esc(layLbl)}</span>
          </span>
        `;
      }
      return `
        <span class="b-tab-dot"></span>
        <span class="b-tab-title"><b>${esc(tab.name || shortCode)}</b> <span class="muted">/ ${esc(layLbl)}</span></span>
      `;
    }

    const baseTitle = TAB_TITLES[tab.type] || tab.title || "标签页";
    const symTypes = new Set(["financials", "seasonality", "technicals", "options", "bonds"]);
    if (symTypes.has(tab.type) && tab.code) {
      const nm = state.quoteMap.get(tab.code)?.name || tab.name || tab.code.split(".")[0];
      return `
        <span class="b-tab-dot" style="background:#8b5cf6;"></span>
        <span class="b-tab-title"><span>${esc(baseTitle)} · ${esc(nm)}</span></span>
      `;
    }
    return `
      <span class="b-tab-dot" style="background:#64748b;"></span>
      <span class="b-tab-title"><span>${esc(baseTitle)}</span></span>
    `;
  }

  function renderBrowserTabs() {
    const host = $("#browser-tabs");
    if (!host) return;
    host.innerHTML = state.tabs
      .map(
        (t) => `
      <div class="b-tab ${t.id === state.activeTabId ? "active" : ""}" data-tid="${t.id}" role="tab">
        ${formatTabInner(t)}
        <button class="b-tab-close" data-close="${t.id}" title="关闭标签页">×</button>
      </div>`
      )
      .join("");

    host.querySelectorAll(".b-tab").forEach((el) => {
      el.onclick = (e) => {
        if (e.target.closest(".b-tab-close")) return;
        activateTab(el.dataset.tid);
      };
      el.onauxclick = (e) => {
        if (e.button === 1) closeTab(el.dataset.tid);
      };
    });
    host.querySelectorAll(".b-tab-close").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        closeTab(btn.dataset.close);
      };
    });
  }

  function createTab(tabSpec) {
    const id = `tab_${state.tabSeq++}`;
    const newTab = { id, ...tabSpec };
    state.tabs.push(newTab);
    activateTab(id);
    return newTab;
  }

  function closeTab(tid) {
    if (state.tabs.length <= 1) {
      state.tabs[0] = { id: state.tabs[0].id, type: "newtab", title: "新标签页" };
      state.activeTabId = state.tabs[0].id;
      activateTab(state.activeTabId);
      return;
    }
    const idx = state.tabs.findIndex((t) => t.id === tid);
    if (idx < 0) return;
    const wasActive = state.activeTabId === tid;
    state.tabs.splice(idx, 1);
    if (wasActive) {
      const next = state.tabs[Math.max(0, idx - 1)];
      state.activeTabId = next.id;
      activateTab(next.id);
    } else {
      renderBrowserTabs();
    }
  }

  async function activateTab(tid) {
    const tab = state.tabs.find((t) => t.id === tid);
    if (!tab) return;
    state.activeTabId = tid;
    renderBrowserTabs();

    const scView = $("#view-superchart");
    const hubView = $("#view-hub-host");

    if (tab.type === "superchart") {
      hubView.classList.remove("active");
      scView.classList.remove("active");
      void scView.offsetWidth;
      scView.classList.add("active");
      if (tab.code && tab.code !== state.selectedCode) {
        await selectSymbol(tab.code, { skipStageReload: true });
      }
      syncSuperchartToolbar(tab);
      await mountSuperchartLayout(tab);
    } else {
      destroyActiveCharts();
      scView.classList.remove("active");
      hubView.classList.remove("active");
      void hubView.offsetWidth;
      hubView.classList.add("active");
      await renderHubStage(tab);
    }
  }

  function openOrFocusSuperchart(code, layoutOverride = null) {
    const c = (code || state.selectedCode).toUpperCase();
    const cur = activeTab();
    if (cur && cur.type === "newtab") {
      cur.type = "superchart";
      cur.code = c;
      cur.name = state.quoteMap.get(c)?.name || c;
      cur.tf = "D";
      cur.layout = layoutOverride || "single";
      selectSymbol(c, { skipStageReload: true }).then(() => activateTab(cur.id));
      return;
    }
    if (cur && cur.type === "superchart" && !layoutOverride) {
      cur.code = c;
      cur.name = state.quoteMap.get(c)?.name || c;
      selectSymbol(c);
      return;
    }
    const existing = state.tabs.find((t) => t.type === "superchart" && t.code === c && (!layoutOverride || t.layout === layoutOverride));
    if (existing) {
      activateTab(existing.id);
      return;
    }
    createTab({
      type: "superchart",
      code: c,
      name: state.quoteMap.get(c)?.name || c,
      tf: "D",
      layout: layoutOverride || "single",
    });
  }

  function openSubPageTab(pageType, code = null, subTab = null) {
    const symCode = (code || state.selectedCode).toUpperCase();
    const cur = activeTab();
    if (cur && cur.type === "newtab") {
      cur.type = pageType;
      cur.code = symCode;
      cur.subTab = subTab;
      activateTab(cur.id);
      return;
    }
    const existing = state.tabs.find((t) => t.type === pageType && (!code || t.code === symCode));
    if (existing) {
      if (subTab) existing.subTab = subTab;
      existing.code = symCode;
      activateTab(existing.id);
      return;
    }
    createTab({
      type: pageType,
      code: symCode,
      name: state.quoteMap.get(symCode)?.name || symCode,
      subTab,
    });
  }

  async function renderHubStage(tab) {
    const host = $("#view-hub-host");
    const cbs = {
      openSearch: (mode) => openSearchModal(mode),
      openSuperchart: (code) => openOrFocusSuperchart(code),
      openLayout: (layoutId) => openOrFocusSuperchart(state.selectedCode, layoutId),
      openSubPage: (tp, c, sub) => openSubPageTab(tp, c || tab.code || state.selectedCode, sub),
      selectSymbol: (c) => selectSymbol(c),
      addToWatchlist: (c) => addSymbolToWatchlist(c),
      onSubTabChange: (sub) => {
        tab.subTab = sub;
      },
    };

    const code = tab.code || state.selectedCode;
    switch (tab.type) {
      case "newtab":
        window.QTViews.renderNewTabHub(host, cbs);
        break;
      case "financials":
        await window.QTViews.renderFinancialsPage(host, code, tab.subTab || "overview", cbs);
        break;
      case "seasonality":
        await window.QTViews.renderSeasonalityPage(host, code, cbs);
        break;
      case "technicals":
        await window.QTViews.renderTechnicalsPage(host, code, tab.tf || "1D", cbs);
        break;
      case "options":
        await window.QTViews.renderOptionsPage(host, code, cbs);
        break;
      case "bonds":
        await window.QTViews.renderBondsPage(host, code, cbs);
        break;
      case "screener":
        await window.QTViews.renderScreenerPage(host, cbs);
        break;
      case "heatmap_stock":
        await window.QTViews.renderHeatmapPage(host, "stock", cbs);
        break;
      case "heatmap_etf":
        await window.QTViews.renderHeatmapPage(host, "etf", cbs);
        break;
      case "calendar":
        await window.QTViews.renderCalendarPage(host, cbs);
        break;
      case "news":
        await window.QTViews.renderNewsPage(host, tab.code || "", cbs);
        break;
      case "portfolio":
        await window.QTViews.renderPortfolioPage(host, cbs);
        break;
      case "yield_curve":
        await window.QTViews.renderYieldCurvePage(host);
        break;
      case "market":
        await window.QTViews.renderMarketOverviewPage(host, cbs);
        break;
      default:
        window.QTViews.renderNewTabHub(host, cbs);
    }
  }

  /* ========================================================================
     3. SUPERCHARTS MULTI-LAYOUT ENGINE (6 Built-in Layouts + Quant Lab)
     ======================================================================== */
  function destroyActiveCharts() {
    if (state.barCutTimer) {
      clearInterval(state.barCutTimer);
      state.barCutTimer = null;
    }
    state.barCutMode = false;
    if (state.primaryChart) {
      state.primaryChart.destroy();
      state.primaryChart = null;
    }
    state.subCharts.forEach((c) => c.destroy());
    state.subCharts = [];
    state.layoutCleanups.forEach((fn) => {
      try {
        fn();
      } catch (_) {}
    });
    state.layoutCleanups = [];
  }

  function syncSuperchartToolbar(tab) {
    const code = tab.code || state.selectedCode;
    const nm = state.quoteMap.get(code)?.name || tab.name || code;
    $("#sc-sym-badge").textContent = avatarChar(nm, code);
    $("#sc-sym-badge").style.background = avatarColor(code);
    $("#sc-sym-code").textContent = code;
    $("#sc-sym-name").textContent = nm;

    $$("#sc-tf-group .sc-tf-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tf === (tab.tf || "D"));
    });

    const layInfo = LAYOUT_META[tab.layout] || LAYOUT_META.single;
    $("#sc-layout-lbl").textContent = layInfo.name;
    $$("#layout-preset-list .layout-item").forEach((el) => {
      el.classList.toggle("active", el.dataset.lid === tab.layout);
    });
  }

  function makeChartOptions(extra = {}) {
    return Object.assign(
      {
        skinId: state.skinId,
        chartType: state.chartType,
        indicators: state.indicators,
        onAskSegmentAI: handleSegmentAskAI,
        onBarReplayCut: (idx) => {
          state.barCutMode = true;
          updateReplayStripUI();
          pushToast("K 线剪断回放已就绪", `已回退至第 ${idx + 1} 根 K 线，可点击下方「步进」或「播放」逐根复盘`, "");
        },
        onToolDone: () => {
          $$("#sc-draw-rail .draw-btn[data-tool]").forEach((b) => {
            b.classList.toggle("active", b.dataset.tool === "crosshair");
          });
        },
      },
      extra
    );
  }

  function extractAlertLinesForCode(code) {
    const lines = [];
    const rules = state.serverSnapshot?.custom_alerts || [];
    rules.forEach((r) => {
      if (r.code === code && r.enabled && r.left?.src === "price" && r.right?.src === "value") {
        lines.push({
          price: Number(r.right.value),
          label: r.note || `警报 ${r.right.value}`,
          color: "#f59e0b",
        });
      }
    });
    const note = state.overviewCache.get(code)?.note;
    if (note) {
      if (Number(note.target_price_high) > 0) {
        lines.push({ price: Number(note.target_price_high), label: `目标止盈 ${note.target_price_high}`, color: "#ef4444" });
      }
      if (Number(note.target_price_low) > 0) {
        lines.push({ price: Number(note.target_price_low), label: `防守下限 ${note.target_price_low}`, color: "#10b981" });
      }
    }
    return lines;
  }

  async function applyCompareIfActive(chart) {
    if (!chart) return;
    if (!state.compareActive) {
      chart.setCompare("", null);
      return;
    }
    const benchCode = chart.code === "000300.SH" ? "399006.SZ" : "000300.SH";
    const d = await apiGet(`/api/chart?code=${encodeURIComponent(benchCode)}&tf=${encodeURIComponent(chart.timeframe || "D")}&limit=360`);
    chart.setCompare(d.name || "沪深300", d.candles || []);
  }

  async function mountSuperchartLayout(tab) {
    destroyActiveCharts();
    const host = $("#sc-layout-host");
    if (!host) return;
    const layout = tab.layout || "single";
    const code = tab.code || state.selectedCode;
    const tf = tab.tf || "D";

    if (layout === "single") {
      host.innerHTML = `<div id="sc-single-pane" style="width:100%;height:100%;"></div>`;
      const chart = new window.SuperChart(host.querySelector("#sc-single-pane"), makeChartOptions({ timeframe: tf }));
      state.primaryChart = chart;
      const payload = await apiGet(`/api/chart?code=${encodeURIComponent(code)}&tf=${encodeURIComponent(tf)}&limit=420`);
      chart.setData(payload);
      chart.setAlertLines(extractAlertLinesForCode(code));
      chart.setScaleMode(state.scaleMode);
      await applyCompareIfActive(chart);
      return;
    }

    if (layout === "mtf") {
      host.innerHTML = `
        <div class="layout-mtf-grid">
          <div id="mtf-0" style="min-height:0;min-width:0;"></div>
          <div id="mtf-1" style="min-height:0;min-width:0;"></div>
          <div id="mtf-2" style="min-height:0;min-width:0;"></div>
          <div id="mtf-3" style="min-height:0;min-width:0;"></div>
        </div>
      `;
      const tfs = ["W", "D", "60m", "15m"];
      const payloads = await Promise.all(
        tfs.map((t) => apiGet(`/api/chart?code=${encodeURIComponent(code)}&tf=${t}&limit=260`))
      );
      tfs.forEach((t, i) => {
        const c = new window.SuperChart(
          host.querySelector(`#mtf-${i}`),
          makeChartOptions({ timeframe: t, compact: i !== 1, indicators: { ...state.indicators, macd: false, rsi: false } })
        );
        c.setData(payloads[i]);
        if (i === 1) {
          state.primaryChart = c;
          c.setAlertLines(extractAlertLinesForCode(code));
        } else {
          state.subCharts.push(c);
        }
      });
      return;
    }

    if (layout === "radar") {
      host.innerHTML = `<div class="layout-radar-grid" id="radar-grid"></div>`;
      const grid = host.querySelector("#radar-grid");
      const radar = await apiGet("/api/global-radar");
      (radar.items || []).slice(0, 9).forEach((item, idx) => {
        const cell = document.createElement("div");
        cell.style.cssText = "min-width:0;min-height:0;position:relative;";
        grid.appendChild(cell);
        const c = new window.SuperChart(
          cell,
          makeChartOptions({
            compact: true,
            timeframe: "D",
            indicators: { ma5: true, ma10: false, ma20: true, ma60: false, boll: false, vol: false },
            onFocusPane: () => {
              selectSymbol(item.code, { skipStageReload: true });
            },
          })
        );
        c.setData({
          code: item.code,
          name: item.name,
          exchange: item.asset_type.toUpperCase(),
          timeframe: "D",
          candles: item.candles,
        });
        cell.ondblclick = () => openOrFocusSuperchart(item.code, "single");
        if (idx === 0) state.primaryChart = c;
        else state.subCharts.push(c);
      });
      return;
    }

    if (layout === "focus_context") {
      host.innerHTML = `
        <div class="layout-focus-ctx">
          <div id="fc-main" style="min-width:0;min-height:0;"></div>
          <div class="ctx-right-stack">
            <div id="fc-ctx-0" style="min-width:0;min-height:0;"></div>
            <div id="fc-ctx-1" style="min-width:0;min-height:0;"></div>
            <div id="fc-ctx-2" style="min-width:0;min-height:0;"></div>
          </div>
        </div>
      `;
      const ov = state.overviewCache.get(code) || (await apiGet(`/api/symbol/overview?code=${encodeURIComponent(code)}`));
      state.overviewCache.set(code, ov);
      const peerCode = ov.peers?.[0]?.code || (code === "300059.SZ" ? "600030.SH" : "300059.SZ");
      const ctxCodes = ["000300.SH", "399006.SZ", peerCode];

      const [mainData, ...ctxDatas] = await Promise.all([
        apiGet(`/api/chart?code=${encodeURIComponent(code)}&tf=${encodeURIComponent(tf)}&limit=360`),
        ...ctxCodes.map((cc) => apiGet(`/api/chart?code=${encodeURIComponent(cc)}&tf=D&limit=160`)),
      ]);

      const mainChart = new window.SuperChart(host.querySelector("#fc-main"), makeChartOptions({ timeframe: tf }));
      mainChart.setData(mainData);
      mainChart.setAlertLines(extractAlertLinesForCode(code));
      state.primaryChart = mainChart;

      ctxDatas.forEach((cd, i) => {
        const sub = new window.SuperChart(
          host.querySelector(`#fc-ctx-${i}`),
          makeChartOptions({ compact: true, timeframe: "D", indicators: { ma5: true, ma10: true, ma20: false, boll: false, vol: false } })
        );
        sub.setData(cd);
        state.subCharts.push(sub);
      });
      return;
    }

    if (layout === "sector_rotation") {
      host.innerHTML = `
        <div class="layout-sec-rot">
          <div id="sr-treemap" style="position:relative;overflow:hidden;background:#06070a;"></div>
          <div class="sec-rot-right">
            <div class="sec-rot-mini8" id="sr-mini8"></div>
            <div style="background:#0a0c12;padding:10px 14px;display:flex;flex-direction:column;overflow:hidden;">
              <div style="font-size:12px;font-weight:700;color:#fff;margin-bottom:4px;">领涨行业近 45 日相对收益轮动曲线 (%)</div>
              <div id="sr-flow-chart" style="flex:1;min-height:0;"></div>
            </div>
          </div>
        </div>
      `;
      const [hm, rot] = await Promise.all([apiGet("/api/heatmap?kind=stock"), apiGet("/api/sector-rotation")]);
      const tmBox = host.querySelector("#sr-treemap");
      const paintTm = () =>
        window.QTCharts.renderTreemap(tmBox, hm, {
          onTileClick: (it, isStocks) => {
            if (isStocks) openOrFocusSuperchart(it.code, "single");
            else openSubPageTab("heatmap_stock");
          },
        });
      paintTm();
      const ro = new ResizeObserver(() => paintTm());
      ro.observe(tmBox);
      state.layoutCleanups.push(() => ro.disconnect());

      const mini8 = host.querySelector("#sr-mini8");
      (rot.mini_charts || []).slice(0, 8).forEach((mc, idx) => {
        const cell = document.createElement("div");
        cell.style.cssText = "min-width:0;min-height:0;";
        mini8.appendChild(cell);
        const c = new window.SuperChart(
          cell,
          makeChartOptions({ compact: true, timeframe: "D", indicators: { ma5: true, ma10: true, ma20: false, boll: false, vol: false } })
        );
        c.setData({
          code: mc.proxy_code,
          name: `${mc.sector}·${mc.proxy_name}`,
          exchange: `${mc.avg_pct >= 0 ? "+" : ""}${mc.avg_pct}%`,
          timeframe: "D",
          candles: mc.candles,
        });
        cell.ondblclick = () => openOrFocusSuperchart(mc.proxy_code, "single");
        if (idx === 0) state.primaryChart = c;
        else state.subCharts.push(c);
      });

      const flowCols = ["#ef4444", "#3b82f6", "#10b981", "#f59e0b", "#a855f7", "#06b6d4"];
      const flows = (rot.relative_flows || []).slice(0, 6);
      if (flows.length) {
        const pts0 = flows[0].points || [];
        window.QTCharts.renderMultiLine(host.querySelector("#sr-flow-chart"), {
          height: Math.max(145, host.querySelector("#sr-flow-chart").clientHeight || 165),
          includeZero: true,
          suffix: "%",
          decimals: 1,
          endTags: true,
          xLabels: pts0.length ? [pts0[0].time.slice(5), pts0[Math.floor(pts0.length / 2)].time.slice(5), pts0[pts0.length - 1].time.slice(5)] : [],
          series: flows.map((f, i) => ({
            label: f.sector,
            color: flowCols[i % flowCols.length],
            points: (f.points || []).map((p) => ({ y: p.pct })),
          })),
        });
      }
      return;
    }

    if (layout === "quant_lab") {
      await mountQuantLabLayout(host, code, tf);
    }
  }

  /* 05. Quant Lab Runnable Pine-Style Backtester (052255.png) */
  async function mountQuantLabLayout(host, code, tf) {
    host.innerHTML = `
      <div class="layout-quant-lab">
        <div class="ql-top-row">
          <div class="ql-pane">
            <div class="ql-pane-hdr">
              <span>📈 K 线与策略买卖点信号 (${esc(code)} · ${esc(tf)})</span>
              <span id="ql-sig-badge" class="mini-tag">就绪</span>
            </div>
            <div id="ql-kline-box" style="flex:1;min-height:0;"></div>
          </div>
          <div class="ql-pane">
            <div class="ql-pane-hdr">
              <div style="display:flex;align-items:center;gap:8px;">
                <span>🧪 Pine 策略脚本编辑器</span>
                <select id="ql-preset-sel" class="sd-stmt-select" style="font-size:11.5px;padding:2px 6px;"></select>
              </div>
              <button id="ql-run-btn" class="tv-btn primary xs">▶ 运行回测</button>
            </div>
            <textarea id="ql-script-editor" class="ql-editor" spellcheck="false"></textarea>
          </div>
        </div>

        <div class="ql-mid-row">
          <div class="ql-pane">
            <div class="ql-pane-hdr"><span>📊 策略净值收益率 vs 基准买入持有 & 回撤曲线</span></div>
            <div id="ql-equity-box" style="flex:1;min-height:0;padding:6px 10px;"></div>
          </div>
          <div class="ql-pane">
            <div class="ql-pane-hdr"><span>🏆 核心绩效指标 (初始资金 1,000,000)</span></div>
            <div id="ql-metrics-box" class="ql-metrics-grid"></div>
          </div>
        </div>

        <div class="ql-pane">
          <div class="ql-pane-hdr">
            <span>📜 历史逐笔成交明细表 (Trade List)</span>
            <span id="ql-trade-cnt" class="muted num" style="font-size:11px;"></span>
          </div>
          <div id="ql-trades-box" style="flex:1;overflow-y:auto;"></div>
        </div>
      </div>
    `;

    const kChart = new window.SuperChart(
      host.querySelector("#ql-kline-box"),
      makeChartOptions({ timeframe: tf, indicators: { ma5: false, ma10: false, ma20: false, boll: false, vol: true } })
    );
    state.primaryChart = kChart;

    let currentSid = "supertrend";
    let presetsLoaded = false;

    async function executeBacktest(useEditorText = false) {
      const editor = host.querySelector("#ql-script-editor");
      const btn = host.querySelector("#ql-run-btn");
      btn.textContent = "⏳ 计算中...";
      const chartData = await apiGet(`/api/chart?code=${encodeURIComponent(code)}&tf=${encodeURIComponent(tf)}&limit=400`);
      const resp = await apiPost("/api/backtest", {
        code,
        tf,
        strategy_id: currentSid,
        script: useEditorText ? editor.value : "",
      });
      btn.textContent = "▶ 运行回测";
      const res = resp.result || {};

      if (!presetsLoaded && (res.presets || []).length) {
        presetsLoaded = true;
        const sel = host.querySelector("#ql-preset-sel");
        sel.innerHTML = res.presets.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
        editor.value = res.script || "";
        sel.onchange = () => {
          currentSid = sel.value;
          const found = res.presets.find((p) => p.id === currentSid);
          if (found) editor.value = found.code;
          executeBacktest(false);
        };
      } else if (!useEditorText && res.script) {
        editor.value = res.script;
      }

      kChart.setData(chartData);
      kChart.setStrategyResult(res.signals || [], res.overlays || []);
      host.querySelector("#ql-sig-badge").textContent = `${res.strategy_name || currentSid} · 信号 ${(res.signals || []).length} 次`;

      const eq = res.equity_curve || [];
      const eqBox = host.querySelector("#ql-equity-box");
      if (eq.length) {
        window.QTCharts.renderMultiLine(eqBox, {
          height: Math.max(135, (eqBox.clientHeight || 160) - 16),
          includeZero: true,
          suffix: "%",
          decimals: 1,
          endTags: true,
          xLabels: [eq[0].time.slice(0, 10), eq[Math.floor(eq.length / 2)].time.slice(0, 10), eq[eq.length - 1].time.slice(0, 10)],
          series: [
            { label: "策略累计收益%", color: "#10b981", width: 2.3, area: true, areaColor: "rgba(16,185,129,0.14)", points: eq.map((p) => ({ y: p.pct })) },
            { label: "标的基准收益%", color: "#3b82f6", width: 1.6, points: eq.map((p) => ({ y: p.benchmark_pct })) },
            { label: "动态回撤%", color: "#ef4444", width: 1.3, dashed: true, points: eq.map((p) => ({ y: p.drawdown_pct })) },
          ],
        });
      }

      const m = res.metrics || {};
      const mCls = (v) => (Number(v || 0) >= 0 ? "up" : "dn");
      host.querySelector("#ql-metrics-box").innerHTML = `
        <div class="ql-metric-card"><div class="ql-m-lbl">净利润率 Net Profit</div><div class="ql-m-val num ${mCls(m.net_profit_pct)}">${m.net_profit_pct >= 0 ? "+" : ""}${m.net_profit_pct}%</div></div>
        <div class="ql-metric-card"><div class="ql-m-lbl">夏普比率 Sharpe</div><div class="ql-m-val num">${m.sharpe_ratio}</div></div>
        <div class="ql-metric-card"><div class="ql-m-lbl">胜率 Win Rate</div><div class="ql-m-val num">${m.win_rate}% (${m.total_trades}笔)</div></div>
        <div class="ql-metric-card"><div class="ql-m-lbl">盈亏比 Profit Factor</div><div class="ql-m-val num">${m.profit_factor}</div></div>
        <div class="ql-metric-card"><div class="ql-m-lbl">最大回撤 Max DD</div><div class="ql-m-val num dn">-${m.max_drawdown_pct}%</div></div>
        <div class="ql-metric-card"><div class="ql-m-lbl">单笔平均收益 / 持仓</div><div class="ql-m-val num">${m.avg_trade_pct}% · ${m.avg_bars}根</div></div>
      `;

      const trades = res.trades || [];
      host.querySelector("#ql-trade-cnt").textContent = `共完成闭环交易 ${trades.length} 笔`;
      host.querySelector("#ql-trades-box").innerHTML = `
        <table class="fin-matrix" style="font-size:11.5px;">
          <thead>
            <tr><th>#</th><th>开仓时间</th><th>开仓价</th><th>平仓时间</th><th>平仓价</th><th>持仓K线</th><th>单笔盈亏金额</th><th>收益率 %</th></tr>
          </thead>
          <tbody>
            ${trades
              .map(
                (t) => `
              <tr>
                <td class="num muted">${t.id}</td>
                <td class="num">${esc(t.entry_time)}</td>
                <td class="num">${t.entry_price}</td>
                <td class="num">${esc(t.exit_time)}</td>
                <td class="num">${t.exit_price}</td>
                <td class="num">${t.bars}</td>
                <td class="num ${mCls(t.pnl)}">${t.pnl >= 0 ? "+" : ""}${window.QTCharts.fmtNum(t.pnl)}</td>
                <td class="num ${mCls(t.pnl_pct)}" style="font-weight:700;">${t.pnl_pct >= 0 ? "+" : ""}${t.pnl_pct}%</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      `;
    }

    host.querySelector("#ql-run-btn").onclick = () => executeBacktest(true);
    await executeBacktest(false);
  }

  /* ========================================================================
     4. PERSISTENT WATCHLIST & SYMBOL SELECTION (右侧常驻自选表与详情)
     ======================================================================== */
  function renderWatchlist(groups) {
    state.watchlistGroups = groups || [];
    const scroll = $("#wl-scroll");
    if (!scroll) return;

    let totalCount = 0;
    const html = state.watchlistGroups
      .map((grp) => {
        const items = grp.items || [];
        totalCount += items.length;
        items.forEach((it) => state.quoteMap.set(it.code, it));
        const isCol = state.collapsedGroups.has(grp.key);
        return `
          <div class="wl-group">
            <div class="wl-group-hdr" data-gkey="${esc(grp.key)}">
              <span>${isCol ? "▸" : "▾"}</span>
              <span>${esc(grp.label)}</span>
              <span class="muted num" style="margin-left:auto;">${items.length}</span>
            </div>
            ${
              isCol
                ? ""
                : items
                    .map((it) => {
                      const pct = Number(it.change_pct || 0);
                      const chg = Number(it.change || 0);
                      const cls = pct > 0 ? "up" : pct < 0 ? "dn" : "muted";
                      const fl = it.flash_dir > 0 ? "flash-up" : it.flash_dir < 0 ? "flash-dn" : "";
                      const pxDigits = Number(it.latest || 0) < 5 ? 3 : 2;
                      return `
                        <div class="wl-row ${it.code === state.selectedCode ? "selected" : ""} ${fl}" data-wcode="${esc(it.code)}">
                          <div class="wl-sym-cell">
                            <span class="sym-badge-mini" style="background:${avatarColor(it.code)};">${esc(avatarChar(it.name, it.code))}</span>
                            <div style="overflow:hidden;">
                              <div class="wl-sym-txt">${esc(it.name)}</div>
                              <div class="muted num" style="font-size:10px;">${esc(it.code.split(".")[0])}</div>
                            </div>
                          </div>
                          <span class="wl-val num" style="color:#fff;font-weight:500;">${Number(it.latest || 0).toFixed(pxDigits)}</span>
                          <span class="wl-val num ${cls}">${chg > 0 ? "+" : ""}${chg.toFixed(2)}</span>
                          <span class="wl-val num ${cls}" style="font-weight:600;">${pct > 0 ? "+" : ""}${pct.toFixed(2)}%</span>
                          <button class="wl-del-btn" data-wdel="${esc(it.code)}" title="移出自选">×</button>
                        </div>
                      `;
                    })
                    .join("")
            }
          </div>
        `;
      })
      .join("");

    const prevTop = scroll.scrollTop;
    scroll.innerHTML = html;
    scroll.scrollTop = prevTop;
    $("#wl-count-badge").textContent = String(totalCount);

    scroll.querySelectorAll(".wl-group-hdr").forEach((hdr) => {
      hdr.onclick = () => {
        const k = hdr.dataset.gkey;
        if (state.collapsedGroups.has(k)) state.collapsedGroups.delete(k);
        else state.collapsedGroups.add(k);
        renderWatchlist(state.watchlistGroups);
      };
    });

    scroll.querySelectorAll(".wl-row").forEach((row) => {
      row.onclick = (e) => {
        if (e.target.closest(".wl-del-btn")) return;
        selectSymbol(row.dataset.wcode);
      };
    });

    scroll.querySelectorAll(".wl-del-btn").forEach((btn) => {
      btn.onclick = async (e) => {
        e.stopPropagation();
        const res = await apiPost("/api/watchlist", { action: "remove", code: btn.dataset.wdel });
        if (res.groups) renderWatchlist(res.groups);
      };
    });
  }

  async function addSymbolToWatchlist(code) {
    const c = String(code || "").trim().toUpperCase();
    if (!c) return;
    const res = await apiPost("/api/watchlist", { action: "add", code: c });
    if (res.groups) renderWatchlist(res.groups);
    pushToast("已加入常驻自选表", `${res.item?.name || c} (${c}) 已添加至右侧自选`, c);
  }

  async function selectSymbol(code, opts = {}) {
    const c = String(code || "").trim().toUpperCase();
    if (!c) return;
    state.selectedCode = c;
    savePrefs({ selectedCode: c });

    apiPost("/api/control", { action: "select", code: c }).catch(() => {});

    // Highlight watchlist immediately
    $$("#wl-scroll .wl-row").forEach((r) => r.classList.toggle("selected", r.dataset.wcode === c));

    // Load right-sidebar Stock Details
    loadRightStockDetails(c);

    if (opts.skipStageReload) return;

    const tab = activeTab();
    if (!tab) return;
    if (tab.type === "superchart") {
      tab.code = c;
      tab.name = state.quoteMap.get(c)?.name || c;
      renderBrowserTabs();
      syncSuperchartToolbar(tab);
      if (tab.layout === "radar" || tab.layout === "sector_rotation") {
        // Switch back to single or refresh main
        tab.layout = "single";
        syncSuperchartToolbar(tab);
      }
      await mountSuperchartLayout(tab);
    } else if (["financials", "seasonality", "technicals", "options", "bonds"].includes(tab.type)) {
      tab.code = c;
      tab.name = state.quoteMap.get(c)?.name || c;
      renderBrowserTabs();
      await renderHubStage(tab);
    }
  }

  async function loadRightStockDetails(code) {
    try {
      const ov = await apiGet(`/api/symbol/overview?code=${encodeURIComponent(code)}`);
      state.overviewCache.set(code, ov);
      state.selectedName = ov.name || code;
      if (ov.quote) state.quoteMap.set(code, { ...state.quoteMap.get(code), ...ov.quote, code, name: ov.name });

      window.QTViews.renderStockDetails($("#insp-details"), ov, {
        openSubPage: (tp, sym, sub) => openSubPageTab(tp, sym, sub),
        openPane: (pane) => switchInspectorPane(pane),
        selectSymbol: (sym) => selectSymbol(sym),
      });

      // Populate Memo form for selected symbol
      const note = ov.note || {};
      $("#memo-text").value = note.note || "";
      $("#memo-hi").value = note.target_price_high || "";
      $("#memo-lo").value = note.target_price_low || "";
      $("#memo-ma5").checked = note.watch_ma5 !== false;

      if (state.primaryChart && state.primaryChart.code === code) {
        state.primaryChart.setAlertLines(extractAlertLinesForCode(code));
      }
    } catch (_) {}
  }

  /* ========================================================================
     5. INSPECTOR PANES: AI SEGMENT CHAT, ALERTS, ORDERBOOK & MEMO
     ======================================================================== */
  function switchInspectorPane(pane) {
    const rs = $("#right-sidebar");
    if (state.activePane === pane && !state.sidebarCollapsed) {
      // Toggle collapse when clicking already active rail icon
    } else {
      state.sidebarCollapsed = false;
      rs.classList.remove("collapsed");
    }
    state.activePane = pane;
    $$("#right-rail .rail-icon[data-pane]").forEach((b) => b.classList.toggle("active", b.dataset.pane === pane && !state.sidebarCollapsed));
    $$("#inspector-section .insp-pane").forEach((p) => p.classList.toggle("active", p.id === `insp-${pane}`));
    if (pane === "alerts") renderInspectorAlerts();
    if (pane === "orderbook") renderOrderbookPane();
  }

  function appendAIChatMsg(role, text, metaBadge = "") {
    const box = $("#ai-chat-scroll");
    if (!box) return;
    const div = document.createElement("div");
    div.className = `ai-msg ${role}`;
    if (role === "bot") {
      const hdr = metaBadge
        ? `<div style="display:flex;align-items:center;justify-content:space-between;font-size:10.5px;color:#a78bfa;margin-bottom:5px;padding-bottom:4px;border-bottom:1px dashed #242b3d;"><span>⚡ ${esc(metaBadge)}</span></div>`
        : "";
      div.innerHTML = hdr + esc(text).replace(/\*\*(.+?)\*\*/g, '<strong style="color:#fff;">$1</strong>');
    } else {
      div.textContent = text;
    }
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }

  async function handleSegmentAskAI(segPayload) {
    $("#ai-status-tag").textContent = "推理中...";
    appendAIChatMsg(
      "user",
      `[框选K线 ${segPayload.code} ${segPayload.start_time.slice(0, 10)} → ${segPayload.end_time.slice(0, 10)}] ${segPayload.question || "请复盘该段K线"}`
    );
    try {
      const resp = await apiPost("/api/ai/segment", {
        code: segPayload.code,
        tf: segPayload.timeframe,
        start_time: segPayload.start_time,
        end_time: segPayload.end_time,
        bars: segPayload.bars,
        question: segPayload.question,
      });
      const r = resp.result || {};
      const content = r.content || "分析完成。";
      const badge = r.model_badge || (r.source === "llm" ? r.model : "量化引擎");
      $("#ai-status-tag").textContent = r.source === "chatgpt_oauth" ? "GPT号池" : r.source === "llm" ? "API模型" : "量化引擎";
      appendAIChatMsg("bot", content, `${badge}${r.latency_ms ? ` · ${r.latency_ms}ms` : ""}`);
      return content;
    } catch (e) {
      $("#ai-status-tag").textContent = "错误";
      return `请求失败: ${e.message}`;
    }
  }

  async function sendSymbolAIChat(questionText) {
    const q = String(questionText || "").trim();
    if (!q) return;
    switchInspectorPane("ai");
    appendAIChatMsg("user", `[${state.selectedCode}] ${q}`);
    $("#ai-status-tag").textContent = "推理中...";
    try {
      const resp = await apiPost("/api/ai/analyze", { code: state.selectedCode, question: q });
      const r = resp.result || {};
      const txt = r.content || "暂无返回";
      const badge = r.model_badge || (r.source === "llm" ? r.model : "量化引擎");
      $("#ai-status-tag").textContent = r.source === "chatgpt_oauth" ? "GPT号池" : r.source === "llm" ? "API模型" : "量化引擎";
      appendAIChatMsg("bot", txt, `${badge}${r.latency_ms ? ` · ${r.latency_ms}ms` : ""}`);
    } catch (e) {
      $("#ai-status-tag").textContent = "异常";
      appendAIChatMsg("bot", `调用异常: ${e.message}`);
    }
  }

  function renderOrderbookPane() {
    const body = $("#insp-orderbook-body");
    if (!body) return;
    const snap = state.serverSnapshot;
    const q = snap?.selected?.quote || state.quoteMap.get(state.selectedCode) || {};
    const asks = (q.asks || []).slice(0, 5).reverse();
    const bids = (q.bids || []).slice(0, 5);
    const imb = Number(q.imbalance || 0);
    $("#ob-imbalance-tag").textContent = `委比 ${(imb * 100).toFixed(1)}%`;

    const maxV = Math.max(1, ...asks.map((a) => a[1] || 0), ...bids.map((b) => b[1] || 0));
    const tape = (snap?.tape || []).filter((t) => !t.code || t.code === state.selectedCode).slice(0, 18);

    body.innerHTML = `
      <div style="font-size:11.5px;margin-bottom:10px;">
        ${
          asks.length
            ? asks
                .map(
                  (a, idx) => `
              <div style="display:flex;justify-content:space-between;padding:3px 4px;position:relative;">
                <div class="ob-depth-fill" style="position:absolute;right:0;top:1px;bottom:1px;width:${Math.round(((a[1] || 0) / maxV) * 70)}%;background:rgba(8,153,129,0.14);"></div>
                <span class="muted">卖${5 - idx}</span>
                <span class="num dn" style="font-weight:600;">${Number(a[0] || 0).toFixed(2)}</span>
                <span class="num">${Math.round((a[1] || 0) / 100)}手</span>
              </div>`
                )
                .join("")
            : `<div class="muted" style="padding:8px 0;">当前标的暂无五档委托快照</div>`
        }
        <div style="border-top:1px dashed var(--border);margin:5px 0;"></div>
        ${bids
          .map(
            (b, idx) => `
          <div style="display:flex;justify-content:space-between;padding:3px 4px;position:relative;">
            <div class="ob-depth-fill" style="position:absolute;right:0;top:1px;bottom:1px;width:${Math.round(((b[1] || 0) / maxV) * 70)}%;background:rgba(242,54,69,0.14);"></div>
            <span class="muted">买${idx + 1}</span>
            <span class="num up" style="font-weight:600;">${Number(b[0] || 0).toFixed(2)}</span>
            <span class="num">${Math.round((b[1] || 0) / 100)}手</span>
          </div>`
          )
          .join("")}
      </div>

      <div style="font-size:12px;font-weight:600;color:#fff;margin:10px 0 6px;">实时分笔成交明细</div>
      <div class="num" style="font-size:11.5px;">
        ${
          tape.length
            ? tape
                .map(
                  (t) => `
              <div style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid #151924;">
                <span class="muted">${esc((t.time || "").slice(-8))}</span>
                <span class="${t.dir >= 0 ? "up" : "dn"}">${Number(t.price || 0).toFixed(2)}</span>
                <span>${Math.round((t.vol || 0) / 100)}手</span>
              </div>`
                )
                .join("")
            : `<div class="muted">等待逐笔成交回放或实时推送...</div>`
        }
      </div>
    `;
  }

  function renderInspectorAlerts() {
    const box = $("#insp-alerts-body");
    if (!box) return;
    const snap = state.serverSnapshot;
    if (state.alertSubTab === "log") {
      const list = snap?.alerts || [];
      box.innerHTML = list.length
        ? list
            .map(
              (a) => `
          <div style="padding:9px 12px;border-bottom:1px solid #181c26;cursor:pointer;opacity:${a.ack ? 0.6 : 1};" data-acode="${esc(a.code)}">
            <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:3px;">
              <b style="color:#fff;">${esc(a.name)} (${esc(a.code)})</b>
              <span class="muted num">${esc((a.ts || "").slice(-8))}</span>
            </div>
            <div style="font-size:12px;color:#cbd5e1;">${esc(a.message)}</div>
          </div>`
            )
            .join("")
        : `<div class="muted pad-12">暂无已触发异动日志</div>`;
      box.querySelectorAll("[data-acode]").forEach((el) => {
        el.onclick = () => openOrFocusSuperchart(el.dataset.acode);
      });
    } else {
      const rules = snap?.custom_alerts || [];
      box.innerHTML = rules.length
        ? rules
            .map(
              (r) => `
          <div style="padding:10px 12px;border-bottom:1px solid #181c26;display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div>
              <div style="font-weight:600;color:#fff;font-size:12.5px;">${esc(r.name || r.code)} <span class="muted num">${esc(r.code)}</span></div>
              <div style="font-size:12px;color:#93c5fd;margin-top:2px;">${esc(r.text)}</div>
              ${r.note ? `<div class="muted" style="font-size:11px;">${esc(r.note)}</div>` : ""}
            </div>
            <button class="tv-btn ghost xs" data-delrule="${r.id}">删除</button>
          </div>`
            )
            .join("")
        : `<div class="muted pad-12">暂无自定义条件规则，点击右上角「+ 新建」创建均线/布林/价位警报</div>`;
      box.querySelectorAll("[data-delrule]").forEach((b) => {
        b.onclick = async () => {
          await apiPost("/api/custom-alerts/delete", { id: Number(b.dataset.delrule) });
          const r = await apiGet("/api/custom-alerts");
          if (state.serverSnapshot) state.serverSnapshot.custom_alerts = r.rules;
          renderInspectorAlerts();
          if (state.primaryChart) state.primaryChart.setAlertLines(extractAlertLinesForCode(state.selectedCode));
        };
      });
    }
  }

  /* ========================================================================
     6. REPLAY CONTROLS (Tick Replay + Bar-Cut Replay) & SSE LIVE STREAM
     ======================================================================== */
  function updateReplayStripUI() {
    const strip = $("#sc-replay-strip");
    const snap = state.serverSnapshot;
    const isServerReplay = snap?.mode === "replay";
    const show = isServerReplay || state.barCutMode;
    strip.classList.toggle("hidden", !show);
    if (!show) return;

    if (state.barCutMode && state.primaryChart) {
      $("#rp-mode-tag").textContent = "K线剪断";
      $("#rp-intraday-seeks").classList.add("hidden");
      $("#rp-exit-bar-btn").classList.remove("hidden");
      $("#rp-play-btn").textContent = state.barCutTimer ? "⏸ 暂停" : "▶ 自动步进";
      const tot = Math.max(1, state.primaryChart.fullCandles.length);
      const cur = (state.primaryChart.cutIndex ?? tot - 1) + 1;
      const pct = Math.round((cur / tot) * 100);
      $("#rp-fill").style.width = `${pct}%`;
      $("#rp-pct").textContent = `${cur}/${tot}`;
    } else if (isServerReplay) {
      $("#rp-mode-tag").textContent = "逐笔回放";
      $("#rp-intraday-seeks").classList.remove("hidden");
      $("#rp-exit-bar-btn").classList.add("hidden");
      $("#rp-play-btn").textContent = snap.paused ? "▶ 播放" : "⏸ 暂停";
      const pct = Number(snap.progress_pct || 0);
      $("#rp-fill").style.width = `${pct.toFixed(1)}%`;
      $("#rp-pct").textContent = `${pct.toFixed(0)}%`;
      $$(".rp-spd").forEach((b) => b.classList.toggle("active", Number(b.dataset.spd) === Number(snap.speed)));
    }
  }

  function applySnapshot(snap) {
    if (!snap) return;
    state.serverSnapshot = snap;

    // Top Chrome Feed Status & Shared GPT OAuth Pool Pill
    const dot = $("#status-dot");
    dot.className = "status-dot " + (snap.paused ? "paused" : snap.status === "LIVE" ? "live" : "replay");
    $("#feed-mode-lbl").textContent = snap.status || snap.mode?.toUpperCase() || "READY";
    syncTopPoolBadge(snap.llm);
    const rawClk = snap.market_clock || "--:--:--";
    $("#market-clock").textContent = rawClk.length > 10 ? rawClk.slice(-8) : rawClk;
    const fullClk = rawClk.includes("-") ? rawClk : `${snap.trade_date || ""} ${rawClk}`.trim();
    $("#sc-utc-clock").textContent = `${fullClk} UTC+8`;

    // Watchlist live refresh
    if (snap.watchlist_groups) {
      renderWatchlist(snap.watchlist_groups);
    }

    // Update live price in Stock Details header if visible
    const selQ = state.quoteMap.get(state.selectedCode);
    if (selQ && selQ.latest) {
      const pxEl = $("#sd-live-px");
      const chgEl = $("#sd-live-chg");
      if (pxEl) pxEl.textContent = Number(selQ.latest).toFixed(Number(selQ.latest) < 5 ? 3 : 2);
      if (chgEl) {
        const p = Number(selQ.change_pct || 0);
        const c = Number(selQ.change || 0);
        chgEl.className = `sd-chg num ${p > 0 ? "up" : p < 0 ? "dn" : "muted"}`;
        chgEl.textContent = `${c >= 0 ? "+" : ""}${c.toFixed(2)} (${p > 0 ? "+" : ""}${p.toFixed(2)}%)`;
      }
      // Update active SuperChart last bar live price smoothly
      if (state.primaryChart && state.primaryChart.code === state.selectedCode && !state.barCutMode && state.primaryChart.rawCandles.length) {
        const lastBar = state.primaryChart.rawCandles[state.primaryChart.rawCandles.length - 1];
        if (state.primaryChart.timeframe === "D" && Number(selQ.latest) > 0) {
          lastBar.close = Number(selQ.latest);
          lastBar.high = Math.max(lastBar.high, lastBar.close);
          lastBar.low = Math.min(lastBar.low, lastBar.close);
          state.primaryChart.quote = selQ;
          state.primaryChart._recomputeIndicators();
          state.primaryChart.render();
        }
      }
    }

    // Update browser tab live tickers
    renderBrowserTabs();

    // Unacked alerts badge + sound + toast
    const unacked = snap.unacked_alerts || [];
    const badge = $("#rail-alert-badge");
    if (unacked.length > 0) {
      badge.textContent = String(unacked.length);
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }

    unacked.forEach((a) => {
      if (!state.seenAlertIds.has(a.id)) {
        state.seenAlertIds.add(a.id);
        if (state.seenAlertIds.size > 3) {
          playAlertSound(a.level === "CRITICAL" || a.level === "WARN");
          pushToast(`⏰ ${a.name} 警报触发`, a.message, a.code, a.level);
        }
      }
    });

    if (state.activePane === "orderbook") renderOrderbookPane();
    if (state.activePane === "alerts") renderInspectorAlerts();
    updateReplayStripUI();
  }

  function startSSE() {
    const es = new EventSource("/api/stream");
    es.onmessage = (ev) => {
      try {
        const snap = JSON.parse(ev.data);
        applySnapshot(snap);
      } catch (_) {}
    };
    es.onerror = () => {
      es.close();
      setTimeout(startSSE, 2500);
    };
  }

  /* ========================================================================
     7. SEARCH MODAL, COMPOSABLE ALERT MODAL, SOUND & AI CONFIG
     ======================================================================== */
  async function openSearchModal(mode = "select") {
    state.searchMode = mode;
    $("#search-modal").classList.remove("hidden");
    const inp = $("#sym-search-input");
    inp.value = "";
    setTimeout(() => inp.focus(), 20);
    await refreshSearchResults("");
  }

  async function refreshSearchResults(q) {
    const res = await apiGet(`/api/search?q=${encodeURIComponent(q)}&limit=50`);
    let list = res.results || [];
    if (state.searchCat !== "ALL") {
      list = list.filter((it) => it.asset_type === state.searchCat);
    }
    const box = $("#sym-search-results");
    box.innerHTML = list
      .map((it) => {
        const pct = Number(it.pct || 0);
        return `
          <div class="s-res-row" data-scode="${esc(it.code)}">
            <div style="display:flex;align-items:center;gap:10px;">
              <span class="sym-badge-mini" style="background:${avatarColor(it.code)};width:22px;height:22px;">${esc(avatarChar(it.name, it.code))}</span>
              <div>
                <div style="font-weight:600;color:#fff;">${esc(it.name)} <span class="num muted" style="font-weight:400;">${esc(it.code)}</span></div>
                <div class="muted" style="font-size:11px;">${esc(it.l1 || "")} · ${esc(it.l2 || it.asset_type)}</div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:12px;">
              ${it.last ? `<span class="num" style="color:#fff;">${Number(it.last).toFixed(2)}</span>` : ""}
              <span class="num ${pct >= 0 ? "up" : "dn"}" style="min-width:56px;text-align:right;">${pct > 0 ? "+" : ""}${pct.toFixed(2)}%</span>
              <button class="tv-btn ghost xs s-add-wl" data-addw="${esc(it.code)}">+ 自选</button>
            </div>
          </div>
        `;
      })
      .join("");

    box.querySelectorAll(".s-res-row").forEach((row) => {
      row.onclick = async (e) => {
        if (e.target.closest(".s-add-wl")) return;
        const code = row.dataset.scode;
        $("#search-modal").classList.add("hidden");
        if (state.searchMode === "add_watchlist") {
          await addSymbolToWatchlist(code);
        } else if (state.searchMode === "open_chart") {
          openOrFocusSuperchart(code);
        } else {
          selectSymbol(code);
        }
      };
    });
    box.querySelectorAll(".s-add-wl").forEach((b) => {
      b.onclick = async (e) => {
        e.stopPropagation();
        await addSymbolToWatchlist(b.dataset.addw);
        b.textContent = "✓ 已加";
      };
    });
  }

  function openCustomAlertModal() {
    $("#ca-code").value = state.selectedCode;
    $("#ca-err").textContent = "";
    renderAlertModalFields();
    $("#custom-alert-modal").classList.remove("hidden");
  }

  function renderAlertModalFields() {
    const preset = $("#ca-preset").value;
    const box = $("#ca-dynamic-fields");
    const curPx = state.quoteMap.get(state.selectedCode)?.latest || 100;
    if (preset === "price") {
      box.innerHTML = `
        <div class="tv-row-2">
          <div class="tv-field"><label>条件方向</label><select id="ca-op" class="tv-select"><option value="cross_up">上穿突破</option><option value="cross_down">下穿跌破</option><option value="gt">大于</option><option value="lt">小于</option></select></div>
          <div class="tv-field"><label>目标价格</label><input id="ca-val" type="number" step="0.01" value="${Number(curPx).toFixed(2)}" /></div>
        </div>`;
    } else if (preset === "pct") {
      box.innerHTML = `
        <div class="tv-row-2">
          <div class="tv-field"><label>条件方向</label><select id="ca-op" class="tv-select"><option value="gt">涨幅大于 (%)</option><option value="lt">跌幅小于 (%)</option></select></div>
          <div class="tv-field"><label>涨跌幅阈值 %</label><input id="ca-val" type="number" step="0.5" value="3.0" /></div>
        </div>`;
    } else if (preset === "price_ma") {
      box.innerHTML = `
        <div class="tv-row-2">
          <div class="tv-field"><label>穿越方向</label><select id="ca-op" class="tv-select"><option value="cross_up">价格上穿均线</option><option value="cross_down">价格下穿均线</option></select></div>
          <div class="tv-field"><label>均线周期 N</label><input id="ca-ma-n" type="number" value="5" /></div>
        </div>`;
    } else if (preset === "ma_cross") {
      box.innerHTML = `
        <div class="tv-row-2">
          <div class="tv-field"><label>快线周期</label><input id="ca-fast" type="number" value="5" /></div>
          <div class="tv-field"><label>慢线周期</label><input id="ca-slow" type="number" value="20" /></div>
        </div>
        <div class="tv-field"><label>交叉类型</label><select id="ca-op" class="tv-select"><option value="cross_up">金叉 (快线上穿慢线)</option><option value="cross_down">死叉 (快线下穿慢线)</option></select></div>`;
    } else if (preset === "boll") {
      box.innerHTML = `
        <div class="tv-row-2">
          <div class="tv-field"><label>触发方式</label><select id="ca-op" class="tv-select"><option value="cross_up">向上突破</option><option value="cross_down">向下跌破</option></select></div>
          <div class="tv-field"><label>布林轨道</label><select id="ca-band" class="tv-select"><option value="boll_upper">布林上轨</option><option value="boll_mid">布林中轨</option><option value="boll_lower">布林下轨</option></select></div>
        </div>`;
    } else {
      box.innerHTML = `
        <div class="tv-field"><label>MACD 信号类型</label><select id="ca-op" class="tv-select"><option value="cross_up">DIF 金叉上穿 DEA</option><option value="cross_down">DIF 死叉下穿 DEA</option></select></div>`;
    }
  }

  async function saveCustomAlertRule() {
    const preset = $("#ca-preset").value;
    const code = $("#ca-code").value.trim().toUpperCase();
    const op = $("#ca-op")?.value || "cross_up";
    const mode = $("#ca-mode").value;
    const period = $("#ca-period").value;
    const note = $("#ca-note").value.trim();

    let left, right;
    if (preset === "price") {
      left = { src: "price" };
      right = { src: "value", value: Number($("#ca-val").value || 0) };
    } else if (preset === "pct") {
      left = { src: "pct" };
      right = { src: "value", value: Number($("#ca-val").value || 0) };
    } else if (preset === "price_ma") {
      left = { src: "price" };
      right = { src: "ma", n: Number($("#ca-ma-n").value || 5), kind: "SMA" };
    } else if (preset === "ma_cross") {
      left = { src: "ma", n: Number($("#ca-fast").value || 5), kind: "SMA" };
      right = { src: "ma", n: Number($("#ca-slow").value || 20), kind: "SMA" };
    } else if (preset === "boll") {
      left = { src: "price" };
      right = { src: $("#ca-band").value, n: 20, k: 2.0 };
    } else {
      left = { src: "macd_dif", fast: 12, slow: 26, signal: 9 };
      right = { src: "macd_dea", fast: 12, slow: 26, signal: 9 };
    }

    const res = await apiPost("/api/custom-alerts", { code, left, op, right, mode, period, note, enabled: true });
    if (!res.ok) {
      $("#ca-err").textContent = res.error || "保存失败";
      return;
    }
    $("#custom-alert-modal").classList.add("hidden");
    const listRes = await apiGet("/api/custom-alerts");
    if (state.serverSnapshot) state.serverSnapshot.custom_alerts = listRes.rules;
    if (state.primaryChart && state.primaryChart.code === code) {
      state.primaryChart.setAlertLines(extractAlertLinesForCode(code));
    }
    pushToast("条件警报已创建", `${code} · ${res.rule?.text || ""}`, code);
  }

  /* ========================================================================
     7B. MULTI-ACCOUNT SHARED CHATGPT OAUTH POOL CONTROLLER
     ======================================================================== */
  let poolPollTimer = null;
  let lastKnownAcctIds = new Set();
  let latestOAuthState = "";

  function syncTopPoolBadge(llm) {
    if (!llm) return;
    const dot = $("#ai-pool-dot");
    const bdg = $("#ai-pool-badge");
    if (!dot || !bdg) return;
    const act = Number(llm.pool_active_accounts || 0);
    const tot = Number(llm.pool_total_accounts || 0);
    const avgRem = Math.round(Number(llm.pool_avg_remaining_pct || 0));
    if (act > 0 && llm.provider_mode !== "openai_api" && llm.provider_mode !== "local") {
      dot.className = "pool-mini-dot online";
      bdg.textContent = `${act}/${tot}号 · 余${avgRem}%`;
    } else if (llm.has_key && llm.provider_mode !== "local") {
      dot.className = "pool-mini-dot api";
      bdg.textContent = "API就绪";
    } else if (tot > 0) {
      dot.className = "pool-mini-dot";
      bdg.textContent = `${tot}号冷却`;
    } else {
      dot.className = "pool-mini-dot";
      bdg.textContent = "未接入";
    }
  }

  function switchPoolModalTab(tabKey) {
    $$("#pool-tabs-bar .pool-tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.ptab === tabKey));
    $$("#ai-cfg-modal .pool-pane").forEach((p) => p.classList.toggle("active", p.id === `pool-pane-${tabKey}`));
  }

  function setPoolFeedback(msg, isErr = false) {
    const el = $("#pool-feedback-msg");
    if (!el) return;
    el.style.color = isErr ? "#fb7185" : "#34d399";
    el.textContent = msg || "";
  }

  function fmtResetCountdown(epochSec) {
    const sec = Math.round(Number(epochSec || 0) - Date.now() / 1000);
    if (!epochSec || sec <= 0) return "随时满血";
    if (sec < 3600) return `${Math.max(1, Math.round(sec / 60))}分后重置`;
    const h = Math.floor(sec / 3600);
    const m = Math.round((sec % 3600) / 60);
    return h >= 24 ? `${Math.floor(h / 24)}天${h % 24}h后重置` : `${h}h${m}m后重置`;
  }

  function quotaBarColor(remPct) {
    if (remPct >= 55) return "linear-gradient(90deg, #10b981, #34d399)";
    if (remPct >= 22) return "linear-gradient(90deg, #f59e0b, #fbbf24)";
    return "linear-gradient(90deg, #e11d48, #fb7185)";
  }

  function renderOAuthPoolUI(pool) {
    if (!pool) return;
    const st = pool.settings || {};
    const accts = pool.accounts || [];
    $("#ptab-cnt").textContent = String(accts.length);
    $("#pool-hdr-pill").textContent = `${pool.active_accounts || 0} / ${pool.total_accounts || 0} 在线`;

    if (document.activeElement !== $("#cfg-provider-mode")) $("#cfg-provider-mode").value = st.provider_mode || "auto";
    if (document.activeElement !== $("#cfg-pool-strategy")) $("#cfg-pool-strategy").value = st.pool_strategy || "least_used";
    if (document.activeElement !== $("#cfg-pool-model")) $("#cfg-pool-model").value = st.pool_model || "gpt-5.2";
    if (document.activeElement !== $("#cfg-base-url") && st.custom_base_url != null) $("#cfg-base-url").value = st.custom_base_url;
    if (document.activeElement !== $("#cfg-model") && st.custom_model != null) $("#cfg-model").value = st.custom_model;

    const kpi = $("#pool-kpi-strip");
    kpi.innerHTML = `
      <div class="pool-kpi-box">
        <div class="pool-kpi-lbl">在线健康账号</div>
        <div class="pool-kpi-val num" style="color:#34d399;">${pool.active_accounts || 0} <span class="muted" style="font-size:12px;">/ ${pool.total_accounts || 0}</span></div>
      </div>
      <div class="pool-kpi-box">
        <div class="pool-kpi-lbl">5小时窗口均余额度</div>
        <div class="pool-kpi-val num">${accts.length ? `${pool.avg_remaining_5h_pct}%` : "—"}</div>
      </div>
      <div class="pool-kpi-box">
        <div class="pool-kpi-lbl">冷却切换保护中</div>
        <div class="pool-kpi-val num" style="color:${pool.cooling_accounts ? "#fbbf24" : "#94a3b8"};">${pool.cooling_accounts || 0}</div>
      </div>
      <div class="pool-kpi-box">
        <div class="pool-kpi-lbl">号池累计共享响应</div>
        <div class="pool-kpi-val num">${pool.total_pool_requests || 0} <span class="muted" style="font-size:11.5px;">次</span></div>
      </div>
    `;

    const listBox = $("#pool-accounts-list");
    if (!accts.length) {
      listBox.innerHTML = `
        <div style="text-align:center;padding:28px 16px;background:#0f131d;border:1px dashed #2a334a;border-radius:10px;">
          <div style="font-size:14px;font-weight:700;color:#fff;margin-bottom:6px;">共享号池暂未绑定 ChatGPT OAuth 订阅账号</div>
          <div class="muted" style="font-size:12px;margin-bottom:14px;">支持多位团队成员分别登录各自的 Plus / Pro / Team 账号，终端将按剩余额度自动均衡调度与 429 无感切号。</div>
          <button id="btn-empty-go-add" class="tv-btn primary sm">➕ 立即登录第一个 ChatGPT 账号</button>
        </div>
      `;
      const goBtn = $("#btn-empty-go-add");
      if (goBtn) goBtn.onclick = () => switchPoolModalTab("add");
      return;
    }

    const statusLabels = {
      active: "🟢 在线就绪",
      cooling: "🟡 额度冷却中",
      expired: "🔴 待重新登录",
      disabled: "⚪ 已手动暂停",
    };

    listBox.innerHTML = accts
      .map((a) => {
        const pCls = (a.plan_type || "plus").toLowerCase();
        const rem5h = Number(a.quota?.remaining_5h_pct ?? 100);
        const remWk = Number(a.quota?.remaining_week_pct ?? 100);
        const isPinned = st.pinned_account_id === a.id;
        return `
          <div class="pool-acct-card ${a.enabled ? "" : "disabled"}" data-aid="${esc(a.id)}">
            <div class="pac-top">
              <div class="pac-ident">
                <span class="plan-badge ${esc(pCls)}">${esc(a.plan_type || "PLUS")}</span>
                <b style="color:#fff;font-size:13px;">${esc(a.label)}</b>
                ${a.owner ? `<span class="mini-tag" style="background:#1c2333;color:#93c5fd;">@${esc(a.owner)}</span>` : ""}
                <span class="muted num" style="font-size:11.5px;">${esc(a.email_masked)}</span>
                ${isPinned ? `<span class="mini-tag" style="background:rgba(139,92,246,0.22);color:#c4b5fd;">★ 首选号</span>` : ""}
              </div>
              <span class="pac-status ${esc(a.status)}">${statusLabels[a.status] || a.status}${a.cooldown_remaining_s > 0 ? ` (${Math.ceil(a.cooldown_remaining_s / 60)}m)` : ""}</span>
            </div>

            <div class="pac-quotas">
              <div class="q-bar-wrap">
                <div class="q-bar-lbl">
                  <span>5小时滚动窗口剩余</span>
                  <b class="num" style="color:#fff;">${rem5h.toFixed(0)}% <span class="muted" style="font-weight:400;">(${fmtResetCountdown(a.quota?.primary_reset_at)})</span></b>
                </div>
                <div class="q-bar-track"><div class="q-bar-fill" style="width:${rem5h}%;background:${quotaBarColor(rem5h)};"></div></div>
              </div>
              <div class="q-bar-wrap">
                <div class="q-bar-lbl">
                  <span>周度总额度剩余</span>
                  <b class="num" style="color:#fff;">${remWk.toFixed(0)}% <span class="muted" style="font-weight:400;">(${fmtResetCountdown(a.quota?.secondary_reset_at)})</span></b>
                </div>
                <div class="q-bar-track"><div class="q-bar-fill" style="width:${remWk}%;background:${quotaBarColor(remWk)};"></div></div>
              </div>
            </div>

            ${a.last_error ? `<div style="font-size:11px;color:#fbbf24;">⚠️ ${esc(a.last_error)}</div>` : ""}

            <div class="pac-ftr">
              <span class="num">累计调用 <b>${a.stats?.success_requests || 0}</b> 次 · 容灾切换 ${a.stats?.failover_hits || 0} 次 · 权重 #${a.priority}</span>
              <div class="pac-actions">
                <button class="tv-btn ghost xs" data-pact="toggle" data-id="${esc(a.id)}" data-en="${a.enabled ? "1" : "0"}">${a.enabled ? "暂停" : "启用"}</button>
                ${a.status === "cooling" ? `<button class="tv-btn ghost xs" data-pact="unfreeze" data-id="${esc(a.id)}">解除冷却</button>` : ""}
                <button class="tv-btn ghost xs" data-pact="pin" data-id="${esc(a.id)}">${isPinned ? "取消首选" : "设为首选"}</button>
                <button class="tv-btn ghost xs" data-pact="quota" data-id="${esc(a.id)}">刷额度</button>
                <button class="tv-btn ghost xs" data-pact="test" data-id="${esc(a.id)}">测速</button>
                <button class="tv-btn ghost xs" style="color:#fb7185;" data-pact="del" data-id="${esc(a.id)}">移除</button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    listBox.querySelectorAll("[data-pact]").forEach((btn) => {
      btn.onclick = async () => {
        const act = btn.dataset.pact;
        const id = btn.dataset.id;
        if (act === "toggle") {
          const res = await apiPost("/api/ai/pool/account", { action: "update", id, enabled: btn.dataset.en !== "1" });
          if (res.pool) renderOAuthPoolUI(res.pool);
          if (res.llm) syncTopPoolBadge(res.llm);
        } else if (act === "unfreeze") {
          const res = await apiPost("/api/ai/pool/account", { action: "update", id, clear_cooldown: true });
          if (res.pool) renderOAuthPoolUI(res.pool);
          setPoolFeedback("✓ 已清除该账号冷却状态");
        } else if (act === "pin") {
          const nextPin = st.pinned_account_id === id ? "" : id;
          const res = await apiPost("/api/ai/config", {
            base_url: $("#cfg-base-url").value.trim(),
            model: $("#cfg-model").value.trim(),
            api_key: "",
            provider_mode: $("#cfg-provider-mode").value,
            pool_strategy: nextPin ? "pinned" : "least_used",
            pool_model: $("#cfg-pool-model").value,
            pinned_account_id: nextPin,
          });
          if (res.pool) renderOAuthPoolUI(res.pool);
          setPoolFeedback(nextPin ? "✓ 已设为首选调用账号（超限将自动切号兜底）" : "✓ 已恢复剩余额度优先均衡策略");
        } else if (act === "quota") {
          btn.textContent = "同步中...";
          const res = await apiPost("/api/ai/pool/account", { action: "refresh_quota", id });
          if (res.ok && res.pool) {
            renderOAuthPoolUI(res.pool);
            setPoolFeedback("✓ 已同步最新 5h 与周度剩余额度");
          } else {
            setPoolFeedback(res.error || "额度同步失败", true);
            btn.textContent = "刷额度";
          }
        } else if (act === "test") {
          btn.textContent = "测速中...";
          const res = await apiPost("/api/ai/pool/account", { action: "test", id });
          btn.textContent = "测速";
          if (res.ok) {
            if (res.pool) renderOAuthPoolUI(res.pool);
            setPoolFeedback(`✓ 账号响应成功 (${res.latency_ms}ms): ${res.reply}`);
          } else {
            setPoolFeedback(`✕ 测速失败: ${res.error}`, true);
          }
        } else if (act === "del") {
          const res = await apiPost("/api/ai/pool/account", { action: "delete", id });
          if (res.pool) renderOAuthPoolUI(res.pool);
          if (res.llm) syncTopPoolBadge(res.llm);
          setPoolFeedback("已从共享号池移除该账号");
        }
      };
    });
  }

  async function openOAuthPoolModal(defaultTab = null) {
    $("#ai-cfg-modal").classList.remove("hidden");
    setPoolFeedback("");
    try {
      const pool = await apiGet("/api/ai/pool");
      lastKnownAcctIds = new Set((pool.accounts || []).map((a) => a.id));
      renderOAuthPoolUI(pool);
      if (defaultTab) {
        switchPoolModalTab(defaultTab);
      } else if (!(pool.accounts || []).length) {
        switchPoolModalTab("add");
      } else {
        switchPoolModalTab("accounts");
      }
    } catch (e) {
      setPoolFeedback(`加载号池状态失败: ${e.message}`, true);
    }

    if (poolPollTimer) clearInterval(poolPollTimer);
    poolPollTimer = setInterval(async () => {
      if ($("#ai-cfg-modal").classList.contains("hidden")) {
        clearInterval(poolPollTimer);
        poolPollTimer = null;
        return;
      }
      try {
        const p = await apiGet("/api/ai/pool");
        const curIds = (p.accounts || []).map((a) => a.id);
        const newlyAdded = curIds.find((id) => !lastKnownAcctIds.has(id));
        if (newlyAdded) {
          lastKnownAcctIds = new Set(curIds);
          renderOAuthPoolUI(p);
          switchPoolModalTab("accounts");
          $("#oauth-pkce-status").classList.add("hidden");
          $("#oauth-device-box").classList.add("hidden");
          setPoolFeedback("🎉 新 ChatGPT 订阅账号已自动完成授权并加入共享号池！");
          pushToast("✨ 新账号已入池", "ChatGPT OAuth 账号授权成功，共享号池额度已即时扩容");
        }
      } catch (_) {}
    }, 2200);
  }

  function closeOAuthPoolModal() {
    $("#ai-cfg-modal").classList.add("hidden");
    if (poolPollTimer) {
      clearInterval(poolPollTimer);
      poolPollTimer = null;
    }
  }

  /* ========================================================================
     8. BIND ALL UI CONTROLS, POPOVERS, RESIZERS & SHORTCUTS
     ======================================================================== */
  function closeAllPopovers() {
    $$(".tv-popover").forEach((p) => p.classList.add("hidden"));
  }

  function togglePopover(popId) {
    const el = document.getElementById(popId);
    if (!el) return;
    const wasHidden = el.classList.contains("hidden");
    closeAllPopovers();
    if (wasHidden) el.classList.remove("hidden");
  }

  function applyPolarityUI() {
    document.body.classList.toggle("intl-polarity", state.polarity === "intl");
    const txt = state.polarity === "intl" ? "绿涨红跌" : "红涨绿跌";
    $("#btn-polarity").textContent = txt;
    if (state.primaryChart) state.primaryChart.render();
    state.subCharts.forEach((c) => c.render());
  }

  function buildStaticMenus() {
    // Skin menu
    const skinBox = $("#chart-skin-list");
    skinBox.innerHTML = Object.values(window.CHART_SKINS || {})
      .map(
        (sk) => `
      <button class="skin-item ${sk.id === state.skinId ? "active" : ""}" data-skin="${sk.id}">
        <span class="skin-swatch" style="background:${sk.bg};border-color:${sk.maColors?.ma10 || "#2962ff"};"></span>
        <div>
          <div style="font-size:12.5px;font-weight:600;">${esc(sk.name)}</div>
          <div class="muted" style="font-size:11px;">${esc(sk.desc)}</div>
        </div>
      </button>`
      )
      .join("");

    skinBox.querySelectorAll("[data-skin]").forEach((b) => {
      b.onclick = () => {
        state.skinId = b.dataset.skin;
        savePrefs({ skinId: state.skinId });
        skinBox.querySelectorAll("[data-skin]").forEach((x) => x.classList.toggle("active", x === b));
        if (state.primaryChart) state.primaryChart.setSkin(state.skinId);
        state.subCharts.forEach((c) => c.setSkin(state.skinId));
        closeAllPopovers();
      };
    });

    // Chart types
    $$("#chart-type-list [data-ctype]").forEach((b) => {
      b.classList.toggle("active", b.dataset.ctype === state.chartType);
      b.onclick = () => {
        state.chartType = b.dataset.ctype;
        savePrefs({ chartType: state.chartType });
        $$("#chart-type-list [data-ctype]").forEach((x) => x.classList.toggle("active", x === b));
        if (state.primaryChart) state.primaryChart.setChartType(state.chartType);
        state.subCharts.forEach((c) => c.setChartType(state.chartType));
        closeAllPopovers();
      };
    });

    // Indicator checkboxes
    $$("#sc-ind-pop [data-ind]").forEach((chk) => {
      const k = chk.dataset.ind;
      chk.checked = Boolean(state.indicators[k]);
      chk.onchange = () => {
        state.indicators[k] = chk.checked;
        savePrefs({ indicators: state.indicators });
        if (state.primaryChart) state.primaryChart.setIndicators(state.indicators);
      };
    });

    // Layout preset list
    const layBox = $("#layout-preset-list");
    layBox.innerHTML = Object.values(LAYOUT_META)
      .map(
        (l) => `
      <button class="layout-item" data-lid="${l.id}">
        <span class="mini-tag num" style="min-width:38px;text-align:center;">${esc(l.badge)}</span>
        <div>
          <div style="font-size:12.5px;font-weight:600;">${esc(l.name)}</div>
          <div class="muted" style="font-size:11px;">${esc(l.desc)}</div>
        </div>
      </button>`
      )
      .join("");

    layBox.querySelectorAll("[data-lid]").forEach((b) => {
      b.onclick = () => {
        const tab = activeTab();
        if (tab && tab.type === "superchart") {
          tab.layout = b.dataset.lid;
          renderBrowserTabs();
          syncSuperchartToolbar(tab);
          mountSuperchartLayout(tab);
        } else {
          openOrFocusSuperchart(state.selectedCode, b.dataset.lid);
        }
        closeAllPopovers();
      };
    });

    // Sound packs
    const sndBox = $("#sound-pack-list");
    sndBox.innerHTML = SOUND_PACKS.map(
      (p) => `<div class="sound-row ${p.id === state.sound.pack ? "active" : ""}" data-spack="${p.id}"><span>${esc(p.name)}</span><span>🔊</span></div>`
    ).join("");
    sndBox.querySelectorAll("[data-spack]").forEach((r) => {
      r.onclick = () => {
        state.sound.pack = r.dataset.spack;
        savePrefs({ sound: state.sound });
        sndBox.querySelectorAll("[data-spack]").forEach((x) => x.classList.toggle("active", x === r));
        playAlertSound(false);
      };
    });
    $("#sound-enable-chk").checked = state.sound.enabled;
    $("#sound-enable-chk").onchange = (e) => {
      state.sound.enabled = e.target.checked;
      savePrefs({ sound: state.sound });
    };
    $("#sound-vol-range").value = String(Math.round(state.sound.volume * 100));
    $("#sound-vol-val").textContent = `${Math.round(state.sound.volume * 100)}%`;
    $("#sound-vol-range").oninput = (e) => {
      state.sound.volume = Number(e.target.value) / 100;
      $("#sound-vol-val").textContent = `${e.target.value}%`;
      savePrefs({ sound: state.sound });
    };
  }

  function bindEvents() {
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".popover-anchor")) closeAllPopovers();
    });

    // Top Chrome
    $("#btn-app-menu").onclick = () => togglePopover("app-menu-pop");
    $$("#app-menu-pop [data-menu]").forEach((b) => {
      b.onclick = () => {
        closeAllPopovers();
        const m = b.dataset.menu;
        if (m === "new_chart") createTab({ type: "superchart", code: state.selectedCode, name: state.selectedName, tf: "D", layout: "single" });
        else if (m === "new_hub") createTab({ type: "newtab", title: "新标签页" });
        else if (m === "open_screener") openSubPageTab("screener");
        else if (m === "open_calendar") openSubPageTab("calendar");
        else if (m === "open_financials") openSubPageTab("financials", state.selectedCode, "overview");
        else if (m === "toggle_polarity") $("#btn-polarity").click();
        else if (m === "ai_config") $("#btn-ai-cfg").click();
      };
    });

    $("#btn-new-tab").onclick = () => createTab({ type: "newtab", title: "新标签页" });
    $("#btn-global-search").onclick = () => openSearchModal("open_chart");
    $("#btn-polarity").onclick = () => {
      state.polarity = state.polarity === "cn" ? "intl" : "cn";
      savePrefs({ polarity: state.polarity });
      applyPolarityUI();
    };
    $("#btn-sound").onclick = () => togglePopover("sound-popover");
    $("#btn-ai-cfg").onclick = () => openOAuthPoolModal();
    const btnInspPool = $("#btn-insp-pool");
    if (btnInspPool) btnInspPool.onclick = () => openOAuthPoolModal();

    // Superchart Toolbar
    $("#sc-symbol-btn").onclick = () => openSearchModal("select");
    $("#sc-compare-btn").onclick = async () => {
      state.compareActive = !state.compareActive;
      $("#sc-compare-btn").classList.toggle("active", state.compareActive);
      await applyCompareIfActive(state.primaryChart);
    };

    $$("#sc-tf-group .sc-tf-btn").forEach((b) => {
      b.onclick = () => {
        const tab = activeTab();
        if (!tab || tab.type !== "superchart") return;
        tab.tf = b.dataset.tf;
        syncSuperchartToolbar(tab);
        mountSuperchartLayout(tab);
      };
    });

    $("#sc-skin-btn").onclick = () => togglePopover("sc-skin-pop");
    $("#sc-ind-btn").onclick = () => togglePopover("sc-ind-pop");
    $("#btn-open-tv-tech").onclick = () => {
      closeAllPopovers();
      openSubPageTab("technicals", state.selectedCode);
    };
    $("#sc-fin-btn").onclick = () => openSubPageTab("financials", state.selectedCode, "overview");
    $("#sc-alert-btn").onclick = () => openCustomAlertModal();

    $("#sc-replay-btn").onclick = () => {
      if (state.serverSnapshot?.mode === "replay") {
        $("#sc-replay-strip").classList.toggle("hidden");
      } else if (state.primaryChart) {
        // Activate bar-cut tool on chart
        state.primaryChart.setTool("replay_cut");
        $$("#sc-draw-rail .draw-btn[data-tool]").forEach((b) => b.classList.toggle("active", b.dataset.tool === "replay_cut"));
        pushToast("K 线剪断模式", "请点击图上任意一根历史 K 线，即可从该位置逐根回放验证策略");
      }
    };

    $("#sc-ask-ai-btn").onclick = () => {
      if (!state.primaryChart) return;
      state.primaryChart.setTool("segment_ai");
      $$("#sc-draw-rail .draw-btn[data-tool]").forEach((b) => b.classList.toggle("active", b.dataset.tool === "segment_ai"));
      pushToast("✨ 选中 K 线段落问 AI", "请在 K 线图上按住鼠标左键横向拖动框选任意一段行情（日常也可直接按住 Shift 拖动）");
    };

    $("#sc-layout-btn").onclick = () => togglePopover("sc-layout-pop");
    $("#sc-shot-btn").onclick = () => {
      if (!state.primaryChart) return;
      const url = state.primaryChart.exportPNG();
      const a = document.createElement("a");
      a.href = url;
      a.download = `${state.selectedCode}_${Date.now()}.png`;
      a.click();
    };
    $("#sc-fs-btn").onclick = () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
      else document.exitFullscreen().catch(() => {});
    };

    // Left Drawing Rail
    $$("#sc-draw-rail .draw-btn[data-tool]").forEach((b) => {
      b.onclick = () => {
        const tool = b.dataset.tool;
        $$("#sc-draw-rail .draw-btn[data-tool]").forEach((x) => x.classList.toggle("active", x === b));
        if (state.primaryChart) state.primaryChart.setTool(tool);
      };
    });
    $("#btn-clear-drawings").onclick = () => {
      if (state.primaryChart) state.primaryChart.clearDrawings();
    };

    // Bottom Bar Ranges & Scales
    $$("#sc-range-btns .range-btn").forEach((b) => {
      b.onclick = () => {
        $$("#sc-range-btns .range-btn").forEach((x) => x.classList.toggle("active", x === b));
        if (state.primaryChart) state.primaryChart.setRangePreset(b.dataset.range);
      };
    });

    $("#sc-scale-pct").onclick = () => {
      state.scaleMode = state.scaleMode === "pct" ? "normal" : "pct";
      $("#sc-scale-pct").classList.toggle("active", state.scaleMode === "pct");
      $("#sc-scale-log").classList.remove("active");
      if (state.primaryChart) state.primaryChart.setScaleMode(state.scaleMode);
    };
    $("#sc-scale-log").onclick = () => {
      state.scaleMode = state.scaleMode === "log" ? "normal" : "log";
      $("#sc-scale-log").classList.toggle("active", state.scaleMode === "log");
      $("#sc-scale-pct").classList.remove("active");
      if (state.primaryChart) state.primaryChart.setScaleMode(state.scaleMode);
    };
    $("#sc-scale-auto").onclick = () => {
      if (state.primaryChart) state.primaryChart.resetAutoScale();
    };

    // Replay Strip Controls
    $("#rp-play-btn").onclick = async () => {
      if (state.barCutMode && state.primaryChart) {
        if (state.barCutTimer) {
          clearInterval(state.barCutTimer);
          state.barCutTimer = null;
        } else {
          state.barCutTimer = setInterval(() => {
            const more = state.primaryChart.stepBarReplay();
            updateReplayStripUI();
            if (!more) {
              clearInterval(state.barCutTimer);
              state.barCutTimer = null;
              updateReplayStripUI();
            }
          }, 550);
        }
        updateReplayStripUI();
      } else {
        await apiPost("/api/control", { action: "toggle_pause" });
      }
    };

    $("#rp-step-btn").onclick = () => {
      if (state.barCutMode && state.primaryChart) {
        state.primaryChart.stepBarReplay();
        updateReplayStripUI();
      }
    };

    $("#rp-exit-bar-btn").onclick = () => {
      if (state.barCutTimer) {
        clearInterval(state.barCutTimer);
        state.barCutTimer = null;
      }
      state.barCutMode = false;
      if (state.primaryChart) state.primaryChart.exitBarReplay();
      updateReplayStripUI();
    };

    $$(".rp-spd").forEach((b) => {
      b.onclick = () => apiPost("/api/control", { action: "set_speed", speed: Number(b.dataset.spd) });
    });
    $$(".rp-seek").forEach((b) => {
      b.onclick = () => apiPost("/api/control", { action: "seek", time: b.dataset.seek });
    });

    // Right Watchlist & Far-Right Rail
    $("#btn-wl-add").onclick = () => openSearchModal("add_watchlist");

    $$("#right-rail .rail-icon[data-pane]").forEach((b) => {
      b.onclick = () => {
        const p = b.dataset.pane;
        const rs = $("#right-sidebar");
        if (state.activePane === p && !state.sidebarCollapsed) {
          state.sidebarCollapsed = true;
          rs.classList.add("collapsed");
          b.classList.remove("active");
          return;
        }
        switchInspectorPane(p);
      };
    });

    $$("#right-rail .rail-icon[data-hub]").forEach((b) => {
      b.onclick = () => openSubPageTab(b.dataset.hub);
    });

    // AI Drawer Controls
    $$(".ai-q-chip").forEach((b) => {
      b.onclick = () => sendSymbolAIChat(b.dataset.aiq);
    });
    $("#ai-chat-send").onclick = () => {
      const inp = $("#ai-chat-input");
      sendSymbolAIChat(inp.value);
      inp.value = "";
    };
    $("#ai-chat-input").onkeydown = (e) => {
      if (e.key === "Enter") $("#ai-chat-send").click();
    };

    // Inspector Alerts & Memo
    $("#btn-insp-new-alert").onclick = () => openCustomAlertModal();
    $("#btn-insp-ack-all").onclick = async () => {
      await apiPost("/api/alerts/ack", {});
    };
    $$("#insp-alerts [data-alsub]").forEach((b) => {
      b.onclick = () => {
        state.alertSubTab = b.dataset.alsub;
        $$("#insp-alerts [data-alsub]").forEach((x) => x.classList.toggle("active", x === b));
        renderInspectorAlerts();
      };
    });

    $("#memo-save-btn").onclick = async () => {
      const res = await apiPost("/api/notes", {
        code: state.selectedCode,
        note: $("#memo-text").value,
        target_price_high: Number($("#memo-hi").value || 0),
        target_price_low: Number($("#memo-lo").value || 0),
        watch_ma5: $("#memo-ma5").checked,
      });
      if (res.ok) {
        const ov = state.overviewCache.get(state.selectedCode);
        if (ov) ov.note = res.note;
        $("#memo-save-msg").textContent = "✓ 已保存监控价位与观察笔记";
        if (state.primaryChart) state.primaryChart.setAlertLines(extractAlertLinesForCode(state.selectedCode));
      }
    };

    // Resizers
    const vRes = $("#sidebar-v-resizer");
    const rSide = $("#right-sidebar");
    vRes.onmousedown = (e) => {
      e.preventDefault();
      vRes.classList.add("dragging");
      const startX = e.clientX;
      const startW = rSide.clientWidth;
      const onMove = (ev) => {
        const nw = Math.max(260, Math.min(520, startW - (ev.clientX - startX)));
        rSide.style.width = `${nw}px`;
      };
      const onUp = () => {
        vRes.classList.remove("dragging");
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    };

    const hRes = $("#wl-h-resizer");
    const wlSec = $("#wl-section");
    hRes.onmousedown = (e) => {
      e.preventDefault();
      hRes.classList.add("dragging");
      const startY = e.clientY;
      const startH = wlSec.clientHeight;
      const onMove = (ev) => {
        const nh = Math.max(130, Math.min(rSide.clientHeight - 190, startH + (ev.clientY - startY)));
        wlSec.style.height = `${nh}px`;
        wlSec.style.flex = "none";
      };
      const onUp = () => {
        hRes.classList.remove("dragging");
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    };

    // Modals
    $("#sym-search-close").onclick = () => $("#search-modal").classList.add("hidden");
    $("#search-modal").onclick = (e) => {
      if (e.target.id === "search-modal") $("#search-modal").classList.add("hidden");
    };
    let searchTimer = null;
    $("#sym-search-input").oninput = (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => refreshSearchResults(e.target.value.trim()), 120);
    };
    $$("#search-cat-pills [data-scat]").forEach((b) => {
      b.onclick = () => {
        state.searchCat = b.dataset.scat;
        $$("#search-cat-pills [data-scat]").forEach((x) => x.classList.toggle("active", x === b));
        refreshSearchResults($("#sym-search-input").value.trim());
      };
    });

    $("#ca-preset").onchange = renderAlertModalFields;
    $("#ca-close").onclick = () => $("#custom-alert-modal").classList.add("hidden");
    $("#ca-cancel").onclick = () => $("#custom-alert-modal").classList.add("hidden");
    $("#ca-save").onclick = saveCustomAlertRule;

    $("#ai-cfg-close").onclick = closeOAuthPoolModal;
    $("#ai-cfg-cancel").onclick = closeOAuthPoolModal;
    $("#ai-cfg-modal").onclick = (e) => {
      if (e.target.id === "ai-cfg-modal") closeOAuthPoolModal();
    };

    $$("#pool-tabs-bar .pool-tab-btn").forEach((b) => {
      b.onclick = () => switchPoolModalTab(b.dataset.ptab);
    });

    $("#pool-btn-refresh-all").onclick = async () => {
      setPoolFeedback("⏳ 正在同步所有账号的 5小时/周度 剩余额度...");
      const res = await apiPost("/api/ai/pool/account", { action: "refresh_quota", id: "ALL" });
      if (res.ok && res.pool) {
        renderOAuthPoolUI(res.pool);
        if (res.llm) syncTopPoolBadge(res.llm);
        setPoolFeedback("✓ 全池账号额度同步完成");
      } else {
        setPoolFeedback(res.error || "刷新额度失败", true);
      }
    };

    $("#pool-btn-test-all").onclick = async () => {
      setPoolFeedback("⏳ 正在按当前均衡策略对号池发起连通性自检...");
      const res = await apiPost("/api/ai/pool/account", { action: "test", id: "POOL" });
      if (res.ok) {
        if (res.pool) renderOAuthPoolUI(res.pool);
        setPoolFeedback(`✓ 号池连通自检通过 (${res.latency_ms}ms): ${res.reply}`);
      } else {
        setPoolFeedback(`✕ 自检异常: ${res.error}`, true);
      }
    };

    const startPkceFlow = async (openWindow) => {
      const res = await apiPost("/api/ai/oauth/start", {
        kind: "pkce",
        label: $("#oauth-acct-label").value.trim(),
        owner: $("#oauth-acct-owner").value.trim(),
        force_login: $("#oauth-force-login").checked,
      });
      if (!res.ok) {
        setPoolFeedback(res.error || "生成授权链接失败", true);
        return;
      }
      latestOAuthState = res.session.state;
      const url = res.session.auth_url;
      const hint = $("#oauth-pkce-status");
      hint.classList.remove("hidden");
      hint.innerHTML = res.session.loopback_listening
        ? `🟢 <b>授权会话已就绪</b>：本机浏览将通过 1455 端口自动入池；若您在<b>异地公网电脑</b>登录，同意授权后请复制浏览器顶部的 <code>http://localhost:1455/auth/callback?code=...</code> 粘贴到下方输入框即可！`
        : `🟢 <b>授权链接已生成</b>：完成登录后，请复制跳转地址栏中的 <code>http://localhost:1455/auth/callback?code=...</code> 粘贴到下方输入框完成入池。`;

      if (openWindow) {
        window.open(url, "_blank", "noopener");
      } else {
        try {
          await navigator.clipboard.writeText(url);
          setPoolFeedback("✓ 专属 OAuth 授权链接已复制到剪贴板！可发给队友登录并把回调 URL 贴回下方");
        } catch (_) {
          $("#oauth-cb-url").value = url;
          setPoolFeedback("请手动复制下方框内的授权链接发给队友");
        }
      }
    };

    $("#btn-oauth-open").onclick = () => startPkceFlow(true);
    $("#btn-oauth-copy").onclick = () => startPkceFlow(false);

    $("#btn-oauth-submit-cb").onclick = async () => {
      const cbVal = $("#oauth-cb-url").value.trim();
      if (!cbVal) {
        setPoolFeedback("请先粘贴浏览器跳转后的 localhost:1455/auth/callback?code=... 完整地址", true);
        return;
      }
      setPoolFeedback("⏳ 正在向 OpenAI 兑换 OAuth 令牌并拉取订阅额度...");
      const res = await apiPost("/api/ai/oauth/callback", {
        callback_url: cbVal,
        state: latestOAuthState,
        label: $("#oauth-acct-label").value.trim(),
        owner: $("#oauth-acct-owner").value.trim(),
      });
      if (!res.ok) {
        setPoolFeedback(`✕ 入池失败: ${res.error}`, true);
        return;
      }
      $("#oauth-cb-url").value = "";
      $("#oauth-acct-label").value = "";
      $("#oauth-pkce-status").classList.add("hidden");
      if (res.pool) {
        lastKnownAcctIds = new Set((res.pool.accounts || []).map((a) => a.id));
        renderOAuthPoolUI(res.pool);
      }
      if (res.llm) syncTopPoolBadge(res.llm);
      switchPoolModalTab("accounts");
      setPoolFeedback(`🎉 账号「${res.account?.label}」(${res.account?.plan_type}) 已成功加入共享号池！`);
      pushToast("✨ ChatGPT 账号入池成功", `${res.account?.label} (${res.account?.plan_type}) 已就绪并参与额度负载均衡`);
    };

    $("#btn-oauth-device").onclick = async () => {
      setPoolFeedback("⏳ 正在向 OpenAI 申请 8 位设备验证码...");
      const res = await apiPost("/api/ai/oauth/start", {
        kind: "device",
        label: $("#oauth-acct-label").value.trim(),
        owner: $("#oauth-acct-owner").value.trim(),
      });
      if (!res.ok) {
        setPoolFeedback(res.error || "获取设备码失败", true);
        return;
      }
      const s = res.session;
      const box = $("#oauth-device-box");
      box.classList.remove("hidden");
      box.innerHTML = `
        <div class="muted" style="font-size:11px;">请在任意手机或电脑打开验证页并输入以下验证码：</div>
        <div class="device-code-hero">${esc(s.user_code)}</div>
        <div style="display:flex;justify-content:center;gap:6px;margin-top:6px;">
          <a href="${esc(s.verify_url)}" target="_blank" rel="noopener" class="tv-btn primary xs" style="text-decoration:none;">🔗 打开验证页 (${esc(s.verify_url.replace("https://", ""))})</a>
        </div>
        <div class="muted" style="font-size:10.5px;margin-top:5px;">后台正在自动轮询，手机点同意后将自动加入号池...</div>
      `;
      setPoolFeedback("✓ 设备验证码已生成，完成网页验证后将自动入池");
    };

    $("#btn-oauth-import").onclick = async () => {
      const raw = $("#oauth-import-txt").value.trim();
      if (!raw) {
        setPoolFeedback("请粘贴 auth.json 内容或 Refresh Token", true);
        return;
      }
      setPoolFeedback("⏳ 正在验证并刷新导入的凭证...");
      const res = await apiPost("/api/ai/oauth/import", {
        payload: raw,
        label: $("#oauth-acct-label").value.trim(),
        owner: $("#oauth-acct-owner").value.trim(),
      });
      if (!res.ok) {
        setPoolFeedback(`✕ 导入失败: ${res.error}`, true);
        return;
      }
      $("#oauth-import-txt").value = "";
      if (res.pool) {
        lastKnownAcctIds = new Set((res.pool.accounts || []).map((a) => a.id));
        renderOAuthPoolUI(res.pool);
      }
      if (res.llm) syncTopPoolBadge(res.llm);
      switchPoolModalTab("accounts");
      setPoolFeedback(`🎉 凭证导入成功：「${res.account?.label}」(${res.account?.plan_type}) 已加入共享号池`);
    };

    $("#ai-cfg-save").onclick = async () => {
      const res = await apiPost("/api/ai/config", {
        base_url: $("#cfg-base-url").value.trim(),
        model: $("#cfg-model").value.trim(),
        api_key: $("#cfg-api-key").value.trim(),
        provider_mode: $("#cfg-provider-mode").value,
        pool_strategy: $("#cfg-pool-strategy").value,
        pool_model: $("#cfg-pool-model").value,
      });
      if (res.llm) syncTopPoolBadge(res.llm);
      closeOAuthPoolModal();
      pushToast("路由策略已保存", "共享 ChatGPT OAuth 号池与备用模型路由规则已即时生效");
    };

    // Global Keyboard Shortcuts
    window.addEventListener("keydown", (e) => {
      const tag = (e.target?.tagName || "").toUpperCase();
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (e.key === "Escape") {
        closeAllPopovers();
        $("#search-modal").classList.add("hidden");
        $("#custom-alert-modal").classList.add("hidden");
        closeOAuthPoolModal();
        if (state.primaryChart) {
          state.primaryChart.setTool("crosshair");
          $$("#sc-draw-rail .draw-btn[data-tool]").forEach((b) => b.classList.toggle("active", b.dataset.tool === "crosshair"));
        }
        return;
      }
      if (inInput) return;
      if (e.key === "/") {
        e.preventDefault();
        openSearchModal("select");
      } else if (e.altKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        openCustomAlertModal();
      }
    });
  }

  /* ========================================================================
     9. INITIALIZE TERMINAL
     ======================================================================== */
  async function boot() {
    const qs = new URLSearchParams(window.location.search);
    if (qs.get("code")) state.selectedCode = qs.get("code").toUpperCase();
    if (qs.get("skin") && window.CHART_SKINS?.[qs.get("skin")]) state.skinId = qs.get("skin");
    if (qs.get("layout") && LAYOUT_META[qs.get("layout")]) {
      state.tabs[0].layout = qs.get("layout");
      state.tabs[0].code = state.selectedCode;
    }
    if (qs.get("tab")) {
      const tp = qs.get("tab");
      if (tp === "newtab") {
        state.activeTabId = "tab_2";
      } else if (tp !== "superchart") {
        const t3 = { id: "tab_url", type: tp, code: state.selectedCode, subTab: qs.get("sub") || "overview" };
        state.tabs.push(t3);
        state.activeTabId = "tab_url";
      }
    }

    applyPolarityUI();
    buildStaticMenus();
    bindEvents();

    try {
      const initSnap = await apiGet(`/api/state?code=${encodeURIComponent(state.selectedCode)}`);
      (initSnap.alerts || []).forEach((a) => state.seenAlertIds.add(a.id));
      applySnapshot(initSnap);
    } catch (_) {}

    await Promise.all([loadRightStockDetails(state.selectedCode), activateTab(state.activeTabId)]);
    if (qs.get("pool") === "1") {
      await openOAuthPoolModal(qs.get("ptab") || null);
    }
    window.__QT_BOOT_READY = true;
    startSSE();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
