/* Client-side Technical Indicators & Heikin-Ashi Transform (Parity with quant_terminal/indicators.py) */
(function () {
  "use strict";

  function sma(values, n) {
    const out = new Array(values.length).fill(null);
    const p = Math.max(1, Math.round(Number(n) || 5));
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
      sum += values[i];
      if (i >= p) sum -= values[i - p];
      if (i >= p - 1) out[i] = sum / p;
    }
    return out;
  }

  function ema(values, n) {
    const out = new Array(values.length).fill(null);
    const p = Math.max(1, Math.round(Number(n) || 5));
    if (!values.length) return out;
    const k = 2 / (p + 1);
    let prev = values[0];
    out[0] = prev;
    for (let i = 1; i < values.length; i++) {
      prev = values[i] * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  }

  function ma(values, n, kind) {
    return String(kind || "SMA").toUpperCase() === "EMA" ? ema(values, n) : sma(values, n);
  }

  function boll(values, n = 20, k = 2) {
    const p = Math.max(2, Math.round(Number(n) || 20));
    const mult = Math.max(0.1, Number(k) || 2);
    const mid = sma(values, p);
    const up = new Array(values.length).fill(null);
    const lo = new Array(values.length).fill(null);
    for (let i = p - 1; i < values.length; i++) {
      const m = mid[i];
      let ss = 0;
      for (let j = i - p + 1; j <= i; j++) {
        const d = values[j] - m;
        ss += d * d;
      }
      const sd = Math.sqrt(ss / (p - 1));
      up[i] = m + mult * sd;
      lo[i] = m - mult * sd;
    }
    return { up, mid, lo };
  }

  function macd(values, fast = 12, slow = 26, signal = 9) {
    if (!values.length) return { dif: [], dea: [], hist: [] };
    const ef = ema(values, fast);
    const es = ema(values, slow);
    const dif = values.map((_, i) => ef[i] - es[i]);
    const dea = ema(dif, signal);
    const hist = dif.map((d, i) => 2 * (d - dea[i]));
    return { dif, dea, hist };
  }

  function rsi(values, n = 14) {
    const out = new Array(values.length).fill(null);
    if (values.length <= n) return out;
    let g = 0;
    let l = 0;
    for (let i = 1; i <= n; i++) {
      const d = values[i] - values[i - 1];
      if (d >= 0) g += d;
      else l -= d;
    }
    let avgG = g / n;
    let avgL = l / n;
    out[n] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
    for (let i = n + 1; i < values.length; i++) {
      const d = values[i] - values[i - 1];
      avgG = (avgG * (n - 1) + Math.max(0, d)) / n;
      avgL = (avgL * (n - 1) + Math.max(0, -d)) / n;
      out[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
    }
    return out;
  }

  function heikinAshi(candles) {
    const out = [];
    for (let i = 0; i < candles.length; i++) {
      const b = candles[i];
      const haClose = (b.open + b.high + b.low + b.close) / 4;
      const haOpen = i === 0 ? (b.open + b.close) / 2 : (out[i - 1].open + out[i - 1].close) / 2;
      const haHigh = Math.max(b.high, haOpen, haClose);
      const haLow = Math.min(b.low, haOpen, haClose);
      out.push({ ...b, open: haOpen, high: haHigh, low: haLow, close: haClose });
    }
    return out;
  }

  window.QTInd = { sma, ema, ma, boll, macd, rsi, heikinAshi };
})();
