"""Configuration, environment loading, and categorized default watchlist."""

from __future__ import annotations

import os
import sys
from dataclasses import dataclass, field
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SDK_BIN64_DIR = PROJECT_ROOT / "sdk" / "bin64"
DATA_DIR = PROJECT_ROOT / "data"
DEFAULT_DB_PATH = DATA_DIR / "market_ticks.db"
ENV_PATH = PROJECT_ROOT / ".env"

# Core indices
CORE_INDICES: list[tuple[str, str]] = [
    ("000001.SH", "上证指数"),
    ("399001.SZ", "深证成指"),
    ("399006.SZ", "创业板指"),
    ("000688.SH", "科创50"),
    ("000300.SH", "沪深300"),
]

# Default stock watchlist
DEFAULT_STOCKS: list[tuple[str, str]] = [
    ("300033.SZ", "同花顺"),
    ("600519.SH", "贵州茅台"),
    ("300750.SZ", "宁德时代"),
    ("002594.SZ", "比亚迪"),
    ("688981.SH", "中芯国际"),
    ("000001.SZ", "平安银行"),
    ("600036.SH", "招商银行"),
    ("601318.SH", "中国平安"),
]

# Default ETF & Futures watchlist section
DEFAULT_ETFS: list[tuple[str, str]] = [
    ("510300.SH", "沪深300ETF"),
    ("588000.SH", "科创50ETF"),
    ("159915.SZ", "创业板ETF"),
    ("518880.SH", "黄金ETF"),
    ("512880.SH", "证券ETF"),
]

# Global Radar & Cross-Asset benchmarks (02. Global Radar layout)
GLOBAL_BENCHMARKS: list[tuple[str, str, str]] = [
    ("SPX.GI", "标普500", "global"),
    ("NDX.GI", "纳斯达克100", "global"),
    ("VIX.GI", "波动率指数", "global"),
    ("000300.SH", "沪深300", "index"),
    ("HSI.HI", "恒生指数", "global"),
    ("HSTECH.HI", "恒生科技", "global"),
    ("UDI.GI", "美元指数", "fx"),
    ("US10Y.GBM", "美债10年期收益率", "bond"),
    ("USDCNH.FX", "离岸人民币", "fx"),
]

DEFAULT_WATCHLIST_GROUPS: list[tuple[str, str, list[tuple[str, str, str]]]] = [
    ("INDICES", "核心指数", [(c, n, "index") for c, n in CORE_INDICES]),
    ("STOCKS", "自选股票", [(c, n, "stock") for c, n in DEFAULT_STOCKS]),
    ("ETFS", "ETF与期货", [(c, n, "etf") for c, n in DEFAULT_ETFS]),
    (
        "GLOBAL",
        "全球与外汇",
        [
            ("HSI.HI", "恒生指数", "global"),
            ("HSTECH.HI", "恒生科技", "global"),
            ("SPX.GI", "标普500", "global"),
            ("NDX.GI", "纳斯达克100", "global"),
            ("UDI.GI", "美元指数", "fx"),
            ("USDCNH.FX", "离岸人民币", "fx"),
        ],
    ),
]

DEFAULT_WATCHLIST: list[tuple[str, str, str]] = [
    *[(c, n, "stock") for c, n in DEFAULT_STOCKS],
    *[(c, n, "index") for c, n in CORE_INDICES[:4]],
]

ALL_KNOWN_ITEMS: list[tuple[str, str, str]] = [
    *[(c, n, "stock") for c, n in DEFAULT_STOCKS],
    *[(c, n, "index") for c, n in CORE_INDICES],
    *[(c, n, "etf") for c, n in DEFAULT_ETFS],
    *GLOBAL_BENCHMARKS,
]

DEFAULT_CODES: list[str] = [c for c, _, _ in DEFAULT_WATCHLIST]
DEFAULT_NAMES: dict[str, str] = {c: n for c, n, _ in ALL_KNOWN_ITEMS}
DEFAULT_TYPES: dict[str, str] = {c: t for c, _, t in ALL_KNOWN_ITEMS}
INDEX_CODES: set[str] = {c for c, _ in CORE_INDICES}


def load_env(path: Path = ENV_PATH) -> None:
    """Load key=value pairs from .env into os.environ (without overwriting existing vars)."""
    if not path.exists():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip())


@dataclass
class LLMConfig:
    base_url: str = ""
    api_key: str = ""
    model: str = "deepseek-chat"

    @property
    def enabled(self) -> bool:
        return bool(self.base_url and self.api_key and self.model)


@dataclass
class TerminalConfig:
    username: str = ""
    password: str = ""
    codes: list[str] = field(default_factory=lambda: list(DEFAULT_CODES))
    db_path: Path = DEFAULT_DB_PATH
    poll_interval: float = 1.5
    record_live: bool = True
    web_host: str = "127.0.0.1"
    web_port: int = 8765
    access_token: str = ""
    data_source: str = "auto"  # "auto" | "public" | "ifind"
    llm: LLMConfig = field(default_factory=LLMConfig)

    @classmethod
    def from_env(cls, codes: list[str] | None = None, **kwargs) -> "TerminalConfig":
        load_env()
        llm = LLMConfig(
            base_url=os.environ.get("LLM_BASE_URL", "").rstrip("/"),
            api_key=os.environ.get("LLM_API_KEY", ""),
            model=os.environ.get("LLM_MODEL", "deepseek-chat"),
        )
        ds = kwargs.pop("data_source", None)
        if not ds:
            ds = os.environ.get("DATA_SOURCE", "auto").strip().lower() or "auto"
        else:
            ds = str(ds).strip().lower()
        return cls(
            username=os.environ.get("THS_USERNAME", ""),
            password=os.environ.get("THS_PASSWORD", ""),
            codes=codes if codes else list(DEFAULT_CODES),
            access_token=os.environ.get("ACCESS_TOKEN", ""),
            data_source=ds,
            llm=llm,
            **kwargs,
        )


def resolve_data_source(cfg: TerminalConfig) -> str:
    """Resolve effective live market data source: 'ifind' or 'public'.

    - Explicit 'public' or 'ifind' is honored directly.
    - 'auto' selects 'ifind' ONLY on Linux when the iFinD SDK bin64 directory
      exists and both username and password are configured; otherwise 'public'.
    """
    src = str(getattr(cfg, "data_source", "auto") or "auto").strip().lower()
    if src in ("public", "ifind"):
        return src
    if (
        sys.platform.startswith("linux")
        and Path(SDK_BIN64_DIR).exists()
        and bool(cfg.username)
        and bool(cfg.password)
    ):
        return "ifind"
    return "public"
