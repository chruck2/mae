"use client";
import { useState } from "react";

type Signal = { category: string; name: string; reading: string; score: number; weight: number };
type Result = {
  ticker: string; timeframe: string; candleNote: string; price: number; periodChangePct: number;
  windowHigh: number; windowLow: number; candlesAnalyzed: number; timestamp: string;
  score: number; verdict: string; signals: Signal[];
};

const TFS = [
  { key: "30m", label: "30m", hint: "1D" },
  { key: "4h", label: "4H", hint: "30D" },
  { key: "4d", label: "4D", hint: "180D" },
] as const;

const tone = (s: number) => (s >= 60 ? "text-emerald-400" : s <= 40 ? "text-rose-400" : "text-amber-300");
const bar = (s: number) => (s >= 60 ? "bg-emerald-500" : s <= 40 ? "bg-rose-500" : "bg-amber-400");

export default function Home() {
  const [tf, setTf] = useState<"30m" | "4h" | "4d">("4h");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resData, setResData] = useState<Result | null>(null);

  async function runAnalysis() {
    setLoading(true); setError(null);
    try {
      const r = await fetch(`/api/analyze?timeframe=${tf}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Analysis failed");
      setResData(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <div className="mx-auto max-w-4xl px-6 py-14">
        <header className="mb-10 border-b border-neutral-800 pb-8">
          <div className="mb-3 flex items-center justify-between font-mono text-xs text-neutral-400">
            <span>positd.com / mae</span><span>CoinGecko OHLC</span>
          </div>
          <h1 className="text-4xl font-semibold text-white">Market Analysis Engine</h1>
          <p className="mt-3 max-w-2xl text-neutral-400">
            BTC-USD only. Analyzes OHLC candles and UTC session context into a 0 (full bearish) to 100 (full bullish) score.
          </p>
        </header>

        <section className="mb-8 flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5">
          <div className="flex flex-wrap items-end gap-5">
            <div>
              <div className="mb-1.5 font-mono text-xs text-neutral-400">TICKER</div>
              <div className="flex h-10 items-center gap-2 rounded-lg border border-neutral-700 bg-neutral-950 px-3.5 text-sm">
                BTC-USD <span className="rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] text-neutral-400">ONLY</span>
              </div>
            </div>
            <div>
              <div className="mb-1.5 font-mono text-xs text-neutral-400">TIMEFRAME</div>
              <div className="flex rounded-lg border border-neutral-700 bg-neutral-950 p-1">
                {TFS.map((x) => (
                  <button key={x.key} type="button" onClick={() => setTf(x.key)}
                    className={`rounded-md px-3.5 py-1.5 text-sm ${tf === x.key ? "bg-white text-neutral-950 font-medium" : "text-neutral-400"}`}>
                    {x.label} <span className="text-[10px] opacity-70">{x.hint}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <button type="button" onClick={runAnalysis} disabled={loading}
            className="h-10 rounded-lg bg-emerald-500 px-6 text-sm font-semibold text-neutral-950 disabled:opacity-60">
            {loading ? "Analyzing..." : "Run Analysis"}
          </button>
        </section>

        {error && <p className="mb-6 rounded-lg border border-rose-900 bg-rose-950/40 px-4 py-2 text-sm text-rose-300">{error}</p>}

        {resData && (
          <div className="space-y-6">
            <section className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-6">
              <div className="flex flex-wrap items-center justify-between gap-6">
                <div>
                  <div className="font-mono text-xs text-neutral-400">MAE SCORE • {resData.timeframe}</div>
                  <div className={`mt-1 text-6xl font-bold tabular-nums ${tone(resData.score)}`}>{resData.score}<span className="text-xl text-neutral-500"> / 100</span></div>
                  <div className={`text-sm font-medium ${tone(resData.score)}`}>{resData.verdict}</div>
                </div>
                <div className="grid grid-cols-2 gap-4 text-sm sm:text-right">
                  <div><div className="text-xs text-neutral-500">Price</div><div className="font-semibold">${Math.round(resData.price).toLocaleString()}</div></div>
                  <div><div className="text-xs text-neutral-500">Change</div><div className={resData.periodChangePct >= 0 ? "text-emerald-400" : "text-rose-400"}>{resData.periodChangePct.toFixed(2)}%</div></div>
                  <div><div className="text-xs text-neutral-500">High</div><div>${Math.round(resData.windowHigh).toLocaleString()}</div></div>
                  <div><div className="text-xs text-neutral-500">Low</div><div>${Math.round(resData.windowLow).toLocaleString()}</div></div>
                </div>
              </div>
              <div className="mt-6 h-3 w-full overflow-hidden rounded-full bg-neutral-800">
                <div className={`h-full ${bar(resData.score)}`} style={{ width: `${resData.score}%` }} />
              </div>
            </section>

            <section className="overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-900/60">
              <div className="border-b border-neutral-800 px-6 py-3 text-xs font-mono text-neutral-400">{resData.candleNote} • {resData.candlesAnalyzed} candles</div>
              <table className="w-full text-left text-sm">
                <thead className="border-b border-neutral-800 font-mono text-xs text-neutral-500">
                  <tr><th className="px-6 py-3">Signal</th><th className="px-6 py-3">Reading</th><th className="px-6 py-3 text-right">Weight</th><th className="px-6 py-3 text-right">Score</th></tr>
                </thead>
                <tbody className="divide-y divide-neutral-800/70">
                  {resData.signals.map((s) => (
                    <tr key={s.name}>
                      <td className="px-6 py-3 font-medium">{s.name}</td>
                      <td className="px-6 py-3 text-neutral-300">{s.reading}</td>
                      <td className="px-6 py-3 text-right font-mono text-neutral-400">{Math.round(s.weight * 100)}%</td>
                      <td className={`px-6 py-3 text-right font-mono font-semibold ${tone(s.score)}`}>{s.score}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}