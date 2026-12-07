"""Unified MarketDataEngine powering Live iFinD streaming, Historical Replay, Supercharts, Financials & Hub Views."""

from __future__ import annotations

import threading
import time
from collections import deque
from typing import Any

from .analytics import MarketAnalytics
from .backtest import STRATEGY_PRESETS, run_backtest
from .config import (
    CORE_INDICES,
    DEFAULT_NAMES,
    DEFAULT_TYPES,
    DEFAULT_WATCHLIST_GROUPS,
    GLOBAL_BENCHMARKS,
    INDEX_CODES,
    TerminalConfig,
)
from .custom_alerts import CustomAlertManager
from .financials_service import (
    GLOBAL_SEED_QUOTES,
    _seed,
    build_bonds_payload,
    build_calendar_payload,
    build_financial_pack,
    build_options_payload,
    build_yield_curves,
    compute_performance_tiles,
    get_default_etf_heatmap,
    synthesize_bars_from_anchor,
)
from .indicators import (
    aggregate_15m_to_30m,
    aggregate_60m_to_nh,
    aggregate_daily_bars,
    compute_seasonality,
    compute_series_indicators,
    compute_tv_technicals,
    merge_live_daily_bar,
)
from .gpt_oauth_pool import GPTOAuthPoolManager
from .llm_assistant import LLMAssistant
from .models import Tick
from .storage import TickStore
from .ths_client import THSClient


