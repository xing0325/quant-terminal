"""Composable & Scratch-style visual block alert rules engine.

Supports BOTH:
1. Legacy simple composable rules: left [cross_up|cross_down|gt|lt] right.
2. Visual Block-Tree Rules (rule_type == 'blocks') featuring:
   - Flexible Time Windows (timezone HH:MM range via zoneinfo, minutes since open,
     key market node +/- N min, with optional NOT negation)
   - Arbitrary Nested Logic Groups (AND / OR / XOR) + per-node / per-group NOT negation
   - Cross-Asset Target Domains (stock, index, sector, iFinD concept index, national-team ETF,
     futures, northbound/southbound connect)
   - Specialized A-Share Quant Conditions:
     * turnover_anomaly: today's turnover vs past X-day average turnover (ratio / % diff / abs diff, optional intraday annualization)
     * intraday_vwap_touch: intraday white price line touching/crossing yellow VWAP line >= X times
     * boll_signal: BOLL golden/death cross, upper/lower breakout/touch, squeeze/expansion
     * ma_touch_cross: touching/crossing MA/EMA(N) >= X times within recent M bars
     * price_pct: latest price, change %, amplitude %, live volume ratio, orderbook imbalance, amount
     * macd_rsi: MACD golden/death cross / hist, RSI overbought/oversold
     * northbound_flow: northbound / southbound stock connect flows with transparent availability diagnostics
"""

from __future__ import annotations

import threading
import time
from datetime import datetime
from typing import Any, Callable
from zoneinfo import ZoneInfo

from . import indicators as ind
from .models import Tick
from .storage import TickStore

BAR_SRCS = {"ma", "boll_upper", "boll_mid", "boll_lower", "macd_dif", "macd_dea", "macd_hist"}
LEFT_SRCS = {"price", "pct", "ma", "macd_dif", "macd_hist"}
RIGHT_SRCS = {"value"} | BAR_SRCS
OPS = {"cross_up": "上穿", "cross_down": "下穿", "gt": "大于", "lt": "小于"}
VALID_PERIODS = {"5m", "15m", "30m", "60m", "D", "W", "M"}
PERIOD_LABELS = {"5m": "5分", "15m": "15分", "30m": "30分", "60m": "60分", "D": "日线", "W": "周线", "M": "月线"}
COOLDOWN_LIVE = 30.0
COOLDOWN_REPLAY = 2.0

MARKET_NODES: dict[str, tuple[str, str]] = {
    "open_auction": ("集合竞价", "09:25"),
    "open": ("早盘开盘", "09:30"),
    "am_mid": ("早盘中段", "10:30"),
    "am_close": ("午盘收盘", "11:30"),
    "pm_open": ("午盘开盘", "13:00"),
    "tail_30": ("尾盘30分", "14:30"),
    "close_auction": ("收盘竞价", "14:57"),
}

TIMEZONE_LABELS: dict[str, str] = {
    "Asia/Shanghai": "北京时间 UTC+8",
    "Asia/Hong_Kong": "香港时间 UTC+8",
    "Asia/Tokyo": "东京时间 UTC+9",
    "America/New_York": "美东时间 EST/EDT",
    "Europe/London": "伦敦时间 GMT/BST",
    "UTC": "UTC 标准时",
}

DOMAIN_LABELS: dict[str, str] = {
    "stock": "个股",
    "index": "大盘指数",
    "sector": "行业板块",
    "concept": "概念指数",
    "national_etf": "国家队ETF",
    "futures": "期货",
    "northbound": "北水/港股通",
}


def _clamp_int(v: Any, default: int, lo: int = 1, hi: int = 1000) -> int:
    try:
        return max(lo, min(hi, int(round(float(v)))))
    except (TypeError, ValueError):
        return default


def _safe_float(v: Any, default: float) -> float:
    try:
        f = float(v)
        return f if (f == f and abs(f) != float("inf")) else default
    except (TypeError, ValueError):
        return default


def _parse_hhmm(s: str, default_min: int = 9 * 60 + 30) -> int:
    try:
        parts = str(s or "").strip().split(":")
        h = int(parts[0])
        m = int(parts[1]) if len(parts) > 1 else 0
        if 0 <= h <= 23 and 0 <= m <= 59:
            return h * 60 + m
    except Exception:
        pass
    return default_min


def _cmp_num(val: float, op: str, target: float) -> bool:
    if op in (">=", "gte"):
        return val >= target - 1e-9
    if op in (">", "gt"):
        return val > target + 1e-9
    if op in ("<=", "lte"):
        return val <= target + 1e-9
    if op in ("<", "lt"):
        return val < target - 1e-9
    if op in ("==", "eq"):
        return abs(val - target) <= 1e-6
    return False


# ---- Legacy Simple Composable Helpers (100% preserved) ----
def clean_side(side: Any, allowed: set[str]) -> dict[str, Any] | None:
    if not isinstance(side, dict) or side.get("src") not in allowed:
        return None
    src = str(side["src"])
    if src in ("price", "pct"):
        return {"src": src}
    if src == "value":
        return {"src": src, "value": round(_safe_float(side.get("value"), 0.0), 4)}
    if src == "ma":
        return {
            "src": src,
            "n": _clamp_int(side.get("n"), 20, lo=1, hi=500),
            "kind": "EMA" if str(side.get("kind", "SMA")).upper() == "EMA" else "SMA",
        }
    if src.startswith("boll"):
        return {
            "src": src,
            "n": _clamp_int(side.get("n"), 20, lo=2, hi=500),
            "k": round(max(0.1, min(10.0, _safe_float(side.get("k"), 2.0))), 2),
        }
    return {
        "src": src,
        "fast": _clamp_int(side.get("fast"), 12, lo=1, hi=500),
        "slow": _clamp_int(side.get("slow"), 26, lo=2, hi=1000),
        "signal": _clamp_int(side.get("signal"), 9, lo=1, hi=500),
    }


def needs_bars(rule: dict[str, Any]) -> bool:
    if rule.get("rule_type") == "blocks" or isinstance(rule.get("spec"), dict):
        return True
    return rule["left"]["src"] in BAR_SRCS or rule["right"]["src"] in BAR_SRCS


def side_text(side: dict[str, Any], is_pct: bool = False) -> str:
    src = side["src"]
    if src == "price":
        return "价格"
    if src == "pct":
        return "涨跌幅"
    if src == "value":
        return f"{side['value']:g}" + ("%" if is_pct else "")
    if src == "ma":
        return f"{'EMA' if side.get('kind') == 'EMA' else 'MA'}{side['n']}"
    if src.startswith("boll"):
        lbl = {"boll_upper": "布林上轨", "boll_mid": "布林中轨", "boll_lower": "布林下轨"}[src]
        return f"{lbl}({side['n']},{side['k']:g})"
    lbl = {"macd_dif": "DIF", "macd_dea": "DEA", "macd_hist": "MACD柱"}[src]
    return f"{lbl}({side['fast']},{side['slow']},{side['signal']})"


def describe_time_window(tw: dict[str, Any]) -> str:
    neg = "非(" if tw.get("negate") else ""
    end_neg = ")" if tw.get("negate") else ""
    tp = str(tw.get("type") or "tz_range")
    if tp == "since_open":
        s_m = _clamp_int(tw.get("start_min"), 0, lo=0, hi=240)
        e_m = _clamp_int(tw.get("end_min"), 30, lo=0, hi=240)
        return f"{neg}开盘后{s_m}~{e_m}分{end_neg}"
    if tp == "near_node":
        node = str(tw.get("node") or "open")
        if node == "custom":
            nm = str(tw.get("custom_time") or "14:00")
        else:
            lbl, hhmm = MARKET_NODES.get(node, ("开盘", "09:30"))
            nm = f"{lbl}({hhmm})"
        b_m = _clamp_int(tw.get("before_min"), 5, lo=0, hi=180)
        a_m = _clamp_int(tw.get("after_min"), 10, lo=0, hi=180)
        return f"{neg}{nm}前{b_m}/后{a_m}分{end_neg}"
    tz = str(tw.get("tz") or "Asia/Shanghai")
    tz_short = tz.split("/")[-1]
    return f"{neg}{tz_short} {tw.get('start', '09:30')}~{tw.get('end', '15:00')}{end_neg}"


def describe_cond_node(node: dict[str, Any]) -> str:
    tgt = node.get("target") or {}
    t_name = str(tgt.get("name") or tgt.get("code") or "当前标的")
    dom = DOMAIN_LABELS.get(str(tgt.get("domain") or "stock"), "")
    prefix = f"[{dom}]{t_name}" if dom and dom != "个股" else t_name
    ctype = str(node.get("cond_type") or "price_pct")
    p = node.get("params") or {}
    neg = "非[" if node.get("negate") else ""
    neg_end = "]" if node.get("negate") else ""

    if ctype == "turnover_anomaly":
        days = _clamp_int(p.get("lookback_days"), 5, lo=1, hi=250)
        metric = str(p.get("metric") or "ratio")
        op = str(p.get("op") or ">=")
        th = _safe_float(p.get("threshold"), 2.0)
        unit = "倍" if metric == "ratio" else ("%" if metric == "diff_pct" else "个百分点")
        m_lbl = {"ratio": "换手倍数", "diff_pct": "换手增幅", "diff_abs": "换手差值"}.get(metric, "换手异动")
        body = f"{prefix} 当日换手vs近{days}日均({m_lbl}{op}{th:g}{unit})"
    elif ctype == "intraday_vwap_touch":
        mode_lbl = {
            "touch": "白线触碰黄线",
            "cross_up": "白线上穿黄线",
            "cross_down": "白线下穿黄线",
            "cross_any": "白线穿越黄线",
        }.get(str(p.get("mode") or "touch"), "白线触碰黄线")
        op = str(p.get("count_op") or ">=")
        cnt = _clamp_int(p.get("count"), 2, lo=1, hi=50)
        body = f"{prefix} 分时{mode_lbl}{op}{cnt}次"
    elif ctype == "boll_signal":
        sig_lbl = {
            "golden_cross": "BOLL金叉(上穿中轨)",
            "death_cross": "BOLL死叉(下穿中轨)",
            "ma5_cross_mid_up": "MA5金叉BOLL中轨",
            "ma5_cross_mid_down": "MA5死叉BOLL中轨",
            "cross_upper_up": "突破布林上轨",
            "upper_break": "突破布林上轨",
            "cross_lower_down": "跌破布林下轨",
            "lower_break": "跌破布林下轨",
            "touch_upper": "触及布林上轨",
            "touch_lower": "触及布林下轨",
            "squeeze_expand": "布林开口扩张",
            "squeeze_tight": "布林极度收口",
        }.get(str(p.get("signal") or "golden_cross"), "BOLL信号")
        per = PERIOD_LABELS.get(str(p.get("period") or "D"), "日线")
        body = f"{prefix} {per}{sig_lbl}({p.get('n', 20)},{p.get('k', 2)})"
    elif ctype == "ma_touch_cross":
        kind = "EMA" if str(p.get("ma_kind", "SMA")).upper() == "EMA" else "MA"
        ma_n = _clamp_int(p.get("ma_n"), 20, lo=1, hi=500)
        ev_lbl = {
            "touch": "触碰",
            "cross_up": "上穿",
            "cross_down": "下穿",
            "cross_any": "穿越",
            "above": "站上",
            "below": "跌破",
        }.get(str(p.get("event") or "touch"), "触碰")
        per = PERIOD_LABELS.get(str(p.get("period") or "D"), "日线")
        win = _clamp_int(p.get("window_bars"), 20, lo=1, hi=200)
        cnt = _clamp_int(p.get("count"), 2, lo=1, hi=50)
        op = str(p.get("count_op") or ">=")
        if str(p.get("event")) in ("above", "below"):
            body = f"{prefix} {per}{ev_lbl}{kind}{ma_n}"
        else:
            body = f"{prefix} 近{win}根{per}{ev_lbl}{kind}{ma_n}{op}{cnt}次"
    elif ctype == "macd_rsi":
        sig_lbl = {
            "macd_golden": "MACD金叉",
            "golden_cross": "MACD金叉",
            "macd_death": "MACD死叉",
            "death_cross": "MACD死叉",
            "macd_hist_pos": "MACD红柱放大",
            "rsi_overbought": f"RSI≥{_safe_float(p.get('threshold'), 70):g}",
            "rsi_oversold": f"RSI≤{_safe_float(p.get('threshold'), 30):g}",
        }.get(str(p.get("signal") or "macd_golden"), "MACD/RSI")
        per = PERIOD_LABELS.get(str(p.get("period") or "D"), "日线")
        body = f"{prefix} {per}{sig_lbl}"
    elif ctype == "northbound_flow":
        ch_lbl = {
            "north_total": "北向资金",
            "sh_connect": "沪股通",
            "sz_connect": "深股通",
            "south_total": "南向港股通",
        }.get(str(p.get("channel") or "north_total"), "北向资金")
        m_lbl = "成交额" if p.get("metric") == "turnover_yi" else "净买入"
        op = str(p.get("op") or ">=")
        val = _safe_float(p.get("value"), 50.0)
        body = f"{ch_lbl}{m_lbl}{op}{val:g}亿"
    else:
        f_lbl = {
            "latest": "现价",
            "price": "现价",
            "change_pct": "涨跌幅%",
            "pct": "涨跌幅%",
            "amplitude_pct": "振幅%",
            "vol_ratio": "量比",
            "imbalance": "委比%",
            "amount_yi": "成交额(亿)",
        }.get(str(p.get("field") or "change_pct"), "涨跌幅%")
        op = str(p.get("op") or ">=")
        val = _safe_float(p.get("value"), 2.0)
        body = f"{prefix} {f_lbl}{op}{val:g}"
    return f"{neg}{body}{neg_end}"


