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
    anomalies: "个股异动",
    portfolio: "当前持仓",
    alert_studio: "报警积木",
    yield_curve: "收益率曲线",
    market: "市场总览",
    view_editor: "视图编辑",
    settings: "系统设置",
  };

  const VIEW_MODULES_CATALOG = [
    { key: "chart_kline", label: "K线主图", shortLabel: "K线", icon: "📈", color: "#2962ff", category: "chart", tag: "主画布", isChart: true, defaultTf: "D", desc: "专业交互式K线主图，支持均线/布林/画线/AI框选与多图同步回放" },
    { key: "chart_intraday", label: "分时走势图", shortLabel: "分时", icon: "⚡", color: "#06b6d4", category: "chart", tag: "回放推荐", isChart: true, defaultTf: "1m", desc: "1分钟分时走势与均价线，适合与日线并排做逐笔同频回放" },
    { key: "chart_mtf", label: "分钟周期K线", shortLabel: "15分", icon: "🔀", color: "#8b5cf6", category: "chart", tag: "多周期", isChart: true, defaultTf: "15m", desc: "15分/30分/60分短周期K线，多周期共振复盘" },
    { key: "sector_heatmap", label: "板块热力图", shortLabel: "热力", icon: "🧭", color: "#10b981", category: "chart", tag: "全市场", isChart: false, desc: "实时全市场行业板块涨跌热力树图" },
    { key: "watchlist", label: "自选股列表", shortLabel: "自选", icon: "⭐", color: "#f59e0b", category: "market", tag: "侧边/画布", isChart: false, desc: "支持多维筛选、可定制表头列与排序的自选股监控表" },
    { key: "orderbook", label: "东财十档盘口", shortLabel: "盘口", icon: "📊", color: "#ef4444", category: "market", tag: "L2十档", isChart: false, desc: "东方财富风格五/十档买卖盘、委比、内外盘与实时指标" },
    { key: "tape", label: "实时逐笔成交", shortLabel: "逐笔", icon: "⚡", color: "#f97316", category: "market", tag: "分笔明细", isChart: false, desc: "高频逐笔成交流水与大单方向高亮" },
    { key: "ticker_strip", label: "大盘指数快讯条", shortLabel: "指数", icon: "📡", color: "#3b82f6", category: "market", tag: "顶部推荐", isChart: false, desc: "上证/深证/创业板/科创50/沪深300指数行情与涨跌家数情绪" },
    { key: "replay_console", label: "多视图回放控制台", shortLabel: "回放", icon: "⏪", color: "#2962ff", category: "replay", tag: "底部推荐", isChart: false, desc: "逐笔与K线剪断回放控制、进度条拖动、视图切换与多屏联动回放" },
    { key: "anomalies", label: "异动与警报雷达", shortLabel: "异动", icon: "🚨", color: "#ec4899", category: "replay", tag: "大单/异动", isChart: false, desc: "实时捕获盘中大买单、大卖单、快速拉升与自定义警报触发" },
    { key: "news", label: "公告与实时快讯", shortLabel: "快讯", icon: "📰", color: "#14b8a6", category: "replay", tag: "实时资讯", isChart: false, desc: "公司官方公告与市场催化快讯流" },
    { key: "breadth", label: "市场情绪与涨跌", shortLabel: "情绪", icon: "🌡️", color: "#eab308", category: "replay", tag: "涨跌分布", isChart: false, desc: "全市场涨跌家数、涨停跌停统计与领涨行业排行" },
    { key: "ai_chat", label: "AI 投研助手", shortLabel: "AI", icon: "✨", color: "#a855f7", category: "research", tag: "段落复盘", isChart: false, desc: "K线段落框选AI问诊与四维投研对话" },
    { key: "full_details", label: "个股F10详情", shortLabel: "F10", icon: "📑", color: "#6366f1", category: "research", tag: "基本面", isChart: false, desc: "财务摘要、估值指标、季节性与机构评级面板" },
    { key: "memo", label: "交易计划与笔记", shortLabel: "笔记", icon: "📝", color: "#64748b", category: "research", tag: "计划备忘", isChart: false, desc: "个股目标止盈价、防守价位线与复盘笔记" },
  ];

  const BUILTIN_CUSTOM_VIEWS = [
    {
      id: "cv_default",
      name: "标准三栏看盘",
      shortName: "标准看盘",
      desc: "左侧自选 + 右侧极简盘口资金 + 主图单屏（无持久化底部条）",
      builtin: true,
      docks: { top: [], bottom: [], left: ["watchlist"], right: ["orderbook"] },
      center: { grid: "1x1", panes: [{ id: "p0", module: "chart_kline", code: "FOLLOW", tf: "D" }] },
    },
    {
      id: "cv_replay_dual",
      name: "双图同频回放 (日线+分时)",
      shortName: "双图回放",
      desc: "主画布左右并排日线K线与1分钟分时图，同步响应回放时钟与K线剪断",
      builtin: true,
      docks: { top: [], bottom: [], left: ["watchlist"], right: ["orderbook"] },
      center: {
        grid: "1x2",
        panes: [
          { id: "p0", module: "chart_kline", code: "FOLLOW", tf: "D" },
          { id: "p1", module: "chart_intraday", code: "FOLLOW", tf: "1m" },
        ],
      },
    },
    {
      id: "cv_replay_quad",
      name: "2×2 多标的联播回放",
      shortName: "2×2联播",
      desc: "四图同步回放：主标的分时 + 主标的日线 + 沪深300分时 + 贵州茅台分时",
      builtin: true,
      docks: { top: [], bottom: [], left: ["watchlist"], right: ["orderbook"] },
      center: {
        grid: "2x2",
        panes: [
          { id: "p0", module: "chart_intraday", code: "FOLLOW", tf: "1m" },
          { id: "p1", module: "chart_kline", code: "FOLLOW", tf: "D" },
          { id: "p2", module: "chart_intraday", code: "000300.SH", tf: "1m" },
          { id: "p3", module: "chart_intraday", code: "600519.SH", tf: "1m" },
        ],
      },
    },
    {
      id: "cv_short_tape",
      name: "短线盘口复盘 (主图+逐笔+异动)",
      shortName: "盘口复盘",
      desc: "1+2 网格主图分时搭配实时逐笔成交与异动雷达，专为盯盘复盘设计",
      builtin: true,
      docks: { top: [], bottom: [], left: ["watchlist"], right: ["orderbook"] },
      center: {
        grid: "1plus2",
        panes: [
          { id: "p0", module: "chart_intraday", code: "FOLLOW", tf: "1m" },
          { id: "p1", module: "tape", code: "FOLLOW", tf: "1m" },
          { id: "p2", module: "anomalies", code: "FOLLOW", tf: "1m" },
        ],
      },
    },
  ];

  const BUILTIN_VIEW_IDS = new Set(BUILTIN_CUSTOM_VIEWS.map((v) => v.id));

  function loadStoredCustomViews() {
    try {
      const arr = JSON.parse(localStorage.getItem("qt_custom_views_v1") || "[]");
      return Array.isArray(arr)
        ? arr.filter((v) => v && v.id && !BUILTIN_VIEW_IDS.has(v.id) && v.center && v.docks)
        : [];
    } catch (_) {
      return [];
    }
  }

  function saveStoredCustomViews(list) {
    try {
      localStorage.setItem("qt_custom_views_v1", JSON.stringify(list || []));
    } catch (_) {}
  }

  const SHORTLIST_CATALOG = [
    { key: "date", label: "日期 / 时间", desc: "K线时间戳与星期" },
    { key: "open", label: "开盘价", desc: "本周期开盘价（相对前收着色）" },
    { key: "high", label: "最高价", desc: "本周期最高价" },
    { key: "low", label: "最低价", desc: "本周期最低价" },
    { key: "close", label: "收盘价", desc: "本周期收盘价/最新价" },
    { key: "change", label: "涨跌额", desc: "较前一根收盘价的涨跌点数" },
    { key: "change_pct", label: "涨跌幅 (%)", desc: "较前一根收盘价的涨跌百分比" },
    { key: "volume", label: "成交量", desc: "成交手数（万手/亿手）" },
    { key: "amount", label: "成交额", desc: "成交金额（万元/亿元）" },
    { key: "amplitude", label: "振幅 (%)", desc: "(最高 - 最低) / 前收" },
    { key: "turnover", label: "换手率 (%)", desc: "成交量占自由流通股比例" },
    { key: "vwap", label: "均价 (VWAP)", desc: "成交额 / 成交量估算均价" },
    { key: "body_pct", label: "实体涨幅 (%)", desc: "(收盘 - 开盘) / 开盘" },
    { key: "open_pct", label: "开盘涨幅 (%)", desc: "(开盘 - 前收) / 前收" },
    { key: "vol_ratio", label: "量比 (5日)", desc: "当前量对比近5根K线均量" },
    { key: "ma5", label: "MA5 均线", desc: "5周期移动平均价" },
    { key: "ma10", label: "MA10 均线", desc: "10周期移动平均价" },
    { key: "ma20", label: "MA20 均线", desc: "20周期移动平均价" },
    { key: "boll", label: "BOLL 中轨", desc: "布林带20周期中轨参考价" },
  ];

  const DEFAULT_SHORTLIST_FIELDS = [
    "date",
    "open",
    "high",
    "low",
    "close",
    "change",
    "change_pct",
    "volume",
    "amount",
    "amplitude",
    "turnover",
  ];

  const WATCHLIST_COLUMNS_CATALOG = [
    { key: "latest", label: "最新价", desc: "实时成交价/收盘价", minW: 48 },
    { key: "change", label: "涨跌", desc: "较昨收涨跌额", minW: 42 },
    { key: "change_pct", label: "涨跌%", desc: "当日涨跌幅百分比", minW: 48 },
    { key: "industry", label: "板块", desc: "所属一级行业/市场板块", minW: 54 },
    { key: "turnover_ratio", label: "换手%", desc: "当日换手率百分比", minW: 46 },
    { key: "vol_ratio", label: "量比", desc: "实时量比（对比5日均量）", minW: 40 },
    { key: "amount", label: "成交额", desc: "当日累计成交金额", minW: 52 },
    { key: "amplitude_pct", label: "振幅%", desc: "当日最高最低振幅", minW: 46 },
    { key: "market_cap_yi", label: "总市值", desc: "总市值（亿元）", minW: 54 },
    { key: "pe_ttm", label: "PE(动)", desc: "滚动市盈率 PE-TTM", minW: 46 },
    { key: "pb_mrq", label: "PB", desc: "市净率 PB-MRQ", minW: 38 },
    { key: "roe_ttm", label: "ROE%", desc: "净资产收益率", minW: 46 },
  ];

  const DEFAULT_WATCHLIST_COLUMNS = ["latest", "change", "change_pct"];

  const TF_CYCLE_ORDER = ["1m", "5m", "15m", "30m", "60m", "D", "W", "M", "Y"];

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
    themeMode: savedPrefs.themeMode || "dark", // dark | light
    lastDarkSkinId:
      savedPrefs.lastDarkSkinId ||
      (savedPrefs.skinId && savedPrefs.skinId !== "paper_light" ? savedPrefs.skinId : "tv_obsidian"),
    density: savedPrefs.density || "standard", // standard | compact
    polarity: savedPrefs.polarity || "cn", // cn (红涨绿跌) | intl (绿涨红跌)
    skinId: savedPrefs.skinId || (savedPrefs.themeMode === "light" ? "paper_light" : "tv_obsidian"),
    chartType: savedPrefs.chartType || "candles",
    indicators: Object.assign(
      { ma5: true, ma10: true, ma20: true, ma60: false, boll: true, vol: true, macd: false, rsi: false },
      savedPrefs.indicators || {}
    ),
    indicatorConfig: null,
    compareActive: false,
    compareCache: null,
    scaleMode: "normal", // normal | pct | log

    // Layout & Orderbook Preferences
    watchlistPosition: savedPrefs.watchlistPosition || "left", // left (default) | right
    watchlistColumns: Array.isArray(savedPrefs.watchlistColumns) && savedPrefs.watchlistColumns.length
      ? savedPrefs.watchlistColumns.slice()
      : DEFAULT_WATCHLIST_COLUMNS.slice(),
    leftCollapsed: Boolean(savedPrefs.leftCollapsed),
    leftWidth: Number(savedPrefs.leftWidth || 256),
    rightWidth: Number(savedPrefs.rightWidthV2 || 324),
    rightDefaultMode: savedPrefs.rightDefaultMode || "eastmoney", // eastmoney | full_details
    orderbookLevels: Number(savedPrefs.orderbookLevels || 5),
    toastsEnabled: savedPrefs.toastsEnabled !== false,

    // Custom Views, 4-Edge Positional Collapsible Docks & Multi-View Replay
    customViews: loadStoredCustomViews(),
    activeViewId: savedPrefs.activeViewId || "cv_default",
    dockCollapsed: Object.assign(
      { top: false, bottom: false, left: Boolean(savedPrefs.leftCollapsed), right: false },
      savedPrefs.dockCollapsed || {}
    ),
    dockSizes: Object.assign(
      { top: 32, bottom: 36, left: Number(savedPrefs.leftWidth || 256), right: Number(savedPrefs.rightWidthV2 || 324) },
      savedPrefs.dockSizes || {},
      { right: Number(savedPrefs.rightWidthV2 || 324) }
    ),
    dockActiveTab: { top: 0, bottom: 0, left: 0, right: 0 },
    dockModuleHooks: [],
    centerModuleHooks: [],
    focusedChart: null,
    barCutTime: "",
    lastIntradayReloadTs: 0,
    lastReplayFrameIdx: -1,
    wlFilter: {
      text: "",
      board: "ALL",
      industry: "ALL",
      pct: "ALL",
      metric: "ALL",
      sortBy: "",
      sortDir: "desc",
    },
    wlFilterDrawerOpen: false,

    // Keyboard Flow & Multi-Screen Preferences
    keyboard: Object.assign(
      { upDownMode: "zoom", wizardEnabled: true, captureF5: true, multiScreenRoute: true },
      savedPrefs.keyboard || {}
    ),
    lastFocusArea: "chart", // chart | watchlist

    // Draggable A-Share K-Line Shortlist Float Window (Full Viewport Position: Fixed)
    shortlist: {
      enabled: savedPrefs.shortlist?.enabled !== false,
      compact: Boolean(savedPrefs.shortlist?.compact),
      opacity: Number(savedPrefs.shortlist?.opacity ?? 0.88),
      pos: savedPrefs.shortlist?.pos || { x: 306, y: 205 },
      fields: Array.isArray(savedPrefs.shortlist?.fields) && savedPrefs.shortlist.fields.length
        ? savedPrefs.shortlist.fields.slice()
        : DEFAULT_SHORTLIST_FIELDS.slice(),
    },
    lastHoverBarCtx: null,

    // Browser Tabs
    tabs: [
      { id: "tab_1", type: "superchart", code: savedPrefs.selectedCode || "300033.SZ", name: "同花顺", tf: "D", layout: "view:" + (savedPrefs.activeViewId || "cv_default") },
      { id: "tab_2", type: "newtab", title: "新标签页" },
    ],
    activeTabId: "tab_1",
    tabSeq: 3,

    // Sidebars & Inspector
    collapsedGroups: new Set(),
    watchlistGroups: [],
    quoteMap: new Map(),
    overviewCache: new Map(),
    activePane: savedPrefs.rightDefaultMode === "full_details" ? "full_details" : "details", // details | full_details | ai | alerts | memo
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
    barCutSpeed: 10,
    barCutSourceChart: null,
    barCutSyncedCharts: [],
    barCutSkippedSummary: "",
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
    if (!state.toastsEnabled && level !== "CRITICAL") return;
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
    while (stack.children.length > 2) stack.lastElementChild.remove();
    setTimeout(() => el.remove(), 5500);
  }

  /* ========================================================================
     2. BROWSER-STYLE MULTI-TAB TOP BAR (像是浏览器一样的标签页)
     ======================================================================== */
  function formatTabInner(tab) {
    if (tab.type === "superchart") {
      const q = state.quoteMap.get(tab.code);
      const shortCode = (tab.code || "").split(".")[0];
      let layLbl = LAYOUT_META[tab.layout]?.badge || "1×1";
      if (String(tab.layout || "").startsWith("view:")) {
        const cv = getViewById(tab.layout.slice(5));
        layLbl = cv ? cv.shortName || cv.center?.grid || "自定义" : "自定义";
      }
      if (q && q.latest) {
        const pct = Number(q.change_pct || 0);
        const cls = pct > 0 ? "up" : pct < 0 ? "dn" : "muted";
        const arrow = pct > 0 ? "▲" : pct < 0 ? "▼" : "•";
        return `
          <span class="b-tab-dot" style="background:${pct >= 0 ? "var(--up)" : "var(--dn)"};"></span>
          <span class="b-tab-title">
            <b class="num b-tab-code">${esc(shortCode)}</b>
            <span class="num ${cls}">${arrow} ${Number(q.latest).toFixed(2)} ${pct > 0 ? "+" : ""}${pct.toFixed(2)}%</span>
          </span>
        `;
      }
      return `
        <span class="b-tab-dot"></span>
        <span class="b-tab-title"><b class="b-tab-code">${esc(tab.name || shortCode)}</b></span>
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
    const pePop = $("#qt-pe-popover");
    if (pePop) pePop.classList.add("hidden");
    state.activeTabId = tid;
    renderBrowserTabs();

    // New Tab (快捷导航/当前持仓/报警积木/视图编辑), standalone View Editor, and Alert Studio cover 100% fullscreen below #top-chrome
    const isCoverFullscreen = tab.type === "newtab" || tab.type === "view_editor" || tab.type === "alert_studio";
    const isChartStage = tab.type === "superchart";
    document.body.classList.toggle("is-newtab-cover", isCoverFullscreen);
    document.body.classList.toggle("is-chart-stage", isChartStage);

    const scView = $("#view-superchart");
    const hubView = $("#view-hub-host");

    if (isChartStage) {
      hubView.classList.remove("active");
      scView.classList.remove("active");
      void scView.offsetWidth;
      scView.classList.add("active");
      if (tab.code && tab.code !== state.selectedCode) {
        await selectSymbol(tab.code, { skipStageReload: true });
      }
      syncSuperchartToolbar(tab);
      await mountSuperchartLayout(tab);
      applyShortlistWindowUI();
      resizeAllActiveChartsSoon();
      scheduleToolbarOverflowUpdate();
    } else {
      destroyActiveCharts();
      scView.classList.remove("active");
      hubView.classList.remove("active");
      void hubView.offsetWidth;
      hubView.classList.add("active");
      applyShortlistWindowUI();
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
      layout: layoutOverride || `view:${state.activeViewId}`,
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

  function buildViewEditorCtx(editViewId = null) {
    const initView = editViewId ? getViewById(editViewId) : null;
    return {
      moduleCatalog: VIEW_MODULES_CATALOG,
      initialView: initView,
      getViews: () => getAllViews(),
      getActiveViewId: () => state.activeViewId,
      getActiveView: () => getActiveView(),
      getSymbolOptions: () => {
        const out = [];
        state.quoteMap.forEach((q, code) => out.push({ code, name: q.name || code }));
        return out;
      },
      onSaveView: (viewObj) => saveCustomView(viewObj),
      onDeleteView: (vid) => deleteCustomView(vid),
      onApplyView: (viewObj, opts = {}) => applyCustomView(viewObj, opts),
      onOpenSplitView: (vid) => openSplitScreenClone(vid),
      onToggleWideCanvas: () => {
        if (document.body.classList.contains("is-newtab-cover")) {
          pushToast("⛶ 已处于全屏宽画布模式", "当前视图编辑器已占满全屏空间");
          return;
        }
        const bothCollapsed = state.dockCollapsed.left && state.dockCollapsed.right;
        state.dockCollapsed.left = !bothCollapsed;
        state.dockCollapsed.right = !bothCollapsed;
        state.leftCollapsed = state.dockCollapsed.left;
        state.sidebarCollapsed = state.dockCollapsed.right;
        savePrefs({ dockCollapsed: state.dockCollapsed, leftCollapsed: state.leftCollapsed });
        applyPositionalDocks();
      },
    };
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
        await window.QTViews.renderNewTabHub(host, {
          ...cbs,
          activeTab: tab.subTab || "hub",
          selectedCode: state.selectedCode,
          selectedName: state.selectedName,
          onNewTabSection: (sec) => {
            tab.subTab = sec;
          },
          getServerSnapshot: () => state.serverSnapshot,
          onRulesChanged: async () => {
            const r = await apiGet("/api/custom-alerts");
            if (state.serverSnapshot) state.serverSnapshot.custom_alerts = r.rules;
            renderInspectorAlerts();
            if (state.primaryChart) state.primaryChart.setAlertLines(extractAlertLinesForCode(state.selectedCode));
          },
          openAlertStudio: (rid) => openAlertStudioTab(rid),
          openViewEditor: (vid) => openViewEditorTab(vid),
          viewEditorCtx: buildViewEditorCtx(null),
          openOAuthPool: () => openOAuthPoolModal(),
          pushToast: (t, m, c, lv) => pushToast(t, m, c, lv),
        });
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
      case "anomalies":
        await window.QTViews.renderAnomaliesPage(host, {
          ...cbs,
          selectedCode: state.selectedCode,
          selectedName: state.selectedName,
          getServerSnapshot: () => state.serverSnapshot,
          getWatchlistCodes: () => {
            const set = new Set();
            (state.watchlistGroups || []).forEach((g) => (g.items || []).forEach((it) => set.add(it.code)));
            return set;
          },
          openAlertModal: () => openCustomAlertModal(),
          openAlertStudio: (rid) => openAlertStudioTab(rid),
          onAckAll: async () => {
            await apiPost("/api/alerts/ack", {});
          },
        });
        break;
      case "portfolio":
        await window.QTViews.renderPortfolioPage(host, {
          ...cbs,
          openOAuthPool: () => openOAuthPoolModal(),
          pushToast: (t, m, c, lv) => pushToast(t, m, c, lv),
        });
        break;
      case "alert_studio":
        await window.QTViews.renderAlertStudioPage(host, {
          ...cbs,
          editRuleId: tab.editRuleId || null,
          selectedCode: state.selectedCode,
          selectedName: state.selectedName,
          getServerSnapshot: () => state.serverSnapshot,
          onRulesChanged: async () => {
            const r = await apiGet("/api/custom-alerts");
            if (state.serverSnapshot) state.serverSnapshot.custom_alerts = r.rules;
            renderInspectorAlerts();
            if (state.primaryChart) state.primaryChart.setAlertLines(extractAlertLinesForCode(state.selectedCode));
          },
          pushToast: (t, m, c, lv) => pushToast(t, m, c, lv),
        });
        break;
      case "yield_curve":
        await window.QTViews.renderYieldCurvePage(host);
        break;
      case "market":
        await window.QTViews.renderMarketOverviewPage(host, cbs);
        break;
      case "view_editor": {
        window.QTViews.renderViewEditorPage(host, buildViewEditorCtx(tab.editViewId || null));
        break;
      }
      case "settings":
        await window.QTViews.renderSettingsPage(host, {
          section: tab.subTab || "all",
          onSectionChange: (sec) => {
            tab.subTab = sec;
          },
          openViewEditor: () => openViewEditorTab(null),
          getConfig: () => ({
            themeMode: state.themeMode,
            polarity: state.polarity,
            density: state.density,
            skinId: state.skinId,
            chartType: state.chartType,
            indicators: state.indicators,
            watchlistPosition: state.watchlistPosition,
            watchlistColumns: state.watchlistColumns,
            leftCollapsed: state.leftCollapsed,
            rightDefaultMode: state.rightDefaultMode,
            orderbookLevels: state.orderbookLevels,
            toastsEnabled: state.toastsEnabled,
            keyboard: state.keyboard,
            sound: state.sound,
            shortlist: state.shortlist,
          }),
          shortlistCatalog: SHORTLIST_CATALOG,
          watchlistColumnsCatalog: WATCHLIST_COLUMNS_CATALOG,
          soundPacks: SOUND_PACKS,
          renderShortlistPreviewHtml: () => buildShortlistItemsHtml(state.lastHoverBarCtx || getSampleShortlistCtx()),
          updateConfig: (patch) => applySettingsPatch(patch),
          updateShortlist: (patch) => applyShortlistPatch(patch),
          updateKeyboard: (patch) => applyKeyboardPatch(patch),
          updateSound: (patch, testPlay = false) => {
            Object.assign(state.sound, patch);
            savePrefs({ sound: state.sound });
            broadcastPrefsSync();
            if (testPlay) playAlertSound(false);
          },
          openOAuthPool: () => openOAuthPoolModal(),
          onLLMUpdated: (llm) => syncTopPoolBadge(llm),
          resetAll: () => resetAllPreferences(),
        });
        break;
      default:
        await window.QTViews.renderNewTabHub(host, {
          ...cbs,
          activeTab: "hub",
          selectedCode: state.selectedCode,
          selectedName: state.selectedName,
          openAlertStudio: (rid) => openAlertStudioTab(rid),
          openViewEditor: (vid) => openViewEditorTab(vid),
          viewEditorCtx: buildViewEditorCtx(null),
          openOAuthPool: () => openOAuthPoolModal(),
          pushToast: (t, m, c, lv) => pushToast(t, m, c, lv),
        });
    }
  }

  function openSettingsTab(section = "all") {
    openSubPageTab("settings", state.selectedCode, section);
  }

  function openViewEditorTab(editViewId = null) {
    const existing = state.tabs.find((t) => t.type === "view_editor");
    if (existing) {
      existing.editViewId = editViewId || null;
      activateTab(existing.id);
      return;
    }
    createTab({
      type: "view_editor",
      title: "视图编辑",
      editViewId: editViewId || null,
    });
  }

  function openAlertStudioTab(editRuleId = null) {
    const existing = state.tabs.find((t) => t.type === "alert_studio");
    if (existing) {
      existing.editRuleId = editRuleId || null;
      activateTab(existing.id);
      return;
    }
    createTab({
      type: "alert_studio",
      title: "报警积木",
      editRuleId: editRuleId || null,
    });
  }

  /* ========================================================================
     2B. CUSTOM VIEWS & 4-EDGE POSITIONAL COLLAPSIBLE DOCK MANAGER
     ======================================================================== */
  function getModMeta(key) {
    return VIEW_MODULES_CATALOG.find((m) => m.key === key) || { key, label: key, shortLabel: key, icon: "📦", color: "#64748b" };
  }

  function getAllViews() {
    return [...BUILTIN_CUSTOM_VIEWS, ...(state.customViews || [])];
  }

  function getViewById(vid) {
    return getAllViews().find((v) => v.id === vid) || BUILTIN_CUSTOM_VIEWS[0];
  }

  function getActiveView() {
    return getViewById(state.activeViewId);
  }

  function saveCustomView(viewObj) {
    if (!viewObj || !viewObj.id) return;
    const list = (state.customViews || []).slice();
    const idx = list.findIndex((v) => v.id === viewObj.id);
    if (idx >= 0) list[idx] = viewObj;
    else list.unshift(viewObj);
    state.customViews = list;
    saveStoredCustomViews(list);
    renderCustomViewsPopover();
    broadcastViewsSync();
    pushToast("💾 自定义视图已保存", `「${viewObj.name}」已加入视图列表，可随时用于多视图回放`);
  }

  function deleteCustomView(vid) {
    state.customViews = (state.customViews || []).filter((v) => v.id !== vid);
    saveStoredCustomViews(state.customViews);
    if (state.activeViewId === vid) {
      state.activeViewId = "cv_default";
      savePrefs({ activeViewId: state.activeViewId });
      applyPositionalDocks();
    }
    renderCustomViewsPopover();
    broadcastViewsSync();
    pushToast("已删除自定义视图", "视图已从本地列表移除");
  }

  function applyCustomView(viewOrId, opts = {}) {
    const viewObj = typeof viewOrId === "string" ? getViewById(viewOrId) : viewOrId;
    if (!viewObj) return;
    if (!viewObj.builtin) {
      const exists = (state.customViews || []).some((v) => v.id === viewObj.id);
      if (!exists) {
        state.customViews = [viewObj, ...(state.customViews || [])];
        saveStoredCustomViews(state.customViews);
      } else {
        state.customViews = state.customViews.map((v) => (v.id === viewObj.id ? viewObj : v));
        saveStoredCustomViews(state.customViews);
      }
      broadcastViewsSync();
    }
    state.activeViewId = viewObj.id;
    savePrefs({ activeViewId: viewObj.id });

    // If entering replay explicitly and replay_console isn't docked, ensure bottom replay console or strip is visible
    if (opts.enterReplay) {
      const hasReplayConsole = ["top", "bottom", "left", "right"].some((p) => (viewObj.docks?.[p] || []).includes("replay_console"));
      if (hasReplayConsole) {
        const rpPos = ["bottom", "top", "left", "right"].find((p) => (viewObj.docks?.[p] || []).includes("replay_console"));
        if (rpPos) state.dockCollapsed[rpPos] = false;
      }
    }

    applyPositionalDocks();
    renderCustomViewsPopover();

    const layoutKey = `view:${viewObj.id}`;
    const cur = activeTab();
    if (opts.newTab) {
      createTab({
        type: "superchart",
        code: state.selectedCode,
        name: state.selectedName,
        tf: cur?.tf || "D",
        layout: layoutKey,
      });
    } else if (cur && cur.type === "superchart") {
      cur.layout = layoutKey;
      renderBrowserTabs();
      syncSuperchartToolbar(cur);
      mountSuperchartLayout(cur);
    } else {
      const existingSc = state.tabs.find((t) => t.type === "superchart");
      if (existingSc) {
        existingSc.layout = layoutKey;
        activateTab(existingSc.id);
      } else {
        createTab({
          type: "superchart",
          code: state.selectedCode,
          name: state.selectedName,
          tf: "D",
          layout: layoutKey,
        });
      }
    }
    if (opts.enterReplay) {
      pushToast(`⏪ 已进入多视图回放 · ${viewObj.name}`, "支持逐笔时间轴拖动、多图K线剪断同步回放与分屏联动");
    } else {
      pushToast(`✓ 已应用视图 · ${viewObj.name}`, "上下左右侧边栏已按位置自动配置收起/展开按钮");
    }
  }

  function renderCustomViewsPopover() {
    const box = $("#custom-view-pop-list");
    if (!box) return;
    const views = getAllViews();
    box.innerHTML = views
      .map(
        (v) => `
      <button class="layout-item ${state.activeViewId === v.id ? "active" : ""}" data-cvid="${esc(v.id)}">
        <span class="mini-tag num" style="min-width:44px;text-align:center;">${esc(v.center?.grid || "1x1")}</span>
        <div style="min-width:0;flex:1;">
          <div style="font-size:12.5px;font-weight:600;display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${v.builtin ? "⭐" : "🧩"} ${esc(v.name)}</span>
          </div>
          <div class="muted" style="font-size:10.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(v.desc || "")}</div>
        </div>
      </button>`
      )
      .join("");
    box.querySelectorAll("[data-cvid]").forEach((b) => {
      b.onclick = () => {
        closeAllPopovers();
        applyCustomView(b.dataset.cvid);
      };
    });
  }

  function broadcastViewsSync() {
    if (!msState.channel) return;
    try {
      msState.channel.postMessage({
        type: "VIEWS_SYNC",
        windowId: msState.windowId,
        customViews: state.customViews || [],
      });
    } catch (_) {}
  }

  function broadcastReplaySync(payload) {
    if (!msState.channel) return;
    try {
      msState.channel.postMessage({
        type: "REPLAY_SYNC",
        windowId: msState.windowId,
        ...payload,
      });
    } catch (_) {}
  }

  function getEffectiveDocks() {
    const v = getActiveView();
    const raw = v?.docks || { top: [], bottom: [], left: ["watchlist"], right: ["orderbook"] };
    const docks = {
      top: [...(raw.top || [])],
      bottom: [...(raw.bottom || [])],
      left: [...(raw.left || [])],
      right: [...(raw.right || [])],
    };
    // Keep compatibility with unified Settings "Watchlist Position = right" on built-in views
    if (v?.builtin && state.watchlistPosition === "right") {
      docks.left = docks.left.filter((k) => k !== "watchlist");
      if (!docks.right.includes("watchlist")) docks.right.unshift("watchlist");
    }
    return docks;
  }

  function hasActiveReplayConsole() {
    const d = getEffectiveDocks();
    const inDock = ["top", "bottom", "left", "right"].some((p) => (d[p] || []).includes("replay_console") && !state.dockCollapsed[p]);
    if (inDock) return true;
    return (state.centerModuleHooks || []).some((h) => h.type === "replay_console");
  }

  function setDockCollapsed(pos, collapsed) {
    if (!["top", "bottom", "left", "right"].includes(pos)) return;
    state.dockCollapsed[pos] = Boolean(collapsed);
    if (pos === "left") state.leftCollapsed = state.dockCollapsed.left;
    if (pos === "right") state.sidebarCollapsed = state.dockCollapsed.right;
    savePrefs({ dockCollapsed: state.dockCollapsed, leftCollapsed: state.leftCollapsed });
    applyPositionalDocks();
  }

  function toggleDockCollapsed(pos) {
    setDockCollapsed(pos, !state.dockCollapsed[pos]);
  }

  function resizeAllActiveChartsSoon() {
    requestAnimationFrame(() => {
      if (state.primaryChart) state.primaryChart.resize();
      state.subCharts.forEach((c) => c.resize());
    });
  }

  function mountDynamicModuleInto(hostEl, modKey, orientation = "vertical", hookBucket = "dock") {
    const isHoriz = orientation === "horizontal";
    const pushHook = (hook) => {
      if (hookBucket === "center") state.centerModuleHooks.push(hook);
      else state.dockModuleHooks.push(hook);
    };

    if (modKey === "ticker_strip") {
      hostEl.innerHTML = `<div class="dm-ticker-strip"></div>`;
      const strip = hostEl.querySelector(".dm-ticker-strip");
      const paint = (snap) => {
        const idxList = (snap?.indices || []).slice(0, 5);
        const sent = snap?.market_sentiment || {};
        const v = getActiveView();
        strip.innerHTML = `
          ${
            idxList.length
              ? idxList
                  .map((ix) => {
                    const p = Number(ix.change_pct || 0);
                    const cls = p > 0 ? "up" : p < 0 ? "dn" : "muted";
                    return `
                    <button class="dm-idx-chip" data-jmp="${esc(ix.code)}" title="点击切换至 ${esc(ix.name)}">
                      <span class="dm-idx-name">${esc(ix.name)}</span>
                      <span class="num ${cls}" style="font-weight:700;">${Number(ix.latest || 0).toFixed(2)}</span>
                      <span class="num ${cls}">${p > 0 ? "+" : ""}${p.toFixed(2)}%</span>
                    </button>`;
                  })
                  .join("")
              : `<span class="muted" style="font-size:11.5px;">正在加载大盘指数行情...</span>`
          }
          <div class="dm-breadth-mini num">
            <span class="up">涨 ${sent.up_count ?? "--"}</span>
            <span class="dn">跌 ${sent.down_count ?? "--"}</span>
            <span class="muted">涨停 <b class="up">${sent.limit_up_count ?? sent.limit_up ?? "--"}</b></span>
          </div>
          <div class="dm-view-badge">
            <button class="dm-view-pill" data-act="open-ve" title="点击进入可视化视图编辑器调整布局">🧩 视图：${esc(v.shortName || v.name)}</button>
          </div>
        `;
        strip.querySelectorAll("[data-jmp]").forEach((b) => {
          b.onclick = () => openOrFocusSuperchart(b.dataset.jmp);
        });
        const veBtn = strip.querySelector('[data-act="open-ve"]');
        if (veBtn) veBtn.onclick = () => openViewEditorTab(state.activeViewId);
      };
      paint(state.serverSnapshot);
      pushHook({ type: "ticker_strip", render: paint });
      return;
    }

    if (modKey === "replay_console") {
      hostEl.innerHTML = `<div class="dm-replay-console ${isHoriz ? "" : "vertical-mode"}"></div>`;
      const box = hostEl.querySelector(".dm-replay-console");
      const paint = (snap) => {
        const isServerReplay = snap?.mode === "replay";
        const isBarCut = state.barCutMode && state.primaryChart;
        const views = getAllViews();
        let pct = 0;
        let pctTxt = "0%";
        let playLbl = "▶ 播放";
        let modeLbl = isBarCut ? "✂️ 多图剪断" : isServerReplay ? "⏪ 逐笔回放" : "📊 实时/复盘";

        if (isBarCut) {
          const tot = Math.max(1, state.primaryChart.fullCandles.length);
          const cur = (state.primaryChart.cutIndex ?? tot - 1) + 1;
          pct = (cur / tot) * 100;
          pctTxt = `${cur}/${tot}`;
          playLbl = state.barCutTimer ? "⏸ 暂停" : "▶ 自动步进";
        } else if (isServerReplay) {
          pct = Number(snap.progress_pct || 0);
          pctTxt = `${pct.toFixed(0)}%`;
          playLbl = snap.paused ? "▶ 播放" : "⏸ 暂停";
        }

        const speed = Number(snap?.speed ?? 10);
        const clkRaw = snap?.market_clock || "--:--:--";
        const clkShort = clkRaw.length > 10 ? clkRaw.slice(-8) : clkRaw;

        box.innerHTML = `
          <div class="dm-rp-group">
            <span class="rp-tag">${modeLbl}</span>
            <span class="num muted" style="font-size:11px;min-width:56px;">${esc(clkShort)}</span>
            <button class="dm-rp-btn primary" data-rc="play">${playLbl}</button>
            <button class="dm-rp-btn" data-rc="step" title="单步前进 (支持逐笔与多图K线剪断)">▶| 步进</button>
          </div>
          ${
            isServerReplay && !isBarCut
              ? `<div class="dm-rp-group">
                  ${[1, 5, 10, 30, 60, 0]
                    .map((s) => `<button class="dm-rp-btn ${speed === s ? "active" : ""}" data-rc-spd="${s}">${s === 0 ? "MAX" : `${s}x`}</button>`)
                    .join("")}
                </div>
                <div class="dm-rp-group">
                  ${["09:30", "10:30", "13:00", "14:30"]
                    .map((t) => `<button class="dm-rp-btn" data-rc-seek="${t}:00">${t}</button>`)
                    .join("")}
                </div>`
              : ""
          }
          <div class="dm-rp-track-wrap" title="点击时间轴进度条直接跳转回放位置">
            <div class="dm-rp-track" data-rc="track"><div class="dm-rp-fill" style="width:${pct.toFixed(1)}%;"></div></div>
            <span class="num muted" style="font-size:11px;min-width:34px;">${esc(pctTxt)}</span>
          </div>
          <div class="dm-rp-group">
            ${
              isBarCut
                ? `<button class="dm-rp-btn" data-rc="exit_cut" style="color:#f87171;">✕ 退出剪断</button>`
                : ""
            }
            <select class="dm-rp-view-sel" data-rc="view_sel" title="切换当前回放自定义视图">
              ${views.map((v) => `<option value="${esc(v.id)}" ${v.id === state.activeViewId ? "selected" : ""}>视图: ${esc(v.shortName || v.name)}</option>`).join("")}
            </select>
            <button class="dm-rp-btn" data-rc="edit_view" title="进入可视化视图编辑器修改当前回放布局">🧩 编辑</button>
          </div>
        `;

        const playBtn = box.querySelector('[data-rc="play"]');
        if (playBtn) playBtn.onclick = () => toggleReplayPlayPause();
        const stepBtn = box.querySelector('[data-rc="step"]');
        if (stepBtn) stepBtn.onclick = () => stepReplayForward();
        const exitCutBtn = box.querySelector('[data-rc="exit_cut"]');
        if (exitCutBtn) exitCutBtn.onclick = () => exitAllBarReplay(true);

        box.querySelectorAll("[data-rc-spd]").forEach((b) => {
          b.onclick = () => setReplaySpeed(Number(b.dataset.rcSpd));
        });
        box.querySelectorAll("[data-rc-seek]").forEach((b) => {
          b.onclick = () => {
            apiPost("/api/control", { action: "seek", time: b.dataset.rcSeek }).then(() => reloadActiveIntradayCharts(true));
          };
        });
        const track = box.querySelector('[data-rc="track"]');
        if (track) {
          track.onclick = (e) => {
            const rect = track.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            seekReplayByPct(ratio * 100);
          };
        }
        const vsel = box.querySelector('[data-rc="view_sel"]');
        if (vsel) {
          vsel.onchange = (e) => applyCustomView(e.target.value, { enterReplay: true });
        }
        const edBtn = box.querySelector('[data-rc="edit_view"]');
        if (edBtn) edBtn.onclick = () => openViewEditorTab(state.activeViewId);
      };
      paint(state.serverSnapshot);
      pushHook({ type: "replay_console", render: paint });
      return;
    }

    if (modKey === "tape") {
      if (isHoriz) {
        hostEl.innerHTML = `<div class="dm-horiz-strip"></div>`;
        const strip = hostEl.querySelector(".dm-horiz-strip");
        const paint = (snap) => {
          const list = (snap?.tape || []).slice(0, 14);
          strip.innerHTML = `<b style="color:var(--text-bright);flex-shrink:0;">⚡ 实时逐笔</b>` + (
            list.length
              ? list
                  .map((t) => {
                    const up = t.side === "B" || Number(t.dir || 0) >= 0;
                    const vol = Number(t.delta_vol ?? t.vol ?? 0);
                    return `<span class="dm-strip-pill num" data-jmp="${esc(t.code || "")}">
                      <span class="muted">${esc((t.time || "").slice(-8))}</span>
                      <b>${esc(t.name || t.code || "")}</b>
                      <span class="${up ? "up" : "dn"}">${Number(t.price || 0).toFixed(2)}</span>
                      <span>${Math.max(1, Math.round(vol / 100))}手</span>
                    </span>`;
                  })
                  .join("")
              : `<span class="muted">等待逐笔成交回放...</span>`
          );
          strip.querySelectorAll("[data-jmp]").forEach((el) => {
            if (el.dataset.jmp) el.onclick = () => openOrFocusSuperchart(el.dataset.jmp);
          });
        };
        paint(state.serverSnapshot);
        pushHook({ type: "tape", render: paint });
      } else {
        hostEl.innerHTML = `<div class="dm-card"><div class="dm-card-hdr"><span>⚡ 实时逐笔成交</span><span class="muted num">全市场/当前</span></div><div class="dm-card-body num"></div></div>`;
        const body = hostEl.querySelector(".dm-card-body");
        const paint = (snap) => {
          const all = snap?.tape || [];
          const filtered = all.filter((t) => !t.code || t.code === state.selectedCode);
          const list = (filtered.length >= 4 ? filtered : all).slice(0, 30);
          body.innerHTML = list.length
            ? list
                .map((t) => {
                  const up = t.side === "B" || Number(t.dir || 0) >= 0;
                  const vol = Number(t.delta_vol ?? t.vol ?? 0);
                  return `<div class="dm-row clickable" data-jmp="${esc(t.code || "")}">
                    <span class="muted">${esc((t.time || "").slice(-8))}</span>
                    <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(t.name || t.code || "")}</span>
                    <span class="${up ? "up" : "dn"}" style="font-weight:700;">${Number(t.price || 0).toFixed(2)}</span>
                    <span class="${up ? "up" : "dn"}" style="min-width:46px;text-align:right;">${Math.max(1, Math.round(vol / 100))}手 ${up ? "B" : "S"}</span>
                  </div>`;
                })
                .join("")
            : `<div class="muted" style="padding:14px;text-align:center;">等待逐笔成交数据...</div>`;
          body.querySelectorAll("[data-jmp]").forEach((el) => {
            if (el.dataset.jmp) el.onclick = () => openOrFocusSuperchart(el.dataset.jmp);
          });
        };
        paint(state.serverSnapshot);
        pushHook({ type: "tape", render: paint });
      }
      return;
    }

    if (modKey === "anomalies") {
      if (isHoriz) {
        hostEl.innerHTML = `<div class="dm-horiz-strip"></div>`;
        const strip = hostEl.querySelector(".dm-horiz-strip");
        const paint = (snap) => {
          const list = (snap?.alerts || []).slice(0, 12);
          strip.innerHTML = `<b style="color:var(--text-bright);flex-shrink:0;">🚨 异动雷达</b>` + (
            list.length
              ? list
                  .map(
                    (a) => `<span class="dm-strip-pill" data-jmp="${esc(a.code || "")}">
                    <span class="muted num">${esc((a.ts || "").slice(-8))}</span>
                    <b style="color:var(--accent);">${esc(a.name || a.code)}</b>
                    <span>${esc(a.message || "")}</span>
                  </span>`
                  )
                  .join("")
              : `<span class="muted">暂无最新盘中异动</span>`
          );
          strip.querySelectorAll("[data-jmp]").forEach((el) => {
            if (el.dataset.jmp) el.onclick = () => openOrFocusSuperchart(el.dataset.jmp);
          });
        };
        paint(state.serverSnapshot);
        pushHook({ type: "anomalies", render: paint });
      } else {
        hostEl.innerHTML = `<div class="dm-card"><div class="dm-card-hdr"><span>🚨 异动与警报雷达</span><button class="tv-btn ghost xs" data-act="new-al">+ 规则</button></div><div class="dm-card-body"></div></div>`;
        hostEl.querySelector('[data-act="new-al"]').onclick = () => openCustomAlertModal();
        const body = hostEl.querySelector(".dm-card-body");
        const paint = (snap) => {
          const list = (snap?.alerts || []).slice(0, 30);
          body.innerHTML = list.length
            ? list
                .map(
                  (a) => `<div class="dm-row clickable" data-jmp="${esc(a.code || "")}">
                  <span class="muted num" style="flex-shrink:0;">${esc((a.ts || "").slice(-8))}</span>
                  <b style="color:var(--accent);flex-shrink:0;">${esc(a.name || a.code)}</b>
                  <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(a.message || "")}</span>
                </div>`
                )
                .join("")
            : `<div class="muted" style="padding:14px;text-align:center;">暂无触发的盘中异动</div>`;
          body.querySelectorAll("[data-jmp]").forEach((el) => {
            if (el.dataset.jmp) el.onclick = () => openOrFocusSuperchart(el.dataset.jmp);
          });
        };
        paint(state.serverSnapshot);
        pushHook({ type: "anomalies", render: paint });
      }
      return;
    }

    if (modKey === "news") {
      if (isHoriz) {
        hostEl.innerHTML = `<div class="dm-horiz-strip"></div>`;
        const strip = hostEl.querySelector(".dm-horiz-strip");
        const paint = (snap) => {
          const list = (snap?.all_announcements || []).slice(0, 10);
          strip.innerHTML = `<b style="color:var(--text-bright);flex-shrink:0;">📰 公告快讯</b>` + (
            list.length
              ? list
                  .map(
                    (n) => `<span class="dm-strip-pill" data-jmp="${esc(n.code || "")}">
                    <span class="muted num">${esc((n.publish_time || "").slice(-8))}</span>
                    <b>${esc(n.name || n.code || "")}</b>
                    <span>${esc((n.title || "").slice(0, 28))}</span>
                  </span>`
                  )
                  .join("")
              : `<span class="muted">暂无公告快讯</span>`
          );
          strip.querySelectorAll("[data-jmp]").forEach((el) => {
            if (el.dataset.jmp) el.onclick = () => openOrFocusSuperchart(el.dataset.jmp);
          });
        };
        paint(state.serverSnapshot);
        pushHook({ type: "news", render: paint });
      } else {
        hostEl.innerHTML = `<div class="dm-card"><div class="dm-card-hdr"><span>📰 公告与实时快讯</span></div><div class="dm-card-body"></div></div>`;
        const body = hostEl.querySelector(".dm-card-body");
        const paint = (snap) => {
          const list = (snap?.all_announcements || []).slice(0, 24);
          body.innerHTML = list.length
            ? list
                .map(
                  (n) => `<div class="dm-row clickable" data-jmp="${esc(n.code || "")}" style="flex-direction:column;align-items:flex-start;gap:2px;">
                  <div style="display:flex;justify-content:space-between;width:100%;font-size:11px;">
                    <b style="color:var(--accent);">${esc(n.name || n.code || "市场")}</b>
                    <span class="muted num">${esc((n.publish_time || "").slice(5, 16))}</span>
                  </div>
                  <div style="color:var(--text-main);line-height:1.35;">${esc(n.title || "")}</div>
                </div>`
                )
                .join("")
            : `<div class="muted" style="padding:14px;text-align:center;">暂无最新公告</div>`;
          body.querySelectorAll("[data-jmp]").forEach((el) => {
            if (el.dataset.jmp) el.onclick = () => openOrFocusSuperchart(el.dataset.jmp);
          });
        };
        paint(state.serverSnapshot);
        pushHook({ type: "news", render: paint });
      }
      return;
    }

    if (modKey === "breadth") {
      hostEl.innerHTML = `<div class="dm-card"><div class="dm-card-hdr"><span>🌡️ 市场情绪与领涨板块</span></div><div class="dm-card-body"></div></div>`;
      const body = hostEl.querySelector(".dm-card-body");
      const paint = (snap) => {
        const s = snap?.market_sentiment || {};
        const secs = (snap?.sectors || []).slice(0, 8);
        body.innerHTML = `
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:8px;" class="num">
            <div style="padding:6px;border-radius:6px;background:var(--up-bg);text-align:center;"><div class="up" style="font-weight:800;font-size:14px;">${s.up_count ?? "--"}</div><div class="muted" style="font-size:10px;">上涨家数</div></div>
            <div style="padding:6px;border-radius:6px;background:var(--dn-bg);text-align:center;"><div class="dn" style="font-weight:800;font-size:14px;">${s.down_count ?? "--"}</div><div class="muted" style="font-size:10px;">下跌家数</div></div>
            <div style="padding:6px;border-radius:6px;background:var(--bg-card);border:1px solid var(--border);text-align:center;"><div class="up" style="font-weight:800;font-size:14px;">${s.limit_up_count ?? s.limit_up ?? "--"}</div><div class="muted" style="font-size:10px;">涨停家数</div></div>
          </div>
          ${secs
            .map((sc) => {
              const p = Number(sc.avg_pct || sc.change_pct || 0);
              return `<div class="dm-row num"><span>${esc(sc.name)}</span><span class="${p >= 0 ? "up" : "dn"}" style="font-weight:700;">${p > 0 ? "+" : ""}${p.toFixed(2)}%</span></div>`;
            })
            .join("")}
        `;
      };
      paint(state.serverSnapshot);
      pushHook({ type: "breadth", render: paint });
      return;
    }

    if (modKey === "sector_heatmap") {
      hostEl.innerHTML = `<div class="dm-card"><div class="dm-card-hdr"><span>🧭 全市场行业板块热力</span></div><div class="dm-card-body" style="padding:0;position:relative;" id="dm-hm-box"></div></div>`;
      const hmBox = hostEl.querySelector("#dm-hm-box");
      apiGet("/api/heatmap?kind=stock")
        .then((hm) => {
          const paintHm = () =>
            window.QTCharts.renderTreemap(hmBox, hm, {
              onTileClick: (it, isStocks) => {
                if (isStocks) openOrFocusSuperchart(it.code);
                else openSubPageTab("heatmap_stock");
              },
            });
          paintHm();
          const ro = new ResizeObserver(() => paintHm());
          ro.observe(hmBox);
          state.layoutCleanups.push(() => ro.disconnect());
        })
        .catch(() => {});
      return;
    }

    // Mirror cards when watchlist / orderbook / ai_chat / full_details / memo placed inside center grid cells
    if (modKey === "orderbook") {
      hostEl.innerHTML = `<div class="dm-card"><div class="dm-card-hdr"><span>📊 实时五档盘口</span><span class="muted num" data-ob-sym>${esc(state.selectedCode)}</span></div><div class="dm-card-body num"></div></div>`;
      const body = hostEl.querySelector(".dm-card-body");
      const symTag = hostEl.querySelector("[data-ob-sym]");
      const paint = (snap) => {
        const q = snap?.selected?.quote || state.quoteMap.get(state.selectedCode) || {};
        if (symTag) symTag.textContent = `${q.name || state.selectedName} ${state.selectedCode}`;
        const asks = (q.asks || []).slice(0, 5).reverse();
        const bids = (q.bids || []).slice(0, 5);
        const normP = (lv) => (Array.isArray(lv) ? Number(lv[0] || 0) : Number(lv?.price || 0));
        const normS = (lv) => (Array.isArray(lv) ? Number(lv[1] || 0) : Number(lv?.size || 0));
        body.innerHTML = `
          ${asks.map((a, i) => `<div class="dm-row"><span class="muted">卖${asks.length - i}</span><span class="dn" style="font-weight:700;">${normP(a).toFixed(2)}</span><span>${Math.round(normS(a) / 100)}手</span></div>`).join("")}
          <div style="border-top:1px dashed var(--border);margin:4px 0;"></div>
          ${bids.map((b, i) => `<div class="dm-row"><span class="muted">买${i + 1}</span><span class="up" style="font-weight:700;">${normP(b).toFixed(2)}</span><span>${Math.round(normS(b) / 100)}手</span></div>`).join("")}
        `;
      };
      paint(state.serverSnapshot);
      pushHook({ type: "orderbook_mirror", render: paint });
      return;
    }

    if (modKey === "watchlist") {
      hostEl.innerHTML = `<div class="dm-card"><div class="dm-card-hdr"><span>⭐ 自选股快览</span></div><div class="dm-card-body num"></div></div>`;
      const body = hostEl.querySelector(".dm-card-body");
      const paint = () => {
        const items = [];
        (state.watchlistGroups || []).forEach((g) => (g.items || []).forEach((it) => items.push(it)));
        body.innerHTML = items
          .slice(0, 28)
          .map((it) => {
            const p = Number(it.change_pct || 0);
            return `<div class="dm-row clickable" data-jmp="${esc(it.code)}">
              <span style="font-weight:600;color:var(--text-bright);">${esc(it.name)}</span>
              <span class="muted">${esc(it.code.split(".")[0])}</span>
              <span class="${p >= 0 ? "up" : "dn"}" style="font-weight:700;">${Number(it.latest || 0).toFixed(2)} (${p > 0 ? "+" : ""}${p.toFixed(2)}%)</span>
            </div>`;
          })
          .join("");
        body.querySelectorAll("[data-jmp]").forEach((el) => {
          el.onclick = () => selectSymbol(el.dataset.jmp);
        });
      };
      paint();
      pushHook({ type: "watchlist_mirror", render: paint });
      return;
    }

    const meta = getModMeta(modKey);
    hostEl.innerHTML = `<div class="dm-card"><div class="dm-card-hdr"><span>${meta.icon} ${esc(meta.label)}</span></div><div class="dm-card-body muted">${esc(meta.desc)}</div></div>`;
  }

  function applyPositionalDocks() {
    const docks = getEffectiveDocks();
    const pool = $("#dock-module-pool");
    const wlSec = $("#wl-section");
    const inspSec = $("#inspector-section");
    const rightWlDock = $("#right-wl-dock");
    const wlHRes = $("#wl-h-resizer");

    // Park stateful core modules safely before remounting into their assigned positional docks
    if (pool) {
      if (wlSec) pool.appendChild(wlSec);
      if (inspSec) pool.appendChild(inspSec);
    }
    state.dockModuleHooks = [];

    const dockConfig = {
      top: {
        el: $("#dock-top"),
        body: $("#dock-top-body"),
        tabs: $("#dock-top-tabs"),
        res: $("#top-h-resizer"),
        toggle: $("#btn-toggle-top-dock"),
        orient: "horizontal",
      },
      bottom: {
        el: $("#dock-bottom"),
        body: $("#dock-bottom-body"),
        tabs: $("#dock-bottom-tabs"),
        res: $("#bottom-h-resizer"),
        toggle: $("#btn-toggle-bottom-dock"),
        orient: "horizontal",
      },
      left: {
        el: $("#left-sidebar"),
        body: $("#dock-left-body"),
        tabs: $("#dock-left-tabs"),
        res: $("#left-v-resizer"),
        toggle: $("#btn-toggle-left-dock"),
        orient: "vertical",
      },
      right: {
        el: $("#right-sidebar"),
        body: $("#dock-right-body"),
        tabs: $("#dock-right-tabs"),
        res: $("#sidebar-v-resizer"),
        toggle: $("#btn-toggle-right-dock"),
        orient: "vertical",
      },
    };

    if (rightWlDock) rightWlDock.classList.add("hidden");
    if (wlHRes) wlHRes.classList.add("hidden");

    const posTitles = { top: "顶部栏", bottom: "底部栏", left: "左侧栏", right: "右侧栏" };

    ["top", "bottom", "left", "right"].forEach((pos) => {
      const cfg = dockConfig[pos];
      if (!cfg.el || !cfg.body) return;
      const mods = docks[pos] || [];

      // Clear previous dynamic children (preserving #right-wl-dock & #wl-h-resizer on right)
      Array.from(cfg.body.children).forEach((ch) => {
        if (ch.id !== "right-wl-dock" && ch.id !== "wl-h-resizer") ch.remove();
      });

      if (!mods.length) {
        cfg.el.classList.add("empty-dock");
        cfg.el.classList.remove("collapsed");
        if (cfg.res) cfg.res.classList.add("hidden");
        if (cfg.tabs) cfg.tabs.classList.add("hidden");
        if (cfg.toggle) {
          cfg.toggle.classList.add("hidden");
          cfg.toggle.classList.remove("active");
        }
        return;
      }

      cfg.el.classList.remove("empty-dock");
      const isCollapsed = Boolean(state.dockCollapsed[pos]);
      cfg.el.classList.toggle("collapsed", isCollapsed);
      if (cfg.res) cfg.res.classList.toggle("hidden", isCollapsed);

      // Single unified toggle button in a FIXED rail coordinate (same button collapses & expands!)
      const modLabels = mods.map((k) => getModMeta(k).shortLabel).join("/");
      if (cfg.toggle) {
        cfg.toggle.classList.remove("hidden");
        cfg.toggle.classList.toggle("active", !isCollapsed);
        cfg.toggle.setAttribute("aria-pressed", String(!isCollapsed));
        const tip = `${isCollapsed ? "展开" : "收起"}${posTitles[pos]} · ${modLabels}`;
        cfg.toggle.title = tip;
        cfg.toggle.setAttribute("aria-label", tip);
      }

      // Special stacked mode when Settings places Watchlist on Right alongside Inspector
      const isRightStacked =
        pos === "right" &&
        state.watchlistPosition === "right" &&
        mods.includes("watchlist") &&
        mods.includes("orderbook") &&
        rightWlDock &&
        wlSec &&
        inspSec;

      if (isRightStacked) {
        if (cfg.tabs) cfg.tabs.classList.add("hidden");
        rightWlDock.appendChild(wlSec);
        rightWlDock.classList.remove("hidden");
        if (wlHRes) wlHRes.classList.remove("hidden");
        cfg.body.appendChild(inspSec);
      } else {
        // Multi-module pill switcher inside this positional dock
        if (cfg.tabs) {
          if (mods.length > 1) {
            const curIdx = Math.min(mods.length - 1, Number(state.dockActiveTab[pos] || 0));
            state.dockActiveTab[pos] = curIdx;
            cfg.tabs.classList.remove("hidden");
            cfg.tabs.innerHTML = mods
              .map((k, idx) => {
                const m = getModMeta(k);
                return `<button class="dock-tab-pill ${idx === curIdx ? "active" : ""}" data-dpos="${pos}" data-didx="${idx}">${m.icon} ${esc(m.shortLabel)}</button>`;
              })
              .join("");
            cfg.tabs.querySelectorAll("[data-didx]").forEach((b) => {
              b.onclick = () => {
                state.dockActiveTab[pos] = Number(b.dataset.didx);
                applyPositionalDocks();
              };
            });
          } else {
            state.dockActiveTab[pos] = 0;
            cfg.tabs.classList.add("hidden");
          }
        }

        const activeKey = mods[Math.min(mods.length - 1, Number(state.dockActiveTab[pos] || 0))];
        if (activeKey === "watchlist" && wlSec) {
          wlSec.style.height = "100%";
          wlSec.style.flex = "1";
          cfg.body.appendChild(wlSec);
        } else if (["orderbook", "full_details", "ai_chat", "memo"].includes(activeKey) && inspSec) {
          cfg.body.appendChild(inspSec);
          const paneMap = { orderbook: "details", full_details: "full_details", ai_chat: "ai", memo: "memo" };
          const targetPane = activeKey === "orderbook" && state.activePane ? state.activePane : (paneMap[activeKey] || "details");
          state.activePane = targetPane;
          $$("#inspector-section .insp-pane").forEach((p) => p.classList.toggle("active", p.id === `insp-${targetPane}`));
          if (targetPane === "details") refreshRightEastmoney();
          if (targetPane === "full_details") refreshRightFullDetails();
          if (targetPane === "financials") refreshRightFinancials();
        } else {
          mountDynamicModuleInto(cfg.body, activeKey, cfg.orient, "dock");
        }
      }

      // Apply saved positional dimensions (auto-ensure clean minimum width if Eastmoney orderbook is docked on Left)
      if (pos === "left") {
        const activeKey = mods[state.dockActiveTab.left || 0];
        const minForMod = activeKey === "orderbook" || activeKey === "full_details" ? 290 : 210;
        const baseW = Number(state.dockSizes.left || state.leftWidth || 256);
        cfg.el.style.width = `${Math.max(minForMod, Math.min(480, baseW))}px`;
      } else if (pos === "right") {
        const activeKey = mods[state.dockActiveTab.right || 0];
        const minForMod = activeKey === "watchlist" ? 250 : 280;
        const baseW = Number(state.dockSizes.right || state.rightWidth || 324);
        cfg.el.style.width = `${Math.max(minForMod, Math.min(540, baseW))}px`;
      } else if (pos === "top") {
        const activeKey = mods[state.dockActiveTab.top || 0];
        const compactDef = activeKey === "ticker_strip" ? 32 : activeKey === "replay_console" ? 40 : 120;
        const h = Number(state.dockSizes.top || compactDef);
        cfg.el.style.height = `${Math.max(30, Math.min(240, activeKey === "ticker_strip" && h < 42 ? 32 : h))}px`;
      } else if (pos === "bottom") {
        const activeKey = mods[state.dockActiveTab.bottom || 0];
        const compactDef = activeKey === "replay_console" ? 40 : activeKey === "ticker_strip" ? 32 : 126;
        const h = Number(state.dockSizes.bottom || compactDef);
        const effH = ["replay_console", "ticker_strip"].includes(activeKey) ? Math.max(36, Math.min(180, h)) : Math.max(92, Math.min(280, h < 60 ? 126 : h));
        cfg.el.style.height = `${effH}px`;
      }
    });

    // Keep right rail active highlight synced with right dock collapse state
    state.leftCollapsed = Boolean(state.dockCollapsed.left);
    state.sidebarCollapsed = Boolean(state.dockCollapsed.right);
    $$("#right-rail .rail-icon[data-pane]").forEach((b) => {
      b.classList.toggle("active", b.dataset.pane === state.activePane && !state.sidebarCollapsed);
    });

    updateReplayStripUI();
    resizeAllActiveChartsSoon();
    scheduleToolbarOverflowUpdate();
  }

  function refreshLiveModules(snap) {
    (state.dockModuleHooks || []).forEach((h) => {
      try {
        h.render(snap);
      } catch (_) {}
    });
    (state.centerModuleHooks || []).forEach((h) => {
      try {
        h.render(snap);
      } catch (_) {}
    });
  }

  /* ========================================================================
     2C. MULTI-VIEW SYNCHRONIZED REPLAY CONTROLS (SMART TF-AWARE + MODAL)
     ======================================================================== */
  function allActiveCharts() {
    return [state.primaryChart, ...(state.subCharts || [])].filter((c) => c && !c._destroyed);
  }

  function formatReplayTfLabel(tf) {
    if (typeof window.QTReplayModal?.tfLabel === "function") {
      return window.QTReplayModal.tfLabel(tf);
    }
    const map = { "1m": "分时", "5m": "5分", "15m": "15分", "30m": "30分", "60m": "1时", D: "日K", W: "周K", M: "月K", Y: "年K" };
    return map[String(tf || "D")] || String(tf || "D");
  }

  function resolveCompatibleReplayCharts(srcChart, cutTime = null) {
    const charts = allActiveCharts();
    if (!srcChart) return { compatible: [], incompatible: [], sourceTf: "D", tfLabel: "日K" };
    if (typeof window.QTReplayModal?.getCompatibleCharts === "function") {
      return window.QTReplayModal.getCompatibleCharts(srcChart, charts, cutTime);
    }
    const srcTf = String(srcChart.timeframe || "D");
    const compatible = [srcChart];
    const incompatible = [];
    charts.forEach((c) => {
      if (c === srcChart) return;
      if (String(c.timeframe || "D") === srcTf) compatible.push(c);
      else incompatible.push({ chart: c, reason: "different_tf", tfLabel: formatReplayTfLabel(c.timeframe) });
    });
    return { compatible, incompatible, sourceTf: srcTf, tfLabel: formatReplayTfLabel(srcTf) };
  }

  function getReplaySourceChart() {
    if (state.barCutSourceChart && !state.barCutSourceChart._destroyed) return state.barCutSourceChart;
    if (state.focusedChart && !state.focusedChart._destroyed) return state.focusedChart;
    return state.primaryChart && !state.primaryChart._destroyed ? state.primaryChart : allActiveCharts()[0] || null;
  }

  function getBarCutIntervalMs(spd) {
    if (typeof window.QTReplayModal?.speedToIntervalMs === "function") {
      return window.QTReplayModal.speedToIntervalMs(spd);
    }
    const map = { 0: 25, 1: 1000, 5: 380, 10: 200, 30: 85, 60: 45 };
    return map[Number(spd)] ?? Math.max(25, Math.round(1000 / Math.max(1, Number(spd) || 10)));
  }

  function startBarCutPlaybackTimer() {
    if (state.barCutTimer) clearInterval(state.barCutTimer);
    const ms = getBarCutIntervalMs(state.barCutSpeed);
    state.barCutTimer = setInterval(() => {
      const more = stepReplayForward();
      if (!more) {
        clearInterval(state.barCutTimer);
        state.barCutTimer = null;
        updateReplayStripUI();
        refreshLiveModules(state.serverSnapshot);
      }
    }, ms);
  }

  function disarmReplayCutTool() {
    allActiveCharts().forEach((c) => {
      c.clearSyncedHoverCut?.();
      if (c.tool === "replay_cut") c.setTool?.("crosshair");
    });
    $$("#sc-draw-rail .draw-btn[data-tool]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tool === "crosshair");
    });
    window.QTReplayModal?.refresh?.();
  }

  function armReplayCutTool() {
    const charts = allActiveCharts();
    if (!charts.length) {
      pushToast("请先打开超级图表视图", "当前标签页无 K 线图表可回放剪断");
      return;
    }
    charts.forEach((c) => {
      c.clearSyncedHoverCut?.();
      c.setTool?.("replay_cut");
    });
    $$("#sc-draw-rail .draw-btn[data-tool]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tool === "replay_cut");
    });
    if (typeof window.QTReplayModal?.open === "function") {
      window.QTReplayModal.open(buildReplayModalCtx());
    }
  }

  function handleReplayHoverPreview(srcChart, idx, bar) {
    if (!srcChart || srcChart._destroyed) return;
    const cutTime = bar?.raw_time || bar?.time || null;
    if (!cutTime) {
      handleReplayHoverEnd();
      return;
    }
    const { compatible, incompatible } = resolveCompatibleReplayCharts(srcChart, cutTime);
    compatible.forEach((c) => {
      if (c && c !== srcChart) c.setSyncedHoverCut?.(cutTime, "");
    });
    incompatible.forEach((info) => {
      const c = info?.chart;
      if (!c || c === srcChart) return;
      const lbl = info.tfLabel || formatReplayTfLabel(c.timeframe);
      const badge = info.reason === "out_of_range" ? `${lbl} · 区间不重叠` : `${lbl} · 周期不同不剪断`;
      c.setSyncedHoverCut?.(null, badge);
    });
  }

  function handleReplayHoverEnd() {
    allActiveCharts().forEach((c) => c.clearSyncedHoverCut?.());
  }

  function buildReplayModalCtx() {
    return {
      getState: () => {
        const snap = state.serverSnapshot;
        const isServerReplay = snap?.mode === "replay";
        const charts = allActiveCharts();
        const src = getReplaySourceChart();
        const isArming = charts.some((c) => c.tool === "replay_cut");
        const isPlaying = state.barCutMode ? Boolean(state.barCutTimer) : Boolean(isServerReplay && !snap?.paused);
        const speed = state.barCutMode ? Number(state.barCutSpeed ?? 10) : Number(snap?.speed ?? 10);
        const cutTime = state.barCutTime || (state.barCutMode && src ? src.getCurrentCutTime?.() || "" : "");
        return {
          allCharts: charts,
          sourceChart: src,
          isBarCut: Boolean(state.barCutMode),
          isArming,
          isServerReplay,
          isPlaying,
          speed,
          cutTime,
          clock: snap?.market_clock || "",
          totalBars: src?.fullCandles?.length || 0,
          cutIndex: src?.cutIndex ?? null,
          progressPct: Number(snap?.progress_pct || 0),
          skippedSummary: state.barCutSkippedSummary || "",
          snapshot: snap,
        };
      },
      onArmCut: () => armReplayCutTool(),
      onCancelArm: () => disarmReplayCutTool(),
      onTogglePlay: () => toggleReplayPlayPause(),
      onStep: () => stepReplayForward(),
      onSetSpeed: (spd) => setReplaySpeed(spd),
      onSeekPct: (fraction) => seekReplayByFraction(fraction),
      onSeekTime: (timeStr) => {
        apiPost("/api/control", { action: "seek", time: timeStr }).then(() => reloadActiveIntradayCharts(true));
      },
      onExitReplay: () => exitAllBarReplay(true),
      onClose: () => disarmReplayCutTool(),
    };
  }

  function syncAllSubChartsToPrimaryCut(broadcast = true) {
    const src = getReplaySourceChart();
    if (!src) return;
    const cutTime = src.getCurrentCutTime?.() || "";
    state.barCutTime = cutTime;
    const synced = (state.barCutSyncedCharts || []).filter((c) => c && !c._destroyed);
    if (cutTime) {
      synced.forEach((c) => {
        if (c !== src) c.setBarReplayCutoffTime?.(cutTime, { requireInRange: true });
      });
      if (broadcast) broadcastReplaySync({ action: "bar_cut", cutTime, timeframe: src.timeframe });
    }
  }

  function handleSyncBarReplayCut(sourceChart, idx, bar) {
    if (!sourceChart) return;
    state.barCutMode = true;
    const cutTime = bar?.raw_time || bar?.time || sourceChart.getCurrentCutTime?.() || "";
    state.barCutTime = cutTime;

    const { compatible, incompatible, tfLabel } = resolveCompatibleReplayCharts(sourceChart, cutTime);
    const synced = [sourceChart];
    const skipped = [...incompatible];

    compatible.forEach((c) => {
      if (!c || c === sourceChart) return;
      const ok = c.setBarReplayCutoffTime ? c.setBarReplayCutoffTime(cutTime, { requireInRange: true }) : false;
      if (ok !== false) {
        synced.push(c);
      } else {
        skipped.push({ chart: c, reason: "out_of_range", tfLabel: formatReplayTfLabel(c.timeframe) });
      }
    });

    // Reset replay_cut tool back to crosshair across ALL charts and clear hover preview curtains
    allActiveCharts().forEach((c) => {
      c.clearSyncedHoverCut?.();
      if (c.tool === "replay_cut") c.setTool?.("crosshair");
    });
    $$("#sc-draw-rail .draw-btn[data-tool]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tool === "crosshair");
    });

    state.barCutSourceChart = sourceChart;
    state.barCutSyncedCharts = synced;
    state.barCutSkippedSummary = skipped.length
      ? `未剪断 ${skipped.length} 个不同周期/区间不重叠视图 (${skipped.map((x) => x.tfLabel || formatReplayTfLabel(x.chart?.timeframe)).join("、")})`
      : "";

    broadcastReplaySync({ action: "bar_cut", cutTime, timeframe: sourceChart.timeframe });

    if (typeof window.QTReplayModal?.open === "function") {
      window.QTReplayModal.open(buildReplayModalCtx());
    }
    updateReplayStripUI();
    refreshLiveModules(state.serverSnapshot);

    const syncNote =
      synced.length > 1
        ? `已同步剪断 ${synced.length} 个同周期(${tfLabel})视图至 ${cutTime || `第 ${idx + 1} 根`}${skipped.length ? `；${state.barCutSkippedSummary}` : ""}`
        : `已定格在 ${cutTime || `第 ${idx + 1} 根`}${skipped.length ? `；${state.barCutSkippedSummary}` : "，点击「步进」或「播放」逐根回放"}`;
    pushToast("✂️ K线剪断回放已就绪", syncNote);
  }

  function startQuickMultiBarReplay() {
    const src = getReplaySourceChart();
    if (!src || !src.fullCandles?.length) {
      pushToast("请先打开超级图表视图", "当前标签页无 K 线图表可剪断");
      return;
    }
    const tot = src.fullCandles.length;
    const cutIdx = Math.max(10, Math.floor(tot * 0.68));
    src.setBarReplayCutIndex(cutIdx);
    const bar = src.fullCandles[cutIdx];
    handleSyncBarReplayCut(src, cutIdx, bar);
  }

  function stepReplayForward() {
    const src = getReplaySourceChart();
    if (state.barCutMode && src) {
      const more = src.stepBarReplay();
      syncAllSubChartsToPrimaryCut(true);
      updateReplayStripUI();
      refreshLiveModules(state.serverSnapshot);
      return more;
    }
    apiPost("/api/control", { action: "step", frames: 5 }).then(() => reloadActiveIntradayCharts(true));
    return true;
  }

  function setReplaySpeed(spd) {
    const n = Number(spd);
    state.barCutSpeed = Number.isFinite(n) ? n : 10;
    if (state.barCutMode) {
      if (state.barCutTimer) startBarCutPlaybackTimer();
      updateReplayStripUI();
      refreshLiveModules(state.serverSnapshot);
    } else {
      apiPost("/api/control", { action: "set_speed", speed: state.barCutSpeed });
    }
  }

  function seekReplayByFraction(fraction) {
    const ratio = Math.max(0, Math.min(1, Number(fraction) || 0));
    const src = getReplaySourceChart();
    if (state.barCutMode && src && src.fullCandles?.length) {
      const idx = Math.floor(ratio * Math.max(1, src.fullCandles.length - 1));
      src.setBarReplayCutIndex(idx);
      syncAllSubChartsToPrimaryCut(true);
      updateReplayStripUI();
      refreshLiveModules(state.serverSnapshot);
    } else {
      apiPost("/api/control", { action: "seek_pct", pct: ratio * 100 }).then(() => reloadActiveIntradayCharts(true));
    }
  }

  function seekReplayByPct(pct) {
    seekReplayByFraction((Number(pct) || 0) / 100);
  }

  async function toggleReplayPlayPause() {
    const src = getReplaySourceChart();
    if (state.barCutMode && src) {
      if (state.barCutTimer) {
        clearInterval(state.barCutTimer);
        state.barCutTimer = null;
      } else {
        startBarCutPlaybackTimer();
      }
      updateReplayStripUI();
      refreshLiveModules(state.serverSnapshot);
    } else {
      await apiPost("/api/control", { action: "toggle_pause" });
    }
  }

  function exitAllBarReplay(broadcast = true) {
    if (state.barCutTimer) {
      clearInterval(state.barCutTimer);
      state.barCutTimer = null;
    }
    state.barCutMode = false;
    state.barCutTime = "";
    state.barCutSourceChart = null;
    state.barCutSyncedCharts = [];
    state.barCutSkippedSummary = "";
    allActiveCharts().forEach((c) => {
      c.clearSyncedHoverCut?.();
      c.exitBarReplay?.();
    });
    if (broadcast) broadcastReplaySync({ action: "bar_exit" });
    updateReplayStripUI();
    refreshLiveModules(state.serverSnapshot);
  }

  const INTRADAY_TFS = new Set(["1m", "5m", "15m", "30m", "60m"]);
  const HIGHER_TFS = new Set(["D", "W", "M", "Y"]);
  let chartsWakeReloadPromise = null;
  let lastChartsWakeReloadAt = 0;

  function applyChartPayloadPreservingView(chart, payload) {
    if (!chart || chart._destroyed || !payload || payload.error) return false;
    if (!Array.isArray(payload.candles) || !payload.candles.length) return false;
    const prevN = chart.rawCandles?.length || 0;
    const prevSpan = Math.max(12, Number(chart.viewEnd || 0) - Number(chart.viewStart || 0));
    const wasWatchingLatest = prevN > 0 && Number(chart.viewEnd || 0) >= prevN - 6;
    chart.setData(payload, true);
    if (wasWatchingLatest && chart.rawCandles.length > prevN && chart.viewEnd < chart.rawCandles.length) {
      chart.viewEnd = chart.rawCandles.length + (chart.compact ? 2 : 5);
      chart.viewStart = Math.max(0, chart.viewEnd - prevSpan);
      chart.render();
    }
    return true;
  }

  async function reloadActiveIntradayCharts(force = false) {
    const now = Date.now();
    if (!force && now - state.lastIntradayReloadTs < 3500) return;
    if (state.barCutMode) return;
    const charts = allActiveCharts().filter((c) => INTRADAY_TFS.has(c.timeframe));
    if (!charts.length) return;
    state.lastIntradayReloadTs = now;
    await Promise.all(
      charts.map(async (c) => {
        const reqCode = c.code;
        const reqTf = c.timeframe;
        if (!reqCode || !reqTf) return;
        try {
          const payload = await apiGet(`/api/chart?code=${encodeURIComponent(reqCode)}&tf=${encodeURIComponent(reqTf)}&limit=280`);
          if (!c._destroyed && c.code === reqCode && c.timeframe === reqTf) {
            applyChartPayloadPreservingView(c, payload);
          }
        } catch (_) {}
      })
    );
  }

  async function reloadActiveChartsAfterWake(opts = {}) {
    if (state.barCutMode) return;
    const { longSleep = false, tradeDateRolled = false, force = false } = opts || {};
    const now = Date.now();
    if (chartsWakeReloadPromise) return chartsWakeReloadPromise;
    if (!force && !tradeDateRolled && now - lastChartsWakeReloadAt < 1200) return;

    chartsWakeReloadPromise = (async () => {
      try {
        lastChartsWakeReloadAt = Date.now();
        if (tradeDateRolled || longSleep) {
          state.overviewCache.clear();
          window.QTIndexOverlay?.clearCache?.();
        }

        const activeCharts = allActiveCharts();
        const higherCharts = activeCharts.filter(
          (c) =>
            c &&
            !c._destroyed &&
            c.code &&
            !INTRADAY_TFS.has(c.timeframe) &&
            (HIGHER_TFS.has(c.timeframe) || longSleep || tradeDateRolled)
        );

        await Promise.all([
          reloadActiveIntradayCharts(true),
          ...higherCharts.map(async (c) => {
            const reqCode = c.code;
            const reqTf = c.timeframe || "D";
            const lim = c.compact ? 260 : 420;
            try {
              const payload = await apiGet(
                `/api/chart?code=${encodeURIComponent(reqCode)}&tf=${encodeURIComponent(reqTf)}&limit=${lim}`
              );
              if (!c._destroyed && c.code === reqCode && (c.timeframe || "D") === reqTf) {
                applyChartPayloadPreservingView(c, payload);
              }
            } catch (_) {}
          }),
        ]);

        // Refresh active overlays and compare series cleanly without losing user settings
        const aliveCharts = allActiveCharts();
        const overlayJobs = [];
        if (window.QTIndexOverlay?.isEnabled?.()) {
          aliveCharts.forEach((c) => {
            if (c === state.primaryChart || c.indexOverlay?.enabled) {
              overlayJobs.push(window.QTIndexOverlay.syncForChart(c, { forceRefresh: true }).catch(() => {}));
            }
          });
        }
        if (state.compareActive && state.primaryChart && !state.primaryChart._destroyed) {
          overlayJobs.push(applyCompareIfActive(state.primaryChart).catch(() => {}));
        }
        if (overlayJobs.length) {
          await Promise.all(overlayJobs);
        }

        if ((tradeDateRolled || longSleep) && state.activePane === "details" && !state.sidebarCollapsed) {
          loadRightStockDetails(state.selectedCode).catch(() => {});
        }
      } finally {
        chartsWakeReloadPromise = null;
      }
    })();

    return chartsWakeReloadPromise;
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
    state.barCutTime = "";
    state.barCutSourceChart = null;
    state.barCutSyncedCharts = [];
    state.barCutSkippedSummary = "";
    state.focusedChart = null;
    state.centerModuleHooks = [];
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
    window.QTReplayModal?.refresh?.();
  }

  const TF_OVERFLOW_PRIORITY = ["30m", "15m", "5m", "Y", "M", "W", "60m"];
  let _tbOverflowRaf = 0;

  function measureFlowRowWidth(container, gapPx) {
    if (!container) return 0;
    let total = 0;
    let visibleCount = 0;
    for (const ch of container.children) {
      if (ch.classList.contains("hidden")) continue;
      const w = ch.getBoundingClientRect().width;
      if (w <= 0) continue;
      total += w;
      visibleCount += 1;
    }
    return total + Math.max(0, visibleCount - 1) * gapPx;
  }

  function updateToolbarOverflow() {
    const tb = $(".sc-toolbar");
    const left = $(".sc-tb-left");
    const pinned = $(".sc-tb-pinned");
    const moreWrap = $(".sc-tb-more-wrap");
    const morePop = $("#sc-tb-more-pop");
    if (!tb || !left || !pinned || !moreWrap || !morePop) return;
    const availW = tb.clientWidth;
    if (availW <= 0) return;

    const tfBtns = $$("#sc-tf-group .sc-tf-btn");
    tfBtns.forEach((b) => b.classList.remove("tb-overflowed"));
    moreWrap.classList.add("hidden");

    const cs = getComputedStyle(tb);
    const padX = (parseFloat(cs.paddingLeft) || 8) + (parseFloat(cs.paddingRight) || 8);
    const innerAvail = Math.max(0, availW - padX);

    const needsTrim = () => {
      const needed = measureFlowRowWidth(left, 4) + 6 + measureFlowRowWidth(pinned, 5);
      return needed > innerAvail - 1;
    };

    const overflowed = [];
    if (needsTrim()) {
      moreWrap.classList.remove("hidden");
      for (const tf of TF_OVERFLOW_PRIORITY) {
        if (!needsTrim()) break;
        const btn = tfBtns.find((b) => b.dataset.tf === tf);
        if (!btn || btn.classList.contains("active")) continue;
        btn.classList.add("tb-overflowed");
        overflowed.push(btn);
      }
      if (needsTrim()) {
        for (const btn of tfBtns) {
          if (!needsTrim()) break;
          if (btn.classList.contains("tb-overflowed") || btn.classList.contains("active")) continue;
          btn.classList.add("tb-overflowed");
          overflowed.push(btn);
        }
      }
    }

    if (overflowed.length > 0) {
      moreWrap.classList.remove("hidden");
      const curTf = activeTab()?.tf || "D";
      const ordered = tfBtns.filter((b) => b.classList.contains("tb-overflowed"));
      morePop.innerHTML = `
        <div class="pop-section-lbl">更多周期</div>
        <div class="sc-tb-more-list">
          ${ordered
            .map(
              (b) => `<button class="sc-tb-more-item ${b.dataset.tf === curTf ? "active" : ""}" data-more-tf="${esc(b.dataset.tf)}">${esc(b.textContent.trim())}</button>`
            )
            .join("")}
        </div>
      `;
      morePop.querySelectorAll("[data-more-tf]").forEach((item) => {
        item.onclick = () => {
          const tab = activeTab();
          if (!tab || tab.type !== "superchart") return;
          tab.tf = item.dataset.moreTf;
          closeAllPopovers();
          syncSuperchartToolbar(tab);
          mountSuperchartLayout(tab);
        };
      });
    } else {
      moreWrap.classList.add("hidden");
      morePop.classList.add("hidden");
      morePop.innerHTML = "";
    }
  }

  function scheduleToolbarOverflowUpdate() {
    if (_tbOverflowRaf) cancelAnimationFrame(_tbOverflowRaf);
    _tbOverflowRaf = requestAnimationFrame(() => {
      _tbOverflowRaf = 0;
      updateToolbarOverflow();
    });
  }

  function initToolbarOverflowObserver() {
    const tb = $(".sc-toolbar");
    if (tb && typeof ResizeObserver === "function") {
      const ro = new ResizeObserver(() => scheduleToolbarOverflowUpdate());
      ro.observe(tb);
    }
    window.addEventListener("resize", scheduleToolbarOverflowUpdate);
    scheduleToolbarOverflowUpdate();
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

    const isCustomView = String(tab.layout || "").startsWith("view:");
    if (isCustomView) {
      const cv = getViewById(tab.layout.slice(5));
      $("#sc-layout-lbl").textContent = cv ? cv.shortName || cv.name : "自定义视图";
    } else {
      const layInfo = LAYOUT_META[tab.layout] || LAYOUT_META.single;
      $("#sc-layout-lbl").textContent = layInfo.name;
    }
    $$("#layout-preset-list .layout-item").forEach((el) => {
      el.classList.toggle("active", el.dataset.lid === tab.layout);
    });
    $$("#custom-view-pop-list .layout-item").forEach((el) => {
      el.classList.toggle("active", `view:${el.dataset.cvid}` === tab.layout);
    });
    scheduleToolbarOverflowUpdate();
  }

  function makeChartOptions(extra = {}) {
    return Object.assign(
      {
        skinId: state.skinId,
        chartType: state.chartType,
        indicators: state.indicators,
        indicatorConfig: state.indicatorConfig,
        onHoverBar: (ctx) => updateShortlistWindow(ctx),
        onAskSegmentAI: handleSegmentAskAI,
        onQuickAlertPrice: (px) => {
          openCustomAlertModal();
          setTimeout(() => {
            const valInp = $("#ca-val");
            if (valInp && px > 0) valInp.value = Number(px).toFixed(2);
          }, 30);
        },
        onReplayHover: (arg1, arg2, arg3) => {
          const isChartFirst = arg1 && typeof arg1 === "object" && Array.isArray(arg1.fullCandles);
          const srcChart = isChartFirst ? arg1 : state.focusedChart || state.primaryChart;
          const idx = isChartFirst ? arg2 : arg1;
          const bar = isChartFirst ? arg3 : arg2;
          if (srcChart) handleReplayHoverPreview(srcChart, idx, bar);
        },
        onReplayHoverEnd: () => handleReplayHoverEnd(),
        onBarReplayCut: (arg1, arg2, arg3) => {
          const isChartFirst = arg1 && typeof arg1 === "object" && Array.isArray(arg1.fullCandles);
          const srcChart = isChartFirst
            ? arg1
            : arg3 && typeof arg3 === "object" && Array.isArray(arg3.fullCandles)
              ? arg3
              : state.focusedChart || state.primaryChart;
          const idx = isChartFirst ? arg2 : arg1;
          const bar = isChartFirst ? arg3 : arg2;
          if (srcChart) handleSyncBarReplayCut(srcChart, idx, bar);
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

  async function mountCustomViewCenter(host, view, tab) {
    const grid = view.center?.grid || "1x1";
    const panes = view.center?.panes?.length
      ? view.center.panes
      : [{ id: "p0", module: "chart_kline", code: "FOLLOW", tf: tab.tf || "D" }];
    const baseCode = tab.code || state.selectedCode;

    // Single full-bleed linked K-line pane: keep classic spacious full-bleed SuperChart
    if (grid === "1x1" && panes.length === 1 && panes[0].module === "chart_kline" && panes[0].code === "FOLLOW") {
      const paneTf = tab.tf || panes[0].tf || "D";
      host.innerHTML = `<div id="sc-single-pane" style="width:100%;height:100%;"></div>`;
      const chart = new window.SuperChart(host.querySelector("#sc-single-pane"), makeChartOptions({ timeframe: paneTf }));
      state.primaryChart = chart;
      state.focusedChart = chart;
      const payload = await apiGet(`/api/chart?code=${encodeURIComponent(baseCode)}&tf=${encodeURIComponent(paneTf)}&limit=420`);
      chart.setData(payload);
      chart.setAlertLines(extractAlertLinesForCode(baseCode));
      chart.setScaleMode(state.scaleMode);
      await window.QTIndexOverlay?.syncForChart?.(chart);
      return;
    }

    const TF_OPTS = [
      { v: "1m", l: "分时" },
      { v: "5m", l: "5分" },
      { v: "15m", l: "15分" },
      { v: "30m", l: "30分" },
      { v: "60m", l: "1小时" },
      { v: "D", l: "日线" },
      { v: "W", l: "周线" },
      { v: "M", l: "月线" },
      { v: "Y", l: "年线" },
    ];
    const symList = [{ code: "FOLLOW", name: "🔗 跟随主标的" }];
    const seen = new Set(["FOLLOW"]);
    state.quoteMap.forEach((q, c) => {
      if (!seen.has(c)) {
        seen.add(c);
        symList.push({ code: c, name: `${q.name || c} (${c.split(".")[0]})` });
      }
    });

    host.innerHTML = `<div class="cv-grid cv-grid-${esc(grid)}" id="cv-grid-root"></div>`;
    const gridEl = host.querySelector("#cv-grid-root");
    const chartJobs = [];

    panes.forEach((pane, idx) => {
      const meta = getModMeta(pane.module);
      const isChart = Boolean(meta.isChart);
      const paneCode = pane.code && pane.code !== "FOLLOW" ? pane.code : baseCode;
      const paneTf = pane.tf || meta.defaultTf || tab.tf || "D";
      const paneEl = document.createElement("div");
      paneEl.className = "cv-pane";
      paneEl.dataset.paneIdx = String(idx);
      const nm = state.quoteMap.get(paneCode)?.name || paneCode;

      paneEl.innerHTML = `
        <div class="cv-pane-hdr">
          <div class="cv-pane-title">
            <span>${meta.icon}</span>
            <span>${esc(isChart ? `${nm} (${paneCode.split(".")[0]})` : meta.label)}</span>
            ${isChart ? `<span class="mini-tag" style="font-size:10px;">${esc(paneTf === "1m" ? "分时" : paneTf)}</span>` : ""}
          </div>
          <div class="cv-pane-ctrls">
            ${
              isChart
                ? `<select class="cv-mini-sel" data-psym="${idx}" title="切换该格位标的">
                    ${symList.map((s) => `<option value="${esc(s.code)}" ${(pane.code || "FOLLOW") === s.code ? "selected" : ""}>${esc(s.name)}</option>`).join("")}
                  </select>
                  <select class="cv-mini-sel" data-ptf="${idx}" title="切换该格位周期">
                    ${TF_OPTS.map((t) => `<option value="${t.v}" ${paneTf === t.v ? "selected" : ""}>${t.l}</option>`).join("")}
                  </select>`
                : ""
            }
          </div>
        </div>
        <div class="cv-pane-body"></div>
      `;
      gridEl.appendChild(paneEl);
      const bodyEl = paneEl.querySelector(".cv-pane-body");

      if (isChart) {
        const chart = new window.SuperChart(
          bodyEl,
          makeChartOptions({
            timeframe: paneTf,
            compact: panes.length > 2,
            indicators: panes.length > 2 ? { ...state.indicators, macd: false, rsi: false } : state.indicators,
            onReplayHover: (a1, a2, a3) => {
              const isC = a1 && typeof a1 === "object" && Array.isArray(a1.fullCandles);
              handleReplayHoverPreview(chart, isC ? a2 : a1, isC ? a3 : a2);
            },
            onBarReplayCut: (cIdx, bar) => handleSyncBarReplayCut(chart, cIdx, bar),
            onFocusPane: () => {
              state.focusedChart = chart;
              gridEl.querySelectorAll(".cv-pane").forEach((x) => x.classList.toggle("is-focused", x === paneEl));
            },
          })
        );
        chart._paneMeta = { pane, idx, followGlobal: !pane.code || pane.code === "FOLLOW" };
        paneEl.addEventListener("pointerdown", () => {
          state.focusedChart = chart;
          gridEl.querySelectorAll(".cv-pane").forEach((x) => x.classList.toggle("is-focused", x === paneEl));
        });
        if (!state.primaryChart) {
          state.primaryChart = chart;
          state.focusedChart = chart;
          paneEl.classList.add("is-focused");
        } else {
          state.subCharts.push(chart);
        }

        const symSel = paneEl.querySelector(`[data-psym="${idx}"]`);
        const tfSel = paneEl.querySelector(`[data-ptf="${idx}"]`);
        const reloadThisPane = async () => {
          const nextSym = pane.code && pane.code !== "FOLLOW" ? pane.code : state.selectedCode;
          const nextTf = pane.tf || "D";
          const pl = await apiGet(`/api/chart?code=${encodeURIComponent(nextSym)}&tf=${encodeURIComponent(nextTf)}&limit=320`);
          if (!chart._destroyed) {
            chart.timeframe = nextTf;
            chart.setData(pl);
            const titleSp = paneEl.querySelector(".cv-pane-title");
            if (titleSp) {
              const nn = pl.name || state.quoteMap.get(nextSym)?.name || nextSym;
              titleSp.innerHTML = `<span>${meta.icon}</span><span>${esc(nn)} (${esc(nextSym.split(".")[0])})</span><span class="mini-tag" style="font-size:10px;">${esc(nextTf === "1m" ? "分时" : nextTf)}</span>`;
            }
            if (state.barCutMode && state.barCutTime) {
              chart.setBarReplayCutoffTime?.(state.barCutTime, { requireInRange: true });
            }
            if (chart === state.primaryChart) {
              await window.QTIndexOverlay?.syncForChart?.(chart);
            }
          }
        };
        if (symSel) {
          symSel.onchange = (e) => {
            pane.code = e.target.value;
            chart._paneMeta.followGlobal = pane.code === "FOLLOW";
            reloadThisPane();
          };
        }
        if (tfSel) {
          tfSel.onchange = (e) => {
            pane.tf = e.target.value;
            reloadThisPane();
          };
        }

        chartJobs.push(
          apiGet(`/api/chart?code=${encodeURIComponent(paneCode)}&tf=${encodeURIComponent(paneTf)}&limit=320`).then((pl) => {
            if (!chart._destroyed) {
              chart.setData(pl);
              if (chart === state.primaryChart) {
                chart.setAlertLines(extractAlertLinesForCode(paneCode));
                chart.setScaleMode(state.scaleMode);
              }
            }
          })
        );
      } else {
        mountDynamicModuleInto(bodyEl, pane.module, "vertical", "center");
      }
    });

    await Promise.all(chartJobs);
    if (state.primaryChart) {
      await window.QTIndexOverlay?.syncForChart?.(state.primaryChart);
    }
  }

  async function mountSuperchartLayout(tab) {
    destroyActiveCharts();
    const host = $("#sc-layout-host");
    if (!host) return;
    const layout = tab.layout || "single";
    const code = tab.code || state.selectedCode;
    const tf = tab.tf || "D";

    if (String(layout).startsWith("view:")) {
      const vid = layout.slice(5);
      const view = getViewById(vid);
      if (view && view.id !== state.activeViewId) {
        state.activeViewId = view.id;
        savePrefs({ activeViewId: view.id });
        applyPositionalDocks();
      }
      await mountCustomViewCenter(host, view, tab);
      return;
    }

    if (layout === "single") {
      host.innerHTML = `<div id="sc-single-pane" style="width:100%;height:100%;"></div>`;
      const chart = new window.SuperChart(host.querySelector("#sc-single-pane"), makeChartOptions({ timeframe: tf }));
      state.primaryChart = chart;
      state.focusedChart = chart;
      const payload = await apiGet(`/api/chart?code=${encodeURIComponent(code)}&tf=${encodeURIComponent(tf)}&limit=420`);
      chart.setData(payload);
      chart.setAlertLines(extractAlertLinesForCode(code));
      chart.setScaleMode(state.scaleMode);
      await window.QTIndexOverlay?.syncForChart?.(chart);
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
        let c = null;
        c = new window.SuperChart(
          host.querySelector(`#mtf-${i}`),
          makeChartOptions({
            timeframe: t,
            compact: i !== 1,
            indicators: { ...state.indicators, macd: false, rsi: false },
            onReplayHover: (a1, a2, a3) => {
              const isC = a1 && typeof a1 === "object" && Array.isArray(a1.fullCandles);
              if (c) handleReplayHoverPreview(c, isC ? a2 : a1, isC ? a3 : a2);
            },
            onBarReplayCut: (cIdx, bar) => {
              if (c) handleSyncBarReplayCut(c, cIdx, bar);
            },
          })
        );
        c.setData(payloads[i]);
        if (i === 1) {
          state.primaryChart = c;
          state.focusedChart = c;
          c.setAlertLines(extractAlertLinesForCode(code));
        } else {
          state.subCharts.push(c);
        }
      });
      if (state.primaryChart) {
        await window.QTIndexOverlay?.syncForChart?.(state.primaryChart);
      }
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
      state.focusedChart = mainChart;

      ctxDatas.forEach((cd, i) => {
        let sub = null;
        sub = new window.SuperChart(
          host.querySelector(`#fc-ctx-${i}`),
          makeChartOptions({
            compact: true,
            timeframe: "D",
            indicators: { ma5: true, ma10: true, ma20: false, boll: false, vol: false },
            onReplayHover: (a1, a2, a3) => {
              const isC = a1 && typeof a1 === "object" && Array.isArray(a1.fullCandles);
              if (sub) handleReplayHoverPreview(sub, isC ? a2 : a1, isC ? a3 : a2);
            },
            onBarReplayCut: (cIdx, bar) => {
              if (sub) handleSyncBarReplayCut(sub, cIdx, bar);
            },
          })
        );
        sub.setData(cd);
        state.subCharts.push(sub);
      });
      await window.QTIndexOverlay?.syncForChart?.(mainChart);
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
     4. PERSISTENT WATCHLIST (FILTERING, SORTABLE CONFIGURABLE COLUMNS & SELECTION)
     ======================================================================== */
  function fmtWlCompactAmt(amt) {
    const a = Number(amt || 0);
    if (a <= 0) return "--";
    if (a >= 1e8) return `${(a / 1e8).toFixed(1)}亿`;
    if (a >= 1e4) return `${(a / 1e4).toFixed(0)}万`;
    return `${a.toFixed(0)}`;
  }

  function renderWatchlistColCell(it, colKey) {
    const pct = Number(it.change_pct || 0);
    const chg = Number(it.change || 0);
    const cls = pct > 0 ? "up" : pct < 0 ? "dn" : "muted";
    const pxDigits = Number(it.latest || 0) < 5 ? 3 : 2;
    switch (colKey) {
      case "latest":
        return `<span class="wl-val num" style="font-weight:600;">${Number(it.latest || 0).toFixed(pxDigits)}</span>`;
      case "change":
        return `<span class="wl-val num ${cls}">${chg > 0 ? "+" : ""}${chg.toFixed(2)}</span>`;
      case "change_pct":
        return `<span class="wl-val num ${cls}" style="font-weight:600;">${pct > 0 ? "+" : ""}${pct.toFixed(2)}%</span>`;
      case "industry":
        return `<span class="wl-val muted" style="font-size:10.5px;overflow:hidden;text-overflow:ellipsis;" title="${esc(it.industry || it.board || "")}">${esc(it.industry || it.board || "--")}</span>`;
      case "turnover_ratio":
        return `<span class="wl-val num">${Number(it.turnover_ratio || 0) > 0 ? `${Number(it.turnover_ratio).toFixed(2)}%` : "--"}</span>`;
      case "vol_ratio": {
        const vr = Number(it.vol_ratio || 0);
        return `<span class="wl-val num ${vr >= 1.5 ? "up" : ""}">${vr > 0 ? vr.toFixed(2) : "--"}</span>`;
      }
      case "amount":
        return `<span class="wl-val num">${fmtWlCompactAmt(it.amount)}</span>`;
      case "amplitude_pct":
        return `<span class="wl-val num">${Number(it.amplitude_pct || 0) > 0 ? `${Number(it.amplitude_pct).toFixed(2)}%` : "--"}</span>`;
      case "market_cap_yi": {
        const cap = Number(it.market_cap_yi || 0);
        return `<span class="wl-val num">${cap > 0 ? (cap >= 10000 ? `${(cap / 10000).toFixed(1)}万亿` : `${cap.toFixed(0)}亿`) : "--"}</span>`;
      }
      case "pe_ttm": {
        const peTtm = Number(it.pe_ttm || 0);
        const peDyn = Number(it.pe_dynamic || (peTtm > 0 ? peTtm * 0.915 : 0));
        const peSta = Number(it.pe_static || (peTtm > 0 ? peTtm * 1.075 : 0));
        if (peTtm <= 0) return `<span class="wl-val num muted">--</span>`;
        return `<span class="wl-val num pe-hover-trigger" tabindex="0" data-pe-name="${esc(it.name || it.code)}" data-pe-dyn="${peDyn.toFixed(2)}" data-pe-static="${peSta.toFixed(2)}" data-pe-ttm="${peTtm.toFixed(2)}">${peTtm.toFixed(1)}</span>`;
      }
      case "pb_mrq":
        return `<span class="wl-val num">${Number(it.pb_mrq || 0) > 0 ? Number(it.pb_mrq).toFixed(2) : "--"}</span>`;
      case "roe_ttm":
        return `<span class="wl-val num">${Number(it.roe_ttm || 0) > 0 ? `${Number(it.roe_ttm).toFixed(1)}%` : "--"}</span>`;
      default:
        return `<span class="wl-val muted">--</span>`;
    }
  }

  function itemMatchesWlFilter(it, flt) {
    if (flt.text) {
      const q = flt.text.toUpperCase();
      const hay = `${it.code || ""} ${it.name || ""} ${it.industry || ""} ${it.sub_industry || ""} ${it.board || ""}`.toUpperCase();
      if (!hay.includes(q)) return false;
    }
    if (flt.board && flt.board !== "ALL" && (it.board || "") !== flt.board) return false;
    if (flt.industry && flt.industry !== "ALL" && (it.industry || "") !== flt.industry) return false;

    const pct = Number(it.change_pct || 0);
    if (flt.pct === "UP" && !(pct > 0)) return false;
    if (flt.pct === "STRONG" && !(pct >= 3)) return false;
    if (flt.pct === "DOWN" && !(pct < 0)) return false;
    if (flt.pct === "DEEP_DOWN" && !(pct <= -2)) return false;

    if (flt.metric === "TURN_ACTIVE" && !(Number(it.turnover_ratio || 0) >= 3)) return false;
    if (flt.metric === "VOL_SURGE" && !(Number(it.vol_ratio || 0) >= 1.5)) return false;
    if (flt.metric === "CAP_MEGA" && !(Number(it.market_cap_yi || 0) >= 1000)) return false;
    if (flt.metric === "CAP_MID") {
      const cap = Number(it.market_cap_yi || 0);
      if (!(cap >= 100 && cap < 1000)) return false;
    }
    if (flt.metric === "LOW_PE") {
      const pe = Number(it.pe_ttm || 0);
      if (!(pe > 0 && pe <= 25)) return false;
    }
    if (flt.metric === "HIGH_ROE" && !(Number(it.roe_ttm || 0) >= 15)) return false;
    return true;
  }

  function countActiveWlFilters() {
    const f = state.wlFilter;
    let n = 0;
    if (f.board !== "ALL") n++;
    if (f.industry !== "ALL") n++;
    if (f.pct !== "ALL") n++;
    if (f.metric !== "ALL") n++;
    return n;
  }

  function getActiveWlColumns() {
    const valid = new Set(WATCHLIST_COLUMNS_CATALOG.map((c) => c.key));
    const cols = (state.watchlistColumns || DEFAULT_WATCHLIST_COLUMNS).filter((k) => valid.has(k));
    return cols.length ? cols : DEFAULT_WATCHLIST_COLUMNS.slice();
  }

  function syncWatchlistColumnGrid() {
    const cols = getActiveWlColumns();
    const byKey = new Map(WATCHLIST_COLUMNS_CATALOG.map((c) => [c.key, c]));
    const vp = $(".wl-table-viewport");
    const hdr = $("#wl-col-hdr");
    if (!vp || !hdr) return;

    const colTracks = cols.map((k) => {
      const meta = byKey.get(k);
      return `minmax(${meta?.minW || 46}px, ${k === "industry" ? "0.95fr" : "0.75fr"})`;
    });
    const gridTemplate = `minmax(72px, 1.24fr) ${colTracks.join(" ")}`;
    const minTotalW = 84 + cols.reduce((s, k) => s + (byKey.get(k)?.minW || 46) + 5, 0);
    vp.style.setProperty("--wl-cols", gridTemplate);
    vp.style.setProperty("--wl-minw", cols.length > 3 ? `${minTotalW}px` : "100%");

    const sortBy = state.wlFilter.sortBy;
    const sortDir = state.wlFilter.sortDir;
    const sortArrow = (k) => (sortBy === k ? (sortDir === "asc" ? "▲" : "▼") : "");

    hdr.innerHTML = `
      <button class="wl-col-btn left ${sortBy === "name" ? "sorted" : ""}" data-wlsort="name">商品 ${sortArrow("name")}</button>
      ${cols
        .map((k) => {
          const meta = byKey.get(k);
          return `<button class="wl-col-btn num ${sortBy === k ? "sorted" : ""}" data-wlsort="${k}" title="点击按「${esc(meta?.label || k)}」排序">${esc(meta?.label || k)} ${sortArrow(k)}</button>`;
        })
        .join("")}
    `;

    hdr.querySelectorAll("[data-wlsort]").forEach((btn) => {
      btn.onclick = () => {
        const k = btn.dataset.wlsort;
        if (state.wlFilter.sortBy === k) {
          if (state.wlFilter.sortDir === "desc") state.wlFilter.sortDir = "asc";
          else state.wlFilter.sortBy = "";
        } else {
          state.wlFilter.sortBy = k;
          state.wlFilter.sortDir = "desc";
        }
        renderWatchlist(state.watchlistGroups);
      };
    });
  }

  function renderWatchlist(groups) {
    state.watchlistGroups = groups || [];
    const scroll = $("#wl-scroll");
    if (!scroll) return;
    syncWatchlistColumnGrid();

    const cols = getActiveWlColumns();
    const flt = state.wlFilter;
    const activeFltCnt = countActiveWlFilters();
    const hasAnyFilter = Boolean(flt.text.trim()) || activeFltCnt > 0;

    // Collect all items and unique industries for dropdown
    let totalCount = 0;
    const industries = new Set();
    const allFlat = [];
    state.watchlistGroups.forEach((grp) => {
      (grp.items || []).forEach((it) => {
        totalCount++;
        state.quoteMap.set(it.code, it);
        if (it.industry && it.industry !== "--") industries.add(it.industry);
        allFlat.push({ ...it, _groupKey: grp.key, _groupLabel: grp.label });
      });
    });

    // Populate industry select lazily without disturbing active selection
    const indSel = $("#wl-flt-industry");
    if (indSel && document.activeElement !== indSel) {
      const sortedInd = Array.from(industries).sort((a, b) => a.localeCompare(b, "zh-CN"));
      const sig = sortedInd.join("|");
      if (indSel.dataset.sig !== sig) {
        indSel.dataset.sig = sig;
        const curVal = flt.industry;
        indSel.innerHTML = `<option value="ALL">全部行业 (${sortedInd.length})</option>` +
          sortedInd.map((nm) => `<option value="${esc(nm)}">${esc(nm)}</option>`).join("");
        indSel.value = sortedInd.includes(curVal) ? curVal : "ALL";
      }
    }

    // Update filter badge
    const badge = $("#wl-filter-badge");
    const fltBtn = $("#btn-wl-filter-toggle");
    if (badge) {
      badge.textContent = String(activeFltCnt);
      badge.classList.toggle("hidden", activeFltCnt === 0);
    }
    if (fltBtn) fltBtn.classList.toggle("active", state.wlFilterDrawerOpen || activeFltCnt > 0);

    const renderRow = (it) => {
      const fl = it.flash_dir > 0 ? "flash-up" : it.flash_dir < 0 ? "flash-dn" : "";
      return `
        <div class="wl-row ${it.code === state.selectedCode ? "selected" : ""} ${fl}" data-wcode="${esc(it.code)}">
          <div class="wl-sym-cell">
            <span class="sym-badge-mini" style="background:${avatarColor(it.code)};">${esc(avatarChar(it.name, it.code))}</span>
            <div style="overflow:hidden;">
              <div class="wl-sym-txt">${esc(it.name)}</div>
              <div class="muted num" style="font-size:10px;">${esc(it.code.split(".")[0])}</div>
            </div>
          </div>
          ${cols.map((k) => renderWatchlistColCell(it, k)).join("")}
          <button class="wl-del-btn" data-wdel="${esc(it.code)}" title="移出自选">×</button>
        </div>
      `;
    };

    let matchedCount = 0;
    let html = "";
    if (flt.sortBy) {
      const filtered = allFlat.filter((it) => itemMatchesWlFilter(it, flt));
      matchedCount = filtered.length;
      const dir = flt.sortDir === "asc" ? 1 : -1;
      const key = flt.sortBy;
      filtered.sort((a, b) => {
        if (key === "name" || key === "industry") {
          return String(a[key] || "").localeCompare(String(b[key] || ""), "zh-CN") * dir;
        }
        return (Number(a[key] || 0) - Number(b[key] || 0)) * dir;
      });
      html = filtered.length
        ? filtered.map(renderRow).join("")
        : `<div class="muted" style="padding:20px 10px;text-align:center;font-size:11.5px;">无符合当前筛选条件的自选标的</div>`;
    } else {
      html = state.watchlistGroups
        .map((grp) => {
          const items = (grp.items || []).filter((it) => itemMatchesWlFilter(it, flt));
          matchedCount += items.length;
          if (hasAnyFilter && !items.length) return "";
          const isCol = !hasAnyFilter && state.collapsedGroups.has(grp.key);
          return `
            <div class="wl-group">
              <div class="wl-group-hdr" data-gkey="${esc(grp.key)}">
                <span>${isCol ? "▸" : "▾"}</span>
                <span>${esc(grp.label)}</span>
                <span class="muted num" style="margin-left:auto;">${items.length}</span>
              </div>
              ${isCol ? "" : items.map(renderRow).join("")}
            </div>
          `;
        })
        .join("");
      if (!html.trim()) {
        html = `<div class="muted" style="padding:20px 10px;text-align:center;font-size:11.5px;">无符合当前筛选条件的自选标的</div>`;
      }
    }

    const prevTop = scroll.scrollTop;
    scroll.innerHTML = html;
    scroll.scrollTop = prevTop;
    $("#wl-count-badge").textContent = hasAnyFilter ? `${matchedCount}/${totalCount}` : String(totalCount);
    const sumEl = $("#wl-flt-summary-txt");
    if (sumEl) {
      sumEl.textContent = hasAnyFilter ? `已匹配 ${matchedCount} / ${totalCount} 只` : `共 ${totalCount} 只自选`;
    }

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
        state.lastFocusArea = "watchlist";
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
    refreshRightEastmoney();
    pushToast("已加入常驻自选表", `${res.item?.name || c} (${c}) 已添加至自选列表`, c);
  }

  function isInWatchlist(code) {
    const c = String(code || "").toUpperCase();
    return (state.watchlistGroups || []).some((g) => (g.items || []).some((it) => it.code === c));
  }

  async function toggleWatchlistSymbol(code, currentlyIn) {
    const c = String(code || "").trim().toUpperCase();
    if (!c) return;
    const res = await apiPost("/api/watchlist", { action: currentlyIn ? "remove" : "add", code: c });
    if (res.groups) renderWatchlist(res.groups);
    refreshRightEastmoney();
    pushToast(currentlyIn ? "已移出自选" : "已加入自选", `${state.quoteMap.get(c)?.name || c} (${c})`, c);
  }

  function stepWatchlistSymbol(delta) {
    const flat = [];
    (state.watchlistGroups || []).forEach((g) => (g.items || []).forEach((it) => flat.push(it.code)));
    if (!flat.length) return;
    const idx = flat.indexOf(state.selectedCode);
    const nextIdx = idx < 0 ? 0 : (idx + delta + flat.length) % flat.length;
    selectSymbol(flat[nextIdx]);
  }

  function refreshRightEastmoney(ovOverride = null) {
    const ov = ovOverride || state.overviewCache.get(state.selectedCode);
    const emBox = $("#insp-details");
    if (!ov || !emBox) return;
    window.QTViews.renderEastmoneyPanel(
      emBox,
      ov,
      state.serverSnapshot,
      {
        orderbookLevels: state.orderbookLevels,
        inWatchlist: isInWatchlist(ov.code),
      },
      {
        stepSymbol: (d) => stepWatchlistSymbol(d),
        toggleWatchlist: (c, cur) => toggleWatchlistSymbol(c, cur),
        openAlertModal: () => openCustomAlertModal(),
        openSubPage: (tp, sym, sub) => openSubPageTab(tp, sym, sub),
        openPane: (pane) => switchInspectorPane(pane),
        selectSymbol: (sym) => selectSymbol(sym),
        onToggleOrderbookLevels: (lv) => {
          state.orderbookLevels = lv;
          savePrefs({ orderbookLevels: lv });
          refreshRightEastmoney(ov);
        },
      }
    );
  }

  function refreshRightFullDetails(ovOverride = null) {
    const ov = ovOverride || state.overviewCache.get(state.selectedCode);
    const fullBox = $("#insp-full_details");
    if (!ov || !fullBox) return;
    window.QTViews.renderStockDetails(fullBox, ov, {
      openSubPage: (tp, sym, sub) => openSubPageTab(tp, sym, sub),
      openPane: (pane) => switchInspectorPane(pane),
      selectSymbol: (sym) => selectSymbol(sym),
    });
  }

  function refreshRightFinancials(codeOverride = null) {
    const code = codeOverride || state.selectedCode;
    const finBox = $("#insp-financials");
    if (!finBox || !code) return;
    if (typeof window.QTViews?.renderRightFinancialsPane === "function") {
      window.QTViews.renderRightFinancialsPane(finBox, code, {
        openFullFinancials: (c, sub) => openSubPageTab("financials", c || code, sub || "overview"),
        openSubPage: (tp, sym, sub) => openSubPageTab(tp, sym || code, sub),
        selectSymbol: (sym) => selectSymbol(sym),
      });
    }
  }

  async function selectSymbol(code, opts = {}) {
    const c = String(code || "").trim().toUpperCase();
    if (!c) return;
    state.selectedCode = c;
    savePrefs({ selectedCode: c });

    apiPost("/api/control", { action: "select", code: c }).catch(() => {});

    // Highlight watchlist immediately
    $$("#wl-scroll .wl-row").forEach((r) => r.classList.toggle("selected", r.dataset.wcode === c));

    // Load right-sidebar Eastmoney Orderbook & Full Details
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

      refreshRightEastmoney(ov);
      if (state.activePane === "full_details") {
        refreshRightFullDetails(ov);
      }
      if (state.activePane === "financials") {
        refreshRightFinancials(code);
      }

      // Populate Memo form for selected symbol
      const note = ov.note || {};
      $("#memo-text").value = note.note || "";
      $("#memo-hi").value = note.target_price_high || "";
      $("#memo-lo").value = note.target_price_low || "";
      $("#memo-ma5").checked = note.watch_ma5 !== false;

      if (state.primaryChart && state.primaryChart.code === code) {
        state.primaryChart.setAlertLines(extractAlertLinesForCode(code));
      }
      // Refresh shortlist window in case float_shares became available for turnover calc
      if (state.lastHoverBarCtx && state.lastHoverBarCtx.code === code) {
        updateShortlistWindow(state.lastHoverBarCtx);
      }
    } catch (_) {}
  }

  /* ========================================================================
     5. INSPECTOR PANES: EASTMONEY ORDERBOOK, FULL DETAILS, AI, ALERTS & MEMO
     ======================================================================== */
  function switchInspectorPane(pane) {
    if (state.activePane === pane && !state.dockCollapsed.right) {
      // keep open
    } else if (state.dockCollapsed.right) {
      state.dockCollapsed.right = false;
      state.sidebarCollapsed = false;
      savePrefs({ dockCollapsed: state.dockCollapsed });
      applyPositionalDocks();
    }
    state.activePane = pane;
    $$("#right-rail .rail-icon[data-pane]").forEach((b) => b.classList.toggle("active", b.dataset.pane === pane && !state.dockCollapsed.right));
    $$("#inspector-section .insp-pane").forEach((p) => p.classList.toggle("active", p.id === `insp-${pane}`));
    if (pane === "details") refreshRightEastmoney();
    if (pane === "full_details") refreshRightFullDetails();
    if (pane === "financials") refreshRightFinancials();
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
          <div style="padding:10px 12px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:flex-start;gap:8px;opacity:${r.enabled ? 1 : 0.55};">
            <div style="min-width:0;flex:1;">
              <div style="font-weight:600;color:var(--text-bright);font-size:12.5px;display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                ${r.rule_type === "blocks" ? `<span class="mini-tag" style="background:rgba(139,92,246,0.2);color:#c4b5fd;">🧱 积木</span>` : ""}
                <span>${esc(r.name || r.code)}</span>
                <span class="muted num" style="font-size:11px;">${esc(r.code)}</span>
              </div>
              <div style="font-size:11.5px;color:#60a5fa;margin-top:3px;line-height:1.45;word-break:break-word;">${esc(r.text)}</div>
              ${r.note ? `<div class="muted" style="font-size:11px;margin-top:2px;">${esc(r.note)}</div>` : ""}
            </div>
            <div style="display:flex;flex-direction:column;gap:4px;flex-shrink:0;">
              ${r.rule_type === "blocks" ? `<button class="tv-btn ghost xs" data-editrule="${r.id}">编辑</button>` : ""}
              <button class="tv-btn ghost xs" data-togrule="${r.id}" data-en="${r.enabled ? "1" : "0"}">${r.enabled ? "暂停" : "启用"}</button>
              <button class="tv-btn ghost xs" data-delrule="${r.id}">删除</button>
            </div>
          </div>`
            )
            .join("")
        : `<div class="muted pad-12">暂无自定义条件规则，点击右上角「🧱 积木画布」编排高自由度报警逻辑，或点「+ 快捷」创建价位警报</div>`;
      box.querySelectorAll("[data-editrule]").forEach((b) => {
        b.onclick = () => openAlertStudioTab(Number(b.dataset.editrule));
      });
      box.querySelectorAll("[data-togrule]").forEach((b) => {
        b.onclick = async () => {
          const nextEn = b.dataset.en !== "1";
          const res = await apiPost("/api/custom-alerts/toggle", { id: Number(b.dataset.togrule), enabled: nextEn });
          if (res.rules && state.serverSnapshot) state.serverSnapshot.custom_alerts = res.rules;
          renderInspectorAlerts();
        };
      });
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
  let sseSource = null;
  let sseReconnectTimer = null;
  let lastSseMessageAt = 0;
  let lastSseTradeDate = "";
  let sseWatchdogStarted = false;
  let sseStartedAt = 0;
  let sseRecoveryInFlight = false;
  let lastSseRecoveryAt = 0;

  function updateReplayStripUI() {
    const strip = $("#sc-replay-strip");
    if (strip) strip.classList.add("hidden");
    window.QTReplayModal?.refresh?.();
  }

  function updateFeedStatusUI(rawStatus, paused = false, mode = "") {
    const dot = $("#status-dot");
    const lbl = $("#feed-mode-lbl");
    if (!dot || !lbl) return;
    const st = String(rawStatus || "").toUpperCase();
    dot.style.background = "";
    dot.style.boxShadow = "";
    lbl.style.color = "";
    if (st === "RECONNECTING") {
      dot.className = "status-dot paused reconnecting";
      dot.style.background = "#f59e0b";
      dot.style.boxShadow = "0 0 6px rgba(245, 158, 11, 0.78)";
      lbl.textContent = "重连中";
      lbl.style.color = "#f59e0b";
    } else if (paused) {
      dot.className = "status-dot paused";
      lbl.textContent = st || "PAUSED";
    } else if (st === "LIVE") {
      dot.className = "status-dot live";
      lbl.textContent = "LIVE";
    } else {
      dot.className = "status-dot replay";
      lbl.textContent = st || String(mode || "").toUpperCase() || "READY";
    }
  }

  function applySnapshot(snap) {
    if (!snap) return;
    const prevFrame = state.lastReplayFrameIdx;
    const curFrame = Number(snap.frame_idx || 0);
    const frameJumped = prevFrame >= 0 && (curFrame < prevFrame || Math.abs(curFrame - prevFrame) > 18);
    state.lastReplayFrameIdx = curFrame;
    state.serverSnapshot = snap;
    if (!lastSseTradeDate && snap.trade_date) {
      lastSseTradeDate = String(snap.trade_date).trim();
    }

    // Top Chrome Feed Status & Shared GPT OAuth Pool Pill
    updateFeedStatusUI(snap.feed_status || snap.status || "", Boolean(snap.paused), snap.mode);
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
    }

    // Live-update ALL active charts across multi-view replay (primaryChart + every subChart!)
    if (!state.barCutMode) {
      allActiveCharts().forEach((chart) => {
        const cq = state.quoteMap.get(chart.code);
        if (cq && Number(cq.latest) > 0 && chart.rawCandles.length) {
          const lastBar = chart.rawCandles[chart.rawCandles.length - 1];
          lastBar.close = Number(cq.latest);
          lastBar.high = Math.max(lastBar.high, lastBar.close);
          lastBar.low = Math.min(lastBar.low, lastBar.close);
          chart.quote = cq;
          chart._recomputeIndicators();
          chart.render();
        }
      });
      if (snap.mode === "replay" && (frameJumped || !snap.paused)) {
        reloadActiveIntradayCharts(frameJumped);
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

    if (state.activePane === "details" && !state.sidebarCollapsed) refreshRightEastmoney();
    if (state.activePane === "orderbook") renderOrderbookPane();
    if (state.activePane === "alerts") renderInspectorAlerts();
    if (state.primaryChart && state.primaryChart.hoverIdx == null && state.primaryChart.rawCandles.length) {
      const n = state.primaryChart.rawCandles.length;
      const lastBar = state.primaryChart.rawCandles[n - 1];
      updateShortlistWindow({
        bar: lastBar,
        prevBar: n >= 2 ? state.primaryChart.rawCandles[n - 2] : null,
        idx: n - 1,
        candles: state.primaryChart.rawCandles,
        calc: state.primaryChart.calc,
        code: state.primaryChart.code,
        name: state.primaryChart.name,
        timeframe: state.primaryChart.timeframe,
        quote: snap?.selected?.quote || state.quoteMap.get(state.primaryChart.code) || {},
      });
    }
    updateReplayStripUI();
    refreshLiveModules(snap);
    if (activeTab()?.type === "anomalies" && typeof window.__qtRefreshAnomaliesTab === "function") {
      window.__qtRefreshAnomaliesTab(snap);
    }
  }

  function closeSseConnection() {
    if (sseReconnectTimer) {
      clearTimeout(sseReconnectTimer);
      sseReconnectTimer = null;
    }
    if (sseSource) {
      try {
        sseSource.onopen = null;
        sseSource.onmessage = null;
        sseSource.onerror = null;
        sseSource.close();
      } catch (_) {}
      sseSource = null;
    }
  }

  function ensureSseWakeWatchdogs() {
    if (sseWatchdogStarted) return;
    sseWatchdogStarted = true;

    document.addEventListener("visibilitychange", () => {
      const refTs = lastSseMessageAt > 0 ? lastSseMessageAt : sseStartedAt;
      if (document.visibilityState === "visible" && refTs > 0 && Date.now() - refTs > 6000) {
        recoverFromSleepOrNetwork("visibility");
      }
    });

    window.addEventListener("online", () => {
      recoverFromSleepOrNetwork("online");
    });

    window.addEventListener("pageshow", (ev) => {
      if (ev.persisted) {
        recoverFromSleepOrNetwork("pageshow");
      }
    });

    window.addEventListener("pagehide", () => {
      closeSseConnection();
    });

    window.addEventListener("focus", () => {
      if (document.visibilityState === "visible" && lastSseMessageAt > 0 && Date.now() - lastSseMessageAt > 15000) {
        recoverFromSleepOrNetwork("focus");
      }
    });

    setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        lastSseMessageAt > 0 &&
        Date.now() - lastSseMessageAt > 15000
      ) {
        recoverFromSleepOrNetwork("watchdog");
      }
    }, 10000);
  }

  async function recoverFromSleepOrNetwork(reason = "manual") {
    const now = Date.now();
    const refTs = lastSseMessageAt > 0 ? lastSseMessageAt : sseStartedAt;
    const staleMs = refTs > 0 ? now - refTs : 0;
    const longSleep = refTs > 0 && staleMs > 60000;

    if (sseRecoveryInFlight && reason !== "online") return;
    if (reason === "watchdog" && now - lastSseRecoveryAt < 10000) return;

    sseRecoveryInFlight = true;
    lastSseRecoveryAt = now;
    try {
      startSSE(true);
      let tradeDateRolled = false;
      try {
        const snap = await apiGet(`/api/state?code=${encodeURIComponent(state.selectedCode)}`);
        if (snap && !snap.error) {
          const nextTd = String(snap.trade_date || "").trim();
          if (nextTd) {
            if (lastSseTradeDate && nextTd > lastSseTradeDate) {
              tradeDateRolled = true;
            }
            if (!lastSseTradeDate || nextTd > lastSseTradeDate) {
              lastSseTradeDate = nextTd;
            }
          }
          applySnapshot(snap);
        }
      } catch (_) {}

      await reloadActiveChartsAfterWake({ longSleep, tradeDateRolled, force: true });
    } finally {
      sseRecoveryInFlight = false;
    }
  }

  function startSSE(forceImmediate = false) {
    ensureSseWakeWatchdogs();
    closeSseConnection();
    sseStartedAt = Date.now();
    if (forceImmediate) {
      updateFeedStatusUI("RECONNECTING", false, state.serverSnapshot?.mode);
    }

    const es = new EventSource("/api/stream");
    sseSource = es;

    es.onmessage = (ev) => {
      if (sseSource !== es) return;
      lastSseMessageAt = Date.now();
      try {
        const snap = JSON.parse(ev.data);
        const nextTradeDate = String(snap?.trade_date || "").trim();
        const tradeDateRolled = Boolean(lastSseTradeDate && nextTradeDate && nextTradeDate > lastSseTradeDate);
        if (nextTradeDate && (!lastSseTradeDate || tradeDateRolled)) {
          lastSseTradeDate = nextTradeDate;
        }
        applySnapshot(snap);
        if (tradeDateRolled) {
          reloadActiveChartsAfterWake({ tradeDateRolled: true, force: true });
        }
      } catch (_) {}
    };

    es.onerror = () => {
      if (sseSource !== es) return;
      closeSseConnection();
      updateFeedStatusUI("RECONNECTING", false, state.serverSnapshot?.mode);
      sseReconnectTimer = setTimeout(() => {
        sseReconnectTimer = null;
        startSSE();
      }, 2000);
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
    if (wasHidden) {
      el.classList.remove("hidden");
      if (el.closest(".sc-toolbar")) {
        if (el.dataset.origLeft === undefined) el.dataset.origLeft = el.style.left || "";
        if (el.dataset.origRight === undefined) el.dataset.origRight = el.style.right || "";
        el.style.left = el.dataset.origLeft;
        el.style.right = el.dataset.origRight;
        const stage = document.getElementById("stage-left");
        const bounds = stage ? stage.getBoundingClientRect() : { left: 8, right: window.innerWidth - 8 };
        const anchor = el.closest(".popover-anchor");
        const aRect = anchor ? anchor.getBoundingClientRect() : el.getBoundingClientRect();
        const popW = el.offsetWidth || el.getBoundingClientRect().width;
        const origLeftPx = parseFloat(el.dataset.origLeft) || 0;
        let targetLeft = aRect.left + origLeftPx;
        if (targetLeft + popW > bounds.right - 8) {
          targetLeft = bounds.right - 8 - popW;
        }
        if (targetLeft < bounds.left + 8) {
          targetLeft = bounds.left + 8;
        }
        if (Math.abs(targetLeft - (aRect.left + origLeftPx)) > 0.5) {
          el.style.right = "auto";
          el.style.left = `${Math.round(targetLeft - aRect.left)}px`;
        }
      }
    }
  }

  function applyPolarityUI() {
    document.body.classList.toggle("intl-polarity", state.polarity === "intl");
    const btnPol = $("#btn-polarity");
    if (btnPol) btnPol.textContent = state.polarity === "intl" ? "绿涨红跌" : "红涨绿跌";
    if (state.primaryChart) state.primaryChart.render();
    state.subCharts.forEach((c) => c.render());
  }

  function buildStaticMenus() {
    // Enriched Indicators Popover (mounted by window.QTIndicatorsPanel with fallback)
    const indPop = $("#sc-ind-pop");
    if (indPop && typeof window.QTIndicatorsPanel?.mount === "function") {
      const mountedCfg = window.QTIndicatorsPanel.mount(indPop, {
        onChange(cfg) {
          state.indicatorConfig = cfg;
          if (typeof window.QTIndicatorsPanel?.toLegacyIndicators === "function") {
            state.indicators = { ...state.indicators, ...window.QTIndicatorsPanel.toLegacyIndicators(cfg) };
            savePrefs({ indicators: state.indicators });
          }
          allActiveCharts().forEach((c) => {
            if (typeof c.setIndicatorConfig === "function") c.setIndicatorConfig(cfg);
            else if (typeof c.setIndicators === "function") c.setIndicators(state.indicators);
          });
        },
        onOpenTechnicals() {
          closeAllPopovers();
          openSubPageTab("technicals", state.selectedCode);
        },
      });
      if (mountedCfg) state.indicatorConfig = mountedCfg;
    } else if (indPop) {
      indPop.innerHTML = `
        <div class="pop-section-lbl">主图叠加指标</div>
        <label class="pop-check"><input type="checkbox" data-ind="ma5" ${state.indicators.ma5 ? "checked" : ""} /><span>MA5 攻击线 (金色)</span></label>
        <label class="pop-check"><input type="checkbox" data-ind="ma10" ${state.indicators.ma10 ? "checked" : ""} /><span>MA10 操盘线</span></label>
        <label class="pop-check"><input type="checkbox" data-ind="ma20" ${state.indicators.ma20 ? "checked" : ""} /><span>MA20 生命线</span></label>
        <label class="pop-check"><input type="checkbox" data-ind="ma60" ${state.indicators.ma60 ? "checked" : ""} /><span>MA60 决策线</span></label>
        <label class="pop-check"><input type="checkbox" data-ind="boll" ${state.indicators.boll ? "checked" : ""} /><span>BOLL 布林带 (20, 2)</span></label>
        <div class="pop-sep"></div>
        <div class="pop-section-lbl">副图指标面板</div>
        <label class="pop-check"><input type="checkbox" data-ind="vol" ${state.indicators.vol ? "checked" : ""} /><span>成交量 VOL + MA5</span></label>
        <label class="pop-check"><input type="checkbox" data-ind="macd" ${state.indicators.macd ? "checked" : ""} /><span>MACD (12, 26, 9)</span></label>
        <label class="pop-check"><input type="checkbox" data-ind="rsi" ${state.indicators.rsi ? "checked" : ""} /><span>RSI 强弱指标 (14)</span></label>
        <div class="pop-sep"></div>
        <button id="btn-open-tv-tech" class="pop-item"><span>🧭 打开 26 项技术指标仪表盘 →</span></button>
      `;
      indPop.querySelectorAll("[data-ind]").forEach((chk) => {
        const k = chk.dataset.ind;
        chk.onchange = () => {
          state.indicators[k] = chk.checked;
          savePrefs({ indicators: state.indicators });
          allActiveCharts().forEach((c) => c.setIndicators?.(state.indicators));
        };
      });
      const techBtn = indPop.querySelector("#btn-open-tv-tech");
      if (techBtn) {
        techBtn.onclick = () => {
          closeAllPopovers();
          openSubPageTab("technicals", state.selectedCode);
        };
      }
    }

    // Layout preset list
    const layBox = $("#layout-preset-list");
    if (layBox) {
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
    }

    // Sound packs (managed in unified Settings Center; optional popover fallback if present)
    syncSoundPopoverUI();
    const sndEnEl = $("#sound-enable-chk");
    if (sndEnEl) {
      sndEnEl.onchange = (e) => {
        state.sound.enabled = e.target.checked;
        savePrefs({ sound: state.sound });
      };
    }
    const sndVolEl = $("#sound-vol-range");
    if (sndVolEl) {
      sndVolEl.oninput = (e) => {
        state.sound.volume = Number(e.target.value) / 100;
        const vLbl = $("#sound-vol-val");
        if (vLbl) vLbl.textContent = `${e.target.value}%`;
        savePrefs({ sound: state.sound });
      };
    }
  }

  function syncSoundPopoverUI() {
    const sndBox = $("#sound-pack-list");
    if (sndBox) {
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
    }
    const enChk = $("#sound-enable-chk");
    if (enChk) enChk.checked = state.sound.enabled;
    const vRng = $("#sound-vol-range");
    if (vRng) vRng.value = String(Math.round(state.sound.volume * 100));
    const vLbl = $("#sound-vol-val");
    if (vLbl) vLbl.textContent = `${Math.round(state.sound.volume * 100)}%`;
  }

  /* ========================================================================
     8A. THEME MODE (DAY/NIGHT), WATCHLIST POSITION & DRAGGABLE SHORTLIST
     ======================================================================== */
  function applyThemeMode(mode, opts = {}) {
    const next = mode === "light" ? "light" : "dark";
    state.themeMode = next;
    document.body.classList.toggle("tv-light", next === "light");
    document.body.classList.toggle("tv-dark", next !== "light");

    const iconEl = $("#theme-mode-icon");
    if (iconEl) iconEl.textContent = next === "light" ? "☀️" : "🌙";
    const menuLbl = $("#menu-theme-lbl");
    if (menuLbl) menuLbl.textContent = next === "light" ? "🌙 切换为黑夜模式" : "☀️ 切换为白天模式";

    if (!opts.keepSkin) {
      if (next === "light") {
        if (state.skinId !== "paper_light") state.lastDarkSkinId = state.skinId;
        state.skinId = "paper_light";
      } else if (state.skinId === "paper_light") {
        state.skinId = state.lastDarkSkinId || "tv_obsidian";
      }
    }

    savePrefs({ themeMode: state.themeMode, skinId: state.skinId, lastDarkSkinId: state.lastDarkSkinId });

    allActiveCharts().forEach((c) => c.setSkin?.(state.skinId));

    // Re-render SVG charts in full details / financials / hub / settings if active so light/dark states stay synced
    if (state.activePane === "full_details") refreshRightFullDetails();
    if (state.activePane === "financials") refreshRightFinancials();
    const cur = activeTab();
    if (cur && ["financials", "seasonality", "technicals", "options", "yield_curve", "settings"].includes(cur.type)) {
      renderHubStage(cur);
    }
  }

  function applyDensityUI() {
    document.body.classList.toggle("ui-compact", state.density === "compact");
  }

  function applyWatchlistPosition() {
    state.dockCollapsed.left = Boolean(state.leftCollapsed);
    state.dockSizes.left = Number(state.leftWidth || 268);
    state.dockSizes.right = Number(state.rightWidth || 428);
    applyPositionalDocks();
  }

  function getSampleShortlistCtx() {
    const q = state.quoteMap.get(state.selectedCode) || {};
    const c = Number(q.latest || 16.65);
    const prev = Number(q.pre_close || c / (1 + Number(q.change_pct || -2.54) / 100));
    return {
      code: state.selectedCode,
      name: state.selectedName || "同花顺",
      timeframe: "D",
      idx: 1,
      bar: {
        raw_time: state.serverSnapshot?.trade_date || "2026-12-04",
        open: Number(q.open || prev * 1.008),
        high: Number(q.high || Math.max(c, prev) * 1.032),
        low: Number(q.low || Math.min(c, prev) * 0.985),
        close: c,
        volume: Number(q.volume || 14920000),
        amount: Number(q.amount || 3.47e9),
        turnover_ratio: Number(q.turnover_ratio || 5.31),
      },
      prevBar: { close: prev, volume: Number(q.volume || 14920000) * 0.85 },
      candles: [],
      calc: { ma5: [c, c * 0.994], ma10: [c, c * 0.988], ma20: [c, c * 0.975], boll: { mid: [c, c * 0.975] } },
      quote: q,
    };
  }

  function fmtShortlistDate(rawTime, tf) {
    const s = String(rawTime || "");
    if (!s) return "--";
    if (["D", "W", "M", "Y", "1D", "1W", "1M", "1Y"].includes(tf) || s.length <= 10) {
      const dPart = s.slice(0, 10);
      const parts = dPart.split("-");
      if (parts.length === 3) {
        const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        const wk = ["日", "一", "二", "三", "四", "五", "六"][dt.getDay()] || "";
        return `${parts[0]}/${parts[1]}/${parts[2]} ${wk}`;
      }
      return dPart;
    }
    return s.slice(5, 16);
  }

  function fmtShortlistVol(vol) {
    const h = Number(vol || 0) / 100;
    if (h <= 0) return "--";
    if (h >= 1e8) return `${(h / 1e8).toFixed(2)}亿手`;
    if (h >= 1e4) return `${(h / 1e4).toFixed(1)}万手`;
    return `${Math.round(h)}手`;
  }

  function fmtShortlistAmt(amt) {
    const a = Number(amt || 0);
    if (a <= 0) return "--";
    if (a >= 1e8) return `${(a / 1e8).toFixed(2)}亿`;
    if (a >= 1e4) return `${(a / 1e4).toFixed(1)}万`;
    return `${a.toFixed(0)}`;
  }

  function buildShortlistItemsHtml(ctx) {
    if (!ctx || !ctx.bar) return `<div class="muted" style="font-size:11px;padding:4px 0;">移动光标查看K线</div>`;
    const b = ctx.bar;
    const prevC = Number(ctx.prevBar?.close || b.open || b.close);
    const digits = b.close > 0 && b.close < 5 ? 3 : 2;
    const chg = b.close - prevC;
    const pct = prevC > 0 ? (chg / prevC) * 100 : 0;
    const amp = prevC > 0 ? ((b.high - b.low) / prevC) * 100 : 0;
    const bodyPct = b.open > 0 ? ((b.close - b.open) / b.open) * 100 : 0;
    const openPct = prevC > 0 ? ((b.open - prevC) / prevC) * 100 : 0;

    // Turnover: bar.turnover_ratio -> float_shares estimation
    let turn = Number(b.turnover_ratio || 0);
    if (turn <= 0 && b.volume > 0) {
      const ov = state.overviewCache.get(ctx.code || state.selectedCode);
      const fltSh = Number(ov?.key_stats?.float_shares_yi || 0) * 1e8;
      if (fltSh > 0) turn = (b.volume / fltSh) * 100;
    }

    // VWAP
    let vwap = 0;
    if (b.volume > 0 && b.amount > 0) {
      const est = b.amount / b.volume;
      if (b.close > 0 && est >= b.close * 0.2 && est <= b.close * 5) vwap = est;
    }
    if (vwap <= 0) vwap = (b.open + b.high + b.low + b.close) / 4;

    // 5-bar volume ratio
    let vr5 = 0;
    const candles = ctx.candles || [];
    if (candles.length > 1 && ctx.idx > 0) {
      const start = Math.max(0, ctx.idx - 5);
      const prevSlice = candles.slice(start, ctx.idx).map((x) => x.volume || 0).filter((v) => v > 0);
      if (prevSlice.length) {
        const avg = prevSlice.reduce((s, v) => s + v, 0) / prevSlice.length;
        if (avg > 0) vr5 = b.volume / avg;
      }
    }

    const pxCls = (v) => (v > prevC + 1e-6 ? "up" : v < prevC - 1e-6 ? "dn" : "");
    const sgCls = (v) => (v > 1e-6 ? "up" : v < -1e-6 ? "dn" : "");

    const calc = ctx.calc || {};
    const i = ctx.idx ?? 0;

    const map = {
      date: { l: "日期", v: fmtShortlistDate(b.raw_time, ctx.timeframe), cls: "" },
      open: { l: "开盘", v: b.open.toFixed(digits), cls: pxCls(b.open) },
      high: { l: "最高", v: b.high.toFixed(digits), cls: pxCls(b.high) },
      low: { l: "最低", v: b.low.toFixed(digits), cls: pxCls(b.low) },
      close: { l: "收盘", v: b.close.toFixed(digits), cls: pxCls(b.close) },
      change: { l: "涨跌", v: `${chg >= 0 ? "▲" : "▼"} ${Math.abs(chg).toFixed(digits)}`, cls: sgCls(chg) },
      change_pct: { l: "涨跌幅", v: `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`, cls: sgCls(pct) },
      volume: { l: "成交量", v: fmtShortlistVol(b.volume), cls: "" },
      amount: { l: "金额", v: fmtShortlistAmt(b.amount), cls: "" },
      amplitude: { l: "振幅", v: `${amp.toFixed(2)}%`, cls: "" },
      turnover: { l: "换手率", v: turn > 0 ? `${turn.toFixed(2)}%` : "--", cls: "" },
      vwap: { l: "均价", v: vwap.toFixed(digits), cls: pxCls(vwap) },
      body_pct: { l: "实体涨幅", v: `${bodyPct >= 0 ? "+" : ""}${bodyPct.toFixed(2)}%`, cls: sgCls(bodyPct) },
      open_pct: { l: "开盘涨幅", v: `${openPct >= 0 ? "+" : ""}${openPct.toFixed(2)}%`, cls: sgCls(openPct) },
      vol_ratio: { l: "量比(5日)", v: vr5 > 0 ? vr5.toFixed(2) : "--", cls: vr5 >= 1.5 ? "up" : "" },
      ma5: { l: "MA5", v: calc.ma5?.[i] != null ? calc.ma5[i].toFixed(digits) : "--", cls: "" },
      ma10: { l: "MA10", v: calc.ma10?.[i] != null ? calc.ma10[i].toFixed(digits) : "--", cls: "" },
      ma20: { l: "MA20", v: calc.ma20?.[i] != null ? calc.ma20[i].toFixed(digits) : "--", cls: "" },
      boll: { l: "BOLL中", v: calc.boll?.mid?.[i] != null ? calc.boll.mid[i].toFixed(digits) : "--", cls: "" },
    };

    const fields = state.shortlist.fields && state.shortlist.fields.length ? state.shortlist.fields : DEFAULT_SHORTLIST_FIELDS;
    return fields
      .map((k) => {
        const it = map[k];
        if (!it) return "";
        return `
          <div class="ksf-item">
            <span class="ksf-lbl">${esc(it.l)}</span>
            <span class="ksf-val ${it.cls}">${esc(it.v)}</span>
          </div>`;
      })
      .join("");
  }

  function applyShortlistWindowUI() {
    const win = $("#kline-shortlist-float");
    const btn = $("#sc-shortlist-btn");
    const enabled = state.shortlist.enabled !== false;
    const onChartTab = activeTab()?.type === "superchart";
    if (btn) btn.classList.toggle("active", enabled);
    if (!win) return;
    win.classList.toggle("hidden", !enabled || !onChartTab);
    win.classList.toggle("compact", Boolean(state.shortlist.compact));
    win.style.setProperty("--ksf-alpha", String(state.shortlist.opacity ?? 0.88));
    clampAndPlaceShortlistWindow(state.shortlist.pos?.x ?? 306, state.shortlist.pos?.y ?? 205);
    if (enabled && onChartTab && state.lastHoverBarCtx) {
      $("#ksf-body").innerHTML = buildShortlistItemsHtml(state.lastHoverBarCtx);
    }
  }

  function clampAndPlaceShortlistWindow(x, y) {
    const win = $("#kline-shortlist-float");
    if (!win) return;
    const vw = Math.max(320, window.innerWidth);
    const vh = Math.max(240, window.innerHeight);
    const ww = win.offsetWidth || 122;
    const wh = Math.min(win.offsetHeight || 260, vh - 12);
    // Full-viewport freedom: allow dragging over Watchlist, Toolbar, Eastmoney Orderbook, etc.
    const cx = Math.max(4, Math.min(vw - ww - 4, Number(x ?? 306)));
    const cy = Math.max(4, Math.min(vh - wh - 4, Number(y ?? 205)));
    win.style.left = `${Math.round(cx)}px`;
    win.style.top = `${Math.round(cy)}px`;
  }

  function updateShortlistWindow(ctx) {
    state.lastHoverBarCtx = ctx;
    if (state.shortlist.enabled === false) return;
    const body = $("#ksf-body");
    if (body) body.innerHTML = buildShortlistItemsHtml(ctx);
  }

  function initShortlistDrag() {
    const win = $("#kline-shortlist-float");
    const handle = $("#ksf-drag-handle");
    if (!win || !handle) return;

    let dragging = false;
    let startX = 0;
    let startY = 0;
    let initLeft = 306;
    let initTop = 205;

    handle.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      win.classList.add("dragging");
      handle.setPointerCapture(e.pointerId);
      startX = e.clientX;
      startY = e.clientY;
      initLeft = parseFloat(win.style.left || state.shortlist.pos?.x || 306);
      initTop = parseFloat(win.style.top || state.shortlist.pos?.y || 205);
    });

    handle.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      e.preventDefault();
      const nx = initLeft + (e.clientX - startX);
      const ny = initTop + (e.clientY - startY);
      clampAndPlaceShortlistWindow(nx, ny);
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      win.classList.remove("dragging");
      try {
        handle.releasePointerCapture(e.pointerId);
      } catch (_) {}
      const fx = parseFloat(win.style.left || 306);
      const fy = parseFloat(win.style.top || 205);
      state.shortlist.pos = { x: Math.round(fx), y: Math.round(fy) };
      savePrefs({ shortlist: state.shortlist });
    };
    handle.addEventListener("pointerup", endDrag);
    handle.addEventListener("pointercancel", endDrag);

    window.addEventListener("resize", () => {
      if (state.shortlist.enabled !== false) {
        clampAndPlaceShortlistWindow(state.shortlist.pos?.x ?? 306, state.shortlist.pos?.y ?? 205);
      }
    });
  }

  function applyShortlistPatch(patch) {
    Object.assign(state.shortlist, patch);
    savePrefs({ shortlist: state.shortlist });
    applyShortlistWindowUI();
    broadcastPrefsSync();
  }

  function applyKeyboardPatch(patch) {
    Object.assign(state.keyboard, patch);
    savePrefs({ keyboard: state.keyboard });
    broadcastPrefsSync();
  }

  function applySettingsPatch(patch) {
    if (patch.themeMode !== undefined) {
      applyThemeMode(patch.themeMode);
    }
    if (patch.polarity !== undefined) {
      state.polarity = patch.polarity;
      savePrefs({ polarity: state.polarity });
      applyPolarityUI();
    }
    if (patch.density !== undefined) {
      state.density = patch.density;
      savePrefs({ density: state.density });
      applyDensityUI();
    }
    if (patch.skinId !== undefined) {
      state.skinId = patch.skinId;
      if (patch.skinId !== "paper_light") state.lastDarkSkinId = patch.skinId;
      savePrefs({ skinId: state.skinId, lastDarkSkinId: state.lastDarkSkinId });
      allActiveCharts().forEach((c) => c.setSkin?.(state.skinId));
    }
    if (patch.chartType !== undefined) {
      state.chartType = patch.chartType;
      savePrefs({ chartType: state.chartType });
      allActiveCharts().forEach((c) => c.setChartType?.(state.chartType));
    }
    if (patch.indicators !== undefined) {
      state.indicators = { ...state.indicators, ...patch.indicators };
      savePrefs({ indicators: state.indicators });
      if (typeof window.QTIndicatorsPanel?.syncFromLegacy === "function") {
        const syncedCfg = window.QTIndicatorsPanel.syncFromLegacy(state.indicators);
        if (syncedCfg) state.indicatorConfig = syncedCfg;
        else if (typeof window.QTIndicatorsPanel?.loadConfig === "function") {
          state.indicatorConfig = window.QTIndicatorsPanel.loadConfig();
        }
      } else {
        $$("#sc-ind-pop [data-ind]").forEach((chk) => {
          chk.checked = Boolean(state.indicators[chk.dataset.ind]);
        });
      }
      allActiveCharts().forEach((c) => {
        if (state.indicatorConfig && typeof c.setIndicatorConfig === "function") {
          c.setIndicatorConfig(state.indicatorConfig);
        } else {
          c.setIndicators?.(state.indicators);
        }
      });
    }
    if (patch.watchlistPosition !== undefined) {
      state.watchlistPosition = patch.watchlistPosition;
      savePrefs({ watchlistPosition: state.watchlistPosition });
      applyWatchlistPosition();
    }
    if (patch.watchlistColumns !== undefined) {
      state.watchlistColumns = patch.watchlistColumns.slice();
      savePrefs({ watchlistColumns: state.watchlistColumns });
      if (state.watchlistPosition === "left" && !state.leftCollapsed) {
        const byKey = new Map(WATCHLIST_COLUMNS_CATALOG.map((c) => [c.key, c]));
        const needed = 84 + state.watchlistColumns.reduce((s, k) => s + (byKey.get(k)?.minW || 46) + 5, 0) + 14;
        const targetW = state.watchlistColumns.length > 3
          ? Math.min(368, Math.max(state.leftWidth, needed))
          : Math.max(268, Math.min(state.leftWidth, 280));
        state.leftWidth = targetW;
        savePrefs({ leftWidth: state.leftWidth });
        const lSide = $("#left-sidebar");
        if (lSide) lSide.style.width = `${state.leftWidth}px`;
      }
      renderWatchlist(state.watchlistGroups);
    }
    if (patch.leftCollapsed !== undefined) {
      state.leftCollapsed = Boolean(patch.leftCollapsed);
      savePrefs({ leftCollapsed: state.leftCollapsed });
      applyWatchlistPosition();
    }
    if (patch.rightDefaultMode !== undefined) {
      state.rightDefaultMode = patch.rightDefaultMode;
      savePrefs({ rightDefaultMode: state.rightDefaultMode });
      switchInspectorPane(patch.rightDefaultMode === "full_details" ? "full_details" : "details");
    }
    if (patch.orderbookLevels !== undefined) {
      state.orderbookLevels = Number(patch.orderbookLevels);
      savePrefs({ orderbookLevels: state.orderbookLevels });
      refreshRightEastmoney();
    }
    if (patch.toastsEnabled !== undefined) {
      state.toastsEnabled = Boolean(patch.toastsEnabled);
      savePrefs({ toastsEnabled: state.toastsEnabled });
    }
    broadcastPrefsSync();
  }

  function resetAllPreferences() {
    try {
      localStorage.removeItem("qt_supercharts_prefs");
    } catch (_) {}
    Object.keys(savedPrefs).forEach((k) => delete savedPrefs[k]);
    state.themeMode = "dark";
    state.lastDarkSkinId = "tv_obsidian";
    state.skinId = "tv_obsidian";
    state.polarity = "cn";
    state.density = "standard";
    state.chartType = "candles";
    state.indicators = { ma5: true, ma10: true, ma20: true, ma60: false, boll: true, vol: true, macd: false, rsi: false };
    state.watchlistPosition = "left";
    state.watchlistColumns = DEFAULT_WATCHLIST_COLUMNS.slice();
    state.leftCollapsed = false;
    state.leftWidth = 268;
    state.rightWidth = 428;
    state.activeViewId = "cv_default";
    state.dockCollapsed = { top: false, bottom: false, left: false, right: false };
    state.dockSizes = { top: 32, bottom: 40, left: 268, right: 428 };
    state.rightDefaultMode = "eastmoney";
    state.orderbookLevels = 5;
    state.toastsEnabled = true;
    state.keyboard = { upDownMode: "zoom", wizardEnabled: true, captureF5: true, multiScreenRoute: true };
    state.sound = { enabled: true, pack: "glass", volume: 0.65 };
    state.shortlist = {
      enabled: true,
      compact: false,
      opacity: 0.88,
      pos: { x: 306, y: 205 },
      fields: DEFAULT_SHORTLIST_FIELDS.slice(),
    };
    applyThemeMode("dark");
    applyPolarityUI();
    applyDensityUI();
    applyWatchlistPosition();
    applyShortlistWindowUI();
    renderWatchlist(state.watchlistGroups);
    syncSoundPopoverUI();
    switchInspectorPane("details");
    refreshRightEastmoney();
    broadcastPrefsSync();
    pushToast("已恢复默认设置", "终端主题、自选表头、布局与悬浮窗参数已重置为出厂配置");
  }

  /* ========================================================================
     8B. MULTI-SCREEN SPLIT CLONE & CROSS-DISPLAY POINTER/KEYBOARD ROUTER
     ======================================================================== */
  const msState = {
    windowId: `win_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    label: "主屏",
    isSplitClone: false,
    splitSeq: 1,
    channel: null,
    peers: new Map(), // windowId -> { label, lastSeen }
    isMouseInside: true,
    activeWindowId: null,
    activeTs: 0,
    lastHoverSentTs: 0,
    lastHelloTs: 0,
  };

  function updateMultiScreenPill() {
    const pill = $("#screen-focus-pill");
    const lbl = $("#screen-focus-lbl");
    if (!pill || !lbl) return;
    const hasMulti = msState.isSplitClone || msState.peers.size > 0;
    pill.classList.toggle("hidden", !hasMulti);
    if (!hasMulti) return;
    const isMe = !msState.activeWindowId || msState.activeWindowId === msState.windowId || msState.isMouseInside;
    pill.classList.toggle("active", isMe);
    lbl.textContent = isMe ? `${msState.label} · 键盘焦点` : `${msState.label} · 待命`;
  }

  function broadcastHoverActive(force = false) {
    const now = Date.now();
    if (!force && now - msState.lastHoverSentTs < 70) return;
    msState.lastHoverSentTs = now;
    msState.activeWindowId = msState.windowId;
    msState.activeTs = now;
    updateMultiScreenPill();
    if (msState.channel) {
      msState.channel.postMessage({
        type: "HOVER_ACTIVE",
        windowId: msState.windowId,
        label: msState.label,
        ts: now,
      });
    }
  }

  function broadcastPrefsSync() {
    if (!msState.channel) return;
    msState.channel.postMessage({
      type: "PREFS_SYNC",
      windowId: msState.windowId,
      prefs: {
        themeMode: state.themeMode,
        skinId: state.skinId,
        chartType: state.chartType,
        polarity: state.polarity,
        density: state.density,
        watchlistColumns: state.watchlistColumns,
        orderbookLevels: state.orderbookLevels,
        keyboard: state.keyboard,
        shortlist: {
          enabled: state.shortlist.enabled,
          compact: state.shortlist.compact,
          opacity: state.shortlist.opacity,
          fields: state.shortlist.fields,
        },
      },
    });
  }

  function initMultiScreenCoordinator(qs) {
    if (qs.get("split") === "1") {
      msState.isSplitClone = true;
      msState.label = qs.get("label") || "分屏 #2";
      document.title = `[${msState.label}] iFinD Supercharts · 量化超级终端`;
    } else {
      msState.label = "屏 #1";
    }
    msState.activeWindowId = msState.windowId;
    msState.activeTs = Date.now();

    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel("qt_multiscreen_v1");
      msState.channel = ch;

      ch.onmessage = (ev) => {
        const msg = ev.data || {};
        if (!msg.windowId || msg.windowId === msState.windowId) return;
        const now = Date.now();

        if (msg.type === "HELLO") {
          msState.lastHelloTs = now;
          msState.peers.set(msg.windowId, { label: msg.label || "分屏", lastSeen: now });
          ch.postMessage({ type: "WELCOME", windowId: msState.windowId, label: msState.label });
          updateMultiScreenPill();
        } else if (msg.type === "WELCOME" || msg.type === "PING") {
          if (msg.type === "WELCOME") msState.lastHelloTs = now;
          msState.peers.set(msg.windowId, { label: msg.label || "分屏", lastSeen: now });
          updateMultiScreenPill();
        } else if (msg.type === "BYE") {
          msState.peers.delete(msg.windowId);
          if (msState.activeWindowId === msg.windowId) {
            msState.activeWindowId = msState.windowId;
          }
          updateMultiScreenPill();
        } else if (msg.type === "HOVER_ACTIVE") {
          msState.peers.set(msg.windowId, { label: msg.label || "分屏", lastSeen: now });
          msState.isMouseInside = false;
          msState.activeWindowId = msg.windowId;
          msState.activeTs = msg.ts || now;
          updateMultiScreenPill();
        } else if (msg.type === "ROUTE_KEY" && msg.targetWindowId === msState.windowId) {
          // Received keyboard flow command routed from another monitor because user's pointer is on THIS screen!
          executeKeyboardFlow(msg.keyEvent, true);
        } else if (msg.type === "PREFS_SYNC" && msg.prefs) {
          const p = msg.prefs;
          if (p.themeMode && p.themeMode !== state.themeMode) applyThemeMode(p.themeMode, { keepSkin: true });
          if (p.skinId && p.skinId !== state.skinId) {
            state.skinId = p.skinId;
            allActiveCharts().forEach((c) => c.setSkin?.(state.skinId));
          }
          if (p.chartType && p.chartType !== state.chartType) {
            state.chartType = p.chartType;
            allActiveCharts().forEach((c) => c.setChartType?.(state.chartType));
          }
          if (p.polarity && p.polarity !== state.polarity) {
            state.polarity = p.polarity;
            applyPolarityUI();
          }
          if (p.density && p.density !== state.density) {
            state.density = p.density;
            applyDensityUI();
          }
          if (Array.isArray(p.watchlistColumns)) {
            state.watchlistColumns = p.watchlistColumns.slice();
            renderWatchlist(state.watchlistGroups);
          }
          if (p.orderbookLevels) {
            state.orderbookLevels = Number(p.orderbookLevels);
            refreshRightEastmoney();
          }
          if (p.keyboard) Object.assign(state.keyboard, p.keyboard);
          if (p.shortlist) {
            Object.assign(state.shortlist, p.shortlist);
            applyShortlistWindowUI();
          }
        } else if (msg.type === "VIEWS_SYNC" && Array.isArray(msg.customViews)) {
          state.customViews = msg.customViews;
          saveStoredCustomViews(state.customViews);
          renderCustomViewsPopover();
          refreshLiveModules(state.serverSnapshot);
        } else if (msg.type === "REPLAY_SYNC") {
          if (msg.action === "bar_cut" && msg.cutTime) {
            state.barCutMode = true;
            state.barCutTime = msg.cutTime;
            const targetTf = msg.timeframe ? String(msg.timeframe) : null;
            const synced = [];
            allActiveCharts().forEach((c) => {
              if (targetTf && String(c.timeframe || "D") !== targetTf) return;
              const ok = c.setBarReplayCutoffTime?.(msg.cutTime, { requireInRange: true });
              if (ok !== false) synced.push(c);
            });
            state.barCutSyncedCharts = synced;
            if (synced[0]) state.barCutSourceChart = synced[0];
            updateReplayStripUI();
            refreshLiveModules(state.serverSnapshot);
          } else if (msg.action === "bar_exit") {
            exitAllBarReplay(false);
          }
        }
      };

      ch.postMessage({ type: "HELLO", windowId: msState.windowId, label: msState.label });
      setInterval(() => {
        const now = Date.now();
        msState.peers.forEach((info, id) => {
          if (now - info.lastSeen > 12000) msState.peers.delete(id);
        });
        ch.postMessage({ type: "PING", windowId: msState.windowId, label: msState.label });
        updateMultiScreenPill();
      }, 4500);

      window.addEventListener("beforeunload", () => {
        try {
          ch.postMessage({ type: "BYE", windowId: msState.windowId });
        } catch (_) {}
      });
    }

    // Track which display/window currently holds the user's mouse cursor!
    const onPointerHere = () => {
      const wasOutside = !msState.isMouseInside;
      msState.isMouseInside = true;
      broadcastHoverActive(wasOutside);
      // Opportunistically claim OS focus when entering an active split window if browser permits
      if (wasOutside && (msState.isSplitClone || msState.peers.size > 0)) {
        try {
          window.focus();
        } catch (_) {}
      }
    };
    document.addEventListener("pointerenter", onPointerHere);
    document.addEventListener("mousemove", onPointerHere, { passive: true });
    window.addEventListener("focus", () => {
      msState.isMouseInside = true;
      broadcastHoverActive(true);
    });
    document.addEventListener("mouseleave", () => {
      msState.isMouseInside = false;
      updateMultiScreenPill();
    });
    updateMultiScreenPill();
  }

  function openSplitScreenClone(viewIdOverride = null) {
    msState.splitSeq += 1;
    const label = `屏 #${msState.splitSeq}`;
    const tab = activeTab();
    const u = new URL(window.location.href);
    u.searchParams.set("split", "1");
    u.searchParams.set("label", label);
    u.searchParams.set("code", state.selectedCode);
    u.searchParams.set("theme", state.themeMode);
    u.searchParams.set("skin", state.skinId);
    if (viewIdOverride) {
      u.searchParams.set("view", viewIdOverride);
      u.searchParams.delete("layout");
      u.searchParams.delete("tab");
    } else if (tab?.type === "superchart") {
      u.searchParams.set("tf", tab.tf || "D");
      if (String(tab.layout || "").startsWith("view:")) {
        u.searchParams.set("view", tab.layout.slice(5));
        u.searchParams.delete("layout");
      } else {
        u.searchParams.set("layout", tab.layout || "single");
        u.searchParams.delete("view");
      }
      u.searchParams.delete("tab");
    } else if (tab?.type) {
      u.searchParams.set("tab", tab.type);
    }

    const w = Math.min(1340, Math.max(960, window.outerWidth - 60));
    const h = Math.min(860, Math.max(660, window.outerHeight - 50));
    const left = Math.round((window.screenX || 0) + 48 + (msState.splitSeq - 2) * 28);
    const top = Math.round((window.screenY || 0) + 42 + (msState.splitSeq - 2) * 24);
    const reqTs = Date.now();
    const features = `popup=yes,width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes`;
    const pop = window.open(u.toString(), `qt_split_${reqTs}`, features);
    const notifyOpened = () =>
      pushToast(`🪟 已克隆分屏窗口 (${label})`, "拖动窗口标题栏即可移至外接显示器，鼠标移至哪块屏，键盘流即自动操控该屏图表");
    if (pop) {
      notifyOpened();
      return;
    }
    // Some embedded browsers/webviews return null from window.open even when the popup opens.
    // Wait briefly for a BroadcastChannel HELLO handshake before showing the blocked-popup fallback.
    setTimeout(() => {
      if (msState.lastHelloTs >= reqTs) {
        notifyOpened();
        return;
      }
      try {
        navigator.clipboard.writeText(u.toString());
      } catch (_) {}
      pushToast(
        "浏览器拦截了独立分屏弹窗",
        "请允许本站点弹出窗口，或已将分屏克隆链接复制到剪贴板，可直接在外部浏览器新窗口打开并拖至副屏。"
      );
    }, 850);
  }

  /* ========================================================================
     8C. A-SHARE KEYBOARD FLOW & BLIND-TYPE KEYBOARD WIZARD (东方财富键盘流)
     ======================================================================== */
  const kwState = {
    open: false,
    items: [],
    activeIdx: 0,
    timer: null,
    awaitingFirstKeydown: false,
  };

  const KW_QUICK_CMDS = [
    { code: "01", name: "切换分时走势 (1m)", tag: "周期", action: () => setActiveChartTimeframe("1m") },
    { code: "05", name: "切换 5分钟 K线", tag: "周期", action: () => setActiveChartTimeframe("5m") },
    { code: "15", name: "切换 15分钟 K线", tag: "周期", action: () => setActiveChartTimeframe("15m") },
    { code: "30", name: "切换 30分钟 K线", tag: "周期", action: () => setActiveChartTimeframe("30m") },
    { code: "60", name: "切换 60分钟 K线", tag: "周期", action: () => setActiveChartTimeframe("60m") },
    { code: "YY", name: "切换年K线 (Y)", tag: "周期", action: () => setActiveChartTimeframe("Y") },
    { code: "F10", name: "打开当前标的 7维财务资料", tag: "F10", action: () => openSubPageTab("financials", state.selectedCode, "overview") },
    { code: "SET", name: "打开统一设置中心", tag: "系统", action: () => openSettingsTab("all") },
  ];

  function setActiveChartTimeframe(tf) {
    const tab = activeTab();
    if (!tab) return;
    if (tab.type !== "superchart") {
      openOrFocusSuperchart(state.selectedCode);
      const cur = activeTab();
      if (cur && cur.type === "superchart") {
        cur.tf = tf;
        syncSuperchartToolbar(cur);
        mountSuperchartLayout(cur);
      }
      return;
    }
    tab.tf = tf;
    syncSuperchartToolbar(tab);
    mountSuperchartLayout(tab);
  }

  function closeKeyboardWizard() {
    kwState.open = false;
    $("#kbd-wizard")?.classList.add("hidden");
  }

  function renderKeyboardWizardList() {
    const listEl = $("#kw-list");
    if (!listEl) return;
    if (!kwState.items.length) {
      listEl.innerHTML = `<div class="muted" style="padding:14px 10px;text-align:center;font-size:11.5px;">未匹配到标的或快捷键命令</div>`;
      return;
    }
    listEl.innerHTML = kwState.items
      .map(
        (it, idx) => `
      <div class="kw-row ${idx === kwState.activeIdx ? "active" : ""}" data-kwidx="${idx}">
        <span class="kw-code">${esc(it.shortCode || it.code)}</span>
        <span class="kw-name">${esc(it.name)}</span>
        <span class="kw-tag">${esc(it.tag || "")}</span>
      </div>`
      )
      .join("");
    listEl.querySelectorAll("[data-kwidx]").forEach((row) => {
      row.onclick = () => commitKeyboardWizardItem(Number(row.dataset.kwidx));
    });
    const act = listEl.querySelector(".kw-row.active");
    if (act) act.scrollIntoView({ block: "nearest" });
  }

  function commitKeyboardWizardItem(idx) {
    const item = kwState.items[idx];
    closeKeyboardWizard();
    if (!item) return;
    if (item.action) {
      item.action();
    } else if (item.code) {
      openOrFocusSuperchart(item.code);
    }
  }

  async function refreshKeyboardWizard(q) {
    const clean = String(q || "").trim().toUpperCase();
    const cmdHits = KW_QUICK_CMDS.filter((c) => clean && (c.code.startsWith(clean) || c.name.toUpperCase().includes(clean)));
    let symHits = [];
    try {
      const res = await apiGet(`/api/search?q=${encodeURIComponent(clean)}&limit=14`);
      symHits = (res.results || []).map((it) => ({
        code: it.code,
        shortCode: it.code.split(".")[0],
        name: it.name,
        tag: it.l1 || it.asset_type || "",
      }));
    } catch (_) {}
    kwState.items = [...symHits, ...cmdHits].slice(0, 14);
    kwState.activeIdx = 0;
    renderKeyboardWizardList();
  }

  function openKeyboardWizard(initialChar = "", fromKeydown = false) {
    const box = $("#kbd-wizard");
    const inp = $("#kw-input");
    if (!box || !inp) return;
    kwState.open = true;
    kwState.awaitingFirstKeydown = Boolean(fromKeydown && initialChar);
    box.classList.remove("hidden");
    inp.value = initialChar;
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
    refreshKeyboardWizard(initialChar);
  }

  function openKbdHelpModal() {
    const modal = $("#kbd-help-modal");
    const body = $("#kbd-help-body");
    if (!modal || !body) return;
    const rows = [
      ["← / →", "十字光标逐根浏览 K 线（同步悬浮窗）"],
      ["Shift + ← / →", "快速步进 10 根 K 线"],
      ["↑ / ↓", state.keyboard.upDownMode === "watchlist" ? "切换上一只 / 下一只自选股" : "放大 / 缩小 K 线视野"],
      ["Alt + ↑ / ↓", "随时切换上一只 / 下一只自选股"],
      ["PageUp / PageDown", "东方财富经典翻股（上一只 / 下一只）"],
      ["0-9 / A-Z 盲打", "右下角弹出「键盘精灵」搜代码/拼音首字母"],
      ["F5 / Space", "分时图 ↔ 日K线 一键切换"],
      ["F8", "循环切换周期 (1m/5m/15m/30m/60m/日/周/月/年)"],
      ["F10", "打开当前标的 7 维财务与基本面"],
      ["+ / -", "放大 / 缩小 K 线"],
      ["Home / End", "跳至最老 / 最新一根 K 线"],
      ["Ctrl+, / Alt+A", "统一设置中心 / 新建条件警报"],
    ];
    body.innerHTML = `
      <div class="kbd-grid">
        ${rows.map(([k, d]) => `<div class="kbd-item"><span>${esc(d)}</span><span class="kbd-key">${esc(k)}</span></div>`).join("")}
      </div>
      <div class="muted" style="font-size:11.5px;margin-top:12px;line-height:1.5;">
        💡 多显示器提示：点击顶栏 <b>「分屏」</b> 克隆独立窗口并拖到其他显示器后，将鼠标移到哪块屏幕，键盘流（小箭头 / 翻股 / F5 / 键盘精灵）即自动操作该屏图表。
      </div>
    `;
    modal.classList.remove("hidden");
  }

  function executeKeyboardFlow(evSpec, fromRemote = false) {
    const key = evSpec.key;
    const shiftKey = Boolean(evSpec.shiftKey);
    const altKey = Boolean(evSpec.altKey);
    const ctrlKey = Boolean(evSpec.ctrlKey);
    const metaKey = Boolean(evSpec.metaKey);

    if (key === "Escape") {
      closeAllPopovers();
      closeKeyboardWizard();
      $("#search-modal")?.classList.add("hidden");
      $("#custom-alert-modal")?.classList.add("hidden");
      $("#kbd-help-modal")?.classList.add("hidden");
      closeOAuthPoolModal();
      allActiveCharts().forEach((c) => {
        c.clearSyncedHoverCut?.();
        c.clearCrosshair?.();
        c.setTool?.("crosshair");
      });
      $$("#sc-draw-rail .draw-btn[data-tool]").forEach((b) => b.classList.toggle("active", b.dataset.tool === "crosshair"));
      window.QTReplayModal?.refresh?.();
      return true;
    }

    if ((ctrlKey || metaKey) && key === ",") {
      openSettingsTab("all");
      return true;
    }
    if (altKey && key.toLowerCase() === "a") {
      openCustomAlertModal();
      return true;
    }
    if (key === "?" || (shiftKey && key === "/")) {
      openKbdHelpModal();
      return true;
    }
    if (key === "/") {
      openSearchModal("select");
      return true;
    }

    // F5 / Space: Toggle Intraday (1m) <-> Daily (D)
    if ((key === "F5" && state.keyboard.captureF5 !== false) || (key === " " && !ctrlKey && !metaKey && !altKey)) {
      const tab = activeTab();
      const nextTf = tab?.type === "superchart" && tab.tf === "1m" ? "D" : "1m";
      setActiveChartTimeframe(nextTf);
      return true;
    }

    // F8: Cycle Timeframe
    if (key === "F8") {
      const tab = activeTab();
      const curTf = tab?.type === "superchart" ? tab.tf || "D" : "D";
      const idx = TF_CYCLE_ORDER.indexOf(curTf);
      const nextTf = TF_CYCLE_ORDER[(idx + 1) % TF_CYCLE_ORDER.length];
      setActiveChartTimeframe(nextTf);
      return true;
    }

    // F10: Open Financials (F10)
    if (key === "F10") {
      openSubPageTab("financials", state.selectedCode, "overview");
      return true;
    }

    // PageUp / PageDown or Alt+Up/Down: Step Watchlist Symbol
    if (key === "PageUp" || (altKey && key === "ArrowUp")) {
      stepWatchlistSymbol(-1);
      return true;
    }
    if (key === "PageDown" || (altKey && key === "ArrowDown")) {
      stepWatchlistSymbol(1);
      return true;
    }

    // ArrowUp / ArrowDown: Classic Eastmoney K-line zoom OR watchlist step depending on setting / focus
    if (key === "ArrowUp" || key === "ArrowDown") {
      const isUp = key === "ArrowUp";
      const tab = activeTab();
      const preferWatchlist = state.keyboard.upDownMode === "watchlist" || state.lastFocusArea === "watchlist" || tab?.type !== "superchart";
      const activeC = state.focusedChart || state.primaryChart;
      if (preferWatchlist) {
        stepWatchlistSymbol(isUp ? -1 : 1);
      } else if (activeC) {
        activeC.zoomByFactor(isUp ? 0.8 : 1.24);
      }
      return true;
    }

    // ArrowLeft / ArrowRight: Step K-Line Crosshair (and drive floating Shortlist!)
    if (key === "ArrowLeft" || key === "ArrowRight") {
      const activeC = state.focusedChart || state.primaryChart;
      if (activeC && activeTab()?.type === "superchart") {
        const step = (shiftKey ? 10 : 1) * (key === "ArrowLeft" ? -1 : 1);
        activeC.stepCrosshair(step);
        return true;
      }
      return false;
    }

    // Home / End: Jump to oldest / latest bar
    if (key === "Home" || key === "End") {
      const activeC = state.focusedChart || state.primaryChart;
      if (activeC && activeTab()?.type === "superchart") {
        activeC.jumpCrosshair(key === "Home" ? "start" : "end");
        return true;
      }
      return false;
    }

    // + / - Zoom
    if (key === "+" || key === "=" || key === "-") {
      const activeC = state.focusedChart || state.primaryChart;
      if (activeC && activeTab()?.type === "superchart") {
        activeC.zoomByFactor(key === "-" ? 1.24 : 0.8);
        return true;
      }
      return false;
    }

    // Blind-type Keyboard Wizard (0-9 or a-z without modifiers)
    if (!ctrlKey && !metaKey && !altKey && state.keyboard.wizardEnabled !== false && /^[0-9a-zA-Z]$/.test(key)) {
      if (kwState.open) {
        const inp = $("#kw-input");
        if (inp && fromRemote) {
          inp.value += key;
          refreshKeyboardWizard(inp.value);
        }
      } else {
        openKeyboardWizard(key, !fromRemote);
      }
      return true;
    }

    return false;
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
        if (m === "new_chart") createTab({ type: "superchart", code: state.selectedCode, name: state.selectedName, tf: "D", layout: `view:${state.activeViewId}` });
        else if (m === "new_hub") createTab({ type: "newtab", title: "新标签页" });
        else if (m === "open_screener") openSubPageTab("screener");
        else if (m === "open_anomalies") openSubPageTab("anomalies");
        else if (m === "open_portfolio") openSubPageTab("portfolio");
        else if (m === "open_alert_studio") openAlertStudioTab(null);
        else if (m === "open_calendar") openSubPageTab("calendar");
        else if (m === "open_financials") openSubPageTab("financials", state.selectedCode, "overview");
        else if (m === "view_editor") openViewEditorTab(null);
        else if (m === "split_screen") openSplitScreenClone();
        else if (m === "open_settings") openSettingsTab("all");
        else if (m === "kbd_help") openKbdHelpModal();
        else if (m === "ai_config") $("#btn-ai-cfg").click();
      };
    });

    $("#btn-new-tab").onclick = () => createTab({ type: "newtab", title: "新标签页" });
    $("#btn-global-search").onclick = () => openSearchModal("open_chart");
    const btnVE = $("#btn-view-editor");
    if (btnVE) btnVE.onclick = () => openViewEditorTab(null);
    const btnPopVE = $("#btn-pop-open-ve");
    if (btnPopVE) {
      btnPopVE.onclick = (e) => {
        e.stopPropagation();
        closeAllPopovers();
        openViewEditorTab(state.activeViewId);
      };
    }
    const btnSplit = $("#btn-split-screen");
    if (btnSplit) btnSplit.onclick = () => openSplitScreenClone();
    const btnSettings = $("#btn-settings");
    if (btnSettings) btnSettings.onclick = () => openSettingsTab("all");
    $("#btn-ai-cfg").onclick = () => openOAuthPoolModal();
    const btnInspPool = $("#btn-insp-pool");
    if (btnInspPool) btnInspPool.onclick = () => openOAuthPoolModal();

    // Track last focused panel (chart vs watchlist) for smart Up/Down arrow behavior
    $("#stage-left")?.addEventListener("pointerdown", () => {
      state.lastFocusArea = "chart";
    });
    $("#left-sidebar")?.addEventListener("pointerdown", () => {
      state.lastFocusArea = "watchlist";
    });

    // Keyboard Help Modal & Keyboard Wizard Input Events
    const kbdHintBtn = $("#sc-kbd-hint");
    if (kbdHintBtn) kbdHintBtn.onclick = () => openKbdHelpModal();
    const kbdHelpClose = $("#kbd-help-close");
    if (kbdHelpClose) kbdHelpClose.onclick = () => $("#kbd-help-modal")?.classList.add("hidden");
    const kbdHelpModal = $("#kbd-help-modal");
    if (kbdHelpModal) {
      kbdHelpModal.onclick = (e) => {
        if (e.target.id === "kbd-help-modal") kbdHelpModal.classList.add("hidden");
      };
    }
    const kwInput = $("#kw-input");
    if (kwInput) {
      kwInput.addEventListener("beforeinput", (e) => {
        // Swallow any duplicate native char event leaked from the opening body keydown
        if (kwState.awaitingFirstKeydown && e.inputType === "insertText") {
          kwState.awaitingFirstKeydown = false;
          e.preventDefault();
        }
      });
      kwInput.addEventListener("compositionstart", () => {
        kwState.awaitingFirstKeydown = false;
      });
      kwInput.oninput = (e) => {
        clearTimeout(kwState.timer);
        kwState.timer = setTimeout(() => refreshKeyboardWizard(e.target.value), 80);
      };
      kwInput.onkeydown = (e) => {
        // Any real keydown directly on #kw-input is a new user keystroke, never a leaked duplicate
        kwState.awaitingFirstKeydown = false;
        if (e.key === "ArrowDown") {
          e.preventDefault();
          if (kwState.items.length) {
            kwState.activeIdx = (kwState.activeIdx + 1) % kwState.items.length;
            renderKeyboardWizardList();
          }
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          if (kwState.items.length) {
            kwState.activeIdx = (kwState.activeIdx - 1 + kwState.items.length) % kwState.items.length;
            renderKeyboardWizardList();
          }
        } else if (e.key === "Enter") {
          e.preventDefault();
          commitKeyboardWizardItem(kwState.activeIdx);
        } else if (e.key === "Escape") {
          e.preventDefault();
          closeKeyboardWizard();
        }
      };
    }
    document.addEventListener("pointerdown", (e) => {
      if (kwState.open && !e.target.closest("#kbd-wizard")) closeKeyboardWizard();
    });

    // Superchart Toolbar (Slim 2-Zone Priority Architecture)
    const symBtn = $("#sc-symbol-btn");
    if (symBtn) symBtn.onclick = () => openSearchModal("select");

    $$("#sc-tf-group .sc-tf-btn").forEach((b) => {
      b.onclick = () => {
        const tab = activeTab();
        if (!tab || tab.type !== "superchart") return;
        tab.tf = b.dataset.tf;
        syncSuperchartToolbar(tab);
        mountSuperchartLayout(tab);
      };
    });

    const indBtn = $("#sc-ind-btn");
    if (indBtn) indBtn.onclick = () => togglePopover("sc-ind-pop");
    const moreBtn = $("#sc-tb-more-btn");
    if (moreBtn) moreBtn.onclick = () => togglePopover("sc-tb-more-pop");
    const alertBtn = $("#sc-alert-btn");
    if (alertBtn) alertBtn.onclick = () => openAlertStudioTab(null);

    const btnShortlist = $("#sc-shortlist-btn");
    if (btnShortlist) {
      btnShortlist.onclick = () => {
        applyShortlistPatch({ enabled: state.shortlist.enabled === false });
      };
    }
    const ksfClose = $("#ksf-close-btn");
    if (ksfClose) {
      ksfClose.onclick = () => applyShortlistPatch({ enabled: false });
    }
    const ksfCfg = $("#ksf-cfg-btn");
    if (ksfCfg) {
      ksfCfg.onclick = () => openSettingsTab("shortlist");
    }
    initShortlistDrag();

    const layBtn = $("#sc-layout-btn");
    if (layBtn) layBtn.onclick = () => togglePopover("sc-layout-pop");
    const fsBtn = $("#sc-fs-btn");
    if (fsBtn) {
      fsBtn.onclick = () => {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
        else document.exitFullscreen().catch(() => {});
      };
    }

    // Left Drawing Rail
    $$("#sc-draw-rail .draw-btn[data-tool]").forEach((b) => {
      b.onclick = () => {
        const tool = b.dataset.tool;
        if (tool === "replay_cut") {
          armReplayCutTool();
          return;
        }
        $$("#sc-draw-rail .draw-btn[data-tool]").forEach((x) => x.classList.toggle("active", x === b));
        allActiveCharts().forEach((c) => {
          c.clearSyncedHoverCut?.();
          c.setTool?.(tool);
        });
      };
    });
    const clearDrawBtn = $("#btn-clear-drawings");
    if (clearDrawBtn) {
      clearDrawBtn.onclick = () => {
        if (state.primaryChart) state.primaryChart.clearDrawings();
      };
    }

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

    // Legacy Replay Strip Controls (strip stays hidden in favor of window.QTReplayModal; keep safe guards)
    const rpPlayBtn = $("#rp-play-btn");
    if (rpPlayBtn) rpPlayBtn.onclick = () => toggleReplayPlayPause();
    const rpStepBtn = $("#rp-step-btn");
    if (rpStepBtn) rpStepBtn.onclick = () => stepReplayForward();
    const rpExitBtn = $("#rp-exit-bar-btn");
    if (rpExitBtn) rpExitBtn.onclick = () => exitAllBarReplay(true);

    const rpTrack = $("#sc-replay-strip .rp-track");
    if (rpTrack) {
      rpTrack.style.cursor = "pointer";
      rpTrack.onclick = (e) => {
        const rect = rpTrack.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        seekReplayByFraction(ratio);
      };
    }

    $$(".rp-spd").forEach((b) => {
      b.onclick = () => setReplaySpeed(Number(b.dataset.spd));
    });
    $$(".rp-seek").forEach((b) => {
      b.onclick = () => apiPost("/api/control", { action: "seek", time: b.dataset.seek }).then(() => reloadActiveIntradayCharts(true));
    });

    // Left/Right Watchlist Filter Controls & Far-Right Rail
    $("#btn-wl-add").onclick = () => openSearchModal("add_watchlist");
    const wlFilterInp = $("#wl-filter-input");
    if (wlFilterInp) {
      wlFilterInp.oninput = (e) => {
        state.wlFilter.text = e.target.value;
        renderWatchlist(state.watchlistGroups);
      };
    }
    const wlFltToggle = $("#btn-wl-filter-toggle");
    if (wlFltToggle) {
      wlFltToggle.onclick = () => {
        state.wlFilterDrawerOpen = !state.wlFilterDrawerOpen;
        $("#wl-filter-drawer")?.classList.toggle("hidden", !state.wlFilterDrawerOpen);
        wlFltToggle.classList.toggle("active", state.wlFilterDrawerOpen || countActiveWlFilters() > 0);
      };
    }
    $$("#wl-board-chips .wl-chip").forEach((ch) => {
      ch.onclick = () => {
        state.wlFilter.board = ch.dataset.board;
        $$("#wl-board-chips .wl-chip").forEach((x) => x.classList.toggle("active", x === ch));
        renderWatchlist(state.watchlistGroups);
      };
    });
    const wlIndSel = $("#wl-flt-industry");
    if (wlIndSel) {
      wlIndSel.onchange = (e) => {
        state.wlFilter.industry = e.target.value;
        renderWatchlist(state.watchlistGroups);
      };
    }
    const wlPctSel = $("#wl-flt-pct");
    if (wlPctSel) {
      wlPctSel.onchange = (e) => {
        state.wlFilter.pct = e.target.value;
        renderWatchlist(state.watchlistGroups);
      };
    }
    const wlMetSel = $("#wl-flt-metric");
    if (wlMetSel) {
      wlMetSel.onchange = (e) => {
        state.wlFilter.metric = e.target.value;
        renderWatchlist(state.watchlistGroups);
      };
    }
    const wlResetBtn = $("#btn-wl-filter-reset");
    if (wlResetBtn) {
      wlResetBtn.onclick = () => {
        state.wlFilter = { text: "", board: "ALL", industry: "ALL", pct: "ALL", metric: "ALL", sortBy: "", sortDir: "desc" };
        if (wlFilterInp) wlFilterInp.value = "";
        if (wlIndSel) wlIndSel.value = "ALL";
        if (wlPctSel) wlPctSel.value = "ALL";
        if (wlMetSel) wlMetSel.value = "ALL";
        $$("#wl-board-chips .wl-chip").forEach((x) => x.classList.toggle("active", x.dataset.board === "ALL"));
        renderWatchlist(state.watchlistGroups);
      };
    }
    // Unified Single-Position Rail Toggle Buttons (same button collapses & expands, zero coordinate jump)
    $$("[data-dock-toggle]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        toggleDockCollapsed(btn.dataset.dockToggle);
      };
    });
    initPeHoverPopover();

    $$("#right-rail .rail-icon[data-pane]").forEach((b) => {
      b.onclick = () => {
        const p = b.dataset.pane;
        if (state.activePane === p && !state.dockCollapsed.right) {
          setDockCollapsed("right", true);
          return;
        }
        switchInspectorPane(p);
      };
    });

    $$("#right-rail .rail-icon[data-hub]").forEach((b) => {
      b.onclick = () => {
        if (b.dataset.hub === "view_editor") openViewEditorTab(null);
        else if (b.dataset.hub === "alert_studio") openAlertStudioTab(null);
        else openSubPageTab(b.dataset.hub);
      };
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
    const btnInspStudio = $("#btn-insp-alert-studio");
    if (btnInspStudio) btnInspStudio.onclick = () => openAlertStudioTab(null);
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

    // 4-Edge Positional Resizers (ignoring clicks on centered positional collapse seam buttons)
    const topRes = $("#top-h-resizer");
    const topDock = $("#dock-top");
    if (topRes && topDock) {
      topRes.onmousedown = (e) => {
        if (e.target.closest(".dock-seam-btn")) return;
        e.preventDefault();
        topRes.classList.add("dragging");
        const startY = e.clientY;
        const startH = topDock.clientHeight;
        const onMove = (ev) => {
          const nh = Math.max(30, Math.min(240, startH + (ev.clientY - startY)));
          topDock.style.height = `${nh}px`;
          state.dockSizes.top = nh;
          resizeAllActiveChartsSoon();
        };
        const onUp = () => {
          topRes.classList.remove("dragging");
          savePrefs({ dockSizes: state.dockSizes });
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      };
    }

    const botRes = $("#bottom-h-resizer");
    const botDock = $("#dock-bottom");
    if (botRes && botDock) {
      botRes.onmousedown = (e) => {
        if (e.target.closest(".dock-seam-btn")) return;
        e.preventDefault();
        botRes.classList.add("dragging");
        const startY = e.clientY;
        const startH = botDock.clientHeight;
        const onMove = (ev) => {
          const nh = Math.max(36, Math.min(280, startH - (ev.clientY - startY)));
          botDock.style.height = `${nh}px`;
          state.dockSizes.bottom = nh;
          resizeAllActiveChartsSoon();
        };
        const onUp = () => {
          botRes.classList.remove("dragging");
          savePrefs({ dockSizes: state.dockSizes });
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      };
    }

    // Left Dock Vertical Resizer
    const leftRes = $("#left-v-resizer");
    const lSide = $("#left-sidebar");
    if (leftRes && lSide) {
      leftRes.onmousedown = (e) => {
        if (e.target.closest(".dock-seam-btn")) return;
        e.preventDefault();
        leftRes.classList.add("dragging");
        const startX = e.clientX;
        const startW = lSide.clientWidth;
        const onMove = (ev) => {
          const nw = Math.max(220, Math.min(520, startW + (ev.clientX - startX)));
          lSide.style.width = `${nw}px`;
          state.leftWidth = nw;
          state.dockSizes.left = nw;
          resizeAllActiveChartsSoon();
        };
        const onUp = () => {
          leftRes.classList.remove("dragging");
          savePrefs({ leftWidth: state.leftWidth, dockSizes: state.dockSizes });
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      };
    }

    // Right Dock Vertical Resizer
    const vRes = $("#sidebar-v-resizer");
    const rSide = $("#right-sidebar");
    vRes.onmousedown = (e) => {
      if (e.target.closest(".dock-seam-btn")) return;
      e.preventDefault();
      vRes.classList.add("dragging");
      const startX = e.clientX;
      const startW = rSide.clientWidth;
      const onMove = (ev) => {
        const nw = Math.max(280, Math.min(540, startW - (ev.clientX - startX)));
        rSide.style.width = `${nw}px`;
        state.rightWidth = nw;
        state.dockSizes.right = nw;
        resizeAllActiveChartsSoon();
      };
      const onUp = () => {
        vRes.classList.remove("dragging");
        savePrefs({ rightWidth: state.rightWidth, rightWidthV2: state.rightWidth, dockSizes: state.dockSizes });
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    };

    const hRes = $("#wl-h-resizer");
    const rightDock = $("#right-wl-dock");
    if (hRes && rightDock) {
      hRes.onmousedown = (e) => {
        e.preventDefault();
        hRes.classList.add("dragging");
        const startY = e.clientY;
        const startH = rightDock.clientHeight;
        const onMove = (ev) => {
          const nh = Math.max(130, Math.min(rSide.clientHeight - 190, startH + (ev.clientY - startY)));
          rightDock.style.height = `${nh}px`;
        };
        const onUp = () => {
          hRes.classList.remove("dragging");
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      };
    }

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
    const btnCaStudio = $("#ca-open-studio");
    if (btnCaStudio) {
      btnCaStudio.onclick = () => {
        $("#custom-alert-modal").classList.add("hidden");
        openAlertStudioTab(null);
      };
    }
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

    // Global Keyboard Flow + Cross-Monitor Pointer-Aware Routing
    window.addEventListener("keydown", (e) => {
      const tag = (e.target?.tagName || "").toUpperCase();
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (inInput && e.key !== "Escape") return;

      const keySpec = {
        key: e.key,
        code: e.code,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
      };

      // Cross-display routing: if user's pointer is currently over another split-screen window,
      // route the keyboard flow directly to that display's chart!
      const remoteTarget =
        state.keyboard.multiScreenRoute !== false &&
        !msState.isMouseInside &&
        msState.activeWindowId &&
        msState.activeWindowId !== msState.windowId &&
        msState.peers.has(msState.activeWindowId) &&
        Date.now() - msState.activeTs < 20000
          ? msState.activeWindowId
          : null;

      const isRoutableKey =
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", "F5", "F8", "F10", "+", "=", "-", " ", "Escape"].includes(e.key) ||
        (!e.ctrlKey && !e.metaKey && !e.altKey && /^[0-9a-zA-Z]$/.test(e.key));

      if (remoteTarget && isRoutableKey && msState.channel) {
        e.preventDefault();
        msState.channel.postMessage({
          type: "ROUTE_KEY",
          windowId: msState.windowId,
          targetWindowId: remoteTarget,
          keyEvent: keySpec,
        });
        return;
      }

      const handled = executeKeyboardFlow(keySpec, false);
      if (handled) e.preventDefault();
    });
  }

  function initPeHoverPopover() {
    const pop = $("#qt-pe-popover");
    if (!pop || pop.__bound) return;
    pop.__bound = true;
    let hideTimer = null;

    const showFor = (el) => {
      if (!el) return;
      clearTimeout(hideTimer);
      const dyn = el.dataset.peDyn || "--";
      const sta = el.dataset.peStatic || "--";
      const ttm = el.dataset.peTtm || "--";
      const nm = el.dataset.peName || "";
      pop.innerHTML = `
        <div class="pe-pop-hdr">
          <span>市盈率 (PE)</span>
          ${nm ? `<span class="muted">${esc(nm)}</span>` : ""}
        </div>
        <div class="pe-pop-rows num">
          <div class="pe-pop-row">
            <div><span class="pe-pop-lbl">动态 PE (动)</span><span class="pe-pop-sub">最新报告期年化</span></div>
            <b class="pe-pop-val">${esc(dyn)}</b>
          </div>
          <div class="pe-pop-row">
            <div><span class="pe-pop-lbl">静态 PE (静)</span><span class="pe-pop-sub">上年度归母净利润</span></div>
            <b class="pe-pop-val">${esc(sta)}</b>
          </div>
          <div class="pe-pop-row">
            <div><span class="pe-pop-lbl">滚动 PE (TTM)</span><span class="pe-pop-sub">近四季度滚动利润</span></div>
            <b class="pe-pop-val accent">${esc(ttm)}</b>
          </div>
        </div>
      `;
      pop.classList.remove("hidden");
      const r = el.getBoundingClientRect();
      const pw = pop.offsetWidth || 226;
      const ph = pop.offsetHeight || 132;
      let left = r.left - pw - 10;
      if (left < 10) left = r.right + 10;
      if (left + pw > window.innerWidth - 10) left = Math.max(10, window.innerWidth - pw - 10);
      let top = r.top - 8;
      if (top + ph > window.innerHeight - 10) top = Math.max(10, window.innerHeight - ph - 10);
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(top)}px`;
    };

    const scheduleHide = () => {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => pop.classList.add("hidden"), 90);
    };

    document.addEventListener("mouseover", (e) => {
      const trig = e.target?.closest?.(".pe-hover-trigger");
      if (trig) showFor(trig);
    });
    document.addEventListener("mouseout", (e) => {
      const trig = e.target?.closest?.(".pe-hover-trigger");
      if (!trig) return;
      const to = e.relatedTarget;
      if (to && (trig.contains(to) || pop.contains(to))) return;
      scheduleHide();
    });
    document.addEventListener("focusin", (e) => {
      const trig = e.target?.closest?.(".pe-hover-trigger");
      if (trig) showFor(trig);
    });
    document.addEventListener("focusout", (e) => {
      const trig = e.target?.closest?.(".pe-hover-trigger");
      if (trig) scheduleHide();
    });
    pop.addEventListener("mouseenter", () => clearTimeout(hideTimer));
    pop.addEventListener("mouseleave", scheduleHide);
    const forceHide = () => {
      clearTimeout(hideTimer);
      pop.classList.add("hidden");
    };
    document.addEventListener("mousedown", (e) => {
      if (!e.target?.closest?.("#qt-pe-popover") && !e.target?.closest?.(".pe-hover-trigger")) forceHide();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") forceHide();
    });
    window.addEventListener("scroll", forceHide, true);
    window.addEventListener("blur", forceHide);
  }

  /* ========================================================================
     9. INITIALIZE TERMINAL
     ======================================================================== */
  async function boot() {
    const qs = new URLSearchParams(window.location.search);
    if (qs.get("code")) state.selectedCode = qs.get("code").toUpperCase();
    if (qs.get("theme") === "light" || qs.get("theme") === "dark") state.themeMode = qs.get("theme");
    if (qs.get("skin") && window.CHART_SKINS?.[qs.get("skin")]) state.skinId = qs.get("skin");
    state.tabs[0].code = state.selectedCode;
    if (qs.get("tf")) state.tabs[0].tf = qs.get("tf");
    if (qs.get("view")) {
      const vid = qs.get("view");
      if (getAllViews().some((v) => v.id === vid)) {
        state.activeViewId = vid;
        state.tabs[0].layout = `view:${vid}`;
      }
    } else if (qs.get("layout") && LAYOUT_META[qs.get("layout")]) {
      state.tabs[0].layout = qs.get("layout");
    }
    if (qs.get("tab")) {
      const tp = qs.get("tab");
      if (tp === "newtab") {
        state.activeTabId = "tab_2";
        if (qs.get("sub")) {
          const t2 = state.tabs.find((t) => t.id === "tab_2");
          if (t2) t2.subTab = qs.get("sub");
        }
      } else if (tp !== "superchart") {
        const t3 = { id: "tab_url", type: tp, code: state.selectedCode, subTab: qs.get("sub") || (tp === "settings" ? "all" : "overview") };
        state.tabs.push(t3);
        state.activeTabId = "tab_url";
      }
    }

    // Load enriched indicator config before mounting charts
    if (typeof window.QTIndicatorsPanel?.loadConfig === "function") {
      state.indicatorConfig = window.QTIndicatorsPanel.loadConfig();
      if (state.indicatorConfig && typeof window.QTIndicatorsPanel?.toLegacyIndicators === "function") {
        state.indicators = { ...state.indicators, ...window.QTIndicatorsPanel.toLegacyIndicators(state.indicatorConfig) };
      }
    }

    initMultiScreenCoordinator(qs);
    applyThemeMode(state.themeMode, { keepSkin: Boolean(qs.get("skin")) });
    applyDensityUI();
    applyPolarityUI();
    applyPositionalDocks();
    applyShortlistWindowUI();
    buildStaticMenus();
    renderCustomViewsPopover();
    bindEvents();
    initToolbarOverflowObserver();
    window.QTIndexOverlay?.init?.({
      buttonEl: $("#btn-index-overlay"),
      getActiveCharts: () => allActiveCharts(),
      getPrimaryChart: () => state.primaryChart,
      getCurrentTf: () => activeTab()?.tf || "D",
    });
    switchInspectorPane(state.activePane);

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
