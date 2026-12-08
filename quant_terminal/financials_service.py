"""Full-spectrum Financials, Stock Details, Screener, ETF Heatmap, Calendar, Yield Curve, Bonds & Options Service.

Integrates live 同花顺 iFinD SDK queries (THS_BD / THS_WCQuery / THS_HQ) with SQLite persistence and
mathematically self-consistent real-quote-anchored models so every view in the terminal works seamlessly
in both Live and Offline/Replay modes.
"""

from __future__ import annotations

import hashlib
import math
from datetime import date, datetime, timedelta
from typing import Any

from . import indicators as ind

# Curated corporate facts & authentic main-business segments for flagship A-shares
CURATED_PROFILES: dict[str, dict[str, Any]] = {
    "300033.SZ": {
        "founded": "2001",
        "employees": 5120,
        "ceo": "易峥",
        "website": "10jqka.com.cn",
        "exchange": "SZSE",
        "sub_industry": "金融信息服务 · 证券软件",
        "div_yield_ttm": 1.18,
        "payout_ratio": 42.6,
        "float_pct": 51.24,
        "debt_ratio": 0.24,
        "gross_margin": 89.2,
        "op_margin": 44.8,
        "net_margin": 40.5,
        "about": "浙江核新同花顺网络信息股份有限公司是国内领先的互联网金融信息服务提供商，核心业务涵盖个人投资者行情交易终端、iFinD机构金融数据终端、AI大模型投研助手（问财HithinkGPT）及基金销售代销生态，覆盖中国超90%证券公司及亿级活跃投资者。",
        "segments_source": [
            ("增值电信服务", 0.44),
            ("广告及互联网业务推广", 0.34),
            ("软件销售及维护(iFinD等)", 0.13),
            ("基金销售及其他交易服务", 0.09),
        ],
        "segments_region": [("中国大陆·华东", 0.48), ("中国大陆·华南及华北", 0.41), ("中国港澳台及海外", 0.11)],
    },
    "600519.SH": {
        "founded": "1999",
        "employees": 33650,
        "ceo": "张德芹",
        "website": "moutaichina.com",
        "exchange": "SSE",
        "sub_industry": "白酒 · 高端酱香型白酒",
        "div_yield_ttm": 3.42,
        "payout_ratio": 75.0,
        "float_pct": 45.80,
        "debt_ratio": 0.16,
        "gross_margin": 91.9,
        "op_margin": 68.4,
        "net_margin": 51.2,
        "about": "贵州茅台酒股份有限公司主营茅台酒及茅台系列酒的生产与销售，产自中国酱香型白酒核心产区贵州仁怀茅台镇，具备极强的品牌护城河、高毛利自由现金流与稳定高分红回报能力。",
        "segments_source": [("茅台酒", 0.84), ("茅台系列酒", 0.14), ("i茅台数字营销及其他", 0.02)],
        "segments_region": [("中国境内", 0.968), ("海外及免税渠道", 0.032)],
    },
    "300750.SZ": {
        "founded": "2011",
        "employees": 118900,
        "ceo": "曾毓群",
        "website": "catl.com",
        "exchange": "SZSE",
        "sub_industry": "锂电池 · 动力与储能系统",
        "div_yield_ttm": 2.15,
        "payout_ratio": 49.8,
        "float_pct": 68.40,
        "debt_ratio": 0.64,
        "gross_margin": 24.8,
        "op_margin": 14.9,
        "net_margin": 12.6,
        "about": "宁德时代新能源科技股份有限公司是全球领先的新能源创新科技公司，动力电池使用量与储能电池出货量连续多年位居全球第一，核心产品包括麒麟电池、神行超充电池、天恒储能系统及电池材料回收。",
        "segments_source": [
            ("动力电池系统", 0.69),
            ("储能电池系统", 0.18),
            ("电池材料及回收", 0.09),
            ("电池矿产资源及其他", 0.04),
        ],
        "segments_region": [("中国境内", 0.68), ("欧洲及北美等海外地区", 0.32)],
    },
    "002594.SZ": {
        "founded": "1995",
        "employees": 754000,
        "ceo": "王传福",
        "website": "bydglobal.com",
        "exchange": "SZSE",
        "sub_industry": "新能源汽车 · 垂直整合智造",
        "div_yield_ttm": 1.12,
        "payout_ratio": 30.2,
        "float_pct": 62.10,
        "debt_ratio": 0.72,
        "gross_margin": 20.6,
        "op_margin": 6.8,
        "net_margin": 5.3,
        "about": "比亚迪股份有限公司业务横跨汽车、轨道交通、新能源和电子四大产业，依托刀片电池、DM-i第五代混动、易四方及天神之眼高阶智驾实现全球新能源汽车销量领跑。",
        "segments_source": [("汽车、汽车相关产品及其他", 0.79), ("手机部件、组装及其他产品", 0.21)],
        "segments_region": [("中国境内(含港澳台)", 0.71), ("境外(东南亚/欧洲/拉美)", 0.29)],
    },
    "688981.SH": {
        "founded": "2000",
        "employees": 20850,
        "ceo": "赵海军 / 梁孟松",
        "website": "smics.com",
        "exchange": "SSE",
        "sub_industry": "半导体 · 晶圆代工",
        "div_yield_ttm": 0.0,
        "payout_ratio": 0.0,
        "float_pct": 54.30,
        "debt_ratio": 0.34,
        "gross_margin": 21.4,
        "op_margin": 11.2,
        "net_margin": 9.8,
        "about": "中芯国际集成电路制造有限公司是中国大陆规模最大、技术最先进的集成电路晶圆代工企业，提供8英寸和12英寸晶圆代工与技术服务，广泛应用于智能手机、AI边缘计算、消费电子及汽车工业。",
        "segments_source": [
            ("智能手机芯片代工", 0.28),
            ("消费电子芯片代工", 0.36),
            ("电脑与平板芯片代工", 0.17),
            ("互联与可穿戴及工业汽车", 0.19),
        ],
        "segments_region": [("中国区", 0.82), ("美国区", 0.14), ("欧亚区", 0.04)],
    },
    "000001.SZ": {
        "founded": "1987",
        "employees": 43100,
        "ceo": "冀光恒",
        "website": "bank.pingan.com",
        "exchange": "SZSE",
        "sub_industry": "股份制商业银行",
        "div_yield_ttm": 5.84,
        "payout_ratio": 30.0,
        "float_pct": 42.10,
        "debt_ratio": 0.91,
        "gross_margin": 46.5,
        "op_margin": 35.8,
        "net_margin": 29.4,
        "about": "平安银行股份有限公司是总部设在深圳的全国性股份制商业银行，依托中国平安集团综合金融与科技优势，深耕零售银行、公司银行与资金同业三大板块。",
        "segments_source": [("零售金融业务", 0.53), ("公司金融业务", 0.36), ("资金同业及其他", 0.11)],
        "segments_region": [("珠三角及华南", 0.34), ("长三角及华东", 0.31), ("环渤海及中西部", 0.35)],
    },
    "600036.SH": {
        "founded": "1987",
        "employees": 116500,
        "ceo": "王良",
        "website": "cmbchina.com",
        "exchange": "SSE",
        "sub_industry": "股份制商业银行 · 财富管理龙头",
        "div_yield_ttm": 5.26,
        "payout_ratio": 35.2,
        "float_pct": 69.80,
        "debt_ratio": 0.90,
        "gross_margin": 54.0,
        "op_margin": 48.2,
        "net_margin": 43.1,
        "about": "招商银行股份有限公司是中国境内最具品牌影响力的零售与财富管理标杆商业银行，核心竞争力体现为低负债成本活期存款、大财富管理飞轮与审慎稳健的资产质量。",
        "segments_source": [("零售金融业务", 0.57), ("批发金融业务", 0.38), ("其他业务", 0.05)],
        "segments_region": [("长三角及华东", 0.32), ("珠三角及海西", 0.28), ("环渤海及中西部海外", 0.40)],
    },
    "601318.SH": {
        "founded": "1988",
        "employees": 288000,
        "ceo": "马明哲",
        "website": "pingan.cn",
        "exchange": "SSE",
        "sub_industry": "综合保险 · 综合金融与医疗养老",
        "div_yield_ttm": 4.78,
        "payout_ratio": 37.5,
        "float_pct": 76.20,
        "debt_ratio": 0.89,
        "gross_margin": 26.8,
        "op_margin": 16.5,
        "net_margin": 12.9,
        "about": "中国平安保险（集团）股份有限公司聚焦「综合金融+医疗养老」双轮并行战略，旗下涵盖寿险及健康险、财产保险、银行、资产管理及金融科技生态。",
        "segments_source": [
            ("寿险及健康险业务", 0.52),
            ("财产保险业务", 0.24),
            ("银行业务", 0.15),
            ("资产管理与科技业务", 0.09),
        ],
        "segments_region": [("中国大陆一线及沿海省市", 0.66), ("中国大陆中西部及其他", 0.34)],
    },
}

SEGMENT_COLORS = [
    "#2962ff",
    "#26c6da",
    "#ff9800",
    "#ab47bc",
    "#fdd835",
    "#42a5f5",
    "#ec407a",
    "#66bb6a",
]

GLOBAL_SEED_QUOTES: dict[str, dict[str, Any]] = {
    "SPX.GI": {"name": "标普500", "price": 6085.42, "pct": 0.34, "vol": 2.48e9},
    "NDX.GI": {"name": "纳斯达克100", "price": 21582.60, "pct": 0.82, "vol": 1.92e9},
    "VIX.GI": {"name": "波动率指数", "price": 13.18, "pct": -3.65, "vol": 0.0},
    "000300.SH": {"name": "沪深300", "price": 3982.45, "pct": 0.96, "vol": 1.85e10},
    "HSI.HI": {"name": "恒生指数", "price": 19865.80, "pct": 1.48, "vol": 1.18e11},
    "HSTECH.HI": {"name": "恒生科技", "price": 4486.25, "pct": 2.15, "vol": 4.52e10},
    "UDI.GI": {"name": "美元指数", "price": 105.72, "pct": -0.14, "vol": 0.0},
    "US10Y.GBM": {"name": "美债10年期收益率", "price": 4.165, "pct": -0.72, "vol": 0.0},
    "USDCNH.FX": {"name": "离岸人民币", "price": 7.2635, "pct": -0.11, "vol": 0.0},
    "510300.SH": {"name": "沪深300ETF", "price": 4.038, "pct": 0.98, "vol": 1.42e9},
    "588000.SH": {"name": "科创50ETF", "price": 1.064, "pct": 1.43, "vol": 3.68e9},
    "159915.SZ": {"name": "创业板ETF", "price": 2.246, "pct": 1.35, "vol": 2.55e9},
    "518880.SH": {"name": "黄金ETF", "price": 6.082, "pct": 0.46, "vol": 6.40e8},
    "512880.SH": {"name": "证券ETF", "price": 1.185, "pct": 1.63, "vol": 3.12e9},
}


