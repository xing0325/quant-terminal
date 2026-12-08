# Quant Terminal (iFinD Supercharts) · 开发交接文档 (`HANDOFF.md`)

> **当前基线**：commit `eabc1af`（`2026-12-08`，分支 `main`）｜ **代码规模**：`37,153` 行（零第三方 Python 依赖标准库后端 + 原生 Canvas/SVG/Vanilla JS 前端，零构建零 CDN）｜ **测试状态**：`27/27 PASS`（`tests/test_core.py`）

---

## 1. 本机快速启动与回归命令（macOS）

> **端口提示**：本机 `8765` 端口已被宿主其他服务占用，**切勿 kill 8765 进程**；本终端统一使用 **`8766`** 端口。

```bash
# 1. 启动历史逐笔回放终端（端口 8766）
./quant-term replay --date 2026-12-04 --speed 10 --port 8766

# 2. 查看本地 SQLite 种子行情库状态
./quant-term status

# 3. 全量单元测试与 HTML 结构回归（27/27 PASS）
.venv/bin/python -m unittest discover -s tests -v
```

浏览器访问：`http://127.0.0.1:8766/`

### 平台边界说明
| 模式 / 命令 | macOS 可用？ | 说明 |
| :--- | :---: | :--- |
| `./quant-term replay` | ✅ 完全可用 | 完整驱动前端 UI、SSE 实时推流、5,583+ A 股筛选/热图、7 维财务、Quant Lab 回测、Scratch 3 报警积木、多视图回放、GPT 号池与多模态持仓截图识别。 |
| `tests/test_core.py` | ✅ 完全可用 | 27 项核心单测（指标/回测/Scratch 积木引擎/PE 三口径/多模态识图与本地 Apple Vision OCR/GPT OAuth 号池/HTTP 集成/HTML 结构回归）。 |
| `./quant-term live` / `fetch` | ⚠️ 仅 Linux | 依赖同花顺 iFinD Linux `.so` SDK（`sdk/bin64/`，已 `.gitignore`）。Mac 改完代码后在 Linux 实盘机拉取即可直连实盘。 |

---

## 2. 已定型的核心 UI/UX 设计铁律（后续迭代切勿回退）

1. **TradingView Desktop 黑底极简 + 1px 细线美学**：
   - 主画布纯黑 `#000000`（`--bg-pure`），侧栏深墨 `#0a0b0f`（`--bg-panel`），**所有板块分界与拖拽 Resizer 仅为 `1px` 细线**（配合透明 `7px` 拖拽热区），禁止出现粗灰条条与拼多多式霓虹胶囊。
   - **高对比度标签栏**：顶部标签条为深炭灰 `#1a1d24`，未选中标签沉底灰字；**选中标签**纯黑 `#000000` 向下无缝融通画布 + 顶边高亮 + 亮白加粗字体（浅色模式下为 `#dfe5ee` vs 纯白 `#ffffff`）。
   - **禁止顶部澳门新葡京广告风指数横条**：所有内置视图默认 `docks.top = []`，大盘指数安静放在左侧自选表顶部「核心指数」分组中。
   - **主图工具栏严格单行**：单行 monochrome 平铺样式，不换行、不放花哨渐变胶囊。
2. **收起/展开按钮坐标 0px 位移铁律**：
   - **左侧画笔工具栏（`#sc-draw-rail`）固定在最左侧**：最顶部 `#btn-toggle-left-dock` 控制左侧自选栏收起/展开，最底部 `#btn-toggle-bottom-dock` 控制底部回放栏收起/展开。
   - **最右侧图标轨（`#right-rail`）固定在最右侧**：最顶部 `#btn-toggle-right-dock` 控制右侧盘口栏收起/展开。
   - 同一个侧栏的展开与收起永远是**同一个按钮、同一个固定坐标**，禁止再做位置分离的悬浮展开条/箭头线。
