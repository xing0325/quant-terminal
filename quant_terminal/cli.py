"""CLI entrypoint for Quant Terminal (fetch / replay / live / status)."""

from __future__ import annotations

import argparse
import os
import signal
import sys
import time

from .config import DEFAULT_CODES, SDK_BIN64_DIR, TerminalConfig, resolve_data_source
from .engine import MarketDataEngine
from .public_market_client import PublicMarketClient
from .storage import TickStore
from .ths_client import THSClient
from .web_server import start_web_server


def _ensure_sdk_ld_path() -> None:
    """Re-exec with LD_LIBRARY_PATH set when calling iFinD SDK commands directly."""
    sdk_str = str(SDK_BIN64_DIR)
    cur = os.environ.get("LD_LIBRARY_PATH", "")
    if sdk_str not in cur.split(":"):
        os.environ["LD_LIBRARY_PATH"] = f"{sdk_str}:{cur}" if cur else sdk_str
        os.execv(sys.executable, [sys.executable, "-m", "quant_terminal", *sys.argv[1:]])


def _source_display_label(source: str) -> str:
    if source == "ifind":
        return "同花顺 iFinD SDK"
    return "公开实时行情 (Tencent + Eastmoney · macOS/全平台免账号)"


def cmd_fetch(args: argparse.Namespace) -> int:
    codes = [c.strip() for c in args.codes.split(",") if c.strip()] if args.codes else list(DEFAULT_CODES)
    cfg = TerminalConfig.from_env(codes=codes, data_source=getattr(args, "source", None))
    resolved_source = resolve_data_source(cfg)
    if resolved_source == "ifind":
        _ensure_sdk_ld_path()

    store = TickStore(cfg.db_path)
    client = THSClient(cfg.username, cfg.password) if resolved_source == "ifind" else PublicMarketClient()
    print(f"[fetch] 数据通道 : {_source_display_label(resolved_source)}")

    with client as cli:
        td = args.date or cli.get_latest_trading_day()
        print(f"[fetch] 目标交易日: {td} | 标的数: {len(codes)}")
        names = cli.fetch_names(codes)
        limits = cli.fetch_limits(codes)
        store.upsert_symbols(names, limits)

        total_ticks = 0
        for code in codes:
            try:
                ticks, ms = cli.fetch_intraday_snapshots(
                    code, td, args.start, args.end, name=names.get(code), limits=limits.get(code, (0.0, 0.0))
                )
                saved = store.save_ticks(ticks)
                total_ticks += saved
                print(f"  ✓ {code} ({names.get(code)}): {saved} ticks ({ms:.0f}ms)")
            except Exception as e:
                print(f"  ! {code} ticks 跳过: {e}")

        print("[fetch] 同步5年日K与多周期分钟K线 (5m/15m/60m)...")
        daily_map = cli.fetch_daily_bars(codes, td, lookback_days=1850)
        for c, bars in daily_map.items():
            if bars:
                store.save_bars(c, "D", bars)
        for iv, tf in ((5, "5m"), (15, "15m"), (60, "60m")):
            for c in codes:
                mb = cli.fetch_minute_bars(c, iv, td, lookback_days=16)
                if mb:
                    store.save_bars(c, tf, mb)

        print("[fetch] 同步基本面、全市场/板块热图、场内ETF热图、IPO日历与官方公告...")
        funda = cli.fetch_fundamentals(codes, td)
        if funda:
            existing_funda = store.load_all_fundamentals()
            merged_funda = {}
            for c, fd in funda.items():
                prev = dict(existing_funda.get(c, {}))
                merged = dict(prev)
                for k, v in fd.items():
                    if k == "roe_ttm" and prev.get("roe_ttm") not in (None, "", 0, 0.0) and resolved_source == "public":
                        continue
                    if v not in (None, "", 0, 0.0, [], "--"):
                        merged[k] = v
                    elif k not in merged:
                        merged[k] = v
                merged["trade_date"] = td
                merged_funda[c] = merged
            store.save_fundamentals(td, merged_funda)

        sent = cli.fetch_market_sentiment(td)
        if sent and sent.get("sectors"):
            store.save_market_sentiment(td, sent)
        hm = cli.fetch_heatmap_snapshot(td)
        if hm and hm.get("groups"):
            store.save_heatmap_snapshot(td, hm)
        etf_hm = cli.fetch_etf_heatmap_ifind(td)
        if etf_hm and etf_hm.get("groups"):
            store.save_hub_cache("etf_heatmap", etf_hm)
        ipos = cli.fetch_ipo_calendar_ifind()
        if ipos:
            store.save_hub_cache("ipo_calendar", ipos)
        anns = cli.fetch_announcements(codes, td, lookback_days=60)
        if anns:
            store.save_announcements(anns)
        print(
            f"[fetch] 完成！入库 {total_ticks} 条快照，全A股 {hm.get('total_stocks', sent.get('total_stocks', 0))} 只，"
            f"{len(sent.get('sectors', []))} 个行业板块，{len(anns)} 条公告。"
        )
    return 0