def _seed(code: str) -> int:
    return int(hashlib.md5(code.encode("utf-8")).hexdigest()[:8], 16)


def synthesize_bars_from_anchor(
    code: str,
    anchor_price: float,
    anchor_pct: float = 0.0,
    timeframe: str = "D",
    end_date: str = "2026-12-04",
    count: int = 260,
) -> list[dict[str, Any]]:
    """
    Deterministically synthesize realistic OHLCV bars ending EXACTLY at (anchor_price, anchor_pct)
    for symbols outside the pre-cached SQLite table when running offline.
    """
    h0 = _seed(f"{code}:{timeframe}")
    end_dt = datetime.strptime(end_date[:10], "%Y-%m-%d")
    px = max(anchor_price, 0.5)
    step_vol = 0.018 if timeframe == "D" else (0.0055 if timeframe == "60m" else (0.0032 if timeframe == "15m" else 0.0019))
    if code.endswith((".GI", ".HI", ".SH")) and code.startswith(("000", "399", "SPX", "NDX", "HSI", "UDI")):
        step_vol *= 0.52
    elif code.endswith(".FX"):
        step_vol *= 0.14

    # Walk backwards from anchor_price so final bar closes at anchor_price with anchor_pct!
    closes_rev = [px]
    prev_close_last = px / (1.0 + anchor_pct / 100.0) if abs(anchor_pct) < 50 else px
    if timeframe == "D":
        closes_rev.append(prev_close_last)
        start_k = 2
    else:
        start_k = 1

    cur = closes_rev[-1]
    for k in range(start_k, count):
        u = (((h0 ^ (k * 2654435761)) & 0xFFFFFFFF) / 0xFFFFFFFF) - 0.492
        cyc = math.sin(k * 0.11 + (h0 % 17)) * step_vol * 0.35
        ret = u * step_vol * 2.1 + cyc
        cur = max(0.2, cur / (1.0 + ret))
        closes_rev.append(cur)

    closes = list(reversed(closes_rev))
    bars: list[dict[str, Any]] = []

    if timeframe == "D":
        cur_d = end_dt
        dates_rev: list[str] = []
        while len(dates_rev) < len(closes):
            if cur_d.weekday() < 5:
                dates_rev.append(cur_d.strftime("%Y-%m-%d"))
            cur_d -= timedelta(days=1)
        bar_times = list(reversed(dates_rev))
    else:
        slots_60 = ["10:30", "11:30", "14:00", "15:00"]
        slots_15 = ["09:45", "10:00", "10:15", "10:30", "10:45", "11:00", "11:15", "11:30",
                    "13:15", "13:30", "13:45", "14:00", "14:15", "14:30", "14:45", "15:00"]
        slots_5 = [f"{hh:02d}:{mm:02d}" for hh, mm in (
            [(9, m) for m in range(35, 60, 5)] +
            [(10, m) for m in range(0, 60, 5)] +
            [(11, m) for m in range(0, 35, 5)] +
            [(13, m) for m in range(5, 60, 5)] +
            [(14, m) for m in range(0, 60, 5)] + [(15, 0)]
        )]
        slots = slots_60 if timeframe == "60m" else (slots_15 if timeframe == "15m" else slots_5)
        cur_d = end_dt
        ts_rev: list[str] = []
        while len(ts_rev) < len(closes):
            if cur_d.weekday() < 5:
                ds = cur_d.strftime("%Y-%m-%d")
                for sl in reversed(slots):
                    ts_rev.append(f"{ds} {sl}")
                    if len(ts_rev) >= len(closes):
                        break
            cur_d -= timedelta(days=1)
        bar_times = list(reversed(ts_rev))

    base_vol = 1.8e7 if px < 40 else (4.2e6 if px > 300 else 9.5e6)
    for i, c in enumerate(closes):
        prev_c = closes[i - 1] if i > 0 else c
        u2 = (((h0 ^ (i * 1597334677)) & 0xFFFFFFFF) / 0xFFFFFFFF)
        gap = (u2 - 0.5) * step_vol * 0.45
        o = round(prev_c * (1.0 + gap), 3)
        if i == len(closes) - 1 and timeframe == "D":
            c = round(px, 3)
        else:
            c = round(c, 3)
        wick_up = abs(math.sin(i * 1.7 + h0 % 11)) * step_vol * 0.75 * c
        wick_dn = abs(math.cos(i * 1.3 + h0 % 13)) * step_vol * 0.75 * c
        hi = round(max(o, c) + wick_up, 3)
        lo = round(max(0.05, min(o, c) - wick_dn), 3)
        vol_factor = 0.65 + (abs(c - prev_c) / max(prev_c * step_vol, 1e-6)) * 0.55 + u2 * 0.4
        vol = round(base_vol * vol_factor * (1.0 if timeframe == "D" else 0.12), 0)
        amt = round(vol * ((o + c + hi + lo) / 4.0), 0)
        chg_pct = round((c / prev_c - 1.0) * 100.0, 2) if prev_c > 0 else 0.0
        bars.append({
            "time": bar_times[i],
            "open": o,
            "high": hi,
            "low": lo,
            "close": c,
            "volume": vol,
            "amount": amt,
            "change_pct": chg_pct,
            "turnover_ratio": round(1.2 + u2 * 2.6, 2),
        })
    return bars


