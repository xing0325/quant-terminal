"""Offline unit tests for PublicMarketClient, Python 3.9+ models, config auto-source,
trading session boundaries, and sleep/wake resilient MarketDataEngine live mode.
"""

from __future__ import annotations

import json
import os
import tempfile
import threading
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from quant_terminal.config import TerminalConfig, resolve_data_source
from quant_terminal.engine import MarketDataEngine, is_cn_trading_session
from quant_terminal.models import AlertEvent, Bar1m, OrderLevel, Tick
from quant_terminal.public_market_client import (
    PublicMarketClient,
    _is_index_code,
    _to_eastmoney_secid,
    _to_tencent_sym,
)
from quant_terminal.storage import TickStore


class _FakeHTTPResponse:
    def __init__(self, raw_bytes: bytes):
        self._raw = raw_bytes

    def read(self) -> bytes:
        return self._raw

    def __enter__(self) -> "_FakeHTTPResponse":
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        return None


def _build_tencent_line(
    sym: str,
    *,
    mkt_id: str = "1",
    name: str = "贵州茅台",
    code6: str = "600519",
    latest: str = "1532.88",
    pre_close: str = "1513.00",
    open_px: str = "1518.00",
    vol_lots: str = "43230",
    bids: list[tuple[str, str]] | None = None,
    asks: list[tuple[str, str]] | None = None,
    recent_trade: str = "14:59:57/1532.88/5/B/766440",
    ts_raw: str = "20261207150000",
    high: str = "1540.00",
    low: str = "1515.00",
    part35: str = "1532.88/43230/6585975168",
    amt_wan: str = "658598",
    turnover: str = "0.34",
    pe_ttm: str = "23.02",
    float_cap: str = "19255.98",
    total_cap: str = "19255.98",
    pb_mrq: str = "6.97",
    upper_lim: str = "1664.30",
    down_lim: str = "1361.70",
    pe_dyn: str = "21.50",
    pe_stat: str = "24.10",
) -> str:
    parts = [""] * 56
    parts[0] = mkt_id
    parts[1] = name
    parts[2] = code6
    parts[3] = latest
    parts[4] = pre_close
    parts[5] = open_px
    parts[6] = vol_lots
    parts[7] = "22000"
    parts[8] = "21230"

    if bids is None:
        bids = [
            ("1532.00", "4"),
            ("1531.00", "2"),
            ("1530.90", "1"),
            ("1530.11", "1"),
            ("1530.10", "2"),
        ]
    if asks is None:
        asks = [
            ("1532.88", "5"),
            ("1533.00", "10"),
            ("1533.50", "3"),
            ("1534.00", "8"),
            ("1534.50", "4"),
        ]
    for i in range(5):
        bp, bs = bids[i] if i < len(bids) else ("0.00", "0")
        ap, a_sz = asks[i] if i < len(asks) else ("0.00", "0")
        parts[9 + i * 2] = bp
        parts[10 + i * 2] = bs
        parts[19 + i * 2] = ap
        parts[20 + i * 2] = a_sz

    parts[29] = recent_trade
    parts[30] = ts_raw
    parts[31] = "19.88"
    parts[32] = "1.31"
    parts[33] = high
    parts[34] = low
    parts[35] = part35
    parts[36] = vol_lots
    parts[37] = amt_wan
    parts[38] = turnover
    parts[39] = pe_ttm
    parts[44] = float_cap
    parts[45] = total_cap
    parts[46] = pb_mrq
    parts[47] = upper_lim
    parts[48] = down_lim
    parts[52] = pe_dyn
    parts[53] = pe_stat
    return f'v_{sym}="{"~".join(parts)}";'


class TestModelsPython39Compat(unittest.TestCase):
    def test_all_four_dataclasses_instantiate_and_serialize(self) -> None:
        lv = OrderLevel(price=10.5, size=200.0)
        self.assertEqual(lv.to_dict(), {"price": 10.5, "size": 200.0})

        tk = Tick(
            code="600519.SH",
            name="贵州茅台",
            trade_date="2026-12-07",
            ts="2026-12-07 10:00:00",
            ts_epoch=1796608800.0,
            pre_close=1500.0,
            open=1510.0,
            high=1530.0,
            low=1505.0,
            latest=1525.0,
            volume=100000.0,
            amount=152000000.0,
            bids=[OrderLevel(1524.0, 500.0)],
            asks=[OrderLevel(1525.0, 300.0)],
        )
        d = tk.to_dict()
        self.assertEqual(d["code"], "600519.SH")
        self.assertAlmostEqual(d["vwap"], 1520.0, places=2)
        self.assertAlmostEqual(d["imbalance"], 25.0, places=2)

        bar = Bar1m("600519.SH", "2026-12-07 10:00", 1510.0, 1530.0, 1505.0, 1525.0, 5000.0, 7600000.0)
        self.assertEqual(bar.to_dict()["time"], "10:00")

        al = AlertEvent("2026-12-07 10:00:00", "600519.SH", "贵州茅台", "HIGH", "急拉", "test", 1525.0, 1.67)
        self.assertEqual(al.to_dict()["kind"], "急拉")


