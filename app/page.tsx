'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MarketBanner } from './components/MarketBanner';
import { NewsCard } from './components/NewsCard';
import type { AnalyzedNewsItem, MarketContext } from './lib/types';

const REFRESH_MS = 60_000;

export default function Home() {
  const [news, setNews] = useState<AnalyzedNewsItem[]>([]);
  const [market, setMarket] = useState<MarketContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [countdown, setCountdown] = useState(REFRESH_MS / 1000);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startCountdown = useCallback(() => {
    if (countdownRef.current) clearInterval(countdownRef.current);
    setCountdown(REFRESH_MS / 1000);
    countdownRef.current = setInterval(() => {
      setCountdown((c) => (c > 1 ? c - 1 : REFRESH_MS / 1000));
    }, 1000);
  }, []);

  const fetchNews = useCallback(async () => {
    try {
      const res = await fetch('/api/news');
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const { news: data, market: mkt } = await res.json();
      setNews(data);
      setMarket(mkt ?? null);
      setLastUpdated(new Date());
      setError(null);
      startCountdown();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load news.',
      );
    } finally {
      setLoading(false);
    }
  }, [startCountdown]);

  useEffect(() => {
    fetchNews();
    const interval = setInterval(fetchNews, REFRESH_MS);
    return () => {
      clearInterval(interval);
      if (countdownRef.current) clearInterval(countdownRef.current);
    };
  }, [fetchNews]);

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Refresh controls */}
        <div className="flex items-center justify-end gap-3 text-xs text-zinc-500">
          {lastUpdated && <span className="hidden sm:block">{lastUpdated.toLocaleTimeString()}</span>}
          <span className="tabular-nums">{loading ? 'loading…' : `↻ ${countdown}s`}</span>
          <button
            onClick={fetchNews}
            disabled={loading}
            className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 rounded-full transition-colors"
          >
            Refresh
          </button>
        </div>
        {/* Initial loading skeleton */}
        {loading && news.length === 0 && (
          <div className="flex flex-col items-center justify-center py-24 gap-3 text-zinc-600">
            <div className="w-6 h-6 border-2 border-zinc-700 border-t-zinc-400 rounded-full animate-spin" />
            <p className="text-sm">Fetching and analyzing latest news…</p>
          </div>
        )}

        {/* Error banner */}
        {error && (
          <div className="p-4 bg-red-950/40 border border-red-800/50 rounded-xl text-red-400 text-sm flex items-start gap-2">
            <span className="flex-shrink-0">!</span>
            <div>
              <p className="font-medium">Failed to load</p>
              <p className="text-red-500/70 text-xs mt-0.5">{error}</p>
            </div>
          </div>
        )}

        {!loading && news.length === 0 && !error && (
          <p className="text-center text-zinc-600 py-20 text-sm">
            No news found. Check your API keys.
          </p>
        )}

        {news.length > 0 && (
          <>
            <MarketBanner news={news} market={market} />

            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-zinc-500 uppercase tracking-widest">
                Latest News
              </h2>
              <span className="text-xs text-zinc-600">{news.length} articles</span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {news.map((item) => (
                <NewsCard key={item.id} item={item} />
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