def describe_logic_node(node: dict[str, Any]) -> str:
    if not isinstance(node, dict):
        return ""
    if node.get("kind") == "cond":
        return describe_cond_node(node)
    children = node.get("children") or []
    op = str(node.get("op") or "AND").upper()
    sep = {"AND": " 且 ", "OR": " 或 ", "XOR": " 异或 "}.get(op, " 且 ")
    parts = [describe_logic_node(ch) for ch in children if isinstance(ch, dict)]
    parts = [x for x in parts if x]
    inner = sep.join(parts) if parts else "空逻辑组"
    if len(parts) > 1:
        inner = f"({inner})"
    return f"非{inner}" if node.get("negate") else inner


def describe_rule(rule: dict[str, Any]) -> str:
    spec = rule.get("spec")
    if isinstance(spec, dict) and spec:
        tws = spec.get("time_windows") or []
        tw_txt = ""
        if tws:
            joiner = " 且 " if str(spec.get("time_mode", "ALL")).upper() == "ALL" else " 或 "
            tw_txt = "[" + joiner.join(describe_time_window(w) for w in tws) + "] "
        logic_txt = describe_logic_node(spec.get("logic") or {})
        return f"{tw_txt}{logic_txt}".strip()
    txt = f"{side_text(rule['left'])} {OPS[rule['op']]} {side_text(rule['right'], rule['left']['src'] == 'pct')}"
    if needs_bars(rule):
        txt += f" · {PERIOD_LABELS.get(rule.get('period', 'D'), rule.get('period', 'D'))}"
    return txt


def side_value(side: dict[str, Any], tick: Tick, closes: list[float] | None) -> float | None:
    src = side["src"]
    if src == "price":
        return tick.latest
    if src == "pct":
        return tick.change_pct
    if src == "value":
        return float(side["value"])
    if not closes:
        return None
    if src == "ma":
        arr = ind.ma(closes, side["n"], side.get("kind", "SMA"))
        return arr[-1]
    if src.startswith("boll"):
        up, mid, lo = ind.boll(closes, side["n"], side["k"])
        return {"boll_upper": up, "boll_mid": mid, "boll_lower": lo}[src][-1]
    dif, dea, hist = ind.macd(closes, side["fast"], side["slow"], side["signal"])
    return {"macd_dif": dif, "macd_dea": dea, "macd_hist": hist}[src][-1]


def check_edge(op: str, diff: float, state: dict[str, Any]) -> bool:
    """Edge-triggered evaluator updating state['prev'] and state['was_true']."""
    prev = state.get("prev")
    fired = False
    if op == "cross_up":
        fired = prev is not None and prev <= 0.0 < diff
    elif op == "cross_down":
        fired = prev is not None and prev >= 0.0 > diff
    else:
        cond = diff > 0.0 if op == "gt" else diff < 0.0
        fired = cond and not state.get("was_true", False)
        state["was_true"] = cond
    state["prev"] = diff
    return fired