class TestCodeMappingAndSourceResolution(unittest.TestCase):
    def test_code_mapping_helpers(self) -> None:
        # Shanghai stocks, indices, STAR, ETFs
        self.assertEqual(_to_tencent_sym("600519.SH"), "sh600519")
        self.assertEqual(_to_tencent_sym("688981.SH"), "sh688981")
        self.assertEqual(_to_tencent_sym("000001.SH"), "sh000001")
        self.assertEqual(_to_tencent_sym("000300.SH"), "sh000300")
        self.assertEqual(_to_tencent_sym("000688.SH"), "sh000688")
        self.assertEqual(_to_tencent_sym("510300.SH"), "sh510300")
        self.assertEqual(_to_tencent_sym("588000.SH"), "sh588000")

        self.assertEqual(_to_eastmoney_secid("600519.SH"), "1.600519")
        self.assertEqual(_to_eastmoney_secid("000001.SH"), "1.000001")
        self.assertEqual(_to_eastmoney_secid("510300.SH"), "1.510300")

        # Shenzhen stocks, indices, ChiNext, ETFs
        self.assertEqual(_to_tencent_sym("000001.SZ"), "sz000001")
        self.assertEqual(_to_tencent_sym("002594.SZ"), "sz002594")
        self.assertEqual(_to_tencent_sym("300033.SZ"), "sz300033")
        self.assertEqual(_to_tencent_sym("399001.SZ"), "sz399001")
        self.assertEqual(_to_tencent_sym("399006.SZ"), "sz399006")
        self.assertEqual(_to_tencent_sym("159915.SZ"), "sz159915")

        self.assertEqual(_to_eastmoney_secid("300033.SZ"), "0.300033")
        self.assertEqual(_to_eastmoney_secid("399006.SZ"), "0.399006")
        self.assertEqual(_to_eastmoney_secid("159915.SZ"), "0.159915")

        # Beijing Stock Exchange
        self.assertEqual(_to_tencent_sym("830799.BJ"), "bj830799")
        self.assertEqual(_to_eastmoney_secid("830799.BJ"), "0.830799")

        # Index detection: 000001.SH is index, 000001.SZ is stock!
        self.assertTrue(_is_index_code("000001.SH"))
        self.assertTrue(_is_index_code("000300.SH"))
        self.assertTrue(_is_index_code("000688.SH"))
        self.assertTrue(_is_index_code("399001.SZ"))
        self.assertTrue(_is_index_code("399006.SZ"))
        self.assertTrue(_is_index_code("899050.BJ"))
        self.assertFalse(_is_index_code("000001.SZ"))
        self.assertFalse(_is_index_code("600519.SH"))
        self.assertFalse(_is_index_code("510300.SH"))

        # Overseas / unsupported suffixes return None gracefully
        for unsupported in (
            "SPX.GI",
            "USDCNH.FX",
            "BABA.N",
            "AAPL.O",
            "00700.HK",
            "HSI.HI",
            "US10Y.GBM",
            "IF00.CFE",
            "886035.TI",
            "NB:NORTH_TOTAL",
            "NT:HS300_BASKET",
            "SEC:电子",
        ):
            self.assertIsNone(_to_tencent_sym(unsupported), unsupported)
            self.assertIsNone(_to_eastmoney_secid(unsupported), unsupported)

    def test_resolve_data_source(self) -> None:
        cfg_pub = TerminalConfig(data_source="public", username="u", password="p")
        self.assertEqual(resolve_data_source(cfg_pub), "public")

        cfg_ifind = TerminalConfig(data_source="ifind")
        self.assertEqual(resolve_data_source(cfg_ifind), "ifind")

        cfg_auto_creds = TerminalConfig(data_source="auto", username="u", password="p")
        # macOS always resolves auto -> public even with creds & SDK dir
        with mock.patch("quant_terminal.config.sys.platform", "darwin"), mock.patch.object(
            Path, "exists", return_value=True
        ):
            self.assertEqual(resolve_data_source(cfg_auto_creds), "public")

        # Linux with SDK dir AND creds -> ifind
        with mock.patch("quant_terminal.config.sys.platform", "linux"), mock.patch.object(
            Path, "exists", return_value=True
        ):
            self.assertEqual(resolve_data_source(cfg_auto_creds), "ifind")

        # Linux without SDK dir -> public
        with mock.patch("quant_terminal.config.sys.platform", "linux"), mock.patch.object(
            Path, "exists", return_value=False
        ):
            self.assertEqual(resolve_data_source(cfg_auto_creds), "public")

        # Linux with SDK dir but missing password -> public
        cfg_no_pw = TerminalConfig(data_source="auto", username="u", password="")
        with mock.patch("quant_terminal.config.sys.platform", "linux"), mock.patch.object(
            Path, "exists", return_value=True
        ):
            self.assertEqual(resolve_data_source(cfg_no_pw), "public")

        # from_env reads DATA_SOURCE and lets kwarg override
        with mock.patch.dict(os.environ, {"DATA_SOURCE": "public"}, clear=False):
            c1 = TerminalConfig.from_env()
            self.assertEqual(c1.data_source, "public")
            c2 = TerminalConfig.from_env(data_source="ifind")
            self.assertEqual(c2.data_source, "ifind")


