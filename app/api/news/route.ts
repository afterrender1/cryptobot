import Groq from 'groq-sdk';
import Parser from 'rss-parser';
import type {
  AnalyzedNewsItem,
  MarketContext,
  NewsAnalysis,
  NewsApiResponse,
  RawNewsItem,
} from '../../lib/types';

const rss = new Parser({ timeout: 8000 });

let groqClient: Groq | null = null;
function getGroq() {
  if (!groqClient) groqClient = new Groq({ apiKey: process.env.GROQ_API_KEY });
  return groqClient;
}

let cache: { data: NewsApiResponse; ts: number } | null = null;
const CACHE_TTL = 55_000;

const FEEDS = [
  { url: 'https://cointelegraph.com/rss',                    source: 'CoinTelegraph' },
  { url: 'https://www.coindesk.com/arc/outboundfeeds/rss/',  source: 'CoinDesk'      },
  { url: 'https://decrypt.co/feed',                          source: 'Decrypt'       },
  { url: 'https://thedefiant.io/feed',                       source: 'The Defiant'   },
  { url: 'https://beincrypto.com/feed/',                     source: 'BeInCrypto'    },
  { url: 'https://bitcoinist.com/feed/',                     source: 'Bitcoinist'    },
  { url: 'https://cryptoslate.com/feed/',                    source: 'CryptoSlate'   },
  { url: 'https://u.today/rss.php',                          source: 'U.Today'       },
];

export const dynamic = 'force-dynamic';

export async function GET() {
  if (cache && Date.now() - cache.ts < CACHE_TTL) {
    return Response.json(cache.data);
  }

  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey || groqKey === 'your_groq_api_key_here') {
    return Response.json({ error: 'GROQ_API_KEY is not set in .env.local' }, { status: 500 });
  }

  try {
    const [feedResults, market] = await Promise.all([
      Promise.allSettled(FEEDS.map(fetchFeed)),
      fetchMarket(),
    ]);

    const allItems: RawNewsItem[] = feedResults
      .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
      .sort((a, b) => new Date(b.published_at).getTime() - new Date(a.published_at).getTime())
      .slice(0, 20);

    if (allItems.length === 0) throw new Error('All RSS feeds failed to load');

    const news = await Promise.all(allItems.map((item) => analyzeItem(item, market)));

    const response: NewsApiResponse = { news, market };
    cache = { data: response, ts: Date.now() };
    return Response.json(response);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    return Response.json({ error: msg }, { status: 500 });
  }
}

async function fetchMarket(): Promise<MarketContext | null> {
  try {
    const res = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=usd&include_24hr_change=true',
      { cache: 'no-store' },
    );
    if (!res.ok) return null;
    const data = await res.json();
    const btc24h: number = data?.bitcoin?.usd_24h_change ?? 0;
    const eth24h: number = data?.ethereum?.usd_24h_change ?? 0;
    const avg = (btc24h + eth24h) / 2;
    return {
      btc_price: data?.bitcoin?.usd ?? 0,
      btc_24h: btc24h,
      eth_price: data?.ethereum?.usd ?? 0,
      eth_24h: eth24h,
      trend: avg <= -2 ? 'bearish' : avg >= 2 ? 'bullish' : 'sideways',
    };
  } catch {
    return null;
  }
}

async function fetchFeed(feed: { url: string; source: string }): Promise<RawNewsItem[]> {
  const parsed = await rss.parseURL(feed.url);
  return (parsed.items ?? []).slice(0, 5).map((item, i) => {
    const raw = item.contentSnippet ?? item.summary ?? item.content ?? '';
    const snippet = raw.replace(/<[^>]*>/g, '').slice(0, 300).trim();
    return {
      id: item.guid ?? item.link ?? `${feed.source}-${i}`,
      title: item.title ?? 'Untitled',
      snippet,
      url: item.link ?? '',
      published_at: item.pubDate ? new Date(item.pubDate).toISOString() : new Date().toISOString(),
      source: feed.source,
    };
  });
}

