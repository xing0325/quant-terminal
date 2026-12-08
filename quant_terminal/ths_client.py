"""Thread-safe 同花顺 iFinD Linux SDK wrapper supporting full-spectrum market, financial, ETF, bond, option & calendar data."""

from __future__ import annotations

import ctypes
import json
import os
import sys
import threading
import time
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from .config import DEFAULT_NAMES, DEFAULT_TYPES, SDK_BIN64_DIR
from .models import OrderLevel, Tick

_IFIND_MODULE = None
_GLOBAL_SDK_LOCK = threading.RLock()


def _load_ifind():
    """Import iFinDPy cleanly from SDK bin64 directory."""
    global _IFIND_MODULE
    with _GLOBAL_SDK_LOCK:
        if _IFIND_MODULE is not None:
            return _IFIND_MODULE

        bin_dir = Path(SDK_BIN64_DIR)
        if not bin_dir.exists():
            raise FileNotFoundError(f"iFinD SDK directory not found: {bin_dir}")

        for lib_name in ("libidn.so.11", "libhcrypt-3.1.so"):
            lib_path = bin_dir / lib_name
            if lib_path.exists():
                ctypes.CDLL(str(lib_path), mode=ctypes.RTLD_GLOBAL)

        bin_str = str(bin_dir)
        if bin_str not in sys.path:
            sys.path.insert(0, bin_str)

        saved_stdout = sys.stdout
        try:
            sys.stdout = open(os.devnull, "w")
            import iFinDPy  # type: ignore
        finally:
            try:
                sys.stdout.close()
            except Exception:
                pass
            sys.stdout = saved_stdout

        _IFIND_MODULE = iFinDPy
        return iFinDPy


def _f(val: Any, default: float = 0.0) -> float:
    if val is None or val == "":
        return default
    if isinstance(val, str):
        s = val.strip().replace(",", "").replace("%", "")
        if s in ("", "--", "-", "None", "nan", "NaN"):
            return default
        mult = 1.0
        if s.endswith("万亿"):
            mult, s = 1e12, s[:-2]
        elif s.endswith("亿"):
            mult, s = 1e8, s[:-1]
        elif s.endswith("万"):
            mult, s = 1e4, s[:-1]
        try:
            v = float(s) * mult
            return default if (v != v) else v
        except (TypeError, ValueError):
            return default
    try:
        v = float(val)
        return default if (v != v) else v
    except (TypeError, ValueError):
        return default


def _i(val: Any, default: int = 0) -> int:
    if val is None or val == "":
        return default
    try:
        return int(float(val))
    except (TypeError, ValueError):
        return default


def _parse_ts(ts_str: str) -> tuple[str, float]:
    if not ts_str:
        now = datetime.now()
        return now.strftime("%Y-%m-%d"), now.timestamp()
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            dt = datetime.strptime(ts_str, fmt)
            return dt.strftime("%Y-%m-%d"), dt.timestamp()
        except ValueError:
            continue
    return ts_str[:10], time.time()


def _decode_payload(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, bytes):
        return json.loads(raw.decode("utf-8", errors="replace"))
    if isinstance(raw, str):
        return json.loads(raw)
    return {}


RQ_INDICATORS = (
    "tradeDate;tradeTime;preClose;open;high;low;latest;"
    "volume;amount;upperLimit;downLimit;turnoverRatio;"
    "bid1;bid2;bid3;bid4;bid5;ask1;ask2;ask3;ask4;ask5;"
    "bidSize1;bidSize2;bidSize3;bidSize4;bidSize5;"
    "askSize1;askSize2;askSize3;askSize4;askSize5"
)

SS_INDICATORS = (
    "preClose;open;high;low;latest;vol;amt;volume;amount;tradeNum;tradeType;"
    "bid1;bid2;bid3;bid4;bid5;ask1;ask2;ask3;ask4;ask5;"
    "bidSize1;bidSize2;bidSize3;bidSize4;bidSize5;"
    "askSize1;askSize2;askSize3;askSize4;askSize5"
)