3. **新标签页全屏 Cover 覆盖**：
   - `newtab`、`view_editor`、`alert_studio` 切入时自动挂载 `body.is-newtab-cover`，隐藏上下左右全部边栏、图标轨与悬浮窗，仅保留最顶浏览器标签栏，下方 `100%` 全屏覆盖。
   - 新标签页顶部统一包含 **4 个可选 Tab**：`🧭 快捷导航` | `💼 当前持仓` | `🧱 报警积木` | `🧩 视图编辑`。
4. **右侧栏极简单列 + 功能解耦**：
   - 左侧固定为自选股列表（支持表头列定制、多维筛选与排序）；右侧精简为 `324px` 单列盘口资金面板，顶部为 TradingView 风格价格与买一/卖一报价条，下方 5 个内部小 Tab：**`盘口` | `资金` | `委托` | `分时成交` | `基本`**（五/十档买卖盘收进 `委托`，逐笔/分时/分价收进 `分时成交`，不再常驻占屏）。
   - **`⚡ 个股异动`** 独立为完整浏览器标签页（右轨 ⚡ / 主菜单 / 新标签页直达），不在右栏占位。
   - **PE 悬停三口径浮层（`#qt-pe-popover`）**：悬停任何 PE 指标（右栏盘口/基本/全维、财务概览、自选表 PE 列）弹出浮层展示 **动态 PE（动）**、**静态 PE（静）** 与 **滚动 PE（TTM）**，切页/点击/滚动/`Esc` 自动收起。
5. **统一单页设置中心**：
   - 所有偏好（日夜主题、红绿极性、K 线皮肤、自选列、K 线悬浮窗字段、盘口档位、键盘流、音效、AI 号池）全部收敛在「系统设置」一页内并支持全局实时搜索，不散落小齿轮图标。
6. **Scratch 3 Desktop 原版风格报警积木（`.s3-*`）**：
   - 严格保持四栏 Scratch 3 体验：最左 **7 色圆点分类轨** → 左侧 **实色凸凹拼图积木托盘** → 中央 **大面积点阵无缝拼装画布**（圆弧黄色帽子时间块 + 橙色 C 型逻辑嵌套块 + 蓝/紫/青/绿实色条件块 + 纯白圆角数字胶囊 + 半透明下拉胶囊 + 蓝色底部动作块）→ 右侧 **绿色小旗 `⚑ 试算` / 红色停止 `■` 实时舞台与已保存规则列表**；7 大数据源体检折叠在顶栏按钮内。
7. **当前持仓截图识别路由**：
   - 默认优先走 **ChatGPT OAuth 共享号池 / Gemini 多模态视觉 API** 解析券商截图（已支持号池登录与备用 Gemini API 配置），仅在离线无模型时自动回退至 **macOS 原生 Apple Vision OCR**；识别结果与全市场 5,583 A 股 + 1,240 ETF 交叉校验后呈现差异对比表，支持手动微调与「合并更新 / 全量覆盖」。

---

## 3. 7 大报警标的域数据源实测结论（已如实标注于画布「📡 数据源状态」）

| 标的域 | 状态 | 说明 |
| :--- | :---: | :--- |
| 个股 / 核心指数 / 行业板块 | ✅ 就绪 | 本地库含 5,583 只 A 股快照、22 只核心回放标的（含真实 `turnover_ratio` 与 5 年 K 线）、31 申万一级 / 90 二级行业。 |
| 国家队 ETF | ✅ 就绪 | 已识别 9 只汇金核心宽基 ETF（`510300.SH` / `588000.SH` / `159915.SZ` / `510310.SH` / `510330.SH` / `510500.SH` / `159919.SZ` / `512100.SH` / `510050.SH`）并封装 `NT:HS300_BASKET` / `NT:ALL_BROAD` 组合监测。 |
| 概念指数（如 6G `886035.TI`） | 🟡 实盘直连 / 离线代理 | 实盘 iFinD 已接 `THS_WCQuery("同花顺概念指数 ...")` 拉取 `885/886xxx.TI`；本地离线回放库无 `.TI` 分笔时透明走行业/龙头代理。 |
| 股指期货 | 🟡 实盘直连 / 离线代理 | 实盘 iFinD 支持 `.CFE/.SHF`；本地离线库无期货逐笔，自动以对应现货指数代理。 |
| 北水（沪深港通） | 🔴 交易所规则受限 | 本地库无北水表；且自 **2024-08-19** 起沪深交易所停披盘中实时北向净买入，实盘 iFinD 仅可查北向盘后成交额与盘中南向资金实时流。 |

