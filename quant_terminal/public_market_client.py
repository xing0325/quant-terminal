"""Pure-stdlib public A-share market data client (Tencent + Eastmoney).

Zero third-party dependencies — works out-of-the-box on macOS (Python 3.9+),
Linux, and Windows without requiring the Linux-only iFinD C SDK or credentials.
Matches the interface of THSClient so MarketDataEngine and CLI work seamlessly.
"""

from __future__ import annotations

import json
import re
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from typing import Any

try:
    from zoneinfo import ZoneInfo

    _SHANGHAI_TZ = ZoneInfo("Asia/Shanghai")
except Exception:  # pragma: no cover - fallback when tzdata is absent
    _SHANGHAI_TZ = timezone(timedelta(hours=8))

from .config import DEFAULT_NAMES, DEFAULT_TYPES, INDEX_CODES
from .models import OrderLevel, Tick

_USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)

_TENCENT_LINE_RE = re.compile(r'v_([a-zA-Z]{2}\d{6})="([^"]*)"')

_TENCENT_SUFFIX_TO_PREFIX = {
    "SH": "sh",
    "SZ": "sz",
    "BJ": "bj",
}

_EASTMONEY_SUFFIX_TO_MKT = {
    "SH": "1",
    "SZ": "0",
    "BJ": "0",
}


def _f(val: Any, default: float = 0.0) -> float:
    if val is None or val == "":
        return default
    if isinstance(val, (int, float)):
        v = float(val)
        return default if (v != v) else v
    s = str(val).strip().replace(",", "").replace("%", "")
    if s in ("", "--", "-", "None", "nan", "NaN"):
        return default
    try:
        v = float(s)
        return default if (v != v) else v
    except (TypeError, ValueError):
        return default


def _to_tencent_sym(code: str) -> str | None:
    """Convert canonical code (e.g. '600519.SH') to Tencent symbol ('sh600519').

    Returns None for overseas, futures, FX, bond, or unsupported suffixes.
    """
    c = str(code or "").strip().upper()
    if "." not in c:
        return None
    sym, suffix = c.rsplit(".", 1)
    prefix = _TENCENT_SUFFIX_TO_PREFIX.get(suffix)
    if not prefix:
        return None
    if len(sym) != 6 or not sym.isdigit():
        return None
    return f"{prefix}{sym}"


def _to_eastmoney_secid(code: str) -> str | None:
    """Convert canonical code (e.g. '600519.SH') to Eastmoney secid ('1.600519').

    Returns None for overseas, futures, FX, bond, or unsupported suffixes.
    """
    c = str(code or "").strip().upper()
    if "." not in c:
        return None
    sym, suffix = c.rsplit(".", 1)
    mkt = _EASTMONEY_SUFFIX_TO_MKT.get(suffix)
    if mkt is None:
        return None
    if len(sym) != 6 or not sym.isdigit():
        return None
    return f"{mkt}.{sym}"


def _is_index_code(code: str) -> bool:
    """Return True if code is a Mainland A-share market index (volume reported in lots)."""
    c = str(code or "").strip().upper()
    if c in INDEX_CODES or DEFAULT_TYPES.get(c) == "index":
        return True
    if c.endswith(".SH") and c.startswith("000"):
        return True
    if c.endswith(".SZ") and c.startswith("399"):
        return True
    if c.endswith(".BJ") and c.startswith("899"):
        return True
    return False


def _is_etf_code(code: str) -> bool:
    c = str(code or "").strip().upper()
    if DEFAULT_TYPES.get(c) == "etf":
        return True
    if c.endswith(".SH") and c.startswith(("51", "56", "58")):
        return True
    if c.endswith(".SZ") and c.startswith("15"):
        return True
    return False


def _latest_beijing_weekday(ref_dt: datetime | None = None) -> str:
    """Return YYYY-MM-DD of the most recent Mon-Fri in Beijing time."""
    dt = ref_dt.astimezone(_SHANGHAI_TZ) if ref_dt else datetime.now(_SHANGHAI_TZ)
    while dt.weekday() >= 5:
        dt -= timedelta(days=1)
    return dt.strftime("%Y-%m-%d")


