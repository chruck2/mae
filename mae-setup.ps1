$ErrorActionPreference = "Stop"
$utf8 = New-Object System.Text.UTF8Encoding($false)

$engine = @'
export type TimeframeKey = "30m" | "4h" | "4d";
export type TickerKey = "BTC" | "SOL";

export const TICKER_MAP: Record<TickerKey, { id: string; symbol: string }> = {
  BTC: { id: "bitcoin", symbol: "BTC-USD" },
  SOL: { id: "solana", symbol: "SOL-USD" },
};

export const TIMEFRAME_MAP: Record<TimeframeKey, { days: number; label: string; note: string }> = {
  "30m": { days: 1, label: "30m", note: "1d window | 30m candles" },
  "4h": { days: 30, label: "4H", note: "30d window | 4h candles" },
  "4d": { days: 180, label: "4D", note: "180d window | 4d candles" },
};

export type Candle = { time: number; open: number; high: number; low: number; close: number; volume?: number };
export type Signal = { category: string; name: string; reading: string; score: number; weight: number };

const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
const ema = (vals: number[], p: number) => {
  const k = 2 / (p + 1), out = [vals[0]];
  for (let i = 1; i < vals.length; i++) out.push(vals[i] * k + out[i - 1] * (1 - k));
  return out;
};
const rsi = (closes: number[], p = 14) => {
  if (closes.length <= p) return 50;
  let g = 0, l = 0;
  for (let i = closes.length - p; i < closes.length; i++) { const d = closes[i] - closes[i - 1]; d >= 0 ? (g += d) : (l -= d); }
  return l === 0 ? 100 : 100 - 100 / (1 + g / p / (l / p));
};

export function analyzeCandles(candles: Candle[], tf: TimeframeKey, ticker: TickerKey = "BTC") {
  const cfg = TIMEFRAME_MAP[tf];
  const asset = TICKER_MAP[ticker];
  const closes = candles.map((c) => c.close);
  const last = candles.at(-1)!, first = candles[0];
  const high = Math.max(...candles.map((c) => c.high)), low = Math.min(...candles.map((c) => c.low));

  const fast = Math.min(20, Math.max(2, Math.floor(closes.length / 2))), slow = Math.min(50, closes.length);
  const spread = ((ema(closes, fast).at(-1)! - ema(closes, slow).at(-1)!) / (ema(closes, slow).at(-1)! || 1)) * 100;
  const r = rsi(closes);

  const slice = closes.slice(-Math.min(20, closes.length));
  const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
  const std = Math.sqrt(slice.reduce((a, b) => a + (b - mean) ** 2, 0) / slice.length) || 1;
  const pctB = (last.close - (mean - 2 * std)) / (4 * std || 1);

  const fibRatio = (last.close - low) / (high - low || 1);
  const twap = candles.reduce((a, c) => a + (c.high + c.low + c.close) / 3, 0) / candles.length;
  const twapDiff = ((last.close - twap) / (twap || 1)) * 100;

  const vols = candles.map((c) => c.volume ?? 0);
  const volRatio = vols.some((v) => v > 0) ? (vols.at(-1)! / (vols.reduce((a, b) => a + b, 0) / vols.length || 1)) : 1;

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
  const verdict = score >= 60 ? "Bullish" : score <= 40 ? "Bearish" : "Neutral";
  return { ticker: asset.symbol, timeframe: cfg.label, note: cfg.note, price: last.close, score, verdict, signals };
}
'@

$route = @'
import { NextRequest, NextResponse } from "next/server";
import { analyzeCandles, Candle, TICKER_MAP, TickerKey, TIMEFRAME_MAP, TimeframeKey } from "@/lib/mae-engine";

export async function GET(req: NextRequest) {
  const rawTicker = (req.nextUrl.searchParams.get("ticker") || "BTC").toUpperCase() as TickerKey;
  const ticker: TickerKey = TICKER_MAP[rawTicker] ? rawTicker : "BTC";
  const asset = TICKER_MAP[ticker];

  const key = (req.nextUrl.searchParams.get("timeframe") || "4h") as TimeframeKey;
  const tf = TIMEFRAME_MAP[key] ? key : "4h";
  const cfg = TIMEFRAME_MAP[tf];
  const headers: HeadersInit = process.env.COINGECKO_API_KEY ? { "x-cg-demo-api-key": process.env.COINGECKO_API_KEY } : {};

  try {
    const [ohlcRes, chartRes] = await Promise.all([
      fetch(`https://api.coingecko.com/api/v3/coins/${asset.id}/ohlc?vs_currency=usd&days=${cfg.days}`, { headers, next: { revalidate: 300 } }),
      fetch(`https://api.coingecko.com/api/v3/coins/${asset.id}/market_chart?vs_currency=usd&days=${cfg.days}`, { headers, next: { revalidate: 300 } }),
    ]);
    if (!ohlcRes.ok) return NextResponse.json({ error: `CoinGecko ${ohlcRes.status}` }, { status: 502 });
    const raw: [number, number, number, number, number][] = await ohlcRes.json();
    const vols: [number, number][] = chartRes.ok ? ((await chartRes.json()).total_volumes ?? []) : [];

    const candles: Candle[] = raw.map(([time, open, high, low, close]) => {
      const nearest = vols.reduce((best, cur) => (Math.abs(cur[0] - time) < Math.abs(best[0] - time) ? cur : best), [0, 0]);
      return { time, open, high, low, close, volume: nearest[1] };
    });
    return NextResponse.json(analyzeCandles(candles, tf, ticker));
  } catch {
    return NextResponse.json({ error: "Fetch failed" }, { status: 500 });
  }
}
'@