---

## 4. 代码库架构地图（最新行数）

### 4.1 后端（`quant_terminal/`，纯 Python 3.12 标准库）
| 文件 | 行数 | 职责 |
| :--- | ---: | :--- |
| [cli.py](quant_terminal/cli.py) | 189 | CLI 入口（`fetch` / `replay` / `live` / `status`）。 |
| [config.py](quant_terminal/config.py) | 145 | `.env` 加载、默认分组自选表、`TerminalConfig` & `LLMConfig`。 |
| [models.py](quant_terminal/models.py) | 191 | 统一行情模型：`OrderLevel` / `Tick` / `Bar1m` / `AlertEvent`。 |
| [storage.py](quant_terminal/storage.py) | 1,021 | SQLite 持久化（含 `custom_alerts.spec_json` 迁移、`sync_portfolio_positions` 原子合并/替换、OAuth 号池等）。 |
| [ths_client.py](quant_terminal/ths_client.py) | 1,013 | iFinD SDK 封装（含 `fetch_concept_indices()` 概念指数与 `fetch_connect_flows()` 互联互通查询）。 |
| [engine.py](quant_terminal/engine.py) | 2,034 | 核心 `MarketDataEngine`：回放/实盘推流、5,583+ 搜索、PE 三口径透传、7 大报警标的域目录与实时试算上下文构建。 |
| [web_server.py](quant_terminal/web_server.py) | 628 | `ThreadingHTTPServer` + Gzip + SSE + 全部 REST 路由（含报警试算/开关、持仓批量同步与多模态截图识图接口）。 |
| [custom_alerts.py](quant_terminal/custom_alerts.py) | 1,198 | Scratch 积木树引擎：多时区/开盘后/节点时间窗、换手异动/分时触黄线/BOLL/MA/MACD-RSI/北水、嵌套 `AND/OR/XOR` + `NOT` 取反、边沿触发与回放隔离。 |
| [ocr_service.py](quant_terminal/ocr_service.py) | 828 | 持仓截图识别双引擎：GPT OAuth 号池 / Gemini Vision 多模态优先 + macOS 原生 Swift Apple Vision 本地 OCR 自动兜底 + 全市场代码校验与差异对比。 |
| [financials_service.py](quant_terminal/financials_service.py) | 1,425 | 7 维财务数据、动态/静态/TTM 市盈率多口径计算、债券/期权/热图/日历/收益率曲线。 |
| [gpt_oauth_pool.py](quant_terminal/gpt_oauth_pool.py) | 1,170 | ChatGPT OAuth 多人共享号池（支持文本与 `input_image` 多模态视觉请求、PKCE/Device Code/Token 导入、4 种负载均衡与 429 容灾）。 |
| [llm_assistant.py](quant_terminal/llm_assistant.py) | 646 | 文本投研对话 + `dispatch_vision()` 多模态识图路由（GPT 号池 / Gemini 原生 REST / OpenAI 兼容视觉接口）。 |
| [indicators.py](quant_terminal/indicators.py) | 1,079 | 技术指标、多周期聚合、26 项仪表盘、枢轴点、季节性矩阵。 |
| [analytics.py](quant_terminal/analytics.py) | 487 | 盘中实时异动检测引擎。 |
| [backtest.py](quant_terminal/backtest.py) | 376 | Quant Lab 策略回测引擎。 |