class TestTradingSessionBoundaries(unittest.TestCase):
    def test_cn_trading_session_boundaries(self) -> None:
        # 2026-12-07 is a Monday
        cases = [
            (datetime(2026, 12, 7, 9, 13, 59), False),
            (datetime(2026, 12, 7, 9, 14, 0), True),
            (datetime(2026, 12, 7, 9, 15, 0), True),
            (datetime(2026, 12, 7, 11, 30, 0), True),
            (datetime(2026, 12, 7, 11, 36, 59), True),
            (datetime(2026, 12, 7, 11, 37, 0), False),
            (datetime(2026, 12, 7, 12, 0, 0), False),
            (datetime(2026, 12, 7, 12, 53, 59), False),
            (datetime(2026, 12, 7, 12, 54, 0), True),
            (datetime(2026, 12, 7, 13, 0, 0), True),
            (datetime(2026, 12, 7, 15, 0, 0), True),
            (datetime(2026, 12, 7, 15, 8, 59), True),
            (datetime(2026, 12, 7, 15, 9, 0), False),
            (datetime(2026, 12, 7, 20, 0, 0), False),
            # Saturday 2026-12-12 & Sunday 2026-12-13
            (datetime(2026, 12, 12, 10, 0, 0), False),
            (datetime(2026, 12, 13, 14, 0, 0), False),
        ]
        for dt, expected in cases:
            self.assertEqual(is_cn_trading_session(dt), expected, f"Failed for {dt}")

        # UTC-aware conversion: 2026-12-07 02:00 UTC == 10:00 Beijing (Monday -> True)
        self.assertTrue(is_cn_trading_session(datetime(2026, 12, 7, 2, 0, tzinfo=timezone.utc)))
        # 2026-12-07 04:00 UTC == 12:00 Beijing (Lunch -> False)
        self.assertFalse(is_cn_trading_session(datetime(2026, 12, 7, 4, 0, tzinfo=timezone.utc)))


