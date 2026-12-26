"use client";
import { useCallback, useEffect, useState } from "react";
type Ticker = "BTC" | "SOL";
type TF = "5m" | "15m" | "1h" | "4h" | "4d";
type Signal = { category: string; name: string; reading: string; score: number; weight: number };
type Result = { ticker: string; timeframe: string; note: string; price: number; score: number; verdict: string; signals: Signal[]; error?: string };
const TFS: TF[] = ["5m", "15m", "1h", "4h", "4d"];
const LABELS: Record<TF, string> = { "5m": "5m", "15m": "15m", "1h": "1H", "4h": "4H", "4d": "4D" };
export default function Home() {
  const [ticker, setTicker] = useState<Ticker>("BTC");
  const [selectedTf, setSelectedTf] = useState<TF>("1h");
  const [results, setResults] = useState<Partial<Record<TF, Result>>>({});
  const [errors, setErrors] = useState<Partial<Record<TF, string>>>({});
  const [loading, setLoading] = useState(false);

  const runAll = useCallback(async (targetTicker: Ticker) => {
    setLoading(true);
    setErrors({});
    const entries = await Promise.all(
      TFS.map(async (tf) => {
        try {
          const r = await fetch(`/api/analyze?ticker=${targetTicker}&timeframe=${tf}`);
          const j: Result = await r.json();
          if (!r.ok || j.error) return [tf, null, j.error || "Analysis failed"] as const;
          return [tf, j, null] as const;
        } catch {
          return [tf, null, "Network error"] as const;
        }
      })
    );
    const nextResults: Partial<Record<TF, Result>> = {};
    const nextErrors: Partial<Record<TF, string>> = {};
    for (const [tf, res, err] of entries) {
      if (res) nextResults[tf] = res;
      if (err) nextErrors[tf] = err;
    }
    setResults(nextResults);
    setErrors(nextErrors);
    setLoading(false);
  }, []);

  useEffect(() => {
    runAll(ticker);
  }, [ticker, runAll]);

  const active = results[selectedTf];
  const activeError = errors[selectedTf];

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100 p-8 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">MAE - Market Analysis Engine</h1>
          <p className="text-neutral-400 mt-1">Auto-scores all 5 Coinbase timeframes for BTC and SOL. Select a card to inspect its breakdown.</p>
        </div>
        <div className="flex items-center gap-3">
          <select aria-label="Ticker" value={ticker} onChange={(e) => setTicker(e.target.value as Ticker)} className="px-3 py-1.5 rounded border border-neutral-700 bg-neutral-900 text-neutral-100">
            <option value="BTC">BTC</option>
            <option value="SOL">SOL</option>
          </select>
          <button onClick={() => runAll(ticker)} disabled={loading} className="px-4 py-1.5 rounded bg-emerald-500 text-black font-semibold disabled:opacity-60">
            {loading ? "Updating..." : "Refresh"}
          </button>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 sm:grid-cols-5 gap-3">
        {TFS.map((tf) => {
          const item = results[tf];
          const err = errors[tf];
          const isSelected = selectedTf === tf;
          return (
            <button
              key={tf}
              type="button"
              onClick={() => setSelectedTf(tf)}
              className={`text-left rounded-xl border p-4 transition ${
                isSelected ? "border-emerald-400 bg-neutral-900 ring-1 ring-emerald-400/50" : "border-neutral-800 bg-neutral-950 hover:border-neutral-700"
              }`}
            >
              <div className="text-xs uppercase tracking-wider text-neutral-400">{LABELS[tf]}</div>
              <div className="mt-2 text-3xl font-bold tabular-nums">
                {item ? item.score : err ? "!" : "..."}
                {item && <span className="text-sm font-normal text-neutral-500"> / 100</span>}
              </div>
              <div className="mt-1 text-xs text-neutral-300">
                {item ? item.verdict : err ? "Error" : "Loading"}
              </div>
            </button>
          );
        })}
      </div>

      <section className="mt-6 rounded-xl border border-neutral-800 bg-neutral-900/40 p-6 space-y-6">
        {activeError && !active && (
          <div className="rounded-lg border border-red-900/60 bg-red-950/40 p-4 text-sm text-red-300">{activeError}</div>
        )}
        {!active && !activeError && (
          <div className="text-sm text-neutral-400">Calculating {LABELS[selectedTf]} breakdown...</div>
        )}
        {active && (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-neutral-800 pb-4">
              <div>
                <div className="text-xs uppercase tracking-wider text-emerald-400">{active.timeframe} Breakdown</div>
                <div className="text-2xl font-bold mt-1">{active.score} <span className="text-sm font-normal text-neutral-500">/ 100</span> - {active.verdict}</div>
              </div>
              <div className="text-sm text-neutral-300">
                {active.ticker} | ${active.price.toLocaleString(undefined, { maximumFractionDigits: 2 })} | {active.note}
              </div>
            </div>
            <div className="h-2.5 bg-neutral-800 rounded overflow-hidden">
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${active.score}%` }} />
            </div>
            <table className="w-full text-sm border border-neutral-800 rounded-xl overflow-hidden">
              <thead className="bg-neutral-900 text-neutral-400 text-left">
                <tr>
                  <th className="p-3 font-medium">Category</th>
                  <th className="p-3 font-medium">Signal</th>
                  <th className="p-3 font-medium">Current Value</th>
                  <th className="p-3 font-medium text-right">Score</th>
                </tr>
              </thead>
              <tbody>
                {active.signals.map((s) => (
                  <tr key={s.name} className="border-t border-neutral-800">
                    <td className="p-3 text-neutral-400">{s.category}</td>
                    <td className="p-3 font-medium">{s.name}</td>
                    <td className="p-3">{s.reading}</td>
                    <td className="p-3 text-right font-mono">{s.score}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>
    </main>
  );
}