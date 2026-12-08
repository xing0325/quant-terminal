/* ==========================================================================
   iFinD Supercharts · Rich Indicators Popover & Config Manager
   Public API: window.QTIndicatorsPanel
     - DEFAULT_CONFIG
     - loadConfig()
     - saveConfig(cfg)
     - toLegacyIndicators(cfg)
     - syncFromLegacy(legacyMap)
     - mount(popoverEl, { onChange, onOpenTechnicals })
   ========================================================================== */
(function () {
  "use strict";

  const STORAGE_KEY_V2 = "qt_indicator_config_v2";
  const LEGACY_PREFS_KEY = "qt_supercharts_prefs";

  const PRESET_PERIODS = [5, 10, 20, 30, 60, 120, 250];

  const CUSTOM_COLOR_PALETTE = [
    "#2dd4bf",
    "#f43f5e",
    "#a3e635",
    "#60a5fa",
    "#fbbf24",
    "#e879f9",
    "#34d399",
    "#fb7185",
    "#818cf8",
    "#fdba74",
  ];

  function makeDefaultConfig() {
    return {
      mas: [
        { id: "ma_5", period: 5, kind: "SMA", enabled: true, color: "#f7b731", width: 1.8 },
        { id: "ma_10", period: 10, kind: "SMA", enabled: true, color: "#38bdf8", width: 1.4 },
        { id: "ma_20", period: 20, kind: "SMA", enabled: true, color: "#c084fc", width: 1.4 },
        { id: "ma_30", period: 30, kind: "SMA", enabled: false, color: "#fb923c", width: 1.3 },
        { id: "ma_60", period: 60, kind: "SMA", enabled: false, color: "#22c55e", width: 1.4 },
        { id: "ma_120", period: 120, kind: "SMA", enabled: false, color: "#f472b6", width: 1.2 },
        { id: "ma_250", period: 250, kind: "SMA", enabled: false, color: "#94a3b8", width: 1.2 },
      ],
      boll: {
        enabled: true,
        n: 20,
        k: 2.0,
        up: { color: "#3b82f6", width: 1.2 },
        mid: { color: "#f7b731", width: 1.1 },
        lo: { color: "#3b82f6", width: 1.2 },
      },
      vol: {
        enabled: true,
        ma: { enabled: true, period: 5, color: "#f7b731", width: 1.3 },
      },
      macd: {
        enabled: false,
        fast: 12,
        slow: 26,
        signal: 9,
        dif: { color: "#2962ff", width: 1.4 },
        dea: { color: "#f7b731", width: 1.4 },
      },
      rsi: {
        enabled: false,
        period: 14,
        line: { color: "#a78bfa", width: 1.5 },
      },
    };
  }

  const DEFAULT_CONFIG = makeDefaultConfig();

  const PRESET_MAP = new Map(DEFAULT_CONFIG.mas.map((m) => [m.period, m]));

  /* ------------------------------------------------------------------------
     Validation & Normalization Utilities
     ------------------------------------------------------------------------ */
  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function sanitizeColor(val, fallback) {
    if (typeof val === "string") {
      const s = val.trim();
      const m6 = /^#([0-9a-f]{6})$/i.exec(s);
      if (m6) return "#" + m6[1].toLowerCase();
      const m3 = /^#([0-9a-f]{3})$/i.exec(s);
      if (m3) {
        const c = m3[1].toLowerCase();
        return "#" + c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
      }
    }
    return fallback || "#f7b731";
  }

  function clampWidth(val, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.round(Math.min(5.0, Math.max(0.5, n)) * 10) / 10;
  }

  function clampInt(val, min, max, fallback) {
    const n = Math.round(Number(val));
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function clampFloat(val, min, max, decimals, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    const factor = Math.pow(10, decimals);
    return Math.round(Math.min(max, Math.max(min, n)) * factor) / factor;
  }

  function formatWidth(w) {
    return clampWidth(w, 1.4).toFixed(1) + "px";
  }

  function widthToPct(w) {
    const cw = clampWidth(w, 1.4);
    return (((cw - 0.5) / 4.5) * 100).toFixed(2) + "%";
  }

  function normalizeLineStyle(raw, def) {
    const src = raw && typeof raw === "object" ? raw : {};
    return {
      color: sanitizeColor(src.color, def.color),
      width: clampWidth(src.width, def.width),
    };
  }

  function normalizeMaItem(raw, fallbackIdx, usedIds) {
    if (!raw || typeof raw !== "object") return null;
    const period = clampInt(raw.period, 1, 500, 5);
    const kind = String(raw.kind || "SMA").toUpperCase() === "EMA" ? "EMA" : "SMA";
    const preset = PRESET_MAP.get(period);
    const defaultColor = preset
      ? preset.color
      : CUSTOM_COLOR_PALETTE[fallbackIdx % CUSTOM_COLOR_PALETTE.length];
    const defaultWidth = preset ? preset.width : 1.4;

    let id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `ma_${period}`;
    if (usedIds.has(id)) {
      const alt = `${kind.toLowerCase()}_${period}`;
      id = usedIds.has(alt) ? `ma_${period}_${fallbackIdx}_${Date.now().toString(36)}` : alt;
    }
    usedIds.add(id);

    return {
      id,
      period,
      kind,
      enabled: Boolean(raw.enabled),
      color: sanitizeColor(raw.color, defaultColor),
      width: clampWidth(raw.width, defaultWidth),
    };
  }

  function normalizeConfig(raw) {
    const def = makeDefaultConfig();
    if (!raw || typeof raw !== "object") return def;

    let mas;
    if (Array.isArray(raw.mas)) {
      const usedIds = new Set();
      mas = [];
      for (let i = 0; i < raw.mas.length; i++) {
        const item = normalizeMaItem(raw.mas[i], i, usedIds);
        if (item) mas.push(item);
      }
    } else {
      mas = def.mas;
    }

    const rBoll = raw.boll && typeof raw.boll === "object" ? raw.boll : {};
    const boll = {
      enabled: typeof rBoll.enabled === "boolean" ? rBoll.enabled : def.boll.enabled,
      n: clampInt(rBoll.n, 2, 200, def.boll.n),
      k: clampFloat(rBoll.k, 0.5, 5.0, 1, def.boll.k),
      up: normalizeLineStyle(rBoll.up, def.boll.up),
      mid: normalizeLineStyle(rBoll.mid, def.boll.mid),
      lo: normalizeLineStyle(rBoll.lo, def.boll.lo),
    };

    const rVol = raw.vol && typeof raw.vol === "object" ? raw.vol : {};
    const rVolMa = rVol.ma && typeof rVol.ma === "object" ? rVol.ma : {};
    const vol = {
      enabled: typeof rVol.enabled === "boolean" ? rVol.enabled : def.vol.enabled,
      ma: {
        enabled: typeof rVolMa.enabled === "boolean" ? rVolMa.enabled : def.vol.ma.enabled,
        period: clampInt(rVolMa.period, 1, 200, def.vol.ma.period),
        color: sanitizeColor(rVolMa.color, def.vol.ma.color),
        width: clampWidth(rVolMa.width, def.vol.ma.width),
      },
    };

    const rMacd = raw.macd && typeof raw.macd === "object" ? raw.macd : {};
    const macd = {
      enabled: typeof rMacd.enabled === "boolean" ? rMacd.enabled : def.macd.enabled,
      fast: clampInt(rMacd.fast, 2, 100, def.macd.fast),
      slow: clampInt(rMacd.slow, 2, 200, def.macd.slow),
      signal: clampInt(rMacd.signal, 2, 100, def.macd.signal),
      dif: normalizeLineStyle(rMacd.dif, def.macd.dif),
      dea: normalizeLineStyle(rMacd.dea, def.macd.dea),
    };

    const rRsi = raw.rsi && typeof raw.rsi === "object" ? raw.rsi : {};
    const rsi = {
      enabled: typeof rRsi.enabled === "boolean" ? rRsi.enabled : def.rsi.enabled,
      period: clampInt(rRsi.period, 2, 100, def.rsi.period),
      line: normalizeLineStyle(rRsi.line, def.rsi.line),
    };

    return { mas, boll, vol, macd, rsi };
  }

  function applyLegacyMapToConfig(cfg, legacy) {
    if (!legacy || typeof legacy !== "object") return cfg;

    const legacyMaMap = [
      ["ma5", 5],
      ["ma10", 10],
      ["ma20", 20],
      ["ma60", 60],
    ];

    for (let i = 0; i < legacyMaMap.length; i++) {
      const key = legacyMaMap[i][0];
      const period = legacyMaMap[i][1];
      if (!Object.prototype.hasOwnProperty.call(legacy, key) || legacy[key] === undefined) continue;
      const desired = Boolean(legacy[key]);
      const matches = cfg.mas.filter((m) => m && m.period === period);
      if (matches.length) {
        if (desired) {
          const primary =
            matches.find((m) => m.id === `ma_${period}`) ||
            matches.find((m) => m.kind === "SMA") ||
            matches[0];
          primary.enabled = true;
        } else {
          matches.forEach((m) => {
            m.enabled = false;
          });
        }
      } else if (desired) {
        const preset = PRESET_MAP.get(period);
        const added = preset
          ? { ...preset, id: makeUniqueMaId(period, preset.kind, cfg.mas), enabled: true }
          : {
              id: makeUniqueMaId(period, "SMA", cfg.mas),
              period,
              kind: "SMA",
              enabled: true,
              color: "#f7b731",
              width: 1.4,
            };
        insertMaSorted(cfg.mas, added);
      }
    }

    if (Object.prototype.hasOwnProperty.call(legacy, "boll") && legacy.boll !== undefined) {
      cfg.boll.enabled = Boolean(legacy.boll);
    }
    if (Object.prototype.hasOwnProperty.call(legacy, "vol") && legacy.vol !== undefined) {
      cfg.vol.enabled = Boolean(legacy.vol);
    }
    if (Object.prototype.hasOwnProperty.call(legacy, "macd") && legacy.macd !== undefined) {
      cfg.macd.enabled = Boolean(legacy.macd);
    }
    if (Object.prototype.hasOwnProperty.call(legacy, "rsi") && legacy.rsi !== undefined) {
      cfg.rsi.enabled = Boolean(legacy.rsi);
    }

    return cfg;
  }

  function escapeAttrVal(s) {
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
      return CSS.escape(String(s));
    }
    return String(s).replace(/["\\]/g, "\\$&");
  }

  function makeUniqueMaId(period, kind, mas) {
    const usedIds = new Set((mas || []).map((m) => m && m.id));
    const base = String(kind || "SMA").toUpperCase() === "EMA" ? `ema_${period}` : `ma_${period}`;
    if (!usedIds.has(base)) return base;
    let n = 2;
    while (usedIds.has(`${base}_${n}`)) n++;
    return `${base}_${n}`;
  }

  function insertMaSorted(mas, item) {
    let idx = mas.length;
    for (let i = 0; i < mas.length; i++) {
      if (mas[i].period > item.period) {
        idx = i;
        break;
      }
    }
    mas.splice(idx, 0, item);
  }

  function pickNextCustomColor(mas) {
    const used = new Set((mas || []).map((m) => String(m.color || "").toLowerCase()));
    for (let i = 0; i < CUSTOM_COLOR_PALETTE.length; i++) {
      if (!used.has(CUSTOM_COLOR_PALETTE[i].toLowerCase())) {
        return CUSTOM_COLOR_PALETTE[i];
      }
    }
    return CUSTOM_COLOR_PALETTE[(mas ? mas.length : 0) % CUSTOM_COLOR_PALETTE.length];
  }

  function readStorageJSON(key) {
    try {
      if (typeof localStorage === "undefined") return null;
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  function writeStorageJSON(key, val) {
    try {
      if (typeof localStorage === "undefined") return;
      localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {}
  }

  /* ------------------------------------------------------------------------
     Module State & Public Config API
     ------------------------------------------------------------------------ */
  let currentConfig = null;
  let mountedEl = null;
  let mountCallbacks = { onChange: null, onOpenTechnicals: null };
  let customDraft = { kind: "SMA", color: CUSTOM_COLOR_PALETTE[0] };
  let boundStopHandlers = null;

  function loadConfig() {
    const storedV2 = readStorageJSON(STORAGE_KEY_V2);
    if (storedV2 && typeof storedV2 === "object" && !Array.isArray(storedV2)) {
      currentConfig = normalizeConfig(storedV2);
      return deepClone(currentConfig);
    }

    const cfg = makeDefaultConfig();
    const legacyPrefs = readStorageJSON(LEGACY_PREFS_KEY);
    if (legacyPrefs && legacyPrefs.indicators && typeof legacyPrefs.indicators === "object") {
      applyLegacyMapToConfig(cfg, legacyPrefs.indicators);
    }
    currentConfig = normalizeConfig(cfg);
    return deepClone(currentConfig);
  }

  function saveConfig(cfg) {
    const normalized = normalizeConfig(cfg);
    currentConfig = normalized;
    writeStorageJSON(STORAGE_KEY_V2, normalized);
    return deepClone(normalized);
  }

  function getConfig() {
    if (!currentConfig) return loadConfig();
    return deepClone(currentConfig);
  }

  function toLegacyIndicators(cfg) {
    const c = cfg ? normalizeConfig(cfg) : currentConfig || normalizeConfig(loadConfig());
    const hasEnabledPeriod = (p) => c.mas.some((m) => m && m.period === p && m.enabled);
    return {
      ma5: hasEnabledPeriod(5),
      ma10: hasEnabledPeriod(10),
      ma20: hasEnabledPeriod(20),
      ma60: hasEnabledPeriod(60),
      boll: Boolean(c.boll && c.boll.enabled),
      vol: Boolean(c.vol && c.vol.enabled),
      macd: Boolean(c.macd && c.macd.enabled),
      rsi: Boolean(c.rsi && c.rsi.enabled),
    };
  }

  function syncFromLegacy(legacyMap) {
    if (!currentConfig) loadConfig();
    applyLegacyMapToConfig(currentConfig, legacyMap);
    saveConfig(currentConfig);
    if (mountedEl) {
      renderPanel({ preserveScroll: true });
    }
    return deepClone(currentConfig);
  }

  function emitChange() {
    writeStorageJSON(STORAGE_KEY_V2, currentConfig);
    updateDynamicHeaderStats();
    if (typeof mountCallbacks.onChange === "function") {
      try {
        mountCallbacks.onChange(deepClone(currentConfig));
      } catch (err) {
        if (typeof console !== "undefined" && console.error) {
          console.error("[QTIndicatorsPanel] onChange error:", err);
        }
      }
    }
  }

  /* ------------------------------------------------------------------------
     DOM Helpers
     ------------------------------------------------------------------------ */
  function el(tag, className, attrs) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (attrs) {
      const keys = Object.keys(attrs);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const v = attrs[k];
        if (v === undefined || v === null) continue;
        if (k === "text") node.textContent = String(v);
        else if (k === "checked") node.checked = Boolean(v);
        else if (k === "value") node.value = String(v);
        else node.setAttribute(k, String(v));
      }
    }
    return node;
  }

  function findMaForPreset(period) {
    const matches = currentConfig.mas.filter((m) => m.period === period);
    if (!matches.length) return null;
    return (
      matches.find((m) => m.id === `ma_${period}`) ||
      matches.find((m) => m.enabled) ||
      matches[0]
    );
  }

  function buildSummaryText() {
    const parts = [];
    const activeMas = currentConfig.mas.filter((m) => m.enabled).length;
    if (activeMas > 0) parts.push(`MA×${activeMas}`);
    if (currentConfig.boll.enabled) parts.push("BOLL");
    if (currentConfig.vol.enabled) parts.push("VOL");
    if (currentConfig.macd.enabled) parts.push("MACD");
    if (currentConfig.rsi.enabled) parts.push("RSI");
    return parts.length ? parts.join(" · ") : "未启用指标";
  }

  function updateDynamicHeaderStats() {
    if (!mountedEl) return;
    const summaryEl = mountedEl.querySelector("[data-qti-role='summary']");
    if (summaryEl) summaryEl.textContent = buildSummaryText();

    const activeMas = currentConfig.mas.filter((m) => m.enabled).length;
    const cntEl = mountedEl.querySelector("[data-qti-role='ma-count']");
    if (cntEl) {
      cntEl.textContent = `已启用 ${activeMas} 条`;
      cntEl.classList.toggle("is-zero", activeMas === 0);
    }

    syncPresetChipsInPlace();
  }

  function syncPresetChipsInPlace() {
    if (!mountedEl) return;
    const chips = mountedEl.querySelectorAll("[data-qti-preset]");
    for (let i = 0; i < chips.length; i++) {
      const chip = chips[i];
      const period = Number(chip.getAttribute("data-qti-preset"));
      const ma = findMaForPreset(period);
      const preset = PRESET_MAP.get(period);
      const isActive = Boolean(ma && ma.enabled);
      const dotColor = ma ? ma.color : preset ? preset.color : "#94a3b8";

      chip.classList.toggle("active", isActive);
      chip.setAttribute("aria-pressed", isActive ? "true" : "false");
      const dot = chip.querySelector(".qti-chip-dot");
      if (dot) dot.style.backgroundColor = dotColor;
    }
  }

  /**
   * Creates a reusable [Color Swatch] + [Width Slider + Live Line Preview + px Readout] control set.
   * Updates visual preview and fires emitChange() live at 60fps without losing input focus.
   */
  function createLineStyleControls(lineObj, labelForAria, onVisualMutate) {
    const colorWrap = el("label", "qti-color-wrap", { title: `${labelForAria} 线条颜色` });
    const colorInput = el("input", "qti-color-input", {
      type: "color",
      value: lineObj.color,
      "aria-label": `${labelForAria} 颜色`,
    });
    colorWrap.appendChild(colorInput);

    const widthGroup = el("div", "qti-width-group");
    const slider = el("input", "qti-range", {
      type: "range",
      min: "0.5",
      max: "5",
      step: "0.1",
      value: String(lineObj.width),
      title: `${labelForAria} 线条粗细 (0.5px ~ 5.0px)`,
      "aria-label": `${labelForAria} 粗细`,
    });
    slider.style.setProperty("--qti-pct", widthToPct(lineObj.width));

    const previewBox = el("span", "qti-preview-box", {
      title: `实时线条预览 (${formatWidth(lineObj.width)})`,
    });
    const previewLine = el("span", "qti-preview-line");
    previewLine.style.backgroundColor = lineObj.color;
    previewLine.style.height = `${lineObj.width}px`;
    previewBox.appendChild(previewLine);

    const widthVal = el("span", "qti-width-val", { text: formatWidth(lineObj.width) });

    widthGroup.appendChild(slider);
    widthGroup.appendChild(previewBox);
    widthGroup.appendChild(widthVal);

    colorInput.addEventListener("input", () => {
      const hex = sanitizeColor(colorInput.value, lineObj.color);
      lineObj.color = hex;
      previewLine.style.backgroundColor = hex;
      if (onVisualMutate) onVisualMutate();
      emitChange();
    });

    slider.addEventListener("input", () => {
      const w = clampWidth(slider.value, lineObj.width);
      lineObj.width = w;
      slider.style.setProperty("--qti-pct", widthToPct(w));
      previewLine.style.height = `${w}px`;
      previewBox.title = `实时线条预览 (${formatWidth(w)})`;
      widthVal.textContent = formatWidth(w);
      if (onVisualMutate) onVisualMutate();
      emitChange();
    });

    return { colorWrap, widthGroup };
  }

  /* ------------------------------------------------------------------------
     Section Builders
     ------------------------------------------------------------------------ */
  function buildHeader() {
    const hdr = el("div", "qti-header");
    const left = el("div", "qti-header-left");
    left.appendChild(el("span", "qti-title", { text: "指标与线条样式" }));
    left.appendChild(
      el("span", "qti-summary-pill", {
        text: buildSummaryText(),
        "data-qti-role": "summary",
      })
    );

    const live = el("span", "qti-live-badge", { title: "参数、颜色与线宽调整即时同步主图与副图" });
    live.appendChild(el("span", "qti-live-dot"));
    live.appendChild(el("span", "", { text: "实时生效" }));

    hdr.appendChild(left);
    hdr.appendChild(live);
    return hdr;
  }

  function buildMaSection() {
    const sec = el("section", "qti-section", { "aria-label": "均线组配置" });

    // Section header
    const activeCount = currentConfig.mas.filter((m) => m.enabled).length;
    const hdr = el("div", "qti-section-hdr");
    hdr.appendChild(el("span", "qti-section-title", { text: "均线组 (MA / EMA) · 周期 / 颜色 / 粗细" }));
    hdr.appendChild(
      el("span", `qti-count-badge${activeCount === 0 ? " is-zero" : ""}`, {
        text: `已启用 ${activeCount} 条`,
        "data-qti-role": "ma-count",
      })
    );
    sec.appendChild(hdr);

    // Quick MA Period Chips
    const chipsRow = el("div", "qti-preset-chips", { role: "group", "aria-label": "常用均线周期快捷切换" });
    for (let i = 0; i < PRESET_PERIODS.length; i++) {
      const period = PRESET_PERIODS[i];
      const existing = findMaForPreset(period);
      const preset = PRESET_MAP.get(period);
      const isActive = Boolean(existing && existing.enabled);
      const dotColor = existing ? existing.color : preset.color;

      const chip = el("button", `qti-chip${isActive ? " active" : ""}`, {
        type: "button",
        "data-qti-preset": String(period),
        "aria-pressed": isActive ? "true" : "false",
        title: `切换 MA${period} 显示（若已删除则一键恢复）`,
      });
      const dot = el("span", "qti-chip-dot");
      dot.style.backgroundColor = dotColor;
      chip.appendChild(dot);
      chip.appendChild(el("span", "", { text: String(period) }));

      chip.addEventListener("click", (e) => {
        e.stopPropagation();
        const found = findMaForPreset(period);
        if (found) {
          found.enabled = !found.enabled;
          // Update row checkbox & state in place if present
          const row = mountedEl && mountedEl.querySelector(`[data-qti-ma-id="${escapeAttrVal(found.id)}"]`);
          if (row) {
            row.classList.toggle("is-disabled", !found.enabled);
            const chk = row.querySelector("input[type='checkbox']");
            if (chk) chk.checked = found.enabled;
            emitChange();
            return;
          }
        } else {
          const restored = {
            ...preset,
            id: makeUniqueMaId(period, preset.kind, currentConfig.mas),
            enabled: true,
          };
          insertMaSorted(currentConfig.mas, restored);
        }
        emitChange();
        renderMaListOnly();
      });

      chipsRow.appendChild(chip);
    }
    sec.appendChild(chipsRow);

    // Add Custom MA inline bar
    const addBar = el("div", "qti-add-bar");
    const periodInput = el("input", "qti-add-period", {
      type: "number",
      min: "1",
      max: "500",
      step: "1",
      placeholder: "自定义周期 (如 13 / 55)",
      "aria-label": "自定义均线周期",
    });

    const kindBtn = el("button", `qti-kind-btn${customDraft.kind === "EMA" ? " is-ema" : ""}`, {
      type: "button",
      text: customDraft.kind,
      title: "点击切换 SMA / EMA",
      "aria-label": "切换自定义均线类型 SMA 或 EMA",
    });
    kindBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      customDraft.kind = customDraft.kind === "EMA" ? "SMA" : "EMA";
      kindBtn.textContent = customDraft.kind;
      kindBtn.classList.toggle("is-ema", customDraft.kind === "EMA");
    });

    customDraft.color = sanitizeColor(customDraft.color, pickNextCustomColor(currentConfig.mas));
    const addColorWrap = el("label", "qti-color-wrap", { title: "选择新均线颜色" });
    const addColorInput = el("input", "qti-color-input", {
      type: "color",
      value: customDraft.color,
      "aria-label": "新均线颜色",
    });
    addColorInput.addEventListener("input", () => {
      customDraft.color = sanitizeColor(addColorInput.value, customDraft.color);
    });
    addColorWrap.appendChild(addColorInput);

    const addBtn = el("button", "qti-add-btn", {
      type: "button",
      text: "＋ 添加均线",
      title: "添加任意周期的 SMA / EMA 均线 (1 ~ 500)",
    });

    const handleAddCustomMa = () => {
      const rawVal = periodInput.value.trim();
      const parsed = Math.round(Number(rawVal));
      if (!rawVal || !Number.isFinite(parsed) || parsed < 1 || parsed > 500) {
        periodInput.classList.add("is-invalid");
        periodInput.focus();
        setTimeout(() => periodInput.classList.remove("is-invalid"), 900);
        return;
      }

      const period = clampInt(parsed, 1, 500, 13);
      const kind = customDraft.kind === "EMA" ? "EMA" : "SMA";
      const newId = makeUniqueMaId(period, kind, currentConfig.mas);

      const newMa = {
        id: newId,
        period,
        kind,
        enabled: true,
        color: sanitizeColor(addColorInput.value, pickNextCustomColor(currentConfig.mas)),
        width: 1.4,
      };
      insertMaSorted(currentConfig.mas, newMa);

      // Prepare next unused color for rapid adding
      customDraft.color = pickNextCustomColor(currentConfig.mas);
      addColorInput.value = customDraft.color;
      periodInput.value = "";

      emitChange();
      renderMaListOnly(newId);
    };

    addBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      handleAddCustomMa();
    });

    periodInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        handleAddCustomMa();
      }
    });

    addBar.appendChild(periodInput);
    addBar.appendChild(kindBtn);
    addBar.appendChild(addColorWrap);
    addBar.appendChild(addBtn);
    sec.appendChild(addBar);

    // Per-MA editable rows container
    const listBox = el("div", "qti-ma-list", { "data-qti-role": "ma-list" });
    populateMaList(listBox);
    sec.appendChild(listBox);

    return sec;
  }

  function populateMaList(listBox) {
    listBox.replaceChildren();
    if (!currentConfig.mas.length) {
      listBox.appendChild(
        el("div", "qti-ma-empty", { text: "暂无均线 — 点击上方周期芯片或自定义添加" })
      );
      return;
    }

    for (let i = 0; i < currentConfig.mas.length; i++) {
      const ma = currentConfig.mas[i];
      listBox.appendChild(buildMaRow(ma));
    }
  }

  function buildMaRow(ma) {
    const row = el("div", `qti-ma-row${ma.enabled ? "" : " is-disabled"}`, {
      "data-qti-ma-id": ma.id,
    });

    const chk = el("input", "qti-chk", {
      type: "checkbox",
      checked: ma.enabled,
      title: `开启/关闭 ${ma.kind}${ma.period}`,
      "aria-label": `显示 ${ma.kind}${ma.period}`,
    });
    chk.addEventListener("change", () => {
      ma.enabled = chk.checked;
      row.classList.toggle("is-disabled", !ma.enabled);
      emitChange();
    });

    const periodInp = el("input", "qti-num-input", {
      type: "number",
      min: "1",
      max: "500",
      step: "1",
      value: String(ma.period),
      title: "均线周期 (1 ~ 500)",
      "aria-label": `${ma.kind}${ma.period} 周期`,
    });
    periodInp.addEventListener("input", () => {
      const raw = periodInp.value.trim();
      if (!raw) return;
      const v = Math.round(Number(raw));
      if (Number.isFinite(v) && v >= 1 && v <= 500) {
        ma.period = v;
        emitChange();
      }
    });
    periodInp.addEventListener("change", () => {
      const v = clampInt(periodInp.value, 1, 500, ma.period);
      ma.period = v;
      periodInp.value = String(v);
      emitChange();
    });

    const kindBtn = el("button", `qti-kind-btn${ma.kind === "EMA" ? " is-ema" : ""}`, {
      type: "button",
      text: ma.kind,
      title: "点击切换 SMA (简单均线) / EMA (指数均线)",
      "aria-label": `${ma.kind}${ma.period} 类型切换`,
    });
    kindBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      ma.kind = ma.kind === "EMA" ? "SMA" : "EMA";
      kindBtn.textContent = ma.kind;
      kindBtn.classList.toggle("is-ema", ma.kind === "EMA");
      emitChange();
    });

    const { colorWrap, widthGroup } = createLineStyleControls(ma, `${ma.kind}${ma.period}`);

    const delBtn = el("button", "qti-del-btn", {
      type: "button",
      text: "×",
      title: `删除 ${ma.kind}${ma.period}`,
      "aria-label": `删除 ${ma.kind}${ma.period}`,
    });
    delBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = currentConfig.mas.findIndex((item) => item.id === ma.id);
      if (idx !== -1) {
        currentConfig.mas.splice(idx, 1);
        emitChange();
        renderMaListOnly();
      }
    });

    row.appendChild(chk);
    row.appendChild(periodInp);
    row.appendChild(kindBtn);
    row.appendChild(colorWrap);
    row.appendChild(widthGroup);
    row.appendChild(delBtn);

    return row;
  }

  function renderMaListOnly(highlightId) {
    if (!mountedEl) return;
    const listBox = mountedEl.querySelector("[data-qti-role='ma-list']");
    if (!listBox) return;
    populateMaList(listBox);
    updateDynamicHeaderStats();
    if (highlightId) {
      const newRow = listBox.querySelector(`[data-qti-ma-id="${escapeAttrVal(highlightId)}"]`);
      if (newRow && typeof newRow.scrollIntoView === "function") {
        newRow.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    }
  }

  function buildBollSection() {
    const sec = el("section", "qti-section", { "aria-label": "布林带 BOLL 配置" });
    const boll = currentConfig.boll;

    const card = el("div", `qti-card${boll.enabled ? "" : " is-disabled"}`);

    // Header row: master toggle + N / K inputs
    const hdr = el("div", "qti-card-hdr");
    const masterLabel = el("label", "qti-master-label");
    const chk = el("input", "qti-chk", {
      type: "checkbox",
      checked: boll.enabled,
      "aria-label": "启用布林带 BOLL",
    });
    chk.addEventListener("change", () => {
      boll.enabled = chk.checked;
      card.classList.toggle("is-disabled", !boll.enabled);
      emitChange();
    });
    masterLabel.appendChild(chk);
    masterLabel.appendChild(el("span", "", { text: "布林带 BOLL" }));

    const params = el("div", "qti-params-inline");

    const nWrap = el("label", "qti-param-item");
    nWrap.appendChild(el("span", "", { text: "周期 N" }));
    const nInput = el("input", "qti-num-input sm", {
      type: "number",
      min: "2",
      max: "200",
      step: "1",
      value: String(boll.n),
      "aria-label": "布林带周期 N",
    });
    nInput.addEventListener("input", () => {
      const raw = nInput.value.trim();
      if (!raw) return;
      const v = Math.round(Number(raw));
      if (Number.isFinite(v) && v >= 2 && v <= 200) {
        boll.n = v;
        emitChange();
      }
    });
    nInput.addEventListener("change", () => {
      const v = clampInt(nInput.value, 2, 200, boll.n);
      boll.n = v;
      nInput.value = String(v);
      emitChange();
    });
    nWrap.appendChild(nInput);

    const kWrap = el("label", "qti-param-item");
    kWrap.appendChild(el("span", "", { text: "倍数 K" }));
    const kInput = el("input", "qti-num-input sm", {
      type: "number",
      min: "0.5",
      max: "5",
      step: "0.1",
      value: String(boll.k),
      "aria-label": "布林带倍数 K",
    });
    kInput.addEventListener("input", () => {
      const raw = kInput.value.trim();
      if (!raw) return;
      const v = Number(raw);
      if (Number.isFinite(v) && v >= 0.5 && v <= 5.0) {
        boll.k = Math.round(v * 10) / 10;
        emitChange();
      }
    });
    kInput.addEventListener("change", () => {
      const v = clampFloat(kInput.value, 0.5, 5.0, 1, boll.k);
      boll.k = v;
      kInput.value = String(v);
      emitChange();
    });
    kWrap.appendChild(kInput);

    params.appendChild(nWrap);
    params.appendChild(kWrap);
    hdr.appendChild(masterLabel);
    hdr.appendChild(params);
    card.appendChild(hdr);

    // 3 sub-rows: UP, MID, LO
    const subrows = el("div", "qti-subrows");
    const bandSpecs = [
      ["上轨 UP", boll.up],
      ["中轨 MID", boll.mid],
      ["下轨 LO", boll.lo],
    ];
    for (let i = 0; i < bandSpecs.length; i++) {
      const row = el("div", "qti-style-row");
      row.appendChild(el("span", "qti-row-label", { text: bandSpecs[i][0] }));
      const { colorWrap, widthGroup } = createLineStyleControls(
        bandSpecs[i][1],
        `BOLL ${bandSpecs[i][0]}`
      );
      row.appendChild(colorWrap);
      row.appendChild(widthGroup);
      subrows.appendChild(row);
    }
    card.appendChild(subrows);

    sec.appendChild(card);
    return sec;
  }

  function buildSubIndicatorsSection() {
    const sec = el("section", "qti-section", { "aria-label": "副图指标配置" });

    const secHdr = el("div", "qti-section-hdr");
    secHdr.appendChild(el("span", "qti-section-title", { text: "副图指标 · 独立颜色与线宽" }));
    sec.appendChild(secHdr);

    // 1. VOL card
    sec.appendChild(buildVolCard());
    // 2. MACD card
    sec.appendChild(buildMacdCard());
    // 3. RSI card
    sec.appendChild(buildRsiCard());

    return sec;
  }

  function buildVolCard() {
    const vol = currentConfig.vol;
    const card = el("div", `qti-card${vol.enabled ? "" : " is-disabled"}`);

    const hdr = el("div", "qti-card-hdr");
    const masterLabel = el("label", "qti-master-label");
    const chk = el("input", "qti-chk", {
      type: "checkbox",
      checked: vol.enabled,
      "aria-label": "启用成交量 VOL",
    });
    chk.addEventListener("change", () => {
      vol.enabled = chk.checked;
      card.classList.toggle("is-disabled", !vol.enabled);
      emitChange();
    });
    masterLabel.appendChild(chk);
    masterLabel.appendChild(el("span", "", { text: "成交量 VOL" }));
    hdr.appendChild(masterLabel);
    hdr.appendChild(el("span", "qti-sub-tag", { text: "副图量柱" }));
    card.appendChild(hdr);

    const subrows = el("div", "qti-subrows");
    const maRow = el("div", `qti-style-row${vol.ma.enabled ? "" : " is-disabled"}`);

    const maToggle = el("label", "qti-row-label-inline");
    const maChk = el("input", "qti-chk", {
      type: "checkbox",
      checked: vol.ma.enabled,
      "aria-label": "启用成交量均线",
    });
    maChk.addEventListener("change", () => {
      vol.ma.enabled = maChk.checked;
      maRow.classList.toggle("is-disabled", !vol.ma.enabled);
      emitChange();
    });
    maToggle.appendChild(maChk);
    maToggle.appendChild(el("span", "", { text: "均量" }));

    const maPeriod = el("input", "qti-num-input sm", {
      type: "number",
      min: "1",
      max: "200",
      step: "1",
      value: String(vol.ma.period),
      title: "成交量均线周期 (1 ~ 200)",
      "aria-label": "成交量均线周期",
    });
    maPeriod.addEventListener("input", () => {
      const raw = maPeriod.value.trim();
      if (!raw) return;
      const v = Math.round(Number(raw));
      if (Number.isFinite(v) && v >= 1 && v <= 200) {
        vol.ma.period = v;
        emitChange();
      }
    });
    maPeriod.addEventListener("change", () => {
      const v = clampInt(maPeriod.value, 1, 200, vol.ma.period);
      vol.ma.period = v;
      maPeriod.value = String(v);
      emitChange();
    });

    const { colorWrap, widthGroup } = createLineStyleControls(vol.ma, "VOL 均量线");

    maRow.appendChild(maToggle);
    maRow.appendChild(maPeriod);
    maRow.appendChild(colorWrap);
    maRow.appendChild(widthGroup);
    subrows.appendChild(maRow);
    card.appendChild(subrows);

    return card;
  }

  function buildMacdCard() {
    const macd = currentConfig.macd;
    const card = el("div", `qti-card${macd.enabled ? "" : " is-disabled"}`);

    const hdr = el("div", "qti-card-hdr");
    const masterLabel = el("label", "qti-master-label");
    const chk = el("input", "qti-chk", {
      type: "checkbox",
      checked: macd.enabled,
      "aria-label": "启用 MACD 指标",
    });
    chk.addEventListener("change", () => {
      macd.enabled = chk.checked;
      card.classList.toggle("is-disabled", !macd.enabled);
      emitChange();
    });
    masterLabel.appendChild(chk);
    masterLabel.appendChild(el("span", "", { text: "MACD" }));

    const params = el("div", "qti-params-inline");
    const paramSpecs = [
      ["快", "fast", 2, 100],
      ["慢", "slow", 2, 200],
      ["信号", "signal", 2, 100],
    ];
    for (let i = 0; i < paramSpecs.length; i++) {
      const label = paramSpecs[i][0];
      const field = paramSpecs[i][1];
      const min = paramSpecs[i][2];
      const max = paramSpecs[i][3];

      const wrap = el("label", "qti-param-item");
      wrap.appendChild(el("span", "", { text: label }));
      const inp = el("input", "qti-num-input sm", {
        type: "number",
        min: String(min),
        max: String(max),
        step: "1",
        value: String(macd[field]),
        "aria-label": `MACD ${label}`,
      });
      inp.addEventListener("input", () => {
        const raw = inp.value.trim();
        if (!raw) return;
        const v = Math.round(Number(raw));
        if (Number.isFinite(v) && v >= min && v <= max) {
          macd[field] = v;
          emitChange();
        }
      });
      inp.addEventListener("change", () => {
        const v = clampInt(inp.value, min, max, macd[field]);
        macd[field] = v;
        inp.value = String(v);
        emitChange();
      });
      wrap.appendChild(inp);
      params.appendChild(wrap);
    }

    hdr.appendChild(masterLabel);
    hdr.appendChild(params);
    card.appendChild(hdr);

    const subrows = el("div", "qti-subrows");
    const lines = [
      ["DIF 线", macd.dif],
      ["DEA 线", macd.dea],
    ];
    for (let i = 0; i < lines.length; i++) {
      const row = el("div", "qti-style-row");
      row.appendChild(el("span", "qti-row-label", { text: lines[i][0] }));
      const { colorWrap, widthGroup } = createLineStyleControls(lines[i][1], `MACD ${lines[i][0]}`);
      row.appendChild(colorWrap);
      row.appendChild(widthGroup);
      subrows.appendChild(row);
    }
    card.appendChild(subrows);

    return card;
  }

  function buildRsiCard() {
    const rsi = currentConfig.rsi;
    const card = el("div", `qti-card${rsi.enabled ? "" : " is-disabled"}`);

    const hdr = el("div", "qti-card-hdr");
    const masterLabel = el("label", "qti-master-label");
    const chk = el("input", "qti-chk", {
      type: "checkbox",
      checked: rsi.enabled,
      "aria-label": "启用 RSI 强弱指标",
    });
    chk.addEventListener("change", () => {
      rsi.enabled = chk.checked;
      card.classList.toggle("is-disabled", !rsi.enabled);
      emitChange();
    });
    masterLabel.appendChild(chk);
    masterLabel.appendChild(el("span", "", { text: "RSI 强弱指标" }));

    const params = el("div", "qti-params-inline");
    const pWrap = el("label", "qti-param-item");
    pWrap.appendChild(el("span", "", { text: "周期" }));
    const pInput = el("input", "qti-num-input sm", {
      type: "number",
      min: "2",
      max: "100",
      step: "1",
      value: String(rsi.period),
      "aria-label": "RSI 周期",
    });
    pInput.addEventListener("input", () => {
      const raw = pInput.value.trim();
      if (!raw) return;
      const v = Math.round(Number(raw));
      if (Number.isFinite(v) && v >= 2 && v <= 100) {
        rsi.period = v;
        emitChange();
      }
    });
    pInput.addEventListener("change", () => {
      const v = clampInt(pInput.value, 2, 100, rsi.period);
      rsi.period = v;
      pInput.value = String(v);
      emitChange();
    });
    pWrap.appendChild(pInput);
    params.appendChild(pWrap);

    hdr.appendChild(masterLabel);
    hdr.appendChild(params);
    card.appendChild(hdr);

    const subrows = el("div", "qti-subrows");
    const row = el("div", "qti-style-row");
    row.appendChild(el("span", "qti-row-label", { text: "RSI 线" }));
    const { colorWrap, widthGroup } = createLineStyleControls(rsi.line, "RSI 线");
    row.appendChild(colorWrap);
    row.appendChild(widthGroup);
    subrows.appendChild(row);
    card.appendChild(subrows);

    return card;
  }

  function buildFooter() {
    const foot = el("div", "qti-footer");

    const resetBtn = el("button", "qti-foot-btn", {
      type: "button",
      text: "↺ 恢复默认样式",
      title: "将所有均线、布林带与副图参数/颜色/粗细重置为默认值",
    });
    resetBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      currentConfig = makeDefaultConfig();
      customDraft.color = pickNextCustomColor(currentConfig.mas);
      saveConfig(currentConfig);
      renderPanel({ preserveScroll: false });
      if (typeof mountCallbacks.onChange === "function") {
        try {
          mountCallbacks.onChange(deepClone(currentConfig));
        } catch (err) {
          if (typeof console !== "undefined" && console.error) {
            console.error("[QTIndicatorsPanel] onChange error:", err);
          }
        }
      }
    });

    const techBtn = el("button", "qti-foot-btn primary", {
      type: "button",
      text: "🧭 26 项技术指标仪表盘 →",
      title: "打开完整 26 项技术指标震荡/均线仪表盘",
    });
    techBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (typeof mountCallbacks.onOpenTechnicals === "function") {
        mountCallbacks.onOpenTechnicals();
      }
    });

    foot.appendChild(resetBtn);
    foot.appendChild(techBtn);
    return foot;
  }

  /* ------------------------------------------------------------------------
     Mount & Render Lifecycle
     ------------------------------------------------------------------------ */
  function renderPanel(opts) {
    if (!mountedEl) return;
    const preserveScroll = Boolean(opts && opts.preserveScroll);
    const prevScrollEl = mountedEl.querySelector(".qti-scroll");
    const prevScrollTop = preserveScroll && prevScrollEl ? prevScrollEl.scrollTop : 0;

    const frag = document.createDocumentFragment();
    frag.appendChild(buildHeader());

    const scroll = el("div", "qti-scroll");
    scroll.appendChild(buildMaSection());
    scroll.appendChild(buildBollSection());
    scroll.appendChild(buildSubIndicatorsSection());
    frag.appendChild(scroll);

    frag.appendChild(buildFooter());

    mountedEl.replaceChildren(frag);
    if (preserveScroll && prevScrollTop > 0) {
      scroll.scrollTop = prevScrollTop;
    }
  }

  function detachStopHandlers(target) {
    if (!target || !boundStopHandlers) return;
    target.removeEventListener("click", boundStopHandlers.stop);
    target.removeEventListener("mousedown", boundStopHandlers.stop);
    target.removeEventListener("pointerdown", boundStopHandlers.stop);
    target.removeEventListener("wheel", boundStopHandlers.stop);
    boundStopHandlers = null;
  }

  function mount(popoverEl, options) {
    if (!popoverEl) return null;

    if (mountedEl && mountedEl !== popoverEl) {
      detachStopHandlers(mountedEl);
    } else if (mountedEl === popoverEl) {
      detachStopHandlers(popoverEl);
    }

    mountedEl = popoverEl;
    mountCallbacks = {
      onChange: options && typeof options.onChange === "function" ? options.onChange : null,
      onOpenTechnicals:
        options && typeof options.onOpenTechnicals === "function"
          ? options.onOpenTechnicals
          : null,
    };

    if (!currentConfig) {
      loadConfig();
    }
    customDraft.color = pickNextCustomColor(currentConfig.mas);

    popoverEl.classList.add("qt-ind-popover");
    // Override any legacy inline width (e.g. style="width:260px;" from index.html)
    if (popoverEl.style && popoverEl.style.width) {
      popoverEl.style.width = "";
    }

    const stop = (e) => {
      e.stopPropagation();
    };
    popoverEl.addEventListener("click", stop);
    popoverEl.addEventListener("mousedown", stop);
    popoverEl.addEventListener("pointerdown", stop);
    popoverEl.addEventListener("wheel", stop, { passive: true });
    boundStopHandlers = { stop };

    renderPanel({ preserveScroll: false });
    return getConfig();
  }

  window.QTIndicatorsPanel = {
    DEFAULT_CONFIG,
    loadConfig,
    saveConfig,
    getConfig,
    toLegacyIndicators,
    syncFromLegacy,
    mount,
  };
})();