def cmd_serve(args: argparse.Namespace, mode: str) -> int:
    codes = [c.strip() for c in args.codes.split(",") if c.strip()] if args.codes else list(DEFAULT_CODES)
    cfg = TerminalConfig.from_env(
        codes=codes,
        poll_interval=getattr(args, "interval", 1.5),
        record_live=not getattr(args, "no_record", False),
        web_host=args.host,
        web_port=args.port,
        data_source=getattr(args, "source", None),
    )
    if args.token is not None:
        cfg.access_token = args.token

    resolved_source = resolve_data_source(cfg)
    if mode == "live" and resolved_source == "ifind":
        _ensure_sdk_ld_path()

    engine = MarketDataEngine(
        config=cfg,
        mode=mode,
        trade_date=getattr(args, "date", None),
        speed=getattr(args, "speed", 10.0),
        start_time=getattr(args, "start", "09:25:00"),
        end_time=getattr(args, "end", "15:00:05"),
    )
    engine.start()
    httpd, _ = start_web_server(engine, host=cfg.web_host, port=cfg.web_port, access_token=cfg.access_token)

    base = f"http://{cfg.web_host}:{cfg.web_port}"
    token_q = f"?token={cfg.access_token}" if cfg.access_token else ""
    print("============================================================")
    print(f" iFinD Supercharts 超级终端已启动 [{mode.upper()}]")
    print(f" 终端入口 : {base}/{token_q}")
    if mode == "replay":
        print(f" 回放日期 : {engine.trade_date} | 初始倍速: {engine.speed}x | 总帧数: {engine.total_frames}")
    else:
        print(f" 数据通道 : {_source_display_label(resolved_source)}")
        print(f" 实盘轮询 : {cfg.poll_interval}s | 自动落库: {cfg.record_live}")
    print(f" AI 助手  : {'已连接 ' + cfg.llm.model if cfg.llm.enabled else '本地量化与K线形态引擎（右上角可配外部 LLM）'}")
    print(" 按 Ctrl+C 停止服务")
    print("============================================================", flush=True)

    stop_flag = False

    def _sig(_signum, _frame):
        nonlocal stop_flag
        stop_flag = True

    signal.signal(signal.SIGINT, _sig)
    signal.signal(signal.SIGTERM, _sig)

    try:
        while not stop_flag:
            time.sleep(0.3)
    finally:
        httpd.shutdown()
        engine.stop()
    return 0


def cmd_status(_args: argparse.Namespace) -> int:
    cfg = TerminalConfig.from_env()
    store = TickStore(cfg.db_path)
    dates = store.list_dates()
    print(f"数据库路径: {cfg.db_path}")
    print(f"已缓存回放交易日 ({len(dates)}):")
    for d in dates:
        print(f"  - {d['trade_date']}: {d['tick_count']} ticks, {d['symbol_count']} symbols ({d['first_ts']} ~ {d['last_ts']})")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="quant-term", description="同花顺 iFinD Supercharts 超级终端")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_fetch = sub.add_parser("fetch", help="拉取并缓存指定交易日的全维数据与3秒快照")
    p_fetch.add_argument("--date", default=None, help="交易日 YYYY-MM-DD（默认最近交易日）")
    p_fetch.add_argument("--codes", default="", help="逗号分隔标的代码")
    p_fetch.add_argument("--start", default="09:25:00")
    p_fetch.add_argument("--end", default="15:00:05")
    p_fetch.add_argument("--source", choices=["auto", "public", "ifind"], default=None, help="行情数据源 (auto/public/ifind)")

    p_rep = sub.add_parser("replay", help="启动历史快照回放 Web 终端（适合周末与盘后复盘）")
    p_rep.add_argument("--date", default=None, help="回放日期 YYYY-MM-DD")
    p_rep.add_argument("--speed", type=float, default=10.0, help="初始倍速（0=MAX）")
    p_rep.add_argument("--start", default="09:25:00")
    p_rep.add_argument("--end", default="15:00:05")
    p_rep.add_argument("--codes", default="")
    p_rep.add_argument("--host", default="127.0.0.1")
    p_rep.add_argument("--port", type=int, default=8765)
    p_rep.add_argument("--token", default=None, help="可选公网访问口令（覆盖 .env ACCESS_TOKEN）")

    p_live = sub.add_parser("live", help="启动实盘实时行情 Web 终端")
    p_live.add_argument("--interval", type=float, default=1.5, help="自选轮询间隔秒数（建议 1.0~2.0s）")
    p_live.add_argument("--no-record", action="store_true", help="不自动落库实盘快照")
    p_live.add_argument("--codes", default="")
    p_live.add_argument("--host", default="127.0.0.1")
    p_live.add_argument("--port", type=int, default=8765)
    p_live.add_argument("--token", default=None, help="可选公网访问口令")
    p_live.add_argument("--source", choices=["auto", "public", "ifind"], default=None, help="行情数据源 (auto/public/ifind)")

    sub.add_parser("status", help="查看本地已缓存的数据集")

    args = parser.parse_args()
    if args.cmd == "fetch":
        return cmd_fetch(args)
    if args.cmd == "replay":
        return cmd_serve(args, mode="replay")
    if args.cmd == "live":
        return cmd_serve(args, mode="live")
    if args.cmd == "status":
        return cmd_status(args)
    return 0
