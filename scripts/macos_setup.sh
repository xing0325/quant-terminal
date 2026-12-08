#!/usr/bin/env bash
# macOS LaunchAgent installer for Quant Terminal (Supercharts)
# Idempotent: safe to re-run anytime to update port, mode, or Python runtime.
set -euo pipefail

LABEL="com.quantterminal.supercharts"
DEFAULT_SEED_URL="https://github.com/xing0325/quant-terminal/releases/download/seed-data-20261204/market_ticks.db.gz"

PORT="${QUANT_TERM_PORT:-8766}"
MODE="${QUANT_TERM_MODE:-live}"
HOST="${QUANT_TERM_HOST:-127.0.0.1}"
NO_DESKTOP_SHORTCUT="${QUANT_TERM_NO_DESKTOP_SHORTCUT:-0}"
SKIP_SEED="${QUANT_TERM_SKIP_SEED:-0}"
SEED_URL="${QUANT_TERM_SEED_URL:-${DEFAULT_SEED_URL}}"

TMP_DB=""
TMP_GZ=""

cleanup() {
  if [[ -n "${TMP_GZ}" && -e "${TMP_GZ}" ]]; then
    rm -f "${TMP_GZ}"
  fi
  if [[ -n "${TMP_DB}" && -e "${TMP_DB}" ]]; then
    rm -f "${TMP_DB}"
  fi
}
trap cleanup EXIT

log_info() {
  printf '[setup] %s\n' "$*"
}

log_ok() {
  printf '[setup] ✓ %s\n' "$*"
}

log_warn() {
  printf '[setup] ! %s\n' "$*" >&2
}

log_err() {
  printf '[setup] ✗ %s\n' "$*" >&2
}

usage() {
  cat <<'EOF'
Quant Terminal · macOS 本地后台服务一键安装脚本

用法:
  ./scripts/macos_setup.sh [选项]

选项:
  --port <PORT>            监听端口（默认: 8766，避免与本地 8765 端口冲突）
  --mode <live|replay>     运行模式：live（实时公共行情，默认）或 replay（历史回放）
  --host <HOST>            绑定地址（默认: 127.0.0.1）
  --no-desktop-shortcut    不创建桌面快捷方式（~/Desktop/打开量化看盘终端.command）
  --skip-seed              跳过首次公开历史种子数据库下载
  -h, --help               显示此帮助信息

环境变量覆盖（命令行参数优先）:
  QUANT_TERM_PORT                  默认监听端口（同 --port）
  QUANT_TERM_MODE                  默认运行模式（同 --mode）
  QUANT_TERM_HOST                  默认绑定地址（同 --host）
  QUANT_TERM_PYTHON                指定 Python 3.9+ 可执行文件路径
  QUANT_TERM_SKIP_SEED=1           跳过种子数据库下载
  QUANT_TERM_NO_DESKTOP_SHORTCUT=1 跳过桌面快捷方式创建
  QUANT_TERM_SEED_URL              自定义种子数据库 .db.gz 下载地址
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --port)
      if [[ $# -lt 2 || -z "$2" ]]; then
        log_err "--port 需要提供端口号参数。"
        exit 1
      fi
      PORT="$2"
      shift 2
      ;;
    --port=*)
      PORT="${1#*=}"
      shift
      ;;
    --mode)
      if [[ $# -lt 2 || -z "$2" ]]; then
        log_err "--mode 需要提供 live 或 replay。"
        exit 1
      fi
      MODE="$2"
      shift 2
      ;;
    --mode=*)
      MODE="${1#*=}"
      shift
      ;;
    --host)
      if [[ $# -lt 2 || -z "$2" ]]; then
        log_err "--host 需要提供绑定地址参数。"
        exit 1
      fi
      HOST="$2"
      shift 2
      ;;
    --host=*)
      HOST="${1#*=}"
      shift
      ;;
    --no-desktop-shortcut)
      NO_DESKTOP_SHORTCUT="1"
      shift
      ;;
    --skip-seed)
      SKIP_SEED="1"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      log_err "未知参数: $1"
      usage >&2
      exit 1
      ;;
  esac
