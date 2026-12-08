"""Unit tests for Year K-line ('Y') backend aggregation and QTReplayModal smart multi-view sync engine."""

from __future__ import annotations

import json
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

from quant_terminal import indicators as ind
from quant_terminal.config import TerminalConfig
from quant_terminal.engine import MarketDataEngine
from quant_terminal.models import Tick

ROOT_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = ROOT_DIR / "quant_terminal" / "static"
JSC_BIN = Path("/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc")


class TestYearKlineIndicators(unittest.TestCase):
    def test_period_start_date_yearly_and_aliases(self):
        self.assertEqual(ind.period_start_date("2024-06-15", "Y"), "2024-01-01")
        self.assertEqual(ind.period_start_date("2024-12-31", "1Y"), "2024-01-01")
        self.assertEqual(ind.period_start_date("2025-03-08 15:00", "Y"), "2025-01-01")
        self.assertEqual(ind.period_start_date("2026-12-02", "W"), "2026-11-30")
        self.assertEqual(ind.period_start_date("2026-12-19", "M"), "2026-12-01")
        self.assertEqual(ind.period_start_date("2026-12-19", "1M"), "2026-12-01")
        # Ensure 1-minute '1m' is NEVER confused with Monthly '1M'
        self.assertEqual(ind.period_start_date("2026-12-19", "1m"), "2026-12-19")

    def test_aggregate_daily_bars_yearly_multi_year_and_chronological(self):
        # Intentionally pass out-of-order daily bars spanning 3 calendar years
        daily_unsorted = [
            {"time": "2024-08-15", "open": 22.0, "high": 28.0, "low": 21.0, "close": 26.0, "volume": 400, "amount": 9600},
            {"time": "2023-12-29", "open": 18.0, "high": 21.5, "low": 17.0, "close": 20.0, "volume": 300, "amount": 5800},
            {"time": "2025-02-10", "open": 27.0, "high": 35.0, "low": 25.5, "close": 33.0, "volume": 600, "amount": 18500},
            {"time": "2023-01-03", "open": 10.0, "high": 15.0, "low": 9.5, "close": 14.0, "volume": 200, "amount": 2500},
            {"time": "2024-01-02", "open": 20.5, "high": 24.0, "low": 19.0, "close": 23.0, "volume": 350, "amount": 7700},
            {"time": "2024-12-31", "open": 26.0, "high": 27.5, "low": 24.5, "close": 27.0, "volume": 250, "amount": 6500},
        ]

        yearly = ind.aggregate_daily_bars(daily_unsorted, "Y")
        yearly_alias = ind.aggregate_daily_bars(daily_unsorted, "1Y")
        self.assertEqual(yearly, yearly_alias)
        self.assertEqual([b["time"] for b in yearly], ["2023-01-01", "2024-01-01", "2025-01-01"])

        # 2023: open=10.0 (first), high=21.5, low=9.5, close=20.0 (last), vol=500, amt=8300
        self.assertEqual(
            (yearly[0]["open"], yearly[0]["high"], yearly[0]["low"], yearly[0]["close"]),
            (10.0, 21.5, 9.5, 20.0),
        )
        self.assertAlmostEqual(yearly[0]["volume"], 500.0)
        self.assertAlmostEqual(yearly[0]["amount"], 8300.0)

        # 2024: open=20.5 (first), high=28.0, low=19.0, close=27.0 (last), vol=1000, amt=23800
        self.assertEqual(
            (yearly[1]["open"], yearly[1]["high"], yearly[1]["low"], yearly[1]["close"]),
            (20.5, 28.0, 19.0, 27.0),
        )
        self.assertAlmostEqual(yearly[1]["volume"], 1000.0)
        self.assertAlmostEqual(yearly[1]["amount"], 23800.0)

        # 2025: single bar
        self.assertEqual(
            (yearly[2]["open"], yearly[2]["high"], yearly[2]["low"], yearly[2]["close"]),
            (27.0, 35.0, 25.5, 33.0),
        )
        self.assertAlmostEqual(yearly[2]["volume"], 600.0)
        self.assertAlmostEqual(yearly[2]["amount"], 18500.0)

    def test_to_tv_time_yearly_and_intraday_isolation(self):
        self.assertEqual(ind._to_tv_time("2025-07-14", "Y"), "2025-01-01")
        self.assertEqual(ind._to_tv_time("2025-01-01", "1Y"), "2025-01-01")
        self.assertEqual(ind._to_tv_time("2025-07-14", "D"), "2025-07-14")
        self.assertEqual(ind._to_tv_time("2025-07-01", "M"), "2025-07-01")
        self.assertIsInstance(ind._to_tv_time("2026-12-04 10:30", "1m"), int)
        self.assertIsInstance(ind._to_tv_time("2026-12-04 10:30", "5m"), int)

    def test_compute_series_indicators_yearly(self):
        bars = [
            {"time": "2022-01-01", "open": 100, "high": 130, "low": 90, "close": 120, "volume": 10000, "amount": 1.1e6},
            {"time": "2023-01-01", "open": 121, "high": 160, "low": 110, "close": 150, "volume": 15000, "amount": 2.0e6},
            {"time": "2024-01-01", "open": 150, "high": 220, "low": 135, "close": 210, "volume": 25000, "amount": 4.5e6},
        ]
        res = ind.compute_series_indicators(bars, timeframe="Y")
        self.assertEqual(res["timeframe"], "Y")
        self.assertEqual([c["time"] for c in res["candles"]], ["2022-01-01", "2023-01-01", "2024-01-01"])
        self.assertEqual(len(res["volumes"]), 3)
        self.assertEqual(res["summary"]["price"], 210.0)