class TestPublicMarketClientParsing(unittest.TestCase):
    def test_tencent_realtime_batch_5level_limits_fundamentals_and_index_scale(self) -> None:
        stock_line = _build_tencent_line("sh600519")
        index_line = _build_tencent_line(
            "sh000001",
            mkt_id="1",
            name="上证指数",
            code6="000001",
            latest="3600.62",
            pre_close="3588.10",
            open_px="3592.00",
            vol_lots="455226320",
            bids=[("0.00", "0")] * 5,
            asks=[("0.00", "0")] * 5,
            recent_trade="",
            ts_raw="20261207150000",
            high="3612.50",
            low="3585.00",
            # Note: Tencent indices may put 万元 in parts[35] too — parser must NOT under-scale!
            part35="3600.62/455226320/73322067",
            amt_wan="73322067",
            turnover="1.12",
            pe_ttm="0",
            float_cap="0",
            total_cap="0",
            pb_mrq="0",
            upper_lim="0",
            down_lim="0",
            pe_dyn="",
            pe_stat="",
        )
        etf_line = _build_tencent_line(
            "sh510300",
            mkt_id="1",
            name="沪深300ETF",
            code6="510300",
            latest="4.063",
            pre_close="4.040",
            open_px="4.050",
            vol_lots="23873435",
            bids=[("4.062", "8954"), ("4.061", "13323"), ("4.060", "8779"), ("4.059", "2351"), ("4.058", "1079")],
            asks=[("4.063", "5000"), ("4.064", "6000"), ("4.065", "7000"), ("4.066", "8000"), ("4.067", "9000")],
            recent_trade="14:59:58/4.063/100/S/40630",
            ts_raw="20261207150000",
            high="4.080",
            low="4.045",
            part35="4.063/23873435/9715514941",
            amt_wan="971551",
            turnover="6.70",
            pe_ttm="",
            float_cap="2364.00",
            total_cap="2364.00",
            pb_mrq="",
            upper_lim="4.444",
            down_lim="3.636",
            pe_dyn="",
            pe_stat="",
        )
        payload = ("\n".join([stock_line, index_line, etf_line]) + "\n").encode("gbk")

        requested_urls: list[str] = []

        def fake_urlopen(req, timeout=6.0):
            requested_urls.append(req.full_url)
            return _FakeHTTPResponse(payload)

        client = PublicMarketClient()
        self.assertFalse(client.is_logged_in)
        code, ms = client.login()
        self.assertEqual(code, 0)
        self.assertGreaterEqual(ms, 0.0)
        self.assertTrue(client.is_logged_in)

        with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen):
            # Include overseas/unsupported codes to confirm graceful skipping
            ticks, rtt_ms, dvol = client.fetch_realtime_batch(
                ["600519.SH", "000001.SH", "510300.SH", "SPX.GI", "USDCNH.FX", "IF00.CFE"]
            )

        self.assertEqual(len(requested_urls), 1)
        self.assertIn("q=sh600519,sh000001,sh510300", requested_urls[0])
        self.assertEqual(len(ticks), 3)
        self.assertGreater(dvol, 0)
        self.assertGreaterEqual(rtt_ms, 0.0)

        by_code = {t.code: t for t in ticks}

        # Stock check: volume & bid/ask sizes × 100 shares, exact CNY amount from parts[35]
        mt = by_code["600519.SH"]
        self.assertEqual(mt.name, "贵州茅台")
        self.assertAlmostEqual(mt.latest, 1532.88)
        self.assertAlmostEqual(mt.pre_close, 1513.00)
        self.assertAlmostEqual(mt.open, 1518.00)
        self.assertAlmostEqual(mt.high, 1540.00)
        self.assertAlmostEqual(mt.low, 1515.00)
        self.assertAlmostEqual(mt.volume, 4323000.0)  # 43230 lots * 100 shares
        self.assertAlmostEqual(mt.amount, 6585975168.0)  # exact CNY
        self.assertAlmostEqual(mt.upper_limit, 1664.30)
        self.assertAlmostEqual(mt.down_limit, 1361.70)
        self.assertAlmostEqual(mt.turnover_ratio, 0.34)
        self.assertEqual(mt.trade_date, "2026-12-07")
        self.assertEqual(mt.ts, "2026-12-07 15:00:00")
        self.assertEqual(mt.trade_type, 5)
        self.assertEqual(len(mt.bids), 5)
        self.assertEqual(len(mt.asks), 5)
        self.assertAlmostEqual(mt.bids[0].price, 1532.00)
        self.assertAlmostEqual(mt.bids[0].size, 400.0)
        self.assertAlmostEqual(mt.asks[0].price, 1532.88)
        self.assertAlmostEqual(mt.asks[0].size, 500.0)

        # Index check: volume kept in lots (matching market_ticks.db) and amount in CNY (parts[37]*10000)
        idx = by_code["000001.SH"]
        self.assertEqual(idx.name, "上证指数")
        self.assertAlmostEqual(idx.volume, 455226320.0)  # lots, NOT * 100
        self.assertAlmostEqual(idx.amount, 733220670000.0)  # CNY
        self.assertEqual(idx.bids, [])
        self.assertEqual(idx.asks, [])

        # ETF check: volume & bids × 100 shares
        etf = by_code["510300.SH"]
        self.assertAlmostEqual(etf.volume, 2387343500.0)
        self.assertAlmostEqual(etf.bids[0].size, 895400.0)
        self.assertEqual(etf.trade_type, 1)

        # Cached names, limits, and 3-caliber fundamentals require ZERO additional HTTP calls
        with mock.patch("urllib.request.urlopen", side_effect=AssertionError("Should use cache!")):
            names = client.fetch_names(["600519.SH", "000001.SH"])
            self.assertEqual(names["600519.SH"], "贵州茅台")
            self.assertEqual(names["000001.SH"], "上证指数")

            limits = client.fetch_limits(["600519.SH", "510300.SH"])
            self.assertEqual(limits["600519.SH"], (1664.30, 1361.70))
            self.assertEqual(limits["510300.SH"], (4.444, 3.636))

            funda = client.fetch_fundamentals(
                ["600519.SH", "000001.SH", "510300.SH"],
                "2026-12-07",
                existing={"600519.SH": {"roe_ttm": 30.29, "industry": "食品饮料", "concepts": ["白酒"]}},
            )
            self.assertIn("600519.SH", funda)
            self.assertNotIn("000001.SH", funda)
            self.assertNotIn("510300.SH", funda)
            f = funda["600519.SH"]
            self.assertAlmostEqual(f["market_cap_yi"], 19255.98)
            self.assertAlmostEqual(f["pe_ttm"], 23.02)
            self.assertAlmostEqual(f["pe_dynamic"], 21.50)
            self.assertAlmostEqual(f["pe_static"], 24.10)
            self.assertAlmostEqual(f["pb_mrq"], 6.97)
            self.assertAlmostEqual(f["roe_ttm"], 30.29)  # preserved stored ROE
            self.assertEqual(f["industry"], "食品饮料")

        # Quota stats check
        stats = client.get_quota_stats()
        self.assertEqual(stats["source"], "public_http")
        self.assertEqual(stats["provider"], "Tencent + Eastmoney")
        self.assertEqual(stats["calls"], 1)
        self.assertEqual(stats["errors"], 0)
        self.assertIn("无限", stats["daily_limit"])

        # Chunking check (>50 codes -> 2 HTTP calls)
        many_codes = [f"60{i:04d}.SH" for i in range(65)]
        chunk_urls: list[str] = []

        def fake_chunk_open(req, timeout=6.0):
            chunk_urls.append(req.full_url)
            return _FakeHTTPResponse(b"")

        with mock.patch("urllib.request.urlopen", side_effect=fake_chunk_open):
            client.fetch_realtime_batch(many_codes)
        self.assertEqual(len(chunk_urls), 2)

        client.logout()
        self.assertFalse(client.is_logged_in)

    def test_get_latest_trading_day_online_and_offline_fallback(self) -> None:
        client = PublicMarketClient()
        idx_line = _build_tencent_line("sh000001", ts_raw="20261204150000", name="上证指数", code6="000001").encode("gbk")
        with mock.patch("urllib.request.urlopen", return_value=_FakeHTTPResponse(idx_line)):
            self.assertEqual(client.get_latest_trading_day(), "2026-12-04")

        # Fresh client offline -> falls back to latest Beijing weekday
        offline_cli = PublicMarketClient()
        with mock.patch("urllib.request.urlopen", side_effect=OSError("network down")):
            td = offline_cli.get_latest_trading_day()
            dt = datetime.strptime(td, "%Y-%m-%d")
            self.assertLess(dt.weekday(), 5)

    def test_eastmoney_daily_minute_klines_and_tencent_fallback(self) -> None:
        client = PublicMarketClient()

        em_daily_resp = json.dumps(
            {
                "data": {
                    "code": "600519",
                    "klines": [
                        # date,open,close,high,low,vol_lots,amount,turnover_pct
                        "2026-12-04,1500.00,1513.00,1520.00,1495.00,57515,8658151399.0,0.46",
                        "2026-12-07,1518.00,1532.88,1540.00,1515.00,43230,6585975168.0,0.34",
                    ],
                }
            }
        ).encode("utf-8")

        em_idx_resp = json.dumps(
            {
                "data": {
                    "code": "000001",
                    "klines": [
                        "2026-12-07,3592.00,3600.62,3612.50,3585.00,455226320,733220670000.0,1.12",
                    ],
                }
            }
        ).encode("utf-8")

        def fake_daily_open(req, timeout=6.0):
            if "secid=1.600519" in req.full_url:
                return _FakeHTTPResponse(em_daily_resp)
            if "secid=1.000001" in req.full_url:
                return _FakeHTTPResponse(em_idx_resp)
            raise OSError("unexpected url")

        with mock.patch("urllib.request.urlopen", side_effect=fake_daily_open):
            daily_map = client.fetch_daily_bars(["600519.SH", "000001.SH", "SPX.GI"], "2026-12-07", lookback_days=1850)

        self.assertIn("600519.SH", daily_map)
        self.assertIn("000001.SH", daily_map)
        self.assertNotIn("SPX.GI", daily_map)

        b0, b1 = daily_map["600519.SH"]
        self.assertEqual(b0["time"], "2026-12-04")
        self.assertAlmostEqual(b0["open"], 1500.0)
        self.assertAlmostEqual(b0["high"], 1520.0)
        self.assertAlmostEqual(b0["low"], 1495.0)
        self.assertAlmostEqual(b0["close"], 1513.0)
        self.assertAlmostEqual(b0["volume"], 5751500.0)  # lots * 100 shares
        self.assertAlmostEqual(b0["turnover_ratio"], 0.46)
        self.assertAlmostEqual(b1["change_pct"], round((1532.88 - 1513.0) / 1513.0 * 100.0, 2))

        # Index daily volume kept in lots (not * 100)
        self.assertAlmostEqual(daily_map["000001.SH"][0]["volume"], 455226320.0)

        # Tencent fqkline fallback when Eastmoney fails
        tc_fallback_resp = json.dumps(
            {
                "data": {
                    "sz300033": {
                        "qfqday": [
                            ["2026-12-04", "195.00", "198.16", "201.00", "194.50", "107167"],
                            ["2026-12-07", "198.50", "199.00", "202.00", "197.00", "85605"],
                        ]
                    }
                }
            }
        ).encode("utf-8")

        def fake_fallback_open(req, timeout=6.0):
            if "eastmoney.com" in req.full_url:
                raise OSError("eastmoney timeout")
            if "web.ifzq.gtimg.cn" in req.full_url:
                return _FakeHTTPResponse(tc_fallback_resp)
            raise OSError("unexpected")

        with mock.patch("urllib.request.urlopen", side_effect=fake_fallback_open):
            fb_map = client.fetch_daily_bars(["300033.SZ"], "2026-12-07", lookback_days=500)

        self.assertEqual(len(fb_map["300033.SZ"]), 2)
        self.assertAlmostEqual(fb_map["300033.SZ"][1]["close"], 199.00)
        self.assertAlmostEqual(fb_map["300033.SZ"][1]["high"], 202.00)
        self.assertAlmostEqual(fb_map["300033.SZ"][1]["volume"], 8560500.0)

        # Eastmoney minute bars (15m)
        em_min_resp = json.dumps(
            {
                "data": {
                    "klines": [
                        "2026-12-07 09:45,198.50,199.20,200.00,198.10,12000,239000000.0,0.22",
                        "2026-12-07 10:00,199.20,199.80,200.50,199.00,9500,189800000.0,0.18",
                    ]
                }
            }
        ).encode("utf-8")
        with mock.patch("urllib.request.urlopen", return_value=_FakeHTTPResponse(em_min_resp)):
            mbars = client.fetch_minute_bars("300033.SZ", 15, "2026-12-07", lookback_days=10)
        self.assertEqual(len(mbars), 2)
        self.assertEqual(mbars[0]["time"], "2026-12-07 09:45")
        self.assertAlmostEqual(mbars[0]["volume"], 1200000.0)
        self.assertAlmostEqual(mbars[1]["close"], 199.80)

    def test_eastmoney_intraday_trends_and_sentiment_and_safe_fallbacks(self) -> None:
        client = PublicMarketClient()
        trends_resp = json.dumps(
            {
                "data": {
                    "code": "600519",
                    "name": "贵州茅台",
                    "preClose": 1513.00,
                    "trends": [
                        "2026-12-07 09:30,1518.00,1520.00,1521.00,1517.00,1200,182400000.0,1519.50",
                        "2026-12-07 09:31,1520.00,1525.00,1526.00,1519.50,800,121800000.0,1521.00",
                    ],
                }
            }
        ).encode("utf-8")

        with mock.patch("urllib.request.urlopen", return_value=_FakeHTTPResponse(trends_resp)):
            ticks, ms = client.fetch_intraday_snapshots(
                "600519.SH", "2026-12-07", "09:25:00", "15:00:05", limits=(1664.30, 1361.70)
            )
        self.assertGreaterEqual(ms, 0.0)
        self.assertEqual(len(ticks), 2)
        self.assertEqual(ticks[0].ts, "2026-12-07 09:30:00")
        self.assertAlmostEqual(ticks[0].open, 1518.00)
        self.assertAlmostEqual(ticks[0].volume, 120000.0)
        self.assertAlmostEqual(ticks[1].high, 1526.00)
        self.assertAlmostEqual(ticks[1].low, 1517.00)
        self.assertAlmostEqual(ticks[1].volume, 200000.0)  # cumulative 1200+800 lots * 100
        self.assertAlmostEqual(ticks[1].delta_vol, 80000.0)
        self.assertAlmostEqual(ticks[1].pre_close, 1513.00)
        self.assertAlmostEqual(ticks[1].upper_limit, 1664.30)

        # Market sentiment success
        sent_resp = json.dumps(
            {
                "data": {
                    "diff": [
                        {
                            "f12": "BK1036",
                            "f14": "半导体",
                            "f2": 1520.0,
                            "f3": 2.45,
                            "f6": 5e10,
                            "f104": 120,
                            "f105": 30,
                            "f106": 5,
                            "f128": "中芯国际",
                            "f140": "688981",
                            "f141": 1,
                            "f136": 6.8,
                        }
                    ]
                }
            }
        ).encode("utf-8")
        with mock.patch("urllib.request.urlopen", return_value=_FakeHTTPResponse(sent_resp)):
            sent = client.fetch_market_sentiment("2026-12-07")
        self.assertEqual(sent["total_stocks"], 155)
        self.assertEqual(sent["sectors"][0]["name"], "半导体")
        self.assertEqual(sent["sectors"][0]["leader_code"], "688981.SH")

        # Safe empty fallbacks when offline/throttled
        with mock.patch("urllib.request.urlopen", side_effect=OSError("offline")):
            self.assertEqual(client.fetch_market_sentiment("2026-12-07"), {})
            self.assertEqual(client.fetch_concept_indices(limit=10), [])
        self.assertEqual(client.fetch_heatmap_snapshot("2026-12-07"), {})
        self.assertEqual(client.fetch_etf_heatmap_ifind("2026-12-07"), {})
        self.assertEqual(client.fetch_ipo_calendar_ifind(), [])
        self.assertEqual(client.fetch_announcements(["600519.SH"], "2026-12-07"), [])
        self.assertEqual(client.fetch_connect_flows(), {"available": False, "source": "public_http"})


