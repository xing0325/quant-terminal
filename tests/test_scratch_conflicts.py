"""Unit tests for Scratch 3 free-canvas coordinates, conflict detection, and multi-column APIs."""

from __future__ import annotations

import io
import json
import tempfile
import unittest
from email.message import Message
from pathlib import Path
from types import SimpleNamespace

from quant_terminal.custom_alerts import (
    CustomAlertManager,
    clean_block_spec,
    detect_rule_conflicts,
)
from quant_terminal.storage import TickStore
from quant_terminal.web_server import QuantRequestHandler


def _cond(
    cond_type: str = "price_pct",
    params: dict | None = None,
    code: str = "300033.SZ",
    name: str = "同花顺",
    domain: str = "stock",
    negate: bool = False,
    cid: str = "c1",
) -> dict:
    return {
        "kind": "cond",
        "id": cid,
        "negate": negate,
        "target": {"domain": domain, "code": code, "name": name},
        "cond_type": cond_type,
        "params": params or {},
    }


def _spec(
    name: str = "测试规则",
    children: list | None = None,
    op: str = "AND",
    negate: bool = False,
    time_windows: list | None = None,
    time_mode: str = "ALL",
    canvas_pos: dict | None = None,
) -> dict:
    s: dict = {
        "version": 2,
        "name": name,
        "time_mode": time_mode,
        "time_windows": time_windows or [],
        "logic": {
            "kind": "group",
            "id": "root",
            "op": op,
            "negate": negate,
            "children": children or [],
        },
        "actions": {"popup": True, "sound": True, "urgent": False, "cooldown_sec": 30},
    }
    if canvas_pos is not None:
        s["canvas_pos"] = canvas_pos
    return s


def _rule(rid, name: str, spec: dict, enabled: bool = True) -> dict:
    return {"id": rid, "name": name, "enabled": enabled, "spec": spec}


class TestCanvasPosPersistence(unittest.TestCase):
    def test_clean_block_spec_preserves_and_clamps_canvas_pos(self):
        # Exact fractional Finder coordinates preserved
        s1 = clean_block_spec(_spec("列A", canvas_pos={"x": 413.25, "y": 127.5}))
        self.assertIn("canvas_pos", s1)
        self.assertEqual(s1["canvas_pos"], {"x": 413.25, "y": 127.5})

        # Out-of-range coordinates clamped to 0..8000
        s2 = clean_block_spec(_spec("列B", canvas_pos={"x": -120, "y": 15000}))
        self.assertEqual(s2["canvas_pos"], {"x": 0.0, "y": 8000.0})

        # Optional: omitted when absent
        s3 = clean_block_spec(_spec("列C"))
        self.assertNotIn("canvas_pos", s3)

    def test_canvas_pos_persists_in_sqlite_spec_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = TickStore(Path(tmp) / "scratch_pos.db")
            mgr = CustomAlertManager(store)
            saved = mgr.upsert({
                "rule_type": "blocks",
                "name": "Finder 自由位置列",
                "mode": "every",
                "enabled": True,
                "spec": _spec(
                    "Finder 自由位置列",
                    children=[_cond("price_pct", {"field": "latest", "op": ">=", "value": 300})],
                    canvas_pos={"x": 777.5, "y": 333.25},
                ),
            })
            self.assertEqual(saved["spec"]["canvas_pos"], {"x": 777.5, "y": 333.25})

            # Reload from SQLite fresh
            reloaded = store.load_custom_alerts()
            self.assertEqual(len(reloaded), 1)
            self.assertEqual(reloaded[0]["spec"]["canvas_pos"], {"x": 777.5, "y": 333.25})


