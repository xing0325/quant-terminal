"""Quant Lab Backtesting Engine (Layout 05 · 量化实验室).

Runs real bar-by-bar backtests on iFinD historical K-lines with Pine-like script parameter parsing,
producing entry/exit signals, indicator overlays, equity & drawdown curves, performance metrics, and trade list.
"""

from __future__ import annotations

import math
import re
from typing import Any

from . import indicators as ind

STRATEGY_PRESETS: dict[str, dict[str, Any]] = {
    "supertrend": {
        "id": "supertrend",
        "name": "Supertrend 趋势追踪策略",
        "code": """//@version=6
strategy("Supertrend Strategy", overlay=true, default_qty_type=strategy.percent_of_equity, default_qty_value=95)

atrPeriod = input(10, "ATR Length")
factor = input.float(3.0, "Factor", step = 0.1)

[supertrend, direction] = ta.supertrend(factor, atrPeriod)

if ta.change(direction) < 0
    strategy.entry("Long Entry", strategy.long)

if ta.change(direction) > 0
    strategy.close("Long Entry", comment="Trend Flip Exit")
""",
    },
    "ma_cross": {
        "id": "ma_cross",
        "name": "双均线 MA 金叉波段策略",
        "code": """//@version=6
strategy("Dual MA Swing", overlay=true, default_qty_type=strategy.percent_of_equity, default_qty_value=95)

fastLen = input(5, "Fast MA")
slowLen = input(20, "Slow MA")

fastMA = ta.sma(close, fastLen)
slowMA = ta.sma(close, slowLen)

if ta.crossover(fastMA, slowMA)
    strategy.entry("MA Golden Cross", strategy.long)

if ta.crossunder(fastMA, slowMA)
    strategy.close("MA Golden Cross", comment="MA Death Cross")
""",
    },
    "boll_swing": {
        "id": "boll_swing",
        "name": "布林带超卖回归与上轨止盈",
        "code": """//@version=6
strategy("Bollinger Swing", overlay=true, default_qty_type=strategy.percent_of_equity, default_qty_value=95)

length = input(20, "BB Length")
mult = input.float(2.0, "StdDev Multiplier", step = 0.1)

[middle, upper, lower] = ta.bb(close, length, mult)

if ta.crossover(close, lower)
    strategy.entry("BB Lower Rebound", strategy.long)

if ta.crossunder(close, upper) or ta.crossunder(close, middle)
    strategy.close("BB Lower Rebound", comment="BB Target Exit")
""",
    },
    "macd_rsi": {
        "id": "macd_rsi",
        "name": "MACD + RSI 动量共振策略",
        "code": """//@version=6
strategy("MACD + RSI Resonance", overlay=false, default_qty_type=strategy.percent_of_equity, default_qty_value=95)

fastLen = input(12, "MACD Fast")
slowLen = input(26, "MACD Slow")
rsiLen = input(14, "RSI Length")

[dif, dea, hist] = ta.macd(close, fastLen, slowLen, 9)
r = ta.rsi(close, rsiLen)

if ta.crossover(dif, dea) and r < 68
    strategy.entry("Momentum Long", strategy.long)

if ta.crossunder(dif, dea) or r > 78
    strategy.close("Momentum Long", comment="Momentum Exit")
""",
    },
}


def _parse_input_num(script: str, var_name: str, default: float) -> float:
    m = re.search(rf"\b{re.escape(var_name)}\s*=\s*input(?:\.float|\.int)?\(\s*([0-9]+(?:\.[0-9]+)?)", script)
    if m:
        try:
            return float(m.group(1))
        except ValueError:
            pass
    return default