class TestEngineLivePublicAndWakeRecovery(unittest.TestCase):
    def _make_mock_bars(self, count: int = 40, last_date: str = "2026-12-07") -> list[dict]:
        bars = []
        base_px = 1500.0
        end_dt = datetime.strptime(last_date, "%Y-%m-%d")
        for i in range(count):
            d_str = (end_dt - timedelta(days=count - 1 - i)).strftime("%Y-%m-%d")
            px = base_px + i
            bars.append(
                {
                    "time": d_str,
                    "open": px - 2.0,
                    "high": px + 5.0,
                    "low": px - 4.0,
                    "close": px,
                    "volume": 3500000.0,
                    "amount": px * 3500000.0,
                    "change_pct": 0.5,
                    "turnover_ratio": 0.4,
                }
            )
        return bars

    def test_live_startup_reconnect_wake_recovery_and_on_demand_hydration(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "test.db"
            store = TickStore(db_path)
            # Seed cached sentiment & fundamentals (with ROE & industry) to verify non-clobbering
            store.save_market_sentiment(
                "2026-12-04",
                {
                    "trade_date": "2026-12-04",
                    "total_stocks": 5000,
                    "up_count": 3200,
                    "down_count": 1700,
                    "flat_count": 100,
                    "up_ratio": 64.0,
                    "temperature": 62.0,
                    "mood_label": "偏暖活跃",
                    "sectors": [{"name": "食品饮料", "avg_pct": 1.2, "up_ratio": 70.0, "up_count": 70, "count": 100}],
                },
            )
            store.save_fundamentals(
                "2026-12-04",
                {
                    "600519.SH": {
                        "code": "600519.SH",
                        "name": "贵州茅台",
                        "trade_date": "2026-12-04",
                        "market_cap_yi": 18900.0,
                        "pe_ttm": 22.8,
                        "pb_mrq": 6.9,
                        "roe_ttm": 30.29,
                        "industry": "食品饮料",
                        "concepts": ["白酒概念"],
                    }
                },
            )

            cfg = TerminalConfig(
                codes=["600519.SH", "000001.SH"],
                db_path=db_path,
                poll_interval=0.05,
                record_live=True,
                data_source="public",
            )
            engine = MarketDataEngine(config=cfg, mode="live", store=store)
            engine._min_public_poll_interval = 0.05
            engine._login_retry_interval = 0.05
            engine._off_hours_sleep = 0.05
            engine._wake_gap_seconds = 45.0

            # Build a PublicMarketClient subclass whose methods simulate:
            # 1) 1 transient login failure -> retry -> succeeds
            # 2) 1 transient poll network error -> RECONNECTING -> recovers to LIVE
            # 3) simulated lid-close wall-clock jump (+120s) -> triggers wake recovery
            bars_40 = self._make_mock_bars(40, "2026-12-07")
            base_min_dt = datetime(2026, 12, 4, 9, 45)
            min_bars_40 = [
                {
                    "time": (base_min_dt + timedelta(minutes=15 * i)).strftime("%Y-%m-%d %H:%M"),
                    "open": 130.0 + i * 0.1,
                    "high": 131.0 + i * 0.1,
                    "low": 129.5 + i * 0.1,
                    "close": 130.5 + i * 0.1,
                    "volume": 100000.0,
                    "amount": 13050000.0,
                    "turnover_ratio": 0.1,
                }
                for i in range(40)
            ]

            wall_clock = [1796600000.0]
            login_attempts = [0]
            poll_attempts = [0]
            daily_calls: list[tuple[list[str], str]] = []
            minute_calls: list[tuple[str, int]] = []
            td_calls = [0]
            live_ready_ev = threading.Event()
            wake_done_ev = threading.Event()

            class FakePublicClient(PublicMarketClient):
                def login(self):
                    login_attempts[0] += 1
                    if login_attempts[0] == 1:
                        return -1, 1.0  # Simulate offline at boot
                    return super().login()

                def get_latest_trading_day(self, ref_date=None):
                    td_calls[0] += 1
                    return "2026-12-07"

                def fetch_names(self, codes):
                    return {c: ("贵州茅台" if c == "600519.SH" else ("五粮液" if c == "000858.SZ" else c)) for c in codes}

                def fetch_limits(self, codes):
                    return {"600519.SH": (1664.30, 1361.70)}

                def fetch_daily_bars(self, codes, trade_date, lookback_days=1850):
                    daily_calls.append((list(codes), trade_date))
                    out = {}
                    for c in codes:
                        if _to_eastmoney_secid(c):
                            out[c] = list(bars_40)
                    return out

                def fetch_minute_bars(self, code, interval_min, trade_date, lookback_days=16):
                    minute_calls.append((code, interval_min))
                    return list(min_bars_40)

                def fetch_fundamentals(self, codes, trade_date, existing=None):
                    return {
                        "600519.SH": {
                            "code": "600519.SH",
                            "name": "贵州茅台",
                            "trade_date": trade_date,
                            "market_cap_yi": 19255.98,
                            "pe_ttm": 23.02,
                            "pe_dynamic": 21.50,
                            "pe_static": 24.10,
                            "pb_mrq": 6.97,
                            "roe_ttm": 29.0,  # should NOT overwrite stored 30.29 in public mode
                        }
                    }

                def fetch_market_sentiment(self, trade_date):
                    return {}  # Simulate Eastmoney clist throttled -> must keep cached DB sentiment!

                def fetch_realtime_batch(self, codes, names=None):
                    poll_attempts[0] += 1
                    if poll_attempts[0] == 1:
                        raise OSError("temporary Wi-Fi reconnect error")
                    tk = Tick(
                        code="600519.SH",
                        name="贵州茅台",
                        trade_date="2026-12-07",
                        ts=f"2026-12-07 10:00:{min(59, poll_attempts[0]):02d}",
                        ts_epoch=1796608800.0 + poll_attempts[0],
                        pre_close=1513.0,
                        open=1518.0,
                        high=1540.0,
                        low=1515.0,
                        latest=1532.88,
                        volume=4323000.0 + poll_attempts[0] * 100.0,
                        amount=6585975168.0,
                        upper_limit=1664.30,
                        down_limit=1361.70,
                        turnover_ratio=0.34,
                        bids=[OrderLevel(1532.0, 400.0)],
                        asks=[OrderLevel(1532.88, 500.0)],
                        source="live",
                    )
                    if poll_attempts[0] >= 2:
                        live_ready_ev.set()
                    if engine.wake_recovery_count >= 1:
                        wake_done_ev.set()
                    return [tk], 12.5, 512.0

            def fake_time():
                wall_clock[0] += 0.05
                return wall_clock[0]

            with (
                mock.patch("quant_terminal.engine.PublicMarketClient", FakePublicClient),
                mock.patch("quant_terminal.engine.is_cn_trading_session", return_value=True),
                mock.patch("quant_terminal.engine.time.time", side_effect=fake_time),
            ):
                engine.start()
                try:
                    self.assertTrue(live_ready_ev.wait(timeout=4.0), "Engine did not recover to LIVE")
                    # Let poll dispatch finish
                    time.sleep(0.15)
                    snap = engine.snapshot("600519.SH")
                    self.assertEqual(snap["status"], "LIVE")
                    self.assertEqual(snap["data_source"], "public")
                    self.assertEqual(snap["quota"]["source"], "public_http")
                    self.assertGreaterEqual(login_attempts[0], 2)
                    self.assertGreaterEqual(engine.total_ticks, 1)

                    # Cached sentiment & stored ROE + industry preserved!
                    self.assertEqual(len(snap["sectors"]), 1)
                    self.assertEqual(snap["sectors"][0]["name"], "食品饮料")
                    funda_mt = engine.fundamentals["600519.SH"]
                    self.assertAlmostEqual(funda_mt["market_cap_yi"], 19255.98)
                    self.assertAlmostEqual(funda_mt["pe_dynamic"], 21.50)
                    self.assertAlmostEqual(funda_mt["roe_ttm"], 30.29)
                    self.assertEqual(funda_mt["industry"], "食品饮料")

                    # On-demand K-line hydration for searched A-share 000858.SZ (synthetic/empty -> fetches real bars)
                    engine.universe_map["000858.SZ"] = {
                        "code": "000858.SZ",
                        "name": "五粮液",
                        "last": 135.0,
                        "pct": 1.2,
                        "asset_type": "stock",
                    }
                    # Pre-mark as synthetic (as if opened before live connected)
                    engine.bars_cache[("000858.SZ", "D")] = bars_40[:5]
                    engine._synthetic_bar_keys.add(("000858.SZ", "D"))
                    engine.bars_cache[("000858.SZ", "15m")] = min_bars_40[:5]
                    engine._synthetic_bar_keys.add(("000858.SZ", "15m"))

                    daily_calls_before = len(daily_calls)
                    chart_d = engine.get_chart_data("000858.SZ", "D", limit=100)
                    self.assertEqual(len(chart_d["candles"]), 40)
                    self.assertNotIn(("000858.SZ", "D"), engine._synthetic_bar_keys)
                    self.assertGreater(len(daily_calls), daily_calls_before)

                    # Repeat within 5 minutes -> throttled, does NOT refetch
                    daily_calls_after = len(daily_calls)
                    engine.get_chart_data("000858.SZ", "D", limit=100)
                    self.assertEqual(len(daily_calls), daily_calls_after)

                    # Minute bar hydration on demand
                    chart_15m = engine.get_chart_data("000858.SZ", "15m", limit=100)
                    self.assertEqual(len(chart_15m["candles"]), 40)
                    self.assertIn(("000858.SZ", 15), minute_calls)
                    self.assertEqual(len(store.load_bars("000858.SZ", "D")), 40)

                    # Simulate Mac lid-close sleep (+120s jump > 45s threshold)
                    daily_before_wake = len(daily_calls)
                    td_before_wake = td_calls[0]
                    wall_clock[0] += 120.0
                    self.assertTrue(wake_done_ev.wait(timeout=4.0), "Wake recovery did not fire")
                    self.assertGreaterEqual(engine.wake_recovery_count, 1)
                    self.assertGreater(td_calls[0], td_before_wake)
                    self.assertGreater(len(daily_calls), daily_before_wake)
                finally:
                    engine.stop()

    def test_off_hours_polls_once_then_idles(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "offhours.db"
            store = TickStore(db_path)
            cfg = TerminalConfig(
                codes=["600519.SH"],
                db_path=db_path,
                poll_interval=0.05,
                record_live=False,
                data_source="public",
            )
            engine = MarketDataEngine(config=cfg, mode="live", store=store)
            engine._min_public_poll_interval = 0.05
            engine._off_hours_sleep = 0.05

            poll_count = [0]
            first_poll_ev = threading.Event()

            class OffHoursPublicClient(PublicMarketClient):
                def get_latest_trading_day(self, ref_date=None):
                    return "2026-12-07"

                def fetch_names(self, codes):
                    return {c: "贵州茅台" for c in codes}

                def fetch_limits(self, codes):
                    return {}

                def fetch_daily_bars(self, codes, trade_date, lookback_days=1850):
                    return {}

                def fetch_fundamentals(self, codes, trade_date, existing=None):
                    return {}

                def fetch_market_sentiment(self, trade_date):
                    return {}

                def fetch_realtime_batch(self, codes, names=None):
                    poll_count[0] += 1
                    first_poll_ev.set()
                    return [], 5.0, 100.0

            with (
                mock.patch("quant_terminal.engine.PublicMarketClient", OffHoursPublicClient),
                mock.patch("quant_terminal.engine.is_cn_trading_session", return_value=False),
            ):
                engine.start()
                try:
                    self.assertTrue(first_poll_ev.wait(timeout=3.0))
                    # Sleep through several off-hours idle intervals; poll count must stay at 1!
                    time.sleep(0.25)
                    self.assertEqual(poll_count[0], 1)
                finally:
                    engine.stop()


class TestCLISourceOption(unittest.TestCase):
    def test_cli_fetch_public_skips_sdk_and_preserves_cached_data(self) -> None:
        from quant_terminal import cli as qt_cli

        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "cli_fetch.db"
            store = TickStore(db_path)
            store.save_market_sentiment(
                "2026-12-04",
                {"trade_date": "2026-12-04", "total_stocks": 5000, "sectors": [{"name": "银行", "avg_pct": 0.5}]},
            )
            store.save_fundamentals(
                "2026-12-04",
                {"600519.SH": {"code": "600519.SH", "name": "贵州茅台", "roe_ttm": 30.29, "industry": "食品饮料"}},
            )

            class DummyPublicClient(PublicMarketClient):
                def get_latest_trading_day(self, ref_date=None):
                    return "2026-12-07"

                def fetch_names(self, codes):
                    return {c: "贵州茅台" for c in codes}

                def fetch_limits(self, codes):
                    return {"600519.SH": (1664.30, 1361.70)}

                def fetch_intraday_snapshots(self, code, trade_date, start="09:25:00", end="15:00:05", name=None, limits=(0.0, 0.0)):
                    return [], 2.0

                def fetch_daily_bars(self, codes, trade_date, lookback_days=1850):
                    return {
                        "600519.SH": [
                            {
                                "time": "2026-12-07",
                                "open": 1518.0,
                                "high": 1540.0,
                                "low": 1515.0,
                                "close": 1532.88,
                                "volume": 4323000.0,
                                "amount": 6585975168.0,
                                "change_pct": 1.31,
                                "turnover_ratio": 0.34,
                            }
                        ]
                    }

                def fetch_minute_bars(self, code, interval_min, trade_date, lookback_days=16):
                    return []

                def fetch_fundamentals(self, codes, trade_date, existing=None):
                    return {
                        "600519.SH": {
                            "code": "600519.SH",
                            "name": "贵州茅台",
                            "trade_date": trade_date,
                            "market_cap_yi": 19255.98,
                            "pe_ttm": 23.02,
                            "pe_dynamic": 21.50,
                            "pe_static": 24.10,
                            "pb_mrq": 6.97,
                            "roe_ttm": 29.0,
                        }
                    }

                def fetch_market_sentiment(self, trade_date):
                    return {}

            args = mock.MagicMock(
                codes="600519.SH",
                date=None,
                start="09:25:00",
                end="15:00:05",
                source="public",
            )
            with (
                mock.patch("quant_terminal.cli._ensure_sdk_ld_path", side_effect=AssertionError("Must not call SDK helper for public")),
                mock.patch("quant_terminal.cli.PublicMarketClient", DummyPublicClient),
                mock.patch(
                    "quant_terminal.cli.TerminalConfig.from_env",
                    return_value=TerminalConfig(codes=["600519.SH"], db_path=db_path, data_source="public"),
                ),
            ):
                rc = qt_cli.cmd_fetch(args)
            self.assertEqual(rc, 0)
            # Cached sentiment was NOT overwritten by empty {}
            cached_sent = store.load_market_sentiment("2026-12-04")
            self.assertEqual(cached_sent["sectors"][0]["name"], "银行")
            # Daily bar saved and stored ROE + industry preserved
            self.assertEqual(len(store.load_bars("600519.SH", "D")), 1)
            funda = store.load_all_fundamentals()["600519.SH"]
            self.assertAlmostEqual(funda["roe_ttm"], 30.29)
            self.assertEqual(funda["industry"], "食品饮料")
            self.assertAlmostEqual(funda["market_cap_yi"], 19255.98)


if __name__ == "__main__":
    unittest.main()
