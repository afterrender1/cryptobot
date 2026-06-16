'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { AnalyzedNewsItem, Direction, MarketContext } from '../lib/types';

const REFRESH_MS = 60_000;

interface ArticleRef {
  id: string;
  title: string;
  url: string;
  source: string;
  published_at: string;
  direction: Direction;
  sentiment: string;
  role: 'primary' | 'mentioned' | 'contagion';
  severity: number;
  reasoning: string;
}

export interface CoinSignal {
  ticker: string;
  name: string;
  bullScore: number;
  bearScore: number;
  flatScore: number;
  totalWeight: number;
  direction: 'up' | 'down' | 'flat';
  label: 'Bullish' | 'Bearish' | 'Neutral';
  maxSeverity: number;
  summary: string;
  articles: ArticleRef[];
}

function aggregateCoins(news: AnalyzedNewsItem[]): CoinSignal[] {
  const map = new Map<string, CoinSignal>();

  function getOrCreate(ticker: string, name: string): CoinSignal {
    if (!map.has(ticker)) {
      map.set(ticker, {
        ticker, name,
        bullScore: 0, bearScore: 0, flatScore: 0, totalWeight: 0,
        direction: 'flat', label: 'Neutral',
        maxSeverity: 1, summary: '', articles: [],
      });
    }
    return map.get(ticker)!;
  }

  for (const item of news) {
    const { analysis } = item;
    const weight = analysis.severity * analysis.confidence;
    const ref: Omit<ArticleRef, 'role'> = {
      id: item.id, title: item.title, url: item.url,
      source: item.source, published_at: item.published_at,
      direction: analysis.predicted_direction,
      sentiment: analysis.sentiment,
      severity: analysis.severity,
      reasoning: analysis.reasoning ?? '',
    };

    if (analysis.primary_affected) {
      const name = analysis.coins_mentioned?.find((c) => c.ticker === analysis.primary_affected)?.name ?? analysis.primary_affected;
      const coin = getOrCreate(analysis.primary_affected, name);
      addScore(coin, analysis.predicted_direction, weight * 1.5);
      coin.maxSeverity = Math.max(coin.maxSeverity, analysis.severity);
      if (!coin.articles.find((a) => a.id === item.id))
        coin.articles.push({ ...ref, role: 'primary' });
    }

    for (const c of analysis.coins_mentioned ?? []) {
      if (c.ticker === analysis.primary_affected) continue;
      const coin = getOrCreate(c.ticker, c.name);
      addScore(coin, analysis.predicted_direction, weight);
      coin.maxSeverity = Math.max(coin.maxSeverity, analysis.severity);
      if (!coin.articles.find((a) => a.id === item.id))
        coin.articles.push({ ...ref, role: 'mentioned' });
    }

    for (const c of analysis.contagion_coins ?? []) {
      const coin = getOrCreate(c.ticker, c.ticker);
      addScore(coin, analysis.predicted_direction, weight * 0.5);
      if (!coin.articles.find((a) => a.id === item.id))
        coin.articles.push({ ...ref, role: 'contagion' });
    }
  }

  for (const coin of map.values()) {
    if (coin.totalWeight === 0) continue;
    const bull = coin.bullScore / coin.totalWeight;
    const bear = coin.bearScore / coin.totalWeight;
    if (bear > bull + 0.15)       { coin.direction = 'down'; coin.label = 'Bearish'; }
    else if (bull > bear + 0.15)  { coin.direction = 'up';   coin.label = 'Bullish'; }
    else                          { coin.direction = 'flat'; coin.label = 'Neutral'; }

    coin.articles.sort((a, b) => b.severity - a.severity);

    // Use the top primary article's reasoning as the coin summary
    const topPrimary = coin.articles.find((a) => a.role === 'primary' && a.reasoning);
    const topAny = coin.articles.find((a) => a.reasoning);
    coin.summary = topPrimary?.reasoning ?? topAny?.reasoning ?? '';
  }

  return [...map.values()]
    .filter((c) => c.articles.length > 0)
    .sort((a, b) => b.totalWeight - a.totalWeight);
}

