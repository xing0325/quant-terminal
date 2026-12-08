"""AI Decision & K-Line Segment Assistant — OpenAI-compatible LLM + Quantitative Segment Analyzer."""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from typing import TYPE_CHECKING, Any

from .config import LLMConfig

if TYPE_CHECKING:
    from .gpt_oauth_pool import GPTOAuthPoolManager


class LLMAssistant:
    """Synthesizes Technicals, Fundamentals, Sentiment, Filings & Selected K-Line Segments."""

    SYSTEM_INSTRUCTIONS = "你是简洁直接的专业量化投研助手，只输出关键结论与量化依据。"

    def __init__(self, config: LLMConfig, oauth_pool: "GPTOAuthPoolManager | None" = None):
        self.config = config
        self.oauth_pool = oauth_pool
        if self.oauth_pool:
            st = self.oauth_pool.settings
            if st.get("custom_base_url") and not self.config.base_url:
                self.config.base_url = st["custom_base_url"]
            if st.get("custom_api_key") and not self.config.api_key:
                self.config.api_key = st["custom_api_key"]
            if st.get("custom_model") and self.config.model == "deepseek-chat":
                self.config.model = st["custom_model"]

    def update_config(
        self,
        base_url: str,
        api_key: str,
        model: str,
        provider_mode: str | None = None,
        pool_strategy: str | None = None,
        pool_model: str | None = None,
        pinned_account_id: str | None = None,
    ) -> None:
        if base_url is not None:
            self.config.base_url = base_url.strip().rstrip("/")
        if api_key is not None and not api_key.strip().startswith("sk-***"):
            if api_key.strip() or base_url == "":
                self.config.api_key = api_key.strip()
        if model is not None and model.strip():
            self.config.model = model.strip()
        if self.oauth_pool:
            patch: dict[str, Any] = {
                "custom_base_url": self.config.base_url,
                "custom_model": self.config.model,
            }
            if api_key is not None and not api_key.strip().startswith("sk-***"):
                patch["custom_api_key"] = self.config.api_key
            if provider_mode is not None:
                patch["provider_mode"] = provider_mode
            if pool_strategy is not None:
                patch["pool_strategy"] = pool_strategy
            if pool_model is not None:
                patch["pool_model"] = pool_model
            if pinned_account_id is not None:
                patch["pinned_account_id"] = pinned_account_id
            self.oauth_pool.update_settings(patch)

    def status(self) -> dict[str, Any]:
        pool_sum = self.oauth_pool.pool_summary() if self.oauth_pool else None
        p_mode = pool_sum["settings"]["provider_mode"] if pool_sum else "auto"
        pool_active = pool_sum["active_accounts"] if pool_sum else 0
        pool_total = pool_sum["total_accounts"] if pool_sum else 0
        return {
            "enabled": bool((pool_active > 0 and p_mode in ("auto", "chatgpt_pool")) or self.config.enabled),
            "provider_mode": p_mode,
            "pool_active_accounts": pool_active,
            "pool_total_accounts": pool_total,
            "pool_avg_remaining_pct": pool_sum["avg_remaining_5h_pct"] if pool_sum else 0.0,
            "pool_model": pool_sum["settings"]["pool_model"] if pool_sum else "gpt-5.2",
            "pool_strategy": pool_sum["settings"]["pool_strategy"] if pool_sum else "least_used",
            "base_url": self.config.base_url,
            "model": self.config.model,
            "has_key": bool(self.config.api_key),
        }

    def _dispatch_llm(self, prompt: str, max_tokens: int = 560) -> dict[str, Any] | None:
        """Route prompt through Shared ChatGPT OAuth Pool or OpenAI-compatible API key, returning metadata."""
        p_mode = self.oauth_pool.settings.get("provider_mode", "auto") if self.oauth_pool else "openai_api"
        if p_mode == "local":
            return None

        pool_err: str | None = None
        if self.oauth_pool and p_mode in ("auto", "chatgpt_pool") and self.oauth_pool.has_available_accounts():
            try:
                res = self.oauth_pool.generate_with_pool(
                    instructions=self.SYSTEM_INSTRUCTIONS,
                    prompt=prompt,
                )
                acct = res.get("account") or {}
                badge = f"{res['model']} · 号池[{acct.get('label', 'GPT')} · 余{acct.get('remaining_5h_pct', 100):.0f}%]"
                return {
                    "source": "chatgpt_oauth",
                    "mode": "chatgpt_oauth",
                    "model": res["model"],
                    "model_badge": badge,
                    "account": acct,
                    "content": res["content"],
                }
            except Exception as ex:
                pool_err = str(ex)
                if p_mode == "chatgpt_pool" and not self.config.enabled:
                    raise RuntimeError(pool_err)

        if p_mode in ("auto", "openai_api") and self.config.enabled:
            content = self._call_openai_compat(prompt, max_tokens=max_tokens)
            return {
                "source": "llm",
                "mode": "llm",
                "model": self.config.model,
                "model_badge": f"{self.config.model} · API",
                "content": content,
            }

        if pool_err:
            raise RuntimeError(pool_err)
        return None

    def dispatch_vision(
        self,
        instructions: str,
        prompt: str,
        image_data_url: str,
        engine_pref: str = "auto",
        max_tokens: int = 1200,
    ) -> dict[str, Any] | None:
        """Route multimodal image understanding through ChatGPT OAuth Pool or Gemini/OpenAI Vision API."""
        pref = str(engine_pref or "auto").strip().lower()
        if pref == "local_ocr":
            return None

        p_mode = self.oauth_pool.settings.get("provider_mode", "auto") if self.oauth_pool else "openai_api"
        use_pool = pref == "gpt_pool" or (pref == "auto" and p_mode in ("auto", "chatgpt_pool"))
        use_api = pref == "api_vision" or (pref == "auto" and p_mode in ("auto", "openai_api"))

        errors: list[str] = []

        if use_pool and self.oauth_pool and self.oauth_pool.has_available_accounts():
            try:
                res = self.oauth_pool.generate_with_pool(
                    instructions=instructions,
                    prompt=prompt,
                    image_data_url=image_data_url,
                )
                acct = res.get("account") or {}
                badge = f"{res['model']} · GPT号池[{acct.get('label', 'GPT')} · 余{acct.get('remaining_5h_pct', 100):.0f}%]"
                return {
                    "source": "chatgpt_oauth",
                    "model": res["model"],
                    "model_badge": badge,
                    "account": acct,
                    "content": res["content"],
                }
            except Exception as ex:
                errors.append(f"GPT号池失败: {ex}")
                if pref == "gpt_pool":
                    raise RuntimeError(errors[-1])
        elif pref == "gpt_pool":
            raise RuntimeError("GPT 共享号池尚未登录可用账号，请点击「✨ GPT 号池」添加账号")

        if use_api and self.config.enabled:
            try:
                content = self._call_vision_api(instructions, prompt, image_data_url, max_tokens=max_tokens)
                is_gem = "generativelanguage.googleapis.com" in self.config.base_url.lower() or "gemini" in self.config.model.lower()
                tag = "Gemini 多模态API" if is_gem else "多模态 API"
                return {
                    "source": "vision_api",
                    "model": self.config.model,
                    "model_badge": f"{self.config.model} · {tag}",
                    "content": content,
                }
            except Exception as ex:
                errors.append(f"多模态API失败: {ex}")
                if pref == "api_vision":
                    raise RuntimeError(errors[-1])
        elif pref == "api_vision":
            raise RuntimeError("尚未配置多模态 API Key（支持 Gemini / OpenAI / Qwen-VL），请点击「✨ GPT 号池 → 备用 API Key」填写")

        if errors:
            raise RuntimeError(" ; ".join(errors))
        return None

    def _call_vision_api(
        self,
        instructions: str,
        prompt: str,
        image_data_url: str,
        max_tokens: int = 1200,
    ) -> str:
        """Call either native Google Gemini generateContent or OpenAI-compatible multimodal chat/completions."""
        base = self.config.base_url.rstrip("/")
        # Detect native Gemini REST endpoint (non-OpenAI-compat)
        if "generativelanguage.googleapis.com" in base.lower() and "/openai" not in base.lower():
            mime = "image/png"
            b64_data = image_data_url
            if image_data_url.startswith("data:"):
                hdr, _, b64_data = image_data_url.partition(",")
                if ";" in hdr:
                    mime = hdr[5:].split(";", 1)[0] or "image/png"
            model_name = self.config.model or "gemini-2.5-flash"
            if ":generateContent" in base:
                url = base
            else:
                ver_base = base if "/v1" in base else f"{base}/v1beta"
                url = f"{ver_base}/models/{model_name}:generateContent?key={self.config.api_key}"
            payload = {
                "system_instruction": {"parts": [{"text": instructions}]},
                "contents": [
                    {
                        "role": "user",
                        "parts": [
                            {"text": prompt},
                            {"inline_data": {"mime_type": mime, "data": b64_data}},
                        ],
                    }
                ],
                "generationConfig": {"temperature": 0.1, "maxOutputTokens": max_tokens},
            }
            req = urllib.request.Request(
                url,
                data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=45) as resp:
                body = json.loads(resp.read().decode("utf-8"))
            parts = (((body.get("candidates") or [{}])[0].get("content") or {}).get("parts") or [])
            text = "".join(str(p.get("text") or "") for p in parts).strip()
            if not text:
                raise RuntimeError("Gemini 返回空内容")
            return text

        # Standard OpenAI-compatible multimodal endpoint (OpenAI / Gemini v1beta/openai / Qwen-VL / OpenRouter)
        url = base if base.endswith("/chat/completions") else f"{base}/chat/completions"
        payload = {
            "model": self.config.model,
            "temperature": 0.1,
            "max_tokens": max_tokens,
            "messages": [
                {"role": "system", "content": instructions},
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {"type": "image_url", "image_url": {"url": image_data_url}},
                    ],
                },
            ],
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.config.api_key}",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=45) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        return str(body["choices"][0]["message"]["content"]).strip()

    def analyze_symbol(self, context: dict[str, Any], question: str = "") -> dict[str, Any]:
        """Generate a concise 4-dimension brief for a symbol using OAuth Pool, external LLM, or local fallback."""
        t0 = time.perf_counter()
        prompt = self._build_prompt(context, question)
        try:
            routed = self._dispatch_llm(prompt, max_tokens=520)
            if routed is not None:
                return {
                    **routed,
                    "latency_ms": round((time.perf_counter() - t0) * 1000, 1),
                    "ts": time.strftime("%H:%M:%S"),
                }
        except Exception as e:
            fallback = self._local_rule_summary(context, question=question)
            return {
                "source": "fallback",
                "mode": "fallback",
                "model": f"已自动降级本地引擎 ({e})",
                "model_badge": "本地量化容灾",
                "latency_ms": round((time.perf_counter() - t0) * 1000, 1),
                "content": fallback,
                "ts": time.strftime("%H:%M:%S"),
            }

        text = self._local_rule_summary(context, question=question)
        return {
            "source": "local",
            "mode": "rule_engine",
            "model": "本地量化分析引擎（右上角登录 ChatGPT OAuth 号池可启用 GPT-5 深度推理）",
            "model_badge": "量化引擎",
            "latency_ms": round((time.perf_counter() - t0) * 1000, 1),
            "content": text,
            "ts": time.strftime("%H:%M:%S"),
        }

    def analyze_segment(
        self,
        context: dict[str, Any],
        segment: dict[str, Any],
        question: str = "",
    ) -> dict[str, Any]:
        """Analyze a user-selected K-line segment (选中K线段落问AI)."""
        t0 = time.perf_counter()
        stats = self._compute_segment_metrics(segment, context.get("announcements") or [])
        prompt = self._build_segment_prompt(context, stats, question)

        try:
            routed = self._dispatch_llm(prompt, max_tokens=680)
            if routed is not None:
                return {
                    **routed,
                    "latency_ms": round((time.perf_counter() - t0) * 1000, 1),
                    "stats": stats,
                    "ts": time.strftime("%H:%M:%S"),
                }
        except Exception as e:
            fallback = self._local_segment_analysis(context, stats, question)
            return {
                "source": "fallback",
                "mode": "fallback",
                "model": f"已降级本地诊断 ({e})",
                "model_badge": "本地量化容灾",
                "latency_ms": round((time.perf_counter() - t0) * 1000, 1),
                "stats": stats,
                "content": fallback,
                "ts": time.strftime("%H:%M:%S"),
            }

        content = self._local_segment_analysis(context, stats, question)
        return {
            "source": "local",
            "mode": "quant_segment",
            "model": "本地K线形态与量价诊断引擎（接入共享 ChatGPT OAuth 号池可启用深度推理）",
            "model_badge": "量化引擎",
            "latency_ms": round((time.perf_counter() - t0) * 1000, 1),
            "stats": stats,
            "content": content,
            "ts": time.strftime("%H:%M:%S"),
        }

    def _compute_segment_metrics(
        self,
        segment: dict[str, Any],
        announcements: list[dict[str, Any]],
    ) -> dict[str, Any]:
        bars = segment.get("bars") or []
        prior_bars = segment.get("prior_bars") or []
        tf = segment.get("timeframe", "D")
        if not bars:
            return {"count": 0}

        start_t = str(bars[0].get("raw_time") or bars[0].get("time") or "")
        end_t = str(bars[-1].get("raw_time") or bars[-1].get("time") or "")
        first_open = float(bars[0]["open"])
        base_px = float(prior_bars[-1]["close"]) if prior_bars else first_open
        end_close = float(bars[-1]["close"])
        ret_pct = ((end_close / base_px - 1.0) * 100.0) if base_px > 0 else 0.0

        hi_bar = max(bars, key=lambda b: float(b["high"]))
        lo_bar = min(bars, key=lambda b: float(b["low"]))
        hi_px = float(hi_bar["high"])
        lo_px = float(lo_bar["low"])
        hi_time = str(hi_bar.get("raw_time") or hi_bar.get("time") or "")
        lo_time = str(lo_bar.get("raw_time") or lo_bar.get("time") or "")
        amp_pct = ((hi_px - lo_px) / max(lo_px, 1e-6)) * 100.0

        # Max drawdown inside segment
        peak = float(bars[0]["high"])
        max_dd_pct = 0.0
        up_bars = 0
        dn_bars = 0
        vols = [float(b.get("volume", 0.0)) for b in bars]
        amts = [float(b.get("amount", 0.0)) for b in bars]
        patterns: list[str] = []

        for idx, b in enumerate(bars):
            o, h, l, c = float(b["open"]), float(b["high"]), float(b["low"]), float(b["close"])
            peak = max(peak, h)
            if peak > 0:
                max_dd_pct = max(max_dd_pct, (peak - l) / peak * 100.0)
            if c >= o:
                up_bars += 1
            else:
                dn_bars += 1
            rng = max(h - l, 1e-6)
            body = abs(c - o)
            upper_wick = h - max(o, c)
            lower_wick = min(o, c) - l
            bt = str(b.get("raw_time") or b.get("time") or "")[:10]
            if lower_wick >= rng * 0.55 and body <= rng * 0.32 and len(patterns) < 4:
                patterns.append(f"{bt} 长下影探底承接")
            elif upper_wick >= rng * 0.55 and body <= rng * 0.32 and len(patterns) < 4:
                patterns.append(f"{bt} 长上影抛压试盘")
            elif idx > 0 and len(patterns) < 4:
                po, pc = float(bars[idx - 1]["open"]), float(bars[idx - 1]["close"])
                if pc < po and c > o and c > po and o <= pc:
                    patterns.append(f"{bt} 阳包阴反包信号")
                elif pc > po and c < o and c < po and o >= pc:
                    patterns.append(f"{bt} 阴包阳短线转弱")

        avg_vol = sum(vols) / len(vols) if vols else 0.0
        prior_vols = [float(b.get("volume", 0.0)) for b in prior_bars if float(b.get("volume", 0.0)) > 0]
        prior_avg_vol = (sum(prior_vols) / len(prior_vols)) if prior_vols else avg_vol
        vol_ratio_vs_prior = (avg_vol / prior_avg_vol) if prior_avg_vol > 0 else 1.0

        # Volume on up vs down candles
        up_vols = [float(b.get("volume", 0.0)) for b in bars if float(b["close"]) >= float(b["open"])]
        dn_vols = [float(b.get("volume", 0.0)) for b in bars if float(b["close"]) < float(b["open"])]
        avg_up_v = (sum(up_vols) / len(up_vols)) if up_vols else 0.0
        avg_dn_v = (sum(dn_vols) / len(dn_vols)) if dn_vols else 0.0
        up_dn_vol_ratio = (avg_up_v / avg_dn_v) if avg_dn_v > 0 else 1.0

        # Match announcements near [start_t[:10], end_t[:10]]
        s_day = start_t[:10]
        e_day = end_t[:10]
        matched_anns = [
            a for a in announcements
            if s_day <= str(a.get("report_date", ""))[:10] <= e_day
        ]
        if not matched_anns:
            matched_anns = announcements[:3]

        return {
            "timeframe": tf,
            "count": len(bars),
            "start_time": start_t,
            "end_time": end_t,
            "start_price": round(first_open, 2),
            "end_price": round(end_close, 2),
            "return_pct": round(ret_pct, 2),
            "high": round(hi_px, 2),
            "high_time": hi_time,
            "low": round(lo_px, 2),
            "low_time": lo_time,
            "amplitude_pct": round(amp_pct, 2),
            "max_drawdown_pct": round(max_dd_pct, 2),
            "up_bars": up_bars,
            "down_bars": dn_bars,
            "total_amount_yi": round(sum(amts) / 1e8, 2),
            "vol_vs_prior": round(vol_ratio_vs_prior, 2),
            "up_dn_vol_ratio": round(up_dn_vol_ratio, 2),
            "patterns": patterns,
            "matched_announcements": matched_anns[:4],
        }

    def _build_segment_prompt(self, ctx: dict[str, Any], st: dict[str, Any], question: str) -> str:
        q = ctx.get("quote") or {}
        funda = ctx.get("fundamental") or {}
        anns = st.get("matched_announcements") or []
        ann_txt = "\n".join(f"- [{a.get('report_date')}] {a.get('title')}" for a in anns) or "区间内暂无重大公司公告"
        pat_txt = "、".join(st.get("patterns") or []) or "常规震荡K线组合"
        user_q = question.strip() or "请深度复盘这段选中K线的走势原因、量价主力结构以及后续关键支撑压力位。"

        return f"""你是顶级量化交易员与A股波段投研专家。用户在K线图上框选了一段特定区间向你提问，请基于真实行情与公告数据给出精准、有洞察力的回答。

=== 标的与框选区间统计 ===
标的：{q.get('name')} ({q.get('code')}) · 所属行业：{funda.get('industry', '--')} · 周期：{st.get('timeframe')}
框选范围：{st.get('start_time')} 至 {st.get('end_time')}（共 {st.get('count')} 根K线）
区间起点/终点：{st.get('start_price')} -> {st.get('end_price')} | 区间涨跌：{st.get('return_pct'):+.2f}%
区间最高：{st.get('high')} ({st.get('high_time')}) | 区间最低：{st.get('low')} ({st.get('low_time')})
区间振幅：{st.get('amplitude_pct')}% | 区间内最大回撤：{st.get('max_drawdown_pct')}%
阴阳线比：{st.get('up_bars')} 阳 / {st.get('down_bars')} 阴 | 累计成交额：{st.get('total_amount_yi')} 亿
均量较前序基准变化：{st.get('vol_vs_prior')}x | 阳线均量/阴线均量比：{st.get('up_dn_vol_ratio')}x
识别到的K线特征：{pat_txt}

=== 同期/近期公司公告 ===
{ann_txt}

=== 用户问题 ===
{user_q}

请分 4 点简明专业作答（支持加粗重点数值）：
1. 【阶段趋势定性】
2. 【量价结构与资金行为】
3. 【消息/基本面催化】
4. 【关键点位与应对推演】"""

    def _local_segment_analysis(self, ctx: dict[str, Any], st: dict[str, Any], question: str) -> str:
        if not st or st.get("count", 0) == 0:
            return "未检测到有效的K线框选段落，请在图表上拖动选中至少 2 根K线。"

        q = ctx.get("quote") or {}
        funda = ctx.get("fundamental") or {}
        ret = st["return_pct"]
        vr = st["vol_vs_prior"]
        uv = st["up_dn_vol_ratio"]
        hi, lo, end_p = st["high"], st["low"], st["end_price"]
        mid_pivot = round((hi + lo + end_p) / 3.0, 2)
        fib_618 = round(hi - (hi - lo) * 0.382, 2)

        if ret >= 6.0:
            phase = f"**强势主升波段（{ret:+.2f}%）**，区间共 {st['count']} 根K线（{st['up_bars']}阳/{st['down_bars']}阴），重心显著上移"
        elif ret >= 1.5:
            phase = f"**震荡攀升结构（{ret:+.2f}%）**，低点 {lo:.2f} 逐步抬高至 {end_p:.2f}，多头占优"
        elif ret <= -6.0:
            phase = f"**波段回调消化期（{ret:+.2f}%）**，自高点 {hi:.2f} 回撤至 {lo:.2f}（最大回撤 {st['max_drawdown_pct']:.2f}%）"
        elif ret <= -1.5:
            phase = f"**弱势震荡整固（{ret:+.2f}%）**，{st['down_bars']} 根阴线压制短线斜率"
        else:
            phase = f"**箱体横盘蓄势（{ret:+.2f}%，振幅 {st['amplitude_pct']:.2f}%）**，多空围绕中枢 {mid_pivot:.2f} 充分换手"

        if vr >= 1.35 and uv >= 1.15:
            vp_desc = f"区间均量较前序放大 **{vr:.2f}x**，且**阳线放量、阴线缩量（阳/阴均量比 {uv:.2f}x）**，累计成交 {st['total_amount_yi']:.2f}亿，典型主动性资金承接推升特征。"
        elif vr >= 1.35 and uv < 0.9:
            vp_desc = f"区间均量放大 **{vr:.2f}x**，但**阴线成交重于阳线（阳/阴均量比 {uv:.2f}x）**，显示高点 {hi:.2f} 一带存在分歧兑现盘。"
        elif vr <= 0.8:
            vp_desc = f"区间显著缩量（较前序仅 **{vr:.2f}x**，总成交 {st['total_amount_yi']:.2f}亿），抛压趋于衰竭，属于典型的地量洗盘/缩量整固形态。"
        else:
            vp_desc = f"量能温和均衡（较前序 **{vr:.2f}x**，阳/阴均量比 **{uv:.2f}x**），筹码换手平稳。"

        pats = "；".join(st.get("patterns") or []) or "未见极端反转刺透信号，延续通道运行"
        anns = st.get("matched_announcements") or []
        if anns:
            ann_str = f"同期检索到官方公告：《{anns[0]['title'][:34]}》({anns[0]['report_date']})，与【{funda.get('industry', '所属板块')}】资金共振。"
        else:
            ann_str = f"该时间窗内无突发利空/利好公告，走势主要由【{funda.get('industry', '板块')}】情绪与技术面资金驱动。"

        q_focus = f"\n> 针对提问「{question.strip()}」：" if question.strip() else ""
        return (
            f"**📊 框选区间诊断：{q.get('name', '')} ({st['start_time']} ~ {st['end_time']} · {st['count']}根K线)**{q_focus}\n"
            f"1. **【阶段趋势与形态】**：{phase}。微观K线特征：{pats}。\n"
            f"2. **【量价与主力结构】**：{vp_desc}\n"
            f"3. **【公告与基本面关联】**：{ann_str}（当前 PE-TTM {funda.get('pe_ttm', '--')}，ROE {funda.get('roe_ttm', '--')}%）。\n"
            f"4. **【后续关键点位推演】**：本段箱体强支撑在 **{lo:.2f}**，0.382 回撤观察位 **{fib_618:.2f}**，上方突破确认阻力位 **{hi:.2f}**（带量站稳 {hi:.2f} 则打开新一轮波段空间，跌破 {lo:.2f} 需收缩仓位防守）。"
        )

    def _build_prompt(self, ctx: dict[str, Any], question: str) -> str:
        q = ctx.get("quote") or {}
        tech = ctx.get("tech") or {}
        funda = ctx.get("fundamental") or {}
        mkt = ctx.get("market") or {}
        sec = ctx.get("sector") or {}
        anns = ctx.get("announcements") or []
        alerts = ctx.get("recent_alerts") or []
        note = ctx.get("note") or {}

        ann_lines = "\n".join(f"- [{a.get('report_date')}] {a.get('title')}" for a in anns[:5]) or "近期无重大公告"
        alert_lines = "\n".join(f"- [{a.get('time')}] {a.get('kind')}: {a.get('message')}" for a in alerts[:5]) or "暂无异动"

        user_q = f"\n用户追问：{question}" if question else ""
        return f"""你是一位极简、实战派的 A 股波段投研助手。请基于以下【实时四维数据】，用极其清晰的大白话给出波段决策参考。
要求：
1. 严格分 4 条短句（每条不超过 55 字）：【技术面（重点看MA5/布林带/放量）】【情绪与板块】【基本面与公告】【当前盯盘要点】；
2. 结论直接、重点加粗，绝不说废话，不构成投资建议。

=== 实时行情与技术面 ===
标的：{q.get('name')} ({q.get('code')}) | 时钟：{q.get('ts')}
现价：{q.get('latest')} ({q.get('change_pct')}%), 振幅：{q.get('amplitude_pct')}%, 成交额：{round((q.get('amount') or 0)/1e8, 2)}亿
日线MA5：{tech.get('ma5')} (偏离 {tech.get('ma5_dist_pct')}%, 状态：{tech.get('ma5_state')})
日线MA10：{tech.get('ma10')} | MA20(布林中轨)：{tech.get('boll_mid')}
布林带(20,2)：上轨 {tech.get('boll_up')} / 下轨 {tech.get('boll_dn')} / 位置：{tech.get('boll_state')} / 带宽 {tech.get('boll_width_pct')}%
实时量比：{tech.get('live_vol_ratio')} | 五档委比：{q.get('imbalance')}%

=== 大盘与所属板块情绪 ===
全市场情绪：{mkt.get('mood_label')} (温度 {mkt.get('temperature')}, 上涨 {mkt.get('up_count')} / 下跌 {mkt.get('down_count')}, 涨停 {mkt.get('limit_up_count')} / 跌停 {mkt.get('limit_down_count')})
所属行业：{funda.get('industry')} | 行业涨跌：{sec.get('avg_pct')}% (上涨比 {sec.get('up_ratio')}%, 领涨 {sec.get('leader_name')} {sec.get('leader_pct')}%)

=== 基本面摘要 ===
总市值：{funda.get('market_cap_yi')}亿 | PE(TTM)：{funda.get('pe_ttm')} | PB：{funda.get('pb_mrq')} | ROE：{funda.get('roe_ttm')}%
核心概念：{', '.join(funda.get('concepts', [])[:6])}

=== 近期公告 ===
{ann_lines}

=== 盘中异动记录 ===
{alert_lines}

=== 个人观察备忘 ===
{note.get('note') or '无'}
{user_q}
"""

    def _call_openai_compat(self, prompt: str, max_tokens: int = 480) -> str:
        url = self.config.base_url
        if not url.endswith("/chat/completions"):
            url = f"{url}/chat/completions"
        payload = {
            "model": self.config.model,
            "temperature": 0.3,
            "max_tokens": max_tokens,
            "messages": [
                {"role": "system", "content": "你是简洁直接的专业量化投研助手，只输出关键结论与量化依据。"},
                {"role": "user", "content": prompt},
            ],
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.config.api_key}",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=25) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        return body["choices"][0]["message"]["content"].strip()

    def _local_rule_summary(self, ctx: dict[str, Any], question: str = "") -> str:
        q = ctx.get("quote") or {}
        tech = ctx.get("tech") or {}
        funda = ctx.get("fundamental") or {}
        mkt = ctx.get("market") or {}
        sec = ctx.get("sector") or {}
        anns = ctx.get("announcements") or []

        ma5_dist = tech.get("ma5_dist_pct", 0.0)
        ma5_val = tech.get("ma5", 0.0)
        ma5_desc = (
            f"正贴近 **MA5({ma5_val:.2f}，偏离 {ma5_dist:+.2f}%)**，处于波段关键决策位"
            if abs(ma5_dist) <= 0.6
            else (
                f"位于 **MA5({ma5_val:.2f})** 上方 {ma5_dist:+.2f}%，短线偏强"
                if ma5_dist > 0
                else f"位于 **MA5({ma5_val:.2f})** 下方 {ma5_dist:+.2f}%，短线偏弱"
            )
        )
        vol_r = tech.get("live_vol_ratio", 1.0)
        vol_desc = f"量比 **{vol_r:.2f}**（明显放量）" if vol_r >= 1.5 else f"量比 **{vol_r:.2f}**（量能平稳）"

        sec_desc = (
            f"所属【{funda.get('industry', '--')}】均值 {sec.get('avg_pct', 0):+.2f}%（上涨比 {sec.get('up_ratio', 0):.0f}%）"
            if sec
            else f"所属行业 {funda.get('industry', '--')}"
        )
        ann_desc = f"最新公告：《{anns[0]['title'][:28]}》({anns[0]['report_date']})" if anns else "近期无突发公司公告"
        q_prefix = f"针对「{question.strip()}」：\n" if question.strip() else ""

        lines = [
            f"1. **【技术面】** 现价 **{q.get('latest', 0):.2f}**（{q.get('change_pct', 0):+.2f}%），{ma5_desc}；布林带「{tech.get('boll_state', '--')}」（中轨 {tech.get('boll_mid', 0):.2f}），{vol_desc}。",
            f"2. **【情绪与板块】** 大盘情绪「{mkt.get('mood_label', '--')}」（温度 {mkt.get('temperature', 0)}，涨 {mkt.get('up_count', 0)} / 跌 {mkt.get('down_count', 0)}）；{sec_desc}。",
            f"3. **【基本面与公告】** 总市值 **{funda.get('market_cap_yi', 0):.0f}亿**，PE(TTM) **{funda.get('pe_ttm', 0):.1f}**，ROE **{funda.get('roe_ttm', 0):.1f}%**；{ann_desc}。",
            f"4. **【盯盘要点】** 重点观察 **MA5({ma5_val:.2f})** 得失与上轨 **{tech.get('boll_up', 0):.2f}** / 下轨 **{tech.get('boll_dn', 0):.2f}** 支撑阻力（支持使用左侧「✨框选K线问AI」针对任意波段深入复盘）。",
        ]
        return q_prefix + "\n".join(lines)