class TestYearKlineEngine(unittest.TestCase):
    def test_engine_get_chart_data_year_kline_real_db(self):
        cfg = TerminalConfig()
        engine = MarketDataEngine(config=cfg, mode="replay", speed=10.0)

        data_y = engine.get_chart_data("300033.SZ", "Y")
        data_1y = engine.get_chart_data("300033.SZ", "1Y")

        self.assertEqual(data_y["code"], "300033.SZ")
        self.assertEqual(data_y["timeframe"], "Y")
        self.assertEqual(data_1y["timeframe"], "Y")
        candles = data_y["candles"]
        self.assertGreaterEqual(len(candles), 2)
        self.assertEqual(candles, data_1y["candles"])

        times = [c["time"] for c in candles]
        for t in times:
            self.assertRegex(t, r"^\d{4}-01-01$")
        self.assertEqual(times, sorted(set(times)))
        for c in candles:
            self.assertGreaterEqual(c["high"], c["open"])
            self.assertGreaterEqual(c["high"], c["close"])
            self.assertLessEqual(c["low"], c["open"])
            self.assertLessEqual(c["low"], c["close"])

    def test_engine_year_kline_merges_live_tick_and_technicals(self):
        with tempfile.TemporaryDirectory() as tmp:
            cfg = TerminalConfig(db_path=str(Path(tmp) / "year_test.db"))
            engine = MarketDataEngine(config=cfg, mode="live", speed=10.0)
            engine.store.save_bars(
                "300033.SZ",
                "D",
                [
                    {"time": "2023-03-10", "open": 100.0, "high": 115.0, "low": 95.0, "close": 110.0, "volume": 1000, "amount": 105000},
                    {"time": "2024-06-20", "open": 112.0, "high": 140.0, "low": 108.0, "close": 135.0, "volume": 2000, "amount": 250000},
                    {"time": "2025-11-12", "open": 136.0, "high": 180.0, "low": 130.0, "close": 175.0, "volume": 3000, "amount": 480000},
                    {"time": "2026-02-05", "open": 176.0, "high": 210.0, "low": 170.0, "close": 205.0, "volume": 4000, "amount": 780000},
                ],
            )
            engine.bars_cache.pop(("300033.SZ", "D"), None)

            # Inject a live tick in 2026 that pushes the 2026 yearly high to 388.8
            st = engine.analytics.ensure_symbol("300033.SZ", "同花顺")
            st.last_tick = Tick(
                code="300033.SZ",
                name="同花顺",
                trade_date="2026-12-08",
                ts="2026-12-08 14:30:00",
                ts_epoch=1796711400.0,
                pre_close=205.0,
                open=210.0,
                high=388.8,
                low=208.0,
                latest=380.0,
                volume=5000.0,
                amount=1500000.0,
            )

            data = engine.get_chart_data("300033.SZ", "Y")
            candles = data["candles"]
            self.assertEqual(
                [c["time"] for c in candles],
                ["2023-01-01", "2024-01-01", "2025-01-01", "2026-01-01"],
            )
            last_bar = candles[-1]
            self.assertAlmostEqual(last_bar["open"], 176.0)
            self.assertAlmostEqual(last_bar["high"], 388.8)
            self.assertAlmostEqual(last_bar["close"], 380.0)
            self.assertAlmostEqual(last_bar["volume"], 9000.0)

            tech = engine.get_technicals("300033.SZ", "Y")
            tech_1y = engine.get_technicals("300033.SZ", "1Y")
            self.assertIn("gauges", tech)
            self.assertIn("summary", tech["gauges"])
            self.assertIn("gauges", tech_1y)


