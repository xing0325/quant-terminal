"""Real-time analytics & rule-based alert engine centered on MA5, BOLL(20,2), Volume Surge & Watch Notes."""

from __future__ import annotations

import itertools
from collections import deque
from dataclasses import dataclass, field
from typing import Any

from .indicators import (
    compute_intraday_vol_ratio,
    compute_series_indicators,
    merge_live_daily_bar,
)
from .models import Bar1m, Tick

_ALERT_SEQ = itertools.count(1)


@dataclass
class AlertRecord:
    id: int
    ts: str
    code: str
    name: str
    level: str          # "HIGH" | "WARN" | "INFO"
    kind: str           # "MA5触及" | "站上MA5" | "跌破MA5" | "布林上轨" | "布林下轨" | "放量异动" | "急拉" | "急跌" | "备忘提醒"
    message: str
    price: float
    change_pct: float
    ack: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "ts": self.ts,
            "time": self.ts.split(" ")[-1] if " " in self.ts else self.ts,
            "code": self.code,
            "name": self.name,
            "level": self.level,
            "kind": self.kind,
            "message": self.message,
            "price": round(self.price, 3),
            "change_pct": round(self.change_pct, 2),
            "ack": self.ack,
        }


@dataclass
class SymbolState:
    code: str
    name: str
    last_tick: Tick | None = None
    prev_price: float = 0.0
    flash_dir: int = 0
    flash_until: float = 0.0
    tick_count: int = 0
    price_history: deque[tuple[float, float]] = field(default_factory=lambda: deque(maxlen=400))
    intraday_curve: list[dict[str, Any]] = field(default_factory=list)
    vol_window: deque[float] = field(default_factory=lambda: deque(maxlen=40))
    bars_1m: list[Bar1m] = field(default_factory=list)
    outer_vol: float = 0.0
    inner_vol: float = 0.0
    recent_trades: deque[dict[str, Any]] = field(default_factory=lambda: deque(maxlen=48))
    price_volume: dict[float, list[float]] = field(default_factory=dict)  # price -> [total_vol, buy_vol, sell_vol]
    # Historical daily bars (< current trade_date) for live dynamic MA5 / BOLL
    hist_daily: list[dict[str, Any]] = field(default_factory=list)
    daily_tech: dict[str, Any] = field(default_factory=dict)
    prev_above_ma5: bool | None = None
    last_alert_ts: dict[str, float] = field(default_factory=dict)

    def to_summary(self, fundamental: dict[str, Any] | None = None, note: dict[str, Any] | None = None) -> dict[str, Any]:
        t = self.last_tick
        if t is None:
            # Fallback to last historical daily bar if no tick yet (e.g., 000688.SH)
            if self.hist_daily:
                b = self.hist_daily[-1]
                return {
                    "code": self.code,
                    "name": self.name,
                    "ready": True,
                    "latest": b["close"],
                    "open": b["open"],
                    "high": b["high"],
                    "low": b["low"],
                    "pre_close": b["close"] / (1 + b.get("change_pct", 0) / 100.0) if b.get("change_pct") else b["close"],
                    "change": 0.0,
                    "change_pct": round(b.get("change_pct", 0.0), 2),
                    "amplitude_pct": round((b["high"] - b["low"]) / max(b["open"], 1e-6) * 100.0, 2),
                    "vwap": b["close"],
                    "volume": b["volume"],
                    "amount": b["amount"],
                    "delta_vol": 0.0,
                    "delta_amt": 0.0,
                    "imbalance": 0.0,
                    "spread": 0.0,
                    "bids": [],
                    "asks": [],
                    "outer_vol": 0.0,
                    "inner_vol": 0.0,
                    "recent_trades": [],
                    "minute_trades": [],
                    "price_bins": [],
                    "ts": b["time"],
                    "time": "--:--:--",
                    "tick_count": 0,
                    "flash_dir": 0,
                    "tech": self.daily_tech,
                    "industry": (fundamental or {}).get("industry", "--"),
                    "has_note": bool((note or {}).get("note")),
                }
            return {"code": self.code, "name": self.name, "ready": False, "tech": self.daily_tech}

        d = t.to_dict()
        d["ready"] = True
        d["tick_count"] = self.tick_count
        d["flash_dir"] = self.flash_dir
        d["tech"] = self.daily_tech
        d["industry"] = (fundamental or {}).get("industry", "--")
        d["has_note"] = bool((note or {}).get("note"))
        d["outer_vol"] = round(self.outer_vol, 0)
        d["inner_vol"] = round(self.inner_vol, 0)
        d["recent_trades"] = list(self.recent_trades)[:32]
        d["minute_trades"] = [
            {
                "time": b.minute.split(" ")[-1] if " " in b.minute else b.minute,
                "price": round(b.close, 3),
                "volume": round(b.volume, 0),
                "ticks": b.ticks,
                "side": "B" if b.close >= b.open else "S",
            }
            for b in reversed(self.bars_1m[-16:])
        ]
        pv_sorted = sorted(self.price_volume.items(), key=lambda kv: kv[1][0], reverse=True)[:12]
        pv_sorted.sort(key=lambda kv: kv[0], reverse=True)
        d["price_bins"] = [
            {"price": p, "volume": round(v[0], 0), "buy_vol": round(v[1], 0), "sell_vol": round(v[2], 0)}
            for p, v in pv_sorted
        ]
        return d


