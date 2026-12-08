"""Offline unit tests for indicators, timeframe aggregation, composable alerts, and SQLite storage."""

from __future__ import annotations

import math
import tempfile
import unittest
from pathlib import Path

from quant_terminal import indicators as ind
from quant_terminal.custom_alerts import CustomAlertManager, check_edge, describe_rule
from quant_terminal.models import Tick
from quant_terminal.storage import TickStore


def _make_tick(code: str, price: float, pct: float = 0.0, ts: str = "2026-12-04 10:00:00") -> Tick:
    return Tick(
        code=code,
        name="同花顺",
        trade_date="2026-12-04",
        ts=ts,
        ts_epoch=1796349600.0,
        pre_close=price / (1.0 + pct / 100.0) if pct != -100.0 else price,
        open=price,
        high=price,
        low=price,
        latest=price,
        volume=100000.0,
        amount=price * 100000.0,
    )


class TestIndicators(unittest.TestCase):
    def test_sma_and_ema(self):
        vals = [10.0, 12.0, 14.0, 16.0, 18.0]
        s = ind.sma(vals, 3)
        self.assertEqual(s[:2], [None, None])
        self.assertAlmostEqual(s[2], 12.0)
        self.assertAlmostEqual(s[3], 14.0)
        self.assertAlmostEqual(s[4], 16.0)

        e = ind.ema(vals, 3)
        # k = 2 / (3 + 1) = 0.5; seeded with vals[0]=10
        self.assertAlmostEqual(e[0], 10.0)
        self.assertAlmostEqual(e[1], 11.0)
        self.assertAlmostEqual(e[2], 12.5)
        self.assertAlmostEqual(e[3], 14.25)

    def test_boll_sample_std_n_minus_1(self):
        # Match 同花顺 / 通达信 sample std (denominator N - 1)
        vals = [10.0, 12.0, 14.0, 16.0]
        up, mid, lo = ind.boll(vals, n=4, k=2.0)
        mean = 13.0
        sample_sd = math.sqrt(((10 - 13) ** 2 + (12 - 13) ** 2 + (14 - 13) ** 2 + (16 - 13) ** 2) / 3.0)
        self.assertIsNone(mid[2])
        self.assertAlmostEqual(mid[3], mean, places=6)
        self.assertAlmostEqual(up[3], mean + 2.0 * sample_sd, places=6)
        self.assertAlmostEqual(lo[3], mean - 2.0 * sample_sd, places=6)

    def test_macd_hist_is_double_diff(self):
        vals = [10.0 + i * 0.5 for i in range(40)]
        dif, dea, hist = ind.macd(vals, 12, 26, 9)
        self.assertEqual(len(dif), 40)
        for i in range(40):
            self.assertAlmostEqual(hist[i], round(2.0 * (dif[i] - dea[i]), 4), places=3)

    def test_weekly_and_monthly_aggregation(self):
        daily = [
            {"time": "2026-11-30", "open": 10, "high": 12, "low": 9, "close": 11, "volume": 100, "amount": 1000},
            {"time": "2026-12-01", "open": 11, "high": 14, "low": 10, "close": 13, "volume": 200, "amount": 2500},
            {"time": "2026-12-02", "open": 13, "high": 15, "low": 12, "close": 14, "volume": 150, "amount": 2100},
            {"time": "2026-12-07", "open": 14, "high": 16, "low": 13, "close": 15, "volume": 300, "amount": 4500},
        ]
        weekly = ind.aggregate_daily_bars(daily, "W")
        self.assertEqual(len(weekly), 2)
        self.assertEqual(weekly[0]["time"], "2026-11-30")
        self.assertEqual((weekly[0]["open"], weekly[0]["high"], weekly[0]["low"], weekly[0]["close"]), (10, 15, 9, 14))
        self.assertEqual(weekly[0]["volume"], 450)
        self.assertEqual(weekly[1]["time"], "2026-12-07")

        monthly = ind.aggregate_daily_bars(daily, "M")
        self.assertEqual(len(monthly), 2)
        self.assertEqual(monthly[0]["time"], "2026-11-01")
        self.assertEqual(monthly[1]["time"], "2026-12-01")
        self.assertEqual(monthly[1]["volume"], 650)

    def test_15m_to_30m_aggregation_across_lunch(self):
        bars15 = [
            {"time": "2026-12-04 09:45", "open": 10, "high": 11, "low": 9.5, "close": 10.5, "volume": 100, "amount": 1000},
            {"time": "2026-12-04 10:00", "open": 10.5, "high": 12, "low": 10, "close": 11.5, "volume": 200, "amount": 2200},
            {"time": "2026-12-04 11:30", "open": 11.5, "high": 11.8, "low": 11.0, "close": 11.2, "volume": 80, "amount": 900},
            {"time": "2026-12-04 13:15", "open": 11.2, "high": 11.6, "low": 11.1, "close": 11.5, "volume": 90, "amount": 1000},
            {"time": "2026-12-04 13:30", "open": 11.5, "high": 12.1, "low": 11.4, "close": 12.0, "volume": 110, "amount": 1300},
        ]
        bars30 = ind.aggregate_15m_to_30m(bars15)
        self.assertEqual([b["time"] for b in bars30], ["2026-12-04 10:00", "2026-12-04 11:30", "2026-12-04 13:30"])
        self.assertEqual((bars30[0]["open"], bars30[0]["high"], bars30[0]["low"], bars30[0]["close"]), (10, 12, 9.5, 11.5))
        self.assertEqual(bars30[2]["volume"], 200)

    def test_elapsed_trading_minutes_lunch_boundary(self):
        self.assertAlmostEqual(ind.elapsed_trading_minutes("09:30:00"), 1.0)
        self.assertAlmostEqual(ind.elapsed_trading_minutes("10:30:00"), 60.0)
        self.assertAlmostEqual(ind.elapsed_trading_minutes("12:15:00"), 120.0)
        self.assertAlmostEqual(ind.elapsed_trading_minutes("14:00:00"), 180.0)
        self.assertAlmostEqual(ind.elapsed_trading_minutes("15:00:00"), 240.0)


