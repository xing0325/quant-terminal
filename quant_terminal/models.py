"""Normalized market data models shared identically by Live and Replay engines."""

from __future__ import annotations

import sys
from dataclasses import dataclass, field
from typing import Any

_DC_KW = {"slots": True} if sys.version_info >= (3, 10) else {}


@dataclass(**_DC_KW)
class OrderLevel:
    price: float
    size: float  # In shares (股) or raw reported size

    def to_dict(self) -> dict[str, float]:
        return {"price": self.price, "size": self.size}


@dataclass(**_DC_KW)
class Tick:
    code: str
    name: str
    trade_date: str          # YYYY-MM-DD
    ts: str                  # YYYY-MM-DD HH:MM:SS
    ts_epoch: float
    pre_close: float
    open: float
    high: float
    low: float
    latest: float
    volume: float            # Cumulative volume in shares (股) for stocks, or exchange units for index
    amount: float            # Cumulative turnover in CNY
    delta_vol: float = 0.0   # Incremental volume since previous tick
    delta_amt: float = 0.0   # Incremental amount since previous tick
    trade_num: int = 0
    trade_type: int = 0      # 5=Buy(B), 1=Sell(S), 0=Neutral
    upper_limit: float = 0.0
    down_limit: float = 0.0
    turnover_ratio: float = 0.0
    bids: list[OrderLevel] = field(default_factory=list)
    asks: list[OrderLevel] = field(default_factory=list)
    source: str = "live"     # "live" or "replay"
    recv_ts: float = 0.0     # Local wall-clock receipt time

    @property
    def time_str(self) -> str:
        return self.ts.split(" ")[-1] if " " in self.ts else self.ts

    @property
    def change(self) -> float:
        if self.pre_close > 0 and self.latest > 0:
            return self.latest - self.pre_close
        return 0.0

    @property
    def change_pct(self) -> float:
        if self.pre_close > 0 and self.latest > 0:
            return (self.latest - self.pre_close) / self.pre_close * 100.0
        return 0.0

    @property
    def amplitude_pct(self) -> float:
        if self.pre_close > 0 and self.high > 0 and self.low > 0:
            return (self.high - self.low) / self.pre_close * 100.0
        return 0.0

    @property
    def vwap(self) -> float:
        if self.volume > 0 and self.amount > 0:
            v = self.amount / self.volume
            # Guard against indices where volume is in lots/hundreds and ratio differs wildly from price
            if self.latest > 0 and 0.2 * self.latest <= v <= 5.0 * self.latest:
                return v
        return self.latest

    @property
    def spread(self) -> float:
        if self.bids and self.asks and self.bids[0].price > 0 and self.asks[0].price > 0:
            return self.asks[0].price - self.bids[0].price
        return 0.0

    @property
    def total_bid_size(self) -> float:
        return sum(lv.size for lv in self.bids if lv.size > 0)

    @property
    def total_ask_size(self) -> float:
        return sum(lv.size for lv in self.asks if lv.size > 0)

    @property
    def bid_ask_imbalance(self) -> float:
        """5-level order book imbalance (委比 %): [-100, +100]."""
        tb = self.total_bid_size
        ta = self.total_ask_size
        total = tb + ta
        if total <= 0:
            return 0.0
        return (tb - ta) / total * 100.0

    @property
    def trade_side_label(self) -> str:
        if self.trade_type == 5:
            return "B"
        if self.trade_type == 1:
            return "S"
        return "-"

    def to_dict(self) -> dict[str, Any]:
        return {
            "code": self.code,
            "name": self.name,
            "trade_date": self.trade_date,
            "ts": self.ts,
            "time": self.time_str,
            "ts_epoch": self.ts_epoch,
            "pre_close": self.pre_close,
            "open": self.open,
            "high": self.high,
            "low": self.low,
            "latest": self.latest,
            "change": round(self.change, 4),
            "change_pct": round(self.change_pct, 3),
            "amplitude_pct": round(self.amplitude_pct, 3),
            "vwap": round(self.vwap, 4),
            "volume": self.volume,
            "amount": self.amount,
            "delta_vol": self.delta_vol,
            "delta_amt": self.delta_amt,
            "trade_num": self.trade_num,
            "trade_type": self.trade_type,
            "trade_side": self.trade_side_label,
            "upper_limit": self.upper_limit,
            "down_limit": self.down_limit,
            "turnover_ratio": self.turnover_ratio,
            "spread": round(self.spread, 4),
            "imbalance": round(self.bid_ask_imbalance, 2),
            "bids": [lv.to_dict() for lv in self.bids],
            "asks": [lv.to_dict() for lv in self.asks],
            "source": self.source,
        }


@dataclass(**_DC_KW)
class Bar1m:
    code: str
    minute: str       # YYYY-MM-DD HH:MM
    open: float
    high: float
    low: float
    close: float
    volume: float     # Incremental volume in this minute
    amount: float     # Incremental amount in this minute
    ticks: int = 1

    def to_dict(self) -> dict[str, Any]:
        return {
            "code": self.code,
            "minute": self.minute,
            "time": self.minute.split(" ")[-1],
            "open": self.open,
            "high": self.high,
            "low": self.low,
            "close": self.close,
            "volume": self.volume,
            "amount": self.amount,
            "ticks": self.ticks,
        }


@dataclass(**_DC_KW)
class AlertEvent:
    ts: str
    code: str
    name: str
    level: str        # "INFO", "WARN", "HIGH"
    kind: str         # e.g. "急拉", "急跌", "放量", "委比极强", "新高", "逼近涨停"
    message: str
    price: float
    change_pct: float

    def to_dict(self) -> dict[str, Any]:
        return {
            "ts": self.ts,
            "time": self.ts.split(" ")[-1] if " " in self.ts else self.ts,
            "code": self.code,
            "name": self.name,
            "level": self.level,
            "kind": self.kind,
            "message": self.message,
            "price": self.price,
            "change_pct": round(self.change_pct, 2),
        }
