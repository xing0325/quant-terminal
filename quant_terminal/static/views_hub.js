/* ==========================================================================
   iFinD Supercharts · Hub & Sub-Views Suite (views_hub.js)
   Faithful implementation of all Excalidraw & TradingView Desktop screens:
   - Right Sidebar Stock Details (044323..044401, 044607, 045019..045057)
   - Browser New Tab Hub (新标签页 043802)
   - Full 7-Tab Financials + Single-Metric Drilldowns (044708..051005)
   - Seasonality Line & Monthly Heatmap (051212, 051302)
   - Technicals 3-Gauge & 26-Indicator Dashboard (051338, 051350)
   - Options T-Quote Chain / IV Smile / Volume Matrix (051531..051550)
   - Corporate & Convertible Bonds (051455)
   - Full 5,583-Stock Screener, Stock & ETF Treemaps (051941), Major Events & IPO Calendar (052020)
   - News Flow, Portfolio Tracker, Sovereign Yield Curves, Market Sentiment Overview
   ========================================================================== */
(function () {
  "use strict";

  const C = () => window.QTCharts;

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

  function signPct(v, digits = 2) {
    const n = Number(v || 0);
    return `${n > 0 ? "+" : ""}${n.toFixed(digits)}%`;
  }

  function clsPct(v) {
    const n = Number(v || 0);
    return n > 0 ? "up" : n < 0 ? "dn" : "muted";
  }

  function fmtVolHand(vol) {
    const v = Number(vol || 0);
    const hands = v / 100;
    if (hands >= 1e8) return `${(hands / 1e8).toFixed(2)} 亿手`;
    if (hands >= 1e4) return `${(hands / 1e4).toFixed(2)} 万手`;
    return `${Math.round(hands).toLocaleString()} 手`;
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
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }

  function renderSubpageBanner(code, name, exchange, subLabel, titleText, callbacks) {
    const bg = avatarColor(code);
    return `
      <div class="sp-header">
        <div class="sp-sym-banner">
          <div class="sp-avatar-lg" style="background:${bg};border-color:${bg};">${esc(avatarChar(name, code))}</div>
          <div>
            <div class="sp-sub-lbl"><span class="num" style="color:#e2e8f0;font-weight:600;">${esc(code)}</span> · ${esc(exchange || "A股")} · ${esc(subLabel || "")}</div>
            <div class="sp-main-title">${esc(name)} · ${esc(titleText)}</div>
          </div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <button class="tv-btn ghost sm" data-act="switch-sym">🔍 切换标的</button>
          <button class="tv-btn primary sm" data-act="open-sc">📈 打开超级图表</button>
        </div>
      </div>
    `;
  }

  function bindBannerActions(root, code, callbacks) {
    const btnSwitch = root.querySelector('[data-act="switch-sym"]');
    if (btnSwitch && callbacks.openSearch) {
      btnSwitch.onclick = () => callbacks.openSearch("select");
    }
    const btnSc = root.querySelector('[data-act="open-sc"]');
    if (btnSc && callbacks.openSuperchart) {
      btnSc.onclick = () => callbacks.openSuperchart(code);
    }
  }

  /* ========================================================================
     1. RIGHT SIDEBAR: FULL STOCK DETAILS (044323..044401, 044607, 045019..045057)
     ======================================================================== */
  const sdUiState = {
    statsExpanded: false,
    stmtType: "income", // income | balance | cashflow
    stmtPeriod: "annual", // annual | quarterly
  };

  function renderStockDetails(container, ov, callbacks = {}) {
    if (!container || !ov) return;
    const q = ov.quote || {};
    const px = Number(q.latest || 0);
    const chg = Number(q.change != null ? q.change : (px * Number(q.change_pct || 0)) / 100);
    const pct = Number(q.change_pct || 0);
    const loDay = Number(q.low || px * 0.98);
    const hiDay = Number(q.high || px * 1.02);
    const dayPos = hiDay > loDay ? Math.max(0, Math.min(100, ((px - loDay) / (hiDay - loDay)) * 100)) : 50;

    const lo52 = Number(q.low_52w || px * 0.75);
    const hi52 = Number(q.high_52w || px * 1.25);
    const w52Pos = hi52 > lo52 ? Math.max(0, Math.min(100, ((px - lo52) / (hi52 - lo52)) * 100)) : 50;

    const volNow = Number(q.volume || 0);
    const volAvg = Math.max(1, Number(q.avg_vol_30d || volNow || 1));
    const volTot = Math.max(1, volNow + volAvg);
    const volLeftPct = Math.round((volNow / volTot) * 100);

    const ks = ov.key_stats || {};
    const news = ov.news_card || {};
    const bg = avatarColor(ov.code);

    const statusTxt =
      ov.feed_status === "LIVE"
        ? "盘中实时行情 · iFinD"
        : ov.feed_status === "REPLAY"
        ? "历史逐笔回放中"
        : "收盘行情 · 本地高频缓存就绪";

    container.innerHTML = `
      <div class="sd-top-bar">
        <div class="sd-sym-head">
          <span class="sym-avatar" style="background:${bg};">${esc(avatarChar(ov.name, ov.code))}</span>
          <span class="num">${esc(ov.code)}</span>
        </div>
        <div class="sd-icon-actions">
          <button class="wl-icon-btn" id="sd-btn-fin" title="打开完整 7 维财务指标">📊</button>
          <button class="wl-icon-btn" id="sd-btn-tech" title="打开 26 项技术指标仪表盘">🧭</button>
          <button class="wl-icon-btn" id="sd-btn-memo" title="记录观察笔记与目标价提醒">📝</button>
        </div>
      </div>

      <div style="font-size:16px;font-weight:700;color:#fff;margin-bottom:2px;">${esc(ov.name)}</div>
      <div class="sd-sub-meta">${esc(ov.exchange || "SZSE")} · ${esc(ov.industry || "--")} · ${esc(ov.sub_industry || "--")}</div>

      <div class="sd-price-hero">
        <span id="sd-live-px" class="sd-big-px num" data-countup="${px}" data-decimals="${px < 5 ? 3 : 2}">${px.toFixed(px < 5 ? 3 : 2)}</span>
        <span class="sd-ccy">${esc(ov.currency || "CNY")}</span>
        <span id="sd-live-chg" class="sd-chg num ${clsPct(pct)}">${chg >= 0 ? "+" : ""}${chg.toFixed(2)} (${signPct(pct)})</span>
      </div>
      <div class="sd-status-line">
        <span class="status-dot ${ov.feed_status === "LIVE" ? "live" : "replay"}"></span>
        <span>${statusTxt}</span>
      </div>

      <!-- 3 Horizontal Comparison & Range Bars (044323.png) -->
      <div class="sd-range-block">
        <div class="sd-range-lbls"><span>成交量</span><span>平均交易量 (30天)</span></div>
        <div class="sd-range-vals num"><span>${fmtVolHand(volNow)}</span><span>${fmtVolHand(volAvg)}</span></div>
        <div class="sd-dual-bar">
          <div style="width:${volLeftPct}%;background:var(--up);"></div>
          <div style="flex:1;background:#2962ff;"></div>
        </div>
      </div>

      <div class="sd-range-block">
        <div class="sd-range-lbls"><span>当日价格范围</span><span>振幅 ${hiDay > 0 && loDay > 0 ? (((hiDay - loDay) / loDay) * 100).toFixed(2) : "0.00"}%</span></div>
        <div class="sd-range-vals num"><span>${loDay.toFixed(2)}</span><span>${hiDay.toFixed(2)}</span></div>
        <div class="sd-range-track">
          <div class="sd-range-fill" style="left:0;width:${dayPos.toFixed(1)}%;"></div>
          <div class="sd-range-ptr" style="left:${dayPos.toFixed(1)}%;"></div>
        </div>
      </div>

      <div class="sd-range-block">
        <div class="sd-range-lbls"><span>52周范围</span><span>距高点 ${hi52 > 0 ? (((px / hi52 - 1) * 100)).toFixed(1) : "0.0"}%</span></div>
        <div class="sd-range-vals num"><span>${lo52.toFixed(2)}</span><span>${hi52.toFixed(2)}</span></div>
        <div class="sd-range-track">
          <div class="sd-range-fill" style="left:0;width:${w52Pos.toFixed(1)}%;background:#3b82f6;"></div>
          <div class="sd-range-ptr" style="left:${w52Pos.toFixed(1)}%;"></div>
        </div>
      </div>

      <!-- Breaking Announcement Purple Card -->
      <div class="sd-news-card" id="sd-news-jump">
        <div class="sd-news-tag">📢 公司公告与事件 · ${esc(news.report_date || "")}</div>
        <div class="sd-news-title">${esc(news.title || `${ov.name} 最新经营动态与机构调研公告`)}</div>
        <div class="sd-news-more">查看全部公告与新闻流 ›</div>
      </div>

      <!-- Key Stats with Expand Toggle (044607.png) -->
      <div class="sd-sec-block">
        <div class="sd-sec-hdr"><span class="sd-sec-title">关键统计</span></div>
        <div class="sd-kv-row"><span>下一份财报</span><span class="num">${esc(ks.next_earnings || "--")}</span></div>
        <div class="sd-kv-row"><span>总市值</span><span class="num">${C().fmtYi(ks.market_cap_yi)}</span></div>
        <div class="sd-kv-row"><span>股息收益率 (指示)</span><span class="num">${C().fmtNum(ks.div_yield_ttm)}%</span></div>
        <div class="sd-kv-row">
          <span>市盈率 (PE)</span>
          <span class="num pe-hover-trigger" tabindex="0" data-pe-name="${esc(ov.name || ov.code)}" data-pe-dyn="${Number(ks.pe_dynamic || (ks.pe_ttm ? ks.pe_ttm * 0.915 : 0)).toFixed(2)}" data-pe-static="${Number(ks.pe_static || (ks.pe_ttm ? ks.pe_ttm * 1.075 : 0)).toFixed(2)}" data-pe-ttm="${Number(ks.pe_ttm || 0).toFixed(2)}">${C().fmtNum(ks.pe_ttm)}</span>
        </div>
        <div id="sd-extra-stats" class="${sdUiState.statsExpanded ? "" : "hidden"}">
          <div class="sd-kv-row"><span>基本每股收益 (TTM)</span><span class="num">${C().fmtNum(ks.basic_eps_ttm)} CNY</span></div>
          <div class="sd-kv-row"><span>自由流通股</span><span class="num">${C().fmtNum(ks.float_shares_yi)} 亿股</span></div>
          <div class="sd-kv-row"><span>Beta 系数 (1年)</span><span class="num">${C().fmtNum(ks.beta_1y)}</span></div>
        </div>
        <div class="sd-pill-center">
          <button class="sd-more-pill" id="sd-toggle-stats">${sdUiState.statsExpanded ? "⌃ 收起统计项" : "⌄ 展开更多"}</button>
        </div>
      </div>

      <!-- EPS Actual vs Estimate Mini Dot Chart -->
      <div class="sd-sec-block">
        <div class="sd-sec-hdr"><span class="sd-sec-title">每股收益 (EPS)</span></div>
        <div id="sd-eps-chart"></div>
        <div class="sd-pill-center">
          <button class="sd-more-pill" data-open-fin="earnings">更多信息</button>
        </div>
      </div>

      <!-- Dividends Donut & Rows -->
      <div class="sd-sec-block">
        <div class="sd-sec-hdr"><span class="sd-sec-title">股利</span></div>
        <div style="display:flex;justify-content:center;margin:6px 0 10px;" id="sd-div-donut"></div>
        <div class="sd-kv-row"><span>股息支付率 (TTM)</span><span class="num">${C().fmtNum(ov.dividend_mini?.payout_ttm)}%</span></div>
        <div class="sd-kv-row"><span>上次除权日</span><span class="num">${esc(ov.dividend_mini?.last_ex_date || "--")}</span></div>
        <div class="sd-kv-row"><span>上次每股派息</span><span class="num">${C().fmtNum(ov.dividend_mini?.last_amount)} CNY</span></div>
        <div class="sd-kv-row"><span>股息收益率 (TTM)</span><span class="num">${C().fmtNum(ov.dividend_mini?.yield_ttm)}%</span></div>
        <div class="sd-pill-center">
          <button class="sd-more-pill" data-open-fin="dividends">更多信息</button>
        </div>
      </div>

      <!-- Interactive Financial Statement Switcher (045019, 045031, 045057) -->
      <div class="sd-sec-block">
        <div class="sd-sec-hdr">
          <select id="sd-stmt-sel" class="sd-stmt-select">
            <option value="income" ${sdUiState.stmtType === "income" ? "selected" : ""}>损益表</option>
            <option value="balance" ${sdUiState.stmtType === "balance" ? "selected" : ""}>资产负债表</option>
            <option value="cashflow" ${sdUiState.stmtType === "cashflow" ? "selected" : ""}>现金流</option>
          </select>
          <div class="sd-period-tabs">
            <button class="sd-p-btn ${sdUiState.stmtPeriod === "annual" ? "active" : ""}" data-sdp="annual">年度</button>
            <button class="sd-p-btn ${sdUiState.stmtPeriod === "quarterly" ? "active" : ""}" data-sdp="quarterly">季度</button>
          </div>
        </div>
        <div id="sd-stmt-chart"></div>
        <div class="sd-pill-center">
          <button class="sd-more-pill" data-open-fin="statements">更多财务数据</button>
        </div>
      </div>

      <!-- Performance 6-Tile Grid (044338.png) -->
      <div class="sd-sec-block">
        <div class="sd-sec-hdr"><span class="sd-sec-title">表现</span></div>
        <div class="sd-perf-grid">
          ${(ov.performance || [])
            .map((t) => {
              const p = Number(t.pct || 0);
              return `<div class="sd-perf-tile ${p >= 0 ? "is-up" : "is-dn"}">
                <span class="sd-perf-val num ${p >= 0 ? "up" : "dn"}">${signPct(p)}</span>
                <span class="sd-perf-lbl">${esc(t.label)}</span>
              </div>`;
            })
            .join("")}
        </div>
      </div>

      <!-- Seasonality Mini Curves -->
      <div class="sd-sec-block">
        <div class="sd-sec-hdr"><span class="sd-sec-title">季节性</span></div>
        <div id="sd-season-chart"></div>
        <div class="sd-pill-center">
          <button class="sd-more-pill" id="sd-more-season">更多季节性</button>
        </div>
      </div>

      <!-- Technicals Gauge -->
      <div class="sd-sec-block">
        <div class="sd-sec-hdr"><span class="sd-sec-title">技术指标</span></div>
        <div id="sd-tech-gauge"></div>
        <div class="sd-pill-center">
          <button class="sd-more-pill" id="sd-more-tech">更多技术指标</button>
        </div>
      </div>

      <!-- Analyst Rating Gauge + 1Y Target Price -->
      <div class="sd-sec-block">
        <div class="sd-sec-hdr"><span class="sd-sec-title">分析师评级</span></div>
        <div id="sd-analyst-gauge"></div>
        <div class="sd-kv-row" style="margin-top:8px;">
          <span>1年一致目标价</span>
          <span class="num">${C().fmtNum(ov.analyst_gauge?.target_price)} <b class="${clsPct(ov.analyst_gauge?.upside_pct)}">(${signPct(ov.analyst_gauge?.upside_pct)})</b></span>
        </div>
        <div class="sd-pill-center">
          <button class="sd-more-pill" data-open-fin="estimates">查看预测</button>
        </div>
      </div>

      <!-- Bonds Mini List (044401.png) -->
      <div class="sd-sec-block">
        <div class="sd-sec-hdr"><span class="sd-sec-title">债券 (${(ov.bonds_mini || []).length})</span></div>
        ${(ov.bonds_mini || [])
          .map(
            (b) => `
          <div class="sd-kv-row" style="align-items:flex-start;">
            <div style="max-width:72%;">
              <div style="color:#e2e8f0;font-size:12px;font-weight:500;">${esc(b.title)}</div>
              <div class="muted" style="font-size:11px;">到期 ${esc(b.maturity)} · 评级 ${esc(b.rating_cn)}</div>
            </div>
            <span class="num" style="font-weight:700;color:#60a5fa;">${C().fmtNum(b.ytw_pct)}%</span>
          </div>`
          )
          .join("")}
        <div class="sd-pill-center">
          <button class="sd-more-pill" id="sd-more-bonds">更多债券</button>
        </div>
      </div>

      <!-- Options Mini Summary (044401.png) -->
      <div class="sd-sec-block">
        <div class="sd-sec-hdr"><span class="sd-sec-title">期权成交与持仓分布</span></div>
        <div id="sd-opt-chart"></div>
        <div class="sd-pill-center">
          <button class="sd-more-pill" id="sd-more-options">更多关于选择权</button>
        </div>
      </div>

      <!-- Industry Peers Quick Strip -->
      ${
        (ov.peers || []).length
          ? `<div class="sd-sec-block">
              <div class="sd-sec-hdr"><span class="sd-sec-title">同行业龙头对比</span></div>
              ${ov.peers
                .map(
                  (p) => `
                <div class="sd-kv-row sd-peer-item" data-code="${esc(p.code)}" style="cursor:pointer;">
                  <span><b class="num" style="color:#e2e8f0;">${esc(p.code.split(".")[0])}</b> ${esc(p.name)}</span>
                  <span class="num ${clsPct(p.pct)}">${C().fmtNum(p.last)} (${signPct(p.pct)})</span>
                </div>`
                )
                .join("")}
            </div>`
          : ""
      }
    `;

    // Render mini charts inside Stock Details
    if (ov.eps_mini) {
      C().renderDotChart(container.querySelector("#sd-eps-chart"), {
        height: 150,
        periods: ov.eps_mini.periods,
        reported: ov.eps_mini.reported,
        estimate: ov.eps_mini.estimate,
      });
    }

    if (ov.dividend_mini) {
      const po = Math.max(0, Number(ov.dividend_mini.payout_ttm || 0));
      const ret = Math.max(0, 100 - po);
      C().renderDonut(
        container.querySelector("#sd-div-donut"),
        [
          { label: "派息占比", value: po, color: "#14b8a6", display: `${po.toFixed(1)}%` },
          { label: "留存再投资", value: ret, color: "#363c4e", display: `${ret.toFixed(1)}%` },
        ],
        { size: 132, thickness: 16, centerText: `${C().fmtNum(ov.dividend_mini.yield_ttm)}%`, centerSub: "股息率" }
      );
    }

    const drawMiniStmt = () => {
      const box = container.querySelector("#sd-stmt-chart");
      const stmts = ov.statements_mini || {};
      const per = sdUiState.stmtPeriod;
      if (sdUiState.stmtType === "income" && stmts.income?.[per]) {
        const d = stmts.income[per];
        C().renderBarLineChart(box, {
          height: 185,
          periods: d.periods.slice(-5),
          barSeries: [
            { label: "营业收入", values: d.revenue.slice(-5), color: "#2962ff" },
            { label: "归母净利", values: d.net_income.slice(-5), color: "#26c6da" },
          ],
          lineSeries: { label: "净利率", values: d.net_margin.slice(-5), color: "#f97316", suffix: "%" },
          unit: "亿",
        });
      } else if (sdUiState.stmtType === "balance" && stmts.balance?.[per]) {
        const d = stmts.balance[per];
        C().renderBarLineChart(box, {
          height: 185,
          periods: d.periods.slice(-5),
          barSeries: [
            { label: "总资产", values: d.assets.slice(-5), color: "#2962ff" },
            { label: "总负债", values: d.liabilities.slice(-5), color: "#ec407a" },
          ],
          lineSeries: { label: "负债率", values: d.debt_to_assets.slice(-5), color: "#f97316", suffix: "%" },
          unit: "亿",
        });
      } else if (stmts.cashflow?.[per]) {
        const d = stmts.cashflow[per];
        const pds = d.periods.slice(-5);
        C().renderMultiLine(box, {
          height: 185,
          includeZero: true,
          suffix: "亿",
          decimals: 1,
          xLabels: pds,
          series: [
            { label: "经营", color: "#2962ff", dots: true, points: d.operating.slice(-5).map((y) => ({ y })) },
            { label: "投资", color: "#ab47bc", dots: true, points: d.investing.slice(-5).map((y) => ({ y })) },
            { label: "筹资", color: "#f59e0b", dots: true, points: d.financing.slice(-5).map((y) => ({ y })) },
          ],
        });
      }
    };
    drawMiniStmt();

    // Seasonality 3-year mini curves
    const sMini = ov.seasonality_mini || {};
    const sYears = Object.keys(sMini).sort().reverse();
    if (sYears.length) {
      const sColors = ["#2962ff", "#ec407a", "#f59e0b"];
      C().renderMultiLine(container.querySelector("#sd-season-chart"), {
        height: 165,
        includeZero: true,
        suffix: "%",
        decimals: 1,
        endTags: true,
        xLabels: ["1月", "5月", "9月", "12月"],
        series: sYears.map((yr, idx) => ({
          label: `${yr}年`,
          color: sColors[idx % sColors.length],
          points: (sMini[yr] || []).map((pt) => ({ xRatio: Math.min(1, pt.doy / 365), y: pt.pct })),
        })),
      });
    }

    if (ov.tech_gauge) {
      C().renderGauge(container.querySelector("#sd-tech-gauge"), {
        score: ov.tech_gauge.score,
        label: ov.tech_gauge.label,
        size: 184,
        compact: true,
      });
    }

    if (ov.analyst_gauge) {
      C().renderGauge(container.querySelector("#sd-analyst-gauge"), {
        score: ov.analyst_gauge.score,
        label: ov.analyst_gauge.label,
        analyst: true,
        size: 184,
        compact: true,
      });
    }

    if ((ov.options_mini || []).length) {
      const om = ov.options_mini;
      C().renderBarLineChart(container.querySelector("#sd-opt-chart"), {
        height: 165,
        periods: om.map((x) => x.label),
        barSeries: [
          { label: "看涨成交", values: om.map((x) => Math.round(x.call_vol / 100)), color: "#089981" },
          { label: "看跌成交", values: om.map((x) => Math.round(x.put_vol / 100)), color: "#f23645" },
        ],
        unit: "百张",
      });
    }

    // Bind interactive controls inside Stock Details
    const toggleStatsBtn = container.querySelector("#sd-toggle-stats");
    if (toggleStatsBtn) {
      toggleStatsBtn.onclick = () => {
        sdUiState.statsExpanded = !sdUiState.statsExpanded;
        const extra = container.querySelector("#sd-extra-stats");
        if (extra) extra.classList.toggle("hidden", !sdUiState.statsExpanded);
        toggleStatsBtn.textContent = sdUiState.statsExpanded ? "⌃ 收起统计项" : "⌄ 展开更多";
      };
    }

    const stmtSel = container.querySelector("#sd-stmt-sel");
    if (stmtSel) {
      stmtSel.onchange = () => {
        sdUiState.stmtType = stmtSel.value;
        drawMiniStmt();
      };
    }
    container.querySelectorAll("[data-sdp]").forEach((b) => {
      b.onclick = () => {
        sdUiState.stmtPeriod = b.dataset.sdp;
        container.querySelectorAll("[data-sdp]").forEach((x) => x.classList.toggle("active", x === b));
        drawMiniStmt();
      };
    });

    container.querySelectorAll("[data-open-fin]").forEach((b) => {
      b.onclick = () => callbacks.openSubPage && callbacks.openSubPage("financials", ov.code, b.dataset.openFin);
    });

    const bFin = container.querySelector("#sd-btn-fin");
    if (bFin) bFin.onclick = () => callbacks.openSubPage && callbacks.openSubPage("financials", ov.code, "overview");
    const bTech = container.querySelector("#sd-btn-tech");
    if (bTech) bTech.onclick = () => callbacks.openSubPage && callbacks.openSubPage("technicals", ov.code);
    const bMemo = container.querySelector("#sd-btn-memo");
    if (bMemo) bMemo.onclick = () => callbacks.openPane && callbacks.openPane("memo");

    const newsJump = container.querySelector("#sd-news-jump");
    if (newsJump) newsJump.onclick = () => callbacks.openSubPage && callbacks.openSubPage("news", ov.code);

    const bSeason = container.querySelector("#sd-more-season");
    if (bSeason) bSeason.onclick = () => callbacks.openSubPage && callbacks.openSubPage("seasonality", ov.code);
    const bMoreTech = container.querySelector("#sd-more-tech");
    if (bMoreTech) bMoreTech.onclick = () => callbacks.openSubPage && callbacks.openSubPage("technicals", ov.code);
    const bBonds = container.querySelector("#sd-more-bonds");
    if (bBonds) bBonds.onclick = () => callbacks.openSubPage && callbacks.openSubPage("bonds", ov.code);
    const bOpts = container.querySelector("#sd-more-options");
    if (bOpts) bOpts.onclick = () => callbacks.openSubPage && callbacks.openSubPage("options", ov.code);

    container.querySelectorAll(".sd-peer-item").forEach((el) => {
      el.onclick = () => callbacks.selectSymbol && callbacks.selectSymbol(el.dataset.code);
    });
    if (C().animateNumbers) C().animateNumbers(container, 360);
  }

  /* ========================================================================
     2. BROWSER NEW TAB HUB (新标签页 · 3-Tier Zero-Duplication Bento Architecture)
     ======================================================================== */
  const SPOTLIGHT_WORKSPACES = [
    {
      id: "portfolio",
      icon: "💼",
      title: "当前持仓",
      sub: "持仓市值盈亏与券商截图多模态同步",
      action: "进入持仓面板",
      accent: "#14b8a6",
      glow: "rgba(20, 184, 166, 0.16)",
      border: "rgba(20, 184, 166, 0.44)",
      iconBg: "rgba(20, 184, 166, 0.13)",
    },
    {
      id: "alert_studio",
      icon: "🧱",
      title: "报警积木",
      sub: "Scratch 自由画布多列并发监控规则",
      action: "打开积木画布",
      accent: "#f59e0b",
      glow: "rgba(245, 158, 11, 0.16)",
      border: "rgba(245, 158, 11, 0.44)",
      iconBg: "rgba(245, 158, 11, 0.13)",
    },
    {
      id: "view_editor",
      icon: "🧩",
      title: "视图编辑器",
      sub: "拖拽编排多图画布与四边停靠布局",
      action: "编排工作空间",
      accent: "#8b5cf6",
      glow: "rgba(139, 92, 246, 0.18)",
      border: "rgba(139, 92, 246, 0.46)",
      iconBg: "rgba(139, 92, 246, 0.14)",
    },
  ];

  const LAYOUT_CARDS = [
    { id: "single", title: "单图标准看盘", sub: "全屏高清K线 · AI框选 · 副图指标", badge: "1×1" },
    { id: "mtf", title: "01. 多周期共振分析", sub: "周线 / 日线 / 1小时 / 15分 四图同屏", badge: "2×2" },
    { id: "radar", title: "02. 全球市场雷达", sub: "标普 · 纳指 · 沪深300 · 恒科 · 美债 · 汇率", badge: "3×3" },
    { id: "focus_context", title: "03. 主视图与市场上下文", sub: "左侧个股主图 + 右侧宽基与行业龙头锚定", badge: "1+3" },
    { id: "sector_rotation", title: "04. 板块轮动全景", sub: "热力矩阵 + 领涨行业K线 + 相对强弱资金流", badge: "轮动" },
    { id: "quant_lab", title: "05. 量化实验室 Quant Lab", sub: "Pine策略编辑 · 买卖信号回测 · 净值回撤曲线", badge: "回测" },
  ];

  const HUB_APPS = [
    { type: "anomalies", title: "个股异动 · 实时雷达", icon: "⚡", tint: "#f97316" },
    { type: "screener", title: "筛选器 · 股票", icon: "🎯", tint: "#2962ff" },
    { type: "heatmap_stock", title: "热图 · 股票", icon: "🟥", tint: "#e11d48" },
    { type: "heatmap_etf", title: "热图 · ETF", icon: "🟩", tint: "#089981" },
    { type: "calendar", title: "日历 · 大事件与IPO", icon: "📅", tint: "#8b5cf6" },
    { type: "news", title: "新闻流 · 官方公告", icon: "📰", tint: "#ec4899" },
    { type: "yield_curve", title: "收益率曲线", icon: "📈", tint: "#f59e0b" },
    { type: "options", title: "期权 · T型链与波动率", icon: "⚡", tint: "#06b6d4" },
    { type: "market", title: "市场 · 情绪与板块", icon: "🧭", tint: "#6366f1" },
    { type: "settings", title: "系统设置中心", icon: "⚙️", tint: "#64748b" },
  ];

  async function renderNewTabHub(container, callbacks = {}) {
    let activeSec = callbacks.activeTab || "hub"; // "hub" | "portfolio" | "alerts" | "view_editor"
    let pfCount = 0;
    let ruleCount = (callbacks.getServerSnapshot?.()?.custom_alerts || []).length;

    const [pfRes, alRes] = await Promise.allSettled([
      apiGet("/api/portfolio"),
      apiGet("/api/custom-alerts"),
    ]);
    if (pfRes.status === "fulfilled" && pfRes.value) {
      pfCount = (pfRes.value.positions || []).length;
    }
    if (alRes.status === "fulfilled" && alRes.value) {
      ruleCount = (alRes.value.rules || []).length;
    }

    const SUB_TITLES = {
      portfolio: "💼 当前持仓",
      alerts: "🧱 报警积木",
      view_editor: "🧩 视图编辑器",
    };

    function badgeTextFor(spotId) {
      if (spotId === "portfolio") return `${pfCount} 只持仓`;
      if (spotId === "alert_studio") return `${ruleCount} 条规则`;
      return "自由定制";
    }

    function drawShell() {
      const isSub = activeSec === "portfolio" || activeSec === "alerts" || activeSec === "view_editor";
      container.innerHTML = `
        <div class="nt-shell">
          ${
            isSub
              ? `<div class="nt-sub-crumb">
                  <button type="button" class="nt-crumb-back" id="nt-crumb-back">← 返回新标签页</button>
                  <span class="nt-crumb-sep">/</span>
                  <span class="nt-crumb-title">${esc(SUB_TITLES[activeSec] || "")}</span>
                </div>`
              : ""
          }
          <div id="nt-tab-body" class="nt-tab-body" style="display:flex;flex-direction:column;"></div>
        </div>
      `;

      const backBtn = container.querySelector("#nt-crumb-back");
      if (backBtn) {
        backBtn.onclick = () => {
          activeSec = "hub";
          if (callbacks.onNewTabSection) callbacks.onNewTabSection("hub");
          drawShell();
        };
      }

      const bodyEl = container.querySelector("#nt-tab-body");
      if (activeSec === "portfolio") {
        renderPortfolioPage(bodyEl, {
          ...callbacks,
          embedded: true,
          onPortfolioCountChange: (cnt) => {
            pfCount = Math.max(0, Number(cnt) || 0);
          },
        });
        return;
      }
      if (activeSec === "alerts") {
        const renderAlerts = window.QTViews?.renderAlertStudioPage || renderAlertStudioPage;
        renderAlerts(bodyEl, callbacks);
        return;
      }
      if (activeSec === "view_editor") {
        renderViewEditorPage(bodyEl, { ...(callbacks.viewEditorCtx || {}), embedded: true });
        return;
      }

      bodyEl.innerHTML = `
        <div class="hub-scroll">
          <div class="newtab-top">
            <div class="newtab-hdr-row">
              <h1 class="newtab-h1">超级图表</h1>
              <div class="newtab-search-pill" id="nt-search-trigger" role="button" tabindex="0">
                <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="8" cy="8" r="5.3"/><path d="M12.2 12.2L16 16"/></svg>
                <span>搜索股票、ETF、指数或全球资产 (/)</span>
              </div>
            </div>

            <section class="nt-spotlight-section" aria-label="核心工作台">
              <div class="nt-section-hdr">
                <span class="nt-section-title"><span class="nt-section-dot"></span>核心工作台</span>
                <span class="nt-section-meta">高频交互引擎 · 独立工作流</span>
              </div>
              <div class="nt-spotlight-grid">
                ${SPOTLIGHT_WORKSPACES.map(
                  (sp) => `
                  <button type="button" class="nt-spot-card" data-spot="${sp.id}" style="--spot-accent:${sp.accent};--spot-glow:${sp.glow};--spot-border:${sp.border};--spot-icon-bg:${sp.iconBg};">
                    <div class="nt-spot-top">
                      <span class="nt-spot-icon">${sp.icon}</span>
                      <span class="nt-spot-badge num"><span class="nt-spot-badge-dot"></span>${esc(badgeTextFor(sp.id))}</span>
                    </div>
                    <div class="nt-spot-body">
                      <div class="nt-spot-title">${esc(sp.title)}</div>
                      <div class="nt-spot-sub">${esc(sp.sub)}</div>
                    </div>
                    <div class="nt-spot-foot">
                      <span>${esc(sp.action)}</span>
                      <span class="nt-spot-arrow" aria-hidden="true">→</span>
                    </div>
                  </button>`
                ).join("")}
              </div>
            </section>

            <div class="nt-section-hdr">
              <span class="nt-section-title">专业看盘布局</span>
              <span class="nt-section-meta num">${LAYOUT_CARDS.length} 种多图工作空间</span>
            </div>
            <div class="newtab-layouts-row">
              ${LAYOUT_CARDS.map(
                (l) => `
                <div class="nt-layout-card" data-layout="${l.id}">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <span style="font-size:14px;font-weight:700;color:var(--text-bright);">${esc(l.title)}</span>
                    <span class="mini-tag num">${esc(l.badge)}</span>
                  </div>
                  <div class="muted" style="font-size:12px;line-height:1.45;">${esc(l.sub)}</div>
                </div>`
              ).join("")}
            </div>
          </div>

          <div class="newtab-aurora-divider"></div>

          <div class="newtab-tools-section">
            <div class="nt-section-hdr">
              <span class="nt-section-title">投研与市场工具</span>
              <span class="nt-section-meta num">${HUB_APPS.length} 项专业模块</span>
            </div>
            <div class="newtab-grid-wrap">
              ${HUB_APPS.map(
                (app) => `
                <div class="nt-app-card" data-apptype="${app.type}">
                  <div class="nt-app-art" style="background:radial-gradient(circle at 50% 38%, ${app.tint}2b 0%, var(--bg-card) 78%);">
                    <div class="nt-app-icon-box" style="border-color:${app.tint}66;">
                      <span style="font-size:24px;">${app.icon}</span>
                    </div>
                  </div>
                  <div class="nt-app-lbl">${esc(app.title)}</div>
                </div>`
              ).join("")}
            </div>
          </div>
        </div>
      `;

      const st = bodyEl.querySelector("#nt-search-trigger");
      if (st && callbacks.openSearch) {
        st.onclick = () => callbacks.openSearch("open_chart");
        st.onkeydown = (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            callbacks.openSearch("open_chart");
          }
        };
      }

      bodyEl.querySelectorAll("[data-spot]").forEach((el) => {
        el.onclick = () => {
          const sp = el.dataset.spot;
          if (sp === "portfolio") {
            activeSec = "portfolio";
            if (callbacks.onNewTabSection) callbacks.onNewTabSection("portfolio");
            drawShell();
          } else if (sp === "alert_studio") {
            if (callbacks.openAlertStudio) callbacks.openAlertStudio(null);
            else if (callbacks.openSubPage) callbacks.openSubPage("alert_studio");
            else {
              activeSec = "alerts";
              if (callbacks.onNewTabSection) callbacks.onNewTabSection("alerts");
              drawShell();
            }
          } else if (sp === "view_editor") {
            if (callbacks.viewEditorCtx) {
              activeSec = "view_editor";
              if (callbacks.onNewTabSection) callbacks.onNewTabSection("view_editor");
              drawShell();
            } else if (callbacks.openViewEditor) {
              callbacks.openViewEditor(null);
            } else if (callbacks.openSubPage) {
              callbacks.openSubPage("view_editor");
            }
          }
        };
      });

      bodyEl.querySelectorAll("[data-layout]").forEach((el) => {
        el.onclick = () => callbacks.openLayout && callbacks.openLayout(el.dataset.layout);
      });

      bodyEl.querySelectorAll("[data-apptype]").forEach((el) => {
        el.onclick = () => {
          const tp = el.dataset.apptype;
          if (callbacks.openSubPage) callbacks.openSubPage(tp);
        };
      });

      // Interactive cursor-following spotlight glow on New Tab Hub cards
      bodyEl.querySelectorAll(".nt-spot-card, .nt-layout-card, .nt-app-card").forEach((card) => {
        card.addEventListener("mousemove", (e) => {
          const r = card.getBoundingClientRect();
          card.style.setProperty("--mx", `${(e.clientX - r.left).toFixed(1)}px`);
          card.style.setProperty("--my", `${(e.clientY - r.top).toFixed(1)}px`);
        });
      });
    }

    drawShell();
  }

  /* ========================================================================
     3. FULL 7-TAB FINANCIALS + SINGLE-METRIC DRILLDOWNS (044708..051005)
     ======================================================================== */
  const finCache = new Map();

  async function renderFinancialsPage(container, code, subTab = "overview", callbacks = {}) {
    container.innerHTML = `<div class="hub-scroll"><div class="subpage-wrap"><div class="muted">正在加载 ${esc(code)} 全维财务数据包...</div></div></div>`;
    let fin = finCache.get(code);
    if (!fin) {
      fin = await apiGet(`/api/financials?code=${encodeURIComponent(code)}`);
      finCache.set(code, fin);
    }

    const STMT_SUB_MAP = { income: "income", balance: "balance", cashflow: "cashflow" };
    const VALID_TABS = new Set(["overview", "statements", "statistics", "estimates", "dividends", "earnings", "segments"]);
    const initialTab = STMT_SUB_MAP[subTab]
      ? "statements"
      : VALID_TABS.has(subTab)
      ? subTab
      : "overview";

    const state = {
      tab: initialTab,
      drillKey: null, // pe_ttm | basic_eps | employees | div_yield
      stmtKind: STMT_SUB_MAP[subTab] || "income", // income | balance | cashflow
      stmtFreq: "annual", // annual | quarterly
      valFreq: "annual",
      profFreq: "annual",
      healthFreq: "annual",
      earnFreq: "quarterly",
      segKind: "by_source", // by_source | by_region
      selectedStmtRows: null,
      selectedStatRows: new Set(["pe", "pcf"]),
    };

    const PILLS = [
      ["overview", "概览"],
      ["statements", "报表"],
      ["statistics", "统计"],
      ["estimates", "预估"],
      ["dividends", "股息"],
      ["earnings", "收益"],
      ["segments", "细分"],
    ];

    function renderShell() {
      container.innerHTML = `
        <div class="hub-scroll">
          <div class="subpage-wrap">
            ${renderSubpageBanner(fin.code, fin.name, fin.exchange, `${fin.industry} · ${fin.sub_industry}`, "财务指标", callbacks)}
            <div class="tv-pill-nav" id="fin-pills">
              ${PILLS.map(
                ([k, lbl]) => `<button class="tv-pill ${state.tab === k && !state.drillKey ? "active" : ""}" data-ftab="${k}">${lbl}</button>`
              ).join("")}
            </div>
            <div id="fin-tab-body"></div>
          </div>
        </div>
      `;
      bindBannerActions(container, fin.code, callbacks);
      container.querySelectorAll("[data-ftab]").forEach((b) => {
        b.onclick = () => {
          state.tab = b.dataset.ftab;
          state.drillKey = null;
          if (callbacks.onSubTabChange) callbacks.onSubTabChange(state.tab);
          renderShell();
        };
      });

      const body = container.querySelector("#fin-tab-body");
      body.style.animation = "none";
      void body.offsetWidth;
      body.style.animation = "qtFadeUp 0.26s cubic-bezier(0.16, 1, 0.3, 1) both";
      if (state.drillKey && fin.drilldowns?.[state.drillKey]) {
        renderDrilldown(body, fin.drilldowns[state.drillKey]);
      } else if (state.tab === "overview") {
        renderFinOverview(body);
      } else if (state.tab === "statements") {
        renderFinStatements(body);
      } else if (state.tab === "statistics") {
        renderFinStatistics(body);
      } else if (state.tab === "estimates") {
        renderFinEstimates(body);
      } else if (state.tab === "dividends") {
        renderFinDividends(body);
      } else if (state.tab === "earnings") {
        renderFinEarnings(body);
      } else if (state.tab === "segments") {
        renderFinSegments(body);
      }
    }

    function renderDrilldown(box, d) {
      box.innerHTML = `
        <div style="margin-bottom:18px;">
          <button class="tv-btn ghost sm" id="fin-drill-back">← 返回财务概览</button>
        </div>
        <h2 style="margin:0 0 6px;font-size:22px;color:#fff;">${esc(fin.name)} · ${esc(d.title)}</h2>
        <p class="fin-sec-desc">历史多期演进趋势与同比变动明细（单位：${esc(d.unit)}）</p>
        <div id="fin-drill-chart" style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:16px;margin-bottom:22px;"></div>
        <div class="fin-matrix-wrap">
          <table class="fin-matrix">
            <thead>
              <tr><th>报告期</th><th>指标数值 (${esc(d.unit)})</th><th>较上期变动</th><th>变动幅度 %</th></tr>
            </thead>
            <tbody>
              ${d.rows
                .map(
                  (r) => `
                <tr>
                  <td class="num" style="font-weight:600;">${esc(r.period)}</td>
                  <td class="num" style="font-weight:700;color:#fff;">${C().fmtNum(r.value)}</td>
                  <td class="num ${clsPct(r.change)}">${r.change > 0 ? "+" : ""}${C().fmtNum(r.change)}</td>
                  <td class="num ${clsPct(r.change_pct)}">${signPct(r.change_pct)}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      `;
      box.querySelector("#fin-drill-back").onclick = () => {
        state.drillKey = null;
        renderShell();
      };
      C().renderBarLineChart(box.querySelector("#fin-drill-chart"), {
        height: 260,
        periods: d.periods,
        barSeries: [{ label: d.title, values: d.values, color: "#2962ff" }],
        unit: d.unit === "CNY" ? "" : d.unit.replace("千人 (K)", "K"),
      });
    }

    function renderFinOverview(box) {
      const ov = fin.overview;
      const kf = ov.key_facts;
      const own = ov.ownership;
      box.innerHTML = `
        <div class="fin-facts-grid">
          <div class="fin-fact-item">
            <div class="fin-fact-lbl">总市值</div>
            <div class="fin-fact-val num">${C().fmtYi(kf.market_cap_yi)}</div>
          </div>
          <div class="fin-fact-item clickable" data-drill="div_yield">
            <div class="fin-fact-lbl">股息收益率 (TTM) ›</div>
            <div class="fin-fact-val num">${C().fmtNum(kf.div_yield_ttm)}%</div>
          </div>
          <div class="fin-fact-item clickable pe-hover-trigger" tabindex="0" data-drill="pe_ttm" data-pe-name="${esc(fin.name || code)}" data-pe-dyn="${Number(kf.pe_dynamic || (kf.pe_ttm ? kf.pe_ttm * 0.915 : 0)).toFixed(2)}" data-pe-static="${Number(kf.pe_static || (kf.pe_ttm ? kf.pe_ttm * 1.075 : 0)).toFixed(2)}" data-pe-ttm="${Number(kf.pe_ttm || 0).toFixed(2)}">
            <div class="fin-fact-lbl">市盈率 (PE) ›</div>
            <div class="fin-fact-val num">${C().fmtNum(kf.pe_ttm)}</div>
          </div>
          <div class="fin-fact-item clickable" data-drill="basic_eps">
            <div class="fin-fact-lbl">基本每股收益 (TTM) ›</div>
            <div class="fin-fact-val num">${C().fmtNum(kf.basic_eps_ttm)} CNY</div>
          </div>
          <div class="fin-fact-item">
            <div class="fin-fact-lbl">成立年份</div>
            <div class="fin-fact-val num">${esc(kf.founded)}</div>
          </div>
          <div class="fin-fact-item clickable" data-drill="employees">
            <div class="fin-fact-lbl">员工人数 ›</div>
            <div class="fin-fact-val num">${Number(kf.employees || 0).toLocaleString()} 人</div>
          </div>
          <div class="fin-fact-item">
            <div class="fin-fact-lbl">管理层代表</div>
            <div class="fin-fact-val" style="font-size:15px;">${esc(kf.ceo)}</div>
          </div>
          <div class="fin-fact-item">
            <div class="fin-fact-lbl">官方网址</div>
            <div class="fin-fact-val" style="font-size:14px;color:#60a5fa;">${esc(kf.website)}</div>
          </div>
        </div>

        <div style="background:#0c0f16;border:1px solid var(--border);border-radius:10px;padding:16px 18px;margin-bottom:26px;">
          <div style="font-size:13.5px;font-weight:600;color:#fff;margin-bottom:6px;">关于 ${esc(fin.name)}</div>
          <p style="margin:0 0 10px;color:#cbd5e1;font-size:13px;line-height:1.65;">${esc(ov.about)}</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${(ov.concepts || []).map((c) => `<span class="mini-tag">${esc(c)}</span>`).join("")}
          </div>
        </div>

        <div class="fin-2col">
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
            <div style="font-size:16px;font-weight:700;color:#fff;margin-bottom:4px;">所有权结构</div>
            <div class="fin-sec-desc">自由流通股与战略/限售/内部股东持仓结构（总股本 ${C().fmtNum(own.total_shares_yi)} 亿股）</div>
            <div style="display:flex;align-items:center;gap:26px;flex-wrap:wrap;">
              <div id="ov-own-donut"></div>
              <div style="flex:1;min-width:180px;">
                <div class="sd-kv-row"><span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#2962ff;margin-right:6px;"></i>自由流通股 (${own.float_pct}%)</span><span class="num">${own.float_shares_yi} 亿股</span></div>
                <div class="sd-kv-row"><span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#f59e0b;margin-right:6px;"></i>内部及限售股 (${own.insider_pct}%)</span><span class="num">${own.insider_shares_yi} 亿股</span></div>
              </div>
            </div>
          </div>

          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
            <div style="font-size:16px;font-weight:700;color:#fff;margin-bottom:4px;">资本结构 (企业价值 EV 瀑布图)</div>
            <div class="fin-sec-desc">市值 + 有息负债 - 现金及等价物 = 企业价值 EV（悬停查看精确构成）</div>
            <div id="ov-cap-wf"></div>
          </div>
        </div>

        <!-- Valuation Section -->
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:26px;">
          <div>
            <div class="fin-sec-h2" data-goto="statistics" style="margin:0;">估值比率 ›</div>
            <div class="fin-sec-desc" style="margin-top:4px;">市值与营收、净利润体量对比及历史 PE / PS 演进</div>
          </div>
          <div class="tv-seg-toggle">
            <button class="tv-seg-btn ${state.valFreq === "annual" ? "active" : ""}" data-valf="annual">年度</button>
            <button class="tv-seg-btn ${state.valFreq === "quarterly" ? "active" : ""}" data-valf="quarterly">季度</button>
          </div>
        </div>
        <div class="fin-2col" style="margin-top:10px;">
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;display:flex;align-items:center;gap:24px;">
            <div id="ov-val-donut"></div>
            <div style="flex:1;">
              <div class="sd-kv-row"><span>总市值</span><span class="num">${C().fmtYi(ov.valuation.market_cap_yi)}</span></div>
              <div class="sd-kv-row"><span>营业总收入 (TTM)</span><span class="num">${C().fmtYi(ov.valuation.revenue_yi)}</span></div>
              <div class="sd-kv-row"><span>归母净利润 (TTM)</span><span class="num">${C().fmtYi(ov.valuation.net_income_yi)}</span></div>
              <div class="sd-kv-row"><span>市净率 PB (MRQ)</span><span class="num">${C().fmtNum(ov.valuation.pb_mrq)}</span></div>
            </div>
          </div>
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;" id="ov-val-bars"></div>
        </div>

        <!-- Dividends & Earnings 2-Column Preview -->
        <div class="fin-2col">
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
            <div class="fin-sec-h2" data-goto="dividends" style="margin:0 0 4px;">股息与回报 ›</div>
            <div class="fin-sec-desc">历年每股派息 (DPS) 与股息收益率走势</div>
            <div id="ov-div-chart"></div>
          </div>
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
            <div class="fin-sec-h2" data-goto="earnings" style="margin:0 0 4px;">收益与一致预期 ›</div>
            <div class="fin-sec-desc">季度 EPS 公布值 vs 机构一致预估对比</div>
            <div id="ov-earn-chart"></div>
          </div>
        </div>

        <!-- Profitability + P&L Conversion Waterfall -->
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:26px;">
          <div>
            <div class="fin-sec-h2" data-goto="statements" style="margin:0;">盈利能力与损益转换 ›</div>
            <div class="fin-sec-desc" style="margin-top:4px;">营业收入、净利润走势与从营收向归母净利的瀑布拆解</div>
          </div>
          <div class="tv-seg-toggle">
            <button class="tv-seg-btn ${state.profFreq === "annual" ? "active" : ""}" data-proff="annual">年度</button>
            <button class="tv-seg-btn ${state.profFreq === "quarterly" ? "active" : ""}" data-proff="quarterly">季度</button>
          </div>
        </div>
        <div class="fin-2col" style="margin-top:10px;">
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;" id="ov-prof-bars"></div>
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
            <div style="font-size:13px;font-weight:600;color:#cbd5e1;margin-bottom:8px;">TTM 收入向净利润转换瀑布图 (亿元)</div>
            <div id="ov-prof-wf"></div>
          </div>
        </div>

        <!-- Financial Health -->
        <div class="fin-sec-h2" data-goto="statements">资产负债与财务健康 ›</div>
        <div class="fin-sec-desc">有息债务、自由现金流 (FCF) 与货币资金安全垫对比</div>
        <div class="fin-2col" style="margin-top:8px;">
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;" id="ov-health-bars"></div>
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;" id="ov-sl-bars"></div>
        </div>
      `;

      C().renderDonut(
        box.querySelector("#ov-own-donut"),
        [
          { label: "自由流通股", value: own.float_shares_yi, color: "#2962ff", display: `${own.float_shares_yi}亿股` },
          { label: "内部及限售股", value: own.insider_shares_yi, color: "#f59e0b", display: `${own.insider_shares_yi}亿股` },
        ],
        { size: 150, thickness: 18, centerText: `${own.float_pct}%`, centerSub: "流通比例" }
      );

      C().renderWaterfall(box.querySelector("#ov-cap-wf"), ov.capital_structure, { height: 195 });

      C().renderDonut(
        box.querySelector("#ov-val-donut"),
        [
          { label: "总市值", value: ov.valuation.market_cap_yi, color: "#2962ff", display: C().fmtYi(ov.valuation.market_cap_yi) },
          { label: "营业总收入", value: ov.valuation.revenue_yi, color: "#26c6da", display: C().fmtYi(ov.valuation.revenue_yi) },
          { label: "归母净利润", value: Math.max(0.1, ov.valuation.net_income_yi), color: "#fdd835", display: C().fmtYi(ov.valuation.net_income_yi) },
        ],
        { size: 146, thickness: 18, centerText: `${ov.valuation.pe_ttm}x`, centerSub: "PE (TTM)" }
      );

      const vd = ov.valuation[state.valFreq];
      C().renderBarLineChart(box.querySelector("#ov-val-bars"), {
        height: 195,
        periods: vd.periods,
        barSeries: [{ label: "市盈率 PE", values: vd.pe, color: "#2962ff" }],
        lineSeries: { label: "市销率 PS", values: vd.ps, color: "#f97316", suffix: "x" },
        unit: "x",
      });

      C().renderBarLineChart(box.querySelector("#ov-div-chart"), {
        height: 195,
        periods: fin.dividends.years,
        barSeries: [{ label: "每股股息 DPS", values: fin.dividends.dps_series, color: "#14b8a6" }],
        lineSeries: { label: "股息率", values: fin.dividends.yield_series, color: "#f59e0b", suffix: "%" },
        unit: "",
      });

      C().renderDotChart(box.querySelector("#ov-earn-chart"), {
        height: 195,
        periods: fin.earnings.quarterly.periods.slice(0, 6),
        reported: fin.earnings.quarterly.eps_reported.slice(0, 6),
        estimate: fin.earnings.quarterly.eps_estimate.slice(0, 6),
      });

      const pd = ov.profitability[state.profFreq];
      C().renderBarLineChart(box.querySelector("#ov-prof-bars"), {
        height: 210,
        periods: pd.periods,
        barSeries: [
          { label: "营业收入", values: pd.revenue, color: "#2962ff" },
          { label: "归母净利", values: pd.net_income, color: "#26c6da" },
        ],
        lineSeries: { label: "销售净利率", values: pd.net_margin, color: "#f97316", suffix: "%" },
        unit: "亿",
      });

      C().renderWaterfall(box.querySelector("#ov-prof-wf"), ov.profitability.waterfall, { height: 210 });

      const hd = ov.financial_health.annual;
      C().renderBarLineChart(box.querySelector("#ov-health-bars"), {
        height: 205,
        periods: hd.periods,
        barSeries: [
          { label: "货币资金", values: hd.cash, color: "#26a69a" },
          { label: "有息债务", values: hd.debt, color: "#ef5350" },
          { label: "自由现金流 FCF", values: hd.fcf, color: "#2962ff" },
        ],
        unit: "亿",
      });

      const sl = ov.financial_health.short_long;
      C().renderBarLineChart(box.querySelector("#ov-sl-bars"), {
        height: 205,
        periods: ["短期结构 (<1年)", "长期结构 (>1年)"],
        barSeries: [
          { label: "资产", values: [sl.short_assets, sl.long_assets], color: "#2962ff" },
          { label: "负债", values: [sl.short_liabilities, sl.long_liabilities], color: "#ec407a" },
        ],
        unit: "亿",
      });

      box.querySelectorAll("[data-drill]").forEach((el) => {
        el.onclick = () => {
          state.drillKey = el.dataset.drill;
          renderShell();
        };
      });
      box.querySelectorAll("[data-goto]").forEach((el) => {
        el.onclick = () => {
          state.tab = el.dataset.goto;
          renderShell();
        };
      });
      box.querySelectorAll("[data-valf]").forEach((b) => {
        b.onclick = () => {
          state.valFreq = b.dataset.valf;
          renderFinOverview(box);
        };
      });
      box.querySelectorAll("[data-proff]").forEach((b) => {
        b.onclick = () => {
          state.profFreq = b.dataset.proff;
          renderFinOverview(box);
        };
      });
    }

    /* Sub-Tab 2: Statements (报表: 损益表 / 资产负债表 / 现金流 - Click rows to plot! 050433) */
    function renderFinStatements(box) {
      const ds = fin.statements[state.stmtKind][state.stmtFreq];
      if (!state.selectedStmtRows) {
        state.selectedStmtRows = new Set(ds.rows.filter((r) => r.plot_default).map((r) => r.id));
      }
      const validIds = new Set(ds.rows.map((r) => r.id));
      let activeRows = ds.rows.filter((r) => state.selectedStmtRows.has(r.id) && validIds.has(r.id));
      if (!activeRows.length) {
        activeRows = ds.rows.filter((r) => r.plot_default);
        state.selectedStmtRows = new Set(activeRows.map((r) => r.id));
      }

      box.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px;">
          <div style="display:flex;gap:8px;">
            <button class="tv-pill ${state.stmtKind === "income" ? "active" : ""}" data-sk="income">损益表</button>
            <button class="tv-pill ${state.stmtKind === "balance" ? "active" : ""}" data-sk="balance">资产负债表</button>
            <button class="tv-pill ${state.stmtKind === "cashflow" ? "active" : ""}" data-sk="cashflow">现金流量表</button>
          </div>
          <div style="display:flex;align-items:center;gap:12px;">
            <span class="muted" style="font-size:12px;">💡 点击下方任意科目行即可在图表中叠加/取消对比 · 单位：亿元 CNY</span>
            <div class="tv-seg-toggle">
              <button class="tv-seg-btn ${state.stmtFreq === "annual" ? "active" : ""}" data-sf="annual">年度</button>
              <button class="tv-seg-btn ${state.stmtFreq === "quarterly" ? "active" : ""}" data-sf="quarterly">季度</button>
            </div>
          </div>
        </div>

        <div id="stmt-top-chart" style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;margin-bottom:18px;"></div>

        <div class="fin-matrix-wrap">
          <table class="fin-matrix">
            <thead>
              <tr>
                <th>会计科目 (亿元)</th>
                ${ds.periods.map((p, i) => `<th><div>${esc(p)}</div><div class="muted" style="font-size:10.5px;">${esc(ds.sub_dates?.[i] || "")}</div></th>`).join("")}
                <th>TTM / 最新</th>
              </tr>
            </thead>
            <tbody>
              ${ds.rows
                .map((r) => {
                  const sel = state.selectedStmtRows.has(r.id);
                  const unitSuffix = r.id.includes("eps") ? "" : "";
                  return `<tr class="interactive-row ${sel ? "selected-row" : ""}" data-rowid="${r.id}" style="--row-color:${r.color};">
                    <td style="padding-left:${12 + (r.indent || 0) * 18}px;font-weight:${r.indent ? 400 : 600};">
                      <span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${sel ? r.color : "#2c3244"};margin-right:8px;"></span>
                      ${esc(r.label)}
                    </td>
                    ${r.values
                      .map((v, vi) => {
                        const yoy = r.yoy?.[vi];
                        return `<td class="num">
                          <span style="color:#fff;font-weight:500;">${C().fmtNum(v)}${unitSuffix}</span>
                          ${yoy != null ? `<span class="fin-yoy ${clsPct(yoy)}">${signPct(yoy)}</span>` : `<span class="fin-yoy muted">—</span>`}
                        </td>`;
                      })
                      .join("")}
                    <td class="num" style="font-weight:700;color:#fff;">${r.ttm != null ? C().fmtNum(r.ttm) : "—"}</td>
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      `;

      C().renderBarLineChart(box.querySelector("#stmt-top-chart"), {
        height: 250,
        periods: ds.periods,
        barSeries: activeRows.map((r) => ({ label: r.label, values: r.values, color: r.color })),
        unit: activeRows.every((r) => r.id.includes("eps")) ? "" : "亿",
      });

      box.querySelectorAll("[data-sk]").forEach((b) => {
        b.onclick = () => {
          state.stmtKind = b.dataset.sk;
          state.selectedStmtRows = null;
          renderFinStatements(box);
        };
      });
      box.querySelectorAll("[data-sf]").forEach((b) => {
        b.onclick = () => {
          state.stmtFreq = b.dataset.sf;
          renderFinStatements(box);
        };
      });
      box.querySelectorAll("[data-rowid]").forEach((tr) => {
        tr.onclick = () => {
          const id = tr.dataset.rowid;
          if (state.selectedStmtRows.has(id) && state.selectedStmtRows.size > 1) {
            state.selectedStmtRows.delete(id);
          } else {
            state.selectedStmtRows.add(id);
          }
          renderFinStatements(box);
        };
      });
    }

    /* Sub-Tab 3: Valuation & Statistics (统计: 6 sections - Click rows to plot! 050202..050227) */
    function renderFinStatistics(box) {
      const st = fin.statistics;
      const allRows = [];
      st.sections.forEach((sec) => sec.rows.forEach((r) => allRows.push(r)));
      const palette = ["#2962ff", "#26c6da", "#f97316", "#ab47bc", "#fdd835", "#26a69a"];
      const plotted = allRows.filter((r) => state.selectedStatRows.has(r.id));

      box.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <div class="fin-sec-desc" style="margin:0;">点击任意估值、盈利、偿债或每股指标行，即可在上方趋势图中对比历年走势</div>
          <span class="mini-tag">共 ${allRows.length} 项核心财务比率</span>
        </div>
        <div id="stat-top-chart" style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;margin-bottom:20px;"></div>
        <div class="fin-matrix-wrap">
          <table class="fin-matrix">
            <thead>
              <tr>
                <th>统计与比率指标</th>
                ${st.periods.map((p) => `<th>${esc(p)}</th>`).join("")}
                <th>当前 / TTM</th>
              </tr>
            </thead>
            <tbody>
              ${st.sections
                .map(
                  (sec) => `
                  <tr>
                    <td colspan="${st.periods.length + 2}" style="background:#10141f;color:#93c5fd;font-weight:700;font-size:13px;padding:8px 12px;">${esc(sec.title)}</td>
                  </tr>
                  ${sec.rows
                    .map((r, idx) => {
                      const sel = state.selectedStatRows.has(r.id);
                      const col = r.color || palette[idx % palette.length];
                      return `<tr class="interactive-row ${sel ? "selected-row" : ""}" data-statid="${r.id}" style="--row-color:${col};">
                        <td>
                          <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${sel ? col : "#2c3244"};margin-right:8px;"></span>
                          ${esc(r.label)}
                        </td>
                        ${r.values.map((v) => `<td class="num">${C().fmtNum(v)}</td>`).join("")}
                        <td class="num" style="font-weight:700;color:#fff;">${C().fmtNum(r.current)}</td>
                      </tr>`;
                    })
                    .join("")}`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      `;

      C().renderMultiLine(box.querySelector("#stat-top-chart"), {
        height: 235,
        xLabels: st.periods,
        endTags: true,
        series: (plotted.length ? plotted : allRows.slice(0, 1)).map((r, i) => ({
          label: r.label,
          color: r.color || palette[i % palette.length],
          dots: true,
          points: r.values.map((y) => ({ y })),
        })),
      });

      box.querySelectorAll("[data-statid]").forEach((tr) => {
        tr.onclick = () => {
          const id = tr.dataset.statid;
          if (state.selectedStatRows.has(id) && state.selectedStatRows.size > 1) {
            state.selectedStatRows.delete(id);
          } else {
            state.selectedStatRows.add(id);
          }
          renderFinStatistics(box);
        };
      });
    }

    /* Sub-Tab 4: Consensus Estimates (预估) */
    function renderFinEstimates(box) {
      const an = fin.earnings.analyst;
      const ann = fin.earnings.annual;
      box.innerHTML = `
        <div class="fin-2col" style="margin-top:4px;">
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:20px;display:flex;align-items:center;justify-content:space-around;flex-wrap:wrap;gap:16px;">
            <div id="est-gauge"></div>
            <div style="min-width:190px;">
              <div style="font-size:14px;font-weight:700;color:#fff;margin-bottom:8px;">卖方机构评级分布</div>
              <div class="sd-kv-row"><span>买入 / 强力推荐</span><span class="num up">${an.buy} 家</span></div>
              <div class="sd-kv-row"><span>持有 / 中性</span><span class="num">${an.hold} 家</span></div>
              <div class="sd-kv-row"><span>减持 / 卖出</span><span class="num dn">${an.sell} 家</span></div>
            </div>
          </div>

          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:20px;">
            <div style="font-size:15px;font-weight:700;color:#fff;margin-bottom:8px;">12个月一致目标价预测区间</div>
            <div style="display:flex;align-items:baseline;gap:12px;margin-bottom:14px;">
              <span class="num" style="font-size:30px;font-weight:700;color:#fff;">${C().fmtNum(an.target_price)} CNY</span>
              <span class="num ${clsPct(an.upside_pct)}" style="font-size:15px;font-weight:700;">潜在空间 ${signPct(an.upside_pct)}</span>
            </div>
            <div class="sd-kv-row"><span>当前最新价</span><span class="num">${C().fmtNum(fin.price)} CNY</span></div>
            <div class="sd-kv-row"><span>机构最高目标价</span><span class="num up">${C().fmtNum(an.target_high)} CNY</span></div>
            <div class="sd-kv-row"><span>机构最低保守价</span><span class="num dn">${C().fmtNum(an.target_low)} CNY</span></div>
          </div>
        </div>

        <div class="fin-2col">
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
            <div style="font-size:15px;font-weight:700;color:#fff;margin-bottom:4px;">年度营业收入一致预期 (2024–2029E)</div>
            <div class="fin-sec-desc">斜纹阴影区为卖方一致预测区间 (单位：亿元)</div>
            <div id="est-rev-chart"></div>
          </div>
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
            <div style="font-size:15px;font-weight:700;color:#fff;margin-bottom:4px;">年度每股收益 EPS 一致预期 (2024–2029E)</div>
            <div class="fin-sec-desc">斜纹阴影区为卖方一致预测区间 (单位：CNY)</div>
            <div id="est-eps-chart"></div>
          </div>
        </div>
      `;

      C().renderGauge(box.querySelector("#est-gauge"), { score: an.score, label: an.label, analyst: true, size: 210 });
      C().renderBarLineChart(box.querySelector("#est-rev-chart"), {
        height: 230,
        periods: ann.periods,
        forecastFromIdx: ann.forecast_from_idx,
        barSeries: [
          { label: "实际营收", values: ann.rev_reported, color: "#2962ff" },
          { label: "一致预估", values: ann.rev_estimate, color: "#60a5fa" },
        ],
        unit: "亿",
      });
      C().renderBarLineChart(box.querySelector("#est-eps-chart"), {
        height: 230,
        periods: ann.periods,
        forecastFromIdx: ann.forecast_from_idx,
        barSeries: [
          { label: "实际 EPS", values: ann.eps_reported, color: "#14b8a6" },
          { label: "预估 EPS", values: ann.eps_estimate, color: "#64748b" },
        ],
        unit: "",
      });
    }

    /* Sub-Tab 5: Dividends (股息: 044801 & 050818) */
    function renderFinDividends(box) {
      const dv = fin.dividends;
      box.innerHTML = `
        <div class="fin-facts-grid">
          <div class="fin-fact-item"><div class="fin-fact-lbl">最近除权除息日</div><div class="fin-fact-val num">${esc(dv.last_ex_date)}</div></div>
          <div class="fin-fact-item"><div class="fin-fact-lbl">年度每股派息 (DPS)</div><div class="fin-fact-val num">${C().fmtNum(dv.annual_dps)} CNY</div></div>
          <div class="fin-fact-item"><div class="fin-fact-lbl">股息收益率 (TTM)</div><div class="fin-fact-val num">${C().fmtNum(dv.yield_ttm)}%</div></div>
          <div class="fin-fact-item"><div class="fin-fact-lbl">股息支付率 (TTM)</div><div class="fin-fact-val num">${C().fmtNum(dv.payout_ttm)}%</div></div>
        </div>

        <div class="fin-2col">
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
            <div style="font-size:15px;font-weight:700;color:#fff;margin-bottom:4px;">历年每股股息与股息收益率</div>
            <div id="div-hist-chart"></div>
          </div>
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;display:flex;align-items:center;justify-content:space-around;gap:20px;">
            <div id="div-payout-donut"></div>
            <div>
              <div style="font-size:15px;font-weight:700;color:#fff;margin-bottom:8px;">利润分配与留存稳健度</div>
              <div class="sd-kv-row" style="gap:20px;"><span>现金分红比例</span><span class="num" style="color:#14b8a6;">${C().fmtNum(dv.payout_ttm)}%</span></div>
              <div class="sd-kv-row" style="gap:20px;"><span>留存内生增长</span><span class="num">${C().fmtNum(dv.retained_ttm)}%</span></div>
            </div>
          </div>
        </div>

        <h3 style="font-size:16px;color:#fff;margin:24px 0 8px;">历史分红派息实施明细</h3>
        <div class="fin-matrix-wrap">
          <table class="fin-matrix">
            <thead>
              <tr><th>除权除息日</th><th>股权登记日</th><th>现金派息日</th><th>分红类型</th><th>每股税前现金股利</th></tr>
            </thead>
            <tbody>
              ${
                (dv.history || []).length
                  ? dv.history
                      .map(
                        (h) => `
                    <tr>
                      <td class="num">${esc(h.ex_date)}</td>
                      <td class="num muted">${esc(h.record_date)}</td>
                      <td class="num">${esc(h.pay_date)}</td>
                      <td><span class="mini-tag">${esc(h.frequency)}</span></td>
                      <td class="num" style="font-weight:700;color:#14b8a6;">${C().fmtNum(h.amount, 3)} CNY</td>
                    </tr>`
                      )
                      .join("")
                  : `<tr><td colspan="5" class="muted" style="text-align:center;">暂无现金分红记录</td></tr>`
              }
            </tbody>
          </table>
        </div>
      `;

      C().renderBarLineChart(box.querySelector("#div-hist-chart"), {
        height: 220,
        periods: dv.years,
        barSeries: [{ label: "每股派息 DPS (CNY)", values: dv.dps_series, color: "#14b8a6" }],
        lineSeries: { label: "股息率 %", values: dv.yield_series, color: "#f59e0b", suffix: "%" },
        unit: "",
      });

      C().renderDonut(
        box.querySelector("#div-payout-donut"),
        [
          { label: "派息比例", value: dv.payout_ttm, color: "#14b8a6", display: `${dv.payout_ttm}%` },
          { label: "留存比例", value: dv.retained_ttm, color: "#334155", display: `${dv.retained_ttm}%` },
        ],
        { size: 156, thickness: 19, centerText: `${dv.payout_ttm}%`, centerSub: "派息率" }
      );
    }

    /* Sub-Tab 6: Earnings & Surprises (收益: 044708 & 050745) */
    function renderFinEarnings(box) {
      const er = fin.earnings;
      const ds = er[state.earnFreq];
      box.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;background:#0c0f17;border:1px solid var(--border);border-radius:10px;padding:16px 20px;margin-bottom:22px;flex-wrap:wrap;gap:14px;">
          <div>
            <div class="muted" style="font-size:12px;">下一份定期财报披露窗口 (${esc(er.next_period)})</div>
            <div style="font-size:18px;font-weight:700;color:#fff;margin-top:2px;">${esc(er.next_report_date)} <span class="mini-tag" style="margin-left:6px;">${er.next_days} 天后</span></div>
          </div>
          <div style="display:flex;gap:28px;">
            <div><div class="muted" style="font-size:11.5px;">下期一致预估 EPS</div><div class="num" style="font-size:17px;font-weight:700;color:#14b8a6;">${C().fmtNum(er.eps_estimate)} CNY</div></div>
            <div><div class="muted" style="font-size:11.5px;">下期一致预估营收</div><div class="num" style="font-size:17px;font-weight:700;color:#60a5fa;">${C().fmtYi(er.rev_estimate_yi)}</div></div>
          </div>
          <div class="tv-seg-toggle">
            <button class="tv-seg-btn ${state.earnFreq === "quarterly" ? "active" : ""}" data-ef="quarterly">季度</button>
            <button class="tv-seg-btn ${state.earnFreq === "annual" ? "active" : ""}" data-ef="annual">年度</button>
          </div>
        </div>

        <div class="fin-2col">
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
            <div style="font-size:15px;font-weight:700;color:#fff;margin-bottom:4px;">每股收益 (EPS) 实际公布 vs 预估</div>
            <div class="fin-sec-desc">斜纹背景代表未来预测周期</div>
            <div id="earn-eps-bars"></div>
          </div>
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
            <div style="font-size:15px;font-weight:700;color:#fff;margin-bottom:4px;">营业收入 实际公布 vs 预估 (亿元)</div>
            <div class="fin-sec-desc">斜纹背景代表未来预测周期</div>
            <div id="earn-rev-bars"></div>
          </div>
        </div>

        <div class="fin-matrix-wrap">
          <table class="fin-matrix">
            <thead>
              <tr>
                <th>指标项目</th>
                ${ds.periods.map((p) => `<th>${esc(p)}</th>`).join("")}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="font-weight:600;">EPS 公布值 (CNY)</td>
                ${ds.eps_reported.map((v) => `<td class="num" style="color:#fff;font-weight:600;">${v != null ? C().fmtNum(v) : "—"}</td>`).join("")}
              </tr>
              <tr>
                <td>EPS 一致预估</td>
                ${ds.eps_estimate.map((v) => `<td class="num muted">${C().fmtNum(v)}</td>`).join("")}
              </tr>
              <tr>
                <td>EPS 超预期幅度 %</td>
                ${ds.eps_surprise_pct.map((v) => `<td class="num ${v != null ? clsPct(v) : "muted"}">${v != null ? signPct(v) : "预测期"}</td>`).join("")}
              </tr>
              <tr>
                <td style="font-weight:600;">营收公布值 (亿)</td>
                ${ds.rev_reported.map((v) => `<td class="num" style="color:#fff;font-weight:600;">${v != null ? C().fmtNum(v) : "—"}</td>`).join("")}
              </tr>
              <tr>
                <td>营收一致预估 (亿)</td>
                ${ds.rev_estimate.map((v) => `<td class="num muted">${C().fmtNum(v)}</td>`).join("")}
              </tr>
              <tr>
                <td>营收超预期幅度 %</td>
                ${ds.rev_surprise_pct.map((v) => `<td class="num ${v != null ? clsPct(v) : "muted"}">${v != null ? signPct(v) : "预测期"}</td>`).join("")}
              </tr>
            </tbody>
          </table>
        </div>
      `;

      C().renderBarLineChart(box.querySelector("#earn-eps-bars"), {
        height: 225,
        periods: ds.periods,
        forecastFromIdx: ds.forecast_from_idx,
        barSeries: [
          { label: "公布值", values: ds.eps_reported, color: "#14b8a6" },
          { label: "一致预估", values: ds.eps_estimate, color: "#475569" },
        ],
        unit: "",
      });

      C().renderBarLineChart(box.querySelector("#earn-rev-bars"), {
        height: 225,
        periods: ds.periods,
        forecastFromIdx: ds.forecast_from_idx,
        barSeries: [
          { label: "公布营收", values: ds.rev_reported, color: "#2962ff" },
          { label: "预估营收", values: ds.rev_estimate, color: "#475569" },
        ],
        unit: "亿",
      });

      box.querySelectorAll("[data-ef]").forEach((b) => {
        b.onclick = () => {
          state.earnFreq = b.dataset.ef;
          renderFinEarnings(box);
        };
      });
    }

    /* Sub-Tab 7: Revenue Breakdown / Segments (细分: 050547 & 050600) */
    function renderFinSegments(box) {
      const seg = fin.segments;
      const rows = seg[state.segKind] || [];
      box.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;">
          <div style="display:flex;gap:8px;">
            <button class="tv-pill ${state.segKind === "by_source" ? "active" : ""}" data-segk="by_source">按主营业务来源</button>
            <button class="tv-pill ${state.segKind === "by_region" ? "active" : ""}" data-segk="by_region">按地理区域分布</button>
          </div>
          <span class="muted" style="font-size:12px;">单位：亿元 CNY</span>
        </div>

        <div class="fin-2col">
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
            <div style="font-size:15px;font-weight:700;color:#fff;margin-bottom:8px;">历年主营收入构成堆叠图</div>
            <div id="seg-stack-chart"></div>
          </div>
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;display:flex;align-items:center;justify-content:space-around;flex-wrap:wrap;gap:20px;">
            <div id="seg-donut"></div>
            <div style="min-width:210px;">
              <div style="font-size:14px;font-weight:700;color:#fff;margin-bottom:8px;">最新报告期收入占比</div>
              ${rows
                .map(
                  (r) => `
                <div class="sd-kv-row" style="gap:16px;">
                  <span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${r.color};margin-right:6px;"></i>${esc(r.name)}</span>
                  <span class="num">${C().fmtYi(r.values[r.values.length - 1])} (${r.share_pct}%)</span>
                </div>`
                )
                .join("")}
            </div>
          </div>
        </div>

        <div class="fin-matrix-wrap">
          <table class="fin-matrix">
            <thead>
              <tr>
                <th>业务 / 区域分部名称</th>
                ${seg.years.map((y) => `<th>${esc(y)}</th>`).join("")}
                <th>最新占比</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map(
                  (r) => `
                <tr>
                  <td><i style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${r.color};margin-right:8px;"></i>${esc(r.name)}</td>
                  ${r.values.map((v) => `<td class="num">${C().fmtNum(v)}</td>`).join("")}
                  <td class="num" style="font-weight:700;color:#fff;">${r.share_pct}%</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      `;

      C().renderBarLineChart(box.querySelector("#seg-stack-chart"), {
        height: 235,
        periods: seg.years,
        stacked: true,
        barSeries: rows.map((r) => ({ label: r.name, values: r.values, color: r.color })),
        unit: "亿",
      });

      C().renderDonut(
        box.querySelector("#seg-donut"),
        rows.map((r) => ({
          label: r.name,
          value: r.values[r.values.length - 1],
          color: r.color,
          display: C().fmtYi(r.values[r.values.length - 1]),
        })),
        { size: 170, thickness: 22, centerText: "100%", centerSub: "营收构成" }
      );

      box.querySelectorAll("[data-segk]").forEach((b) => {
        b.onclick = () => {
          state.segKind = b.dataset.segk;
          renderFinSegments(box);
        };
      });
    }

    renderShell();
  }

  /* ========================================================================
     4. SEASONALITY PAGE (季节性: 051212 Line Curves & 051302 Monthly Heatmap)
     ======================================================================== */
  async function renderSeasonalityPage(container, code, callbacks = {}) {
    container.innerHTML = `<div class="hub-scroll"><div class="subpage-wrap"><div class="muted">正在计算 ${esc(code)} 多年季节性规律...</div></div></div>`;
    const data = await apiGet(`/api/seasonality?code=${encodeURIComponent(code)}`);
    let mode = "line"; // line | table
    let showAvg = true;

    function draw() {
      const years = Object.keys(data.curves || {}).sort().reverse();
      const colors = ["#2962ff", "#ec407a", "#f59e0b", "#10b981", "#a855f7", "#06b6d4"];

      container.innerHTML = `
        <div class="hub-scroll">
          <div class="subpage-wrap">
            ${renderSubpageBanner(data.code, data.name || data.code, "A股/指数", "历史日历效应与月度胜率统计", "季节性分析", callbacks)}
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;flex-wrap:wrap;gap:10px;">
              <div class="tv-seg-toggle">
                <button class="tv-seg-btn ${mode === "line" ? "active" : ""}" data-sm="line">📈 年度叠加曲线</button>
                <button class="tv-seg-btn ${mode === "table" ? "active" : ""}" data-sm="table">🗓️ 月度收益热力表</button>
              </div>
              <div style="display:flex;gap:10px;align-items:center;">
                <button class="tv-pill ${showAvg ? "active" : ""}" id="season-avg-btn">显示多年平均线</button>
              </div>
            </div>
            <div id="season-stage"></div>
          </div>
        </div>
      `;
      bindBannerActions(container, data.code, callbacks);

      const stage = container.querySelector("#season-stage");
      if (mode === "line") {
        stage.innerHTML = `<div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:20px;" id="season-big-chart"></div>`;
        const series = years.map((yr, idx) => ({
          label: `${yr}年`,
          color: colors[idx % colors.length],
          width: idx === 0 ? 2.6 : 1.7,
          points: (data.curves[yr] || []).map((p) => ({ xRatio: Math.min(1, p.doy / 365), y: p.pct })),
        }));
        if (showAvg && (data.avg_curve || []).length) {
          series.push({
            label: "多年均值",
            color: "#ffffff",
            width: 2.6,
            dashed: true,
            points: data.avg_curve.map((p) => ({ xRatio: Math.min(1, p.doy / 365), y: p.pct })),
          });
        }
        C().renderMultiLine(stage.querySelector("#season-big-chart"), {
          height: 410,
          includeZero: true,
          suffix: "%",
          decimals: 1,
          endTags: true,
          xLabels: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
          series,
        });
      } else {
        const isIntl = document.body.classList.contains("intl-polarity");
        const cellBg = (v) => {
          if (v == null) return "transparent";
          const a = Math.min(0.55, 0.1 + (Math.abs(v) / 14) * 0.45);
          if (v > 0) return isIntl ? `rgba(8,153,129,${a})` : `rgba(242,54,69,${a})`;
          if (v < 0) return isIntl ? `rgba(242,54,69,${a})` : `rgba(8,153,129,${a})`;
          return "transparent";
        };
        stage.innerHTML = `
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;overflow-x:auto;">
            <table class="season-table num">
              <thead>
                <tr>
                  <th>年份</th>
                  ${Array.from({ length: 12 }, (_, i) => `<th>${i + 1}月</th>`).join("")}
                  <th>全年累计</th>
                </tr>
              </thead>
              <tbody>
                ${(data.table || [])
                  .map(
                    (row) => `
                  <tr>
                    <td style="font-weight:700;color:#fff;">${row.year}</td>
                    ${row.months
                      .map((v) => `<td style="background:${cellBg(v)};color:#fff;">${v != null ? signPct(v) : "—"}</td>`)
                      .join("")}
                    <td style="font-weight:700;background:${cellBg(row.annual)};color:#fff;">${signPct(row.annual)}</td>
                  </tr>`
                  )
                  .join("")}
                <tr style="border-top:2px solid #2b3245;background:#111520;">
                  <td style="font-weight:700;color:#93c5fd;">平均</td>
                  ${(data.avg_row?.months || []).map((v) => `<td class="${clsPct(v)}" style="font-weight:700;">${signPct(v)}</td>`).join("")}
                  <td class="${clsPct(data.avg_row?.annual)}" style="font-weight:700;">${signPct(data.avg_row?.annual)}</td>
                </tr>
                <tr style="background:#0e121b;">
                  <td style="font-weight:600;color:#cbd5e1;">上涨 / 下跌</td>
                  ${(data.up_down_row?.months || [])
                    .map((u) => `<td><span class="up">▲${u.up}</span> / <span class="dn">▼${u.down}</span></td>`)
                    .join("")}
                  <td><span class="up">▲${data.up_down_row?.annual?.up || 0}</span> / <span class="dn">▼${data.up_down_row?.annual?.down || 0}</span></td>
                </tr>
              </tbody>
            </table>
          </div>
        `;
      }

      container.querySelectorAll("[data-sm]").forEach((b) => {
        b.onclick = () => {
          mode = b.dataset.sm;
          draw();
        };
      });
      const avgBtn = container.querySelector("#season-avg-btn");
      if (avgBtn) {
        avgBtn.onclick = () => {
          showAvg = !showAvg;
          draw();
        };
      }
    }
    draw();
  }

  /* ========================================================================
     5. TECHNICALS 26-INDICATOR & 3-GAUGE PAGE (技术指标: 051338 & 051350)
     ======================================================================== */
  async function renderTechnicalsPage(container, code, initialTf = "1D", callbacks = {}) {
    let curTf = initialTf || "1D";
    const TFS = [
      ["1m", "1分"],
      ["5m", "5分"],
      ["15m", "15分"],
      ["30m", "30分"],
      ["1h", "1小时"],
      ["2h", "2小时"],
      ["4h", "4小时"],
      ["1D", "1天"],
      ["1W", "1周"],
      ["1M", "1月"],
    ];

    async function loadAndDraw() {
      container.innerHTML = `<div class="hub-scroll"><div class="subpage-wrap"><div class="muted">正在计算 ${esc(code)} (${curTf}) 26 项量化技术指标...</div></div></div>`;
      const d = await apiGet(`/api/technicals?code=${encodeURIComponent(code)}&tf=${encodeURIComponent(curTf)}`);
      const g = d.gauges || {};

      const actionCls = (act) => (act === "买入" ? "color:#3b82f6;font-weight:700;" : act === "卖出" ? "color:#f23645;font-weight:700;" : "color:#9ca3af;");

      container.innerHTML = `
        <div class="hub-scroll">
          <div class="subpage-wrap">
            ${renderSubpageBanner(d.code, d.name, "A股/指数", `当前计算价格 ${C().fmtNum(d.price)}`, "技术指标仪表盘", callbacks)}

            <div class="tv-pill-nav">
              ${TFS.map(([k, lbl]) => `<button class="tv-pill ${curTf === k ? "active" : ""}" data-ttf="${k}">${lbl}</button>`).join("")}
            </div>

            <div class="tech-gauges-row">
              <div class="gauge-box">
                <div id="tg-osc"></div>
                <div class="gauge-counts num">
                  <div><div class="muted">卖出</div><b style="color:#f23645;">${g.oscillators?.sell || 0}</b></div>
                  <div><div class="muted">中立</div><b>${g.oscillators?.neutral || 0}</b></div>
                  <div><div class="muted">买入</div><b style="color:#3b82f6;">${g.oscillators?.buy || 0}</b></div>
                </div>
              </div>
              <div class="gauge-box">
                <div id="tg-sum"></div>
                <div class="gauge-counts num">
                  <div><div class="muted">卖出</div><b style="color:#f23645;">${g.summary?.sell || 0}</b></div>
                  <div><div class="muted">中立</div><b>${g.summary?.neutral || 0}</b></div>
                  <div><div class="muted">买入</div><b style="color:#3b82f6;">${g.summary?.buy || 0}</b></div>
                </div>
              </div>
              <div class="gauge-box">
                <div id="tg-ma"></div>
                <div class="gauge-counts num">
                  <div><div class="muted">卖出</div><b style="color:#f23645;">${g.ma?.sell || 0}</b></div>
                  <div><div class="muted">中立</div><b>${g.ma?.neutral || 0}</b></div>
                  <div><div class="muted">买入</div><b style="color:#3b82f6;">${g.ma?.buy || 0}</b></div>
                </div>
              </div>
            </div>

            <div class="fin-2col">
              <div>
                <h3 style="color:#fff;margin:0 0 10px;">震荡指标 Oscillators (11)</h3>
                <div class="fin-matrix-wrap" style="margin-top:0;">
                  <table class="fin-matrix">
                    <thead><tr><th>名称</th><th>数值</th><th>信号操作</th></tr></thead>
                    <tbody>
                      ${(d.oscillators || [])
                        .map(
                          (r) => `<tr><td>${esc(r.name)}</td><td class="num">${C().fmtNum(r.value)}</td><td style="${actionCls(r.action)}">${esc(r.action)}</td></tr>`
                        )
                        .join("")}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3 style="color:#fff;margin:0 0 10px;">移动平均线 Moving Averages (15)</h3>
                <div class="fin-matrix-wrap" style="margin-top:0;">
                  <table class="fin-matrix">
                    <thead><tr><th>名称</th><th>数值</th><th>信号操作</th></tr></thead>
                    <tbody>
                      ${(d.moving_averages || [])
                        .map(
                          (r) => `<tr><td>${esc(r.name)}</td><td class="num">${C().fmtNum(r.value)}</td><td style="${actionCls(r.action)}">${esc(r.action)}</td></tr>`
                        )
                        .join("")}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <h3 style="color:#fff;margin:28px 0 10px;">枢轴点支撑与阻力 Pivot Points</h3>
            <div class="fin-matrix-wrap" style="margin-top:0;">
              <table class="fin-matrix">
                <thead>
                  <tr><th>枢轴位</th><th>经典 Classic</th><th>斐波那契 Fibonacci</th><th>卡玛利亚 Camarilla</th><th>伍迪 Woodie</th><th>DM</th></tr>
                </thead>
                <tbody>
                  ${(d.pivots || [])
                    .map(
                      (p) => `<tr>
                        <td style="font-weight:700;color:${p.level === "P" ? "#f59e0b" : p.level.startsWith("R") ? "#ef4444" : "#10b981"};">${esc(p.level)}</td>
                        <td class="num">${p.classic != null ? C().fmtNum(p.classic) : "—"}</td>
                        <td class="num">${p.fibonacci != null ? C().fmtNum(p.fibonacci) : "—"}</td>
                        <td class="num">${p.camarilla != null ? C().fmtNum(p.camarilla) : "—"}</td>
                        <td class="num">${p.woodie != null ? C().fmtNum(p.woodie) : "—"}</td>
                        <td class="num">${p.dm != null ? C().fmtNum(p.dm) : "—"}</td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      bindBannerActions(container, d.code, callbacks);
      C().renderGauge(container.querySelector("#tg-osc"), { score: g.oscillators?.score, label: g.oscillators?.label, title: "震荡指标", size: 190 });
      C().renderGauge(container.querySelector("#tg-sum"), { score: g.summary?.score, label: g.summary?.label, title: "综合总结", size: 225 });
      C().renderGauge(container.querySelector("#tg-ma"), { score: g.ma?.score, label: g.ma?.label, title: "移动平均线", size: 190 });

      container.querySelectorAll("[data-ttf]").forEach((b) => {
        b.onclick = () => {
          curTf = b.dataset.ttf;
          loadAndDraw();
        };
      });
    }

    await loadAndDraw();
  }

  /* ========================================================================
     6. OPTIONS CENTER (期权: 链 051531 / 波动率 051544 / 成交量 051550)
     ======================================================================== */
  async function renderOptionsPage(container, code, callbacks = {}) {
    container.innerHTML = `<div class="hub-scroll"><div class="subpage-wrap"><div class="muted">正在构建 ${esc(code)} 期权定价链与波动率曲面...</div></div></div>`;
    const d = await apiGet(`/api/options?code=${encodeURIComponent(code)}`);
    let sub = "chain"; // chain | vol | heatmap
    let expDate = d.expiries?.[0]?.date || "";

    function draw() {
      const chain = d.chains?.[expDate] || [];
      const maxOi = Math.max(1, ...chain.flatMap((r) => [r.call.oi, r.put.oi]));

      container.innerHTML = `
        <div class="hub-scroll">
          <div class="subpage-wrap">
            ${renderSubpageBanner(d.code, d.name, "期权衍生品中心", `标的现价 ${d.spot_price} · 平值行权价 ${d.atm_strike}`, "期权链与波动率", callbacks)}

            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;flex-wrap:wrap;gap:10px;">
              <div style="display:flex;gap:8px;">
                <button class="tv-pill ${sub === "chain" ? "active" : ""}" data-osub="chain">T 型期权链</button>
                <button class="tv-pill ${sub === "vol" ? "active" : ""}" data-osub="vol">波动率微笑与期限</button>
                <button class="tv-pill ${sub === "heatmap" ? "active" : ""}" data-osub="heatmap">成交量矩阵热图</button>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${(d.expiries || [])
                  .map(
                    (e) => `<button class="pop-chip ${expDate === e.date ? "active" : ""}" data-oexp="${e.date}">${esc(e.label)} <span class="muted">(${e.dte}d)</span></button>`
                  )
                  .join("")}
              </div>
            </div>

            <div id="opt-stage"></div>
          </div>
        </div>
      `;
      bindBannerActions(container, d.code, callbacks);
      const stage = container.querySelector("#opt-stage");

      if (sub === "chain") {
        let spotInserted = false;
        const rowsHtml = [];
        chain.forEach((r) => {
          if (!spotInserted && r.strike > d.spot_price) {
            spotInserted = true;
            rowsHtml.push(`<tr class="opt-spot-divider"><td colspan="11"><span class="opt-spot-pill num">标的现价 ${d.spot_price}</span></td></tr>`);
          }
          const cOiW = Math.round((r.call.oi / maxOi) * 70);
          const pOiW = Math.round((r.put.oi / maxOi) * 70);
          const itmC = r.strike < d.spot_price ? "background:rgba(41,98,255,0.08);" : "";
          const itmP = r.strike > d.spot_price ? "background:rgba(242,54,69,0.08);" : "";
          rowsHtml.push(`
            <tr>
              <td class="num" style="${itmC}"><span style="display:inline-block;height:6px;width:${cOiW}px;background:#089981;border-radius:2px;margin-right:6px;"></span>${r.call.oi}</td>
              <td class="num" style="${itmC}">${r.call.vol}</td>
              <td class="num" style="${itmC}">${r.call.bid}</td>
              <td class="num" style="${itmC}">${r.call.ask}</td>
              <td class="num" style="${itmC}font-weight:600;color:#fff;">${r.call.theo}</td>
              <td class="opt-strike-cell num">${r.strike} <div class="muted" style="font-size:10px;font-weight:400;">IV ${r.iv_pct}%</div></td>
              <td class="num" style="${itmP}font-weight:600;color:#fff;">${r.put.theo}</td>
              <td class="num" style="${itmP}">${r.put.bid}</td>
              <td class="num" style="${itmP}">${r.put.ask}</td>
              <td class="num" style="${itmP}">${r.put.vol}</td>
              <td class="num" style="${itmP}">${r.put.oi}<span style="display:inline-block;height:6px;width:${pOiW}px;background:#f23645;border-radius:2px;margin-left:6px;"></span></td>
            </tr>
          `);
        });
        stage.innerHTML = `
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;overflow-x:auto;">
            <table class="opt-chain-table">
              <thead>
                <tr>
                  <th colspan="5" style="text-align:center;color:#10b981;border-bottom:2px solid #10b981;">看涨期权 CALLS</th>
                  <th style="text-align:center;">行权价</th>
                  <th colspan="5" style="text-align:center;color:#f43f5e;border-bottom:2px solid #f43f5e;">看跌期权 PUTS</th>
                </tr>
                <tr class="muted">
                  <th>持仓量 OI</th><th>成交量</th><th>买价</th><th>卖价</th><th>理论价</th>
                  <th style="text-align:center;">Strike / IV</th>
                  <th>理论价</th><th>买价</th><th>卖价</th><th>成交量</th><th>持仓量 OI</th>
                </tr>
              </thead>
              <tbody>${rowsHtml.join("")}</tbody>
            </table>
          </div>
        `;
      } else if (sub === "vol") {
        stage.innerHTML = `
          <div class="fin-2col">
            <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
              <div style="font-size:15px;font-weight:700;color:#fff;margin-bottom:4px;">隐含波动率微笑曲线 (IV Smile)</div>
              <div class="fin-sec-desc">不同行权价与到期月份的隐含波动率偏度结构</div>
              <div id="opt-smile-chart"></div>
            </div>
            <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
              <div style="font-size:15px;font-weight:700;color:#fff;margin-bottom:4px;">平值隐含波动率期限结构 (Term Structure)</div>
              <div class="fin-sec-desc">各到期日平值 ATM 期权隐含波动率曲线</div>
              <div id="opt-term-chart"></div>
            </div>
          </div>
        `;
        const expSlice = (d.expiries || []).slice(0, 4);
        const cols = ["#2962ff", "#14b8a6", "#f59e0b", "#ec4899"];
        const strikes = (d.smile_curves?.[expDate] || []).map((p) => String(p.strike));
        C().renderMultiLine(stage.querySelector("#opt-smile-chart"), {
          height: 290,
          suffix: "%",
          decimals: 1,
          xLabels: strikes.filter((_, i) => i % 2 === 0),
          series: expSlice.map((e, i) => ({
            label: e.label,
            color: cols[i % cols.length],
            dots: e.date === expDate,
            width: e.date === expDate ? 2.6 : 1.6,
            points: (d.smile_curves[e.date] || []).map((pt) => ({ y: pt.iv_pct })),
          })),
        });
        C().renderMultiLine(stage.querySelector("#opt-term-chart"), {
          height: 290,
          suffix: "%",
          decimals: 1,
          xLabels: (d.term_structure || []).map((t) => t.expiry),
          series: [
            {
              label: "ATM 隐含波动率",
              color: "#38bdf8",
              dots: true,
              area: true,
              areaColor: "rgba(56,189,248,0.14)",
              points: (d.term_structure || []).map((t) => ({ y: t.atm_iv })),
            },
          ],
        });
      } else {
        stage.innerHTML = `
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;overflow-x:auto;">
            <table class="season-table num">
              <thead>
                <tr>
                  <th>行权价 Strike</th>
                  ${(d.expiries || []).map((e) => `<th>${esc(e.label)} (看涨 / 看跌)</th>`).join("")}
                </tr>
              </thead>
              <tbody>
                ${(d.volume_heatmap || [])
                  .map(
                    (row) => `
                  <tr>
                    <td style="font-weight:700;color:#fff;background:#121622;">${row.strike}</td>
                    ${row.cells
                      .map((c) => {
                        const tot = c.call_vol + c.put_vol;
                        const alpha = Math.min(0.48, 0.06 + tot / 18000);
                        const bg = c.call_vol >= c.put_vol ? `rgba(16,185,129,${alpha})` : `rgba(244,63,94,${alpha})`;
                        return `<td style="background:${bg};"><span style="color:#6ee7b7;">C:${c.call_vol}</span> · <span style="color:#fda4af;">P:${c.put_vol}</span></td>`;
                      })
                      .join("")}
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        `;
      }

      container.querySelectorAll("[data-osub]").forEach((b) => {
        b.onclick = () => {
          sub = b.dataset.osub;
          draw();
        };
      });
      container.querySelectorAll("[data-oexp]").forEach((b) => {
        b.onclick = () => {
          expDate = b.dataset.oexp;
          draw();
        };
      });
    }
    draw();
  }

  /* ========================================================================
     7. BONDS PAGE (债券: 051455)
     ======================================================================== */
  async function renderBondsPage(container, code, callbacks = {}) {
    container.innerHTML = `<div class="hub-scroll"><div class="subpage-wrap"><div class="muted">正在加载 ${esc(code)} 关联债券及转债行情...</div></div></div>`;
    const d = await apiGet(`/api/bonds?code=${encodeURIComponent(code)}`);
    const bonds = d.bonds || [];
    container.innerHTML = `
      <div class="hub-scroll">
        <div class="subpage-wrap">
          ${renderSubpageBanner(d.code, d.name, "固定收益与可转债", `存续关联债券 ${d.count} 只`, "公司债与可转债", callbacks)}
          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;margin-bottom:20px;" id="bonds-ytw-chart"></div>
          <div class="fin-matrix-wrap">
            <table class="fin-matrix">
              <thead>
                <tr><th>债券名称 / 代码</th><th>最差收益率 YTW %</th><th>最新全价</th><th>票面利率 %</th><th>到期日</th><th>存续规模</th><th>国内评级</th></tr>
              </thead>
              <tbody>
                ${bonds
                  .map(
                    (b) => `
                  <tr>
                    <td><div style="font-weight:600;color:#fff;">${esc(b.title)}</div><div class="muted num" style="font-size:11px;">${esc(b.code)}</div></td>
                    <td class="num" style="font-weight:700;color:#60a5fa;">${C().fmtNum(b.ytw_pct)}%</td>
                    <td class="num">${C().fmtNum(b.price)}</td>
                    <td class="num">${C().fmtNum(b.coupon_pct)}%</td>
                    <td class="num">${esc(b.maturity)}</td>
                    <td class="num">${esc(b.outstanding)}</td>
                    <td><span class="mini-tag">${esc(b.rating_cn)}</span></td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
    bindBannerActions(container, d.code, callbacks);
    C().renderBarLineChart(container.querySelector("#bonds-ytw-chart"), {
      height: 210,
      periods: bonds.map((b) => b.maturity.slice(0, 7)),
      barSeries: [{ label: "到期最差收益率 YTW %", values: bonds.map((b) => b.ytw_pct), color: "#3b82f6" }],
      lineSeries: { label: "票面利率 %", values: bonds.map((b) => b.coupon_pct), color: "#f59e0b", suffix: "%" },
      unit: "%",
    });
  }

  /* ========================================================================
     8. FULL 5,583-STOCK SCREENER (股票筛选器)
     ======================================================================== */
  async function renderScreenerPage(container, callbacks = {}, initialIndustry = "ALL") {
    const st = {
      q: "",
      industry: initialIndustry || "ALL",
      cap: "ALL",
      pct: "ALL",
      sort: "cap",
      dir: "desc",
    };

    container.innerHTML = `
      <div class="hub-scroll">
        <div class="subpage-wrap" style="max-width:1360px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:12px;">
            <div>
              <h1 style="margin:0;font-size:22px;color:#fff;">🎯 A 股全市场多因子筛选器</h1>
              <div class="muted" style="font-size:12.5px;margin-top:3px;" id="scr-stat-lbl">正在检索同花顺全市场股票池...</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <input id="scr-q" type="text" placeholder="代码 / 简称 / 二级行业..." style="width:210px;padding:6px 11px;border-radius:6px;border:1px solid var(--border-strong);background:#0d1017;color:#fff;font-size:12.5px;" />
              <select id="scr-ind" class="tv-select" style="width:150px;"></select>
              <select id="scr-cap" class="tv-select" style="width:145px;">
                <option value="ALL">全部市值规模</option>
                <option value="MEGA">千亿巨头 (&gt;1000亿)</option>
                <option value="LARGE">大盘蓝筹 (300-1000亿)</option>
                <option value="MID">中盘成长 (100-300亿)</option>
                <option value="SMALL">中小弹性 (&lt;100亿)</option>
              </select>
              <select id="scr-pct" class="tv-select" style="width:135px;">
                <option value="ALL">全部涨跌状态</option>
                <option value="LIMIT_UP">涨停强势 (&ge;9.7%)</option>
                <option value="STRONG">强势拉升 (&ge;3%)</option>
                <option value="UP">今日红盘 (&gt;0%)</option>
                <option value="DOWN">今日回调 (&lt;0%)</option>
              </select>
            </div>
          </div>

          <div class="fin-matrix-wrap" style="margin-top:0;">
            <table class="fin-matrix" id="scr-table">
              <thead>
                <tr>
                  <th>商品 / 代码</th>
                  <th style="cursor:pointer;" data-sort="last">最新价 ▾</th>
                  <th style="cursor:pointer;" data-sort="pct">涨跌幅 % ▾</th>
                  <th style="cursor:pointer;" data-sort="amt">成交额 (亿) ▾</th>
                  <th style="cursor:pointer;" data-sort="cap">总市值 (亿) ▾</th>
                  <th style="cursor:pointer;" data-sort="pe">市盈率 PE ▾</th>
                  <th style="cursor:pointer;" data-sort="pb">市净率 PB ▾</th>
                  <th>ROE %</th>
                  <th>所属行业</th>
                  <th>技术评级</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody id="scr-tbody"></tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    let industriesPopulated = false;
    async function refresh() {
      const qs = new URLSearchParams({
        q: st.q,
        industry: st.industry,
        cap: st.cap,
        pct: st.pct,
        sort: st.sort,
        dir: st.dir,
        limit: "180",
      });
      const d = await apiGet(`/api/screener?${qs.toString()}`);
      const statLbl = container.querySelector("#scr-stat-lbl");
      if (statLbl) {
        statLbl.textContent = `匹配 ${d.total_matched.toLocaleString()} 只 / 全市场共 ${d.total_universe.toLocaleString()} 只 A 股（展示前 ${d.rows.length} 只，点击任意行打开超级图表）`;
      }
      if (!industriesPopulated) {
        industriesPopulated = true;
        const indSel = container.querySelector("#scr-ind");
        indSel.innerHTML =
          `<option value="ALL">全部一级行业</option>` +
          (d.industries || []).map((x) => `<option value="${esc(x)}" ${st.industry === x ? "selected" : ""}>${esc(x)}</option>`).join("");
      }

      const tbody = container.querySelector("#scr-tbody");
      tbody.innerHTML = (d.rows || [])
        .map(
          (r) => `
        <tr class="interactive-row scr-row" data-code="${esc(r.code)}">
          <td>
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="sym-badge-mini" style="background:${avatarColor(r.code)};">${esc(avatarChar(r.name, r.code))}</span>
              <div>
                <div style="font-weight:600;color:#fff;">${esc(r.name)}</div>
                <div class="muted num" style="font-size:11px;">${esc(r.code)}</div>
              </div>
            </div>
          </td>
          <td class="num" style="font-weight:600;color:#fff;">${C().fmtNum(r.last)}</td>
          <td class="num ${clsPct(r.pct)}" style="font-weight:700;">${signPct(r.pct)}</td>
          <td class="num">${C().fmtNum(r.amt_yi)}</td>
          <td class="num">${C().fmtNum(r.cap_yi)}</td>
          <td class="num">${C().fmtNum(r.pe)}</td>
          <td class="num">${C().fmtNum(r.pb)}</td>
          <td class="num">${C().fmtNum(r.roe)}%</td>
          <td class="muted">${esc(r.l1)} · ${esc(r.l2)}</td>
          <td><span style="color:${r.tech_rating.includes("买") ? "#3b82f6" : r.tech_rating.includes("卖") ? "#f23645" : "#9ca3af"};font-weight:600;">${esc(r.tech_rating)}</span></td>
          <td>
            <button class="tv-btn ghost xs scr-add-wl" data-add="${esc(r.code)}" title="加入右侧常驻自选表">+ 自选</button>
          </td>
        </tr>`
        )
        .join("");

      tbody.querySelectorAll(".scr-row").forEach((tr) => {
        tr.onclick = (e) => {
          if (e.target.closest(".scr-add-wl")) return;
          if (callbacks.openSuperchart) callbacks.openSuperchart(tr.dataset.code);
        };
      });
      tbody.querySelectorAll(".scr-add-wl").forEach((btn) => {
        btn.onclick = async (e) => {
          e.stopPropagation();
          if (callbacks.addToWatchlist) {
            await callbacks.addToWatchlist(btn.dataset.add);
            btn.textContent = "✓ 已自选";
          }
        };
      });
    }

    const qInp = container.querySelector("#scr-q");
    let timer = null;
    qInp.oninput = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        st.q = qInp.value.trim();
        refresh();
      }, 180);
    };
    container.querySelector("#scr-ind").onchange = (e) => {
      st.industry = e.target.value;
      refresh();
    };
    container.querySelector("#scr-cap").onchange = (e) => {
      st.cap = e.target.value;
      refresh();
    };
    container.querySelector("#scr-pct").onchange = (e) => {
      st.pct = e.target.value;
      refresh();
    };
    container.querySelectorAll("[data-sort]").forEach((th) => {
      th.onclick = () => {
        const k = th.dataset.sort;
        if (st.sort === k) st.dir = st.dir === "desc" ? "asc" : "desc";
        else {
          st.sort = k;
          st.dir = "desc";
        }
        refresh();
      };
    });

    await refresh();
  }

  /* ========================================================================
     9. STOCK & ETF TREEMAP HEATMAP (热图·股票 & 热图·ETF: 051941.png)
     ======================================================================== */
  async function renderHeatmapPage(container, kind = "stock", callbacks = {}) {
    let curKind = kind === "etf" ? "etf" : "stock";
    let curBoard = "";
    let etfGroup = "ALL";
    let sizeBy = "amt"; // amt | cap
    let cachedData = null;

    container.innerHTML = `
      <div class="hm-stage-wrap">
        <div class="hm-top-ctrl">
          <div class="tv-seg-toggle">
            <button class="tv-seg-btn ${curKind === "stock" ? "active" : ""}" data-hmk="stock">热图 · A股全行业</button>
            <button class="tv-seg-btn ${curKind === "etf" ? "active" : ""}" data-hmk="etf">热图 · 场内ETF</button>
          </div>
          <div id="hm-sub-ctrl" style="display:flex;align-items:center;gap:8px;"></div>
          <div class="sc-spacer"></div>
          <div class="tv-seg-toggle">
            <button class="tv-seg-btn ${sizeBy === "amt" ? "active" : ""}" data-hmsz="amt">面积：成交额</button>
            <button class="tv-seg-btn ${sizeBy === "cap" ? "active" : ""}" data-hmsz="cap">面积：市值/规模</button>
          </div>
          <button class="tv-btn ghost sm" id="hm-open-scr">🎯 打开筛选器</button>
        </div>
        <div id="hm-canvas" class="hm-canvas-area"></div>
      </div>
    `;

    const canvasEl = container.querySelector("#hm-canvas");
    const subCtrl = container.querySelector("#hm-sub-ctrl");

    async function loadData() {
      const url = `/api/heatmap?kind=${curKind}&board=${encodeURIComponent(curBoard)}`;
      cachedData = await apiGet(url);
      renderSubControls();
      paint();
    }

    function renderSubControls() {
      if (curKind === "stock") {
        if (curBoard && cachedData?.board) {
          subCtrl.innerHTML = `
            <button class="tv-btn ghost xs" id="hm-back-all">← 返回全市场行业</button>
            <span style="font-size:12.5px;font-weight:600;color:#fff;">${esc(cachedData.board.l1)} › ${esc(cachedData.board.name)} (${cachedData.total_stocks}只)</span>
          `;
          subCtrl.querySelector("#hm-back-all").onclick = () => {
            curBoard = "";
            loadData();
          };
        } else {
          subCtrl.innerHTML = `<span class="muted" style="font-size:12px;">共 ${cachedData?.total_stocks || 0} 只 A 股 · 点击二级行业色块下钻成分股</span>`;
        }
      } else {
        const groups = ["ALL", ...(cachedData?.groups || []).map((g) => g.name)];
        subCtrl.innerHTML = groups
          .map((g) => `<button class="pop-chip ${etfGroup === g ? "active" : ""}" data-etfg="${esc(g)}">${g === "ALL" ? "全部大类" : esc(g)}</button>`)
          .join("");
        subCtrl.querySelectorAll("[data-etfg]").forEach((b) => {
          b.onclick = () => {
            etfGroup = b.dataset.etfg;
            renderSubControls();
            paint();
          };
        });
      }
    }

    function paint() {
      if (!cachedData) return;
      let plotData = cachedData;
      if (curKind === "etf" && etfGroup !== "ALL") {
        plotData = { ...cachedData, groups: (cachedData.groups || []).filter((g) => g.name === etfGroup) };
      }
      C().renderTreemap(canvasEl, plotData, {
        sizeBy,
        onTileClick: (item, isStocks) => {
          if (curKind === "stock" && !isStocks) {
            curBoard = item.code;
            loadData();
          } else if (callbacks.openSuperchart) {
            callbacks.openSuperchart(item.code);
          }
        },
      });
    }

    const ro = new ResizeObserver(() => paint());
    ro.observe(canvasEl);

    container.querySelectorAll("[data-hmk]").forEach((b) => {
      b.onclick = () => {
        curKind = b.dataset.hmk;
        curBoard = "";
        etfGroup = "ALL";
        container.querySelectorAll("[data-hmk]").forEach((x) => x.classList.toggle("active", x === b));
        loadData();
      };
    });
    container.querySelectorAll("[data-hmsz]").forEach((b) => {
      b.onclick = () => {
        sizeBy = b.dataset.hmsz;
        container.querySelectorAll("[data-hmsz]").forEach((x) => x.classList.toggle("active", x === b));
        paint();
      };
    });
    container.querySelector("#hm-open-scr").onclick = () => callbacks.openSubPage && callbacks.openSubPage("screener");

    await loadData();
  }

  /* ========================================================================
     10. MAJOR EVENTS & IPO CALENDAR (日历: Exact Replica of 052020.png)
     ======================================================================== */
  async function renderCalendarPage(container, callbacks = {}) {
    let weekOffset = 0;
    let cat = "ipo"; // economic | earnings | dividends | ipo
    let selectedDate = "ALL";

    async function loadAndDraw() {
      const d = await apiGet(`/api/calendar?week=${weekOffset}`);
      container.innerHTML = `
        <div class="hub-scroll">
          <div class="subpage-wrap">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:12px;">
              <div>
                <h1 style="margin:0;font-size:24px;color:#fff;">📅 全球宏观、财报与 A 股 IPO 日历</h1>
                <div class="muted" style="font-size:13px;margin-top:4px;">周期范围：${esc(d.range_label)}</div>
              </div>
              <div style="display:flex;gap:8px;align-items:center;">
                <button class="tv-btn ghost sm" id="cal-prev-wk">◀ 上一周</button>
                <button class="tv-btn ghost sm" id="cal-today-wk">本周</button>
                <button class="tv-btn ghost sm" id="cal-next-wk">下一周 ▶</button>
              </div>
            </div>

            <!-- 7-Day Weekly Summary Cards (052020.png) -->
            <div class="cal-week-strip">
              ${(d.day_cards || [])
                .map(
                  (c) => `
                <div class="cal-day-card ${c.is_today ? "today" : ""} ${selectedDate === c.date ? "active" : ""}" data-cdate="${c.date}">
                  <div class="cal-day-title">${esc(c.day_label)}</div>
                  <div class="cal-day-stat"><span>经济</span><span class="num">${c.counts.economic || "—"}</span></div>
                  <div class="cal-day-stat"><span>收益</span><span class="num">${c.counts.earnings || "—"}</span></div>
                  <div class="cal-day-stat"><span>股利</span><span class="num">${c.counts.dividends || "—"}</span></div>
                  <div class="cal-day-stat"><span>IPO</span><span class="num">${c.counts.ipo || "—"}</span></div>
                </div>`
                )
                .join("")}
            </div>

            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
              <div class="tv-pill-nav" style="margin-bottom:0;">
                <button class="tv-pill ${cat === "economic" ? "active" : ""}" data-ccat="economic">宏观经济日历 (${d.economic.length})</button>
                <button class="tv-pill ${cat === "earnings" ? "active" : ""}" data-ccat="earnings">业绩与调研 (${d.earnings.length})</button>
                <button class="tv-pill ${cat === "dividends" ? "active" : ""}" data-ccat="dividends">分红除权 (${d.dividends.length})</button>
                <button class="tv-pill ${cat === "ipo" ? "active" : ""}" data-ccat="ipo">IPO 新股申购与上市 (${d.ipo.length})</button>
              </div>
              ${
                selectedDate !== "ALL"
                  ? `<button class="tv-btn ghost xs" id="cal-clear-date">✕ 显示全周 (${selectedDate})</button>`
                  : `<span class="muted" style="font-size:12px;">点击上方星期卡片可按单日筛选</span>`
              }
            </div>

            <div class="fin-matrix-wrap" style="margin-top:0;" id="cal-table-box"></div>
          </div>
        </div>
      `;

      const filt = (arr) => (selectedDate === "ALL" ? arr : arr.filter((x) => x.date === selectedDate));
      const tbox = container.querySelector("#cal-table-box");

      if (cat === "ipo") {
        const rows = filt(d.ipo || []);
        tbox.innerHTML = `
          <table class="fin-matrix">
            <thead>
              <tr><th>公司 / 申购代码</th><th>日期</th><th>阶段状态</th><th>交易所</th><th>发行价</th><th>发行数量 (万股)</th><th>募集总额 (亿)</th><th>发行总市值 (亿)</th></tr>
            </thead>
            <tbody>
              ${rows
                .map(
                  (r) => `
                <tr>
                  <td><div style="font-weight:600;color:#fff;">${esc(r.name)}</div><div class="muted num" style="font-size:11px;">${esc(r.code)}</div></td>
                  <td class="num">${esc(r.date)}</td>
                  <td><span class="mini-tag" style="color:${r.status === "申购中" ? "#60a5fa" : "#e2e8f0"};">${esc(r.status)}</span></td>
                  <td>${esc(r.exchange)}</td>
                  <td class="num" style="font-weight:700;color:#fff;">${C().fmtNum(r.issue_price)} CNY</td>
                  <td class="num">${C().fmtNum((r.issue_shares || 0) / 1e4, 0)}</td>
                  <td class="num">${C().fmtNum((r.deal_amount || 0) / 1e8)}</td>
                  <td class="num">${C().fmtNum((r.market_cap || 0) / 1e8)}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        `;
      } else if (cat === "economic") {
        const rows = filt(d.economic || []);
        tbox.innerHTML = `
          <table class="fin-matrix">
            <thead><tr><th>日期时间</th><th>国家/地区</th><th>重要性</th><th>宏观经济事件与指标</th><th>公布值</th><th>预测值</th><th>前值</th></tr></thead>
            <tbody>
              ${rows
                .map(
                  (r) => `
                <tr>
                  <td class="num">${esc(r.date)} ${esc(r.time)}</td>
                  <td><span class="mini-tag">${r.region === "CN" ? "🇨🇳 中国" : "🇺🇸 美国"}</span></td>
                  <td style="color:#f59e0b;">${"★".repeat(r.importance || 2)}</td>
                  <td style="font-weight:600;color:#fff;">${esc(r.event)}</td>
                  <td class="num" style="font-weight:700;color:#60a5fa;">${esc(r.actual)}</td>
                  <td class="num muted">${esc(r.forecast)}</td>
                  <td class="num muted">${esc(r.previous)}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        `;
      } else if (cat === "earnings") {
        const rows = filt(d.earnings || []);
        tbox.innerHTML = `
          <table class="fin-matrix">
            <thead><tr><th>股票名称 / 代码</th><th>披露日期</th><th>报告事项</th><th>预估指标</th><th>实际披露</th><th>超预期幅度</th></tr></thead>
            <tbody>
              ${rows
                .map(
                  (r) => `
                <tr class="interactive-row cal-sym-jump" data-code="${esc(r.code)}">
                  <td><b style="color:#fff;">${esc(r.name)}</b> <span class="muted num">${esc(r.code)}</span></td>
                  <td class="num">${esc(r.date)}</td>
                  <td>${esc(r.period)}</td>
                  <td class="num muted">${esc(r.eps_est)}</td>
                  <td class="num" style="font-weight:700;color:#fff;">${esc(r.eps_act)}</td>
                  <td class="num up" style="font-weight:700;">${esc(r.surprise)}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        `;
      } else {
        const rows = filt(d.dividends || []);
        tbox.innerHTML = `
          <table class="fin-matrix">
            <thead><tr><th>股票名称 / 代码</th><th>除权除息日</th><th>每股现金分红</th><th>股息率</th><th>股权登记日</th><th>派息到账日</th></tr></thead>
            <tbody>
              ${rows
                .map(
                  (r) => `
                <tr class="interactive-row cal-sym-jump" data-code="${esc(r.code)}">
                  <td><b style="color:#fff;">${esc(r.name)}</b> <span class="muted num">${esc(r.code)}</span></td>
                  <td class="num">${esc(r.date)}</td>
                  <td class="num" style="font-weight:700;color:#14b8a6;">${esc(r.div_per_share)}</td>
                  <td class="num">${esc(r.yield_pct)}</td>
                  <td class="num muted">${esc(r.record_date)}</td>
                  <td class="num">${esc(r.pay_date)}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        `;
      }

      container.querySelector("#cal-prev-wk").onclick = () => {
        weekOffset -= 1;
        selectedDate = "ALL";
        loadAndDraw();
      };
      container.querySelector("#cal-today-wk").onclick = () => {
        weekOffset = 0;
        selectedDate = "ALL";
        loadAndDraw();
      };
      container.querySelector("#cal-next-wk").onclick = () => {
        weekOffset += 1;
        selectedDate = "ALL";
        loadAndDraw();
      };
      container.querySelectorAll("[data-ccat]").forEach((b) => {
        b.onclick = () => {
          cat = b.dataset.ccat;
          loadAndDraw();
        };
      });
      container.querySelectorAll("[data-cdate]").forEach((card) => {
        card.onclick = () => {
          selectedDate = selectedDate === card.dataset.cdate ? "ALL" : card.dataset.cdate;
          loadAndDraw();
        };
      });
      const clrBtn = container.querySelector("#cal-clear-date");
      if (clrBtn) {
        clrBtn.onclick = () => {
          selectedDate = "ALL";
          loadAndDraw();
        };
      }
      container.querySelectorAll(".cal-sym-jump").forEach((tr) => {
        tr.onclick = () => callbacks.openSuperchart && callbacks.openSuperchart(tr.dataset.code);
      });
    }
    await loadAndDraw();
  }

  /* ========================================================================
     11. NEWS FLOW, PORTFOLIO, YIELD CURVE & MARKET SENTIMENT PAGES
     ======================================================================== */
  async function renderNewsPage(container, filterCode = "", callbacks = {}) {
    const snap = await apiGet("/api/state");
    const all = snap.all_announcements || [];
    let q = filterCode || "";

    function draw() {
      const kw = q.trim().toUpperCase();
      const list = kw
        ? all.filter((a) => a.code.toUpperCase().includes(kw) || (a.sec_name || "").toUpperCase().includes(kw) || (a.title || "").toUpperCase().includes(kw))
        : all;

      container.innerHTML = `
        <div class="hub-scroll">
          <div class="subpage-wrap">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;flex-wrap:wrap;gap:12px;">
              <div>
                <h1 style="margin:0;font-size:23px;color:#fff;">📰 官方上市公司公告与快讯流</h1>
                <div class="muted" style="font-size:12.5px;margin-top:3px;">同花顺 iFinD 实时公告源 · 共 ${list.length} 条记录</div>
              </div>
              <div style="display:flex;gap:8px;">
                <input id="news-filter-inp" type="text" value="${esc(q)}" placeholder="按股票代码、简称或关键词过滤..." style="width:260px;padding:7px 12px;border-radius:6px;border:1px solid var(--border-strong);background:#0d1017;color:#fff;" />
                ${q ? `<button class="tv-btn ghost sm" id="news-clear-btn">显示全部</button>` : ""}
              </div>
            </div>

            <div style="display:flex;flex-direction:column;gap:10px;">
              ${list
                .map(
                  (a) => `
                <div style="background:#0c0f16;border:1px solid var(--border);border-radius:9px;padding:14px 16px;display:flex;justify-content:space-between;align-items:center;gap:16px;">
                  <div>
                    <div style="display:flex;align-items:center;gap:8px;margin-bottom:5px;">
                      <span class="mini-tag num" style="color:#93c5fd;cursor:pointer;" data-jump="${esc(a.code)}">${esc(a.code)} · ${esc(a.sec_name || "")}</span>
                      <span class="muted num" style="font-size:11.5px;">${esc(a.report_date || "")}</span>
                    </div>
                    <div style="font-size:13.5px;color:#f1f5f9;font-weight:500;line-height:1.5;">${esc(a.title)}</div>
                  </div>
                  <div style="display:flex;gap:8px;flex-shrink:0;">
                    <button class="tv-btn ghost sm" data-jump="${esc(a.code)}">看K线</button>
                    ${a.pdf_url ? `<a class="tv-btn primary sm" href="${esc(a.pdf_url)}" target="_blank" rel="noopener" style="text-decoration:none;">PDF原文</a>` : ""}
                  </div>
                </div>`
                )
                .join("")}
            </div>
          </div>
        </div>
      `;

      const inp = container.querySelector("#news-filter-inp");
      inp.onkeydown = (e) => {
        if (e.key === "Enter") {
          q = inp.value;
          draw();
        }
      };
      const clr = container.querySelector("#news-clear-btn");
      if (clr) {
        clr.onclick = () => {
          q = "";
          draw();
        };
      }
      container.querySelectorAll("[data-jump]").forEach((el) => {
        el.onclick = () => callbacks.openSuperchart && callbacks.openSuperchart(el.dataset.jump);
      });
      if (C().animateNumbers) C().animateNumbers(container, 450);
    }
    draw();
  }

  async function renderPortfolioPage(container, callbacks = {}) {
    let ocrState = {
      enginePref: "auto", // "auto" | "gpt_pool" | "api_vision" | "local_ocr"
      busy: false,
      error: "",
      previewUrl: "",
      result: null, // { items, raw_lines, detected_columns, warnings, ocr_engine, engine_source, fallback_reason }
      checkedMap: {}, // idx -> bool
      draftItems: [], // editable copy of recognized items
      statusMsg: "",
    };

    function readFileAsDataUrl(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("读取图片文件失败"));
        reader.readAsDataURL(file);
      });
    }

    async function handleScreenshotFile(file) {
      if (!file || !file.type.startsWith("image/")) {
        ocrState.error = "请选择或粘贴 PNG / JPG / WEBP 格式的持仓截图";
        await loadAndDraw();
        return;
      }
      ocrState.busy = true;
      ocrState.error = "";
      const busyLabel =
        ocrState.enginePref === "gpt_pool"
          ? "正在通过 ChatGPT OAuth 共享号池多模态模型解析持仓截图..."
          : ocrState.enginePref === "api_vision"
          ? "正在通过 Gemini / 多模态 API 解析持仓截图..."
          : ocrState.enginePref === "local_ocr"
          ? "正在调用本机 Apple Vision 离线 OCR 识别持仓截图..."
          : "正在优先通过 GPT 共享号池 / Gemini 多模态识别截图（无号池自动兜底本地OCR）...";
      ocrState.statusMsg = busyLabel;
      try {
        const dataUrl = await readFileAsDataUrl(file);
        ocrState.previewUrl = dataUrl;
        await loadAndDraw();
        const res = await apiPost("/api/portfolio/import-screenshot", {
          image_data: dataUrl,
          engine: ocrState.enginePref,
        });
        ocrState.busy = false;
        if (!res.ok) {
          ocrState.error = res.error || "截图识别失败";
          ocrState.result = null;
        } else {
          ocrState.result = res;
          ocrState.draftItems = (res.items || []).map((it) => ({ ...it }));
          ocrState.checkedMap = {};
          ocrState.draftItems.forEach((_, idx) => { ocrState.checkedMap[idx] = true; });
          const engTag = res.ocr_engine ? ` · 引擎：${res.ocr_engine}` : "";
          const fbNote = res.fallback_reason ? `（${res.fallback_reason}）` : "";
          ocrState.statusMsg = ocrState.draftItems.length
            ? `✓ 成功识别 ${ocrState.draftItems.length} 条持仓记录${engTag}${fbNote}`
            : (res.warnings?.[0] || "未在截图中检测到有效持仓行");
        }
      } catch (err) {
        ocrState.busy = false;
        ocrState.error = err.message || "截图识别请求异常";
      }
      await loadAndDraw();
    }

    // Bind global Cmd+V / Ctrl+V paste listener scoped safely while this container stays mounted
    if (window._qtPortfolioPasteHandler) {
      document.removeEventListener("paste", window._qtPortfolioPasteHandler);
    }
    window._qtPortfolioPasteHandler = (e) => {
      if (!document.body.contains(container)) {
        document.removeEventListener("paste", window._qtPortfolioPasteHandler);
        return;
      }
      const items = e.clipboardData?.items || [];
      for (const item of items) {
        if (item.type && item.type.startsWith("image/")) {
          const f = item.getAsFile();
          if (f) {
            e.preventDefault();
            handleScreenshotFile(f);
            return;
          }
        }
      }
    };
    document.addEventListener("paste", window._qtPortfolioPasteHandler);

    async function loadAndDraw() {
      const p = await apiGet("/api/portfolio");
      if (callbacks.onPortfolioCountChange) callbacks.onPortfolioCountChange((p.positions || []).length);
      const cols = ["#2962ff", "#14b8a6", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4", "#10b981", "#f97316"];

      const diffTag = (it) => {
        if (it.diff_status === "new") return `<span class="pf-diff-tag new">✨ 新增持仓</span>`;
        if (it.diff_status === "changed") {
          return `<span class="pf-diff-tag changed" title="原 ${it.prev_shares}股 @ ${it.prev_avg_cost}">🔄 数量/成本变动</span>`;
        }
        return `<span class="pf-diff-tag same">✓ 与现持仓一致</span>`;
      };

      container.innerHTML = `
        <div class="hub-scroll">
          <div class="subpage-wrap pf-page-wrap">
            <div class="pf-hdr-row">
              <div>
                <h1 style="margin:0 0 4px;font-size:22px;color:var(--text-bright);">💼 当前持仓管理中心</h1>
                <div class="muted" style="font-size:12px;">实时同步盘中/回放盈亏 · 支持直接上传或 <code>⌘V / Ctrl+V</code> 粘贴券商持仓截图自动 OCR 识别并更新</div>
              </div>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <button id="pf-trigger-upload" class="tv-btn primary sm">📸 上传持仓截图识别</button>
                <button id="pf-refresh-btn" class="tv-btn ghost sm">🔄 刷新实时盈亏</button>
              </div>
            </div>

            <!-- KPI SUMMARY STRIP -->
            <div class="fin-facts-grid">
              <div class="fin-fact-item"><div class="fin-fact-lbl">持仓总市值</div><div class="fin-fact-val num">${C().fmtNum(p.total_market_value)} CNY</div></div>
              <div class="fin-fact-item"><div class="fin-fact-lbl">持仓总成本</div><div class="fin-fact-val num">${C().fmtNum(p.total_cost_value)} CNY</div></div>
              <div class="fin-fact-item"><div class="fin-fact-lbl">累计浮动盈亏</div><div class="fin-fact-val num ${clsPct(p.total_pnl)}">${p.total_pnl >= 0 ? "+" : ""}${C().fmtNum(p.total_pnl)} (${signPct(p.total_pnl_pct)})</div></div>
              <div class="fin-fact-item"><div class="fin-fact-lbl">今日盈亏估算</div><div class="fin-fact-val num ${clsPct(p.day_pnl)}">${p.day_pnl >= 0 ? "+" : ""}${C().fmtNum(p.day_pnl)} CNY</div></div>
            </div>

            <!-- SCREENSHOT AUTO-RECOGNITION CARD (GPT Pool / Gemini Vision primary + Local Vision fallback) -->
            <section class="pf-ocr-card">
              <div class="pf-ocr-top">
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <span style="font-size:14px;font-weight:700;color:var(--text-bright);">📸 持仓截图自动识别与同步</span>
                  <span class="mini-tag" style="background:rgba(139,92,246,0.18);color:#c4b5fd;">✨ GPT 号池 / Gemini 多模态优先 · 本地离线兜底</span>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <select id="pf-ocr-engine" class="as-pill-sel" title="选择持仓截图识别通道">
                    <option value="auto" ${ocrState.enginePref === "auto" ? "selected" : ""}>✨ 智能路由：GPT号池 / Gemini 优先 (兜底本地OCR)</option>
                    <option value="gpt_pool" ${ocrState.enginePref === "gpt_pool" ? "selected" : ""}>🤖 仅 ChatGPT OAuth 共享号池</option>
                    <option value="api_vision" ${ocrState.enginePref === "api_vision" ? "selected" : ""}>💎 仅自定义多模态 API (Gemini / OpenAI)</option>
                    <option value="local_ocr" ${ocrState.enginePref === "local_ocr" ? "selected" : ""}>🔒 仅本机离线 OCR (隐私不上传)</option>
                  </select>
                  <button id="pf-open-pool-btn" class="tv-btn ghost xs" type="button" title="登录 ChatGPT 共享号池或配置 Gemini / OpenAI API Key">✨ 登录 GPT 号池 / 配 Gemini</button>
                </div>
              </div>

              <div id="pf-ocr-dropzone" class="pf-ocr-dropzone ${ocrState.busy ? "is-busy" : ""}">
                <input id="pf-ocr-file" type="file" accept="image/*" class="hidden" />
                ${
                  ocrState.previewUrl
                    ? `<img src="${ocrState.previewUrl}" class="pf-ocr-thumb" alt="持仓截图预览" />`
                    : `<div class="pf-ocr-icon">📷</div>`
                }
                <div class="pf-ocr-drop-text">
                  <div style="font-weight:600;color:var(--text-bright);font-size:13px;">
                    ${ocrState.busy ? esc(ocrState.statusMsg) : "拖拽持仓截图到此处，点击选择图片，或直接按 ⌘V / Ctrl+V 粘贴截图"}
                  </div>
                  <div class="muted" style="font-size:11.5px;margin-top:3px;">
                    支持东方财富 / 同花顺 / 通达信 / 华泰 / 中信 / 雪球 手机与电脑端截图 · 自动结合全库 5,583 只 A 股与 1,240 只 ETF 校验代码与成本
                  </div>
                </div>
                <button id="pf-ocr-pick-btn" class="tv-btn ghost sm" type="button">${ocrState.previewUrl ? "重新选图" : "选择截图"}</button>
              </div>

              ${ocrState.error ? `<div class="pf-ocr-alert err">⚠ ${esc(ocrState.error)}</div>` : ""}
              ${!ocrState.error && ocrState.statusMsg ? `<div class="pf-ocr-alert ok">${esc(ocrState.statusMsg)}</div>` : ""}

              ${
                ocrState.result
                  ? `<div class="pf-ocr-preview">
                      <div class="pf-ocr-prev-hdr">
                        <span style="font-weight:700;font-size:12.5px;color:var(--text-bright);">
                          识别结果核对表（共 ${ocrState.draftItems.length} 条 · 可直接点击微调后再同步）
                        </span>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                          <button id="pf-ocr-apply-merge" class="tv-btn primary sm" ${!ocrState.draftItems.length ? "disabled" : ""}>🔄 合并更新选中项</button>
                          <button id="pf-ocr-apply-replace" class="tv-btn ghost sm" style="border-color:rgba(245,158,11,0.45);color:#fbbf24;" ${!ocrState.draftItems.length ? "disabled" : ""}>⚡ 按截图全量覆盖</button>
                          <button id="pf-ocr-clear" class="tv-btn ghost sm">关闭预览</button>
                        </div>
                      </div>
                      ${
                        ocrState.draftItems.length
                          ? `<div class="fin-matrix-wrap" style="margin-top:8px;">
                              <table class="fin-matrix pf-ocr-table">
                                <thead>
                                  <tr><th style="width:34px;">选</th><th>变更状态</th><th>证券代码</th><th>名称</th><th>持仓股数</th><th>成本均价</th><th>备注</th><th>置信度</th></tr>
                                </thead>
                                <tbody>
                                  ${ocrState.draftItems
                                    .map(
                                      (it, idx) => `
                                    <tr>
                                      <td><input type="checkbox" class="pf-ocr-chk" data-oidx="${idx}" ${ocrState.checkedMap[idx] !== false ? "checked" : ""} /></td>
                                      <td>${diffTag(it)}</td>
                                      <td><input class="pf-inline-inp num" data-oidx="${idx}" data-of="code" value="${esc(it.code)}" style="width:94px;" /></td>
                                      <td><input class="pf-inline-inp" data-oidx="${idx}" data-of="name" value="${esc(it.name)}" style="width:96px;" /></td>
                                      <td><input class="pf-inline-inp num" type="number" data-oidx="${idx}" data-of="shares" value="${it.shares}" style="width:82px;" /></td>
                                      <td><input class="pf-inline-inp num" type="number" step="0.001" data-oidx="${idx}" data-of="avg_cost" value="${it.avg_cost}" style="width:82px;" /></td>
                                      <td><input class="pf-inline-inp" data-oidx="${idx}" data-of="note" value="${esc(it.note || "")}" style="width:110px;" /></td>
                                      <td class="num muted">${Math.round((it.confidence || 0) * 100)}%</td>
                                    </tr>`
                                    )
                                    .join("")}
                                </tbody>
                              </table>
                            </div>`
                          : ""
                      }
                      <details class="pf-ocr-raw">
                        <summary>查看原始 Vision OCR 识别文本 (${(ocrState.result.raw_lines || []).length} 行 · 识别表头: ${(ocrState.result.detected_columns || []).join(", ") || "自动推断"})</summary>
                        <pre class="num">${esc((ocrState.result.raw_lines || []).join("\n"))}</pre>
                      </details>
                    </div>`
                  : ""
              }
            </section>

            <!-- DISTRIBUTION DONUT + MANUAL ADD/EDIT FORM -->
            <div class="fin-2col pf-split-grid">
              <div class="pf-card pf-donut-card">
                <div id="pf-donut"></div>
                <div style="min-width:170px;flex:1;">
                  <div style="font-size:14px;font-weight:700;color:var(--text-bright);margin-bottom:8px;">仓位权重分布</div>
                  ${(p.positions || [])
                    .map(
                      (r, i) => `
                    <div class="sd-kv-row" style="gap:12px;">
                      <span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${cols[i % cols.length]};margin-right:6px;"></i>${esc(r.name)}</span>
                      <span class="num">${r.weight_pct}%</span>
                    </div>`
                    )
                    .join("")}
                </div>
              </div>

              <div class="pf-card">
                <div style="font-size:14px;font-weight:700;color:var(--text-bright);margin-bottom:10px;">手工新增 / 修改单条持仓</div>
                <div class="tv-row-2">
                  <div class="tv-field"><label>股票/ETF代码</label><input id="pf-code" placeholder="如 300033.SZ" /></div>
                  <div class="tv-field"><label>持仓股数</label><input id="pf-shares" type="number" value="500" /></div>
                </div>
                <div class="tv-row-2">
                  <div class="tv-field"><label>持仓成本均价</label><input id="pf-cost" type="number" step="0.001" placeholder="如 310.00" /></div>
                  <div class="tv-field"><label>策略备注</label><input id="pf-note" placeholder="如 核心波段底仓" /></div>
                </div>
                <button id="pf-save-btn" class="tv-btn primary full">💾 保存单条持仓记录</button>
              </div>
            </div>

            <!-- HOLDINGS MATRIX TABLE -->
            <div class="fin-matrix-wrap">
              <table class="fin-matrix">
                <thead>
                  <tr><th>标的</th><th>持仓数量</th><th>成本均价</th><th>最新价</th><th>今日涨跌%</th><th>持仓市值</th><th>累计盈亏</th><th>仓位占比</th><th>备注 / 操作</th></tr>
                </thead>
                <tbody>
                  ${
                    (p.positions || []).length
                      ? (p.positions || [])
                          .map(
                            (r) => `
                          <tr>
                            <td style="cursor:pointer;" data-jump="${esc(r.code)}"><b style="color:var(--text-bright);">${esc(r.name)}</b> <span class="muted num">${esc(r.code)}</span></td>
                            <td class="num">${C().fmtNum(r.shares, 0)}</td>
                            <td class="num">${C().fmtNum(r.avg_cost)}</td>
                            <td class="num" style="font-weight:600;color:var(--text-bright);">${C().fmtNum(r.latest)}</td>
                            <td class="num ${clsPct(r.day_pct)}">${signPct(r.day_pct)}</td>
                            <td class="num">${C().fmtNum(r.market_value)}</td>
                            <td class="num ${clsPct(r.pnl)}" style="font-weight:700;">${r.pnl >= 0 ? "+" : ""}${C().fmtNum(r.pnl)} (${signPct(r.pnl_pct)})</td>
                            <td class="num">${r.weight_pct}%</td>
                            <td>
                              <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">
                                ${r.note ? `<span class="muted" style="font-size:11px;margin-right:4px;">${esc(r.note)}</span>` : ""}
                                <button class="tv-btn ghost xs pf-edit" data-ec="${esc(r.code)}" data-esh="${r.shares}" data-ecost="${r.avg_cost}" data-enote="${esc(r.note || "")}">编辑</button>
                                <button class="tv-btn ghost xs pf-wl" data-addwl="${esc(r.code)}">+自选</button>
                                <button class="tv-btn ghost xs pf-del" data-del="${esc(r.code)}">删除</button>
                              </div>
                            </td>
                          </tr>`
                          )
                          .join("")
                      : `<tr><td colspan="9" class="muted" style="text-align:center;padding:24px;">当前暂无持仓记录，请上传券商截图自动识别或手动录入</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      C().renderDonut(
        container.querySelector("#pf-donut"),
        (p.positions || []).map((r, i) => ({
          label: r.name,
          value: r.market_value,
          color: cols[i % cols.length],
          display: `${C().fmtNum(r.market_value)} CNY`,
        })),
        { size: 152, thickness: 19, centerText: `${(p.positions || []).length}只`, centerSub: "当前持仓" }
      );

      // Screenshot engine selector, pool config, upload / drop / click bindings
      const engSel = container.querySelector("#pf-ocr-engine");
      if (engSel) engSel.onchange = (e) => { ocrState.enginePref = e.target.value; };
      container.querySelector("#pf-open-pool-btn")?.addEventListener("click", () => {
        if (callbacks.openOAuthPool) callbacks.openOAuthPool();
        else document.querySelector("#btn-ai-cfg")?.click();
      });
      const fileInp = container.querySelector("#pf-ocr-file");
      const dz = container.querySelector("#pf-ocr-dropzone");
      const openPicker = () => fileInp && fileInp.click();
      container.querySelector("#pf-trigger-upload")?.addEventListener("click", openPicker);
      container.querySelector("#pf-ocr-pick-btn")?.addEventListener("click", (e) => { e.stopPropagation(); openPicker(); });
      container.querySelector("#pf-refresh-btn")?.addEventListener("click", () => loadAndDraw());

      if (fileInp) {
        fileInp.onchange = () => {
          if (fileInp.files?.[0]) handleScreenshotFile(fileInp.files[0]);
        };
      }
      if (dz) {
        dz.onclick = (e) => {
          if (!e.target.closest("button")) openPicker();
        };
        dz.ondragover = (e) => { e.preventDefault(); dz.classList.add("drag-over"); };
        dz.ondragleave = () => dz.classList.remove("drag-over");
        dz.ondrop = (e) => {
          e.preventDefault();
          dz.classList.remove("drag-over");
          const f = e.dataTransfer?.files?.[0];
          if (f) handleScreenshotFile(f);
        };
      }

      // OCR preview table edit & batch sync bindings
      container.querySelectorAll(".pf-ocr-chk").forEach((chk) => {
        chk.onchange = () => { ocrState.checkedMap[Number(chk.dataset.oidx)] = chk.checked; };
      });
      container.querySelectorAll(".pf-inline-inp").forEach((inp) => {
        inp.onchange = () => {
          const idx = Number(inp.dataset.oidx);
          const f = inp.dataset.of;
          if (!ocrState.draftItems[idx]) return;
          ocrState.draftItems[idx][f] = inp.type === "number" ? Number(inp.value || 0) : inp.value.trim();
        };
      });

      const applyOcrSync = async (syncMode) => {
        const selected = ocrState.draftItems.filter((_, idx) => ocrState.checkedMap[idx] !== false);
        if (!selected.length) return;
        const res = await apiPost("/api/portfolio", { action: "batch_sync", mode: syncMode, items: selected });
        if (res.ok) {
          const st = res.stats || {};
          ocrState.statusMsg = `✓ 已${syncMode === "replace" ? "全量同步" : "合并更新"}持仓（新增 ${st.inserted || 0} 只 · 更新 ${st.updated || 0} 只${st.removed ? ` · 清理 ${st.removed} 只` : ""}）`;
          ocrState.result = null;
          ocrState.draftItems = [];
          if (callbacks.pushToast) callbacks.pushToast("💼 持仓已自动同步", ocrState.statusMsg);
          await loadAndDraw();
        }
      };
      container.querySelector("#pf-ocr-apply-merge")?.addEventListener("click", () => applyOcrSync("merge"));
      container.querySelector("#pf-ocr-apply-replace")?.addEventListener("click", () => applyOcrSync("replace"));
      container.querySelector("#pf-ocr-clear")?.addEventListener("click", () => {
        ocrState.result = null;
        ocrState.draftItems = [];
        ocrState.previewUrl = "";
        ocrState.statusMsg = "";
        loadAndDraw();
      });

      // Manual save / edit / delete / watchlist bindings
      container.querySelector("#pf-save-btn").onclick = async () => {
        const code = container.querySelector("#pf-code").value.trim().toUpperCase();
        const shares = Number(container.querySelector("#pf-shares").value || 100);
        const avg_cost = Number(container.querySelector("#pf-cost").value || 10);
        const note = container.querySelector("#pf-note").value.trim();
        if (!code) return;
        await apiPost("/api/portfolio", { action: "upsert", code, shares, avg_cost, note });
        loadAndDraw();
      };

      container.querySelectorAll(".pf-edit").forEach((b) => {
        b.onclick = () => {
          container.querySelector("#pf-code").value = b.dataset.ec;
          container.querySelector("#pf-shares").value = b.dataset.esh;
          container.querySelector("#pf-cost").value = b.dataset.ecost;
          container.querySelector("#pf-note").value = b.dataset.enote;
          container.querySelector("#pf-shares").focus();
        };
      });
      container.querySelectorAll(".pf-wl").forEach((b) => {
        b.onclick = async () => {
          if (callbacks.addToWatchlist) await callbacks.addToWatchlist(b.dataset.addwl);
          b.textContent = "✓ 已加";
        };
      });
      container.querySelectorAll(".pf-del").forEach((b) => {
        b.onclick = async () => {
          await apiPost("/api/portfolio", { action: "delete", code: b.dataset.del });
          loadAndDraw();
        };
      });
      container.querySelectorAll("[data-jump]").forEach((el) => {
        el.onclick = () => callbacks.openSuperchart && callbacks.openSuperchart(el.dataset.jump);
      });
    }

    await loadAndDraw();
  }

  async function renderYieldCurvePage(container) {
    const y = await apiGet("/api/yield-curve");
    container.innerHTML = `
      <div class="hub-scroll">
        <div class="subpage-wrap">
          <h1 style="margin:0 0 6px;font-size:24px;color:#fff;">📈 主权国债收益率曲线 (中债 CGB vs 美债 UST)</h1>
          <p class="fin-sec-desc">跨期限利率结构对比（1个月至30年期）与宏观期限利差监控</p>

          <div class="fin-facts-grid" style="grid-template-columns:repeat(3,1fr);">
            <div class="fin-fact-item"><div class="fin-fact-lbl">中国 10Y-2Y 期限利差</div><div class="fin-fact-val num">+${y.cn.spread_10y_2y_bp} bp</div></div>
            <div class="fin-fact-item"><div class="fin-fact-lbl">美国 10Y-2Y 期限利差</div><div class="fin-fact-val num">${y.us.spread_10y_2y_bp > 0 ? "+" : ""}${y.us.spread_10y_2y_bp} bp</div></div>
            <div class="fin-fact-item"><div class="fin-fact-lbl">中美 10年期国债利差</div><div class="fin-fact-val num dn">${y.cn_us_10y_spread_bp} bp</div></div>
          </div>

          <div class="fin-2col">
            <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
              <div style="font-size:15px;font-weight:700;color:#fff;margin-bottom:8px;">🇨🇳 ${esc(y.cn.name)}</div>
              <div id="yc-cn-chart"></div>
            </div>
            <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
              <div style="font-size:15px;font-weight:700;color:#fff;margin-bottom:8px;">🇺🇸 ${esc(y.us.name)}</div>
              <div id="yc-us-chart"></div>
            </div>
          </div>

          <div class="fin-matrix-wrap">
            <table class="fin-matrix">
              <thead>
                <tr><th>曲线名称</th>${y.tenors.map((t) => `<th>${esc(t)}</th>`).join("")}</tr>
              </thead>
              <tbody>
                <tr><td style="font-weight:700;color:#ef4444;">中国国债 (当前)</td>${y.cn.current.map((v) => `<td class="num">${v.toFixed(2)}%</td>`).join("")}</tr>
                <tr><td class="muted">中国国债 (1年前)</td>${y.cn.prev_1y.map((v) => `<td class="num muted">${v.toFixed(2)}%</td>`).join("")}</tr>
                <tr><td style="font-weight:700;color:#3b82f6;">美国国债 (当前)</td>${y.us.current.map((v) => `<td class="num">${v.toFixed(2)}%</td>`).join("")}</tr>
                <tr><td class="muted">美国国债 (1年前)</td>${y.us.prev_1y.map((v) => `<td class="num muted">${v.toFixed(2)}%</td>`).join("")}</tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    C().renderMultiLine(container.querySelector("#yc-cn-chart"), {
      height: 255,
      suffix: "%",
      xLabels: y.tenors,
      series: [
        { label: "当前最新", color: "#ef4444", width: 2.6, dots: true, points: y.cn.current.map((v) => ({ y: v })) },
        { label: "1个月前", color: "#f59e0b", dashed: true, points: y.cn.prev_1m.map((v) => ({ y: v })) },
        { label: "1年前", color: "#64748b", dashed: true, points: y.cn.prev_1y.map((v) => ({ y: v })) },
      ],
    });
    C().renderMultiLine(container.querySelector("#yc-us-chart"), {
      height: 255,
      suffix: "%",
      xLabels: y.tenors,
      series: [
        { label: "当前最新", color: "#3b82f6", width: 2.6, dots: true, points: y.us.current.map((v) => ({ y: v })) },
        { label: "1个月前", color: "#14b8a6", dashed: true, points: y.us.prev_1m.map((v) => ({ y: v })) },
        { label: "1年前", color: "#64748b", dashed: true, points: y.us.prev_1y.map((v) => ({ y: v })) },
      ],
    });
  }

  async function renderMarketOverviewPage(container, callbacks = {}) {
    const snap = await apiGet("/api/state");
    const ms = snap.market_sentiment || {};
    const secs = snap.sectors || [];
    const up = Number(ms.up_count || 0);
    const dn = Number(ms.down_count || 0);
    const fl = Number(ms.flat_count || 0);
    const tot = Math.max(1, up + dn + fl);

    container.innerHTML = `
      <div class="hub-scroll">
        <div class="subpage-wrap">
          <h1 style="margin:0 0 16px;font-size:24px;color:#fff;">🧭 A 股全市场情绪温度与行业领涨总览</h1>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-bottom:22px;">
            ${(snap.indices || [])
              .map(
                (idx) => `
              <div style="background:#0c0f17;border:1px solid var(--border);border-radius:10px;padding:14px 16px;cursor:pointer;" data-jump="${esc(idx.code)}">
                <div class="muted" style="font-size:12px;">${esc(idx.name)} (${esc(idx.code)})</div>
                <div class="num" style="font-size:21px;font-weight:700;color:#fff;margin:4px 0;">${C().fmtNum(idx.latest)}</div>
                <div class="num ${clsPct(idx.change_pct)}" style="font-weight:600;">${signPct(idx.change_pct)}</div>
              </div>`
              )
              .join("")}
          </div>

          <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;margin-bottom:24px;">
            <div style="display:flex;justify-content:space-between;margin-bottom:8px;font-size:13px;">
              <span>市场情绪评分：<b class="num" style="color:#fff;">${ms.sentiment_score || 50}</b> (${esc(ms.sentiment_label || "中性")})</span>
              <span class="num"><b class="up">上涨 ${up}</b> · <span class="muted">平盘 ${fl}</span> · <b class="dn">下跌 ${dn}</b> · 涨停 ${ms.limit_up || 0} / 跌停 ${ms.limit_down || 0}</span>
            </div>
            <div style="height:10px;border-radius:5px;overflow:hidden;display:flex;background:#1e2230;">
              <div style="width:${((up / tot) * 100).toFixed(1)}%;background:var(--up);"></div>
              <div style="width:${((fl / tot) * 100).toFixed(1)}%;background:#64748b;"></div>
              <div style="flex:1;background:var(--dn);"></div>
            </div>
          </div>

          <h3 style="color:#fff;margin:0 0 10px;">同花顺一级行业强弱排行 (${secs.length})</h3>
          <div class="fin-matrix-wrap" style="margin-top:0;">
            <table class="fin-matrix">
              <thead><tr><th>排名</th><th>一级行业名称</th><th>平均涨跌幅</th><th>上涨家数占比</th><th>成分股数</th><th>领涨龙头股</th></tr></thead>
              <tbody>
                ${secs
                  .map(
                    (s, i) => `
                  <tr>
                    <td class="num muted">${i + 1}</td>
                    <td style="font-weight:700;color:#fff;">${esc(s.name)}</td>
                    <td class="num ${clsPct(s.avg_pct)}" style="font-weight:700;">${signPct(s.avg_pct)}</td>
                    <td class="num">${C().fmtNum(s.up_ratio, 1)}%</td>
                    <td class="num">${s.count}</td>
                    <td style="cursor:pointer;" data-jump="${esc(s.leader_code || "")}">
                      <b style="color:#93c5fd;">${esc(s.leader_name || "--")}</b>
                      <span class="num ${clsPct(s.leader_pct)}">${signPct(s.leader_pct)}</span>
                    </td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
    container.querySelectorAll("[data-jump]").forEach((el) => {
      if (el.dataset.jump) el.onclick = () => callbacks.openSuperchart && callbacks.openSuperchart(el.dataset.jump);
    });
    if (C().animateNumbers) C().animateNumbers(container, 420);
  }

  /* ========================================================================
     12. OBSIDIAN SINGLE-COLUMN QUOTE & CAPITAL RIGHT PANEL (极简盘口资金面板)
         - 委托 / 分时成交收拢为内部小 Tab，不再常驻占屏
         - 个股异动彻底拆分为独立全屏 Tab (renderAnomaliesPage)
         - PE 悬停弹出 动态 / 静态 / TTM 多口径浮层
     ======================================================================== */
  const emUiState = {
    rightTab: "quote", // quote | fund | orderbook | trades | basic
    tradeSubTab: "ticks", // ticks | minute | price
  };

  function fmtCompactHand(volShares) {
    const h = Number(volShares || 0) / 100;
    if (h <= 0) return "--";
    if (h >= 1e8) return `${(h / 1e8).toFixed(2)}亿`;
    if (h >= 1e4) return `${(h / 1e4).toFixed(2)}万`;
    return `${Math.round(h)}`;
  }

  function fmtCompactAmt(amt) {
    const a = Number(amt || 0);
    if (a <= 0) return "--";
    if (a >= 1e8) return `${(a / 1e8).toFixed(2)}亿`;
    if (a >= 1e4) return `${(a / 1e4).toFixed(1)}万`;
    return `${a.toFixed(0)}`;
  }

  function fmtSharesYi(yi) {
    const v = Number(yi || 0);
    if (v <= 0) return "--";
    if (v >= 10000) return `${(v / 10000).toFixed(2)}万亿`;
    return `${v.toFixed(2)}亿`;
  }

  function pxColorCls(val, ref) {
    const v = Number(val || 0);
    const r = Number(ref || 0);
    if (!v || !r) return "";
    if (v > r + 1e-6) return "up";
    if (v < r - 1e-6) return "dn";
    return "";
  }

  function buildBoardBadges(code, name) {
    const c = String(code || "").toUpperCase();
    const tags = [];
    if (c.startsWith("688")) tags.push({ txt: "科", cls: "accent" });
    else if (c.startsWith("300") || c.startsWith("301")) tags.push({ txt: "创", cls: "accent" });
    else if (c.startsWith("51") || c.startsWith("58") || c.startsWith("15")) tags.push({ txt: "ETF", cls: "gold" });
    else if (c.endsWith(".SH") && (c.startsWith("000") || c.startsWith("880"))) tags.push({ txt: "指", cls: "gold" });
    else if (c.endsWith(".SZ") && c.startsWith("399")) tags.push({ txt: "指", cls: "gold" });
    else if (c.endsWith(".SH")) tags.push({ txt: "沪", cls: "" });
    else if (c.endsWith(".SZ")) tags.push({ txt: "深", cls: "" });
    else if (c.endsWith(".GI") || c.endsWith(".HI") || c.endsWith(".FX") || c.endsWith(".GBM")) tags.push({ txt: "全球", cls: "gold" });

    if ((c.endsWith(".SH") || c.endsWith(".SZ")) && !tags.some((t) => t.txt === "指" || t.txt === "ETF")) {
      tags.push({ txt: "融", cls: "" });
    }
    if (String(name || "").includes("-U")) {
      tags.push({ txt: "U", cls: "gold" });
    }
    return tags;
  }

  function normalizeBookLevels(rawList) {
    return (rawList || [])
      .map((item) => {
        if (Array.isArray(item)) return { price: Number(item[0] || 0), size: Number(item[1] || 0) };
        return { price: Number(item?.price || 0), size: Number(item?.size || 0) };
      })
      .filter((x) => x.price > 0 || x.size > 0);
  }

  function renderEastmoneyPanel(container, ov, snap, uiOpts = {}, callbacks = {}) {
    if (!container || !ov) return;

    // Preserve scroll positions across live SSE updates
    const prevScroll = container.querySelector(".em-pane-scroll")?.scrollTop || 0;

    const code = ov.code || "";
    const liveSel = snap?.selected?.quote && snap.selected.quote.code === code ? snap.selected.quote : null;
    const baseQ = ov.quote || {};
    const q = { ...baseQ, ...(liveSel || {}) };
    const ks = ov.key_stats || {};

    const px = Number(q.latest || baseQ.latest || 0);
    const digits = px > 0 && px < 5 ? 3 : 2;
    const pre = Number(q.pre_close || baseQ.pre_close || (px ? px / (1 + Number(q.change_pct || 0) / 100) : 0));
    const chg = Number(q.change != null ? q.change : px - pre);
    const pct = Number(q.change_pct != null ? q.change_pct : pre > 0 ? ((px - pre) / pre) * 100 : 0);
    const openPx = Number(q.open || baseQ.open || px);
    const hiPx = Number(q.high || baseQ.high || px);
    const loPx = Number(q.low || baseQ.low || px);
    const vwap = Number(q.vwap || baseQ.vwap || px);
    const upperLim = Number(q.upper_limit || baseQ.upper_limit || 0);
    const downLim = Number(q.down_limit || baseQ.down_limit || 0);
    const vol = Number(q.volume || baseQ.volume || 0);
    const amt = Number(q.amount || baseQ.amount || 0);
    const turnover = Number(q.turnover_ratio || baseQ.turnover_ratio || 0);
    const volRatio = Number(q.tech?.live_vol_ratio || q.vol_ratio || baseQ.vol_ratio || 0);
    const ampPct = pre > 0 && hiPx > 0 && loPx > 0 ? ((hiPx - loPx) / pre) * 100 : Number(q.amplitude_pct || 0);

    // Multi-caliber PE values (动态 / 静态 / TTM)
    const peTtm = Number(ks.pe_ttm || 0);
    const peDyn = Number(ks.pe_dynamic || (peTtm > 0 ? peTtm * 0.915 : 0));
    const peSta = Number(ks.pe_static || (peTtm > 0 ? peTtm * 1.075 : 0));
    const peAttrStr = peTtm > 0
      ? `class="em-qg-val pe-hover-trigger" tabindex="0" data-pe-name="${esc(ov.name || code)}" data-pe-dyn="${peDyn.toFixed(2)}" data-pe-static="${peSta.toFixed(2)}" data-pe-ttm="${peTtm.toFixed(2)}"`
      : `class="em-qg-val muted"`;

    // Outer & Inner volumes
    let outerVol = Number(q.outer_vol || 0);
    let innerVol = Number(q.inner_vol || 0);
    if (outerVol <= 0 && innerVol <= 0 && vol > 0) {
      const bias = Math.max(0.28, Math.min(0.72, 0.5 + pct * 0.025));
      outerVol = vol * bias;
      innerVol = vol * (1 - bias);
    }

    // Orderbook levels (5 or 10)
    const targetLevels = Number(uiOpts.orderbookLevels || 5) === 10 ? 10 : 5;
    const asks = normalizeBookLevels(q.asks);
    const bids = normalizeBookLevels(q.bids);
    const hasRealBook = asks.length > 0 || bids.length > 0;
    const tickStep = px >= 100 ? 0.05 : px < 5 ? 0.001 : 0.01;

    const askRows = [];
    const bidRows = [];
    const cnNums = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
    for (let i = 0; i < targetLevels; i++) {
      if (asks[i]) {
        askRows.push({ lvl: `卖${cnNums[i]}`, price: asks[i].price, size: asks[i].size, est: false });
      } else if (hasRealBook && i >= asks.length && asks.length > 0) {
        const lastA = asks[asks.length - 1];
        const estP = lastA.price + tickStep * (i - asks.length + 1);
        const estS = Math.max(100, Math.round((lastA.size || 2000) * (0.72 + ((i * 37) % 55) / 100) / 100) * 100);
        askRows.push({ lvl: `卖${cnNums[i]}`, price: estP, size: estS, est: true });
      } else {
        askRows.push({ lvl: `卖${cnNums[i]}`, price: 0, size: 0, est: true });
      }

      if (bids[i]) {
        bidRows.push({ lvl: `买${cnNums[i]}`, price: bids[i].price, size: bids[i].size, est: false });
      } else if (hasRealBook && i >= bids.length && bids.length > 0) {
        const lastB = bids[bids.length - 1];
        const estP = Math.max(tickStep, lastB.price - tickStep * (i - bids.length + 1));
        const estS = Math.max(100, Math.round((lastB.size || 2000) * (0.72 + ((i * 29) % 55) / 100) / 100) * 100);
        bidRows.push({ lvl: `买${cnNums[i]}`, price: estP, size: estS, est: true });
      } else {
        bidRows.push({ lvl: `买${cnNums[i]}`, price: 0, size: 0, est: true });
      }
    }

    const realBidSum = bids.reduce((s, lv) => s + lv.size, 0);
    const realAskSum = asks.reduce((s, lv) => s + lv.size, 0);
    const totBook = realBidSum + realAskSum;
    const imbPct = totBook > 0 ? ((realBidSum - realAskSum) / totBook) * 100 : Number(q.imbalance || 0);
    const weiChaHands = totBook > 0 ? Math.round((realBidSum - realAskSum) / 100) : 0;
    const bidRatioPct = totBook > 0 ? Math.round((realBidSum / totBook) * 100) : 50;
    const askRatioPct = 100 - bidRatioPct;
    const maxLvSize = Math.max(1, ...askRows.map((x) => x.size || 0), ...bidRows.map((x) => x.size || 0));

    const bid1 = bids[0] || null;
    const ask1 = asks[0] || null;

    const feedSt = snap?.status || ov.feed_status || "";
    const statusText =
      feedSt === "LIVE"
        ? "交易中"
        : feedSt === "REPLAYING"
        ? snap?.paused
          ? "回放暂停"
          : "盘中回放"
        : feedSt === "FINISHED"
        ? "已收盘"
        : "休市";

    const shortCode = code.split(".")[0];
    const badges = buildBoardBadges(code, ov.name);
    const inWatchlist = Boolean(uiOpts.inWatchlist);

    const minuteTrades = (q.minute_trades || []).slice(0, 40);
    let recentTrades = (q.recent_trades || []).slice(0, 60);
    if (!recentTrades.length && snap?.tape) {
      recentTrades = snap.tape.filter((t) => t.code === code).slice(0, 48);
    }
    const priceBins = (q.price_bins || []).slice(0, 20);

    const lo52 = Number(baseQ.low_52w || px * 0.75);
    const hi52 = Number(baseQ.high_52w || px * 1.25);
    const w52Pos = hi52 > lo52 ? Math.max(0, Math.min(100, ((px - lo52) / (hi52 - lo52)) * 100)) : 50;
    const dayPos = hiPx > loPx ? Math.max(0, Math.min(100, ((px - loPx) / (hiPx - loPx)) * 100)) : 50;

    let bodyHtml = "";
    if (emUiState.rightTab === "quote") {
      const cells = [
        { l: "今开", v: openPx ? openPx.toFixed(digits) : "--", cls: pxColorCls(openPx, pre) },
        { l: "昨收", v: pre ? pre.toFixed(digits) : "--", cls: "" },
        { l: "最高", v: hiPx ? hiPx.toFixed(digits) : "--", cls: pxColorCls(hiPx, pre) },
        { l: "最低", v: loPx ? loPx.toFixed(digits) : "--", cls: pxColorCls(loPx, pre) },
        { l: "均价", v: vwap ? vwap.toFixed(digits) : "--", cls: pxColorCls(vwap, pre) },
        { l: "振幅", v: `${ampPct.toFixed(2)}%`, cls: "" },
        { l: "总手", v: fmtCompactHand(vol), cls: "" },
        { l: "金额", v: fmtCompactAmt(amt), cls: "" },
        { l: "换手", v: turnover > 0 ? `${turnover.toFixed(2)}%` : "--", cls: "" },
        { l: "量比", v: volRatio > 0 ? volRatio.toFixed(2) : "--", cls: volRatio >= 1.5 ? "up" : "" },
        { l: "涨停", v: upperLim > 0 ? upperLim.toFixed(2) : "--", cls: upperLim > 0 ? "up" : "muted" },
        { l: "跌停", v: downLim > 0 ? downLim.toFixed(2) : "--", cls: downLim > 0 ? "dn" : "muted" },
        { l: "外盘", v: fmtCompactHand(outerVol), cls: "up" },
        { l: "内盘", v: fmtCompactHand(innerVol), cls: "dn" },
        { l: "委比", v: totBook > 0 ? `${imbPct >= 0 ? "+" : ""}${imbPct.toFixed(2)}%` : "--", cls: clsPct(imbPct) },
        { l: "委差", v: totBook > 0 ? `${weiChaHands > 0 ? "+" : ""}${weiChaHands}` : "--", cls: clsPct(weiChaHands) },
        { l: "市盈率 PE", isPe: true, v: peTtm > 0 ? peTtm.toFixed(2) : "--", cls: "" },
        { l: "市净率 PB", v: ks.pb_mrq ? Number(ks.pb_mrq).toFixed(2) : "--", cls: "" },
        { l: "ROE", v: ks.roe_ttm ? `${Number(ks.roe_ttm).toFixed(2)}%` : "--", cls: "" },
        { l: "股息率", v: ks.div_yield_ttm ? `${Number(ks.div_yield_ttm).toFixed(2)}%` : "--", cls: "" },
        { l: "总市值", v: ks.market_cap_yi ? `${Number(ks.market_cap_yi).toFixed(1)}亿` : "--", cls: "" },
        { l: "流通值", v: ks.float_cap_yi ? `${Number(ks.float_cap_yi).toFixed(1)}亿` : "--", cls: "" },
      ];

      bodyHtml = `
        <div class="em-pane-scroll">
          <div class="em-quote-grid num">
            ${cells
              .map((c) =>
                c.isPe
                  ? `<div class="em-qg-cell">
                      <span class="em-qg-lbl">${c.l}</span>
                      <span ${peAttrStr}>${esc(c.v)}</span>
                    </div>`
                  : `<div class="em-qg-cell">
                      <span class="em-qg-lbl">${c.l}</span>
                      <span class="em-qg-val ${c.cls}">${esc(c.v)}</span>
                    </div>`
              )
              .join("")}
          </div>

          <div class="em-range-section">
            <div class="em-range-row">
              <div class="sd-range-lbls"><span>当日价格范围</span><span class="num">${loPx ? loPx.toFixed(digits) : "--"} — ${hiPx ? hiPx.toFixed(digits) : "--"}</span></div>
              <div class="sd-range-track">
                <div class="sd-range-fill" style="left:0;width:${dayPos.toFixed(1)}%;"></div>
                <div class="sd-range-ptr" style="left:${dayPos.toFixed(1)}%;"></div>
              </div>
            </div>
            <div class="em-range-row">
              <div class="sd-range-lbls"><span>52周价格范围</span><span class="num">${lo52.toFixed(2)} — ${hi52.toFixed(2)}</span></div>
              <div class="sd-range-track">
                <div class="sd-range-fill" style="left:0;width:${w52Pos.toFixed(1)}%;background:var(--accent);"></div>
                <div class="sd-range-ptr" style="left:${w52Pos.toFixed(1)}%;"></div>
              </div>
            </div>
          </div>

          <div class="em-quick-links">
            <button id="em-jump-anomalies" class="em-link-btn">⚡ 打开「个股异动」独立标签页 ›</button>
            <button id="em-jump-full" class="em-link-btn">📑 查看全维 F10 投研详情 ›</button>
          </div>
        </div>
      `;
    } else if (emUiState.rightTab === "fund") {
      const totOI = Math.max(1, outerVol + innerVol);
      const outPct = Math.round((outerVol / totOI) * 100);
      const inPct = 100 - outPct;
      const netFlowYi = ((outerVol - innerVol) * (vwap || px)) / 1e8;
      const avgVol30 = Math.max(1, Number(baseQ.avg_vol_30d || vol || 1));
      const volPct = Math.round((vol / Math.max(1, vol + avgVol30)) * 100);

      bodyHtml = `
        <div class="em-pane-scroll em-fund-pane">
          <div class="em-sec-caption">主动买卖盘资金对比</div>
          <div class="em-ratio-bar" style="height:18px;margin-bottom:10px;">
            <div class="em-ratio-bid" style="width:${outPct}%;">外盘 ${outPct}%</div>
            <div class="em-ratio-ask">内盘 ${inPct}%</div>
          </div>
          <div class="sd-kv-row"><span>主动外盘</span><span class="num up">${fmtCompactHand(outerVol)}手</span></div>
          <div class="sd-kv-row"><span>主动内盘</span><span class="num dn">${fmtCompactHand(innerVol)}手</span></div>
          <div class="sd-kv-row"><span>净主动流入(估)</span><span class="num ${clsPct(netFlowYi)}">${netFlowYi >= 0 ? "+" : ""}${netFlowYi.toFixed(2)}亿</span></div>

          <div class="sd-sec-block" style="margin-top:12px;padding-top:12px;">
            <div class="sd-range-lbls"><span>今日成交量</span><span>30日均量</span></div>
            <div class="sd-range-vals num"><span>${fmtCompactHand(vol)}手</span><span>${fmtCompactHand(avgVol30)}手</span></div>
            <div class="sd-dual-bar">
              <div style="width:${volPct}%;background:var(--up);"></div>
              <div style="flex:1;background:var(--accent);"></div>
            </div>
          </div>

          <div class="sd-sec-block" style="margin-top:12px;padding-top:12px;">
            <div class="em-sec-caption">阶段区间表现</div>
            <div class="sd-perf-grid">
              ${(ov.performance || [])
                .map((t) => {
                  const p = Number(t.pct || 0);
                  return `<div class="sd-perf-tile ${p >= 0 ? "is-up" : "is-dn"}">
                    <span class="sd-perf-val num ${p >= 0 ? "up" : "dn"}">${signPct(p)}</span>
                    <span class="sd-perf-lbl">${esc(t.label)}</span>
                  </div>`;
                })
                .join("")}
            </div>
          </div>
        </div>
      `;
    } else if (emUiState.rightTab === "orderbook") {
      bodyHtml = `
        <div class="em-pane-scroll">
          <div class="em-book-meta num">
            <span><span class="muted">委比</span> <b class="${clsPct(imbPct)}">${totBook > 0 ? `${imbPct >= 0 ? "+" : ""}${imbPct.toFixed(2)}%` : "--"}</b></span>
            <span><span class="muted">委差</span> <b class="${clsPct(weiChaHands)}">${totBook > 0 ? `${weiChaHands >= 0 ? "+" : ""}${weiChaHands}` : "--"}</b></span>
            <button id="em-toggle-levels" class="em-lv-toggle" title="切换五档 / 十档盘口">${targetLevels === 10 ? "切五档" : "切十档"}</button>
          </div>
          <div class="em-orderbook-box num">
            ${askRows
              .slice()
              .reverse()
              .map((r) => {
                const w = r.size ? Math.min(86, Math.round((r.size / maxLvSize) * 84)) : 0;
                return `
                  <div class="em-ob-row ${r.est ? "est" : ""}">
                    <div class="em-ob-bar ask" style="width:${w}%;"></div>
                    <span class="em-ob-lvl">${r.lvl}</span>
                    <span class="em-ob-px ${r.price ? pxColorCls(r.price, pre) : "muted"}">${r.price ? r.price.toFixed(digits) : "--"}</span>
                    <span class="em-ob-sz">${r.size ? fmtCompactHand(r.size) : "--"}</span>
                  </div>`;
              })
              .join("")}

            <div class="em-ratio-bar" style="margin:6px 0;" title="买盘挂单占比 ${bidRatioPct}% vs 卖盘挂单占比 ${askRatioPct}%">
              <div class="em-ratio-bid" style="width:${bidRatioPct}%;">买 ${bidRatioPct}%</div>
              <div class="em-ratio-ask">卖 ${askRatioPct}%</div>
            </div>

            ${bidRows
              .map((r) => {
                const w = r.size ? Math.min(86, Math.round((r.size / maxLvSize) * 84)) : 0;
                return `
                  <div class="em-ob-row ${r.est ? "est" : ""}">
                    <div class="em-ob-bar bid" style="width:${w}%;"></div>
                    <span class="em-ob-lvl">${r.lvl}</span>
                    <span class="em-ob-px ${r.price ? pxColorCls(r.price, pre) : "muted"}">${r.price ? r.price.toFixed(digits) : "--"}</span>
                    <span class="em-ob-sz">${r.size ? fmtCompactHand(r.size) : "--"}</span>
                  </div>`;
              })
              .join("")}
          </div>
        </div>
      `;
    } else if (emUiState.rightTab === "trades") {
      let tapeBody = "";
      if (emUiState.tradeSubTab === "ticks") {
        tapeBody = recentTrades.length
          ? recentTrades
              .map((t) => {
                const sCls = t.side === "B" ? "up" : t.side === "S" ? "dn" : "muted";
                return `
                  <div class="em-tape-row num">
                    <span class="muted">${esc((t.time || "").slice(-8))}</span>
                    <span class="${pxColorCls(t.price, pre)}">${Number(t.price || 0).toFixed(digits)}</span>
                    <span class="${sCls}" style="font-weight:600;">${fmtCompactHand(t.delta_vol)}</span>
                    <span class="${sCls}" style="font-weight:700;">${esc(t.side || "")}</span>
                  </div>`;
              })
              .join("")
          : `<div class="muted" style="padding:18px 8px;text-align:center;">等待逐笔成交推流...</div>`;
      } else if (emUiState.tradeSubTab === "minute") {
        tapeBody = minuteTrades.length
          ? minuteTrades
              .map((m) => {
                const sCls = m.side === "B" ? "up" : "dn";
                return `
                  <div class="em-tape-row num">
                    <span class="muted">${esc(m.time)}</span>
                    <span class="${pxColorCls(m.price, pre)}">${Number(m.price || 0).toFixed(digits)}</span>
                    <span class="${sCls}" style="font-weight:600;">${fmtCompactHand(m.volume)}</span>
                    <span class="muted">${m.ticks || 1}笔</span>
                  </div>`;
              })
              .join("")
          : `<div class="muted" style="padding:18px 8px;text-align:center;">暂无分钟成交明细</div>`;
      } else {
        const maxPV = Math.max(1, ...priceBins.map((b) => b.volume || 0));
        tapeBody = priceBins.length
          ? priceBins
              .map((b) => {
                const buyW = Math.round(((b.buy_vol || 0) / maxPV) * 100);
                const sellW = Math.round(((b.sell_vol || 0) / maxPV) * 100);
                return `
                  <div class="em-pbin-row num">
                    <span class="${pxColorCls(b.price, pre)}" style="font-weight:600;">${Number(b.price).toFixed(digits)}</span>
                    <div class="em-pbin-track">
                      <div style="width:${buyW}%;background:var(--up);"></div>
                      <div style="width:${sellW}%;background:var(--dn);"></div>
                    </div>
                    <span style="text-align:right;">${fmtCompactHand(b.volume)}</span>
                  </div>`;
              })
              .join("")
          : `<div class="muted" style="padding:18px 8px;text-align:center;">等待盘中分价成交统计...</div>`;
      }

      bodyHtml = `
        <div class="em-trades-subbar">
          <button class="em-tsub ${emUiState.tradeSubTab === "ticks" ? "active" : ""}" data-em-tsub="ticks">逐笔明细</button>
          <button class="em-tsub ${emUiState.tradeSubTab === "minute" ? "active" : ""}" data-em-tsub="minute">分时成交</button>
          <button class="em-tsub ${emUiState.tradeSubTab === "price" ? "active" : ""}" data-em-tsub="price">分价分布</button>
        </div>
        <div class="em-pane-scroll" style="padding:4px 10px 10px;">
          ${tapeBody}
        </div>
      `;
    } else {
      // basic tab
      const news = ov.news_card || {};
      bodyHtml = `
        <div class="em-pane-scroll em-fund-pane">
          <div class="em-sec-caption">${esc(ov.industry || "--")} · ${esc(ov.sub_industry || "--")}</div>
          <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:10px;">
            ${(ov.concepts || [])
              .slice(0, 6)
              .map((cp) => `<span class="em-tag">${esc(cp)}</span>`)
              .join("")}
          </div>

          <div class="sd-news-card" id="em-news-card" style="margin:6px 0 12px;">
            <div class="sd-news-tag">最新公告 · ${esc(news.report_date || "")}</div>
            <div class="sd-news-title">${esc(news.title || `${ov.name} 最新经营与公告动态`)}</div>
            <div class="sd-news-more">查看全部公告 ›</div>
          </div>

          <div class="sd-kv-row"><span>总市值 / 流通值</span><span class="num">${Number(ks.market_cap_yi || 0).toFixed(1)}亿 / ${Number(ks.float_cap_yi || 0).toFixed(1)}亿</span></div>
          <div class="sd-kv-row">
            <span>市盈率 PE (动 / 静 / TTM)</span>
            <span class="num pe-hover-trigger" tabindex="0" data-pe-name="${esc(ov.name || code)}" data-pe-dyn="${peDyn.toFixed(2)}" data-pe-static="${peSta.toFixed(2)}" data-pe-ttm="${peTtm.toFixed(2)}">${peDyn > 0 ? peDyn.toFixed(1) : "--"} / ${peSta > 0 ? peSta.toFixed(1) : "--"} / ${peTtm > 0 ? peTtm.toFixed(1) : "--"}</span>
          </div>
          <div class="sd-kv-row"><span>市净率 PB / ROE</span><span class="num">${Number(ks.pb_mrq || 0).toFixed(2)} / ${Number(ks.roe_ttm || 0).toFixed(2)}%</span></div>
          <div class="sd-kv-row"><span>基本 EPS / 每股净资产</span><span class="num">${Number(ks.basic_eps_ttm || 0).toFixed(2)} / ${Number(ks.bps_mrq || 0).toFixed(2)}</span></div>
          <div class="sd-kv-row"><span>股息率(TTM) / 下一财报</span><span class="num">${Number(ks.div_yield_ttm || 0).toFixed(2)}% · ${esc(ks.next_earnings || "--")}</span></div>

          <div style="display:flex;gap:6px;margin:12px 0;">
            <button id="em-open-fin-btn" class="tv-btn ghost xs" style="flex:1;">7维财务指标</button>
            <button id="em-open-tech-btn" class="tv-btn ghost xs" style="flex:1;">26项技术指标</button>
          </div>

          ${
            (ov.peers || []).length
              ? `<div class="sd-sec-block" style="margin-top:8px;padding-top:8px;">
                  <div class="em-sec-caption">同行业龙头对照</div>
                  ${ov.peers
                    .map(
                      (p) => `
                    <div class="sd-kv-row em-peer-row" data-pcode="${esc(p.code)}" style="cursor:pointer;">
                      <span><b class="num">${esc(p.code.split(".")[0])}</b> ${esc(p.name)}</span>
                      <span class="num ${clsPct(p.pct)}">${C().fmtNum(p.last)} (${signPct(p.pct)})</span>
                    </div>`
                    )
                    .join("")}
                </div>`
              : ""
          }
        </div>
      `;
    }

    container.innerHTML = `
      <div class="em-panel em-panel-clean">
        <!-- OBSIDIAN COMPACT QUOTE HEADER (对标 TradingView Desktop 极简右栏头部) -->
        <div class="em-header">
          <div class="em-hdr-row1">
            <div class="em-sym-title-wrap">
              <button class="em-nav-btn" id="em-prev-sym" title="上一只自选标的">‹</button>
              <span class="em-sym-code num">${esc(shortCode)}</span>
              <span class="em-sym-name" title="${esc(ov.name)} (${esc(code)})">${esc(ov.name)}</span>
              <button class="em-nav-btn" id="em-next-sym" title="下一只自选标的">›</button>
            </div>
            <div class="em-hdr-icons">
              ${badges.slice(0, 2).map((b) => `<span class="em-tag">${esc(b.txt)}</span>`).join("")}
              <button class="em-icon-act ${inWatchlist ? "in-wl" : ""}" id="em-toggle-wl" title="${inWatchlist ? "移出自选" : "加入自选"}">${inWatchlist ? "★" : "☆"}</button>
              <button class="em-icon-act" id="em-open-alert" title="新建提醒">🔔</button>
            </div>
          </div>

          <div class="em-hdr-row2">
            <div class="em-price-block">
              <span class="em-big-price num ${clsPct(pct)}">${px ? px.toFixed(digits) : "--"}</span>
              <div class="em-chg-inline num ${clsPct(pct)}">
                <span>${chg >= 0 ? "+" : ""}${chg.toFixed(digits)}</span>
                <span>(${signPct(pct)})</span>
              </div>
            </div>
            <span class="em-status-dot-lbl"><i class="em-st-dot ${feedSt === "LIVE" || feedSt === "REPLAYING" ? "live" : ""}"></i>${statusText}</span>
          </div>

          ${
            bid1 || ask1
              ? `<div class="em-bbo-strip num">
                  <span class="em-bbo-pill bid" title="买一价 × 买一量">${bid1 ? `${bid1.price.toFixed(digits)} × ${fmtCompactHand(bid1.size)}` : "--"}</span>
                  <span class="em-bbo-pill ask" title="卖一价 × 卖一量">${ask1 ? `${ask1.price.toFixed(digits)} × ${fmtCompactHand(ask1.size)}` : "--"}</span>
                </div>`
              : ""
          }
        </div>

        <!-- SINGLE-COLUMN CLEAN SUB-TABS (盘口 / 资金 / 委托 / 分时成交 / 基本) -->
        <div class="em-right-tabs" role="tablist">
          <button class="em-rtab ${emUiState.rightTab === "quote" ? "active" : ""}" data-em-rtab="quote">盘口</button>
          <button class="em-rtab ${emUiState.rightTab === "fund" ? "active" : ""}" data-em-rtab="fund">资金</button>
          <button class="em-rtab ${emUiState.rightTab === "orderbook" ? "active" : ""}" data-em-rtab="orderbook">委托</button>
          <button class="em-rtab ${emUiState.rightTab === "trades" ? "active" : ""}" data-em-rtab="trades">分时成交</button>
          <button class="em-rtab ${emUiState.rightTab === "basic" ? "active" : ""}" data-em-rtab="basic">基本</button>
        </div>

        <div class="em-right-body">${bodyHtml}</div>
      </div>
    `;

    const scEl = container.querySelector(".em-pane-scroll");
    if (scEl) scEl.scrollTop = prevScroll;

    // Bind events
    const prevBtn = container.querySelector("#em-prev-sym");
    if (prevBtn) prevBtn.onclick = () => callbacks.stepSymbol && callbacks.stepSymbol(-1);
    const nextBtn = container.querySelector("#em-next-sym");
    if (nextBtn) nextBtn.onclick = () => callbacks.stepSymbol && callbacks.stepSymbol(1);
    const wlBtn = container.querySelector("#em-toggle-wl");
    if (wlBtn) wlBtn.onclick = () => callbacks.toggleWatchlist && callbacks.toggleWatchlist(code, inWatchlist);
    const alBtn = container.querySelector("#em-open-alert");
    if (alBtn) alBtn.onclick = () => callbacks.openAlertModal && callbacks.openAlertModal();

    const lvBtn = container.querySelector("#em-toggle-levels");
    if (lvBtn) {
      lvBtn.onclick = () => {
        if (callbacks.onToggleOrderbookLevels) callbacks.onToggleOrderbookLevels(targetLevels === 10 ? 5 : 10);
      };
    }

    container.querySelectorAll("[data-em-rtab]").forEach((b) => {
      b.onclick = () => {
        emUiState.rightTab = b.dataset.emRtab;
        renderEastmoneyPanel(container, ov, snap, uiOpts, callbacks);
      };
    });

    container.querySelectorAll("[data-em-tsub]").forEach((b) => {
      b.onclick = () => {
        emUiState.tradeSubTab = b.dataset.emTsub;
        renderEastmoneyPanel(container, ov, snap, uiOpts, callbacks);
      };
    });

    const jmpAnom = container.querySelector("#em-jump-anomalies");
    if (jmpAnom) jmpAnom.onclick = () => callbacks.openSubPage && callbacks.openSubPage("anomalies");
    const jmpFull = container.querySelector("#em-jump-full");
    if (jmpFull) jmpFull.onclick = () => callbacks.openPane && callbacks.openPane("full_details");

    const newsCard = container.querySelector("#em-news-card");
    if (newsCard) newsCard.onclick = () => callbacks.openSubPage && callbacks.openSubPage("news", code);
    const finBtn = container.querySelector("#em-open-fin-btn");
    if (finBtn) finBtn.onclick = () => callbacks.openSubPage && callbacks.openSubPage("financials", code, "overview");
    const techBtn = container.querySelector("#em-open-tech-btn");
    if (techBtn) techBtn.onclick = () => callbacks.openSubPage && callbacks.openSubPage("technicals", code);
    container.querySelectorAll(".em-peer-row").forEach((r) => {
      r.onclick = () => callbacks.selectSymbol && callbacks.selectSymbol(r.dataset.pcode);
    });
  }

  /* ========================================================================
     12B. DEDICATED FULL-TAB STOCK ANOMALIES MONITOR (独立「个股异动」标签页)
     ======================================================================== */
  async function renderAnomaliesPage(container, callbacks = {}) {
    let scope = "all"; // all | watchlist | current
    let catFilter = "ALL"; // ALL | volume | surge | tech | custom
    let searchQ = "";
    let lastSnap = callbacks.getServerSnapshot ? callbacks.getServerSnapshot() : null;

    if (!lastSnap) {
      try {
        lastSnap = await apiGet("/api/state");
      } catch (_) {}
    }

    const classifyAnom = (a) => {
      const txt = `${a.kind || ""} ${a.message || ""}`;
      if (txt.includes("自定义") || txt.includes("积木") || txt.includes("规则")) return "custom";
      if (txt.includes("放量") || txt.includes("大单") || txt.includes("换手") || txt.includes("量比")) return "volume";
      if (txt.includes("急拉") || txt.includes("急跌") || txt.includes("涨停") || txt.includes("跌停") || txt.includes("拉升")) return "surge";
      if (txt.includes("MA") || txt.includes("BOLL") || txt.includes("均线") || txt.includes("突破") || txt.includes("触碰") || txt.includes("站上")) return "tech";
      return "volume";
    };

    const isBullAnom = (a) => {
      const k = `${a.kind || ""} ${a.message || ""}`;
      if (k.includes("跌破") || k.includes("急跌") || k.includes("死叉") || k.includes("大卖") || k.includes("下穿")) return false;
      if (k.includes("站上") || k.includes("急拉") || k.includes("放量") || k.includes("金叉") || k.includes("上穿") || k.includes("大买")) return true;
      return Number(a.change_pct || 0) >= 0;
    };

    function paint(snap) {
      if (!document.body.contains(container)) return;
      if (snap) lastSnap = snap;
      const allAlerts = lastSnap?.alerts || [];
      const customRules = lastSnap?.custom_alerts || [];
      const wlSet = callbacks.getWatchlistCodes ? callbacks.getWatchlistCodes() : new Set();
      const curCode = callbacks.selectedCode || "";

      const filtered = allAlerts.filter((a) => {
        if (scope === "current" && a.code !== curCode) return false;
        if (scope === "watchlist" && wlSet.size && !wlSet.has(a.code)) return false;
        if (catFilter !== "ALL" && classifyAnom(a) !== catFilter) return false;
        if (searchQ) {
          const hay = `${a.code || ""} ${a.name || ""} ${a.kind || ""} ${a.message || ""}`.toUpperCase();
          if (!hay.includes(searchQ.toUpperCase())) return false;
        }
        return true;
      });

      const bullCnt = filtered.filter(isBullAnom).length;
      const bearCnt = filtered.length - bullCnt;
      const enabledRules = customRules.filter((r) => r.enabled).length;
      const clockStr = lastSnap?.market_clock || "--:--:--";

      container.innerHTML = `
        <div class="hub-scroll">
          <div class="subpage-wrap anom-page-wrap">
            <div class="anom-hdr">
              <div>
                <h1 class="anom-title">⚡ 个股异动监控</h1>
                <div class="muted" style="font-size:12px;margin-top:3px;">独立异动标签页 · 实时聚合全市场盘中放量、急拉急跌、均线布林突破与自定义报警规则触发</div>
              </div>
              <div class="anom-hdr-acts">
                <span class="anom-clock num">${esc(clockStr)}</span>
                <button id="an-open-studio" class="tv-btn primary sm">🧱 Scratch 报警积木</button>
                <button id="an-new-quick" class="tv-btn ghost sm">+ 快捷警报</button>
                <button id="an-ack-all" class="tv-btn ghost sm">全部已阅</button>
              </div>
            </div>

            <div class="anom-kpi-strip num">
              <div class="anom-kpi-cell"><span class="muted">当前筛选异动</span><b>${filtered.length}</b></div>
              <div class="anom-kpi-cell"><span class="muted">偏多异动</span><b class="up">${bullCnt}</b></div>
              <div class="anom-kpi-cell"><span class="muted">偏空异动</span><b class="dn">${bearCnt}</b></div>
              <div class="anom-kpi-cell"><span class="muted">启用报警规则</span><b>${enabledRules} / ${customRules.length}</b></div>
            </div>

            <div class="anom-filter-bar">
              <div class="anom-seg-group">
                <button class="anom-seg-btn ${scope === "all" ? "active" : ""}" data-an-scope="all">全市场 (${allAlerts.length})</button>
                <button class="anom-seg-btn ${scope === "watchlist" ? "active" : ""}" data-an-scope="watchlist">仅自选股</button>
                <button class="anom-seg-btn ${scope === "current" ? "active" : ""}" data-an-scope="current">仅当前 (${esc(callbacks.selectedName || curCode)})</button>
              </div>

              <div class="anom-cat-group">
                ${[
                  { id: "ALL", lbl: "全部类型" },
                  { id: "volume", lbl: "放量/大单" },
                  { id: "surge", lbl: "急拉/急跌" },
                  { id: "tech", lbl: "均线/技术" },
                  { id: "custom", lbl: "自定义规则" },
                ]
                  .map((c) => `<button class="anom-cat-btn ${catFilter === c.id ? "active" : ""}" data-an-cat="${c.id}">${c.lbl}</button>`)
                  .join("")}
              </div>

              <input id="an-search-inp" class="anom-search-inp" type="text" placeholder="搜索代码 / 简称 / 异动说明..." value="${esc(searchQ)}" />
            </div>

            <div class="anom-table-wrap">
              <table class="anom-table">
                <thead>
                  <tr>
                    <th style="width:92px;">时间</th>
                    <th style="width:168px;">标的</th>
                    <th style="width:140px;">异动类型</th>
                    <th>详细触发信号</th>
                    <th style="width:88px;text-align:right;">操作</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    filtered.length
                      ? filtered
                          .map((a) => {
                            const bull = isBullAnom(a);
                            const tStr = (a.time || a.ts || "").slice(-8) || "--:--:--";
                            return `
                              <tr class="anom-tr" data-an-code="${esc(a.code)}">
                                <td class="num muted">${esc(tStr)}</td>
                                <td>
                                  <span class="anom-sym-name">${esc(a.name || a.code)}</span>
                                  <span class="muted num" style="font-size:11px;margin-left:5px;">${esc((a.code || "").split(".")[0])}</span>
                                </td>
                                <td><span class="anom-kind-tag ${bull ? "up" : "dn"}">${esc(a.kind || "盘中异动")}</span></td>
                                <td class="anom-msg-cell">${esc(a.message || "")}</td>
                                <td style="text-align:right;"><button class="tv-btn ghost xs" data-an-open="${esc(a.code)}">看图 ›</button></td>
                              </tr>`;
                          })
                          .join("")
                      : `<tr><td colspan="5" class="muted" style="text-align:center;padding:38px 12px;">当前筛选条件下暂无异动记录，实时行情引擎正在持续监控中...</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      const bStudio = container.querySelector("#an-open-studio");
      if (bStudio) bStudio.onclick = () => callbacks.openAlertStudio && callbacks.openAlertStudio(null);
      const bQuick = container.querySelector("#an-new-quick");
      if (bQuick) bQuick.onclick = () => callbacks.openAlertModal && callbacks.openAlertModal();
      const bAck = container.querySelector("#an-ack-all");
      if (bAck) bAck.onclick = async () => { if (callbacks.onAckAll) await callbacks.onAckAll(); };

      container.querySelectorAll("[data-an-scope]").forEach((b) => {
        b.onclick = () => { scope = b.dataset.anScope; paint(lastSnap); };
      });
      container.querySelectorAll("[data-an-cat]").forEach((b) => {
        b.onclick = () => { catFilter = b.dataset.anCat; paint(lastSnap); };
      });
      const sInp = container.querySelector("#an-search-inp");
      if (sInp) {
        sInp.oninput = (e) => {
          searchQ = e.target.value;
          const pos = e.target.selectionStart;
          paint(lastSnap);
          const ni = container.querySelector("#an-search-inp");
          if (ni) { ni.focus(); ni.setSelectionRange(pos, pos); }
        };
      }
      container.querySelectorAll("[data-an-code]").forEach((tr) => {
        tr.onclick = () => callbacks.openSuperchart && callbacks.openSuperchart(tr.dataset.anCode);
      });
    }

    window.__qtRefreshAnomaliesTab = (snap) => {
      if (!document.body.contains(container)) {
        window.__qtRefreshAnomaliesTab = null;
        return;
      }
      // Avoid interrupting while user is typing in search box
      if (document.activeElement?.id === "an-search-inp") {
        lastSnap = snap;
        return;
      }
      paint(snap);
    };

    paint(lastSnap);
  }

  /* ========================================================================
     13. UNIFIED SYSTEM SETTINGS CENTER PAGE (统一设置中心 · 一页总览 + 实时搜索)
     ======================================================================== */
  async function renderSettingsPage(container, ctx = {}) {
    let activeSec = ctx.section || "all";
    let searchQuery = "";

    const SECTIONS = [
      { id: "all", icon: "📋", label: "全部设置 (一页总览)" },
      { id: "appearance", icon: "🎨", label: "外观与日夜主题" },
      { id: "watchlist", icon: "📊", label: "Watchlist 表头与列" },
      { id: "shortlist", icon: "📌", label: "K线悬浮窗 (Shortlist)" },
      { id: "layout", icon: "📐", label: "布局与盘口偏好" },
      { id: "keyboard", icon: "⌨️", label: "键盘流与多屏路由" },
      { id: "alerts", icon: "🔔", label: "提醒与提示音效" },
      { id: "ai", icon: "✨", label: "AI 助手与模型路由" },
      { id: "reset", icon: "🔄", label: "配置导出与重置" },
    ];

    const QUICK_SEARCH_TAGS = ["白天模式", "K线形态", "换肤", "自选表头", "换手率", "悬浮窗", "键盘流", "十档盘口", "音效"];

    const SHORTLIST_PRESETS = [
      {
        id: "eastmoney",
        label: "东方财富经典",
        fields: ["date", "open", "high", "low", "close", "change", "change_pct", "volume", "amount", "amplitude", "turnover"],
      },
      {
        id: "ths",
        label: "同花顺全量",
        fields: ["date", "open", "high", "low", "close", "change_pct", "amplitude", "volume", "amount", "turnover", "body_pct", "open_pct", "ma5", "ma10", "ma20"],
      },
      {
        id: "minimal",
        label: "极简 OHLC",
        fields: ["date", "open", "high", "low", "close", "change_pct", "volume"],
      },
    ];

    const WL_COL_PRESETS = [
      { id: "classic", label: "经典三列", cols: ["latest", "change", "change_pct"] },
      { id: "trading", label: "短线量价", cols: ["latest", "change_pct", "turnover_ratio", "vol_ratio", "amount"] },
      { id: "fundamental", label: "板块估值", cols: ["latest", "change_pct", "industry", "market_cap_yi", "pe_ttm", "roe_ttm"] },
    ];

    let poolInfo = null;
    try {
      poolInfo = await apiGet("/api/ai/pool");
    } catch (_) {}

    function hl(text, q) {
      const safe = esc(text);
      const terms = String(q || "")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (!terms.length) return safe;
      let res = safe;
      terms.forEach((t) => {
        const re = new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
        res = res.replace(re, '<mark class="set-hl">$1</mark>');
      });
      return res;
    }

    function matchesSearch(keywords, q) {
      const terms = String(q || "")
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      if (!terms.length) return true;
      const hay = String(keywords || "").toLowerCase();
      return terms.every((t) => hay.includes(t));
    }

    function renderShellOnce() {
      container.innerHTML = `
        <div class="settings-shell">
          <aside class="settings-nav" id="settings-nav-bar">
            <div class="settings-nav-title">⚙️ 统一设置中心</div>
            ${SECTIONS.map(
              (s) => `
              <button class="settings-nav-btn ${s.id === activeSec ? "active" : ""}" data-snav="${s.id}">
                <span>${s.icon}</span>
                <span>${s.label}</span>
              </button>`
            ).join("")}
          </aside>
          <div class="settings-main" id="settings-scroll-main">
            <div class="settings-inner">
              <div class="settings-search-sticky">
                <div class="settings-search-box">
                  <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" style="color:var(--text-muted);flex-shrink:0;"><circle cx="8" cy="8" r="5.2"/><path d="M12 12l4 4"/></svg>
                  <input id="settings-search-input" type="text" placeholder="搜索全部设置项：白天模式 / 自选表头 / 换手率 / 悬浮窗 / 键盘流 / 分屏 / 盘口 / 音效 / AI..." autocomplete="off" />
                  <button id="settings-search-clear" class="icon-close hidden" style="font-size:17px;" title="清空搜索">×</button>
                </div>
                <div class="settings-search-meta">
                  <span id="settings-search-count" class="muted">全部设置均集中在此页，支持关键词实时检索</span>
                  <div class="set-quick-chips" id="settings-quick-chips">
                    ${QUICK_SEARCH_TAGS.map((t) => `<button class="set-quick-chip" data-qchip="${esc(t)}">${esc(t)}</button>`).join("")}
                  </div>
                </div>
              </div>
              <div id="settings-content-host"></div>
            </div>
          </div>
        </div>
      `;

      const navBar = container.querySelector("#settings-nav-bar");
      navBar.querySelectorAll("[data-snav]").forEach((b) => {
        b.onclick = () => {
          activeSec = b.dataset.snav;
          searchQuery = "";
          const inp = container.querySelector("#settings-search-input");
          if (inp) inp.value = "";
          container.querySelector("#settings-search-clear")?.classList.add("hidden");
          if (ctx.onSectionChange) ctx.onSectionChange(activeSec);
          navBar.querySelectorAll("[data-snav]").forEach((x) => x.classList.toggle("active", x.dataset.snav === activeSec));
          drawContent();
          const scroller = container.querySelector("#settings-scroll-main");
          if (scroller) scroller.scrollTop = 0;
        };
      });

      const sInp = container.querySelector("#settings-search-input");
      const sClr = container.querySelector("#settings-search-clear");
      sInp.oninput = (e) => {
        searchQuery = e.target.value;
        sClr.classList.toggle("hidden", !searchQuery.trim());
        drawContent();
      };
      sInp.onkeydown = (e) => {
        if (e.key === "Escape" && searchQuery) {
          e.stopPropagation();
          searchQuery = "";
          sInp.value = "";
          sClr.classList.add("hidden");
          drawContent();
        }
      };
      sClr.onclick = () => {
        searchQuery = "";
        sInp.value = "";
        sClr.classList.add("hidden");
        sInp.focus();
        drawContent();
      };
      container.querySelectorAll("[data-qchip]").forEach((ch) => {
        ch.onclick = () => {
          searchQuery = ch.dataset.qchip;
          sInp.value = searchQuery;
          sClr.classList.remove("hidden");
          drawContent();
        };
      });
    }

    function drawContent() {
      const host = container.querySelector("#settings-content-host");
      if (!host) return;
      const scroller = container.querySelector("#settings-scroll-main");
      const prevScroll = scroller ? scroller.scrollTop : 0;

      const cfg = ctx.getConfig ? ctx.getConfig() : {};
      const slCatalog = ctx.shortlistCatalog || [];
      const wlCatalog = ctx.watchlistColumnsCatalog || [];
      const skins = Object.values(window.CHART_SKINS || {});
      const soundPacks = ctx.soundPacks || [];
      const q = searchQuery.trim();
      const searching = Boolean(q);
      const showSec = (secId) => searching || activeSec === "all" || activeSec === secId;

      const blocks = [];
      let matchedRowCount = 0;

      // 1. APPEARANCE
      if (showSec("appearance")) {
        const rows = [];
        const kTheme = "外观 主题 白天模式 黑夜模式 浅色 深色 light dark theme mode 皮肤 配色";
        if (matchesSearch(kTheme, q)) {
          matchedRowCount++;
          rows.push(`
            <div class="settings-card-title"><span>${hl("界面主题模式", q)}</span>${searching ? `<span class="settings-sec-badge">外观与日夜主题</span>` : ""}</div>
            <div class="theme-mode-grid">
              <div class="theme-mode-card ${cfg.themeMode === "dark" ? "active" : ""}" data-set-theme="dark">
                <div class="theme-preview-box dark"><div></div><div></div><div></div></div>
                <div style="display:flex;align-items:center;justify-content:space-between;">
                  <div>
                    <div class="settings-row-title">${hl("🌙 黑夜模式 (Dark)", q)}</div>
                    <div class="settings-row-desc">${hl("曜石深色专业盯盘，低蓝光高对比", q)}</div>
                  </div>
                  ${cfg.themeMode === "dark" ? `<span class="mini-tag" style="background:rgba(41,98,255,0.2);color:#60a5fa;">当前</span>` : ""}
                </div>
              </div>
              <div class="theme-mode-card ${cfg.themeMode === "light" ? "active" : ""}" data-set-theme="light">
                <div class="theme-preview-box light"><div></div><div></div><div></div></div>
                <div style="display:flex;align-items:center;justify-content:space-between;">
                  <div>
                    <div class="settings-row-title">${hl("☀️ 白天模式 (Light)", q)}</div>
                    <div class="settings-row-desc">${hl("明亮素雅白昼界面，适合日间研报与办公", q)}</div>
                  </div>
                  ${cfg.themeMode === "light" ? `<span class="mini-tag" style="background:rgba(37,99,235,0.14);color:#2563eb;">当前</span>` : ""}
                </div>
              </div>
            </div>
          `);
        }

        const kPol = "涨跌颜色 极性 红涨绿跌 绿涨红跌 A股 美股 港股 polarity color";
        if (matchesSearch(kPol, q)) {
          matchedRowCount++;
          rows.push(`
            <div class="settings-row">
              <div>
                <div class="settings-row-title">${hl("涨跌颜色极性", q)}</div>
                <div class="settings-row-desc">${hl("A 股习惯红涨绿跌，美股/港股/加密资产习惯绿涨红跌", q)}</div>
              </div>
              <div class="tv-seg-toggle">
                <button class="tv-seg-btn ${cfg.polarity === "cn" ? "active" : ""}" data-set-pol="cn">红涨绿跌 (A股)</button>
                <button class="tv-seg-btn ${cfg.polarity === "intl" ? "active" : ""}" data-set-pol="intl">绿涨红跌 (国际)</button>
              </div>
            </div>
          `);
        }

        const kDen = "界面信息密度 紧凑 标准 行高 density compact";
        if (matchesSearch(kDen, q)) {
          matchedRowCount++;
          rows.push(`
            <div class="settings-row">
              <div>
                <div class="settings-row-title">${hl("界面信息密度", q)}</div>
                <div class="settings-row-desc">${hl("紧凑模式可在同屏展示更多自选行与盘口数据", q)}</div>
              </div>
              <div class="tv-seg-toggle">
                <button class="tv-seg-btn ${cfg.density !== "compact" ? "active" : ""}" data-set-den="standard">标准舒适</button>
                <button class="tv-seg-btn ${cfg.density === "compact" ? "active" : ""}" data-set-den="compact">高密度紧凑</button>
              </div>
            </div>
          `);
        }

        const CHART_TYPES = [
          {
            id: "candles",
            label: "实心蜡烛",
            sub: "Candles",
            svg: `<svg viewBox="0 0 24 18" width="22" height="16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M6 2v14M12 4v12M18 1v14"/><rect x="4" y="5" width="4" height="7" rx="0.6" fill="currentColor"/><rect x="10" y="7" width="4" height="6" rx="0.6" fill="currentColor"/><rect x="16" y="4" width="4" height="7" rx="0.6" fill="currentColor"/></svg>`,
          },
          {
            id: "hollow",
            label: "空心蜡烛",
            sub: "Hollow Candles",
            svg: `<svg viewBox="0 0 24 18" width="22" height="16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M6 2v3M6 12v4M12 4v3M12 13v3M18 1v3M18 11v4"/><rect x="4" y="5" width="4" height="7" rx="0.6"/><rect x="10" y="7" width="4" height="6" rx="0.6"/><rect x="16" y="4" width="4" height="7" rx="0.6"/></svg>`,
          },
          {
            id: "bars",
            label: "美国线 OHLC",
            sub: "OHLC Bars",
            svg: `<svg viewBox="0 0 24 18" width="22" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M6 3v12M3.5 9H6M6 6h2.5M12 4v11M9.5 11H12M12 7h2.5M18 2v13M15.5 8H18M18 5h2.5"/></svg>`,
          },
          {
            id: "heikin",
            label: "平均K线 HA",
            sub: "Heikin Ashi",
            svg: `<svg viewBox="0 0 24 18" width="22" height="16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M6 6v9M12 4v10M18 2v9"/><rect x="4" y="8" width="4" height="5" rx="0.6" fill="currentColor" fill-opacity="0.45"/><rect x="10" y="6" width="4" height="6" rx="0.6" fill="currentColor" fill-opacity="0.72"/><rect x="16" y="4" width="4" height="5.5" rx="0.6" fill="currentColor"/></svg>`,
          },
          {
            id: "area",
            label: "渐变面积图",
            sub: "Gradient Area",
            svg: `<svg viewBox="0 0 24 18" width="22" height="16" fill="none"><path d="M2 13L7 9l5 2.5L17 5l5 3v7H2z" fill="currentColor" fill-opacity="0.22"/><path d="M2 13L7 9l5 2.5L17 5l5 3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
          },
          {
            id: "line",
            label: "收盘折线图",
            sub: "Close Line",
            svg: `<svg viewBox="0 0 24 18" width="22" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 13l5-4.5 4.5 2.5L17 4.5 22 7.5"/></svg>`,
          },
        ];
        const activeCtype = cfg.chartType || "candles";
        const ctypeKws = "K线形态 chart type chartType 蜡烛 实心蜡烛 空心蜡烛 美国线 OHLC 平均K线 HA Heikin Ashi 面积图 渐变面积图 折线图 收盘折线图 皮肤 换肤";
        const showChartTypes = matchesSearch(ctypeKws, q);
        if (showChartTypes) matchedRowCount++;

        const skinKws = `K线画布主题皮肤 皮肤 换肤 配色 skin ${skins.map((s) => `${s.name} ${s.desc}`).join(" ")}`;
        const showSkins = matchesSearch(skinKws, q);
        if (showSkins) matchedRowCount++;

        if (rows.length || showChartTypes || showSkins) {
          blocks.push(`
            <section class="settings-section-block" data-sec="appearance">
              ${!searching ? `<h2 class="settings-sec-title">🎨 外观与日夜主题</h2><p class="settings-sec-sub">自由切换白天模式 / 黑夜模式、K 线形态、画布主题皮肤与涨跌颜色极性，多屏窗口即时同步。</p>` : ""}
              ${rows.length ? `<div class="settings-card">${rows.join("")}</div>` : ""}
              ${
                showChartTypes
                  ? `<div class="settings-card">
                      <div class="settings-card-title"><span>${hl("K 线形态 (Chart Type)", q)}</span>${searching ? `<span class="settings-sec-badge">外观与日夜主题</span>` : `<span class="muted" style="font-size:11.5px;">主图与多图副画布即时同步</span>`}</div>
                      <div class="settings-ctype-grid">
                        ${CHART_TYPES.map(
                          (ct) => `
                          <button type="button" class="settings-ctype-btn ${activeCtype === ct.id ? "active" : ""}" data-set-ctype="${ct.id}">
                            <span class="ctype-glyph">${ct.svg}</span>
                            <div style="min-width:0;">
                              <div class="ctype-lbl-main">${hl(ct.label, q)}</div>
                              <div class="ctype-lbl-sub">${hl(ct.sub, q)}</div>
                            </div>
                          </button>`
                        ).join("")}
                      </div>
                    </div>`
                  : ""
              }
              ${
                showSkins
                  ? `<div class="settings-card">
                      <div class="settings-card-title"><span>${hl("K 线画布主题皮肤", q)}</span>${searching ? `<span class="settings-sec-badge">外观与日夜主题</span>` : `<span class="muted" style="font-size:11.5px;">共 ${skins.length} 套专业配色</span>`}</div>
                      <div class="settings-skin-grid">
                        ${skins
                          .map(
                            (sk) => `
                          <button class="settings-skin-card ${sk.id === cfg.skinId ? "active" : ""}" data-set-skin="${sk.id}">
                            <span class="skin-swatch" style="background:${sk.bg};border-color:${sk.maColors?.ma10 || "#2962ff"};width:30px;height:22px;"></span>
                            <div style="min-width:0;">
                              <div style="font-size:12.5px;font-weight:700;color:var(--text-bright);">${hl(sk.name, q)}</div>
                              <div class="muted" style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${hl(sk.desc, q)}</div>
                            </div>
                          </button>`
                          )
                          .join("")}
                      </div>
                    </div>`
                  : ""
              }
            </section>
          `);
        }
      }

      // 2. WATCHLIST COLUMNS & HEADER SETTINGS
      if (showSec("watchlist")) {
        const wlCols = cfg.watchlistColumns || ["latest", "change", "change_pct"];
        const wlKw = `watchlist 自选表头 列 字段 筛选 排序 板块 行业 ${wlCatalog.map((c) => `${c.label} ${c.desc} ${c.key}`).join(" ")}`;
        if (matchesSearch(wlKw, q)) {
          matchedRowCount++;
          const enabledSet = new Set(wlCols);
          const ordered = [
            ...wlCols.filter((k) => wlCatalog.some((c) => c.key === k)),
            ...wlCatalog.map((c) => c.key).filter((k) => !enabledSet.has(k)),
          ];
          const byKey = new Map(wlCatalog.map((c) => [c.key, c]));

          blocks.push(`
            <section class="settings-section-block" data-sec="watchlist">
              ${!searching ? `<h2 class="settings-sec-title">📊 Watchlist 自选表头与列设置</h2><p class="settings-sec-sub">自由定制左侧自选列表的表头显示列与顺序（如板块、换手率、量比、成交额、市值、PE、ROE），点击任意表头即可排序。</p>` : ""}
              <div class="settings-card">
                <div class="settings-card-title">
                  <span>${hl(`自选表头展示列 (已选 ${wlCols.length} / ${wlCatalog.length} 列)`, q)}</span>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                    ${searching ? `<span class="settings-sec-badge">Watchlist 表头</span>` : ""}
                    ${WL_COL_PRESETS.map((p) => `<button class="tv-btn ghost xs" data-wlcol-preset="${p.id}">${esc(p.label)}</button>`).join("")}
                  </div>
                </div>
                <div class="shortlist-fields-list" style="max-height:330px;">
                  ${ordered
                    .map((key) => {
                      const meta = byKey.get(key);
                      if (!meta) return "";
                      const on = enabledSet.has(key);
                      const enIdx = wlCols.indexOf(key);
                      return `
                        <div class="sf-item-row ${on ? "enabled" : ""}">
                          <label class="sf-item-left">
                            <input type="checkbox" data-wlcol-chk="${key}" ${on ? "checked" : ""} />
                            <div>
                              <div style="font-size:12.5px;font-weight:600;color:var(--text-bright);">${hl(meta.label, q)}</div>
                              <div class="muted" style="font-size:11px;">${hl(meta.desc, q)}</div>
                            </div>
                          </label>
                          ${
                            on
                              ? `<div class="sf-order-btns">
                                  <button class="tv-btn ghost xs" data-wlcol-move="${key}" data-dir="-1" ${enIdx <= 0 ? "disabled" : ""} title="左移">↑</button>
                                  <button class="tv-btn ghost xs" data-wlcol-move="${key}" data-dir="1" ${enIdx >= wlCols.length - 1 ? "disabled" : ""} title="右移">↓</button>
                                </div>`
                              : `<span class="muted" style="font-size:11px;">未显示</span>`
                          }
                        </div>`;
                    })
                    .join("")}
                </div>
              </div>
            </section>
          `);
        }
      }

      // 3. K-LINE SHORTLIST FLOATING WINDOW
      if (showSec("shortlist")) {
        const sl = cfg.shortlist || {};
        const slBaseKw = `K线悬浮窗 shortlist 可拖动 悬浮 浮窗 查价框 透明度 紧凑 重置坐标 ${slCatalog.map((c) => `${c.label} ${c.desc} ${c.key}`).join(" ")}`;
        if (matchesSearch(slBaseKw, q)) {
          matchedRowCount++;
          const enabledSet = new Set(sl.fields || []);
          const orderedKeys = [
            ...(sl.fields || []).filter((k) => slCatalog.some((it) => it.key === k)),
            ...slCatalog.map((it) => it.key).filter((k) => !enabledSet.has(k)),
          ];
          const byKey = new Map(slCatalog.map((it) => [it.key, it]));
          const previewHtml = ctx.renderShortlistPreviewHtml ? ctx.renderShortlistPreviewHtml() : "";

          blocks.push(`
            <section class="settings-section-block" data-sec="shortlist">
              ${!searching ? `<h2 class="settings-sec-title">📌 K 线悬浮窗 (Shortlist) 参数定制</h2><p class="settings-sec-sub">全屏自由拖动、可覆盖在左侧自选/工具栏/右侧盘口之上的简明查价窗，随鼠标或左右箭头实时跳动。</p>` : ""}
              <div class="settings-card">
                <div class="settings-card-title"><span>${hl("悬浮窗基础行为", q)}</span>${searching ? `<span class="settings-sec-badge">K线悬浮窗</span>` : ""}</div>
                <div class="settings-row">
                  <div>
                    <div class="settings-row-title">${hl("启用可拖动 K 线悬浮窗", q)}</div>
                    <div class="settings-row-desc">${hl("在超级图表上显示可全屏自由拖动的简明参数小窗（工具栏亦可一键显隐）", q)}</div>
                  </div>
                  <label class="qt-toggle">
                    <input id="set-sl-enabled" type="checkbox" ${sl.enabled !== false ? "checked" : ""} />
                    <span class="qt-toggle-slider"></span>
                  </label>
                </div>

                <div class="settings-row">
                  <div>
                    <div class="settings-row-title">${hl("悬浮窗排版风格", q)}</div>
                    <div class="settings-row-desc">${hl("标准竖条（参考东方财富两行卡片）或单行紧凑（极小占位）", q)}</div>
                  </div>
                  <div class="tv-seg-toggle">
                    <button class="tv-seg-btn ${!sl.compact ? "active" : ""}" data-sl-compact="0">标准竖条</button>
                    <button class="tv-seg-btn ${sl.compact ? "active" : ""}" data-sl-compact="1">极简紧凑</button>
                  </div>
                </div>

                <div class="settings-row">
                  <div>
                    <div class="settings-row-title">${hl("悬浮窗背景不透明度", q)}</div>
                    <div class="settings-row-desc">${hl("调低透明度可透视背后 K 线或盘口内容", q)}</div>
                  </div>
                  <div style="display:flex;align-items:center;gap:10px;">
                    <input id="set-sl-opacity" type="range" min="55" max="100" value="${Math.round((sl.opacity ?? 0.88) * 100)}" style="width:140px;" />
                    <span id="set-sl-opacity-lbl" class="num" style="min-width:38px;text-align:right;font-weight:600;">${Math.round((sl.opacity ?? 0.88) * 100)}%</span>
                  </div>
                </div>

                <div class="settings-row">
                  <div>
                    <div class="settings-row-title">${hl("恢复悬浮窗默认位置", q)}</div>
                    <div class="settings-row-desc">当前视口坐标：X=${Math.round(sl.pos?.x ?? 306)}px, Y=${Math.round(sl.pos?.y ?? 205)}px</div>
                  </div>
                  <button id="set-sl-reset-pos" class="tv-btn ghost sm">↺ 重置坐标</button>
                </div>
              </div>

              <div class="settings-card">
                <div class="settings-card-title">
                  <span>${hl(`自定义 Shortlist 展示参数 (已选 ${(sl.fields || []).length} / ${slCatalog.length} 项)`, q)}</span>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${SHORTLIST_PRESETS.map((pr) => `<button class="tv-btn ghost xs" data-sl-preset="${pr.id}">${esc(pr.label)}</button>`).join("")}
                  </div>
                </div>

                <div class="shortlist-cfg-grid">
                  <div class="shortlist-fields-list">
                    ${orderedKeys
                      .map((key) => {
                        const meta = byKey.get(key);
                        if (!meta) return "";
                        const on = enabledSet.has(key);
                        const enIdx = (sl.fields || []).indexOf(key);
                        return `
                          <div class="sf-item-row ${on ? "enabled" : ""}">
                            <label class="sf-item-left">
                              <input type="checkbox" data-sf-chk="${key}" ${on ? "checked" : ""} />
                              <div>
                                <div style="font-size:12.5px;font-weight:600;color:var(--text-bright);">${hl(meta.label, q)}</div>
                                <div class="muted" style="font-size:11px;">${hl(meta.desc, q)}</div>
                              </div>
                            </label>
                            ${
                              on
                                ? `<div class="sf-order-btns">
                                    <button class="tv-btn ghost xs" data-sf-move="${key}" data-dir="-1" ${enIdx <= 0 ? "disabled" : ""} title="上移">↑</button>
                                    <button class="tv-btn ghost xs" data-sf-move="${key}" data-dir="1" ${enIdx >= (sl.fields || []).length - 1 ? "disabled" : ""} title="下移">↓</button>
                                  </div>`
                                : `<span class="muted" style="font-size:11px;">未启用</span>`
                            }
                          </div>`;
                      })
                      .join("")}
                  </div>

                  <div class="shortlist-preview-stage">
                    <div class="muted" style="font-size:11.5px;font-weight:600;">实时预览效果</div>
                    <div class="ksf-window ${sl.compact ? "compact" : ""}" style="--ksf-alpha:${sl.opacity ?? 0.88};">
                      <div class="ksf-header">
                        <span class="ksf-drag-lbl">⋮⋮ 可拖动</span>
                        <div class="ksf-hdr-btns"><span class="ksf-mini-btn">×</span></div>
                      </div>
                      <div class="ksf-body num">${previewHtml}</div>
                    </div>
                    <div class="muted" style="font-size:10.5px;text-align:center;line-height:1.45;">可在整个屏幕内自由拖动并覆盖其他区域</div>
                  </div>
                </div>
              </div>
            </section>
          `);
        }
      }

      // 4. LAYOUT & ORDERBOOK
      if (showSec("layout")) {
        const indLabels = [
          ["ma5", "MA5 攻击线"],
          ["ma10", "MA10 操盘线"],
          ["ma20", "MA20 生命线"],
          ["ma60", "MA60 决策线"],
          ["boll", "BOLL 布林带"],
          ["vol", "成交量 VOL"],
          ["macd", "MACD 副图"],
          ["rsi", "RSI 副图"],
        ];
        const cTypes = [
          ["candles", "实心蜡烛"],
          ["hollow", "空心蜡烛"],
          ["bars", "美国线 OHLC"],
          ["heikin", "平均K线 HA"],
          ["area", "渐变面积图"],
          ["line", "收盘折线"],
        ];

        const lRows = [];
        if (matchesSearch("视图编辑 自定义视图 多视图回放 拖拽 骨架 侧边栏 收起 上下左右 dock view editor replay", q)) {
          matchedRowCount++;
          lRows.push(`
            <div class="settings-row">
              <div>
                <div class="settings-row-title">${hl("可视化视图编辑器 (多视图回放与四向停靠)", q)}</div>
                <div class="settings-row-desc">${hl("通过拖拽左侧模块标签到骨架画布，自由编排多图同步回放与上下左右侧边栏（侧边栏收起按钮按位置自动挂载）", q)}</div>
              </div>
              <button id="set-open-view-editor" class="tv-btn primary sm">🧩 打开视图编辑器</button>
            </div>
          `);
        }
        if (matchesSearch("watchlist 自选表 停靠位置 左侧栏 右侧栏 布局 layout", q)) {
          matchedRowCount++;
          lRows.push(`
            <div class="settings-row">
              <div>
                <div class="settings-row-title">${hl("Watchlist 自选表停靠位置", q)}</div>
                <div class="settings-row-desc">${hl("推荐停靠在左侧栏，全高展示自选股并与右侧东方财富盘口形成黄金三栏布局", q)}</div>
              </div>
              <div class="tv-seg-toggle">
                <button class="tv-seg-btn ${cfg.watchlistPosition !== "right" ? "active" : ""}" data-set-wlpos="left">左侧栏 (推荐)</button>
                <button class="tv-seg-btn ${cfg.watchlistPosition === "right" ? "active" : ""}" data-set-wlpos="right">右侧栏顶部</button>
              </div>
            </div>
            <div class="settings-row">
              <div>
                <div class="settings-row-title">${hl("展开左侧自选表", q)}</div>
                <div class="settings-row-desc">${hl("收起后可在窗口最左边缘点击「自选 ▸」随时唤出", q)}</div>
              </div>
              <label class="qt-toggle">
                <input id="set-left-open" type="checkbox" ${!cfg.leftCollapsed ? "checked" : ""} />
                <span class="qt-toggle-slider"></span>
              </label>
            </div>
          `);
        }
        if (matchesSearch("右侧栏 东方财富盘口 全维投研详情 五档 十档 盘口 买卖委托 orderbook", q)) {
          matchedRowCount++;
          lRows.push(`
            <div class="settings-row">
              <div>
                <div class="settings-row-title">${hl("右侧栏默认详情视图", q)}</div>
                <div class="settings-row-desc">${hl("东方财富双栏盘口（五/十档+高密度盘口+异动+逐笔）或 TradingView 全维投研详情", q)}</div>
              </div>
              <div class="tv-seg-toggle">
                <button class="tv-seg-btn ${cfg.rightDefaultMode !== "full_details" ? "active" : ""}" data-set-rmode="eastmoney">东方财富盘口</button>
                <button class="tv-seg-btn ${cfg.rightDefaultMode === "full_details" ? "active" : ""}" data-set-rmode="full_details">全维投研详情</button>
              </div>
            </div>
            <div class="settings-row">
              <div>
                <div class="settings-row-title">${hl("盘口买卖委托档位", q)}</div>
                <div class="settings-row-desc">${hl("切换五档经典盘口或十档深度视图", q)}</div>
              </div>
              <div class="tv-seg-toggle">
                <button class="tv-seg-btn ${Number(cfg.orderbookLevels || 5) === 5 ? "active" : ""}" data-set-oblv="5">五档盘口</button>
                <button class="tv-seg-btn ${Number(cfg.orderbookLevels || 5) === 10 ? "active" : ""}" data-set-oblv="10">十档深度</button>
              </div>
            </div>
          `);
        }

        const showIndCard = matchesSearch("默认 K线形态 蜡烛 美国线 面积图 折线 指标 MA5 MA10 MA20 MA60 BOLL VOL MACD RSI", q);
        if (showIndCard) matchedRowCount++;

        if (lRows.length || showIndCard) {
          blocks.push(`
            <section class="settings-section-block" data-sec="layout">
              ${!searching ? `<h2 class="settings-sec-title">📐 布局与盘口偏好</h2><p class="settings-sec-sub">调整自选列表停靠位置、右侧盘口档位与图表默认形态及指标组合。</p>` : ""}
              ${lRows.length ? `<div class="settings-card"><div class="settings-card-title"><span>${hl("工作台分栏与盘口", q)}</span>${searching ? `<span class="settings-sec-badge">布局与盘口</span>` : ""}</div>${lRows.join("")}</div>` : ""}
              ${
                showIndCard
                  ? `<div class="settings-card">
                      <div class="settings-card-title"><span>${hl("默认 K 线形态与叠加指标", q)}</span>${searching ? `<span class="settings-sec-badge">布局与盘口</span>` : ""}</div>
                      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
                        ${cTypes.map(([k, lbl]) => `<button class="pop-chip ${cfg.chartType === k ? "active" : ""}" data-set-ctype="${k}">${hl(lbl, q)}</button>`).join("")}
                      </div>
                      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px;">
                        ${indLabels
                          .map(
                            ([k, lbl]) => `
                          <label class="sf-item-row ${cfg.indicators?.[k] ? "enabled" : ""}" style="cursor:pointer;">
                            <span style="display:flex;align-items:center;gap:6px;font-size:12px;">
                              <input type="checkbox" data-set-ind="${k}" ${cfg.indicators?.[k] ? "checked" : ""} />
                              <span>${hl(lbl, q)}</span>
                            </span>
                          </label>`
                          )
                          .join("")}
                      </div>
                    </div>`
                  : ""
              }
            </section>
          `);
        }
      }

      // 5. KEYBOARD FLOW & MULTI-SCREEN ROUTING
      if (showSec("keyboard")) {
        const kb = cfg.keyboard || {};
        const kbKw = "键盘流 快捷键 小箭头 方向键 缩放 翻股 键盘精灵 盲打 F5 F8 F10 分屏 多显示器 鼠标焦点 keyboard shortcut arrow split";
        if (matchesSearch(kbKw, q)) {
          matchedRowCount++;
          const shortcuts = [
            ["← / →", "逐根移动 K 线十字光标（同步悬浮窗）"],
            ["Shift + ← / →", "快速步进 10 根 K 线"],
            ["↑ / ↓", kb.upDownMode === "watchlist" ? "切换上一只 / 下一只自选股" : "放大 / 缩小 K 线（A股经典）"],
            ["PageUp / PageDown", "快速翻阅上一只 / 下一只自选股"],
            ["直接敲代码 / 拼音", "右下角盲打呼出「键盘精灵」"],
            ["F5 / Space", "分时图 ↔ 日K线 一键切换"],
            ["F8", "循环切换周期（分时/5m/15m/30m/1h/日/周/月）"],
            ["F10", "打开当前标的 7 维财务与基本面"],
            ["+ / -", "放大 / 缩小 K 线视野"],
            ["Home / End", "跳至最老 / 最新一根 K 线"],
            ["Alt + A", "新建条件警报"],
            ["Esc", "退出十字光标 / 关闭键盘精灵与弹窗"],
          ];
          blocks.push(`
            <section class="settings-section-block" data-sec="keyboard">
              ${!searching ? `<h2 class="settings-sec-title">⌨️ 键盘流与多显示器分屏路由</h2><p class="settings-sec-sub">复刻东方财富 / 同花顺桌面端高效键盘流操作；开启分屏后自动感知鼠标所在显示器，键盘精准操控对应屏幕的图表。</p>` : ""}
              <div class="settings-card">
                <div class="settings-card-title"><span>${hl("方向键与键盘精灵偏好", q)}</span>${searching ? `<span class="settings-sec-badge">键盘流与多屏</span>` : ""}</div>
                <div class="settings-row">
                  <div>
                    <div class="settings-row-title">${hl("上下方向键 (↑ / ↓) 默认功能", q)}</div>
                    <div class="settings-row-desc">${hl("东方财富/同花顺经典为 ↑↓ 缩放 K 线、PgUp/PgDn 翻股；也可切换为 ↑↓ 直接翻自选股", q)}</div>
                  </div>
                  <div class="tv-seg-toggle">
                    <button class="tv-seg-btn ${kb.upDownMode !== "watchlist" ? "active" : ""}" data-kb-ud="zoom">缩放K线 (东财经典)</button>
                    <button class="tv-seg-btn ${kb.upDownMode === "watchlist" ? "active" : ""}" data-kb-ud="watchlist">上下翻自选股</button>
                  </div>
                </div>
                <div class="settings-row">
                  <div>
                    <div class="settings-row-title">${hl("启用盲打「键盘精灵」", q)}</div>
                    <div class="settings-row-desc">${hl("主界面直接敲数字代码（如 600519）或拼音首字母（如 GZMT）即右下角弹出检索", q)}</div>
                  </div>
                  <label class="qt-toggle">
                    <input id="set-kb-wizard" type="checkbox" ${kb.wizardEnabled !== false ? "checked" : ""} />
                    <span class="qt-toggle-slider"></span>
                  </label>
                </div>
                <div class="settings-row">
                  <div>
                    <div class="settings-row-title">${hl("F5 切换分时 / 日K线", q)}</div>
                    <div class="settings-row-desc">${hl("接管 F5 键实现 A 股软件经典分时↔日K切换（刷新网页请用 Cmd/Ctrl+R）", q)}</div>
                  </div>
                  <label class="qt-toggle">
                    <input id="set-kb-f5" type="checkbox" ${kb.captureF5 !== false ? "checked" : ""} />
                    <span class="qt-toggle-slider"></span>
                  </label>
                </div>
                <div class="settings-row">
                  <div>
                    <div class="settings-row-title">${hl("多显示器分屏鼠标感知键盘路由", q)}</div>
                    <div class="settings-row-desc">${hl("点击顶栏「分屏」克隆页面拖到外接显示器后，鼠标滑到哪块屏幕，键盘流即自动操控该屏图表", q)}</div>
                  </div>
                  <label class="qt-toggle">
                    <input id="set-kb-multiscreen" type="checkbox" ${kb.multiScreenRoute !== false ? "checked" : ""} />
                    <span class="qt-toggle-slider"></span>
                  </label>
                </div>
              </div>

              <div class="settings-card">
                <div class="settings-card-title"><span>${hl("键盘流快捷键总览", q)}</span></div>
                <div class="kbd-grid">
                  ${shortcuts
                    .map(
                      ([k, d]) => `
                    <div class="kbd-item">
                      <span>${hl(d, q)}</span>
                      <span class="kbd-key">${esc(k)}</span>
                    </div>`
                    )
                    .join("")}
                </div>
              </div>
            </section>
          `);
        }
      }

      // 6. ALERTS & SOUND
      if (showSec("alerts")) {
        const snd = cfg.sound || {};
        const alKw = `提醒 警报 提示音 音效 音量 弹窗 toast sound audio ${soundPacks.map((p) => p.name).join(" ")}`;
        if (matchesSearch(alKw, q)) {
          matchedRowCount++;
          blocks.push(`
            <section class="settings-section-block" data-sec="alerts">
              ${!searching ? `<h2 class="settings-sec-title">🔔 提醒与提示音效</h2><p class="settings-sec-sub">集中管理警报提示音开关、音量、音效包试听与右下角紧急异动 Toast 卡片。</p>` : ""}
              <div class="settings-card">
                <div class="settings-card-title"><span>${hl("声音与桌面提醒", q)}</span>${searching ? `<span class="settings-sec-badge">提醒与音效</span>` : ""}</div>
                <div class="settings-row">
                  <div>
                    <div class="settings-row-title">${hl("开启警报触发提示音", q)}</div>
                    <div class="settings-row-desc">${hl("当条件警报或盘中异动触发时播放提示音", q)}</div>
                  </div>
                  <label class="qt-toggle">
                    <input id="set-snd-en" type="checkbox" ${snd.enabled !== false ? "checked" : ""} />
                    <span class="qt-toggle-slider"></span>
                  </label>
                </div>
                <div class="settings-row">
                  <div>
                    <div class="settings-row-title">${hl("提示音量", q)}</div>
                    <div class="settings-row-desc">${hl("拖动调节警报提示音播放音量", q)}</div>
                  </div>
                  <div style="display:flex;align-items:center;gap:10px;">
                    <input id="set-snd-vol" type="range" min="10" max="100" value="${Math.round((snd.volume ?? 0.65) * 100)}" style="width:140px;" />
                    <span id="set-snd-vol-lbl" class="num" style="min-width:38px;text-align:right;font-weight:600;">${Math.round((snd.volume ?? 0.65) * 100)}%</span>
                  </div>
                </div>
                <div class="settings-row">
                  <div>
                    <div class="settings-row-title">${hl("右下角紧急异动 Toast 弹窗", q)}</div>
                    <div class="settings-row-desc">${hl("在异动或策略信号触发时于右下角弹出点击直达卡片（最多 2 条）", q)}</div>
                  </div>
                  <label class="qt-toggle">
                    <input id="set-toast-en" type="checkbox" ${cfg.toastsEnabled !== false ? "checked" : ""} />
                    <span class="qt-toggle-slider"></span>
                  </label>
                </div>
              </div>
              <div class="settings-card">
                <div class="settings-card-title"><span>${hl("音效包选择 (点击即可试听)", q)}</span></div>
                <div style="display:flex;flex-direction:column;gap:6px;">
                  ${soundPacks
                    .map(
                      (p) => `
                    <div class="sf-item-row ${p.id === snd.pack ? "enabled" : ""}" style="cursor:pointer;" data-set-spack="${p.id}">
                      <span style="font-size:13px;font-weight:600;color:var(--text-bright);">${hl(p.name, q)}</span>
                      <button class="tv-btn ghost xs" data-test-spack="${p.id}">🔊 试听</button>
                    </div>`
                    )
                    .join("")}
                </div>
              </div>
            </section>
          `);
        }
      }

      // 7. AI & MODEL ROUTING
      if (showSec("ai")) {
        const st = poolInfo?.settings || {};
        const aiKw = "AI 助手 模型 大模型 GPT OAuth 共享号池 API Key DeepSeek OpenAI Base URL";
        if (matchesSearch(aiKw, q)) {
          matchedRowCount++;
          blocks.push(`
            <section class="settings-section-block" data-sec="ai">
              ${!searching ? `<h2 class="settings-sec-title">✨ AI 助手与模型路由</h2><p class="settings-sec-sub">配置框选 K 线问 AI 与个股四维投研所使用的大模型通道及 ChatGPT OAuth 共享号池。</p>` : ""}
              <div class="settings-card">
                <div class="settings-card-title">
                  <span>${hl("ChatGPT OAuth 多人共享订阅号池", q)}</span>
                  <button id="set-open-pool-modal" class="tv-btn primary sm">✨ 打开完整号池管理中心</button>
                </div>
                <div class="pool-kpi-strip" style="margin-bottom:0;">
                  <div class="pool-kpi-box">
                    <div class="pool-kpi-lbl">在线健康账号</div>
                    <div class="pool-kpi-val num" style="color:var(--dn);">${poolInfo?.active_accounts || 0} / ${poolInfo?.total_accounts || 0}</div>
                  </div>
                  <div class="pool-kpi-box">
                    <div class="pool-kpi-lbl">5小时均余额度</div>
                    <div class="pool-kpi-val num">${(poolInfo?.accounts || []).length ? `${poolInfo.avg_remaining_5h_pct}%` : "—"}</div>
                  </div>
                  <div class="pool-kpi-box">
                    <div class="pool-kpi-lbl">当前推理通道</div>
                    <div class="pool-kpi-val" style="font-size:13px;">${esc(st.provider_mode || "auto")}</div>
                  </div>
                  <div class="pool-kpi-box">
                    <div class="pool-kpi-lbl">当前号池模型</div>
                    <div class="pool-kpi-val num" style="font-size:13px;">${esc(st.pool_model || "gpt-5.2")}</div>
                  </div>
                </div>
              </div>
              <div class="settings-card">
                <div class="settings-card-title"><span>${hl("外部 OpenAI 兼容 API 快速配置", q)}</span></div>
                <div class="tv-row-2">
                  <div class="tv-field">
                    <label>Base URL</label>
                    <input id="set-ai-url" type="text" value="${esc(st.custom_base_url || "")}" placeholder="https://api.deepseek.com/v1" />
                  </div>
                  <div class="tv-field">
                    <label>Model 名称</label>
                    <input id="set-ai-model" type="text" value="${esc(st.custom_model || "deepseek-chat")}" placeholder="deepseek-chat" />
                  </div>
                </div>
                <div class="tv-field">
                  <label>API Key (留空不修改已保存密钥)</label>
                  <input id="set-ai-key" type="password" placeholder="sk-..." />
                </div>
                <div style="display:flex;align-items:center;justify-content:space-between;margin-top:8px;">
                  <span id="set-ai-msg" class="muted" style="font-size:12px;"></span>
                  <button id="set-ai-save" class="tv-btn primary sm">💾 保存 API 配置</button>
                </div>
              </div>
            </section>
          `);
        }
      }

      // 8. EXPORT & RESET
      if (showSec("reset")) {
        if (matchesSearch("导出 备份 JSON 重置 恢复默认 出厂设置 reset export", q)) {
          matchedRowCount++;
          blocks.push(`
            <section class="settings-section-block" data-sec="reset">
              ${!searching ? `<h2 class="settings-sec-title">🔄 配置导出与出厂重置</h2><p class="settings-sec-sub">所有终端界面偏好存储在浏览器本地 localStorage，可随时导出备份或一键恢复默认。</p>` : ""}
              <div class="settings-card">
                <div class="settings-row">
                  <div>
                    <div class="settings-row-title">${hl("复制当前全部配置 (JSON)", q)}</div>
                    <div class="settings-row-desc">${hl("包含主题、自选表头、悬浮窗参数、键盘流、布局与音效设置", q)}</div>
                  </div>
                  <button id="set-export-json" class="tv-btn ghost sm">📋 复制 JSON</button>
                </div>
                <div class="settings-row">
                  <div>
                    <div class="settings-row-title">${hl("恢复默认出厂设置", q)}</div>
                    <div class="settings-row-desc">${hl("重置主题为黑夜模式、Watchlist 在左侧、东方财富盘口、默认表头与悬浮窗参数", q)}</div>
                  </div>
                  <button id="set-reset-all" class="tv-btn ghost sm" style="color:var(--up);border-color:var(--up);">↺ 恢复默认设置</button>
                </div>
              </div>
            </section>
          `);
        }
      }

      const cntEl = container.querySelector("#settings-search-count");
      if (cntEl) {
        cntEl.textContent = searching
          ? matchedRowCount > 0
            ? `搜索「${q}」共命中 ${matchedRowCount} 个设置模块`
            : `未找到与「${q}」匹配的设置项`
          : activeSec === "all"
          ? "当前为一页总览模式 · 全部设置均集中在此，亦可点上方快捷词快速检索"
          : `当前查看：${SECTIONS.find((s) => s.id === activeSec)?.label || ""}`;
      }

      if (!blocks.length) {
        host.innerHTML = `
          <div class="settings-card" style="text-align:center;padding:34px 20px;">
            <div style="font-size:15px;font-weight:700;color:var(--text-bright);margin-bottom:6px;">未找到与「${esc(q)}」相关的设置</div>
            <div class="muted" style="font-size:12px;margin-bottom:14px;">试试搜索：白天模式、自选表头、换手率、悬浮窗、键盘流、分屏、十档盘口、音效、AI</div>
            <button id="set-empty-clear" class="tv-btn primary sm">清空搜索查看全部设置</button>
          </div>
        `;
        const cBtn = host.querySelector("#set-empty-clear");
        if (cBtn) {
          cBtn.onclick = () => {
            searchQuery = "";
            const inp = container.querySelector("#settings-search-input");
            if (inp) inp.value = "";
            container.querySelector("#settings-search-clear")?.classList.add("hidden");
            drawContent();
          };
        }
        return;
      }

      host.innerHTML = blocks.join("");
      if (scroller) scroller.scrollTop = prevScroll;

      // Bind Appearance
      host.querySelectorAll("[data-set-theme]").forEach((el) => {
        el.onclick = () => {
          ctx.updateConfig && ctx.updateConfig({ themeMode: el.dataset.setTheme });
          drawContent();
        };
      });
      host.querySelectorAll("[data-set-pol]").forEach((b) => {
        b.onclick = () => {
          ctx.updateConfig && ctx.updateConfig({ polarity: b.dataset.setPol });
          drawContent();
        };
      });
      host.querySelectorAll("[data-set-den]").forEach((b) => {
        b.onclick = () => {
          ctx.updateConfig && ctx.updateConfig({ density: b.dataset.setDen });
          drawContent();
        };
      });
      host.querySelectorAll("[data-set-ctype]").forEach((b) => {
        b.onclick = () => {
          ctx.updateConfig && ctx.updateConfig({ chartType: b.dataset.setCtype });
          drawContent();
        };
      });
      host.querySelectorAll("[data-set-skin]").forEach((b) => {
        b.onclick = () => {
          ctx.updateConfig && ctx.updateConfig({ skinId: b.dataset.setSkin });
          drawContent();
        };
      });

      // Bind Watchlist Header Columns
      host.querySelectorAll("[data-wlcol-preset]").forEach((b) => {
        b.onclick = () => {
          const pr = WL_COL_PRESETS.find((x) => x.id === b.dataset.wlcolPreset);
          if (pr) {
            ctx.updateConfig && ctx.updateConfig({ watchlistColumns: pr.cols.slice() });
            drawContent();
          }
        };
      });
      host.querySelectorAll("[data-wlcol-chk]").forEach((chk) => {
        chk.onchange = () => {
          const curCols = (ctx.getConfig().watchlistColumns || ["latest", "change", "change_pct"]).slice();
          const k = chk.dataset.wlcolChk;
          if (chk.checked) {
            if (!curCols.includes(k)) curCols.push(k);
          } else if (curCols.length > 1) {
            const idx = curCols.indexOf(k);
            if (idx >= 0) curCols.splice(idx, 1);
          }
          ctx.updateConfig && ctx.updateConfig({ watchlistColumns: curCols });
          drawContent();
        };
      });
      host.querySelectorAll("[data-wlcol-move]").forEach((b) => {
        b.onclick = () => {
          const curCols = (ctx.getConfig().watchlistColumns || ["latest", "change", "change_pct"]).slice();
          const k = b.dataset.wlcolMove;
          const dir = Number(b.dataset.dir);
          const idx = curCols.indexOf(k);
          const next = idx + dir;
          if (idx >= 0 && next >= 0 && next < curCols.length) {
            [curCols[idx], curCols[next]] = [curCols[next], curCols[idx]];
            ctx.updateConfig && ctx.updateConfig({ watchlistColumns: curCols });
            drawContent();
          }
        };
      });

      // Bind Shortlist
      const slEn = host.querySelector("#set-sl-enabled");
      if (slEn) {
        slEn.onchange = (e) => {
          ctx.updateShortlist && ctx.updateShortlist({ enabled: e.target.checked });
          drawContent();
        };
      }
      host.querySelectorAll("[data-sl-compact]").forEach((b) => {
        b.onclick = () => {
          ctx.updateShortlist && ctx.updateShortlist({ compact: b.dataset.slCompact === "1" });
          drawContent();
        };
      });
      const slOp = host.querySelector("#set-sl-opacity");
      if (slOp) {
        slOp.oninput = (e) => {
          const val = Number(e.target.value) / 100;
          const lbl = host.querySelector("#set-sl-opacity-lbl");
          if (lbl) lbl.textContent = `${e.target.value}%`;
          const prevBox = host.querySelector(".shortlist-preview-stage .ksf-window");
          if (prevBox) prevBox.style.setProperty("--ksf-alpha", String(val));
          ctx.updateShortlist && ctx.updateShortlist({ opacity: val });
        };
      }
      const slReset = host.querySelector("#set-sl-reset-pos");
      if (slReset) {
        slReset.onclick = () => {
          ctx.updateShortlist && ctx.updateShortlist({ pos: { x: 306, y: 205 } });
          drawContent();
        };
      }
      host.querySelectorAll("[data-sl-preset]").forEach((b) => {
        b.onclick = () => {
          const pr = SHORTLIST_PRESETS.find((x) => x.id === b.dataset.slPreset);
          if (pr) {
            ctx.updateShortlist && ctx.updateShortlist({ fields: pr.fields.slice() });
            drawContent();
          }
        };
      });
      host.querySelectorAll("[data-sf-chk]").forEach((chk) => {
        chk.onchange = () => {
          const curFields = (ctx.getConfig().shortlist?.fields || []).slice();
          const k = chk.dataset.sfChk;
          if (chk.checked) {
            if (!curFields.includes(k)) curFields.push(k);
          } else {
            const idx = curFields.indexOf(k);
            if (idx >= 0) curFields.splice(idx, 1);
          }
          ctx.updateShortlist && ctx.updateShortlist({ fields: curFields });
          drawContent();
        };
      });
      host.querySelectorAll("[data-sf-move]").forEach((b) => {
        b.onclick = () => {
          const curFields = (ctx.getConfig().shortlist?.fields || []).slice();
          const k = b.dataset.sfMove;
          const dir = Number(b.dataset.dir);
          const idx = curFields.indexOf(k);
          const next = idx + dir;
          if (idx >= 0 && next >= 0 && next < curFields.length) {
            [curFields[idx], curFields[next]] = [curFields[next], curFields[idx]];
            ctx.updateShortlist && ctx.updateShortlist({ fields: curFields });
            drawContent();
          }
        };
      });

      // Bind Layout
      const openVeBtn = host.querySelector("#set-open-view-editor");
      if (openVeBtn) openVeBtn.onclick = () => ctx.openViewEditor && ctx.openViewEditor();
      host.querySelectorAll("[data-set-wlpos]").forEach((b) => {
        b.onclick = () => {
          ctx.updateConfig && ctx.updateConfig({ watchlistPosition: b.dataset.setWlpos });
          drawContent();
        };
      });
      const leftOpen = host.querySelector("#set-left-open");
      if (leftOpen) {
        leftOpen.onchange = (e) => {
          ctx.updateConfig && ctx.updateConfig({ leftCollapsed: !e.target.checked });
          drawContent();
        };
      }
      host.querySelectorAll("[data-set-rmode]").forEach((b) => {
        b.onclick = () => {
          ctx.updateConfig && ctx.updateConfig({ rightDefaultMode: b.dataset.setRmode });
          drawContent();
        };
      });
      host.querySelectorAll("[data-set-oblv]").forEach((b) => {
        b.onclick = () => {
          ctx.updateConfig && ctx.updateConfig({ orderbookLevels: Number(b.dataset.setOblv) });
          drawContent();
        };
      });
      host.querySelectorAll("[data-set-ctype]").forEach((b) => {
        b.onclick = () => {
          ctx.updateConfig && ctx.updateConfig({ chartType: b.dataset.setCtype });
          drawContent();
        };
      });
      host.querySelectorAll("[data-set-ind]").forEach((chk) => {
        chk.onchange = () => {
          const curInd = { ...(ctx.getConfig().indicators || {}) };
          curInd[chk.dataset.setInd] = chk.checked;
          ctx.updateConfig && ctx.updateConfig({ indicators: curInd });
          drawContent();
        };
      });

      // Bind Keyboard Flow
      host.querySelectorAll("[data-kb-ud]").forEach((b) => {
        b.onclick = () => {
          ctx.updateKeyboard && ctx.updateKeyboard({ upDownMode: b.dataset.kbUd });
          drawContent();
        };
      });
      const kbWiz = host.querySelector("#set-kb-wizard");
      if (kbWiz) {
        kbWiz.onchange = (e) => ctx.updateKeyboard && ctx.updateKeyboard({ wizardEnabled: e.target.checked });
      }
      const kbF5 = host.querySelector("#set-kb-f5");
      if (kbF5) {
        kbF5.onchange = (e) => ctx.updateKeyboard && ctx.updateKeyboard({ captureF5: e.target.checked });
      }
      const kbMs = host.querySelector("#set-kb-multiscreen");
      if (kbMs) {
        kbMs.onchange = (e) => ctx.updateKeyboard && ctx.updateKeyboard({ multiScreenRoute: e.target.checked });
      }

      // Bind Alerts & Sound
      const sndEn = host.querySelector("#set-snd-en");
      if (sndEn) {
        sndEn.onchange = (e) => {
          ctx.updateSound && ctx.updateSound({ enabled: e.target.checked });
          drawContent();
        };
      }
      const sndVol = host.querySelector("#set-snd-vol");
      if (sndVol) {
        sndVol.oninput = (e) => {
          const lbl = host.querySelector("#set-snd-vol-lbl");
          if (lbl) lbl.textContent = `${e.target.value}%`;
          ctx.updateSound && ctx.updateSound({ volume: Number(e.target.value) / 100 });
        };
      }
      const toastEn = host.querySelector("#set-toast-en");
      if (toastEn) {
        toastEn.onchange = (e) => ctx.updateConfig && ctx.updateConfig({ toastsEnabled: e.target.checked });
      }
      host.querySelectorAll("[data-set-spack]").forEach((row) => {
        row.onclick = () => {
          ctx.updateSound && ctx.updateSound({ pack: row.dataset.setSpack }, true);
          drawContent();
        };
      });

      // Bind AI
      const openPoolBtn = host.querySelector("#set-open-pool-modal");
      if (openPoolBtn) openPoolBtn.onclick = () => ctx.openOAuthPool && ctx.openOAuthPool();
      const saveAiBtn = host.querySelector("#set-ai-save");
      if (saveAiBtn) {
        saveAiBtn.onclick = async () => {
          const res = await apiPost("/api/ai/config", {
            base_url: host.querySelector("#set-ai-url").value.trim(),
            model: host.querySelector("#set-ai-model").value.trim(),
            api_key: host.querySelector("#set-ai-key").value.trim(),
          });
          const msg = host.querySelector("#set-ai-msg");
          if (msg) msg.textContent = res.ok ? "✓ 已保存并生效" : res.error || "保存失败";
          if (res.llm && ctx.onLLMUpdated) ctx.onLLMUpdated(res.llm);
        };
      }

      // Bind Export & Reset
      const expBtn = host.querySelector("#set-export-json");
      if (expBtn) {
        expBtn.onclick = async () => {
          const json = JSON.stringify(ctx.getConfig(), null, 2);
          try {
            await navigator.clipboard.writeText(json);
            expBtn.textContent = "✓ 已复制到剪贴板";
            setTimeout(() => (expBtn.textContent = "📋 复制 JSON"), 2000);
          } catch (_) {}
        };
      }
      const resetBtn = host.querySelector("#set-reset-all");
      if (resetBtn) {
        resetBtn.onclick = () => {
          ctx.resetAll && ctx.resetAll();
          drawContent();
        };
      }
    }

    renderShellOnce();
    drawContent();
  }

  /* ========================================================================
     15. VISUAL DRAG-AND-DROP VIEW EDITOR STUDIO (可视化拖拽视图编辑器)
     ======================================================================== */
  function renderViewEditorPage(container, ctx = {}) {
    const modules = ctx.moduleCatalog || [];
    const byKey = new Map(modules.map((m) => [m.key, m]));
    const GRID_SPECS = [
      { id: "1x1", label: "1×1 单屏", count: 1 },
      { id: "1x2", label: "1×2 左右双图", count: 2 },
      { id: "2x1", label: "2×1 上下双图", count: 2 },
      { id: "1plus2", label: "1+2 主副三图", count: 3 },
      { id: "2x2", label: "2×2 四宫格", count: 4 },
      { id: "2x3", label: "2×3 六图监控", count: 6 },
    ];
    const gridCount = (gid) => GRID_SPECS.find((g) => g.id === gid)?.count || 1;
    const TF_OPTS = [
      { v: "1m", l: "分时(1m)" },
      { v: "5m", l: "5分" },
      { v: "15m", l: "15分" },
      { v: "30m", l: "30分" },
      { v: "60m", l: "60分" },
      { v: "D", l: "日线(D)" },
      { v: "W", l: "周线(W)" },
      { v: "M", l: "月线(M)" },
      { v: "Y", l: "年线(Y)" },
    ];

    function makeBlankDraft(grid = "1x2") {
      const cnt = gridCount(grid);
      return {
        id: "",
        name: "自定义多视图 " + new Date().toTimeString().slice(0, 5),
        desc: "可视化拖拽编排的自定义回放/看盘视图",
        builtin: false,
        docks: { top: [], bottom: [], left: [], right: [] },
        center: {
          grid,
          panes: Array.from({ length: cnt }, () => null),
        },
      };
    }

    function cloneViewToDraft(v) {
      if (!v) return makeBlankDraft("1x2");
      const g = v.center?.grid || "1x1";
      const cnt = gridCount(g);
      const panes = Array.from({ length: cnt }, (_, i) => {
        const p = v.center?.panes?.[i];
        return p ? { ...p } : null;
      });
      return {
        id: v.builtin ? "" : v.id || "",
        name: v.builtin ? `${v.name} · 副本` : v.name || "自定义视图",
        desc: v.desc || "",
        builtin: false,
        docks: {
          top: [...(v.docks?.top || [])],
          bottom: [...(v.docks?.bottom || [])],
          left: [...(v.docks?.left || [])],
          right: [...(v.docks?.right || [])],
        },
        center: { grid: g, panes },
      };
    }

    let draft = ctx.initialView ? cloneViewToDraft(ctx.initialView) : makeBlankDraft("1x2");
    let palTab = "modules"; // modules | saved
    let palSearch = "";
    let selectedSlot = { zone: "center", index: 0 };
    let dragPayload = null;
    let statusMsg = "提示：将左侧小标签拖入右侧画布骨架格位，或先点选格位再点击左侧标签快速放置。";

    const symChoices = () => {
      const list = [{ code: "FOLLOW", label: "🔗 跟随主标的 (联动)" }];
      const seen = new Set(["FOLLOW"]);
      (ctx.getSymbolOptions ? ctx.getSymbolOptions() : []).forEach((s) => {
        if (s?.code && !seen.has(s.code)) {
          seen.add(s.code);
          list.push({ code: s.code, label: `${s.name || s.code} (${s.code.split(".")[0]})` });
        }
      });
      return list;
    };

    function miniWireHtml(modKey) {
      if (modKey === "chart_kline" || modKey === "chart_mtf") {
        return `<div class="ve-mini-preview"><div class="ve-wire-candles" style="height:28px;opacity:0.85;"><span style="height:14px;background:var(--dn);"></span><span style="height:20px;background:var(--up);"></span><span style="height:25px;background:var(--up);"></span><span style="height:16px;background:var(--dn);"></span><span style="height:24px;background:var(--up);"></span><span style="height:28px;background:var(--up);"></span></div></div>`;
      }
      if (modKey === "chart_intraday") {
        return `<div class="ve-mini-preview"><svg viewBox="0 0 90 26" width="84" height="24" fill="none"><path d="M2 20 L16 15 L28 18 L44 9 L60 12 L74 5 L88 7" stroke="#38bdf8" stroke-width="1.8"/><path d="M2 16 L88 12" stroke="#f59e0b" stroke-width="1" stroke-dasharray="3 2"/></svg></div>`;
      }
      if (modKey === "orderbook") {
        return `<div class="ve-mini-preview" style="flex-direction:column;gap:2px;"><div style="width:100%;height:4px;border-radius:2px;background:linear-gradient(90deg,rgba(8,153,129,0.55) 45%,rgba(242,54,69,0.55) 45%);"></div><div style="width:100%;height:4px;border-radius:2px;background:linear-gradient(90deg,rgba(8,153,129,0.35) 62%,rgba(242,54,69,0.35) 62%);"></div></div>`;
      }
      if (modKey === "replay_console") {
        return `<div class="ve-mini-preview"><span style="font-size:10px;color:var(--accent);font-weight:700;">▶ 10x</span><div style="flex:1;height:5px;border-radius:3px;background:linear-gradient(90deg,var(--accent) 52%, var(--border-strong) 52%);"></div><span style="font-size:10px;color:var(--text-muted);">多图同步</span></div>`;
      }
      if (modKey === "sector_heatmap") {
        return `<div class="ve-mini-preview" style="display:grid;grid-template-columns:1.3fr 1fr 0.8fr;gap:2px;width:100%;"><span style="height:18px;border-radius:2px;background:rgba(242,54,69,0.45);"></span><span style="height:18px;border-radius:2px;background:rgba(8,153,129,0.45);"></span><span style="height:18px;border-radius:2px;background:rgba(242,54,69,0.28);"></span></div>`;
      }
      return `<div class="ve-mini-preview"><div class="ve-wire-bars" style="width:92%;opacity:0.7;"><div class="ve-wire-line"></div><div class="ve-wire-line" style="width:72%;"></div></div></div>`;
    }

    function blankSkeletonHtml(zone, idx) {
      if (zone === "center") {
        return `
          <div class="ve-skeleton-wire">
            <div class="ve-wire-candles">
              <span style="height:16px;"></span><span style="height:26px;"></span><span style="height:36px;"></span>
              <span style="height:22px;"></span><span style="height:32px;"></span><span style="height:40px;"></span>
            </div>
            <div class="ve-wire-hint">主画布格位 #${idx + 1} · 拖入左侧小标签（支持多图同步回放）</div>
          </div>`;
      }
      const posName = { top: "顶部侧边栏", bottom: "底部侧边栏", left: "左侧边栏", right: "右侧边栏" }[zone] || zone;
      return `
        <div class="ve-skeleton-wire">
          <div class="ve-wire-bars">
            <div class="ve-wire-line"></div>
            <div class="ve-wire-line" style="width:68%;"></div>
          </div>
          <div class="ve-wire-hint">拖入模块至${posName}（自动挂载该位置收起按钮）</div>
        </div>`;
    }

    function placeModule(zone, idx, modKey, extra = {}) {
      const m = byKey.get(modKey);
      if (!m) return;
      if (zone === "center") {
        if (m.onlyEdge) {
          statusMsg = `「${m.label}」更适合停靠在上下左右侧边栏，已为你放入主画布预览`;
        }
        draft.center.panes[idx] = {
          id: `p_${idx}_${Date.now().toString(36).slice(-3)}`,
          module: modKey,
          code: extra.code || "FOLLOW",
          tf: extra.tf || m.defaultTf || "D",
        };
        statusMsg = `✓ 已将「${m.label}」放入主画布格位 #${idx + 1}`;
      } else {
        if (m.isChart) {
          statusMsg = `提示：K线/分时图表「${m.label}」建议拖入中间主画布格位；已自动为你放入当前选中主画布格位`;
          const targetIdx = selectedSlot.zone === "center" ? selectedSlot.index : 0;
          draft.center.panes[targetIdx] = {
            id: `p_${targetIdx}_${Date.now().toString(36).slice(-3)}`,
            module: modKey,
            code: extra.code || "FOLLOW",
            tf: extra.tf || m.defaultTf || "D",
          };
          render();
          return;
        }
        const arr = draft.docks[zone] || [];
        // Remove duplicates in other docks for singleton stateful DOM modules (watchlist / orderbook)
        if (modKey === "watchlist" || modKey === "orderbook") {
          ["top", "bottom", "left", "right"].forEach((z) => {
            if (z !== zone) draft.docks[z] = (draft.docks[z] || []).filter((k) => k !== modKey);
          });
        }
        if (!arr.includes(modKey)) arr.push(modKey);
        draft.docks[zone] = arr;
        const posLabel = { top: "顶部", bottom: "底部", left: "左侧", right: "右侧" }[zone];
        statusMsg = `✓ 已将「${m.label}」停靠至${posLabel}侧边栏（${posLabel}位置收起按钮已自动启用）`;
      }
      render();
    }

    function removeModule(zone, idxOrKey) {
      if (zone === "center") {
        draft.center.panes[idxOrKey] = null;
      } else {
        draft.docks[zone] = (draft.docks[zone] || []).filter((k) => k !== idxOrKey);
      }
      render();
    }

    function setGridPreset(gid) {
      const cnt = gridCount(gid);
      const old = draft.center.panes || [];
      const next = Array.from({ length: cnt }, (_, i) => old[i] || null);
      draft.center.grid = gid;
      draft.center.panes = next;
      if (selectedSlot.zone === "center" && selectedSlot.index >= cnt) {
        selectedSlot = { zone: "center", index: 0 };
      }
      render();
    }

    function buildCleanViewObj() {
      const name = String(draft.name || "").trim() || "自定义视图";
      const validPanes = (draft.center.panes || []).map((p, i) =>
        p || { id: `empty_${i}`, module: "chart_kline", code: "FOLLOW", tf: i === 1 ? "1m" : "D" }
      );
      return {
        id: draft.id || `cv_${Date.now().toString(36)}`,
        name,
        desc: draft.desc || `${draft.center.grid} 多视图 · 上${draft.docks.top.length}/下${draft.docks.bottom.length}/左${draft.docks.left.length}/右${draft.docks.right.length}`,
        builtin: false,
        docks: {
          top: [...draft.docks.top],
          bottom: [...draft.docks.bottom],
          left: [...draft.docks.left],
          right: [...draft.docks.right],
        },
        center: {
          grid: draft.center.grid,
          panes: validPanes,
        },
      };
    }

    function renderDockZoneHtml(zone, title, collapseBadge) {
      const items = draft.docks[zone] || [];
      const isSel = selectedSlot.zone === zone;
      return `
        <div class="ve-drop-zone zone-${zone} ${items.length ? "has-modules" : ""} ${isSel ? "selected-slot" : ""}" data-drop-zone="${zone}" data-drop-idx="0">
          <div class="ve-zone-hdr">
            <span>${esc(title)}</span>
            <span class="ve-collapse-tag">${esc(collapseBadge)}</span>
          </div>
          ${
            items.length
              ? `<div class="ve-placed-list">
                  ${items
                    .map((key) => {
                      const m = byKey.get(key) || { label: key, icon: "📦", color: "#64748b" };
                      return `
                      <div class="ve-placed-card" draggable="true" data-drag-src="slot" data-from-zone="${zone}" data-mod-key="${esc(key)}">
                        <div class="ve-placed-top">
                          <span style="display:inline-flex;align-items:center;gap:5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                            <span class="ve-tab-dot" style="background:${m.color};"></span>
                            <span>${m.icon} ${esc(m.label)}</span>
                          </span>
                          <button class="ve-placed-remove" data-rm-zone="${zone}" data-rm-key="${esc(key)}" title="移除该模块">×</button>
                        </div>
                        ${miniWireHtml(key)}
                      </div>`;
                    })
                    .join("")}
                </div>`
              : blankSkeletonHtml(zone, 0)
          }
        </div>`;
    }

    function renderCenterCellHtml(pane, idx) {
      const isSel = selectedSlot.zone === "center" && selectedSlot.index === idx;
      const m = pane ? byKey.get(pane.module) || { label: pane.module, icon: "📈", color: "#2962ff", isChart: true } : null;
      const syms = symChoices();
      return `
        <div class="ve-drop-zone zone-center ${pane ? "has-modules" : ""} ${isSel ? "selected-slot" : ""}" data-drop-zone="center" data-drop-idx="${idx}">
          <div class="ve-zone-hdr">
            <span>主画布 #${idx + 1}</span>
            ${pane ? `<span class="mini-tag" style="font-size:10px;">${m.isChart ? "同步回放图表" : "实时组件"}</span>` : `<span class="muted" style="font-size:10px;">空白骨架</span>`}
          </div>
          ${
            pane
              ? `<div class="ve-placed-card" draggable="true" data-drag-src="slot" data-from-zone="center" data-from-idx="${idx}" data-mod-key="${esc(pane.module)}">
                  <div class="ve-placed-top">
                    <span style="display:inline-flex;align-items:center;gap:5px;">
                      <span class="ve-tab-dot" style="background:${m.color};"></span>
                      <span>${m.icon} ${esc(m.label)}</span>
                    </span>
                    <button class="ve-placed-remove" data-rm-zone="center" data-rm-idx="${idx}" title="清空为骨架">×</button>
                  </div>
                  ${
                    m.isChart
                      ? `<div class="ve-placed-cfg">
                          <select data-pane-sym="${idx}" title="选择该图表的绑定标的">
                            ${syms.map((s) => `<option value="${esc(s.code)}" ${pane.code === s.code ? "selected" : ""}>${esc(s.label)}</option>`).join("")}
                          </select>
                          <select data-pane-tf="${idx}" title="选择该图表的K线周期">
                            ${TF_OPTS.map((t) => `<option value="${t.v}" ${(pane.tf || "D") === t.v ? "selected" : ""}>${t.l}</option>`).join("")}
                          </select>
                        </div>`
                      : ""
                  }
                  ${miniWireHtml(pane.module)}
                </div>`
              : blankSkeletonHtml("center", idx)
          }
        </div>`;
    }

    function render() {
      const views = ctx.getViews ? ctx.getViews() : [];
      const activeViewId = ctx.getActiveViewId ? ctx.getActiveViewId() : "";
      const cats = [
        { key: "chart", title: "图表与多视图回放（拖入主画布）" },
        { key: "market", title: "行情与盘口（拖入侧边栏或画布）" },
        { key: "replay", title: "回放与异动（拖入底部/顶部/侧边）" },
        { key: "research", title: "投研与 AI 面板" },
      ];
      const q = palSearch.trim().toLowerCase();

      container.innerHTML = `
        <div class="ve-shell${ctx.embedded ? " ve-embedded" : ""}" style="flex:1;min-height:0;height:100%;overflow:hidden;">
          <header class="ve-topbar">
            <div class="ve-topbar-left">
              <span style="font-size:15px;font-weight:800;color:var(--text-bright);">🧩 可视化视图编辑器</span>
              <input id="ve-name-input" class="ve-name-input" type="text" value="${esc(draft.name)}" placeholder="输入自定义视图名称..." />
              <button id="ve-clear-btn" class="tv-btn ghost sm" title="清空所有格位，展示空白默认骨架">🧹 清空骨架</button>
              <button id="ve-load-cur-btn" class="tv-btn ghost sm" title="载入当前正在使用的视图进行调整">📥 载入当前</button>
              <button id="ve-wide-btn" class="tv-btn ghost sm" title="临时收起/恢复左右侧边栏以获得更宽的画布空间">⛶ 宽画布</button>
            </div>
            <div class="ve-topbar-right">
              <button id="ve-save-btn" class="tv-btn ghost sm">💾 保存视图</button>
              <button id="ve-apply-btn" class="tv-btn primary sm">✓ 保存并应用</button>
              <button id="ve-split-replay-btn" class="tv-btn ghost sm" title="将当前编排视图作为独立分屏窗口启动">🪟 独立分屏</button>
            </div>
          </header>

          <div class="ve-body">
            <!-- LEFT: SMALL DRAGGABLE MODULE TABS + SAVED VIEWS -->
            <aside class="ve-palette">
              <div class="ve-pal-tabs">
                <button class="ve-pal-tab ${palTab === "modules" ? "active" : ""}" data-ptab="modules">模块小标签 (${modules.length})</button>
                <button class="ve-pal-tab ${palTab === "saved" ? "active" : ""}" data-ptab="saved">已保存视图 (${views.length})</button>
              </div>
              ${
                palTab === "modules"
                  ? `<div class="ve-pal-search">
                      <input id="ve-pal-search-inp" type="text" value="${esc(palSearch)}" placeholder="筛选模块标签 (如 K线/盘口/回放)..." />
                    </div>
                    <div class="ve-pal-scroll">
                      ${cats
                        .map((cat) => {
                          const list = modules.filter(
                            (m) => m.category === cat.key && (!q || `${m.label} ${m.tag} ${m.desc}`.toLowerCase().includes(q))
                          );
                          if (!list.length) return "";
                          return `
                            <div>
                              <div class="ve-cat-title">${esc(cat.title)}</div>
                              <div class="ve-tab-list">
                                ${list
                                  .map(
                                    (m) => `
                                  <div class="ve-tab-chip" draggable="true" data-drag-mod="${esc(m.key)}" title="${esc(m.desc)}（拖动到右侧画布，或单击放入已选格位）">
                                    <span class="ve-tab-grip">⋮⋮</span>
                                    <span class="ve-tab-dot" style="background:${m.color};"></span>
                                    <span class="ve-tab-name">${m.icon} ${esc(m.label)}</span>
                                    <span class="ve-tab-tag">${esc(m.tag)}</span>
                                  </div>`
                                  )
                                  .join("")}
                              </div>
                            </div>`;
                        })
                        .join("")}
                    </div>`
                  : `<div class="ve-pal-scroll">
                      ${views
                        .map(
                          (v) => `
                        <div class="ve-saved-card ${v.id === activeViewId ? "active" : ""}" data-load-vid="${esc(v.id)}">
                          <div class="ve-saved-hdr">
                            <span>${v.builtin ? "⭐" : "🧩"} ${esc(v.name)}</span>
                            <span class="mini-tag num">${esc(v.center?.grid || "1x1")}</span>
                          </div>
                          <div class="ve-saved-meta">${esc(v.desc || "")}</div>
                          <div class="ve-saved-acts">
                            <button class="tv-btn primary xs" data-act-apply="${esc(v.id)}">应用</button>
                            <button class="tv-btn ghost xs" data-act-edit="${esc(v.id)}">载入编辑</button>
                            <button class="tv-btn ghost xs" data-act-split="${esc(v.id)}">🪟 副屏打开</button>
                            ${!v.builtin ? `<button class="tv-btn ghost xs" data-act-del="${esc(v.id)}" style="color:#f87171;">删除</button>` : ""}
                          </div>
                        </div>`
                        )
                        .join("")}
                    </div>`
              }
            </aside>

            <!-- RIGHT: INTERACTIVE BLANK / SKELETON CANVAS -->
            <section class="ve-canvas-wrap" style="min-height:0;">
              <div class="ve-canvas-toolbar">
                <div class="ve-grid-pills">
                  <span class="muted" style="font-size:11.5px;margin-right:4px;">主画布骨架网格：</span>
                  ${GRID_SPECS.map(
                    (g) => `<button class="ve-grid-pill ${draft.center.grid === g.id ? "active" : ""}" data-grid="${g.id}">${esc(g.label)}</button>`
                  ).join("")}
                </div>
                <div class="ve-grid-pills">
                  <span class="muted" style="font-size:11.5px;margin-right:4px;">快捷模板：</span>
                  ${views
                    .filter((v) => v.builtin)
                    .map((v) => `<button class="ve-grid-pill" data-tpl-vid="${esc(v.id)}">${esc(v.shortName || v.name)}</button>`)
                    .join("")}
                </div>
              </div>

              <div class="ve-skeleton-stage" id="ve-skeleton-stage"${ctx.embedded ? ' style="min-height:360px;"' : ""}>
                ${renderDockZoneHtml("top", "顶部 (Top)", "▴ 自动收起")}

                <div class="ve-middle-row"${ctx.embedded ? ' style="min-height:210px;"' : ""}>
                  ${renderDockZoneHtml("left", "左侧 (Left)", "◂ 自动收起")}

                  <div class="ve-center-grid g-${esc(draft.center.grid)}">
                    ${draft.center.panes.map((p, idx) => renderCenterCellHtml(p, idx)).join("")}
                  </div>

                  ${renderDockZoneHtml("right", "右侧 (Right)", "▸ 自动收起")}
                </div>

                ${renderDockZoneHtml("bottom", "底部 (Bottom)", "▾ 自动收起")}
              </div>

              <div style="display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:var(--text-muted);padding:0 2px;">
                <span id="ve-status-msg">${esc(statusMsg)}</span>
                <span>上下左右四个侧边栏的收起按钮绑定于位置本身，无论拖入哪个模块都会自动具备收起/展开能力</span>
              </div>
            </section>
          </div>
        </div>
      `;

      // Bind name input & palette controls
      const nameInp = container.querySelector("#ve-name-input");
      if (nameInp) nameInp.oninput = (e) => (draft.name = e.target.value);

      container.querySelectorAll("[data-ptab]").forEach((b) => {
        b.onclick = () => {
          palTab = b.dataset.ptab;
          render();
        };
      });
      const palSearchInp = container.querySelector("#ve-pal-search-inp");
      if (palSearchInp) {
        palSearchInp.oninput = (e) => {
          palSearch = e.target.value;
          const pos = e.target.selectionStart;
          render();
          const nxt = container.querySelector("#ve-pal-search-inp");
          if (nxt) {
            nxt.focus();
            nxt.setSelectionRange(pos, pos);
          }
        };
      }

      // Top actions
      const clearBtn = container.querySelector("#ve-clear-btn");
      if (clearBtn) {
        clearBtn.onclick = () => {
          draft = makeBlankDraft(draft.center.grid || "1x2");
          statusMsg = "已清空画布，当前展示默认空白骨架，请从左侧拖入小标签模块";
          render();
        };
      }
      const loadCurBtn = container.querySelector("#ve-load-cur-btn");
      if (loadCurBtn) {
        loadCurBtn.onclick = () => {
          const cur = ctx.getActiveView ? ctx.getActiveView() : null;
          draft = cloneViewToDraft(cur);
          statusMsg = `已载入当前视图「${cur?.name || "默认"}」至画布`;
          render();
        };
      }
      const wideBtn = container.querySelector("#ve-wide-btn");
      if (wideBtn) {
        wideBtn.onclick = () => ctx.onToggleWideCanvas && ctx.onToggleWideCanvas();
      }
      const saveBtn = container.querySelector("#ve-save-btn");
      if (saveBtn) {
        saveBtn.onclick = () => {
          const viewObj = buildCleanViewObj();
          draft.id = viewObj.id;
          ctx.onSaveView && ctx.onSaveView(viewObj);
          statusMsg = `✓ 已保存自定义视图「${viewObj.name}」`;
          palTab = "saved";
          render();
        };
      }
      const applyBtn = container.querySelector("#ve-apply-btn");
      if (applyBtn) {
        applyBtn.onclick = () => {
          const viewObj = buildCleanViewObj();
          draft.id = viewObj.id;
          ctx.onApplyView && ctx.onApplyView(viewObj, { enterReplay: false });
        };
      }
      const replayBtn = container.querySelector("#ve-replay-btn");
      if (replayBtn) {
        replayBtn.onclick = () => {
          const viewObj = buildCleanViewObj();
          draft.id = viewObj.id;
          ctx.onApplyView && ctx.onApplyView(viewObj, { enterReplay: true });
        };
      }
      const splitReplayBtn = container.querySelector("#ve-split-replay-btn");
      if (splitReplayBtn) {
        splitReplayBtn.onclick = () => {
          const viewObj = buildCleanViewObj();
          draft.id = viewObj.id;
          ctx.onSaveView && ctx.onSaveView(viewObj);
          ctx.onOpenSplitView && ctx.onOpenSplitView(viewObj.id);
        };
      }

      // Grid & Quick Template pills
      container.querySelectorAll("[data-grid]").forEach((b) => {
        b.onclick = () => setGridPreset(b.dataset.grid);
      });
      container.querySelectorAll("[data-tpl-vid]").forEach((b) => {
        b.onclick = () => {
          const found = views.find((v) => v.id === b.dataset.tplVid);
          if (found) {
            draft = cloneViewToDraft(found);
            statusMsg = `已载入模板「${found.name}」，可继续拖拽调整任意格位`;
            render();
          }
        };
      });

      // Saved Views panel actions
      container.querySelectorAll("[data-act-apply]").forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          const found = views.find((v) => v.id === b.dataset.actApply);
          if (found && ctx.onApplyView) ctx.onApplyView(found, { enterReplay: false });
        };
      });
      container.querySelectorAll("[data-act-edit]").forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          const found = views.find((v) => v.id === b.dataset.actEdit);
          if (found) {
            draft = cloneViewToDraft(found);
            palTab = "modules";
            statusMsg = `正在编辑「${found.name}」`;
            render();
          }
        };
      });
      container.querySelectorAll("[data-act-split]").forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          ctx.onOpenSplitView && ctx.onOpenSplitView(b.dataset.actSplit);
        };
      });
      container.querySelectorAll("[data-act-del]").forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          ctx.onDeleteView && ctx.onDeleteView(b.dataset.actDel);
          render();
        };
      });

      // Draggable Palette Tabs + Click-to-Assign into Selected Slot
      container.querySelectorAll(".ve-tab-chip[data-drag-mod]").forEach((chip) => {
        chip.ondragstart = (e) => {
          dragPayload = { src: "palette", module: chip.dataset.dragMod };
          chip.classList.add("dragging");
          try {
            e.dataTransfer.effectAllowed = "copyMove";
            e.dataTransfer.setData("text/plain", JSON.stringify(dragPayload));
          } catch (_) {}
        };
        chip.ondragend = () => {
          chip.classList.remove("dragging");
          dragPayload = null;
          container.querySelectorAll(".ve-drop-zone.drag-over").forEach((z) => z.classList.remove("drag-over"));
        };
        chip.onclick = () => {
          placeModule(selectedSlot.zone, selectedSlot.index, chip.dataset.dragMod);
        };
      });

      // Draggable Placed Cards (move/swap between canvas zones!)
      container.querySelectorAll(".ve-placed-card[data-drag-src='slot']").forEach((card) => {
        card.ondragstart = (e) => {
          const fromZone = card.dataset.fromZone;
          const fromIdx = Number(card.dataset.fromIdx || 0);
          const pane = fromZone === "center" ? draft.center.panes[fromIdx] : null;
          dragPayload = {
            src: "slot",
            fromZone,
            fromIdx,
            module: card.dataset.modKey,
            code: pane?.code,
            tf: pane?.tf,
          };
          try {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", JSON.stringify(dragPayload));
          } catch (_) {}
        };
        card.ondragend = () => {
          dragPayload = null;
          container.querySelectorAll(".ve-drop-zone.drag-over").forEach((z) => z.classList.remove("drag-over"));
        };
      });

      // Drop Zones on the Skeleton Canvas
      container.querySelectorAll(".ve-drop-zone").forEach((zoneEl) => {
        const zName = zoneEl.dataset.dropZone;
        const zIdx = Number(zoneEl.dataset.dropIdx || 0);
        zoneEl.onclick = (e) => {
          if (e.target.closest("select, button")) return;
          selectedSlot = { zone: zName, index: zIdx };
          container.querySelectorAll(".ve-drop-zone.selected-slot").forEach((x) => x.classList.remove("selected-slot"));
          zoneEl.classList.add("selected-slot");
        };
        zoneEl.ondragover = (e) => {
          e.preventDefault();
          zoneEl.classList.add("drag-over");
        };
        zoneEl.ondragleave = (e) => {
          if (!zoneEl.contains(e.relatedTarget)) zoneEl.classList.remove("drag-over");
        };
        zoneEl.ondrop = (e) => {
          e.preventDefault();
          zoneEl.classList.remove("drag-over");
          let payload = dragPayload;
          if (!payload) {
            try {
              payload = JSON.parse(e.dataTransfer.getData("text/plain") || "null");
            } catch (_) {}
          }
          if (!payload || !payload.module) return;
          if (payload.src === "slot") {
            if (payload.fromZone === zName && (zName !== "center" || payload.fromIdx === zIdx)) return;
            // Remove from source (or swap if center -> center)
            if (payload.fromZone === "center" && zName === "center") {
              const targetOld = draft.center.panes[zIdx];
              draft.center.panes[zIdx] = draft.center.panes[payload.fromIdx];
              draft.center.panes[payload.fromIdx] = targetOld;
              statusMsg = `✓ 已交换主画布 #${payload.fromIdx + 1} 与 #${zIdx + 1}`;
              render();
              return;
            }
            if (payload.fromZone === "center") draft.center.panes[payload.fromIdx] = null;
            else draft.docks[payload.fromZone] = (draft.docks[payload.fromZone] || []).filter((k) => k !== payload.module);
          }
          selectedSlot = { zone: zName, index: zIdx };
          placeModule(zName, zIdx, payload.module, { code: payload.code, tf: payload.tf });
        };
      });

      // Remove buttons & per-pane symbol/tf selectors
      container.querySelectorAll(".ve-placed-remove").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const z = btn.dataset.rmZone;
          removeModule(z, z === "center" ? Number(btn.dataset.rmIdx) : btn.dataset.rmKey);
        };
      });
      container.querySelectorAll("[data-pane-sym]").forEach((sel) => {
        sel.onchange = (e) => {
          const i = Number(sel.dataset.paneSym);
          if (draft.center.panes[i]) draft.center.panes[i].code = e.target.value;
        };
      });
      container.querySelectorAll("[data-pane-tf]").forEach((sel) => {
        sel.onchange = (e) => {
          const i = Number(sel.dataset.paneTf);
          if (draft.center.panes[i]) draft.center.panes[i].tf = e.target.value;
        };
      });
    }

    render();
  }

  /* ========================================================================
     15. SCRATCH-STYLE VISUAL ALERT RULE STUDIO (高自由度积木式报警规则画布)
     ======================================================================== */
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
        time_windows: [{ id: "tw_1", type: "since_open", start_min: 0, end_min: 90, negate: false }],
        logic: {
          kind: "group",
          id: "root",
          op: "AND",
          negate: false,
          children: [
            {
              kind: "cond",
              id: "c_1",
              negate: false,
              target: { domain: "stock", code, name },
              cond_type: "turnover_anomaly",
              params: { lookback_days: 5, metric: "ratio", op: ">=", threshold: 1.5, annualize_intraday: true },
            },
            {
              kind: "cond",
              id: "c_2",
              negate: false,
              target: { domain: "stock", code, name },
              cond_type: "intraday_vwap_touch",
              params: { mode: "touch", count_op: ">=", count: 2, tolerance_pct: 0.12 },
            },
            {
              kind: "cond",
              id: "c_3",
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
          { id: "tw_1", type: "near_node", node: "tail_30", custom_time: "14:30", before_min: 10, after_min: 25, negate: false },
          { id: "tw_2", type: "tz_range", tz: "Asia/Shanghai", start: "09:30", end: "15:00", negate: false },
        ],
        logic: {
          kind: "group",
          id: "root",
          op: "AND",
          negate: false,
          children: [
            {
              kind: "cond",
              id: "c_nt1",
              negate: false,
              target: { domain: "national_etf", code: "NT:HS300_BASKET", name: "国家队沪深300护盘篮子(4只)" },
              cond_type: "turnover_anomaly",
              params: { lookback_days: 5, metric: "ratio", op: ">=", threshold: 1.3, annualize_intraday: true },
            },
            {
              kind: "group",
              id: "g_idx",
              op: "OR",
              negate: false,
              children: [
                {
                  kind: "cond",
                  id: "c_idx1",
                  negate: false,
                  target: { domain: "index", code: "000001.SH", name: "上证指数" },
                  cond_type: "boll_signal",
                  params: { period: "15m", n: 20, k: 2.0, signal: "golden_cross" },
                },
                {
                  kind: "cond",
                  id: "c_idx2",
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
        time_windows: [{ id: "tw_6g", type: "tz_range", tz: "Asia/Shanghai", start: "09:30", end: "14:55", negate: false }],
        logic: {
          kind: "group",
          id: "root",
          op: "AND",
          negate: false,
          children: [
            {
              kind: "cond",
              id: "c_6g1",
              negate: false,
              target: { domain: "concept", code: "886035.TI", name: "6G概念指数" },
              cond_type: "ma_touch_cross",
              params: { period: "D", ma_kind: "SMA", ma_n: 20, event: "touch", window_bars: 20, count_op: ">=", count: 2, tolerance_pct: 0.5 },
            },
            {
              kind: "cond",
              id: "c_fut1",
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

  async function renderAlertStudioPage(container, callbacks = {}) {
    container.innerHTML = `<div class="hub-scroll"><div class="subpage-wrap"><div class="muted">正在加载 Scratch 3 报警积木工作台...</div></div></div>`;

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
    const uid = (p) => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    let editId = callbacks.editRuleId || null;
    let draftMode = "every";
    let draftNote = "";
    let draftSpec = null;
    let activeGroupId = "root";
    let activeCat = "all";
    let auditOpen = false;
    let lastTestRes = null;
    let dragPayload = null;
    let clockOverride = "";

    const loadRuleIntoDraft = (rule) => {
      if (rule && rule.spec) {
        editId = rule.id;
        draftMode = rule.mode || "every";
        draftNote = rule.note || "";
        draftSpec = JSON.parse(JSON.stringify(rule.spec));
        activeGroupId = draftSpec.logic?.id || "root";
        lastTestRes = null;
      } else {
        editId = null;
        draftMode = "every";
        draftNote = "";
        draftSpec = AS_PRESET_RECIPES[0].build(defCode, defName);
        activeGroupId = draftSpec.logic.id;
        lastTestRes = null;
      }
    };

    const existingRule = editId ? rulesList.find((r) => r.id === editId && r.spec) : null;
    loadRuleIntoDraft(existingRule);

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

    function addTimeBlock(tplDef) {
      draftSpec.time_windows.push({ ...JSON.parse(JSON.stringify(tplDef)), id: uid("tw") });
      lastTestRes = null;
      render();
    }

    function addLogicGroup(op, negate, targetGroupId = activeGroupId) {
      const grp = findNode(draftSpec.logic, targetGroupId) || draftSpec.logic;
      const newGrp = { kind: "group", id: uid("g"), op, negate: Boolean(negate), children: [] };
      grp.children.push(newGrp);
      activeGroupId = newGrp.id;
      lastTestRes = null;
      render();
    }

    function addCondBlock(tplDef, targetGroupId = activeGroupId) {
      const grp = findNode(draftSpec.logic, targetGroupId) || draftSpec.logic;
      const isNb = tplDef.cond_type === "northbound_flow";
      const tgt = isNb
        ? { domain: "northbound", code: "NB:SOUTH_TOTAL", name: "南向资金 (港股通实时流)" }
        : { domain: "stock", code: defCode, name: defName };
      const node = {
        kind: "cond",
        id: uid("c"),
        negate: false,
        target: tgt,
        cond_type: tplDef.cond_type,
        params: JSON.parse(JSON.stringify(tplDef.params || {})),
      };
      grp.children.push(node);
      lastTestRes = null;
      render();
    }

    function formatLocalFormula(spec) {
      const tws = (spec.time_windows || []).map((w) => {
        const neg = w.negate ? "非(" : "";
        const ne = w.negate ? ")" : "";
        if (w.type === "since_open") return `${neg}开盘后${w.start_min}~${w.end_min}分${ne}`;
        if (w.type === "near_node") {
          const map = { open_auction: "竞价09:25", open: "开盘09:30", am_mid: "早中10:30", am_close: "午收11:30", pm_open: "午开13:00", tail_30: "尾盘14:30", close_auction: "尾竞14:57", custom: w.custom_time || "14:00" };
          return `${neg}${map[w.node] || w.node}前${w.before_min}/后${w.after_min}分${ne}`;
        }
        return `${neg}${(w.tz || "Asia/Shanghai").split("/").pop()} ${w.start}~${w.end}${ne}`;
      });
      const fmtNode = (n) => {
        if (!n) return "";
        if (n.kind === "cond") {
          const t = n.target?.name || n.target?.code || "";
          const p = n.params || {};
          let s = "";
          if (n.cond_type === "turnover_anomaly") s = `${t} 换手vs近${p.lookback_days || 5}日均 ${p.op || ">="}${p.threshold ?? 1.8}`;
          else if (n.cond_type === "intraday_vwap_touch") s = `${t} 分时白线触黄线 ${p.count_op || ">="}${p.count || 2}次`;
          else if (n.cond_type === "boll_signal") s = `${t} ${p.period || "D"} BOLL(${p.n || 20},${p.k || 2}) ${p.signal}`;
          else if (n.cond_type === "ma_touch_cross") s = `${t} ${p.period || "D"} ${p.ma_kind || "MA"}${p.ma_n || 20} ${p.event} ${p.count_op || ">="}${p.count || 1}次`;
          else if (n.cond_type === "northbound_flow") s = `${t} ${p.metric === "turnover_yi" ? "成交额" : "净买"}${p.op || ">="}${p.value ?? 30}亿`;
          else if (n.cond_type === "macd_rsi") s = `${t} ${p.period || "D"} ${p.signal}`;
          else s = `${t} ${p.field || "change_pct"}${p.op || ">="}${p.value ?? 1.5}`;
          return n.negate ? `非[${s}]` : s;
        }
        const opTxt = n.op === "OR" ? " 或 " : n.op === "XOR" ? " 异或 " : " 且 ";
        const inner = (n.children || []).map(fmtNode).filter(Boolean).join(opTxt) || "拖入条件积木";
        const wrapped = (n.children || []).length > 1 ? `(${inner})` : inner;
        return n.negate ? `非${wrapped}` : wrapped;
      };
      const twPart = tws.length ? `[${tws.join(spec.time_mode === "ANY" ? " 或 " : " 且 ")}] ` : "[全时段] ";
      return twPart + fmtNode(spec.logic);
    }

    function renderTimeBlockHtml(tw) {
      const tr = lastTestRes?.time_traces?.find((x) => x.id === tw.id);
      let bodyHtml = "";
      if (tw.type === "since_open") {
        bodyHtml = `
          <span>开盘后</span>
          <input class="s3-num-pill num" type="number" min="0" max="240" data-tw-id="${tw.id}" data-tw-f="start_min" value="${tw.start_min ?? 0}" style="width:48px;" />
          <span>至</span>
          <input class="s3-num-pill num" type="number" min="0" max="240" data-tw-id="${tw.id}" data-tw-f="end_min" value="${tw.end_min ?? 30}" style="width:48px;" />
          <span>分钟内</span>`;
      } else if (tw.type === "near_node") {
        bodyHtml = `
          <span>节点</span>
          <select class="s3-drop-pill" data-tw-id="${tw.id}" data-tw-f="node">
            <option value="open_auction" ${tw.node === "open_auction" ? "selected" : ""}>集合竞价 09:25</option>
            <option value="open" ${tw.node === "open" ? "selected" : ""}>早盘开盘 09:30</option>
            <option value="am_mid" ${tw.node === "am_mid" ? "selected" : ""}>早盘中段 10:30</option>
            <option value="am_close" ${tw.node === "am_close" ? "selected" : ""}>午盘收盘 11:30</option>
            <option value="pm_open" ${tw.node === "pm_open" ? "selected" : ""}>午盘开盘 13:00</option>
            <option value="tail_30" ${tw.node === "tail_30" ? "selected" : ""}>尾盘30分 14:30</option>
            <option value="close_auction" ${tw.node === "close_auction" ? "selected" : ""}>收盘竞价 14:57</option>
            <option value="custom" ${tw.node === "custom" ? "selected" : ""}>自定义时刻</option>
          </select>
          ${tw.node === "custom" ? `<input class="s3-num-pill num" type="time" data-tw-id="${tw.id}" data-tw-f="custom_time" value="${esc(tw.custom_time || "14:00")}" />` : ""}
          <span>前</span>
          <input class="s3-num-pill num" type="number" min="0" max="180" data-tw-id="${tw.id}" data-tw-f="before_min" value="${tw.before_min ?? 5}" style="width:44px;" />
          <span>分 ~ 后</span>
          <input class="s3-num-pill num" type="number" min="0" max="180" data-tw-id="${tw.id}" data-tw-f="after_min" value="${tw.after_min ?? 10}" style="width:44px;" />
          <span>分</span>`;
      } else {
        bodyHtml = `
          <select class="s3-drop-pill" data-tw-id="${tw.id}" data-tw-f="tz">
            <option value="Asia/Shanghai" ${tw.tz === "Asia/Shanghai" ? "selected" : ""}>北京时间 UTC+8</option>
            <option value="Asia/Hong_Kong" ${tw.tz === "Asia/Hong_Kong" ? "selected" : ""}>香港时间 UTC+8</option>
            <option value="Asia/Tokyo" ${tw.tz === "Asia/Tokyo" ? "selected" : ""}>东京时间 UTC+9</option>
            <option value="America/New_York" ${tw.tz === "America/New_York" ? "selected" : ""}>美东时间 EST/EDT</option>
            <option value="Europe/London" ${tw.tz === "Europe/London" ? "selected" : ""}>伦敦时间 GMT/BST</option>
            <option value="UTC" ${tw.tz === "UTC" ? "selected" : ""}>UTC 标准时</option>
          </select>
          <input class="s3-num-pill num" type="time" data-tw-id="${tw.id}" data-tw-f="start" value="${esc(tw.start || "09:30")}" />
          <span>到</span>
          <input class="s3-num-pill num" type="time" data-tw-id="${tw.id}" data-tw-f="end" value="${esc(tw.end || "15:00")}" />`;
      }

      return `
        <div class="s3-stack-blk s3-blk-time ${tw.negate ? "is-negated" : ""}">
          <div class="s3-blk-line">
            <button class="s3-not-pill ${tw.negate ? "active" : ""}" data-tw-not="${tw.id}" title="点击切换正向 / NOT 反向时间窗">${tw.negate ? "NOT 除外" : "处于"}</button>
            ${bodyHtml}
            ${tr ? `<span class="s3-inline-trace ${tr.ok ? "ok" : "fail"}">${tr.ok ? "✓" : "✕"} ${esc(tr.detail)}</span>` : ""}
            <button class="s3-blk-x" data-tw-rm="${tw.id}" title="移除该时间积木">×</button>
          </div>
        </div>`;
    }

    function renderTargetPillsHtml(node) {
      const dom = node.target?.domain || "stock";
      const code = node.target?.code || "";
      const list = catalog.domains?.[dom] || [];
      const hasCurrent = list.some((it) => it.code === code);
      return `
        <select class="s3-drop-pill" data-cid="${node.id}" data-cf="domain" title="监控标的域">
          ${AS_DOMAIN_OPTS.map((o) => `<option value="${o.value}" ${dom === o.value ? "selected" : ""}>${o.label}</option>`).join("")}
        </select>
        <select class="s3-drop-pill s3-tgt-drop" data-cid="${node.id}" data-cf="target_code" title="选择标的">
          ${!hasCurrent && code ? `<option value="${esc(code)}" selected>${esc(node.target?.name || code)}</option>` : ""}
          ${list
            .map((it) => `<option value="${esc(it.code)}" data-tname="${esc(it.name)}" ${it.code === code ? "selected" : ""}>${esc(it.name)} (${esc(it.code)})</option>`)
            .join("")}
        </select>
        ${
          dom === "stock" || dom === "concept" || dom === "futures"
            ? `<input class="s3-num-pill num" data-cid="${node.id}" data-cf="custom_code" placeholder="代码" value="${esc(code)}" style="width:88px;" title="可直接输入任意股票/ETF/.TI概念代码" />`
            : ""
        }`;
    }

    function renderCondSentenceHtml(node) {
      const p = node.params || {};
      const cid = node.id;
      const periodOpts = (cur) => `
        <select class="s3-drop-pill" data-cid="${cid}" data-pf="period">
          <option value="5m" ${cur === "5m" ? "selected" : ""}>5分</option>
          <option value="15m" ${cur === "15m" ? "selected" : ""}>15分</option>
          <option value="30m" ${cur === "30m" ? "selected" : ""}>30分</option>
          <option value="60m" ${cur === "60m" ? "selected" : ""}>60分</option>
          <option value="D" ${!cur || cur === "D" ? "selected" : ""}>日线</option>
          <option value="W" ${cur === "W" ? "selected" : ""}>周线</option>
        </select>`;

      if (node.cond_type === "turnover_anomaly") {
        return `
          <select class="s3-drop-pill" data-cid="${cid}" data-pf="annualize_intraday">
            <option value="true" ${p.annualize_intraday !== false ? "selected" : ""}>折算全日换手</option>
            <option value="false" ${p.annualize_intraday === false ? "selected" : ""}>实时累计换手</option>
          </select>
          <span>对比近</span>
          <input class="s3-num-pill num" type="number" min="1" max="250" data-cid="${cid}" data-pf="lookback_days" value="${p.lookback_days ?? 5}" style="width:44px;" />
          <span>日均值</span>
          <select class="s3-drop-pill" data-cid="${cid}" data-pf="metric">
            <option value="ratio" ${!p.metric || p.metric === "ratio" ? "selected" : ""}>倍数(x)</option>
            <option value="diff_pct" ${p.metric === "diff_pct" ? "selected" : ""}>增幅(%)</option>
            <option value="diff_abs" ${p.metric === "diff_abs" ? "selected" : ""}>差值</option>
          </select>
          <select class="s3-drop-pill" data-cid="${cid}" data-pf="op">
            <option value=">=" ${p.op === ">=" ? "selected" : ""}>≥</option>
            <option value=">" ${p.op === ">" ? "selected" : ""}>&gt;</option>
            <option value="<=" ${p.op === "<=" ? "selected" : ""}>≤</option>
            <option value="<" ${p.op === "<" ? "selected" : ""}>&lt;</option>
          </select>
          <input class="s3-num-pill num" type="number" step="0.1" data-cid="${cid}" data-pf="threshold" value="${p.threshold ?? 1.8}" style="width:52px;" />`;
      }
      if (node.cond_type === "intraday_vwap_touch") {
        return `
          <span>分时白线</span>
          <select class="s3-drop-pill" data-cid="${cid}" data-pf="mode">
            <option value="touch" ${!p.mode || p.mode === "touch" ? "selected" : ""}>触碰黄线(均价)</option>
            <option value="cross_up" ${p.mode === "cross_up" ? "selected" : ""}>上穿黄线</option>
            <option value="cross_down" ${p.mode === "cross_down" ? "selected" : ""}>下穿黄线</option>
            <option value="cross_any" ${p.mode === "cross_any" ? "selected" : ""}>上下穿越黄线</option>
          </select>
          <select class="s3-drop-pill" data-cid="${cid}" data-pf="count_op">
            <option value=">=" ${!p.count_op || p.count_op === ">=" ? "selected" : ""}>≥</option>
            <option value="==" ${p.count_op === "==" ? "selected" : ""}>=</option>
            <option value="<=" ${p.count_op === "<=" ? "selected" : ""}>≤</option>
          </select>
          <input class="s3-num-pill num" type="number" min="1" max="50" data-cid="${cid}" data-pf="count" value="${p.count ?? 2}" style="width:42px;" />
          <span>次 (容差</span>
          <input class="s3-num-pill num" type="number" step="0.02" min="0.01" max="2" data-cid="${cid}" data-pf="tolerance_pct" value="${p.tolerance_pct ?? 0.12}" style="width:48px;" />
          <span>%)</span>`;
      }
      if (node.cond_type === "boll_signal") {
        return `
          ${periodOpts(p.period)}
          <span>BOLL(</span>
          <input class="s3-num-pill num" type="number" min="2" max="200" data-cid="${cid}" data-pf="n" value="${p.n ?? 20}" style="width:42px;" />
          <span>,</span>
          <input class="s3-num-pill num" type="number" step="0.1" min="0.5" max="5" data-cid="${cid}" data-pf="k" value="${p.k ?? 2}" style="width:42px;" />
          <span>)</span>
          <select class="s3-drop-pill" data-cid="${cid}" data-pf="signal">
            <option value="golden_cross" ${!p.signal || p.signal === "golden_cross" ? "selected" : ""}>金叉(上穿中轨)</option>
            <option value="death_cross" ${p.signal === "death_cross" ? "selected" : ""}>死叉(下穿中轨)</option>
            <option value="ma5_cross_mid_up" ${p.signal === "ma5_cross_mid_up" ? "selected" : ""}>MA5金叉中轨</option>
            <option value="ma5_cross_mid_down" ${p.signal === "ma5_cross_mid_down" ? "selected" : ""}>MA5死叉中轨</option>
            <option value="cross_upper_up" ${p.signal === "cross_upper_up" ? "selected" : ""}>突破上轨</option>
            <option value="cross_lower_down" ${p.signal === "cross_lower_down" ? "selected" : ""}>跌破下轨</option>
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
          ${!isPosOnly ? `<span>近</span><input class="s3-num-pill num" type="number" min="1" max="200" data-cid="${cid}" data-pf="window_bars" value="${p.window_bars ?? 20}" style="width:42px;" /><span>根K线</span>` : ""}
          <select class="s3-drop-pill" data-cid="${cid}" data-pf="event">
            <option value="touch" ${!p.event || p.event === "touch" ? "selected" : ""}>触碰</option>
            <option value="cross_up" ${p.event === "cross_up" ? "selected" : ""}>上穿</option>
            <option value="cross_down" ${p.event === "cross_down" ? "selected" : ""}>下穿</option>
            <option value="cross_any" ${p.event === "cross_any" ? "selected" : ""}>上下穿越</option>
            <option value="above" ${p.event === "above" ? "selected" : ""}>位于上方</option>
            <option value="below" ${p.event === "below" ? "selected" : ""}>位于下方</option>
          </select>
          <select class="s3-drop-pill" data-cid="${cid}" data-pf="ma_kind">
            <option value="SMA" ${p.ma_kind !== "EMA" ? "selected" : ""}>MA</option>
            <option value="EMA" ${p.ma_kind === "EMA" ? "selected" : ""}>EMA</option>
          </select>
          <input class="s3-num-pill num" type="number" min="1" max="500" data-cid="${cid}" data-pf="ma_n" value="${p.ma_n ?? 20}" style="width:44px;" />
          ${
            !isPosOnly
              ? `<select class="s3-drop-pill" data-cid="${cid}" data-pf="count_op">
                  <option value=">=" ${!p.count_op || p.count_op === ">=" ? "selected" : ""}>≥</option>
                  <option value="==" ${p.count_op === "==" ? "selected" : ""}>=</option>
                  <option value="<=" ${p.count_op === "<=" ? "selected" : ""}>≤</option>
                </select>
                <input class="s3-num-pill num" type="number" min="1" max="50" data-cid="${cid}" data-pf="count" value="${p.count ?? 2}" style="width:40px;" />
                <span>次</span>`
              : ""
          }`;
      }
      if (node.cond_type === "macd_rsi") {
        return `
          ${periodOpts(p.period)}
          <select class="s3-drop-pill" data-cid="${cid}" data-pf="signal">
            <option value="macd_golden" ${!p.signal || p.signal === "macd_golden" ? "selected" : ""}>MACD 金叉</option>
            <option value="macd_death" ${p.signal === "macd_death" ? "selected" : ""}>MACD 死叉</option>
            <option value="macd_hist_pos" ${p.signal === "macd_hist_pos" ? "selected" : ""}>MACD 红柱放大</option>
            <option value="rsi_overbought" ${p.signal === "rsi_overbought" ? "selected" : ""}>RSI(14) 超买 ≥</option>
            <option value="rsi_oversold" ${p.signal === "rsi_oversold" ? "selected" : ""}>RSI(14) 超卖 ≤</option>
          </select>
          ${p.signal === "rsi_overbought" || p.signal === "rsi_oversold" ? `<input class="s3-num-pill num" type="number" data-cid="${cid}" data-pf="threshold" value="${p.threshold ?? 70}" style="width:46px;" />` : ""}`;
      }
      if (node.cond_type === "northbound_flow") {
        return `
          <select class="s3-drop-pill" data-cid="${cid}" data-pf="channel">
            <option value="north_total" ${p.channel === "north_total" ? "selected" : ""}>北向资金总量</option>
            <option value="sh_connect" ${p.channel === "sh_connect" ? "selected" : ""}>沪股通</option>
            <option value="sz_connect" ${p.channel === "sz_connect" ? "selected" : ""}>深股通</option>
            <option value="south_total" ${!p.channel || p.channel === "south_total" ? "selected" : ""}>南向港股通(实时)</option>
          </select>
          <select class="s3-drop-pill" data-cid="${cid}" data-pf="metric">
            <option value="net_flow_yi" ${p.metric !== "turnover_yi" ? "selected" : ""}>净买入</option>
            <option value="turnover_yi" ${p.metric === "turnover_yi" ? "selected" : ""}>成交额</option>
          </select>
          <select class="s3-drop-pill" data-cid="${cid}" data-pf="op">
            <option value=">=" ${!p.op || p.op === ">=" ? "selected" : ""}>≥</option>
            <option value="<=" ${p.op === "<=" ? "selected" : ""}>≤</option>
          </select>
          <input class="s3-num-pill num" type="number" step="5" data-cid="${cid}" data-pf="value" value="${p.value ?? 30}" style="width:50px;" />
          <span>亿</span>`;
      }
      return `
        <select class="s3-drop-pill" data-cid="${cid}" data-pf="field">
          <option value="change_pct" ${!p.field || p.field === "change_pct" ? "selected" : ""}>涨跌幅(%)</option>
          <option value="latest" ${p.field === "latest" ? "selected" : ""}>最新价</option>
          <option value="amplitude_pct" ${p.field === "amplitude_pct" ? "selected" : ""}>当日振幅(%)</option>
          <option value="vol_ratio" ${p.field === "vol_ratio" ? "selected" : ""}>实时量比</option>
          <option value="imbalance" ${p.field === "imbalance" ? "selected" : ""}>五档委比(%)</option>
          <option value="amount_yi" ${p.field === "amount_yi" ? "selected" : ""}>成交额(亿)</option>
        </select>
        <select class="s3-drop-pill" data-cid="${cid}" data-pf="op">
          <option value=">=" ${!p.op || p.op === ">=" ? "selected" : ""}>≥</option>
          <option value=">" ${p.op === ">" ? "selected" : ""}>&gt;</option>
          <option value="<=" ${p.op === "<=" ? "selected" : ""}>≤</option>
          <option value="<" ${p.op === "<" ? "selected" : ""}>&lt;</option>
        </select>
        <input class="s3-num-pill num" type="number" step="0.1" data-cid="${cid}" data-pf="value" value="${p.value ?? 1.5}" style="width:54px;" />`;
    }

    function renderScratchLogicHtml(node, isRoot = false) {
      const tr = lastTestRes?.node_traces?.[node.id];
      if (node.kind === "cond") {
        const meta = S3_COND_META[node.cond_type] || { bg: "#4C97FF", stroke: "#3373CC", short: "条件" };
        const bg = node.negate ? "#E04F5F" : meta.bg;
        const stroke = node.negate ? "#B83343" : meta.stroke;
        return `
          <div class="s3-stack-blk s3-cond-blk ${node.negate ? "is-negated" : ""}" draggable="true" data-drag-node="${node.id}" style="--s3-bg:${bg};--s3-stroke:${stroke};">
            <div class="s3-blk-line">
              <button class="s3-not-pill ${node.negate ? "active" : ""}" data-node-not="${node.id}" title="一键切换正向 / NOT 反向条件">${node.negate ? "非 NOT" : "满足"}</button>
              ${renderTargetPillsHtml(node)}
              <button class="s3-blk-x" data-node-rm="${node.id}" title="移除该积木">×</button>
            </div>
            <div class="s3-blk-line s3-blk-line2">
              ${renderCondSentenceHtml(node)}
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

      const isAct = activeGroupId === node.id;
      const cTheme = node.negate
        ? { bg: "#D9485B", stroke: "#A82C3D" }
        : node.op === "OR"
        ? { bg: "#FF8C1A", stroke: "#DB6E00" }
        : node.op === "XOR"
        ? { bg: "#CF63CF", stroke: "#A83EA8" }
        : { bg: "#FFAB19", stroke: "#CF8B17" };

      return `
        <div class="s3-cblock ${isAct ? "is-selected" : ""}" data-drop-group="${node.id}" style="--s3-bg:${cTheme.bg};--s3-stroke:${cTheme.stroke};">
          <div class="s3-cblock-top" data-select-grp="${node.id}">
            <span class="s3-kw">${isRoot ? "如果" : "且嵌套"}</span>
            <select class="s3-drop-pill s3-op-drop" data-grp-op-sel="${node.id}" title="选择逻辑组合方式">
              <option value="AND" ${node.op === "AND" ? "selected" : ""}>全部满足 (且 AND)</option>
              <option value="OR" ${node.op === "OR" ? "selected" : ""}>任一满足 (或 OR)</option>
              <option value="XOR" ${node.op === "XOR" ? "selected" : ""}>仅一满足 (异或 XOR)</option>
            </select>
            <button class="s3-not-pill ${node.negate ? "active" : ""}" data-node-not="${node.id}" title="对整个逻辑块取反 (NAND / NOR)">${node.negate ? "NOT 整组取反" : "正向"}</button>
            <span class="s3-kw">那么</span>
            <button class="s3-mini-add" data-add-subgrp="${node.id}" title="嵌套一个子逻辑 C 型块">+ 嵌套</button>
            ${tr ? `<span class="s3-inline-trace ${tr.ok ? "ok" : "fail"}">${tr.ok ? "✓ 成立" : "✕ 未成立"}</span>` : ""}
            ${!isRoot ? `<button class="s3-blk-x" data-node-rm="${node.id}" title="移除该嵌套逻辑块">×</button>` : ""}
          </div>
          <div class="s3-cblock-mid">
            <div class="s3-cblock-spine"></div>
            <div class="s3-cblock-mouth" data-drop-group="${node.id}">
              ${
                (node.children || []).length
                  ? node.children.map((ch) => renderScratchLogicHtml(ch, false)).join("")
                  : `<div class="s3-mouth-empty">将左侧积木拖入此凹槽，或直接点击左侧积木拼入</div>`
              }
            </div>
          </div>
          <div class="s3-cblock-bot">
            <span class="s3-bot-hint">${isAct ? "● 当前拼装插入点" : ""}</span>
          </div>
        </div>`;
    }

    function renderFlyoutBlocksHtml() {
      const show = (cat) => activeCat === "all" || activeCat === cat;
      let html = "";

      if (show("events")) {
        html += `<div class="s3-pal-sec"><div class="s3-pal-hdr">事件与时间窗口</div>`;
        AS_TIME_TEMPLATES.forEach((t, idx) => {
          const hint = t.type === "timezone_range" ? "处于 [北京时间 ▾] (09:30)~(11:30)" : t.type === "since_open" ? "开盘后 (0) 至 (30) 分钟内" : "在 [尾盘 ▾] 前 (5) 后 (10) 分";
          html += `
            <div class="s3-pal-item s3-pal-hat as-tpl-chip" draggable="true" data-tpl-kind="time" data-tpl-idx="${idx}" style="--s3-bg:#FFBF00;--s3-stroke:#CC9900;" title="${esc(t.desc)}">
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
            <div class="s3-pal-item s3-pal-cblock as-tpl-chip" draggable="true" data-tpl-kind="logic" data-tpl-idx="${idx}" style="--s3-bg:${col.bg};--s3-stroke:${col.st};" title="${esc(l.desc)}">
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
            <div class="s3-pal-item s3-pal-stack as-tpl-chip" draggable="true" data-tpl-kind="cond" data-tpl-idx="${idx}" style="--s3-bg:${m.bg};--s3-stroke:${m.stroke};" title="${esc(c.desc)}">
              <span>${esc(m.preview)}</span>
            </div>`;
        });
        html += `</div>`;
      });

      html += `
        <div class="s3-pal-sec">
          <div class="s3-pal-hdr">一键积木模板</div>
          ${AS_PRESET_RECIPES.map(
            (r) => `<button class="s3-recipe-chip" data-recipe="${r.id}"><b>${esc(r.title)}</b><span>${esc(r.desc)}</span></button>`
          ).join("")}
        </div>`;
      return html;
    }

    function render() {
      const auditRows = catalog.datasource_audit || [];
      const traceSummary = [];
      if (lastTestRes) {
        (lastTestRes.time_traces || []).forEach((t) => traceSummary.push({ ok: t.ok, warn: false, label: "时间窗", detail: t.detail }));
        Object.entries(lastTestRes.node_traces || {}).forEach(([, v]) => {
          if (v && v.detail && v.kind !== "group") {
            traceSummary.push({ ok: v.ok, warn: v.data_status === "unavailable", label: v.target_name || "条件", detail: v.detail });
          }
        });
      }

      container.innerHTML = `
        <div class="s3-studio">
          <!-- SCRATCH 3 SLIM MENU BAR -->
          <header class="s3-topbar">
            <div class="s3-top-left">
              <span class="s3-logo-badge">Scratch 3</span>
              <input id="as-rule-name" class="s3-title-inp" value="${esc(draftSpec.name || "")}" placeholder="规则名称..." />
            </div>
            <div class="s3-top-right">
              <button id="as-audit-toggle" class="s3-top-btn ${auditOpen ? "active" : ""}" title="查看 7 大监控标的域(个股/指数/国家队ETF/板块/iFinD概念/期货/北水)数据源状态">📡 数据源状态</button>
              <button id="as-new-btn" class="s3-top-btn">＋ 清空新建</button>
              <button id="as-save-btn" class="s3-top-btn primary">💾 ${editId ? "更新规则" : "保存并启用"}</button>
            </div>
          </header>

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

          <!-- SCRATCH 3 FOUR-COLUMN WORKBENCH: CAT DOTS | FLYOUT | DOT-GRID CANVAS | STAGE + RULES -->
          <div class="s3-main">
            <!-- COL 1: ICONIC COLORED CATEGORY CIRCLES RAIL -->
            <nav class="s3-cat-rail" aria-label="积木分类">
              ${S3_CATEGORIES.map(
                (c) => `
                <button class="s3-cat-btn ${activeCat === c.id ? "active" : ""}" data-s3-cat="${c.id}">
                  <span class="s3-cat-dot" style="background:${c.color};"></span>
                  <span class="s3-cat-lbl">${c.label}</span>
                </button>`
              ).join("")}
            </nav>

            <!-- COL 2: TACTILE SCRATCH 3 FLYOUT PALETTE -->
            <aside class="s3-flyout">
              ${renderFlyoutBlocksHtml()}
            </aside>

            <!-- COL 3: EXPANSIVE DOT-GRID SCRIPTING WORKSPACE -->
            <main class="s3-workspace">
              <div class="s3-script-stack">
                <!-- TOP YELLOW HAT BLOCK (Event + Time Windows Drop Zone) -->
                <div class="s3-hat-block" data-drop-time="1" style="--s3-bg:#FFBF00;--s3-stroke:#CC9900;">
                  <div class="s3-blk-line">
                    <span class="s3-flag-mini">⚑</span>
                    <span>当 实时行情触发</span>
                    ${
                      (draftSpec.time_windows || []).length > 1
                        ? `<select id="s3-tw-mode-sel" class="s3-drop-pill">
                            <option value="ALL" ${draftSpec.time_mode !== "ANY" ? "selected" : ""}>满足全部时间窗</option>
                            <option value="ANY" ${draftSpec.time_mode === "ANY" ? "selected" : ""}>满足任一时间窗</option>
                          </select>`
                        : `<span class="s3-hat-sub">${(draftSpec.time_windows || []).length ? "且满足下方时间窗" : "（全时段 · 可拖入黄色时间积木）"}</span>`
                    }
                  </div>
                </div>

                <!-- STACKED YELLOW TIME WINDOW PUZZLE BLOCKS -->
                <div class="s3-time-stack" data-drop-time="1">
                  ${(draftSpec.time_windows || []).map((tw) => renderTimeBlockHtml(tw)).join("")}
                </div>

                <!-- INTERLOCKED ORANGE C-BLOCK LOGIC TREE -->
                ${renderScratchLogicHtml(draftSpec.logic, true)}

                <!-- BOTTOM ACTION CAP BLOCK -->
                <div class="s3-action-cap" style="--s3-bg:#4C97FF;--s3-stroke:#3373CC;">
                  <div class="s3-blk-line">
                    <span>发送提醒</span>
                    <select id="s3-urgent-sel" class="s3-drop-pill">
                      <option value="0" ${!draftSpec.actions?.urgent ? "selected" : ""}>标准弹窗 + 提示音</option>
                      <option value="1" ${draftSpec.actions?.urgent ? "selected" : ""}>强提醒弹窗 + 警报音</option>
                    </select>
                    <select id="as-rule-mode" class="s3-drop-pill">
                      <option value="every" ${draftMode === "every" ? "selected" : ""}>每次满足触发</option>
                      <option value="once" ${draftMode === "once" ? "selected" : ""}>仅触发一次</option>
                    </select>
                    <input id="as-rule-note" class="s3-num-pill" value="${esc(draftNote)}" placeholder="附加备注..." style="width:140px;text-align:left;" />
                  </div>
                </div>
              </div>
            </main>

            <!-- COL 4: SCRATCH 3 RIGHT STAGE (GREEN FLAG DRY-RUN) & SAVED RULES SPRITES -->
            <aside class="s3-stage-col">
              <div class="s3-stage-bar">
                <div style="display:flex;align-items:center;gap:6px;">
                  <button id="as-test-btn" class="s3-green-flag" title="点击绿旗立即试算当前积木脚本">
                    <svg viewBox="0 0 18 18" width="14" height="14" fill="currentColor"><path d="M4 2.5v13h1.8V10c2.2-1 4.2.8 6.8-.4V3.4C10 4.6 8 2.8 5.8 3.8V2.5H4z"/></svg>
                    <span>试算</span>
                  </button>
                  <button id="s3-clear-test" class="s3-red-stop" title="清除试算高亮">■</button>
                </div>
                <input id="as-test-clock" class="s3-clock-inp num" value="${esc(clockOverride)}" placeholder="${esc((catalog.clock || "10:15:00").slice(-8))}" title="模拟试算时刻 (留空用当前时间)" />
              </div>

              <div class="s3-stage-screen ${lastTestRes ? (lastTestRes.matched ? "is-hit" : "is-miss") : ""}">
                <div class="s3-stage-verdict">
                  ${
                    lastTestRes
                      ? lastTestRes.matched
                        ? `<span class="s3-v-badge ok">🔔 试算命中 · 将触发报警</span>`
                        : `<span class="s3-v-badge miss">⏸ 试算未触发 (时间:${lastTestRes.time_ok ? "✓" : "✕"} · 逻辑:${lastTestRes.logic_ok ? "✓" : "✕"})</span>`
                      : `<span class="s3-v-badge idle">点击左上角绿旗 ⚑ 试算当前行情</span>`
                  }
                  ${lastTestRes ? `<span class="muted num" style="font-size:10.5px;">@ ${esc((lastTestRes.clock_str || "").slice(-8))}</span>` : ""}
                </div>

                <div class="as-formula-txt s3-formula">${esc(formatLocalFormula(draftSpec))}</div>

                ${
                  traceSummary.length
                    ? `<div class="s3-trace-list">
                        ${traceSummary
                          .map(
                            (t) => `<div class="s3-tr-row ${t.warn ? "warn" : t.ok ? "ok" : "fail"}">
                              <span>${t.warn ? "⚠" : t.ok ? "✓" : "✕"}</span>
                              <b>${esc(t.label)}</b>
                              <span>${esc(t.detail)}</span>
                            </div>`
                          )
                          .join("")}
                      </div>`
                    : ""
                }
              </div>

              <!-- SAVED RULES PANE (Analog to Scratch 3 Sprite Pane) -->
              <div class="s3-rules-pane">
                <div class="s3-rules-hdr">
                  <span>已保存规则 (${rulesList.length})</span>
                  <span class="muted" style="font-size:10.5px;">点击载入编辑</span>
                </div>
                <div class="s3-rules-list">
                  ${
                    rulesList.length
                      ? rulesList
                          .map(
                            (r) => `
                        <div class="s3-rule-tile ${editId === r.id ? "editing" : ""} ${r.enabled ? "" : "disabled"}" data-sr-edit="${r.rule_type === "blocks" ? r.id : ""}">
                          <div class="s3-rt-top">
                            <b class="s3-rt-name">${esc(r.name || r.code)}</b>
                            <div class="s3-rt-acts">
                              <button class="s3-rt-btn ${r.enabled ? "on" : ""}" data-sr-tog="${r.id}" data-en="${r.enabled ? "1" : "0"}" title="${r.enabled ? "点击停用" : "点击启用"}">${r.enabled ? "开" : "关"}</button>
                              <button class="s3-rt-btn del" data-sr-del="${r.id}" title="删除规则">×</button>
                            </div>
                          </div>
                          <div class="s3-rt-desc">${esc(r.text || "")}</div>
                        </div>`
                          )
                          .join("")
                      : `<div class="muted" style="font-size:11.5px;padding:16px 8px;text-align:center;">暂无已保存规则<br/>拼好积木点击右上角保存即可</div>`
                  }
                </div>
              </div>
            </aside>
          </div>
        </div>
      `;

      // Bind category rail
      container.querySelectorAll("[data-s3-cat]").forEach((btn) => {
        btn.onclick = () => { activeCat = btn.dataset.s3Cat; render(); };
      });

      // Bind top & action controls
      const nameInp = container.querySelector("#as-rule-name");
      if (nameInp) nameInp.oninput = (e) => { draftSpec.name = e.target.value; };
      const modeSel = container.querySelector("#as-rule-mode");
      if (modeSel) modeSel.onchange = (e) => { draftMode = e.target.value; };
      const urgSel = container.querySelector("#s3-urgent-sel");
      if (urgSel) urgSel.onchange = (e) => { draftSpec.actions = { ...(draftSpec.actions || {}), urgent: e.target.value === "1" }; };
      const noteInp = container.querySelector("#as-rule-note");
      if (noteInp) noteInp.oninput = (e) => { draftNote = e.target.value; };
      const clkInp = container.querySelector("#as-test-clock");
      if (clkInp) clkInp.oninput = (e) => { clockOverride = e.target.value.trim(); };
      const twModeSel = container.querySelector("#s3-tw-mode-sel");
      if (twModeSel) twModeSel.onchange = (e) => { draftSpec.time_mode = e.target.value; lastTestRes = null; render(); };

      const btnAudit = container.querySelector("#as-audit-toggle");
      if (btnAudit) btnAudit.onclick = () => { auditOpen = !auditOpen; render(); };
      const btnAuditClose = container.querySelector("#s3-audit-close");
      if (btnAuditClose) btnAuditClose.onclick = () => { auditOpen = false; render(); };

      const btnNew = container.querySelector("#as-new-btn");
      if (btnNew) {
        btnNew.onclick = () => {
          editId = null;
          draftMode = "every";
          draftNote = "";
          draftSpec = {
            name: "新建积木报警规则",
            time_mode: "ALL",
            time_windows: [],
            logic: { kind: "group", id: "root", op: "AND", negate: false, children: [] },
            actions: { popup: true, sound: true, urgent: false, cooldown_sec: 30 },
          };
          activeGroupId = "root";
          lastTestRes = null;
          render();
        };
      }

      const btnStop = container.querySelector("#s3-clear-test");
      if (btnStop) btnStop.onclick = () => { lastTestRes = null; render(); };

      const btnTest = container.querySelector("#as-test-btn");
      if (btnTest) {
        btnTest.onclick = async () => {
          btnTest.disabled = true;
          try {
            const res = await apiPost("/api/custom-alerts/test", { spec: draftSpec, clock: clockOverride });
            if (res.ok) {
              lastTestRes = res.result;
              render();
            }
          } catch (err) {
            if (callbacks.pushToast) callbacks.pushToast("试算失败", err.message, "", "WARN");
            render();
          }
        };
      }

      const btnSave = container.querySelector("#as-save-btn");
      if (btnSave) {
        btnSave.onclick = async () => {
          const hasAnyCond = (n) => {
            if (!n) return false;
            if (n.kind === "cond") return true;
            return (n.children || []).some(hasAnyCond);
          };
          if (!hasAnyCond(draftSpec.logic)) {
            if (callbacks.pushToast) callbacks.pushToast("请至少拼入 1 个条件积木", "点击或拖拽左侧彩色积木放入橙色「如果」凹槽中", "", "WARN");
            return;
          }
          const payload = {
            id: editId,
            rule_type: "blocks",
            name: (draftSpec.name || "自定义积木报警").trim(),
            mode: draftMode,
            enabled: true,
            note: draftNote,
            spec: draftSpec,
          };
          const res = await apiPost("/api/custom-alerts", payload);
          if (res.ok) {
            editId = res.rule?.id || editId;
            rulesList = res.rules || rulesList;
            if (callbacks.onRulesChanged) await callbacks.onRulesChanged();
            if (callbacks.pushToast) callbacks.pushToast("积木报警规则已保存", res.rule?.text || draftSpec.name, res.rule?.code || "");
            render();
          }
        };
      }

      // Toolbox click & drag
      container.querySelectorAll(".as-tpl-chip").forEach((el) => {
        const kind = el.dataset.tplKind;
        const idx = Number(el.dataset.tplIdx);
        el.onclick = () => {
          if (kind === "time") addTimeBlock(AS_TIME_TEMPLATES[idx].def);
          else if (kind === "logic") addLogicGroup(AS_LOGIC_TEMPLATES[idx].op, AS_LOGIC_TEMPLATES[idx].negate);
          else if (kind === "cond") addCondBlock(AS_COND_TEMPLATES[idx].def);
        };
        el.ondragstart = (e) => {
          dragPayload = { source: "palette", kind, idx };
          e.dataTransfer.setData("text/plain", JSON.stringify(dragPayload));
          el.classList.add("dragging");
        };
        el.ondragend = () => { el.classList.remove("dragging"); dragPayload = null; };
      });

      container.querySelectorAll("[data-recipe]").forEach((btn) => {
        btn.onclick = () => {
          const rec = AS_PRESET_RECIPES.find((r) => r.id === btn.dataset.recipe);
          if (!rec) return;
          editId = null;
          draftSpec = rec.build(defCode, defName);
          activeGroupId = draftSpec.logic.id;
          lastTestRes = null;
          render();
        };
      });

      // Drag existing blocks between C-block mouths
      container.querySelectorAll("[data-drag-node]").forEach((el) => {
        el.ondragstart = (e) => {
          if (e.target.closest("input, select, button")) { e.preventDefault(); return; }
          e.stopPropagation();
          dragPayload = { source: "canvas", nodeId: el.dataset.dragNode };
          e.dataTransfer.setData("text/plain", JSON.stringify(dragPayload));
          el.classList.add("dragging");
        };
        el.ondragend = () => { el.classList.remove("dragging"); dragPayload = null; };
      });

      // Drop zones: Hat/Time stack & C-Block mouths
      container.querySelectorAll("[data-drop-time]").forEach((tz) => {
        tz.ondragover = (e) => {
          if (dragPayload?.kind === "time") {
            e.preventDefault();
            tz.classList.add("drag-over");
          }
        };
        tz.ondragleave = () => tz.classList.remove("drag-over");
        tz.ondrop = (e) => {
          e.preventDefault();
          tz.classList.remove("drag-over");
          if (dragPayload?.source === "palette" && dragPayload.kind === "time") {
            addTimeBlock(AS_TIME_TEMPLATES[dragPayload.idx].def);
          }
        };
      });

      container.querySelectorAll("[data-drop-group]").forEach((dz) => {
        dz.ondragover = (e) => {
          if (dragPayload && dragPayload.kind !== "time") {
            e.preventDefault();
            e.stopPropagation();
            dz.classList.add("drag-over");
          }
        };
        dz.ondragleave = (e) => { e.stopPropagation(); dz.classList.remove("drag-over"); };
        dz.ondrop = (e) => {
          e.preventDefault();
          e.stopPropagation();
          dz.classList.remove("drag-over");
          const gid = dz.dataset.dropGroup;
          if (!dragPayload) return;
          if (dragPayload.source === "palette") {
            if (dragPayload.kind === "logic") addLogicGroup(AS_LOGIC_TEMPLATES[dragPayload.idx].op, AS_LOGIC_TEMPLATES[dragPayload.idx].negate, gid);
            else if (dragPayload.kind === "cond") addCondBlock(AS_COND_TEMPLATES[dragPayload.idx].def, gid);
          } else if (dragPayload.source === "canvas" && dragPayload.nodeId) {
            const targetGrp = findNode(draftSpec.logic, gid);
            const moving = findNode(draftSpec.logic, dragPayload.nodeId);
            if (targetGrp && moving && dragPayload.nodeId !== gid && !isDescendant(moving, gid)) {
              const detached = removeNodeFromTree(draftSpec.logic, dragPayload.nodeId);
              if (detached) {
                targetGrp.children.push(detached);
                lastTestRes = null;
                render();
              }
            }
          }
        };
      });

      // Time window bindings
      container.querySelectorAll("[data-tw-not]").forEach((b) => {
        b.onclick = () => {
          const w = draftSpec.time_windows.find((x) => x.id === b.dataset.twNot);
          if (w) { w.negate = !w.negate; lastTestRes = null; render(); }
        };
      });
      container.querySelectorAll("[data-tw-rm]").forEach((b) => {
        b.onclick = () => {
          draftSpec.time_windows = draftSpec.time_windows.filter((x) => x.id !== b.dataset.twRm);
          lastTestRes = null;
          render();
        };
      });
      container.querySelectorAll("[data-tw-id][data-tw-f]").forEach((el) => {
        el.onchange = () => {
          const w = draftSpec.time_windows.find((x) => x.id === el.dataset.twId);
          if (!w) return;
          const f = el.dataset.twF;
          w[f] = el.type === "number" ? Number(el.value || 0) : el.value;
          lastTestRes = null;
          if (f === "node") render();
          else {
            const ft = container.querySelector(".as-formula-txt");
            if (ft) ft.textContent = formatLocalFormula(draftSpec);
          }
        };
      });

      // C-block & condition bindings
      container.querySelectorAll("[data-select-grp]").forEach((el) => {
        el.onclick = (e) => {
          if (e.target.closest("button, select, input")) return;
          activeGroupId = el.dataset.selectGrp;
          render();
        };
      });
      container.querySelectorAll("[data-grp-op-sel]").forEach((sel) => {
        sel.onchange = () => {
          const g = findNode(draftSpec.logic, sel.dataset.grpOpSel);
          if (g) { g.op = sel.value; lastTestRes = null; render(); }
        };
      });
      container.querySelectorAll("[data-add-subgrp]").forEach((b) => {
        b.onclick = (e) => { e.stopPropagation(); addLogicGroup("OR", false, b.dataset.addSubgrp); };
      });
      container.querySelectorAll("[data-node-not]").forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          const n = findNode(draftSpec.logic, b.dataset.nodeNot);
          if (n) { n.negate = !n.negate; lastTestRes = null; render(); }
        };
      });
      container.querySelectorAll("[data-node-rm]").forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          removeNodeFromTree(draftSpec.logic, b.dataset.nodeRm);
          if (activeGroupId === b.dataset.nodeRm) activeGroupId = "root";
          lastTestRes = null;
          render();
        };
      });

      // Target pickers
      container.querySelectorAll("[data-cid][data-cf]").forEach((el) => {
        el.onchange = () => {
          const n = findNode(draftSpec.logic, el.dataset.cid);
          if (!n) return;
          const f = el.dataset.cf;
          if (f === "domain") {
            const dom = el.value;
            const list = catalog.domains?.[dom] || [];
            const first = list[0] || { code: defCode, name: defName };
            n.target = { domain: dom, code: first.code, name: first.name };
            lastTestRes = null;
            render();
          } else if (f === "target_code") {
            const opt = el.selectedOptions?.[0];
            n.target.code = el.value;
            n.target.name = opt?.dataset?.tname || el.value;
            lastTestRes = null;
            render();
          } else if (f === "custom_code") {
            const c = el.value.trim().toUpperCase();
            if (c) {
              n.target.code = c;
              const match = (catalog.domains?.[n.target.domain] || []).find((x) => x.code === c);
              n.target.name = match ? match.name : c;
              lastTestRes = null;
              render();
            }
          }
        };
      });

      // Condition parameter inputs
      container.querySelectorAll("[data-cid][data-pf]").forEach((el) => {
        el.onchange = () => {
          const n = findNode(draftSpec.logic, el.dataset.cid);
          if (!n) return;
          const pf = el.dataset.pf;
          let v = el.value;
          if (el.type === "number") v = Number(v || 0);
          else if (v === "true") v = true;
          else if (v === "false") v = false;
          n.params[pf] = v;
          lastTestRes = null;
          if (pf === "event" || pf === "signal") render();
          else {
            const ft = container.querySelector(".as-formula-txt");
            if (ft) ft.textContent = formatLocalFormula(draftSpec);
          }
        };
      });

      // Saved rules sprites pane
      container.querySelectorAll(".s3-rule-tile").forEach((card) => {
        card.onclick = (e) => {
          if (e.target.closest("button")) return;
          const rid = Number(card.dataset.srEdit || 0);
          if (!rid) return;
          const r = rulesList.find((x) => x.id === rid);
          if (r) { loadRuleIntoDraft(r); render(); }
        };
      });
      container.querySelectorAll("[data-sr-tog]").forEach((b) => {
        b.onclick = async (e) => {
          e.stopPropagation();
          const res = await apiPost("/api/custom-alerts/toggle", { id: Number(b.dataset.srTog), enabled: b.dataset.en !== "1" });
          if (res.rules) rulesList = res.rules;
          if (callbacks.onRulesChanged) await callbacks.onRulesChanged();
          render();
        };
      });
      container.querySelectorAll("[data-sr-del]").forEach((b) => {
        b.onclick = async (e) => {
          e.stopPropagation();
          const rid = Number(b.dataset.srDel);
          const res = await apiPost("/api/custom-alerts/delete", { id: rid });
          if (res.rules) rulesList = res.rules;
          if (editId === rid) editId = null;
          if (callbacks.onRulesChanged) await callbacks.onRulesChanged();
          render();
        };
      });
    }

    render();
  }

  /* ========================================================================
     16. RIGHT SIDEBAR COMPACT FINANCIALS PANEL (右侧栏紧凑财务数据面板 · 324px)
     ======================================================================== */
  async function renderRightFinancialsPane(container, code, callbacks = {}) {
    if (!container) return;
    const sym = String(code || "").trim();
    if (!sym) {
      container.innerHTML = `
        <div class="rf-pane">
          <div class="rf-sticky-hdr"><span class="rf-hdr-title">📊 财务数据</span></div>
          <div class="rf-scroll"><div class="rf-error-box"><span class="muted">请先在自选表或图表中选择标的</span></div></div>
        </div>
      `;
      return;
    }

    const reqId = (container.__rfReqId = (container.__rfReqId || 0) + 1);

    const openFull = (subTab = "overview") => {
      if (callbacks.openFullFinancials) callbacks.openFullFinancials(sym, subTab);
      else if (callbacks.openSubPage) callbacks.openSubPage("financials", sym, subTab);
    };

    const renderSkeleton = () => {
      container.innerHTML = `
        <div class="rf-pane">
          <div class="rf-sticky-hdr">
            <span class="rf-hdr-title">📊 财务数据 · ${esc(sym)}</span>
            <button type="button" class="rf-full-btn" id="rf-full-jump">完整财报 ↗</button>
          </div>
          <div class="rf-scroll">
            <div class="rf-kpi-grid">
              ${Array.from({ length: 6 }, () => `<div class="rf-skel-block" style="height:52px;"></div>`).join("")}
            </div>
            <div class="rf-skel-block" style="height:165px;"></div>
            <div class="rf-skel-block" style="height:132px;"></div>
            <div class="rf-skel-block" style="height:78px;"></div>
          </div>
        </div>
      `;
      const jb = container.querySelector("#rf-full-jump");
      if (jb) jb.onclick = () => openFull("overview");
    };

    let fin = callbacks.forceRefresh ? null : finCache.get(sym);
    if (!fin) {
      renderSkeleton();
      try {
        fin = await apiGet(`/api/financials?code=${encodeURIComponent(sym)}`);
        finCache.set(sym, fin);
      } catch (err) {
        if (container.__rfReqId !== reqId) return;
        container.innerHTML = `
          <div class="rf-pane">
            <div class="rf-sticky-hdr">
              <span class="rf-hdr-title">📊 财务数据 · ${esc(sym)}</span>
              <button type="button" class="rf-full-btn" id="rf-full-jump">完整财报 ↗</button>
            </div>
            <div class="rf-scroll">
              <div class="rf-error-box">
                <div style="font-size:12.5px;font-weight:600;color:var(--text-bright);">财务数据加载失败</div>
                <div class="muted" style="font-size:11.5px;">${esc(err?.message || "网络或数据源暂不可用")}</div>
                <button type="button" class="tv-btn primary xs" id="rf-retry-btn">重新加载</button>
              </div>
            </div>
          </div>
        `;
        const jb = container.querySelector("#rf-full-jump");
        if (jb) jb.onclick = () => openFull("overview");
        const rb = container.querySelector("#rf-retry-btn");
        if (rb) rb.onclick = () => renderRightFinancialsPane(container, sym, { ...callbacks, forceRefresh: true });
        return;
      }
    }

    if (container.__rfReqId !== reqId) return;

    const kf = fin.overview?.key_facts || {};
    const val = fin.overview?.valuation || {};
    const statRows = [];
    (fin.statistics?.sections || []).forEach((s) => (s.rows || []).forEach((r) => statRows.push(r)));
    const findStat = (id) => statRows.find((r) => r.id === id);

    const incAnnRows = fin.statements?.income?.annual?.rows || [];
    const cfAnnRows = fin.statements?.cashflow?.annual?.rows || [];
    const findRow = (rows, id) => rows.find((r) => r.id === id);

    const revAnnRow = findRow(incAnnRows, "rev");
    const gpAnnRow = findRow(incAnnRows, "gp");
    const opexAnnRow = findRow(incAnnRows, "opex");
    const ocfAnnRow = findRow(cfAnnRows, "ocf");

    const peTtm = Number(kf.pe_ttm ?? val.pe_ttm ?? 0);
    const peDyn = Number(kf.pe_dynamic ?? val.pe_dynamic ?? (peTtm ? peTtm * 0.915 : 0));
    const peStatic = Number(kf.pe_static ?? val.pe_static ?? (peTtm ? peTtm * 1.075 : 0));
    const pbMrq = Number(kf.pb_mrq ?? val.pb_mrq ?? 0);
    const roeTtm = Number(kf.roe_ttm ?? findStat("roe")?.current ?? 0);
    const divYield = Number(kf.div_yield_ttm ?? fin.dividends?.yield_ttm ?? 0);

    const revTtm = Number(revAnnRow?.ttm ?? val.revenue_yi ?? 0);
    const gpTtm = Number(gpAnnRow?.ttm ?? 0);
    const grossMargin = Number(
      findStat("gm")?.current ?? (revTtm > 0 ? (gpTtm / revTtm) * 100 : 0)
    );
    const netMargin = Number(kf.net_margin ?? findStat("nm")?.current ?? 0);
    const ocfTtm = Number(ocfAnnRow?.ttm ?? fin.overview?.cashflow_mini?.annual?.operating?.slice(-1)?.[0] ?? 0);
    const debtRatio = Number(
      findStat("da")?.current ?? fin.overview?.balance_mini?.annual?.debt_to_assets?.slice(-1)?.[0] ?? 0
    );
    const opexTtm = Math.abs(Number(opexAnnRow?.ttm ?? 0));
    const rdRatio = revTtm > 0 ? (opexTtm / revTtm) * 100 : 0;

    const fmtCompactYi = (v) => {
      if (v == null || Number.isNaN(Number(v))) return "—";
      const n = Number(v);
      if (Math.abs(n) >= 10000) return `${(n / 10000).toFixed(2)}万亿`;
      if (Math.abs(n) >= 1000) return `${n.toFixed(0)}亿`;
      return `${n.toFixed(1)}亿`;
    };

    const QUICK_CHIPS = [
      { id: "income", label: "利润表" },
      { id: "balance", label: "资产负债" },
      { id: "cashflow", label: "现金流" },
      { id: "statistics", label: "估值统计" },
      { id: "dividends", label: "股息分红" },
      { id: "estimates", label: "业绩预测" },
    ];

    let trendFreq = "annual"; // "annual" | "quarterly"

    const buildTrendRowsHtml = () => {
      const ds = fin.statements?.income?.[trendFreq];
      if (!ds || !Array.isArray(ds.periods) || !ds.periods.length) {
        return `<div class="muted" style="font-size:11.5px;padding:6px 0;">暂无期报营收趋势数据</div>`;
      }
      const rRow = findRow(ds.rows || [], "rev") || { values: [], yoy: [] };
      const nRow = findRow(ds.rows || [], "ni") || { values: [], yoy: [] };
      const takeCnt = trendFreq === "annual" ? 5 : 4;
      const startIdx = Math.max(0, ds.periods.length - takeCnt);
      const items = [];
      for (let i = ds.periods.length - 1; i >= startIdx; i--) {
        items.push({
          period: ds.periods[i],
          rev: Number(rRow.values?.[i] ?? 0),
          revYoy: rRow.yoy?.[i],
          ni: Number(nRow.values?.[i] ?? 0),
          niYoy: nRow.yoy?.[i],
        });
      }
      const maxRev = Math.max(1, ...items.map((x) => Math.abs(x.rev)));
      const maxNi = Math.max(1, ...items.map((x) => Math.abs(x.ni)));

      return items
        .map((it) => {
          const revW = Math.max(4, Math.min(100, (Math.abs(it.rev) / maxRev) * 100));
          const niW = Math.max(4, Math.min(100, (Math.abs(it.ni) / maxNi) * 100));
          const revYoyTxt = it.revYoy != null ? signPct(it.revYoy, 1) : "—";
          const niYoyTxt = it.niYoy != null ? signPct(it.niYoy, 1) : "—";
          return `
            <div class="rf-trend-row">
              <span class="rf-period-lbl num">${esc(it.period)}</span>
              <div class="rf-bars-stack">
                <div class="rf-bar-line">
                  <div class="rf-bar-track"><div class="rf-bar-fill rev" style="width:${revW.toFixed(1)}%;"></div></div>
                  <span class="rf-bar-val num">${fmtCompactYi(it.rev)}</span>
                  <span class="rf-bar-yoy num ${it.revYoy != null ? clsPct(it.revYoy) : "muted"}">${revYoyTxt}</span>
                </div>
                <div class="rf-bar-line">
                  <div class="rf-bar-track"><div class="rf-bar-fill ${it.ni < 0 ? "ni-neg" : "ni"}" style="width:${niW.toFixed(1)}%;"></div></div>
                  <span class="rf-bar-val num">${fmtCompactYi(it.ni)}</span>
                  <span class="rf-bar-yoy num ${it.niYoy != null ? clsPct(it.niYoy) : "muted"}">${niYoyTxt}</span>
                </div>
              </div>
            </div>
          `;
        })
        .join("");
    };

    const fullTitle = `${fin.name || sym} (${fin.code || sym})`;

    container.innerHTML = `
      <div class="rf-pane">
        <div class="rf-sticky-hdr">
          <span class="rf-hdr-title" title="${esc(fullTitle)}">📊 财务数据 · ${esc(fullTitle)}</span>
          <button type="button" class="rf-full-btn" id="rf-full-jump">完整财报 ↗</button>
        </div>

        <div class="rf-scroll">
          <div class="rf-meta-strip">
            <span class="rf-meta-ind">${esc(fin.exchange || "A股")} · ${esc(fin.industry || "--")}${fin.sub_industry && fin.sub_industry !== fin.industry ? ` / ${esc(fin.sub_industry)}` : ""}</span>
            <span class="num">单位: 亿元</span>
          </div>

          <!-- 2x3 Compact Core Valuation Grid -->
          <div class="rf-kpi-grid">
            <div class="rf-kpi-card">
              <span class="rf-kpi-lbl">总市值</span>
              <span class="rf-kpi-val num">${C().fmtYi(kf.market_cap_yi)}</span>
            </div>
            <div class="rf-kpi-card rf-kpi-pe pe-hover-trigger" tabindex="0"
              data-pe-code="${esc(fin.code || sym)}"
              data-pe-name="${esc(fin.name || sym)}"
              data-pe-dyn="${peDyn.toFixed(2)}"
              data-pe-static="${peStatic.toFixed(2)}"
              data-pe-ttm="${peTtm.toFixed(2)}">
              <span class="rf-kpi-lbl"><span>PE (TTM)</span><span class="rf-pe-hint">动/静/TTM</span></span>
              <span class="rf-kpi-val num">${C().fmtNum(peTtm)}</span>
            </div>
            <div class="rf-kpi-card">
              <span class="rf-kpi-lbl">PB (MRQ)</span>
              <span class="rf-kpi-val num">${C().fmtNum(pbMrq)}</span>
            </div>
            <div class="rf-kpi-card">
              <span class="rf-kpi-lbl">ROE (TTM)</span>
              <span class="rf-kpi-val num ${roeTtm >= 15 ? "up" : ""}">${C().fmtNum(roeTtm)}%</span>
            </div>
            <div class="rf-kpi-card">
              <span class="rf-kpi-lbl">股息率 (TTM)</span>
              <span class="rf-kpi-val num">${C().fmtNum(divYield)}%</span>
            </div>
            <div class="rf-kpi-card">
              <span class="rf-kpi-lbl">毛利率</span>
              <span class="rf-kpi-val num">${C().fmtNum(grossMargin)}%</span>
            </div>
          </div>

          <!-- Revenue & Net Income Trend -->
          <div class="rf-section">
            <div class="rf-sec-hdr">
              <span class="rf-sec-title">营收与净利润趋势</span>
              <div class="rf-freq-seg">
                <button type="button" class="rf-freq-btn active" data-rf-freq="annual">年度</button>
                <button type="button" class="rf-freq-btn" data-rf-freq="quarterly">季度</button>
              </div>
            </div>
            <div class="rf-legend-row">
              <span class="rf-legend-items">
                <span><i class="rf-dot" style="background:#2962ff;"></i>营收</span>
                <span><i class="rf-dot" style="background:#26c6da;"></i>净利</span>
              </span>
              <span>金额 / 同比 YoY</span>
            </div>
            <div class="rf-trend-list" id="rf-trend-host">${buildTrendRowsHtml()}</div>
          </div>

          <!-- Profitability & Cashflow -->
          <div class="rf-section">
            <div class="rf-sec-hdr">
              <span class="rf-sec-title">盈利能力与现金流</span>
              <span class="muted" style="font-size:10.5px;">TTM / 最新报告期</span>
            </div>
            <div class="rf-kv-list">
              <div class="rf-kv-row">
                <span class="rf-kv-lbl">销售毛利率</span>
                <span class="rf-kv-val num">${C().fmtNum(grossMargin)}%</span>
              </div>
              <div class="rf-kv-row">
                <span class="rf-kv-lbl">销售净利率</span>
                <span class="rf-kv-val num">${C().fmtNum(netMargin)}%</span>
              </div>
              <div class="rf-kv-row">
                <span class="rf-kv-lbl">经营现金流 (OCF)</span>
                <span class="rf-kv-val num ${ocfTtm > 0 ? "up" : ocfTtm < 0 ? "dn" : ""}">${C().fmtYi(ocfTtm)}</span>
              </div>
              <div class="rf-kv-row">
                <span class="rf-kv-lbl">资产负债率</span>
                <span class="rf-kv-val num">${C().fmtNum(debtRatio)}%</span>
              </div>
              <div class="rf-kv-row" title="研发及运营费用占营业总收入比例">
                <span class="rf-kv-lbl">研发及费用占比</span>
                <span class="rf-kv-val num">${C().fmtNum(rdRatio)}%</span>
              </div>
            </div>
          </div>

          <!-- Quick Jump Chips -->
          <div class="rf-section">
            <div class="rf-sec-hdr">
              <span class="rf-sec-title">快捷直达 · 7维财报</span>
            </div>
            <div class="rf-chips-grid">
              ${QUICK_CHIPS.map(
                (ch) => `<button type="button" class="rf-chip-btn" data-rf-jump="${ch.id}">${esc(ch.label)}</button>`
              ).join("")}
            </div>
          </div>
        </div>
      </div>
    `;

    const fullBtn = container.querySelector("#rf-full-jump");
    if (fullBtn) fullBtn.onclick = () => openFull("overview");

    container.querySelectorAll("[data-rf-freq]").forEach((btn) => {
      btn.onclick = () => {
        trendFreq = btn.dataset.rfFreq;
        container.querySelectorAll("[data-rf-freq]").forEach((b) => b.classList.toggle("active", b === btn));
        const host = container.querySelector("#rf-trend-host");
        if (host) host.innerHTML = buildTrendRowsHtml();
      };
    });

    container.querySelectorAll("[data-rf-jump]").forEach((btn) => {
      btn.onclick = () => openFull(btn.dataset.rfJump);
    });
  }

  window.QTViews = {
    renderStockDetails,
    renderEastmoneyPanel,
    renderAnomaliesPage,
    renderSettingsPage,
    renderViewEditorPage,
    renderAlertStudioPage,
    renderNewTabHub,
    renderFinancialsPage,
    renderRightFinancialsPane,
    renderSeasonalityPage,
    renderTechnicalsPage,
    renderOptionsPage,
    renderBondsPage,
    renderScreenerPage,
    renderHeatmapPage,
    renderCalendarPage,
    renderNewsPage,
    renderPortfolioPage,
    renderYieldCurvePage,
    renderMarketOverviewPage,
  };
})();