class TestCustomAlertsAndStorage(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = TickStore(Path(self.tmp.name) / "test.db")
        self.mgr = CustomAlertManager(self.store)

    def tearDown(self):
        self.tmp.cleanup()

    def test_edge_trigger_semantics(self):
        st = {}
        self.assertFalse(check_edge("cross_up", -1.0, st))
        self.assertTrue(check_edge("cross_up", 0.5, st))
        self.assertFalse(check_edge("cross_up", 1.2, st))
        self.assertFalse(check_edge("cross_up", -0.2, st))
        self.assertTrue(check_edge("cross_up", 0.1, st))

        st2 = {}
        self.assertTrue(check_edge("gt", 0.5, st2))
        self.assertFalse(check_edge("gt", 1.0, st2))
        self.assertFalse(check_edge("gt", -0.1, st2))
        self.assertTrue(check_edge("gt", 0.2, st2))

    def test_replay_isolation_preserves_once_rule(self):
        rule = self.mgr.upsert({
            "code": "300033.SZ",
            "name": "同花顺",
            "left": {"src": "price"},
            "op": "cross_up",
            "right": {"src": "value", "value": 330.0},
            "mode": "once",
            "enabled": True,
        })
        self.assertIn("价格 上穿 330", describe_rule(rule))

        # First tick below 330 -> prime edge state
        ev1 = self.mgr.evaluate_tick(_make_tick("300033.SZ", 329.0), lambda c, p: None, is_replay=True, wall_now=100.0)
        self.assertEqual(ev1, [])
        # Second tick above 330 -> triggers once in replay!
        ev2 = self.mgr.evaluate_tick(_make_tick("300033.SZ", 331.0), lambda c, p: None, is_replay=True, wall_now=105.0)
        self.assertEqual(len(ev2), 1)
        self.assertEqual(ev2[0]["kind"], "条件提醒")

        # Persisted rule in SQLite MUST still be enabled=True!
        reloaded = self.store.load_custom_alerts()
        self.assertTrue(reloaded[0]["enabled"])
        # Replay reset restores runtime pause
        self.mgr.reset_runtime()
        self.assertFalse(self.mgr.list_rules()[0]["replay_paused"])

    def test_ma_indicator_custom_alert(self):
        self.mgr.upsert({
            "code": "300033.SZ",
            "name": "同花顺",
            "left": {"src": "price"},
            "op": "cross_up",
            "right": {"src": "ma", "n": 3, "kind": "SMA"},
            "period": "D",
            "mode": "once",
        })
        # SMA3 of [100, 100, 99] = 99.67 -> price 99 < 99.67
        ev1 = self.mgr.evaluate_tick(_make_tick("300033.SZ", 99.0), lambda c, p: [100.0, 100.0, 99.0], is_replay=False, wall_now=10.0)
        self.assertEqual(ev1, [])
        # SMA3 of [100, 100, 103] = 101 -> price 103 > 101 -> fires!
        ev2 = self.mgr.evaluate_tick(_make_tick("300033.SZ", 103.0), lambda c, p: [100.0, 100.0, 103.0], is_replay=False, wall_now=50.0)
        self.assertEqual(len(ev2), 1)
        # Live once-rule is now disabled in SQLite
        self.assertFalse(self.store.load_custom_alerts()[0]["enabled"])

    def test_heatmap_snapshot_roundtrip(self):
        payload = {"trade_date": "2026-12-04", "total_stocks": 2, "groups": [{"name": "银行", "items": [{"code": "银行/城商行", "name": "城商行", "pct": 1.2, "amt": 1e9}]}], "boards": {}}
        self.store.save_heatmap_snapshot("2026-12-04", payload)
        loaded = self.store.load_heatmap_snapshot("2026-12-04")
        self.assertEqual(loaded["total_stocks"], 2)
        self.assertEqual(loaded["groups"][0]["name"], "银行")

    def test_watchlist_and_portfolio_storage(self):
        self.store.add_watchlist_item("999999.SZ", "测试标的", "STOCKS", "stock")
        wl = self.store.load_watchlist_items()
        self.assertTrue(any(w["code"] == "999999.SZ" for w in wl))
        self.assertTrue(self.store.remove_watchlist_item("999999.SZ"))
        self.assertFalse(any(w["code"] == "999999.SZ" for w in self.store.load_watchlist_items()))

        self.store.upsert_position("600519.SH", "贵州茅台", 100.0, 1450.0, "核心底仓")
        pos = self.store.load_portfolio()
        self.assertTrue(any(p["code"] == "600519.SH" and p["shares"] == 100.0 for p in pos))


class TestQuantLabAndTechnicals(unittest.TestCase):
    def setUp(self):
        from quant_terminal.financials_service import synthesize_bars_from_anchor

        self.bars = synthesize_bars_from_anchor("300033.SZ", 320.0, 1.8, "D", count=260)

    def test_tv_26_technicals_and_pivots(self):
        res = ind.compute_tv_technicals(self.bars, timeframe="1D")
        self.assertEqual(len(res["oscillators"]), 11)
        self.assertEqual(len(res["moving_averages"]), 15)
        self.assertEqual(len(res["pivots"]), 7)
        self.assertIn("summary", res["gauges"])
        total_votes = (
            res["gauges"]["summary"]["buy"]
            + res["gauges"]["summary"]["sell"]
            + res["gauges"]["summary"]["neutral"]
        )
        self.assertEqual(total_votes, 26)

    def test_seasonality_curves_and_monthly_matrix(self):
        res = ind.compute_seasonality(self.bars, code="300033.SZ")
        self.assertGreaterEqual(len(res["curves"]), 5)
        self.assertEqual(len(res["avg_row"]["months"]), 12)
        self.assertEqual(len(res["up_down_row"]["months"]), 12)

    def test_backtest_presets_and_pine_input_override(self):
        from quant_terminal.backtest import run_backtest

        for sid in ("supertrend", "ma_cross", "boll_swing", "macd_rsi"):
            out = run_backtest(self.bars, strategy_id=sid)
            self.assertEqual(out["strategy_id"], sid)
            self.assertEqual(len(out["equity_curve"]), len(self.bars))
            self.assertIn("sharpe_ratio", out["metrics"])

        custom_pine = 'atrPeriod = input(14, "ATR")\nfactor = input.float(2.2, "Factor")\nta.supertrend(factor, atrPeriod)'
        out_custom = run_backtest(self.bars, strategy_id="supertrend", script_code=custom_pine)
        self.assertEqual(out_custom["strategy_id"], "supertrend")
        self.assertTrue(len(out_custom["overlays"]) >= 1)


class TestSuperchartsHTTPIntegration(unittest.TestCase):
    def setUp(self):
        import json
        import urllib.request
        from quant_terminal.config import TerminalConfig
        from quant_terminal.engine import MarketDataEngine
        from quant_terminal.web_server import start_web_server

        self._json = json
        self._req = urllib.request
        self.tmp = tempfile.TemporaryDirectory()
        cfg = TerminalConfig(db_path=str(Path(self.tmp.name) / "http_test.db"))
        self.engine = MarketDataEngine(config=cfg, mode="replay", speed=10.0)
        self.httpd, _ = start_web_server(self.engine, host="127.0.0.1", port=0)
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.engine.stop()
        self.tmp.cleanup()

    def _get(self, path: str):
        with self._req.urlopen(f"{self.base}{path}", timeout=8) as r:
            self.assertEqual(r.status, 200)
            return self._json.loads(r.read().decode("utf-8"))

    def _post(self, path: str, body: dict):
        req = self._req.Request(
            f"{self.base}{path}",
            data=self._json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with self._req.urlopen(req, timeout=8) as r:
            self.assertEqual(r.status, 200)
            return self._json.loads(r.read().decode("utf-8"))

    def test_full_supercharts_rest_surface(self):
        # Static shell
        with self._req.urlopen(f"{self.base}/", timeout=5) as r:
            html = r.read().decode("utf-8")
            self.assertIn("views_hub.js", html)
            self.assertIn("superchart.js", html)

        st = self._get("/api/state?code=300033.SZ")
        self.assertEqual(len(st["watchlist_groups"]), 4)

        ov = self._get("/api/symbol/overview?code=300033.SZ")
        self.assertEqual(ov["code"], "300033.SZ")
        self.assertEqual(len(ov["performance"]), 6)

        fin = self._get("/api/financials?code=300033.SZ")
        for key in ("overview", "statements", "statistics", "earnings", "dividends", "segments", "drilldowns"):
            self.assertIn(key, fin)

        chart = self._get("/api/chart?code=300033.SZ&tf=D")
        self.assertGreater(len(chart["candles"]), 30)

        seg = self._post("/api/ai/segment", {
            "code": "300033.SZ",
            "tf": "D",
            "start_time": chart["candles"][-10]["raw_time"],
            "end_time": chart["candles"][-1]["raw_time"],
            "bars": chart["candles"][-10:],
            "question": "复盘该区间量价结构",
        })
        self.assertTrue(seg["ok"])
        self.assertIn("框选区间诊断", seg["result"]["content"])

        bt = self._post("/api/backtest", {"code": "300033.SZ", "tf": "D", "strategy_id": "ma_cross"})
        self.assertTrue(bt["ok"])
        self.assertIn("metrics", bt["result"])

        self.assertEqual(len(self._get("/api/global-radar")["items"]), 9)
        self.assertEqual(len(self._get("/api/calendar?week=0")["day_cards"]), 7)
        self.assertEqual(len(self._get("/api/heatmap?kind=etf")["groups"]), 5)
        self.assertEqual(len(self._get("/api/yield-curve")["tenors"]), 11)
        self.assertIn("chains", self._get("/api/options?code=300033.SZ"))
        self.assertGreaterEqual(len(self._get("/api/bonds?code=300033.SZ")["bonds"]), 5)

        # Shared ChatGPT OAuth Account Pool REST surface & token sanitization
        import base64

        def _fake_jwt(email: str, acct_uuid: str, plan: str) -> str:
            hdr = base64.urlsafe_b64encode(b'{"alg":"none"}').decode().rstrip("=")
            body = self._json.dumps({
                "email": email,
                "exp": 4102444800,
                "https://api.openai.com/auth": {
                    "chatgpt_account_id": acct_uuid,
                    "chatgpt_plan_type": plan,
                },
            }).encode()
            pay = base64.urlsafe_b64encode(body).decode().rstrip("=")
            return f"{hdr}.{pay}.sig"

        pkce = self._post("/api/ai/oauth/start", {"kind": "pkce", "label": "队友A", "owner": "Alice"})
        self.assertTrue(pkce["ok"])
        self.assertIn("code_challenge=", pkce["session"]["auth_url"])

        imp = self._post("/api/ai/oauth/import", {
            "payload": self._json.dumps({
                "tokens": {
                    "access_token": _fake_jwt("alice.quant@example.com", "ws-11112222", "pro"),
                    "refresh_token": "rt_secret_should_never_leak",
                }
            }),
            "label": "Alice Pro 共享号",
            "owner": "Alice",
        })
        self.assertTrue(imp["ok"])
        self.assertEqual(imp["account"]["plan_type"], "PRO")
        self.assertNotIn("access_token", imp["account"])
        self.assertNotIn("refresh_token", imp["account"])
        self.assertNotIn("rt_secret_should_never_leak", self._json.dumps(imp))

        pool = self._get("/api/ai/pool")
        self.assertEqual(pool["total_accounts"], 1)
        self.assertEqual(pool["active_accounts"], 1)
        aid = pool["accounts"][0]["id"]

        toggled = self._post("/api/ai/pool/account", {"action": "update", "id": aid, "enabled": False})
        self.assertTrue(toggled["ok"])
        self.assertEqual(toggled["pool"]["active_accounts"], 0)

        deleted = self._post("/api/ai/pool/account", {"action": "delete", "id": aid})
        self.assertTrue(deleted["ok"])
        self.assertEqual(deleted["pool"]["total_accounts"], 0)


class TestSharedGPTOAuthPool(unittest.TestCase):
    def setUp(self):
        import base64
        import json
        import time
        from quant_terminal.gpt_oauth_pool import GPTOAuthPoolManager

        self._b64 = base64
        self._json = json
        self._time = time
        self.tmp = tempfile.TemporaryDirectory()
        self.store = TickStore(Path(self.tmp.name) / "pool_test.db")
        self.pool = GPTOAuthPoolManager(self.store)

    def tearDown(self):
        self.tmp.cleanup()

    def _jwt(self, email: str, aid: str, plan: str = "plus") -> str:
        hdr = self._b64.urlsafe_b64encode(b'{"alg":"none"}').decode().rstrip("=")
        pay = self._b64.urlsafe_b64encode(
            self._json.dumps(
                {
                    "email": email,
                    "exp": self._time.time() + 7200,
                    "https://api.openai.com/auth": {
                        "chatgpt_account_id": aid,
                        "chatgpt_plan_type": plan,
                    },
                }
            ).encode()
        ).decode().rstrip("=")
        return f"{hdr}.{pay}.sig"

    def test_least_used_round_robin_and_429_failover(self):
        a1 = self.pool.import_credentials(
            self._json.dumps({"access_token": self._jwt("u1@team.io", "acc_1", "plus"), "refresh_token": "rt_1"}),
            label="一号Plus",
        )
        a2 = self.pool.import_credentials(
            self._json.dumps({"access_token": self._jwt("u2@team.io", "acc_2", "pro"), "refresh_token": "rt_2"}),
            label="二号Pro",
        )
        # Simulate Account 1 having 75% used, Account 2 having 15% used
        self.pool._accounts[a1["id"]]["quota"] = {"primary_used_pct": 75.0, "primary_reset_at": self._time.time() + 3600}
        self.pool._accounts[a2["id"]]["quota"] = {"primary_used_pct": 15.0, "primary_reset_at": self._time.time() + 3600}

        self.pool.update_settings({"pool_strategy": "least_used"})
        ordered = self.pool._ordered_candidate_ids()
        self.assertEqual(ordered[0], a2["id"])
        self.assertEqual(ordered[1], a1["id"])

        # Round-robin alternates evenly
        self.pool.update_settings({"pool_strategy": "round_robin"})
        first_pick = self.pool._ordered_candidate_ids()[0]
        second_pick = self.pool._ordered_candidate_ids()[0]
        self.assertNotEqual(first_pick, second_pick)

        # Simulate failover when first account raises an error
        self.pool.update_settings({"pool_strategy": "least_used"})
        calls = []

        def _mock_invoke(acct_id: str, model: str, instructions: str, prompt: str, retried_401: bool = False) -> str:
            calls.append(acct_id)
            if acct_id == a2["id"]:
                self.pool._accounts[acct_id]["cooldown_until"] = self._time.time() + 600
                raise RuntimeError("HTTP 429: rate limit")
            return f"由备用账号 {acct_id} 成功接管分析"

        self.pool._invoke_single_account = _mock_invoke  # type: ignore[method-assign]
        res = self.pool.generate_with_pool("系统提示", "分析同花顺")
        self.assertEqual(calls, [a2["id"], a1["id"]])
        self.assertEqual(res["account"]["id"], a1["id"])
        self.assertEqual(res["failover_attempts"], 1)

    def test_codex_sse_parser_and_inline_quota_update(self):
        acc = self.pool.import_credentials(
            self._json.dumps({"access_token": self._jwt("u3@team.io", "acc_3", "team")}),
            label="三号Team",
        )
        raw_sse = "\n".join([
            'event: response.output_text.delta',
            'data: {"type":"response.output_text.delta","delta":"1. **【趋势】** "}',
            '',
            'event: response.output_text.delta',
            'data: {"type":"response.output_text.delta","delta":"放量突破MA5"}',
            '',
            'event: response.completed',
            'data: {"type":"response.completed","response":{"output":[]},"rate_limits":{"primary":{"used_percent":28}}}',
            'data: [DONE]',
        ])
        parsed = self.pool._parse_codex_sse_or_json(raw_sse, acct_id=acc["id"])
        self.assertEqual(parsed, "1. **【趋势】** 放量突破MA5")
        summary = self.pool.pool_summary()
        self.assertAlmostEqual(summary["accounts"][0]["quota"]["remaining_5h_pct"], 72.0)


class TestScratchBlockAlertsAndOCR(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = TickStore(Path(self.tmp.name) / "blocks.db")
        self.mgr = CustomAlertManager(self.store)

    def tearDown(self):
        self.tmp.cleanup()

    def test_time_windows_timezone_open_and_node_negation(self):
        from quant_terminal.custom_alerts import evaluate_time_window

        # 10:00 Beijing == 21:00 EST (America/New_York in December, UTC-5)
        ok_bj, _ = evaluate_time_window(
            {"type": "tz_range", "tz": "Asia/Shanghai", "start": "09:30", "end": "10:30", "negate": False},
            "2026-12-04 10:00:00",
        )
        self.assertTrue(ok_bj)
        ok_ny, _ = evaluate_time_window(
            {"type": "tz_range", "tz": "America/New_York", "start": "20:30", "end": "21:30", "negate": False},
            "2026-12-04 10:00:00",
        )
        self.assertTrue(ok_ny)

        # Since open: 10:00 is 30 min elapsed
        ok_open, _ = evaluate_time_window({"type": "since_open", "start_min": 0, "end_min": 30}, "2026-12-04 10:00:00")
        self.assertTrue(ok_open)
        ok_open_neg, _ = evaluate_time_window(
            {"type": "since_open", "start_min": 0, "end_min": 30, "negate": True}, "2026-12-04 10:00:00"
        )
        self.assertFalse(ok_open_neg)

        # Near tail_30 (14:30) -5/+10 -> 14:35 hits, 11:00 misses
        ok_node, _ = evaluate_time_window(
            {"type": "near_node", "node": "tail_30", "before_min": 5, "after_min": 10}, "2026-12-04 14:35:00"
        )
        self.assertTrue(ok_node)
        miss_node, _ = evaluate_time_window(
            {"type": "near_node", "node": "tail_30", "before_min": 5, "after_min": 10}, "2026-12-04 11:00:00"
        )
        self.assertFalse(miss_node)

    def test_block_tree_turnover_vwap_boll_ma_and_not_logic(self):
        from quant_terminal.custom_alerts import clean_block_spec, evaluate_block_spec

        # Construct synthetic market context with:
        # - 5d avg turnover = 2.0%, today turnover = 4.6% (2.3x -> hits >= 2.0)
        # - intraday curve white line touching/crossing yellow VWAP 3 times
        # - BOLL(4, 2) golden cross (prev close <= mid, cur close > mid)
        # - MA(3) touched 3 times in last 6 bars
        hist_daily = [
            {"time": f"2026-11-{20+i:02d}", "open": 100, "high": 102, "low": 98, "close": 100.0, "volume": 10000, "turnover_ratio": 2.0}
            for i in range(6)
        ]
        bars_d = [
            {"time": "2026-11-26", "open": 100, "high": 102, "low": 98, "close": 100.0},
            {"time": "2026-11-27", "open": 100, "high": 101, "low": 99, "close": 100.0},
            {"time": "2026-11-28", "open": 100, "high": 101, "low": 99, "close": 100.0},
            {"time": "2026-11-29", "open": 100, "high": 101, "low": 97, "close": 98.0},
            {"time": "2026-11-30", "open": 98, "high": 100, "low": 97, "close": 98.0},
            {"time": "2026-12-04", "open": 98, "high": 104, "low": 98, "close": 103.0},
        ]
        intraday_curve = [
            {"raw_time": "2026-12-04 09:31:00", "price": 101.0, "vwap": 100.0},
            {"raw_time": "2026-12-04 09:35:00", "price": 100.02, "vwap": 100.0},  # touch 1
            {"raw_time": "2026-12-04 09:40:00", "price": 101.5, "vwap": 100.0},
            {"raw_time": "2026-12-04 09:45:00", "price": 99.98, "vwap": 100.0},   # touch 2
            {"raw_time": "2026-12-04 09:50:00", "price": 98.8, "vwap": 100.0},
            {"raw_time": "2026-12-04 09:55:00", "price": 100.05, "vwap": 100.0},  # touch 3
        ]

        def mock_ctx(target, period):
            return {
                "code": target["code"],
                "name": target["name"],
                "domain": target["domain"],
                "data_status": "replay_tick",
                "clock_str": "2026-12-04 10:00:00",
                "trade_date": "2026-12-04",
                "latest": 103.0,
                "change_pct": 3.0,
                "turnover_ratio": 4.6,
                "volume": 25000,
                "hist_daily": hist_daily,
                "bars": bars_d,
                "intraday_curve": intraday_curve,
            }

        spec = clean_block_spec({
            "name": "全特异功能联合积木规则",
            "time_mode": "ALL",
            "time_windows": [{"id": "tw1", "type": "since_open", "start_min": 0, "end_min": 45, "negate": False}],
            "logic": {
                "kind": "group",
                "id": "root",
                "op": "AND",
                "negate": False,
                "children": [
                    {
                        "kind": "cond", "id": "c_turn", "negate": False,
                        "target": {"domain": "stock", "code": "300033.SZ", "name": "同花顺"},
                        "cond_type": "turnover_anomaly",
                        "params": {"lookback_days": 5, "metric": "ratio", "op": ">=", "threshold": 2.0, "annualize_intraday": False},
                    },
                    {
                        "kind": "cond", "id": "c_vwap", "negate": False,
                        "target": {"domain": "stock", "code": "300033.SZ", "name": "同花顺"},
                        "cond_type": "intraday_vwap_touch",
                        "params": {"mode": "touch", "count_op": ">=", "count": 3, "tolerance_pct": 0.1},
                    },
                    {
                        "kind": "cond", "id": "c_boll", "negate": False,
                        "target": {"domain": "concept", "code": "886035.TI", "name": "6G概念指数"},
                        "cond_type": "boll_signal",
                        "params": {"period": "D", "n": 4, "k": 2.0, "signal": "golden_cross"},
                    },
                    {
                        "kind": "cond", "id": "c_ma", "negate": False,
                        "target": {"domain": "national_etf", "code": "510300.SH", "name": "沪深300ETF"},
                        "cond_type": "ma_touch_cross",
                        "params": {"period": "D", "ma_kind": "SMA", "ma_n": 3, "event": "touch", "window_bars": 5, "count_op": ">=", "count": 2},
                    },
                    {
                        # Negated condition: NOT(change_pct <= -5%) -> True!
                        "kind": "cond", "id": "c_not", "negate": True,
                        "target": {"domain": "futures", "code": "IF00.CFE", "name": "IF主连"},
                        "cond_type": "price_pct",
                        "params": {"field": "change_pct", "op": "<=", "value": -5.0},
                    },
                ],
            },
        })

        res = evaluate_block_spec(spec, "2026-12-04 10:00:00", "2026-12-04", mock_ctx)
        self.assertTrue(res["time_ok"])
        self.assertTrue(res["logic_ok"])
        self.assertTrue(res["matched"])
        for cid in ("c_turn", "c_vwap", "c_boll", "c_ma", "c_not"):
            self.assertTrue(res["node_traces"][cid]["ok"], msg=f"Failed node {cid}: {res['node_traces'][cid]}")

        # Persists cleanly in SQLite and triggers in replay isolation
        saved = self.mgr.upsert({"rule_type": "blocks", "name": spec["name"], "mode": "once", "spec": spec})
        self.assertEqual(saved["rule_type"], "blocks")
        reloaded = self.store.load_custom_alerts()
        self.assertEqual(len(reloaded), 1)
        self.assertEqual(reloaded[0]["rule_type"], "blocks")

        ev = self.mgr.evaluate_tick(
            _make_tick("300033.SZ", 103.0, 3.0, ts="2026-12-04 10:00:00"),
            lambda c, p: None,
            is_replay=True,
            wall_now=200.0,
            ctx_provider=mock_ctx,
        )
        self.assertEqual(len(ev), 1)
        self.assertEqual(ev[0]["kind"], "积木策略提醒")

    def test_ocr_broker_table_parser_and_batch_sync(self):
        from quant_terminal.ocr_service import parse_ocr_boxes_to_positions

        universe = {
            "600519.SH": {"code": "600519.SH", "name": "贵州茅台", "last": 1480.0, "asset_type": "stock"},
            "300750.SZ": {"code": "300750.SZ", "name": "宁德时代", "last": 265.0, "asset_type": "stock"},
            "688981.SH": {"code": "688981.SH", "name": "中芯国际", "last": 92.5, "asset_type": "stock"},
            "510300.SH": {"code": "510300.SH", "name": "华泰柏瑞沪深300ETF", "last": 4.08, "asset_type": "etf"},
        }
        names = {k: v["name"] for k, v in universe.items()}
        # Simulated Vision OCR boxes for mobile dual-row broker holding cards
        boxes = [
            {"text": "名称/市值", "x": 0.05, "y": 0.05, "w": 0.18, "h": 0.03, "conf": 0.99},
            {"text": "盈亏", "x": 0.32, "y": 0.05, "w": 0.12, "h": 0.03, "conf": 0.99},
            {"text": "持仓/可用", "x": 0.54, "y": 0.05, "w": 0.18, "h": 0.03, "conf": 0.99},
            {"text": "成本/现价", "x": 0.78, "y": 0.05, "w": 0.18, "h": 0.03, "conf": 0.99},
            # Card 1: 贵州茅台 200股 @ 1450.50
            {"text": "贵州茅台", "x": 0.05, "y": 0.14, "w": 0.16, "h": 0.03, "conf": 0.99},
            {"text": "+5900.00", "x": 0.32, "y": 0.14, "w": 0.14, "h": 0.03, "conf": 0.98},
            {"text": "200", "x": 0.56, "y": 0.14, "w": 0.10, "h": 0.03, "conf": 0.99},
            {"text": "1450.50", "x": 0.79, "y": 0.14, "w": 0.14, "h": 0.03, "conf": 0.99},
            {"text": "296000.00", "x": 0.05, "y": 0.18, "w": 0.16, "h": 0.026, "conf": 0.98},
            {"text": "+2.03%", "x": 0.32, "y": 0.18, "w": 0.12, "h": 0.026, "conf": 0.98},
            {"text": "200", "x": 0.56, "y": 0.18, "w": 0.10, "h": 0.026, "conf": 0.98},
            {"text": "1480.00", "x": 0.79, "y": 0.18, "w": 0.14, "h": 0.026, "conf": 0.98},
            # Card 2: 中芯国际 1500股 @ 88.20 (new stock)
            {"text": "中芯国际", "x": 0.05, "y": 0.28, "w": 0.16, "h": 0.03, "conf": 0.99},
            {"text": "+6450.00", "x": 0.32, "y": 0.28, "w": 0.14, "h": 0.03, "conf": 0.98},
            {"text": "1500", "x": 0.56, "y": 0.28, "w": 0.10, "h": 0.03, "conf": 0.99},
            {"text": "88.20", "x": 0.79, "y": 0.28, "w": 0.12, "h": 0.03, "conf": 0.99},
            {"text": "138750.00", "x": 0.05, "y": 0.32, "w": 0.16, "h": 0.026, "conf": 0.98},
            {"text": "+4.88%", "x": 0.32, "y": 0.32, "w": 0.12, "h": 0.026, "conf": 0.98},
            {"text": "1500", "x": 0.56, "y": 0.32, "w": 0.10, "h": 0.026, "conf": 0.98},
            {"text": "92.50", "x": 0.79, "y": 0.32, "w": 0.12, "h": 0.026, "conf": 0.98},
        ]
        parsed = parse_ocr_boxes_to_positions(boxes, universe, names, existing_positions=self.store.load_portfolio())
        self.assertEqual(len(parsed["items"]), 2)
        by_c = {it["code"]: it for it in parsed["items"]}
        self.assertEqual(by_c["600519.SH"]["shares"], 200.0)
        self.assertAlmostEqual(by_c["600519.SH"]["avg_cost"], 1450.5)
        self.assertEqual(by_c["600519.SH"]["diff_status"], "changed")
        self.assertEqual(by_c["688981.SH"]["shares"], 1500.0)
        self.assertAlmostEqual(by_c["688981.SH"]["avg_cost"], 88.2)
        self.assertEqual(by_c["688981.SH"]["diff_status"], "new")

        # Test atomic batch_sync (merge vs replace)
        st_merge = self.store.sync_portfolio_positions(parsed["items"], mode="merge")
        self.assertEqual(st_merge["inserted"], 1)
        self.assertEqual(st_merge["updated"], 1)
        st_rep = self.store.sync_portfolio_positions(parsed["items"], mode="replace")
        self.assertEqual(st_rep["removed"], 4)
        self.assertEqual(len(self.store.load_portfolio()), 2)

    def test_multimodal_llm_vision_json_parser_and_routing(self):
        from quant_terminal.ocr_service import parse_llm_vision_holdings

        universe = {
            "600519.SH": {"code": "600519.SH", "name": "贵州茅台", "last": 1513.0, "asset_type": "stock"},
            "510300.SH": {"code": "510300.SH", "name": "华泰柏瑞沪深300etf", "last": 4.08, "asset_type": "etf", "cap": 2.3e11},
        }
        names = {k: v["name"] for k, v in universe.items()}
        fake_llm_reply = """```json
        {
          "broker": "东方财富",
          "positions": [
            {"code": "600519", "name": "贵州茅台", "shares": 300, "avg_cost": 1442.5, "market_value": 453900, "note": "普通户"},
            {"code": "", "name": "沪深300ETF", "shares": 15000, "avg_cost": 3.88, "market_value": 61200, "note": ""}
          ]
        }
        ```"""
        out = parse_llm_vision_holdings(fake_llm_reply, universe, names, existing_positions=self.store.load_portfolio())
        self.assertEqual(out["broker"], "东方财富")
        self.assertEqual(len(out["items"]), 2)
        by_c = {x["code"]: x for x in out["items"]}
        self.assertEqual(by_c["600519.SH"]["shares"], 300.0)
        self.assertAlmostEqual(by_c["600519.SH"]["avg_cost"], 1442.5)
        self.assertEqual(by_c["510300.SH"]["shares"], 15000.0)
        self.assertAlmostEqual(by_c["510300.SH"]["avg_cost"], 3.88)


class TestPEMultiCaliberMetrics(unittest.TestCase):
    def setUp(self):
        from quant_terminal.config import TerminalConfig
        from quant_terminal.engine import MarketDataEngine

        self.tmp = tempfile.TemporaryDirectory()
        db_path = Path(self.tmp.name) / "pe_test.db"
        store = TickStore(db_path)
        store.save_fundamentals(
            "2026-12-04",
            {
                "300033.SZ": {
                    "market_cap_yi": 1720.0,
                    "pe_ttm": 42.5,
                    "pb_mrq": 18.2,
                    "roe_ttm": 24.5,
                },
                "600519.SH": {
                    "market_cap_yi": 18500.0,
                    "pe_ttm": 22.4,
                    "pe_static": 24.8,
                    "pe_dynamic": 19.6,
                    "pb_mrq": 8.1,
                    "roe_ttm": 34.2,
                },
            },
        )
        cfg = TerminalConfig(db_path=str(db_path))
        self.engine = MarketDataEngine(config=cfg, mode="replay", store=store, speed=10.0)

    def tearDown(self):
        self.engine.stop()
        self.tmp.cleanup()

    def test_build_financial_pack_pe_calibers_and_overrides(self):
        from quant_terminal.financials_service import build_financial_pack

        # 1. Default computation without raw pe_static/pe_dynamic overrides -> distinct fiscal/forward calibers
        pack = build_financial_pack(
            "300033.SZ",
            "同花顺",
            320.0,
            funda={"market_cap_yi": 1720.0, "pe_ttm": 42.5, "pb_mrq": 18.2},
        )
        kf = pack["overview"]["key_facts"]
        val = pack["overview"]["valuation"]
        for key in ("pe_ttm", "pe_static", "pe_dynamic"):
            self.assertIn(key, kf)
            self.assertIn(key, val)
            self.assertGreater(kf[key], 0.0)
            self.assertAlmostEqual(kf[key], val[key], places=6)

        self.assertAlmostEqual(kf["pe_ttm"], 42.5, places=2)
        self.assertEqual(len({kf["pe_ttm"], kf["pe_static"], kf["pe_dynamic"]}), 3)
        self.assertGreater(kf["pe_static"], kf["pe_ttm"])
        self.assertLess(kf["pe_dynamic"], kf["pe_ttm"])

        # 2. Uncurated symbol with no funda input still synthesizes valid positive & distinct PE calibers
        pack_fallback = build_financial_pack("000999.SZ", "测试标的", 45.0)
        kf_fb = pack_fallback["overview"]["key_facts"]
        val_fb = pack_fallback["overview"]["valuation"]
        for key in ("pe_ttm", "pe_static", "pe_dynamic"):
            self.assertGreater(kf_fb[key], 0.0)
            self.assertAlmostEqual(kf_fb[key], val_fb[key], places=6)
        self.assertEqual(len({kf_fb["pe_ttm"], kf_fb["pe_static"], kf_fb["pe_dynamic"]}), 3)

        # 3. Raw pe_static and pe_dynamic overrides from funda are honored verbatim
        pack_ovr = build_financial_pack(
            "300033.SZ",
            "同花顺",
            320.0,
            funda={
                "market_cap_yi": 1720.0,
                "pe_ttm": 42.5,
                "pe_static": 51.8,
                "pe_dynamic": 34.6,
            },
        )
        for section in (pack_ovr["overview"]["key_facts"], pack_ovr["overview"]["valuation"]):
            self.assertAlmostEqual(section["pe_ttm"], 42.5, places=2)
            self.assertAlmostEqual(section["pe_static"], 51.8, places=2)
            self.assertAlmostEqual(section["pe_dynamic"], 34.6, places=2)

        # 4. Partial override honors provided caliber while still synthesizing the omitted one
        pack_partial = build_financial_pack(
            "300033.SZ",
            "同花顺",
            320.0,
            funda={"market_cap_yi": 1720.0, "pe_ttm": 42.5, "pe_static": 49.25},
        )
        kf_part = pack_partial["overview"]["key_facts"]
        self.assertAlmostEqual(kf_part["pe_static"], 49.25, places=2)
        self.assertGreater(kf_part["pe_dynamic"], 0.0)
        self.assertNotAlmostEqual(kf_part["pe_dynamic"], kf_part["pe_ttm"], places=2)

    def test_engine_symbol_overview_exposes_pe_calibers(self):
        # Symbol with TTM only -> key_stats exposes distinct positive TTM / static / dynamic
        ov_ths = self.engine.get_symbol_overview("300033.SZ")
        ks_ths = ov_ths["key_stats"]
        for key in ("pe_ttm", "pe_static", "pe_dynamic"):
            self.assertIn(key, ks_ths)
            self.assertGreater(ks_ths[key], 0.0)
        self.assertAlmostEqual(ks_ths["pe_ttm"], 42.5, places=2)
        self.assertEqual(len({ks_ths["pe_ttm"], ks_ths["pe_static"], ks_ths["pe_dynamic"]}), 3)

        # Symbol with explicit raw static/dynamic overrides -> propagated cleanly into key_stats
        ov_mt = self.engine.get_symbol_overview("600519.SH")
        ks_mt = ov_mt["key_stats"]
        self.assertAlmostEqual(ks_mt["pe_ttm"], 22.4, places=2)
        self.assertAlmostEqual(ks_mt["pe_static"], 24.8, places=2)
        self.assertAlmostEqual(ks_mt["pe_dynamic"], 19.6, places=2)

        # Symbol without persisted fundamentals still exposes positive fallback PE calibers
        ov_catl = self.engine.get_symbol_overview("300750.SZ")
        ks_catl = ov_catl["key_stats"]
        for key in ("pe_ttm", "pe_static", "pe_dynamic"):
            self.assertGreater(ks_catl[key], 0.0)

    def test_engine_watchlist_groups_expose_pe_calibers(self):
        groups = self.engine.get_watchlist_groups()
        stocks_group = next((g for g in groups if g["key"] == "STOCKS"), None)
        self.assertIsNotNone(stocks_group)
        stock_rows = stocks_group["items"]
        self.assertGreater(len(stock_rows), 0)

        for row in stock_rows:
            for key in ("pe_ttm", "pe_static", "pe_dynamic"):
                self.assertIn(key, row)
                self.assertIsInstance(row[key], (int, float))

        by_code = {row["code"]: row for row in stock_rows}
        ths = by_code["300033.SZ"]
        self.assertAlmostEqual(ths["pe_ttm"], 42.5, places=2)
        self.assertAlmostEqual(ths["pe_static"], round(42.5 * 1.075, 2), places=2)
        self.assertAlmostEqual(ths["pe_dynamic"], round(42.5 * 0.915, 2), places=2)
        self.assertGreater(ths["pe_static"], ths["pe_ttm"])
        self.assertGreater(ths["pe_ttm"], ths["pe_dynamic"])
        self.assertGreater(ths["pe_dynamic"], 0.0)

        mt = by_code["600519.SH"]
        self.assertAlmostEqual(mt["pe_ttm"], 22.4, places=2)
        self.assertAlmostEqual(mt["pe_static"], 24.8, places=2)
        self.assertAlmostEqual(mt["pe_dynamic"], 19.6, places=2)


class TestIndexHTMLStructuralRegressions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from html.parser import HTMLParser

        index_path = Path(__file__).resolve().parents[1] / "quant_terminal" / "static" / "index.html"
        cls.html_text = index_path.read_text(encoding="utf-8")

        void_tags = {
            "area", "base", "br", "col", "embed", "hr", "img",
            "input", "link", "meta", "param", "source", "track", "wbr",
        }

        class _DOMCollector(HTMLParser):
            def __init__(self):
                super().__init__()
                self._stack: list[tuple[str, str | None]] = []
                self.nodes: list[dict] = []
                self.by_id: dict[str, dict] = {}

            def _record(self, tag: str, attrs: list[tuple[str, str | None]]) -> dict:
                attr_map = {k: (v or "") for k, v in attrs}
                ancestor_ids = [el_id for _, el_id in self._stack if el_id]
                node = {
                    "tag": tag.lower(),
                    "attrs": attr_map,
                    "classes": set(attr_map.get("class", "").split()),
                    "ancestor_ids": ancestor_ids,
                }
                self.nodes.append(node)
                el_id = attr_map.get("id")
                if el_id:
                    self.by_id[el_id] = node
                return node

            def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]):
                node = self._record(tag, attrs)
                t = tag.lower()
                if t not in void_tags:
                    self._stack.append((t, node["attrs"].get("id") or None))

            def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]):
                self._record(tag, attrs)

            def handle_endtag(self, tag: str):
                t = tag.lower()
                for idx in range(len(self._stack) - 1, -1, -1):
                    if self._stack[idx][0] == t:
                        del self._stack[idx:]
                        break

        parser = _DOMCollector()
        parser.feed(cls.html_text)
        cls.nodes = parser.nodes
        cls.by_id = parser.by_id

    def test_dock_toggle_buttons_live_in_fixed_rails(self):
        self.assertIn("sc-draw-rail", self.by_id)
        self.assertIn("right-rail", self.by_id)

        # Far-left rail hosts left & bottom dock toggle buttons
        for btn_id, expected_dock in (
            ("btn-toggle-left-dock", "left"),
            ("btn-toggle-bottom-dock", "bottom"),
        ):
            self.assertIn(btn_id, self.by_id, msg=f"Missing #{btn_id} in index.html")
            node = self.by_id[btn_id]
            self.assertIn(
                "sc-draw-rail",
                node["ancestor_ids"],
                msg=f"#{btn_id} must live inside #sc-draw-rail (found ancestors: {node['ancestor_ids']})",
            )
            self.assertEqual(node["attrs"].get("data-dock-toggle"), expected_dock)

        # Far-right rail hosts right dock toggle button
        self.assertIn("btn-toggle-right-dock", self.by_id)
        right_btn = self.by_id["btn-toggle-right-dock"]
        self.assertIn(
            "right-rail",
            right_btn["ancestor_ids"],
            msg=f"#btn-toggle-right-dock must live inside #right-rail (found ancestors: {right_btn['ancestor_ids']})",
        )
        self.assertEqual(right_btn["attrs"].get("data-dock-toggle"), "right")

    def test_legacy_floating_dock_buttons_removed(self):
        for legacy_token in ("dock-expand-left", "dock-expand-right", "dock-rect-collapse"):
            self.assertNotIn(
                legacy_token,
                self.html_text,
                msg=f"Legacy floating dock button token '{legacy_token}' must be removed from index.html",
            )
            self.assertNotIn(legacy_token, self.by_id)
            for node in self.nodes:
                self.assertNotIn(legacy_token, node["classes"])

    def test_pe_popover_and_anomalies_entrypoints_present(self):
        # Global PE multi-caliber hover popover container
        self.assertIn("qt-pe-popover", self.by_id)

        # App menu entry for standalone anomalies monitor tab
        menu_items = [n for n in self.nodes if n["attrs"].get("data-menu") == "open_anomalies"]
        self.assertEqual(len(menu_items), 1)
        self.assertIn("app-menu-pop", menu_items[0]["ancestor_ids"])

        # Right-rail hub shortcut for standalone anomalies monitor tab
        rail_shortcuts = [n for n in self.nodes if n["attrs"].get("data-hub") == "anomalies"]
        self.assertEqual(len(rail_shortcuts), 1)
        self.assertIn("right-rail", rail_shortcuts[0]["ancestor_ids"])


if __name__ == "__main__":
    unittest.main()