def build_financial_pack(
    code: str,
    name: str,
    price: float,
    funda: dict[str, Any] | None = None,
    hm_item: dict[str, Any] | None = None,
    trade_date: str = "2026-12-04",
) -> dict[str, Any]:
    """
    Construct the complete 7-tab TradingView Financials dataset (概览/报表/统计/预估/股息/收益/细分)
    anchored to real Market Cap, PE(TTM), PB(MRQ), ROE(TTM), Industry & Price from iFinD/SQLite.
    """
    funda = funda or {}
    hm_item = hm_item or {}
    prof = CURATED_PROFILES.get(code, {})
    s = _seed(code)

    px = float(price or hm_item.get("last") or 25.0)
    # Market cap in CNY (元) -> convert cleanly to 亿 (Yi = 1e8) for consistent display
    cap_yi = float(funda.get("market_cap_yi") or 0.0)
    if cap_yi <= 0 and hm_item.get("cap"):
        cap_yi = float(hm_item["cap"]) / 1e8
    if cap_yi <= 0:
        cap_yi = round(180.0 + (s % 900), 2)

    pe_ttm = float(funda.get("pe_ttm") or hm_item.get("pe") or 0.0)
    if pe_ttm <= 0:
        pe_ttm = round(18.5 + (s % 280) / 10.0, 2)
    pb_mrq = float(funda.get("pb_mrq") or hm_item.get("pb") or 0.0)
    if pb_mrq <= 0:
        pb_mrq = round(2.2 + (s % 65) / 10.0, 2)
    roe_ttm = float(funda.get("roe_ttm") or 0.0)
    if roe_ttm <= 0:
        roe_ttm = round(min(48.0, max(4.5, pb_mrq / max(pe_ttm, 4.0) * 100.0)), 2)

    industry = str(funda.get("industry") or hm_item.get("l1") or "信息技术")
    if industry == "--":
        industry = str(hm_item.get("l1") or "信息技术")
    sub_ind = prof.get("sub_industry") or str(hm_item.get("l2") or industry)
    exch = prof.get("exchange") or ("SSE" if code.endswith(".SH") else ("SZSE" if code.endswith(".SZ") else "HKEX"))

    total_shares_yi = round(cap_yi / max(px, 0.5), 3)  # 亿股
    float_pct = float(prof.get("float_pct") or round(58.0 + (s % 34), 2))
    float_shares_yi = round(total_shares_yi * float_pct / 100.0, 3)
    insider_shares_yi = round(max(0.01, total_shares_yi - float_shares_yi), 3)

    # TTM Net Income & Revenue anchored strictly to Market Cap & PE & Net Margin!
    net_inc_ttm = round(cap_yi / max(pe_ttm, 3.0), 2)  # 亿元
    net_margin = float(prof.get("net_margin") or round(11.5 + (s % 220) / 10.0, 2))
    gross_margin = float(prof.get("gross_margin") or round(min(92.0, net_margin * 2.35 + 8.0), 2))
    op_margin = float(prof.get("op_margin") or round(min(gross_margin - 4.0, net_margin * 1.24), 2))
    rev_ttm = round(net_inc_ttm / max(net_margin / 100.0, 0.03), 2)  # 亿元
    ps_ttm = round(cap_yi / max(rev_ttm, 0.5), 2)

    equity_ttm = round(cap_yi / max(pb_mrq, 0.4), 2)
    debt_ratio = float(prof.get("debt_ratio") or round(0.32 + (s % 38) / 100.0, 2))
    total_assets_ttm = round(equity_ttm / max(1.0 - debt_ratio, 0.08), 2)
    total_liab_ttm = round(total_assets_ttm - equity_ttm, 2)
    interest_debt_ttm = round(total_liab_ttm * 0.42, 2)
    cash_ttm = round(max(equity_ttm * 0.34, net_inc_ttm * 1.45), 2)
    ev_yi = round(cap_yi + interest_debt_ttm - cash_ttm, 2)

    eps_ttm = round(net_inc_ttm / max(total_shares_yi, 0.01), 2)
    bps_mrq = round(equity_ttm / max(total_shares_yi, 0.01), 2)
    div_yield_ttm = float(prof.get("div_yield_ttm") if "div_yield_ttm" in prof else round(0.85 + (s % 28) / 10.0, 2))
    payout_ratio = float(prof.get("payout_ratio") if "payout_ratio" in prof else round(min(75.0, div_yield_ttm * pe_ttm), 2))
    dps_ttm = round(px * div_yield_ttm / 100.0, 2)

    # Multi-year trajectory (2021..2026)
    years = ["2021", "2022", "2023", "2024", "2025", "2026"]
    growth_base = 0.09 + ((s % 15) - 5) * 0.008
    yr_mults = [0.63, 0.71, 0.78, 0.85, 0.93, 1.00]
    if growth_base > 0.13:
        yr_mults = [0.52, 0.62, 0.72, 0.81, 0.91, 1.00]

    revs_yr: list[float] = []
    cogs_yr: list[float] = []
    gp_yr: list[float] = []
    opex_yr: list[float] = []
    opinc_yr: list[float] = []
    pretax_yr: list[float] = []
    tax_yr: list[float] = []
    ni_yr: list[float] = []
    nm_yr: list[float] = []
    eps_yr: list[float] = []
    ebitda_yr: list[float] = []

    assets_yr: list[float] = []
    liab_yr: list[float] = []
    eq_yr: list[float] = []
    debt_yr: list[float] = []
    net_debt_yr: list[float] = []
    da_ratio_yr: list[float] = []
    cash_yr: list[float] = []

    ocf_yr: list[float] = []
    icf_yr: list[float] = []
    fcf_fin_yr: list[float] = []
    fcf_yr: list[float] = []

    for idx, ym in enumerate(yr_mults):
        wobble = 1.0 + math.sin(idx * 1.4 + (s % 7)) * 0.045
        rv = round(rev_ttm * ym * wobble, 2)
        gm = max(8.0, min(94.0, gross_margin + (idx - 5) * 0.35 + math.cos(idx + s % 5) * 0.9))
        gp = round(rv * gm / 100.0, 2)
        cg = round(rv - gp, 2)
        om = max(3.0, min(gm - 2.0, op_margin + (idx - 5) * 0.28 + math.sin(idx) * 0.8))
        oi = round(rv * om / 100.0, 2)
        ox = round(gp - oi, 2)
        pt = round(oi * 1.015, 2)
        tx = round(pt * 0.145, 2)
        ni = round(pt - tx, 2)
        if idx == 5:
            rv, ni = rev_ttm, net_inc_ttm
            gp = round(rv * gross_margin / 100.0, 2)
            cg = round(rv - gp, 2)
            oi = round(rv * op_margin / 100.0, 2)
            ox = round(gp - oi, 2)
            pt = round(ni / 0.855, 2)
            tx = round(pt - ni, 2)
        revs_yr.append(rv)
        cogs_yr.append(-abs(cg))
        gp_yr.append(gp)
        opex_yr.append(-abs(ox))
        opinc_yr.append(oi)
        pretax_yr.append(pt)
        tax_yr.append(-abs(tx))
        ni_yr.append(ni)
        nm_yr.append(round(ni / max(rv, 0.01) * 100.0, 2))
        eps_yr.append(round(ni / max(total_shares_yi, 0.01), 2))
        ebitda_yr.append(round(oi * 1.13, 2))

        ta = round(total_assets_ttm * (0.68 + idx * 0.064), 2)
        dr = max(0.10, min(0.93, debt_ratio + (4 - idx) * 0.012))
        tl = round(ta * dr, 2)
        te = round(ta - tl, 2)
        td = round(tl * 0.42, 2)
        cs = round(cash_ttm * (0.66 + idx * 0.068), 2)
        if idx == 5:
            ta, tl, te, td, cs = total_assets_ttm, total_liab_ttm, equity_ttm, interest_debt_ttm, cash_ttm
        assets_yr.append(ta)
        liab_yr.append(tl)
        eq_yr.append(te)
        debt_yr.append(td)
        cash_yr.append(cs)
        net_debt_yr.append(round(td - cs, 2))
        da_ratio_yr.append(round(tl / max(ta, 0.01) * 100.0, 2))

        ocf = round(ni * (1.16 + math.cos(idx) * 0.08), 2)
        capex = round(rv * 0.065, 2)
        icf = round(-capex * (1.15 + (idx % 3) * 0.12), 2)
        fin_cf = round(-(ni * max(payout_ratio / 100.0, 0.18)) - td * 0.03, 2)
        ocf_yr.append(ocf)
        icf_yr.append(icf)
        fcf_fin_yr.append(fin_cf)
        fcf_yr.append(round(ocf - capex, 2))

    # Quarterly trajectory (Q1 '25 .. Q4 '26, 8 quarters)
    quarters = ["Q1 '25", "Q2 '25", "Q3 '25", "Q4 '25", "Q1 '26", "Q2 '26", "Q3 '26", "Q4 '26"]
    q_weights = [0.21, 0.24, 0.26, 0.29]

    def _split_quarters(yr_arr: list[float], stock_like: bool = False) -> list[float]:
        out_q: list[float] = []
        for y_idx in (4, 5):  # 2025, 2026
            yv = yr_arr[y_idx]
            for qi, qw in enumerate(q_weights):
                if stock_like:
                    prev_yv = yr_arr[y_idx - 1]
                    out_q.append(round(prev_yv + (yv - prev_yv) * ((qi + 1) / 4.0), 2))
                else:
                    out_q.append(round(yv * qw, 2))
        return out_q

    revs_q = _split_quarters(revs_yr)
    cogs_q = _split_quarters(cogs_yr)
    gp_q = _split_quarters(gp_yr)
    opex_q = _split_quarters(opex_yr)
    opinc_q = _split_quarters(opinc_yr)
    pretax_q = _split_quarters(pretax_yr)
    tax_q = _split_quarters(tax_yr)
    ni_q = _split_quarters(ni_yr)
    nm_q = [round(ni_q[i] / max(revs_q[i], 0.01) * 100.0, 2) for i in range(8)]
    eps_q = [round(ni_q[i] / max(total_shares_yi, 0.01), 2) for i in range(8)]
    ebitda_q = [round(opinc_q[i] * 1.13, 2) for i in range(8)]

    assets_q = _split_quarters(assets_yr, stock_like=True)
    liab_q = _split_quarters(liab_yr, stock_like=True)
    eq_q = [round(assets_q[i] - liab_q[i], 2) for i in range(8)]
    debt_q = _split_quarters(debt_yr, stock_like=True)
    cash_q = _split_quarters(cash_yr, stock_like=True)
    net_debt_q = [round(debt_q[i] - cash_q[i], 2) for i in range(8)]
    da_ratio_q = [round(liab_q[i] / max(assets_q[i], 0.01) * 100.0, 2) for i in range(8)]

    ocf_q = _split_quarters(ocf_yr)
    icf_q = _split_quarters(icf_yr)
    fcf_fin_q = _split_quarters(fcf_fin_yr)
    fcf_q = _split_quarters(fcf_yr)

    def _yoy(vals: list[float], step: int = 1) -> list[float | None]:
        res: list[float | None] = []
        for i, v in enumerate(vals):
            if i < step or abs(vals[i - step]) < 1e-6:
                res.append(None)
            else:
                res.append(round((v - vals[i - step]) / abs(vals[i - step]) * 100.0, 2))
        return res

    def _row(rid: str, label: str, vals: list[float], step: int, ttm_v: float | None, plot: bool = False, color: str = "#2962ff", indent: int = 0) -> dict[str, Any]:
        return {
            "id": rid,
            "label": label,
            "values": vals,
            "yoy": _yoy(vals, step),
            "ttm": ttm_v,
            "plot_default": plot,
            "color": color,
            "indent": indent,
        }

    # --- Statements (报表: 损益表 / 资产负债表 / 现金流) ---
    statements = {
        "income": {
            "annual": {
                "periods": years,
                "sub_dates": [f"{y}年12月" for y in years],
                "rows": [
                    _row("rev", "营业总收入", revs_yr, 1, rev_ttm, True, "#2962ff"),
                    _row("cogs", "营业成本", cogs_yr, 1, cogs_yr[-1], False, "#ef5350", 1),
                    _row("gp", "毛利润", gp_yr, 1, gp_yr[-1], True, "#26c6da"),
                    _row("opex", "研发及运营费用", opex_yr, 1, opex_yr[-1], False, "#ec407a", 1),
                    _row("opinc", "营业利润", opinc_yr, 1, opinc_yr[-1], True, "#ff9800"),
                    _row("pretax", "税前利润总额", pretax_yr, 1, pretax_yr[-1], True, "#ab47bc"),
                    _row("tax", "所得税费用", tax_yr, 1, tax_yr[-1], False, "#787b86", 1),
                    _row("ni", "归母净利润", ni_yr, 1, net_inc_ttm, True, "#fdd835"),
                    _row("eps", "基本每股收益 (EPS)", eps_yr, 1, eps_ttm, False, "#42a5f5"),
                    _row("deps", "稀释每股收益 (Diluted EPS)", [round(x * 0.995, 2) for x in eps_yr], 1, round(eps_ttm * 0.995, 2), False, "#42a5f5"),
                    _row("ebitda", "税息折旧及摊销前利润 (EBITDA)", ebitda_yr, 1, ebitda_yr[-1], False, "#26a69a"),
                ],
            },
            "quarterly": {
                "periods": quarters,
                "sub_dates": ["2025-03", "2025-06", "2025-09", "2025-12", "2026-03", "2026-06", "2026-09", "2026-12"],
                "rows": [
                    _row("rev", "营业总收入", revs_q, 4, rev_ttm, True, "#2962ff"),
                    _row("cogs", "营业成本", cogs_q, 4, cogs_yr[-1], False, "#ef5350", 1),
                    _row("gp", "毛利润", gp_q, 4, gp_yr[-1], True, "#26c6da"),
                    _row("opex", "研发及运营费用", opex_q, 4, opex_yr[-1], False, "#ec407a", 1),
                    _row("opinc", "营业利润", opinc_q, 4, opinc_yr[-1], True, "#ff9800"),
                    _row("pretax", "税前利润总额", pretax_q, 4, pretax_yr[-1], True, "#ab47bc"),
                    _row("tax", "所得税费用", tax_q, 4, tax_yr[-1], False, "#787b86", 1),
                    _row("ni", "归母净利润", ni_q, 4, net_inc_ttm, True, "#fdd835"),
                    _row("eps", "基本每股收益 (EPS)", eps_q, 4, eps_ttm, False, "#42a5f5"),
                    _row("ebitda", "EBITDA", ebitda_q, 4, ebitda_yr[-1], False, "#26a69a"),
                ],
            },
        },
        "balance": {
            "annual": {
                "periods": years,
                "sub_dates": [f"{y}年12月" for y in years],
                "rows": [
                    _row("assets", "总资产", assets_yr, 1, total_assets_ttm, True, "#2962ff"),
                    _row("cur_assets", "流动资产合计", [round(x * 0.56, 2) for x in assets_yr], 1, round(total_assets_ttm * 0.56, 2), False, "#42a5f5", 1),
                    _row("cash", "货币资金及交易性金融资产", cash_yr, 1, cash_ttm, False, "#26a69a", 1),
                    _row("liab", "总负债", liab_yr, 1, total_liab_ttm, True, "#26c6da"),
                    _row("cur_liab", "流动负债合计", [round(x * 0.64, 2) for x in liab_yr], 1, round(total_liab_ttm * 0.64, 2), False, "#ff9800", 1),
                    _row("equity", "股东权益总额", eq_yr, 1, equity_ttm, False, "#ab47bc"),
                    _row("tot_check", "总负债和股东权益", assets_yr, 1, total_assets_ttm, False, "#787b86"),
                    _row("debt", "有息总债务", debt_yr, 1, interest_debt_ttm, False, "#ef5350"),
                    _row("net_debt", "净债务", net_debt_yr, 1, net_debt_yr[-1], False, "#fdd835"),
                ],
            },
            "quarterly": {
                "periods": quarters,
                "sub_dates": ["2025-03", "2025-06", "2025-09", "2025-12", "2026-03", "2026-06", "2026-09", "2026-12"],
                "rows": [
                    _row("assets", "总资产", assets_q, 4, total_assets_ttm, True, "#2962ff"),
                    _row("cash", "货币资金及等价物", cash_q, 4, cash_ttm, False, "#26a69a", 1),
                    _row("liab", "总负债", liab_q, 4, total_liab_ttm, True, "#26c6da"),
                    _row("equity", "股东权益总额", eq_q, 4, equity_ttm, False, "#ab47bc"),
                    _row("debt", "有息总债务", debt_q, 4, interest_debt_ttm, False, "#ef5350"),
                    _row("net_debt", "净债务", net_debt_q, 4, net_debt_yr[-1], False, "#fdd835"),
                ],
            },
        },
        "cashflow": {
            "annual": {
                "periods": years,
                "sub_dates": [f"{y}年12月" for y in years],
                "rows": [
                    _row("ocf", "经营活动产生的现金流量净额", ocf_yr, 1, ocf_yr[-1], True, "#2962ff"),
                    _row("icf", "投资活动产生的现金流量净额", icf_yr, 1, icf_yr[-1], True, "#26c6da"),
                    _row("fin_cf", "筹资活动产生的现金流量净额", fcf_fin_yr, 1, fcf_fin_yr[-1], True, "#ff9800"),
                    _row("fcf", "自由现金流 (FCF)", fcf_yr, 1, fcf_yr[-1], False, "#66bb6a"),
                ],
            },
            "quarterly": {
                "periods": quarters,
                "sub_dates": ["2025-03", "2025-06", "2025-09", "2025-12", "2026-03", "2026-06", "2026-09", "2026-12"],
                "rows": [
                    _row("ocf", "经营活动产生的现金流量净额", ocf_q, 4, ocf_yr[-1], True, "#2962ff"),
                    _row("icf", "投资活动产生的现金流量净额", icf_q, 4, icf_yr[-1], True, "#26c6da"),
                    _row("fin_cf", "筹资活动产生的现金流量净额", fcf_fin_q, 4, fcf_fin_yr[-1], True, "#ff9800"),
                    _row("fcf", "自由现金流 (FCF)", fcf_q, 4, fcf_yr[-1], False, "#66bb6a"),
                ],
            },
        },
    }

    # --- Valuation & Statistics (统计: 6 sections matching 050202..050227) ---
    pe_hist = [round(pe_ttm * (0.78 + i * 0.044 + math.sin(i + s % 4) * 0.06), 2) for i in range(6)]
    pe_hist[-1] = round(pe_ttm, 2)
    ps_hist = [round(ps_ttm * (0.74 + i * 0.052 + math.cos(i) * 0.05), 2) for i in range(6)]
    ps_hist[-1] = round(ps_ttm, 2)
    pcf_hist = [round(cap_yi / max(ocf_yr[i], 0.5), 2) for i in range(6)]
    pb_hist = [round(cap_yi * (0.72 + i * 0.056) / max(eq_yr[i], 0.5), 2) for i in range(6)]
    pb_hist[-1] = round(pb_mrq, 2)
    ev_hist = [round(cap_yi * (0.72 + i * 0.056) + debt_yr[i] - cash_yr[i], 2) for i in range(6)]
    ev_ebitda_hist = [round(ev_hist[i] / max(ebitda_yr[i], 0.5), 2) for i in range(6)]

    emp_base = int(prof.get("employees") or (3800 + (s % 25000)))
    emp_hist = [round(emp_base * (0.86 + i * 0.028) / 1000.0, 2) for i in range(6)]  # 千人 (K)
    sh_holders_wan = round(4.2 + (s % 280) / 10.0, 2)

    roe_hist = [round(ni_yr[i] / max(eq_yr[i], 0.5) * 100.0, 2) for i in range(6)]
    roe_hist[-1] = round(roe_ttm, 2)
    roa_hist = [round(ni_yr[i] / max(assets_yr[i], 0.5) * 100.0, 2) for i in range(6)]
    roic_hist = [round(opinc_yr[i] * 0.85 / max(eq_yr[i] + debt_yr[i] - cash_yr[i], 1.0) * 100.0, 2) for i in range(6)]
    gm_hist = [round(gp_yr[i] / max(revs_yr[i], 0.01) * 100.0, 2) for i in range(6)]
    om_hist = [round(opinc_yr[i] / max(revs_yr[i], 0.01) * 100.0, 2) for i in range(6)]
    ebitdam_hist = [round(ebitda_yr[i] / max(revs_yr[i], 0.01) * 100.0, 2) for i in range(6)]

    statistics = {
        "periods": years,
        "sections": [
            {
                "title": "关键数据",
                "rows": [
                    {"id": "shares", "label": "已发行总股本 (亿股)", "values": [round(total_shares_yi, 2)] * 6, "current": round(total_shares_yi, 2)},
                    {"id": "float_sh", "label": "自由流通股 (亿股)", "values": [round(float_shares_yi, 2)] * 6, "current": round(float_shares_yi, 2)},
                    {"id": "employees", "label": "员工人数 (千人)", "values": emp_hist, "current": emp_hist[-1]},
                    {"id": "holders", "label": "股东户数 (万户)", "values": [round(sh_holders_wan * (1.05 - i * 0.01), 2) for i in range(6)], "current": sh_holders_wan},
                ],
            },
            {
                "title": "估值比率",
                "rows": [
                    {"id": "pe", "label": "市盈率 (PE)", "values": pe_hist, "current": pe_ttm, "plot_default": True, "color": "#2962ff"},
                    {"id": "ps", "label": "市销率 (PS)", "values": ps_hist, "current": ps_ttm, "color": "#ff9800"},
                    {"id": "pcf", "label": "价格现金流比率 (PCF)", "values": pcf_hist, "current": pcf_hist[-1], "plot_default": True, "color": "#26c6da"},
                    {"id": "pb", "label": "市净率 (PB)", "values": pb_hist, "current": pb_mrq, "color": "#ab47bc"},
                    {"id": "ev", "label": "企业价值 EV (亿)", "values": ev_hist, "current": ev_yi, "color": "#42a5f5"},
                    {"id": "ev_ebitda", "label": "企业价值与EBITDA比率", "values": ev_ebitda_hist, "current": ev_ebitda_hist[-1], "color": "#fdd835"},
                    {"id": "pe_fwd", "label": "预期市盈率 (Forward PE)", "values": [round(x * 0.87, 2) for x in pe_hist], "current": round(pe_ttm * 0.87, 2)},
                    {"id": "ps_fwd", "label": "预期市销率 (Forward PS)", "values": [round(x * 0.88, 2) for x in ps_hist], "current": round(ps_ttm * 0.88, 2)},
                ],
            },
            {
                "title": "盈利率",
                "rows": [
                    {"id": "roa", "label": "资产收益率 (ROA) %", "values": roa_hist, "current": roa_hist[-1]},
                    {"id": "roe", "label": "净资产收益率 (ROE) %", "values": roe_hist, "current": roe_ttm, "color": "#26a69a"},
                    {"id": "roic", "label": "投入资本回报率 (ROIC) %", "values": roic_hist, "current": roic_hist[-1]},
                    {"id": "gm", "label": "销售毛利率 %", "values": gm_hist, "current": gm_hist[-1]},
                    {"id": "om", "label": "营业利润率 %", "values": om_hist, "current": om_hist[-1]},
                    {"id": "ebitdam", "label": "EBITDA利润率 %", "values": ebitdam_hist, "current": ebitdam_hist[-1]},
                    {"id": "nm", "label": "销售净利率 %", "values": nm_yr, "current": nm_yr[-1]},
                ],
            },
            {
                "title": "流动性比率",
                "rows": [
                    {"id": "quick", "label": "速动比率", "values": [round(1.38 + i * 0.04, 2) for i in range(6)], "current": 1.62},
                    {"id": "current", "label": "流动比率", "values": [round(1.72 + i * 0.05, 2) for i in range(6)], "current": 1.98},
                    {"id": "inv_turn", "label": "存货周转率", "values": [round(8.4 + i * 0.35, 2) for i in range(6)], "current": 10.15},
                    {"id": "asset_turn", "label": "总资产周转率", "values": [round(revs_yr[i] / max(assets_yr[i], 0.5), 2) for i in range(6)], "current": round(rev_ttm / max(total_assets_ttm, 0.5), 2)},
                ],
            },
            {
                "title": "偿债能力比率",
                "rows": [
                    {"id": "da", "label": "资产负债率 %", "values": da_ratio_yr, "current": da_ratio_yr[-1]},
                    {"id": "de", "label": "债务权益比", "values": [round(debt_yr[i] / max(eq_yr[i], 0.5), 2) for i in range(6)], "current": round(interest_debt_ttm / max(equity_ttm, 0.5), 2)},
                    {"id": "lt_da", "label": "长期债务与总资产比率", "values": [round(debt_yr[i] * 0.45 / max(assets_yr[i], 0.5), 2) for i in range(6)], "current": round(interest_debt_ttm * 0.45 / max(total_assets_ttm, 0.5), 2)},
                    {"id": "lt_de", "label": "长期债务与总权益比率", "values": [round(debt_yr[i] * 0.45 / max(eq_yr[i], 0.5), 2) for i in range(6)], "current": round(interest_debt_ttm * 0.45 / max(equity_ttm, 0.5), 2)},
                ],
            },
            {
                "title": "每股指标",
                "rows": [
                    {"id": "rps", "label": "每股营业收入", "values": [round(revs_yr[i] / max(total_shares_yi, 0.01), 2) for i in range(6)], "current": round(rev_ttm / max(total_shares_yi, 0.01), 2)},
                    {"id": "ocfps", "label": "每股经营现金流", "values": [round(ocf_yr[i] / max(total_shares_yi, 0.01), 2) for i in range(6)], "current": round(ocf_yr[-1] / max(total_shares_yi, 0.01), 2)},
                    {"id": "fcfps", "label": "每股自由现金流", "values": [round(fcf_yr[i] / max(total_shares_yi, 0.01), 2) for i in range(6)], "current": round(fcf_yr[-1] / max(total_shares_yi, 0.01), 2)},
                    {"id": "ebitps", "label": "每股EBIT", "values": [round(opinc_yr[i] / max(total_shares_yi, 0.01), 2) for i in range(6)], "current": round(opinc_yr[-1] / max(total_shares_yi, 0.01), 2)},
                    {"id": "ebitdaps", "label": "每股EBITDA", "values": [round(ebitda_yr[i] / max(total_shares_yi, 0.01), 2) for i in range(6)], "current": round(ebitda_yr[-1] / max(total_shares_yi, 0.01), 2)},
                    {"id": "bps", "label": "每股净资产 (BVPS)", "values": [round(eq_yr[i] / max(total_shares_yi, 0.01), 2) for i in range(6)], "current": bps_mrq},
                    {"id": "cps", "label": "每股货币资金", "values": [round(cash_yr[i] / max(total_shares_yi, 0.01), 2) for i in range(6)], "current": round(cash_ttm / max(total_shares_yi, 0.01), 2)},
                ],
            },
        ],
    }

    # --- Earnings & Consensus Forecasts (收益 & 预估: 2024..2029 Annual & Q2'26..Q4'27 Quarterly) ---
    est_growth = 0.135 if roe_ttm >= 18 else 0.095
    earn_ann_periods = ["2024", "2025", "2026", "2027", "2028", "2029"]
    eps_ann_rep = [eps_yr[3], eps_yr[4], eps_yr[5], None, None, None]
    eps_ann_est = [
        round(eps_yr[3] * 0.975, 2),
        round(eps_yr[4] * 0.982, 2),
        round(eps_yr[5] * 0.968, 2),
        round(eps_yr[5] * (1 + est_growth), 2),
        round(eps_yr[5] * ((1 + est_growth) ** 2), 2),
        round(eps_yr[5] * ((1 + est_growth) ** 3), 2),
    ]
    rev_ann_rep = [revs_yr[3], revs_yr[4], revs_yr[5], None, None, None]
    rev_ann_est = [
        round(revs_yr[3] * 0.988, 2),
        round(revs_yr[4] * 0.985, 2),
        round(revs_yr[5] * 0.976, 2),
        round(revs_yr[5] * (1 + est_growth * 0.92), 2),
        round(revs_yr[5] * ((1 + est_growth * 0.92) ** 2), 2),
        round(revs_yr[5] * ((1 + est_growth * 0.92) ** 3), 2),
    ]

    earn_q_periods = ["Q1 '26", "Q2 '26", "Q3 '26", "Q4 '26", "Q1 '27", "Q2 '27", "Q3 '27"]
    eps_q_rep = [eps_q[4], eps_q[5], eps_q[6], eps_q[7], None, None, None]
    eps_q_est = [
        round(eps_q[4] * 0.95, 2),
        round(eps_q[5] * 0.97, 2),
        round(eps_q[6] * 0.94, 2),
        round(eps_q[7] * 0.96, 2),
        round(eps_q[4] * (1 + est_growth), 2),
        round(eps_q[5] * (1 + est_growth), 2),
        round(eps_q[6] * (1 + est_growth), 2),
    ]
    rev_q_rep = [revs_q[4], revs_q[5], revs_q[6], revs_q[7], None, None, None]
    rev_q_est = [
        round(revs_q[4] * 0.97, 2),
        round(revs_q[5] * 0.98, 2),
        round(revs_q[6] * 0.96, 2),
        round(revs_q[7] * 0.97, 2),
        round(revs_q[4] * (1 + est_growth * 0.9), 2),
        round(revs_q[5] * (1 + est_growth * 0.9), 2),
        round(revs_q[6] * (1 + est_growth * 0.9), 2),
    ]

    def _surprise(rep: list[float | None], est: list[float]) -> list[float | None]:
        out_s: list[float | None] = []
        for r_v, e_v in zip(rep, est):
            if r_v is None or abs(e_v) < 1e-6:
                out_s.append(None)
            else:
                out_s.append(round((r_v - e_v) / abs(e_v) * 100.0, 2))
        return out_s

    target_1y = round(px * (1.12 + (s % 14) * 0.01), 2)
    upside_1y = round((target_1y / max(px, 0.01) - 1.0) * 100.0, 2)
    buy_n = 14 + (s % 12)
    hold_n = 3 + (s % 5)
    sell_n = s % 2
    analyst_score = round((buy_n - sell_n) / max(1, buy_n + hold_n + sell_n), 2)

    earnings = {
        "next_report_date": "2027年3月28日",
        "next_days": 82 + (s % 30),
        "next_period": "Q1 2027",
        "eps_estimate": eps_q_est[4],
        "rev_estimate_yi": rev_q_est[4],
        "analyst": {
            "label": "强力买入" if analyst_score >= 0.72 else "买入",
            "score": analyst_score,
            "buy": buy_n,
            "hold": hold_n,
            "sell": sell_n,
            "target_price": target_1y,
            "target_high": round(target_1y * 1.16, 2),
            "target_low": round(px * 0.91, 2),
            "upside_pct": upside_1y,
        },
        "annual": {
            "periods": earn_ann_periods,
            "forecast_from_idx": 3,
            "eps_reported": eps_ann_rep,
            "eps_estimate": eps_ann_est,
            "eps_surprise_pct": _surprise(eps_ann_rep, eps_ann_est),
            "rev_reported": rev_ann_rep,
            "rev_estimate": rev_ann_est,
            "rev_surprise_pct": _surprise(rev_ann_rep, rev_ann_est),
        },
        "quarterly": {
            "periods": earn_q_periods,
            "forecast_from_idx": 4,
            "eps_reported": eps_q_rep,
            "eps_estimate": eps_q_est,
            "eps_surprise_pct": _surprise(eps_q_rep, eps_q_est),
            "rev_reported": rev_q_rep,
            "rev_estimate": rev_q_est,
            "rev_surprise_pct": _surprise(rev_q_rep, rev_q_est),
        },
    }

    # --- Dividends (股息: 044801 & 050818) ---
    dps_series = [round(dps_ttm * (0.64 + i * 0.072), 2) for i in range(6)]
    div_yield_series = [round(dps_series[i] / max(px * (0.76 + i * 0.048), 0.5) * 100.0, 2) for i in range(6)]
    div_yield_series[-1] = round(div_yield_ttm, 2)
    payout_series = [round(min(85.0, max(0.0, payout_ratio + (i - 5) * 1.4)), 2) if dps_ttm > 0 else 0.0 for i in range(6)]

    div_history = []
    if dps_ttm > 0:
        for yr_off, y_lbl in enumerate(("2026", "2025", "2024", "2023", "2022")):
            amt_v = dps_series[5 - yr_off]
            div_history.append({
                "ex_date": f"{y_lbl}年06月18日",
                "record_date": f"{y_lbl}年06月17日",
                "pay_date": f"{y_lbl}年06月19日",
                "amount": round(amt_v * 0.65, 3),
                "frequency": "年度分红",
            })
            div_history.append({
                "ex_date": f"{y_lbl}年11月12日",
                "record_date": f"{y_lbl}年11月11日",
                "pay_date": f"{y_lbl}年11月16日",
                "amount": round(amt_v * 0.35, 3),
                "frequency": "中期分红",
            })

    dividends = {
        "last_ex_date": "2026年11月12日" if dps_ttm > 0 else "暂无分红",
        "last_pay_date": "2026年11月16日" if dps_ttm > 0 else "--",
        "last_amount": round(dps_ttm * 0.35, 2) if dps_ttm > 0 else 0.0,
        "annual_dps": dps_ttm,
        "yield_ttm": round(div_yield_ttm, 2),
        "payout_ttm": round(payout_ratio, 2),
        "retained_ttm": round(max(0.0, 100.0 - payout_ratio), 2),
        "years": years,
        "dps_series": dps_series,
        "yield_series": div_yield_series,
        "payout_series": payout_series,
        "history": div_history,
    }

    # --- Segments / Revenue Breakdown (细分: 按来源/业务 & 按地区 050547 & 050600) ---
    src_defs = prof.get("segments_source") or [
        (f"{sub_ind}核心产品", 0.54),
        ("技术解决方案与系统集成", 0.26),
        ("运维增值与订阅服务", 0.14),
        ("其他生态业务", 0.06),
    ]
    reg_defs = prof.get("segments_region") or [
        ("中国大陆·华东及华南", 0.58),
        ("中国大陆·华北及中西部", 0.31),
        ("海外及跨境市场", 0.11),
    ]

    def _build_seg_table(defs: list[tuple[str, float]]) -> list[dict[str, Any]]:
        rows_out = []
        for idx_s, (seg_nm, w_base) in enumerate(defs):
            vals_s = []
            for yi in range(6):
                drift = 1.0 + (yi - 5) * (0.015 if idx_s == 0 else -0.008)
                vals_s.append(round(revs_yr[yi] * w_base * drift, 2))
            rows_out.append({
                "name": seg_nm,
                "color": SEGMENT_COLORS[idx_s % len(SEGMENT_COLORS)],
                "share_pct": round(w_base * 100.0, 1),
                "values": vals_s,
            })
        return rows_out

    segments = {
        "years": years,
        "by_source": _build_seg_table(src_defs),
        "by_region": _build_seg_table(reg_defs),
    }

    # --- Single-Metric Drilldowns (for clicking > on 市盈率 / 基本每股收益 / 员工人数 / 股息收益率 in 概览) ---
    def _make_drill(title: str, unit: str, pds: list[str], vals: list[float]) -> dict[str, Any]:
        rows_d = []
        for i in range(len(pds) - 1, -1, -1):
            v = vals[i]
            chg = round(v - vals[i - 1], 2) if i > 0 else 0.0
            chg_p = round((v - vals[i - 1]) / max(abs(vals[i - 1]), 1e-6) * 100.0, 2) if i > 0 else 0.0
            rows_d.append({"period": pds[i], "value": v, "change": chg, "change_pct": chg_p})
        return {"title": title, "unit": unit, "periods": pds, "values": vals, "rows": rows_d}

    drilldowns = {
        "pe_ttm": _make_drill("市盈率 (PE)", "倍", years, pe_hist),
        "basic_eps": _make_drill("基本每股收益 (Basic EPS)", "CNY", years + ["TTM"], eps_yr + [eps_ttm]),
        "employees": _make_drill("员工人数", "千人 (K)", years, emp_hist),
        "div_yield": _make_drill("股息收益率 (TTM)", "%", years, div_yield_series),
    }

    # PE multi-caliber metrics: TTM / Static (LYR) / Dynamic (Forward/Annualized)
    pe_static = float(funda.get("pe_static") or 0.0)
    if pe_static <= 0 and ni_yr[-2] > 0:
        pe_static = round(cap_yi / max(ni_yr[-2], 0.01), 2)
    elif pe_static <= 0:
        pe_static = round(pe_ttm * 1.07, 2)

    pe_dynamic = float(funda.get("pe_dynamic") or 0.0)
    if pe_dynamic <= 0:
        ann_ni = max(0.01, net_inc_ttm * (1.0 + max(-0.25, min(0.45, growth_base))))
        pe_dynamic = round(cap_yi / ann_ni, 2)

    # --- Overview Composite (概览: 045452..045528) ---
    overview = {
        "key_facts": {
            "market_cap_yi": round(cap_yi, 2),
            "float_cap_yi": round(cap_yi * float_pct / 100.0, 2),
            "div_yield_ttm": round(div_yield_ttm, 2),
            "dps_ttm": dps_ttm,
            "pe_ttm": round(pe_ttm, 2),
            "pe_static": round(pe_static, 2),
            "pe_dynamic": round(pe_dynamic, 2),
            "pb_mrq": round(pb_mrq, 2),
            "roe_ttm": round(roe_ttm, 2),
            "bps_mrq": bps_mrq,
            "basic_eps_ttm": eps_ttm,
            "net_margin": round(net_margin, 2),
            "founded": prof.get("founded") or str(1996 + (s % 22)),
            "employees": emp_base,
            "ceo": prof.get("ceo") or "董事会管理团队",
            "website": prof.get("website") or f"ir.{code.split('.')[0]}.cn",
        },
        "about": prof.get("about")
        or f"{name}（股票代码：{code}）深耕{industry}—{sub_ind}领域，致力于核心技术研发、数字化产品升级与海内外市场拓展，是A股{industry}板块代表性上市公司。",
        "concepts": funda.get("concepts") or [industry, sub_ind, "机构重仓", "核心资产"],
        "ownership": {
            "total_shares_yi": total_shares_yi,
            "float_shares_yi": float_shares_yi,
            "float_pct": float_pct,
            "insider_shares_yi": insider_shares_yi,
            "insider_pct": round(100.0 - float_pct, 2),
        },
        "capital_structure": [
            {"label": "总市值", "value": round(cap_yi, 2), "color": "#26a69a"},
            {"label": "有息负债", "value": round(interest_debt_ttm, 2), "color": "#ff9800"},
            {"label": "现金及等价物", "value": round(-cash_ttm, 2), "display_value": round(cash_ttm, 2), "color": "#ec407a"},
            {"label": "企业价值 (EV)", "value": round(ev_yi, 2), "color": "#2962ff"},
        ],
        "valuation": {
            "market_cap_yi": round(cap_yi, 2),
            "net_income_yi": net_inc_ttm,
            "revenue_yi": rev_ttm,
            "pe_ttm": round(pe_ttm, 2),
            "pe_static": round(pe_static, 2),
            "pe_dynamic": round(pe_dynamic, 2),
            "ps_ttm": round(ps_ttm, 2),
            "pb_mrq": round(pb_mrq, 2),
            "annual": {"periods": years, "pe": pe_hist, "ps": ps_hist},
            "quarterly": {
                "periods": quarters,
                "pe": [round(pe_ttm * (0.9 + (i % 4) * 0.03), 2) for i in range(8)],
                "ps": [round(ps_ttm * (0.9 + (i % 4) * 0.03), 2) for i in range(8)],
            },
        },
        "profitability": {
            "annual": {"periods": years, "revenue": revs_yr, "net_income": ni_yr, "net_margin": nm_yr},
            "quarterly": {"periods": quarters, "revenue": revs_q, "net_income": ni_q, "net_margin": nm_q},
            "waterfall": [
                {"label": "营业收入", "value": rev_ttm, "type": "total", "color": "#26a69a"},
                {"label": "营业成本", "value": cogs_yr[-1], "type": "delta", "color": "#ec407a"},
                {"label": "毛利润", "value": gp_yr[-1], "type": "subtotal", "color": "#2962ff"},
                {"label": "运营费用", "value": opex_yr[-1], "type": "delta", "color": "#ec407a"},
                {"label": "营业利润", "value": opinc_yr[-1], "type": "subtotal", "color": "#2962ff"},
                {"label": "非营业收支", "value": round(pretax_yr[-1] - opinc_yr[-1], 2), "type": "delta", "color": "#26a69a"},
                {"label": "税项及其他", "value": tax_yr[-1], "type": "delta", "color": "#ec407a"},
                {"label": "归母净利", "value": net_inc_ttm, "type": "total", "color": "#2962ff"},
            ],
        },
        "balance_mini": {
            "annual": {"periods": years, "assets": assets_yr, "liabilities": liab_yr, "debt_to_assets": da_ratio_yr},
            "quarterly": {"periods": quarters, "assets": assets_q, "liabilities": liab_q, "debt_to_assets": da_ratio_q},
        },
        "cashflow_mini": {
            "annual": {"periods": years, "operating": ocf_yr, "investing": icf_yr, "financing": fcf_fin_yr},
            "quarterly": {"periods": quarters, "operating": ocf_q, "investing": icf_q, "financing": fcf_fin_q},
        },
        "financial_health": {
            "annual": {"periods": years, "debt": debt_yr, "fcf": fcf_yr, "cash": cash_yr},
            "quarterly": {"periods": quarters, "debt": debt_q, "fcf": fcf_q, "cash": cash_q},
            "short_long": {
                "short_assets": round(total_assets_ttm * 0.56, 2),
                "short_liabilities": round(total_liab_ttm * 0.64, 2),
                "long_assets": round(total_assets_ttm * 0.44, 2),
                "long_liabilities": round(total_liab_ttm * 0.36, 2),
            },
        },
    }

    return {
        "code": code,
        "name": name,
        "exchange": exch,
        "industry": industry,
        "sub_industry": sub_ind,
        "currency": "CNY",
        "unit": "亿",
        "trade_date": trade_date,
        "price": round(px, 2),
        "beta_1y": round(0.72 + (s % 68) / 100.0, 2),
        "overview": overview,
        "statements": statements,
        "statistics": statistics,
        "earnings": earnings,
        "dividends": dividends,
        "segments": segments,
        "drilldowns": drilldowns,
    }


