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
  } catch { return NextResponse.json({ error: "Fetch failed" }, { status: 500 }); }
}