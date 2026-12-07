"""Composable custom alert rules engine: left [cross_up|cross_down|gt|lt] right.

Supports:
- price / pct vs fixed value
- price vs MA/EMA(n)
- MA/EMA(fast) cross MA/EMA(slow)
- price vs BOLL upper/mid/lower(n, k)
- MACD DIF cross DEA
Includes edge-triggering, cooldown, once/every modes, and replay-safe isolation.
"""

from __future__ import annotations

import threading
import time
from typing import Any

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


def describe_rule(rule: dict[str, Any]) -> str:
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


class CustomAlertManager:
    """Thread-safe manager for user-created composable alerts with replay isolation."""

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

        with self._lock:
            rid = payload.get("id")
            cur = next((r for r in self.rules if r["id"] == rid), None) if rid else None
            rule: dict[str, Any] = {
                "id": cur["id"] if cur else None,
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
    ) -> list[dict[str, Any]]:
        """Evaluate all active custom rules for tick.code; return triggered event dicts."""
        now = wall_now if wall_now is not None else time.time()
        cooldown = COOLDOWN_REPLAY if is_replay else COOLDOWN_LIVE
        triggered: list[dict[str, Any]] = []

        with self._lock:
            candidates = [
                r for r in self.rules
                if r["enabled"] and r["code"] == tick.code and r["id"] not in self._replay_paused
            ]

        for r in candidates:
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
                if now - float(st.get("fired_at") or 0.0) < cooldown:
                    continue
                st["fired_at"] = now

                desc = describe_rule(r)
                if r["mode"] == "once":
                    if is_replay:
                        # Isolate replay triggers so real once-alerts are never consumed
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
        return triggered
