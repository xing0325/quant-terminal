"""Local zero-dependency macOS Vision OCR & broker portfolio screenshot parser.

Uses Apple's native Vision framework (VNRecognizeTextRequest with zh-Hans + en-US)
compiled once to a cached native helper binary under data/.cache/, giving sub-second
offline Chinese + numeric OCR with exact bounding boxes. Parses both PC wide-table
and mobile dual-row broker holding screenshots (Eastmoney, Tonghuashun, Tongdaxin,
Huatai, CITIC, Xueqiu, etc.) and cross-validates stock names/codes/costs/shares
against the full 5,583 A-share + 1,240 ETF universe.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import subprocess
import tempfile
import threading
from pathlib import Path
from typing import Any

from .config import DATA_DIR, DEFAULT_NAMES

_COMPILE_LOCK = threading.Lock()

_SWIFT_OCR_SOURCE = r"""
import Foundation
import Vision
import AppKit

struct OcrBox: Encodable {
    let text: String
    let x: Double
    let y: Double
    let w: Double
    let h: Double
    let conf: Double
}

guard CommandLine.arguments.count > 1 else {
    fputs("Usage: qt_vision_ocr <image_path>\n", stderr)
    exit(1)
}
let path = CommandLine.arguments[1]
guard let img = NSImage(contentsOfFile: path),
      let cgImg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    fputs("Failed to decode image\n", stderr)
    exit(2)
}

let req = VNRecognizeTextRequest()
req.recognitionLevel = .accurate
req.recognitionLanguages = ["zh-Hans", "en-US"]
req.usesLanguageCorrection = false

