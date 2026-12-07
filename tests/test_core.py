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


if __name__ == "__main__":
    unittest.main()
