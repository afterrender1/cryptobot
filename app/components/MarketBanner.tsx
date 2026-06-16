import type { AnalyzedNewsItem, MarketContext } from '../lib/types';

interface Props {
  news: AnalyzedNewsItem[];
  market: MarketContext | null;
}

function fmt(n: number) {
  return n >= 1000 ? `$${(n / 1000).toFixed(1)}k` : `$${n.toFixed(2)}`;
}

function pct(n: number) {
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

export function MarketBanner({ news, market }: Props) {
  const up   = news.filter((n) => n.analysis.predicted_direction === 'up').length;
  const down = news.filter((n) => n.analysis.predicted_direction === 'down').length;
  const flat = news.filter((n) => n.analysis.predicted_direction === 'flat').length;
  const total = news.length || 1;

  const bullPct = Math.round((up / total) * 100);
  const bearPct = Math.round((down / total) * 100);
  const flatPct = 100 - bullPct - bearPct;

  const label =
    up > down * 1.4 ? 'Bullish' :
    down > up * 1.4 ? 'Bearish' : 'Mixed';

  const labelColor =
    label === 'Bullish' ? 'text-green-400' :
    label === 'Bearish' ? 'text-red-400'   : 'text-yellow-400';

  // Most impacted coins (weighted by severity)
  const coinScore = new Map<string, number>();
  news.forEach((n) => {
    const w = n.analysis.severity;
    if (n.analysis.primary_affected) {
      coinScore.set(n.analysis.primary_affected,
        (coinScore.get(n.analysis.primary_affected) ?? 0) + w);
    }
    n.analysis.coins_mentioned?.forEach((c) => {
      coinScore.set(c.ticker, (coinScore.get(c.ticker) ?? 0) + 1);
    });
  });
  const topCoins = [...coinScore.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([ticker]) => ticker);

  const highImpact = news.filter((n) => n.analysis.severity >= 4);

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
      {/* Live prices row */}
      {market && (
        <div className="flex items-center gap-6 px-5 py-3 bg-zinc-800/40 border-b border-zinc-800 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-zinc-400 font-medium">BTC</span>
            <span className="text-zinc-100 font-mono font-semibold">{fmt(market.btc_price)}</span>
            <span className={market.btc_24h >= 0 ? 'text-green-400' : 'text-red-400'}>
              {pct(market.btc_24h)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-zinc-400 font-medium">ETH</span>
            <span className="text-zinc-100 font-mono font-semibold">{fmt(market.eth_price)}</span>
            <span className={market.eth_24h >= 0 ? 'text-green-400' : 'text-red-400'}>
              {pct(market.eth_24h)}
            </span>
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <span className="text-zinc-600">trend</span>
            <span className={
              market.trend === 'bullish' ? 'text-green-400 font-medium' :
              market.trend === 'bearish' ? 'text-red-400 font-medium'  : 'text-yellow-400 font-medium'
            }>
              {market.trend.toUpperCase()}
            </span>
          </div>
        </div>
      )}

      <div className="p-5 space-y-4">
        {/* Headline sentiment */}
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-zinc-500 uppercase tracking-widest">
            News Sentiment
          </h2>
          <span className={`text-2xl font-black tracking-tight ${labelColor}`}>
            {label}
          </span>
        </div>

        {/* Sentiment bar */}
        <div className="space-y-1.5">
          <div className="flex h-2 rounded-full overflow-hidden">
            <div className="bg-green-500 transition-all" style={{ width: `${bullPct}%` }} />
            <div className="bg-zinc-600 transition-all" style={{ width: `${flatPct}%` }} />
            <div className="bg-red-500 transition-all"   style={{ width: `${bearPct}%` }} />
          </div>
          <div className="flex justify-between text-xs">
            <span className="text-green-500">{bullPct}% bullish ({up})</span>
            <span className="text-zinc-500">{flatPct}% neutral ({flat})</span>
            <span className="text-red-500">{bearPct}% bearish ({down})</span>
          </div>
        </div>

        {/* Top affected coins */}
        {topCoins.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs text-zinc-600 uppercase tracking-wider font-medium">
              Most mentioned coins
            </p>
            <div className="flex flex-wrap gap-2">
              {topCoins.map((ticker) => {
                const newsForCoin = news.filter(
                  (n) => n.analysis.primary_affected === ticker ||
                    n.analysis.coins_mentioned?.some((c) => c.ticker === ticker),
                );
                const bearCount = newsForCoin.filter((n) => n.analysis.predicted_direction === 'down').length;
                const bullCount = newsForCoin.filter((n) => n.analysis.predicted_direction === 'up').length;
                const coinDir = bearCount > bullCount ? 'down' : bullCount > bearCount ? 'up' : 'flat';
                return (
                  <span
                    key={ticker}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-mono font-medium ${
                      coinDir === 'down' ? 'bg-red-500/10 border-red-500/20 text-red-400' :
                      coinDir === 'up'   ? 'bg-green-500/10 border-green-500/20 text-green-400' :
                                           'bg-zinc-800 border-zinc-700 text-zinc-300'
                    }`}
                  >
                    <span>{coinDir === 'down' ? '↓' : coinDir === 'up' ? '↑' : '→'}</span>
                    {ticker}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* High impact alerts */}
        {highImpact.length > 0 && (
          <div className="pt-3 border-t border-zinc-800 space-y-2">
            <p className="text-xs font-semibold text-red-400 uppercase tracking-wider">
              High Impact Events
            </p>
            {highImpact.map((n) => (
              <a
                key={n.id}
                href={n.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start gap-2 group"
              >
                <span className="text-red-400 flex-shrink-0 mt-0.5">▲</span>
                <span className="text-xs text-zinc-300 leading-snug group-hover:text-white transition-colors">
                  {n.title}
                </span>
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