class MarketDataEngine:
    """
    Single-backend market & financial hub.
    Maintains the single iFinD SDK session in live mode and serves real-time SSE + full REST views.
    """

    def __init__(
        self,
        config: TerminalConfig,
        mode: str = "replay",
        store: TickStore | None = None,
        trade_date: str | None = None,
        speed: float = 10.0,
        start_time: str = "09:25:00",
        end_time: str = "15:00:05",
        skip_lunch: bool = True,
    ):
        self.config = config
        self.mode = mode  # "live" | "replay"
        self.store = store or TickStore(config.db_path)
        self.trade_date = trade_date
        self.speed = speed
        self.start_time = start_time
        self.end_time = end_time
        self.skip_lunch = skip_lunch

        meta = self.store.get_symbol_meta()
        wl_items = self.store.load_watchlist_items()
        all_init_codes = list(dict.fromkeys([*config.codes, *[x["code"] for x in wl_items]]))

        self.names: dict[str, str] = {
            c: meta.get(c, (DEFAULT_NAMES.get(c, c), 0.0, 0.0))[0] for c in all_init_codes
        }
        for it in wl_items:
            if it["name"] and self.names.get(it["code"], it["code"]) == it["code"]:
                self.names[it["code"]] = it["name"]

        self.analytics = MarketAnalytics(all_init_codes, self.names)
        self.custom_alerts = CustomAlertManager(self.store)
        self.oauth_pool = GPTOAuthPoolManager(self.store)
        self.llm = LLMAssistant(config.llm, oauth_pool=self.oauth_pool)

        self._lock = threading.RLock()
        self._stop_event = threading.Event()
        self._pause_event = threading.Event()
        self._pause_event.set()
        self._seek_target: str | None = None
        self._worker: threading.Thread | None = None
        self._live_client: THSClient | None = None

        # Cached datasets & full-market symbol directory (~5,600+ instruments)
        self.fundamentals: dict[str, dict[str, Any]] = {}
        self.announcements: list[dict[str, Any]] = []
        self.market_sentiment: dict[str, Any] = {}
        self.heatmap_snapshot: dict[str, Any] = {}
        self.etf_heatmap: dict[str, Any] = {}
        self.universe_map: dict[str, dict[str, Any]] = {}
        self.notes: dict[str, dict[str, Any]] = {}
        self.bars_cache: dict[tuple[str, str], list[dict[str, Any]]] = {}
        self.fin_pack_mem: dict[str, dict[str, Any]] = {}

        # Telemetry
        self.selected_code: str = next((c for c in config.codes if c not in INDEX_CODES), config.codes[0])
        self.market_clock: str = "--:--:--"
        self.total_ticks: int = 0
        self.total_frames: int = 0
        self.current_frame_idx: int = 0
        self.feed_status: str = "INIT"
        self.last_error: str = ""
        self.latencies_ms: deque[float] = deque(maxlen=60)
        self.tick_timestamps: deque[float] = deque(maxlen=240)
        self.quota_info: dict[str, Any] = {}
        self.session_data_vol: int = 0
        self._replay_frames: list[tuple[float, str, list[Tick]]] = []

        self._load_cached_4d()

    def _rebuild_universe_index(self) -> None:
        """Index all ~5,583 A-shares from heatmap_snapshot + ETFs + Indices + Global Radar."""
        umap: dict[str, dict[str, Any]] = {}

        # 1. Seed global & ETF benchmarks
        for code, info in GLOBAL_SEED_QUOTES.items():
            umap[code] = {
                "code": code,
                "name": info["name"],
                "last": info["price"],
                "pct": info["pct"],
                "amt": info.get("vol", 0.0),
                "cap": 0.0,
                "l1": "全球市场" if code.endswith((".GI", ".HI", ".FX", ".GBM")) else "场内ETF",
                "l2": DEFAULT_TYPES.get(code, "global"),
                "asset_type": DEFAULT_TYPES.get(code, "global"),
            }

        # 2. Seed ETF heatmap items
        etf_hm = self.etf_heatmap or get_default_etf_heatmap(self.trade_date or "2026-12-04")
        for g in etf_hm.get("groups", []):
            for it in g.get("items", []):
                umap[it["code"]] = {
                    **it,
                    "l1": g["name"],
                    "l2": "ETF",
                    "asset_type": "etf",
                }

        # 3. Core indices
        for c, nm in CORE_INDICES:
            umap.setdefault(c, {
                "code": c,
                "name": nm,
                "last": 3982.45 if c == "000300.SH" else 3360.0,
                "pct": 0.65,
                "amt": 4.2e11,
                "cap": 0.0,
                "l1": "核心指数",
                "l2": "宽基指数",
                "asset_type": "index",
            })

        # 4. All ~5,583 real A-share stocks from heatmap_snapshot!
        boards = (self.heatmap_snapshot or {}).get("boards") or {}
        for binfo in boards.values():
            l1 = binfo.get("l1", "A股")
            l2 = binfo.get("name", l1)
            for it in binfo.get("items", []):
                c = it["code"]
                funda = self.fundamentals.get(c, {})
                umap[c] = {
                    "code": c,
                    "name": it["name"],
                    "last": float(it.get("last") or 0.0),
                    "pct": float(it.get("pct") or 0.0),
                    "amt": float(it.get("amt") or 0.0),
                    "cap": float(it.get("cap") or 0.0),
                    "pe": float(it.get("pe") or funda.get("pe_ttm") or 0.0),
                    "pb": float(it.get("pb") or funda.get("pb_mrq") or 0.0),
                    "roe": float(funda.get("roe_ttm") or 0.0),
                    "turnover": float(it.get("turnover") or 0.0),
                    "l1": l1,
                    "l2": l2,
                    "asset_type": "stock",
                }
                self.names.setdefault(c, it["name"])

        self.universe_map = umap

    def _load_cached_4d(self) -> None:
        dates = self.store.list_dates()
        if not self.trade_date and dates:
            self.trade_date = dates[0]["trade_date"]
        td = self.trade_date or "2026-12-04"

        self.fundamentals = self.store.load_all_fundamentals()
        self.announcements = self.store.load_announcements(limit=120)
        self.market_sentiment = self.store.load_market_sentiment(self.trade_date) or self.store.load_market_sentiment()
        self.heatmap_snapshot = self.store.load_heatmap_snapshot(self.trade_date) or self.store.load_heatmap_snapshot()
        self.etf_heatmap = self.store.load_hub_cache("etf_heatmap") or get_default_etf_heatmap(td)
        self.notes = self.store.load_all_notes()
        self._rebuild_universe_index()

        daily_map: dict[str, list[dict[str, Any]]] = {}
        for c in list(self.analytics.states.keys()):
            for tf in ("D", "60m", "15m", "5m"):
                bars = self.store.load_bars(c, tf, limit=1800)
                if not bars and c in self.universe_map:
                    u = self.universe_map[c]
                    if u.get("last", 0) > 0:
                        bars = synthesize_bars_from_anchor(c, u["last"], u.get("pct", 0.0), tf, td, count=260)
                self.bars_cache[(c, tf)] = bars
                if tf == "D" and bars:
                    if self.mode == "replay" and self.trade_date:
                        hist = [b for b in bars if b["time"][:10] < self.trade_date]
                        daily_map[c] = hist if hist else bars
                    else:
                        daily_map[c] = bars
        self.analytics.load_daily_history(daily_map)

    def _ensure_symbol_loaded(self, code: str) -> str:
        """Ensure any requested symbol (from 5,583 A-shares, ETFs, or Global) has state & K-line bars."""
        code = code.strip().upper()
        with self._lock:
            u = self.universe_map.get(code, {})
            nm = self.names.get(code) or u.get("name") or DEFAULT_NAMES.get(code, code)
            self.names[code] = nm
            st = self.analytics.ensure_symbol(code, nm)
            has_daily = bool(self.bars_cache.get((code, "D")))

        if not has_daily:
            td = self.trade_date or "2026-12-04"
            fetched_live = False
            cli = self._live_client
            if cli and cli.is_logged_in:
                try:
                    d_map = cli.fetch_daily_bars([code], td, lookback_days=1850)
                    if d_map.get(code):
                        bars_d = d_map[code]
                        self.store.save_bars(code, "D", bars_d)
                        with self._lock:
                            self.bars_cache[(code, "D")] = bars_d
                            self.analytics.load_daily_history({code: bars_d})
                        fetched_live = True
                    for iv, tf in ((5, "5m"), (15, "15m"), (60, "60m")):
                        mb = cli.fetch_minute_bars(code, iv, td, lookback_days=15)
                        if mb:
                            self.store.save_bars(code, tf, mb)
                            with self._lock:
                                self.bars_cache[(code, tf)] = mb
                except Exception:
                    pass

            if not fetched_live:
                # Check SQLite first, else synthesize anchored to real universe snapshot
                bars_d = self.store.load_bars(code, "D", limit=1800)
                anchor_px = float(u.get("last") or (st.last_tick.latest if st.last_tick else 25.0))
                anchor_pct = float(u.get("pct") or 0.0)
                if not bars_d:
                    bars_d = synthesize_bars_from_anchor(code, anchor_px, anchor_pct, "D", td, count=300)
                with self._lock:
                    self.bars_cache[(code, "D")] = bars_d
                    self.analytics.load_daily_history({code: bars_d})
                    for tf in ("60m", "15m", "5m"):
                        mb = self.store.load_bars(code, tf, limit=400)
                        if not mb:
                            mb = synthesize_bars_from_anchor(code, anchor_px, anchor_pct, tf, td, count=180)
                        self.bars_cache[(code, tf)] = mb
        return code

    # ---- Controls ----
    @property
    def is_paused(self) -> bool:
        return not self._pause_event.is_set()

    def pause(self) -> None:
        self._pause_event.clear()
        self.feed_status = "PAUSED"

    def resume(self) -> None:
        self._pause_event.set()
        self.feed_status = "LIVE" if self.mode == "live" else "REPLAYING"

    def toggle_pause(self) -> bool:
        if self.is_paused:
            self.resume()
            return False
        self.pause()
        return True

    def set_speed(self, speed: float) -> None:
        self.speed = max(0.0, min(500.0, float(speed)))

    def seek(self, hhmmss: str) -> None:
        if len(hhmmss) == 5:
            hhmmss = f"{hhmmss}:00"
        with self._lock:
            self._seek_target = hhmmss
            self._pause_event.set()

    def select_symbol(self, code: str) -> None:
        c = self._ensure_symbol_loaded(code)
        with self._lock:
            self.selected_code = c

    def save_note(
        self,
        code: str,
        note: str,
        target_price_high: float = 0.0,
        target_price_low: float = 0.0,
        watch_ma5: bool = True,
    ) -> dict[str, Any]:
        saved = self.store.upsert_note(code, note, target_price_high, target_price_low, watch_ma5)
        with self._lock:
            self.notes[code] = saved
        return saved

    def ack_alert(self, alert_id: int | None = None) -> int:
        with self._lock:
            return self.analytics.ack_alert(alert_id)

    # ---- Watchlist Management ----
    def get_watchlist_groups(self) -> list[dict[str, Any]]:
        items = self.store.load_watchlist_items()
        group_labels = {gk: gl for gk, gl, _ in DEFAULT_WATCHLIST_GROUPS}
        grouped: dict[str, list[dict[str, Any]]] = {gk: [] for gk, _, _ in DEFAULT_WATCHLIST_GROUPS}

        with self._lock:
            for it in items:
                c = it["code"]
                gk = it["group"] if it["group"] in grouped else "STOCKS"
                st = self.analytics.states.get(c)
                u = self.universe_map.get(c, {})
                if st and (st.last_tick or st.hist_daily):
                    s_dict = st.to_summary(self.fundamentals.get(c), self.notes.get(c))
                    latest = float(s_dict.get("latest") or u.get("last") or 0.0)
                    chg_pct = float(s_dict.get("change_pct") or u.get("pct") or 0.0)
                    pre = float(s_dict.get("pre_close") or (latest / (1 + chg_pct / 100.0) if chg_pct != -100 else latest))
                    chg = float(s_dict.get("change") or round(latest - pre, 3))
                    flash = int(s_dict.get("flash_dir") or 0)
                else:
                    latest = float(u.get("last") or 0.0)
                    chg_pct = float(u.get("pct") or 0.0)
                    pre = latest / (1.0 + chg_pct / 100.0) if chg_pct != -100 else latest
                    chg = round(latest - pre, 3)
                    flash = 0

                grouped[gk].append({
                    "code": c,
                    "name": it["name"] or self.names.get(c, c),
                    "asset_type": it["asset_type"],
                    "latest": round(latest, 4 if c.endswith(".FX") else (3 if it["asset_type"] == "etf" else 2)),
                    "change": round(chg, 4 if c.endswith(".FX") else (3 if it["asset_type"] == "etf" else 2)),
                    "change_pct": round(chg_pct, 2),
                    "flash_dir": flash,
                })

        return [
            {"key": gk, "label": group_labels.get(gk, gk), "items": grouped[gk]}
            for gk, _, _ in DEFAULT_WATCHLIST_GROUPS
        ]

    def add_to_watchlist(self, code: str, group_key: str = "") -> dict[str, Any]:
        c = self._ensure_symbol_loaded(code)
        u = self.universe_map.get(c, {})
        nm = self.names.get(c) or u.get("name") or c
        a_type = u.get("asset_type") or DEFAULT_TYPES.get(c, "stock")
        if not group_key:
            if a_type == "index":
                group_key = "INDICES"
            elif a_type == "etf":
                group_key = "ETFS"
            elif a_type in ("global", "fx", "bond"):
                group_key = "GLOBAL"
            else:
                group_key = "STOCKS"
        saved = self.store.add_watchlist_item(c, nm, group_key, a_type)
        with self._lock:
            if c not in self.config.codes and a_type in ("stock", "index", "etf"):
                self.config.codes.append(c)
        return saved

    def remove_from_watchlist(self, code: str) -> bool:
        return self.store.remove_watchlist_item(code.strip().upper())

    def search_symbols(self, query: str, limit: int = 30) -> list[dict[str, Any]]:
        q = query.strip().upper()
        with self._lock:
            all_items = list(self.universe_map.values())
        if not q:
            # Return flagship stocks + core indices + popular ETFs
            pref = [x["code"] for x in self.store.load_watchlist_items()]
            out = [self.universe_map[c] for c in pref if c in self.universe_map]
            return out[:limit]

        exact: list[dict[str, Any]] = []
        prefix: list[dict[str, Any]] = []
        contains: list[dict[str, Any]] = []
        for it in all_items:
            c = it["code"].upper()
            nm = it["name"].upper()
            ind_s = f"{it.get('l1', '')} {it.get('l2', '')}".upper()
            if c == q or c.split(".")[0] == q or nm == q:
                exact.append(it)
            elif c.startswith(q) or nm.startswith(q):
                prefix.append(it)
            elif q in c or q in nm or q in ind_s:
                contains.append(it)
        merged = exact + prefix + contains
        return merged[:limit]

    # ---- Lifecycle ----
    def start(self) -> None:
        self._stop_event.clear()
        self._pause_event.set()
        if self.mode == "replay":
            self._prepare_replay()
            self._worker = threading.Thread(target=self._run_replay, name="ReplayWorker", daemon=True)
        else:
            self._worker = threading.Thread(target=self._run_live, name="LiveWorker", daemon=True)
        self._worker.start()

    def stop(self) -> None:
        self._stop_event.set()
        self._pause_event.set()
        if self._worker and self._worker.is_alive():
            self._worker.join(timeout=5.0)

    def _get_closes_for_rule(self, code: str, period: str) -> list[float] | None:
        st = self.analytics.states.get(code)
        if st is None:
            return None
        if period in ("D", "W", "M"):
            merged = merge_live_daily_bar(st.hist_daily, st.last_tick)
            bars = aggregate_daily_bars(merged, period) if period in ("W", "M") else merged
            return [float(b["close"]) for b in bars[-120:]] if bars else None
        raw = self.bars_cache.get((code, "15m" if period == "30m" else period), [])
        if self.mode == "replay" and self.market_clock and self.market_clock != "--:--:--":
            cutoff = self.market_clock[:16]
            raw = [b for b in raw if b["time"][:16] <= cutoff]
        if period == "30m":
            raw = aggregate_15m_to_30m(raw)
        closes = [float(b["close"]) for b in raw[-120:]]
        if st.last_tick:
            if closes:
                closes[-1] = st.last_tick.latest
            else:
                closes.append(st.last_tick.latest)
        return closes if closes else None

    def _dispatch_tick(self, tick: Tick, emit_alerts: bool = True) -> None:
        wall_now = time.time()
        tick.recv_ts = wall_now
        with self._lock:
            note = self.notes.get(tick.code)
            self.analytics.on_tick(tick, wall_now, note=note, emit_alerts=emit_alerts)
            if tick.code in self.universe_map and tick.latest > 0:
                self.universe_map[tick.code]["last"] = round(tick.latest, 3)
                self.universe_map[tick.code]["pct"] = round(tick.change_pct, 2)
                if tick.amount > 0:
                    self.universe_map[tick.code]["amt"] = tick.amount
            if emit_alerts:
                fired = self.custom_alerts.evaluate_tick(
                    tick,
                    self._get_closes_for_rule,
                    is_replay=(self.mode == "replay"),
                    wall_now=wall_now,
                )
                for ev in fired:
                    self.analytics.push_external_alert(tick, ev["level"], ev["kind"], ev["message"])
            self.market_clock = tick.ts
            self.total_ticks += 1
            if emit_alerts:
                self.tick_timestamps.append(wall_now)

    # ---- Replay Worker ----
    def _prepare_replay(self) -> None:
        if not self.trade_date:
            raise RuntimeError("No cached replay date in SQLite. Fetch historical data first.")
        self._replay_frames = self.store.load_replay_frames(
            trade_date=self.trade_date,
            codes=None,
            start_time=self.start_time,
            end_time=self.end_time,
        )
        if not self._replay_frames:
            raise RuntimeError(f"No replay frames found for {self.trade_date}")
        self.total_frames = len(self._replay_frames)
        self.feed_status = "REPLAY_READY"

    def _run_replay(self) -> None:
        self.feed_status = "REPLAYING"
        frames = self._replay_frames
        idx = 0
        n = len(frames)
        prev_epoch: float | None = None

        while not self._stop_event.is_set():
            with self._lock:
                seek_t = self._seek_target
                self._seek_target = None
            if seek_t is not None:
                target_ts = f"{self.trade_date} {seek_t}"
                new_idx = 0
                for i, (_, ts_str, _) in enumerate(frames):
                    if ts_str >= target_ts:
                        new_idx = i
                        break
                with self._lock:
                    self.analytics.reset_intraday()
                    self.custom_alerts.reset_runtime()
                    self.total_ticks = 0
                    self.tick_timestamps.clear()
                for j in range(new_idx):
                    for tk in frames[j][2]:
                        self._dispatch_tick(tk, emit_alerts=False)
                idx = new_idx
                prev_epoch = frames[idx - 1][0] if idx > 0 else None
                self.feed_status = "REPLAYING"

            if idx >= n:
                self.feed_status = "FINISHED"
                if self._stop_event.wait(0.2):
                    break
                continue

            if not self._pause_event.is_set():
                if self._stop_event.wait(0.05):
                    break
                continue

            ts_epoch, _ts_str, batch = frames[idx]
            if prev_epoch is not None and self.speed > 0:
                gap = ts_epoch - prev_epoch
                if self.skip_lunch and gap > 120.0:
                    gap = 3.0
                sleep_s = min(gap / self.speed, 3.0)
                if sleep_s > 0.002:
                    deadline = time.perf_counter() + sleep_s
                    while time.perf_counter() < deadline:
                        if self._stop_event.is_set() or self._seek_target is not None or not self._pause_event.is_set():
                            break
                        time.sleep(min(0.02, max(0.0, deadline - time.perf_counter())))
                    if self._stop_event.is_set() or self._seek_target is not None or not self._pause_event.is_set():
                        continue

            t0 = time.perf_counter()
            for tick in batch:
                self._dispatch_tick(tick, emit_alerts=True)
            proc_ms = (time.perf_counter() - t0) * 1000.0
            with self._lock:
                self.latencies_ms.append(proc_ms)
                self.current_frame_idx = idx + 1
            prev_epoch = ts_epoch
            idx += 1

    # ---- Live Worker ----
    def _run_live(self) -> None:
        self.feed_status = "CONNECTING"
        client = THSClient(self.config.username, self.config.password)
        try:
            code, login_ms = client.login()
            if code not in (0, -201):
                self.feed_status = "OFFLINE_CACHE"
                self.last_error = f"iFinD未连接(code={code})，已自动启用本地缓存模式"
                return

            self._live_client = client
            with self._lock:
                self.latencies_ms.append(login_ms)
                self.quota_info = client.get_quota_stats()
                td = client.get_latest_trading_day()
                self.trade_date = td
                wl_codes = [it["code"] for it in self.store.load_watchlist_items()]
                poll_codes = list(dict.fromkeys([*self.config.codes, *wl_codes]))
                fetched_names = client.fetch_names(poll_codes)
                self.names.update(fetched_names)
                for c, nm in fetched_names.items():
                    self.analytics.ensure_symbol(c, nm)
                limits = client.fetch_limits(poll_codes)
                self.store.upsert_symbols(self.names, limits)

            # Refresh 5-year daily bars, fundamentals, full A-share heatmap & ETF heatmap on startup
            try:
                daily_map = client.fetch_daily_bars(poll_codes, td, lookback_days=1850)
                with self._lock:
                    for c, bars in daily_map.items():
                        if bars:
                            self.store.save_bars(c, "D", bars)
                            self.bars_cache[(c, "D")] = bars
                    self.analytics.load_daily_history(daily_map)
            except Exception:
                pass
            try:
                funda = client.fetch_fundamentals(poll_codes, td)
                self.store.save_fundamentals(td, funda)
                with self._lock:
                    self.fundamentals.update(funda)
            except Exception:
                pass
            try:
                hm = client.fetch_heatmap_snapshot(td)
                if hm and hm.get("groups"):
                    self.store.save_heatmap_snapshot(td, hm)
                    with self._lock:
                        self.heatmap_snapshot = hm
                        self._rebuild_universe_index()
            except Exception:
                pass
            try:
                etf_hm = client.fetch_etf_heatmap_ifind(td)
                if etf_hm and etf_hm.get("groups"):
                    self.store.save_hub_cache("etf_heatmap", etf_hm)
                    with self._lock:
                        self.etf_heatmap = etf_hm
                        self._rebuild_universe_index()
            except Exception:
                pass
            try:
                ipos = client.fetch_ipo_calendar_ifind()
                if ipos:
                    self.store.save_hub_cache("ipo_calendar", ipos)
            except Exception:
                pass

            self.feed_status = "LIVE"
            last_sig: dict[str, tuple[str, float, float]] = {}
            last_sentiment_ts = 0.0
            last_ann_ts = 0.0
            poll_count = 0

            while not self._stop_event.is_set():
                if not self._pause_event.is_set():
                    time.sleep(0.1)
                    continue

                cycle_start = time.perf_counter()
                try:
                    wl_codes_now = [it["code"] for it in self.store.load_watchlist_items()]
                    active_codes = list(dict.fromkeys([*self.config.codes, *wl_codes_now, self.selected_code]))
                    ticks, rtt_ms, dvol = client.fetch_realtime_batch(active_codes, self.names)
                    with self._lock:
                        self.latencies_ms.append(rtt_ms)
                        self.session_data_vol += dvol
                        self.last_error = ""

                    changed: list[Tick] = []
                    for tk in ticks:
                        sig = (tk.ts, tk.latest, tk.volume)
                        if last_sig.get(tk.code) != sig:
                            last_sig[tk.code] = sig
                            changed.append(tk)
                            self._dispatch_tick(tk, emit_alerts=True)

                    if self.config.record_live and changed:
                        self.store.save_ticks(changed)

                    now = time.time()
                    if now - last_sentiment_ts >= 30.0:
                        last_sentiment_ts = now
                        try:
                            sent = client.fetch_market_sentiment(self.trade_date or td)
                            with self._lock:
                                self.market_sentiment = sent
                            self.store.save_market_sentiment(self.trade_date or td, sent)
                        except Exception:
                            pass
                    if now - last_ann_ts >= 120.0:
                        last_ann_ts = now
                        try:
                            anns = client.fetch_announcements(active_codes, self.trade_date or td)
                            if anns:
                                self.store.save_announcements(anns)
                                with self._lock:
                                    self.announcements = self.store.load_announcements(limit=120)
                        except Exception:
                            pass

                    poll_count += 1
                    if poll_count % 30 == 0:
                        with self._lock:
                            self.quota_info = client.get_quota_stats()
                except Exception as e:
                    self.last_error = str(e)

                elapsed = time.perf_counter() - cycle_start
                wait_s = max(0.05, self.config.poll_interval - elapsed)
                self._stop_event.wait(wait_s)
        finally:
            self._live_client = None
            client.logout()
            if self.feed_status == "LIVE":
                self.feed_status = "STOPPED"

    # ---- Chart & Multi-Timeframe Data API ----
    def _get_bars_for_tf(self, code: str, timeframe: str, limit: int = 500) -> list[dict[str, Any]]:
        c = self._ensure_symbol_loaded(code)
        with self._lock:
            st = self.analytics.states.get(c)
            if st is None:
                return []

            if timeframe in ("D", "1D", "W", "1W", "M", "1M"):
                norm_tf = {"1D": "D", "1W": "W", "1M": "M"}.get(timeframe, timeframe)
                raw_d = self.bars_cache.get((c, "D"), st.hist_daily)
                if self.mode == "replay" and self.trade_date:
                    base_d = [b for b in raw_d if b["time"][:10] < self.trade_date]
                    merged = merge_live_daily_bar(base_d or raw_d, st.last_tick)
                else:
                    merged = merge_live_daily_bar(raw_d, st.last_tick)
                series = aggregate_daily_bars(merged, norm_tf) if norm_tf in ("W", "M") else merged
                return series[-limit:] if limit else series

            if timeframe in ("2h", "4h"):
                raw_60 = self.bars_cache.get((c, "60m"), [])
                if self.mode == "replay" and self.market_clock and self.market_clock != "--:--:--":
                    cutoff = self.market_clock[:16]
                    raw_60 = [b for b in raw_60 if b["time"][:16] <= cutoff]
                agg = aggregate_60m_to_nh(raw_60, 4 if timeframe == "4h" else 2)
                return agg[-limit:] if limit else agg

            src_tf = "15m" if timeframe == "30m" else ("60m" if timeframe == "1h" else timeframe)
            if src_tf == "1m" and st.bars_1m:
                raw_1m = [
                    {
                        "time": b.minute,
                        "open": b.open,
                        "high": b.high,
                        "low": b.low,
                        "close": b.close,
                        "volume": b.volume,
                        "amount": b.amount,
                    }
                    for b in st.bars_1m
                ]
                return raw_1m[-limit:] if limit else raw_1m

            raw_bars = self.bars_cache.get((c, src_tf if src_tf != "1m" else "5m"), [])
            if self.mode == "replay" and self.market_clock and self.market_clock != "--:--:--":
                cutoff = self.market_clock[:16]
                raw_bars = [b for b in raw_bars if b["time"][:16] <= cutoff]
            if timeframe == "30m":
                raw_bars = aggregate_15m_to_30m(raw_bars)
            return raw_bars[-limit:] if limit else raw_bars

    def get_chart_data(self, code: str, timeframe: str = "D", limit: int = 360) -> dict[str, Any]:
        c = self._ensure_symbol_loaded(code)
        norm_tf = {"1D": "D", "1W": "W", "1M": "M", "1h": "60m"}.get(timeframe, timeframe)
        with self._lock:
            st = self.analytics.states.get(c)
            if st is None:
                return {"error": f"Unknown symbol: {c}"}

            if norm_tf == "1m" and st.bars_1m and len(st.bars_1m) >= 5:
                u = self.universe_map.get(c, {})
                q_sum = st.to_summary(self.fundamentals.get(c), self.notes.get(c))
                raw_1m = [
                    {
                        "time": b.minute,
                        "open": b.open,
                        "high": b.high,
                        "low": b.low,
                        "close": b.close,
                        "volume": b.volume,
                        "amount": b.amount,
                    }
                    for b in st.bars_1m[-240:]
                ]
                out_1m = compute_series_indicators(raw_1m, timeframe="1m")
                out_1m["code"] = c
                out_1m["name"] = st.name
                out_1m["exchange"] = "SSE" if c.endswith(".SH") else ("SZSE" if c.endswith(".SZ") else u.get("l2", "GLOBAL"))
                out_1m["quote"] = q_sum
                out_1m["pre_close"] = st.last_tick.pre_close if st.last_tick else 0.0
                out_1m["curve"] = st.intraday_curve[-600:]
                return out_1m

        bars = self._get_bars_for_tf(c, norm_tf if norm_tf != "1m" else "5m", limit=limit)
        series_tf = "D" if norm_tf in ("D", "W", "M") else norm_tf
        out = compute_series_indicators(bars, timeframe=norm_tf if norm_tf in ("D", "W", "M") else series_tf)
        with self._lock:
            st = self.analytics.states.get(c)
            if norm_tf == "D" and st and st.daily_tech:
                out["summary"]["live_vol_ratio"] = st.daily_tech.get("live_vol_ratio", out["summary"].get("vol_ratio", 1.0))
            u = self.universe_map.get(c, {})
            q_sum = st.to_summary(self.fundamentals.get(c), self.notes.get(c)) if st else {}
            out["code"] = c
            out["name"] = st.name if st else self.names.get(c, c)
            out["exchange"] = "SSE" if c.endswith(".SH") else ("SZSE" if c.endswith(".SZ") else u.get("l2", "GLOBAL"))
            out["quote"] = q_sum
        return out

    # ---- Financials, Stock Overview, Seasonality, Technicals, Bonds & Options ----
    def get_financials(self, code: str) -> dict[str, Any]:
        c = self._ensure_symbol_loaded(code)
        with self._lock:
            st = self.analytics.states.get(c)
            u = self.universe_map.get(c, {})
            funda = self.fundamentals.get(c, {})
            px = (
                st.last_tick.latest
                if (st and st.last_tick and st.last_tick.latest > 0)
                else (st.hist_daily[-1]["close"] if (st and st.hist_daily) else float(u.get("last") or 25.0))
            )
            nm = st.name if st else self.names.get(c, c)
            td = self.trade_date or "2026-12-04"

        pack = build_financial_pack(c, nm, px, funda=funda, hm_item=u, trade_date=td)
        with self._lock:
            self.fin_pack_mem[c] = pack
        return pack

    def get_symbol_overview(self, code: str) -> dict[str, Any]:
        """Full right-sidebar Stock Details payload (Screenshots 044323..044401)."""
        c = self._ensure_symbol_loaded(code)
        fin = self.get_financials(c)
        bars_d = self._get_bars_for_tf(c, "D", limit=300)
        tech = compute_tv_technicals(bars_d, timeframe="1D")
        season = compute_seasonality(bars_d, code=c)
        bonds = build_bonds_payload(c, fin["name"])
        opts = build_options_payload(c, fin["name"], fin["price"])

        with self._lock:
            st = self.analytics.states.get(c)
            u = self.universe_map.get(c, {})
            funda = self.fundamentals.get(c, {})
            q = st.to_summary(funda, self.notes.get(c)) if st else {}
            anns = [a for a in self.announcements if a["code"] == c]
            if not anns:
                anns = self.announcements[:4]

            # Find top 3 real peers in the same industry from universe_map!
            ind_l1 = fin["industry"]
            peers = [
                p for p in self.universe_map.values()
                if p.get("asset_type") == "stock" and p["code"] != c and p.get("l1") == ind_l1
            ]
            peers.sort(key=lambda x: x.get("cap", 0.0), reverse=True)
            top_peers = peers[:3] if peers else [
                self.universe_map[k] for k in ("300059.SZ", "600030.SH", "600519.SH")
                if k in self.universe_map and k != c
            ][:3]

        latest_px = float(q.get("latest") or fin["price"] or 0.0)
        day_hi = float(q.get("high") or (bars_d[-1]["high"] if bars_d else latest_px))
        day_lo = float(q.get("low") or (bars_d[-1]["low"] if bars_d else latest_px))
        day_vol = float(q.get("volume") or (bars_d[-1]["volume"] if bars_d else 0.0))

        vols_30 = [float(b.get("volume", 0.0)) for b in bars_d[-30:] if float(b.get("volume", 0.0)) > 0]
        avg_vol_30 = sum(vols_30) / len(vols_30) if vols_30 else max(day_vol, 1.0)
        bars_52w = bars_d[-250:] if bars_d else []
        hi_52w = max([float(b["high"]) for b in bars_52w] + [day_hi]) if bars_52w else day_hi * 1.25
        lo_52w = min([float(b["low"]) for b in bars_52w] + [day_lo]) if bars_52w else day_lo * 0.75

        perf_tiles = compute_performance_tiles(bars_d, latest_px)
        ov = fin["overview"]
        kf = ov["key_facts"]
        earn = fin["earnings"]
        div = fin["dividends"]

        # Mini seasonality: last 3 years
        s_years = sorted(season["curves"].keys(), reverse=True)[:3]
        season_mini = {yr: season["curves"][yr] for yr in s_years}

        return {
            "code": c,
            "name": fin["name"],
            "exchange": fin["exchange"],
            "currency": fin["currency"],
            "industry": fin["industry"],
            "sub_industry": fin["sub_industry"],
            "concepts": ov["concepts"],
            "feed_status": self.feed_status,
            "quote": {
                **q,
                "latest": round(latest_px, 2),
                "high": round(day_hi, 2),
                "low": round(day_lo, 2),
                "volume": day_vol,
                "avg_vol_30d": round(avg_vol_30, 0),
                "high_52w": round(hi_52w, 2),
                "low_52w": round(lo_52w, 2),
            },
            "news_card": anns[0] if anns else {
                "code": c,
                "sec_name": fin["name"],
                "report_date": self.trade_date or "2026-12-04",
                "title": f"{fin['name']}：关于公司核心业务经营进展及机构投资者调研纪要披露公告",
                "pdf_url": "",
            },
            "announcements": anns[:15],
            "key_stats": {
                "next_earnings": f"{earn['next_days']}天后",
                "market_cap_yi": kf["market_cap_yi"],
                "div_yield_ttm": kf["div_yield_ttm"],
                "pe_ttm": kf["pe_ttm"],
                "basic_eps_ttm": kf["basic_eps_ttm"],
                "float_shares_yi": ov["ownership"]["float_shares_yi"],
                "beta_1y": fin["beta_1y"],
            },
            "eps_mini": {
                "periods": earn["quarterly"]["periods"][:5],
                "reported": earn["quarterly"]["eps_reported"][:5],
                "estimate": earn["quarterly"]["eps_estimate"][:5],
            },
            "dividend_mini": {
                "payout_ttm": div["payout_ttm"],
                "retained_ttm": div["retained_ttm"],
                "yield_ttm": div["yield_ttm"],
                "last_amount": div["last_amount"],
                "last_ex_date": div["last_ex_date"],
                "last_pay_date": div["last_pay_date"],
            },
            "statements_mini": {
                "income": ov["profitability"],
                "balance": ov["balance_mini"],
                "cashflow": ov["cashflow_mini"],
            },
            "performance": perf_tiles,
            "seasonality_mini": season_mini,
            "tech_gauge": tech["gauges"]["summary"],
            "analyst_gauge": earn["analyst"],
            "bonds_mini": bonds["bonds"][:3],
            "options_mini": opts["expiry_summary"][:5],
            "peers": top_peers,
            "note": self.notes.get(c, {"code": c, "note": "", "target_price_high": 0, "target_price_low": 0, "watch_ma5": True}),
        }

    def get_seasonality(self, code: str) -> dict[str, Any]:
        c = self._ensure_symbol_loaded(code)
        bars_d = self._get_bars_for_tf(c, "D", limit=1850)
        res = compute_seasonality(bars_d, code=c)
        res["name"] = self.names.get(c, c)
        return res

    def get_technicals(self, code: str, timeframe: str = "1D") -> dict[str, Any]:
        c = self._ensure_symbol_loaded(code)
        tf_map = {
            "1m": "1m",
            "5m": "5m",
            "15m": "15m",
            "30m": "30m",
            "1h": "60m",
            "60m": "60m",
            "2h": "2h",
            "4h": "4h",
            "1D": "D",
            "D": "D",
            "1W": "W",
            "W": "W",
            "1M": "M",
            "M": "M",
        }
        norm = tf_map.get(timeframe, "D")
        bars = self._get_bars_for_tf(c, norm if norm != "1m" else "5m", limit=300)
        res = compute_tv_technicals(bars, timeframe=timeframe)
        res["code"] = c
        res["name"] = self.names.get(c, c)
        return res

    def get_bonds(self, code: str) -> dict[str, Any]:
        c = self._ensure_symbol_loaded(code)
        return build_bonds_payload(c, self.names.get(c, c))

    def get_options(self, code: str) -> dict[str, Any]:
        c = self._ensure_symbol_loaded(code)
        fin = self.get_financials(c)
        return build_options_payload(c, fin["name"], fin["price"])

    # ---- Hub Views: Screener, Heatmaps, Calendar, Yield Curve, Layouts & Portfolio ----
    def get_screener(
        self,
        query: str = "",
        industry: str = "ALL",
        cap_filter: str = "ALL",
        pct_filter: str = "ALL",
        sort_by: str = "cap",
        sort_dir: str = "desc",
        limit: int = 150,
    ) -> dict[str, Any]:
        with self._lock:
            stocks = [it for it in self.universe_map.values() if it.get("asset_type") == "stock"]

        industries = sorted({s.get("l1", "其他") for s in stocks if s.get("l1")})
        q = query.strip().upper()
        filtered: list[dict[str, Any]] = []
        for s in stocks:
            if q and (q not in s["code"].upper() and q not in s["name"].upper() and q not in s.get("l2", "").upper()):
                continue
            if industry and industry != "ALL" and s.get("l1") != industry:
                continue
            cap_yi = float(s.get("cap") or 0.0) / 1e8
            pct = float(s.get("pct") or 0.0)
            if cap_filter == "MEGA" and cap_yi < 1000:
                continue
            if cap_filter == "LARGE" and not (300 <= cap_yi < 1000):
                continue
            if cap_filter == "MID" and not (100 <= cap_yi < 300):
                continue
            if cap_filter == "SMALL" and cap_yi >= 100:
                continue
            if pct_filter == "LIMIT_UP" and pct < 9.7:
                continue
            if pct_filter == "STRONG" and pct < 3.0:
                continue
            if pct_filter == "UP" and pct <= 0:
                continue
            if pct_filter == "DOWN" and pct >= 0:
                continue
            filtered.append(s)

        key_fn = {
            "cap": lambda x: float(x.get("cap") or 0.0),
            "pct": lambda x: float(x.get("pct") or 0.0),
            "amt": lambda x: float(x.get("amt") or 0.0),
            "last": lambda x: float(x.get("last") or 0.0),
            "pe": lambda x: float(x.get("pe") or 0.0),
            "pb": lambda x: float(x.get("pb") or 0.0),
        }.get(sort_by, lambda x: float(x.get("cap") or 0.0))

        filtered.sort(key=key_fn, reverse=(sort_dir != "asc"))

        rows = []
        for s in filtered[:limit]:
            c = s["code"]
            cap_yi = round(float(s.get("cap") or 0.0) / 1e8, 2)
            amt_yi = round(float(s.get("amt") or 0.0) / 1e8, 2)
            pe = float(s.get("pe") or 0.0) or round(15.0 + (_seed(c) % 320) / 10.0, 2)
            pb = float(s.get("pb") or 0.0) or round(1.6 + (_seed(c) % 60) / 10.0, 2)
            roe = float(s.get("roe") or 0.0) or round(min(42.0, pb / max(pe, 4.0) * 100.0), 2)
            pct = float(s.get("pct") or 0.0)
            tech_sig = "强力买入" if pct >= 4.0 else ("买入" if pct >= 0.8 else ("卖出" if pct <= -2.0 else "中立"))
            rows.append({
                "code": c,
                "name": s["name"],
                "l1": s.get("l1", ""),
                "l2": s.get("l2", ""),
                "last": s["last"],
                "pct": pct,
                "amt_yi": amt_yi,
                "cap_yi": cap_yi,
                "pe": pe,
                "pb": pb,
                "roe": roe,
                "tech_rating": tech_sig,
            })

        return {
            "total_matched": len(filtered),
            "total_universe": len(stocks),
            "industries": industries,
            "rows": rows,
        }

    def get_heatmap(self, board: str = "", kind: str = "stock") -> dict[str, Any]:
        if kind == "etf":
            with self._lock:
                return self.etf_heatmap or get_default_etf_heatmap(self.trade_date or "2026-12-04")

        with self._lock:
            hm = self.heatmap_snapshot
            if hm and hm.get("groups"):
                if board:
                    binfo = (hm.get("boards") or {}).get(board)
                    if not binfo:
                        return {"error": f"Unknown board: {board}"}
                    return {
                        "level": "stocks",
                        "kind": "stock",
                        "board": {"code": binfo["code"], "name": binfo["name"], "l1": binfo["l1"], "pct": binfo["pct"]},
                        "groups": [{"name": binfo["name"], "items": binfo["items"]}],
                        "quote_time": hm.get("quote_time", ""),
                        "total_stocks": len(binfo["items"]),
                    }
                return {
                    "level": "boards",
                    "kind": "stock",
                    "groups": hm["groups"],
                    "quote_time": hm.get("quote_time", ""),
                    "total_stocks": hm.get("total_stocks", 0),
                }
            secs = self.market_sentiment.get("sectors", [])
            items = [
                {
                    "code": s["name"],
                    "name": s["name"],
                    "l1": "全部行业",
                    "pct": s.get("avg_pct", 0.0),
                    "amt": max(1, s.get("count", 10)) * 1e8,
                    "cap": max(1, s.get("count", 10)) * 1e9,
                    "count": s.get("count", 0),
                    "up_ratio": s.get("up_ratio", 0.0),
                }
                for s in secs
            ]
            return {
                "level": "boards",
                "kind": "stock",
                "groups": [{"name": "同花顺行业", "items": items}],
                "quote_time": self.trade_date or "",
                "total_stocks": self.market_sentiment.get("total_stocks", 0),
            }

    def get_calendar(self, week_offset: int = 0) -> dict[str, Any]:
        live_ipos = self.store.load_hub_cache("ipo_calendar") if week_offset == 0 else None
        return build_calendar_payload(week_offset=week_offset, live_ipos=live_ipos)

    def get_yield_curves(self) -> dict[str, Any]:
        return build_yield_curves()

    def get_global_radar(self) -> dict[str, Any]:
        """02. Global Radar · 全球市场雷达 (3x3 Cross-Asset Dashboard)."""
        cards = []
        for code, label, a_type in GLOBAL_BENCHMARKS:
            chart = self.get_chart_data(code, timeframe="D", limit=90)
            candles = chart.get("candles") or []
            u = self.universe_map.get(code, {})
            last_px = candles[-1]["close"] if candles else float(u.get("last") or 0.0)
            prev_px = candles[-2]["close"] if len(candles) >= 2 else last_px
            pct = round((last_px / prev_px - 1.0) * 100.0, 2) if prev_px > 0 else float(u.get("pct") or 0.0)
            cards.append({
                "code": code,
                "symbol": code.split(".")[0],
                "name": label,
                "asset_type": a_type,
                "latest": round(last_px, 4 if code.endswith(".FX") else (3 if code.endswith(".GBM") else 2)),
                "change_pct": pct,
                "candles": candles[-70:],
            })
        return {"items": cards}

    def get_sector_rotation(self) -> dict[str, Any]:
        """04. Sector Rotation · 板块轮动 (Heatmap + Top 8 Sector K-lines + Relative Performance Flow)."""
        with self._lock:
            secs = list(self.market_sentiment.get("sectors") or [])
            boards = (self.heatmap_snapshot or {}).get("boards") or {}

        # Pick top 8 representative sectors (4 leaders + 4 active rotation sectors)
        chosen_secs = secs[:8] if len(secs) >= 8 else secs
        mini_charts = []
        rel_curves = []

        for s in chosen_secs[:8]:
            sec_name = s["name"]
            leader_code = s.get("leader_code") or "300033.SZ"
            # Find biggest cap stock in that sector from boards if available
            sec_stocks = []
            for b in boards.values():
                if b.get("l1") == sec_name:
                    sec_stocks.extend(b.get("items", []))
            if sec_stocks:
                sec_stocks.sort(key=lambda x: x.get("cap", 0.0), reverse=True)
                proxy_code = sec_stocks[0]["code"]
                proxy_name = sec_stocks[0]["name"]
            else:
                proxy_code = leader_code
                proxy_name = s.get("leader_name", sec_name)

            c_data = self.get_chart_data(proxy_code, timeframe="D", limit=60)
            candles = c_data.get("candles") or []
            mini_charts.append({
                "sector": sec_name,
                "avg_pct": s.get("avg_pct", 0.0),
                "up_ratio": s.get("up_ratio", 50.0),
                "proxy_code": proxy_code,
                "proxy_name": proxy_name,
                "candles": candles[-45:],
                "ma10": (c_data.get("ma10") or [])[-45:],
            })
            if candles:
                base_c = float(candles[0]["close"]) or 1.0
                rel_curves.append({
                    "sector": sec_name,
                    "pct": s.get("avg_pct", 0.0),
                    "points": [
                        {"time": b["raw_time"][:10], "pct": round((float(b["close"]) / base_c - 1.0) * 100.0, 2)}
                        for b in candles[-45:]
                    ],
                })

        return {
            "mini_charts": mini_charts,
            "relative_flows": rel_curves,
        }

    def run_quant_backtest(
        self,
        code: str,
        timeframe: str = "D",
        strategy_id: str = "supertrend",
        script_code: str = "",
    ) -> dict[str, Any]:
        c = self._ensure_symbol_loaded(code)
        bars = self._get_bars_for_tf(c, timeframe, limit=400)
        res = run_backtest(bars, strategy_id=strategy_id, script_code=script_code)
        res["code"] = c
        res["name"] = self.names.get(c, c)
        res["timeframe"] = timeframe
        res["candles"] = bars
        return res

    def get_portfolio_summary(self) -> dict[str, Any]:
        positions = self.store.load_portfolio()
        enriched = []
        total_mkt_val = 0.0
        total_cost_val = 0.0
        day_pnl_total = 0.0

        for pos in positions:
            c = self._ensure_symbol_loaded(pos["code"])
            with self._lock:
                st = self.analytics.states.get(c)
                u = self.universe_map.get(c, {})
                q = st.to_summary(self.fundamentals.get(c)) if st else {}
            px = float(q.get("latest") or u.get("last") or pos["avg_cost"])
            pct = float(q.get("change_pct") or u.get("pct") or 0.0)
            pre = px / (1.0 + pct / 100.0) if pct != -100 else px
            sh = pos["shares"]
            mkt_v = sh * px
            cost_v = sh * pos["avg_cost"]
            pnl = mkt_v - cost_v
            pnl_pct = (pnl / cost_v * 100.0) if cost_v > 0 else 0.0
            day_pnl = sh * (px - pre)

            total_mkt_val += mkt_v
            total_cost_val += cost_v
            day_pnl_total += day_pnl

            enriched.append({
                **pos,
                "name": self.names.get(c, pos["name"]),
                "latest": round(px, 3 if px < 10 else 2),
                "day_pct": round(pct, 2),
                "market_value": round(mkt_v, 2),
                "cost_value": round(cost_v, 2),
                "pnl": round(pnl, 2),
                "pnl_pct": round(pnl_pct, 2),
                "day_pnl": round(day_pnl, 2),
            })

        for row in enriched:
            row["weight_pct"] = round(row["market_value"] / total_mkt_val * 100.0, 2) if total_mkt_val > 0 else 0.0

        total_pnl = total_mkt_val - total_cost_val
        return {
            "positions": enriched,
            "total_market_value": round(total_mkt_val, 2),
            "total_cost_value": round(total_cost_val, 2),
            "total_pnl": round(total_pnl, 2),
            "total_pnl_pct": round(total_pnl / total_cost_val * 100.0, 2) if total_cost_val > 0 else 0.0,
            "day_pnl": round(day_pnl_total, 2),
        }

    def get_symbol_detail(self, code: str) -> dict[str, Any]:
        c = self._ensure_symbol_loaded(code)
        with self._lock:
            st = self.analytics.states.get(c)
            if st is None:
                return {"error": f"Unknown symbol: {c}"}
            funda = self.fundamentals.get(c, {})
            ind_name = funda.get("industry", "")
            sec = next(
                (s for s in self.market_sentiment.get("sectors", []) if s["name"] == ind_name),
                None,
            )
            anns = [a for a in self.announcements if a["code"] == c][:20]
            return {
                "quote": st.to_summary(funda, self.notes.get(c)),
                "fundamental": funda,
                "sector": sec,
                "announcements": anns,
                "note": self.notes.get(
                    c,
                    {
                        "code": c,
                        "note": "",
                        "target_price_high": 0,
                        "target_price_low": 0,
                        "watch_ma5": True,
                    },
                ),
            }

    # ---- AI 4D & Selected K-Line Segment Analysis ----
    def _build_ai_context(self, code: str) -> dict[str, Any]:
        c = self._ensure_symbol_loaded(code)
        with self._lock:
            st = self.analytics.states.get(c)
            funda = self.fundamentals.get(c, {})
            if not funda and c in self.universe_map:
                u = self.universe_map[c]
                funda = {
                    "code": c,
                    "name": u["name"],
                    "market_cap_yi": round(float(u.get("cap") or 0) / 1e8, 2),
                    "pe_ttm": u.get("pe") or 22.5,
                    "pb_mrq": u.get("pb") or 3.1,
                    "roe_ttm": u.get("roe") or 14.2,
                    "industry": u.get("l1", "--"),
                    "concepts": [u.get("l1", ""), u.get("l2", "")],
                }
            ind_name = funda.get("industry", "")
            sec = next((s for s in self.market_sentiment.get("sectors", []) if s["name"] == ind_name), {})
            anns = [a for a in self.announcements if a["code"] == c][:15]
            alerts = [a.to_dict() for a in self.analytics.alerts if a.code == c][:6]
            return {
                "quote": st.to_summary(funda, self.notes.get(c)) if st else {},
                "tech": st.daily_tech if st else {},
                "fundamental": funda,
                "market": self.market_sentiment,
                "sector": sec,
                "announcements": anns,
                "recent_alerts": alerts,
                "note": self.notes.get(c, {}),
            }

    def analyze_symbol_ai(self, code: str, question: str = "") -> dict[str, Any]:
        ctx = self._build_ai_context(code)
        return self.llm.analyze_symbol(ctx, question=question)

    def analyze_segment_ai(
        self,
        code: str,
        timeframe: str,
        start_time: str,
        end_time: str,
        bars_override: list[dict[str, Any]] | None = None,
        question: str = "",
    ) -> dict[str, Any]:
        c = self._ensure_symbol_loaded(code)
        ctx = self._build_ai_context(c)
        all_bars = self._get_bars_for_tf(c, timeframe, limit=600)
        if bars_override:
            seg_bars = bars_override
            prior_bars = []
        else:
            s_key = str(start_time)
            e_key = str(end_time)
            if s_key > e_key:
                s_key, e_key = e_key, s_key
            seg_indices = [
                i for i, b in enumerate(all_bars)
                if s_key <= str(b.get("time", "")) <= e_key or s_key[:10] <= str(b.get("time", ""))[:10] <= e_key[:10]
            ]
            if seg_indices:
                i0, i1 = seg_indices[0], seg_indices[-1]
                seg_bars = all_bars[i0:i1 + 1]
                prior_bars = all_bars[max(0, i0 - 10):i0]
            else:
                seg_bars = all_bars[-15:]
                prior_bars = all_bars[-25:-15]

        segment_payload = {
            "timeframe": timeframe,
            "start_time": start_time,
            "end_time": end_time,
            "bars": seg_bars,
            "prior_bars": prior_bars,
        }
        return self.llm.analyze_segment(ctx, segment_payload, question=question)

    # ---- Full State Snapshot for Web SSE ----
    def snapshot(self, code: str | None = None) -> dict[str, Any]:
        if code:
            self._ensure_symbol_loaded(code)
        with self._lock:
            now = time.time()
            recent = [t for t in self.tick_timestamps if now - t <= 3.0]
            tps = len(recent) / 3.0
            lats = list(self.latencies_ms)
            last_lat = lats[-1] if lats else 0.0

            sel_code = code if (code and code in self.analytics.states) else self.selected_code
            indices = [
                self.analytics.states[c].to_summary()
                for c, _ in CORE_INDICES
                if c in self.analytics.states
            ]
            stocks = [
                self.analytics.states[c].to_summary(self.fundamentals.get(c), self.notes.get(c))
                for c in self.analytics.order
                if c not in INDEX_CODES
            ]

            sel_st = self.analytics.states.get(sel_code)
            sel_funda = self.fundamentals.get(sel_code, {})
            sel_ind = sel_funda.get("industry", "")
            sel_sector = next(
                (s for s in self.market_sentiment.get("sectors", []) if s["name"] == sel_ind),
                None,
            )
            sel_anns = [a for a in self.announcements if a["code"] == sel_code][:12]

            all_alerts = [a.to_dict() for a in list(self.analytics.alerts)[:100]]
            unacked = [a for a in all_alerts if not a["ack"]]

            progress = (
                (self.current_frame_idx / self.total_frames * 100.0)
                if self.mode == "replay" and self.total_frames > 0
                else 0.0
            )
            return {
                "mode": self.mode,
                "status": self.feed_status,
                "paused": self.is_paused,
                "trade_date": self.trade_date or "",
                "market_clock": self.market_clock,
                "speed": self.speed,
                "poll_interval": self.config.poll_interval,
                "total_ticks": self.total_ticks,
                "ticks_per_sec": round(tps, 1),
                "latency_ms": round(last_lat, 1),
                "progress_pct": round(progress, 2),
                "frame_idx": self.current_frame_idx,
                "total_frames": self.total_frames,
                "selected_code": sel_code,
                "quota": self.quota_info.get("QuotesDataStat", {}),
                "last_error": self.last_error,
                "llm": self.llm.status(),
                "watchlist_groups": self.get_watchlist_groups(),
                "indices": indices,
                "stocks": stocks,
                "market_sentiment": {
                    k: v for k, v in self.market_sentiment.items() if k != "sectors"
                },
                "sectors": self.market_sentiment.get("sectors", []),
                "selected": {
                    "quote": sel_st.to_summary(sel_funda, self.notes.get(sel_code)) if sel_st else None,
                    "fundamental": sel_funda,
                    "sector": sel_sector,
                    "announcements": sel_anns,
                    "note": self.notes.get(sel_code, {"code": sel_code, "note": "", "target_price_high": 0, "target_price_low": 0, "watch_ma5": True}),
                },
                "all_announcements": self.announcements[:80],
                "unacked_alerts": unacked[:20],
                "alerts": all_alerts,
                "custom_alerts": self.custom_alerts.list_rules(),
                "tape": list(self.analytics.trade_tape)[:40],
                "strategy_presets": [{"id": k, "name": v["name"], "code": v["code"]} for k, v in STRATEGY_PRESETS.items()],
            }