def _parse_ts_shanghai(ts_raw: str) -> tuple[str, str, float]:
    """Parse Tencent/Eastmoney timestamp into (trade_date, 'YYYY-MM-DD HH:MM:SS', ts_epoch)."""
    s = str(ts_raw or "").strip()
    dt: datetime | None = None
    if len(s) == 14 and s.isdigit():
        try:
            dt = datetime.strptime(s, "%Y%m%d%H%M%S").replace(tzinfo=_SHANGHAI_TZ)
        except ValueError:
            dt = None
    elif len(s) == 12 and s.isdigit():
        try:
            dt = datetime.strptime(s, "%Y%m%d%H%M").replace(tzinfo=_SHANGHAI_TZ)
        except ValueError:
            dt = None
    elif s:
        norm = s.replace("/", "-")
        for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
            try:
                dt = datetime.strptime(norm, fmt).replace(tzinfo=_SHANGHAI_TZ)
                break
            except ValueError:
                continue
    if dt is None:
        dt = datetime.now(_SHANGHAI_TZ)
    return dt.strftime("%Y-%m-%d"), dt.strftime("%Y-%m-%d %H:%M:%S"), dt.timestamp()


def _parse_tencent_amount(parts: list[str]) -> float:
    """Parse exact CNY turnover amount from Tencent quote fields parts[35] and parts[37].

    parts[37] is turnover in 10,000 CNY (万元).
    parts[35] is 'price/volume/amount' where amount is exact CNY for stocks/ETFs,
    but for some indices Tencent reports 万元 there too. Compare magnitudes to be 100% safe.
    """
    amt37_wan = _f(parts[37]) if len(parts) > 37 else 0.0
    amt37_cny = amt37_wan * 10000.0

    amt35 = 0.0
    if len(parts) > 35 and "/" in parts[35]:
        segs = parts[35].split("/")
        if len(segs) >= 3:
            amt35 = _f(segs[2])

    if amt37_cny > 0:
        if amt35 > 0 and 0.5 * amt37_cny <= amt35 <= 2.0 * amt37_cny:
            return amt35
        return amt37_cny
    return amt35


def _parse_tencent_trade_type(parts: list[str]) -> int:
    """Infer latest tick side (5=Buy, 1=Sell, 0=Neutral) from parts[29] recent trades."""
    if len(parts) <= 29 or not parts[29]:
        return 0
    first_rec = parts[29].split("|")[0]
    segs = first_rec.split("/")
    if len(segs) >= 4:
        side = segs[3].strip().upper()
        if side == "B":
            return 5
        if side == "S":
            return 1
    return 0