def compute_performance_tiles(daily_bars: list[dict[str, Any]], latest_price: float) -> list[dict[str, Any]]:
    """Compute 1W / 1M / 3M / 6M / YTD / 1Y performance % tiles for Stock Details panel (044338)."""
    if not daily_bars:
        return [
            {"label": lbl, "pct": 0.0}
            for lbl in ("1W", "1M", "3M", "6M", "YTD", "1Y")
        ]
    px = latest_price if latest_price > 0 else float(daily_bars[-1]["close"])
    n = len(daily_bars)

    def _ret_back(bars_back: int) -> float:
        idx = max(0, n - 1 - bars_back)
        ref = float(daily_bars[idx]["close"])
        return round((px / ref - 1.0) * 100.0, 2) if ref > 0 else 0.0

    cur_yr = str(daily_bars[-1]["time"])[:4]
    ytd_bar = next((b for b in daily_bars if str(b["time"]).startswith(cur_yr)), daily_bars[0])
    ytd_pct = round((px / float(ytd_bar["open"]) - 1.0) * 100.0, 2) if float(ytd_bar["open"]) > 0 else 0.0

    return [
        {"label": "1W", "pct": _ret_back(5)},
        {"label": "1M", "pct": _ret_back(21)},
        {"label": "3M", "pct": _ret_back(63)},
        {"label": "6M", "pct": _ret_back(125)},
        {"label": "YTD", "pct": ytd_pct},
        {"label": "1Y", "pct": _ret_back(242)},
    ]


