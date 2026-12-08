"""SQLite-backed store for ticks, bars, fundamentals, financial packs, watchlist, portfolio, alerts & hub caches."""

from __future__ import annotations

import contextlib
import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

from .config import DEFAULT_DB_PATH, DEFAULT_NAMES, DEFAULT_TYPES, DEFAULT_WATCHLIST_GROUPS
from .models import OrderLevel, Tick


class TickStore:
    """Thread-safe SQLite store (WAL mode) for market data, financials, watchlist and user state."""

    def __init__(self, db_path: Path = DEFAULT_DB_PATH):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._init_schema()

    @contextlib.contextmanager
    def _connect(self):
        conn = sqlite3.connect(str(self.db_path), timeout=30.0)
        try:
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute("PRAGMA synchronous=NORMAL;")
            conn.execute("PRAGMA cache_size=-32000;")
            with conn:
                yield conn
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS symbols (
                    code TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    asset_type TEXT NOT NULL DEFAULT 'stock',
                    upper_limit REAL NOT NULL DEFAULT 0.0,
                    down_limit REAL NOT NULL DEFAULT 0.0,
                    updated_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS ticks (
                    trade_date TEXT NOT NULL,
                    ts TEXT NOT NULL,
                    ts_epoch REAL NOT NULL,
                    code TEXT NOT NULL,
                    pre_close REAL NOT NULL,
                    open REAL NOT NULL,
                    high REAL NOT NULL,
                    low REAL NOT NULL,
                    latest REAL NOT NULL,
                    volume REAL NOT NULL,
                    amount REAL NOT NULL,
                    delta_vol REAL NOT NULL DEFAULT 0.0,
                    delta_amt REAL NOT NULL DEFAULT 0.0,
                    trade_num INTEGER NOT NULL DEFAULT 0,
                    trade_type INTEGER NOT NULL DEFAULT 0,
                    bids_json TEXT NOT NULL DEFAULT '[]',
                    asks_json TEXT NOT NULL DEFAULT '[]',
                    PRIMARY KEY (trade_date, ts, code)
                );

                CREATE INDEX IF NOT EXISTS idx_ticks_replay
                    ON ticks (trade_date, ts_epoch, code);

                CREATE TABLE IF NOT EXISTS bars (
                    code TEXT NOT NULL,
                    timeframe TEXT NOT NULL,
                    bar_time TEXT NOT NULL,
                    open REAL NOT NULL,
                    high REAL NOT NULL,
                    low REAL NOT NULL,
                    close REAL NOT NULL,
                    volume REAL NOT NULL,
                    amount REAL NOT NULL,
                    change_pct REAL NOT NULL DEFAULT 0.0,
                    turnover_ratio REAL NOT NULL DEFAULT 0.0,
                    PRIMARY KEY (code, timeframe, bar_time)
                );

                CREATE INDEX IF NOT EXISTS idx_bars_lookup
                    ON bars (code, timeframe, bar_time);

                CREATE TABLE IF NOT EXISTS fundamentals (
                    code TEXT PRIMARY KEY,
                    trade_date TEXT NOT NULL,
                    data_json TEXT NOT NULL,
                    updated_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS financial_packs (
                    code TEXT PRIMARY KEY,
                    trade_date TEXT NOT NULL,
                    data_json TEXT NOT NULL,
                    updated_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS hub_cache (
                    cache_key TEXT PRIMARY KEY,
                    data_json TEXT NOT NULL,
                    updated_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS watchlist_items (
                    code TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    group_key TEXT NOT NULL DEFAULT 'STOCKS',
                    asset_type TEXT NOT NULL DEFAULT 'stock',
                    sort_order INTEGER NOT NULL DEFAULT 100,
                    added_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS portfolio_positions (
                    code TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    shares REAL NOT NULL DEFAULT 0.0,
                    avg_cost REAL NOT NULL DEFAULT 0.0,
                    note TEXT NOT NULL DEFAULT '',
                    updated_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS announcements (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    code TEXT NOT NULL,
                    sec_name TEXT NOT NULL,
                    report_date TEXT NOT NULL,
                    ctime TEXT NOT NULL,
                    title TEXT NOT NULL,
                    pdf_url TEXT NOT NULL,
                    UNIQUE(code, ctime, title)
                );

                CREATE INDEX IF NOT EXISTS idx_ann_code_date
                    ON announcements (code, ctime DESC);

                CREATE TABLE IF NOT EXISTS market_sentiment (
                    trade_date TEXT PRIMARY KEY,
                    data_json TEXT NOT NULL,
                    updated_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS watch_notes (
                    code TEXT PRIMARY KEY,
                    note TEXT NOT NULL DEFAULT '',
                    target_price_high REAL NOT NULL DEFAULT 0.0,
                    target_price_low REAL NOT NULL DEFAULT 0.0,
                    watch_ma5 INTEGER NOT NULL DEFAULT 1,
                    updated_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS heatmap_snapshot (
                    trade_date TEXT PRIMARY KEY,
                    data_json TEXT NOT NULL,
                    updated_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS custom_alerts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    code TEXT NOT NULL,
                    name TEXT NOT NULL,
                    left_json TEXT NOT NULL,
                    op TEXT NOT NULL,
                    right_json TEXT NOT NULL,
                    period TEXT NOT NULL DEFAULT 'D',
                    mode TEXT NOT NULL DEFAULT 'once',
                    enabled INTEGER NOT NULL DEFAULT 1,
                    note TEXT NOT NULL DEFAULT '',
                    fire_count INTEGER NOT NULL DEFAULT 0,
                    last_fired_at REAL,
                    created_at REAL NOT NULL,
                    spec_json TEXT NOT NULL DEFAULT ''
                );

                CREATE TABLE IF NOT EXISTS gpt_oauth_accounts (
                    id TEXT PRIMARY KEY,
                    label TEXT NOT NULL DEFAULT '',
                    owner TEXT NOT NULL DEFAULT '',
                    email TEXT NOT NULL DEFAULT '',
                    account_id TEXT NOT NULL DEFAULT '',
                    plan_type TEXT NOT NULL DEFAULT 'plus',
                    access_token TEXT NOT NULL DEFAULT '',
                    refresh_token TEXT NOT NULL DEFAULT '',
                    id_token TEXT NOT NULL DEFAULT '',
                    expires_at REAL NOT NULL DEFAULT 0.0,
                    enabled INTEGER NOT NULL DEFAULT 1,
                    priority INTEGER NOT NULL DEFAULT 100,
                    quota_json TEXT NOT NULL DEFAULT '{}',
                    stats_json TEXT NOT NULL DEFAULT '{}',
                    cooldown_until REAL NOT NULL DEFAULT 0.0,
                    last_error TEXT NOT NULL DEFAULT '',
                    last_used_at REAL NOT NULL DEFAULT 0.0,
                    last_refresh_at REAL NOT NULL DEFAULT 0.0,
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL
                );
                """
            )
            ca_cols = {r[1] for r in conn.execute("PRAGMA table_info(custom_alerts)").fetchall()}
            if "spec_json" not in ca_cols:
                conn.execute("ALTER TABLE custom_alerts ADD COLUMN spec_json TEXT NOT NULL DEFAULT ''")
        self._ensure_default_watchlist()
        self._ensure_default_portfolio()

    def _ensure_default_watchlist(self) -> None:
        with self._lock, self._connect() as conn:
            cnt = conn.execute("SELECT COUNT(*) FROM watchlist_items").fetchone()[0]
            if cnt > 0:
                return
            now = time.time()
            rows: list[tuple[Any, ...]] = []
            order = 1
            for g_key, _g_label, items in DEFAULT_WATCHLIST_GROUPS:
                for c, nm, a_type in items:
                    rows.append((c, nm, g_key, a_type, order, now))
                    order += 1
            conn.executemany(
                """
                INSERT OR IGNORE INTO watchlist_items (code, name, group_key, asset_type, sort_order, added_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                rows,
            )

    def _ensure_default_portfolio(self) -> None:
        with self._lock, self._connect() as conn:
            cnt = conn.execute("SELECT COUNT(*) FROM portfolio_positions").fetchone()[0]
            if cnt > 0:
                return
            now = time.time()
            seed = [
                ("300033.SZ", "同花顺", 600, 312.50, "AI金融终端核心持仓", now),
                ("600519.SH", "贵州茅台", 100, 1465.00, "底仓消费龙头", now),
                ("300750.SZ", "宁德时代", 500, 252.80, "储能与动力电池波段", now),
                ("002594.SZ", "比亚迪", 400, 276.40, "智驾出海主线", now),
                ("510300.SH", "沪深300ETF", 20000, 3.92, "宽基指数配置", now),
            ]
            conn.executemany(
                """
                INSERT OR IGNORE INTO portfolio_positions (code, name, shares, avg_cost, note, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                seed,
            )

    # ---- Watchlist ----
    def load_watchlist_items(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT code, name, group_key, asset_type, sort_order
                FROM watchlist_items
                ORDER BY sort_order ASC, added_at ASC
                """
            ).fetchall()
        return [
            {
                "code": r[0],
                "name": r[1],
                "group": r[2],
                "asset_type": r[3],
                "sort_order": int(r[4]),
            }
            for r in rows
        ]

    def add_watchlist_item(
        self,
        code: str,
        name: str,
        group_key: str = "STOCKS",
        asset_type: str = "stock",
    ) -> dict[str, Any]:
        now = time.time()
        with self._lock, self._connect() as conn:
            mx = conn.execute("SELECT COALESCE(MAX(sort_order), 0) FROM watchlist_items").fetchone()[0]
            order = int(mx) + 1
            conn.execute(
                """
                INSERT INTO watchlist_items (code, name, group_key, asset_type, sort_order, added_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(code) DO UPDATE SET
                    name = excluded.name,
                    group_key = excluded.group_key
                """,
                (code, name, group_key, asset_type, order, now),
            )
        return {"code": code, "name": name, "group": group_key, "asset_type": asset_type}

    def remove_watchlist_item(self, code: str) -> bool:
        with self._lock, self._connect() as conn:
            cur = conn.execute("DELETE FROM watchlist_items WHERE code = ?", (code,))
            return cur.rowcount > 0

    # ---- Portfolio ----
    def load_portfolio(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT code, name, shares, avg_cost, note, updated_at
                FROM portfolio_positions
                ORDER BY updated_at DESC
                """
            ).fetchall()
        return [
            {
                "code": r[0],
                "name": r[1],
                "shares": float(r[2]),
                "avg_cost": float(r[3]),
                "note": r[4] or "",
                "updated_at": float(r[5]),
            }
            for r in rows
        ]

    def upsert_position(self, code: str, name: str, shares: float, avg_cost: float, note: str = "") -> dict[str, Any]:
        now = time.time()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO portfolio_positions (code, name, shares, avg_cost, note, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (code, name, float(shares), float(avg_cost), note.strip(), now),
            )
        return {"code": code, "name": name, "shares": float(shares), "avg_cost": float(avg_cost), "note": note.strip()}

    def delete_position(self, code: str) -> bool:
        with self._lock, self._connect() as conn:
            cur = conn.execute("DELETE FROM portfolio_positions WHERE code = ?", (code,))
            return cur.rowcount > 0

    def sync_portfolio_positions(
        self,
        items: list[dict[str, Any]],
        mode: str = "merge",
    ) -> dict[str, int]:
        """Atomically merge or replace portfolio positions (used by OCR screenshot import)."""
        now = time.time()
        inserted = 0
        updated = 0
        removed = 0
        with self._lock, self._connect() as conn:
            existing = {
                r[0]: (float(r[1]), float(r[2]))
                for r in conn.execute("SELECT code, shares, avg_cost FROM portfolio_positions").fetchall()
            }
            incoming_codes: set[str] = set()
            for it in items:
                code = str(it.get("code") or "").strip().upper()
                if not code:
                    continue
                shares = float(it.get("shares") or 0.0)
                if shares <= 0:
                    continue
                avg_cost = float(it.get("avg_cost") or 0.0)
                name = str(it.get("name") or code).strip()
                note = str(it.get("note") or "").strip()
                incoming_codes.add(code)
                if code in existing:
                    updated += 1
                else:
                    inserted += 1
                conn.execute(
                    """
                    INSERT OR REPLACE INTO portfolio_positions (code, name, shares, avg_cost, note, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (code, name, shares, avg_cost, note, now),
                )
            if mode == "replace":
                for old_code in existing:
                    if old_code not in incoming_codes:
                        conn.execute("DELETE FROM portfolio_positions WHERE code = ?", (old_code,))
                        removed += 1
        return {"inserted": inserted, "updated": updated, "removed": removed}

    # ---- Financial Packs & Hub Cache ----
    def save_financial_pack(self, code: str, trade_date: str, payload: dict[str, Any]) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO financial_packs (code, trade_date, data_json, updated_at)
                VALUES (?, ?, ?, ?)
                """,
                (code, trade_date, json.dumps(payload, ensure_ascii=False, separators=(",", ":")), time.time()),
            )

    def load_financial_pack(self, code: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute("SELECT data_json FROM financial_packs WHERE code = ?", (code,)).fetchone()
        return json.loads(row[0]) if row else None

    def save_hub_cache(self, key: str, payload: Any) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO hub_cache (cache_key, data_json, updated_at)
                VALUES (?, ?, ?)
                """,
                (key, json.dumps(payload, ensure_ascii=False, separators=(",", ":")), time.time()),
            )

    def load_hub_cache(self, key: str) -> Any | None:
        with self._connect() as conn:
            row = conn.execute("SELECT data_json FROM hub_cache WHERE cache_key = ?", (key,)).fetchone()
        return json.loads(row[0]) if row else None

    # ---- Symbols ----
    def upsert_symbols(
        self,
        names: dict[str, str],
        limits: dict[str, tuple[float, float]] | None = None,
    ) -> None:
        limits = limits or {}
        now = time.time()
        rows = [
            (
                code,
                name,
                DEFAULT_TYPES.get(code, "stock"),
                limits.get(code, (0.0, 0.0))[0],
                limits.get(code, (0.0, 0.0))[1],
                now,
            )
            for code, name in names.items()
        ]
        with self._lock, self._connect() as conn:
            conn.executemany(
                """
                INSERT INTO symbols (code, name, asset_type, upper_limit, down_limit, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(code) DO UPDATE SET
                    name = excluded.name,
                    asset_type = excluded.asset_type,
                    upper_limit = CASE WHEN excluded.upper_limit > 0 THEN excluded.upper_limit ELSE symbols.upper_limit END,
                    down_limit = CASE WHEN excluded.down_limit > 0 THEN excluded.down_limit ELSE symbols.down_limit END,
                    updated_at = excluded.updated_at
                """,
                rows,
            )

    def get_symbol_meta(self) -> dict[str, tuple[str, float, float]]:
        with self._connect() as conn:
            rows = conn.execute("SELECT code, name, upper_limit, down_limit FROM symbols").fetchall()
        meta = {c: (n, 0.0, 0.0) for c, n in DEFAULT_NAMES.items()}
        for code, name, up, dn in rows:
            meta[code] = (name, float(up or 0.0), float(dn or 0.0))
        return meta

    # ---- Ticks ----
    def save_ticks(self, ticks: list[Tick]) -> int:
        if not ticks:
            return 0
        rows = [
            (
                t.trade_date,
                t.ts,
                t.ts_epoch,
                t.code,
                t.pre_close,
                t.open,
                t.high,
                t.low,
                t.latest,
                t.volume,
                t.amount,
                t.delta_vol,
                t.delta_amt,
                t.trade_num,
                t.trade_type,
                json.dumps([[lv.price, lv.size] for lv in t.bids], separators=(",", ":")),
                json.dumps([[lv.price, lv.size] for lv in t.asks], separators=(",", ":")),
            )
            for t in ticks
        ]
        with self._lock, self._connect() as conn:
            conn.executemany(
                """
                INSERT OR REPLACE INTO ticks (
                    trade_date, ts, ts_epoch, code,
                    pre_close, open, high, low, latest,
                    volume, amount, delta_vol, delta_amt,
                    trade_num, trade_type, bids_json, asks_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rows,
            )
        return len(rows)

    def list_dates(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT trade_date, COUNT(*) AS cnt, COUNT(DISTINCT code) AS syms,
                       MIN(ts) AS first_ts, MAX(ts) AS last_ts
                FROM ticks
                GROUP BY trade_date
                ORDER BY trade_date DESC
                """
            ).fetchall()
        return [
            {
                "trade_date": r[0],
                "tick_count": r[1],
                "symbol_count": r[2],
                "first_ts": r[3],
                "last_ts": r[4],
            }
            for r in rows
        ]

    def load_replay_frames(
        self,
        trade_date: str,
        codes: list[str] | None = None,
        start_time: str = "09:25:00",
        end_time: str = "15:05:00",
    ) -> list[tuple[float, str, list[Tick]]]:
        meta = self.get_symbol_meta()
        start_ts = f"{trade_date} {start_time}"
        end_ts = f"{trade_date} {end_time}"

        params: list[Any] = [trade_date, start_ts, end_ts]
        code_filter = ""
        if codes:
            placeholders = ",".join("?" for _ in codes)
            code_filter = f" AND code IN ({placeholders})"
            params.extend(codes)

        query = f"""
            SELECT trade_date, ts, ts_epoch, code,
                   pre_close, open, high, low, latest,
                   volume, amount, delta_vol, delta_amt,
                   trade_num, trade_type, bids_json, asks_json
            FROM ticks
            WHERE trade_date = ? AND ts >= ? AND ts <= ? {code_filter}
            ORDER BY ts_epoch ASC, code ASC
        """

        frames: list[tuple[float, str, list[Tick]]] = []
        cur_epoch: float | None = None
        cur_ts: str = ""
        cur_batch: list[Tick] = []

        with self._connect() as conn:
            for row in conn.execute(query, params):
                tdate, ts, ts_epoch, code = row[0], row[1], float(row[2]), row[3]
                name, up_lim, dn_lim = meta.get(code, (DEFAULT_NAMES.get(code, code), 0.0, 0.0))
                bids = [OrderLevel(p, s) for p, s in json.loads(row[15])]
                asks = [OrderLevel(p, s) for p, s in json.loads(row[16])]
                tick = Tick(
                    code=code,
                    name=name,
                    trade_date=tdate,
                    ts=ts,
                    ts_epoch=ts_epoch,
                    pre_close=float(row[4]),
                    open=float(row[5]),
                    high=float(row[6]),
                    low=float(row[7]),
                    latest=float(row[8]),
                    volume=float(row[9]),
                    amount=float(row[10]),
                    delta_vol=float(row[11]),
                    delta_amt=float(row[12]),
                    trade_num=int(row[13]),
                    trade_type=int(row[14]),
                    upper_limit=up_lim,
                    down_limit=dn_lim,
                    bids=bids,
                    asks=asks,
                    source="replay",
                )
                if cur_epoch is None:
                    cur_epoch, cur_ts, cur_batch = ts_epoch, ts, [tick]
                elif ts_epoch == cur_epoch:
                    cur_batch.append(tick)
                else:
                    frames.append((cur_epoch, cur_ts, cur_batch))
                    cur_epoch, cur_ts, cur_batch = ts_epoch, ts, [tick]

        if cur_batch and cur_epoch is not None:
            frames.append((cur_epoch, cur_ts, cur_batch))
        return frames

    # ---- Multi-timeframe Historical Bars ----
    def save_bars(self, code: str, timeframe: str, bars: list[dict[str, Any]]) -> int:
        if not bars:
            return 0
        rows = [
            (
                code,
                timeframe,
                b["time"],
                float(b["open"]),
                float(b["high"]),
                float(b["low"]),
                float(b["close"]),
                float(b.get("volume", 0.0)),
                float(b.get("amount", 0.0)),
                float(b.get("change_pct", 0.0)),
                float(b.get("turnover_ratio", 0.0)),
            )
            for b in bars
        ]
        with self._lock, self._connect() as conn:
            conn.executemany(
                """
                INSERT OR REPLACE INTO bars (
                    code, timeframe, bar_time, open, high, low, close,
                    volume, amount, change_pct, turnover_ratio
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rows,
            )
        return len(rows)

    def load_bars(self, code: str, timeframe: str, before_time: str | None = None, limit: int = 1800) -> list[dict[str, Any]]:
        params: list[Any] = [code, timeframe]
        cond = ""
        if before_time:
            cond = " AND bar_time < ?"
            params.append(before_time)
        query = f"""
            SELECT bar_time, open, high, low, close, volume, amount, change_pct, turnover_ratio
            FROM bars
            WHERE code = ? AND timeframe = ? {cond}
            ORDER BY bar_time ASC
        """
        with self._connect() as conn:
            rows = conn.execute(query, params).fetchall()
        if limit and len(rows) > limit:
            rows = rows[-limit:]
        return [
            {
                "time": r[0],
                "open": float(r[1]),
                "high": float(r[2]),
                "low": float(r[3]),
                "close": float(r[4]),
                "volume": float(r[5]),
                "amount": float(r[6]),
                "change_pct": float(r[7]),
                "turnover_ratio": float(r[8]),
            }
            for r in rows
        ]

    # ---- Fundamentals ----
    def save_fundamentals(self, trade_date: str, data_by_code: dict[str, dict[str, Any]]) -> None:
        now = time.time()
        rows = [(c, trade_date, json.dumps(d, ensure_ascii=False), now) for c, d in data_by_code.items()]
        with self._lock, self._connect() as conn:
            conn.executemany(
                """
                INSERT OR REPLACE INTO fundamentals (code, trade_date, data_json, updated_at)
                VALUES (?, ?, ?, ?)
                """,
                rows,
            )

    def load_all_fundamentals(self) -> dict[str, dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute("SELECT code, data_json FROM fundamentals").fetchall()
        return {r[0]: json.loads(r[1]) for r in rows}

    # ---- Announcements ----
    def save_announcements(self, items: list[dict[str, Any]]) -> int:
        if not items:
            return 0
        rows = [
            (
                it["code"],
                it.get("sec_name", ""),
                it.get("report_date", ""),
                it.get("ctime", ""),
                it.get("title", ""),
                it.get("pdf_url", ""),
            )
            for it in items
        ]
        with self._lock, self._connect() as conn:
            conn.executemany(
                """
                INSERT OR IGNORE INTO announcements (code, sec_name, report_date, ctime, title, pdf_url)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                rows,
            )
        return len(rows)

    def load_announcements(self, code: str | None = None, limit: int = 60) -> list[dict[str, Any]]:
        with self._connect() as conn:
            if code:
                rows = conn.execute(
                    """
                    SELECT code, sec_name, report_date, ctime, title, pdf_url
                    FROM announcements WHERE code = ?
                    ORDER BY ctime DESC LIMIT ?
                    """,
                    (code, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT code, sec_name, report_date, ctime, title, pdf_url
                    FROM announcements
                    ORDER BY ctime DESC LIMIT ?
                    """,
                    (limit,),
                ).fetchall()
        return [
            {
                "code": r[0],
                "sec_name": r[1],
                "report_date": r[2],
                "ctime": r[3],
                "title": r[4],
                "pdf_url": r[5],
            }
            for r in rows
        ]

    # ---- Market & Sector Sentiment ----
    def save_market_sentiment(self, trade_date: str, payload: dict[str, Any]) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO market_sentiment (trade_date, data_json, updated_at)
                VALUES (?, ?, ?)
                """,
                (trade_date, json.dumps(payload, ensure_ascii=False), time.time()),
            )

    def load_market_sentiment(self, trade_date: str | None = None) -> dict[str, Any]:
        with self._connect() as conn:
            if trade_date:
                row = conn.execute(
                    "SELECT data_json FROM market_sentiment WHERE trade_date = ?", (trade_date,)
                ).fetchone()
            else:
                row = conn.execute(
                    "SELECT data_json FROM market_sentiment ORDER BY trade_date DESC LIMIT 1"
                ).fetchone()
        return json.loads(row[0]) if row else {}

    # ---- Watch Notes & Price Reminders ----
    def upsert_note(
        self,
        code: str,
        note: str,
        target_price_high: float = 0.0,
        target_price_low: float = 0.0,
        watch_ma5: bool = True,
    ) -> dict[str, Any]:
        now = time.time()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO watch_notes (code, note, target_price_high, target_price_low, watch_ma5, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (code, note.strip(), float(target_price_high or 0.0), float(target_price_low or 0.0), 1 if watch_ma5 else 0, now),
            )
        return {
            "code": code,
            "note": note.strip(),
            "target_price_high": float(target_price_high or 0.0),
            "target_price_low": float(target_price_low or 0.0),
            "watch_ma5": bool(watch_ma5),
            "updated_at": now,
        }

    def load_all_notes(self) -> dict[str, dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT code, note, target_price_high, target_price_low, watch_ma5, updated_at FROM watch_notes"
            ).fetchall()
        return {
            r[0]: {
                "code": r[0],
                "note": r[1],
                "target_price_high": float(r[2] or 0.0),
                "target_price_low": float(r[3] or 0.0),
                "watch_ma5": bool(r[4]),
                "updated_at": float(r[5] or 0.0),
            }
            for r in rows
        }

    # ---- Full A-Share Heatmap Snapshot (L1 -> L2 -> Constituent Stocks) ----
    def save_heatmap_snapshot(self, trade_date: str, payload: dict[str, Any]) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO heatmap_snapshot (trade_date, data_json, updated_at)
                VALUES (?, ?, ?)
                """,
                (trade_date, json.dumps(payload, ensure_ascii=False, separators=(",", ":")), time.time()),
            )

    def load_heatmap_snapshot(self, trade_date: str | None = None) -> dict[str, Any]:
        with self._connect() as conn:
            if trade_date:
                row = conn.execute(
                    "SELECT data_json FROM heatmap_snapshot WHERE trade_date = ?", (trade_date,)
                ).fetchone()
            else:
                row = conn.execute(
                    "SELECT data_json FROM heatmap_snapshot ORDER BY trade_date DESC LIMIT 1"
                ).fetchone()
        return json.loads(row[0]) if row else {}

    # ---- Composable Custom Alert Rules ----
    def load_custom_alerts(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, code, name, left_json, op, right_json, period, mode,
                       enabled, note, fire_count, last_fired_at, created_at, spec_json
                FROM custom_alerts
                ORDER BY id ASC
                """
            ).fetchall()
        out: list[dict[str, Any]] = []
        for r in rows:
            spec_raw = r[13] if len(r) > 13 else ""
            spec = json.loads(spec_raw) if spec_raw else None
            item: dict[str, Any] = {
                "id": int(r[0]),
                "code": r[1],
                "name": r[2],
                "left": json.loads(r[3]),
                "op": r[4],
                "right": json.loads(r[5]),
                "period": r[6],
                "mode": r[7],
                "enabled": bool(r[8]),
                "note": r[9] or "",
                "fire_count": int(r[10] or 0),
                "last_fired_at": r[11],
                "created_at": float(r[12] or 0.0),
            }
            if isinstance(spec, dict) and spec:
                item["spec"] = spec
                item["rule_type"] = "blocks"
            else:
                item["rule_type"] = "simple"
            out.append(item)
        return out

    def upsert_custom_alert(self, rule: dict[str, Any]) -> dict[str, Any]:
        now = time.time()
        rid = rule.get("id")
        left_s = json.dumps(rule.get("left") or {"src": "price"}, ensure_ascii=False, separators=(",", ":"))
        right_s = json.dumps(rule.get("right") or {"src": "value", "value": 0}, ensure_ascii=False, separators=(",", ":"))
        spec_obj = rule.get("spec")
        spec_s = json.dumps(spec_obj, ensure_ascii=False, separators=(",", ":")) if isinstance(spec_obj, dict) and spec_obj else ""
        with self._lock, self._connect() as conn:
            if rid:
                conn.execute(
                    """
                    UPDATE custom_alerts
                    SET code=?, name=?, left_json=?, op=?, right_json=?, period=?,
                        mode=?, enabled=?, note=?, fire_count=?, last_fired_at=?, spec_json=?
                    WHERE id=?
                    """,
                    (
                        rule["code"],
                        rule["name"],
                        left_s,
                        rule.get("op") or "gt",
                        right_s,
                        rule.get("period", "D"),
                        rule.get("mode", "once"),
                        1 if rule.get("enabled", True) else 0,
                        rule.get("note", ""),
                        int(rule.get("fire_count", 0)),
                        rule.get("last_fired_at"),
                        spec_s,
                        int(rid),
                    ),
                )
                out_id = int(rid)
            else:
                cur = conn.execute(
                    """
                    INSERT INTO custom_alerts
                        (code, name, left_json, op, right_json, period, mode, enabled, note, fire_count, last_fired_at, created_at, spec_json)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        rule["code"],
                        rule["name"],
                        left_s,
                        rule.get("op") or "gt",
                        right_s,
                        rule.get("period", "D"),
                        rule.get("mode", "once"),
                        1 if rule.get("enabled", True) else 0,
                        rule.get("note", ""),
                        int(rule.get("fire_count", 0)),
                        rule.get("last_fired_at"),
                        float(rule.get("created_at") or now),
                        spec_s,
                    ),
                )
                out_id = int(cur.lastrowid)
        out = dict(rule)
        out["id"] = out_id
        out.setdefault("created_at", now)
        if spec_obj:
            out["rule_type"] = "blocks"
        else:
            out.setdefault("rule_type", "simple")
        return out

    def delete_custom_alert(self, rule_id: int) -> bool:
        with self._lock, self._connect() as conn:
            cur = conn.execute("DELETE FROM custom_alerts WHERE id = ?", (int(rule_id),))
            return cur.rowcount > 0

    # ---- Shared ChatGPT OAuth Account Pool ----
    def load_oauth_accounts(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, label, owner, email, account_id, plan_type,
                       access_token, refresh_token, id_token, expires_at,
                       enabled, priority, quota_json, stats_json, cooldown_until,
                       last_error, last_used_at, last_refresh_at, created_at, updated_at
                FROM gpt_oauth_accounts
                ORDER BY priority ASC, created_at ASC
                """
            ).fetchall()
        out: list[dict[str, Any]] = []
        for r in rows:
            out.append(
                {
                    "id": r[0],
                    "label": r[1] or "",
                    "owner": r[2] or "",
                    "email": r[3] or "",
                    "account_id": r[4] or "",
                    "plan_type": r[5] or "plus",
                    "access_token": r[6] or "",
                    "refresh_token": r[7] or "",
                    "id_token": r[8] or "",
                    "expires_at": float(r[9] or 0.0),
                    "enabled": bool(r[10]),
                    "priority": int(r[11] or 100),
                    "quota": json.loads(r[12] or "{}"),
                    "stats": json.loads(r[13] or "{}"),
                    "cooldown_until": float(r[14] or 0.0),
                    "last_error": r[15] or "",
                    "last_used_at": float(r[16] or 0.0),
                    "last_refresh_at": float(r[17] or 0.0),
                    "created_at": float(r[18] or 0.0),
                    "updated_at": float(r[19] or 0.0),
                }
            )
        return out

    def upsert_oauth_account(self, acct: dict[str, Any]) -> dict[str, Any]:
        now = time.time()
        created = float(acct.get("created_at") or now)
        quota_s = json.dumps(acct.get("quota") or {}, ensure_ascii=False, separators=(",", ":"))
        stats_s = json.dumps(acct.get("stats") or {}, ensure_ascii=False, separators=(",", ":"))
        row = (
            str(acct["id"]),
            str(acct.get("label") or ""),
            str(acct.get("owner") or ""),
            str(acct.get("email") or ""),
            str(acct.get("account_id") or ""),
            str(acct.get("plan_type") or "plus"),
            str(acct.get("access_token") or ""),
            str(acct.get("refresh_token") or ""),
            str(acct.get("id_token") or ""),
            float(acct.get("expires_at") or 0.0),
            1 if acct.get("enabled", True) else 0,
            int(acct.get("priority") or 100),
            quota_s,
            stats_s,
            float(acct.get("cooldown_until") or 0.0),
            str(acct.get("last_error") or ""),
            float(acct.get("last_used_at") or 0.0),
            float(acct.get("last_refresh_at") or 0.0),
            created,
            now,
        )
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO gpt_oauth_accounts (
                    id, label, owner, email, account_id, plan_type,
                    access_token, refresh_token, id_token, expires_at,
                    enabled, priority, quota_json, stats_json, cooldown_until,
                    last_error, last_used_at, last_refresh_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                row,
            )
        out = dict(acct)
        out["created_at"] = created
        out["updated_at"] = now
        return out

    def delete_oauth_account(self, acct_id: str) -> bool:
        with self._lock, self._connect() as conn:
            cur = conn.execute("DELETE FROM gpt_oauth_accounts WHERE id = ?", (str(acct_id),))
            return cur.rowcount > 0
