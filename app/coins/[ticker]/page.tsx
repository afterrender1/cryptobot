'use client';

import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import type { CoinDetail } from '../../api/coin/[ticker]/route';

const SENT_COLOR: Record<string, string> = {
  very_positive: 'text-green-400', positive: 'text-green-500',
  neutral: 'text-yellow-400', negative: 'text-red-400', very_negative: 'text-red-500',
};
const DIR_ICON: Record<string, string> = { up: '↑', down: '↓', flat: '→' };
const DIR_COLOR: Record<string, string> = { up: 'text-green-400', down: 'text-red-400', flat: 'text-zinc-400' };

function fmt(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1000) return `$${n.toLocaleString()}`;
  return `$${n.toFixed(4)}`;
}

function pct(n: number) {
  const sign = n >= 0 ? '+' : '';
  return { text: `${sign}${n.toFixed(2)}%`, color: n >= 0 ? 'text-green-400' : 'text-red-400' };
}

interface Props {
  params: Promise<{ ticker: string }>;
}

export default function CoinDetailPage({ params }: Props) {
  const { ticker } = use(params);
  const [data, setData] = useState<CoinDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/coin/${ticker}`)
      .then(async (res) => {
        if (!res.ok) {
          const b = await res.json().catch(() => ({}));
          throw new Error(b.error ?? `HTTP ${res.status}`);
        }
        return res.json();
      })
      .then((d: CoinDetail) => setData(d))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [ticker]);

  if (loading) {
    return (
      <div className="min-h-screen bg-zinc-950 text-white flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-zinc-600">
          <div className="w-6 h-6 border-2 border-zinc-700 border-t-zinc-400 rounded-full animate-spin" />
          <p className="text-sm">Loading {ticker.toUpperCase()} data…</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-zinc-950 text-white flex items-center justify-center">
        <div className="text-center space-y-3">
          <p className="text-red-400">{error ?? 'No data found'}</p>
          <Link href="/coins" className="text-xs text-zinc-500 hover:text-zinc-300">← Back to Coin Signals</Link>
        </div>
      </div>
    );
  }

  const change24 = pct(data.change_24h);
  const change7d = pct(data.change_7d);

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">

        {/* Back */}
        <Link href="/coins" className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300 transition-colors">
          ← Coin Signals
        </Link>

        {/* Header */}
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 flex flex-wrap items-start gap-5">
          {data.image && (
            <img src={data.image} alt={data.name} className="w-14 h-14 rounded-full flex-shrink-0" />
          )}
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl font-bold text-zinc-100">{data.name}</h1>
              <span className="text-sm font-mono text-zinc-400 bg-zinc-800 border border-zinc-700 px-2 py-0.5 rounded">
                {data.ticker}
              </span>
              {data.country_origin && (
                <span className="text-xs text-zinc-600">{data.country_origin}</span>
              )}
            </div>
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="text-3xl font-bold font-mono">{fmt(data.price_usd)}</span>
              <span className={`text-sm font-medium ${change24.color}`}>{change24.text} 24h</span>
              <span className={`text-sm font-medium ${change7d.color}`}>{change7d.text} 7d</span>
            </div>
          </div>
          {/* Links */}
          <div className="flex flex-wrap gap-2">
            {data.homepage && (
              <a href={data.homepage} target="_blank" rel="noopener noreferrer"
                className="text-xs px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded-full text-zinc-300 hover:text-white transition-colors">
                Website
              </a>
            )}
            {data.twitter && (
              <a href={data.twitter} target="_blank" rel="noopener noreferrer"
                className="text-xs px-3 py-1.5 bg-blue-500/10 border border-blue-500/20 rounded-full text-blue-400 hover:text-blue-300 transition-colors">
                Twitter / X
              </a>
            )}
            {data.reddit && (
              <a href={data.reddit} target="_blank" rel="noopener noreferrer"
                className="text-xs px-3 py-1.5 bg-orange-500/10 border border-orange-500/20 rounded-full text-orange-400 hover:text-orange-300 transition-colors">
                Reddit
              </a>
            )}
            {data.github && (
              <a href={data.github} target="_blank" rel="noopener noreferrer"
                className="text-xs px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded-full text-zinc-300 hover:text-white transition-colors">
                GitHub
              </a>
            )}
            <a href={data.coingecko_url} target="_blank" rel="noopener noreferrer"
              className="text-xs px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded-full text-zinc-400 hover:text-zinc-200 transition-colors">
              CoinGecko
            </a>
          </div>
        </div>

        {/* Market stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Market Cap',  value: fmt(data.market_cap_usd) },
            { label: '24h Volume',  value: fmt(data.volume_24h) },
            { label: 'All-Time High', value: fmt(data.ath) },
            { label: 'All-Time Low',  value: fmt(data.atl) },
          ].map(({ label, value }) => (
            <div key={label} className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 space-y-1">
              <p className="text-xs text-zinc-500">{label}</p>
              <p className="text-sm font-mono font-semibold text-zinc-100">{value}</p>
            </div>
          ))}
        </div>

        {/* Meta info */}
        {(data.genesis_date || data.hashing_algorithm) && (
          <div className="flex flex-wrap gap-4 text-xs text-zinc-500">
            {data.genesis_date && <span>Genesis: <span className="text-zinc-300">{data.genesis_date}</span></span>}
            {data.hashing_algorithm && <span>Algorithm: <span className="text-zinc-300">{data.hashing_algorithm}</span></span>}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Left column */}
          <div className="space-y-5">

            {/* AI Deep Analysis */}
            {data.deepAnalysis && (
              <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-3">
                <h2 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                  AI Analysis
                </h2>
                <p className="text-sm text-zinc-300 leading-relaxed">{data.deepAnalysis}</p>
              </div>
            )}

            {/* Project description */}
            {data.description && (
              <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-3">
                <h2 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                  About the Project
                </h2>
                <p className="text-sm text-zinc-400 leading-relaxed">{data.description}</p>
              </div>
            )}
          </div>

          {/* Right column */}
          <div className="space-y-5">

            {/* Exchange listings */}
            {data.exchanges.length > 0 && (
              <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-3">
                <h2 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                  Listed On ({data.exchanges.length})
                </h2>
                <div className="space-y-2">
                  {data.exchanges.map((ex, i) => (
                    <div key={i} className="flex items-center justify-between text-sm">
                      <div>
                        <span className="text-zinc-200 font-medium">{ex.name}</span>
                        <span className="text-zinc-600 text-xs ml-2">{ex.pair}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-zinc-300 font-mono text-xs">{fmt(ex.price_usd)}</span>
                        <span className="text-zinc-600 text-xs ml-2">
                          vol {ex.volume_usd >= 1e6 ? `$${(ex.volume_usd / 1e6).toFixed(1)}M` : `$${(ex.volume_usd / 1e3).toFixed(0)}K`}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Related news */}
            {data.relatedHeadlines.length > 0 && (
              <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-3">
                <h2 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                  Recent News
                </h2>
                <div className="space-y-3">
                  {data.relatedHeadlines.map((h, i) => (
                    <a
                      key={i}
                      href={h.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex flex-col gap-1 group"
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`text-sm font-bold ${DIR_COLOR[h.direction] ?? 'text-zinc-400'}`}>
                          {DIR_ICON[h.direction]}
                        </span>
                        <span className={`text-[10px] ${SENT_COLOR[h.sentiment] ?? 'text-zinc-400'}`}>
                          {h.sentiment.replace('_', ' ')}
                        </span>
                        <span className="text-[10px] text-zinc-600">{h.source}</span>
                      </div>
                      <p className="text-xs text-zinc-300 leading-snug line-clamp-2 group-hover:text-white transition-colors">
                        {h.title}
                      </p>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Twitter / Community */}
            {data.twitter && (
              <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-3">
                <h2 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Community</h2>
                <p className="text-xs text-zinc-500">
                  Follow live discussion and posts from analysts on Twitter/X.
                </p>
                <a
                  href={`${data.twitter}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-xs px-4 py-2 bg-blue-500/10 border border-blue-500/20 rounded-full text-blue-400 hover:bg-blue-500/20 transition-colors"
                >
                  View on Twitter / X →
                </a>
                {data.reddit && (
                  <a
                    href={data.reddit}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ml-2 inline-flex items-center gap-2 text-xs px-4 py-2 bg-orange-500/10 border border-orange-500/20 rounded-full text-orange-400 hover:bg-orange-500/20 transition-colors"
                  >
                    View on Reddit →
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