done

if [[ "$(uname -s)" != "Darwin" ]]; then
  log_err "此脚本仅适用于 macOS (Darwin)。当前系统: $(uname -s)"
  exit 1
fi

if [[ "${MODE}" != "live" && "${MODE}" != "replay" ]]; then
  log_err "无效的 --mode 值 '${MODE}'，仅支持 'live' 或 'replay'。"
  exit 1
fi

if ! [[ "${PORT}" =~ ^[0-9]+$ ]] || (( 10#${PORT} < 1 || 10#${PORT} > 65535 )); then
  log_err "无效的 --port 值 '${PORT}'，必须为 1~65535 之间的整数。"
  exit 1
fi
PORT="$((10#${PORT}))"

if [[ -z "${HOST}" || "${HOST}" =~ [[:space:]] ]]; then
  log_err "无效的 --host 值 '${HOST}'。"
  exit 1
fi

# 1. Detect repository root automatically
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ ! -d "${ROOT_DIR}/quant_terminal" ]]; then
  log_err "未在 ${ROOT_DIR} 下找到 quant_terminal 目录，请在项目仓库内运行此脚本。"
  exit 1
fi
log_ok "项目目录: ${ROOT_DIR}"

# 2. Detect best Python 3 (>= 3.9) binary
to_abs_path_no_symlink() {
  local p="$1"
  if [[ "${p}" == /* ]]; then
    printf '%s\n' "${p}"
  else
    local dir base
    dir="$(cd "$(dirname "${p}")" && pwd)"
    base="$(basename "${p}")"
    printf '%s/%s\n' "${dir}" "${base}"
  fi
}

is_valid_python() {
  local py="$1"
  [[ -n "${py}" && -f "${py}" && -x "${py}" ]] || return 1
  "${py}" -c 'import sqlite3, sys; raise SystemExit(0 if sys.version_info >= (3, 9) else 1)' >/dev/null 2>&1
}

resolve_cmd_path() {
  local name="$1"
  local found=""
  if found="$(command -v "${name}" 2>/dev/null)" && [[ -n "${found}" ]]; then
    printf '%s\n' "${found}"
    return 0
  fi
  return 1
}

detect_python() {
  local cand=""
  local -a candidates=()

  if [[ -n "${QUANT_TERM_PYTHON:-}" ]]; then
    if is_valid_python "${QUANT_TERM_PYTHON}"; then
      to_abs_path_no_symlink "${QUANT_TERM_PYTHON}"
      return 0
    fi
    log_err "QUANT_TERM_PYTHON='${QUANT_TERM_PYTHON}' 不可执行或版本低于 Python 3.9。"
    return 1
  fi

  # Keep .venv/bin/python symlink path intact so virtualenv pyvenv.cfg is honored
  candidates+=("${ROOT_DIR}/.venv/bin/python")

  local ver
  for ver in python3.12 python3.11 python3.10; do
    if cand="$(resolve_cmd_path "${ver}")"; then
      candidates+=("${cand}")
    fi
    candidates+=("/opt/homebrew/bin/${ver}" "/usr/local/bin/${ver}")
  done

  candidates+=("/opt/homebrew/bin/python3" "/usr/local/bin/python3")

  if cand="$(resolve_cmd_path "python3")"; then
    candidates+=("${cand}")
  fi

  candidates+=("/usr/bin/python3")

  for cand in "${candidates[@]}"; do
    if is_valid_python "${cand}"; then
      to_abs_path_no_symlink "${cand}"
      return 0
    fi
  done

  return 1
}

if ! PYTHON_BIN="$(detect_python)"; then
  log_err "未找到可用的 Python 3.9+（且需内置 sqlite3）。"
  log_err "请先安装 Python 3（例如运行: brew install python 或从 https://www.python.org/downloads/macos/ 安装），然后重试。"
  exit 1
fi

PYTHON_VERSION="$("${PYTHON_BIN}" -c 'import sys; print(".".join(map(str, sys.version_info[:3])))')"
log_ok "Python 运行时: ${PYTHON_BIN} (Python ${PYTHON_VERSION})"

# 3. Seed database bootstrap
DB_DIR="${ROOT_DIR}/data"
DB_PATH="${DB_DIR}/market_ticks.db"
mkdir -p "${DB_DIR}"

if [[ -s "${DB_PATH}" ]]; then
  DB_SIZE="$(du -h "${DB_PATH}" | awk '{print $1}')"
  DB_STATUS="保留已有本地数据库 (${DB_SIZE})"
  log_ok "检测到已有本地数据库，跳过种子下载: ${DB_PATH} (${DB_SIZE})"
elif [[ "${SKIP_SEED}" == "1" ]]; then
  DB_STATUS="已跳过种子下载（--skip-seed），启动时自动初始化 SQLite"
  log_info "已启用 --skip-seed，跳过公开种子数据库下载。"
else
  log_info "首次安装未检测到本地数据库，正在下载公开历史种子数据..."
  TMP_DB="${DB_DIR}/.market_ticks.db.tmp.$$"
  TMP_GZ="${TMP_DB}.gz"
  rm -f "${TMP_GZ}" "${TMP_DB}"

  CURL_ARGS=(-fL --retry 2 --connect-timeout 15 --max-time 300)
  if [[ -t 2 ]]; then
    CURL_ARGS+=(--progress-bar)
  else
    CURL_ARGS+=(-sS)
  fi

  if /usr/bin/curl "${CURL_ARGS[@]}" -o "${TMP_GZ}" "${SEED_URL}"; then
    log_info "正在解压并校验 SQLite 数据完整性..."
    if /usr/bin/gunzip -f "${TMP_GZ}" && [[ -s "${TMP_DB}" ]]; then
      if "${PYTHON_BIN}" -c '
import sqlite3, sys
conn = sqlite3.connect(sys.argv[1])
try:
    row = conn.execute("PRAGMA integrity_check").fetchone()
    ok = bool(row and str(row[0]).lower() == "ok")
    tables = conn.execute("SELECT COUNT(*) FROM sqlite_master WHERE type=?", ("table",)).fetchone()[0]
    raise SystemExit(0 if (ok and tables > 0) else 1)
finally:
    conn.close()
' "${TMP_DB}" >/dev/null 2>&1; then
        mv -f "${TMP_DB}" "${DB_PATH}"
        DB_SIZE="$(du -h "${DB_PATH}" | awk '{print $1}')"
        DB_STATUS="已下载并校验种子数据库 (${DB_SIZE})"
        log_ok "种子数据库准备完成: ${DB_PATH} (${DB_SIZE})"
      else
        rm -f "${TMP_GZ}" "${TMP_DB}"
        DB_STATUS="种子校验未通过，将由引擎自动初始化空 SQLite"
        log_warn "种子数据库 SQLite 完整性校验未通过，已忽略该文件；服务启动时将自动初始化全新 SQLite 数据库。"
      fi
    else
      rm -f "${TMP_GZ}" "${TMP_DB}"
      DB_STATUS="种子解压失败，将由引擎自动初始化空 SQLite"
      log_warn "种子数据库解压失败，已清理临时文件；服务启动时将自动初始化全新 SQLite 数据库。"
    fi
  else
    rm -f "${TMP_GZ}" "${TMP_DB}"
    DB_STATUS="种子下载失败（可能离线），将由引擎自动初始化空 SQLite"
    log_warn "公开种子数据库下载失败（可能处于离线状态或网络受限），将继续安装；实盘引擎将在启动时自动创建全新的 SQLite 数据表。"
  fi
fi

# 4. Ensure quant-term CLI wrapper is executable
if [[ -f "${ROOT_DIR}/quant-term" ]]; then
  chmod +x "${ROOT_DIR}/quant-term"
  log_ok "已确认执行权限: ${ROOT_DIR}/quant-term"
fi

# 5. Install and load macOS LaunchAgent
LAUNCH_AGENTS_DIR="${HOME}/Library/LaunchAgents"
LOGS_DIR="${HOME}/Library/Logs"
PLIST_PATH="${LAUNCH_AGENTS_DIR}/${LABEL}.plist"
STDOUT_LOG="${LOGS_DIR}/quant-terminal.log"
STDERR_LOG="${LOGS_DIR}/quant-terminal.err.log"
USER_UID="$(id -u)"
LAUNCH_DOMAIN="gui/${USER_UID}"

mkdir -p "${LAUNCH_AGENTS_DIR}" "${LOGS_DIR}"

xml_escape() {
  "${PYTHON_BIN}" -c 'import sys, xml.sax.saxutils as x; sys.stdout.write(x.escape(sys.argv[1], {"\"": "&quot;", "\x27": "&apos;"}))' "$1"
}

if [[ "${MODE}" == "live" ]]; then
  PROGRAM_ARGS=(
    "${PYTHON_BIN}"
    "-m"
    "quant_terminal"
    "live"
    "--source"
    "public"
    "--host"
    "${HOST}"
    "--port"
    "${PORT}"
    "--interval"
    "2.0"
  )
else
  PROGRAM_ARGS=(
    "${PYTHON_BIN}"
    "-m"
    "quant_terminal"
    "replay"
    "--speed"
    "10"
    "--host"
    "${HOST}"
    "--port"
    "${PORT}"
  )
fi

PROGRAM_ARGS_XML=""
for arg in "${PROGRAM_ARGS[@]}"; do
  escaped_arg="$(xml_escape "${arg}")"
  PROGRAM_ARGS_XML="${PROGRAM_ARGS_XML}        <string>${escaped_arg}</string>"$'\n'
done

LABEL_XML="$(xml_escape "${LABEL}")"
ROOT_DIR_XML="$(xml_escape "${ROOT_DIR}")"
STDOUT_LOG_XML="$(xml_escape "${STDOUT_LOG}")"
STDERR_LOG_XML="$(xml_escape "${STDERR_LOG}")"

cat > "${PLIST_PATH}" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>${LABEL_XML}</string>
    <key>ProgramArguments</key>
    <array>
${PROGRAM_ARGS_XML}    </array>
    <key>WorkingDirectory</key>
    <string>${ROOT_DIR_XML}</string>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>ThrottleInterval</key>
    <integer>5</integer>
    <key>StandardOutPath</key>
    <string>${STDOUT_LOG_XML}</string>
    <key>StandardErrorPath</key>
    <string>${STDERR_LOG_XML}</string>
    <key>EnvironmentVariables</key>
    <dict>
        <key>PATH</key>
        <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
        <key>PYTHONUNBUFFERED</key>
        <string>1</string>
    </dict>
</dict>
</plist>
EOF

chmod 644 "${PLIST_PATH}"
if [[ -x "/usr/bin/plutil" ]]; then
  /usr/bin/plutil -lint "${PLIST_PATH}" >/dev/null
fi
log_ok "已生成 LaunchAgent 配置: ${PLIST_PATH}"

# Cleanly unload any previous instance before loading the updated plist
log_info "正在重载 macOS LaunchAgent (${LABEL})..."
/bin/launchctl bootout "${LAUNCH_DOMAIN}/${LABEL}" 2>/dev/null || true
/bin/launchctl bootout "${LAUNCH_DOMAIN}" "${PLIST_PATH}" 2>/dev/null || true

# Wait briefly for launchd to release the old process and port
for ((i = 1; i <= 10; i++)); do
  if ! /bin/launchctl print "${LAUNCH_DOMAIN}/${LABEL}" >/dev/null 2>&1; then
    break
  fi
  sleep 0.3
done

/bin/launchctl enable "${LAUNCH_DOMAIN}/${LABEL}" 2>/dev/null || true

if ! /bin/launchctl bootstrap "${LAUNCH_DOMAIN}" "${PLIST_PATH}" 2>/dev/null; then
  log_warn "launchctl bootstrap 未成功，尝试兼容模式 launchctl load -w..."
  /bin/launchctl unload -w "${PLIST_PATH}" 2>/dev/null || true
  /bin/launchctl load -w "${PLIST_PATH}"
fi
log_ok "LaunchAgent 已注册并启动（合盖休眠唤醒与重启后自动保活）。"

# 6. Health check against local HTTP endpoint (up to 15 seconds)
case "${HOST}" in
  ""|"0.0.0.0"|"127.0.0.1"|"localhost"|"::")
    CHECK_HOST="127.0.0.1"
    ;;
  *)
    CHECK_HOST="${HOST}"
    ;;
esac

if [[ "${CHECK_HOST}" == *:* && "${CHECK_HOST}" != \[*\] ]]; then
  URL_HOST="[${CHECK_HOST}]"
else
  URL_HOST="${CHECK_HOST}"
fi

HEALTH_URL="http://${URL_HOST}:${PORT}/api/state"
APP_URL="http://${URL_HOST}:${PORT}/"

log_info "正在进行服务健康检查 (${HEALTH_URL}，最长等待 15 秒)..."
SERVICE_READY=0
SERVICE_AUTH_REQUIRED=0

for ((i = 1; i <= 30; i++)); do
  if /usr/bin/curl -fsS --noproxy '*' --max-time 2 "${HEALTH_URL}" >/dev/null 2>&1; then
    SERVICE_READY=1
    break
  fi
  http_code="$(/usr/bin/curl -sS --noproxy '*' --max-time 2 -o /dev/null -w '%{http_code}' "${HEALTH_URL}" 2>/dev/null || true)"
  if [[ "${http_code}" == "401" ]]; then
    SERVICE_READY=1
    SERVICE_AUTH_REQUIRED=1
    break
  fi
  sleep 0.5
done

if [[ "${SERVICE_READY}" != "1" ]]; then
  log_err "健康检查超时：15 秒内未收到 ${HEALTH_URL} 的正常响应。"
  log_err "请排查错误日志: ${STDERR_LOG}"
  if [[ -s "${STDERR_LOG}" ]]; then
    printf '\n--- 最近错误日志 (%s) ---\n' "${STDERR_LOG}" >&2
    tail -n 20 "${STDERR_LOG}" >&2 || true
  fi
  if [[ -s "${STDOUT_LOG}" ]]; then
    printf '\n--- 最近输出日志 (%s) ---\n' "${STDOUT_LOG}" >&2
    tail -n 10 "${STDOUT_LOG}" >&2 || true
  fi
  exit 1
fi

if [[ "${SERVICE_AUTH_REQUIRED}" == "1" ]]; then
  log_ok "健康检查通过: 服务已在线（检测到 .env 已启用 ACCESS_TOKEN 访问口令）。"
else
  log_ok "健康检查通过: ${HEALTH_URL} 正常响应！"
fi

# 7. Create clickable Desktop shortcut (.command)
SHORTCUT_PATH="${HOME}/Desktop/打开量化看盘终端.command"
if [[ "${NO_DESKTOP_SHORTCUT}" == "1" ]]; then
  SHORTCUT_STATUS="已跳过 (--no-desktop-shortcut)"
else
  mkdir -p "${HOME}/Desktop"
  {
    printf '#!/usr/bin/env bash\n'
    printf 'set -euo pipefail\n\n'
    printf 'LABEL=%q\n' "${LABEL}"
    printf 'URL_HOST=%q\n' "${URL_HOST}"
    printf 'PORT=%q\n' "${PORT}"
    cat <<'EOF'
HEALTH_URL="http://${URL_HOST}:${PORT}/api/state"
APP_URL="http://${URL_HOST}:${PORT}/"
LAUNCH_DOMAIN="gui/$(id -u)"
PLIST_PATH="${HOME}/Library/LaunchAgents/${LABEL}.plist"
ERR_LOG="${HOME}/Library/Logs/quant-terminal.err.log"

is_service_up() {
  if /usr/bin/curl -fsS --noproxy '*' --max-time 2 "${HEALTH_URL}" >/dev/null 2>&1; then
    return 0
  fi
  local code
  code="$(/usr/bin/curl -sS --noproxy '*' --max-time 2 -o /dev/null -w '%{http_code}' "${HEALTH_URL}" 2>/dev/null || true)"
  [[ "${code}" == "401" ]]
}

if ! is_service_up; then
  echo "⏳ 量化看盘终端后台服务未响应，正在唤醒 (${LABEL})..."
  if ! /bin/launchctl kickstart -k "${LAUNCH_DOMAIN}/${LABEL}" >/dev/null 2>&1; then
    if [[ -f "${PLIST_PATH}" ]]; then
      /bin/launchctl bootstrap "${LAUNCH_DOMAIN}" "${PLIST_PATH}" >/dev/null 2>&1 \
        || /bin/launchctl load -w "${PLIST_PATH}" >/dev/null 2>&1 \
        || true
    fi
  fi

  for ((i = 1; i <= 20; i++)); do
    if is_service_up; then
      break
    fi
    sleep 0.5
  done
fi

if is_service_up; then
  echo "✅ 服务已就绪，正在默认浏览器中打开: ${APP_URL}"
  /usr/bin/open "${APP_URL}"
else
  echo "❌ 量化看盘终端唤醒超时 (${HEALTH_URL})。" >&2
  echo "   请查看错误日志: ${ERR_LOG}" >&2
  if [[ -s "${ERR_LOG}" ]]; then
    echo "--- 最近错误日志 ---" >&2
    tail -n 15 "${ERR_LOG}" >&2 || true
  fi
  exit 1
fi
EOF
  } > "${SHORTCUT_PATH}"
  chmod +x "${SHORTCUT_PATH}"
  /usr/bin/xattr -d com.apple.quarantine "${SHORTCUT_PATH}" 2>/dev/null || true
  SHORTCUT_STATUS="${SHORTCUT_PATH}"
  log_ok "已创建桌面快捷方式: ${SHORTCUT_PATH}"
fi

# 8. Crisp summary
if [[ "${MODE}" == "live" ]]; then
  MODE_DESC="live (public 实时公共行情, 2.0s 轮询)"
else
  MODE_DESC="replay (历史快照回放, 10x 倍速)"
fi

cat <<EOF

============================================================
 Quant Terminal · macOS 本地后台服务安装完成
============================================================
 终端地址     : ${APP_URL}
 运行模式     : ${MODE_DESC}
 绑定监听     : ${HOST}:${PORT}
 Python 环境  : ${PYTHON_BIN} (v${PYTHON_VERSION})
 数据库状态   : ${DB_STATUS}
 LaunchAgent  : ${LABEL}
 Plist 路径   : ${PLIST_PATH}
 桌面快捷方式 : ${SHORTCUT_STATUS}
 标准输出日志 : ${STDOUT_LOG}
 错误输出日志 : ${STDERR_LOG}
------------------------------------------------------------
 常用管理命令:
   查看实时日志 : tail -f "${STDOUT_LOG}"
   重启后台服务 : /bin/launchctl kickstart -k "gui/\$(id -u)/${LABEL}"
   卸载后台服务 : "${ROOT_DIR}/scripts/macos_uninstall.sh"
============================================================
EOF