# ---- Scratch Block-Tree Sanitizer & Evaluators ----
def clean_block_spec(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise ValueError("积木规则配置无效")

    def clean_tw(w: Any, idx: int) -> dict[str, Any]:
        if not isinstance(w, dict):
            return {"id": f"tw_{idx}", "type": "tz_range", "tz": "Asia/Shanghai", "start": "09:30", "end": "15:00", "negate": False}
        tp = str(w.get("type") or "tz_range")
        if tp not in ("tz_range", "since_open", "near_node"):
            tp = "tz_range"
        wid = str(w.get("id") or f"tw_{idx}")[:32]
        neg = bool(w.get("negate", False))
        if tp == "since_open":
            return {
                "id": wid,
                "type": tp,
                "start_min": _clamp_int(w.get("start_min"), 0, lo=0, hi=240),
                "end_min": _clamp_int(w.get("end_min"), 30, lo=0, hi=240),
                "negate": neg,
            }
        if tp == "near_node":
            node = str(w.get("node") or "open")
            if node not in MARKET_NODES and node != "custom":
                node = "open"
            return {
                "id": wid,
                "type": tp,
                "node": node,
                "custom_time": str(w.get("custom_time") or "14:00")[:5],
                "before_min": _clamp_int(w.get("before_min"), 5, lo=0, hi=180),
                "after_min": _clamp_int(w.get("after_min"), 10, lo=0, hi=180),
                "negate": neg,
            }
        tz = str(w.get("tz") or "Asia/Shanghai")
        try:
            ZoneInfo(tz)
        except Exception:
            tz = "Asia/Shanghai"
        return {
            "id": wid,
            "type": "tz_range",
            "tz": tz,
            "start": str(w.get("start") or "09:30")[:5],
            "end": str(w.get("end") or "15:00")[:5],
            "negate": neg,
        }

    def clean_node(n: Any, depth: int = 0) -> dict[str, Any]:
        if depth > 6 or not isinstance(n, dict):
            return {"kind": "group", "id": "g_empty", "op": "AND", "negate": False, "children": []}
        nid = str(n.get("id") or f"n_{depth}_{int(time.time() * 1000) % 10000}")[:36]
        if n.get("kind") == "cond":
            tgt = n.get("target") if isinstance(n.get("target"), dict) else {}
            dom = str(tgt.get("domain") or "stock")
            if dom not in DOMAIN_LABELS:
                dom = "stock"
            code = str(tgt.get("code") or "300033.SZ").strip()
            if dom in ("stock", "index", "national_etf", "futures"):
                code = code.upper()
            ctype = str(n.get("cond_type") or "price_pct")
            if ctype not in {
                "turnover_anomaly",
                "intraday_vwap_touch",
                "boll_signal",
                "ma_touch_cross",
                "price_pct",
                "macd_rsi",
                "northbound_flow",
            }:
                ctype = "price_pct"
            p = dict(n.get("params") or {}) if isinstance(n.get("params"), dict) else {}
            if "period" in p and p["period"] not in VALID_PERIODS:
                p["period"] = "D"
            return {
                "kind": "cond",
                "id": nid,
                "negate": bool(n.get("negate", False)),
                "target": {
                    "domain": dom,
                    "code": code,
                    "name": str(tgt.get("name") or code)[:40],
                },
                "cond_type": ctype,
                "params": p,
            }
        op = str(n.get("op") or "AND").upper()
        if op not in ("AND", "OR", "XOR"):
            op = "AND"
        children = [clean_node(ch, depth + 1) for ch in (n.get("children") or []) if isinstance(ch, dict)]
        return {
            "kind": "group",
            "id": nid,
            "op": op,
            "negate": bool(n.get("negate", False)),
            "children": children,
        }

    tws = [clean_tw(w, i) for i, w in enumerate(raw.get("time_windows") or [])]
    logic = clean_node(raw.get("logic") or {"kind": "group", "id": "root", "op": "AND", "negate": False, "children": []})
    if logic.get("kind") != "group":
        logic = {"kind": "group", "id": "root", "op": "AND", "negate": False, "children": [logic]}
    acts = raw.get("actions") if isinstance(raw.get("actions"), dict) else {}
    cleaned: dict[str, Any] = {
        "version": 2,
        "name": str(raw.get("name") or "自定义积木报警")[:60],
        "time_mode": "ANY" if str(raw.get("time_mode", "ALL")).upper() == "ANY" else "ALL",
        "time_windows": tws,
        "logic": logic,
        "actions": {
            "popup": bool(acts.get("popup", True)),
            "sound": bool(acts.get("sound", True)),
            "urgent": bool(acts.get("urgent", False)),
            "cooldown_sec": _clamp_int(acts.get("cooldown_sec"), 30, lo=2, hi=3600),
        },
    }
    raw_pos = raw.get("canvas_pos")
    if isinstance(raw_pos, dict) and ("x" in raw_pos or "y" in raw_pos):
        px = round(max(0.0, min(8000.0, _safe_float(raw_pos.get("x"), 0.0))), 2)
        py = round(max(0.0, min(8000.0, _safe_float(raw_pos.get("y"), 0.0))), 2)
        cleaned["canvas_pos"] = {"x": px, "y": py}
    return cleaned


def extract_spec_codes(spec: dict[str, Any]) -> set[str]:
    codes: set[str] = set()

    def walk(node: dict[str, Any]) -> None:
        if node.get("kind") == "cond":
            c = str((node.get("target") or {}).get("code") or "").strip()
            if c:
                codes.add(c)
            return
        for ch in node.get("children") or []:
            if isinstance(ch, dict):
                walk(ch)

    if isinstance(spec.get("logic"), dict):
        walk(spec["logic"])
    return codes


def evaluate_time_window(tw: dict[str, Any], clock_str: str, trade_date: str = "") -> tuple[bool, str]:
    """Evaluate a single time-window block against Beijing market clock string."""
    # Parse YYYY-MM-DD HH:MM:SS (Asia/Shanghai)
    t_str = str(clock_str or "").strip()
    bj = ZoneInfo("Asia/Shanghai")
    dt_bj: datetime | None = None
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%H:%M:%S", "%H:%M"):
        try:
            parsed = datetime.strptime(t_str, fmt)
            if fmt.startswith("%H"):
                d_str = trade_date or datetime.now(bj).strftime("%Y-%m-%d")
                base = datetime.strptime(d_str[:10], "%Y-%m-%d")
                parsed = parsed.replace(year=base.year, month=base.month, day=base.day)
            dt_bj = parsed.replace(tzinfo=bj)
            break
        except ValueError:
            continue
    if dt_bj is None:
        dt_bj = datetime.now(bj)

    tp = str(tw.get("type") or "tz_range")
    neg = bool(tw.get("negate", False))
    raw_ok = False
    detail = ""

    if tp == "since_open":
        elapsed = ind.elapsed_trading_minutes(dt_bj.strftime("%H:%M:%S"))
        s_m = _clamp_int(tw.get("start_min"), 0, lo=0, hi=240)
        e_m = _clamp_int(tw.get("end_min"), 30, lo=0, hi=240)
        if e_m < s_m:
            s_m, e_m = e_m, s_m
        raw_ok = s_m <= elapsed <= e_m
        detail = f"已开盘 {elapsed:.0f} 分 (区间 {s_m}~{e_m} 分)"
    elif tp == "near_node":
        node = str(tw.get("node") or "open")
        if node == "custom":
            node_hhmm = str(tw.get("custom_time") or "14:00")
            node_lbl = node_hhmm
        else:
            node_lbl, node_hhmm = MARKET_NODES.get(node, ("开盘", "09:30"))
        n_m = _parse_hhmm(node_hhmm)
        b_m = _clamp_int(tw.get("before_min"), 5, lo=0, hi=180)
        a_m = _clamp_int(tw.get("after_min"), 10, lo=0, hi=180)
        cur_m = dt_bj.hour * 60 + dt_bj.minute
        raw_ok = (n_m - b_m) <= cur_m <= (n_m + a_m)
        diff = cur_m - n_m
        detail = f"当前 {dt_bj.strftime('%H:%M')} 距{node_lbl}({node_hhmm}) {diff:+d}分 (容许 -{b_m}/+{a_m}分)"
    else:
        tz_name = str(tw.get("tz") or "Asia/Shanghai")
        try:
            local_dt = dt_bj.astimezone(ZoneInfo(tz_name))
        except Exception:
            local_dt = dt_bj
        cur_m = local_dt.hour * 60 + local_dt.minute
        s_m = _parse_hhmm(str(tw.get("start") or "09:30"))
        e_m = _parse_hhmm(str(tw.get("end") or "15:00"))
        if s_m <= e_m:
            raw_ok = s_m <= cur_m <= e_m
        else:
            # Overnight cross-midnight window (e.g. US timezone 21:30 ~ 04:00)
            raw_ok = cur_m >= s_m or cur_m <= e_m
        detail = f"{tz_name.split('/')[-1]} {local_dt.strftime('%H:%M')} (窗口 {tw.get('start', '09:30')}~{tw.get('end', '15:00')})"

    final_ok = (not raw_ok) if neg else raw_ok
    if neg:
        detail = f"取反({detail})"
    return final_ok, detail


def evaluate_condition_block(
    node: dict[str, Any],
    ctx_provider: Callable[[dict[str, Any], str], dict[str, Any]],
) -> dict[str, Any]:
    """Evaluate a single condition block and return rich trace diagnostics."""
    tgt = node.get("target") or {"domain": "stock", "code": "300033.SZ", "name": "同花顺"}
    ctype = str(node.get("cond_type") or "price_pct")
    p = node.get("params") or {}
    period = str(p.get("period") or "D")
    if period not in VALID_PERIODS:
        period = "D"
    neg = bool(node.get("negate", False))

    ctx = ctx_provider(tgt, period) or {}
    d_status = str(ctx.get("data_status") or "unavailable")
    d_note = str(ctx.get("data_note") or "")
    raw_ok = False
    detail = ""

    if ctype == "turnover_anomaly":
        days = _clamp_int(p.get("lookback_days"), 5, lo=1, hi=250)
        metric = str(p.get("metric") or "ratio")
        op = str(p.get("op") or ">=")
        th = _safe_float(p.get("threshold"), 2.0)
        ann = bool(p.get("annualize_intraday", True))

        hist = ctx.get("hist_daily") or []
        hist_trs = [float(b.get("turnover_ratio") or 0.0) for b in hist[-days:] if float(b.get("turnover_ratio") or 0.0) > 0]
        cur_tr = float(ctx.get("turnover_ratio") or 0.0)
        used_vol_fallback = False

        if hist_trs:
            avg_tr = sum(hist_trs) / len(hist_trs)
            if cur_tr <= 0 and hist and float(hist[-1].get("volume") or 0) > 0 and float(ctx.get("volume") or 0) > 0:
                last_tr = float(hist[-1].get("turnover_ratio") or avg_tr)
                cur_tr = last_tr * (float(ctx["volume"]) / float(hist[-1]["volume"]))
            eff_tr = cur_tr
            if ann and ctx.get("clock_str") and cur_tr > 0:
                hhmmss = str(ctx["clock_str"]).split(" ")[-1]
                el = ind.elapsed_trading_minutes(hhmmss)
                if 1.0 <= el < 238.0:
                    eff_tr = cur_tr * (240.0 / max(12.0, el))
        else:
            # Fallback to volume ratio if turnover_ratio unavailable (e.g. certain indices/global)
            used_vol_fallback = True
            vols = [float(b.get("volume") or 0.0) for b in hist[-days:] if float(b.get("volume") or 0.0) > 0]
            avg_tr = (sum(vols) / len(vols)) if vols else 0.0
            eff_tr = float(ctx.get("volume") or 0.0)
            if ann and ctx.get("clock_str") and eff_tr > 0:
                hhmmss = str(ctx["clock_str"]).split(" ")[-1]
                el = ind.elapsed_trading_minutes(hhmmss)
                if 1.0 <= el < 238.0:
                    eff_tr = eff_tr * (240.0 / max(12.0, el))

        if avg_tr > 0 and eff_tr > 0:
            if metric == "ratio":
                val = eff_tr / avg_tr
                raw_ok = _cmp_num(val, op, th)
                if used_vol_fallback:
                    detail = f"量能折算倍数 {val:.2f}x (阈值 {op}{th:g}x, 无换手字段自动回退量能)"
                else:
                    detail = f"当日{'预估' if ann else ''}换手 {eff_tr:.2f}% vs 近{len(hist_trs)}日均 {avg_tr:.2f}% = {val:.2f}倍 ({op}{th:g})"
            elif metric == "diff_pct":
                val = (eff_tr - avg_tr) / avg_tr * 100.0
                raw_ok = _cmp_num(val, op, th)
                detail = f"换手异动 {val:+.1f}% (当日 {eff_tr:.2f}% vs 均 {avg_tr:.2f}%, 阈值 {op}{th:g}%)"
            else:
                val = eff_tr - avg_tr
                raw_ok = _cmp_num(val, op, th)
                detail = f"换手差值 {val:+.2f}pct (当日 {eff_tr:.2f}% vs 均 {avg_tr:.2f}%, 阈值 {op}{th:g})"
        else:
            detail = f"历史换手率/成交量样本不足 ({d_note or d_status})"

    elif ctype == "intraday_vwap_touch":
        mode = str(p.get("mode") or "touch")
        count_op = str(p.get("count_op") or ">=")
        target_cnt = _clamp_int(p.get("count"), 2, lo=1, hi=50)
        tol = max(0.01, min(2.0, _safe_float(p.get("tolerance_pct"), 0.08))) / 100.0
        curve = ctx.get("intraday_curve") or []

        touch_cnt = 0
        cross_up_cnt = 0
        cross_dn_cnt = 0
        in_band = False
        last_side = 0  # +1 above yellow, -1 below yellow

        for pt in curve:
            px = float(pt.get("price") or 0.0)
            vw = float(pt.get("vwap") or 0.0)
            if px <= 0 or vw <= 0:
                continue
            rel = (px - vw) / vw
            abs_rel = abs(rel)
            if abs_rel <= tol:
                if not in_band:
                    touch_cnt += 1
                    in_band = True
            elif abs_rel >= tol * 1.6:
                in_band = False

            side = 1 if rel > tol * 0.25 else (-1 if rel < -tol * 0.25 else 0)
            if side != 0:
                if last_side == -1 and side == 1:
                    cross_up_cnt += 1
                    if not in_band:
                        touch_cnt += 1
                elif last_side == 1 and side == -1:
                    cross_dn_cnt += 1
                    if not in_band:
                        touch_cnt += 1
                last_side = side

        cnt_map = {
            "touch": touch_cnt,
            "cross_up": cross_up_cnt,
            "cross_down": cross_dn_cnt,
            "cross_any": cross_up_cnt + cross_dn_cnt,
        }
        actual = cnt_map.get(mode, touch_cnt)
        raw_ok = _cmp_num(float(actual), count_op, float(target_cnt))
        if not curve:
            detail = f"尚无当日分时曲线数据 ({d_note or d_status})"
        else:
            last_pt = curve[-1]
            detail = (
                f"分时统计({len(curve)}点): 触碰={touch_cnt}次 上穿={cross_up_cnt} 下穿={cross_dn_cnt} · "
                f"白线 {last_pt.get('price', 0):.2f} / 黄线 {last_pt.get('vwap', 0):.2f} (目标 {count_op}{target_cnt}次)"
            )

    elif ctype == "boll_signal":
        n = _clamp_int(p.get("n"), 20, lo=2, hi=200)
        k = max(0.5, min(5.0, _safe_float(p.get("k"), 2.0)))
        sig = str(p.get("signal") or "golden_cross")
        bars = ctx.get("bars") or []
        closes = [float(b.get("close") or 0.0) for b in bars if float(b.get("close") or 0.0) > 0]
        if len(closes) >= n + 2:
            up, mid, lo = ind.boll(closes, n, k)
            c1, c2 = closes[-2], closes[-1]
            u1, u2 = up[-2], up[-1]
            m1, m2 = mid[-2], mid[-1]
            l1, l2 = lo[-2], lo[-1]
            b_last = bars[-1]
            hi2 = float(b_last.get("high") or c2)
            lo2 = float(b_last.get("low") or c2)
            if None not in (u1, u2, m1, m2, l1, l2):
                if sig == "golden_cross":
                    raw_ok = c1 <= m1 and c2 > m2
                    detail = f"前收 {c1:.2f}≤中轨 {m1:.2f} → 现价 {c2:.2f} vs 中轨 {m2:.2f}"
                elif sig == "death_cross":
                    raw_ok = c1 >= m1 and c2 < m2
                    detail = f"前收 {c1:.2f}≥中轨 {m1:.2f} → 现价 {c2:.2f} vs 中轨 {m2:.2f}"
                elif sig == "ma5_cross_mid_up":
                    ma5 = ind.sma(closes, 5)
                    raw_ok = ma5[-2] is not None and ma5[-1] is not None and ma5[-2] <= m1 and ma5[-1] > m2
                    detail = f"MA5({ma5[-1]:.2f}) vs 布林中轨({m2:.2f})" if ma5[-1] is not None else "MA5数据不足"
                elif sig == "ma5_cross_mid_down":
                    ma5 = ind.sma(closes, 5)
                    raw_ok = ma5[-2] is not None and ma5[-1] is not None and ma5[-2] >= m1 and ma5[-1] < m2
                    detail = f"MA5({ma5[-1]:.2f}) vs 布林中轨({m2:.2f})" if ma5[-1] is not None else "MA5数据不足"
                elif sig == "cross_upper_up":
                    raw_ok = c1 <= u1 and c2 > u2
                    detail = f"现价 {c2:.2f} vs 上轨 {u2:.2f} (前收 {c1:.2f})"
                elif sig == "cross_lower_down":
                    raw_ok = c1 >= l1 and c2 < l2
                    detail = f"现价 {c2:.2f} vs 下轨 {l2:.2f} (前收 {c1:.2f})"
                elif sig == "touch_upper":
                    raw_ok = hi2 >= u2 * 0.998
                    detail = f"最高 {hi2:.2f} vs 上轨 {u2:.2f}"
                elif sig == "touch_lower":
                    raw_ok = lo2 <= l2 * 1.002
                    detail = f"最低 {lo2:.2f} vs 下轨 {l2:.2f}"
                elif sig == "squeeze_expand":
                    bws = [((up[i] - lo[i]) / mid[i] * 100.0) for i in range(-12, 0) if up[i] and lo[i] and mid[i]]
                    cur_bw = bws[-1] if bws else 0.0
                    avg_bw = (sum(bws[:-1]) / max(1, len(bws) - 1)) if len(bws) > 1 else cur_bw
                    raw_ok = avg_bw > 0 and cur_bw >= avg_bw * 1.25
                    detail = f"布林带宽 {cur_bw:.2f}% vs 均值 {avg_bw:.2f}%"
                else:  # squeeze_tight
                    bws = [((up[i] - lo[i]) / mid[i] * 100.0) for i in range(-20, 0) if up[i] and lo[i] and mid[i]]
                    cur_bw = bws[-1] if bws else 0.0
                    avg_bw = (sum(bws) / max(1, len(bws))) if bws else cur_bw
                    raw_ok = avg_bw > 0 and cur_bw <= avg_bw * 0.72
                    detail = f"布林带宽 {cur_bw:.2f}% vs 近20根均 {avg_bw:.2f}%"
            else:
                detail = "BOLL 计算窗口不足"
        else:
            detail = f"K线不足 {n+2} 根 ({len(closes)}根)"

    elif ctype == "ma_touch_cross":
        ma_kind = "EMA" if str(p.get("ma_kind", "SMA")).upper() == "EMA" else "SMA"
        ma_n = _clamp_int(p.get("ma_n"), 20, lo=1, hi=500)
        ev = str(p.get("event") or "touch")
        win = _clamp_int(p.get("window_bars"), 20, lo=1, hi=200)
        cnt_op = str(p.get("count_op") or ">=")
        target_cnt = _clamp_int(p.get("count"), 2, lo=1, hi=50)
        tol = max(0.02, min(3.0, _safe_float(p.get("tolerance_pct"), 0.25))) / 100.0

        bars = ctx.get("bars") or []
        closes = [float(b.get("close") or 0.0) for b in bars]
        if len(bars) >= ma_n + 2:
            ma_arr = ind.ma(closes, ma_n, ma_kind)
            start_i = max(1, len(bars) - win)
            touch_c = 0
            up_c = 0
            dn_c = 0
            for i in range(start_i, len(bars)):
                mv = ma_arr[i]
                pmv = ma_arr[i - 1]
                if mv is None or pmv is None or mv <= 0:
                    continue
                b = bars[i]
                c_now = float(b.get("close") or 0.0)
                c_prev = float(bars[i - 1].get("close") or 0.0)
                hi = float(b.get("high") or c_now)
                lo = float(b.get("low") or c_now)
                if (lo <= mv * (1.0 + tol) and hi >= mv * (1.0 - tol)) or (abs(c_now - mv) / mv <= tol):
                    touch_c += 1
                if c_prev <= pmv and c_now > mv:
                    up_c += 1
                elif c_prev >= pmv and c_now < mv:
                    dn_c += 1

            cur_mv = ma_arr[-1] or 0.0
            cur_px = closes[-1]
            if ev == "above":
                raw_ok = cur_mv > 0 and cur_px > cur_mv
                detail = f"现价 {cur_px:.2f} vs {ma_kind}{ma_n}({cur_mv:.2f})"
            elif ev == "below":
                raw_ok = cur_mv > 0 and cur_px < cur_mv
                detail = f"现价 {cur_px:.2f} vs {ma_kind}{ma_n}({cur_mv:.2f})"
            else:
                actual = {"touch": touch_c, "cross_up": up_c, "cross_down": dn_c, "cross_any": up_c + dn_c}.get(ev, touch_c)
                raw_ok = _cmp_num(float(actual), cnt_op, float(target_cnt))
                detail = (
                    f"近{len(bars) - start_i}根{PERIOD_LABELS.get(period, period)}: 触碰={touch_c} 上穿={up_c} 下穿={dn_c} · "
                    f"{ma_kind}{ma_n}={cur_mv:.2f} (目标 {cnt_op}{target_cnt}次)"
                )
        else:
            detail = f"K线不足 {ma_n+2} 根 ({len(bars)}根)"

    elif ctype == "macd_rsi":
        sig = str(p.get("signal") or "macd_golden")
        th = _safe_float(p.get("threshold"), 70.0 if sig == "rsi_overbought" else 30.0)
        bars = ctx.get("bars") or []
        closes = [float(b.get("close") or 0.0) for b in bars if float(b.get("close") or 0.0) > 0]
        if len(closes) >= 30:
            if sig.startswith("macd"):
                dif, dea, hist = ind.macd(closes, 12, 26, 9)
                if sig == "macd_golden":
                    raw_ok = dif[-2] <= dea[-2] and dif[-1] > dea[-1]
                elif sig == "macd_death":
                    raw_ok = dif[-2] >= dea[-2] and dif[-1] < dea[-1]
                else:
                    raw_ok = hist[-1] > 0 and hist[-1] > hist[-2]
                detail = f"DIF={dif[-1]:.3f} DEA={dea[-1]:.3f} 柱={hist[-1]:+.3f}"
            else:
                r = ind.rsi(closes, 14)
                rv = r[-1]
                if rv is not None:
                    raw_ok = (rv >= th) if sig == "rsi_overbought" else (rv <= th)
                    detail = f"RSI(14)={rv:.1f} (阈值 {th:g})"
                else:
                    detail = "RSI 数据不足"
        else:
            detail = f"K线不足 ({len(closes)}根)"

    elif ctype == "northbound_flow":
        nb = ctx.get("northbound") or {}
        ch = str(p.get("channel") or "north_total")
        metric = str(p.get("metric") or "net_flow_yi")
        op = str(p.get("op") or ">=")
        val = _safe_float(p.get("value"), 50.0)
        if not nb.get("available"):
            raw_ok = False
            detail = str(nb.get("note") or "当前离线数据源无实时北向资金（2024-08起交易所取消盘中净买实时披露）")
        else:
            key = f"{ch}_{metric}"
            actual = nb.get(key)
            if actual is None:
                actual = nb.get("south_net_yi") if ch == "south_total" else nb.get("north_turnover_yi")
            if actual is not None:
                raw_ok = _cmp_num(float(actual), op, val)
                detail = f"{ch} 实际值 {float(actual):.2f}亿 ({op}{val:g}亿)"
            else:
                detail = str(nb.get("note") or "北向/南向字段暂未返回")

    else:  # price_pct
        fld = str(p.get("field") or "change_pct")
        op = str(p.get("op") or ">=")
        val = _safe_float(p.get("value"), 2.0)
        actual_map = {
            "latest": float(ctx.get("latest") or 0.0),
            "change_pct": float(ctx.get("change_pct") or 0.0),
            "amplitude_pct": float(ctx.get("amplitude_pct") or 0.0),
            "vol_ratio": float(ctx.get("vol_ratio") or 1.0),
            "imbalance": float(ctx.get("imbalance") or 0.0),
            "amount_yi": float(ctx.get("amount") or 0.0) / 1e8,
        }
        actual = actual_map.get(fld, 0.0)
        raw_ok = _cmp_num(actual, op, val)
        detail = f"实际 {actual:.2f} ({op}{val:g})"

    final_ok = (not raw_ok) if neg else raw_ok
    if neg:
        detail = f"取反({detail})"

    return {
        "id": node.get("id", ""),
        "ok": final_ok,
        "raw_ok": raw_ok,
        "negated": neg,
        "detail": detail,
        "data_status": d_status,
        "data_note": d_note,
        "target_code": tgt.get("code", ""),
        "target_name": ctx.get("name") or tgt.get("name") or tgt.get("code", ""),
    }


def evaluate_block_spec(
    spec: dict[str, Any],
    clock_str: str,
    trade_date: str,
    ctx_provider: Callable[[dict[str, Any], str], dict[str, Any]],
) -> dict[str, Any]:
    """Evaluate a complete Scratch block rule spec and produce per-block trace diagnostics."""
    tws = spec.get("time_windows") or []
    tw_traces: list[dict[str, Any]] = []
    if tws:
        for w in tws:
            ok, detail = evaluate_time_window(w, clock_str, trade_date)
            tw_traces.append({"id": w.get("id", ""), "ok": ok, "detail": detail, "label": describe_time_window(w)})
        if str(spec.get("time_mode", "ALL")).upper() == "ANY":
            time_ok = any(t["ok"] for t in tw_traces)
        else:
            time_ok = all(t["ok"] for t in tw_traces)
    else:
        time_ok = True

    node_traces: dict[str, dict[str, Any]] = {}

    def eval_tree(node: dict[str, Any]) -> bool:
        if node.get("kind") == "cond":
            tr = evaluate_condition_block(node, ctx_provider)
            node_traces[str(node.get("id") or "")] = tr
            return tr["ok"]
        children = [ch for ch in (node.get("children") or []) if isinstance(ch, dict)]
        if not children:
            res_raw = False
        else:
            vals = [eval_tree(ch) for ch in children]
            op = str(node.get("op") or "AND").upper()
            if op == "OR":
                res_raw = any(vals)
            elif op == "XOR":
                res_raw = sum(1 for v in vals if v) == 1
            else:
                res_raw = all(vals)
        neg = bool(node.get("negate", False))
        final_v = (not res_raw) if neg else res_raw
        node_traces[str(node.get("id") or "")] = {
            "id": node.get("id", ""),
            "kind": "group",
            "op": node.get("op", "AND"),
            "ok": final_v,
            "raw_ok": res_raw,
            "negated": neg,
            "detail": f"{'非' if neg else ''}{node.get('op', 'AND')}组 → {'满足' if final_v else '未满足'}",
        }
        return final_v

    logic_ok = eval_tree(spec.get("logic") or {"kind": "group", "id": "root", "op": "AND", "children": []})
    matched = bool(time_ok and logic_ok)
    hit_details = [t["detail"] for t in node_traces.values() if t.get("kind") != "group" and t.get("ok")]
    summary = "；".join(hit_details[:3]) if hit_details else describe_rule({"spec": spec})

    return {
        "matched": matched,
        "time_ok": time_ok,
        "logic_ok": logic_ok,
        "time_traces": tw_traces,
        "node_traces": node_traces,
        "summary": summary,
        "clock_str": clock_str,
    }


# ---- Scratch Multi-Column Rule Conflict Detector ----
_ALL_DAY_MINS: frozenset[int] = frozenset(range(1440))

_OP_NORM_MAP: dict[str, str] = {
    ">=": ">=",
    "gte": ">=",
    ">": ">",
    "gt": ">",
    "<=": "<=",
    "lte": "<=",
    "<": "<",
    "lt": "<",
    "==": "==",
    "eq": "==",
    "=": "==",
    "!=": "!=",
    "ne": "!=",
}

_OP_INVERT_MAP: dict[str, str] = {
    ">=": "<",
    ">": "<=",
    "<=": ">",
    "<": ">=",
    "==": "!=",
    "!=": "==",
}

_BOLL_SIG_NORM: dict[str, str] = {
    "upper_break": "cross_upper_up",
    "lower_break": "cross_lower_down",
}

_BOLL_EXCLUSIVE_PAIRS: set[frozenset[str]] = {
    frozenset(("golden_cross", "death_cross")),
    frozenset(("ma5_cross_mid_up", "ma5_cross_mid_down")),
    frozenset(("cross_upper_up", "cross_lower_down")),
    frozenset(("cross_upper_up", "death_cross")),
    frozenset(("cross_lower_down", "golden_cross")),
    frozenset(("squeeze_expand", "squeeze_tight")),
}

_MACD_SIG_NORM: dict[str, str] = {
    "golden_cross": "macd_golden",
    "death_cross": "macd_death",
}

_PRICE_FIELD_NORM: dict[str, str] = {
    "price": "latest",
    "pct": "change_pct",
}


def _norm_op(op: Any, negate: bool = False) -> str:
    base = _OP_NORM_MAP.get(str(op or ">=").strip().lower(), ">=")
    return _OP_INVERT_MAP.get(base, base) if negate else base


def _bounds_satisfiable(bounds: list[tuple[str, float]]) -> bool:
    """Return True iff there exists a real number x satisfying all (op, val) constraints."""
    lo = float("-inf")
    lo_inc = False
    hi = float("inf")
    hi_inc = False
    neq_vals: list[float] = []
    eps = 1e-9

    for op, val in bounds:
        if op == ">=":
            if val > lo + eps:
                lo, lo_inc = val, True
        elif op == ">":
            if val > lo + eps or (abs(val - lo) <= eps and lo_inc):
                lo, lo_inc = val, False
        elif op == "<=":
            if val < hi - eps:
                hi, hi_inc = val, True
        elif op == "<":
            if val < hi - eps or (abs(val - hi) <= eps and hi_inc):
                hi, hi_inc = val, False
        elif op == "==":
            if val > lo + eps:
                lo, lo_inc = val, True
            if val < hi - eps:
                hi, hi_inc = val, True
        elif op == "!=":
            neq_vals.append(val)

    if lo > hi + eps:
        return False
    if abs(lo - hi) <= eps:
        if not (lo_inc and hi_inc):
            return False
        for nv in neq_vals:
            if abs(nv - lo) <= eps:
                return False
    return True


def _time_window_minutes(tw: dict[str, Any]) -> tuple[frozenset[int], str | None]:
    """Convert a time window block to a set of active Beijing minutes [0..1439], or report impossibility."""
    if not isinstance(tw, dict):
        return _ALL_DAY_MINS, None
    tp = str(tw.get("type") or "tz_range")
    neg = bool(tw.get("negate", False))

    if tp == "since_open":
        s_raw = _safe_float(tw.get("start_min"), 0.0)
        e_raw = _safe_float(tw.get("end_min"), 30.0)
        if s_raw > e_raw + 1e-9:
            return frozenset(), f"时间窗「{describe_time_window(tw)}」起始分钟({s_raw:g})大于结束分钟({e_raw:g})"
        s_m = _clamp_int(s_raw, 0, lo=0, hi=240)
        e_m = _clamp_int(e_raw, 30, lo=0, hi=240)
        if neg and s_m <= 1 and e_m >= 240:
            return frozenset(), f"时间窗「{describe_time_window(tw)}」对全交易时段取反，永不成立"
        mins: set[int] = set()
        for k in range(s_m, e_m + 1):
            if k <= 120:
                mins.add(570 + k)
            if k >= 120:
                mins.add(780 + (k - 120))
        final_set = (_ALL_DAY_MINS - mins) if neg else frozenset(mins)
        return final_set, None

    if tp == "near_node":
        b_raw = _safe_float(tw.get("before_min"), 5.0)
        a_raw = _safe_float(tw.get("after_min"), 10.0)
        if b_raw < 0 or a_raw < 0:
            return frozenset(), f"时间窗「{describe_time_window(tw)}」偏移分钟不能为负"
        node = str(tw.get("node") or "open")
        if node == "custom":
            hhmm = str(tw.get("custom_time") or "14:00")
        else:
            hhmm = MARKET_NODES.get(node, ("开盘", "09:30"))[1]
        n_m = _parse_hhmm(hhmm)
        b_m = _clamp_int(b_raw, 5, lo=0, hi=180)
        a_m = _clamp_int(a_raw, 10, lo=0, hi=180)
        raw_set = frozenset(range(max(0, n_m - b_m), min(1439, n_m + a_m) + 1))
        final_set = (_ALL_DAY_MINS - raw_set) if neg else raw_set
        if not final_set:
            return frozenset(), f"时间窗「{describe_time_window(tw)}」有效区间为空"
        return final_set, None

    tz_name = str(tw.get("tz") or "Asia/Shanghai")
    shift = 0
    if tz_name not in ("Asia/Shanghai", "Asia/Hong_Kong"):
        try:
            ref_bj = datetime(2026, 6, 1, 12, 0, tzinfo=ZoneInfo("Asia/Shanghai"))
            ref_tz = ref_bj.astimezone(ZoneInfo(tz_name))
            bj_off = ref_bj.utcoffset()
            tz_off = ref_tz.utcoffset()
            if bj_off is not None and tz_off is not None:
                shift = int(round((bj_off - tz_off).total_seconds() / 60.0))
        except Exception:
            shift = 0
    s_m = _parse_hhmm(str(tw.get("start") or "09:30"))
    e_m = _parse_hhmm(str(tw.get("end") or "15:00"))
    if s_m <= e_m:
        local_iter = range(s_m, e_m + 1)
    else:
        local_iter = list(range(s_m, 1440)) + list(range(0, e_m + 1))
    raw_set = frozenset((m + shift) % 1440 for m in local_iter)
    final_set = (_ALL_DAY_MINS - raw_set) if neg else raw_set
    if not final_set:
        return frozenset(), f"时间窗「{describe_time_window(tw)}」覆盖区间为空"
    return final_set, None


def _analyze_spec_time_windows(spec: dict[str, Any]) -> tuple[frozenset[int], list[str]]:
    """Return (effective active Beijing minute set, list of self-contradiction messages)."""
    tws = [w for w in (spec.get("time_windows") or []) if isinstance(w, dict)]
    if not tws:
        return _ALL_DAY_MINS, []

    mode = "ANY" if str(spec.get("time_mode", "ALL")).upper() == "ANY" else "ALL"
    errors: list[str] = []
    sets: list[frozenset[int]] = []

    for w in tws:
        mset, err = _time_window_minutes(w)
        if err:
            errors.append(err)
        sets.append(mset)

    if mode == "ALL":
        eff = _ALL_DAY_MINS
        for s in sets:
            eff = eff & s
        if not eff and not errors and len(tws) >= 2:
            descs = " 且 ".join(describe_time_window(w) for w in tws)
            errors.append(f"多个时间窗（全部满足 AND）无交集，永远无法同时满足：{descs}")
        return eff, errors

    eff_any: set[int] = set()
    for s in sets:
        eff_any.update(s)
    eff = frozenset(eff_any)
    if not eff and not errors:
        errors.append("所有时间窗均无有效时间区间")
    return eff, errors


def _canonical_cond_params(ctype: str, params: dict[str, Any]) -> tuple[tuple[str, Any], ...]:
    p = params or {}
    if ctype == "price_pct":
        fld = _PRICE_FIELD_NORM.get(str(p.get("field") or "change_pct"), str(p.get("field") or "change_pct"))
        return (
            ("field", fld),
            ("op", _norm_op(p.get("op"), False)),
            ("value", round(_safe_float(p.get("value"), 2.0), 6)),
        )
    if ctype == "turnover_anomaly":
        return (
            ("annualize_intraday", bool(p.get("annualize_intraday", True))),
            ("lookback_days", _clamp_int(p.get("lookback_days"), 5, lo=1, hi=250)),
            ("metric", str(p.get("metric") or "ratio")),
            ("op", _norm_op(p.get("op"), False)),
            ("threshold", round(_safe_float(p.get("threshold"), 2.0), 6)),
        )
    if ctype == "intraday_vwap_touch":
        return (
            ("count", _clamp_int(p.get("count"), 2, lo=1, hi=50)),
            ("count_op", _norm_op(p.get("count_op"), False)),
            ("mode", str(p.get("mode") or "touch")),
            ("tolerance_pct", round(_safe_float(p.get("tolerance_pct"), 0.08), 4)),
        )
    if ctype == "boll_signal":
        sig = str(p.get("signal") or "golden_cross")
        sig = _BOLL_SIG_NORM.get(sig, sig)
        return (
            ("k", round(_safe_float(p.get("k"), 2.0), 2)),
            ("n", _clamp_int(p.get("n"), 20, lo=2, hi=200)),
            ("period", str(p.get("period") or "D")),
            ("signal", sig),
        )
    if ctype == "ma_touch_cross":
        ev = str(p.get("event") or "touch")
        ma_n_raw = p.get("ma_n") if p.get("ma_n") is not None else p.get("n")
        base = [
            ("event", ev),
            ("ma_kind", "EMA" if str(p.get("ma_kind", "SMA")).upper() == "EMA" else "SMA"),
            ("ma_n", _clamp_int(ma_n_raw, 20, lo=1, hi=500)),
            ("period", str(p.get("period") or "D")),
        ]
        if ev not in ("above", "below"):
            base.extend([
                ("count", _clamp_int(p.get("count"), 2, lo=1, hi=50)),
                ("count_op", _norm_op(p.get("count_op"), False)),
                ("window_bars", _clamp_int(p.get("window_bars"), 20, lo=1, hi=200)),
            ])
        return tuple(base)
    if ctype == "macd_rsi":
        sig = str(p.get("signal") or "macd_golden")
        sig = _MACD_SIG_NORM.get(sig, sig)
        out = [("period", str(p.get("period") or "D")), ("signal", sig)]
        if sig in ("rsi_overbought", "rsi_oversold", "rsi"):
            default_th = 70.0 if sig == "rsi_overbought" else (30.0 if sig == "rsi_oversold" else 50.0)
            out.append(("threshold", round(_safe_float(p.get("threshold", p.get("value")), default_th), 4)))
            if sig == "rsi":
                out.append(("op", _norm_op(p.get("op"), False)))
        return tuple(out)
    if ctype == "northbound_flow":
        return (
            ("channel", str(p.get("channel") or "north_total")),
            ("metric", str(p.get("metric") or "net_flow_yi")),
            ("op", _norm_op(p.get("op"), False)),
            ("value", round(_safe_float(p.get("value"), 50.0), 4)),
        )
    return tuple(sorted((str(k), str(v)) for k, v in p.items()))


def _extract_cond_literal(node: dict[str, Any], flip_negate: bool = False) -> dict[str, Any]:
    tgt = node.get("target") if isinstance(node.get("target"), dict) else {}
    dom = str(tgt.get("domain") or "stock")
    code = str(tgt.get("code") or "").strip().upper()
    ctype = str(node.get("cond_type") or "price_pct")
    p = node.get("params") if isinstance(node.get("params"), dict) else {}
    neg = bool(node.get("negate", False)) ^ bool(flip_negate)

    if ctype == "northbound_flow":
        ch = str(p.get("channel") or "north_total")
        target_key = ("northbound", ch)
        target_label = {
            "north_total": "北向资金",
            "sh_connect": "沪股通",
            "sz_connect": "深股通",
            "south_total": "南向港股通",
        }.get(ch, ch)
    else:
        target_key = (dom, code)
        t_name = str(tgt.get("name") or "").strip()
        target_label = f"{t_name}({code})" if (t_name and code and t_name != code) else (t_name or code or "当前标的")

    canon_params = _canonical_cond_params(ctype, p)
    sig = (target_key, ctype, canon_params)

    desc_node = dict(node)
    desc_node["negate"] = neg
    desc = describe_cond_node(desc_node)

    num_key: tuple[Any, ...] | None = None
    num_bound: tuple[str, float] | None = None
    dir_key: tuple[Any, ...] | None = None
    dir_val: str | None = None

    if ctype == "price_pct":
        fld = _PRICE_FIELD_NORM.get(str(p.get("field") or "change_pct"), str(p.get("field") or "change_pct"))
        num_key = ("price_pct", target_key, fld)
        num_bound = (_norm_op(p.get("op"), neg), _safe_float(p.get("value"), 2.0))
    elif ctype == "turnover_anomaly":
        days = _clamp_int(p.get("lookback_days"), 5, lo=1, hi=250)
        metric = str(p.get("metric") or "ratio")
        ann = bool(p.get("annualize_intraday", True))
        num_key = ("turnover_anomaly", target_key, days, metric, ann)
        num_bound = (_norm_op(p.get("op"), neg), _safe_float(p.get("threshold"), 2.0))
    elif ctype == "northbound_flow":
        ch = str(p.get("channel") or "north_total")
        metric = str(p.get("metric") or "net_flow_yi")
        num_key = ("northbound_flow", ch, metric)
        num_bound = (_norm_op(p.get("op"), neg), _safe_float(p.get("value"), 50.0))
    elif ctype == "intraday_vwap_touch":
        mode = str(p.get("mode") or "touch")
        tol = round(_safe_float(p.get("tolerance_pct"), 0.08), 4)
        num_key = ("intraday_vwap_touch", target_key, mode, tol)
        num_bound = (_norm_op(p.get("count_op"), neg), float(_clamp_int(p.get("count"), 2, lo=1, hi=50)))
    elif ctype == "macd_rsi":
        per = str(p.get("period") or "D")
        sig_raw = str(p.get("signal") or "macd_golden")
        sig_norm = _MACD_SIG_NORM.get(sig_raw, sig_raw)
        if sig_norm == "rsi_overbought":
            num_key = ("macd_rsi_rsi", target_key, per)
            num_bound = (_norm_op(">=", neg), _safe_float(p.get("threshold"), 70.0))
        elif sig_norm == "rsi_oversold":
            num_key = ("macd_rsi_rsi", target_key, per)
            num_bound = (_norm_op("<=", neg), _safe_float(p.get("threshold"), 30.0))
        elif sig_norm == "rsi":
            num_key = ("macd_rsi_rsi", target_key, per)
            num_bound = (_norm_op(p.get("op"), neg), _safe_float(p.get("threshold", p.get("value")), 50.0))
        elif sig_norm in ("macd_golden", "macd_death") and not neg:
            dir_key = ("macd_cross", target_key, per)
            dir_val = sig_norm
    elif ctype == "boll_signal":
        per = str(p.get("period") or "D")
        n = _clamp_int(p.get("n"), 20, lo=2, hi=200)
        k = round(_safe_float(p.get("k"), 2.0), 2)
        sig_raw = str(p.get("signal") or "golden_cross")
        sig_norm = _BOLL_SIG_NORM.get(sig_raw, sig_raw)
        if not neg:
            dir_key = ("boll_signal", target_key, per, n, k)
            dir_val = sig_norm
    elif ctype == "ma_touch_cross":
        per = str(p.get("period") or "D")
        ma_kind = "EMA" if str(p.get("ma_kind", "SMA")).upper() == "EMA" else "SMA"
        ma_n_raw = p.get("ma_n") if p.get("ma_n") is not None else p.get("n")
        ma_n = _clamp_int(ma_n_raw, 20, lo=1, hi=500)
        ev = str(p.get("event") or "touch")
        if ev in ("above", "below"):
            if not neg:
                dir_key = ("ma_pos", target_key, per, ma_kind, ma_n)
                dir_val = ev
        else:
            win = _clamp_int(p.get("window_bars"), 20, lo=1, hi=200)
            cnt = _clamp_int(p.get("count"), 2, lo=1, hi=50)
            c_op = _norm_op(p.get("count_op"), False)
            num_key = ("ma_touch_cross_cnt", target_key, per, ma_kind, ma_n, ev, win)
            num_bound = (_norm_op(p.get("count_op"), neg), float(cnt))
            if not neg and ev in ("cross_up", "cross_down") and c_op in (">=", ">", "==") and cnt >= 1:
                dir_key = ("ma_cross", target_key, per, ma_kind, ma_n)
                dir_val = ev

    return {
        "negate": neg,
        "target_key": target_key,
        "target_label": target_label,
        "cond_type": ctype,
        "sig": sig,
        "desc": desc,
        "num_key": num_key,
        "num_bound": num_bound,
        "dir_key": dir_key,
        "dir_val": dir_val,
    }


def _are_dir_vals_exclusive(dir_kind: str, val_a: str, val_b: str) -> bool:
    if val_a == val_b:
        return False
    pair = frozenset((val_a, val_b))
    if dir_kind == "boll_signal":
        return pair in _BOLL_EXCLUSIVE_PAIRS
    if dir_kind == "macd_cross":
        return pair == frozenset(("macd_golden", "macd_death"))
    if dir_kind == "ma_pos":
        return pair == frozenset(("above", "below"))
    if dir_kind == "ma_cross":
        return pair == frozenset(("cross_up", "cross_down"))
    return False


def _extract_conjunctive_literals(node: dict[str, Any], flip_negate: bool = False) -> list[dict[str, Any]]:
    """Collect all condition literals that MUST hold when this logic node evaluates to True."""
    if not isinstance(node, dict):
        return []
    if node.get("kind") == "cond":
        return [_extract_cond_literal(node, flip_negate=flip_negate)]
    op = str(node.get("op") or "AND").upper()
    eff_neg = bool(node.get("negate", False)) ^ bool(flip_negate)
    children = [ch for ch in (node.get("children") or []) if isinstance(ch, dict)]
    if op == "AND" and not eff_neg:
        out: list[dict[str, Any]] = []
        for ch in children:
            out.extend(_extract_conjunctive_literals(ch, flip_negate=False))
        return out
    if op == "OR" and eff_neg:
        # De Morgan: NOT(A OR B) == (NOT A) AND (NOT B)
        out = []
        for ch in children:
            out.extend(_extract_conjunctive_literals(ch, flip_negate=True))
        return out
    return []


def _check_conjunction_contradictions(lits: list[dict[str, Any]]) -> list[str]:
    """Find all contradictions among a list of simultaneously-required literals."""
    reasons: list[str] = []
    seen_keys: set[Any] = set()

    # 1. Exact X and NOT X
    by_sig: dict[Any, dict[bool, dict[str, Any]]] = {}
    for lit in lits:
        slot = by_sig.setdefault(lit["sig"], {})
        slot[lit["negate"]] = lit
    for sig, slot in by_sig.items():
        if True in slot and False in slot:
            k = ("not_pair", sig)
            if k not in seen_keys:
                seen_keys.add(k)
                reasons.append(f"条件「{slot[False]['desc']}」与「{slot[True]['desc']}」互为取反，无法同时成立")

    # 2. Mutually impossible numeric bounds on same (target, metric/field)
    by_num: dict[Any, list[dict[str, Any]]] = {}
    for lit in lits:
        if lit["num_key"] is not None and lit["num_bound"] is not None:
            by_num.setdefault(lit["num_key"], []).append(lit)
    for nkey, group_lits in by_num.items():
        if len(group_lits) < 2:
            continue
        bounds = [x["num_bound"] for x in group_lits]
        if not _bounds_satisfiable(bounds):
            # Avoid double-reporting if already reported as exact X vs NOT X on 2 identical-sig items
            if len(group_lits) == 2 and group_lits[0]["sig"] == group_lits[1]["sig"] and group_lits[0]["negate"] != group_lits[1]["negate"]:
                continue
            k = ("num", nkey)
            if k not in seen_keys:
                seen_keys.add(k)
                sample = " 与 ".join(f"「{x['desc']}」" for x in group_lits[:3])
                reasons.append(f"数值区间矛盾：{sample} 无法同时满足")

    # 3. Mutually exclusive directional events
    by_dir: dict[Any, list[dict[str, Any]]] = {}
    for lit in lits:
        if lit["dir_key"] is not None and lit["dir_val"] is not None and not lit["negate"]:
            by_dir.setdefault(lit["dir_key"], []).append(lit)
    for dkey, group_lits in by_dir.items():
        if len(group_lits) < 2:
            continue
        dir_kind = dkey[0]
        for i in range(len(group_lits)):
            for j in range(i + 1, len(group_lits)):
                la, lb = group_lits[i], group_lits[j]
                if _are_dir_vals_exclusive(dir_kind, la["dir_val"], lb["dir_val"]):
                    pair_key = ("dir", dkey, frozenset((la["dir_val"], lb["dir_val"])))
                    if pair_key not in seen_keys:
                        seen_keys.add(pair_key)
                        reasons.append(f"方向信号矛盾：「{la['desc']}」与「{lb['desc']}」互斥")

    return reasons


def _canonical_tree_sig(node: Any) -> Any:
    """Order-insensitive canonical signature of a logic tree for duplicate detection."""
    if not isinstance(node, dict):
        return None
    if node.get("kind") == "cond":
        lit = _extract_cond_literal(node, flip_negate=False)
        return ("cond", lit["negate"], lit["sig"])
    op = str(node.get("op") or "AND").upper()
    neg = bool(node.get("negate", False))
    ch_sigs = sorted(
        (_canonical_tree_sig(ch) for ch in (node.get("children") or []) if isinstance(ch, dict)),
        key=lambda x: repr(x),
    )
    return ("group", op, neg, tuple(ch_sigs))


def _canonical_spec_sig(spec: dict[str, Any]) -> tuple[Any, bool]:
    """Return (canonical signature of time windows + logic, has_any_cond)."""
    tws = [w for w in (spec.get("time_windows") or []) if isinstance(w, dict)]
    tw_sigs = sorted(
        (
            str(w.get("type") or "tz_range"),
            bool(w.get("negate", False)),
            str(w.get("tz") or ""),
            str(w.get("start") or ""),
            str(w.get("end") or ""),
            _clamp_int(w.get("start_min"), 0, lo=0, hi=240) if w.get("type") == "since_open" else 0,
            _clamp_int(w.get("end_min"), 30, lo=0, hi=240) if w.get("type") == "since_open" else 0,
            str(w.get("node") or "") if w.get("type") == "near_node" else "",
            str(w.get("custom_time") or "") if w.get("type") == "near_node" else "",
            _clamp_int(w.get("before_min"), 5, lo=0, hi=180) if w.get("type") == "near_node" else 0,
            _clamp_int(w.get("after_min"), 10, lo=0, hi=180) if w.get("type") == "near_node" else 0,
        )
        for w in tws
    )

    def has_cond(n: Any) -> bool:
        if not isinstance(n, dict):
            return False
        if n.get("kind") == "cond":
            return True
        return any(has_cond(ch) for ch in (n.get("children") or []))

    logic = spec.get("logic") if isinstance(spec.get("logic"), dict) else {}
    tmode = "ANY" if str(spec.get("time_mode", "ALL")).upper() == "ANY" else "ALL"
    return (tmode, tuple(tw_sigs), _canonical_tree_sig(logic)), has_cond(logic)


def detect_rule_conflicts(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Detect self-contradictions, cross-column contradictions, and duplicates across enabled rules.

    Each item is expected to be ``{id, name, enabled, spec}``. Disabled items (``enabled=False``)
    are ignored. Returns a list of conflict descriptors:
    ``[{"severity": "error"|"warn", "kind": "self_contradiction"|"cross_contradiction"|"duplicate",
        "rule_ids": [...], "rule_names": [...], "message": "..."}]``.
    """
    if not isinstance(items, list):
        return []

    conflicts: list[dict[str, Any]] = []
    active_entries: list[dict[str, Any]] = []

    for idx, item in enumerate(items):
        if not isinstance(item, dict):
            continue
        if not bool(item.get("enabled", True)):
            continue
        spec = item.get("spec")
        if not isinstance(spec, dict):
            if isinstance(item.get("logic"), dict):
                spec = item
            else:
                continue

        rid = item.get("id")
        if rid is None:
            rid = f"rule_{idx}"
        rname = str(item.get("name") or spec.get("name") or f"规则 {idx + 1}").strip() or f"规则 {idx + 1}"

        # 1. Time window self-contradictions
        eff_mins, tw_errors = _analyze_spec_time_windows(spec)
        for err in tw_errors:
            conflicts.append({
                "severity": "error",
                "kind": "self_contradiction",
                "rule_ids": [rid],
                "rule_names": [rname],
                "message": f"「{rname}」自相矛盾：{err}",
            })

        # 2. Logic tree self-contradictions (check every conjunctive group & XOR identical children)
        logic = spec.get("logic") if isinstance(spec.get("logic"), dict) else None
        seen_self_msgs: set[str] = set()

        def walk_self(node: dict[str, Any], already_checked_parent: bool = False) -> None:
            if not isinstance(node, dict) or node.get("kind") != "group":
                return
            op = str(node.get("op") or "AND").upper()
            neg = bool(node.get("negate", False))
            children = [ch for ch in (node.get("children") or []) if isinstance(ch, dict)]

            is_conjunctive = (op == "AND" and not neg) or (op == "OR" and neg)
            if is_conjunctive and not already_checked_parent:
                lits = _extract_conjunctive_literals(node, flip_negate=False)
                for reason in _check_conjunction_contradictions(lits):
                    if reason not in seen_self_msgs:
                        seen_self_msgs.add(reason)
                        conflicts.append({
                            "severity": "error",
                            "kind": "self_contradiction",
                            "rule_ids": [rid],
                            "rule_names": [rname],
                            "message": f"「{rname}」内部条件矛盾：{reason}",
                        })
            elif op == "XOR" and not neg and len(children) == 2:
                if _canonical_tree_sig(children[0]) == _canonical_tree_sig(children[1]):
                    reason = "异或(XOR)组中两个子条件完全相同，永远不成立"
                    if reason not in seen_self_msgs:
                        seen_self_msgs.add(reason)
                        conflicts.append({
                            "severity": "error",
                            "kind": "self_contradiction",
                            "rule_ids": [rid],
                            "rule_names": [rname],
                            "message": f"「{rname}」内部条件矛盾：{reason}",
                        })

            for ch in children:
                if ch.get("kind") == "group":
                    ch_op = str(ch.get("op") or "AND").upper()
                    ch_neg = bool(ch.get("negate", False))
                    # Positive AND inside positive AND was already flattened into parent check
                    ch_flattened = is_conjunctive and ((op == "AND" and not neg and ch_op == "AND" and not ch_neg) or (op == "OR" and neg and ch_op == "OR" and not ch_neg))
                    walk_self(ch, already_checked_parent=ch_flattened)

        if logic is not None:
            walk_self(logic, already_checked_parent=False)
            root_lits = _extract_conjunctive_literals(logic, flip_negate=False)
        else:
            root_lits = []

        spec_sig, has_cond = _canonical_spec_sig(spec)
        active_entries.append({
            "id": rid,
            "name": rname,
            "eff_mins": eff_mins,
            "root_lits": root_lits,
            "spec_sig": spec_sig,
            "has_cond": has_cond,
        })

    # 3. Cross-column contradictions & duplicate detection among enabled entries
    for i in range(len(active_entries)):
        ea = active_entries[i]
        for j in range(i + 1, len(active_entries)):
            eb = active_entries[j]

            # 3a. Duplicate check (identical name or identical logic signature)
            same_name = bool(ea["name"] and ea["name"] == eb["name"])
            same_logic = bool(ea["has_cond"] and eb["has_cond"] and ea["spec_sig"] == eb["spec_sig"])
            if same_name or same_logic:
                if same_name and same_logic:
                    dup_msg = f"规则「{ea['name']}」存在重复列（名称与积木条件完全相同），建议关闭或删除其中一列"
                elif same_logic:
                    dup_msg = f"规则「{ea['name']}」与「{eb['name']}」的积木条件完全重复，建议关闭或合并其中一列"
                else:
                    dup_msg = f"规则「{ea['name']}」存在同名重复列，建议修改名称以区分"
                conflicts.append({
                    "severity": "warn",
                    "kind": "duplicate",
                    "rule_ids": [ea["id"], eb["id"]],
                    "rule_names": [ea["name"], eb["name"]],
                    "message": dup_msg,
                })

            # 3b. Cross-column contradictions only if time windows overlap
            if not (ea["eff_mins"] & eb["eff_mins"]):
                continue

            lits_a = ea["root_lits"]
            lits_b = eb["root_lits"]
            if not lits_a or not lits_b:
                continue

            pair_seen: set[Any] = set()

            # Check exact X vs NOT X across A and B
            for la in lits_a:
                for lb in lits_b:
                    if la["sig"] == lb["sig"] and la["negate"] != lb["negate"]:
                        k = ("cross_not", la["sig"])
                        if k not in pair_seen:
                            pair_seen.add(k)
                            conflicts.append({
                                "severity": "error",
                                "kind": "cross_contradiction",
                                "rule_ids": [ea["id"], eb["id"]],
                                "rule_names": [ea["name"], eb["name"]],
                                "message": f"「{ea['name']}」与「{eb['name']}」冲突：同标的「{la['desc']}」与「{lb['desc']}」互为取反",
                            })

            # Check disjoint numeric bounds across A and B (only when each side alone is satisfiable)
            num_a: dict[Any, list[dict[str, Any]]] = {}
            num_b: dict[Any, list[dict[str, Any]]] = {}
            for la in lits_a:
                if la["num_key"] is not None and la["num_bound"] is not None:
                    num_a.setdefault(la["num_key"], []).append(la)
            for lb in lits_b:
                if lb["num_key"] is not None and lb["num_bound"] is not None:
                    num_b.setdefault(lb["num_key"], []).append(lb)

            for nkey in num_a.keys() & num_b.keys():
                ba = [x["num_bound"] for x in num_a[nkey]]
                bb = [x["num_bound"] for x in num_b[nkey]]
                if _bounds_satisfiable(ba) and _bounds_satisfiable(bb) and not _bounds_satisfiable(ba + bb):
                    # Skip if already reported as exact X vs NOT X
                    if (
                        len(num_a[nkey]) == 1
                        and len(num_b[nkey]) == 1
                        and num_a[nkey][0]["sig"] == num_b[nkey][0]["sig"]
                        and num_a[nkey][0]["negate"] != num_b[nkey][0]["negate"]
                    ):
                        continue
                    k = ("cross_num", nkey)
                    if k not in pair_seen:
                        pair_seen.add(k)
                        la0 = num_a[nkey][0]
                        lb0 = num_b[nkey][0]
                        conflicts.append({
                            "severity": "error",
                            "kind": "cross_contradiction",
                            "rule_ids": [ea["id"], eb["id"]],
                            "rule_names": [ea["name"], eb["name"]],
                            "message": f"「{ea['name']}」与「{eb['name']}」数值区间冲突：「{la0['desc']}」与「{lb0['desc']}」在重叠时段内互斥",
                        })

            # Check mutually exclusive directional signals across A and B
            dir_a: dict[Any, list[dict[str, Any]]] = {}
            dir_b: dict[Any, list[dict[str, Any]]] = {}
            for la in lits_a:
                if la["dir_key"] is not None and la["dir_val"] is not None and not la["negate"]:
                    dir_a.setdefault(la["dir_key"], []).append(la)
            for lb in lits_b:
                if lb["dir_key"] is not None and lb["dir_val"] is not None and not lb["negate"]:
                    dir_b.setdefault(lb["dir_key"], []).append(lb)

            for dkey in dir_a.keys() & dir_b.keys():
                dir_kind = dkey[0]
                for la in dir_a[dkey]:
                    for lb in dir_b[dkey]:
                        if _are_dir_vals_exclusive(dir_kind, la["dir_val"], lb["dir_val"]):
                            k = ("cross_dir", dkey, frozenset((la["dir_val"], lb["dir_val"])))
                            if k not in pair_seen:
                                pair_seen.add(k)
                                conflicts.append({
                                    "severity": "error",
                                    "kind": "cross_contradiction",
                                    "rule_ids": [ea["id"], eb["id"]],
                                    "rule_names": [ea["name"], eb["name"]],
                                    "message": f"「{ea['name']}」与「{eb['name']}」方向信号冲突：「{la['desc']}」与「{lb['desc']}」互斥",
                                })

    return conflicts


class CustomAlertManager:
    """Thread-safe manager for both simple and Scratch block-tree alerts with replay isolation."""

    def __init__(self, store: TickStore):
        self.store = store
        self._lock = threading.RLock()
        self.rules: list[dict[str, Any]] = self.store.load_custom_alerts()
        self._edge_state: dict[int, dict[str, Any]] = {}
        self._replay_paused: set[int] = set()

    def list_rules(self) -> list[dict[str, Any]]:
        with self._lock:
            out = []
            for r in self.rules:
                item = dict(r)
                item["text"] = describe_rule(r)
                item["replay_paused"] = r["id"] in self._replay_paused
                out.append(item)
            return out

    def reset_runtime(self) -> None:
        """Reset edge states & replay-only pauses (called on replay seek / restart)."""
        with self._lock:
            self._edge_state.clear()
            self._replay_paused.clear()

    def upsert(self, payload: dict[str, Any], default_name: str = "") -> dict[str, Any]:
        is_blocks = payload.get("rule_type") == "blocks" or isinstance(payload.get("spec"), dict)
        with self._lock:
            rid = payload.get("id")
            cur = next((r for r in self.rules if r["id"] == rid), None) if rid else None

            if is_blocks:
                spec = clean_block_spec(payload.get("spec"))
                codes = sorted(extract_spec_codes(spec))
                primary_code = str(payload.get("code") or (codes[0] if codes else "MULTI")).strip()
                rule_name = str(payload.get("name") or spec.get("name") or (cur["name"] if cur else "自定义积木报警"))[:60]
                spec["name"] = rule_name
                mode = "every" if payload.get("mode") == "every" else "once"
                enabled = bool(payload.get("enabled", True))
                note = str(payload.get("note") or "")[:200]
                rule: dict[str, Any] = {
                    "id": cur["id"] if cur else None,
                    "rule_type": "blocks",
                    "code": primary_code,
                    "name": rule_name,
                    "left": {"src": "price"},
                    "op": "gt",
                    "right": {"src": "value", "value": 0.0},
                    "period": "D",
                    "mode": mode,
                    "enabled": enabled,
                    "note": note,
                    "spec": spec,
                    "fire_count": cur["fire_count"] if cur else 0,
                    "last_fired_at": cur["last_fired_at"] if cur else None,
                    "created_at": cur["created_at"] if cur else time.time(),
                }
            else:
                code = str(payload.get("code") or "").strip().upper()
                left = clean_side(payload.get("left"), LEFT_SRCS)
                right = clean_side(payload.get("right"), RIGHT_SRCS)
                op = str(payload.get("op") or "")
                if not code or left is None or right is None or op not in OPS:
                    raise ValueError("提醒条件不完整")
                if left["src"] == "pct" and right["src"] != "value":
                    raise ValueError("涨跌幅只能和固定数值比较")
                period = str(payload.get("period") or "D")
                if period not in VALID_PERIODS:
                    period = "D"
                mode = "every" if payload.get("mode") == "every" else "once"
                enabled = bool(payload.get("enabled", True))
                note = str(payload.get("note") or "")[:200]
                rule = {
                    "id": cur["id"] if cur else None,
                    "rule_type": "simple",
                    "code": code,
                    "name": str(payload.get("name") or (cur["name"] if cur else default_name) or code)[:40],
                    "left": left,
                    "op": op,
                    "right": right,
                    "period": period,
                    "mode": mode,
                    "enabled": enabled,
                    "note": note,
                    "fire_count": cur["fire_count"] if cur else 0,
                    "last_fired_at": cur["last_fired_at"] if cur else None,
                    "created_at": cur["created_at"] if cur else time.time(),
                }

            saved = self.store.upsert_custom_alert(rule)
            if cur is not None:
                idx = self.rules.index(cur)
                self.rules[idx] = saved
            else:
                self.rules.append(saved)
            self._edge_state.pop(saved["id"], None)
            self._replay_paused.discard(saved["id"])
            out = dict(saved)
            out["text"] = describe_rule(saved)
            out["replay_paused"] = False
            return out

    def toggle_enabled(self, rule_id: int, enabled: bool) -> dict[str, Any] | None:
        with self._lock:
            cur = next((r for r in self.rules if r["id"] == rule_id), None)
            if cur is None:
                return None
            cur["enabled"] = bool(enabled)
            saved = self.store.upsert_custom_alert(cur)
            idx = self.rules.index(cur)
            self.rules[idx] = saved
            self._edge_state.pop(rule_id, None)
            self._replay_paused.discard(rule_id)
            out = dict(saved)
            out["text"] = describe_rule(saved)
            out["replay_paused"] = False
            return out

    def delete(self, rule_id: int) -> bool:
        with self._lock:
            ok = self.store.delete_custom_alert(rule_id)
            self.rules = [r for r in self.rules if r["id"] != rule_id]
            self._edge_state.pop(rule_id, None)
            self._replay_paused.discard(rule_id)
            return ok

    def evaluate_tick(
        self,
        tick: Tick,
        closes_getter,
        is_replay: bool = False,
        wall_now: float | None = None,
        ctx_provider: Callable[[dict[str, Any], str], dict[str, Any]] | None = None,
    ) -> list[dict[str, Any]]:
        """Evaluate all active simple & block rules triggered by this tick."""
        now = wall_now if wall_now is not None else time.time()
        default_cd = COOLDOWN_REPLAY if is_replay else COOLDOWN_LIVE
        triggered: list[dict[str, Any]] = []

        with self._lock:
            simple_candidates = [
                r for r in self.rules
                if r["enabled"]
                and r.get("rule_type") != "blocks"
                and not isinstance(r.get("spec"), dict)
                and r["code"] == tick.code
                and r["id"] not in self._replay_paused
            ]
            block_candidates = [
                r for r in self.rules
                if r["enabled"]
                and isinstance(r.get("spec"), dict)
                and r["id"] not in self._replay_paused
            ] if ctx_provider is not None else []

        # 1. Legacy simple composable rules
        for r in simple_candidates:
            closes = closes_getter(r["code"], r["period"]) if needs_bars(r) else None
            lv = side_value(r["left"], tick, closes)
            rv = side_value(r["right"], tick, closes)
            if lv is None or rv is None:
                continue

            with self._lock:
                st = self._edge_state.setdefault(r["id"], {})
                hit = check_edge(r["op"], lv - rv, st)
                if not hit:
                    continue
                if now - float(st.get("fired_at") or 0.0) < default_cd:
                    continue
                st["fired_at"] = now
                self._record_fire(r, is_replay, now)

                desc = describe_rule(r)
                msg = f"{desc}（现价 {tick.latest:.2f}）"
                if r.get("note"):
                    msg += f" · {r['note']}"
                triggered.append({
                    "rule_id": r["id"],
                    "code": tick.code,
                    "name": tick.name,
                    "kind": "条件提醒",
                    "level": "HIGH",
                    "message": msg,
                    "price": tick.latest,
                    "change_pct": tick.change_pct,
                })

        # 2. Scratch Block-Tree rules (evaluate on relevant tick or throttled cross-asset check)
        if block_candidates and ctx_provider is not None:
            for r in block_candidates:
                spec = r["spec"]
                spec_codes = extract_spec_codes(spec)
                # Fast-path: check immediately if tick.code is referenced, OR every 1.2s for composite/sector/concept rules
                with self._lock:
                    st = self._edge_state.setdefault(r["id"], {})
                    last_chk = float(st.get("last_chk") or 0.0)
                    relevant = (tick.code in spec_codes) or any(
                        c.startswith(("SEC:", "CON:", "NT:", "NB:")) or c.endswith((".TI", ".CFE", ".SHF"))
                        for c in spec_codes
                    )
                    if not relevant and (now - last_chk) < 2.0:
                        continue
                    if (now - last_chk) < (0.35 if is_replay else 0.8):
                        continue
                    st["last_chk"] = now

                res = evaluate_block_spec(spec, tick.ts, tick.trade_date, ctx_provider)
                matched = res["matched"]

                with self._lock:
                    st = self._edge_state.setdefault(r["id"], {})
                    was_true = bool(st.get("was_true", False))
                    st["was_true"] = matched
                    if not (matched and not was_true):
                        continue
                    acts = spec.get("actions") or {}
                    rule_cd = COOLDOWN_REPLAY if is_replay else float(acts.get("cooldown_sec") or COOLDOWN_LIVE)
                    if now - float(st.get("fired_at") or 0.0) < rule_cd:
                        continue
                    st["fired_at"] = now
                    self._record_fire(r, is_replay, now)

                    msg = f"【{r['name']}】{res['summary']}"
                    if r.get("note"):
                        msg += f" · {r['note']}"
                    triggered.append({
                        "rule_id": r["id"],
                        "code": r["code"] if r["code"] != "MULTI" else tick.code,
                        "name": r["name"],
                        "kind": "积木策略提醒",
                        "level": "CRITICAL" if acts.get("urgent") else "HIGH",
                        "message": msg,
                        "price": tick.latest,
                        "change_pct": tick.change_pct,
                    })

        return triggered

    def _record_fire(self, r: dict[str, Any], is_replay: bool, now: float) -> None:
        if r["mode"] == "once":
            if is_replay:
                self._replay_paused.add(r["id"])
            else:
                r["enabled"] = False
                r["fire_count"] = r.get("fire_count", 0) + 1
                r["last_fired_at"] = now
                self.store.upsert_custom_alert(r)
        elif not is_replay:
            r["fire_count"] = r.get("fire_count", 0) + 1
            r["last_fired_at"] = now
            self.store.upsert_custom_alert(r)
