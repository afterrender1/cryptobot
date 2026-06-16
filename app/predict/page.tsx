'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface Technical {
  rsi: number | null;
  macd: string;
  ema50_pct: number | null;
  volume_trend: string;
  candle_bias: string;
  timeframe: string;
}

interface Recommendation {
  verdict: string;
  action: string;
  risk_note: string;
}

interface Prediction {
  rank: number;
  ticker: string;
  name: string;
  image: string;
  price_usd: number;
  volume_24h_usdt: number;
  change_24h: number;
  score: number;
  signal: string;
  technical: Technical;
  sentiment_score: number;
  news_count: number;
  reasoning: string;
  recommendation: Recommendation;
}

interface PredictResponse {
  predictions: Prediction[];
  top_picks: Prediction[];
  generated_at: string;
  sentiment_coverage: number;
}

interface Exchange {
  name: string;
  pair: string;
  price_usd: number;
  volume_usd: number;
}

interface PaperTrade {
  ticker: string;
  symbol: string;
  entryPrice: number;
  startTime: number;
  durationMs: number;
  currentPrice: number;
  status: 'active' | 'completed';
  finalPnlPct?: number;
}

const SIGNAL_STYLE: Record<string, { bg: string; text: string; border: string }> = {
  'Strong Buy': { bg: 'bg-green-500/20', text: 'text-green-400', border: 'border-green-500/30' },
  'Buy':        { bg: 'bg-green-500/10', text: 'text-green-500', border: 'border-green-500/20' },
  'Hold':       { bg: 'bg-yellow-500/10', text: 'text-yellow-400', border: 'border-yellow-500/20' },
  'Caution':    { bg: 'bg-orange-500/10', text: 'text-orange-400', border: 'border-orange-500/20' },
  'Avoid':      { bg: 'bg-red-500/10', text: 'text-red-400', border: 'border-red-500/20' },
};

const MACD_LABEL: Record<string, { text: string; color: string }> = {
  bullish_crossover: { text: 'Bullish', color: 'text-green-400' },
  bearish_crossover: { text: 'Bearish', color: 'text-red-400'   },
  insufficient_data: { text: 'N/A',     color: 'text-zinc-600'  },
};

const VOL_LABEL: Record<string, { text: string; color: string }> = {
  surging:    { text: 'Surging',    color: 'text-green-400'  },
  increasing: { text: 'Increasing', color: 'text-green-500'  },
  stable:     { text: 'Stable',     color: 'text-zinc-400'   },
  declining:  { text: 'Declining',  color: 'text-red-400'    },
  unknown:    { text: '—',          color: 'text-zinc-600'   },
};

function fmt(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1000) return `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  return `$${n.toFixed(4)}`;
}

function ScoreBar({ score }: { score: number }) {
  const color =
    score >= 72 ? 'bg-green-500' :
    score >= 58 ? 'bg-green-600' :
    score >= 45 ? 'bg-yellow-500' :
    score >= 32 ? 'bg-orange-500' : 'bg-red-500';
  return (
    <div className="flex items-center gap-2 min-w-0">
      <div className="flex-1 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
        <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${score}%` }} />
      </div>
      <span className="text-xs font-mono font-semibold tabular-nums w-8 text-right text-zinc-300">
        {score}
      </span>
    </div>
  );
}

type Tab = 'top_picks' | 'all';