class THSClient:
    """Thread-safe high-level wrapper around 同花顺 iFinD SDK."""

    def __init__(self, username: str, password: str):
        self.username = username
        self.password = password
        self._sdk = None
        self._logged_in = False
        self._lock = _GLOBAL_SDK_LOCK
        self._prev_vol: dict[str, float] = {}
        self._prev_amt: dict[str, float] = {}

    @property
    def is_logged_in(self) -> bool:
        return bool(self._sdk and self._logged_in)

    def login(self) -> tuple[int, float]:
        with self._lock:
            self._sdk = _load_ifind()
            t0 = time.perf_counter()
            code = int(self._sdk.THS_iFinDLogin(self.username, self.password))
            ms = (time.perf_counter() - t0) * 1000.0
            if code in (0, -201):
                self._logged_in = True
            return code, ms

    def logout(self) -> int:
        with self._lock:
            if self._sdk and self._logged_in:
                self._logged_in = False
                try:
                    return int(self._sdk.THS_iFinDLogout())
                except Exception:
                    return -1
            return 0

    def __enter__(self) -> "THSClient":
        code, _ = self.login()
        if code not in (0, -201):
            raise RuntimeError(f"THS_iFinDLogin failed with errorcode={code}")
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.logout()

    def get_quota_stats(self) -> dict[str, Any]:
        with self._lock:
            raw = self._sdk.THS_DataStatistics()
            return _decode_payload(raw).get("tables", {})

    def get_latest_trading_day(self, ref_date: str | None = None) -> str:
        end_dt = datetime.strptime(ref_date, "%Y-%m-%d") if ref_date else datetime.now()
        start_dt = end_dt - timedelta(days=20)
        with self._lock:
            raw = self._sdk.THS_DateQuery(
                "SSE",
                "dateType:0,period:D,dateFormat:0",
                start_dt.strftime("%Y-%m-%d"),
                end_dt.strftime("%Y-%m-%d"),
            )
        obj = _decode_payload(raw)
        days = obj.get("tables", {}).get("time", [])
        if not days:
            raise RuntimeError(f"Could not determine latest trading day: {obj}")
        return days[-1]

    def fetch_wc_table(self, query: str, domain: str = "stock") -> dict[str, list[Any]]:
        """Execute zero-quota THS_WCQuery and return raw column dictionary."""
        if not self.is_logged_in:
            return {}
        try:
            with self._lock:
                res = self._sdk.THS_WCQuery(query, domain, "format:json")
            if res.errorcode != 0 or not res.data:
                return {}
            tables = _decode_payload(res.data).get("tables", [])
            if not tables:
                return {}
            return tables[0].get("table", {}) or {}
        except Exception:
            return {}

    def fetch_names(self, codes: list[str]) -> dict[str, str]:
        names = {c: DEFAULT_NAMES.get(c, c) for c in codes}
        stock_codes = [c for c in codes if DEFAULT_TYPES.get(c, "stock") not in ("index", "global", "fx", "bond")]
        if not stock_codes or not self.is_logged_in:
            return names
        try:
            with self._lock:
                res = self._sdk.THS_BD(",".join(stock_codes), "ths_stock_short_name_stock", "", "format:json")
            if res.errorcode == 0 and res.data:
                for tbl in _decode_payload(res.data).get("tables", []):
                    code = tbl.get("thscode", "")
                    vals = tbl.get("table", {}).get("ths_stock_short_name_stock", [])
                    if code and vals and vals[0]:
                        names[code] = str(vals[0])
        except Exception:
            pass
        return names

    def fetch_limits(self, codes: list[str]) -> dict[str, tuple[float, float]]:
        limits: dict[str, tuple[float, float]] = {}
        if not self.is_logged_in:
            return limits
        try:
            with self._lock:
                res = self._sdk.THS_RQ(",".join(codes), "upperLimit;downLimit", "", "format:json")
            if res.errorcode == 0 and res.data:
                for tbl in _decode_payload(res.data).get("tables", []):
                    code = tbl.get("thscode", "")
                    t = tbl.get("table", {})
                    up = _f((t.get("upperLimit") or [0])[0])
                    dn = _f((t.get("downLimit") or [0])[0])
                    if code:
                        limits[code] = (up, dn)
        except Exception:
            pass
        return limits

    # ---- Dimension 1: Real-Time Quotes & Multi-Timeframe K-Lines ----
    def fetch_realtime_batch(
        self,
        codes: list[str],
        names: dict[str, str] | None = None,
    ) -> tuple[list[Tick], float, int]:
        names = names or DEFAULT_NAMES
        t0 = time.perf_counter()
        with self._lock:
            res = self._sdk.THS_RQ(",".join(codes), RQ_INDICATORS, "", "format:json")
        latency_ms = (time.perf_counter() - t0) * 1000.0
        recv_ts = time.time()

        if res.errorcode != 0:
            raise RuntimeError(f"THS_RQ error {res.errorcode}: {res.errmsg}")

        obj = _decode_payload(res.data)
        data_vol = int(obj.get("dataVol", 0))
        ticks: list[Tick] = []

        for tbl in obj.get("tables", []):
            code = tbl.get("thscode", "")
            times = tbl.get("time", [])
            t = tbl.get("table", {})

            def g(col: str, default: float = 0.0) -> float:
                arr = t.get(col)
                return _f(arr[0], default) if arr else default

            def gs(col: str) -> str:
                arr = t.get(col)
                return str(arr[0]) if (arr and arr[0] is not None) else ""

            tdate = gs("tradeDate")
            ttime = gs("tradeTime")
            ts_str = f"{tdate} {ttime}".strip() if (tdate and ttime) else (times[0] if times else "")
            trade_date, ts_epoch = _parse_ts(ts_str)

            latest = g("latest")
            if latest <= 0:
                latest = g("preClose")
            if latest <= 0:
                continue
            raw_vol = g("volume")
            amount = g("amount")
            is_index = DEFAULT_TYPES.get(code, "stock") in ("index", "global", "fx", "bond")

            vol_mult = 1.0
            if not is_index and raw_vol > 0 and amount > 0 and latest > 0:
                ratio = (amount / raw_vol) / latest
                if 50.0 <= ratio <= 200.0:
                    vol_mult = 100.0
            volume = raw_vol * vol_mult

            prev_v = self._prev_vol.get(code, volume)
            prev_a = self._prev_amt.get(code, amount)
            delta_vol = max(0.0, volume - prev_v)
            delta_amt = max(0.0, amount - prev_a)
            self._prev_vol[code] = volume
            self._prev_amt[code] = amount

            bids: list[OrderLevel] = []
            asks: list[OrderLevel] = []
            for lvl in range(1, 6):
                bp = g(f"bid{lvl}")
                bs = g(f"bidSize{lvl}") * vol_mult
                if bp > 0:
                    bids.append(OrderLevel(price=bp, size=bs))
                ap = g(f"ask{lvl}")
                asize = g(f"askSize{lvl}") * vol_mult
                if ap > 0:
                    asks.append(OrderLevel(price=ap, size=asize))

            ticks.append(
                Tick(
                    code=code,
                    name=names.get(code, DEFAULT_NAMES.get(code, code)),
                    trade_date=trade_date,
                    ts=ts_str,
                    ts_epoch=ts_epoch,
                    pre_close=g("preClose") or latest,
                    open=g("open") or latest,
                    high=g("high") or latest,
                    low=g("low") or latest,
                    latest=latest,
                    volume=volume,
                    amount=amount,
                    delta_vol=delta_vol,
                    delta_amt=delta_amt,
                    upper_limit=g("upperLimit"),
                    down_limit=g("downLimit"),
                    turnover_ratio=g("turnoverRatio"),
                    bids=bids,
                    asks=asks,
                    source="live",
                    recv_ts=recv_ts,
                )
            )
        return ticks, latency_ms, data_vol

    def fetch_intraday_snapshots(
        self,
        code: str,
        trade_date: str,
        start_time: str = "09:25:00",
        end_time: str = "15:00:05",
        name: str | None = None,
        limits: tuple[float, float] = (0.0, 0.0),
    ) -> tuple[list[Tick], float]:
        t0 = time.perf_counter()
        with self._lock:
            res = self._sdk.THS_SS(
                code,
                SS_INDICATORS,
                "dataType:Original",
                f"{trade_date} {start_time}",
                f"{trade_date} {end_time}",
                "format:json",
            )
        latency_ms = (time.perf_counter() - t0) * 1000.0
        if res.errorcode != 0:
            raise RuntimeError(f"THS_SS error {res.errorcode} for {code}: {res.errmsg}")

        tables = _decode_payload(res.data).get("tables", [])
        if not tables:
            return [], latency_ms

        tbl = tables[0]
        times = tbl.get("time", [])
        cols = tbl.get("table", {})
        n = len(times)
        sym_name = name or DEFAULT_NAMES.get(code, code)
        up_lim, dn_lim = limits

        def col_arr(k: str) -> list[Any]:
            return cols.get(k) or [None] * n

        pre_close_a = col_arr("preClose")
        open_a = col_arr("open")
        high_a = col_arr("high")
        low_a = col_arr("low")
        latest_a = col_arr("latest")
        vol_a = col_arr("vol")
        amt_a = col_arr("amt")
        volume_a = col_arr("volume")
        amount_a = col_arr("amount")
        trade_num_a = col_arr("tradeNum")
        trade_type_a = col_arr("tradeType")

        bid_p = [col_arr(f"bid{i}") for i in range(1, 6)]
        bid_s = [col_arr(f"bidSize{i}") for i in range(1, 6)]
        ask_p = [col_arr(f"ask{i}") for i in range(1, 6)]
        ask_s = [col_arr(f"askSize{i}") for i in range(1, 6)]

        ticks: list[Tick] = []
        for idx in range(n):
            ts_str = times[idx]
            tdate, ts_epoch = _parse_ts(ts_str)
            latest = _f(latest_a[idx])
            if latest <= 0:
                continue
            bids = [OrderLevel(_f(bid_p[l][idx]), _f(bid_s[l][idx])) for l in range(5) if _f(bid_p[l][idx]) > 0]
            asks = [OrderLevel(_f(ask_p[l][idx]), _f(ask_s[l][idx])) for l in range(5) if _f(ask_p[l][idx]) > 0]
            ticks.append(
                Tick(
                    code=code,
                    name=sym_name,
                    trade_date=tdate,
                    ts=ts_str,
                    ts_epoch=ts_epoch,
                    pre_close=_f(pre_close_a[idx]),
                    open=_f(open_a[idx]),
                    high=_f(high_a[idx]),
                    low=_f(low_a[idx]),
                    latest=latest,
                    volume=_f(volume_a[idx]),
                    amount=_f(amount_a[idx]),
                    delta_vol=_f(vol_a[idx]),
                    delta_amt=_f(amt_a[idx]),
                    trade_num=_i(trade_num_a[idx]),
                    trade_type=_i(trade_type_a[idx]),
                    upper_limit=up_lim,
                    down_limit=dn_lim,
                    bids=bids,
                    asks=asks,
                    source="replay",
                )
            )
        return ticks, latency_ms

    def fetch_daily_bars(
        self,
        codes: list[str],
        end_date: str,
        lookback_days: int = 1850,
    ) -> dict[str, list[dict[str, Any]]]:
        """Fetch daily OHLCV bars via THS_HQ (default ~5 years for Seasonality, 200D MAs & Weekly/Monthly)."""
        end_dt = datetime.strptime(end_date, "%Y-%m-%d")
        start_str = (end_dt - timedelta(days=lookback_days)).strftime("%Y-%m-%d")
        with self._lock:
            res = self._sdk.THS_HQ(
                ",".join(codes),
                "open;high;low;close;volume;amount;changeRatio;turnoverRatio",
                "Interval:D,CPS:1",
                start_str,
                end_date,
                "format:json",
            )
        if res.errorcode != 0:
            raise RuntimeError(f"THS_HQ error {res.errorcode}: {res.errmsg}")

        out: dict[str, list[dict[str, Any]]] = {}
        for tbl in _decode_payload(res.data).get("tables", []):
            code = tbl.get("thscode", "")
            times = tbl.get("time", [])
            t = tbl.get("table", {})
            n = len(times)
            bars: list[dict[str, Any]] = []
            for i in range(n):
                o = _f((t.get("open") or [0] * n)[i])
                c = _f((t.get("close") or [0] * n)[i])
                if o <= 0 or c <= 0:
                    continue
                bars.append(
                    {
                        "time": times[i],
                        "open": o,
                        "high": _f((t.get("high") or [0] * n)[i]) or max(o, c),
                        "low": _f((t.get("low") or [0] * n)[i]) or min(o, c),
                        "close": c,
                        "volume": _f((t.get("volume") or [0] * n)[i]),
                        "amount": _f((t.get("amount") or [0] * n)[i]),
                        "change_pct": _f((t.get("changeRatio") or [0] * n)[i]),
                        "turnover_ratio": _f((t.get("turnoverRatio") or [0] * n)[i]),
                    }
                )
            out[code] = bars
        return out

    def fetch_minute_bars(
        self,
        code: str,
        interval: int,
        end_date: str,
        lookback_days: int = 18,
    ) -> list[dict[str, Any]]:
        """Fetch 1m / 5m / 15m / 30m / 60m bars via THS_HF."""
        end_dt = datetime.strptime(end_date, "%Y-%m-%d")
        start_str = (end_dt - timedelta(days=lookback_days)).strftime("%Y-%m-%d")
        with self._lock:
            res = self._sdk.THS_HF(
                code,
                "open;high;low;close;volume;amount",
                f"Interval:{interval},Fill:Original",
                f"{start_str} 09:30:00",
                f"{end_date} 15:05:00",
                "format:json",
            )
        if res.errorcode != 0:
            return []
        tables = _decode_payload(res.data).get("tables", [])
        if not tables:
            return []
        tbl = tables[0]
        times = tbl.get("time", [])
        t = tbl.get("table", {})
        n = len(times)
        bars: list[dict[str, Any]] = []
        for i in range(n):
            o = _f((t.get("open") or [0] * n)[i])
            c = _f((t.get("close") or [0] * n)[i])
            if o <= 0 or c <= 0:
                continue
            bars.append(
                {
                    "time": times[i],
                    "open": o,
                    "high": _f((t.get("high") or [0] * n)[i]) or max(o, c),
                    "low": _f((t.get("low") or [0] * n)[i]) or min(o, c),
                    "close": c,
                    "volume": _f((t.get("volume") or [0] * n)[i]),
                    "amount": _f((t.get("amount") or [0] * n)[i]),
                }
            )
        return bars

    # ---- Dimension 2: Fundamentals & Financial Statements ----
    def fetch_fundamentals(self, codes: list[str], trade_date: str) -> dict[str, dict[str, Any]]:
        stock_codes = [c for c in codes if DEFAULT_TYPES.get(c, "stock") == "stock"]
        if not stock_codes:
            return {}
        inds = (
            "ths_stock_short_name_stock;"
            "ths_market_value_stock;"
            "ths_pe_ttm_stock;"
            "ths_pb_mrq_stock;"
            "ths_roe_ttm_stock;"
            "ths_the_ths_industry_stock;"
            "ths_the_concept_stock"
        )
        params = f";{trade_date};{trade_date};{trade_date};{trade_date};100,{trade_date};{trade_date}"
        with self._lock:
            res = self._sdk.THS_BD(",".join(stock_codes), inds, params, "format:json")
        if res.errorcode != 0:
            raise RuntimeError(f"THS_BD fundamentals error {res.errorcode}: {res.errmsg}")

        out: dict[str, dict[str, Any]] = {}
        for tbl in _decode_payload(res.data).get("tables", []):
            code = tbl.get("thscode", "")
            t = tbl.get("table", {})

            def first(col: str) -> Any:
                arr = t.get(col)
                return arr[0] if arr else None

            concepts_raw = str(first("ths_the_concept_stock") or "")
            concepts = [x.strip() for x in concepts_raw.split(",") if x.strip()][:8]
            mv = _f(first("ths_market_value_stock"))
            out[code] = {
                "code": code,
                "name": str(first("ths_stock_short_name_stock") or DEFAULT_NAMES.get(code, code)),
                "trade_date": trade_date,
                "market_cap_yi": round(mv / 1e8, 2) if mv > 0 else 0.0,
                "pe_ttm": round(_f(first("ths_pe_ttm_stock")), 2),
                "pb_mrq": round(_f(first("ths_pb_mrq_stock")), 2),
                "roe_ttm": round(_f(first("ths_roe_ttm_stock")), 2),
                "industry": str(first("ths_the_ths_industry_stock") or "--"),
                "concepts": concepts,
            }
        return out

    def fetch_deep_financial_wc(self, code: str) -> dict[str, Any]:
        """Pull live multi-year financial metrics, profile, dividends & segment breakdown via THS_WCQuery."""
        if not self.is_logged_in:
            return {}
        out: dict[str, Any] = {}
        # 1. Multi-year key financials
        fin_tbl = self.fetch_wc_table(
            f"{code} 营业总收入 营业成本 营业利润 归母净利润 资产总计 负债合计 股东权益合计 "
            f"经营活动现金流净额 投资活动现金流净额 筹资活动现金流净额 基本每股收益 净资产收益率 毛利率 净利率 股息率",
            "stock",
        )
        if fin_tbl:
            out["wc_fin"] = fin_tbl

        # 2. Company profile & share structure
        prof_tbl = self.fetch_wc_table(
            f"{code} 成立日期 员工人数 董事长 总经理 公司网站 主营业务 总股本 流通A股 股东人数 市销率 市现率",
            "stock",
        )
        if prof_tbl:
            out["wc_profile"] = prof_tbl

        # 3. Main business segment breakdown
        seg_tbl = self.fetch_wc_table(f"{code} 主营业务构成 主营收入 收入比例", "stock")
        if seg_tbl:
            out["wc_segments"] = seg_tbl

        # 4. Consensus forecast & target price
        est_tbl = self.fetch_wc_table(f"{code} 预测每股收益 预测营业收入 机构评级 目标价", "stock")
        if est_tbl:
            out["wc_estimates"] = est_tbl

        return out

    # ---- Dimension 3: Market Breadth & Sector Sentiment (THS_WCQuery) ----
    def fetch_market_sentiment(self, trade_date: str) -> dict[str, Any]:
        y, m, d = trade_date.split("-")
        cn_date = f"{int(y)}年{int(m)}月{int(d)}日"

        up_cnt = down_cnt = flat_cnt = 0
        total_cnt = 0
        pct_sum = 0.0
        sector_buckets: dict[str, list[tuple[str, str, float]]] = defaultdict(list)

        tbl = self.fetch_wc_table("同花顺行业指数 涨跌幅", "zhishu")
        if tbl:
            code_col = tbl.get("股票代码", [])
            name_col = tbl.get("股票简称", [])
            ind_col = tbl.get("所属同花顺行业", [])
            pct_key = next((k for k in tbl.keys() if "涨跌幅" in k and "排名" not in k), "")
            pct_col = tbl.get(pct_key, []) if pct_key else []
            n = min(len(code_col), len(pct_col))
            for i in range(n):
                pct = _f(pct_col[i], default=float("nan"))
                if pct != pct:
                    continue
                total_cnt += 1
                pct_sum += pct
                if pct > 0.001:
                    up_cnt += 1
                elif pct < -0.001:
                    down_cnt += 1
                else:
                    flat_cnt += 1
                ind_str = str(ind_col[i] if i < len(ind_col) else "")
                l1 = ind_str.split("-")[0].strip() if ind_str else "其他"
                if l1:
                    sector_buckets[l1].append((str(code_col[i]), str(name_col[i] if i < len(name_col) else ""), pct))

        sectors: list[dict[str, Any]] = []
        for sec_name, members in sector_buckets.items():
            if len(members) < 5:
                continue
            avg_pct = sum(x[2] for x in members) / len(members)
            sec_up = sum(1 for x in members if x[2] > 0.001)
            up_ratio = sec_up / len(members) * 100.0
            leader = max(members, key=lambda x: x[2])
            laggard = min(members, key=lambda x: x[2])
            sectors.append(
                {
                    "name": sec_name,
                    "avg_pct": round(avg_pct, 2),
                    "up_ratio": round(up_ratio, 1),
                    "up_count": sec_up,
                    "count": len(members),
                    "leader_code": leader[0],
                    "leader_name": leader[1],
                    "leader_pct": round(leader[2], 2),
                    "laggard_name": laggard[1],
                    "laggard_pct": round(laggard[2], 2),
                }
            )
        sectors.sort(key=lambda x: x["avg_pct"], reverse=True)

        limit_up_list: list[dict[str, str]] = []
        limit_down_list: list[dict[str, str]] = []
        for label, target in ((f"{cn_date}涨停", limit_up_list), (f"{cn_date}跌停", limit_down_list)):
            t = self.fetch_wc_table(label, "stock")
            if t:
                cs = t.get("股票代码", [])
                ns = t.get("股票简称", [])
                for i in range(min(len(cs), len(ns))):
                    target.append({"code": str(cs[i]), "name": str(ns[i])})

        up_ratio_all = round(up_cnt / total_cnt * 100.0, 1) if total_cnt else 0.0
        lu_n, ld_n = len(limit_up_list), len(limit_down_list)
        limit_score = (lu_n / (lu_n + ld_n) * 100.0) if (lu_n + ld_n) > 0 else 50.0
        temperature = round(0.65 * up_ratio_all + 0.35 * limit_score, 1)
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
            "up_count": up_cnt,
            "down_count": down_cnt,
            "flat_count": flat_cnt,
            "up_ratio": up_ratio_all,
            "avg_pct": round(pct_sum / total_cnt, 2) if total_cnt else 0.0,
            "limit_up_count": lu_n,
            "limit_down_count": ld_n,
            "limit_up_sample": limit_up_list[:12],
            "limit_down_sample": limit_down_list[:8],
            "temperature": temperature,
            "mood_label": mood_label,
            "sectors": sectors,
        }

    def fetch_heatmap_snapshot(self, trade_date: str) -> dict[str, Any]:
        """Pull full A-share (~5,580 stocks) L1 -> L2 -> constituent stocks via THS_WCQuery."""
        tbl = self.fetch_wc_table("A股 所属同花顺行业 最新价 涨跌幅 成交额 总市值 市盈率 市净率 换手率", "stock")
        if not tbl:
            return {}
        codes = tbl.get("股票代码", [])
        names = tbl.get("股票简称", [])
        inds = tbl.get("所属同花顺行业", [])
        price_k = next((k for k in tbl if ("最新价" in k or "收盘价" in k) and "排名" not in k), "")
        pct_k = next((k for k in tbl if "涨跌幅" in k and "排名" not in k), "")
        amt_k = next((k for k in tbl if "成交额" in k and "排名" not in k), "")
        cap_k = next((k for k in tbl if "总市值" in k and "排名" not in k), "")
        pe_k = next((k for k in tbl if "市盈率" in k and "排名" not in k), "")
        pb_k = next((k for k in tbl if "市净率" in k and "排名" not in k), "")
        tr_k = next((k for k in tbl if "换手率" in k and "排名" not in k), "")

        prices = tbl.get(price_k, []) if price_k else []
        pcts = tbl.get(pct_k, []) if pct_k else []
        amts = tbl.get(amt_k, []) if amt_k else []
        caps = tbl.get(cap_k, []) if cap_k else []
        pes = tbl.get(pe_k, []) if pe_k else []
        pbs = tbl.get(pb_k, []) if pb_k else []
        trs = tbl.get(tr_k, []) if tr_k else []

        l2_members: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
        n = min(len(codes), len(names))
        for i in range(n):
            code = str(codes[i] or "").strip()
            name = str(names[i] or "").strip()
            if not code or not name:
                continue
            ind_str = str(inds[i] if i < len(inds) else "")
            parts = [p.strip() for p in ind_str.split("-") if p.strip()]
            l1 = parts[0] if len(parts) >= 1 else "其他"
            l2 = parts[1] if len(parts) >= 2 else l1
            last = _f(prices[i] if i < len(prices) else None, 0.0)
            pct = _f(pcts[i] if i < len(pcts) else None, 0.0)
            amt = _f(amts[i] if i < len(amts) else None, 0.0)
            cap = _f(caps[i] if i < len(caps) else None, 0.0)
            item: dict[str, Any] = {
                "code": code,
                "name": name,
                "last": round(last, 2),
                "pct": round(pct, 2),
                "amt": round(amt, 0),
                "cap": round(cap, 0),
            }
            if pes and i < len(pes):
                item["pe"] = round(_f(pes[i], 0.0), 2)
            if pbs and i < len(pbs):
                item["pb"] = round(_f(pbs[i], 0.0), 2)
            if trs and i < len(trs):
                item["turnover"] = round(_f(trs[i], 0.0), 2)
            l2_members[(l1, l2)].append(item)

        groups_map: dict[str, list[dict[str, Any]]] = defaultdict(list)
        boards_detail: dict[str, dict[str, Any]] = {}
        for (l1, l2), members in l2_members.items():
            if not members:
                continue
            total_amt = sum(m["amt"] for m in members)
            total_cap = sum(m["cap"] for m in members)
            if total_cap > 0:
                w_pct = sum(m["pct"] * m["cap"] for m in members) / total_cap
            else:
                w_pct = sum(m["pct"] for m in members) / len(members)
            up_cnt = sum(1 for m in members if m["pct"] > 0.001)
            members.sort(key=lambda x: x["cap"], reverse=True)
            board_id = f"{l1}/{l2}"
            groups_map[l1].append({
                "code": board_id,
                "name": l2,
                "l1": l1,
                "pct": round(w_pct, 2),
                "amt": round(total_amt, 0),
                "cap": round(total_cap, 0),
                "count": len(members),
                "up_ratio": round(up_cnt / len(members) * 100.0, 1),
            })
            boards_detail[board_id] = {
                "code": board_id,
                "name": l2,
                "l1": l1,
                "pct": round(w_pct, 2),
                "items": members,
            }

        groups = [{"name": l1, "items": items} for l1, items in groups_map.items() if items]
        return {
            "trade_date": trade_date,
            "quote_time": f"{trade_date} 15:00:00",
            "total_stocks": n,
            "groups": groups,
            "boards": boards_detail,
        }

    def fetch_etf_heatmap_ifind(self, trade_date: str) -> dict[str, Any]:
        """Pull场内 ETF snapshot via THS_WCQuery for ETF Heatmap (Screenshot 051941)."""
        tbl = self.fetch_wc_table("场内ETF 最新价 涨跌幅 成交额 基金规模 投资类型", "fund")
        if not tbl:
            return {}
        codes = tbl.get("基金代码") or tbl.get("股票代码") or []
        names = tbl.get("基金简称") or tbl.get("股票简称") or []
        price_k = next((k for k in tbl if ("最新价" in k or "收盘价" in k or "单位净值" in k) and "排名" not in k), "")
        pct_k = next((k for k in tbl if "涨跌幅" in k and "排名" not in k), "")
        amt_k = next((k for k in tbl if "成交额" in k and "排名" not in k), "")
        cap_k = next((k for k in tbl if ("规模" in k or "资产净值" in k or "总市值" in k) and "排名" not in k), "")
        cat_k = next((k for k in tbl if ("类型" in k or "分类" in k or "跟踪" in k)), "")

        prices = tbl.get(price_k, []) if price_k else []
        pcts = tbl.get(pct_k, []) if pct_k else []
        amts = tbl.get(amt_k, []) if amt_k else []
        caps = tbl.get(cap_k, []) if cap_k else []
        cats = tbl.get(cat_k, []) if cat_k else []

        buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
        n = min(len(codes), len(names))
        for i in range(n):
            c = str(codes[i] or "").strip()
            nm = str(names[i] or "").strip()
            if not c or not nm:
                continue
            raw_cat = str(cats[i] if i < len(cats) else "")
            if any(x in nm for x in ("纳指", "标普", "恒生", "港股", "日经", "中概", "德国")):
                cat = "跨境与海外ETF"
            elif any(x in nm for x in ("国债", "政金债", "短融", "转债", "城投", "基准国债")):
                cat = "债券与货币ETF"
            elif any(x in nm for x in ("黄金", "豆粕", "有色", "能源化工", "商品", "白银")):
                cat = "商品与黄金ETF"
            elif any(x in nm for x in ("300", "500", "1000", "2000", "上证50", "创业板", "科创", "A500", "中证A")):
                cat = "核心宽基ETF"
            elif raw_cat:
                cat = raw_cat[:10]
            else:
                cat = "行业与主题ETF"
            last = _f(prices[i] if i < len(prices) else None, 1.0)
            pct = _f(pcts[i] if i < len(pcts) else None, 0.0)
            amt = _f(amts[i] if i < len(amts) else None, 5e7)
            cap = _f(caps[i] if i < len(caps) else None, max(amt * 8, 5e8))
            buckets[cat].append({
                "code": c,
                "name": nm,
                "last": round(last, 3),
                "pct": round(pct, 2),
                "amt": round(amt, 0),
                "cap": round(cap, 0),
            })

        groups = []
        for g_name, items in buckets.items():
            items.sort(key=lambda x: x["cap"], reverse=True)
            groups.append({"name": g_name, "items": items[:80]})
        if not groups:
            return {}
        return {
            "level": "stocks",
            "kind": "etf",
            "trade_date": trade_date,
            "quote_time": f"{trade_date} 15:00:00",
            "total_stocks": sum(len(g["items"]) for g in groups),
            "groups": groups,
        }

    def fetch_ipo_calendar_ifind(self) -> list[dict[str, Any]]:
        """Fetch recent & upcoming IPO listings/subscriptions via THS_WCQuery."""
        tbl = self.fetch_wc_table("近期新股申购 新股上市日 申购日期 发行价 发行总数 募集资金总额 上市板块", "stock")
        if not tbl:
            return []
        codes = tbl.get("股票代码", [])
        names = tbl.get("股票简称", [])
        sub_k = next((k for k in tbl if "申购日" in k), "")
        list_k = next((k for k in tbl if "上市日" in k), "")
        px_k = next((k for k in tbl if "发行价" in k), "")
        sh_k = next((k for k in tbl if "发行总数" in k or "发行数量" in k), "")
        amt_k = next((k for k in tbl if "募集资金" in k), "")
        mkt_k = next((k for k in tbl if "板块" in k or "交易所" in k), "")
        out: list[dict[str, Any]] = []
        for i in range(min(len(codes), len(names))):
            c = str(codes[i] or "").strip()
            nm = str(names[i] or "").strip()
            if not c:
                continue
            dt_str = str((tbl.get(list_k) or tbl.get(sub_k) or [""] * len(codes))[i] or "").strip()[:10]
            if len(dt_str) == 8 and dt_str.isdigit():
                dt_str = f"{dt_str[:4]}-{dt_str[4:6]}-{dt_str[6:8]}"
            px = _f((tbl.get(px_k) or [0] * len(codes))[i], 0.0)
            sh = _f((tbl.get(sh_k) or [0] * len(codes))[i], 0.0)
            amt = _f((tbl.get(amt_k) or [0] * len(codes))[i], px * sh)
            mkt = str((tbl.get(mkt_k) or [""] * len(codes))[i] or "")
            exch = "SSE" if c.endswith(".SH") else ("SZSE" if c.endswith(".SZ") else ("BSE" if c.endswith(".BJ") else (mkt or "SZSE")))
            out.append({
                "date": dt_str,
                "code": c,
                "name": nm,
                "exchange": exch,
                "status": "已定价/申购" if px > 0 else "待询价",
                "issue_price": round(px, 2) if px > 0 else None,
                "issue_shares": int(sh) if sh > 0 else None,
                "deal_amount": round(amt, 0) if amt > 0 else None,
            })
        return out

    # ---- Dimension 4: Announcements / Breaking Filings (THS_ReportQuery) ----
    def fetch_announcements(
        self,
        codes: list[str],
        end_date: str,
        lookback_days: int = 45,
    ) -> list[dict[str, Any]]:
        stock_codes = [c for c in codes if DEFAULT_TYPES.get(c, "stock") == "stock"]
        if not stock_codes:
            return []
        end_dt = datetime.strptime(end_date, "%Y-%m-%d")
        start_str = (end_dt - timedelta(days=lookback_days)).strftime("%Y-%m-%d")
        with self._lock:
            res = self._sdk.THS_ReportQuery(
                ",".join(stock_codes),
                f"beginrDate:{start_str};endrDate:{end_date};reportType:901",
                "reportDate:Y,thscode:Y,secName:Y,ctime:Y,reportTitle:Y,pdfURL:Y",
                "format:json",
            )
        if res.errorcode != 0 or not res.data:
            return []
        items: list[dict[str, Any]] = []
        for tbl in _decode_payload(res.data).get("tables", []):
            t = tbl.get("table", {})
            cs = t.get("thscode", [])
            ns = t.get("secName", [])
            rds = t.get("reportDate", [])
            cts = t.get("ctime", [])
            titles = t.get("reportTitle", [])
            urls = t.get("pdfURL", [])
            for i in range(len(cs)):
                items.append(
                    {
                        "code": str(cs[i]),
                        "sec_name": str(ns[i] if i < len(ns) else ""),
                        "report_date": str(rds[i] if i < len(rds) else ""),
                        "ctime": str(cts[i] if i < len(cts) else ""),
                        "title": str(titles[i] if i < len(titles) else ""),
                        "pdf_url": str(urls[i] if i < len(urls) else ""),
                    }
                )
        items.sort(key=lambda x: x["ctime"], reverse=True)
        return items

    # ---- Dimension 5: iFinD Concept Indices (885/886xxx.TI) & Northbound/Southbound Connect ----
    def fetch_concept_indices(self, keyword: str = "", limit: int = 80) -> list[dict[str, Any]]:
        """Pull 同花顺封装概念指数 (885xxx.TI / 886xxx.TI, e.g. 6G概念) via zero-quota THS_WCQuery."""
        if not self.is_logged_in:
            return []
        q = f"同花顺概念指数 {keyword} 涨跌幅 换手率 成交额".strip() if keyword else "同花顺概念指数 涨跌幅 换手率 成交额"
        tbl = self.fetch_wc_table(q, "zhishu")
        if not tbl:
            return []
        codes = tbl.get("指数代码") or tbl.get("股票代码") or []
        names = tbl.get("指数简称") or tbl.get("股票简称") or []
        px_k = next((k for k in tbl if ("最新价" in k or "收盘价" in k) and "排名" not in k), "")
        pct_k = next((k for k in tbl if "涨跌幅" in k and "排名" not in k), "")
        tr_k = next((k for k in tbl if "换手率" in k and "排名" not in k), "")
        amt_k = next((k for k in tbl if "成交额" in k and "排名" not in k), "")
        prices = tbl.get(px_k, []) if px_k else []
        pcts = tbl.get(pct_k, []) if pct_k else []
        trs = tbl.get(tr_k, []) if tr_k else []
        amts = tbl.get(amt_k, []) if amt_k else []
        out: list[dict[str, Any]] = []
        for i in range(min(len(codes), len(names), limit)):
            c = str(codes[i] or "").strip()
            nm = str(names[i] or "").strip()
            if not c or not nm:
                continue
            out.append({
                "code": c,
                "name": nm,
                "last": round(_f(prices[i] if i < len(prices) else None, 0.0), 2),
                "pct": round(_f(pcts[i] if i < len(pcts) else None, 0.0), 2),
                "turnover": round(_f(trs[i] if i < len(trs) else None, 0.0), 2),
                "amt": round(_f(amts[i] if i < len(amts) else None, 0.0), 0),
                "source": "ifind_live",
            })
        return out

    def fetch_connect_flows(self) -> dict[str, Any]:
        """Query Stock Connect (北向/南向) via THS_WCQuery when Live iFinD is connected.

        Note: Since 2024-08-19, SSE/SZSE ceased intraday real-time northbound net-buy disclosure;
        only post-close northbound turnover & intraday southbound flows are published by exchanges.
        """
        if not self.is_logged_in:
            return {"available": False, "source": "offline"}
        south_tbl = self.fetch_wc_table("港股通 南向资金 净买入 成交额", "zhishu")
        north_tbl = self.fetch_wc_table("沪股通 深股通 北向资金 成交额", "zhishu")
        return {
            "available": bool(south_tbl or north_tbl),
            "source": "ifind_live",
            "south_raw": south_tbl,
            "north_raw": north_tbl,
        }
