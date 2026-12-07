# Quant Terminal (iFinD Supercharts) · 跨机开发交接文档 (`HANDOFF.md`)

> **交接目的**：本仓库从原 Linux 开发机完整同步至 GitHub，方便在 **macOS + Antigravity 桌面端（Antigravity App）** 接续开发（配合桌面端侧边栏 Built-in Browser 划词批注与截图引用，处理新一波系统与 UI 反馈）。
> **交接基线时间**：`2026-12-08` ｜ **代码规模**：约 `21,375` 行（纯 Python 标准库后端 + 原生 Canvas/SVG/Vanilla JS 前端，零外部 CDN 依赖）｜ **测试状态**：`17/17 PASS`

---

## 1. Mac 端 30 秒开箱启动（零第三方依赖）

本项目离线回放与测试模式**不依赖任何第三方 pip 包**（仅使用 Python 3.10+ 标准库），`quant-term` 启动脚本已适配自动回退到系统 `python3`。

```bash
# 1. 克隆仓库（私有仓库）
git clone https://github.com/xing0325/quant-terminal.git
cd quant-terminal

# 2. 下载脱敏后的真实 A 股种子行情库（7.1 MB gzip，解压 32 MB，无任何账号/Token）
mkdir -p data
gh release download seed-data-20261204 -D data
gunzip -f data/market_ticks.db.gz

# 3. 检查本地数据库状态（应看到 2026-12-04 55,610 ticks 等 4 个交易日缓存）
./quant-term status

# 4. 启动历史快照回放 Web 终端（默认端口 8765）
./quant-term replay --date 2026-12-04 --speed 10
```

启动后，直接在 **Antigravity 桌面端侧边栏 Built-in Browser** 打开：
`http://127.0.0.1:8765/`

### macOS vs Linux 平台边界说明
| 模式 / 命令 | macOS 可用？ | 说明 |
| :--- | :---: | :--- |
| `./quant-term replay` | ✅ 完全可用 | 驱动完整前端 UI、SSE 实时推流、5,599 只 A 股筛选/热图、7 维财务、Quant Lab 回测、自定义警报、AI 号池与复盘。 |
| `./quant-term status` | ✅ 完全可用 | 查看 `data/market_ticks.db` 缓存交易日与条数。 |
| `python3 -m unittest discover -s tests -v` | ✅ 完全可用 | 17 项核心单测与全 REST 接口端到端集成测试（~1.6s）。 |
| `./quant-term live` / `fetch` | ⚠️ 仅 Linux | 依赖同花顺 iFinD Linux `.so` SDK（`sdk/bin64/`，已通过 `.gitignore` 排除，未提交至仓库）。在 Mac 改完代码 `git push` 后，回 Linux 机 `git pull` 即可直接接入实盘行情。 |

---

## 2. 关联仓库与本地目录隔离说明

* **主代码仓库（本仓库，Private）**：`https://github.com/xing0325/quant-terminal`
* **静态设计展示页仓库（Public，独立 Git）**：`https://github.com/xing0325/quant-terminal-design`
  * 原 Linux 机上的 `design_showcase/` 目录指向该独立仓库，已加入 `.gitignore`，请勿混入本仓库主线。
* **旧版原型仓库（Private，历史归档）**：`https://github.com/xing0325/ifind-terminal`（早期版本，现已被本仓库 `quant-terminal` 取代）。

---

## 3. 代码库架构地图