class PublicMarketClient:
    """Thread-safe pure-stdlib public A-share market client backed by Tencent & Eastmoney HTTP APIs."""

    def __init__(self, timeout: float = 6.0):
        self.timeout = float(timeout)
        self._logged_in = False
        self._lock = threading.RLock()
        self._calls = 0
        self._errors = 0

        self._prev_vol: dict[str, float] = {}
        self._prev_amt: dict[str, float] = {}
        self._prev_date: dict[str, str] = {}

        # Internal caches populated by fetch_realtime_batch for zero-extra-call lookups
        self._name_cache: dict[str, str] = {}
        self._limit_cache: dict[str, tuple[float, float]] = {}
        self._funda_cache: dict[str, dict[str, Any]] = {}
        self._last_trade_date: str = ""

    @property
    def is_logged_in(self) -> bool:
        return bool(self._logged_in)

    def login(self) -> tuple[int, float]:
        """Initialize public HTTP session (non-blocking, works even if temporarily offline)."""
        t0 = time.perf_counter()
        with self._lock:
            self._logged_in = True
        ms = (time.perf_counter() - t0) * 1000.0
        return 0, ms

    def logout(self) -> int:
        with self._lock:
            self._logged_in = False
        return 0

    def __enter__(self) -> "PublicMarketClient":
        self.login()
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.logout()

    def get_quota_stats(self) -> dict[str, Any]:
        with self._lock:
            return {
                "source": "public_http",
                "provider": "Tencent + Eastmoney",
                "calls": self._calls,
                "errors": self._errors,
                "daily_limit": "无限(免费公开行情)",
            }

    def _http_get(
        self,
        url: str,
        *,
        encoding: str = "utf-8",
        timeout: float | None = None,
        referer: str = "",
    ) -> tuple[str, int]:
        headers = {
            "User-Agent": _USER_AGENT,
            "Accept": "*/*",
        }
        if referer:
            headers["Referer"] = referer
        req = urllib.request.Request(url, headers=headers)
        with self._lock:
            self._calls += 1
        try:
            with urllib.request.urlopen(req, timeout=timeout or self.timeout) as resp:
                raw = resp.read()
            return raw.decode(encoding, errors="replace"), len(raw)
        except Exception:
            with self._lock:
                self._errors += 1
            raise

    # ---- Dimension 1: Real-Time Quotes & Multi-Timeframe K-Lines ----
    def fetch_realtime_batch(
        self,
        codes: list[str],
        names: dict[str, str] | None = None,
    ) -> tuple[list[Tick], float, float]:
        """Fetch real-time 5-level A-share quotes in chunks of 50 from Tencent qt.gtimg.cn."""
        names = names or DEFAULT_NAMES
        t0 = time.perf_counter()

        sym_pairs: list[tuple[str, str]] = []
        seen_codes: set[str] = set()
        for raw_c in codes:
            c = str(raw_c or "").strip().upper()
            if not c or c in seen_codes:
                continue
            sym = _to_tencent_sym(c)
            if not sym:
                continue
            seen_codes.add(c)
            sym_pairs.append((c, sym))

        if not sym_pairs:
            return [], 0.0, 0.0

        ticks: list[Tick] = []
        total_bytes = 0.0
        chunk_size = 50
        last_exc: Exception | None = None
        chunks_ok = 0

        for idx in range(0, len(sym_pairs), chunk_size):
            chunk = sym_pairs[idx : idx + chunk_size]
            sym_to_code = {sym: c for c, sym in chunk}
            q_str = ",".join(sym for _, sym in chunk)
            url = f"https://qt.gtimg.cn/q={q_str}"
            try:
                body, nbytes = self._http_get(
                    url,
                    encoding="gbk",
                    timeout=self.timeout,
                    referer="https://gu.qq.com/",
                )
                chunks_ok += 1
                total_bytes += float(nbytes)
            except Exception as exc:
                last_exc = exc
                continue

            recv_ts = time.time()
            for match in _TENCENT_LINE_RE.finditer(body):
                sym = match.group(1).lower()
                payload = match.group(2)
                code = sym_to_code.get(sym)
                if not code or not payload:
                    continue
                parts = payload.split("~")
                if len(parts) < 38:
                    continue

                tk = self._parse_tencent_parts(code, parts, names, recv_ts)
                if tk is not None:
                    ticks.append(tk)

        if chunks_ok == 0 and last_exc is not None:
            raise last_exc

        rtt_ms = (time.perf_counter() - t0) * 1000.0
        return ticks, rtt_ms, total_bytes

    def _parse_tencent_parts(
        self,
        code: str,
        parts: list[str],
        names: dict[str, str],
        recv_ts: float,
    ) -> Tick | None:
        raw_name = parts[1].strip() if len(parts) > 1 else ""
        sym_name = raw_name or names.get(code) or DEFAULT_NAMES.get(code, code)

        latest = _f(parts[3])
        pre_close = _f(parts[4])
        open_px = _f(parts[5])
        if latest <= 0:
            latest = pre_close
        if latest <= 0:
            return None
        if pre_close <= 0:
            pre_close = latest
        if open_px <= 0:
            open_px = latest

        is_idx = _is_index_code(code)
        vol_mult = 1.0 if is_idx else 100.0
        vol_lots = _f(parts[6])
        volume = vol_lots * vol_mult
        amount = _parse_tencent_amount(parts)

        bids: list[OrderLevel] = []
        asks: list[OrderLevel] = []
        for lvl in range(5):
            bp = _f(parts[9 + lvl * 2])
            bs = _f(parts[10 + lvl * 2]) * vol_mult
            if bp > 0:
                bids.append(OrderLevel(price=bp, size=bs))
            ap = _f(parts[19 + lvl * 2])
            asize = _f(parts[20 + lvl * 2]) * vol_mult
            if ap > 0:
                asks.append(OrderLevel(price=ap, size=asize))

        trade_date, ts_str, ts_epoch = _parse_ts_shanghai(parts[30] if len(parts) > 30 else "")
        high_px = _f(parts[33]) or max(open_px, latest)
        low_px = _f(parts[34]) or min(open_px, latest)
        turnover_ratio = _f(parts[38]) if len(parts) > 38 else 0.0
        pe_ttm = _f(parts[39]) if len(parts) > 39 else 0.0
        float_cap_yi = _f(parts[44]) if len(parts) > 44 else 0.0
        total_cap_yi = _f(parts[45]) if len(parts) > 45 else 0.0
        pb_mrq = _f(parts[46]) if len(parts) > 46 else 0.0
        upper_limit = _f(parts[47]) if len(parts) > 47 else 0.0
        down_limit = _f(parts[48]) if len(parts) > 48 else 0.0
        pe_dynamic = _f(parts[52]) if len(parts) > 52 else 0.0
        pe_static = _f(parts[53]) if len(parts) > 53 else 0.0
        if pe_dynamic == 0.0:
            pe_dynamic = pe_ttm
        if pe_static == 0.0:
            pe_static = pe_ttm

        trade_type = _parse_tencent_trade_type(parts)

        with self._lock:
            prev_d = self._prev_date.get(code, "")
            if prev_d and prev_d != trade_date:
                # New trading day: reset incremental volume baseline
                prev_v = 0.0
                prev_a = 0.0
            else:
                prev_v = self._prev_vol.get(code, volume)
                prev_a = self._prev_amt.get(code, amount)
            delta_vol = max(0.0, volume - prev_v)
            delta_amt = max(0.0, amount - prev_a)
            self._prev_vol[code] = volume
            self._prev_amt[code] = amount
            self._prev_date[code] = trade_date

            if raw_name:
                self._name_cache[code] = raw_name
            if upper_limit > 0 or down_limit > 0:
                self._limit_cache[code] = (upper_limit, down_limit)
            if trade_date and (not self._last_trade_date or trade_date >= self._last_trade_date):
                self._last_trade_date = trade_date

            if not is_idx and not _is_etf_code(code) and (
                total_cap_yi > 0 or float_cap_yi > 0 or pe_ttm != 0.0 or pb_mrq != 0.0
            ):
                roe_est = (
                    round(min(48.0, pb_mrq / pe_ttm * 100.0), 2)
                    if (pe_ttm > 0 and pb_mrq > 0)
                    else 0.0
                )
                self._funda_cache[code] = {
                    "code": code,
                    "name": sym_name,
                    "trade_date": trade_date,
                    "market_cap_yi": round(total_cap_yi if total_cap_yi > 0 else float_cap_yi, 2),
                    "float_cap_yi": round(float_cap_yi, 2),
                    "pe_ttm": round(pe_ttm, 2),
                    "pe_dynamic": round(pe_dynamic, 2),
                    "pe_static": round(pe_static, 2),
                    "pb_mrq": round(pb_mrq, 2),
                    "roe_ttm": roe_est,
                }

        return Tick(
            code=code,
            name=sym_name,
            trade_date=trade_date,
            ts=ts_str,
            ts_epoch=ts_epoch,
            pre_close=pre_close,
            open=open_px,
            high=high_px,
            low=low_px,
            latest=latest,
            volume=volume,
            amount=amount,
            delta_vol=delta_vol,
            delta_amt=delta_amt,
            trade_type=trade_type,
            upper_limit=upper_limit,
            down_limit=down_limit,
            turnover_ratio=turnover_ratio,
            bids=bids,
            asks=asks,
            source="live",
            recv_ts=recv_ts,
        )

    def get_latest_trading_day(self, ref_date: str | None = None) -> str:
        """Determine latest A-share trading date from SSE Composite (000001.SH) quote."""
        if ref_date:
            return ref_date
        try:
            ticks, _, _ = self.fetch_realtime_batch(["000001.SH"])
            if ticks and ticks[0].trade_date:
                return ticks[0].trade_date
        except Exception:
            pass
        with self._lock:
            if self._last_trade_date:
                return self._last_trade_date
        return _latest_beijing_weekday()

    def fetch_names(self, codes: list[str]) -> dict[str, str]:
        """Return {code: short_name} using cached or batched Tencent quotes."""
        with self._lock:
            missing = [
                c.strip().upper()
                for c in codes
                if c and c.strip().upper() not in self._name_cache and _to_tencent_sym(c)
            ]
        if missing:
            try:
                self.fetch_realtime_batch(missing)
            except Exception:
                pass
        with self._lock:
            return {
                c: self._name_cache.get(c.strip().upper()) or DEFAULT_NAMES.get(c, c)
                for c in codes
            }

    def fetch_limits(self, codes: list[str]) -> dict[str, tuple[float, float]]:
        """Return {code: (upper_limit, down_limit)} using cached or batched Tencent quotes."""
        with self._lock:
            missing = [
                c.strip().upper()
                for c in codes
                if c
                and c.strip().upper() not in self._limit_cache
                and c.strip().upper() not in self._name_cache
                and not _is_index_code(c)
                and _to_tencent_sym(c)
            ]
        if missing:
            try:
                self.fetch_realtime_batch(missing)
            except Exception:
                pass
        with self._lock:
            out: dict[str, tuple[float, float]] = {}
            for c in codes:
                cu = c.strip().upper()
                if cu in self._limit_cache:
                    out[c] = self._limit_cache[cu]
            return out

    def fetch_fundamentals(
        self,
        codes: list[str],
        trade_date: str,
        existing: dict[str, dict[str, Any]] | None = None,
    ) -> dict[str, dict[str, Any]]:
        """Return valuation fundamentals from live Tencent quotes, merging stored ROE/industry when provided."""
        stock_codes = [
            c.strip().upper()
            for c in codes
            if c
            and _to_tencent_sym(c)
            and not _is_index_code(c)
            and not _is_etf_code(c)
            and DEFAULT_TYPES.get(c.strip().upper(), "stock") == "stock"
        ]
        with self._lock:
            missing = [c for c in stock_codes if c not in self._funda_cache]
        if missing:
            try:
                self.fetch_realtime_batch(missing)
            except Exception:
                pass

        existing = existing or {}
        out: dict[str, dict[str, Any]] = {}
        with self._lock:
            for c in stock_codes:
                cached = self._funda_cache.get(c)
                if not cached:
                    continue
                item = dict(cached)
                if trade_date:
                    item["trade_date"] = trade_date
                prev = existing.get(c) or {}
                prev_roe = _f(prev.get("roe_ttm"))
                if prev_roe != 0.0:
                    item["roe_ttm"] = round(prev_roe, 2)
                if prev.get("industry") and prev.get("industry") != "--":
                    item["industry"] = prev["industry"]
                if prev.get("concepts"):
                    item["concepts"] = list(prev["concepts"])
                out[c] = item
        return out

    def _parse_eastmoney_klines(
        self,
        code: str,
        klines: list[str],
        *,
        is_minute: bool = False,
    ) -> list[dict[str, Any]]:
        vol_mult = 1.0 if _is_index_code(code) else 100.0
        bars: list[dict[str, Any]] = []
        prev_close = 0.0
        for row in klines:
            parts = str(row).split(",")
            if len(parts) < 7:
                continue
            t_str = parts[0].strip()
            if is_minute:
                t_str = t_str[:16]
            else:
                t_str = t_str[:10]
            o = _f(parts[1])
            c = _f(parts[2])
            h = _f(parts[3])
            lo = _f(parts[4])
            vol_lots = _f(parts[5])
            amt = _f(parts[6])
            tr = _f(parts[7]) if len(parts) > 7 else 0.0
            if o <= 0 or c <= 0:
                continue
            h = h if h > 0 else max(o, c)
            lo = lo if lo > 0 else min(o, c)
            chg_pct = round((c - prev_close) / prev_close * 100.0, 2) if prev_close > 0 else 0.0
            prev_close = c
            bar: dict[str, Any] = {
                "time": t_str,
                "open": o,
                "high": h,
                "low": lo,
                "close": c,
                "volume": vol_lots * vol_mult,
                "amount": amt,
                "turnover_ratio": tr,
            }
            if not is_minute:
                bar["change_pct"] = chg_pct
            bars.append(bar)
        return bars

    def _fetch_tencent_daily_fallback(self, code: str, lmt: int) -> list[dict[str, Any]]:
        sym = _to_tencent_sym(code)
        if not sym:
            return []
        url = f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={sym},day,,,{lmt},qfq"
        body, _ = self._http_get(url, encoding="utf-8", timeout=self.timeout, referer="https://gu.qq.com/")
        obj = json.loads(body)
        sym_data = (obj.get("data") or {}).get(sym) or {}
        rows = sym_data.get("qfqday") or sym_data.get("day") or []
        if not rows:
            return []

        is_idx = _is_index_code(code)
        vol_mult = 1.0 if is_idx else 100.0
        bars: list[dict[str, Any]] = []
        prev_close = 0.0
        for row in rows:
            if not isinstance(row, list) or len(row) < 6:
                continue
            t_str = str(row[0]).strip()[:10]
            o = _f(row[1])
            c = _f(row[2])
            h = _f(row[3])
            lo = _f(row[4])
            vol_lots = _f(row[5])
            if o <= 0 or c <= 0:
                continue
            h = h if h > 0 else max(o, c)
            lo = lo if lo > 0 else min(o, c)
            volume = vol_lots * vol_mult
            # Tencent fqkline omits exact CNY amount; estimate for stocks/ETFs when missing
            amt = 0.0
            if len(row) > 8 and not isinstance(row[8], dict):
                amt = _f(row[8]) * 10000.0
            if amt <= 0 and not is_idx and volume > 0:
                amt = round(volume * c, 2)
            chg_pct = round((c - prev_close) / prev_close * 100.0, 2) if prev_close > 0 else 0.0
            prev_close = c
            bars.append(
                {
                    "time": t_str,
                    "open": o,
                    "high": h,
                    "low": lo,
                    "close": c,
                    "volume": volume,
                    "amount": amt,
                    "change_pct": chg_pct,
                    "turnover_ratio": 0.0,
                }
            )
        return bars

    def fetch_daily_bars(
        self,
        codes: list[str],
        trade_date: str,
        lookback_days: int = 1850,
    ) -> dict[str, list[dict[str, Any]]]:
        """Fetch daily forward-adjusted OHLCV + turnover klines from Eastmoney with Tencent fallback."""
        lmt = min(1500, max(260, int(lookback_days * 0.72)))
        out: dict[str, list[dict[str, Any]]] = {}

        for raw_c in codes:
            c = str(raw_c or "").strip().upper()
            secid = _to_eastmoney_secid(c)
            if not secid:
                continue

            bars: list[dict[str, Any]] = []
            em_url = (
                "https://push2his.eastmoney.com/api/qt/stock/kline/get"
                f"?secid={secid}"
                "&fields1=f1,f2,f3,f4,f5,f6"
                "&fields2=f51,f52,f53,f54,f55,f56,f57,f61"
                f"&klt=101&fqt=1&end=20500101&lmt={lmt}"
            )
            try:
                body, _ = self._http_get(
                    em_url,
                    encoding="utf-8",
                    timeout=self.timeout,
                    referer="https://quote.eastmoney.com/",
                )
                obj = json.loads(body)
                klines = (obj.get("data") or {}).get("klines") or []
                if klines:
                    bars = self._parse_eastmoney_klines(c, klines, is_minute=False)
            except Exception:
                bars = []

            if not bars:
                try:
                    bars = self._fetch_tencent_daily_fallback(c, lmt)
                except Exception:
                    bars = []

            if bars:
                out[c] = bars

        return out

    def fetch_minute_bars(
        self,
        code: str,
        interval_min: int,
        trade_date: str,
        lookback_days: int = 16,
    ) -> list[dict[str, Any]]:
        """Fetch 5m / 15m / 30m / 60m klines from Eastmoney push2his."""
        c = str(code or "").strip().upper()
        secid = _to_eastmoney_secid(c)
        if not secid:
            return []
        iv = max(1, int(interval_min))
        bars_per_day = max(1, int(240 / iv))
        lmt = min(1000, max(120, int(lookback_days * bars_per_day)))
        em_url = (
            "https://push2his.eastmoney.com/api/qt/stock/kline/get"
            f"?secid={secid}"
            "&fields1=f1,f2,f3,f4,f5,f6"
            "&fields2=f51,f52,f53,f54,f55,f56,f57,f61"
            f"&klt={iv}&fqt=1&end=20500101&lmt={lmt}"
        )
        try:
            body, _ = self._http_get(
                em_url,
                encoding="utf-8",
                timeout=self.timeout,
                referer="https://quote.eastmoney.com/",
            )
            obj = json.loads(body)
            klines = (obj.get("data") or {}).get("klines") or []
            return self._parse_eastmoney_klines(c, klines, is_minute=True)
        except Exception:
            return []

    def fetch_intraday_snapshots(
        self,
        code: str,
        trade_date: str,
        start: str = "09:25:00",
        end: str = "15:00:05",
        name: str | None = None,
        limits: tuple[float, float] = (0.0, 0.0),
    ) -> tuple[list[Tick], float]:
        """Fetch Eastmoney 1-minute intraday trends and convert into Tick objects."""
        t0 = time.perf_counter()
        c = str(code or "").strip().upper()
        secid = _to_eastmoney_secid(c)
        if not secid:
            return [], 0.0

        url = (
            "https://push2his.eastmoney.com/api/qt/stock/trends2/get"
            f"?secid={secid}"
            "&fields1=f1,f2,f3,f4,f5,f6,f7,f8,f10"
            "&fields2=f51,f52,f53,f54,f55,f56,f57,f58"
            "&ndays=1"
        )
        body, _ = self._http_get(
            url,
            encoding="utf-8",
            timeout=self.timeout,
            referer="https://quote.eastmoney.com/",
        )
        latency_ms = (time.perf_counter() - t0) * 1000.0

        obj = json.loads(body)
        data = obj.get("data") or {}
        trends = data.get("trends") or []
        if not trends:
            return [], latency_ms

        pre_close = _f(data.get("preClose") or data.get("prePrice"))
        sym_name = (
            name
            or str(data.get("name") or "").strip()
            or self._name_cache.get(c)
            or DEFAULT_NAMES.get(c, c)
        )
        up_lim, dn_lim = limits
        vol_mult = 1.0 if _is_index_code(c) else 100.0

        day_open = 0.0
        day_high = 0.0
        day_low = 0.0
        cum_vol = 0.0
        cum_amt = 0.0
        ticks: list[Tick] = []

        for row in trends:
            parts = str(row).split(",")
            if len(parts) < 7:
                continue
            raw_t = parts[0].strip()
            tdate, ts_str, ts_epoch = _parse_ts_shanghai(raw_t)
            hhmmss = ts_str.split(" ")[-1]

            m_open = _f(parts[1])
            m_close = _f(parts[2])
            m_high = _f(parts[3])
            m_low = _f(parts[4])
            delta_vol = _f(parts[5]) * vol_mult
            delta_amt = _f(parts[6])

            latest = m_close or m_open
            if latest <= 0:
                continue

            if day_open <= 0:
                day_open = m_open or latest
            cand_hi = max(m_high, m_open, latest)
            cand_lo = min(x for x in (m_low, m_open, latest) if x > 0)
            day_high = cand_hi if day_high <= 0 else max(day_high, cand_hi)
            day_low = cand_lo if day_low <= 0 else min(day_low, cand_lo)
            cum_vol += max(0.0, delta_vol)
            cum_amt += max(0.0, delta_amt)

            if start and hhmmss < start:
                continue
            if end and hhmmss > end:
                continue

            trade_type = 5 if m_close > m_open else (1 if m_close < m_open else 0)
            ticks.append(
                Tick(
                    code=c,
                    name=sym_name,
                    trade_date=tdate or trade_date,
                    ts=ts_str,
                    ts_epoch=ts_epoch,
                    pre_close=pre_close or day_open,
                    open=day_open,
                    high=day_high,
                    low=day_low,
                    latest=latest,
                    volume=cum_vol,
                    amount=cum_amt,
                    delta_vol=max(0.0, delta_vol),
                    delta_amt=max(0.0, delta_amt),
                    trade_type=trade_type,
                    upper_limit=up_lim,
                    down_limit=dn_lim,
                    source="replay",
                )
            )
        return ticks, latency_ms

    # ---- Dimension 3: Market Breadth & Sector Sentiment (Best-Effort) ----
    def fetch_market_sentiment(self, trade_date: str) -> dict[str, Any]:
        """Best-effort A-share sector board & breadth summary from Eastmoney clist.

        Returns {} on any error/throttling so cached SQLite sentiment is never overwritten.
        """
        url = (
            "https://push2.eastmoney.com/api/qt/clist/get"
            "?pn=1&pz=100&po=1&np=1&fltt=2&invt=2&fid=f3"
            "&fs=m:90+t:2+f:!50"
            "&fields=f12,f14,f2,f3,f6,f104,f105,f106,f128,f140,f141,f136"
        )
        try:
            body, _ = self._http_get(
                url,
                encoding="utf-8",
                timeout=self.timeout,
                referer="https://quote.eastmoney.com/",
            )
            obj = json.loads(body)
            diff = (obj.get("data") or {}).get("diff") or []
            if not isinstance(diff, list) or not diff:
                return {}

            sectors: list[dict[str, Any]] = []
            up_total = 0
            down_total = 0
            flat_total = 0
            weighted_pct = 0.0

            for item in diff:
                if not isinstance(item, dict):
                    continue
                sec_name = str(item.get("f14") or "").strip()
                if not sec_name:
                    continue
                avg_pct = _f(item.get("f3"))
                up_c = int(_f(item.get("f104")))
                dn_c = int(_f(item.get("f105")))
                fl_c = int(_f(item.get("f106")))
                cnt = up_c + dn_c + fl_c
                if cnt <= 0:
                    continue
                up_total += up_c
                down_total += dn_c
                flat_total += fl_c
                weighted_pct += avg_pct * cnt

                leader_sym = str(item.get("f140") or "").strip()
                leader_mkt = str(item.get("f141") or "").strip()
                leader_code = ""
                if len(leader_sym) == 6 and leader_sym.isdigit():
                    suffix = "SH" if leader_mkt == "1" else "SZ"
                    leader_code = f"{leader_sym}.{suffix}"

                sectors.append(
                    {
                        "name": sec_name,
                        "avg_pct": round(avg_pct, 2),
                        "up_ratio": round(up_c / cnt * 100.0, 1),
                        "up_count": up_c,
                        "count": cnt,
                        "leader_code": leader_code,
                        "leader_name": str(item.get("f128") or "").strip(),
                        "leader_pct": round(_f(item.get("f136")), 2),
                        "laggard_name": "",
                        "laggard_pct": 0.0,
                    }
                )

            total_cnt = up_total + down_total + flat_total
            if not sectors or total_cnt <= 0:
                return {}

            sectors.sort(key=lambda x: x["avg_pct"], reverse=True)
            up_ratio_all = round(up_total / total_cnt * 100.0, 1)
            avg_pct_all = round(weighted_pct / total_cnt, 2)
            temperature = round(0.65 * up_ratio_all + 0.35 * 50.0, 1)
            if temperature >= 68:
                mood_label = "情绪亢奋"
            elif temperature >= 52:
                mood_label = "偏暖活跃"
            elif temperature >= 38:
                mood_label = "震荡分化"
            else:
                mood_label = "偏冷谨慎"

            return {
                "trade_date": trade_date,
                "total_stocks": total_cnt,
                "up_count": up_total,
                "down_count": down_total,
                "flat_count": flat_total,
                "up_ratio": up_ratio_all,
                "avg_pct": avg_pct_all,
                "limit_up_count": 0,
                "limit_down_count": 0,
                "limit_up_sample": [],
                "limit_down_sample": [],
                "temperature": temperature,
                "mood_label": mood_label,
                "sectors": sectors,
            }
        except Exception:
            return {}

    # ---- Safe Best-Effort Hub & Reference Fallbacks (never clobber cached DB) ----
    def fetch_heatmap_snapshot(self, trade_date: str) -> dict[str, Any]:
        return {}

    def fetch_etf_heatmap_ifind(self, trade_date: str) -> dict[str, Any]:
        return {}

    def fetch_ipo_calendar_ifind(self) -> list[dict[str, Any]]:
        return []

    def fetch_announcements(
        self,
        codes: list[str],
        trade_date: str,
        lookback_days: int = 60,
    ) -> list[dict[str, Any]]:
        return []

    def fetch_concept_indices(self, keyword: str = "", limit: int = 60) -> list[dict[str, Any]]:
        """Best-effort Eastmoney concept boards; returns [] safely on any error."""
        if not self.is_logged_in:
            return []
        url = (
            "https://push2.eastmoney.com/api/qt/clist/get"
            f"?pn=1&pz={max(10, min(120, int(limit)))}&po=1&np=1&fltt=2&invt=2&fid=f3"
            "&fs=m:90+t:3+f:!50"
            "&fields=f12,f14,f2,f3,f6,f8"
        )
        try:
            body, _ = self._http_get(
                url,
                encoding="utf-8",
                timeout=self.timeout,
                referer="https://quote.eastmoney.com/",
            )
            obj = json.loads(body)
            diff = (obj.get("data") or {}).get("diff") or []
            kw = str(keyword or "").strip().upper()
            out: list[dict[str, Any]] = []
            for item in diff:
                if not isinstance(item, dict):
                    continue
                code = str(item.get("f12") or "").strip()
                nm = str(item.get("f14") or "").strip()
                if not code or not nm:
                    continue
                if kw and kw not in nm.upper() and kw not in code.upper():
                    continue
                out.append(
                    {
                        "code": f"{code}.BK",
                        "name": nm,
                        "last": round(_f(item.get("f2")), 2),
                        "pct": round(_f(item.get("f3")), 2),
                        "turnover": round(_f(item.get("f8")), 2),
                        "amt": round(_f(item.get("f6")), 0),
                        "source": "public_http",
                    }
                )
                if len(out) >= limit:
                    break
            return out
        except Exception:
            return []

    def fetch_connect_flows(self) -> dict[str, Any]:
        return {"available": False, "source": "public_http"}