### 4.2 前端（`quant_terminal/static/`，零构建直刷生效）
| 文件 | 行数 | 职责 |
| :--- | ---: | :--- |
| [index.html](quant_terminal/static/index.html) | 885 | 顶部多标签铬条、远左固定画笔轨（含左/底统一切换）、左自选、主舞台、右单列盘口、远右固定图标轨（含右统一切换）、全局 PE 浮层、键盘精灵、GPT 号池弹窗。 |
| [styles.css](quant_terminal/static/styles.css) | 7,442 | TradingView Obsidian 黑底 `1px` 细线体系、日夜双主题、新标签全屏 Cover、单列右栏、PE 浮层、独立异动页、Scratch 3 凸凹拼图积木与绿旗舞台样式。 |
| [app.js](quant_terminal/static/app.js) | 5,668 | 多标签控制、全屏 Cover 管理、4 边栏停靠与统一固定轨切换、多视图同步回放、跨屏克隆（`BroadcastChannel`）、东财/同花顺键盘流与拼音精灵、全局 PE 悬停委托、SSE 实时更新。 |
| [views_hub.js](quant_terminal/static/views_hub.js) | 7,032 | 新标签页 4 合 1 中心（快捷导航/当前持仓+多模态截图同步/Scratch 3 报警积木/拖拽视图编辑器）、单列极简右栏、独立「个股异动」页、统一可搜索设置中心及全部二级投研页面。 |
| [superchart.js](quant_terminal/static/superchart.js) | 1,676 | 60fps HiDPI Canvas K 线引擎（6 形态、6 皮肤、画线、Shift 框选问 AI、多图联动 K 线剪断回放、警报线）。 |
| [charts_ui.js](quant_terminal/static/charts_ui.js) | 956 | `window.QTCharts` SVG/Canvas 财务统计可视化组件库。 |
| [indicators.js](quant_terminal/static/indicators.js) | 101 | 前端轻量指标计算辅助。 |

---

## 5. 新增与核心 REST / SSE 接口速查

### GET
* `/api/state?code=...` · `/api/stream?code=...` — 全量快照与 SSE 实时推流
* `/api/alert-targets` — 7 大报警标的域可选列表 + 实时数据源体检状态
* `/api/custom-alerts` · `/api/portfolio` · `/api/watchlist` · `/api/ai/pool`
* `/api/search?q=...` · `/api/chart?code=...&tf=D` · `/api/symbol/overview?code=...`（含 `pe_dynamic` / `pe_static` / `pe_ttm`）
* `/api/financials` · `/api/seasonality` · `/api/technicals` · `/api/options` · `/api/bonds` · `/api/screener` · `/api/heatmap` · `/api/calendar` · `/api/yield-curve`

### POST
* `/api/custom-alerts` · `/api/custom-alerts/toggle` · `/api/custom-alerts/test` · `/api/custom-alerts/delete` — 积木/快捷报警规则保存、启停、实时试算与删除
* `/api/portfolio`（支持单条及 `action: "batch_sync"` 合并/全量覆盖）· `/api/portfolio/import-screenshot` — 持仓管理与多模态/OCR 截图解析
* `/api/control` · `/api/watchlist` · `/api/notes` · `/api/alerts/ack` · `/api/backtest`
* `/api/ai/analyze` · `/api/ai/segment` · `/api/ai/config` · `/api/ai/oauth/*` · `/api/ai/pool/*`

---

## 6. 安全与交接红线

1. **严禁将 `.env` 或 `data/`（含 `market_ticks.db`、已登录的 ChatGPT OAuth 号池凭证、本地 Vision OCR 缓存 `data/.cache/`）提交进 Git**——均已在 `.gitignore` 中排除。
2. 修改 `quant_terminal/static/*` 后浏览器强刷即生效；修改 `quant_terminal/*.py` 后需重启 `8766` 服务并运行 `.venv/bin/python -m unittest discover -s tests -v`。
3. 关联仓库与历史说明：本仓库主线为 `https://github.com/xing0325/quant-terminal`；`design_showcase/` 对应独立展示仓库，已在 `.gitignore` 隔离。
