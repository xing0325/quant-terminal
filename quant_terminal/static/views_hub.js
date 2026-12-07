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
        <div class="sd-kv-row"><span>市盈率 (TTM)</span><span class="num">${C().fmtNum(ks.pe_ttm)}</span></div>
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
     2. BROWSER NEW TAB HUB (新标签页 - Exact Replica of 043802.png)
     ======================================================================== */
  const LAYOUT_CARDS = [
    { id: "single", title: "单图标准看盘", sub: "全屏高清K线 · AI框选 · 副图指标", badge: "1×1" },
    { id: "mtf", title: "01. 多周期共振分析", sub: "周线 / 日线 / 1小时 / 15分 四图同屏", badge: "2×2" },
    { id: "radar", title: "02. 全球市场雷达", sub: "标普 · 纳指 · 沪深300 · 恒科 · 美债 · 汇率", badge: "3×3" },
    { id: "focus_context", title: "03. 主视图与市场上下文", sub: "左侧个股主图 + 右侧宽基与行业龙头锚定", badge: "1+3" },
    { id: "sector_rotation", title: "04. 板块轮动全景", sub: "热力矩阵 + 领涨行业K线 + 相对强弱资金流", badge: "轮动" },
    { id: "quant_lab", title: "05. 量化实验室 Quant Lab", sub: "Pine策略编辑 · 买卖信号回测 · 净值回撤曲线", badge: "回测" },
  ];

  const HUB_APPS = [
    { type: "screener", title: "筛选器 · 股票", icon: "🎯", tint: "#2962ff" },
    { type: "heatmap_stock", title: "热图 · 股票", icon: "🟥", tint: "#e11d48" },
    { type: "heatmap_etf", title: "热图 · ETF", icon: "🟩", tint: "#089981" },
    { type: "calendar", title: "日历 · 大事件与IPO", icon: "📅", tint: "#8b5cf6" },
    { type: "news", title: "新闻流 · 官方公告", icon: "📰", tint: "#ec4899" },
    { type: "portfolio", title: "投资组合", icon: "💼", tint: "#14b8a6" },
    { type: "yield_curve", title: "收益率曲线", icon: "📈", tint: "#f59e0b" },
    { type: "options", title: "期权 · T型链与波动率", icon: "⚡", tint: "#06b6d4" },
    { type: "market", title: "市场 · 情绪与板块", icon: "🧭", tint: "#6366f1" },
    { type: "quant_lab_jump", title: "量化实验室 · 策略回测", icon: "🧪", tint: "#10b981" },
  ];

  function renderNewTabHub(container, callbacks = {}) {
    container.innerHTML = `
      <div class="hub-scroll">
        <div class="newtab-top">
          <div class="newtab-hdr-row">
            <h1 class="newtab-h1">超级图表</h1>
            <div class="newtab-search-pill" id="nt-search-trigger">
              <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="8" cy="8" r="5.3"/><path d="M12.2 12.2L16 16"/></svg>
              <span>搜索股票、ETF、指数或全球资产 (/)</span>
            </div>
          </div>

          <div class="newtab-layouts-row">
            <div class="nt-layout-card dashed" id="nt-create-blank">
              <span>＋ 创建新超级图表布局</span>
            </div>
            ${LAYOUT_CARDS.map(
              (l) => `
              <div class="nt-layout-card" data-layout="${l.id}">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span style="font-size:14px;font-weight:700;color:#fff;">${esc(l.title)}</span>
                  <span class="mini-tag num">${esc(l.badge)}</span>
                </div>
                <div class="muted" style="font-size:12px;line-height:1.45;">${esc(l.sub)}</div>
              </div>`
            ).join("")}
          </div>
        </div>

        <div class="newtab-aurora-divider"></div>

        <div class="newtab-grid-wrap">
          ${HUB_APPS.map(
            (app) => `
            <div class="nt-app-card" data-apptype="${app.type}">
              <div class="nt-app-art" style="background:radial-gradient(circle at 50% 38%, ${app.tint}2b 0%, #0d0f15 78%);">
                <div class="nt-app-icon-box" style="border-color:${app.tint}66;">
                  <span style="font-size:24px;">${app.icon}</span>
                </div>
              </div>
              <div class="nt-app-lbl">${esc(app.title)}</div>
            </div>`
          ).join("")}
        </div>
      </div>
    `;

    const st = container.querySelector("#nt-search-trigger");
    if (st && callbacks.openSearch) st.onclick = () => callbacks.openSearch("open_chart");

    const blank = container.querySelector("#nt-create-blank");
    if (blank && callbacks.openLayout) blank.onclick = () => callbacks.openLayout("single");

    container.querySelectorAll("[data-layout]").forEach((el) => {
      el.onclick = () => callbacks.openLayout && callbacks.openLayout(el.dataset.layout);
    });

    container.querySelectorAll("[data-apptype]").forEach((el) => {
      el.onclick = () => {
        const tp = el.dataset.apptype;
        if (tp === "quant_lab_jump") {
          if (callbacks.openLayout) callbacks.openLayout("quant_lab");
        } else if (callbacks.openSubPage) {
          callbacks.openSubPage(tp);
        }
      };
    });

    // Interactive cursor-following spotlight glow on New Tab Hub cards
    container.querySelectorAll(".nt-layout-card, .nt-app-card").forEach((card) => {
      card.addEventListener("mousemove", (e) => {
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${(e.clientX - r.left).toFixed(1)}px`);
        card.style.setProperty("--my", `${(e.clientY - r.top).toFixed(1)}px`);
      });
    });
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

    const state = {
      tab: subTab || "overview",
      drillKey: null, // pe_ttm | basic_eps | employees | div_yield
      stmtKind: "income", // income | balance | cashflow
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
          <div class="fin-fact-item clickable" data-drill="pe_ttm">
            <div class="fin-fact-lbl">市盈率 (TTM) ›</div>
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
    async function loadAndDraw() {
      const p = await apiGet("/api/portfolio");
      const cols = ["#2962ff", "#14b8a6", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4"];
      container.innerHTML = `
        <div class="hub-scroll">
          <div class="subpage-wrap">
            <h1 style="margin:0 0 18px;font-size:24px;color:#fff;">💼 实盘模拟投资组合与仓位风控</h1>

            <div class="fin-facts-grid">
              <div class="fin-fact-item"><div class="fin-fact-lbl">持仓总市值</div><div class="fin-fact-val num" data-countup="${p.total_market_value}" data-decimals="2" data-suffix=" CNY">${C().fmtNum(p.total_market_value)} CNY</div></div>
              <div class="fin-fact-item"><div class="fin-fact-lbl">持仓总成本</div><div class="fin-fact-val num" data-countup="${p.total_cost_value}" data-decimals="2" data-suffix=" CNY">${C().fmtNum(p.total_cost_value)} CNY</div></div>
              <div class="fin-fact-item"><div class="fin-fact-lbl">累计浮动盈亏</div><div class="fin-fact-val num ${clsPct(p.total_pnl)}">${p.total_pnl >= 0 ? "+" : ""}${C().fmtNum(p.total_pnl)} (${signPct(p.total_pnl_pct)})</div></div>
              <div class="fin-fact-item"><div class="fin-fact-lbl">今日盈亏估算</div><div class="fin-fact-val num ${clsPct(p.day_pnl)}">${p.day_pnl >= 0 ? "+" : ""}${C().fmtNum(p.day_pnl)} CNY</div></div>
            </div>

            <div class="fin-2col">
              <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;display:flex;align-items:center;justify-content:space-around;gap:20px;">
                <div id="pf-donut"></div>
                <div style="min-width:190px;">
                  <div style="font-size:14px;font-weight:700;color:#fff;margin-bottom:8px;">仓位权重分布</div>
                  ${(p.positions || [])
                    .map(
                      (r, i) => `
                    <div class="sd-kv-row" style="gap:14px;">
                      <span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${cols[i % cols.length]};margin-right:6px;"></i>${esc(r.name)}</span>
                      <span class="num">${r.weight_pct}%</span>
                    </div>`
                    )
                    .join("")}
                </div>
              </div>

              <div style="background:#0b0d12;border:1px solid var(--border);border-radius:10px;padding:18px;">
                <div style="font-size:14px;font-weight:700;color:#fff;margin-bottom:10px;">新增 / 更新持仓标的</div>
                <div class="tv-row-2">
                  <div class="tv-field"><label>股票/ETF代码</label><input id="pf-code" placeholder="如 300033.SZ" /></div>
                  <div class="tv-field"><label>持仓股数</label><input id="pf-shares" type="number" value="500" /></div>
                </div>
                <div class="tv-row-2">
                  <div class="tv-field"><label>持仓成本均价</label><input id="pf-cost" type="number" step="0.01" placeholder="如 310.00" /></div>
                  <div class="tv-field"><label>策略标签</label><input id="pf-note" placeholder="如 核心波段底仓" /></div>
                </div>
                <button id="pf-save-btn" class="tv-btn primary full">保存持仓记录</button>
              </div>
            </div>

            <div class="fin-matrix-wrap">
              <table class="fin-matrix">
                <thead>
                  <tr><th>标的</th><th>持仓数量</th><th>成本均价</th><th>最新价</th><th>今日涨跌%</th><th>持仓市值</th><th>累计盈亏</th><th>仓位占比</th><th>备注 / 操作</th></tr>
                </thead>
                <tbody>
                  ${(p.positions || [])
                    .map(
                      (r) => `
                    <tr>
                      <td style="cursor:pointer;" data-jump="${esc(r.code)}"><b style="color:#fff;">${esc(r.name)}</b> <span class="muted num">${esc(r.code)}</span></td>
                      <td class="num">${C().fmtNum(r.shares, 0)}</td>
                      <td class="num">${C().fmtNum(r.avg_cost)}</td>
                      <td class="num" style="font-weight:600;color:#fff;">${C().fmtNum(r.latest)}</td>
                      <td class="num ${clsPct(r.day_pct)}">${signPct(r.day_pct)}</td>
                      <td class="num">${C().fmtNum(r.market_value)}</td>
                      <td class="num ${clsPct(r.pnl)}" style="font-weight:700;">${r.pnl >= 0 ? "+" : ""}${C().fmtNum(r.pnl)} (${signPct(r.pnl_pct)})</td>
                      <td class="num">${r.weight_pct}%</td>
                      <td>
                        <span class="muted" style="margin-right:8px;">${esc(r.note || "")}</span>
                        <button class="tv-btn ghost xs pf-del" data-del="${esc(r.code)}">删除</button>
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

      C().renderDonut(
        container.querySelector("#pf-donut"),
        (p.positions || []).map((r, i) => ({
          label: r.name,
          value: r.market_value,
          color: cols[i % cols.length],
          display: `${C().fmtNum(r.market_value)} CNY`,
        })),
        { size: 162, thickness: 20, centerText: `${(p.positions || []).length}只`, centerSub: "持仓标的" }
      );

      container.querySelector("#pf-save-btn").onclick = async () => {
        const code = container.querySelector("#pf-code").value.trim();
        const shares = Number(container.querySelector("#pf-shares").value || 100);
        const avg_cost = Number(container.querySelector("#pf-cost").value || 10);
        const note = container.querySelector("#pf-note").value.trim();
        if (!code) return;
        await apiPost("/api/portfolio", { action: "upsert", code, shares, avg_cost, note });
        loadAndDraw();
      };

      container.querySelectorAll(".pf-del").forEach((b) => {
        b.onclick = async () => {
          await apiPost("/api/portfolio", { action: "delete", code: b.dataset.del });
          loadAndDraw();
        };
      });
      container.querySelectorAll("[data-jump]").forEach((el) => {
        el.onclick = () => callbacks.openSuperchart && callbacks.openSuperchart(el.dataset.jump);
      });
      if (C().animateNumbers) C().animateNumbers(container, 450);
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

  window.QTViews = {
    renderStockDetails,
    renderNewTabHub,
    renderFinancialsPage,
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
