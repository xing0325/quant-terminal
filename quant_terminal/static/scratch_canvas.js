/* ==========================================================================
   Scratch 3 Free-Form Multi-Column Canvas (Apple Finder-Style Free Placement)
   Overrides window.QTViews.renderAlertStudioPage with:
   - True Apple Finder free placement (exact pixel x,y, zero grid snapping)
   - Simultaneous multi-column editing + free-floating detached blocks
   - Prominent per-column top toggle switch (enabled/disabled)
   - Real-time client + backend self & cross-column conflict detection
   - Multi-column Green Flag dry-run testing with inline block traces
   ========================================================================== */
(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function apiGet(url) {
    const r = await fetch(url);
    if (!r.ok) {
      let msg = `HTTP ${r.status}`;
      try {
        const j = await r.json();
        if (j?.error) msg = j.error;
      } catch (_) {}
      throw new Error(msg);
    }
    return r.json();
  }

  async function apiPost(url, body) {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    if (!r.ok) {
      let msg = `HTTP ${r.status}`;
      try {
        const j = await r.json();
        if (j?.error) msg = j.error;
      } catch (_) {}
      throw new Error(msg);
    }
    return r.json();
  }

  const uid = (p) => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const deepClone = (obj) => JSON.parse(JSON.stringify(obj));

  /* ---------- Templates & Domain Metadata (matching backend custom_alerts.py) ---------- */
  const AS_TIME_TEMPLATES = [
    { type: "since_open", icon: "⏱️", label: "开盘后 X~Y 分钟", desc: "自动扣除11:30-13:00午休", def: { type: "since_open", start_min: 0, end_min: 30, negate: false } },
    { type: "tz_range", icon: "🌍", label: "指定时区时间段", desc: "支持北京/香港/美东/伦敦/UTC", def: { type: "tz_range", tz: "Asia/Shanghai", start: "09:30", end: "10:30", negate: false } },
    { type: "near_node", icon: "📍", label: "关键节点前后 ±N 分", desc: "开盘/午盘/尾盘30分/自定义时间", def: { type: "near_node", node: "tail_30", custom_time: "14:30", before_min: 5, after_min: 15, negate: false } },
  ];

  const AS_LOGIC_TEMPLATES = [
    { op: "AND", negate: false, icon: "⊕", label: "全部满足 (AND 组)", desc: "组内所有积木同时成立" },
    { op: "OR", negate: false, icon: "⊗", label: "任一满足 (OR 组)", desc: "组内任意一个积木成立即可" },
    { op: "AND", negate: true, icon: "⊘", label: "反向排除 (NOT 组)", desc: "对整组条件取反 (非全满足)" },
    { op: "XOR", negate: false, icon: "⊻", label: "异或组合 (XOR 组)", desc: "恰好仅有一个子条件成立" },
  ];

  const AS_COND_TEMPLATES = [
    {
      cond_type: "turnover_anomaly",
      icon: "🔄",
      color: "#f97316",
      label: "换手率异动 (今日 vs 近X日均)",
      desc: "当日换手与过去X个交易日平均换手对比",
      def: { cond_type: "turnover_anomaly", params: { lookback_days: 5, metric: "ratio", op: ">=", threshold: 1.8, annualize_intraday: true } },
    },
    {
      cond_type: "intraday_vwap_touch",
      icon: "📈",
      color: "#06b6d4",
      label: "分时白线触碰/穿越黄线 X 次",
      desc: "统计盘中价格白线触碰或上下穿均价黄线次数",
      def: { cond_type: "intraday_vwap_touch", params: { mode: "touch", count_op: ">=", count: 2, tolerance_pct: 0.12 } },
    },
    {
      cond_type: "boll_signal",
      icon: "🎯",
      color: "#8b5cf6",
      label: "布林带 BOLL 金叉 / 死叉 / 轨道",
      desc: "价格或MA5金叉/死叉中轨、突破上下轨、开口收口",
      def: { cond_type: "boll_signal", params: { period: "D", n: 20, k: 2.0, signal: "golden_cross" } },
    },
    {
      cond_type: "ma_touch_cross",
      icon: "〰️",
      color: "#10b981",
      label: "触碰 / 穿越 MA(N) 均线 X 次",
      desc: "统计最近M根K线内触碰/上穿/下穿MA或EMA次数",
      def: { cond_type: "ma_touch_cross", params: { period: "D", ma_kind: "SMA", ma_n: 20, event: "touch", window_bars: 20, count_op: ">=", count: 2, tolerance_pct: 0.35 } },
    },
    {
      cond_type: "price_pct",
      icon: "💹",
      color: "#ec4899",
      label: "价格 / 涨跌幅 / 量比 / 委比",
      desc: "通用实时行情阈值条件，适合做组合过滤",
      def: { cond_type: "price_pct", params: { field: "change_pct", op: ">=", value: 1.5 } },
    },
    {
      cond_type: "macd_rsi",
      icon: "⚡",
      color: "#6366f1",
      label: "MACD 金叉死叉 / RSI 强弱",
      desc: "多周期动量与超买超卖过滤器",
      def: { cond_type: "macd_rsi", params: { period: "D", signal: "macd_golden", threshold: 70 } },
    },
    {
      cond_type: "northbound_flow",
      icon: "🌊",
      color: "#0ea5e9",
      label: "北水 / 港股通资金流",
      desc: "沪深股通与南向资金（含数据源实时状态检测）",
      def: { cond_type: "northbound_flow", params: { channel: "south_total", metric: "net_flow_yi", op: ">=", value: 30 } },
    },
  ];

  const AS_DOMAIN_OPTS = [
    { value: "stock", label: "个股/自选" },
    { value: "index", label: "大盘指数" },
    { value: "national_etf", label: "国家队ETF" },
    { value: "sector", label: "行业板块" },
    { value: "concept", label: "概念指数(iFinD)" },
    { value: "futures", label: "期货合约" },
    { value: "northbound", label: "北水/港股通" },
  ];

  const AS_PRESET_RECIPES = [
    {
      id: "recipe_intraday_turn",
      title: "开盘异动 + 分时回踩黄线 + 非破MA20",
      desc: "展示时间窗、换手率异动、白线触黄线与反向条件(NOT)组合",
      build: (code, name) => ({
        name: `${name} 开盘换手异动+分时触黄线`,
        time_mode: "ALL",
        time_windows: [{ id: uid("tw"), type: "since_open", start_min: 0, end_min: 90, negate: false }],
        logic: {
          kind: "group",
          id: uid("root"),
          op: "AND",
          negate: false,
          children: [
            {
              kind: "cond",
              id: uid("c"),
              negate: false,
              target: { domain: "stock", code, name },
              cond_type: "turnover_anomaly",
              params: { lookback_days: 5, metric: "ratio", op: ">=", threshold: 1.5, annualize_intraday: true },
            },
            {
              kind: "cond",
              id: uid("c"),
              negate: false,
              target: { domain: "stock", code, name },
              cond_type: "intraday_vwap_touch",
              params: { mode: "touch", count_op: ">=", count: 2, tolerance_pct: 0.12 },
            },
            {
              kind: "cond",
              id: uid("c"),
              negate: true,
              target: { domain: "stock", code, name },
              cond_type: "ma_touch_cross",
              params: { period: "D", ma_kind: "SMA", ma_n: 20, event: "below", window_bars: 1, count_op: ">=", count: 1, tolerance_pct: 0.25 },
            },
          ],
        },
        actions: { popup: true, sound: true, urgent: false, cooldown_sec: 30 },
      }),
    },
    {
      id: "recipe_national_team",
      title: "国家队护盘ETF放量 + 指数BOLL/均线共振",
      desc: "跨标的监控国家队沪深300护盘篮子与上证指数技术形态",
      build: () => ({
        name: "国家队ETF护盘 + 指数共振信号",
        time_mode: "ANY",
        time_windows: [
          { id: uid("tw"), type: "near_node", node: "tail_30", custom_time: "14:30", before_min: 10, after_min: 25, negate: false },
          { id: uid("tw"), type: "tz_range", tz: "Asia/Shanghai", start: "09:30", end: "15:00", negate: false },
        ],
        logic: {
          kind: "group",
          id: uid("root"),
          op: "AND",
          negate: false,
          children: [
            {
              kind: "cond",
              id: uid("c"),
              negate: false,
              target: { domain: "national_etf", code: "NT:HS300_BASKET", name: "国家队沪深300护盘篮子(4只)" },
              cond_type: "turnover_anomaly",
              params: { lookback_days: 5, metric: "ratio", op: ">=", threshold: 1.3, annualize_intraday: true },
            },
            {
              kind: "group",
              id: uid("g"),
              op: "OR",
              negate: false,
              children: [
                {
                  kind: "cond",
                  id: uid("c"),
                  negate: false,
                  target: { domain: "index", code: "000001.SH", name: "上证指数" },
                  cond_type: "boll_signal",
                  params: { period: "15m", n: 20, k: 2.0, signal: "golden_cross" },
                },
                {
                  kind: "cond",
                  id: uid("c"),
                  negate: false,
                  target: { domain: "index", code: "000300.SH", name: "沪深300" },
                  cond_type: "ma_touch_cross",
                  params: { period: "D", ma_kind: "SMA", ma_n: 20, event: "touch", window_bars: 15, count_op: ">=", count: 2, tolerance_pct: 0.4 },
                },
              ],
            },
          ],
        },
        actions: { popup: true, sound: true, urgent: true, cooldown_sec: 45 },
      }),
    },
    {
      id: "recipe_6g_concept",
      title: "6G概念指数均线反复测试 + 期货不走弱",
      desc: "检测 iFinD 6G概念指数 (886035.TI) 与股指期货 IF 联防条件",
      build: () => ({
        name: "6G概念指数(886035.TI) 均线回踩预警",
        time_mode: "ALL",
        time_windows: [{ id: uid("tw"), type: "tz_range", tz: "Asia/Shanghai", start: "09:30", end: "14:55", negate: false }],
        logic: {
          kind: "group",
          id: uid("root"),
          op: "AND",
          negate: false,
          children: [
            {
              kind: "cond",
              id: uid("c"),
              negate: false,
              target: { domain: "concept", code: "886035.TI", name: "6G概念指数" },
              cond_type: "ma_touch_cross",
              params: { period: "D", ma_kind: "SMA", ma_n: 20, event: "touch", window_bars: 20, count_op: ">=", count: 2, tolerance_pct: 0.5 },
            },
            {
              kind: "cond",
              id: uid("c"),
              negate: true,
              target: { domain: "futures", code: "IF00.CFE", name: "沪深300股指期货主连 (IF)" },
              cond_type: "price_pct",
              params: { field: "change_pct", op: "<=", value: -2.0 },
            },
          ],
        },
        actions: { popup: true, sound: true, urgent: false, cooldown_sec: 60 },
      }),
    },
  ];

  const S3_CATEGORIES = [
    { id: "all", label: "全部", color: "#4C97FF" },
    { id: "events", label: "时间", color: "#FFBF00" },
    { id: "control", label: "控制", color: "#FFAB19" },
    { id: "volume", label: "量价", color: "#4C97FF" },
    { id: "intraday", label: "分时", color: "#9966FF" },
    { id: "indicator", label: "指标", color: "#5CB1D6" },
    { id: "capital", label: "资金", color: "#59C059" },
  ];

  const S3_COND_META = {
    turnover_anomaly: { cat: "volume", bg: "#4C97FF", stroke: "#3373CC", short: "换手异动", preview: "当日换手 ≥ 近 (5) 日均值 × (1.8) 倍" },
    price_pct: { cat: "volume", bg: "#4C97FF", stroke: "#3373CC", short: "涨跌量比", preview: "[涨跌幅 ▾] ≥ (1.5)%" },
    intraday_vwap_touch: { cat: "intraday", bg: "#9966FF", stroke: "#774DCB", short: "白线触黄线", preview: "分时白线 [触碰黄线 ▾] ≥ (2) 次" },
    ma_touch_cross: { cat: "intraday", bg: "#9966FF", stroke: "#774DCB", short: "均线触穿", preview: "[日线 ▾] [触碰 ▾] MA (20) ≥ (2) 次" },
    boll_signal: { cat: "indicator", bg: "#5CB1D6", stroke: "#2E8EB8", short: "布林BOLL", preview: "[日线 ▾] BOLL(20,2) [金叉中轨 ▾]" },
    macd_rsi: { cat: "indicator", bg: "#5CB1D6", stroke: "#2E8EB8", short: "MACD/RSI", preview: "[日线 ▾] [MACD 金叉 ▾]" },
    northbound_flow: { cat: "capital", bg: "#59C059", stroke: "#389438", short: "北水南向", preview: "[南向港股通 ▾] 净买 ≥ (30) 亿" },
  };

  /* ==========================================================================
     REAL-TIME CLIENT-SIDE CONFLICT DETECTOR (1:1 parity with custom_alerts.py)
     ========================================================================== */
  const MARKET_NODE_MINS = {
    open_auction: 9 * 60 + 25,
    open: 9 * 60 + 30,
    am_mid: 10 * 60 + 30,
    am_close: 11 * 60 + 30,
    pm_open: 13 * 60,
    tail_30: 14 * 60 + 30,
    close_auction: 14 * 60 + 57,
  };
  const TZ_SHIFT_TO_BJ_MINS = {
    "Asia/Shanghai": 0,
    "Asia/Hong_Kong": 0,
    "Asia/Tokyo": -60,
    "America/New_York": 12 * 60,
    "Europe/London": 7 * 60,
    UTC: 8 * 60,
  };
  const OP_NORM = { ">=": ">=", gte: ">=", ">": ">", gt: ">", "<=": "<=", lte: "<=", "<": "<", lt: "<", "==": "==", eq: "==", "=": "==", "!=": "!=", ne: "!=" };
  const OP_INV = { ">=": "<", ">": "<=", "<=": ">", "<": ">=", "==": "!=", "!=": "==" };
  const BOLL_NORM = { upper_break: "cross_upper_up", lower_break: "cross_lower_down" };
  const MACD_NORM = { golden_cross: "macd_golden", death_cross: "macd_death" };
  const FIELD_NORM = { price: "latest", pct: "change_pct" };
  const BOLL_EXCL = new Set([
    "death_cross|golden_cross",
    "ma5_cross_mid_down|ma5_cross_mid_up",
    "cross_lower_down|cross_upper_up",
    "cross_upper_up|death_cross",
    "cross_lower_down|golden_cross",
    "squeeze_expand|squeeze_tight",
  ]);

  function normOp(op, neg) {
    const base = OP_NORM[String(op || ">=").trim().toLowerCase()] || ">=";
    return neg ? OP_INV[base] || base : base;
  }

  function safeNum(v, def) {
    const n = Number(v);
    return Number.isFinite(n) ? n : def;
  }

  function parseHHMM(str, defMin = 570) {
    const parts = String(str || "").trim().split(":");
    const h = Number(parts[0]);
    const m = parts.length > 1 ? Number(parts[1]) : 0;
    if (Number.isInteger(h) && Number.isInteger(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return h * 60 + m;
    }
    return defMin;
  }

  function makeDayMask(fill = 1) {
    const arr = new Uint8Array(1440);
    if (fill) arr.fill(1);
    return arr;
  }

  function maskHasAny(m) {
    for (let i = 0; i < 1440; i++) if (m[i]) return true;
    return false;
  }

  function maskOverlap(a, b) {
    for (let i = 0; i < 1440; i++) if (a[i] && b[i]) return true;
    return false;
  }

  function describeTimeWindowClient(w) {
    const neg = w.negate ? "非(" : "";
    const ne = w.negate ? ")" : "";
    if (w.type === "since_open") return `${neg}开盘后${w.start_min ?? 0}~${w.end_min ?? 30}分${ne}`;
    if (w.type === "near_node") {
      const map = { open_auction: "竞价09:25", open: "开盘09:30", am_mid: "早中10:30", am_close: "午收11:30", pm_open: "午开13:00", tail_30: "尾盘14:30", close_auction: "尾竞14:57", custom: w.custom_time || "14:00" };
      return `${neg}${map[w.node] || w.node}前${w.before_min ?? 5}/后${w.after_min ?? 10}分${ne}`;
    }
    return `${neg}${(w.tz || "Asia/Shanghai").split("/").pop()} ${w.start || "09:30"}~${w.end || "15:00"}${ne}`;
  }

  function describeCondClient(node, forceNeg) {
    const neg = forceNeg !== undefined ? forceNeg : Boolean(node.negate);
    const t = node.target?.name || node.target?.code || "当前标的";
    const p = node.params || {};
    let s = "";
    if (node.cond_type === "turnover_anomaly") {
      s = `${t} 换手vs近${p.lookback_days ?? 5}日均 ${p.op || ">="}${p.threshold ?? 1.8}`;
    } else if (node.cond_type === "intraday_vwap_touch") {
      s = `${t} 分时白线${p.mode || "touch"}黄线 ${p.count_op || ">="}${p.count ?? 2}次`;
    } else if (node.cond_type === "boll_signal") {
      const sigMap = {
        golden_cross: "BOLL金叉",
        death_cross: "BOLL死叉",
        ma5_cross_mid_up: "MA5金叉中轨",
        ma5_cross_mid_down: "MA5死叉中轨",
        cross_upper_up: "突破上轨",
        upper_break: "突破上轨",
        cross_lower_down: "跌破下轨",
        lower_break: "跌破下轨",
        touch_upper: "触及上轨",
        touch_lower: "触及下轨",
        squeeze_expand: "开口扩张",
        squeeze_tight: "极度收口",
      };
      s = `${t} ${p.period || "D"} ${sigMap[p.signal] || p.signal || "BOLL"}`;
    } else if (node.cond_type === "ma_touch_cross") {
      const evMap = { touch: "触碰", cross_up: "上穿", cross_down: "下穿", cross_any: "穿越", above: "站上", below: "跌破" };
      const k = String(p.ma_kind || "SMA").toUpperCase() === "EMA" ? "EMA" : "MA";
      const n = p.ma_n ?? p.n ?? 20;
      const ev = p.event || "touch";
      s = ev === "above" || ev === "below" ? `${t} ${p.period || "D"} ${evMap[ev]}${k}${n}` : `${t} ${p.period || "D"} ${evMap[ev] || ev}${k}${n} ${p.count_op || ">="}${p.count ?? 2}次`;
    } else if (node.cond_type === "macd_rsi") {
      const sm = { macd_golden: "MACD金叉", golden_cross: "MACD金叉", macd_death: "MACD死叉", death_cross: "MACD死叉", macd_hist_pos: "MACD红柱放大", rsi_overbought: `RSI≥${p.threshold ?? 70}`, rsi_oversold: `RSI≤${p.threshold ?? 30}` };
      s = `${t} ${p.period || "D"} ${sm[p.signal] || p.signal || "MACD/RSI"}`;
    } else if (node.cond_type === "northbound_flow") {
      const chMap = { north_total: "北向资金", sh_connect: "沪股通", sz_connect: "深股通", south_total: "南向港股通" };
      s = `${chMap[p.channel] || "北向资金"}${p.metric === "turnover_yi" ? "成交额" : "净买入"}${p.op || ">="}${p.value ?? 30}亿`;
    } else {
      const fMap = { latest: "现价", price: "现价", change_pct: "涨跌幅%", pct: "涨跌幅%", amplitude_pct: "振幅%", vol_ratio: "量比", imbalance: "委比%", amount_yi: "成交额(亿)" };
      s = `${t} ${fMap[p.field || "change_pct"] || p.field}${p.op || ">="}${p.value ?? 1.5}`;
    }
    return neg ? `非[${s}]` : s;
  }

  function timeWindowMaskClient(tw) {
    const neg = Boolean(tw.negate);
    const tp = String(tw.type || "tz_range");
    if (tp === "since_open") {
      const sRaw = safeNum(tw.start_min, 0);
      const eRaw = safeNum(tw.end_min, 30);
      if (sRaw > eRaw + 1e-9) {
        return { mask: makeDayMask(0), err: `时间窗「${describeTimeWindowClient(tw)}」起始分钟(${sRaw})大于结束分钟(${eRaw})` };
      }
      const sM = clamp(Math.round(sRaw), 0, 240);
      const eM = clamp(Math.round(eRaw), 0, 240);
      if (neg && sM <= 1 && eM >= 240) {
        return { mask: makeDayMask(0), err: `时间窗「${describeTimeWindowClient(tw)}」对全交易时段取反，永不成立` };
      }
      const raw = makeDayMask(0);
      for (let k = sM; k <= eM; k++) {
        if (k <= 120) raw[570 + k] = 1;
        if (k >= 120) raw[780 + (k - 120)] = 1;
      }
      if (neg) {
        for (let i = 0; i < 1440; i++) raw[i] = raw[i] ? 0 : 1;
      }
      return { mask: raw, err: null };
    }
    if (tp === "near_node") {
      const bRaw = safeNum(tw.before_min, 5);
      const aRaw = safeNum(tw.after_min, 10);
      if (bRaw < 0 || aRaw < 0) {
        return { mask: makeDayMask(0), err: `时间窗「${describeTimeWindowClient(tw)}」偏移分钟不能为负` };
      }
      const nM = tw.node === "custom" ? parseHHMM(tw.custom_time || "14:00", 840) : MARKET_NODE_MINS[tw.node] ?? 570;
      const bM = clamp(Math.round(bRaw), 0, 180);
      const aM = clamp(Math.round(aRaw), 0, 180);
      const raw = makeDayMask(0);
      for (let m = Math.max(0, nM - bM); m <= Math.min(1439, nM + aM); m++) raw[m] = 1;
      if (neg) {
        for (let i = 0; i < 1440; i++) raw[i] = raw[i] ? 0 : 1;
      }
      if (!maskHasAny(raw)) return { mask: raw, err: `时间窗「${describeTimeWindowClient(tw)}」有效区间为空` };
      return { mask: raw, err: null };
    }
    const tz = String(tw.tz || "Asia/Shanghai");
    const shift = TZ_SHIFT_TO_BJ_MINS[tz] ?? 0;
    const sM = parseHHMM(tw.start || "09:30", 570);
    const eM = parseHHMM(tw.end || "15:00", 900);
    const raw = makeDayMask(0);
    if (sM <= eM) {
      for (let m = sM; m <= eM; m++) raw[(m + shift + 1440) % 1440] = 1;
    } else {
      for (let m = sM; m < 1440; m++) raw[(m + shift + 1440) % 1440] = 1;
      for (let m = 0; m <= eM; m++) raw[(m + shift + 1440) % 1440] = 1;
    }
    if (neg) {
      for (let i = 0; i < 1440; i++) raw[i] = raw[i] ? 0 : 1;
    }
    if (!maskHasAny(raw)) return { mask: raw, err: `时间窗「${describeTimeWindowClient(tw)}」覆盖区间为空` };
    return { mask: raw, err: null };
  }

  function analyzeTimeWindowsClient(spec) {
    const tws = (spec.time_windows || []).filter((w) => w && typeof w === "object");
    if (!tws.length) return { mask: makeDayMask(1), errors: [] };
    const mode = String(spec.time_mode || "ALL").toUpperCase() === "ANY" ? "ANY" : "ALL";
    const errors = [];
    const masks = [];
    for (const w of tws) {
      const { mask, err } = timeWindowMaskClient(w);
      if (err) errors.push(err);
      masks.push(mask);
    }
    if (mode === "ALL") {
      const eff = makeDayMask(1);
      for (const m of masks) {
        for (let i = 0; i < 1440; i++) eff[i] = eff[i] && m[i] ? 1 : 0;
      }
      if (!maskHasAny(eff) && !errors.length && tws.length >= 2) {
        errors.push(`多个时间窗（全部满足 AND）无交集，永远无法同时满足：${tws.map(describeTimeWindowClient).join(" 且 ")}`);
      }
      return { mask: eff, errors };
    }
    const eff = makeDayMask(0);
    for (const m of masks) {
      for (let i = 0; i < 1440; i++) if (m[i]) eff[i] = 1;
    }
    if (!maskHasAny(eff) && !errors.length) errors.push("所有时间窗均无有效时间区间");
    return { mask: eff, errors };
  }

  function boundsSatisfiableClient(bounds) {
    let lo = -Infinity;
    let loInc = false;
    let hi = Infinity;
    let hiInc = false;
    const neqs = [];
    const eps = 1e-9;
    for (const [op, val] of bounds) {
      if (op === ">=") {
        if (val > lo + eps) { lo = val; loInc = true; }
      } else if (op === ">") {
        if (val > lo + eps || (Math.abs(val - lo) <= eps && loInc)) { lo = val; loInc = false; }
      } else if (op === "<=") {
        if (val < hi - eps) { hi = val; hiInc = true; }
      } else if (op === "<") {
        if (val < hi - eps || (Math.abs(val - hi) <= eps && hiInc)) { hi = val; hiInc = false; }
      } else if (op === "==") {
        if (val > lo + eps) { lo = val; loInc = true; }
        if (val < hi - eps) { hi = val; hiInc = true; }
      } else if (op === "!=") {
        neqs.push(val);
      }
    }
    if (lo > hi + eps) return false;
    if (Math.abs(lo - hi) <= eps) {
      if (!(loInc && hiInc)) return false;
      for (const nv of neqs) if (Math.abs(nv - lo) <= eps) return false;
    }
    return true;
  }

  function extractCondLiteralClient(node, flipNeg = false) {
    const tgt = node.target || {};
    const dom = String(tgt.domain || "stock");
    const code = String(tgt.code || "").trim().toUpperCase();
    const ctype = String(node.cond_type || "price_pct");
    const p = node.params || {};
    const neg = Boolean(node.negate) !== Boolean(flipNeg);

    const targetKey = ctype === "northbound_flow" ? `northbound:${p.channel || "north_total"}` : `${dom}:${code}`;
    let canonParams = "";
    let numKey = null;
    let numBound = null;
    let dirKey = null;
    let dirKind = null;
    let dirVal = null;

    if (ctype === "price_pct") {
      const fld = FIELD_NORM[String(p.field || "change_pct")] || String(p.field || "change_pct");
      const val = safeNum(p.value, 2.0);
      canonParams = JSON.stringify([fld, normOp(p.op, false), Number(val.toFixed(6))]);
      numKey = `price_pct|${targetKey}|${fld}`;
      numBound = [normOp(p.op, neg), val];
    } else if (ctype === "turnover_anomaly") {
      const days = clamp(Math.round(safeNum(p.lookback_days, 5)), 1, 250);
      const metric = String(p.metric || "ratio");
      const ann = p.annualize_intraday !== false;
      const th = safeNum(p.threshold, 2.0);
      canonParams = JSON.stringify([ann, days, metric, normOp(p.op, false), Number(th.toFixed(6))]);
      numKey = `turnover_anomaly|${targetKey}|${days}|${metric}|${ann}`;
      numBound = [normOp(p.op, neg), th];
    } else if (ctype === "northbound_flow") {
      const ch = String(p.channel || "north_total");
      const metric = String(p.metric || "net_flow_yi");
      const val = safeNum(p.value, 50.0);
      canonParams = JSON.stringify([ch, metric, normOp(p.op, false), Number(val.toFixed(4))]);
      numKey = `northbound_flow|${ch}|${metric}`;
      numBound = [normOp(p.op, neg), val];
    } else if (ctype === "intraday_vwap_touch") {
      const mode = String(p.mode || "touch");
      const tol = Number(safeNum(p.tolerance_pct, 0.08).toFixed(4));
      const cnt = clamp(Math.round(safeNum(p.count, 2)), 1, 50);
      canonParams = JSON.stringify([cnt, normOp(p.count_op, false), mode, tol]);
      numKey = `intraday_vwap_touch|${targetKey}|${mode}|${tol}`;
      numBound = [normOp(p.count_op, neg), cnt];
    } else if (ctype === "macd_rsi") {
      const per = String(p.period || "D");
      const rawSig = String(p.signal || "macd_golden");
      const sig = MACD_NORM[rawSig] || rawSig;
      if (sig === "rsi_overbought" || sig === "rsi_oversold" || sig === "rsi") {
        const th = safeNum(p.threshold ?? p.value, sig === "rsi_overbought" ? 70 : sig === "rsi_oversold" ? 30 : 50);
        canonParams = JSON.stringify([per, sig, Number(th.toFixed(4)), sig === "rsi" ? normOp(p.op, false) : ""]);
        numKey = `macd_rsi_rsi|${targetKey}|${per}`;
        numBound = [normOp(sig === "rsi_overbought" ? ">=" : sig === "rsi_oversold" ? "<=" : p.op, neg), th];
      } else {
        canonParams = JSON.stringify([per, sig]);
        if ((sig === "macd_golden" || sig === "macd_death") && !neg) {
          dirKind = "macd_cross";
          dirKey = `macd_cross|${targetKey}|${per}`;
          dirVal = sig;
        }
      }
    } else if (ctype === "boll_signal") {
      const per = String(p.period || "D");
      const n = clamp(Math.round(safeNum(p.n, 20)), 2, 200);
      const k = Number(safeNum(p.k, 2.0).toFixed(2));
      const rawSig = String(p.signal || "golden_cross");
      const sig = BOLL_NORM[rawSig] || rawSig;
      canonParams = JSON.stringify([k, n, per, sig]);
      if (!neg) {
        dirKind = "boll_signal";
        dirKey = `boll_signal|${targetKey}|${per}|${n}|${k}`;
        dirVal = sig;
      }
    } else if (ctype === "ma_touch_cross") {
      const per = String(p.period || "D");
      const maKind = String(p.ma_kind || "SMA").toUpperCase() === "EMA" ? "EMA" : "SMA";
      const maN = clamp(Math.round(safeNum(p.ma_n ?? p.n, 20)), 1, 500);
      const ev = String(p.event || "touch");
      if (ev === "above" || ev === "below") {
        canonParams = JSON.stringify([ev, maKind, maN, per]);
        if (!neg) {
          dirKind = "ma_pos";
          dirKey = `ma_pos|${targetKey}|${per}|${maKind}|${maN}`;
          dirVal = ev;
        }
      } else {
        const win = clamp(Math.round(safeNum(p.window_bars, 20)), 1, 200);
        const cnt = clamp(Math.round(safeNum(p.count, 2)), 1, 50);
        const cop = normOp(p.count_op, false);
        canonParams = JSON.stringify([ev, maKind, maN, per, cnt, cop, win]);
        numKey = `ma_touch_cross_cnt|${targetKey}|${per}|${maKind}|${maN}|${ev}|${win}`;
        numBound = [normOp(p.count_op, neg), cnt];
        if (!neg && (ev === "cross_up" || ev === "cross_down") && (cop === ">=" || cop === ">" || cop === "==") && cnt >= 1) {
          dirKind = "ma_cross";
          dirKey = `ma_cross|${targetKey}|${per}|${maKind}|${maN}`;
          dirVal = ev;
        }
      }
    } else {
      canonParams = JSON.stringify(p);
    }

    return {
      negate: neg,
      targetKey,
      ctype,
      sig: `${targetKey}|${ctype}|${canonParams}`,
      desc: describeCondClient(node, neg),
      numKey,
      numBound,
      dirKind,
      dirKey,
      dirVal,
    };
  }

  function areDirExclusiveClient(kind, a, b) {
    if (a === b) return false;
    const pair = [a, b].sort().join("|");
    if (kind === "boll_signal") return BOLL_EXCL.has(pair);
    if (kind === "macd_cross") return pair === "macd_death|macd_golden";
    if (kind === "ma_pos") return pair === "above|below";
    if (kind === "ma_cross") return pair === "cross_down|cross_up";
    return false;
  }

  function extractConjLiteralsClient(node, flipNeg = false) {
    if (!node || typeof node !== "object") return [];
    if (node.kind === "cond") return [extractCondLiteralClient(node, flipNeg)];
    const op = String(node.op || "AND").toUpperCase();
    const effNeg = Boolean(node.negate) !== Boolean(flipNeg);
    const children = (node.children || []).filter((c) => c && typeof c === "object");
    if (op === "AND" && !effNeg) {
      return children.flatMap((ch) => extractConjLiteralsClient(ch, false));
    }
    if (op === "OR" && effNeg) {
      return children.flatMap((ch) => extractConjLiteralsClient(ch, true));
    }
    return [];
  }

  function checkConjContradictionsClient(lits) {
    const reasons = [];
    const seen = new Set();

    const bySig = new Map();
    for (const lit of lits) {
      let slot = bySig.get(lit.sig);
      if (!slot) { slot = {}; bySig.set(lit.sig, slot); }
      slot[lit.negate ? "T" : "F"] = lit;
    }
    for (const [sig, slot] of bySig.entries()) {
      if (slot.T && slot.F) {
        const k = `not|${sig}`;
        if (!seen.has(k)) {
          seen.add(k);
          reasons.push(`条件「${slot.F.desc}」与「${slot.T.desc}」互为取反，无法同时成立`);
        }
      }
    }

    const byNum = new Map();
    for (const lit of lits) {
      if (lit.numKey && lit.numBound) {
        if (!byNum.has(lit.numKey)) byNum.set(lit.numKey, []);
        byNum.get(lit.numKey).push(lit);
      }
    }
    for (const [nk, grp] of byNum.entries()) {
      if (grp.length < 2) continue;
      if (!boundsSatisfiableClient(grp.map((x) => x.numBound))) {
        if (grp.length === 2 && grp[0].sig === grp[1].sig && grp[0].negate !== grp[1].negate) continue;
        const k = `num|${nk}`;
        if (!seen.has(k)) {
          seen.add(k);
          reasons.push(`数值区间矛盾：${grp.slice(0, 3).map((x) => `「${x.desc}」`).join(" 与 ")} 无法同时满足`);
        }
      }
    }

    const byDir = new Map();
    for (const lit of lits) {
      if (lit.dirKey && lit.dirVal && !lit.negate) {
        if (!byDir.has(lit.dirKey)) byDir.set(lit.dirKey, []);
        byDir.get(lit.dirKey).push(lit);
      }
    }
    for (const [dk, grp] of byDir.entries()) {
      for (let i = 0; i < grp.length; i++) {
        for (let j = i + 1; j < grp.length; j++) {
          if (areDirExclusiveClient(grp[i].dirKind, grp[i].dirVal, grp[j].dirVal)) {
            const pk = `dir|${dk}|${[grp[i].dirVal, grp[j].dirVal].sort().join("|")}`;
            if (!seen.has(pk)) {
              seen.add(pk);
              reasons.push(`方向信号矛盾：「${grp[i].desc}」与「${grp[j].desc}」互斥`);
            }
          }
        }
      }
    }
    return reasons;
  }

  function canonTreeSigClient(node) {
    if (!node || typeof node !== "object") return "";
    if (node.kind === "cond") {
      const lit = extractCondLiteralClient(node, false);
      return `C:${lit.negate ? 1 : 0}:${lit.sig}`;
    }
    const op = String(node.op || "AND").toUpperCase();
    const neg = node.negate ? 1 : 0;
    const chs = (node.children || []).filter((c) => c && typeof c === "object").map(canonTreeSigClient).sort();
    return `G:${op}:${neg}:[${chs.join(",")}]`;
  }

  function hasAnyCondNode(n) {
    if (!n || typeof n !== "object") return false;
    if (n.kind === "cond") return true;
    return (n.children || []).some(hasAnyCondNode);
  }

  function canonSpecSigClient(spec) {
    const tws = (spec.time_windows || [])
      .filter((w) => w && typeof w === "object")
      .map((w) => JSON.stringify([w.type || "tz_range", Boolean(w.negate), w.tz || "", w.start || "", w.end || "", w.start_min ?? 0, w.end_min ?? 30, w.node || "", w.custom_time || "", w.before_min ?? 5, w.after_min ?? 10]))
      .sort();
    const tmode = String(spec.time_mode || "ALL").toUpperCase() === "ANY" ? "ANY" : "ALL";
    return {
      sig: `${tmode}|${tws.join(";")}|${canonTreeSigClient(spec.logic)}`,
      hasCond: hasAnyCondNode(spec.logic),
    };
  }

  function detectRuleConflictsClient(items) {
    if (!Array.isArray(items)) return [];
    const conflicts = [];
    const active = [];

    items.forEach((item, idx) => {
      if (!item || typeof item !== "object") return;
      if (item.enabled === false) return;
      const spec = item.spec && typeof item.spec === "object" ? item.spec : item.logic ? item : null;
      if (!spec) return;

      const rid = item.id !== undefined && item.id !== null ? item.id : `rule_${idx}`;
      const rname = String(item.name || spec.name || `规则 ${idx + 1}`).trim() || `规则 ${idx + 1}`;

      const { mask, errors: twErrs } = analyzeTimeWindowsClient(spec);
      for (const err of twErrs) {
        conflicts.push({
          severity: "error",
          kind: "self_contradiction",
          rule_ids: [rid],
          rule_names: [rname],
          message: `「${rname}」自相矛盾：${err}`,
        });
      }

      const seenSelf = new Set();
      function walkSelf(node, checkedParent = false) {
        if (!node || typeof node !== "object" || node.kind !== "group") return;
        const op = String(node.op || "AND").toUpperCase();
        const neg = Boolean(node.negate);
        const children = (node.children || []).filter((c) => c && typeof c === "object");
        const isConj = (op === "AND" && !neg) || (op === "OR" && neg);

        if (isConj && !checkedParent) {
          const lits = extractConjLiteralsClient(node, false);
          for (const reason of checkConjContradictionsClient(lits)) {
            if (!seenSelf.has(reason)) {
              seenSelf.add(reason);
              conflicts.push({
                severity: "error",
                kind: "self_contradiction",
                rule_ids: [rid],
                rule_names: [rname],
                message: `「${rname}」内部条件矛盾：${reason}`,
              });
            }
          }
        } else if (op === "XOR" && !neg && children.length === 2) {
          if (canonTreeSigClient(children[0]) === canonTreeSigClient(children[1])) {
            const reason = "异或(XOR)组中两个子条件完全相同，永远不成立";
            if (!seenSelf.has(reason)) {
              seenSelf.add(reason);
              conflicts.push({
                severity: "error",
                kind: "self_contradiction",
                rule_ids: [rid],
                rule_names: [rname],
                message: `「${rname}」内部条件矛盾：${reason}`,
              });
            }
          }
        }

        for (const ch of children) {
          if (ch.kind === "group") {
            const chOp = String(ch.op || "AND").toUpperCase();
            const chNeg = Boolean(ch.negate);
            const flattened = isConj && ((op === "AND" && !neg && chOp === "AND" && !chNeg) || (op === "OR" && neg && chOp === "OR" && !chNeg));
            walkSelf(ch, flattened);
          }
        }
      }

      if (spec.logic && typeof spec.logic === "object") {
        walkSelf(spec.logic, false);
      }
      const rootLits = spec.logic ? extractConjLiteralsClient(spec.logic, false) : [];
      const { sig: specSig, hasCond } = canonSpecSigClient(spec);
      active.push({ id: rid, name: rname, mask, rootLits, specSig, hasCond });
    });

    for (let i = 0; i < active.length; i++) {
      const ea = active[i];
      for (let j = i + 1; j < active.length; j++) {
        const eb = active[j];

        const sameName = Boolean(ea.name && ea.name === eb.name);
        const sameLogic = Boolean(ea.hasCond && eb.hasCond && ea.specSig === eb.specSig);
        if (sameName || sameLogic) {
          const msg =
            sameName && sameLogic
              ? `规则「${ea.name}」存在重复列（名称与积木条件完全相同），建议关闭或删除其中一列`
              : sameLogic
              ? `规则「${ea.name}」与「${eb.name}」的积木条件完全重复，建议关闭或合并其中一列`
              : `规则「${ea.name}」存在同名重复列，建议修改名称以区分`;
          conflicts.push({
            severity: "warn",
            kind: "duplicate",
            rule_ids: [ea.id, eb.id],
            rule_names: [ea.name, eb.name],
            message: msg,
          });
        }

        if (!maskOverlap(ea.mask, eb.mask)) continue;
        if (!ea.rootLits.length || !eb.rootLits.length) continue;

        const pairSeen = new Set();

        for (const la of ea.rootLits) {
          for (const lb of eb.rootLits) {
            if (la.sig === lb.sig && la.negate !== lb.negate) {
              const k = `cn|${la.sig}`;
              if (!pairSeen.has(k)) {
                pairSeen.add(k);
                conflicts.push({
                  severity: "error",
                  kind: "cross_contradiction",
                  rule_ids: [ea.id, eb.id],
                  rule_names: [ea.name, eb.name],
                  message: `「${ea.name}」与「${eb.name}」冲突：同标的「${la.desc}」与「${lb.desc}」互为取反`,
                });
              }
            }
          }
        }

        const numA = new Map();
        const numB = new Map();
        for (const la of ea.rootLits) if (la.numKey && la.numBound) { if (!numA.has(la.numKey)) numA.set(la.numKey, []); numA.get(la.numKey).push(la); }
        for (const lb of eb.rootLits) if (lb.numKey && lb.numBound) { if (!numB.has(lb.numKey)) numB.set(lb.numKey, []); numB.get(lb.numKey).push(lb); }
        for (const [nk, ga] of numA.entries()) {
          const gb = numB.get(nk);
          if (!gb) continue;
          const ba = ga.map((x) => x.numBound);
          const bb = gb.map((x) => x.numBound);
          if (boundsSatisfiableClient(ba) && boundsSatisfiableClient(bb) && !boundsSatisfiableClient([...ba, ...bb])) {
            if (ga.length === 1 && gb.length === 1 && ga[0].sig === gb[0].sig && ga[0].negate !== gb[0].negate) continue;
            const k = `cnum|${nk}`;
            if (!pairSeen.has(k)) {
              pairSeen.add(k);
              conflicts.push({
                severity: "error",
                kind: "cross_contradiction",
                rule_ids: [ea.id, eb.id],
                rule_names: [ea.name, eb.name],
                message: `「${ea.name}」与「${eb.name}」数值区间冲突：「${ga[0].desc}」与「${gb[0].desc}」在重叠时段内互斥`,
              });
            }
          }
        }

        const dirA = new Map();
        const dirB = new Map();
        for (const la of ea.rootLits) if (la.dirKey && la.dirVal && !la.negate) { if (!dirA.has(la.dirKey)) dirA.set(la.dirKey, []); dirA.get(la.dirKey).push(la); }
        for (const lb of eb.rootLits) if (lb.dirKey && lb.dirVal && !lb.negate) { if (!dirB.has(lb.dirKey)) dirB.set(lb.dirKey, []); dirB.get(lb.dirKey).push(lb); }
        for (const [dk, ga] of dirA.entries()) {
          const gb = dirB.get(dk);
          if (!gb) continue;
          for (const la of ga) {
            for (const lb of gb) {
              if (areDirExclusiveClient(la.dirKind, la.dirVal, lb.dirVal)) {
                const k = `cdir|${dk}|${[la.dirVal, lb.dirVal].sort().join("|")}`;
                if (!pairSeen.has(k)) {
                  pairSeen.add(k);
                  conflicts.push({
                    severity: "error",
                    kind: "cross_contradiction",
                    rule_ids: [ea.id, eb.id],
                    rule_names: [ea.name, eb.name],
                    message: `「${ea.name}」与「${eb.name}」方向信号冲突：「${la.desc}」与「${lb.desc}」互斥`,
                  });
                }
              }
            }
          }
        }
      }
    }
    return conflicts;
  }

  /* ==========================================================================
     MAIN FREE-CANVAS ALERT STUDIO PAGE RENDERER
     ========================================================================== */
  async function renderAlertStudioPage(container, callbacks = {}) {
    container.innerHTML = `<div class="hub-scroll"><div class="subpage-wrap"><div class="muted">正在加载 Scratch 3 自由画布多列工作台...</div></div></div>`;

    let catalog = { domains: {}, datasource_audit: [], clock: "" };
    let rulesList = [];
    try {
      const [catRes, rulesRes] = await Promise.all([apiGet("/api/alert-targets"), apiGet("/api/custom-alerts")]);
      catalog = catRes || catalog;
      rulesList = rulesRes?.rules || [];
    } catch (e) {
      container.innerHTML = `<div class="hub-scroll"><div class="subpage-wrap"><div class="up">加载报警工作室失败：${esc(e.message)}</div></div></div>`;
      return;
    }

    const defCode = callbacks.selectedCode || "300033.SZ";
    const defName = callbacks.selectedName || "同花顺";

    // Workspace multi-column & floating-block state
    let topZ = 10;
    let columns = [];
    let floatingBlocks = [];
    let activeColId = null;
    let activeGroupId = null;
    let activeCat = "all";
    let auditOpen = false;
    let clockOverride = "";
    let testResultsByCid = {}; // { [cid]: resultObj }
    let testClockLast = "";
    let conflicts = [];
    let saveGuardOpen = false;
    let newColSpawnCount = 0;

    function ensureUniqueIds(spec) {
      if (!spec.time_windows) spec.time_windows = [];
      spec.time_windows.forEach((w) => { if (!w.id) w.id = uid("tw"); });
      if (!spec.logic || spec.logic.kind !== "group") {
        spec.logic = { kind: "group", id: uid("root"), op: "AND", negate: false, children: [] };
      }
      const seen = new Set();
      function walk(n, pfx) {
        if (!n || typeof n !== "object") return;
        if (!n.id || seen.has(n.id)) n.id = uid(pfx);
        seen.add(n.id);
        if (Array.isArray(n.children)) {
          n.children.forEach((ch) => walk(ch, ch.kind === "group" ? "g" : "c"));
        }
      }
      walk(spec.logic, "root");
      if (!spec.actions) spec.actions = { popup: true, sound: true, urgent: false, cooldown_sec: 30 };
      return spec;
    }

    function makeColumnFromRule(rule, idx) {
      const spec = ensureUniqueIds(deepClone(rule.spec));
      const pos = spec.canvas_pos;
      const hasPos = pos && Number.isFinite(Number(pos.x)) && Number.isFinite(Number(pos.y));
      const colIdx = idx % 3;
      const rowIdx = Math.floor(idx / 3);
      const x = hasPos ? clamp(Number(pos.x), 0, 7600) : 36 + colIdx * 442;
      const y = hasPos ? clamp(Number(pos.y), 0, 7600) : 36 + rowIdx * 490;
      spec.canvas_pos = { x, y };
      return {
        cid: uid("col"),
        id: rule.id ?? null,
        enabled: rule.enabled !== false,
        mode: rule.mode === "once" ? "once" : "every",
        note: rule.note || "",
        x,
        y,
        z: ++topZ,
        dirty: false,
        spec,
      };
    }

    function makeColumnFromSpec(specObj, opts = {}) {
      const spec = ensureUniqueIds(deepClone(specObj));
      const x = clamp(Number(opts.x ?? 36), 0, 7600);
      const y = clamp(Number(opts.y ?? 36), 0, 7600);
      spec.canvas_pos = { x, y };
      return {
        cid: uid("col"),
        id: opts.id ?? null,
        enabled: opts.enabled !== false,
        mode: opts.mode === "once" ? "once" : "every",
        note: opts.note || "",
        x,
        y,
        z: ++topZ,
        dirty: opts.dirty !== undefined ? opts.dirty : true,
        spec,
      };
    }

    // Initialize: load ALL saved block rules simultaneously onto the free canvas
    const savedBlockRules = rulesList.filter((r) => r.rule_type === "blocks" && r.spec && typeof r.spec === "object");
    if (savedBlockRules.length > 0) {
      columns = savedBlockRules.map((r, idx) => makeColumnFromRule(r, idx));
    } else {
      // 2 non-conflicting starter columns so multi-column editing is immediately tangible
      columns = [
        makeColumnFromSpec(AS_PRESET_RECIPES[0].build(defCode, defName), { x: 36, y: 36, enabled: true, dirty: true }),
        makeColumnFromSpec(AS_PRESET_RECIPES[1].build(defCode, defName), { x: 478, y: 36, enabled: true, dirty: true }),
      ];
    }

    if (callbacks.editRuleId) {
      const hit = columns.find((c) => c.id === callbacks.editRuleId);
      if (hit) {
        activeColId = hit.cid;
        activeGroupId = hit.spec.logic.id;
        hit.z = ++topZ;
      }
    }
    if (!activeColId && columns.length) {
      activeColId = columns[0].cid;
      activeGroupId = columns[0].spec.logic.id;
    }

    /* ---------- Tree Helpers Scoped Per Column ---------- */
    function getCol(cid) {
      return columns.find((c) => c.cid === cid) || null;
    }

    function getActiveCol() {
      return getCol(activeColId) || columns[0] || null;
    }

    function findNode(tree, id) {
      if (!tree) return null;
      if (tree.id === id) return tree;
      if (Array.isArray(tree.children)) {
        for (const ch of tree.children) {
          const hit = findNode(ch, id);
          if (hit) return hit;
        }
      }
      return null;
    }

    function removeNodeFromTree(tree, id) {
      if (!tree || !Array.isArray(tree.children)) return null;
      const idx = tree.children.findIndex((c) => c.id === id);
      if (idx >= 0) return tree.children.splice(idx, 1)[0];
      for (const ch of tree.children) {
        if (ch.kind === "group") {
          const rm = removeNodeFromTree(ch, id);
          if (rm) return rm;
        }
      }
      return null;
    }

    function isDescendant(parent, targetId) {
      if (!parent || !Array.isArray(parent.children)) return false;
      for (const ch of parent.children) {
        if (ch.id === targetId || isDescendant(ch, targetId)) return true;
      }
      return false;
    }

    function recomputeConflicts() {
      conflicts = detectRuleConflictsClient(
        columns.map((c) => ({
          id: c.cid,
          name: c.spec.name || "未命名规则",
          enabled: c.enabled,
          spec: c.spec,
        }))
      );
      if (!conflicts.some((c) => c.severity === "error")) {
        saveGuardOpen = false;
      }
      return conflicts;
    }

    function getColumnConflictStatus(cid) {
      let hasErr = false;
      let hasWarn = false;
      const list = [];
      for (const cf of conflicts) {
        if ((cf.rule_ids || []).includes(cid)) {
          list.push(cf);
          if (cf.severity === "error") hasErr = true;
          else hasWarn = true;
        }
      }
      return { hasErr, hasWarn, list };
    }

    function formatLocalFormula(spec) {
      const tws = (spec.time_windows || []).map(describeTimeWindowClient);
      const fmtNode = (n) => {
        if (!n) return "";
        if (n.kind === "cond") return describeCondClient(n);
        const opTxt = n.op === "OR" ? " 或 " : n.op === "XOR" ? " 异或 " : " 且 ";
        const inner = (n.children || []).map(fmtNode).filter(Boolean).join(opTxt) || "拖入条件积木";
        const wrapped = (n.children || []).length > 1 ? `(${inner})` : inner;
        return n.negate ? `非${wrapped}` : wrapped;
      };
      const twPart = tws.length ? `[${tws.join(spec.time_mode === "ANY" ? " 或 " : " 且 ")}] ` : "[全时段] ";
      return twPart + fmtNode(spec.logic);
    }

    function makeCondNodeFromTpl(tplDef) {
      const isNb = tplDef.cond_type === "northbound_flow";
      const tgt = isNb
        ? { domain: "northbound", code: "NB:SOUTH_TOTAL", name: "南向资金 (港股通实时流)" }
        : { domain: "stock", code: defCode, name: defName };
      return {
        kind: "cond",
        id: uid("c"),
        negate: false,
        target: tgt,
        cond_type: tplDef.cond_type,
        params: deepClone(tplDef.params || {}),
      };
    }

    function getNextViewportSpawnPos() {
      const ws = container.querySelector(".s3-workspace");
      const baseX = (ws ? ws.scrollLeft : 0) + 48 + (newColSpawnCount % 5) * 44;
      const baseY = (ws ? ws.scrollTop : 0) + 48 + (newColSpawnCount % 5) * 34;
      newColSpawnCount += 1;
      return { x: clamp(Math.round(baseX), 24, 7200), y: clamp(Math.round(baseY), 24, 7200) };
    }

    function focusColumn(cid, scrollIntoView = false, pulse = false) {
      const col = getCol(cid);
      if (!col) return;
      activeColId = col.cid;
      if (!findNode(col.spec.logic, activeGroupId)) {
        activeGroupId = col.spec.logic.id;
      }
      col.z = ++topZ;
      const ws = container.querySelector(".s3-workspace");
      const card = container.querySelector(`.s3-col-card[data-col-id="${col.cid}"]`);
      if (card) {
        container.querySelectorAll(".s3-col-card.is-focused").forEach((el) => el.classList.remove("is-focused"));
        card.classList.add("is-focused");
        card.style.zIndex = String(col.z);
        if (scrollIntoView && ws) {
          ws.scrollTo({
            left: Math.max(0, col.x - 48),
            top: Math.max(0, col.y - 36),
            behavior: "smooth",
          });
        }
        if (pulse) {
          card.classList.remove("is-locating");
          void card.offsetWidth;
          card.classList.add("is-locating");
          setTimeout(() => card.classList.remove("is-locating"), 1900);
        }
      }
    }

    /* ---------- Mutations ---------- */
    function markColDirty(col) {
      if (!col) return;
      col.dirty = true;
      delete testResultsByCid[col.cid];
    }

    function addTimeBlockToCol(col, tplDef) {
      if (!col) {
        const pos = getNextViewportSpawnPos();
        col = createColumnAt(pos.x, pos.y, { timeWindows: [{ ...deepClone(tplDef), id: uid("tw") }] });
      } else {
        col.spec.time_windows.push({ ...deepClone(tplDef), id: uid("tw") });
        markColDirty(col);
      }
      activeColId = col.cid;
      render();
    }

    function addLogicGroupToCol(col, op, negate, targetGroupId) {
      if (!col) {
        const pos = getNextViewportSpawnPos();
        col = createColumnAt(pos.x, pos.y, { rootOp: op, rootNegate: negate });
        activeColId = col.cid;
        activeGroupId = col.spec.logic.id;
        render();
        return;
      }
      const grp = findNode(col.spec.logic, targetGroupId) || col.spec.logic;
      const newGrp = { kind: "group", id: uid("g"), op, negate: Boolean(negate), children: [] };
      grp.children.push(newGrp);
      activeColId = col.cid;
      activeGroupId = newGrp.id;
      markColDirty(col);
      render();
    }

    function addCondBlockToCol(col, tplDef, targetGroupId) {
      if (!col) {
        const pos = getNextViewportSpawnPos();
        col = createColumnAt(pos.x, pos.y);
      }
      const grp = findNode(col.spec.logic, targetGroupId) || col.spec.logic;
      grp.children.push(makeCondNodeFromTpl(tplDef));
      activeColId = col.cid;
      activeGroupId = grp.id;
      markColDirty(col);
      render();
    }

    function createColumnAt(x, y, opts = {}) {
      const idx = columns.length + 1;
      const spec = {
        version: 2,
        name: opts.name || `规则列 ${idx}`,
        time_mode: "ALL",
        time_windows: opts.timeWindows || [],
        logic: {
          kind: "group",
          id: uid("root"),
          op: opts.rootOp || "AND",
          negate: Boolean(opts.rootNegate),
          children: opts.children || [],
        },
        actions: { popup: true, sound: true, urgent: false, cooldown_sec: 30 },
        canvas_pos: { x: Math.round(x), y: Math.round(y) },
      };
      const col = makeColumnFromSpec(spec, { x, y, enabled: opts.enabled !== false, dirty: true });
      columns.push(col);
      activeColId = col.cid;
      activeGroupId = col.spec.logic.id;
      return col;
    }

    async function toggleColumnEnabled(col, newEnabled) {
      if (!col) return;
      col.enabled = Boolean(newEnabled);
      if (!col.enabled) {
        delete testResultsByCid[col.cid];
      }
      if (col.id) {
        try {
          const res = await apiPost("/api/custom-alerts/toggle", { id: col.id, enabled: col.enabled });
          if (res.rules) rulesList = res.rules;
          if (callbacks.onRulesChanged) await callbacks.onRulesChanged();
        } catch (err) {
          if (callbacks.pushToast) callbacks.pushToast("切换开关失败", err.message, "", "WARN");
        }
      }
      render();
    }

    async function saveSingleColumn(col, silent = false) {
      if (!col) return { ok: false, reason: "missing" };
      if (!hasAnyCondNode(col.spec.logic)) {
        if (!silent && callbacks.pushToast) {
          callbacks.pushToast("请至少拼入 1 个条件积木", `「${col.spec.name || "未命名规则"}」还没有条件积木`, "", "WARN");
        }
        return { ok: false, reason: "empty" };
      }
      col.spec.canvas_pos = { x: Math.round(col.x), y: Math.round(col.y) };
      const payload = {
        id: col.id,
        rule_type: "blocks",
        name: (col.spec.name || "自定义积木报警").trim(),
        mode: col.mode || "every",
        enabled: col.enabled,
        note: col.note || "",
        spec: col.spec,
      };
      const res = await apiPost("/api/custom-alerts", payload);
      if (res.ok) {
        col.id = res.rule?.id || col.id;
        col.dirty = false;
        if (res.rules) rulesList = res.rules;
        if (!silent) {
          if (callbacks.onRulesChanged) await callbacks.onRulesChanged();
          const st = getColumnConflictStatus(col.cid);
          if (st.hasErr) {
            if (callbacks.pushToast) callbacks.pushToast("已保存（但存在规则矛盾）", st.list[0]?.message || "", "", "WARN");
          } else if (callbacks.pushToast) {
            callbacks.pushToast("规则列已保存", res.rule?.text || col.spec.name, res.rule?.code || "");
          }
        }
        return { ok: true, rule: res.rule };
      }
      return { ok: false, reason: res.error || "save_failed" };
    }

    async function saveAllColumns({ force = false, onlyNonConflicting = false } = {}) {
      recomputeConflicts();
      // Validate against backend as well
      try {
        const valRes = await apiPost("/api/custom-alerts/validate", {
          rules: columns.map((c) => ({ id: c.cid, name: c.spec.name, enabled: c.enabled, spec: c.spec })),
        });
        if (valRes?.ok && Array.isArray(valRes.conflicts)) {
          conflicts = valRes.conflicts;
        }
      } catch (_) {}

      const errConflicts = conflicts.filter((c) => c.severity === "error");
      if (errConflicts.length > 0 && !force && !onlyNonConflicting) {
        saveGuardOpen = true;
        if (callbacks.pushToast) {
          callbacks.pushToast(
            `发现 ${errConflicts.length} 项规则矛盾`,
            "请先修改或关闭冲突列开关，或在顶部报错条选择「仅保存无冲突列」/「强制保存」",
            "",
            "WARN"
          );
        }
        render();
        return;
      }

      const conflictCidSet = new Set();
      errConflicts.forEach((cf) => (cf.rule_ids || []).forEach((id) => conflictCidSet.add(id)));

      let savedCnt = 0;
      let skippedEmpty = 0;
      let skippedConflict = 0;

      for (const col of columns) {
        if (onlyNonConflicting && conflictCidSet.has(col.cid)) {
          skippedConflict += 1;
          continue;
        }
        if (!hasAnyCondNode(col.spec.logic)) {
          skippedEmpty += 1;
          continue;
        }
        try {
          const r = await saveSingleColumn(col, true);
          if (r.ok) savedCnt += 1;
        } catch (_) {}
      }

      saveGuardOpen = false;
      if (callbacks.onRulesChanged) await callbacks.onRulesChanged();
      if (callbacks.pushToast) {
        const extras = [];
        if (skippedConflict) extras.push(`跳过 ${skippedConflict} 个冲突列`);
        if (skippedEmpty) extras.push(`跳过 ${skippedEmpty} 个空列`);
        callbacks.pushToast(
          `已保存 ${savedCnt} 个规则列`,
          extras.length ? extras.join(" · ") : "所有列位置与开关状态已持久化",
          ""
        );
      }
      render();
    }

    async function deleteColumn(col) {
      if (!col) return;
      if (col.id) {
        try {
          const res = await apiPost("/api/custom-alerts/delete", { id: col.id });
          if (res.rules) rulesList = res.rules;
          if (callbacks.onRulesChanged) await callbacks.onRulesChanged();
        } catch (err) {
          if (callbacks.pushToast) callbacks.pushToast("删除失败", err.message, "", "WARN");
          return;
        }
      }
      columns = columns.filter((c) => c.cid !== col.cid);
      delete testResultsByCid[col.cid];
      if (activeColId === col.cid) {
        activeColId = columns[0]?.cid || null;
        activeGroupId = columns[0]?.spec.logic.id || null;
      }
      render();
    }

    function duplicateColumn(col) {
      if (!col) return;
      const clonedSpec = ensureUniqueIds(deepClone(col.spec));
      clonedSpec.name = `${col.spec.name || "规则"} (副本)`;
      const newCol = makeColumnFromSpec(clonedSpec, {
        x: clamp(col.x + 46, 0, 7200),
        y: clamp(col.y + 42, 0, 7200),
        enabled: col.enabled,
        mode: col.mode,
        note: col.note,
        dirty: true,
      });
      columns.push(newCol);
      activeColId = newCol.cid;
      activeGroupId = newCol.spec.logic.id;
      render();
    }

    function tidyArrangeColumns() {
      // Manual-only optional arrangement (NEVER called automatically!)
      const colW = 444;
      const rowH = 510;
      const perRow = Math.max(2, Math.min(4, Math.ceil(Math.sqrt(columns.length || 1))));
      columns.forEach((col, idx) => {
        const c = idx % perRow;
        const r = Math.floor(idx / perRow);
        col.x = 36 + c * colW;
        col.y = 36 + r * rowH;
        col.spec.canvas_pos = { x: col.x, y: col.y };
        col.dirty = true;
      });
      const fltStartY = 36 + Math.ceil((columns.length || 1) / perRow) * rowH;
      floatingBlocks.forEach((flt, idx) => {
        flt.x = 36 + (idx % 3) * 416;
        flt.y = fltStartY + Math.floor(idx / 3) * 140;
      });
      render();
    }

    /* ---------- HTML Fragment Renderers ---------- */
    function renderTimeBlockHtml(colCid, tw, testRes) {
      const tr = testRes?.time_traces?.find((x) => x.id === tw.id);
      let bodyHtml = "";
      if (tw.type === "since_open") {
        bodyHtml = `
          <span>开盘后</span>
          <input class="s3-num-pill num" type="number" min="0" max="240" data-col-id="${colCid}" data-tw-id="${tw.id}" data-tw-f="start_min" value="${tw.start_min ?? 0}" style="width:46px;" />
          <span>至</span>
          <input class="s3-num-pill num" type="number" min="0" max="240" data-col-id="${colCid}" data-tw-id="${tw.id}" data-tw-f="end_min" value="${tw.end_min ?? 30}" style="width:46px;" />
          <span>分钟内</span>`;
      } else if (tw.type === "near_node") {
        bodyHtml = `
          <span>节点</span>
          <select class="s3-drop-pill" data-col-id="${colCid}" data-tw-id="${tw.id}" data-tw-f="node">
            <option value="open_auction" ${tw.node === "open_auction" ? "selected" : ""}>集合竞价 09:25</option>
            <option value="open" ${tw.node === "open" ? "selected" : ""}>早盘开盘 09:30</option>
            <option value="am_mid" ${tw.node === "am_mid" ? "selected" : ""}>早盘中段 10:30</option>
            <option value="am_close" ${tw.node === "am_close" ? "selected" : ""}>午盘收盘 11:30</option>
            <option value="pm_open" ${tw.node === "pm_open" ? "selected" : ""}>午盘开盘 13:00</option>
            <option value="tail_30" ${tw.node === "tail_30" ? "selected" : ""}>尾盘30分 14:30</option>
            <option value="close_auction" ${tw.node === "close_auction" ? "selected" : ""}>收盘竞价 14:57</option>
            <option value="custom" ${tw.node === "custom" ? "selected" : ""}>自定义时刻</option>
          </select>
          ${tw.node === "custom" ? `<input class="s3-num-pill num" type="time" data-col-id="${colCid}" data-tw-id="${tw.id}" data-tw-f="custom_time" value="${esc(tw.custom_time || "14:00")}" />` : ""}
          <span>前</span>
          <input class="s3-num-pill num" type="number" min="0" max="180" data-col-id="${colCid}" data-tw-id="${tw.id}" data-tw-f="before_min" value="${tw.before_min ?? 5}" style="width:42px;" />
          <span>~后</span>
          <input class="s3-num-pill num" type="number" min="0" max="180" data-col-id="${colCid}" data-tw-id="${tw.id}" data-tw-f="after_min" value="${tw.after_min ?? 10}" style="width:42px;" />
          <span>分</span>`;
      } else {
        bodyHtml = `
          <select class="s3-drop-pill" data-col-id="${colCid}" data-tw-id="${tw.id}" data-tw-f="tz">
            <option value="Asia/Shanghai" ${tw.tz === "Asia/Shanghai" ? "selected" : ""}>北京时间 UTC+8</option>
            <option value="Asia/Hong_Kong" ${tw.tz === "Asia/Hong_Kong" ? "selected" : ""}>香港时间 UTC+8</option>
            <option value="Asia/Tokyo" ${tw.tz === "Asia/Tokyo" ? "selected" : ""}>东京时间 UTC+9</option>
            <option value="America/New_York" ${tw.tz === "America/New_York" ? "selected" : ""}>美东时间 EST/EDT</option>
            <option value="Europe/London" ${tw.tz === "Europe/London" ? "selected" : ""}>伦敦时间 GMT/BST</option>
            <option value="UTC" ${tw.tz === "UTC" ? "selected" : ""}>UTC 标准时</option>
          </select>
          <input class="s3-num-pill num" type="time" data-col-id="${colCid}" data-tw-id="${tw.id}" data-tw-f="start" value="${esc(tw.start || "09:30")}" />
          <span>到</span>
          <input class="s3-num-pill num" type="time" data-col-id="${colCid}" data-tw-id="${tw.id}" data-tw-f="end" value="${esc(tw.end || "15:00")}" />`;
      }

      return `
        <div class="s3-stack-blk s3-blk-time ${tw.negate ? "is-negated" : ""}" data-drag-time="${tw.id}" data-col-id="${colCid}">
          <div class="s3-blk-line">
            <button class="s3-not-pill ${tw.negate ? "active" : ""}" data-col-id="${colCid}" data-tw-not="${tw.id}" title="点击切换正向 / NOT 反向时间窗">${tw.negate ? "NOT 除外" : "处于"}</button>
            ${bodyHtml}
            ${tr ? `<span class="s3-inline-trace ${tr.ok ? "ok" : "fail"}">${tr.ok ? "✓" : "✕"} ${esc(tr.detail)}</span>` : ""}
            <button class="s3-blk-x" data-col-id="${colCid}" data-tw-rm="${tw.id}" title="移除该时间积木">×</button>
          </div>
        </div>`;
    }

    function renderTargetPillsHtml(scopeAttr, node) {
      const dom = node.target?.domain || "stock";
      const code = node.target?.code || "";
      const list = catalog.domains?.[dom] || [];
      const hasCurrent = list.some((it) => it.code === code);
      return `
        <select class="s3-drop-pill" ${scopeAttr} data-cid="${node.id}" data-cf="domain" title="监控标的域">
          ${AS_DOMAIN_OPTS.map((o) => `<option value="${o.value}" ${dom === o.value ? "selected" : ""}>${o.label}</option>`).join("")}
        </select>
        <select class="s3-drop-pill s3-tgt-drop" ${scopeAttr} data-cid="${node.id}" data-cf="target_code" title="选择标的">
          ${!hasCurrent && code ? `<option value="${esc(code)}" selected>${esc(node.target?.name || code)}</option>` : ""}
          ${list
            .map((it) => `<option value="${esc(it.code)}" data-tname="${esc(it.name)}" ${it.code === code ? "selected" : ""}>${esc(it.name)} (${esc(it.code)})</option>`)
            .join("")}
        </select>
        ${
          dom === "stock" || dom === "concept" || dom === "futures"
            ? `<input class="s3-num-pill num" ${scopeAttr} data-cid="${node.id}" data-cf="custom_code" placeholder="代码" value="${esc(code)}" style="width:82px;" title="可直接输入任意股票/ETF/.TI概念代码" />`
            : ""
        }`;
    }

    function renderCondSentenceHtml(scopeAttr, node) {
      const p = node.params || {};
      const cid = node.id;
      const periodOpts = (cur) => `
        <select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="period">
          <option value="5m" ${cur === "5m" ? "selected" : ""}>5分</option>
          <option value="15m" ${cur === "15m" ? "selected" : ""}>15分</option>
          <option value="30m" ${cur === "30m" ? "selected" : ""}>30分</option>
          <option value="60m" ${cur === "60m" ? "selected" : ""}>60分</option>
          <option value="D" ${!cur || cur === "D" ? "selected" : ""}>日线</option>
          <option value="W" ${cur === "W" ? "selected" : ""}>周线</option>
        </select>`;

      if (node.cond_type === "turnover_anomaly") {
        return `
          <select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="annualize_intraday">
            <option value="true" ${p.annualize_intraday !== false ? "selected" : ""}>折算全日换手</option>
            <option value="false" ${p.annualize_intraday === false ? "selected" : ""}>实时累计换手</option>
          </select>
          <span>vs近</span>
          <input class="s3-num-pill num" type="number" min="1" max="250" ${scopeAttr} data-cid="${cid}" data-pf="lookback_days" value="${p.lookback_days ?? 5}" style="width:42px;" />
          <span>日均</span>
          <select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="metric">
            <option value="ratio" ${!p.metric || p.metric === "ratio" ? "selected" : ""}>倍数(x)</option>
            <option value="diff_pct" ${p.metric === "diff_pct" ? "selected" : ""}>增幅(%)</option>
            <option value="diff_abs" ${p.metric === "diff_abs" ? "selected" : ""}>差值</option>
          </select>
          <select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="op">
            <option value=">=" ${!p.op || p.op === ">=" ? "selected" : ""}>≥</option>
            <option value=">" ${p.op === ">" ? "selected" : ""}>&gt;</option>
            <option value="<=" ${p.op === "<=" ? "selected" : ""}>≤</option>
            <option value="<" ${p.op === "<" ? "selected" : ""}>&lt;</option>
          </select>
          <input class="s3-num-pill num" type="number" step="0.1" ${scopeAttr} data-cid="${cid}" data-pf="threshold" value="${p.threshold ?? 1.8}" style="width:50px;" />`;
      }
      if (node.cond_type === "intraday_vwap_touch") {
        return `
          <span>白线</span>
          <select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="mode">
            <option value="touch" ${!p.mode || p.mode === "touch" ? "selected" : ""}>触碰黄线</option>
            <option value="cross_up" ${p.mode === "cross_up" ? "selected" : ""}>上穿黄线</option>
            <option value="cross_down" ${p.mode === "cross_down" ? "selected" : ""}>下穿黄线</option>
            <option value="cross_any" ${p.mode === "cross_any" ? "selected" : ""}>穿越黄线</option>
          </select>
          <select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="count_op">
            <option value=">=" ${!p.count_op || p.count_op === ">=" ? "selected" : ""}>≥</option>
            <option value="==" ${p.count_op === "==" ? "selected" : ""}>=</option>
            <option value="<=" ${p.count_op === "<=" ? "selected" : ""}>≤</option>
          </select>
          <input class="s3-num-pill num" type="number" min="1" max="50" ${scopeAttr} data-cid="${cid}" data-pf="count" value="${p.count ?? 2}" style="width:40px;" />
          <span>次(容差</span>
          <input class="s3-num-pill num" type="number" step="0.02" min="0.01" max="2" ${scopeAttr} data-cid="${cid}" data-pf="tolerance_pct" value="${p.tolerance_pct ?? 0.12}" style="width:46px;" />
          <span>%)</span>`;
      }
      if (node.cond_type === "boll_signal") {
        return `
          ${periodOpts(p.period)}
          <span>BOLL(</span>
          <input class="s3-num-pill num" type="number" min="2" max="200" ${scopeAttr} data-cid="${cid}" data-pf="n" value="${p.n ?? 20}" style="width:40px;" />
          <span>,</span>
          <input class="s3-num-pill num" type="number" step="0.1" min="0.5" max="5" ${scopeAttr} data-cid="${cid}" data-pf="k" value="${p.k ?? 2}" style="width:40px;" />
          <span>)</span>
          <select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="signal">
            <option value="golden_cross" ${!p.signal || p.signal === "golden_cross" ? "selected" : ""}>金叉(上穿中轨)</option>
            <option value="death_cross" ${p.signal === "death_cross" ? "selected" : ""}>死叉(下穿中轨)</option>
            <option value="ma5_cross_mid_up" ${p.signal === "ma5_cross_mid_up" ? "selected" : ""}>MA5金叉中轨</option>
            <option value="ma5_cross_mid_down" ${p.signal === "ma5_cross_mid_down" ? "selected" : ""}>MA5死叉中轨</option>
            <option value="cross_upper_up" ${p.signal === "cross_upper_up" || p.signal === "upper_break" ? "selected" : ""}>突破上轨</option>
            <option value="cross_lower_down" ${p.signal === "cross_lower_down" || p.signal === "lower_break" ? "selected" : ""}>跌破下轨</option>
            <option value="touch_upper" ${p.signal === "touch_upper" ? "selected" : ""}>触及上轨</option>
            <option value="touch_lower" ${p.signal === "touch_lower" ? "selected" : ""}>触及下轨</option>
            <option value="squeeze_expand" ${p.signal === "squeeze_expand" ? "selected" : ""}>开口扩张</option>
            <option value="squeeze_tight" ${p.signal === "squeeze_tight" ? "selected" : ""}>极度收口</option>
          </select>`;
      }
      if (node.cond_type === "ma_touch_cross") {
        const isPosOnly = p.event === "above" || p.event === "below";
        return `
          ${periodOpts(p.period)}
          ${!isPosOnly ? `<span>近</span><input class="s3-num-pill num" type="number" min="1" max="200" ${scopeAttr} data-cid="${cid}" data-pf="window_bars" value="${p.window_bars ?? 20}" style="width:40px;" /><span>根</span>` : ""}
          <select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="event">
            <option value="touch" ${!p.event || p.event === "touch" ? "selected" : ""}>触碰</option>
            <option value="cross_up" ${p.event === "cross_up" ? "selected" : ""}>上穿</option>
            <option value="cross_down" ${p.event === "cross_down" ? "selected" : ""}>下穿</option>
            <option value="cross_any" ${p.event === "cross_any" ? "selected" : ""}>穿越</option>
            <option value="above" ${p.event === "above" ? "selected" : ""}>位于上方</option>
            <option value="below" ${p.event === "below" ? "selected" : ""}>位于下方</option>
          </select>
          <select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="ma_kind">
            <option value="SMA" ${p.ma_kind !== "EMA" ? "selected" : ""}>MA</option>
            <option value="EMA" ${p.ma_kind === "EMA" ? "selected" : ""}>EMA</option>
          </select>
          <input class="s3-num-pill num" type="number" min="1" max="500" ${scopeAttr} data-cid="${cid}" data-pf="ma_n" value="${p.ma_n ?? 20}" style="width:42px;" />
          ${
            !isPosOnly
              ? `<select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="count_op">
                  <option value=">=" ${!p.count_op || p.count_op === ">=" ? "selected" : ""}>≥</option>
                  <option value="==" ${p.count_op === "==" ? "selected" : ""}>=</option>
                  <option value="<=" ${p.count_op === "<=" ? "selected" : ""}>≤</option>
                </select>
                <input class="s3-num-pill num" type="number" min="1" max="50" ${scopeAttr} data-cid="${cid}" data-pf="count" value="${p.count ?? 2}" style="width:38px;" />
                <span>次</span>`
              : ""
          }`;
      }
      if (node.cond_type === "macd_rsi") {
        return `
          ${periodOpts(p.period)}
          <select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="signal">
            <option value="macd_golden" ${!p.signal || p.signal === "macd_golden" || p.signal === "golden_cross" ? "selected" : ""}>MACD 金叉</option>
            <option value="macd_death" ${p.signal === "macd_death" || p.signal === "death_cross" ? "selected" : ""}>MACD 死叉</option>
            <option value="macd_hist_pos" ${p.signal === "macd_hist_pos" ? "selected" : ""}>MACD 红柱放大</option>
            <option value="rsi_overbought" ${p.signal === "rsi_overbought" ? "selected" : ""}>RSI(14) 超买 ≥</option>
            <option value="rsi_oversold" ${p.signal === "rsi_oversold" ? "selected" : ""}>RSI(14) 超卖 ≤</option>
          </select>
          ${p.signal === "rsi_overbought" || p.signal === "rsi_oversold" ? `<input class="s3-num-pill num" type="number" ${scopeAttr} data-cid="${cid}" data-pf="threshold" value="${p.threshold ?? (p.signal === "rsi_oversold" ? 30 : 70)}" style="width:44px;" />` : ""}`;
      }
      if (node.cond_type === "northbound_flow") {
        return `
          <select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="channel">
            <option value="north_total" ${p.channel === "north_total" ? "selected" : ""}>北向资金总量</option>
            <option value="sh_connect" ${p.channel === "sh_connect" ? "selected" : ""}>沪股通</option>
            <option value="sz_connect" ${p.channel === "sz_connect" ? "selected" : ""}>深股通</option>
            <option value="south_total" ${!p.channel || p.channel === "south_total" ? "selected" : ""}>南向港股通</option>
          </select>
          <select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="metric">
            <option value="net_flow_yi" ${p.metric !== "turnover_yi" ? "selected" : ""}>净买入</option>
            <option value="turnover_yi" ${p.metric === "turnover_yi" ? "selected" : ""}>成交额</option>
          </select>
          <select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="op">
            <option value=">=" ${!p.op || p.op === ">=" ? "selected" : ""}>≥</option>
            <option value="<=" ${p.op === "<=" ? "selected" : ""}>≤</option>
          </select>
          <input class="s3-num-pill num" type="number" step="5" ${scopeAttr} data-cid="${cid}" data-pf="value" value="${p.value ?? 30}" style="width:48px;" />
          <span>亿</span>`;
      }
      return `
        <select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="field">
          <option value="change_pct" ${!p.field || p.field === "change_pct" || p.field === "pct" ? "selected" : ""}>涨跌幅(%)</option>
          <option value="latest" ${p.field === "latest" || p.field === "price" ? "selected" : ""}>最新价</option>
          <option value="amplitude_pct" ${p.field === "amplitude_pct" ? "selected" : ""}>当日振幅(%)</option>
          <option value="vol_ratio" ${p.field === "vol_ratio" ? "selected" : ""}>实时量比</option>
          <option value="imbalance" ${p.field === "imbalance" ? "selected" : ""}>五档委比(%)</option>
          <option value="amount_yi" ${p.field === "amount_yi" ? "selected" : ""}>成交额(亿)</option>
        </select>
        <select class="s3-drop-pill" ${scopeAttr} data-cid="${cid}" data-pf="op">
          <option value=">=" ${!p.op || p.op === ">=" ? "selected" : ""}>≥</option>
          <option value=">" ${p.op === ">" ? "selected" : ""}>&gt;</option>
          <option value="<=" ${p.op === "<=" ? "selected" : ""}>≤</option>
          <option value="<" ${p.op === "<" ? "selected" : ""}>&lt;</option>
          <option value="==" ${p.op === "==" ? "selected" : ""}>=</option>
        </select>
        <input class="s3-num-pill num" type="number" step="0.1" ${scopeAttr} data-cid="${cid}" data-pf="value" value="${p.value ?? 1.5}" style="width:52px;" />`;
    }

    function renderScratchLogicHtml(colCid, node, isRoot, testRes) {
      const tr = testRes?.node_traces?.[node.id];
      const scopeAttr = `data-col-id="${colCid}"`;
      if (node.kind === "cond") {
        const meta = S3_COND_META[node.cond_type] || { bg: "#4C97FF", stroke: "#3373CC", short: "条件" };
        const bg = node.negate ? "#E04F5F" : meta.bg;
        const stroke = node.negate ? "#B83343" : meta.stroke;
        return `
          <div class="s3-stack-blk s3-cond-blk ${node.negate ? "is-negated" : ""}" data-drag-node="${node.id}" data-col-id="${colCid}" style="--s3-bg:${bg};--s3-stroke:${stroke};" title="按住拖到其他列凹槽，或拖到画布空白处自由放置">
            <div class="s3-blk-line">
              <button class="s3-not-pill ${node.negate ? "active" : ""}" data-col-id="${colCid}" data-node-not="${node.id}" title="一键切换正向 / NOT 反向条件">${node.negate ? "非 NOT" : "满足"}</button>
              ${renderTargetPillsHtml(scopeAttr, node)}
              <button class="s3-blk-x" data-col-id="${colCid}" data-node-rm="${node.id}" title="移除该积木">×</button>
            </div>
            <div class="s3-blk-line s3-blk-line2">
              ${renderCondSentenceHtml(scopeAttr, node)}
              ${
                tr
                  ? `<span class="s3-inline-trace ${tr.data_status === "unavailable" ? "warn" : tr.ok ? "ok" : "fail"}" title="${esc(tr.data_note || "")}">
                      ${tr.data_status === "unavailable" ? "⚠ 受限" : tr.ok ? "✓" : "✕"} ${esc(tr.detail)}
                    </span>`
                  : ""
              }
            </div>
          </div>`;
      }

      const isAct = activeColId === colCid && activeGroupId === node.id;
      const cTheme = node.negate
        ? { bg: "#D9485B", stroke: "#A82C3D" }
        : node.op === "OR"
        ? { bg: "#FF8C1A", stroke: "#DB6E00" }
        : node.op === "XOR"
        ? { bg: "#CF63CF", stroke: "#A83EA8" }
        : { bg: "#FFAB19", stroke: "#CF8B17" };

      return `
        <div class="s3-cblock ${isAct ? "is-selected" : ""}" data-col-id="${colCid}" data-drop-group="${node.id}" style="--s3-bg:${cTheme.bg};--s3-stroke:${cTheme.stroke};">
          <div class="s3-cblock-top" data-col-id="${colCid}" data-select-grp="${node.id}">
            <span class="s3-kw">${isRoot ? "如果" : "且嵌套"}</span>
            <select class="s3-drop-pill s3-op-drop" data-col-id="${colCid}" data-grp-op-sel="${node.id}" title="选择逻辑组合方式">
              <option value="AND" ${node.op === "AND" ? "selected" : ""}>全部满足 (且 AND)</option>
              <option value="OR" ${node.op === "OR" ? "selected" : ""}>任一满足 (或 OR)</option>
              <option value="XOR" ${node.op === "XOR" ? "selected" : ""}>仅一满足 (异或 XOR)</option>
            </select>
            <button class="s3-not-pill ${node.negate ? "active" : ""}" data-col-id="${colCid}" data-node-not="${node.id}" title="对整个逻辑块取反 (NAND / NOR)">${node.negate ? "NOT 取反" : "正向"}</button>
            <button class="s3-mini-add" data-col-id="${colCid}" data-add-subgrp="${node.id}" title="嵌套一个子逻辑 C 型块">+ 嵌套</button>
            ${tr ? `<span class="s3-inline-trace ${tr.ok ? "ok" : "fail"}">${tr.ok ? "✓" : "✕"}</span>` : ""}
            ${!isRoot ? `<button class="s3-blk-x" data-col-id="${colCid}" data-node-rm="${node.id}" title="移除该嵌套逻辑块">×</button>` : ""}
          </div>
          <div class="s3-cblock-mid">
            <div class="s3-cblock-spine"></div>
            <div class="s3-cblock-mouth" data-col-id="${colCid}" data-drop-group="${node.id}">
              ${
                (node.children || []).length
                  ? node.children.map((ch) => renderScratchLogicHtml(colCid, ch, false, testRes)).join("")
                  : `<div class="s3-mouth-empty">将积木拖入此凹槽，或选中后点击左侧积木拼入</div>`
              }
            </div>
          </div>
          <div class="s3-cblock-bot">
            <span class="s3-bot-hint">${isAct ? "● 当前拼装插入点" : ""}</span>
          </div>
        </div>`;
    }

    function renderColumnCardHtml(col) {
      const cfSt = getColumnConflictStatus(col.cid);
      const testRes = testResultsByCid[col.cid] || null;
      const isFocused = activeColId === col.cid;
      const cls = [
        "s3-col-card",
        isFocused ? "is-focused" : "",
        !col.enabled ? "is-disabled" : "",
        cfSt.hasErr ? "has-conflict-error" : cfSt.hasWarn ? "has-conflict-warn" : "",
      ]
        .filter(Boolean)
        .join(" ");

      const metaPills = [];
      if (cfSt.hasErr) {
        metaPills.push(`<span class="s3-col-pill err" title="${esc(cfSt.list.map((x) => x.message).join("\n"))}">⚠ 规则矛盾</span>`);
      } else if (cfSt.hasWarn) {
        metaPills.push(`<span class="s3-col-pill warn" title="${esc(cfSt.list.map((x) => x.message).join("\n"))}">⚠ 重复规则</span>`);
      }
      if (!col.enabled) {
        metaPills.push(`<span class="s3-col-pill off">已关闭</span>`);
      } else if (testRes) {
        if (testRes.error) {
          metaPills.push(`<span class="s3-col-pill err">✕ ${esc(testRes.error)}</span>`);
        } else if (testRes.matched) {
          metaPills.push(`<span class="s3-col-pill hit">🔔 命中触发</span>`);
        } else {
          metaPills.push(`<span class="s3-col-pill miss">⏸ 未触发</span>`);
        }
      }
      if (col.dirty) {
        metaPills.push(`<span class="s3-col-pill dirty">● 未保存</span>`);
      }

      return `
        <section class="${cls}" data-col-id="${col.cid}" style="left:${col.x}px;top:${col.y}px;z-index:${col.z};">
          <!-- PER-COLUMN TOP SWITCH & CONTROL CROWN -->
          <div class="s3-col-header">
            <div class="s3-col-ctrl-bar">
              <span class="s3-col-drag-handle" data-col-drag="${col.cid}" title="按住自由拖动到画布任意像素位置（不强制吸附）">⋮⋮</span>
              <label class="s3-col-switch" title="${col.enabled ? "已开启：参与监控与冲突校验（点击关闭）" : "已关闭：暂停监控并排除冲突校验（点击开启）"}">
                <input type="checkbox" role="switch" class="s3-switch-input" data-col-switch="${col.cid}" ${col.enabled ? "checked" : ""} aria-checked="${col.enabled ? "true" : "false"}" />
                <span class="s3-switch-track"></span>
                <span class="s3-switch-lbl">${col.enabled ? "开" : "关"}</span>
              </label>
              <input class="s3-col-title-inp" data-col-title="${col.cid}" value="${esc(col.spec.name || "")}" placeholder="规则列名称..." />
              <div class="s3-col-acts">
                <button class="s3-col-icon-btn save ${col.dirty ? "is-dirty" : ""}" data-col-save="${col.cid}" title="保存当前规则列（含画布坐标）">💾</button>
                <button class="s3-col-icon-btn" data-col-dup="${col.cid}" title="克隆这一列">⧉</button>
                <button class="s3-col-icon-btn del" data-col-del="${col.cid}" title="删除这一列">×</button>
              </div>
            </div>
            <div class="s3-col-meta-row" data-col-meta="${col.cid}">
              ${metaPills.join("")}
              <span class="s3-col-pill pos" data-col-pos="${col.cid}">${Math.round(col.x)}, ${Math.round(col.y)}</span>
            </div>
          </div>

          <!-- SCRATCH 3 YELLOW EVENT HAT (Also Draggable Handle + Time Drop Slot) -->
          <div class="s3-hat-block s3-col-hat" data-col-drag="${col.cid}" data-drop-time="1" data-col-id="${col.cid}" style="--s3-bg:#FFBF00;--s3-stroke:#CC9900;">
            <div class="s3-blk-line">
              <span class="s3-flag-mini">⚑</span>
              <span>当 实时行情触发</span>
              ${
                (col.spec.time_windows || []).length > 1
                  ? `<select class="s3-drop-pill" data-col-tw-mode="${col.cid}">
                      <option value="ALL" ${col.spec.time_mode !== "ANY" ? "selected" : ""}>满足全部时间窗</option>
                      <option value="ANY" ${col.spec.time_mode === "ANY" ? "selected" : ""}>满足任一时间窗</option>
                    </select>`
                  : `<span class="s3-hat-sub">${(col.spec.time_windows || []).length ? "且满足下方时间窗" : "（全时段 · 拖入时间积木）"}</span>`
              }
            </div>
          </div>

          <!-- TIME WINDOWS STACK -->
          <div class="s3-time-stack" data-drop-time="1" data-col-id="${col.cid}">
            ${(col.spec.time_windows || []).map((tw) => renderTimeBlockHtml(col.cid, tw, testRes)).join("")}
          </div>

          <!-- ORANGE C-BLOCK LOGIC TREE -->
          ${renderScratchLogicHtml(col.cid, col.spec.logic, true, testRes)}

          <!-- ACTION CAP -->
          <div class="s3-action-cap" style="--s3-bg:#4C97FF;--s3-stroke:#3373CC;">
            <div class="s3-blk-line">
              <span>提醒</span>
              <select class="s3-drop-pill" data-col-urgent="${col.cid}">
                <option value="0" ${!col.spec.actions?.urgent ? "selected" : ""}>标准弹窗+音</option>
                <option value="1" ${col.spec.actions?.urgent ? "selected" : ""}>强提醒+警报</option>
              </select>
              <select class="s3-drop-pill" data-col-mode="${col.cid}">
                <option value="every" ${col.mode !== "once" ? "selected" : ""}>每次触发</option>
                <option value="once" ${col.mode === "once" ? "selected" : ""}>仅一次</option>
              </select>
              <input class="s3-num-pill" data-col-note="${col.cid}" value="${esc(col.note || "")}" placeholder="备注..." style="width:96px;text-align:left;" />
            </div>
          </div>
        </section>`;
    }

    function renderFloatingBlockHtml(flt) {
      const node = flt.data;
      const scopeAttr = `data-flt-id="${flt.fid}"`;
      let innerHtml = "";
      if (flt.kind === "cond") {
        const meta = S3_COND_META[node.cond_type] || { bg: "#4C97FF", stroke: "#3373CC" };
        const bg = node.negate ? "#E04F5F" : meta.bg;
        const stroke = node.negate ? "#B83343" : meta.stroke;
        innerHtml = `
          <div class="s3-stack-blk ${node.negate ? "is-negated" : ""}" style="--s3-bg:${bg};--s3-stroke:${stroke};">
            <div class="s3-blk-line">
              <button class="s3-not-pill ${node.negate ? "active" : ""}" data-flt-not="${flt.fid}">${node.negate ? "非 NOT" : "满足"}</button>
              ${renderTargetPillsHtml(scopeAttr, node)}
            </div>
            <div class="s3-blk-line s3-blk-line2">
              ${renderCondSentenceHtml(scopeAttr, node)}
            </div>
          </div>`;
      } else {
        // Detached time window block
        innerHtml = `
          <div class="s3-stack-blk s3-blk-time ${node.negate ? "is-negated" : ""}">
            <div class="s3-blk-line">
              <span>${esc(describeTimeWindowClient(node))}</span>
            </div>
          </div>`;
      }

      return `
        <div class="s3-float-block" data-flt-id="${flt.fid}" style="left:${flt.x}px;top:${flt.y}px;z-index:${flt.z};">
          <div class="s3-float-bar" data-flt-drag="${flt.fid}" title="按住自由拖动到任意像素位置，或直接拖进任意规则列凹槽">
            <span>⋮⋮ 自由积木 · <span class="num" data-flt-pos="${flt.fid}">${Math.round(flt.x)}, ${Math.round(flt.y)}</span></span>
            <div class="s3-float-acts">
              <button class="s3-float-promote" data-flt-promote="${flt.fid}" title="以此积木一键生成新规则列">＋ 成列</button>
              <button class="s3-blk-x" data-flt-rm="${flt.fid}" title="删除自由积木">×</button>
            </div>
          </div>
          ${innerHtml}
        </div>`;
    }

    function renderFlyoutBlocksHtml() {
      const show = (cat) => activeCat === "all" || activeCat === cat;
      let html = "";

      if (show("events")) {
        html += `<div class="s3-pal-sec"><div class="s3-pal-hdr">事件与时间窗口</div>`;
        AS_TIME_TEMPLATES.forEach((t, idx) => {
          // Fixed tz_range hint (was incorrectly checking "timezone_range")
          const hint =
            t.type === "tz_range"
              ? "处于 [北京时间 ▾] (09:30)~(10:30)"
              : t.type === "since_open"
              ? "开盘后 (0) 至 (30) 分钟内"
              : "在 [尾盘30分 ▾] 前 (5) 后 (15) 分";
          html += `
            <div class="s3-pal-item s3-pal-hat as-tpl-chip" data-tpl-kind="time" data-tpl-idx="${idx}" style="--s3-bg:#FFBF00;--s3-stroke:#CC9900;" title="${esc(t.desc)}（点击加入当前列，或拖到画布空白处新建列）">
              <span>${esc(hint)}</span>
            </div>`;
        });
        html += `</div>`;
      }

      if (show("control")) {
        html += `<div class="s3-pal-sec"><div class="s3-pal-hdr">逻辑控制 (嵌套积木)</div>`;
        AS_LOGIC_TEMPLATES.forEach((l, idx) => {
          const col = l.negate ? { bg: "#D9485B", st: "#A82C3D" } : l.op === "OR" ? { bg: "#FF8C1A", st: "#DB6E00" } : l.op === "XOR" ? { bg: "#CF63CF", st: "#A83EA8" } : { bg: "#FFAB19", st: "#CF8B17" };
          html += `
            <div class="s3-pal-item s3-pal-cblock as-tpl-chip" data-tpl-kind="logic" data-tpl-idx="${idx}" style="--s3-bg:${col.bg};--s3-stroke:${col.st};" title="${esc(l.desc)}（点击嵌入当前列，或拖到画布空白处新建列）">
              <div class="s3-pc-top">如果 &lt; ${esc(l.label)} &gt; 那么</div>
              <div class="s3-pc-mouth"></div>
              <div class="s3-pc-bot"></div>
            </div>`;
        });
        html += `</div>`;
      }

      const condGroups = [
        { cat: "volume", title: "换手率与量价异动" },
        { cat: "intraday", title: "分时黄白线与均线 MA" },
        { cat: "indicator", title: "布林带 BOLL 与技术指标" },
        { cat: "capital", title: "北水 / 港股通资金流" },
      ];
      condGroups.forEach((cg) => {
        if (!show(cg.cat)) return;
        const items = AS_COND_TEMPLATES.map((c, idx) => ({ c, idx })).filter(({ c }) => (S3_COND_META[c.cond_type]?.cat || "volume") === cg.cat);
        if (!items.length) return;
        html += `<div class="s3-pal-sec"><div class="s3-pal-hdr">${cg.title}</div>`;
        items.forEach(({ c, idx }) => {
          const m = S3_COND_META[c.cond_type] || { bg: "#4C97FF", stroke: "#3373CC", preview: c.label };
          html += `
            <div class="s3-pal-item s3-pal-stack as-tpl-chip" data-tpl-kind="cond" data-tpl-idx="${idx}" style="--s3-bg:${m.bg};--s3-stroke:${m.stroke};" title="${esc(c.desc)}（拖到列凹槽或拖到空白画布自由放置）">
              <span>${esc(m.preview)}</span>
            </div>`;
        });
        html += `</div>`;
      });

      html += `
        <div class="s3-pal-sec">
          <div class="s3-pal-hdr">一键新增模板列</div>
          ${AS_PRESET_RECIPES.map(
            (r) => `<button class="s3-recipe-chip" data-recipe="${r.id}"><b>＋ ${esc(r.title)}</b><span>${esc(r.desc)}</span></button>`
          ).join("")}
        </div>`;
      return html;
    }

    function renderConflictBarHtml() {
      if (!conflicts.length) return "";
      const errCnt = conflicts.filter((c) => c.severity === "error").length;
      const warnOnly = errCnt === 0;
      return `
        <div class="s3-conflict-bar ${warnOnly ? "warn-only" : ""}" role="alert">
          <div class="s3-cf-head">
            <span class="s3-cf-title">
              ${warnOnly ? `⚠ 检测到 ${conflicts.length} 项重复规则提醒` : `🚨 检测到 ${errCnt} 项规则矛盾报错${conflicts.length > errCnt ? `（另 ${conflicts.length - errCnt} 项重复提醒）` : ""} — 请修改条件或关闭其中一列顶部开关`}
            </span>
          </div>
          ${
            saveGuardOpen
              ? `<div class="s3-save-guard">
                  <span>当前存在 ${errCnt} 项未解决的规则矛盾，确认保存策略？</span>
                  <div class="s3-cf-acts">
                    <button class="s3-cf-btn" id="s3-save-safe-btn">仅保存无冲突列</button>
                    <button class="s3-cf-btn off" id="s3-save-force-btn">仍然强制保存</button>
                    <button class="s3-cf-btn" id="s3-save-cancel-btn">取消去修改</button>
                  </div>
                </div>`
              : ""
          }
          <div class="s3-cf-list">
            ${conflicts
              .map((cf) => {
                const isErr = cf.severity === "error";
                const firstCid = cf.rule_ids?.[0] || "";
                const offCid = cf.rule_ids?.length > 1 ? cf.rule_ids[1] : cf.rule_ids?.[0] || "";
                const offName = cf.rule_names?.length > 1 ? cf.rule_names[1] : cf.rule_names?.[0] || "";
                return `
                  <div class="s3-cf-row ${isErr ? "err" : "warn"}">
                    <div class="s3-cf-msg">
                      <span class="s3-cf-tag">${isErr ? (cf.kind === "self_contradiction" ? "列内矛盾" : "跨列矛盾") : "重复提醒"}</span>
                      <span>${esc(cf.message)}</span>
                    </div>
                    <div class="s3-cf-acts">
                      ${firstCid ? `<button class="s3-cf-btn" data-cf-locate="${esc(firstCid)}">🎯 定位</button>` : ""}
                      ${offCid ? `<button class="s3-cf-btn off" data-cf-disable="${esc(offCid)}" title="立即关闭该列顶部开关以解除冲突">⏻ 关闭「${esc(offName.slice(0, 10))}」</button>` : ""}
                    </div>
                  </div>`;
              })
              .join("")}
          </div>
        </div>`;
    }

    function renderStageConflictsInnerHtml() {
      if (!conflicts.length) return "";
      const errCnt = conflicts.filter((c) => c.severity === "error").length;
      return `<div class="s3-stage-conflicts ${errCnt === 0 ? "warn-only" : ""}">
        <div class="s3-sc-hdr">${errCnt > 0 ? `🚨 ${errCnt} 项规则矛盾报错` : `⚠ ${conflicts.length} 项重复提醒`}</div>
        ${conflicts
          .slice(0, 5)
          .map((cf) => {
            const locId = cf.rule_ids?.[0] || "";
            const offId = cf.rule_ids?.length > 1 ? cf.rule_ids[1] : cf.rule_ids?.[0] || "";
            return `
              <div class="s3-sc-item">
                <span>${esc(cf.message)}</span>
                <div class="s3-sc-item-acts">
                  ${locId ? `<button class="s3-cf-btn" data-cf-locate="${esc(locId)}">定位</button>` : ""}
                  ${offId ? `<button class="s3-cf-btn off" data-cf-disable="${esc(offId)}">关闭该列</button>` : ""}
                </div>
              </div>`;
          })
          .join("")}
      </div>`;
    }

    function renderStageHtml() {
      const enabledCols = columns.filter((c) => c.enabled);
      const testedCids = Object.keys(testResultsByCid);
      const hitCount = testedCids.filter((cid) => testResultsByCid[cid]?.matched).length;
      const actCol = getActiveCol();

      return `
        <div class="s3-stage-bar">
          <div style="display:flex;align-items:center;gap:6px;">
            <button id="as-test-btn" class="s3-green-flag" title="点击绿旗一次性试算画布上全部启用列">
              <svg viewBox="0 0 18 18" width="14" height="14" fill="currentColor"><path d="M4 2.5v13h1.8V10c2.2-1 4.2.8 6.8-.4V3.4C10 4.6 8 2.8 5.8 3.8V2.5H4z"/></svg>
              <span>试算全部启用列 (${enabledCols.length})</span>
            </button>
            <button id="s3-clear-test" class="s3-red-stop" title="清除全部试算高亮">■</button>
          </div>
          <input id="as-test-clock" class="s3-clock-inp num" value="${esc(clockOverride)}" placeholder="${esc((catalog.clock || "10:15:00").slice(-8))}" title="模拟试算时刻 (留空用当前时间)" />
        </div>

        <div class="s3-stage-screen ${testedCids.length ? (hitCount > 0 ? "is-hit" : "is-miss") : ""}">
          <div id="s3-stage-conflict-slot">${renderStageConflictsInnerHtml()}</div>

          <div class="s3-stage-verdict">
            ${
              testedCids.length
                ? hitCount > 0
                  ? `<span class="s3-v-badge ok">🔔 已试算 ${testedCids.length} 列 · ${hitCount} 列命中</span>`
                  : `<span class="s3-v-badge miss">⏸ 已试算 ${testedCids.length} 列 · 暂未触发</span>`
                : `<span class="s3-v-badge idle">点击绿旗 ⚑ 试算全部启用列</span>`
            }
            ${testClockLast ? `<span class="muted num" style="font-size:10.5px;">@ ${esc(testClockLast.slice(-8))}</span>` : ""}
          </div>

          ${
            actCol
              ? `<div class="as-formula-txt s3-formula" data-active-formula="1"><b>当前选中「${esc(actCol.spec.name || "未命名")}」：</b>${esc(formatLocalFormula(actCol.spec))}</div>`
              : `<div class="as-formula-txt s3-formula">画布暂无规则列，点击顶部「＋ 新建规则列」或拖入左侧积木</div>`
          }

          ${
            testedCids.length
              ? `<div class="s3-stage-col-list">
                  ${columns
                    .filter((c) => testResultsByCid[c.cid])
                    .map((c) => {
                      const r = testResultsByCid[c.cid];
                      const stCls = r.error ? "err" : r.matched ? "hit" : "";
                      const badge = r.error ? "✕ 报错" : r.matched ? "🔔 命中" : "⏸ 未触发";
                      return `
                        <div class="s3-stage-col-row ${stCls}" data-cf-locate="${c.cid}">
                          <div class="s3-scr-top">
                            <span>${esc(c.spec.name || "未命名")}</span>
                            <span>${badge}</span>
                          </div>
                          <div class="s3-scr-sub">${esc(r.error || r.summary || "")}</div>
                        </div>`;
                    })
                    .join("")}
                </div>`
              : ""
          }
        </div>`;
    }

    /* ---------- Lightweight Incremental Update (During Typing Without Focus Loss) ---------- */
    function refreshConflictsAndBadgesOnly() {
      recomputeConflicts();
      const errCnt = conflicts.filter((c) => c.severity === "error").length;

      // Update topbar conflict pill & save button state
      const pillHost = container.querySelector("#s3-topbar-conflict-slot");
      if (pillHost) {
        pillHost.innerHTML = conflicts.length
          ? `<button class="s3-conflict-count-pill ${errCnt === 0 ? "warn-only" : ""}" id="s3-top-cf-jump">${errCnt > 0 ? `🚨 ${errCnt} 项矛盾报错` : `⚠ ${conflicts.length} 项重复`}</button>`
          : "";
        const jumpBtn = pillHost.querySelector("#s3-top-cf-jump");
        if (jumpBtn && conflicts[0]?.rule_ids?.[0]) {
          jumpBtn.onclick = () => focusColumn(conflicts[0].rule_ids[0], true, true);
        }
      }

      const saveAllBtn = container.querySelector("#as-save-all-btn");
      if (saveAllBtn) {
        saveAllBtn.classList.toggle("has-errors", errCnt > 0);
      }

      // Update conflict bar & stage conflict slot in place
      const barHost = container.querySelector("#s3-conflict-bar-slot");
      if (barHost) {
        barHost.innerHTML = renderConflictBarHtml();
        bindConflictBarActions(barHost);
      }
      const stageCfHost = container.querySelector("#s3-stage-conflict-slot");
      if (stageCfHost) {
        stageCfHost.innerHTML = renderStageConflictsInnerHtml();
        bindConflictBarActions(stageCfHost);
      }

      // Update per-column border & conflict badges without destroying inputs
      columns.forEach((col) => {
        const card = container.querySelector(`.s3-col-card[data-col-id="${col.cid}"]`);
        if (!card) return;
        const st = getColumnConflictStatus(col.cid);
        card.classList.toggle("has-conflict-error", st.hasErr);
        card.classList.toggle("has-conflict-warn", !st.hasErr && st.hasWarn);
        const metaEl = card.querySelector(`[data-col-meta="${col.cid}"]`);
        if (metaEl) {
          const pills = [];
          if (st.hasErr) pills.push(`<span class="s3-col-pill err">⚠ 规则矛盾</span>`);
          else if (st.hasWarn) pills.push(`<span class="s3-col-pill warn">⚠ 重复规则</span>`);
          if (!col.enabled) pills.push(`<span class="s3-col-pill off">已关闭</span>`);
          if (col.dirty) pills.push(`<span class="s3-col-pill dirty">● 未保存</span>`);
          pills.push(`<span class="s3-col-pill pos" data-col-pos="${col.cid}">${Math.round(col.x)}, ${Math.round(col.y)}</span>`);
          metaEl.innerHTML = pills.join("");
        }
        const saveBtn = card.querySelector(`[data-col-save="${col.cid}"]`);
        if (saveBtn) saveBtn.classList.toggle("is-dirty", col.dirty);
      });

      // Update active formula display
      const actCol = getActiveCol();
      const formulaEl = container.querySelector("[data-active-formula]");
      if (formulaEl && actCol) {
        formulaEl.innerHTML = `<b>当前选中「${esc(actCol.spec.name || "未命名")}」：</b>${esc(formatLocalFormula(actCol.spec))}`;
      }
    }

    function bindConflictBarActions(root) {
      root.querySelectorAll("[data-cf-locate]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          focusColumn(btn.dataset.cfLocate, true, true);
        };
      });
      root.querySelectorAll("[data-cf-disable]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const c = getCol(btn.dataset.cfDisable);
          if (c) toggleColumnEnabled(c, false);
        };
      });
      const safeBtn = root.querySelector("#s3-save-safe-btn");
      if (safeBtn) safeBtn.onclick = () => saveAllColumns({ onlyNonConflicting: true });
      const forceBtn = root.querySelector("#s3-save-force-btn");
      if (forceBtn) forceBtn.onclick = () => saveAllColumns({ force: true });
      const cancelBtn = root.querySelector("#s3-save-cancel-btn");
      if (cancelBtn) cancelBtn.onclick = () => { saveGuardOpen = false; render(); };
    }

    /* ---------- Pointer-Event Finder Free-Drag Engine (ZERO Grid Snapping!) ---------- */
    function getBoardCoords(clientX, clientY) {
      const board = container.querySelector(".s3-canvas-board");
      if (!board) return { x: 36, y: 36, inside: false };
      const rect = board.getBoundingClientRect();
      const ws = container.querySelector(".s3-workspace");
      const wsRect = ws ? ws.getBoundingClientRect() : rect;
      const inside = clientX >= wsRect.left && clientX <= wsRect.right && clientY >= wsRect.top && clientY <= wsRect.bottom;
      return {
        x: clamp(Math.round(clientX - rect.left), 0, 7600),
        y: clamp(Math.round(clientY - rect.top), 0, 7600),
        inside,
      };
    }

    function expandBoardForPos(x, y) {
      const board = container.querySelector(".s3-canvas-board");
      if (!board) return;
      const needW = Math.max(2400, x + 560);
      const needH = Math.max(1600, y + 640);
      if (board.offsetWidth < needW) board.style.minWidth = `${needW}px`;
      if (board.offsetHeight < needH) board.style.minHeight = `${needH}px`;
    }

    function clearDropHighlights() {
      container.querySelectorAll(".drag-over").forEach((el) => el.classList.remove("drag-over"));
    }

    function hitTestDropTarget(clientX, clientY, acceptKind, excludeEl = null) {
      const els = document.elementsFromPoint(clientX, clientY);
      for (const el of els) {
        if (excludeEl && (el === excludeEl || excludeEl.contains(el))) continue;
        if (acceptKind === "time") {
          const tz = el.closest("[data-drop-time][data-col-id]");
          if (tz && (!excludeEl || !excludeEl.contains(tz))) {
            return { type: "time", colCid: tz.dataset.colId, el: tz };
          }
        } else {
          const mouth = el.closest(".s3-cblock-mouth[data-col-id][data-drop-group]");
          if (mouth && (!excludeEl || !excludeEl.contains(mouth))) {
            return { type: "group", colCid: mouth.dataset.colId, groupId: mouth.dataset.dropGroup, el: mouth };
          }
        }
      }
      return null;
    }

    function createGhost(label, bg, stroke) {
      const g = document.createElement("div");
      g.className = "s3-drag-ghost";
      g.style.setProperty("--s3-bg", bg || "#4C97FF");
      g.style.setProperty("--s3-stroke", stroke || "#3373CC");
      g.innerHTML = `<div>${esc(label)}</div><div class="s3-drag-ghost-sub">拖动中...</div>`;
      document.body.appendChild(g);
      return g;
    }

    function bindFinderDragging() {
      const ws = container.querySelector(".s3-workspace");

      // 1. Free-Form Column Dragging (Finder exact x,y, zero snapping!)
      container.querySelectorAll("[data-col-drag]").forEach((handle) => {
        handle.addEventListener("pointerdown", (e) => {
          if (e.button !== 0) return;
          if (e.target.closest("input, select, button, label")) return;
          e.preventDefault();
          e.stopPropagation();

          const cid = handle.dataset.colDrag;
          const col = getCol(cid);
          const card = container.querySelector(`.s3-col-card[data-col-id="${cid}"]`);
          if (!col || !card) return;

          focusColumn(cid, false, false);
          const startClientX = e.clientX;
          const startClientY = e.clientY;
          const startX = col.x;
          const startY = col.y;
          const startScrollL = ws ? ws.scrollLeft : 0;
          const startScrollT = ws ? ws.scrollTop : 0;
          const wasDirtyBefore = col.dirty;
          let moved = false;

          card.classList.add("is-dragging");
          const posPill = card.querySelector(`[data-col-pos="${cid}"]`);

          const onMove = (ev) => {
            const scrollDx = (ws ? ws.scrollLeft : 0) - startScrollL;
            const scrollDy = (ws ? ws.scrollTop : 0) - startScrollT;
            const dx = ev.clientX - startClientX + scrollDx;
            const dy = ev.clientY - startClientY + scrollDy;
            if (Math.abs(dx) > 2 || Math.abs(dy) > 2) moved = true;
            // Exact pixel placement — NO grid rounding / snapping!
            col.x = clamp(Math.round(startX + dx), 0, 7600);
            col.y = clamp(Math.round(startY + dy), 0, 7600);
            card.style.left = `${col.x}px`;
            card.style.top = `${col.y}px`;
            if (posPill) posPill.textContent = `${col.x}, ${col.y}`;
            expandBoardForPos(col.x, col.y);
          };

          const onEnd = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onEnd);
            window.removeEventListener("pointercancel", onEnd);
            card.classList.remove("is-dragging");
            if (moved) {
              col.spec.canvas_pos = { x: col.x, y: col.y };
              if (col.id && !wasDirtyBefore && hasAnyCondNode(col.spec.logic)) {
                // Quietly persist Finder position for already-clean saved rule
                saveSingleColumn(col, true).catch(() => {});
              } else {
                col.dirty = true;
                refreshConflictsAndBadgesOnly();
              }
            }
          };

          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onEnd);
          window.addEventListener("pointercancel", onEnd);
        });
      });

      // 2. Free-Floating Detached Block Dragging (free x,y OR drop into any column slot!)
      container.querySelectorAll("[data-flt-drag]").forEach((handle) => {
        handle.addEventListener("pointerdown", (e) => {
          if (e.button !== 0) return;
          if (e.target.closest("input, select, button")) return;
          e.preventDefault();
          e.stopPropagation();

          const fid = handle.dataset.fltDrag;
          const flt = floatingBlocks.find((f) => f.fid === fid);
          const el = container.querySelector(`.s3-float-block[data-flt-id="${fid}"]`);
          if (!flt || !el) return;

          flt.z = ++topZ;
          el.style.zIndex = String(flt.z);
          const startClientX = e.clientX;
          const startClientY = e.clientY;
          const startX = flt.x;
          const startY = flt.y;
          const startScrollL = ws ? ws.scrollLeft : 0;
          const startScrollT = ws ? ws.scrollTop : 0;
          const posSpan = el.querySelector(`[data-flt-pos="${fid}"]`);
          let currentTarget = null;

          el.classList.add("is-dragging");

          const onMove = (ev) => {
            const scrollDx = (ws ? ws.scrollLeft : 0) - startScrollL;
            const scrollDy = (ws ? ws.scrollTop : 0) - startScrollT;
            flt.x = clamp(Math.round(startX + (ev.clientX - startClientX) + scrollDx), 0, 7600);
            flt.y = clamp(Math.round(startY + (ev.clientY - startClientY) + scrollDy), 0, 7600);
            el.style.left = `${flt.x}px`;
            el.style.top = `${flt.y}px`;
            if (posSpan) posSpan.textContent = `${flt.x}, ${flt.y}`;
            expandBoardForPos(flt.x, flt.y);

            clearDropHighlights();
            currentTarget = hitTestDropTarget(ev.clientX, ev.clientY, flt.kind === "time" ? "time" : "cond", el);
            if (currentTarget?.el) currentTarget.el.classList.add("drag-over");
          };

          const onEnd = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onEnd);
            window.removeEventListener("pointercancel", onEnd);
            el.classList.remove("is-dragging");
            clearDropHighlights();

            if (currentTarget) {
              const targetCol = getCol(currentTarget.colCid);
              if (targetCol) {
                floatingBlocks = floatingBlocks.filter((f) => f.fid !== fid);
                if (currentTarget.type === "time") {
                  targetCol.spec.time_windows.push(flt.data);
                } else {
                  const grp = findNode(targetCol.spec.logic, currentTarget.groupId) || targetCol.spec.logic;
                  grp.children.push(flt.data);
                  activeGroupId = grp.id;
                }
                activeColId = targetCol.cid;
                markColDirty(targetCol);
                render();
              }
            }
          };

          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onEnd);
          window.addEventListener("pointercancel", onEnd);
        });
      });

      // 3. Drag Condition Block OUT of a Column (to another column mouth OR detach freely onto canvas!)
      container.querySelectorAll("[data-drag-node]").forEach((blk) => {
        blk.addEventListener("pointerdown", (e) => {
          if (e.button !== 0) return;
          if (e.target.closest("input, select, button")) return;
          e.stopPropagation();

          const srcColCid = blk.dataset.colId;
          const nodeId = blk.dataset.dragNode;
          const srcCol = getCol(srcColCid);
          if (!srcCol) return;
          const node = findNode(srcCol.spec.logic, nodeId);
          if (!node) return;

          const startX = e.clientX;
          const startY = e.clientY;
          let dragging = false;
          let ghost = null;
          let currentTarget = null;

          const onMove = (ev) => {
            if (!dragging) {
              if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
              dragging = true;
              const meta = S3_COND_META[node.cond_type] || { bg: "#4C97FF", stroke: "#3373CC" };
              ghost = createGhost(describeCondClient(node), node.negate ? "#E04F5F" : meta.bg, node.negate ? "#B83343" : meta.stroke);
              blk.classList.add("dragging");
            }
            ghost.style.left = `${ev.clientX + 12}px`;
            ghost.style.top = `${ev.clientY + 12}px`;

            clearDropHighlights();
            currentTarget = hitTestDropTarget(ev.clientX, ev.clientY, "cond", blk);
            const sub = ghost.querySelector(".s3-drag-ghost-sub");
            if (currentTarget?.el) {
              currentTarget.el.classList.add("drag-over");
              if (sub) sub.textContent = "松手插入该列凹槽";
            } else {
              const pos = getBoardCoords(ev.clientX, ev.clientY);
              if (sub) sub.textContent = pos.inside ? `松手拆出自由放置 (${pos.x}, ${pos.y})` : "拖到画布释放";
            }
          };

          const onEnd = (ev) => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onEnd);
            window.removeEventListener("pointercancel", onEnd);
            blk.classList.remove("dragging");
            clearDropHighlights();
            if (ghost) ghost.remove();
            if (!dragging) return;

            if (currentTarget) {
              const dstCol = getCol(currentTarget.colCid);
              const dstGrp = dstCol ? findNode(dstCol.spec.logic, currentTarget.groupId) : null;
              if (dstCol && dstGrp && (dstCol.cid !== srcColCid || (nodeId !== currentTarget.groupId && !isDescendant(node, currentTarget.groupId)))) {
                const detached = removeNodeFromTree(srcCol.spec.logic, nodeId);
                if (detached) {
                  dstGrp.children.push(detached);
                  markColDirty(srcCol);
                  markColDirty(dstCol);
                  activeColId = dstCol.cid;
                  activeGroupId = dstGrp.id;
                  render();
                }
              }
              return;
            }

            // Detach freely onto empty canvas space at exact drop (x, y)!
            const pos = getBoardCoords(ev.clientX, ev.clientY);
            if (pos.inside) {
              const detached = removeNodeFromTree(srcCol.spec.logic, nodeId);
              if (detached) {
                floatingBlocks.push({
                  fid: uid("flt"),
                  kind: "cond",
                  x: clamp(pos.x - 40, 0, 7600),
                  y: clamp(pos.y - 24, 0, 7600),
                  z: ++topZ,
                  data: detached,
                });
                markColDirty(srcCol);
                render();
              }
            }
          };

          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onEnd);
          window.addEventListener("pointercancel", onEnd);
        });
      });

      // 4. Drag Time Window Block between columns or out to canvas
      container.querySelectorAll("[data-drag-time]").forEach((blk) => {
        blk.addEventListener("pointerdown", (e) => {
          if (e.button !== 0) return;
          if (e.target.closest("input, select, button")) return;
          e.stopPropagation();

          const srcColCid = blk.dataset.colId;
          const twId = blk.dataset.dragTime;
          const srcCol = getCol(srcColCid);
          if (!srcCol) return;
          const tw = srcCol.spec.time_windows.find((w) => w.id === twId);
          if (!tw) return;

          const startX = e.clientX;
          const startY = e.clientY;
          let dragging = false;
          let ghost = null;
          let currentTarget = null;

          const onMove = (ev) => {
            if (!dragging) {
              if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
              dragging = true;
              ghost = createGhost(describeTimeWindowClient(tw), tw.negate ? "#E04F5F" : "#FFBF00", tw.negate ? "#B83343" : "#CC9900");
              blk.classList.add("dragging");
            }
            ghost.style.left = `${ev.clientX + 12}px`;
            ghost.style.top = `${ev.clientY + 12}px`;
            clearDropHighlights();
            currentTarget = hitTestDropTarget(ev.clientX, ev.clientY, "time", blk);
            const sub = ghost.querySelector(".s3-drag-ghost-sub");
            if (currentTarget?.el) {
              currentTarget.el.classList.add("drag-over");
              if (sub) sub.textContent = "松手移入该列时间窗";
            } else {
              const pos = getBoardCoords(ev.clientX, ev.clientY);
              if (sub) sub.textContent = pos.inside ? `松手拆出自由放置 (${pos.x}, ${pos.y})` : "拖到画布释放";
            }
          };

          const onEnd = (ev) => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onEnd);
            window.removeEventListener("pointercancel", onEnd);
            blk.classList.remove("dragging");
            clearDropHighlights();
            if (ghost) ghost.remove();
            if (!dragging) return;

            if (currentTarget && currentTarget.colCid !== srcColCid) {
              const dstCol = getCol(currentTarget.colCid);
              if (dstCol) {
                srcCol.spec.time_windows = srcCol.spec.time_windows.filter((w) => w.id !== twId);
                dstCol.spec.time_windows.push(tw);
                markColDirty(srcCol);
                markColDirty(dstCol);
                render();
              }
              return;
            }
            if (!currentTarget) {
              const pos = getBoardCoords(ev.clientX, ev.clientY);
              if (pos.inside) {
                srcCol.spec.time_windows = srcCol.spec.time_windows.filter((w) => w.id !== twId);
                floatingBlocks.push({
                  fid: uid("flt"),
                  kind: "time",
                  x: clamp(pos.x - 40, 0, 7600),
                  y: clamp(pos.y - 20, 0, 7600),
                  z: ++topZ,
                  data: tw,
                });
                markColDirty(srcCol);
                render();
              }
            }
          };

          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onEnd);
          window.addEventListener("pointercancel", onEnd);
        });
      });

      // 5. Palette Item Pointer Drag (drop on column slot OR empty canvas space at exact x,y; quick click inserts to active column)
      container.querySelectorAll(".as-tpl-chip").forEach((chip) => {
        chip.addEventListener("pointerdown", (e) => {
          if (e.button !== 0) return;
          e.preventDefault();

          const kind = chip.dataset.tplKind;
          const idx = Number(chip.dataset.tplIdx);
          const startX = e.clientX;
          const startY = e.clientY;
          let dragging = false;
          let ghost = null;
          let currentTarget = null;

          const getPreviewInfo = () => {
            if (kind === "time") return { label: AS_TIME_TEMPLATES[idx].label, bg: "#FFBF00", stroke: "#CC9900" };
            if (kind === "logic") {
              const l = AS_LOGIC_TEMPLATES[idx];
              return { label: l.label, bg: l.negate ? "#D9485B" : l.op === "OR" ? "#FF8C1A" : l.op === "XOR" ? "#CF63CF" : "#FFAB19", stroke: "#CF8B17" };
            }
            const c = AS_COND_TEMPLATES[idx];
            const m = S3_COND_META[c.cond_type] || { bg: "#4C97FF", stroke: "#3373CC" };
            return { label: m.preview || c.label, bg: m.bg, stroke: m.stroke };
          };

          const onMove = (ev) => {
            if (!dragging) {
              if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
              dragging = true;
              const info = getPreviewInfo();
              ghost = createGhost(info.label, info.bg, info.stroke);
              chip.classList.add("dragging");
            }
            ghost.style.left = `${ev.clientX + 12}px`;
            ghost.style.top = `${ev.clientY + 12}px`;

            clearDropHighlights();
            currentTarget = hitTestDropTarget(ev.clientX, ev.clientY, kind === "time" ? "time" : "cond");
            const sub = ghost.querySelector(".s3-drag-ghost-sub");
            if (currentTarget?.el) {
              currentTarget.el.classList.add("drag-over");
              if (sub) sub.textContent = kind === "time" ? "松手加入该列时间窗" : "松手插入此凹槽";
            } else {
              const pos = getBoardCoords(ev.clientX, ev.clientY);
              if (sub) {
                if (!pos.inside) sub.textContent = "向右拖到画布释放";
                else if (kind === "cond") sub.textContent = `松手自由放置积木 (${pos.x}, ${pos.y})`;
                else sub.textContent = `松手在此新建规则列 (${pos.x}, ${pos.y})`;
              }
            }
          };

          const onEnd = (ev) => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onEnd);
            window.removeEventListener("pointercancel", onEnd);
            chip.classList.remove("dragging");
            clearDropHighlights();
            if (ghost) ghost.remove();

            if (!dragging) {
              // Quick click -> insert into currently focused column
              const col = getActiveCol();
              if (kind === "time") addTimeBlockToCol(col, AS_TIME_TEMPLATES[idx].def);
              else if (kind === "logic") addLogicGroupToCol(col, AS_LOGIC_TEMPLATES[idx].op, AS_LOGIC_TEMPLATES[idx].negate, activeGroupId);
              else if (kind === "cond") addCondBlockToCol(col, AS_COND_TEMPLATES[idx].def, activeGroupId);
              return;
            }

            if (currentTarget) {
              const dstCol = getCol(currentTarget.colCid);
              if (dstCol) {
                if (kind === "time") addTimeBlockToCol(dstCol, AS_TIME_TEMPLATES[idx].def);
                else if (kind === "logic") addLogicGroupToCol(dstCol, AS_LOGIC_TEMPLATES[idx].op, AS_LOGIC_TEMPLATES[idx].negate, currentTarget.groupId);
                else if (kind === "cond") addCondBlockToCol(dstCol, AS_COND_TEMPLATES[idx].def, currentTarget.groupId);
              }
              return;
            }

            // Dropped directly onto empty canvas space at exact (x, y)!
            const pos = getBoardCoords(ev.clientX, ev.clientY);
            if (!pos.inside) return;
            const dropX = clamp(pos.x - 36, 0, 7600);
            const dropY = clamp(pos.y - 24, 0, 7600);

            if (kind === "time") {
              createColumnAt(dropX, dropY, {
                timeWindows: [{ ...deepClone(AS_TIME_TEMPLATES[idx].def), id: uid("tw") }],
              });
              render();
            } else if (kind === "logic") {
              const l = AS_LOGIC_TEMPLATES[idx];
              createColumnAt(dropX, dropY, {
                rootOp: l.op,
                rootNegate: l.negate,
              });
              render();
            } else if (kind === "cond") {
              floatingBlocks.push({
                fid: uid("flt"),
                kind: "cond",
                x: dropX,
                y: dropY,
                z: ++topZ,
                data: makeCondNodeFromTpl(AS_COND_TEMPLATES[idx].def),
              });
              render();
            }
          };

          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onEnd);
          window.addEventListener("pointercancel", onEnd);
        });
      });

      // 6. Empty Dot-Grid Canvas Background Panning
      if (ws) {
        ws.addEventListener("pointerdown", (e) => {
          if (e.button !== 0 && e.button !== 1) return;
          if (e.target.closest(".s3-col-card, .s3-float-block")) return;
          e.preventDefault();
          const startX = e.clientX;
          const startY = e.clientY;
          const startL = ws.scrollLeft;
          const startT = ws.scrollTop;
          ws.classList.add("is-panning");

          const onMove = (ev) => {
            ws.scrollLeft = startL - (ev.clientX - startX);
            ws.scrollTop = startT - (ev.clientY - startY);
          };
          const onEnd = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onEnd);
            window.removeEventListener("pointercancel", onEnd);
            ws.classList.remove("is-panning");
          };
          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onEnd);
          window.addEventListener("pointercancel", onEnd);
        });
      }
    }

    /* ---------- Full Render & Event Bindings ---------- */
    function render() {
      // Preserve scroll offsets across re-renders
      const prevWs = container.querySelector(".s3-workspace");
      const prevScroll = prevWs ? { left: prevWs.scrollLeft, top: prevWs.scrollTop } : null;
      const prevFly = container.querySelector(".s3-flyout");
      const prevFlyTop = prevFly ? prevFly.scrollTop : 0;
      const prevRules = container.querySelector(".s3-rules-list");
      const prevRulesTop = prevRules ? prevRules.scrollTop : 0;

      recomputeConflicts();
      const auditRows = catalog.datasource_audit || [];
      const enabledCount = columns.filter((c) => c.enabled).length;
      const errCnt = conflicts.filter((c) => c.severity === "error").length;

      // Compute dynamic canvas board bounds (at least 2400x1600)
      let maxX = 2400;
      let maxY = 1600;
      columns.forEach((c) => {
        maxX = Math.max(maxX, c.x + 560);
        maxY = Math.max(maxY, c.y + 680);
      });
      floatingBlocks.forEach((f) => {
        maxX = Math.max(maxX, f.x + 480);
        maxY = Math.max(maxY, f.y + 320);
      });

      container.innerHTML = `
        <div class="s3-studio">
          <!-- TOP MENU BAR -->
          <header class="s3-topbar">
            <div class="s3-top-left">
              <span class="s3-logo-badge">Scratch 3</span>
              <span class="s3-canvas-meta-pill">自由画布 · <b>${columns.length}</b> 列 · <b>${enabledCount}</b> 启用${floatingBlocks.length ? ` · ${floatingBlocks.length} 自由积木` : ""}</span>
              <span id="s3-topbar-conflict-slot">
                ${
                  conflicts.length
                    ? `<button class="s3-conflict-count-pill ${errCnt === 0 ? "warn-only" : ""}" id="s3-top-cf-jump">${errCnt > 0 ? `🚨 ${errCnt} 项矛盾报错` : `⚠ ${conflicts.length} 项重复`}</button>`
                    : ""
                }
              </span>
            </div>
            <div class="s3-top-right">
              <button id="as-new-btn" class="s3-top-btn" title="在画布上新增一列可独立开关的规则">＋ 新建规则列</button>
              <button id="s3-tidy-btn" class="s3-top-btn" title="手动将所有规则列整齐排列（绝不会自动吸附）">⊞ 整齐排列</button>
              <button id="as-audit-toggle" class="s3-top-btn ${auditOpen ? "active" : ""}" title="查看 7 大监控标的域数据源状态">📡 数据源状态</button>
              <button id="as-save-all-btn" class="s3-top-btn primary ${errCnt > 0 ? "has-errors" : ""}" title="保存全部规则列及其画布坐标与开关状态">💾 保存全部 (${columns.length})</button>
            </div>
          </header>

          <!-- REAL-TIME CONFLICT ERROR BAR -->
          <div id="s3-conflict-bar-slot">${renderConflictBarHtml()}</div>

          ${
            auditOpen
              ? `<div class="s3-audit-drawer">
                  <div class="s3-audit-hdr">
                    <b>7 大监控标的域数据源实时体检</b>
                    <button id="s3-audit-close" class="icon-close">×</button>
                  </div>
                  <div class="s3-audit-grid">
                    ${auditRows
                      .map(
                        (a) => `
                      <div class="s3-audit-item ${a.status}">
                        <div class="s3-ai-top"><i class="as-ds-dot"></i><b>${esc(a.label)}</b><span>${esc(a.badge)}</span></div>
                        <div class="muted" style="font-size:11px;line-height:1.4;">${esc(a.detail)}</div>
                      </div>`
                      )
                      .join("")}
                  </div>
                </div>`
              : ""
          }

          <!-- FOUR-COLUMN WORKBENCH: CAT RAIL | FLYOUT | FREE FINDER CANVAS | STAGE + SAVED RULES -->
          <div class="s3-main">
            <nav class="s3-cat-rail" aria-label="积木分类">
              ${S3_CATEGORIES.map(
                (c) => `
                <button class="s3-cat-btn ${activeCat === c.id ? "active" : ""}" data-s3-cat="${c.id}">
                  <span class="s3-cat-dot" style="background:${c.color};"></span>
                  <span class="s3-cat-lbl">${c.label}</span>
                </button>`
              ).join("")}
            </nav>

            <aside class="s3-flyout">
              ${renderFlyoutBlocksHtml()}
            </aside>

            <main class="s3-workspace s3-free-workspace" aria-label="自由画布多列编辑区">
              <div class="s3-canvas-board" style="min-width:${maxX}px;min-height:${maxY}px;">
                <div class="s3-canvas-watermark">Finder 自由画布 · 拖动列头或积木任意放置，零强制吸附 · 拖空白处平移</div>
                ${columns.map((col) => renderColumnCardHtml(col)).join("")}
                ${floatingBlocks.map((flt) => renderFloatingBlockHtml(flt)).join("")}
              </div>
            </main>

            <aside class="s3-stage-col">
              ${renderStageHtml()}

              <!-- SAVED RULES SPRITES PANE -->
              <div class="s3-rules-pane">
                <div class="s3-rules-hdr">
                  <span>已保存规则 (${rulesList.length})</span>
                  <span class="muted" style="font-size:10.5px;">点击定位画布列</span>
                </div>
                <div class="s3-rules-list">
                  ${
                    rulesList.length
                      ? rulesList
                          .map((r) => {
                            const onCanvasCol = columns.find((c) => c.id === r.id);
                            const isAct = onCanvasCol && onCanvasCol.cid === activeColId;
                            return `
                              <div class="s3-rule-tile ${isAct ? "editing" : ""} ${r.enabled ? "" : "disabled"}" data-sr-edit="${r.id}">
                                <div class="s3-rt-top">
                                  <b class="s3-rt-name">${esc(r.name || r.code)}</b>
                                  <div class="s3-rt-acts">
                                    <button class="s3-rt-btn ${r.enabled ? "on" : ""}" data-sr-tog="${r.id}" data-en="${r.enabled ? "1" : "0"}" title="${r.enabled ? "点击停用" : "点击启用"}">${r.enabled ? "开" : "关"}</button>
                                    <button class="s3-rt-btn del" data-sr-del="${r.id}" title="删除规则">×</button>
                                  </div>
                                </div>
                                <div class="s3-rt-desc">${esc(r.text || "")}</div>
                              </div>`;
                          })
                          .join("")
                      : `<div class="muted" style="font-size:11.5px;padding:16px 8px;text-align:center;">暂无已保存规则<br/>编辑画布列后点击「保存全部」即可</div>`
                  }
                </div>
              </div>
            </aside>
          </div>
        </div>
      `;

      // Restore scroll positions
      const curWs = container.querySelector(".s3-workspace");
      if (curWs && prevScroll) {
        curWs.scrollLeft = prevScroll.left;
        curWs.scrollTop = prevScroll.top;
      }
      const curFly = container.querySelector(".s3-flyout");
      if (curFly) curFly.scrollTop = prevFlyTop;
      const curRules = container.querySelector(".s3-rules-list");
      if (curRules) curRules.scrollTop = prevRulesTop;

      // Bind topbar buttons
      const jumpBtn = container.querySelector("#s3-top-cf-jump");
      if (jumpBtn && conflicts[0]?.rule_ids?.[0]) {
        jumpBtn.onclick = () => focusColumn(conflicts[0].rule_ids[0], true, true);
      }
      const btnNew = container.querySelector("#as-new-btn");
      if (btnNew) {
        btnNew.onclick = () => {
          const pos = getNextViewportSpawnPos();
          createColumnAt(pos.x, pos.y);
          render();
        };
      }
      const btnTidy = container.querySelector("#s3-tidy-btn");
      if (btnTidy) btnTidy.onclick = () => tidyArrangeColumns();
      const btnAudit = container.querySelector("#as-audit-toggle");
      if (btnAudit) btnAudit.onclick = () => { auditOpen = !auditOpen; render(); };
      const btnAuditClose = container.querySelector("#s3-audit-close");
      if (btnAuditClose) btnAuditClose.onclick = () => { auditOpen = false; render(); };
      const btnSaveAll = container.querySelector("#as-save-all-btn");
      if (btnSaveAll) btnSaveAll.onclick = () => saveAllColumns();

      // Bind conflict bar & stage locate/disable actions
      bindConflictBarActions(container);

      // Category rail
      container.querySelectorAll("[data-s3-cat]").forEach((btn) => {
        btn.onclick = () => { activeCat = btn.dataset.s3Cat; render(); };
      });

      // Recipe buttons -> spawn a brand-new column on canvas!
      container.querySelectorAll("[data-recipe]").forEach((btn) => {
        btn.onclick = () => {
          const rec = AS_PRESET_RECIPES.find((r) => r.id === btn.dataset.recipe);
          if (!rec) return;
          const pos = getNextViewportSpawnPos();
          const col = makeColumnFromSpec(rec.build(defCode, defName), { x: pos.x, y: pos.y, enabled: true, dirty: true });
          columns.push(col);
          activeColId = col.cid;
          activeGroupId = col.spec.logic.id;
          render();
        };
      });

      // Focus column when clicking anywhere inside it
      container.querySelectorAll(".s3-col-card").forEach((card) => {
        card.addEventListener("pointerdown", () => {
          const cid = card.dataset.colId;
          if (cid && cid !== activeColId) {
            focusColumn(cid, false, false);
          }
        });
      });

      // Per-column top toggle switches
      container.querySelectorAll("[data-col-switch]").forEach((inp) => {
        inp.onchange = () => {
          const col = getCol(inp.dataset.colSwitch);
          if (col) toggleColumnEnabled(col, inp.checked);
        };
      });

      // Per-column inline title edit (live without focus loss)
      container.querySelectorAll("[data-col-title]").forEach((inp) => {
        inp.oninput = () => {
          const col = getCol(inp.dataset.colTitle);
          if (!col) return;
          col.spec.name = inp.value;
          col.dirty = true;
          refreshConflictsAndBadgesOnly();
        };
      });

      // Per-column quick Save / Duplicate / Delete
      container.querySelectorAll("[data-col-save]").forEach((btn) => {
        btn.onclick = async (e) => {
          e.stopPropagation();
          const col = getCol(btn.dataset.colSave);
          if (!col) return;
          try {
            await saveSingleColumn(col, false);
            render();
          } catch (err) {
            if (callbacks.pushToast) callbacks.pushToast("保存失败", err.message, "", "WARN");
          }
        };
      });
      container.querySelectorAll("[data-col-dup]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          duplicateColumn(getCol(btn.dataset.colDup));
        };
      });
      container.querySelectorAll("[data-col-del]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          deleteColumn(getCol(btn.dataset.colDel));
        };
      });

      // Per-column action cap & time mode controls
      container.querySelectorAll("[data-col-tw-mode]").forEach((sel) => {
        sel.onchange = () => {
          const col = getCol(sel.dataset.colTwMode);
          if (col) { col.spec.time_mode = sel.value; markColDirty(col); render(); }
        };
      });
      container.querySelectorAll("[data-col-urgent]").forEach((sel) => {
        sel.onchange = () => {
          const col = getCol(sel.dataset.colUrgent);
          if (col) { col.spec.actions = { ...(col.spec.actions || {}), urgent: sel.value === "1" }; markColDirty(col); refreshConflictsAndBadgesOnly(); }
        };
      });
      container.querySelectorAll("[data-col-mode]").forEach((sel) => {
        sel.onchange = () => {
          const col = getCol(sel.dataset.colMode);
          if (col) { col.mode = sel.value; markColDirty(col); refreshConflictsAndBadgesOnly(); }
        };
      });
      container.querySelectorAll("[data-col-note]").forEach((inp) => {
        inp.oninput = () => {
          const col = getCol(inp.dataset.colNote);
          if (col) { col.note = inp.value; col.dirty = true; }
        };
      });

      // Time window block bindings (scoped per column)
      container.querySelectorAll("[data-col-id][data-tw-not]").forEach((b) => {
        b.onclick = () => {
          const col = getCol(b.dataset.colId);
          const w = col?.spec.time_windows.find((x) => x.id === b.dataset.twNot);
          if (w) { w.negate = !w.negate; markColDirty(col); render(); }
        };
      });
      container.querySelectorAll("[data-col-id][data-tw-rm]").forEach((b) => {
        b.onclick = () => {
          const col = getCol(b.dataset.colId);
          if (!col) return;
          col.spec.time_windows = col.spec.time_windows.filter((x) => x.id !== b.dataset.twRm);
          markColDirty(col);
          render();
        };
      });
      container.querySelectorAll("[data-col-id][data-tw-id][data-tw-f]").forEach((el) => {
        const handler = (isLiveInput) => {
          const col = getCol(el.dataset.colId);
          const w = col?.spec.time_windows.find((x) => x.id === el.dataset.twId);
          if (!w) return;
          const f = el.dataset.twF;
          w[f] = el.type === "number" ? Number(el.value || 0) : el.value;
          markColDirty(col);
          if (!isLiveInput && f === "node") render();
          else refreshConflictsAndBadgesOnly();
        };
        if (el.tagName === "INPUT") el.oninput = () => handler(true);
        el.onchange = () => handler(false);
      });

      // C-block & condition logic bindings (scoped per column)
      container.querySelectorAll("[data-col-id][data-select-grp]").forEach((el) => {
        el.onclick = (e) => {
          if (e.target.closest("button, select, input")) return;
          activeColId = el.dataset.colId;
          activeGroupId = el.dataset.selectGrp;
          render();
        };
      });
      container.querySelectorAll("[data-col-id][data-grp-op-sel]").forEach((sel) => {
        sel.onchange = () => {
          const col = getCol(sel.dataset.colId);
          const g = col ? findNode(col.spec.logic, sel.dataset.grpOpSel) : null;
          if (g) { g.op = sel.value; markColDirty(col); render(); }
        };
      });
      container.querySelectorAll("[data-col-id][data-add-subgrp]").forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          const col = getCol(b.dataset.colId);
          if (col) addLogicGroupToCol(col, "OR", false, b.dataset.addSubgrp);
        };
      });
      container.querySelectorAll("[data-col-id][data-node-not]").forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          const col = getCol(b.dataset.colId);
          const n = col ? findNode(col.spec.logic, b.dataset.nodeNot) : null;
          if (n) { n.negate = !n.negate; markColDirty(col); render(); }
        };
      });
      container.querySelectorAll("[data-col-id][data-node-rm]").forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          const col = getCol(b.dataset.colId);
          if (!col) return;
          removeNodeFromTree(col.spec.logic, b.dataset.nodeRm);
          if (activeGroupId === b.dataset.nodeRm) activeGroupId = col.spec.logic.id;
          markColDirty(col);
          render();
        };
      });

      // Target pickers & Condition parameters (for BOTH column blocks AND floating blocks!)
      function resolveScopedCondNode(el) {
        if (el.dataset.colId) {
          const col = getCol(el.dataset.colId);
          return { col, node: col ? findNode(col.spec.logic, el.dataset.cid) : null };
        }
        if (el.dataset.fltId) {
          const flt = floatingBlocks.find((f) => f.fid === el.dataset.fltId);
          return { col: null, node: flt ? flt.data : null };
        }
        return { col: null, node: null };
      }

      container.querySelectorAll("[data-cid][data-cf]").forEach((el) => {
        el.onchange = () => {
          const { col, node: n } = resolveScopedCondNode(el);
          if (!n) return;
          const f = el.dataset.cf;
          if (f === "domain") {
            const dom = el.value;
            const list = catalog.domains?.[dom] || [];
            const first = list[0] || { code: defCode, name: defName };
            n.target = { domain: dom, code: first.code, name: first.name };
            if (col) markColDirty(col);
            render();
          } else if (f === "target_code") {
            const opt = el.selectedOptions?.[0];
            n.target.code = el.value;
            n.target.name = opt?.dataset?.tname || el.value;
            if (col) markColDirty(col);
            render();
          } else if (f === "custom_code") {
            const c = el.value.trim().toUpperCase();
            if (c) {
              n.target.code = c;
              const match = (catalog.domains?.[n.target.domain] || []).find((x) => x.code === c);
              n.target.name = match ? match.name : c;
              if (col) markColDirty(col);
              render();
            }
          }
        };
      });

      container.querySelectorAll("[data-cid][data-pf]").forEach((el) => {
        const applyParam = (isLiveInput) => {
          const { col, node: n } = resolveScopedCondNode(el);
          if (!n) return;
          const pf = el.dataset.pf;
          let v = el.value;
          if (el.type === "number") {
            if (v === "" || v === "-") return;
            v = Number(v);
            if (!Number.isFinite(v)) return;
          } else if (v === "true") v = true;
          else if (v === "false") v = false;
          n.params[pf] = v;
          if (col) markColDirty(col);
          if (!isLiveInput && (pf === "event" || pf === "signal")) render();
          else refreshConflictsAndBadgesOnly();
        };
        if (el.tagName === "INPUT") el.oninput = () => applyParam(true);
        el.onchange = () => applyParam(false);
      });

      // Floating block buttons (NOT, Promote to Column, Remove)
      container.querySelectorAll("[data-flt-not]").forEach((b) => {
        b.onclick = () => {
          const flt = floatingBlocks.find((f) => f.fid === b.dataset.fltNot);
          if (flt?.data) { flt.data.negate = !flt.data.negate; render(); }
        };
      });
      container.querySelectorAll("[data-flt-promote]").forEach((b) => {
        b.onclick = () => {
          const flt = floatingBlocks.find((f) => f.fid === b.dataset.fltPromote);
          if (!flt) return;
          floatingBlocks = floatingBlocks.filter((f) => f.fid !== flt.fid);
          if (flt.kind === "time") {
            createColumnAt(flt.x, flt.y, { timeWindows: [flt.data] });
          } else {
            const tName = flt.data?.target?.name || flt.data?.target?.code || "自由积木";
            createColumnAt(flt.x, flt.y, { name: `${tName} 监控规则`, children: [flt.data] });
          }
          render();
        };
      });
      container.querySelectorAll("[data-flt-rm]").forEach((b) => {
        b.onclick = () => {
          floatingBlocks = floatingBlocks.filter((f) => f.fid !== b.dataset.fltRm);
          render();
        };
      });

      // Stage Green Flag (Test ALL Enabled Columns at once) & Red Stop
      const clkInp = container.querySelector("#as-test-clock");
      if (clkInp) clkInp.oninput = (e) => { clockOverride = e.target.value.trim(); };

      const btnStop = container.querySelector("#s3-clear-test");
      if (btnStop) btnStop.onclick = () => { testResultsByCid = {}; testClockLast = ""; render(); };

      const btnTest = container.querySelector("#as-test-btn");
      if (btnTest) {
        btnTest.onclick = async () => {
          const enabledCols = columns.filter((c) => c.enabled);
          if (!enabledCols.length) {
            if (callbacks.pushToast) callbacks.pushToast("没有已启用的规则列", "请先打开至少一个规则列顶部的开关", "", "WARN");
            return;
          }
          btnTest.disabled = true;
          try {
            const res = await apiPost("/api/custom-alerts/test", {
              clock: clockOverride,
              specs: columns.map((c) => ({
                id: c.cid,
                name: c.spec.name || "未命名规则",
                enabled: c.enabled,
                spec: c.spec,
              })),
            });
            if (res.ok) {
              testResultsByCid = {};
              testClockLast = "";
              (res.results || []).forEach((item) => {
                if (!item.skipped) {
                  testResultsByCid[item.id] = item;
                  if (item.clock_str && !testClockLast) testClockLast = item.clock_str;
                }
              });
              if (Array.isArray(res.conflicts)) conflicts = res.conflicts;
              render();
            }
          } catch (err) {
            if (callbacks.pushToast) callbacks.pushToast("试算失败", err.message, "", "WARN");
            render();
          }
        };
      }

      // Saved rules sprites pane (click focuses/scrolls canvas column, toggle/delete stays synced!)
      container.querySelectorAll(".s3-rule-tile").forEach((card) => {
        card.onclick = (e) => {
          if (e.target.closest("button")) return;
          const rid = Number(card.dataset.srEdit || 0);
          if (!rid) return;
          const onCanvas = columns.find((c) => c.id === rid);
          if (onCanvas) {
            focusColumn(onCanvas.cid, true, true);
            return;
          }
          const r = rulesList.find((x) => x.id === rid);
          if (r && r.rule_type === "blocks" && r.spec) {
            const pos = getNextViewportSpawnPos();
            const col = makeColumnFromRule(r, columns.length);
            if (!r.spec.canvas_pos) { col.x = pos.x; col.y = pos.y; }
            columns.push(col);
            activeColId = col.cid;
            activeGroupId = col.spec.logic.id;
            render();
            focusColumn(col.cid, true, true);
          }
        };
      });
      container.querySelectorAll("[data-sr-tog]").forEach((b) => {
        b.onclick = async (e) => {
          e.stopPropagation();
          const rid = Number(b.dataset.srTog);
          const nextEn = b.dataset.en !== "1";
          const onCanvas = columns.find((c) => c.id === rid);
          if (onCanvas) {
            await toggleColumnEnabled(onCanvas, nextEn);
          } else {
            const res = await apiPost("/api/custom-alerts/toggle", { id: rid, enabled: nextEn });
            if (res.rules) rulesList = res.rules;
            if (callbacks.onRulesChanged) await callbacks.onRulesChanged();
            render();
          }
        };
      });
      container.querySelectorAll("[data-sr-del]").forEach((b) => {
        b.onclick = async (e) => {
          e.stopPropagation();
          const rid = Number(b.dataset.srDel);
          const onCanvas = columns.find((c) => c.id === rid);
          if (onCanvas) {
            await deleteColumn(onCanvas);
          } else {
            const res = await apiPost("/api/custom-alerts/delete", { id: rid });
            if (res.rules) rulesList = res.rules;
            if (callbacks.onRulesChanged) await callbacks.onRulesChanged();
            render();
          }
        };
      });

      // Bind Apple Finder pointer drag-and-drop & canvas panning
      bindFinderDragging();
    }

    render();
    // If editRuleId was passed on open, scroll directly to it
    if (callbacks.editRuleId && activeColId) {
      focusColumn(activeColId, true, true);
    }
  }

  window.QTViews = window.QTViews || {};
  window.QTViews.renderAlertStudioPage = renderAlertStudioPage;
  window.QTScratchCanvas = {
    renderAlertStudioPage,
    detectRuleConflictsClient,
  };
})();
