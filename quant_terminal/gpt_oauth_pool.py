"""Multi-Account Shared ChatGPT OAuth Subscription Pool & Load-Balancing Router.

Supports team-shared ChatGPT Plus / Pro / Team / Business OAuth subscriptions:
1. OAuth 2.0 Authorization Code + PKCE (`auth.openai.com/oauth/authorize`) with:
   - Automatic loopback listener on `127.0.0.1:1455` when authorizing locally or via SSH port-forward
   - Remote callback URL / code paste when teammates authorize from public browsers
2. OAuth 2.0 Device Code Flow (`auth.openai.com/api/accounts/deviceauth/*`) for zero-redirect login
3. Direct `~/.codex/auth.json` / Refresh Token / Access Token import
4. Live 5h & Weekly sliding-window quota sync (`chatgpt.com/backend-api/wham/usage`)
5. Smart account pool scheduling (`least_used`, `round_robin`, `priority_failover`, `pinned`),
   per-account locked token auto-refresh, and automatic 429/401 failover across accounts.
"""

from __future__ import annotations

import base64
import hashlib
import json
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any

from .storage import TickStore

OPENAI_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann"
OPENAI_AUTH_URL = "https://auth.openai.com/oauth/authorize"
OPENAI_TOKEN_URL = "https://auth.openai.com/oauth/token"
OPENAI_REDIRECT_URI = "http://localhost:1455/auth/callback"
OPENAI_SCOPE = "openid profile email offline_access"

OPENAI_DEVICE_USERCODE_URL = "https://auth.openai.com/api/accounts/deviceauth/usercode"
OPENAI_DEVICE_TOKEN_URL = "https://auth.openai.com/api/accounts/deviceauth/token"
OPENAI_DEVICE_VERIFY_URL = "https://auth.openai.com/codex/device"
OPENAI_DEVICE_REDIRECT_URI = "https://auth.openai.com/api/accounts/deviceauth/callback"

CODEX_RESPONSES_URL = "https://chatgpt.com/backend-api/codex/responses"
CODEX_USAGE_URL = "https://chatgpt.com/backend-api/wham/usage"

POOL_MODELS: list[dict[str, str]] = [
    {"id": "gpt-5.2", "name": "GPT-5.2 · 旗舰通用投研推理 (推荐)"},
    {"id": "gpt-5.3-codex", "name": "GPT-5.3-Codex · 深度量化与逻辑推演"},
    {"id": "gpt-5.2-codex", "name": "GPT-5.2-Codex · 高速结构化复盘"},
    {"id": "gpt-5", "name": "GPT-5 · 均衡综合分析"},
    {"id": "codex-mini-latest", "name": "Codex-Mini · 极速低耗额度模式"},
]

POOL_STRATEGIES: list[dict[str, str]] = [
    {"id": "least_used", "name": "剩余额度优先 (自动挑最充裕账号)"},
    {"id": "round_robin", "name": "多人轮询均摊 (Round-Robin)"},
    {"id": "priority_failover", "name": "主备顺延 (耗尽自动切下一号)"},
    {"id": "pinned", "name": "固定优先指定账号 (超限自动兜底)"},
]