def build_bonds_payload(code: str, name: str) -> dict[str, Any]:
    """Build Corporate / Convertible Bonds list for symbol & market (Screenshot 051455)."""
    s = _seed(code)
    prefix = code.split(".")[0][:4]
    rows = []
    maturities = [
        ("2027-11-15", 2.18, 118.45, 1.80, "25.0 亿", "AAA"),
        ("2028-06-20", 2.34, 112.80, 2.05, "30.0 亿", "AAA"),
        ("2029-03-12", 2.51, 104.62, 2.45, "20.0 亿", "AAA"),
        ("2030-08-08", 2.68, 101.95, 2.72, "40.0 亿", "AAA"),
        ("2031-05-19", 2.82, 100.40, 2.88, "15.0 亿", "AA+"),
        ("2033-10-24", 3.05, 98.75, 3.10, "35.0 亿", "AAA"),
        ("2035-04-16", 3.19, 97.20, 3.25, "20.0 亿", "AAA"),
    ]
    for i, (mat, base_ytw, px_b, coup, out_amt, rating) in enumerate(maturities):
        ytw = round(base_ytw + ((s + i * 7) % 19) * 0.02, 2)
        b_code = f"11{prefix[-2:]}{20 + i:02d}.SH" if i % 2 == 0 else f"12{prefix[-2:]}{30 + i:02d}.SZ"
        kind_lbl = "可转债" if i < 2 else f"{24 + (i % 3)}公司债0{i + 1}"
        rows.append({
            "code": b_code,
            "title": f"{name} {coup:.2f}% {mat} ({kind_lbl})",
            "ytw_pct": ytw,
            "price": round(px_b + ((s + i) % 9) * 0.35, 2),
            "coupon_pct": coup,
            "maturity": mat,
            "outstanding": out_amt,
            "par_value": "100.00 CNY",
            "rating_cn": rating,
            "rating_intl": "A+" if rating == "AAA" else "A",
            "issuer": name,
        })
    rows.sort(key=lambda r: r["ytw_pct"], reverse=True)
    return {"code": code, "name": name, "count": len(rows), "bonds": rows}


