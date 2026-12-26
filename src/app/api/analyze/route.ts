import { NextRequest, NextResponse } from "next/server";
import { aggregateCandles, analyzeCandles, Candle, TICKER_MAP, TickerKey, TIMEFRAME_MAP, TimeframeKey } from "@/lib/mae-engine";

export async function GET(req: NextRequest) {
  const rawTicker = (req.nextUrl.searchParams.get("ticker") || "BTC").toUpperCase() as TickerKey;
  const ticker: TickerKey = TICKER_MAP[rawTicker] ? rawTicker : "BTC";
  const asset = TICKER_MAP[ticker];

  const key = (req.nextUrl.searchParams.get("timeframe") || "4h") as TimeframeKey;
  const tf = TIMEFRAME_MAP[key] ? key : "4h";
  const cfg = TIMEFRAME_MAP[tf];

  try {
    const cbRes = await fetch(
      `https://api.exchange.coinbase.com/products/${asset.productId}/candles?granularity=${cfg.granularity}`,
      { headers: { Accept: "application/json" }, next: { revalidate: 120 } }
    );
    if (!cbRes.ok) return NextResponse.json({ error: `Coinbase ${cbRes.status}` }, { status: 502 });

    const raw: [number, number, number, number, number, number][] = await cbRes.json();
    const sorted = raw
      .slice()
      .sort((a, b) => a[0] - b[0])
      .map(([time, low, high, open, close, volume]): Candle => ({
        time: time * 1000,
        open,
        high,
        low,
        close,
        volume,
      }));

    const candles = aggregateCandles(sorted, cfg.bucketSize).slice(-200);
    if (candles.length < 15) return NextResponse.json({ error: "Not enough candle data" }, { status: 500 });

    return NextResponse.json(analyzeCandles(candles, tf, ticker));
  } catch {
    return NextResponse.json({ error: "Coinbase fetch failed" }, { status: 500 });
  }
}