### 3.1 后端（`quant_terminal/`，纯 Python 标准库）
| 文件 | 行数 | 职责 |
| :--- | ---: | :--- |
| [cli.py](quant_terminal/cli.py) | 189 | CLI 入口（`fetch` / `replay` / `live` / `status`），`live`/`fetch` 自动配置 `LD_LIBRARY_PATH`。 |
| [config.py](quant_terminal/config.py) | 145 | `.env` 加载、默认分组自选表（核心指数/股票/ETF/全球基准）、`TerminalConfig` & `LLMConfig`。 |
| [models.py](quant_terminal/models.py) | 191 | 统一行情数据模型：`OrderLevel` / `Tick` / `Bar1m` / `AlertEvent`（实盘与回放共用）。 |
| [storage.py](quant_terminal/storage.py) | 956 | SQLite 持久化层（`data/market_ticks.db`），涵盖行情、K 线、财务包、自选、持仓、自定义警报、备忘、OAuth 号池与缓存。 |
| [ths_client.py](quant_terminal/ths_client.py) | 960 | 线程安全的同花顺 iFinD SDK 封装（懒加载 `iFinDPy`，仅实盘/同步时调用）。 |
| [engine.py](quant_terminal/engine.py) | 1,448 | 核心 `MarketDataEngine`：统一编排回放帧推进、实盘轮询、5,583+ 全市场证券检索索引、SSE 状态快照、回测与 AI 调用。 |
| [web_server.py](quant_terminal/web_server.py) | 553 | 零依赖 `ThreadingHTTPServer` + Gzip 压缩 + 可选 `ACCESS_TOKEN` Cookie 鉴权 + `/api/stream` SSE 推送 + 全部 REST 路由。 |
| [indicators.py](quant_terminal/indicators.py) | 1,077 | 均线族（SMA/EMA/WMA/HULL/VWMA）、BOLL(20,2)、MACD、RSI、ATR、Supertrend、多周期聚合、TradingView 26 项技术仪表盘、5 类枢轴点、季节性矩阵。 |
| [analytics.py](quant_terminal/analytics.py) | 422 | 盘中实时指标与规则异动引擎（MA5 偏离、布林带触及、放量异动、个人目标价触发）。 |
| [custom_alerts.py](quant_terminal/custom_alerts.py) | 282 | 可组合条件警报引擎（`left [cross_up|cross_down|gt|lt] right`，支持边沿触发语义与回放隔离）。 |
| [backtest.py](quant_terminal/backtest.py) | 376 | 量化实验室（Layout 05）回测引擎，支持解析 Pine 风格脚本里的 `input(...)` 参数实时重跑策略。 |
| [financials_service.py](quant_terminal/financials_service.py) | 1,403 | 个股 7 维财务数据组装、阶段表现色块、债券/期权链、ETF 热图、大事件与 IPO 日历、中美国债收益率曲线、无历史数据时的锚定合成 K 线。 |
| [gpt_oauth_pool.py](quant_terminal/gpt_oauth_pool.py) | 1,161 | **多人共享 ChatGPT OAuth 订阅号池与负载均衡路由器**：PKCE（含 `127.0.0.1:1455` 自动回调与远程 URL 粘贴）、Device Code、`auth.json`/Token 导入、5h/周滑动额度同步、4 种调度策略与 429/401 自动故障转移。 |
| [llm_assistant.py](quant_terminal/llm_assistant.py) | 502 | AI 投研对话与「框选 K 线段落问 AI」分析器，路由优先级：`ChatGPT OAuth 号池` → `外部 OpenAI 兼容 API` → `本地量化规则与公告归因引擎`。 |

### 3.2 前端（`quant_terminal/static/`，零构建、直接改完刷新浏览器生效）
脚本按以下顺序在 [index.html](quant_terminal/static/index.html) 中 `defer` 加载，共享挂载在 `window` 上的模块命名空间：

| 文件 | 行数 | 职责 |
| :--- | ---: | :--- |
| [index.html](quant_terminal/static/index.html) | 695 | 页面骨架：顶部浏览器式多标签栏、SuperChart 工具栏、主舞台容器、常驻右侧自选+详情抽屉、全局搜索/警报/AI 号池弹窗。 |
| [styles.css](quant_terminal/static/styles.css) | 2,684 | 完整设计 Token、6 套 K 线/界面配色变量、A 股红涨绿跌/国际绿涨红跌极性切换、高密度专业表格与动效样式。 |
| [indicators.js](quant_terminal/static/indicators.js) | 101 | 前端轻量技术指标计算辅助（供 Canvas 实时重算均线/布林等）。 |
| [charts_ui.js](quant_terminal/static/charts_ui.js) | 940 | `window.QTCharts`：SVG/Canvas 财务与统计可视化套件（弹簧扫针半圆仪表盘、环形图、瀑布图、预测斜纹柱线图、多折线交互、Squarified Treemap 热力图、全局响应 Tooltip）。 |
| [superchart.js](quant_terminal/static/superchart.js) | 1,541 | 60fps HiDPI HTML5 Canvas K 线引擎：6 种形态（蜡烛/空心/OHLC/Heikin-Ashi/面积/折线）、6 套皮肤、画线/测距、`Shift+拖动` 框选 K 线段落问 AI、历史 K 线剪断步进回放（`✂`）、副图（VOL/MACD/RSI）、警报线与策略买卖点信号。 |
| [views_hub.js](quant_terminal/static/views_hub.js) | 2,825 | 二级投研中心全套页面渲染：右侧个股全维详情、新标签页导航、7 维财务与点击科目联动叠加图、季节性热力表、技术指标 3 仪表盘、期权 T 型链与 IV 微笑、债券、5,583 股筛选器、股票/ETF 热图、大事件与 IPO 日历、新闻流、投资组合、中美国债收益率曲线。 |
| [app.js](quant_terminal/static/app.js) | 2,453 | 总控 Controller：浏览器式多标签状态、6 套多图专业布局、SSE 订阅与回放控制条、右侧自选表与 5 抽屉切换、ChatGPT 号池管理弹窗、音效包（`static/sounds/*.mp3`）、`localStorage` 持久化偏好与全局快捷键。 |