function buildSystemPrompt(market: MarketContext | null): string {
  const mkt = market
    ? `CURRENT MARKET: BTC $${market.btc_price.toLocaleString()} (${market.btc_24h >= 0 ? '+' : ''}${market.btc_24h.toFixed(1)}% 24h), ETH $${market.eth_price.toLocaleString()} (${market.eth_24h >= 0 ? '+' : ''}${market.eth_24h.toFixed(1)}% 24h). Trend: ${market.trend.toUpperCase()}.`
    : '';

  return `You are a professional crypto market analyst. Return ONLY valid JSON — no markdown, no commentary.
${mkt}

COIN IDENTIFICATION RULES (most important):
- coins_mentioned: list EVERY coin named or clearly implied in the headline + snippet. Minimum 2, aim for 4-6.
- primary_affected: the single coin most directly impacted (required — never null unless pure macro)
- contagion_coins: sector peers NOT in coins_mentioned that will also move. Minimum 3.
  • DeFi hack/news → AAVE, UNI, COMP, CRV, MKR
  • L2/scaling news → ARB, OP, MATIC, IMX, STRK
  • Exchange news → BNB, FTT, OKB, HT, CRO
  • Memecoin news → DOGE, SHIB, PEPE, WIF, BONK
  • RWA/institutional news → LINK, MKR, ONDO, POLYX
  • Macro/BTC ETF news → BTC, ETH, SOL, BNB, XRP
  • Stablecoin news → USDC, DAI, FRAX, LUSD
  • AI/Web3 news → FET, AGIX, RNDR, WLD, TAO
  • Gaming/NFT news → AXS, MANA, SAND, IMX, GALA

SENTIMENT RULES:
- Negative events (hacks, bans, delistings, legal, collapse) → negative/very_negative + "down"
- Positive events (listings, ETF approvals, upgrades, partnerships) → positive/very_positive + "up"
- In BEARISH trend: lean negative; in BULLISH trend: lean positive
- Severity: 5=major hack/ban, 4=regulation/collapse, 3=listing/partnership, 2=minor, 1=opinion

VALID VALUES:
event_type: exploit_hack|regulation|listing|delisting|partnership|macro|whale_movement|legal|technical_upgrade|rumor|other
sentiment: very_negative|negative|neutral|positive|very_positive
predicted_direction: down|up|flat
estimated_magnitude: <2%|2-5%|5-15%|>15%
time_horizon: minutes-hours|hours-days|days+
overall_market_impact: low|moderate|high`;
}

async function analyzeItem(item: RawNewsItem, market: MarketContext | null): Promise<AnalyzedNewsItem> {
  const snippetLine = item.snippet ? `\nSNIPPET: "${item.snippet}"` : '';
  const userPrompt = `HEADLINE: "${item.title}"${snippetLine}

Return JSON (include ALL relevant coins — aim for coins_mentioned 3-6 items, contagion_coins 3-5 items):
{"coins_mentioned":[{"ticker":"SOL","name":"Solana"},{"ticker":"BTC","name":"Bitcoin"},{"ticker":"ETH","name":"Ethereum"}],"event_type":"regulation","sentiment":"negative","severity":3,"primary_affected":"SOL","contagion_coins":[{"ticker":"BNB","reason":"competing L1"},{"ticker":"AVAX","reason":"competing L1"},{"ticker":"DOT","reason":"competing L1"},{"ticker":"ADA","reason":"competing L1"}],"predicted_direction":"down","estimated_magnitude":"5-15%","time_horizon":"hours-days","overall_market_impact":"moderate","overall_impact_reason":"one sentence","likely_already_priced_in":false,"confidence":0.8,"reasoning":"2-3 specific sentences about why these coins move."}`;

  try {
    const completion = await getGroq().chat.completions.create({
      model: 'llama-3.1-8b-instant',
      messages: [
        { role: 'system', content: buildSystemPrompt(market) },
        { role: 'user', content: userPrompt },
      ],
      response_format: { type: 'json_object' },
      max_tokens: 450,
      temperature: 0.15,
    });

    const raw = completion.choices[0]?.message?.content ?? '{}';
    const partial = JSON.parse(raw) as Partial<NewsAnalysis>;
    const analysis = normalizeAnalysis(partial);

    return { ...item, analysis };
  } catch {
    return { ...item, analysis: fallbackAnalysis() };
  }
}

function normalizeAnalysis(p: Partial<NewsAnalysis>): NewsAnalysis {
  const fb = fallbackAnalysis();
  return {
    coins_mentioned: Array.isArray(p.coins_mentioned) ? p.coins_mentioned : fb.coins_mentioned,
    event_type: p.event_type ?? fb.event_type,
    sentiment: p.sentiment ?? fb.sentiment,
    severity: typeof p.severity === 'number' ? Math.min(5, Math.max(1, p.severity)) : fb.severity,
    primary_affected: p.primary_affected ?? fb.primary_affected,
    contagion_coins: Array.isArray(p.contagion_coins) ? p.contagion_coins : fb.contagion_coins,
    predicted_direction: p.predicted_direction ?? fb.predicted_direction,
    estimated_magnitude: p.estimated_magnitude ?? fb.estimated_magnitude,
    time_horizon: p.time_horizon ?? fb.time_horizon,
    overall_market_impact: p.overall_market_impact ?? fb.overall_market_impact,
    overall_impact_reason: p.overall_impact_reason ?? fb.overall_impact_reason,
    likely_already_priced_in: p.likely_already_priced_in ?? fb.likely_already_priced_in,
    confidence: typeof p.confidence === 'number' ? p.confidence : fb.confidence,
    reasoning: p.reasoning ?? fb.reasoning,
  };
}

function fallbackAnalysis(): NewsAnalysis {
  return {
    coins_mentioned: [],
    event_type: 'other',
    sentiment: 'neutral',
    severity: 1,
    primary_affected: null,
    contagion_coins: [],
    predicted_direction: 'flat',
    estimated_magnitude: '<2%',
    time_horizon: 'hours-days',
    overall_market_impact: 'low',
    overall_impact_reason: 'Analysis unavailable',
    likely_already_priced_in: false,
    confidence: 0,
    reasoning: 'Analysis could not be completed for this item.',
  };
}