def _b64url_nopad(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def decode_jwt_claims(token: str) -> dict[str, Any]:
    """Decode unverified JWT payload claims to extract email, account_id, plan_type, and exp."""
    if not token or token.count(".") < 2:
        return {}
    try:
        payload_b64 = token.split(".")[1]
        pad = "=" * ((4 - len(payload_b64) % 4) % 4)
        raw = base64.urlsafe_b64decode((payload_b64 + pad).encode("ascii"))
        data = json.loads(raw.decode("utf-8", errors="replace"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def mask_email(email: str) -> str:
    if not email or "@" not in email:
        return email or "未识别邮箱"
    local, dom = email.split("@", 1)
    if len(local) <= 2:
        masked_local = local[:1] + "***"
    else:
        masked_local = f"{local[:2]}***{local[-1:]}"
    return f"{masked_local}@{dom}"


class GPTOAuthPoolManager:
    """Thread-safe manager for multiple shared ChatGPT OAuth accounts with quota-aware load balancing."""

    SETTINGS_CACHE_KEY = "ai_router_settings_v1"

    def __init__(self, store: TickStore):
        self.store = store
        self._lock = threading.RLock()
        self._acct_locks: dict[str, threading.Lock] = {}
        self._rr_cursor: int = 0

        # Pending login sessions (PKCE & Device Code)
        self._pending_pkce: dict[str, dict[str, Any]] = {}
        self._pending_device: dict[str, dict[str, Any]] = {}
        self._loopback_httpd: HTTPServer | None = None
        self._loopback_last_needed: float = 0.0

        # Load accounts & router settings from SQLite
        self._accounts: dict[str, dict[str, Any]] = {
            a["id"]: a for a in self.store.load_oauth_accounts()
        }
        saved_cfg = self.store.load_hub_cache(self.SETTINGS_CACHE_KEY) or {}
        self.settings: dict[str, Any] = {
            "provider_mode": saved_cfg.get("provider_mode", "auto"),  # auto | chatgpt_pool | openai_api | local
            "pool_strategy": saved_cfg.get("pool_strategy", "least_used"),
            "pool_model": saved_cfg.get("pool_model", "gpt-5.2"),
            "pinned_account_id": saved_cfg.get("pinned_account_id", ""),
            "custom_base_url": saved_cfg.get("custom_base_url", ""),
            "custom_api_key": saved_cfg.get("custom_api_key", ""),
            "custom_model": saved_cfg.get("custom_model", "deepseek-chat"),
        }

    def _get_acct_lock(self, acct_id: str) -> threading.Lock:
        with self._lock:
            lk = self._acct_locks.get(acct_id)
            if lk is None:
                lk = threading.Lock()
                self._acct_locks[acct_id] = lk
            return lk

    def update_settings(self, patch: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            for k in (
                "provider_mode",
                "pool_strategy",
                "pool_model",
                "pinned_account_id",
                "custom_base_url",
                "custom_model",
            ):
                if k in patch and patch[k] is not None:
                    self.settings[k] = str(patch[k]).strip()
            if "custom_api_key" in patch and patch["custom_api_key"] is not None:
                val = str(patch["custom_api_key"]).strip()
                # Preserve existing key if UI submits empty masked placeholder
                if val and not val.startswith("sk-***"):
                    self.settings["custom_api_key"] = val
                elif val == "":
                    self.settings["custom_api_key"] = ""
            self.store.save_hub_cache(self.SETTINGS_CACHE_KEY, self.settings)
            return dict(self.settings)

    # =========================================================================
    # 1. ACCOUNT METADATA EXTRACTION & PUBLIC SANITIZATION
    # =========================================================================
    def _extract_identity(self, tokens: dict[str, Any]) -> dict[str, Any]:
        id_claims = decode_jwt_claims(tokens.get("id_token", ""))
        acc_claims = decode_jwt_claims(tokens.get("access_token", ""))

        auth_ns_id = id_claims.get("https://api.openai.com/auth") or {}
        auth_ns_ac = acc_claims.get("https://api.openai.com/auth") or {}
        prof_ns = acc_claims.get("https://api.openai.com/profile") or {}

        email = (
            id_claims.get("email")
            or prof_ns.get("email")
            or acc_claims.get("email")
            or ""
        )
        name = id_claims.get("name") or prof_ns.get("name") or ""
        account_id = (
            tokens.get("account_id")
            or auth_ns_ac.get("chatgpt_account_id")
            or auth_ns_id.get("chatgpt_account_id")
            or ""
        )
        plan_type = (
            auth_ns_ac.get("chatgpt_plan_type")
            or auth_ns_id.get("chatgpt_plan_type")
            or "plus"
        )
        exp = float(acc_claims.get("exp") or id_claims.get("exp") or 0.0)
        if exp <= 0 and tokens.get("expires_in"):
            exp = time.time() + float(tokens["expires_in"])
        elif exp <= 0:
            exp = time.time() + 3600.0

        user_sub = (
            auth_ns_ac.get("chatgpt_user_id")
            or auth_ns_id.get("chatgpt_user_id")
            or id_claims.get("sub")
            or acc_claims.get("sub")
            or email
        )
        return {
            "email": str(email),
            "name": str(name),
            "account_id": str(account_id),
            "plan_type": str(plan_type).lower(),
            "expires_at": exp,
            "subject": str(user_sub),
        }

    def _compute_account_status(self, acct: dict[str, Any], now: float | None = None) -> str:
        now = now or time.time()
        if not acct.get("enabled", True):
            return "disabled"
        if float(acct.get("cooldown_until") or 0.0) > now:
            return "cooling"
        q = acct.get("quota") or {}
        if q.get("limit_reached") and float(q.get("primary_reset_at") or 0.0) > now:
            return "cooling"
        exp = float(acct.get("expires_at") or 0.0)
        if exp > 0 and exp < now and not acct.get("refresh_token"):
            return "expired"
        if acct.get("last_error") and "invalid_grant" in str(acct.get("last_error")).lower():
            return "expired"
        return "active"

    def _public_account_view(self, acct: dict[str, Any]) -> dict[str, Any]:
        """Return sanitized account info (NEVER exposing raw access_token / refresh_token to shared browsers)."""
        now = time.time()
        q = acct.get("quota") or {}
        st = acct.get("stats") or {}
        status = self._compute_account_status(acct, now=now)

        # Auto-heal display if reset window already passed
        p_reset = float(q.get("primary_reset_at") or 0.0)
        p_used = float(q.get("primary_used_pct") or 0.0)
        if p_reset > 0 and p_reset <= now:
            p_used = 0.0

        s_reset = float(q.get("secondary_reset_at") or 0.0)
        s_used = float(q.get("secondary_used_pct") or 0.0)
        if s_reset > 0 and s_reset <= now:
            s_used = 0.0

        rem_5h = max(0.0, min(100.0, round(100.0 - p_used, 1)))
        rem_wk = max(0.0, min(100.0, round(100.0 - s_used, 1)))
        cooldown_rem = max(0, int(float(acct.get("cooldown_until") or 0.0) - now))

        return {
            "id": acct["id"],
            "label": acct.get("label") or mask_email(acct.get("email", "")),
            "owner": acct.get("owner") or "",
            "email_masked": mask_email(acct.get("email", "")),
            "account_id_short": (acct.get("account_id") or "")[:8],
            "plan_type": (acct.get("plan_type") or "plus").upper(),
            "enabled": bool(acct.get("enabled", True)),
            "priority": int(acct.get("priority") or 100),
            "status": status,
            "has_refresh_token": bool(acct.get("refresh_token")),
            "expires_at": float(acct.get("expires_at") or 0.0),
            "cooldown_remaining_s": cooldown_rem,
            "quota": {
                "primary_used_pct": round(p_used, 1),
                "remaining_5h_pct": rem_5h,
                "primary_reset_at": p_reset,
                "secondary_used_pct": round(s_used, 1),
                "remaining_week_pct": rem_wk,
                "secondary_reset_at": s_reset,
                "updated_at": q.get("updated_at", 0.0),
            },
            "stats": {
                "total_requests": int(st.get("total_requests") or 0),
                "success_requests": int(st.get("success_requests") or 0),
                "failover_hits": int(st.get("failover_hits") or 0),
                "total_chars": int(st.get("total_chars") or 0),
            },
            "last_error": acct.get("last_error") or "",
            "last_used_at": float(acct.get("last_used_at") or 0.0),
            "created_at": float(acct.get("created_at") or 0.0),
        }

    def pool_summary(self) -> dict[str, Any]:
        with self._lock:
            self._cleanup_expired_sessions()
            views = [self._public_account_view(a) for a in self._accounts.values()]
            views.sort(key=lambda x: (x["priority"], x["created_at"]))

            active_accts = [v for v in views if v["status"] == "active"]
            cooling_accts = [v for v in views if v["status"] == "cooling"]
            avg_rem_5h = (
                round(sum(v["quota"]["remaining_5h_pct"] for v in active_accts) / len(active_accts), 1)
                if active_accts
                else 0.0
            )
            total_reqs = sum(v["stats"]["total_requests"] for v in views)

            pending_list = [
                {
                    "state": s["state"],
                    "kind": "pkce",
                    "label": s.get("label", ""),
                    "owner": s.get("owner", ""),
                    "status": s.get("status", "pending"),
                    "error": s.get("error", ""),
                    "account_id": s.get("result_account_id", ""),
                    "loopback_listening": bool(self._loopback_httpd is not None),
                }
                for s in self._pending_pkce.values()
            ] + [
                {
                    "session_id": d["session_id"],
                    "kind": "device",
                    "user_code": d.get("user_code", ""),
                    "verify_url": OPENAI_DEVICE_VERIFY_URL,
                    "status": d.get("status", "pending"),
                    "error": d.get("error", ""),
                    "account_id": d.get("result_account_id", ""),
                }
                for d in self._pending_device.values()
            ]

            return {
                "total_accounts": len(views),
                "active_accounts": len(active_accts),
                "cooling_accounts": len(cooling_accts),
                "avg_remaining_5h_pct": avg_rem_5h,
                "total_pool_requests": total_reqs,
                "accounts": views,
                "pending_sessions": pending_list,
                "models": POOL_MODELS,
                "strategies": POOL_STRATEGIES,
                "settings": {
                    "provider_mode": self.settings["provider_mode"],
                    "pool_strategy": self.settings["pool_strategy"],
                    "pool_model": self.settings["pool_model"],
                    "pinned_account_id": self.settings["pinned_account_id"],
                    "custom_base_url": self.settings["custom_base_url"],
                    "custom_model": self.settings["custom_model"],
                    "has_custom_key": bool(self.settings.get("custom_api_key")),
                },
            }

    def _cleanup_expired_sessions(self) -> None:
        now = time.time()
        for k in [k for k, v in self._pending_pkce.items() if now - v.get("created_at", 0) > 600]:
            self._pending_pkce.pop(k, None)
        for k in [k for k, v in self._pending_device.items() if now - v.get("created_at", 0) > 600]:
            self._pending_device.pop(k, None)

    # =========================================================================
    # 2. OAUTH 2.0 PKCE LOGIN (LOCAL LOOPBACK 1455 + REMOTE URL PASTE)
    # =========================================================================
    def _ensure_loopback_listener(self) -> bool:
        """Try binding 127.0.0.1:1455 so local or SSH-forwarded browsers complete OAuth automatically."""
        with self._lock:
            self._loopback_last_needed = time.time()
            if self._loopback_httpd is not None:
                return True

            mgr = self

            class CallbackHandler(BaseHTTPRequestHandler):
                def log_message(self, fmt: str, *args: Any) -> None:
                    pass

                def do_GET(self) -> None:
                    parsed = urllib.parse.urlparse(self.path)
                    if not parsed.path.endswith("/callback"):
                        self.send_response(404)
                        self.end_headers()
                        return
                    qs = urllib.parse.parse_qs(parsed.query)
                    err = qs.get("error", [""])[0]
                    code = qs.get("code", [""])[0]
                    st = qs.get("state", [""])[0]
                    if err:
                        body_html = mgr._render_callback_html(False, f"OpenAI 返回错误: {err}")
                    elif not code:
                        body_html = mgr._render_callback_html(False, "未检测到授权 code 参数")
                    else:
                        try:
                            acct = mgr.complete_pkce_callback(self.path, state_hint=st)
                            body_html = mgr._render_callback_html(
                                True,
                                f"账号「{acct['label']}」({acct['plan_type']}) 已成功加入 iFinD 共享号池！",
                            )
                        except Exception as ex:
                            body_html = mgr._render_callback_html(False, f"Token 兑换失败: {ex}")
                    raw = body_html.encode("utf-8")
                    self.send_response(200)
                    self.send_header("Content-Type", "text/html; charset=utf-8")
                    self.send_header("Content-Length", str(len(raw)))
                    self.end_headers()
                    self.wfile.write(raw)

            try:
                httpd = HTTPServer(("127.0.0.1", 1455), CallbackHandler)
                httpd.timeout = 1.0
                self._loopback_httpd = httpd

                def _serve_loop() -> None:
                    try:
                        while time.time() - mgr._loopback_last_needed < 620:
                            httpd.handle_request()
                    except Exception:
                        pass
                    finally:
                        with mgr._lock:
                            try:
                                httpd.server_close()
                            except Exception:
                                pass
                            if mgr._loopback_httpd is httpd:
                                mgr._loopback_httpd = None

                threading.Thread(target=_serve_loop, name="OAuthLoopback1455", daemon=True).start()
                return True
            except OSError:
                return False

    @staticmethod
    def _render_callback_html(ok: bool, message: str) -> str:
        color = "#10b981" if ok else "#f43f5e"
        icon = "✓" if ok else "✕"
        return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>ChatGPT OAuth 号池授权</title>
<style>
body{{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#07090e;color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif;}}
.card{{background:#131722;border:1px solid #2a3146;border-radius:14px;padding:32px 36px;max-width:420px;text-align:center;box-shadow:0 24px 64px rgba(0,0,0,.75);}}
.ico{{width:52px;height:52px;border-radius:50%;margin:0 auto 14px;display:flex;align-items:center;justify-content:center;font-size:26px;font-weight:700;background:{color}22;color:{color};border:1px solid {color}66;}}
h2{{margin:0 0 8px;font-size:18px;color:#fff;}} p{{margin:0;font-size:13.5px;color:#94a3b8;line-height:1.55;}}
</style></head><body><div class="card"><div class="ico">{icon}</div>
<h2>{"授权入池成功" if ok else "授权未完成"}</h2><p>{message}</p>
<p style="margin-top:14px;font-size:12px;color:#64748b;">您现在可以关闭此浏览器标签页返回量化终端。</p>
<script>setTimeout(()=>{{try{{window.close();}}catch(_){{}}}}, 2200);</script></div></body></html>"""

    def start_pkce_login(
        self,
        label: str = "",
        owner: str = "",
        force_login: bool = True,
    ) -> dict[str, Any]:
        """Generate OAuth 2.0 PKCE authorization URL for adding a new ChatGPT subscription account."""
        code_verifier = _b64url_nopad(secrets.token_bytes(48))
        code_challenge = _b64url_nopad(hashlib.sha256(code_verifier.encode("ascii")).digest())
        state = _b64url_nopad(secrets.token_bytes(24))

        params = {
            "response_type": "code",
            "client_id": OPENAI_CLIENT_ID,
            "redirect_uri": OPENAI_REDIRECT_URI,
            "scope": OPENAI_SCOPE,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
            "id_token_add_organizations": "true",
            "codex_cli_simplified_flow": "true",
            "originator": "codex_cli_rs",
            "state": state,
        }
        if force_login:
            params["prompt"] = "login"

        auth_url = f"{OPENAI_AUTH_URL}?{urllib.parse.urlencode(params)}"
        loopback_ok = self._ensure_loopback_listener()

        with self._lock:
            self._cleanup_expired_sessions()
            self._pending_pkce[state] = {
                "state": state,
                "code_verifier": code_verifier,
                "label": label.strip(),
                "owner": owner.strip(),
                "status": "pending",
                "error": "",
                "result_account_id": "",
                "created_at": time.time(),
            }

        return {
            "state": state,
            "auth_url": auth_url,
            "redirect_uri": OPENAI_REDIRECT_URI,
            "loopback_listening": loopback_ok,
        }

    def complete_pkce_callback(
        self,
        callback_url_or_code: str,
        state_hint: str = "",
        label: str = "",
        owner: str = "",
    ) -> dict[str, Any]:
        """Exchange callback URL (`http://localhost:1455/auth/callback?code=...&state=...`) or raw code for tokens."""
        raw = callback_url_or_code.strip()
        if not raw:
            raise ValueError("请粘贴授权回调链接或 code 参数")

        code = ""
        st = state_hint.strip()
        if "://" in raw or raw.startswith("/") or "code=" in raw:
            q_part = urllib.parse.urlparse(raw).query if ("?" in raw) else raw.lstrip("?")
            qs = urllib.parse.parse_qs(q_part)
            if qs.get("error"):
                raise ValueError(f"授权被拒绝: {qs['error'][0]}")
            code = qs.get("code", [""])[0].strip()
            st = st or qs.get("state", [""])[0].strip()
        else:
            code = raw

        if not code:
            raise ValueError("未能从输入内容中解析到有效的授权 code")

        with self._lock:
            sess = self._pending_pkce.get(st)
            if sess is None and self._pending_pkce:
                # Fallback to most recent pending PKCE session if user pasted bare code without state
                pending_sorted = sorted(
                    [v for v in self._pending_pkce.values() if v.get("status") == "pending"],
                    key=lambda x: x.get("created_at", 0),
                    reverse=True,
                )
                if pending_sorted:
                    sess = pending_sorted[0]
                    st = sess["state"]
            if sess is None:
                raise ValueError("未找到对应的待授权会话（可能已过期），请重新点击「生成 OAuth 登录链接」")
            verifier = sess["code_verifier"]
            eff_label = label.strip() or sess.get("label", "")
            eff_owner = owner.strip() or sess.get("owner", "")

        tokens = self._exchange_oauth_token(
            {
                "grant_type": "authorization_code",
                "client_id": OPENAI_CLIENT_ID,
                "code": code,
                "redirect_uri": OPENAI_REDIRECT_URI,
                "code_verifier": verifier,
            }
        )
        saved_view = self._register_tokens_into_pool(tokens, label=eff_label, owner=eff_owner)
        with self._lock:
            if st in self._pending_pkce:
                self._pending_pkce[st]["status"] = "completed"
                self._pending_pkce[st]["result_account_id"] = saved_view["id"]
        return saved_view

    # =========================================================================
    # 3. OAUTH 2.0 DEVICE CODE FLOW (ZERO-REDIRECT REMOTE LOGIN)
    # =========================================================================
    def start_device_login(self, label: str = "", owner: str = "") -> dict[str, Any]:
        """Request an 8-char device verification code so remote teammates can log in on any phone/PC."""
        req = urllib.request.Request(
            OPENAI_DEVICE_USERCODE_URL,
            data=json.dumps({"client_id": OPENAI_CLIENT_ID}).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": "codex_cli_rs/0.98.0",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            err_body = e.read().decode("utf-8", errors="replace")[:200]
            raise ValueError(
                f"设备码请求返回 HTTP {e.code}（请确认已在 ChatGPT 安全设置开启设备码登录，或直接使用上方标准 OAuth 链接登录）：{err_body}"
            )

        device_auth_id = str(data.get("device_auth_id") or "")
        user_code = str(data.get("user_code") or data.get("usercode") or "")
        interval = max(3, int(data.get("interval") or 5))
        if not device_auth_id or not user_code:
            raise ValueError("OpenAI 未返回有效的 device_auth_id / user_code")

        session_id = f"dev_{secrets.token_hex(8)}"
        sess = {
            "session_id": session_id,
            "device_auth_id": device_auth_id,
            "user_code": user_code,
            "interval": interval,
            "label": label.strip(),
            "owner": owner.strip(),
            "status": "pending",
            "error": "",
            "result_account_id": "",
            "created_at": time.time(),
        }
        with self._lock:
            self._cleanup_expired_sessions()
            self._pending_device[session_id] = sess

        threading.Thread(
            target=self._poll_device_worker,
            args=(session_id,),
            name=f"DeviceAuth-{session_id}",
            daemon=True,
        ).start()

        return {
            "session_id": session_id,
            "user_code": user_code,
            "verify_url": OPENAI_DEVICE_VERIFY_URL,
            "interval": interval,
        }

    def _poll_device_worker(self, session_id: str) -> None:
        while True:
            with self._lock:
                sess = self._pending_device.get(session_id)
                if not sess or sess["status"] != "pending":
                    return
                if time.time() - sess["created_at"] > 600:
                    sess["status"] = "expired"
                    sess["error"] = "设备码已超时过期"
                    return
                wait_s = sess["interval"]
                dev_id = sess["device_auth_id"]
                u_code = sess["user_code"]
                lbl = sess["label"]
                own = sess["owner"]

            time.sleep(wait_s)
            req = urllib.request.Request(
                OPENAI_DEVICE_TOKEN_URL,
                data=json.dumps({"device_auth_id": dev_id, "user_code": u_code}).encode("utf-8"),
                headers={
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                    "User-Agent": "codex_cli_rs/0.98.0",
                },
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=15) as resp:
                    if resp.status == 200:
                        grant = json.loads(resp.read().decode("utf-8"))
                        auth_code = grant.get("authorization_code") or ""
                        verifier = grant.get("code_verifier") or ""
                        if auth_code and verifier:
                            tokens = self._exchange_oauth_token(
                                {
                                    "grant_type": "authorization_code",
                                    "client_id": OPENAI_CLIENT_ID,
                                    "code": auth_code,
                                    "redirect_uri": OPENAI_DEVICE_REDIRECT_URI,
                                    "code_verifier": verifier,
                                }
                            )
                            view = self._register_tokens_into_pool(tokens, label=lbl, owner=own)
                            with self._lock:
                                if session_id in self._pending_device:
                                    self._pending_device[session_id]["status"] = "completed"
                                    self._pending_device[session_id]["result_account_id"] = view["id"]
                            return
            except urllib.error.HTTPError as e:
                # 403 / 404 while user has not finished entering user_code yet
                if e.code in (403, 404, 428):
                    continue
                with self._lock:
                    if session_id in self._pending_device:
                        self._pending_device[session_id]["status"] = "error"
                        self._pending_device[session_id]["error"] = f"HTTP {e.code}"
                return
            except Exception:
                continue

    # =========================================================================
    # 4. CREDENTIAL IMPORT (`auth.json` / Refresh Token / Access Token)
    # =========================================================================
    def import_credentials(self, raw_payload: str, label: str = "", owner: str = "") -> dict[str, Any]:
        """Import a `~/.codex/auth.json` file content, a refresh_token (`rt_...`), or a JWT access_token."""
        txt = raw_payload.strip()
        if not txt:
            raise ValueError("导入内容不能为空")

        tokens: dict[str, Any] = {}
        if txt.startswith("{"):
            parsed = json.loads(txt)
            inner = parsed.get("tokens") if isinstance(parsed.get("tokens"), dict) else parsed
            tokens = {
                "access_token": str(inner.get("access_token") or ""),
                "refresh_token": str(inner.get("refresh_token") or ""),
                "id_token": str(inner.get("id_token") or ""),
                "account_id": str(inner.get("account_id") or ""),
            }
        elif txt.count(".") >= 2 and txt.startswith("eyJ"):
            tokens = {"access_token": txt}
        else:
            # Treat as refresh_token
            tokens = {"refresh_token": txt}

        # If we have a refresh_token and no valid access_token, exchange immediately!
        if tokens.get("refresh_token") and not tokens.get("access_token"):
            refreshed = self._exchange_oauth_token(
                {
                    "grant_type": "refresh_token",
                    "client_id": OPENAI_CLIENT_ID,
                    "refresh_token": tokens["refresh_token"],
                }
            )
            tokens.update({k: v for k, v in refreshed.items() if v})

        if not tokens.get("access_token"):
            raise ValueError("未能获取有效的 access_token，请检查 JSON 或 Refresh Token 是否有效")

        return self._register_tokens_into_pool(tokens, label=label.strip(), owner=owner.strip())

    # =========================================================================
    # 5. TOKEN EXCHANGE, AUTO-REFRESH, QUOTA TELEMETRY & CRUD
    # =========================================================================
    def _exchange_oauth_token(self, form_params: dict[str, str]) -> dict[str, Any]:
        encoded = urllib.parse.urlencode(form_params).encode("utf-8")
        req = urllib.request.Request(
            OPENAI_TOKEN_URL,
            data=encoded,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "Accept": "application/json",
                "User-Agent": "codex_cli_rs/0.98.0",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", errors="replace")[:260]
            raise RuntimeError(f"OAuth Token 接口返回 HTTP {e.code}: {detail}")

    def _register_tokens_into_pool(
        self,
        tokens: dict[str, Any],
        label: str = "",
        owner: str = "",
    ) -> dict[str, Any]:
        ident = self._extract_identity(tokens)
        # Deduplicate if the exact same ChatGPT account/workspace is re-authenticated
        dedup_seed = f"{ident['email'].lower()}|{ident['account_id']}|{ident['subject']}"
        acct_id = "gpt_" + hashlib.sha1(dedup_seed.encode("utf-8")).hexdigest()[:12]

        with self._lock:
            existing = self._accounts.get(acct_id, {})
            auto_label = (
                label
                or existing.get("label")
                or ident["name"]
                or (ident["email"].split("@")[0] if ident["email"] else f"GPT-{acct_id[-4:]}")
            )
            acct = {
                "id": acct_id,
                "label": auto_label,
                "owner": owner or existing.get("owner") or "",
                "email": ident["email"] or existing.get("email") or "",
                "account_id": ident["account_id"] or existing.get("account_id") or "",
                "plan_type": ident["plan_type"] or existing.get("plan_type") or "plus",
                "access_token": tokens.get("access_token") or existing.get("access_token") or "",
                "refresh_token": tokens.get("refresh_token") or existing.get("refresh_token") or "",
                "id_token": tokens.get("id_token") or existing.get("id_token") or "",
                "expires_at": ident["expires_at"],
                "enabled": True,
                "priority": int(existing.get("priority") or (len(self._accounts) + 1) * 10),
                "quota": existing.get("quota") or {},
                "stats": existing.get("stats") or {"total_requests": 0, "success_requests": 0, "failover_hits": 0, "total_chars": 0},
                "cooldown_until": 0.0,
                "last_error": "",
                "last_used_at": float(existing.get("last_used_at") or 0.0),
                "last_refresh_at": time.time(),
                "created_at": float(existing.get("created_at") or time.time()),
            }
            saved = self.store.upsert_oauth_account(acct)
            self._accounts[acct_id] = saved

        # Best-effort immediate quota sync from /backend-api/wham/usage
        try:
            self.refresh_account_quota(acct_id)
        except Exception:
            pass

        with self._lock:
            return self._public_account_view(self._accounts[acct_id])

    def _ensure_fresh_token(self, acct_id: str, force: bool = False) -> dict[str, Any]:
        """Thread-safely refresh access_token for a single account if expiring within 180s."""
        acct_lock = self._get_acct_lock(acct_id)
        with acct_lock:
            with self._lock:
                acct = self._accounts.get(acct_id)
                if not acct:
                    raise KeyError(f"Unknown account: {acct_id}")
                now = time.time()
                needs_refresh = force or (float(acct.get("expires_at") or 0.0) <= now + 180.0)
                rt = acct.get("refresh_token") or ""
                if not needs_refresh or not rt:
                    return dict(acct)

            refreshed = self._exchange_oauth_token(
                {
                    "grant_type": "refresh_token",
                    "client_id": OPENAI_CLIENT_ID,
                    "refresh_token": rt,
                }
            )
            ident = self._extract_identity(refreshed)
            with self._lock:
                acct = self._accounts[acct_id]
                if refreshed.get("access_token"):
                    acct["access_token"] = refreshed["access_token"]
                if refreshed.get("refresh_token"):
                    acct["refresh_token"] = refreshed["refresh_token"]
                if refreshed.get("id_token"):
                    acct["id_token"] = refreshed["id_token"]
                if ident.get("account_id"):
                    acct["account_id"] = ident["account_id"]
                if ident.get("plan_type"):
                    acct["plan_type"] = ident["plan_type"]
                acct["expires_at"] = ident["expires_at"]
                acct["last_refresh_at"] = time.time()
                acct["last_error"] = ""
                self._accounts[acct_id] = self.store.upsert_oauth_account(acct)
                return dict(self._accounts[acct_id])

    def refresh_account_quota(self, acct_id: str) -> dict[str, Any]:
        """Query `chatgpt.com/backend-api/wham/usage` to update 5h & weekly sliding window usage."""
        acct = self._ensure_fresh_token(acct_id, force=False)
        headers = {
            "Authorization": f"Bearer {acct['access_token']}",
            "Accept": "application/json",
            "User-Agent": "codex_cli_rs/0.98.0",
        }
        if acct.get("account_id"):
            headers["ChatGPT-Account-Id"] = acct["account_id"]

        req = urllib.request.Request(CODEX_USAGE_URL, headers=headers, method="GET")
        with urllib.request.urlopen(req, timeout=12) as resp:
            data = json.loads(resp.read().decode("utf-8"))

        rl = data.get("rate_limit") or {}
        pw = rl.get("primary_window") or {}
        sw = rl.get("secondary_window") or {}
        now = time.time()

        p_reset = float(pw.get("reset_at") or 0.0)
        if not p_reset and pw.get("reset_after_seconds"):
            p_reset = now + float(pw["reset_after_seconds"])
        s_reset = float(sw.get("reset_at") or 0.0)
        if not s_reset and sw.get("reset_after_seconds"):
            s_reset = now + float(sw["reset_after_seconds"])

        quota = {
            "primary_used_pct": float(pw.get("used_percent") or 0.0),
            "primary_reset_at": p_reset,
            "secondary_used_pct": float(sw.get("used_percent") or 0.0),
            "secondary_reset_at": s_reset,
            "limit_reached": bool(rl.get("limit_reached", False)),
            "updated_at": now,
        }
        with self._lock:
            cur = self._accounts.get(acct_id)
            if cur:
                if data.get("plan_type"):
                    cur["plan_type"] = str(data["plan_type"]).lower()
                cur["quota"] = quota
                if quota["limit_reached"] and p_reset > now:
                    cur["cooldown_until"] = p_reset
                elif not quota["limit_reached"] and cur.get("cooldown_until", 0) <= now:
                    cur["cooldown_until"] = 0.0
                cur["last_error"] = ""
                self._accounts[acct_id] = self.store.upsert_oauth_account(cur)
                return self._public_account_view(self._accounts[acct_id])
        raise KeyError(acct_id)

    def refresh_all_quotas(self) -> dict[str, Any]:
        with self._lock:
            ids = [aid for aid, a in self._accounts.items() if a.get("enabled", True)]
        for aid in ids:
            try:
                self.refresh_account_quota(aid)
            except Exception as e:
                with self._lock:
                    if aid in self._accounts:
                        self._accounts[aid]["last_error"] = str(e)[:160]
                        self.store.upsert_oauth_account(self._accounts[aid])
        return self.pool_summary()

    def update_account_meta(
        self,
        acct_id: str,
        label: str | None = None,
        owner: str | None = None,
        enabled: bool | None = None,
        priority: int | None = None,
        clear_cooldown: bool = False,
    ) -> dict[str, Any]:
        with self._lock:
            acct = self._accounts.get(acct_id)
            if not acct:
                raise KeyError(f"账号不存在: {acct_id}")
            if label is not None:
                acct["label"] = label.strip() or acct["label"]
            if owner is not None:
                acct["owner"] = owner.strip()
            if enabled is not None:
                acct["enabled"] = bool(enabled)
            if priority is not None:
                acct["priority"] = max(1, min(9999, int(priority)))
            if clear_cooldown:
                acct["cooldown_until"] = 0.0
                acct["last_error"] = ""
                if isinstance(acct.get("quota"), dict):
                    acct["quota"]["limit_reached"] = False
            self._accounts[acct_id] = self.store.upsert_oauth_account(acct)
            return self._public_account_view(self._accounts[acct_id])

    def delete_account(self, acct_id: str) -> bool:
        with self._lock:
            self._accounts.pop(acct_id, None)
            self._acct_locks.pop(acct_id, None)
        return self.store.delete_oauth_account(acct_id)

    # =========================================================================
    # 6. LOAD-BALANCING SELECTION & CODEX RESPONSES EXECUTION WITH FAILOVER
    # =========================================================================
    def has_available_accounts(self) -> bool:
        now = time.time()
        with self._lock:
            return any(self._compute_account_status(a, now=now) == "active" for a in self._accounts.values())

    def _ordered_candidate_ids(self) -> list[str]:
        """Return candidate account IDs ordered according to the active load-balancing strategy."""
        now = time.time()
        with self._lock:
            eligible = [
                a for a in self._accounts.values()
                if self._compute_account_status(a, now=now) == "active"
            ]
            if not eligible:
                return []

            strat = self.settings.get("pool_strategy", "least_used")
            pinned = self.settings.get("pinned_account_id", "")

            if strat == "round_robin":
                eligible.sort(key=lambda a: (a.get("priority", 100), a.get("created_at", 0)))
                idx = self._rr_cursor % len(eligible)
                self._rr_cursor += 1
                rotated = eligible[idx:] + eligible[:idx]
                return [a["id"] for a in rotated]

            if strat == "priority_failover":
                eligible.sort(
                    key=lambda a: (
                        1 if float((a.get("quota") or {}).get("primary_used_pct") or 0.0) >= 95.0 else 0,
                        int(a.get("priority") or 100),
                        float(a.get("created_at") or 0.0),
                    )
                )
                return [a["id"] for a in eligible]

            # Default & fallback: least_used (lowest 5h + weekly usage, tie-break by oldest last_used_at)
            def _usage_score(a: dict[str, Any]) -> tuple[float, float, float]:
                q = a.get("quota") or {}
                p_u = float(q.get("primary_used_pct") or 0.0)
                if float(q.get("primary_reset_at") or 0.0) <= now and float(q.get("primary_reset_at") or 0.0) > 0:
                    p_u = 0.0
                s_u = float(q.get("secondary_used_pct") or 0.0)
                return (p_u, s_u * 0.5, float(a.get("last_used_at") or 0.0))

            eligible.sort(key=_usage_score)
            ids = [a["id"] for a in eligible]
            if strat == "pinned" and pinned in ids:
                ids.remove(pinned)
                ids.insert(0, pinned)
            return ids

    def generate_with_pool(
        self,
        instructions: str,
        prompt: str,
        model_override: str | None = None,
        image_data_url: str | None = None,
    ) -> dict[str, Any]:
        """Dispatch text or multimodal vision inference across the shared OAuth account pool with failover."""
        candidates = self._ordered_candidate_ids()
        if not candidates:
            raise RuntimeError("号池中暂无可用或未冷却的 ChatGPT OAuth 账号")

        target_model = (model_override or self.settings.get("pool_model") or "gpt-5.2").strip()
        errors: list[str] = []

        for attempt_idx, acct_id in enumerate(candidates):
            try:
                invoke_kwargs: dict[str, Any] = {
                    "acct_id": acct_id,
                    "model": target_model,
                    "instructions": instructions,
                    "prompt": prompt,
                }
                if image_data_url:
                    invoke_kwargs["image_data_url"] = image_data_url
                text = self._invoke_single_account(**invoke_kwargs)
                with self._lock:
                    acct = self._accounts.get(acct_id, {})
                    st = acct.setdefault("stats", {})
                    st["total_requests"] = int(st.get("total_requests") or 0) + 1
                    st["success_requests"] = int(st.get("success_requests") or 0) + 1
                    st["total_chars"] = int(st.get("total_chars") or 0) + len(text)
                    acct["last_used_at"] = time.time()
                    acct["last_error"] = ""
                    self._accounts[acct_id] = self.store.upsert_oauth_account(acct)
                    pub = self._public_account_view(self._accounts[acct_id])

                return {
                    "content": text,
                    "model": target_model,
                    "account": {
                        "id": pub["id"],
                        "label": pub["label"],
                        "plan_type": pub["plan_type"],
                        "remaining_5h_pct": pub["quota"]["remaining_5h_pct"],
                    },
                    "failover_attempts": attempt_idx,
                }
            except Exception as ex:
                errors.append(f"[{acct_id[-4:]}] {ex}")
                continue

        raise RuntimeError("号池所有候选账号调用均未成功: " + " ; ".join(errors[:3]))

    def _invoke_single_account(
        self,
        acct_id: str,
        model: str,
        instructions: str,
        prompt: str,
        retried_401: bool = False,
        image_data_url: str | None = None,
    ) -> str:
        acct = self._ensure_fresh_token(acct_id, force=False)
        user_content: list[dict[str, Any]] = [{"type": "input_text", "text": prompt}]
        if image_data_url:
            user_content.append({"type": "input_image", "image_url": image_data_url})
        payload = {
            "model": model,
            "instructions": instructions,
            "input": [
                {
                    "role": "user",
                    "content": user_content,
                }
            ],
            "store": False,
            "stream": True,
        }
        headers = {
            "Authorization": f"Bearer {acct['access_token']}",
            "Content-Type": "application/json",
            "Accept": "text/event-stream",
            "OpenAI-Beta": "responses=experimental",
            "originator": "codex_cli_rs",
            "User-Agent": "codex_cli_rs/0.98.0",
        }
        if acct.get("account_id"):
            headers["ChatGPT-Account-Id"] = acct["account_id"]

        req = urllib.request.Request(
            CODEX_RESPONSES_URL,
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            headers=headers,
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=42) as resp:
                raw_text = resp.read().decode("utf-8", errors="replace")
            return self._parse_codex_sse_or_json(raw_text, acct_id=acct_id)
        except urllib.error.HTTPError as e:
            err_body = e.read().decode("utf-8", errors="replace")[:260]
            if e.code == 401 and not retried_401 and acct.get("refresh_token"):
                self._ensure_fresh_token(acct_id, force=True)
                return self._invoke_single_account(
                    acct_id=acct_id,
                    model=model,
                    instructions=instructions,
                    prompt=prompt,
                    retried_401=True,
                    image_data_url=image_data_url,
                )
            now = time.time()
            with self._lock:
                cur = self._accounts.get(acct_id)
                if cur:
                    st = cur.setdefault("stats", {})
                    st["total_requests"] = int(st.get("total_requests") or 0) + 1
                    st["failover_hits"] = int(st.get("failover_hits") or 0) + 1
                    if e.code == 429:
                        retry_after = float(e.headers.get("Retry-After") or 600.0)
                        cur["cooldown_until"] = now + max(60.0, min(retry_after, 7200.0))
                        cur["last_error"] = "触发速率/额度限制 (429)，已自动冷却切换其他账号"
                    elif e.code in (401, 403):
                        cur["cooldown_until"] = now + 1800.0
                        cur["last_error"] = f"认证失效或权限受限 ({e.code})"
                    else:
                        cur["last_error"] = f"HTTP {e.code}: {err_body[:100]}"
                    self._accounts[acct_id] = self.store.upsert_oauth_account(cur)
            raise RuntimeError(f"HTTP {e.code}: {err_body[:120]}")

    def _parse_codex_sse_or_json(self, raw: str, acct_id: str = "") -> str:
        """Parse SSE `response.output_text.delta` / `response.completed` events or plain JSON."""
        stripped = raw.strip()
        if not stripped:
            raise RuntimeError("模型返回空响应")

        if stripped.startswith("{"):
            obj = json.loads(stripped)
            txt = self._extract_text_from_response_obj(obj)
            if txt:
                return txt

        deltas: list[str] = []
        completed_text = ""
        for line in stripped.splitlines():
            line = line.strip()
            if not line.startswith("data:"):
                continue
            data_str = line[5:].strip()
            if not data_str or data_str == "[DONE]":
                continue
            try:
                ev = json.loads(data_str)
            except Exception:
                continue
            ev_type = ev.get("type") or ""
            if ev_type == "response.output_text.delta":
                d = ev.get("delta")
                if isinstance(d, str):
                    deltas.append(d)
            elif ev_type in ("response.completed", "response.done"):
                resp_obj = ev.get("response") or ev
                completed_text = self._extract_text_from_response_obj(resp_obj) or completed_text
                # Update rate_limits if included in stream completion event
                rl = ev.get("rate_limits") or resp_obj.get("rate_limits")
                if isinstance(rl, dict) and acct_id:
                    self._apply_inline_rate_limits(acct_id, rl)
            elif ev_type == "error":
                msg = (ev.get("error") or {}).get("message") or ev.get("message") or str(ev)
                raise RuntimeError(f"流式响应错误: {msg}")

        out = "".join(deltas).strip() or completed_text.strip()
        if not out:
            raise RuntimeError("未能从模型流中提取文本输出")
        return out

    @staticmethod
    def _extract_text_from_response_obj(obj: dict[str, Any]) -> str:
        if isinstance(obj.get("output_text"), str) and obj["output_text"].strip():
            return obj["output_text"].strip()
        parts: list[str] = []
        for item in obj.get("output") or []:
            if not isinstance(item, dict):
                continue
            for c in item.get("content") or []:
                if isinstance(c, dict) and isinstance(c.get("text"), str):
                    parts.append(c["text"])
        return "".join(parts).strip()

    def _apply_inline_rate_limits(self, acct_id: str, rl: dict[str, Any]) -> None:
        pw = rl.get("primary") or rl.get("primary_window") or {}
        if not pw or "used_percent" not in pw:
            return
        with self._lock:
            cur = self._accounts.get(acct_id)
            if cur:
                q = cur.setdefault("quota", {})
                q["primary_used_pct"] = float(pw.get("used_percent") or 0.0)
                if pw.get("resets_at") or pw.get("reset_at"):
                    q["primary_reset_at"] = float(pw.get("resets_at") or pw.get("reset_at") or 0.0)
                q["updated_at"] = time.time()
                self._accounts[acct_id] = self.store.upsert_oauth_account(cur)
