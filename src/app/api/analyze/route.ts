import { NextRequest, NextResponse } from "next/server";

type TimeframeKey = "30m" | "4h" | "4d";
const MAP: Record<TimeframeKey, { days: number; label: string; note: string }> = {
  "30m": { days: 1, label: "30m", note: "1-day window • 30m candles" },
  "4h": { days: 30, label: "4H", note: "30-day window • 4h candles" },
  "4d": { days: 180, label: "4D", note: "180-day window • 4d candles" },
};

type Candle = { time: number; open: number; high: number; low: number; close: number };
const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

function calcEMA(values: number[], period: number) {
  const k = 2 / (period + 1);
  const out = [values[0]];
  for (let i = 1; i < values.length; i++) out.push(values[i] * k + out[i - 1] * (1 - k));
  return out;
}

function calcRSI(closes: number[], period = 14) {
  if (closes.length <= period) return 50;
  let gains = 0, losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gains += d; else losses -= d;
  }
  if (losses === 0) return 100;
  return 100 - 100 / (1 + (gains / period) / (losses / period));
}

function detectPattern(candles: Candle[]) {
  const curr = candles.at(-1), prev = candles.at(-2);
  if (!curr || !prev) return { name: "Insufficient data", score: 50 };
  const body = Math.abs(curr.close - curr.open);
  const range = curr.high - curr.low || 1;
  const prevBull = prev.close > prev.open, currBull = curr.close > curr.open;
  if (currBull && !prevBull && curr.close > prev.open && curr.open < prev.close) return { name: "Bullish Engulfing", score: 78 };
  if (!currBull && prevBull && curr.close < prev.open && curr.open > prev.close) return { name: "Bearish Engulfing", score: 22 };
  if (body / range < 0.12) return { name: "Doji (Indecision)", score: 50 };
  if (currBull && body / range > 0.65) return { name: "Strong Bullish Candle", score: 70 };
  if (!currBull && body / range > 0.65) return { name: "Strong Bearish Candle", score: 30 };
  return currBull ? { name: "Mild Bullish Close", score: 58 } : { name: "Mild Bearish Close", score: 42 };
}

function getSessionContext(ts: number) {
  const dt = new Date(ts), day = dt.getUTCDay(), hour = dt.getUTCHours();
  if (day === 0 || day === 6) return { reading: "Weekend UTC (lower liquidity)", score: 45 };
  if (hour >= 13 && hour <= 21) return { reading: "Weekday US Active Session", score: 55 };
  return { reading: "Weekday Asia/EU Session", score: 50 };
}

export async function GET(req: NextRequest) {
  const key = (req.nextUrl.searchParams.get("timeframe") || "4h") as TimeframeKey;
  const tf = MAP[key] ? key : "4h";
  const cfg = MAP[tf];
  const headers: HeadersInit = { Accept: "application/json" };
  if (process.env.COINGECKO_API_KEY) headers["x-cg-demo-api-key"] = process.env.COINGECKO_API_KEY;

  try {
    const res = await fetch(`https://api.coingecko.com/api/v3/coins/bitcoin/ohlc?vs_currency=usd&days=${cfg.days}`, { headers, next: { revalidate: 300 } });
    if (!res.ok) return NextResponse.json({ error: `CoinGecko API returned ${res.status}` }, { status: 502 });
    const raw: [number, number, number, number, number][] = await res.json();
    const candles: Candle[] = raw.map(([time, open, high, low, close]) => ({ time, open, high, low, close }));
    if (candles.length < 15) return NextResponse.json({ error: "Not enough candle data" }, { status: 500 });

    const closes = candles.map((c) => c.close);
    const latest = candles.at(-1)!, first = candles[0];
    const fast = Math.min(20, Math.floor(closes.length / 2)), slow = Math.min(50, closes.length);
    const spreadPct = ((calcEMA(closes, fast).at(-1)! - calcEMA(closes, slow).at(-1)!) / calcEMA(closes, slow).at(-1)!) * 100;
    const rsi = calcRSI(closes, 14);
    const high = Math.max(...candles.map((c) => c.high)), low = Math.min(...candles.map((c) => c.low));
    const rangePos = ((latest.close - low) / (high - low || 1)) * 100;
    const pattern = detectPattern(candles);
    const session = getSessionContext(latest.time);

    const signals = [
      { category: "Trend", name: `EMA ${fast}/${slow} Spread`, reading: `${spreadPct >= 0 ? "+" : ""}${spreadPct.toFixed(2)}%`, score: clamp(50 + spreadPct * 8), weight: 0.3 },
      { category: "Momentum", name: "RSI (14)", reading: rsi.toFixed(1), score: clamp(rsi), weight: 0.25 },
      { category: "Structure", name: "Range Position", reading: `${rangePos.toFixed(0)}% of range`, score: clamp(rangePos), weight: 0.2 },
      { category: "Pattern", name: "Latest Candle", reading: pattern.name, score: pattern.score, weight: 0.15 },
      { category: "Time Context", name: "UTC Session", reading: session.reading, score: session.score, weight: 0.1 },
    ];
    const score = clamp(signals.reduce((s, x) => s + x.score * x.weight, 0));
    const verdict = score >= 75 ? "Strong Bullish" : score >= 60 ? "Moderate Bullish" : score >= 41 ? "Neutral" : score >= 26 ? "Moderate Bearish" : "Strong Bearish";

    return NextResponse.json({
      ticker: "BTC-USD", timeframe: cfg.label, candleNote: cfg.note, price: latest.close,
      periodChangePct: ((latest.close - first.open) / first.open) * 100, windowHigh: high, windowLow: low,
      candlesAnalyzed: candles.length, timestamp: new Date(latest.time).toISOString(), score, verdict, signals,
    });
  } catch {
    return NextResponse.json({ error: "Failed to reach CoinGecko API" }, { status: 500 });
  }
}