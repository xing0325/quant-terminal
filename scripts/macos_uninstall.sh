#!/usr/bin/env bash
# macOS LaunchAgent uninstaller for Quant Terminal (Supercharts)
# Safely stops and removes the background service and Desktop shortcut while preserving local data.
set -euo pipefail

LABEL="com.quantterminal.supercharts"

log_info() {
  printf '[uninstall] %s\n' "$*"
}

log_ok() {
  printf '[uninstall] ✓ %s\n' "$*"
}

log_err() {
  printf '[uninstall] ✗ %s\n' "$*" >&2
}

usage() {
  cat <<'EOF'
Quant Terminal · macOS 本地后台服务卸载脚本

用法:
  ./scripts/macos_uninstall.sh

说明:
  - 停止并卸载 com.quantterminal.supercharts LaunchAgent
  - 删除 ~/Library/LaunchAgents/com.quantterminal.supercharts.plist
  - 删除桌面快捷方式 ~/Desktop/打开量化看盘终端.command
  - 完整保留本地数据库 data/market_ticks.db（如需清理可手动删除）
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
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

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
USER_UID="$(id -u)"
LAUNCH_DOMAIN="gui/${USER_UID}"
PLIST_PATH="${HOME}/Library/LaunchAgents/${LABEL}.plist"
SHORTCUT_PATH="${HOME}/Desktop/打开量化看盘终端.command"
STDOUT_LOG="${HOME}/Library/Logs/quant-terminal.log"
STDERR_LOG="${HOME}/Library/Logs/quant-terminal.err.log"
DB_PATH="${ROOT_DIR}/data/market_ticks.db"

# 1. Stop and unload LaunchAgent cleanly (idempotent)
log_info "正在停止并卸载 LaunchAgent (${LABEL})..."
/bin/launchctl bootout "${LAUNCH_DOMAIN}/${LABEL}" 2>/dev/null || true
if [[ -f "${PLIST_PATH}" ]]; then
  /bin/launchctl bootout "${LAUNCH_DOMAIN}" "${PLIST_PATH}" 2>/dev/null || true
  /bin/launchctl unload -w "${PLIST_PATH}" 2>/dev/null || true
fi

for ((i = 1; i <= 10; i++)); do
  if ! /bin/launchctl print "${LAUNCH_DOMAIN}/${LABEL}" >/dev/null 2>&1; then
    break
  fi
  sleep 0.3
done
log_ok "后台服务已停止: ${LABEL}"

# 2. Remove LaunchAgent plist
if [[ -f "${PLIST_PATH}" ]]; then
  rm -f "${PLIST_PATH}"
  log_ok "已移除 LaunchAgent 配置: ${PLIST_PATH}"
else
  log_info "未发现 LaunchAgent 配置文件（已跳过）: ${PLIST_PATH}"
fi

# 3. Remove Desktop shortcut
if [[ -f "${SHORTCUT_PATH}" ]]; then
  rm -f "${SHORTCUT_PATH}"
  log_ok "已移除桌面快捷方式: ${SHORTCUT_PATH}"
else
  log_info "未发现桌面快捷方式（已跳过）: ${SHORTCUT_PATH}"
fi

# 4. Preserve local SQLite database and report clearly
echo ""
echo "============================================================"
echo " Quant Terminal · macOS 本地后台服务已卸载"
echo "============================================================"
if [[ -f "${DB_PATH}" ]]; then
  DB_SIZE="$(du -h "${DB_PATH}" | awk '{print $1}')"
  echo " 本地数据已保留 : ${DB_PATH} (${DB_SIZE})"
  echo " 如需彻底清理   : rm -f \"${DB_PATH}\""
else
  echo " 本地数据目录   : ${ROOT_DIR}/data（当前无 market_ticks.db，未执行删除）"
fi
if [[ -f "${STDOUT_LOG}" || -f "${STDERR_LOG}" ]]; then
  echo " 历史日志文件   : ${STDOUT_LOG}"
  echo "                  ${STDERR_LOG}"
  echo " （日志已保留便于排查，如需清理可运行: rm -f \"${STDOUT_LOG}\" \"${STDERR_LOG}\"）"
fi
echo "============================================================"