export default function PredictPage() {
  const [data, setData] = useState<PredictResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('top_picks');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [exchanges, setExchanges] = useState<Record<string, Exchange[] | 'loading' | 'error'>>({});

  // ── Paper trade state ────────────────────────────────────────────────────
  const [trades, setTrades] = useState<Record<string, PaperTrade>>({});
  const [clockNow, setClockNow] = useState(Date.now());
  const tradesRef = useRef<Record<string, PaperTrade>>({});
  tradesRef.current = trades;

  // Restore trades from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem('crypto_paper_trades');
      if (saved) setTrades(JSON.parse(saved));
    } catch {}
  }, []);

  // Persist trades to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('crypto_paper_trades', JSON.stringify(trades));
    } catch {}
  }, [trades]);

  // 1-second clock tick for live countdown display
  useEffect(() => {
    const id = setInterval(() => setClockNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Fetch live prices every 15 s for active paper trades
  useEffect(() => {
    const id = setInterval(async () => {
      const active = Object.values(tradesRef.current).filter(t => t.status === 'active');
      if (!active.length) return;
      const now = Date.now();
      const updates: Record<string, PaperTrade> = {};
      await Promise.all(
        active.map(async (t) => {
          try {
            const r = await fetch(
              `https://api.binance.com/api/v3/ticker/price?symbol=${t.symbol}`,
            );
            const { price } = await r.json();
            const cur = parseFloat(price);
            const done = now - t.startTime >= t.durationMs;
            updates[t.ticker] = {
              ...t,
              currentPrice: cur,
              status: done ? 'completed' : 'active',
              ...(done && { finalPnlPct: ((cur - t.entryPrice) / t.entryPrice) * 100 }),
            };
          } catch {}
        }),
      );
      if (Object.keys(updates).length) setTrades(prev => ({ ...prev, ...updates }));
    }, 15_000);
    return () => clearInterval(id);
  }, []);

  function startTrade(ticker: string, price: number, durationMs: number) {
    setTrades(prev => ({
      ...prev,
      [ticker]: {
        ticker,
        symbol: `${ticker}USDT`,
        entryPrice: price,
        startTime: Date.now(),
        durationMs,
        currentPrice: price,
        status: 'active',
      },
    }));
  }

  function dismissTrade(ticker: string) {
    setTrades(prev => {
      const next = { ...prev };
      delete next[ticker];
      return next;
    });
  }
  // ────────────────────────────────────────────────────────────────────────

  const toggleExpanded = useCallback(async (ticker: string) => {
    if (expanded === ticker) { setExpanded(null); return; }
    setExpanded(ticker);
    if (exchanges[ticker]) return;
    setExchanges((prev) => ({ ...prev, [ticker]: 'loading' }));
    try {
      const res = await fetch(`/api/coin/${ticker}`);
      if (!res.ok) throw new Error('failed');
      const d = await res.json();
      setExchanges((prev) => ({ ...prev, [ticker]: d.exchanges ?? [] }));
    } catch {
      setExchanges((prev) => ({ ...prev, [ticker]: 'error' }));
    }
  }, [expanded, exchanges]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/predict');
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      setData(body as PredictResponse);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const coins = tab === 'top_picks' ? (data?.top_picks ?? []) : (data?.predictions ?? []);

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-zinc-100">AI + Chart Predictions</h1>
            <p className="text-xs text-zinc-500 mt-0.5">
              Scores top 100 coins every 5 min using chart signals + live news sentiment
            </p>
          </div>
          <div className="flex items-center gap-2">
            {data && (
              <span className="text-xs text-zinc-600">
                {data.sentiment_coverage} coins with news · {new Date(data.generated_at).toLocaleTimeString()}
              </span>
            )}
            <button
              onClick={load}
              disabled={loading}
              className="px-3 py-1.5 text-xs bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 rounded-full transition-colors"
            >
              Refresh
            </button>
          </div>
        </div>

        {/* ── How it decides ── */}
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-4">
          <h2 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">How the model decides</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              {
                label: 'RSI (14-period)',
                weight: '30%',
                color: 'text-blue-400',
                border: 'border-blue-500/20',
                bg: 'bg-blue-500/5',
                desc: 'Measures if a coin is oversold or overbought on the 15-minute chart.',
                rules: [
                  { cond: 'RSI < 30', result: 'Strong buy signal — market has sold too hard', good: true },
                  { cond: 'RSI 30–50', result: 'Neutral to mildly bullish', good: true },
                  { cond: 'RSI 50–70', result: 'Neutral to mildly bearish', good: false },
                  { cond: 'RSI > 70', result: 'Overbought — likely to drop', good: false },
                ],
              },
              {
                label: 'MACD Crossover',
                weight: '20%',
                color: 'text-purple-400',
                border: 'border-purple-500/20',
                bg: 'bg-purple-500/5',
                desc: 'Compares EMA12 vs EMA26 on 15-minute closes.',
                rules: [
                  { cond: 'EMA12 > EMA26', result: 'Bullish crossover — momentum is building', good: true },
                  { cond: 'EMA12 < EMA26', result: 'Bearish crossover — momentum is fading', good: false },
                ],
              },
              {
                label: 'EMA50 Distance',
                weight: '20%',
                color: 'text-yellow-400',
                border: 'border-yellow-500/20',
                bg: 'bg-yellow-500/5',
                desc: 'Where price sits relative to the 50-period moving average on the 15m chart.',
                rules: [
                  { cond: 'Price > EMA50', result: 'Above trend — bulls in control', good: true },
                  { cond: 'Price < EMA50', result: 'Below trend — bears in control', good: false },
                ],
              },
              {
                label: 'Volume Trend',
                weight: '15%',
                color: 'text-cyan-400',
                border: 'border-cyan-500/20',
                bg: 'bg-cyan-500/5',
                desc: 'Recent 5-candle volume vs prior 20-candle average on 15m timeframe.',
                rules: [
                  { cond: '>2× average', result: 'Surging — strong conviction behind move', good: true },
                  { cond: '1.3–2×', result: 'Increasing — healthy support', good: true },
                  { cond: '<0.6×', result: 'Declining — move lacks conviction', good: false },
                ],
              },
              {
                label: 'Candle Body Bias',
                weight: '15%',
                color: 'text-green-400',
                border: 'border-green-500/20',
                bg: 'bg-green-500/5',
                desc: 'How many of the last 10 × 15m candles closed bullish vs bearish.',
                rules: [
                  { cond: '7+ bullish closes', result: 'Buyers dominating sellers', good: true },
                  { cond: '3 or fewer bullish', result: 'Sellers dominating', good: false },
                  { cond: '4–6 mixed', result: 'Market is undecided', good: null },
                ],
              },
              {
                label: 'News Sentiment',
                weight: 'up to 30%',
                color: 'text-orange-400',
                border: 'border-orange-500/20',
                bg: 'bg-orange-500/5',
                desc: 'Groq AI reads all recent news and rates each article. Blended in only when the coin has news coverage.',
                rules: [
                  { cond: 'Score > 65', result: 'Positive news — supports upside', good: true },
                  { cond: 'Score < 35', result: 'Negative news — adds downward pressure', good: false },
                  { cond: 'No coverage', result: 'Model relies on technicals only (5% weight)', good: null },
                ],
              },
            ].map((signal) => (
              <div key={signal.label} className={`rounded-xl border p-3.5 space-y-2 ${signal.border} ${signal.bg}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-bold ${signal.color}`}>{signal.label}</span>
                  <span className="text-[10px] text-zinc-500 bg-zinc-800 px-2 py-0.5 rounded-full">{signal.weight}</span>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">{signal.desc}</p>
                <div className="space-y-1">
                  {signal.rules.map((r, i) => (
                    <div key={i} className="flex items-start gap-1.5">
                      <span className={`text-[10px] flex-shrink-0 mt-0.5 ${r.good === true ? 'text-green-500' : r.good === false ? 'text-red-500' : 'text-zinc-500'}`}>
                        {r.good === true ? '▲' : r.good === false ? '▼' : '●'}
                      </span>
                      <span className="text-[10px] text-zinc-500">
                        <span className="text-zinc-300 font-medium">{r.cond}</span>
                        {' '}— {r.result}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-zinc-800 pt-3 space-y-1.5">
            <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Final score → verdict</p>
            <div className="flex flex-wrap gap-2 text-xs">
              {[
                { range: '72–100', label: 'Strong Buy',  color: 'text-green-400 bg-green-500/10 border-green-500/20' },
                { range: '58–71',  label: 'Buy',         color: 'text-green-500 bg-green-500/10 border-green-500/20' },
                { range: '45–57',  label: 'Hold',        color: 'text-yellow-400 bg-yellow-500/10 border-yellow-500/20' },
                { range: '32–44',  label: 'Caution',     color: 'text-orange-400 bg-orange-500/10 border-orange-500/20' },
                { range: '0–31',   label: 'Avoid',       color: 'text-red-400 bg-red-500/10 border-red-500/20' },
              ].map((v) => (
                <div key={v.label} className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${v.color}`}>
                  <span className="font-mono">{v.range}</span>
                  <span className="font-semibold">{v.label}</span>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-zinc-600 pt-1">
              ⚠ This model scores momentum and sentiment patterns — it does not predict the future.
              Use it as one input alongside your own research. Never invest more than you can afford to lose.
            </p>
          </div>
        </div>

        {/* Service-down error */}
        {error && (
          <div className="p-4 bg-red-950/40 border border-red-800/50 rounded-xl space-y-2">
            <p className="text-red-400 text-sm font-medium">Failed to load predictions</p>
            <p className="text-red-500/70 text-xs font-mono">{error}</p>
            {error.includes('Python service') && (
              <div className="mt-2 space-y-1">
                <p className="text-zinc-400 text-xs">Start the Python service in a new terminal:</p>
                <code className="block text-xs bg-zinc-900 border border-zinc-800 rounded px-3 py-2 text-zinc-300">
                  cd python-service && uvicorn main:app --reload --port 8000
                </code>
              </div>
            )}
          </div>
        )}

        {loading && !data && (
          <div className="flex flex-col items-center justify-center py-24 gap-3 text-zinc-600">
            <div className="w-6 h-6 border-2 border-zinc-700 border-t-zinc-400 rounded-full animate-spin" />
            <p className="text-sm">Running model — RSI, MACD, sentiment…</p>
          </div>
        )}

        {data && (
          <>
            {/* Summary cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Strong Buy', count: data.predictions.filter(p => p.signal === 'Strong Buy').length, color: 'text-green-400' },
                { label: 'Buy',        count: data.predictions.filter(p => p.signal === 'Buy').length,        color: 'text-green-500' },
                { label: 'Hold',       count: data.predictions.filter(p => p.signal === 'Hold').length,       color: 'text-yellow-400' },
                { label: 'Avoid',      count: data.predictions.filter(p => p.signal === 'Avoid' || p.signal === 'Caution').length, color: 'text-red-400' },
              ].map(({ label, count, color }) => (
                <div key={label} className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-center">
                  <p className={`text-2xl font-bold ${color}`}>{count}</p>
                  <p className="text-xs text-zinc-500 mt-0.5">{label}</p>
                </div>
              ))}
            </div>

            {/* Tab bar */}
            <div className="flex items-center gap-1 border-b border-zinc-800 pb-0">
              {(['top_picks', 'all'] as Tab[]).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`px-4 py-2 text-xs font-medium rounded-t transition-colors border-b-2 -mb-px ${
                    tab === t
                      ? 'text-zinc-100 border-zinc-400 bg-zinc-900'
                      : 'text-zinc-500 border-transparent hover:text-zinc-300'
                  }`}
                >
                  {t === 'top_picks' ? `Top Picks (${data.top_picks.length})` : `All Coins (${data.predictions.length})`}
                </button>
              ))}
            </div>

            {/* Coin list */}
            <div className="space-y-2">
              {coins.map((p) => {
                const sig = SIGNAL_STYLE[p.signal] ?? SIGNAL_STYLE.Hold;
                const isOpen = expanded === p.ticker;
                const macd = MACD_LABEL[p.technical.macd] ?? MACD_LABEL.insufficient_data;
                const vol = VOL_LABEL[p.technical.volume_trend] ?? VOL_LABEL.unknown;
                const activeTrade = trades[p.ticker];
                const hasActiveTrade = activeTrade?.status === 'active';

                return (
                  <div key={p.ticker} className={`bg-zinc-900 border rounded-xl overflow-hidden ${sig.border}`}>
                    {/* Main row */}
                    <button
                      onClick={() => toggleExpanded(p.ticker)}
                      className="w-full flex items-center gap-3 p-3 hover:bg-zinc-800/40 transition-colors text-left"
                    >
                      {/* Rank */}
                      <span className="text-xs text-zinc-600 w-5 text-right flex-shrink-0">
                        #{p.rank}
                      </span>

                      {/* Image + ticker */}
                      <div className="flex items-center gap-2 w-32 flex-shrink-0">
                        {p.image && (
                          <img src={p.image} alt={p.name} className="w-6 h-6 rounded-full flex-shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-bold font-mono text-zinc-100">{p.ticker}</span>
                            {/* Active trade indicator */}
                            {hasActiveTrade && (
                              <span className="relative flex h-2 w-2 flex-shrink-0">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-yellow-400 opacity-75" />
                                <span className="relative inline-flex rounded-full h-2 w-2 bg-yellow-400" />
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-zinc-500 truncate">{p.name}</p>
                        </div>
                      </div>

                      {/* Signal badge */}
                      <span className={`flex-shrink-0 text-xs font-medium px-2 py-0.5 rounded-full border ${sig.bg} ${sig.text} ${sig.border}`}>
                        {p.signal}
                      </span>

                      {/* Score bar */}
                      <div className="flex-1 min-w-0 hidden sm:block">
                        <ScoreBar score={p.score} />
                      </div>

                      {/* Price + changes */}
                      <div className="flex items-center gap-3 flex-shrink-0 text-xs">
                        <span className="text-zinc-300 font-mono hidden md:block">{fmt(p.price_usd)}</span>
                        <span className={p.change_24h >= 0 ? 'text-green-400' : 'text-red-400'}>
                          {p.change_24h >= 0 ? '+' : ''}{p.change_24h.toFixed(1)}% 24h
                        </span>
                        <span className="hidden sm:block text-zinc-600 text-[10px] bg-zinc-800 px-1.5 py-0.5 rounded">
                          15m chart
                        </span>
                      </div>

                      <span className={`text-zinc-600 text-xs flex-shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`}>▾</span>
                    </button>

                    {/* Expanded detail */}
                    {isOpen && (
                      <>
                      {/* ── Recommendation banner ── */}
                      {p.recommendation && (
                        <div className={`border-t p-4 space-y-3 ${
                          p.signal === 'Strong Buy' ? 'border-green-500/30 bg-green-500/5' :
                          p.signal === 'Buy'        ? 'border-green-500/20 bg-green-500/5' :
                          p.signal === 'Hold'       ? 'border-yellow-500/20 bg-yellow-500/5' :
                          p.signal === 'Caution'    ? 'border-orange-500/20 bg-orange-500/5' :
                          'border-red-500/20 bg-red-500/5'
                        }`}>
                          <div className="flex items-center gap-3">
                            <span className={`text-lg font-black tracking-wide ${sig.text}`}>
                              {p.recommendation.verdict}
                            </span>
                            <div className="flex-1 h-px bg-zinc-800" />
                            <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${sig.bg} ${sig.text} ${sig.border}`}>
                              Score {p.score} / 100
                            </span>
                          </div>
                          <p className="text-sm text-zinc-200 leading-relaxed">
                            {p.recommendation.action}
                          </p>
                          <p className="text-xs text-zinc-500 leading-relaxed">
                            ⚠ {p.recommendation.risk_note}
                          </p>

                          {/* ── Paper trade section ── */}
                          {(p.signal === 'Strong Buy' || p.signal === 'Buy') && (
                            <div className="border-t border-zinc-800/60 pt-3">
                              {(() => {
                                const trade = trades[p.ticker];

                                // No trade started yet
                                if (!trade) {
                                  return (
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-xs text-zinc-500">Paper trade this signal:</span>
                                      <button
                                        onClick={(e) => { e.stopPropagation(); startTrade(p.ticker, p.price_usd, 15 * 60 * 1000); }}
                                        className="px-3 py-1 text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 hover:border-zinc-600 rounded-full transition-colors"
                                      >
                                        ▶ 15 min
                                      </button>
                                      <button
                                        onClick={(e) => { e.stopPropagation(); startTrade(p.ticker, p.price_usd, 30 * 60 * 1000); }}
                                        className="px-3 py-1 text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 hover:border-zinc-600 rounded-full transition-colors"
                                      >
                                        ▶ 30 min
                                      </button>
                                      <span className="text-[10px] text-zinc-600">
                                        Tracks real price via Binance — no money involved
                                      </span>
                                    </div>
                                  );
                                }

                                // Trade in progress
                                if (trade.status === 'active') {
                                  const elapsed = clockNow - trade.startTime;
                                  const remaining = Math.max(0, trade.durationMs - elapsed);
                                  const progress = Math.min(100, (elapsed / trade.durationMs) * 100);
                                  const pnlPct = ((trade.currentPrice - trade.entryPrice) / trade.entryPrice) * 100;
                                  const mins = Math.floor(remaining / 60000);
                                  const secs = Math.floor((remaining % 60000) / 1000);
                                  const durationLabel = `${Math.round(trade.durationMs / 60000)} min`;

                                  return (
                                    <div className="space-y-2.5">
                                      <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                          <span className="relative flex h-2 w-2">
                                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-yellow-400 opacity-75" />
                                            <span className="relative inline-flex rounded-full h-2 w-2 bg-yellow-400" />
                                          </span>
                                          <span className="text-xs font-bold text-yellow-400">PAPER TRADE LIVE</span>
                                          <span className="text-[10px] text-zinc-500">{durationLabel} window</span>
                                        </div>
                                        <span className="text-xs font-mono text-zinc-400 tabular-nums">
                                          {mins}:{secs.toString().padStart(2, '0')} left
                                        </span>
                                      </div>

                                      <div className="grid grid-cols-3 gap-2">
                                        <div className="bg-zinc-800/60 rounded-lg p-2.5">
                                          <p className="text-[10px] text-zinc-600 mb-0.5">Entry price</p>
                                          <p className="text-xs font-mono text-zinc-300">{fmt(trade.entryPrice)}</p>
                                        </div>
                                        <div className="bg-zinc-800/60 rounded-lg p-2.5">
                                          <p className="text-[10px] text-zinc-600 mb-0.5">Current price</p>
                                          <p className="text-xs font-mono text-zinc-300">{fmt(trade.currentPrice)}</p>
                                        </div>
                                        <div className={`rounded-lg p-2.5 ${pnlPct >= 0 ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
                                          <p className="text-[10px] text-zinc-600 mb-0.5">P&L</p>
                                          <p className={`text-xs font-mono font-bold ${pnlPct >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                                            {pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(3)}%
                                          </p>
                                        </div>
                                      </div>

                                      <div className="space-y-1">
                                        <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                                          <div
                                            className="h-full bg-yellow-500 rounded-full"
                                            style={{ width: `${progress}%`, transition: 'width 1s linear' }}
                                          />
                                        </div>
                                        <p className="text-[10px] text-zinc-600 text-right">
                                          Price refreshes every 15s · Binance live data
                                        </p>
                                      </div>
                                    </div>
                                  );
                                }

                                // Trade completed
                                const pnl = trade.finalPnlPct
                                  ?? ((trade.currentPrice - trade.entryPrice) / trade.entryPrice) * 100;
                                const win = pnl >= 0.3;
                                const loss = pnl <= -0.3;
                                const resultLabel = win ? '✓ SIGNAL WAS CORRECT' : loss ? '✗ SIGNAL WAS WRONG' : '~ BREAKEVEN';
                                const resultColor = win ? 'text-green-400' : loss ? 'text-red-400' : 'text-zinc-400';
                                const resultBorder = win ? 'border-green-500/30 bg-green-500/5' : loss ? 'border-red-500/30 bg-red-500/5' : 'border-zinc-700/40 bg-zinc-800/30';

                                return (
                                  <div className={`rounded-xl border p-3.5 space-y-2.5 ${resultBorder}`}>
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="space-y-0.5">
                                        <p className={`text-sm font-black tracking-wide ${resultColor}`}>
                                          {resultLabel}
                                        </p>
                                        <p className={`text-2xl font-black font-mono ${resultColor}`}>
                                          {pnl >= 0 ? '+' : ''}{pnl.toFixed(3)}%
                                        </p>
                                      </div>
                                      <button
                                        onClick={(e) => { e.stopPropagation(); dismissTrade(p.ticker); }}
                                        className="text-xs text-zinc-600 hover:text-zinc-400 transition-colors mt-0.5 flex-shrink-0"
                                      >
                                        Clear ×
                                      </button>
                                    </div>
                                    <div className="flex items-center gap-2 text-xs text-zinc-500 flex-wrap">
                                      <span>Entry {fmt(trade.entryPrice)}</span>
                                      <span className="text-zinc-700">→</span>
                                      <span>Exit {fmt(trade.currentPrice)}</span>
                                      <span className="text-zinc-700">·</span>
                                      <span>{Math.round(trade.durationMs / 60000)} min window</span>
                                    </div>
                                    <button
                                      onClick={(e) => { e.stopPropagation(); startTrade(p.ticker, p.price_usd, trade.durationMs); }}
                                      className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
                                    >
                                      ↺ Run again at current price ({fmt(p.price_usd)})
                                    </button>
                                  </div>
                                );
                              })()}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="border-t border-zinc-800 p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {/* Technical indicators */}
                        <div className="space-y-3">
                          <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Chart Signals</p>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="bg-zinc-800/50 rounded-lg p-2.5 space-y-0.5">
                              <p className="text-[10px] text-zinc-600">RSI (14)</p>
                              <p className={`text-sm font-bold font-mono ${
                                p.technical.rsi === null ? 'text-zinc-600' :
                                p.technical.rsi < 30 ? 'text-green-400' :
                                p.technical.rsi > 70 ? 'text-red-400' : 'text-zinc-300'
                              }`}>
                                {p.technical.rsi ?? '—'}
                              </p>
                              <p className="text-[10px] text-zinc-600">
                                {p.technical.rsi === null ? '' :
                                 p.technical.rsi < 30 ? 'Oversold' :
                                 p.technical.rsi < 50 ? 'Neutral-Low' :
                                 p.technical.rsi < 70 ? 'Neutral-High' : 'Overbought'}
                              </p>
                            </div>

                            <div className="bg-zinc-800/50 rounded-lg p-2.5 space-y-0.5">
                              <p className="text-[10px] text-zinc-600">MACD</p>
                              <p className={`text-sm font-bold ${macd.color}`}>{macd.text}</p>
                            </div>

                            <div className="bg-zinc-800/50 rounded-lg p-2.5 space-y-0.5">
                              <p className="text-[10px] text-zinc-600">vs EMA50</p>
                              <p className={`text-sm font-bold font-mono ${
                                p.technical.ema50_pct === null ? 'text-zinc-600' :
                                p.technical.ema50_pct > 0 ? 'text-green-400' : 'text-red-400'
                              }`}>
                                {p.technical.ema50_pct !== null
                                  ? `${p.technical.ema50_pct >= 0 ? '+' : ''}${p.technical.ema50_pct}%`
                                  : '—'}
                              </p>
                              <p className="text-[10px] text-zinc-600">
                                {p.technical.ema50_pct === null ? '' :
                                 p.technical.ema50_pct > 0 ? 'Above trend' : 'Below trend'}
                              </p>
                            </div>

                            <div className="bg-zinc-800/50 rounded-lg p-2.5 space-y-0.5">
                              <p className="text-[10px] text-zinc-600">Volume</p>
                              <p className={`text-sm font-bold ${vol.color}`}>{vol.text}</p>
                            </div>

                            <div className="bg-zinc-800/50 rounded-lg p-2.5 space-y-0.5 col-span-2">
                              <p className="text-[10px] text-zinc-600">Candle bias (last 10 × 15m)</p>
                              <p className={`text-sm font-bold ${
                                p.technical.candle_bias === 'bullish' ? 'text-green-400' :
                                p.technical.candle_bias === 'bearish' ? 'text-red-400' : 'text-zinc-400'
                              }`}>
                                {p.technical.candle_bias?.charAt(0).toUpperCase() + p.technical.candle_bias?.slice(1)}
                                <span className="text-[10px] text-zinc-600 font-normal ml-2">
                                  — are recent candles closing green or red?
                                </span>
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Scores + reasoning */}
                        <div className="space-y-3">
                          <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Model Breakdown</p>

                          <div className="space-y-2">
                            <div className="flex justify-between text-xs">
                              <span className="text-zinc-500">Technical score</span>
                              <span className="text-zinc-300 font-mono">{p.score} / 100</span>
                            </div>
                            <ScoreBar score={p.score} />
                          </div>

                          {p.news_count > 0 && (
                            <div className="space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="text-zinc-500">News sentiment</span>
                                <span className="text-zinc-300 font-mono">{p.sentiment_score} / 100 ({p.news_count} articles)</span>
                              </div>
                              <ScoreBar score={p.sentiment_score} />
                            </div>
                          )}

                          <p className="text-xs text-zinc-400 leading-relaxed pt-1 border-t border-zinc-800">
                            {p.reasoning}
                          </p>
                        </div>
                      </div>

                      {/* Exchange listings */}
                      <div className="border-t border-zinc-800 px-4 pb-4 pt-3 space-y-2">
                        <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                          Listed On
                        </p>
                        {exchanges[p.ticker] === 'loading' && (
                          <p className="text-xs text-zinc-600">Loading exchanges…</p>
                        )}
                        {exchanges[p.ticker] === 'error' && (
                          <p className="text-xs text-red-500">Could not fetch exchange data.</p>
                        )}
                        {Array.isArray(exchanges[p.ticker]) && (exchanges[p.ticker] as Exchange[]).length === 0 && (
                          <p className="text-xs text-zinc-600">No exchange data available.</p>
                        )}
                        {Array.isArray(exchanges[p.ticker]) && (exchanges[p.ticker] as Exchange[]).length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {(exchanges[p.ticker] as Exchange[]).map((ex, i) => (
                              <div
                                key={i}
                                className="flex items-center gap-2 bg-zinc-800/60 border border-zinc-700/50 rounded-lg px-3 py-1.5"
                              >
                                <span className="text-xs font-medium text-zinc-200">{ex.name}</span>
                                <span className="text-[10px] text-zinc-500">{ex.pair}</span>
                                <span className="text-[10px] font-mono text-zinc-400">
                                  {ex.volume_usd >= 1e6
                                    ? `$${(ex.volume_usd / 1e6).toFixed(1)}M vol`
                                    : `$${(ex.volume_usd / 1e3).toFixed(0)}K vol`}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            {coins.length === 0 && (
              <p className="text-center text-zinc-600 py-12 text-sm">No predictions available.</p>
            )}
          </>
        )}
      </main>
    </div>
  );
}