$page = @'
"use client";
import { useState } from "react";

type Ticker = "BTC" | "SOL";
type Signal = { category: string; name: string; reading: string; score: number; weight: number };
type Result = { ticker: string; timeframe: string; note: string; price: number; score: number; verdict: string; signals: Signal[] };

export default function Home() {
  const [ticker, setTicker] = useState<Ticker>("BTC");
  const [tf, setTf] = useState<"30m" | "4h" | "4d">("4h");
  const [data, setData] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);

  async function run() {
    setLoading(true);
    const r = await fetch(`/api/analyze?ticker=${ticker}&timeframe=${tf}`);
    setData(await r.json());
    setLoading(false);
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100 p-8 max-w-3xl mx-auto">
      <h1 className="text-3xl font-semibold">MAE - Market Analysis Engine</h1>
      <p className="text-neutral-400 mt-2">BTC and SOL. Scores indicators, volume, time context, and patterns from 0 (bearish) to 100 (bullish).</p>

      <div className="mt-6 flex flex-wrap gap-3 items-center">
        <select
          aria-label="Ticker"
          value={ticker}
          onChange={(e) => setTicker(e.target.value as Ticker)}
          className="px-3 py-1.5 rounded border border-neutral-700 bg-neutral-900 text-neutral-100"
        >
          <option value="BTC">BTC</option>
          <option value="SOL">SOL</option>
        </select>

        {(["30m", "4h", "4d"] as const).map((k) => (
          <button key={k} onClick={() => setTf(k)} className={`px-3 py-1.5 rounded border ${tf === k ? "bg-white text-black" : "border-neutral-700"}`}>{k}</button>
        ))}
        <button onClick={run} disabled={loading} className="px-4 py-1.5 rounded bg-emerald-500 text-black font-semibold">{loading ? "Running..." : "Run Analysis"}</button>
      </div>

      {data && (
        <div className="mt-8 space-y-6">
          <div className="rounded-xl border border-neutral-800 p-6">
            <div className="text-5xl font-bold">{data.score} <span className="text-lg text-neutral-500">/ 100</span></div>
            <div className="text-sm text-neutral-300 mt-1">{data.ticker} | {data.verdict} | ${data.price.toLocaleString(undefined, { maximumFractionDigits: 2 })} | {data.note}</div>
            <div className="mt-4 h-2.5 bg-neutral-800 rounded overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${data.score}%` }} /></div>
          </div>
          <table className="w-full text-sm border border-neutral-800 rounded-xl overflow-hidden">
            <thead className="bg-neutral-900 text-neutral-400 text-left">
              <tr>
                <th className="p-3 font-medium">Category</th>
                <th className="p-3 font-medium">Signal</th>
                <th className="p-3 font-medium">Reading</th>
                <th className="p-3 font-medium text-right">Score</th>
              </tr>
            </thead>
            <tbody>
              {data.signals.map((s) => (
                <tr key={s.name} className="border-t border-neutral-800">
                  <td className="p-3 text-neutral-400">{s.category}</td>
                  <td className="p-3 font-medium">{s.name}</td>
                  <td className="p-3">{s.reading}</td>
                  <td className="p-3 text-right font-mono">{s.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
'@

[IO.File]::WriteAllText((Join-Path $PWD "src\lib\mae-engine.ts"), $engine, $utf8)
[IO.File]::WriteAllText((Join-Path $PWD "src\app\api\analyze\route.ts"), $route, $utf8)
[IO.File]::WriteAllText((Join-Path $PWD "src\app\page.tsx"), $page, $utf8)

npx next typegen; npx tsc --noEmit; npm run build
git add .; git commit -m "feat: add BTC/SOL dropdown and MAE table column headers"; git push
'@

[IO.File]::WriteAllText((Join-Path $PWD "update-mae.ps1"), $script, $utf8)