class TestSelfContradictions(unittest.TestCase):
    def test_impossible_since_open_time_window(self):
        sp = _spec(
            "倒置时间窗",
            time_windows=[{"id": "tw1", "type": "since_open", "start_min": 60, "end_min": 20, "negate": False}],
            children=[_cond("price_pct", {"field": "change_pct", "op": ">=", "value": 2.0})],
        )
        conflicts = detect_rule_conflicts([_rule("c1", "倒置时间窗", sp)])
        self.assertTrue(any(c["severity"] == "error" and c["kind"] == "self_contradiction" for c in conflicts))

    def test_disjoint_time_windows_under_all_vs_any(self):
        tws = [
            {"id": "tw1", "type": "tz_range", "tz": "Asia/Shanghai", "start": "09:30", "end": "10:30", "negate": False},
            {"id": "tw2", "type": "tz_range", "tz": "Asia/Shanghai", "start": "13:30", "end": "14:30", "negate": False},
        ]
        conds = [_cond("price_pct", {"field": "change_pct", "op": ">=", "value": 2.0})]

        # Under ALL -> impossible
        c_all = detect_rule_conflicts([_rule("c1", "双时段ALL", _spec("双时段ALL", conds, time_windows=tws, time_mode="ALL"))])
        self.assertTrue(any(c["kind"] == "self_contradiction" and c["severity"] == "error" for c in c_all))

        # Under ANY -> valid
        c_any = detect_rule_conflicts([_rule("c1", "双时段ANY", _spec("双时段ANY", conds, time_windows=tws, time_mode="ANY"))])
        self.assertEqual(c_any, [])

    def test_condition_and_not_condition_in_same_and_group(self):
        sp = _spec("正反矛盾", children=[
            _cond("price_pct", {"field": "change_pct", "op": ">=", "value": 3.0}, negate=False, cid="a"),
            _cond("price_pct", {"field": "change_pct", "op": ">=", "value": 3.0}, negate=True, cid="b"),
        ])
        conflicts = detect_rule_conflicts([_rule(1, "正反矛盾", sp)])
        self.assertEqual(len(conflicts), 1)
        self.assertEqual(conflicts[0]["kind"], "self_contradiction")
        self.assertEqual(conflicts[0]["severity"], "error")
        self.assertEqual(conflicts[0]["rule_ids"], [1])

    def test_impossible_numeric_bounds_all_condition_types(self):
        # 1. price_pct >= 5 AND <= 2
        c1 = detect_rule_conflicts([_rule("r1", "涨幅区间矛盾", _spec("涨幅区间矛盾", children=[
            _cond("price_pct", {"field": "change_pct", "op": ">=", "value": 5.0}, cid="a"),
            _cond("price_pct", {"field": "change_pct", "op": "<=", "value": 2.0}, cid="b"),
        ]))])
        self.assertTrue(any(c["kind"] == "self_contradiction" for c in c1))

        # 2. price_pct > 350 AND < 300
        c2 = detect_rule_conflicts([_rule("r2", "价格矛盾", _spec("价格矛盾", children=[
            _cond("price_pct", {"field": "latest", "op": ">", "value": 350.0}, cid="a"),
            _cond("price_pct", {"field": "latest", "op": "<", "value": 300.0}, cid="b"),
        ]))])
        self.assertTrue(any(c["kind"] == "self_contradiction" for c in c2))

        # 3. price_pct == 10 AND == 20
        c3 = detect_rule_conflicts([_rule("r3", "等值矛盾", _spec("等值矛盾", children=[
            _cond("price_pct", {"field": "latest", "op": "==", "value": 10.0}, cid="a"),
            _cond("price_pct", {"field": "latest", "op": "==", "value": 20.0}, cid="b"),
        ]))])
        self.assertTrue(any(c["kind"] == "self_contradiction" for c in c3))

        # 4. turnover_anomaly >= 3.0 AND <= 1.2
        c4 = detect_rule_conflicts([_rule("r4", "换手矛盾", _spec("换手矛盾", children=[
            _cond("turnover_anomaly", {"lookback_days": 5, "metric": "ratio", "op": ">=", "threshold": 3.0}, cid="a"),
            _cond("turnover_anomaly", {"lookback_days": 5, "metric": "ratio", "op": "<=", "threshold": 1.2}, cid="b"),
        ]))])
        self.assertTrue(any(c["kind"] == "self_contradiction" for c in c4))

        # 5. macd_rsi RSI >= 75 AND RSI <= 30
        c5 = detect_rule_conflicts([_rule("r5", "RSI矛盾", _spec("RSI矛盾", children=[
            _cond("macd_rsi", {"period": "D", "signal": "rsi_overbought", "threshold": 75}, cid="a"),
            _cond("macd_rsi", {"period": "D", "signal": "rsi_oversold", "threshold": 30}, cid="b"),
        ]))])
        self.assertTrue(any(c["kind"] == "self_contradiction" for c in c5))

        # 6. northbound_flow >= 60 AND <= 20
        c6 = detect_rule_conflicts([_rule("r6", "北水矛盾", _spec("北水矛盾", children=[
            _cond("northbound_flow", {"channel": "south_total", "metric": "net_flow_yi", "op": ">=", "value": 60}, domain="northbound", code="NB:SOUTH_TOTAL", cid="a"),
            _cond("northbound_flow", {"channel": "south_total", "metric": "net_flow_yi", "op": "<=", "value": 20}, domain="northbound", code="NB:SOUTH_TOTAL", cid="b"),
        ]))])
        self.assertTrue(any(c["kind"] == "self_contradiction" for c in c6))

        # 7. Valid range [2, 5] -> NO conflict!
        ok = detect_rule_conflicts([_rule("r7", "有效区间", _spec("有效区间", children=[
            _cond("price_pct", {"field": "change_pct", "op": ">=", "value": 2.0}, cid="a"),
            _cond("price_pct", {"field": "change_pct", "op": "<=", "value": 5.0}, cid="b"),
        ]))])
        self.assertEqual(ok, [])

    def test_mutually_exclusive_directional_events(self):
        # BOLL upper_break & lower_break (aliases)
        c1 = detect_rule_conflicts([_rule("b1", "BOLL突破矛盾", _spec("BOLL突破矛盾", children=[
            _cond("boll_signal", {"period": "D", "n": 20, "k": 2.0, "signal": "upper_break"}, cid="a"),
            _cond("boll_signal", {"period": "D", "n": 20, "k": 2.0, "signal": "lower_break"}, cid="b"),
        ]))])
        self.assertTrue(any(c["kind"] == "self_contradiction" for c in c1))

        # BOLL golden_cross & death_cross
        c2 = detect_rule_conflicts([_rule("b2", "BOLL交叉矛盾", _spec("BOLL交叉矛盾", children=[
            _cond("boll_signal", {"period": "D", "n": 20, "k": 2.0, "signal": "golden_cross"}, cid="a"),
            _cond("boll_signal", {"period": "D", "n": 20, "k": 2.0, "signal": "death_cross"}, cid="b"),
        ]))])
        self.assertTrue(any(c["kind"] == "self_contradiction" for c in c2))

        # MACD golden_cross & death_cross
        c3 = detect_rule_conflicts([_rule("m1", "MACD矛盾", _spec("MACD矛盾", children=[
            _cond("macd_rsi", {"period": "D", "signal": "macd_golden"}, cid="a"),
            _cond("macd_rsi", {"period": "D", "signal": "macd_death"}, cid="b"),
        ]))])
        self.assertTrue(any(c["kind"] == "self_contradiction" for c in c3))

        # MA cross_up & cross_down on same MA period
        c4 = detect_rule_conflicts([_rule("ma1", "MA穿越矛盾", _spec("MA穿越矛盾", children=[
            _cond("ma_touch_cross", {"period": "D", "ma_kind": "SMA", "ma_n": 20, "event": "cross_up", "count": 1}, cid="a"),
            _cond("ma_touch_cross", {"period": "D", "ma_kind": "SMA", "ma_n": 20, "event": "cross_down", "count": 1}, cid="b"),
        ]))])
        self.assertTrue(any(c["kind"] == "self_contradiction" for c in c4))

        # Different MA periods (MA5 cross_up AND MA20 cross_down) -> NO conflict
        c_ok = detect_rule_conflicts([_rule("ma2", "不同周期均线", _spec("不同周期均线", children=[
            _cond("ma_touch_cross", {"period": "D", "ma_kind": "SMA", "ma_n": 5, "event": "cross_up", "count": 1}, cid="a"),
            _cond("ma_touch_cross", {"period": "D", "ma_kind": "SMA", "ma_n": 20, "event": "cross_down", "count": 1}, cid="b"),
        ]))])
        self.assertEqual(c_ok, [])

    def test_nested_and_and_xor_identical_children(self):
        # Nested AND containing contradicting bound against outer AND
        nested_spec = _spec("嵌套AND矛盾", children=[
            _cond("price_pct", {"field": "latest", "op": ">=", "value": 400.0}, cid="outer"),
            {
                "kind": "group",
                "id": "sub_and",
                "op": "AND",
                "negate": False,
                "children": [
                    _cond("price_pct", {"field": "latest", "op": "<=", "value": 300.0}, cid="inner"),
                ],
            },
        ])
        c_nest = detect_rule_conflicts([_rule("n1", "嵌套AND矛盾", nested_spec)])
        self.assertTrue(any(c["kind"] == "self_contradiction" for c in c_nest))

        # XOR of two identical conditions -> always False
        xor_spec = _spec("相同XOR", op="XOR", children=[
            _cond("price_pct", {"field": "change_pct", "op": ">=", "value": 2.0}, cid="x1"),
            _cond("price_pct", {"field": "change_pct", "op": ">=", "value": 2.0}, cid="x2"),
        ])
        c_xor = detect_rule_conflicts([_rule("x1", "相同XOR", xor_spec)])
        self.assertTrue(any(c["kind"] == "self_contradiction" for c in c_xor))