let handler = VNImageRequestHandler(cgImage: cgImg, options: [:])
do {
    try handler.perform([req])
    var out: [OcrBox] = []
    for obs in req.results ?? [] {
        if let top = obs.topCandidates(1).first {
            let b = obs.boundingBox
            let topY = max(0.0, 1.0 - (Double(b.origin.y) + Double(b.size.height)))
            out.append(OcrBox(
                text: top.string,
                x: Double(b.origin.x),
                y: topY,
                w: Double(b.size.width),
                h: Double(b.size.height),
                conf: Double(top.confidence)
            ))
        }
    }
    let data = try JSONEncoder().encode(out)
    if let s = String(data: data, encoding: .utf8) {
        print(s)
    }
} catch {
    fputs("Vision OCR error: \(error)\n", stderr)
    exit(3)
}
"""

_STOCK_CODE_RE = re.compile(r"(?<!\d)((?:00|30|60|68|51|56|58|15|16|83|87|88|92)\d{4})(?:\.(SH|SZ|BJ))?(?!\d)", re.IGNORECASE)
_NUM_TOKEN_RE = re.compile(r"([+-]?\d[\d,]*(?:\.\d+)?)\s*(万亿|亿|万|%|股|手)?")


def _ensure_vision_ocr_binary() -> Path:
    """Compile and cache the native macOS Vision OCR helper binary once."""
    cache_dir = DATA_DIR / ".cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    sig = hashlib.sha256(_SWIFT_OCR_SOURCE.encode("utf-8")).hexdigest()[:12]
    bin_path = cache_dir / f"qt_vision_ocr_{sig}"
    if bin_path.exists() and os.access(bin_path, os.X_OK):
        return bin_path

    with _COMPILE_LOCK:
        if bin_path.exists() and os.access(bin_path, os.X_OK):
            return bin_path
        src_path = cache_dir / f"qt_vision_ocr_{sig}.swift"
        src_path.write_text(_SWIFT_OCR_SOURCE, encoding="utf-8")
        tmp_bin = cache_dir / f"qt_vision_ocr_{sig}.tmp"
        proc = subprocess.run(
            ["swiftc", str(src_path), "-o", str(tmp_bin)],
            capture_output=True,
            text=True,
            timeout=90,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"macOS Vision OCR 编译器错误: {proc.stderr.strip()[:300]}")
        os.replace(tmp_bin, bin_path)
        return bin_path


def run_vision_ocr(image_bytes: bytes, suffix: str = ".png") -> list[dict[str, Any]]:
    """Run native macOS Vision OCR on raw image bytes and return normalized bounding boxes."""
    bin_path = _ensure_vision_ocr_binary()
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tf:
        tf.write(image_bytes)
        tmp_path = Path(tf.name)
    try:
        proc = subprocess.run(
            [str(bin_path), str(tmp_path)],
            capture_output=True,
            text=True,
            timeout=30,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"Vision OCR 识别失败: {proc.stderr.strip()[:300]}")
        boxes = json.loads(proc.stdout.strip() or "[]")
        if not isinstance(boxes, list):
            return []
        return boxes
    finally:
        try:
            tmp_path.unlink(missing_ok=True)
        except Exception:
            pass


def decode_data_url_image(image_data: str) -> tuple[bytes, str]:
    """Decode base64 data URL (data:image/png;base64,...) or bare base64 string."""
    s = str(image_data or "").strip()
    suffix = ".png"
    if s.startswith("data:"):
        hdr, _, b64 = s.partition(",")
        h_low = hdr.lower()
        if "jpeg" in h_low or "jpg" in h_low:
            suffix = ".jpg"
        elif "webp" in h_low:
            suffix = ".webp"
        elif "heic" in h_low:
            suffix = ".heic"
        s = b64
    raw = base64.b64decode(s)
    if len(raw) < 64:
        raise ValueError("图片数据为空或已损坏")
    if len(raw) > 15 * 1024 * 1024:
        raise ValueError("截图体积超过 15MB 上限，请压缩后重试")
    return raw, suffix


def _norm_name(text: str) -> str:
    s = str(text or "").upper()
    s = re.sub(r"[\s\-_·•()（）\[\]【】*★☆/\\|:：,，.。+]", "", s)
    return s


def _parse_num_val(num_s: str, unit: str) -> float:
    v = float(num_s.replace(",", ""))
    if unit == "万亿":
        return v * 1e12
    if unit == "亿":
        return v * 1e8
    if unit == "万":
        return v * 1e4
    if unit == "手":
        return v * 100.0
    return v


def _build_symbol_lookup(universe_map: dict[str, dict[str, Any]], names_map: dict[str, str]) -> dict[str, Any]:
    by_code6: dict[str, dict[str, Any]] = {}
    by_norm: dict[str, dict[str, Any]] = {}
    all_entries: list[tuple[str, dict[str, Any]]] = []

    fund_prefixes = (
        "华泰柏瑞", "易方达", "景顺长城", "汇添富", "工银瑞信", "华安易富", "华夏上证", "华夏", "嘉实", "南方",
        "广发", "博时", "天弘", "国泰", "华安", "富国", "鹏华", "招商", "银华", "华宝", "平安", "工银",
        "中证全指", "上证", "沪深",
    )

    # Sort ETFs by cap descending so short alias like "沪深300ETF" maps to the largest flagship ETF (510300.SH)
    sorted_items = sorted(
        universe_map.items(),
        key=lambda kv: float(kv[1].get("cap") or 0.0),
        reverse=True,
    )

    for code, u in sorted_items:
        if not code:
            continue
        nm = str(u.get("name") or names_map.get(code) or code)
        entry = {
            "code": code.upper(),
            "name": nm,
            "ref_price": float(u.get("last") or 0.0),
            "asset_type": str(u.get("asset_type") or "stock"),
        }
        base6 = code.split(".")[0].upper()
        if len(base6) == 6 and base6.isdigit():
            # Prefer A-share stock/ETF over index if 000001 collides (000001.SZ 平安银行 vs 000001.SH 上证指数)
            prev = by_code6.get(base6)
            if prev is None or (prev["asset_type"] == "index" and entry["asset_type"] != "index"):
                by_code6[base6] = entry
        nn = _norm_name(nm)
        if len(nn) >= 2:
            by_norm.setdefault(nn, entry)
            all_entries.append((nn, entry))
            # Register concise ETF aliases without fund manager prefix (e.g. "华泰柏瑞沪深300ETF" -> "沪深300ETF")
            if entry["asset_type"] == "etf" and "ETF" in nn:
                stripped = nn
                for pref in fund_prefixes:
                    if stripped.startswith(pref) and len(stripped) - len(pref) >= 5:
                        stripped = stripped[len(pref):]
                        break
                if stripped != nn and len(stripped) >= 4:
                    by_norm.setdefault(stripped, entry)
                    all_entries.append((stripped, entry))

    # Also register canonical short aliases from DEFAULT_NAMES (e.g. 510300.SH -> 沪深300ETF)
    for code, nm in DEFAULT_NAMES.items():
        nn = _norm_name(nm)
        base6 = code.split(".")[0].upper()
        ent = by_code6.get(base6)
        if ent and len(nn) >= 2:
            by_norm[nn] = ent
            all_entries.append((nn, ent))

    # Also register any names_map entries missing from universe_map
    for code, nm in names_map.items():
        nn = _norm_name(nm)
        base6 = code.split(".")[0].upper()
        if base6 not in by_code6 and len(base6) == 6 and base6.isdigit():
            by_code6[base6] = {"code": code.upper(), "name": nm, "ref_price": 0.0, "asset_type": "stock"}
        if len(nn) >= 2 and nn not in by_norm:
            ent = by_code6.get(base6, {"code": code.upper(), "name": nm, "ref_price": 0.0, "asset_type": "stock"})
            by_norm[nn] = ent
            all_entries.append((nn, ent))

    return {"by_code6": by_code6, "by_norm": by_norm, "all_entries": all_entries}


def _match_symbol_in_text(text: str, lookup: dict[str, Any]) -> tuple[dict[str, Any] | None, float, str]:
    """Match a stock/ETF by 6-digit code, exact normalized name, substring, or 1-char OCR fuzzy match."""
    by_code6 = lookup["by_code6"]
    by_norm = lookup["by_norm"]
    all_entries = lookup["all_entries"]

    # 1. Exact 6-digit code match (highest confidence)
    for m in _STOCK_CODE_RE.finditer(text):
        c6 = m.group(1)
        suf = (m.group(2) or "").upper()
        if suf:
            full = f"{c6}.{suf}"
            for ent in by_code6.values():
                if ent["code"] == full:
                    return ent, 0.99, c6
        if c6 in by_code6:
            return by_code6[c6], 0.97, c6

    # Extract Chinese/alphanumeric label spans (excluding pure numbers and broker UI chrome words)
    stop_words = {
        "证券名称", "股票名称", "持仓市值", "参考市值", "参考盈亏", "当日盈亏", "浮动盈亏",
        "持仓数量", "股票余额", "可用余额", "持仓可用", "成本现价", "成本价", "当前价", "最新价",
        "总资产", "总市值", "总盈亏", "证券代码", "买入", "卖出", "撤单", "持仓", "查询", "银证",
        "全部持仓", "我的持仓", "模拟炒股", "东方财富", "同花顺", "通达信", "华泰证券", "中信证券",
        "招商证券", "平安证券", "普通账户", "信用账户", "人民币", "沪深", "可用", "成本", "现价", "盈亏",
    }
    norm = _norm_name(text)
    if not norm or norm in stop_words:
        return None, 0.0, ""

    # 2. Exact normalized name match
    if norm in by_norm:
        return by_norm[norm], 0.96, norm

    # 3. Clean Chinese/ETF token chunks inside text (e.g. "贵州茅台 600519" or "融 宁德时代")
    tokens = re.findall(r"[\u4e00-\u9fffA-Za-z][\u4e00-\u9fffA-Za-z0-9\-]{1,14}", text)
    best_ent = None
    best_score = 0.0
    best_tok = ""
    for tok in tokens:
        nt = _norm_name(tok)
        if len(nt) < 2 or nt in stop_words:
            continue
        if nt in by_norm:
            return by_norm[nt], 0.95, tok
        # Strip leading 1-char broker badge like "融" / "深" / "沪" / "创" / "科"
        if len(nt) >= 4 and nt[0] in ("融", "沪", "深", "创", "科", "通") and nt[1:] in by_norm:
            return by_norm[nt[1:]], 0.93, tok
        # Substring & 1-char OCR tolerance for 3~5 char Chinese names
        if len(nt) >= 3:
            for cand_n, ent in all_entries:
                if abs(len(cand_n) - len(nt)) > 1:
                    continue
                if cand_n in nt or nt in cand_n:
                    sc = min(len(cand_n), len(nt)) / max(len(cand_n), len(nt))
                    if sc >= 0.75 and sc > best_score:
                        best_score = sc * 0.92
                        best_ent = ent
                        best_tok = tok
                elif len(cand_n) >= 3 and len(nt) >= 3:
                    # Positional character overlap (handles single OCR misread like 茅台->茅合)
                    common = sum(1 for ch in set(nt) if ch in cand_n)
                    sc = common / max(len(set(cand_n)), len(set(nt)))
                    if sc >= 0.75 and (nt[0] == cand_n[0] or nt[-1] == cand_n[-1]):
                        adj = sc * 0.86
                        if adj > best_score:
                            best_score = adj
                            best_ent = ent
                            best_tok = tok

    if best_ent and best_score >= 0.68:
        return best_ent, round(best_score, 2), best_tok
    return None, 0.0, ""


def _detect_header_columns(lines: list[list[dict[str, Any]]]) -> dict[str, Any]:
    """Identify table column X coordinates from broker column headers."""
    col_x: dict[str, float] = {}
    cost_first_in_pair = True  # True for "成本/现价", False for "现价/成本"
    header_y = -1.0

    for line in lines[:12]:
        joined = " ".join(b["text"] for b in line)
        hits = sum(1 for kw in ("市值", "盈亏", "持仓", "可用", "成本", "现价", "最新", "数量", "证券", "名称") if kw in joined)
        if hits < 2:
            continue
        header_y = sum(b["y"] + b["h"] * 0.5 for b in line) / max(1, len(line))
        for b in line:
            t = b["text"]
            xc = b["x"] + b["w"] * 0.5
            if any(k in t for k in ("名称", "证券", "股票", "标的")):
                col_x.setdefault("name", xc)
            if "市值" in t:
                col_x["mv"] = xc
            if "盈亏" in t:
                col_x["pnl"] = xc
            if any(k in t for k in ("持仓", "数量", "股数", "余额", "可用")):
                col_x["shares"] = xc
            if "成本" in t and ("现价" in t or "最新" in t):
                col_x["cost"] = xc
                col_x["price"] = xc
                cost_first_in_pair = t.find("成本") < max(t.find("现价"), t.find("最新"))
            elif "成本" in t:
                col_x["cost"] = xc
            elif "现价" in t or "最新" in t or "市价" in t:
                col_x["price"] = xc
        if len(col_x) >= 2:
            break

    return {"col_x": col_x, "cost_first": cost_first_in_pair, "header_y": header_y}


def _extract_numeric_tokens(boxes: list[dict[str, Any]], exclude_code6: str = "") -> list[dict[str, Any]]:
    tokens: list[dict[str, Any]] = []
    for b in boxes:
        txt = str(b.get("text") or "").strip()
        if not txt:
            continue
        xc = float(b.get("x", 0.0)) + float(b.get("w", 0.0)) * 0.5
        yc = float(b.get("y", 0.0)) + float(b.get("h", 0.0)) * 0.5
        for m in _NUM_TOKEN_RE.finditer(txt):
            raw_num = m.group(1)
            unit = m.group(2) or ""
            clean_digits = raw_num.replace(",", "").lstrip("+-")
            # Skip 6-digit stock code itself
            if exclude_code6 and clean_digits == exclude_code6 and not unit:
                continue
            if unit == "%":
                tokens.append({"val": float(raw_num.replace(",", "")), "is_pct": True, "signed": raw_num[0] in "+-", "is_int": False, "xc": xc, "yc": yc, "raw": m.group(0), "subrow": int(b.get("_subrow", 0))})
                continue
            try:
                val = _parse_num_val(raw_num, unit)
            except ValueError:
                continue
            is_int = ("." not in raw_num) and unit in ("", "股", "手", "万")
            tokens.append({
                "val": val,
                "is_pct": False,
                "signed": raw_num[0] in "+-",
                "is_int": is_int,
                "xc": xc,
                "yc": yc,
                "raw": m.group(0),
                "subrow": int(b.get("_subrow", 0)),
            })
    return tokens


def parse_ocr_boxes_to_positions(
    boxes: list[dict[str, Any]],
    universe_map: dict[str, dict[str, Any]],
    names_map: dict[str, str],
    existing_positions: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Cluster Vision OCR boxes into rows/cards and extract validated broker holdings."""
    if not boxes:
        return {"items": [], "raw_lines": [], "warnings": ["未在截图中识别到文字，请确认图片清晰度"]}

    lookup = _build_symbol_lookup(universe_map, names_map)
    existing_map = {p["code"].upper(): p for p in (existing_positions or [])}

    # 1. Cluster OCR boxes into horizontal lines
    sorted_boxes = sorted(boxes, key=lambda b: (float(b.get("y", 0)) + float(b.get("h", 0)) * 0.5, float(b.get("x", 0))))
    heights = sorted(float(b.get("h", 0.02)) for b in sorted_boxes if float(b.get("h", 0)) > 0)
    med_h = heights[len(heights) // 2] if heights else 0.022
    row_tol = max(0.013, med_h * 0.72)

    lines: list[list[dict[str, Any]]] = []
    line_ys: list[float] = []
    for b in sorted_boxes:
        yc = float(b.get("y", 0)) + float(b.get("h", 0)) * 0.5
        if lines and abs(yc - line_ys[-1]) <= row_tol:
            lines[-1].append(b)
            line_ys[-1] = sum(x["y"] + x["h"] * 0.5 for x in lines[-1]) / len(lines[-1])
        else:
            lines.append([b])
            line_ys.append(yc)

    for ln in lines:
        ln.sort(key=lambda b: float(b.get("x", 0)))

    raw_lines = ["  ".join(b["text"] for b in ln) for ln in lines]
    hdr_info = _detect_header_columns(lines)
    col_x = hdr_info["col_x"]
    header_y = hdr_info["header_y"]

    # 2. Match stock/ETF anchors per line
    line_matches: list[tuple[dict[str, Any] | None, float, str]] = []
    for i, ln in enumerate(lines):
        if header_y >= 0 and line_ys[i] <= header_y + 0.005:
            line_matches.append((None, 0.0, ""))
            continue
        # Inspect left-most cells first (where broker apps put security name/code)
        found = (None, 0.0, "")
        for b in ln:
            if float(b.get("x", 0)) > 0.55 and len(ln) >= 3:
                continue
            ent, sc, tok = _match_symbol_in_text(b["text"], lookup)
            if ent and sc > found[1]:
                found = (ent, sc, tok)
        if found[0] is None:
            joined = " ".join(b["text"] for b in ln[:3])
            found = _match_symbol_in_text(joined, lookup)
        line_matches.append(found)

    # 3. Group each matched line with its optional second sub-line (for mobile 2-row cards)
    parsed_items: list[dict[str, Any]] = []
    seen_codes: set[str] = set()
    i = 0
    while i < len(lines):
        ent, conf, matched_tok = line_matches[i]
        if ent is None:
            i += 1
            continue

        group_boxes = [{**b, "_subrow": 0} for b in lines[i]]
        # Check if next line is the second row of a mobile dual-line holding card
        if i + 1 < len(lines):
            next_ent, _, _ = line_matches[i + 1]
            dy = line_ys[i + 1] - line_ys[i]
            # Next line belongs to this card if it has no OTHER stock (or repeats same code) and is vertically close
            if dy <= max(0.06, med_h * 3.2) and (next_ent is None or next_ent["code"] == ent["code"]):
                next_txt = " ".join(b["text"] for b in lines[i + 1])
                if re.search(r"\d", next_txt):
                    group_boxes.extend({**b, "_subrow": 1} for b in lines[i + 1])
                    i += 1

        code = ent["code"]
        code6 = code.split(".")[0]
        ref_px = float(ent.get("ref_price") or 0.0)
        nums = _extract_numeric_tokens(group_boxes, exclude_code6=code6)
        non_pct = [t for t in nums if not t["is_pct"]]

        shares: float | None = None
        avg_cost: float | None = None
        market_val: float | None = None
        detected_price: float | None = None

        # Strategy A: Use detected header column X alignment when available
        def nearest_in_col(col_key: str, prefer_subrow: int | None = None, tol_x: float = 0.14) -> list[dict[str, Any]]:
            if col_key not in col_x:
                return []
            cx = col_x[col_key]
            cands = [t for t in non_pct if abs(t["xc"] - cx) <= tol_x]
            cands.sort(key=lambda t: (0 if (prefer_subrow is not None and t["subrow"] == prefer_subrow) else 1, abs(t["xc"] - cx)))
            return cands

        if col_x:
            sh_cands = nearest_in_col("shares", prefer_subrow=0)
            for c in sh_cands:
                if c["val"] >= 10 and not c["signed"] and (c["is_int"] or abs(c["val"] - round(c["val"])) < 1e-6):
                    shares = float(round(c["val"]))
                    break

            cost_pref_sub = 0 if hdr_info["cost_first"] else 1
            if "cost" in col_x and col_x.get("cost") == col_x.get("price"):
                # Stacked "成本/现价" column
                pair = nearest_in_col("cost", prefer_subrow=None)
                pair_pos = [t for t in pair if t["val"] > 0 and not t["signed"]]
                pair_pos.sort(key=lambda t: t["yc"])
                if len(pair_pos) >= 2:
                    avg_cost = pair_pos[0]["val"] if hdr_info["cost_first"] else pair_pos[1]["val"]
                    detected_price = pair_pos[1]["val"] if hdr_info["cost_first"] else pair_pos[0]["val"]
                elif len(pair_pos) == 1:
                    avg_cost = pair_pos[0]["val"]
            else:
                for c in nearest_in_col("cost", prefer_subrow=cost_pref_sub):
                    if c["val"] > 0 and not c["signed"]:
                        avg_cost = c["val"]
                        break
                for c in nearest_in_col("price"):
                    if c["val"] > 0 and not c["signed"]:
                        detected_price = c["val"]
                        break

            for c in nearest_in_col("mv"):
                if c["val"] > 0 and not c["signed"]:
                    market_val = c["val"]
                    break

        # Strategy B: Physics / Reference-price cross-validation fallback & refinement
        pos_nums = [t for t in non_pct if t["val"] > 0 and not t["signed"]]
        anchor_px = detected_price or ref_px

        if shares is None:
            # First look for exact shares * price ≈ market_value pair!
            best_sh = None
            if anchor_px > 0:
                for t_sh in pos_nums:
                    v = t_sh["val"]
                    if v < 10 or abs(v - round(v)) > 1e-6:
                        continue
                    est_mv = v * anchor_px
                    for t_mv in pos_nums:
                        if t_mv is t_sh:
                            continue
                        if abs(t_mv["val"] - est_mv) / max(est_mv, 1.0) <= 0.18:
                            best_sh = float(round(v))
                            if market_val is None:
                                market_val = t_mv["val"]
                            break
                    if best_sh is not None:
                        break
            if best_sh is None:
                # Prefer clean multiples of 100 that aren't obviously prices
                mult100 = [t for t in pos_nums if t["val"] >= 100 and abs(t["val"] - round(t["val"])) < 1e-6 and int(round(t["val"])) % 100 == 0]
                if anchor_px > 0:
                    mult100 = [t for t in mult100 if abs(t["val"] - anchor_px) / max(anchor_px, 1.0) > 0.25 or t["val"] >= 100]
                if mult100:
                    best_sh = float(round(mult100[0]["val"]))
                elif market_val and anchor_px > 0:
                    best_sh = float(max(100, round((market_val / anchor_px) / 100.0) * 100))
            shares = best_sh

        if avg_cost is None and anchor_px > 0:
            px_cands = [
                t for t in pos_nums
                if (0.15 * anchor_px <= t["val"] <= 3.5 * anchor_px)
                and (shares is None or abs(t["val"] - shares) > 1e-6)
                and (market_val is None or abs(t["val"] - market_val) > max(1.0, anchor_px * 5))
            ]
            if len(px_cands) >= 2:
                # Pick the candidate further from live ref_price as cost (or first in left-to-right order)
                px_cands_sorted = sorted(px_cands, key=lambda t: abs(t["val"] - ref_px) if ref_px > 0 else 0, reverse=True)
                avg_cost = px_cands_sorted[0]["val"]
            elif len(px_cands) == 1:
                avg_cost = px_cands[0]["val"]

        if avg_cost is None and ref_px > 0:
            avg_cost = ref_px
        if shares is None:
            shares = float(existing_map.get(code, {}).get("shares") or 100.0)
            conf = min(conf, 0.62)

        # Deduplicate if same code matched twice
        if code not in seen_codes:
            seen_codes.add(code)
            prev = existing_map.get(code)
            if prev is None:
                diff_status = "new"
            elif abs(prev["shares"] - shares) > 1e-4 or abs(prev["avg_cost"] - (avg_cost or 0.0)) > 0.005:
                diff_status = "changed"
            else:
                diff_status = "unchanged"

            parsed_items.append({
                "code": code,
                "name": ent["name"],
                "shares": round(float(shares), 2),
                "avg_cost": round(float(avg_cost or 0.0), 3),
                "ref_price": round(ref_px, 3) if ref_px > 0 else 0.0,
                "market_value_ocr": round(float(market_val), 2) if market_val else None,
                "confidence": round(conf, 2),
                "matched_token": matched_tok,
                "diff_status": diff_status,
                "prev_shares": prev["shares"] if prev else None,
                "prev_avg_cost": prev["avg_cost"] if prev else None,
                "note": "截图OCR自动识别",
            })
        i += 1

    warnings: list[str] = []
    if not parsed_items:
        warnings.append("已识别截图文字，但未匹配到有效 A 股/ETF 持仓行，请检查是否包含股票名称或6位代码")

    return {
        "items": parsed_items,
        "raw_lines": raw_lines,
        "detected_columns": list(col_x.keys()),
        "box_count": len(boxes),
        "warnings": warnings,
    }


_VISION_PORTFOLIO_INSTRUCTIONS = (
    "你是严谨的中国股市券商持仓截图解析引擎。只输出合法 JSON，不输出任何解释文字或额外评论。"
)

_VISION_PORTFOLIO_PROMPT = """请仔细识别这张券商/股票软件持仓截图中的所有当前持仓明细，并严格按以下 JSON 格式输出（不要包含 Markdown 以外的多余文字）：
{
  "broker": "识别出的软件名如东方财富/同花顺/华泰/雪球，未知填空字符串",
  "positions": [
    {
      "code": "6位证券代码(如600519或600519.SH，若截图未显示代码请留空字符串)",
      "name": "股票或ETF简称(如贵州茅台、沪深300ETF)",
      "shares": 200,
      "avg_cost": 1459.0,
      "market_value": 298000.0,
      "note": "可选备注如信用/普通，没有填空字符串"
    }
  ]
}
规则：
1. shares 必须是持股数量（单位：股，注意“手”需乘以100，“万股”乘以10000；不要把可用股数和持仓股数相加，取总持仓股数）。
2. avg_cost 必须是持仓成本均价/摊薄成本价（不要错把最新现价当成本价；若截图为双行“成本/现价”，上面是成本，下面是现价）。
3. 忽略总资产、总市值、现金余额、汇总行、已清仓（shares=0）记录。
4. 如果图中没有任何持仓记录，返回 {"broker":"","positions":[]}。"""


def parse_llm_vision_holdings(
    raw_content: str,
    universe_map: dict[str, dict[str, Any]],
    names_map: dict[str, str],
    existing_positions: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Parse structured JSON returned by GPT Pool / Gemini Vision and cross-validate against full A-share universe."""
    txt = str(raw_content or "").strip()
    # Strip optional markdown code fences
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)```", txt, re.IGNORECASE)
    if fence:
        txt = fence.group(1).strip()
    # Extract outermost JSON object or array
    start_obj = txt.find("{")
    start_arr = txt.find("[")
    if start_obj >= 0 and (start_arr < 0 or start_obj < start_arr):
        end_obj = txt.rfind("}")
        if end_obj > start_obj:
            txt = txt[start_obj:end_obj + 1]
    elif start_arr >= 0:
        end_arr = txt.rfind("]")
        if end_arr > start_arr:
            txt = txt[start_arr:end_arr + 1]

    data = json.loads(txt)
    raw_rows = data.get("positions", []) if isinstance(data, dict) else (data if isinstance(data, list) else [])
    broker = str(data.get("broker") or "") if isinstance(data, dict) else ""

    lookup = _build_symbol_lookup(universe_map, names_map)
    existing_map = {p["code"].upper(): p for p in (existing_positions or [])}
    parsed_items: list[dict[str, Any]] = []
    seen_codes: set[str] = set()

    for row in raw_rows:
        if not isinstance(row, dict):
            continue
        raw_code = str(row.get("code") or "").strip().upper()
        raw_name = str(row.get("name") or "").strip()
        ent, conf, matched_tok = (None, 0.0, "")
        if raw_code:
            ent, conf, matched_tok = _match_symbol_in_text(raw_code, lookup)
        if ent is None and raw_name:
            ent, conf, matched_tok = _match_symbol_in_text(raw_name, lookup)

        if ent is not None:
            code = ent["code"]
            name = ent["name"]
            ref_px = float(ent.get("ref_price") or 0.0)
            conf = max(conf, 0.96)
        else:
            if not raw_code and not raw_name:
                continue
            code = raw_code if raw_code else raw_name
            if len(code) == 6 and code.isdigit():
                code = f"{code}.SH" if code.startswith(("6", "5")) else f"{code}.SZ"
            name = raw_name or code
            ref_px = 0.0
            conf = 0.85

        try:
            shares = float(str(row.get("shares") or 0).replace(",", ""))
        except ValueError:
            shares = 0.0
        try:
            avg_cost = float(str(row.get("avg_cost") or 0).replace(",", ""))
        except ValueError:
            avg_cost = ref_px
        try:
            mv = float(str(row.get("market_value") or 0).replace(",", "")) if row.get("market_value") else None
        except ValueError:
            mv = None

        if shares <= 0:
            continue
        if avg_cost <= 0 and ref_px > 0:
            avg_cost = ref_px

        if code in seen_codes:
            continue
        seen_codes.add(code)

        prev = existing_map.get(code)
        if prev is None:
            diff_status = "new"
        elif abs(prev["shares"] - shares) > 1e-4 or abs(prev["avg_cost"] - avg_cost) > 0.005:
            diff_status = "changed"
        else:
            diff_status = "unchanged"

        note_parts = [p for p in [broker, str(row.get("note") or "").strip()] if p]
        parsed_items.append({
            "code": code,
            "name": name,
            "shares": round(shares, 2),
            "avg_cost": round(avg_cost, 3),
            "ref_price": round(ref_px, 3) if ref_px > 0 else 0.0,
            "market_value_ocr": round(mv, 2) if mv else None,
            "confidence": round(conf, 2),
            "matched_token": matched_tok or raw_name or raw_code,
            "diff_status": diff_status,
            "prev_shares": prev["shares"] if prev else None,
            "prev_avg_cost": prev["avg_cost"] if prev else None,
            "note": " · ".join(note_parts) if note_parts else "多模态AI识别同步",
        })

    warnings: list[str] = []
    if not parsed_items:
        warnings.append("多模态模型未在截图中发现有效持仓记录，请确认截图包含股票名称/股数/成本")

    return {
        "items": parsed_items,
        "raw_lines": [txt],
        "detected_columns": ["Multimodal Vision JSON"],
        "broker": broker,
        "warnings": warnings,
    }


def recognize_portfolio_screenshot(
    image_data: str,
    universe_map: dict[str, dict[str, Any]],
    names_map: dict[str, str],
    existing_positions: list[dict[str, Any]] | None = None,
    llm_assistant: Any = None,
    engine_pref: str = "auto",
) -> dict[str, Any]:
    """End-to-end screenshot recognition: GPT OAuth Pool / Gemini Vision API primary, Apple Vision OCR fallback."""
    pref = str(engine_pref or "auto").strip().lower()
    raw_bytes, suffix = decode_data_url_image(image_data)
    mime_map = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".heic": "image/heic"}
    mime = mime_map.get(suffix, "image/png")
    normalized_data_url = image_data if str(image_data).strip().startswith("data:") else f"data:{mime};base64,{base64.b64encode(raw_bytes).decode('ascii')}"

    fallback_reason = ""

    # 1. Primary path: Multimodal LLM (ChatGPT OAuth Shared Pool -> Gemini / OpenAI Vision API)
    if llm_assistant is not None and pref != "local_ocr":
        try:
            routed = llm_assistant.dispatch_vision(
                instructions=_VISION_PORTFOLIO_INSTRUCTIONS,
                prompt=_VISION_PORTFOLIO_PROMPT,
                image_data_url=normalized_data_url,
                engine_pref=pref,
                max_tokens=1400,
            )
            if routed is not None:
                res = parse_llm_vision_holdings(
                    routed["content"],
                    universe_map=universe_map,
                    names_map=names_map,
                    existing_positions=existing_positions,
                )
                res["ocr_engine"] = routed.get("model_badge") or routed.get("model") or "Multimodal Vision LLM"
                res["engine_source"] = routed.get("source", "llm_vision")
                return res
            else:
                fallback_reason = "尚未登录 GPT 共享号池或配置 Gemini/多模态 API Key，已自动切换本机 Apple Vision 离线兜底"
        except Exception as ex:
            if pref in ("gpt_pool", "api_vision"):
                raise
            fallback_reason = f"多模态大模型通道暂不可用（{ex}），已自动降级本机 Apple Vision 离线兜底"

    # 2. Automatic zero-config offline fallback: Native Apple Vision OCR
    boxes = run_vision_ocr(raw_bytes, suffix=suffix)
    result = parse_ocr_boxes_to_positions(boxes, universe_map, names_map, existing_positions)
    result["ocr_engine"] = (
        "Apple Vision 本地离线 OCR (隐私模式)"
        if pref == "local_ocr"
        else "Apple Vision 本地兜底 OCR（接入 GPT 号池或 Gemini API 可切换多模态大模型识别）"
    )
    result["engine_source"] = "local_ocr"
    if fallback_reason:
        result["fallback_reason"] = fallback_reason
    return result
