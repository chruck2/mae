export type TimeframeKey = "5m" | "15m" | "1h" | "30m" | "4h" | "4d";
export type TickerKey = "BTC" | "SOL";

export const TICKER_MAP: Record<TickerKey, { productId: string; symbol: string }> = {
  BTC: { productId: "BTC-USD", symbol: "BTC-USD" },
  SOL: { productId: "SOL-USD", symbol: "SOL-USD" },
};

export const TIMEFRAME_MAP: Record<TimeframeKey, { granularity: number; bucketSize: number; label: string; note: string }> = {
  "5m": { granularity: 300, bucketSize: 1, label: "5m", note: "Coinbase 5m candles" },
  "15m": { granularity: 900, bucketSize: 1, label: "15m", note: "Coinbase 15m candles" },
  "1h": { granularity: 3600, bucketSize: 1, label: "1H", note: "Coinbase 1h candles" },
  "30m": { granularity: 900, bucketSize: 2, label: "30m", note: "Coinbase 30m (2x 15m)" },
  "4h": { granularity: 3600, bucketSize: 4, label: "4H", note: "Coinbase 4H (4x 1h)" },
  "4d": { granularity: 86400, bucketSize: 4, label: "4D", note: "Coinbase 4D (4x 1d)" },
};

export type Candle = { time: number; open: number; high: number; low: number; close: number; volume?: number };
export type Signal = { category: string; name: string; reading: string; score: number; weight: number };

const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
const ema = (vals: number[], p: number) => { const k = 2 / (p + 1), out = [vals[0]]; for (let i = 1; i < vals.length; i++) out.push(vals[i] * k + out[i - 1] * (1 - k)); return out; };
const rsi = (closes: number[], p = 14) => { if (closes.length <= p) return 50; let g = 0, l = 0; for (let i = closes.length - p; i < closes.length; i++) { const d = closes[i] - closes[i - 1]; d >= 0 ? (g += d) : (l -= d); } return l === 0 ? 100 : 100 - 100 / (1 + g / p / (l / p)); };

export function aggregateCandles(candles: Candle[], bucketSize: number): Candle[] {
  if (bucketSize <= 1) return candles;
  const out: Candle[] = [];
  for (let i = 0; i + bucketSize <= candles.length; i += bucketSize) {
    const chunk = candles.slice(i, i + bucketSize);
    out.push({
      time: chunk[0].time,
      open: chunk[0].open,
      high: Math.max(...chunk.map((c) => c.high)),
      low: Math.min(...chunk.map((c) => c.low)),
      close: chunk.at(-1)!.close,
      volume: chunk.reduce((a, c) => a + (c.volume ?? 0), 0),
    });
  }
  return out;
}

export function analyzeCandles(candles: Candle[], tf: TimeframeKey, ticker: TickerKey = "BTC") {
  const cfg = TIMEFRAME_MAP[tf], asset = TICKER_MAP[ticker], closes = candles.map((c) => c.close), last = candles.at(-1)!, first = candles[0];
  const high = Math.max(...candles.map((c) => c.high)), low = Math.min(...candles.map((c) => c.low));
  const fast = Math.min(20, Math.max(2, Math.floor(closes.length / 2))), slow = Math.min(50, closes.length);
  const spread = ((ema(closes, fast).at(-1)! - ema(closes, slow).at(-1)!) / (ema(closes, slow).at(-1)! || 1)) * 100;
  const r = rsi(closes), slice = closes.slice(-Math.min(20, closes.length));
  const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
  const std = Math.sqrt(slice.reduce((a, b) => a + (b - mean) ** 2, 0) / slice.length) || 1;
  const pctB = (last.close - (mean - 2 * std)) / (4 * std || 1), fibRatio = (last.close - low) / (high - low || 1);
  const twap = candles.reduce((a, c) => a + (c.high + c.low + c.close) / 3, 0) / candles.length;
  const twapDiff = ((last.close - twap) / (twap || 1)) * 100;
  const vols = candles.map((c) => c.volume ?? 0);
  const volRatio = vols.some((v) => v > 0) ? vols.at(-1)! / (vols.reduce((a, b) => a + b, 0) / vols.length || 1) : 1;
  const move = ((last.close - closes[Math.max(0, closes.length - 12)]) / (closes[Math.max(0, closes.length - 12)] || 1)) * 100;
  const dt = new Date(last.time);
  const sessionScore = dt.getUTCDay() % 6 === 0 ? 45 : dt.getUTCHours() >= 13 && dt.getUTCHours() <= 21 ? 55 : 50;
  const signals: Signal[] = [
    { category: "Trend", name: "EMA Spread", reading: `${spread.toFixed(2)}%`, score: clamp(50 + spread * 8), weight: 0.16 },
    { category: "Momentum", name: "RSI (14)", reading: r.toFixed(1), score: clamp(r), weight: 0.12 },
    { category: "Volatility", name: "Bollinger %B", reading: `${(pctB * 100).toFixed(0)}%`, score: clamp(pctB * 100), weight: 0.12 },
    { category: "Structure", name: "Fibonacci Pos", reading: `${(fibRatio * 100).toFixed(0)}%`, score: clamp(fibRatio * 100), weight: 0.10 },
    { category: "Execution", name: "TWAP", reading: `${twapDiff.toFixed(2)}%`, score: clamp(50 + twapDiff * 10), weight: 0.10 },
    { category: "Volume", name: "Volume Ratio", reading: `${volRatio.toFixed(2)}x`, score: last.close >= last.open ? clamp(55 + (volRatio - 1) * 20) : clamp(45 - (volRatio - 1) * 20), weight: 0.10 },
    { category: "Pattern", name: "Flags / Pennants", reading: move > 6 ? "Bull bias" : move < -6 ? "Bear bias" : "None", score: clamp(50 + move * 1.5), weight: 0.08 },
    { category: "Pattern", name: "Wedges / H&S / Wave", reading: `${move.toFixed(1)}% move`, score: clamp(50 + move * 1.2), weight: 0.14 },
    { category: "Time", name: "UTC Session", reading: sessionScore === 55 ? "US" : sessionScore === 45 ? "Weekend" : "Asia/EU", score: sessionScore, weight: 0.06 },
  ];
  const wSum = signals.reduce((s, x) => s + x.weight, 0);
  const score = clamp(signals.reduce((s, x) => s + x.score * (x.weight / wSum), 0));
  return { ticker: asset.symbol, timeframe: cfg.label, note: cfg.note, price: last.close, score, verdict: score >= 60 ? "Bullish" : score <= 40 ? "Bearish" : "Neutral", signals };
}