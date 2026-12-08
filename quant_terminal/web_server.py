"""Zero-dependency HTTP + Server-Sent Events (SSE) server for TradingView-grade iFinD Quant Terminal."""

from __future__ import annotations

import gzip
import json
import mimetypes
import threading
import time
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from .custom_alerts import detect_rule_conflicts
from .engine import MarketDataEngine
from .ocr_service import recognize_portfolio_screenshot

STATIC_DIR = Path(__file__).resolve().parent / "static"


class QuantHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, server_address: tuple[str, int], engine: MarketDataEngine, access_token: str = ""):
        self.engine = engine
        self.access_token = access_token.strip()
        super().__init__(server_address, QuantRequestHandler)


class QuantRequestHandler(BaseHTTPRequestHandler):
    server: QuantHTTPServer

    def log_message(self, format: str, *args: Any) -> None:
        pass

    def _check_auth(self, parsed) -> tuple[bool, bool]:
        token = self.server.access_token
        if not token:
            return True, False
        qs = parse_qs(parsed.query)
        if qs.get("token", [""])[0] == token:
            return True, True
        if self.headers.get("X-Access-Token", "") == token:
            return True, False
        cookie_hdr = self.headers.get("Cookie", "")
        if cookie_hdr:
            c = SimpleCookie()
            c.load(cookie_hdr)
            if "qt_token" in c and c["qt_token"].value == token:
                return True, False
        return False, False

    def _accepts_gzip(self) -> bool:
        return "gzip" in (self.headers.get("Accept-Encoding") or "").lower()

    def _send_json(self, obj: Any, status: int = 200, set_cookie: bool = False) -> None:
        body = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        use_gz = len(body) > 1024 and self._accepts_gzip()
        if use_gz:
            body = gzip.compress(body, compresslevel=5)
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        if use_gz:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if set_cookie and self.server.access_token:
            self.send_header(
                "Set-Cookie",
                f"qt_token={self.server.access_token}; Path=/; Max-Age=2592000; SameSite=Lax",
            )
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    @staticmethod
    def _etag_matches(if_none_match: str, etag: str) -> bool:
        if not if_none_match:
            return False
        target = etag[2:] if etag.startswith("W/") else etag
        for raw_tag in if_none_match.split(","):
            tag = raw_tag.strip()
            if not tag:
                continue
            if tag == "*":
                return True
            norm = tag[2:] if tag.startswith("W/") else tag
            if norm == target:
                return True
        return False

    def _send_file(self, path: Path, set_cookie: bool = False) -> None:
        try:
            st = path.stat()
        except OSError:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        if not path.is_file():
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        etag = f'W/"{st.st_mtime_ns:x}-{st.st_size:x}"'
        cache_ctrl = "public, max-age=86400" if path.suffix.lower() in (".mp3", ".ogg", ".wav") else "no-cache"
        need_cookie = bool(set_cookie and self.server.access_token)
        if not need_cookie and self._etag_matches(self.headers.get("If-None-Match", ""), etag):
            self.send_response(HTTPStatus.NOT_MODIFIED)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", cache_ctrl)
            self.send_header("Vary", "Accept-Encoding")
            self.end_headers()
            return
        data = path.read_bytes()
        ctype, _ = mimetypes.guess_type(str(path))
        if path.suffix.lower() == ".mp3":
            ctype = "audio/mpeg"
        elif not ctype:
            ctype = "application/octet-stream"
        compressible = ctype.startswith("text/") or ctype in ("application/javascript", "application/json")
        if compressible:
            ctype = f"{ctype}; charset=utf-8"
        use_gz = compressible and len(data) > 1024 and self._accepts_gzip()
        if use_gz:
            data = gzip.compress(data, compresslevel=5)
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        if use_gz:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("ETag", etag)
        self.send_header("Cache-Control", cache_ctrl)
        if need_cookie:
            self.send_header(
                "Set-Cookie",
                f"qt_token={self.server.access_token}; Path=/; Max-Age=2592000; SameSite=Lax",
            )
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def do_HEAD(self) -> None:
        self.do_GET()

    def _send_login_page(self) -> None:
        html = """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>访问验证 - iFinD Supercharts</title>
<style>
body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#000;color:#d1d4dc;font-family:system-ui,-apple-system,sans-serif;}
.box{background:#131722;border:1px solid #2a2e39;border-radius:12px;padding:28px 32px;width:340px;box-shadow:0 12px 32px rgba(0,0,0,.65);}
h2{margin:0 0 8px;font-size:18px;color:#fff;} p{margin:0 0 18px;font-size:13px;color:#787b86;}
input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid #363a45;background:#0a0c10;color:#fff;font-size:14px;outline:none;}
button{margin-top:14px;width:100%;padding:10px;border:0;border-radius:8px;background:#2962ff;color:#fff;font-size:14px;font-weight:600;cursor:pointer;}
button:hover{background:#1e53e5;}
</style></head><body><div class="box"><h2>iFinD 量化超级终端</h2><p>首次访问请输入访问口令（验证后浏览器自动记住30天）</p>
<form method="get"><input name="token" type="password" placeholder="输入访问口令" autofocus required>
<button type="submit">进入终端</button></form></div></body></html>"""
        body = html.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8", errors="replace"))

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)

        if path.startswith("/static/"):
            rel = path[len("/static/"):]
            target = (STATIC_DIR / rel).resolve()
            if str(target).startswith(str(STATIC_DIR.resolve())):
                self._send_file(target)
                return
            self.send_error(HTTPStatus.NOT_FOUND)
            return

        authed, set_cookie = self._check_auth(parsed)
        if not authed:
            if path.startswith("/api/"):
                self._send_json({"error": "Unauthorized"}, status=401)
            else:
                self._send_login_page()
            return

        eng = self.server.engine

        if path in ("/", "/focus", "/pro"):
            self._send_file(STATIC_DIR / "index.html", set_cookie=set_cookie)
            return

        if path == "/api/state":
            code = qs.get("code", [None])[0]
            self._send_json(eng.snapshot(code=code), set_cookie=set_cookie)
            return

        if path == "/api/search":
            q = qs.get("q", [""])[0]
            lim = int(qs.get("limit", ["30"])[0] or 30)
            self._send_json({"results": eng.search_symbols(q, limit=min(100, max(5, lim)))})
            return

        if path == "/api/watchlist":
            self._send_json({"groups": eng.get_watchlist_groups()})
            return

        if path == "/api/chart":
            code = qs.get("code", [eng.selected_code])[0]
            tf = qs.get("tf", ["D"])[0]
            lim = int(qs.get("limit", ["400"])[0] or 400)
            self._send_json(eng.get_chart_data(code, tf, limit=lim))
            return

        if path == "/api/symbol/overview":
            code = qs.get("code", [eng.selected_code])[0]
            self._send_json(eng.get_symbol_overview(code))
            return

        if path == "/api/symbol":
            code = qs.get("code", [eng.selected_code])[0]
            self._send_json(eng.get_symbol_detail(code))
            return

        if path == "/api/financials":
            code = qs.get("code", [eng.selected_code])[0]
            self._send_json(eng.get_financials(code))
            return

        if path == "/api/seasonality":
            code = qs.get("code", [eng.selected_code])[0]
            self._send_json(eng.get_seasonality(code))
            return

        if path == "/api/technicals":
            code = qs.get("code", [eng.selected_code])[0]
            tf = qs.get("tf", ["1D"])[0]
            self._send_json(eng.get_technicals(code, timeframe=tf))
            return

        if path == "/api/bonds":
            code = qs.get("code", [eng.selected_code])[0]
            self._send_json(eng.get_bonds(code))
            return

        if path == "/api/options":
            code = qs.get("code", [eng.selected_code])[0]
            self._send_json(eng.get_options(code))
            return

        if path == "/api/screener":
            self._send_json(
                eng.get_screener(
                    query=qs.get("q", [""])[0],
                    industry=qs.get("industry", ["ALL"])[0],
                    cap_filter=qs.get("cap", ["ALL"])[0],
                    pct_filter=qs.get("pct", ["ALL"])[0],
                    sort_by=qs.get("sort", ["cap"])[0],
                    sort_dir=qs.get("dir", ["desc"])[0],
                    limit=int(qs.get("limit", ["180"])[0] or 180),
                )
            )
            return

        if path == "/api/heatmap":
            board = qs.get("board", [""])[0]
            kind = qs.get("kind", ["stock"])[0]
            self._send_json(eng.get_heatmap(board=board, kind=kind))
            return

        if path == "/api/calendar":
            wk = int(qs.get("week", ["0"])[0] or 0)
            self._send_json(eng.get_calendar(week_offset=wk))
            return

        if path == "/api/yield-curve":
            self._send_json(eng.get_yield_curves())
            return

        if path == "/api/global-radar":
            self._send_json(eng.get_global_radar())
            return

        if path == "/api/sector-rotation":
            self._send_json(eng.get_sector_rotation())
            return

        if path == "/api/portfolio":
            self._send_json(eng.get_portfolio_summary())
            return

        if path == "/api/custom-alerts":
            self._send_json({"rules": eng.custom_alerts.list_rules()})
            return

        if path == "/api/alert-targets":
            self._send_json(eng.get_alert_targets_catalog())
            return

        if path == "/api/ai/pool":
            self._send_json(eng.oauth_pool.pool_summary())
            return

        if path == "/api/stream":
            code = qs.get("code", [None])[0]
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self.send_header("X-Accel-Buffering", "no")
            self.end_headers()
            stop_ev = getattr(eng, "_stop_event", None)

            def _stream_sig() -> tuple[Any, ...]:
                return (
                    getattr(eng, "mode", ""),
                    getattr(eng, "trade_date", ""),
                    getattr(eng, "market_clock", ""),
                    getattr(eng, "selected_code", ""),
                    getattr(eng, "total_ticks", 0),
                    getattr(eng, "feed_status", ""),
                    getattr(eng, "is_paused", False),
                    getattr(eng, "last_error", ""),
                )

            try:
                while True:
                    if stop_ev is not None and stop_ev.is_set():
                        return
                    sig_before = _stream_sig()
                    snap = eng.snapshot(code=code)
                    payload = f"data: {json.dumps(snap, ensure_ascii=False, separators=(',', ':'))}\n\n"
                    self.wfile.write(payload.encode("utf-8"))
                    self.wfile.flush()
                    if snap.get("mode") == "replay":
                        time.sleep(0.4)
                    else:
                        deadline = time.monotonic() + 1.0
                        while True:
                            if stop_ev is not None and stop_ev.is_set():
                                return
                            if _stream_sig() != sig_before:
                                break
                            remaining = deadline - time.monotonic()
                            if remaining <= 0:
                                break
                            time.sleep(min(0.2, remaining))
            except (BrokenPipeError, ConnectionResetError, OSError):
                return

        self.send_error(HTTPStatus.NOT_FOUND)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        authed, _ = self._check_auth(parsed)
        if not authed:
            self._send_json({"error": "Unauthorized"}, status=401)
            return

        path = parsed.path
        try:
            body = self._read_json_body()
        except Exception as e:
            self._send_json({"error": f"Invalid JSON: {e}"}, status=400)
            return

        eng = self.server.engine

        if path == "/api/control":
            action = body.get("action", "")
            if action == "toggle_pause":
                paused = eng.toggle_pause()
                self._send_json({"ok": True, "paused": paused})
                return
            if action == "pause":
                eng.pause()
                self._send_json({"ok": True, "paused": True})
                return
            if action == "resume":
                eng.resume()
                self._send_json({"ok": True, "paused": False})
                return
            if action == "set_speed":
                eng.set_speed(float(body.get("speed", 10.0)))
                self._send_json({"ok": True, "speed": eng.speed})
                return
            if action == "seek":
                eng.seek(str(body.get("time", "09:30:00")))
                self._send_json({"ok": True})
                return
            if action == "seek_pct":
                eng.seek_pct(float(body.get("pct", 0.0)))
                self._send_json({"ok": True})
                return
            if action == "step":
                eng.step_replay(int(body.get("frames", 5)))
                self._send_json({"ok": True, "paused": eng.is_paused})
                return
            if action == "select":
                eng.select_symbol(str(body.get("code", "")))
                self._send_json({"ok": True, "selected_code": eng.selected_code})
                return
            self._send_json({"error": f"Unknown action: {action}"}, status=400)
            return

        if path == "/api/watchlist":
            act = str(body.get("action", "add"))
            code = str(body.get("code", "")).strip().upper()
            if not code:
                self._send_json({"ok": False, "error": "Missing code"}, status=400)
                return
            if act == "remove":
                ok = eng.remove_from_watchlist(code)
                self._send_json({"ok": ok, "groups": eng.get_watchlist_groups()})
                return
            grp = str(body.get("group", ""))
            saved = eng.add_to_watchlist(code, group_key=grp)
            self._send_json({"ok": True, "item": saved, "groups": eng.get_watchlist_groups()})
            return

        if path == "/api/portfolio":
            act = str(body.get("action", "upsert"))
            if act == "batch_sync":
                items = body.get("items") if isinstance(body.get("items"), list) else []
                sync_mode = "replace" if str(body.get("mode", "merge")) == "replace" else "merge"
                normalized = []
                for it in items:
                    if not isinstance(it, dict):
                        continue
                    c = str(it.get("code") or "").strip().upper()
                    if not c:
                        continue
                    sh = float(it.get("shares") or 0.0)
                    cost = float(it.get("avg_cost") or 0.0)
                    if sh <= 0:
                        continue
                    nm = str(it.get("name") or eng.names.get(c, c))
                    normalized.append({
                        "code": c,
                        "name": nm,
                        "shares": sh,
                        "avg_cost": cost,
                        "note": str(it.get("note") or "截图识别同步"),
                    })
                stats = eng.store.sync_portfolio_positions(normalized, mode=sync_mode)
                self._send_json({"ok": True, "stats": stats, "portfolio": eng.get_portfolio_summary()})
                return
            code = str(body.get("code", "")).strip().upper()
            if not code:
                self._send_json({"ok": False, "error": "Missing code"}, status=400)
                return
            if act == "delete":
                eng.store.delete_position(code)
            else:
                nm = str(body.get("name") or eng.names.get(code, code))
                sh = float(body.get("shares") or 100.0)
                cost = float(body.get("avg_cost") or 10.0)
                note = str(body.get("note", ""))
                eng.store.upsert_position(code, nm, sh, cost, note)
            self._send_json({"ok": True, "portfolio": eng.get_portfolio_summary()})
            return

        if path == "/api/portfolio/import-screenshot":
            img_data = str(body.get("image_data") or "").strip()
            engine_pref = str(body.get("engine") or "auto").strip().lower()
            if not img_data:
                self._send_json({"ok": False, "error": "请上传或粘贴持仓截图"}, status=400)
                return
            try:
                res = recognize_portfolio_screenshot(
                    img_data,
                    universe_map=eng.universe_map,
                    names_map=eng.names,
                    existing_positions=eng.store.load_portfolio(),
                    llm_assistant=eng.llm,
                    engine_pref=engine_pref,
                )
                self._send_json({"ok": True, **res})
            except Exception as e:
                self._send_json({"ok": False, "error": str(e)}, status=400)
            return

        if path == "/api/backtest":
            code = str(body.get("code") or eng.selected_code)
            tf = str(body.get("tf") or "D")
            sid = str(body.get("strategy_id") or "supertrend")
            script = str(body.get("script") or "")
            res = eng.run_quant_backtest(code=code, timeframe=tf, strategy_id=sid, script_code=script)
            self._send_json({"ok": True, "result": res})
            return

        if path == "/api/alerts/ack":
            aid = body.get("id")
            cnt = eng.ack_alert(int(aid) if aid is not None else None)
            self._send_json({"ok": True, "acked": cnt})
            return

        if path == "/api/custom-alerts":
            try:
                code = str(body.get("code") or eng.selected_code).strip().upper()
                rule = eng.custom_alerts.upsert(body, default_name=eng.names.get(code, code))
                self._send_json({"ok": True, "rule": rule, "rules": eng.custom_alerts.list_rules()})
            except ValueError as e:
                self._send_json({"ok": False, "error": str(e)}, status=400)
            return

        if path == "/api/custom-alerts/toggle":
            rid = int(body.get("id") or 0)
            enabled = bool(body.get("enabled", True))
            updated = eng.custom_alerts.toggle_enabled(rid, enabled)
            self._send_json({"ok": updated is not None, "rule": updated, "rules": eng.custom_alerts.list_rules()})
            return

        if path == "/api/custom-alerts/validate":
            try:
                rules = body.get("rules")
                if not isinstance(rules, list):
                    rules = eng.custom_alerts.list_rules()
                conflicts = detect_rule_conflicts(rules)
                self._send_json({"ok": True, "conflicts": conflicts})
            except Exception as e:
                self._send_json({"ok": False, "error": str(e)}, status=400)
            return

        if path == "/api/custom-alerts/test":
            try:
                clk = str(body.get("clock") or "")
                specs = body.get("specs")
                if isinstance(specs, list):
                    conflicts = detect_rule_conflicts(specs)
                    results = []
                    for idx, item in enumerate(specs):
                        if not isinstance(item, dict):
                            continue
                        rid = item.get("id", f"col_{idx}")
                        raw_spec = item.get("spec")
                        rname = str(
                            item.get("name")
                            or (raw_spec.get("name") if isinstance(raw_spec, dict) else "")
                            or f"规则 {idx + 1}"
                        )
                        enabled = bool(item.get("enabled", True))
                        if not enabled:
                            results.append({
                                "id": rid,
                                "name": rname,
                                "enabled": False,
                                "skipped": True,
                                "matched": False,
                            })
                            continue
                        if not isinstance(raw_spec, dict):
                            results.append({
                                "id": rid,
                                "name": rname,
                                "enabled": True,
                                "error": "缺少有效积木配置",
                                "matched": False,
                            })
                            continue
                        try:
                            res = eng.test_custom_alert_spec(raw_spec, clock_override=clk)
                            results.append({
                                "id": rid,
                                "name": rname,
                                "enabled": True,
                                **res,
                            })
                        except Exception as item_err:
                            results.append({
                                "id": rid,
                                "name": rname,
                                "enabled": True,
                                "error": str(item_err),
                                "matched": False,
                            })
                    self._send_json({"ok": True, "results": results, "conflicts": conflicts})
                    return
                spec = body.get("spec")
                res = eng.test_custom_alert_spec(spec, clock_override=clk)
                self._send_json({"ok": True, "result": res})
            except Exception as e:
                self._send_json({"ok": False, "error": str(e)}, status=400)
            return

        if path == "/api/custom-alerts/delete":
            rid = int(body.get("id") or 0)
            ok = eng.custom_alerts.delete(rid)
            self._send_json({"ok": ok, "rules": eng.custom_alerts.list_rules()})
            return

        if path == "/api/notes":
            code = str(body.get("code") or eng.selected_code)
            saved = eng.save_note(
                code=code,
                note=str(body.get("note", "")),
                target_price_high=float(body.get("target_price_high") or 0.0),
                target_price_low=float(body.get("target_price_low") or 0.0),
                watch_ma5=bool(body.get("watch_ma5", True)),
            )
            self._send_json({"ok": True, "note": saved})
            return

        if path == "/api/ai/analyze":
            code = str(body.get("code") or eng.selected_code)
            question = str(body.get("question", ""))
            result = eng.analyze_symbol_ai(code, question=question)
            self._send_json({"ok": True, "result": result})
            return

        if path == "/api/ai/segment":
            code = str(body.get("code") or eng.selected_code)
            tf = str(body.get("tf") or "D")
            start_t = str(body.get("start_time") or "")
            end_t = str(body.get("end_time") or "")
            bars_ov = body.get("bars") if isinstance(body.get("bars"), list) else None
            question = str(body.get("question") or "")
            result = eng.analyze_segment_ai(
                code=code,
                timeframe=tf,
                start_time=start_t,
                end_time=end_t,
                bars_override=bars_ov,
                question=question,
            )
            self._send_json({"ok": True, "result": result})
            return

        if path == "/api/ai/config":
            eng.llm.update_config(
                base_url=str(body.get("base_url", "")),
                api_key=str(body.get("api_key", "")),
                model=str(body.get("model", "")),
                provider_mode=body.get("provider_mode"),
                pool_strategy=body.get("pool_strategy"),
                pool_model=body.get("pool_model"),
                pinned_account_id=body.get("pinned_account_id"),
            )
            self._send_json({"ok": True, "llm": eng.llm.status(), "pool": eng.oauth_pool.pool_summary()})
            return

        if path == "/api/ai/oauth/start":
            kind = str(body.get("kind") or "pkce").strip().lower()
            label = str(body.get("label") or "")
            owner = str(body.get("owner") or "")
            try:
                if kind == "device":
                    session = eng.oauth_pool.start_device_login(label=label, owner=owner)
                else:
                    force_login = bool(body.get("force_login", True))
                    session = eng.oauth_pool.start_pkce_login(label=label, owner=owner, force_login=force_login)
                self._send_json({"ok": True, "session": session, "pool": eng.oauth_pool.pool_summary()})
            except Exception as e:
                self._send_json({"ok": False, "error": str(e)}, status=400)
            return

        if path == "/api/ai/oauth/callback":
            try:
                acct = eng.oauth_pool.complete_pkce_callback(
                    callback_url_or_code=str(body.get("callback_url") or body.get("code") or ""),
                    state_hint=str(body.get("state") or ""),
                    label=str(body.get("label") or ""),
                    owner=str(body.get("owner") or ""),
                )
                self._send_json({"ok": True, "account": acct, "pool": eng.oauth_pool.pool_summary(), "llm": eng.llm.status()})
            except Exception as e:
                self._send_json({"ok": False, "error": str(e)}, status=400)
            return

        if path == "/api/ai/oauth/import":
            try:
                acct = eng.oauth_pool.import_credentials(
                    raw_payload=str(body.get("payload") or ""),
                    label=str(body.get("label") or ""),
                    owner=str(body.get("owner") or ""),
                )
                self._send_json({"ok": True, "account": acct, "pool": eng.oauth_pool.pool_summary(), "llm": eng.llm.status()})
            except Exception as e:
                self._send_json({"ok": False, "error": str(e)}, status=400)
            return

        if path == "/api/ai/pool/account":
            act = str(body.get("action") or "update").strip()
            aid = str(body.get("id") or "").strip()
            try:
                if act == "delete":
                    ok = eng.oauth_pool.delete_account(aid)
                    self._send_json({"ok": ok, "pool": eng.oauth_pool.pool_summary(), "llm": eng.llm.status()})
                    return
                if act == "refresh_quota":
                    if aid in ("", "ALL"):
                        pool = eng.oauth_pool.refresh_all_quotas()
                    else:
                        eng.oauth_pool.refresh_account_quota(aid)
                        pool = eng.oauth_pool.pool_summary()
                    self._send_json({"ok": True, "pool": pool, "llm": eng.llm.status()})
                    return
                if act == "test":
                    t0 = time.perf_counter()
                    if aid and aid != "POOL":
                        reply = eng.oauth_pool._invoke_single_account(
                            acct_id=aid,
                            model=eng.oauth_pool.settings.get("pool_model", "gpt-5.2"),
                            instructions="你是量化终端连通性自检助手。",
                            prompt="请仅回复：连通正常",
                        )
                    else:
                        res = eng.oauth_pool.generate_with_pool(
                            instructions="你是量化终端连通性自检助手。",
                            prompt="请仅回复：连通正常",
                        )
                        reply = f"{res['content']} (由 {res['account']['label']} 响应)"
                    lat = round((time.perf_counter() - t0) * 1000, 1)
                    self._send_json({"ok": True, "reply": reply, "latency_ms": lat, "pool": eng.oauth_pool.pool_summary()})
                    return
                updated = eng.oauth_pool.update_account_meta(
                    acct_id=aid,
                    label=body.get("label"),
                    owner=body.get("owner"),
                    enabled=body.get("enabled"),
                    priority=body.get("priority"),
                    clear_cooldown=bool(body.get("clear_cooldown", False)),
                )
                self._send_json({"ok": True, "account": updated, "pool": eng.oauth_pool.pool_summary(), "llm": eng.llm.status()})
            except Exception as e:
                self._send_json({"ok": False, "error": str(e)}, status=400)
            return

        self.send_error(HTTPStatus.NOT_FOUND)


def start_web_server(
    engine: MarketDataEngine,
    host: str = "127.0.0.1",
    port: int = 8765,
    access_token: str = "",
) -> tuple[QuantHTTPServer, threading.Thread]:
    httpd = QuantHTTPServer((host, port), engine=engine, access_token=access_token)
    thread = threading.Thread(target=httpd.serve_forever, name="WebServer", daemon=True)
    thread.start()
    return httpd, thread