class MarketAnalytics:
    """Tracks live & replay state, dynamic daily MA5/BOLL/Volume Ratio, and rule alerts."""

    def __init__(self, codes: list[str], names: dict[str, str]):
        self.order: list[str] = list(codes)
        self.states: dict[str, SymbolState] = {
            c: SymbolState(code=c, name=names.get(c, c)) for c in codes
        }
        self.alerts: deque[AlertRecord] = deque(maxlen=200)
        self.trade_tape: deque[dict[str, Any]] = deque(maxlen=100)

    def load_daily_history(self, bars_by_code: dict[str, list[dict[str, Any]]]) -> None:
        for code, bars in bars_by_code.items():
            st = self.states.get(code)
            if st is None:
                continue
            st.hist_daily = list(bars)
            if bars:
                res = compute_series_indicators(bars, timeframe="D")
                st.daily_tech = res["summary"]
                st.daily_tech["live_vol_ratio"] = st.daily_tech.get("vol_ratio", 1.0)

    def reset_intraday(self) -> None:
        for st in self.states.values():
            st.last_tick = None
            st.prev_price = 0.0
            st.flash_dir = 0
            st.flash_until = 0.0
            st.tick_count = 0
            st.price_history.clear()
            st.intraday_curve.clear()
            st.vol_window.clear()
            st.bars_1m.clear()
            st.outer_vol = 0.0
            st.inner_vol = 0.0
            st.recent_trades.clear()
            st.price_volume.clear()
            st.prev_above_ma5 = None
            st.last_alert_ts.clear()
        self.alerts.clear()
        self.trade_tape.clear()

    def ensure_symbol(self, code: str, name: str) -> SymbolState:
        st = self.states.get(code)
        if st is None:
            st = SymbolState(code=code, name=name)
            self.states[code] = st
            self.order.append(code)
        elif name and st.name == st.code:
            st.name = name
        return st

    def ack_alert(self, alert_id: int | None = None) -> int:
        """Acknowledge one alert or all alerts (if alert_id is None)."""
        count = 0
        for al in self.alerts:
            if alert_id is None or al.id == alert_id:
                if not al.ack:
                    al.ack = True
                    count += 1
        return count

    def on_tick(
        self,
        tick: Tick,
        wall_now: float,
        note: dict[str, Any] | None = None,
        emit_alerts: bool = True,
    ) -> list[AlertRecord]:
        st = self.ensure_symbol(tick.code, tick.name)
        prev = st.last_tick

        if prev is not None:
            st.prev_price = prev.latest
            if tick.latest > prev.latest + 1e-9:
                st.flash_dir = 1
                st.flash_until = wall_now + 1.2
            elif tick.latest < prev.latest - 1e-9:
                st.flash_dir = -1
                st.flash_until = wall_now + 1.2
            elif wall_now > st.flash_until:
                st.flash_dir = 0
        else:
            st.prev_price = tick.pre_close or tick.latest

        st.last_tick = tick
        st.tick_count += 1
        st.price_history.append((tick.ts_epoch, tick.latest))

        # Intraday time-sharing point (1 point per distinct timestamp)
        if not st.intraday_curve or st.intraday_curve[-1]["raw_time"] != tick.ts:
            st.intraday_curve.append(
                {
                    "raw_time": tick.ts,
                    "time": int(tick.ts_epoch) + 8 * 3600,
                    "price": tick.latest,
                    "vwap": round(tick.vwap, 3),
                    "vol": tick.delta_vol,
                }
            )
            if len(st.intraday_curve) > 1500:
                st.intraday_curve = st.intraday_curve[-1500:]

        # Synthesize live 1-minute bar
        minute_key = tick.ts[:16]
        if st.bars_1m and st.bars_1m[-1].minute == minute_key:
            bar = st.bars_1m[-1]
            bar.high = max(bar.high, tick.latest)
            bar.low = min(bar.low, tick.latest)
            bar.close = tick.latest
            bar.volume += tick.delta_vol
            bar.amount += tick.delta_amt
            bar.ticks += 1
        else:
            st.bars_1m.append(
                Bar1m(
                    code=tick.code,
                    minute=minute_key,
                    open=tick.latest,
                    high=tick.latest,
                    low=tick.latest,
                    close=tick.latest,
                    volume=tick.delta_vol,
                    amount=tick.delta_amt,
                    ticks=1,
                )
            )
            if len(st.bars_1m) > 260:
                st.bars_1m = st.bars_1m[-260:]

        # Dynamic Daily MA5 / BOLL / Real-time Volume Ratio update!
        if st.hist_daily:
            merged = merge_live_daily_bar(st.hist_daily, tick)
            # Fast calculation on last 25 bars only
            tail = merged[-25:]
            res = compute_series_indicators(tail, timeframe="D")
            tech = res["summary"]
            live_vr = compute_intraday_vol_ratio(
                tick.volume, tech.get("avg_5d_vol", 0.0), tick.time_str
            )
            tech["live_vol_ratio"] = live_vr
            tech["is_vol_surge"] = live_vr >= 1.6
            st.daily_tech = tech

        # Trade tape & outer/inner volume & price-volume profile
        if tick.delta_vol > 0:
            side = tick.trade_side_label
            if side == "-":
                if prev is not None and tick.latest > prev.latest:
                    side = "B"
                elif prev is not None and tick.latest < prev.latest:
                    side = "S"
                elif tick.asks and tick.latest >= tick.asks[0].price > 0:
                    side = "B"
                elif tick.bids and tick.latest <= tick.bids[0].price and tick.bids[0].price > 0:
                    side = "S"

            if side == "B":
                st.outer_vol += tick.delta_vol
            elif side == "S":
                st.inner_vol += tick.delta_vol
            else:
                st.outer_vol += tick.delta_vol * 0.5
                st.inner_vol += tick.delta_vol * 0.5

            px_key = round(tick.latest, 2)
            bucket = st.price_volume.get(px_key)
            if bucket is None:
                bucket = [0.0, 0.0, 0.0]
                st.price_volume[px_key] = bucket
            bucket[0] += tick.delta_vol
            if side == "B":
                bucket[1] += tick.delta_vol
            elif side == "S":
                bucket[2] += tick.delta_vol
            else:
                bucket[1] += tick.delta_vol * 0.5
                bucket[2] += tick.delta_vol * 0.5

            trade_entry = {
                "time": tick.time_str,
                "code": tick.code,
                "name": tick.name,
                "price": tick.latest,
                "change_pct": round(tick.change_pct, 2),
                "delta_vol": tick.delta_vol,
                "delta_amt": tick.delta_amt,
                "side": side,
            }
            st.recent_trades.appendleft(trade_entry)
            self.trade_tape.appendleft(trade_entry)

        new_alerts: list[AlertRecord] = []
        if emit_alerts:
            new_alerts = self._detect_rules(st, tick, note)
            for al in new_alerts:
                self.alerts.appendleft(al)

        if tick.delta_vol > 0:
            st.vol_window.append(tick.delta_vol)
        return new_alerts

    def _cooldown(self, st: SymbolState, kind: str, ts_epoch: float, sec: float = 120.0) -> bool:
        last = st.last_alert_ts.get(kind, 0.0)
        if ts_epoch - last >= sec:
            st.last_alert_ts[kind] = ts_epoch
            return True
        return False

    def _make_alert(self, tick: Tick, level: str, kind: str, msg: str) -> AlertRecord:
        return AlertRecord(
            id=next(_ALERT_SEQ),
            ts=tick.ts,
            code=tick.code,
            name=tick.name,
            level=level,
            kind=kind,
            message=msg,
            price=tick.latest,
            change_pct=tick.change_pct,
        )

    def push_external_alert(self, tick: Tick, level: str, kind: str, msg: str) -> AlertRecord:
        al = self._make_alert(tick, level, kind, msg)
        self.alerts.appendleft(al)
        return al

    def _detect_rules(
        self,
        st: SymbolState,
        tick: Tick,
        note: dict[str, Any] | None,
    ) -> list[AlertRecord]:
        found: list[AlertRecord] = []
        tstr = tick.time_str
        in_continuous = ("09:30:10" <= tstr <= "11:30:00") or ("13:00:10" <= tstr <= "14:57:00")
        if not in_continuous:
            return found

        tech = st.daily_tech
        ma5 = tech.get("ma5", 0.0)
        ma5_dist = tech.get("ma5_dist_pct", 0.0)
        watch_ma5 = True if (note is None) else bool(note.get("watch_ma5", True))

        # 1. MA5 Decision Rules (Core Swing Trigger!)
        if ma5 > 0 and watch_ma5:
            above = tick.latest >= ma5
            if st.prev_above_ma5 is not None and above != st.prev_above_ma5:
                if above and self._cooldown(st, "cross_ma5_up", tick.ts_epoch, 240.0):
                    found.append(
                        self._make_alert(
                            tick,
                            "HIGH",
                            "站上MA5",
                            f"现价 {tick.latest:.2f} 突破站上日线 MA5({ma5:.2f})，量比 {tech.get('live_vol_ratio', 1.0):.2f}",
                        )
                    )
                elif (not above) and self._cooldown(st, "cross_ma5_dn", tick.ts_epoch, 240.0):
                    found.append(
                        self._make_alert(
                            tick,
                            "HIGH",
                            "跌破MA5",
                            f"现价 {tick.latest:.2f} 跌破日线 MA5({ma5:.2f})，注意波段风控",
                        )
                    )
            elif abs(ma5_dist) <= 0.35 and self._cooldown(st, "touch_ma5", tick.ts_epoch, 300.0):
                found.append(
                    self._make_alert(
                        tick,
                        "HIGH",
                        "MA5触及",
                        f"现价 {tick.latest:.2f} 触及日线 MA5({ma5:.2f}，偏离 {ma5_dist:+.2f}%)，请决策",
                    )
                )
            st.prev_above_ma5 = above

        # 2. Bollinger Band Rules (BOLL 20,2)
        b_up = tech.get("boll_up", 0.0)
        b_dn = tech.get("boll_dn", 0.0)
        if b_up > 0 and tick.latest >= b_up * 0.997 and self._cooldown(st, "boll_up", tick.ts_epoch, 360.0):
            found.append(
                self._make_alert(
                    tick,
                    "WARN",
                    "布林上轨",
                    f"现价 {tick.latest:.2f} 触及/突破布林上轨({b_up:.2f})，注意加速或短线乖离",
                )
            )
        elif b_dn > 0 and tick.latest <= b_dn * 1.003 and self._cooldown(st, "boll_dn", tick.ts_epoch, 360.0):
            found.append(
                self._make_alert(
                    tick,
                    "WARN",
                    "布林下轨",
                    f"现价 {tick.latest:.2f} 触及布林下轨({b_dn:.2f})，关注超卖支撑",
                )
            )

        # 3. Volume Surge Rule (放量异动)
        if len(st.vol_window) >= 12 and tick.delta_vol > 0 and tick.delta_amt >= 4_000_000:
            avg_v = sum(st.vol_window) / len(st.vol_window)
            if avg_v > 0 and tick.delta_vol >= avg_v * 5.0 and self._cooldown(st, "vol_surge", tick.ts_epoch, 90.0):
                ratio = tick.delta_vol / avg_v
                found.append(
                    self._make_alert(
                        tick,
                        "WARN",
                        "放量异动",
                        f"瞬时放量 {ratio:.1f}x（单笔 {tick.delta_amt/1e4:.0f}万 {tick.trade_side_label}），日内量比 {tech.get('live_vol_ratio', 1.0):.2f}",
                    )
                )

        # 4. Rapid Price Move (30s)
        ref_price = None
        for ep, pr in reversed(st.price_history):
            if tick.ts_epoch - ep >= 24.0:
                ref_price = pr
                break
        if ref_price and ref_price > 0:
            move_pct = (tick.latest - ref_price) / ref_price * 100.0
            if move_pct >= 0.75 and self._cooldown(st, "surge", tick.ts_epoch, 90.0):
                found.append(
                    self._make_alert(tick, "HIGH", "急拉", f"30秒急拉 +{move_pct:.2f}% -> {tick.latest:.2f}")
                )
            elif move_pct <= -0.75 and self._cooldown(st, "plunge", tick.ts_epoch, 90.0):
                found.append(
                    self._make_alert(tick, "HIGH", "急跌", f"30秒急跌 {move_pct:.2f}% -> {tick.latest:.2f}")
                )

        # 5. Custom Watch Note Price Triggers
        if note:
            hi = float(note.get("target_price_high") or 0.0)
            lo = float(note.get("target_price_low") or 0.0)
            memo = note.get("note", "")
            if hi > 0 and tick.latest >= hi and self._cooldown(st, "note_hi", tick.ts_epoch, 300.0):
                found.append(
                    self._make_alert(tick, "HIGH", "备忘提醒", f"达到目标上限 {hi:.2f}（备忘：{memo or '已触达目标价'}）")
                )
            if lo > 0 and tick.latest <= lo and self._cooldown(st, "note_lo", tick.ts_epoch, 300.0):
                found.append(
                    self._make_alert(tick, "HIGH", "备忘提醒", f"触及防守下限 {lo:.2f}（备忘：{memo or '已触达防守价'}）")
                )

        return found