class TestReplayModalModule(unittest.TestCase):
    def test_static_assets_exist_and_conform_to_design(self):
        js_path = STATIC_DIR / "replay_modal.js"
        css_path = STATIC_DIR / "replay_modal.css"
        self.assertTrue(js_path.exists(), "replay_modal.js must exist")
        self.assertTrue(css_path.exists(), "replay_modal.css must exist")

        js_src = js_path.read_text(encoding="utf-8")
        css_src = css_path.read_text(encoding="utf-8")

        # Must NOT contain standalone multi-view buttons
        for forbidden in ("分屏多视图", "多视图标签", "多视图回放"):
            self.assertNotIn(forbidden, js_src)

        # Must define floating popup positioning and light theme support
        self.assertIn("#replay-popup-modal", css_src)
        self.assertIn("position: fixed", css_src)
        self.assertIn("z-index: 220", css_src)
        self.assertIn("body.tv-light", css_src)

    @unittest.skipUnless(JSC_BIN.exists(), "JavaScriptCore (jsc) not available on this platform")
    def test_qt_replay_modal_js_contract_and_sync_rules(self):
        js_path = STATIC_DIR / "replay_modal.js"
        harness = f"""
        const fsPath = {json.dumps(str(js_path))};

        // Minimal DOM mock for lifecycle testing
        class MockEl {{
          constructor(tag) {{
            this.tagName = tag.toUpperCase();
            this.id = "";
            this._classes = new Set();
            this.dataset = {{}};
            this.style = {{}};
            this.attrs = {{}};
            this.children = [];
            this.parent = null;
            this.textContent = "";
            this.title = "";
            this.offsetWidth = 520;
            this.offsetHeight = 84;
            this._listeners = {{}};
            this.classList = {{
              add: (...cs) => cs.forEach((c) => this._classes.add(c)),
              remove: (...cs) => cs.forEach((c) => this._classes.delete(c)),
              toggle: (c, force) => {{
                if (force === undefined) {{
                  if (this._classes.has(c)) this._classes.delete(c);
                  else this._classes.add(c);
                }} else if (force) this._classes.add(c);
                else this._classes.delete(c);
              }},
              contains: (c) => this._classes.has(c),
            }};
          }}
          get className() {{ return Array.from(this._classes).join(" "); }}
          set className(v) {{
            this._classes = new Set(String(v || "").split(/\\s+/).filter(Boolean));
          }}
          appendChild(ch) {{ ch.parent = this; this.children.push(ch); return ch; }}
          remove() {{
            if (this.parent) {{
              this.parent.children = this.parent.children.filter((x) => x !== this);
            }}
          }}
          setAttribute(k, v) {{ this.attrs[k] = String(v); }}
          getAttribute(k) {{ return this.attrs[k]; }}
          addEventListener(ev, fn) {{
            (this._listeners[ev] = this._listeners[ev] || []).push(fn);
          }}
          dispatch(ev, payload) {{
            (this._listeners[ev] || []).forEach((fn) => fn(payload || {{ stopPropagation() {{}}, preventDefault() {{}} }}));
          }}
          getBoundingClientRect() {{ return {{ left: 100, top: 600, width: 200, height: 18 }}; }}
          closest() {{ return null; }}
          setPointerCapture() {{}}
          hasPointerCapture() {{ return false; }}
          releasePointerCapture() {{}}
          findAll(pred, out = []) {{
            if (pred(this)) out.push(this);
            for (const c of this.children) c.findAll(pred, out);
            return out;
          }}
        }}

        const body = new MockEl("body");
        const winListeners = {{}};
        globalThis.innerWidth = 1440;
        globalThis.innerHeight = 900;
        globalThis.addEventListener = (ev, fn) => {{
          (winListeners[ev] = winListeners[ev] || []).push(fn);
        }};
        globalThis.document = {{
          body,
          createElement: (tag) => new MockEl(tag),
          getElementById: (id) => body.findAll((el) => el.id === id)[0] || null,
        }};
        globalThis.window = globalThis;

        load(fsPath);
        const M = window.QTReplayModal;

        function assertEq(actual, expected, msg) {{
          const a = JSON.stringify(actual);
          const e = JSON.stringify(expected);
          if (a !== e) throw new Error((msg || "assertEq failed") + ": actual=" + a + " expected=" + e);
        }}

        // 1. normalizeTf
        assertEq(M.normalizeTf("1D"), "D", "1D");
        assertEq(M.normalizeTf("1W"), "W", "1W");
        assertEq(M.normalizeTf("1M"), "M", "1M");
        assertEq(M.normalizeTf("1Y"), "Y", "1Y");
        assertEq(M.normalizeTf("1h"), "60m", "1h");
        assertEq(M.normalizeTf("1m"), "1m", "1m must not become M");
        assertEq(M.normalizeTf("15m"), "15m", "15m");
        assertEq(M.normalizeTf("Y"), "Y", "Y");

        // 2. tfLabel
        assertEq(M.tfLabel("1m"), "分时");
        assertEq(M.tfLabel("5m"), "5分");
        assertEq(M.tfLabel("15m"), "15分");
        assertEq(M.tfLabel("30m"), "30分");
        assertEq(M.tfLabel("60m"), "1时");
        assertEq(M.tfLabel("1h"), "1时");
        assertEq(M.tfLabel("D"), "日线");
        assertEq(M.tfLabel("W"), "周线");
        assertEq(M.tfLabel("M"), "月线");
        assertEq(M.tfLabel("Y"), "年线");
        assertEq(M.tfLabel("1Y"), "年线");

        // 3. speedToIntervalMs
        assertEq(M.speedToIntervalMs(1), 1000);
        assertEq(M.speedToIntervalMs(2), 550);
        assertEq(M.speedToIntervalMs(5), 260);
        assertEq(M.speedToIntervalMs(10), 150);
        assertEq(M.speedToIntervalMs(30), 75);
        assertEq(M.speedToIntervalMs(60), 45);
        assertEq(M.speedToIntervalMs(0), 22);

        // 4. getChartTimeBounds & isTimeInChartRange
        const chartM1 = {{
          code: "300033.SZ",
          timeframe: "M",
          fullCandles: [
            {{ time: "2023-01-01", raw_time: "2023-01-01" }},
            {{ time: "2024-06-01", raw_time: "2024-06-01" }},
            {{ time: "2026-12-01", raw_time: "2026-12-01" }},
          ],
          rawCandles: [],
          cutIndex: 1,
        }};
        const chartM2 = {{
          code: "600519.SH",
          timeframe: "1M",
          fullCandles: [
            {{ time: "2023-01-01", raw_time: "2023-01-01" }},
            {{ time: "2026-12-01", raw_time: "2026-12-01" }},
          ],
          rawCandles: [],
        }};
        const chartMShort = {{
          code: "688981.SH",
          timeframe: "M",
          fullCandles: [
            {{ time: "2025-06-01", raw_time: "2025-06-01" }},
            {{ time: "2026-12-01", raw_time: "2026-12-01" }},
          ],
          rawCandles: [],
        }};
        const chartY1 = {{
          code: "000001.SH",
          timeframe: "Y",
          fullCandles: [
            {{ time: "2021-01-01", raw_time: "2021-01-01" }},
            {{ time: "2026-01-01", raw_time: "2026-01-01" }},
          ],
          rawCandles: [],
        }};
        const chartY2 = {{
          code: "399001.SZ",
          timeframe: "1Y",
          fullCandles: [
            {{ time: "2020-01-01", raw_time: "2020-01-01" }},
            {{ time: "2026-01-01", raw_time: "2026-01-01" }},
          ],
          rawCandles: [],
        }};
        const chartIntraday = {{
          code: "300033.SZ",
          timeframe: "15m",
          fullCandles: [
            {{ time: 1796376900, raw_time: "2026-12-04 09:45" }},
            {{ time: 1796395800, raw_time: "2026-12-04 15:00" }},
          ],
        }};
        const emptyChart = {{ code: "EMPTY", timeframe: "D", fullCandles: [], rawCandles: [] }};

        assertEq(M.getChartTimeBounds(emptyChart), null, "empty bounds");
        assertEq(M.getChartTimeBounds(chartM1), {{ first: "2023-01-01", last: "2026-12-01" }}, "M bounds");
        assertEq(M.getChartTimeBounds(chartIntraday), {{ first: "2026-12-04 09:45", last: "2026-12-04 15:00" }}, "intraday bounds");

        // Granularity checks: M compares YYYY-MM, Y compares YYYY, intraday prefix-matches
        assertEq(M.isTimeInChartRange(chartM1, "2024-06-18"), true, "M within range");
        assertEq(M.isTimeInChartRange(chartM1, "2022-12-31"), false, "M before range");
        assertEq(M.isTimeInChartRange(chartY1, "2024-09-12"), true, "Y within range");
        assertEq(M.isTimeInChartRange(chartY1, "2020-12-31"), false, "Y before range");
        assertEq(M.isTimeInChartRange(chartIntraday, "2026-12-04 10:30:00"), true, "intraday within");
        assertEq(M.isTimeInChartRange(chartIntraday, "2026-12-04 09:30:00"), false, "intraday before");

        // 5. getCompatibleCharts CRITICAL RULES
        // Rule A: 2 Monthly + 1 Yearly -> Monthly syncs ONLY with Monthly, skips Yearly (different_tf)
        const resMixed = M.getCompatibleCharts(chartM1, [chartM1, chartM2, chartY1], "2024-06-01");
        assertEq(resMixed.sourceTf, "M");
        assertEq(resMixed.tfLabel, "月线");
        assertEq(resMixed.compatible.length, 2, "M1 + M2 compatible");
        assertEq(resMixed.incompatible.length, 1, "Y1 incompatible");
        assertEq(resMixed.incompatible[0].reason, "different_tf");
        assertEq(resMixed.incompatible[0].tfLabel, "年线");

        // Rule B: Yearly + Monthly -> NEVER sync across Y and M!
        const resYM = M.getCompatibleCharts(chartY1, [chartY1, chartM1, chartY2], "2024-01-01");
        assertEq(resYM.sourceTf, "Y");
        assertEq(resYM.tfLabel, "年线");
        assertEq(resYM.compatible.length, 2, "Y1 + Y2(1Y) compatible");
        assertEq(resYM.incompatible.length, 1, "M1 skipped");
        assertEq(resYM.incompatible[0].reason, "different_tf");
        assertEq(resYM.incompatible[0].tfLabel, "月线");

        // Rule C: Same timeframe (Monthly) but cutTime outside sibling's range -> out_of_range
        const resRange = M.getCompatibleCharts(chartM1, [chartM1, chartM2, chartMShort], "2024-06-01");
        assertEq(resRange.compatible.length, 2, "M1 + M2 in range");
        assertEq(resRange.incompatible.length, 1, "MShort out of range");
        assertEq(resRange.incompatible[0].reason, "out_of_range");
        assertEq(resRange.incompatible[0].tfLabel, "月线");

        // 6. Floating Popup Lifecycle & Multi-View Badge DOM Check
        assertEq(M.isOpen(), false, "initially closed");
        const calls = [];
        const modal = M.open({{
          getState: () => ({{
            allCharts: [chartM1, chartM2, chartY1],
            sourceChart: chartM1,
            isBarCut: true,
            isArming: false,
            isServerReplay: false,
            isPlaying: false,
            speed: 5,
            cutTime: "2024-06-01",
            cutIndex: 1,
            totalBars: 3,
          }}),
          onArmCut: () => calls.push("arm"),
          onTogglePlay: () => calls.push("play"),
          onStep: () => calls.push("step"),
          onSetSpeed: (s) => calls.push("spd:" + s),
          onSeekPct: (f) => calls.push("pct:" + f.toFixed(2)),
          onExitReplay: () => calls.push("exit"),
          onClose: (opts) => calls.push("close:" + (opts && opts.reason)),
        }});

        assertEq(M.isOpen(), true, "open after open()");
        assertEq(modal.id, "replay-popup-modal");
        assertEq(modal.classList.contains("hidden"), false);

        const syncBadge = modal.findAll((el) => el.className === "qt-rp-sync-badge")[0];
        const syncSkip = modal.findAll((el) => el.className === "qt-rp-sync-skip")[0];
        const statusPill = modal.findAll((el) => el.className === "qt-rp-status")[0];
        assertEq(statusPill.textContent, "✂️ K线回放中 · 2024-06-01", "status pill");
        assertEq(syncBadge.textContent, "🔗 已识别多视图 · 自动同步 2/3 个同周期(月线)", "sync badge");
        assertEq(syncSkip.textContent, "跳过: 年线(不同周期)", "skip note");

        // Trigger button callbacks
        modal.findAll((el) => el.dataset.rpAct === "arm")[0].dispatch("click");
        modal.findAll((el) => el.dataset.rpAct === "play")[0].dispatch("click");
        modal.findAll((el) => el.dataset.rpAct === "step")[0].dispatch("click");
        modal.findAll((el) => el.dataset.rpSpeed === "30")[0].dispatch("click");
        modal.findAll((el) => el.dataset.rpAct === "exit")[0].dispatch("click");
        assertEq(calls, ["arm", "play", "step", "spd:30", "exit"], "callbacks");

        // Scrubber click/drag seeks fraction 0..1 (track left=100, width=200 => clientX=200 => 0.50)
        const trackEl = modal.findAll((el) => el.classList.contains("qt-rp-track"))[0];
        trackEl.dispatch("pointerdown", {{
          button: 0,
          pointerType: "mouse",
          pointerId: 1,
          clientX: 200,
          preventDefault() {{}},
        }});
        trackEl.dispatch("pointerup", {{ pointerId: 1 }});
        assertEq(calls[calls.length - 1], "pct:0.50", "scrubber fraction");

        // Switch to server intraday tick replay + single chart -> sync badge hidden, quick-seeks shown
        const seekCalls = [];
        M.refresh({{
          getState: () => ({{
            allCharts: [chartIntraday],
            sourceChart: chartIntraday,
            isBarCut: false,
            isArming: false,
            isServerReplay: true,
            isPlaying: true,
            speed: 10,
            clock: "2026-12-04 10:15:00",
            progressPct: 42,
          }}),
          onSeekTime: (t) => seekCalls.push(t),
        }});
        const syncWrap = modal.findAll((el) => el.classList.contains("qt-rp-sync-wrap"))[0];
        const seekGroup = modal.findAll((el) => el.classList.contains("qt-rp-seek-group"))[0];
        assertEq(syncWrap.classList.contains("hidden"), true, "sync badge hidden for single chart");
        assertEq(seekGroup.classList.contains("hidden"), false, "intraday seeks visible in server replay");
        assertEq(statusPill.textContent, "⏪ 逐笔回放 · 10:15:00", "server replay status");
        modal.findAll((el) => el.dataset.rpSeek === "10:30:00")[0].dispatch("click");
        assertEq(seekCalls, ["10:30:00"], "onSeekTime called");

        // Cut-arming state
        M.refresh({{
          getState: () => ({{
            allCharts: [chartM1],
            sourceChart: chartM1,
            isBarCut: false,
            isArming: true,
            isServerReplay: false,
            isPlaying: false,
            speed: 10,
          }}),
        }});
        assertEq(statusPill.textContent, "✂️ 请点击图上K线选择回放起点", "arming status");
        assertEq(modal.findAll((el) => el.dataset.rpAct === "arm")[0].classList.contains("armed"), true, "arm btn highlighted");

        // Escape closes popup smoothly
        (winListeners["keydown"] || []).forEach((fn) => fn({{ key: "Escape", target: {{ tagName: "BODY" }} }}));
        assertEq(M.isOpen(), false, "closed on Escape");
        assertEq(modal.classList.contains("hidden"), true, "hidden class set");
        assertEq(calls[calls.length - 1], "close:escape", "onClose fired with escape reason");

        // Idempotent close
        M.close({{ reason: "duplicate" }});
        assertEq(calls[calls.length - 1], "close:escape", "onClose not fired twice");

        print("JS_TESTS_PASS");
        """
        proc = subprocess.run(
            [str(JSC_BIN), "-e", harness],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        self.assertEqual(
            proc.returncode,
            0,
            f"jsc failed (rc={proc.returncode}):\nSTDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}",
        )
        self.assertIn("JS_TESTS_PASS", proc.stdout)


if __name__ == "__main__":
    unittest.main()