def run_backtest(
    bars: list[dict[str, Any]],
    strategy_id: str = "supertrend",
    script_code: str = "",
    initial_capital: float = 1_000_000.0,
    commission_rate: float = 0.0003,
) -> dict[str, Any]:
    """Execute strategy on OHLCV bars and return TradingView Strategy Tester compatible payload."""
    preset = STRATEGY_PRESETS.get(strategy_id) or STRATEGY_PRESETS["supertrend"]
    code_txt = script_code.strip() or preset["code"]

    # Auto-detect strategy family from script if user edited it
    sid = strategy_id
    if "supertrend" in code_txt.lower():
        sid = "supertrend"
    elif "ta.bb" in code_txt.lower():
        sid = "boll_swing"
    elif "ta.macd" in code_txt.lower():
        sid = "macd_rsi"
    elif "fastma" in code_txt.lower() or "ta.sma" in code_txt.lower():
        sid = "ma_cross"

    if len(bars) < 5:
        return {
            "strategy_id": sid,
            "strategy_name": preset["name"],
            "script": code_txt,
            "signals": [],
            "overlays": [],
            "equity_curve": [],
            "metrics": {
                "net_profit": 0.0,
                "net_profit_pct": 0.0,
                "total_trades": 0,
                "win_rate": 0.0,
                "profit_factor": 0.0,
                "sharpe_ratio": 0.0,
                "max_drawdown": 0.0,
                "max_drawdown_pct": 0.0,
                "avg_trade_pct": 0.0,
                "avg_bars": 0,
            },
            "trades": [],
        }

    closes = [float(b["close"]) for b in bars]
    times = [str(b["time"]) for b in bars]
    n = len(bars)

    buy_flags = [False] * n
    sell_flags = [False] * n
    overlays: list[dict[str, Any]] = []

    if sid == "supertrend":
        atr_p = max(2, min(100, int(_parse_input_num(code_txt, "atrPeriod", 10))))
        fac = max(0.5, min(10.0, _parse_input_num(code_txt, "factor", 3.0)))
        st_line, dirs = ind.supertrend(bars, atr_period=atr_p, factor=fac)
        allow_short = 'strategy.short' in code_txt
        for i in range(1, n):
            if dirs[i] < dirs[i - 1]:
                buy_flags[i] = True
            elif dirs[i] > dirs[i - 1]:
                sell_flags[i] = True
        overlays.append({
            "name": f"Supertrend({atr_p}, {fac:g})",
            "color": "#089981",
            "data": [{"time": times[i], "value": round(st_line[i], 3), "dir": dirs[i]} for i in range(n) if st_line[i] is not None],
        })
        _ = allow_short

    elif sid == "ma_cross":
        fast_n = max(2, min(120, int(_parse_input_num(code_txt, "fastLen", 5))))
        slow_n = max(fast_n + 1, min(250, int(_parse_input_num(code_txt, "slowLen", 20))))
        f_arr = ind.sma(closes, fast_n)
        s_arr = ind.sma(closes, slow_n)
        for i in range(1, n):
            if f_arr[i - 1] is not None and s_arr[i - 1] is not None and f_arr[i] is not None and s_arr[i] is not None:
                if f_arr[i - 1] <= s_arr[i - 1] and f_arr[i] > s_arr[i]:
                    buy_flags[i] = True
                elif f_arr[i - 1] >= s_arr[i - 1] and f_arr[i] < s_arr[i]:
                    sell_flags[i] = True
        overlays.append({
            "name": f"MA({fast_n})",
            "color": "#f7b731",
            "data": [{"time": times[i], "value": round(f_arr[i], 3)} for i in range(n) if f_arr[i] is not None],
        })
        overlays.append({
            "name": f"MA({slow_n})",
            "color": "#2962ff",
            "data": [{"time": times[i], "value": round(s_arr[i], 3)} for i in range(n) if s_arr[i] is not None],
        })

    elif sid == "boll_swing":
        bb_n = max(5, min(100, int(_parse_input_num(code_txt, "length", 20))))
        bb_k = max(0.5, min(5.0, _parse_input_num(code_txt, "mult", 2.0)))
        up_a, mid_a, dn_a = ind.boll(closes, bb_n, bb_k)
        for i in range(1, n):
            if dn_a[i - 1] is not None and dn_a[i] is not None and up_a[i] is not None:
                if closes[i - 1] <= dn_a[i - 1] * 1.008 and closes[i] > dn_a[i]:
                    buy_flags[i] = True
                elif closes[i] >= up_a[i] * 0.995 or (closes[i - 1] >= mid_a[i - 1] and closes[i] < mid_a[i] * 0.985):
                    sell_flags[i] = True
        overlays.append({
            "name": f"BB Upper({bb_n},{bb_k:g})",
            "color": "#2962ff",
            "data": [{"time": times[i], "value": round(up_a[i], 3)} for i in range(n) if up_a[i] is not None],
        })
        overlays.append({
            "name": f"BB Lower({bb_n},{bb_k:g})",
            "color": "#26a69a",
            "data": [{"time": times[i], "value": round(dn_a[i], 3)} for i in range(n) if dn_a[i] is not None],
        })

    else:  # macd_rsi
        fast_n = max(2, min(60, int(_parse_input_num(code_txt, "fastLen", 12))))
        slow_n = max(fast_n + 2, min(120, int(_parse_input_num(code_txt, "slowLen", 26))))
        rsi_n = max(4, min(60, int(_parse_input_num(code_txt, "rsiLen", 14))))
        dif_a, dea_a, _ = ind.macd(closes, fast_n, slow_n, 9)
        rsi_a = ind.rsi(closes, rsi_n)
        for i in range(1, n):
            rv = rsi_a[i] if rsi_a[i] is not None else 50.0
            if dif_a[i - 1] is not None and dea_a[i - 1] is not None and dif_a[i] is not None and dea_a[i] is not None:
                if dif_a[i - 1] <= dea_a[i - 1] and dif_a[i] > dea_a[i] and rv < 68:
                    buy_flags[i] = True
                elif (dif_a[i - 1] >= dea_a[i - 1] and dif_a[i] < dea_a[i]) or rv > 78:
                    sell_flags[i] = True

    # Simulate portfolio execution (95% position sizing, A-share long-only + optional close)
    cash = initial_capital
    shares = 0.0
    entry_price = 0.0
    entry_idx = 0
    entry_time = ""
    peak_in_trade = 0.0
    trough_in_trade = 0.0

    signals: list[dict[str, Any]] = []
    trades: list[dict[str, Any]] = []
    equity_curve: list[dict[str, Any]] = []
    peak_eq = initial_capital
    max_dd = 0.0
    max_dd_pct = 0.0
    base_close = closes[0] if closes[0] > 0 else 1.0
    daily_rets: list[float] = []
    prev_eq = initial_capital
    trade_no = 0

    for i in range(n):
        px = closes[i]
        hi = float(bars[i]["high"])
        lo = float(bars[i]["low"])

        if shares > 0:
            peak_in_trade = max(peak_in_trade, hi)
            trough_in_trade = min(trough_in_trade, lo)

        if shares == 0 and buy_flags[i] and i < n - 1:
            alloc = cash * 0.95
            qty = math.floor((alloc / (px * (1.0 + commission_rate))) / 100.0) * 100.0
            if qty <= 0:
                qty = round(alloc / (px * (1.0 + commission_rate)), 2)
            if qty > 0:
                cost = qty * px * (1.0 + commission_rate)
                cash -= cost
                shares = qty
                entry_price = px
                entry_idx = i
                entry_time = times[i]
                peak_in_trade = hi
                trough_in_trade = lo
                signals.append({
                    "time": times[i],
                    "bar_idx": i,
                    "type": "buy",
                    "price": round(px, 2),
                    "label": "买入",
                })

        elif shares > 0 and (sell_flags[i] or i == n - 1):
            proceeds = shares * px * (1.0 - commission_rate)
            gross_cost = shares * entry_price
            pnl = proceeds - gross_cost
            pnl_pct = (px / entry_price - 1.0) * 100.0
            runup_pct = (peak_in_trade / entry_price - 1.0) * 100.0
            dd_in_trade_pct = (trough_in_trade / entry_price - 1.0) * 100.0
            cash += proceeds
            trade_no += 1
            is_open_end = (i == n - 1 and not sell_flags[i])
            signals.append({
                "time": times[i],
                "bar_idx": i,
                "type": "sell",
                "price": round(px, 2),
                "label": "持仓结算" if is_open_end else "卖出",
            })
            trades.append({
                "id": trade_no,
                "entry_time": entry_time,
                "exit_time": times[i],
                "side": "多头 (Long)",
                "signal": "持仓浮盈结算" if is_open_end else "信号平仓",
                "entry_price": round(entry_price, 2),
                "exit_price": round(px, 2),
                "shares": int(shares) if shares >= 100 else round(shares, 2),
                "pnl": round(pnl, 2),
                "pnl_pct": round(pnl_pct, 2),
                "cum_pnl": round((cash - initial_capital), 2),
                "cum_pnl_pct": round((cash / initial_capital - 1.0) * 100.0, 2),
                "runup_pct": round(max(0.0, runup_pct), 2),
                "drawdown_pct": round(min(0.0, dd_in_trade_pct), 2),
                "bars": max(1, i - entry_idx),
            })
            shares = 0.0

        eq = cash + shares * px
        peak_eq = max(peak_eq, eq)
        dd = peak_eq - eq
        dd_p = (dd / peak_eq * 100.0) if peak_eq > 0 else 0.0
        max_dd = max(max_dd, dd)
        max_dd_pct = max(max_dd_pct, dd_p)
        if i > 0 and prev_eq > 0:
            daily_rets.append(eq / prev_eq - 1.0)
        prev_eq = eq

        equity_curve.append({
            "time": times[i],
            "equity": round(eq, 2),
            "pct": round((eq / initial_capital - 1.0) * 100.0, 2),
            "benchmark_pct": round((px / base_close - 1.0) * 100.0, 2),
            "drawdown_pct": round(-dd_p, 2),
        })

    final_eq = equity_curve[-1]["equity"] if equity_curve else initial_capital
    net_profit = final_eq - initial_capital
    net_profit_pct = (final_eq / initial_capital - 1.0) * 100.0

    wins = [t for t in trades if t["pnl"] > 0]
    losses = [t for t in trades if t["pnl"] <= 0]
    gross_win = sum(t["pnl"] for t in wins)
    gross_loss = abs(sum(t["pnl"] for t in losses))
    pf = (gross_win / gross_loss) if gross_loss > 1e-6 else (9.99 if gross_win > 0 else 0.0)

    if len(daily_rets) >= 3:
        mean_r = sum(daily_rets) / len(daily_rets)
        var_r = sum((r - mean_r) ** 2 for r in daily_rets) / (len(daily_rets) - 1)
        sd_r = math.sqrt(var_r)
        sharpe = (mean_r / sd_r * math.sqrt(242.0)) if sd_r > 1e-9 else 0.0
    else:
        sharpe = 0.0

    return {
        "strategy_id": sid,
        "strategy_name": STRATEGY_PRESETS.get(sid, preset)["name"],
        "presets": [{"id": k, "name": v["name"], "code": v["code"]} for k, v in STRATEGY_PRESETS.items()],
        "script": code_txt,
        "initial_capital": initial_capital,
        "signals": signals,
        "overlays": overlays,
        "equity_curve": equity_curve,
        "metrics": {
            "net_profit": round(net_profit, 2),
            "net_profit_pct": round(net_profit_pct, 2),
            "total_trades": len(trades),
            "win_rate": round(len(wins) / len(trades) * 100.0, 2) if trades else 0.0,
            "profit_factor": round(pf, 2),
            "sharpe_ratio": round(sharpe, 2),
            "max_drawdown": round(max_dd, 2),
            "max_drawdown_pct": round(max_dd_pct, 2),
            "avg_trade_pct": round(sum(t["pnl_pct"] for t in trades) / len(trades), 2) if trades else 0.0,
            "avg_bars": round(sum(t["bars"] for t in trades) / len(trades), 1) if trades else 0,
        },
        "trades": list(reversed(trades)),
    }
