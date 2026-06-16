import type { AnalyzedNewsItem } from '../lib/types';

const SENTIMENT_STYLES: Record<string, { bar: string; badge: string; label: string }> = {
  very_positive:  { bar: 'bg-green-400',  badge: 'bg-green-500/20 text-green-400 border-green-500/30',  label: 'Very Bullish' },
  positive:       { bar: 'bg-green-500',  badge: 'bg-green-500/10 text-green-500 border-green-500/20',  label: 'Bullish'      },
  neutral:        { bar: 'bg-yellow-500', badge: 'bg-yellow-500/10 text-yellow-400 border-yellow-500/20', label: 'Neutral'     },
  negative:       { bar: 'bg-red-500',    badge: 'bg-red-500/10 text-red-400 border-red-500/20',         label: 'Bearish'      },
  very_negative:  { bar: 'bg-red-600',    badge: 'bg-red-600/20 text-red-400 border-red-600/30',         label: 'Very Bearish' },
};

const DIRECTION: Record<string, { icon: string; color: string; bg: string }> = {
  up:   { icon: '↑', color: 'text-green-400', bg: 'bg-green-500/10 border-green-500/20' },
  down: { icon: '↓', color: 'text-red-400',   bg: 'bg-red-500/10 border-red-500/20'    },
  flat: { icon: '→', color: 'text-zinc-400',  bg: 'bg-zinc-800 border-zinc-700'        },
};

const EVENT_LABELS: Record<string, string> = {
  exploit_hack: 'Hack/Exploit', regulation: 'Regulation', listing: 'Listing',
  delisting: 'Delisting', partnership: 'Partnership', macro: 'Macro',
  whale_movement: 'Whale Move', legal: 'Legal', technical_upgrade: 'Upgrade',
  rumor: 'Rumor', other: 'News',
};

const EVENT_COLORS: Record<string, string> = {
  exploit_hack: 'text-red-400 bg-red-500/10 border-red-500/20',
  regulation: 'text-orange-400 bg-orange-500/10 border-orange-500/20',
  legal: 'text-orange-400 bg-orange-500/10 border-orange-500/20',
  delisting: 'text-red-400 bg-red-500/10 border-red-500/20',
  listing: 'text-green-400 bg-green-500/10 border-green-500/20',
  partnership: 'text-blue-400 bg-blue-500/10 border-blue-500/20',
  technical_upgrade: 'text-blue-400 bg-blue-500/10 border-blue-500/20',
  macro: 'text-purple-400 bg-purple-500/10 border-purple-500/20',
  whale_movement: 'text-yellow-400 bg-yellow-500/10 border-yellow-500/20',
  rumor: 'text-zinc-400 bg-zinc-800 border-zinc-700',
  other: 'text-zinc-400 bg-zinc-800 border-zinc-700',
};

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

interface Props {
  item: AnalyzedNewsItem;
}

export function NewsCard({ item }: Props) {
  const { analysis } = item;
  const sent = SENTIMENT_STYLES[analysis.sentiment] ?? SENTIMENT_STYLES.neutral;
  const dir = DIRECTION[analysis.predicted_direction] ?? DIRECTION.flat;
  const eventColor = EVENT_COLORS[analysis.event_type] ?? EVENT_COLORS.other;

  const allCoins = [
    ...(analysis.coins_mentioned ?? []).map((c) => ({ ticker: c.ticker, name: c.name, type: 'direct' as const })),
    ...(analysis.contagion_coins ?? []).map((c) => ({ ticker: c.ticker, name: c.reason, type: 'contagion' as const })),
  ];

  return (
    <a
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      className="flex flex-col bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden hover:border-zinc-600 transition-colors"
    >
      {/* Sentiment color bar */}
      <div className={`h-0.5 w-full ${sent.bar}`} />

      <div className="p-4 flex flex-col gap-3">
        {/* Row 1: source + event type + time */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs text-zinc-500 min-w-0">
            <span className="font-medium truncate">{item.source}</span>
            <span>·</span>
            <span className="flex-shrink-0">{timeAgo(item.published_at)}</span>
          </div>
          <span className={`flex-shrink-0 text-xs border px-2 py-0.5 rounded-full ${eventColor}`}>
            {EVENT_LABELS[analysis.event_type] ?? 'News'}
          </span>
        </div>

        {/* Row 2: headline */}
        <p className="text-sm font-semibold text-zinc-100 leading-snug line-clamp-2">
          {item.title}
        </p>

        {/* Row 3: direction + magnitude + sentiment */}
        <div className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${dir.bg}`}>
          <span className={`text-2xl font-black leading-none ${dir.color}`}>
            {dir.icon}
          </span>
          <div className="flex flex-col">
            <span className={`text-sm font-bold ${dir.color}`}>
              {analysis.estimated_magnitude}
            </span>
            <span className="text-xs text-zinc-500">{analysis.time_horizon}</span>
          </div>
          <div className="ml-auto flex flex-col items-end">
            <span className={`text-xs font-medium ${sent.badge.split(' ')[1]}`}>
              {sent.label}
            </span>
            <div className="flex items-end gap-0.5 mt-1">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  style={{ height: `${4 + i * 2}px` }}
                  className={`w-1.5 rounded-sm ${i <= analysis.severity ? 'bg-orange-400' : 'bg-zinc-700'}`}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Row 4: ALL affected coins */}
        {allCoins.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider">
              Affected Coins
            </p>
            <div className="flex flex-wrap gap-1.5">
              {allCoins.map((c, i) => (
                <span
                  key={`${c.ticker}-${i}`}
                  title={c.name}
                  className={`inline-flex items-center gap-1 text-xs font-mono px-2 py-1 rounded border ${
                    c.type === 'direct'
                      ? c.ticker === analysis.primary_affected
                        ? `${dir.bg} ${dir.color} font-bold`
                        : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-500'
                  }`}
                >
                  {c.ticker === analysis.primary_affected && (
                    <span className={`text-[10px] ${dir.color}`}>{dir.icon}</span>
                  )}
                  {c.ticker}
                  {c.type === 'contagion' && (
                    <span className="text-zinc-700 text-[10px]">~</span>
                  )}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Row 5: reasoning */}
        {analysis.reasoning && (
          <p className="text-xs text-zinc-500 leading-relaxed line-clamp-3">
            {analysis.reasoning}
          </p>
        )}

        {/* Row 6: footer */}
        <div className="flex items-center justify-between text-xs text-zinc-600 pt-1 border-t border-zinc-800/60">
          <span className={`font-medium ${
            analysis.overall_market_impact === 'high' ? 'text-red-500' :
            analysis.overall_market_impact === 'moderate' ? 'text-yellow-600' : 'text-zinc-600'
          }`}>
            {analysis.overall_market_impact} market impact
          </span>
          <div className="flex items-center gap-2">
            {analysis.likely_already_priced_in && (
              <span className="text-yellow-700">priced in</span>
            )}
            <span>{Math.round(analysis.confidence * 100)}% conf.</span>
          </div>
        </div>
      </div>
    </a>
  );
}