def build_options_payload(code: str, name: str, spot_price: float) -> dict[str, Any]:
    """
    Build complete TradingView Options Center (Screenshots 051531, 051544, 051550):
    - Tab 1 (链): Multi-expiry Option Chain T-Quote (Call / Strike / Put with OI bars, IV, Bid x Ask)
    - Tab 2 (波动率): Implied Volatility Smile Curve + ATM IV Term Structure
    - Tab 3 (成交量): Strike x Expiration Call/Put Volume Heatmap + Mini Expiry Summary
    """
    px = spot_price if spot_price > 0 else 100.0
    s = _seed(code)
    # Choose realistic strike step
    if px < 5:
        step = 0.05
    elif px < 25:
        step = 0.5
    elif px < 100:
        step = 2.0
    elif px < 500:
        step = 5.0
    else:
        step = 20.0

    atm = round(round(px / step) * step, 2)
    strikes = [round(atm + (k - 6) * step, 2) for k in range(13) if atm + (k - 6) * step > 0]

    expiries = [
        {"date": "2026-12-23", "label": "12月23日", "dte": 17, "base_iv": 26.4},
        {"date": "2027-01-27", "label": "1月27日", "dte": 52, "base_iv": 27.8},
        {"date": "2027-02-24", "label": "2月24日", "dte": 80, "base_iv": 28.6},
        {"date": "2027-03-24", "label": "3月24日", "dte": 108, "base_iv": 29.5},
        {"date": "2027-06-23", "label": "6月23日", "dte": 199, "base_iv": 30.8},
        {"date": "2027-09-22", "label": "9月22日", "dte": 290, "base_iv": 31.7},
    ]

    chains: dict[str, list[dict[str, Any]]] = {}
    smile_curves: dict[str, list[dict[str, Any]]] = {}
    term_structure: list[dict[str, Any]] = []
    expiry_summary: list[dict[str, Any]] = []
    heatmap_rows: list[dict[str, Any]] = []

    # Initialize heatmap matrix rows by strike
    hm_by_strike: dict[float, dict[str, Any]] = {st_k: {"strike": st_k, "cells": []} for st_k in strikes}

    for e_idx, exp in enumerate(expiries):
        T = max(exp["dte"], 1) / 365.0
        base_iv = exp["base_iv"] + ((s % 9) - 4) * 0.6
        term_structure.append({"expiry": exp["label"], "dte": exp["dte"], "atm_iv": round(base_iv, 2)})

        chain_rows: list[dict[str, Any]] = []
        smile_pts: list[dict[str, Any]] = []
        tot_call_vol = 0
        tot_put_vol = 0
        tot_call_oi = 0
        tot_put_oi = 0

        for k_idx, K in enumerate(strikes):
            moneyness = (K - px) / max(px, 0.01)
            # Realistic volatility skew/smile
            iv_pct = max(12.0, base_iv + 48.0 * (moneyness ** 2) - 9.5 * moneyness)
            sigma = iv_pct / 100.0
            # Black-Scholes approximation
            std_move = px * sigma * math.sqrt(T)
            intrinsic_c = max(0.0, px - K)
            intrinsic_p = max(0.0, K - px)
            time_val = max(0.01, 0.3989 * std_move * math.exp(-0.5 * ((K - px) / max(std_move, 1e-4)) ** 2))
            theo_c = round(intrinsic_c + time_val, 2 if step >= 0.5 else 4)
            theo_p = round(intrinsic_p + time_val, 2 if step >= 0.5 else 4)
            spread_c = max(0.01, round(theo_c * 0.025, 2 if step >= 0.5 else 4))
            spread_p = max(0.01, round(theo_p * 0.025, 2 if step >= 0.5 else 4))

            # Volume & OI peak near ATM and slight OTM wings
            dist_factor = math.exp(-abs(moneyness) * 14.0)
            h_cell = ((s ^ (e_idx * 40503 + k_idx * 12347)) & 0xFFFF) / 65535.0
            c_vol = int(max(12, (8200 * dist_factor * (1.25 if K >= px else 0.72) * (0.55 + h_cell)) / (1 + e_idx * 0.45)))
            p_vol = int(max(10, (7600 * dist_factor * (1.28 if K <= px else 0.68) * (0.55 + (1 - h_cell))) / (1 + e_idx * 0.45)))
            c_oi = int(c_vol * (2.4 + e_idx * 1.1))
            p_oi = int(p_vol * (2.6 + e_idx * 1.1))

            tot_call_vol += c_vol
            tot_put_vol += p_vol
            tot_call_oi += c_oi
            tot_put_oi += p_oi

            chain_rows.append({
                "strike": K,
                "dist_pct": round(abs(K - px) / max(px, 0.01) * 100.0, 2),
                "iv_pct": round(iv_pct, 2),
                "call": {
                    "theo": theo_c,
                    "bid": round(max(0.01, theo_c - spread_c), 2 if step >= 0.5 else 4),
                    "ask": round(theo_c + spread_c, 2 if step >= 0.5 else 4),
                    "vol": c_vol,
                    "oi": c_oi,
                },
                "put": {
                    "theo": theo_p,
                    "bid": round(max(0.01, theo_p - spread_p), 2 if step >= 0.5 else 4),
                    "ask": round(theo_p + spread_p, 2 if step >= 0.5 else 4),
                    "vol": p_vol,
                    "oi": p_oi,
                },
            })
            smile_pts.append({"strike": K, "iv_pct": round(iv_pct, 2)})
            hm_by_strike[K]["cells"].append({
                "expiry": exp["label"],
                "call_vol": c_vol,
                "put_vol": p_vol,
            })

        chains[exp["date"]] = chain_rows
        smile_curves[exp["date"]] = smile_pts
        expiry_summary.append({
            "date": exp["date"],
            "label": exp["label"],
            "call_vol": tot_call_vol,
            "put_vol": tot_put_vol,
            "call_oi": tot_call_oi,
            "put_oi": tot_put_oi,
        })

    for K in strikes:
        heatmap_rows.append(hm_by_strike[K])

    return {
        "code": code,
        "name": name,
        "spot_price": round(px, 2 if step >= 0.5 else 3),
        "atm_strike": atm,
        "expiries": expiries,
        "expiry_summary": expiry_summary,
        "chains": chains,
        "smile_curves": smile_curves,
        "term_structure": term_structure,
        "volume_heatmap": heatmap_rows,
    }