> **设计规范参考**：[DESIGN.md](DESIGN.md) 与 [README.md](README.md) 记录了原始交互理念与界面模块清单（注意：`DESIGN.md` 为早期第一版交互规范，当前实际界面已演进为 `README.md` 与上述前端代码所实现的 TradingView Desktop 级多标签 Supercharts 形态）。

---

## 4. REST API & SSE 接口速查

### GET 接口
* `/api/state?code=...` — 全量实时快照（行情、时钟、回放进度、异动、状态）
* `/api/stream?code=...` — SSE 实时推流（约 400ms/帧）
* `/api/search?q=...&limit=30` — 全市场 5,599+ 标的秒级搜索
* `/api/watchlist` — 分组自选股列表
* `/api/chart?code=...&tf=D&limit=400` — K 线序列与指标（`1m/5m/15m/30m/60m/D/W/M`）
* `/api/symbol/overview?code=...` · `/api/symbol?code=...` — 个股摘要与详情
* `/api/financials?code=...` — 7 维财务指标数据包
* `/api/seasonality?code=...` — 季节性曲线与月度胜率矩阵
* `/api/technicals?code=...&tf=1D` — 26 项技术指标 + 3 仪表盘 + 枢轴点
* `/api/bonds?code=...` · `/api/options?code=...` — 关联债券与期权链
* `/api/screener` — 全市场筛选器（`q/industry/cap/pct/sort/dir/limit`）
* `/api/heatmap?kind=stock|etf&board=...` — 股票/ETF 面积热图
* `/api/calendar?week=0` — 大事件与 IPO 日历
* `/api/yield-curve` · `/api/global-radar` · `/api/sector-rotation` · `/api/portfolio`
* `/api/custom-alerts` · `/api/ai/pool`

### POST 接口
* `/api/control` — 回放控制（`toggle_pause / pause / resume / set_speed / seek / select`）
* `/api/watchlist` — 增删自选股
* `/api/portfolio` — 增改删持仓
* `/api/backtest` — 运行 Quant Lab 策略回测（支持 Pine `input(...)` 覆盖）
* `/api/alerts/ack` · `/api/custom-alerts` · `/api/custom-alerts/delete`
* `/api/notes` — 保存个股备忘与目标价/MA5 监控
* `/api/ai/analyze` · `/api/ai/segment` — 个股对话与框选 K 线段落 AI 复盘
* `/api/ai/config` · `/api/ai/oauth/start` · `/api/ai/oauth/callback` · `/api/ai/oauth/import` · `/api/ai/pool/account`

---

## 5. 数据库与安全红线

### SQLite 种子数据概况（`seed-data-20261204`）
* `ticks`: `58,529` 行（含 `2026-12-04` 完整交易日 20 只核心标的 3 秒级快照）
* `bars`: `58,248` 行（日线 + 5m/15m/60m 分钟线）
* `symbols`: `5,599` 行（全市场 A 股 + 指数 + ETF）
* `announcements`: `147` 行 ｜ `fundamentals`: `8` 行 ｜ `heatmap_snapshot`: `1` 份 ｜ `market_sentiment`: `1` 份 ｜ `hub_cache`: `etf_heatmap` & `ipo_calendar`
* **已确认脱敏**：种子库中 `gpt_oauth_accounts = 0`、`watch_notes = 0`、`custom_alerts = 0`，不含任何个人 API Key 或 OAuth Token。

### 安全注意事项（切勿违反）
1. **绝对不要将 `.env` 或运行时 `data/market_ticks.db` 提交进 Git**：
   * `.env` 包含同花顺账号密码、LLM Key 与访问口令（参考 [.env.example](.env.example) 按需在本地新建）。
   * 运行时通过页面配置的 **ChatGPT OAuth 号池 Token** 与 **自定义 API Key** 会写入 `data/market_ticks.db`（`gpt_oauth_accounts` 与 `hub_cache` 表），因此 `data/` 必须始终保持在 `.gitignore` 中。
2. **`quant_terminal/static/` 为零构建纯静态文件**：修改 JS/CSS/HTML 后无需重启后端，浏览器强刷即可生效；修改 `.py` 后重启 `./quant-term replay`。

---

## 6. 在 Mac 上给 Antigravity 桌面端的推荐开场方式

换到 Mac 打开本仓库后，可以直接这样开始新一波反馈迭代：

1. 先让终端启动本地服务：
   ```bash
   ./quant-term replay --date 2026-12-04 --speed 10
   ```
2. 在 Antigravity 桌面端侧边栏点击 `+` → **Browser**，打开 `http://127.0.0.1:8765/`。
3. 首轮对话让新会话先读 `HANDOFF.md`，然后你就可以直接在内置浏览器里边看页面边 **划词 Comment / 相机按钮截图引用** 逐条提反馈。
4. 每次改动完成后，用以下命令回归验证：
   ```bash
   python3 -m unittest discover -s tests -v
   ```
