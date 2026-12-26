"use client";
import { useState } from "react";
type Ticker = "BTC" | "SOL";
type TF = "5m" | "15m" | "1h" | "30m" | "4h" | "4d";
type Signal = { category: string; name: string; reading: string; score: number; weight: number };
type Result = { ticker: string; timeframe: string; note: string; price: number; score: number; verdict: string; signals: Signal[]; error?: string };
const TFS: TF[] = ["5m", "15m", "1h", "30m", "4h", "4d"];
export default function Home() {
  const [ticker, setTicker] = useState<Ticker>("BTC");
  const [tf, setTf] = useState<TF>("4h");
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  async function run() {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(`/api/analyze?ticker=${ticker}&timeframe=${tf}`);
      const j = await r.json();
      if (!r.ok || j.error) { setError(j.error || "Analysis failed"); setData(null); }
      else setData(j);
    } catch { setError("Network error"); }
    finally { setLoading(false); }
  }
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100 p-8 max-w-3xl mx-auto">
      <h1 className="text-3xl font-semibold">MAE - Market Analysis Engine</h1>
      <p className="text-neutral-400 mt-2">BTC and SOL via Coinbase Exchange candles. Scores indicators, volume, time context, and patterns from 0 (bearish) to 100 (bullish).</p>
      <div className="mt-6 flex flex-wrap gap-3 items-center">
        <select aria-label="Ticker" value={ticker} onChange={(e) => setTicker(e.target.value as Ticker)} className="px-3 py-1.5 rounded border border-neutral-700 bg-neutral-900 text-neutral-100">
          <option value="BTC">BTC</option><option value="SOL">SOL</option>
        </select>
        {TFS.map((k) => (<button key={k} onClick={() => setTf(k)} className={`px-3 py-1.5 rounded border ${tf === k ? "bg-white text-black" : "border-neutral-700"}`}>{k}</button>))}
        <button onClick={run} disabled={loading} className="px-4 py-1.5 rounded bg-emerald-500 text-black font-semibold">{loading ? "Running..." : "Run Analysis"}</button>
      </div>
      {error && <div className="mt-6 rounded-xl border border-red-900/60 bg-red-950/40 p-4 text-sm text-red-300">{error}</div>}
      {data && (
        <div className="mt-8 space-y-6">
          <div className="rounded-xl border border-neutral-800 p-6">
            <div className="text-5xl font-bold">{data.score} <span className="text-lg text-neutral-500">/ 100</span></div>
            <div className="text-sm text-neutral-300 mt-1">{data.ticker} | {data.verdict} | ${data.price.toLocaleString(undefined, { maximumFractionDigits: 2 })} | {data.note}</div>
            <div className="mt-4 h-2.5 bg-neutral-800 rounded overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${data.score}%` }} /></div>
          </div>
          <table className="w-full text-sm border border-neutral-800 rounded-xl overflow-hidden">
            <thead className="bg-neutral-900 text-neutral-400 text-left">
              <tr><th className="p-3 font-medium">Category</th><th className="p-3 font-medium">Signal</th><th className="p-3 font-medium">Reading</th><th className="p-3 font-medium text-right">Score</th></tr>
            </thead>
            <tbody>{data.signals.map((s) => (<tr key={s.name} className="border-t border-neutral-800"><td className="p-3 text-neutral-400">{s.category}</td><td className="p-3 font-medium">{s.name}</td><td className="p-3">{s.reading}</td><td className="p-3 text-right font-mono">{s.score}</td></tr>))}</tbody>
          </table>
        </div>
      )}
    </main>
  );
}