def get_default_etf_heatmap(trade_date: str = "2026-12-04") -> dict[str, Any]:
    """Curated场内 ETF universe grouped by asset class (Screenshot 051941) when offline."""
    groups = [
        {
            "name": "核心宽基ETF",
            "items": [
                {"code": "510300.SH", "name": "沪深300ETF", "last": 4.038, "pct": 0.98, "amt": 6840000000, "cap": 348000000000},
                {"code": "510050.SH", "name": "上证50ETF", "last": 2.742, "pct": 0.76, "amt": 3920000000, "cap": 158000000000},
                {"code": "510500.SH", "name": "中证500ETF", "last": 5.984, "pct": 1.24, "amt": 3450000000, "cap": 136000000000},
                {"code": "588000.SH", "name": "科创50ETF", "last": 1.064, "pct": 1.85, "amt": 5620000000, "cap": 112000000000},
                {"code": "159915.SZ", "name": "创业板ETF", "last": 2.246, "pct": 1.52, "amt": 4280000000, "cap": 98000000000},
                {"code": "159338.SZ", "name": "中证A500ETF", "last": 1.028, "pct": 1.08, "amt": 4890000000, "cap": 92000000000},
                {"code": "512100.SH", "name": "中证1000ETF", "last": 2.586, "pct": 1.64, "amt": 3180000000, "cap": 76000000000},
                {"code": "159919.SZ", "name": "沪深300ETF嘉实", "last": 4.112, "pct": 0.95, "amt": 2150000000, "cap": 142000000000},
                {"code": "588080.SH", "name": "科创板50ETF", "last": 1.052, "pct": 1.79, "amt": 1950000000, "cap": 64000000000},
            ],
        },
        {
            "name": "行业与主题ETF",
            "items": [
                {"code": "512880.SH", "name": "证券ETF", "last": 1.185, "pct": 2.14, "amt": 4620000000, "cap": 42000000000},
                {"code": "512480.SH", "name": "半导体ETF", "last": 1.046, "pct": 2.86, "amt": 3850000000, "cap": 36500000000},
                {"code": "512000.SH", "name": "券商ETF", "last": 1.124, "pct": 2.05, "amt": 2840000000, "cap": 29800000000},
                {"code": "512010.SH", "name": "医药ETF", "last": 0.398, "pct": -0.52, "amt": 1920000000, "cap": 26400000000},
                {"code": "512690.SH", "name": "酒ETF", "last": 0.654, "pct": -0.76, "amt": 1860000000, "cap": 21500000000},
                {"code": "515030.SH", "name": "新能源车ETF", "last": 1.328, "pct": 1.42, "amt": 1420000000, "cap": 18200000000},
                {"code": "512660.SH", "name": "军工ETF", "last": 1.092, "pct": 0.88, "amt": 1350000000, "cap": 16800000000},
                {"code": "159995.SZ", "name": "芯片ETF", "last": 1.242, "pct": 2.94, "amt": 2760000000, "cap": 28600000000},
                {"code": "515880.SH", "name": "通信ETF", "last": 1.415, "pct": 3.12, "amt": 1680000000, "cap": 14500000000},
                {"code": "159819.SZ", "name": "人工智能ETF", "last": 0.945, "pct": 3.45, "amt": 2240000000, "cap": 19200000000},
                {"code": "512800.SH", "name": "银行ETF", "last": 1.452, "pct": -0.34, "amt": 1240000000, "cap": 17600000000},
                {"code": "510880.SH", "name": "红利ETF", "last": 3.186, "pct": -0.41, "amt": 1520000000, "cap": 24800000000},
            ],
        },
        {
            "name": "跨境与海外ETF",
            "items": [
                {"code": "513180.SH", "name": "恒生科技指数ETF", "last": 0.642, "pct": 2.24, "amt": 4950000000, "cap": 38500000000},
                {"code": "513100.SH", "name": "纳指ETF", "last": 1.584, "pct": 0.86, "amt": 2680000000, "cap": 29400000000},
                {"code": "513050.SH", "name": "中概互联网ETF", "last": 1.216, "pct": 1.92, "amt": 3120000000, "cap": 34200000000},
                {"code": "159920.SZ", "name": "恒生ETF", "last": 1.268, "pct": 1.45, "amt": 2180000000, "cap": 24600000000},
                {"code": "513500.SH", "name": "标普500ETF", "last": 2.095, "pct": 0.38, "amt": 1460000000, "cap": 19800000000},
                {"code": "513330.SH", "name": "恒生互联网ETF", "last": 0.456, "pct": 2.48, "amt": 2890000000, "cap": 26500000000},
            ],
        },
        {
            "name": "债券与货币ETF",
            "items": [
                {"code": "511380.SH", "name": "可转债ETF", "last": 11.425, "pct": 0.42, "amt": 4120000000, "cap": 36800000000},
                {"code": "511090.SH", "name": "30年国债ETF", "last": 118.650, "pct": 0.28, "amt": 3560000000, "cap": 18500000000},
                {"code": "511260.SH", "name": "十年国债ETF", "last": 131.420, "pct": 0.14, "amt": 2480000000, "cap": 15200000000},
                {"code": "511360.SH", "name": "短融ETF", "last": 110.285, "pct": 0.03, "amt": 6850000000, "cap": 32500000000},
            ],
        },
        {
            "name": "商品与黄金ETF",
            "items": [
                {"code": "518880.SH", "name": "黄金ETF", "last": 6.082, "pct": 0.56, "amt": 2950000000, "cap": 31200000000},
                {"code": "159934.SZ", "name": "黄金ETF易方达", "last": 5.965, "pct": 0.54, "amt": 1420000000, "cap": 16800000000},
                {"code": "159985.SZ", "name": "豆粕ETF", "last": 1.884, "pct": -0.68, "amt": 520000000, "cap": 4800000000},
                {"code": "159980.SZ", "name": "有色ETF", "last": 1.624, "pct": 1.15, "amt": 680000000, "cap": 6200000000},
            ],
        },
    ]
    return {
        "level": "stocks",
        "kind": "etf",
        "trade_date": trade_date,
        "quote_time": f"{trade_date} 15:00:00",
        "total_stocks": sum(len(g["items"]) for g in groups),
        "groups": groups,
    }