class TestCrossColumnContradictions(unittest.TestCase):
    def test_cross_column_numeric_disjoint_bounds(self):
        r1 = _rule("col_1", "高价突破列", _spec("高价突破列", children=[
            _cond("price_pct", {"field": "latest", "op": ">=", "value": 350.0}, code="300033.SZ"),
        ]))
        r2 = _rule("col_2", "低价回踩列", _spec("低价回踩列", children=[
            _cond("price_pct", {"field": "latest", "op": "<=", "value": 300.0}, code="300033.SZ"),
        ]))
        conflicts = detect_rule_conflicts([r1, r2])
        self.assertTrue(any(
            c["severity"] == "error"
            and c["kind"] == "cross_contradiction"
            and set(c["rule_ids"]) == {"col_1", "col_2"}
            for c in conflicts
        ))

    def test_cross_column_negated_condition(self):
        r1 = _rule("c1", "看多列", _spec("看多列", children=[
            _cond("boll_signal", {"period": "D", "n": 20, "k": 2.0, "signal": "golden_cross"}, negate=False),
        ]))
        r2 = _rule("c2", "反向列", _spec("反向列", children=[
            _cond("boll_signal", {"period": "D", "n": 20, "k": 2.0, "signal": "golden_cross"}, negate=True),
        ]))
        conflicts = detect_rule_conflicts([r1, r2])
        self.assertTrue(any(c["kind"] == "cross_contradiction" and c["severity"] == "error" for c in conflicts))

    def test_cross_column_opposing_crosses(self):
        r1 = _rule("c1", "金叉列", _spec("金叉列", children=[
            _cond("macd_rsi", {"period": "D", "signal": "macd_golden"}),
        ]))
        r2 = _rule("c2", "死叉列", _spec("死叉列", children=[
            _cond("macd_rsi", {"period": "D", "signal": "macd_death"}),
        ]))
        conflicts = detect_rule_conflicts([r1, r2])
        self.assertTrue(any(c["kind"] == "cross_contradiction" and c["severity"] == "error" for c in conflicts))

    def test_cross_column_non_overlapping_time_windows_no_conflict(self):
        r1 = _rule("c1", "早盘突破", _spec(
            "早盘突破",
            time_windows=[{"id": "tw1", "type": "tz_range", "tz": "Asia/Shanghai", "start": "09:30", "end": "10:30", "negate": False}],
            children=[_cond("price_pct", {"field": "change_pct", "op": ">=", "value": 3.0})],
        ))
        r2 = _rule("c2", "尾盘跳水", _spec(
            "尾盘跳水",
            time_windows=[{"id": "tw2", "type": "tz_range", "tz": "Asia/Shanghai", "start": "14:00", "end": "15:00", "negate": False}],
            children=[_cond("price_pct", {"field": "change_pct", "op": "<=", "value": -2.0})],
        ))
        conflicts = detect_rule_conflicts([r1, r2])
        self.assertEqual(conflicts, [])

    def test_toggle_off_resolves_self_and_cross_conflicts(self):
        # Cross conflict resolved when one column's top switch is toggled OFF
        r1 = _rule("col_1", "列1", _spec("列1", children=[
            _cond("price_pct", {"field": "change_pct", "op": ">=", "value": 4.0}),
        ]), enabled=True)
        r2_on = _rule("col_2", "列2", _spec("列2", children=[
            _cond("price_pct", {"field": "change_pct", "op": "<=", "value": -2.0}),
        ]), enabled=True)
        r2_off = _rule("col_2", "列2", _spec("列2", children=[
            _cond("price_pct", {"field": "change_pct", "op": "<=", "value": -2.0}),
        ]), enabled=False)

        self.assertTrue(len(detect_rule_conflicts([r1, r2_on])) > 0)
        self.assertEqual(detect_rule_conflicts([r1, r2_off]), [])

        # Disabled self-contradictory column is ignored too
        bad_off = _rule("bad", "已关矛盾列", _spec("已关矛盾列", children=[
            _cond("price_pct", {"field": "latest", "op": ">=", "value": 500.0}, cid="a"),
            _cond("price_pct", {"field": "latest", "op": "<=", "value": 100.0}, cid="b"),
        ]), enabled=False)
        self.assertEqual(detect_rule_conflicts([bad_off]), [])

    def test_duplicate_columns_flagged_as_warn(self):
        sp = _spec("同名列", children=[_cond("price_pct", {"field": "change_pct", "op": ">=", "value": 2.0})])
        conflicts = detect_rule_conflicts([_rule("c1", "同名列", sp), _rule("c2", "同名列", sp)])
        self.assertTrue(any(c["kind"] == "duplicate" and c["severity"] == "warn" for c in conflicts))

    def test_non_conflicting_multi_column_specs_pass_cleanly(self):
        r1 = _rule("c1", "同花顺放量", _spec("同花顺放量", children=[
            _cond("price_pct", {"field": "change_pct", "op": ">=", "value": 2.0}, code="300033.SZ", name="同花顺"),
        ]))
        r2 = _rule("c2", "茅台回调", _spec("茅台回调", children=[
            _cond("price_pct", {"field": "change_pct", "op": "<=", "value": -2.0}, code="600519.SH", name="贵州茅台"),
        ]))
        r3 = _rule("c3", "同花顺上限", _spec("同花顺上限", children=[
            _cond("price_pct", {"field": "change_pct", "op": "<=", "value": 6.0}, code="300033.SZ", name="同花顺"),
        ]))
        self.assertEqual(detect_rule_conflicts([r1, r2, r3]), [])