function addScore(coin: CoinSignal, dir: Direction, weight: number) {
  coin.totalWeight += weight;
  if (dir === 'up') coin.bullScore += weight;
  else if (dir === 'down') coin.bearScore += weight;
  else coin.flatScore += weight;
}

const DIR_STYLE = {
  up:   { icon: '↑', color: 'text-green-400', border: 'border-green-500/20', bar: 'bg-green-500'  },
  down: { icon: '↓', color: 'text-red-400',   border: 'border-red-500/20',   bar: 'bg-red-500'    },
  flat: { icon: '→', color: 'text-zinc-400',  border: 'border-zinc-700',     bar: 'bg-zinc-600'   },
};

type Filter = 'all' | 'up' | 'down' | 'flat';

export default function CoinsPage() {
  const [coins, setCoins] = useState<CoinSignal[]>([]);
  const [market, setMarket] = useState<MarketContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/news');
      if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        throw new Error(b.error ?? `HTTP ${res.status}`);
      }
      const body = await res.json();
      const newsItems: AnalyzedNewsItem[] = Array.isArray(body?.news) ? body.news : [];
      setCoins(aggregateCoins(newsItems));
      setMarket(body?.market ?? null);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const visible = filter === 'all' ? coins : coins.filter((c) => c.direction === filter);
  const bearish = coins.filter((c) => c.direction === 'down').length;
  const bullish = coins.filter((c) => c.direction === 'up').length;
  const neutral = coins.filter((c) => c.direction === 'flat').length;

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">

        {/* Summary + filter bar */}
        {!loading && coins.length > 0 && (
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 flex flex-wrap items-center gap-4">
            {market && (
              <div className="flex items-center gap-4 text-xs pr-4 border-r border-zinc-800">
                <span className="text-zinc-400">
                  BTC{' '}
                  <span className="text-zinc-100 font-mono font-semibold">${market.btc_price.toLocaleString()}</span>{' '}
                  <span className={market.btc_24h >= 0 ? 'text-green-400' : 'text-red-400'}>
                    {market.btc_24h >= 0 ? '+' : ''}{market.btc_24h.toFixed(1)}%
                  </span>
                </span>
                <span className="text-zinc-400">
                  ETH{' '}
                  <span className="text-zinc-100 font-mono font-semibold">${market.eth_price.toLocaleString()}</span>{' '}
                  <span className={market.eth_24h >= 0 ? 'text-green-400' : 'text-red-400'}>
                    {market.eth_24h >= 0 ? '+' : ''}{market.eth_24h.toFixed(1)}%
                  </span>
                </span>
              </div>
            )}
            <div className="flex items-center gap-3 text-sm">
              <span className="text-red-400 font-semibold">{bearish} Bearish</span>
              <span className="text-zinc-600">·</span>
              <span className="text-yellow-400 font-semibold">{neutral} Neutral</span>
              <span className="text-zinc-600">·</span>
              <span className="text-green-400 font-semibold">{bullish} Bullish</span>
              <span className="text-zinc-600">·</span>
              <span className="text-zinc-500">{coins.length} total</span>
            </div>
            <div className="ml-auto flex items-center gap-1">
              {(['all', 'down', 'flat', 'up'] as Filter[]).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`px-3 py-1 text-xs rounded-full transition-colors ${
                    filter === f
                      ? f === 'down' ? 'bg-red-500/20 text-red-400 border border-red-500/30'
                        : f === 'up' ? 'bg-green-500/20 text-green-400 border border-green-500/30'
                        : 'bg-zinc-700 text-zinc-200 border border-zinc-600'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  {f === 'all' ? 'All' : f === 'down' ? 'Bearish' : f === 'up' ? 'Bullish' : 'Neutral'}
                </button>
              ))}
            </div>
          </div>
        )}

        {loading && (
          <div className="flex flex-col items-center justify-center py-24 gap-3 text-zinc-600">
            <div className="w-6 h-6 border-2 border-zinc-700 border-t-zinc-400 rounded-full animate-spin" />
            <p className="text-sm">Aggregating coin signals…</p>
          </div>
        )}

        {error && (
          <div className="p-4 bg-red-950/40 border border-red-800/50 rounded-xl text-red-400 text-sm">{error}</div>
        )}

        {/* Coin grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {visible.map((coin) => {
            const ds = DIR_STYLE[coin.direction];
            const total = coin.bullScore + coin.bearScore + coin.flatScore || 1;
            const bullPct = Math.round((coin.bullScore / total) * 100);
            const bearPct = Math.round((coin.bearScore / total) * 100);
            const flatPct = 100 - bullPct - bearPct;

            return (
              <Link
                key={coin.ticker}
                href={`/coins/${coin.ticker}`}
                className={`flex flex-col bg-zinc-900 border rounded-xl overflow-hidden hover:border-zinc-500 transition-colors ${ds.border}`}
              >
                {/* Color accent bar */}
                <div className={`h-0.5 w-full ${ds.bar}`} />

                <div className="p-4 space-y-3 flex-1">
                  {/* Ticker + direction */}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className={`text-xl font-black ${ds.color}`}>{ds.icon}</span>
                        <span className="text-lg font-bold font-mono text-zinc-100">{coin.ticker}</span>
                      </div>
                      {coin.name !== coin.ticker && (
                        <p className="text-xs text-zinc-500 mt-0.5 ml-7">{coin.name}</p>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${ds.border} ${ds.color}`}>
                        {coin.label}
                      </span>
                      <span className="text-[10px] text-zinc-600">{coin.articles.length} source{coin.articles.length !== 1 ? 's' : ''}</span>
                    </div>
                  </div>

                  {/* Score bar */}
                  <div className="space-y-1">
                    <div className="flex h-1.5 rounded-full overflow-hidden">
                      <div className="bg-green-500 transition-all" style={{ width: `${bullPct}%` }} />
                      <div className="bg-zinc-600 transition-all"  style={{ width: `${flatPct}%` }} />
                      <div className="bg-red-500 transition-all"   style={{ width: `${bearPct}%` }} />
                    </div>
                    <div className="flex justify-between text-[10px] text-zinc-600">
                      <span className="text-green-600">{bullPct}% bull</span>
                      <span>{flatPct}% neutral</span>
                      <span className="text-red-600">{bearPct}% bear</span>
                    </div>
                  </div>

                  {/* Why summary */}
                  {coin.summary && (
                    <p className="text-xs text-zinc-400 leading-relaxed line-clamp-3">
                      {coin.summary}
                    </p>
                  )}

                  {/* Footer: severity + top sources */}
                  <div className="flex items-center justify-between pt-1 border-t border-zinc-800/60">
                    <div className="flex items-end gap-0.5">
                      {[1, 2, 3, 4, 5].map((i) => (
                        <div
                          key={i}
                          style={{ height: `${4 + i * 2}px` }}
                          className={`w-1.5 rounded-sm ${i <= coin.maxSeverity ? 'bg-orange-400' : 'bg-zinc-800'}`}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-1 flex-wrap justify-end">
                      {[...new Set(coin.articles.slice(0, 3).map((a) => a.source))].map((s) => (
                        <span key={s} className="text-[10px] text-zinc-600 bg-zinc-800 px-1.5 py-0.5 rounded">
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="px-4 py-2 border-t border-zinc-800/60 bg-zinc-800/20">
                  <span className="text-[10px] text-zinc-600">Click for full analysis →</span>
                </div>
              </Link>
            );
          })}
        </div>

        {!loading && visible.length === 0 && !error && (
          <p className="text-center text-zinc-600 py-20 text-sm">No coins match this filter.</p>
        )}
      </main>
    </div>
  );
}