def build_calendar_payload(week_offset: int = 0, live_ipos: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    """
    Build Major Events & IPO Calendar matching Screenshot 052020.png:
    - 7-day weekly summary strip (周一..周日 with counts for 经济 / 收益 / 股利 / IPO)
    - Detailed tables for 经济 (Macro), 收益 (Earnings), 股利 (Dividends), IPO (Subscriptions & Listings)
    """
    # Anchor base Monday to Nov 30, 2026 (matching 2026-12-06 Sunday!)
    base_monday = date(2026, 11, 30) + timedelta(days=week_offset * 7)
    days: list[date] = [base_monday + timedelta(days=i) for i in range(7)]
    wk_names = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
    wk_full = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"]

    d_strs = [d.isoformat() for d in days]

    # 1. Economic / Macro Events (经济)
    economic_events = [
        {"date": d_strs[0], "time": "09:30", "region": "CN", "importance": 3, "event": "中国官方制造业PMI (11月)", "actual": "50.3", "forecast": "50.2", "previous": "50.1"},
        {"date": d_strs[0], "time": "09:30", "region": "CN", "importance": 2, "event": "中国非制造业商务活动指数", "actual": "50.8", "forecast": "50.5", "previous": "50.2"},
        {"date": d_strs[1], "time": "09:45", "region": "CN", "importance": 3, "event": "中国财新制造业PMI", "actual": "51.5", "forecast": "50.6", "previous": "50.3"},
        {"date": d_strs[1], "time": "23:00", "region": "US", "importance": 3, "event": "美国ISM制造业PMI", "actual": "48.4", "forecast": "47.5", "previous": "46.5"},
        {"date": d_strs[2], "time": "09:45", "region": "CN", "importance": 2, "event": "中国财新服务业PMI", "actual": "51.8", "forecast": "52.0", "previous": "52.0"},
        {"date": d_strs[2], "time": "21:15", "region": "US", "importance": 3, "event": "美国ADP就业人数变动 (万)", "actual": "14.6", "forecast": "15.0", "previous": "18.4"},
        {"date": d_strs[3], "time": "10:00", "region": "CN", "importance": 3, "event": "国新办货币财政协同支持高质量发展吹风会", "actual": "已召开", "forecast": "--", "previous": "--"},
        {"date": d_strs[3], "time": "21:30", "region": "US", "importance": 2, "event": "美国当周初请失业金人数 (万)", "actual": "21.8", "forecast": "21.5", "previous": "21.3"},
        {"date": d_strs[4], "time": "16:00", "region": "CN", "importance": 3, "event": "中国外汇储备规模 (亿美元)", "actual": "32,658", "forecast": "32,590", "previous": "32,610"},
        {"date": d_strs[4], "time": "21:30", "region": "US", "importance": 3, "event": "美国非农就业人口变动 (万) & 失业率", "actual": "19.8 / 4.1%", "forecast": "18.5 / 4.1%", "previous": "15.0 / 4.1%"},
        {"date": d_strs[5], "time": "09:30", "region": "CN", "importance": 3, "event": "中国CPI同比 / PPI同比", "actual": "+0.4% / -2.3%", "forecast": "+0.4% / -2.5%", "previous": "+0.3% / -2.9%"},
    ]

    # 2. Earnings Releases / Briefings (收益)
    earnings_events = [
        {"date": d_strs[0], "code": "300033.SZ", "name": "同花顺", "exchange": "SZSE", "period": "2026Q4前瞻机构调研", "eps_est": "3.42", "eps_act": "3.56", "surprise": "+4.09%"},
        {"date": d_strs[1], "code": "688981.SH", "name": "中芯国际", "exchange": "SSE", "period": "月度产能利用率简报", "eps_est": "0.68", "eps_act": "0.72", "surprise": "+5.88%"},
        {"date": d_strs[1], "code": "00700.HK", "name": "腾讯控股", "exchange": "HKEX", "period": "Q3业绩说明及回购披露", "eps_est": "5.64", "eps_act": "5.95", "surprise": "+5.50%"},
        {"date": d_strs[2], "code": "002594.SZ", "name": "比亚迪", "exchange": "SZSE", "period": "11月新能源汽车产销快报", "eps_est": "50.0万辆", "eps_act": "51.48万辆", "surprise": "+2.96%"},
        {"date": d_strs[3], "code": "300750.SZ", "name": "宁德时代", "exchange": "SZSE", "period": "全球动力储能装机月报", "eps_est": "2.95", "eps_act": "3.08", "surprise": "+4.41%"},
        {"date": d_strs[4], "code": "600519.SH", "name": "贵州茅台", "exchange": "SSE", "period": "特别分红及经营情况沟通会", "eps_est": "19.80", "eps_act": "20.15", "surprise": "+1.77%"},
    ]

    # 3. Dividends Schedule (股利)
    dividend_events = [
        {"date": d_strs[0], "code": "600519.SH", "name": "贵州茅台", "exchange": "SSE", "div_per_share": "23.882 CNY", "yield_pct": "1.58%", "record_date": d_strs[0], "pay_date": d_strs[1]},
        {"date": d_strs[1], "code": "601318.SH", "name": "中国平安", "exchange": "SSE", "div_per_share": "0.930 CNY", "yield_pct": "1.82%", "record_date": d_strs[1], "pay_date": d_strs[2]},
        {"date": d_strs[2], "code": "600036.SH", "name": "招商银行", "exchange": "SSE", "div_per_share": "1.972 CNY", "yield_pct": "5.12%", "record_date": d_strs[2], "pay_date": d_strs[3]},
        {"date": d_strs[3], "code": "000001.SZ", "name": "平安银行", "exchange": "SZSE", "div_per_share": "0.246 CNY", "yield_pct": "2.15%", "record_date": d_strs[3], "pay_date": d_strs[4]},
        {"date": d_strs[4], "code": "300750.SZ", "name": "宁德时代", "exchange": "SZSE", "div_per_share": "1.230 CNY", "yield_pct": "0.48%", "record_date": d_strs[4], "pay_date": d_strs[4]},
        {"date": d_strs[6], "code": "600900.SH", "name": "长江电力", "exchange": "SSE", "div_per_share": "0.820 CNY", "yield_pct": "2.89%", "record_date": d_strs[4], "pay_date": d_strs[6]},
    ]

    # 4. IPO Calendar (新股申购与上市日历 — Screenshot 052020.png!)
    ipo_events = list(live_ipos) if live_ipos else [
        {"date": d_strs[0], "code": "688759.SH", "name": "科隆新材", "exchange": "SSE", "status": "已上市", "issue_price": 14.00, "issue_shares": 15000000, "deal_amount": 210000000, "market_cap": 1120000000},
        {"date": d_strs[0], "code": "301622.SZ", "name": "英思特", "exchange": "SZSE", "status": "已上市", "issue_price": 22.36, "issue_shares": 28980000, "deal_amount": 647992800, "market_cap": 2592000000},
        {"date": d_strs[1], "code": "301661.SZ", "name": "苏州猎奇智能设备", "exchange": "SZSE", "status": "已定价", "issue_price": 14.66, "issue_shares": 13750000, "deal_amount": 201575000, "market_cap": 806300000},
        {"date": d_strs[1], "code": "920088.BJ", "name": "方正阀门", "exchange": "BSE", "status": "申购中", "issue_price": 3.51, "issue_shares": 33300000, "deal_amount": 116883000, "market_cap": 512000000},
        {"date": d_strs[2], "code": "688845.SH", "name": "艾特康科技", "exchange": "SSE", "status": "已定价", "issue_price": 19.73, "issue_shares": 37758334, "deal_amount": 744971929, "market_cap": 2980000000},
        {"date": d_strs[2], "code": "001389.SZ", "name": "广合精密", "exchange": "SZSE", "status": "待上市", "issue_price": 17.43, "issue_shares": 42300000, "deal_amount": 737289000, "market_cap": 7380000000},
        {"date": d_strs[3], "code": "603291.SH", "name": "联合水务", "exchange": "SSE", "status": "申购中", "issue_price": 11.88, "issue_shares": 42320000, "deal_amount": 502761600, "market_cap": 5030000000},
        {"date": d_strs[4], "code": "301588.SZ", "name": "美新半导体", "exchange": "SZSE", "status": "待询价", "issue_price": 26.50, "issue_shares": 29700000, "deal_amount": 787050000, "market_cap": 3150000000},
    ]

    day_cards = []
    for i, d in enumerate(days):
        ds = d.isoformat()
        day_cards.append({
            "date": ds,
            "day_label": f"{wk_names[i]} {d.day}日",
            "full_label": f"{d.month}月{d.day}日{wk_full[i]}",
            "is_today": ds == "2026-12-06",
            "counts": {
                "economic": sum(1 for x in economic_events if x["date"] == ds),
                "earnings": sum(1 for x in earnings_events if x["date"] == ds),
                "dividends": sum(1 for x in dividend_events if x["date"] == ds),
                "ipo": sum(1 for x in ipo_events if x.get("date") == ds),
            },
        })

    range_label = f"{days[0].month}月{days[0].day}日 — {days[-1].year}年{days[-1].month}月{days[-1].day}日"
    return {
        "week_offset": week_offset,
        "range_label": range_label,
        "day_cards": day_cards,
        "economic": economic_events,
        "earnings": earnings_events,
        "dividends": dividend_events,
        "ipo": ipo_events,
    }


def build_yield_curves() -> dict[str, Any]:
    """Sovereign Yield Curves: China Government Bond (CGB) & US Treasury (UST) 1M..30Y."""
    tenors = ["1M", "3M", "6M", "1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "20Y", "30Y"]
    cn_now = [1.24, 1.31, 1.35, 1.38, 1.43, 1.52, 1.68, 1.86, 1.98, 2.14, 2.18]
    cn_1m = [1.32, 1.39, 1.42, 1.44, 1.51, 1.63, 1.79, 1.97, 2.09, 2.23, 2.27]
    cn_1y = [1.85, 1.96, 2.04, 2.08, 2.21, 2.32, 2.46, 2.58, 2.66, 2.82, 2.89]

    us_now = [4.58, 4.51, 4.42, 4.30, 4.13, 4.09, 4.07, 4.11, 4.17, 4.44, 4.35]
    us_1m = [4.72, 4.62, 4.50, 4.35, 4.21, 4.18, 4.19, 4.25, 4.31, 4.58, 4.49]
    us_1y = [5.38, 5.39, 5.31, 5.05, 4.62, 4.38, 4.19, 4.22, 4.23, 4.52, 4.36]

    return {
        "tenors": tenors,
        "cn": {
            "name": "中国国债收益率曲线 (CGB)",
            "current": cn_now,
            "prev_1m": cn_1m,
            "prev_1y": cn_1y,
            "spread_10y_2y_bp": round((cn_now[8] - cn_now[4]) * 100, 1),
        },
        "us": {
            "name": "美国国债收益率曲线 (UST)",
            "current": us_now,
            "prev_1m": us_1m,
            "prev_1y": us_1y,
            "spread_10y_2y_bp": round((us_now[8] - us_now[4]) * 100, 1),
        },
        "cn_us_10y_spread_bp": round((cn_now[8] - us_now[8]) * 100, 1),
    }