class _DummyEngine:
    def __init__(self, store: TickStore):
        self.store = store
        self.custom_alerts = CustomAlertManager(store)
        self.selected_code = "300033.SZ"
        self.names = {"300033.SZ": "同花顺"}

    def test_custom_alert_spec(self, raw_spec: dict, clock_override: str = "") -> dict:
        sp = clean_block_spec(raw_spec)
        return {
            "matched": True,
            "time_ok": True,
            "logic_ok": True,
            "time_traces": [],
            "node_traces": {},
            "summary": f"tested:{sp['name']}",
            "clock_str": clock_override or "2026-12-04 10:15:00",
        }


class TestWebServerConflictEndpoints(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.store = TickStore(Path(self._tmp.name) / "srv.db")
        self.eng = _DummyEngine(self.store)

    def tearDown(self):
        self._tmp.cleanup()

    def _post(self, path: str, body: dict) -> tuple[int, dict]:
        raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
        h = QuantRequestHandler.__new__(QuantRequestHandler)
        h.server = SimpleNamespace(engine=self.eng, access_token="")
        h.path = path
        h.command = "POST"
        h.request_version = "HTTP/1.1"
        h.requestline = f"POST {path} HTTP/1.1"
        hdrs = Message()
        hdrs["Content-Length"] = str(len(raw))
        hdrs["Content-Type"] = "application/json"
        h.headers = hdrs
        h.rfile = io.BytesIO(raw)
        h.wfile = io.BytesIO()
        h.do_POST()
        out = h.wfile.getvalue().decode("utf-8")
        head, _, payload = out.partition("\r\n\r\n")
        status_code = int(head.splitlines()[0].split(" ")[1])
        return status_code, json.loads(payload)

    def test_validate_endpoint(self):
        r1 = _rule("c1", "规则A", _spec("规则A", children=[
            _cond("price_pct", {"field": "latest", "op": ">=", "value": 350.0}),
        ]))
        r2 = _rule("c2", "规则B", _spec("规则B", children=[
            _cond("price_pct", {"field": "latest", "op": "<=", "value": 300.0}),
        ]))
        status, res = self._post("/api/custom-alerts/validate", {"rules": [r1, r2]})
        self.assertEqual(status, 200)
        self.assertTrue(res["ok"])
        self.assertTrue(any(c["kind"] == "cross_contradiction" for c in res["conflicts"]))

        # Persist both via /api/custom-alerts with canvas_pos and validate stored rules
        s1, saved1 = self._post("/api/custom-alerts", {
            "rule_type": "blocks",
            "name": "规则A",
            "enabled": True,
            "spec": {**r1["spec"], "canvas_pos": {"x": 123.5, "y": 456.0}},
        })
        self.assertEqual(s1, 200)
        self.assertEqual(saved1["rule"]["spec"]["canvas_pos"], {"x": 123.5, "y": 456.0})
        self._post("/api/custom-alerts", {
            "rule_type": "blocks",
            "name": "规则B",
            "enabled": True,
            "spec": {**r2["spec"], "canvas_pos": {"x": 612.0, "y": 88.25}},
        })
        status_db, res_db = self._post("/api/custom-alerts/validate", {})
        self.assertEqual(status_db, 200)
        self.assertTrue(any(c["kind"] == "cross_contradiction" for c in res_db["conflicts"]))

    def test_multi_specs_and_single_spec_test_endpoint(self):
        r1 = _rule("c1", "规则A", _spec("规则A", children=[
            _cond("price_pct", {"field": "latest", "op": ">=", "value": 350.0}),
        ]), enabled=True)
        r2 = _rule("c2", "规则B", _spec("规则B", children=[
            _cond("price_pct", {"field": "latest", "op": "<=", "value": 300.0}),
        ]), enabled=True)
        r3 = _rule("c3", "已关闭列", _spec("已关闭列", children=[
            _cond("price_pct", {"field": "latest", "op": "<=", "value": 100.0}),
        ]), enabled=False)

        # Multi-column batch test
        status, res = self._post("/api/custom-alerts/test", {"specs": [r1, r2, r3], "clock": "10:20:00"})
        self.assertEqual(status, 200)
        self.assertTrue(res["ok"])
        self.assertEqual(len(res["results"]), 3)
        self.assertTrue(res["results"][0]["matched"])
        self.assertTrue(res["results"][1]["matched"])
        self.assertTrue(res["results"][2]["skipped"])
        self.assertTrue(any(c["kind"] == "cross_contradiction" for c in res["conflicts"]))

        # Backward-compatible single-spec test
        status_s, res_single = self._post("/api/custom-alerts/test", {"spec": r1["spec"], "clock": "10:20:00"})
        self.assertEqual(status_s, 200)
        self.assertTrue(res_single["ok"])
        self.assertIn("result", res_single)
        self.assertTrue(res_single["result"]["matched"])


if __name__ == "__main__":
    unittest.main()
