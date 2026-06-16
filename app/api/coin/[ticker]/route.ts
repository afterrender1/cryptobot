import Groq from 'groq-sdk';
import type { NewsApiResponse } from '../../../lib/types';

let groqClient: Groq | null = null;
function getGroq() {
  if (!groqClient) groqClient = new Groq({ apiKey: process.env.GROQ_API_KEY });
  return groqClient;
}

const cgCache = new Map<string, { data: CoinDetail; ts: number }>();
const CG_TTL = 5 * 60_000; // 5 min — CoinGecko free tier is rate-limited

export interface Exchange {
  name: string;
  pair: string;
  price_usd: number;
  volume_usd: number;
}

export interface CoinDetail {
  id: string;
  ticker: string;
  name: string;
  description: string;
  price_usd: number;
  market_cap_usd: number;
  change_24h: number;
  change_7d: number;
  volume_24h: number;
  ath: number;
  atl: number;
  genesis_date: string | null;
  hashing_algorithm: string | null;
  country_origin: string | null;
  homepage: string;
  twitter: string;
  reddit: string;
  github: string;
  coingecko_url: string;
  image: string;
  exchanges: Exchange[];
  deepAnalysis: string;
  relatedHeadlines: { title: string; url: string; source: string; sentiment: string; direction: string }[];
}

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ ticker: string }> },
) {
  const { ticker } = await params;
  const upper = ticker.toUpperCase();

  const cached = cgCache.get(upper);
  if (cached && Date.now() - cached.ts < CG_TTL) {
    return Response.json(cached.data);
  }

  try {
    // 1. Find CoinGecko ID by searching for the ticker
    const searchRes = await fetch(
      `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(upper)}`,
      { cache: 'no-store' },
    );
    if (!searchRes.ok) throw new Error('CoinGecko search failed');
    const searchData = await searchRes.json();
    const match =
      searchData.coins?.find(
        (c: { symbol: string }) => c.symbol?.toUpperCase() === upper,
      ) ?? searchData.coins?.[0];

    if (!match) throw new Error(`No CoinGecko data found for ${upper}`);

    // 2. Fetch full coin data
    const coinRes = await fetch(
      `https://api.coingecko.com/api/v3/coins/${match.id}?localization=false&tickers=true&market_data=true&community_data=false&developer_data=false&sparkline=false`,
      { cache: 'no-store' },
    );
    if (!coinRes.ok) throw new Error(`CoinGecko coin fetch failed: ${coinRes.status}`);
    const coin = await coinRes.json();

    // 3. Pull related news from cached feed (no extra fetch if warm)
    const newsRes = await fetch(
      `${process.env.NEXT_PUBLIC_BASE_URL ?? 'http://localhost:3000'}/api/news`,
      { cache: 'no-store' },
    );
    const newsData: NewsApiResponse = newsRes.ok ? await newsRes.json() : { news: [], market: null };

    const relatedHeadlines = (newsData.news ?? [])
      .filter((n) => {
        const a = n.analysis;
        return (
          a.primary_affected === upper ||
          a.coins_mentioned?.some((c) => c.ticker === upper) ||
          a.contagion_coins?.some((c) => c.ticker === upper)
        );
      })
      .slice(0, 8)
      .map((n) => ({
        title: n.title,
        url: n.url,
        source: n.source,
        sentiment: n.analysis.sentiment,
        direction: n.analysis.predicted_direction,
      }));

    // 4. Top exchanges
    const exchanges: Exchange[] = (coin.tickers ?? [])
      .filter((t: { converted_last?: { usd?: number }; converted_volume?: { usd?: number } }) =>
        (t.converted_last?.usd ?? 0) > 0,
      )
      .sort(
        (a: { converted_volume?: { usd?: number } }, b: { converted_volume?: { usd?: number } }) =>
          (b.converted_volume?.usd ?? 0) - (a.converted_volume?.usd ?? 0),
      )
      .slice(0, 10)
      .map((t: { market: { name: string }; base: string; target: string; converted_last: { usd: number }; converted_volume: { usd: number } }) => ({
        name: t.market.name,
        pair: `${t.base}/${t.target}`,
        price_usd: t.converted_last?.usd ?? 0,
        volume_usd: t.converted_volume?.usd ?? 0,
      }));

    // 5. Deep AI analysis
    const mktData = coin.market_data;
    const deepAnalysis = await generateDeepAnalysis({
      name: coin.name,
      ticker: upper,
      price: mktData?.current_price?.usd ?? 0,
      change24h: mktData?.price_change_percentage_24h ?? 0,
      change7d: mktData?.price_change_percentage_7d ?? 0,
      marketCap: mktData?.market_cap?.usd ?? 0,
      description: (coin.description?.en ?? '').slice(0, 400),
      headlines: relatedHeadlines.map((h) => h.title),
    });

    const detail: CoinDetail = {
      id: coin.id,
      ticker: upper,
      name: coin.name,
      description: (coin.description?.en ?? '').replace(/<[^>]*>/g, '').slice(0, 600),
      price_usd: mktData?.current_price?.usd ?? 0,
      market_cap_usd: mktData?.market_cap?.usd ?? 0,
      change_24h: mktData?.price_change_percentage_24h ?? 0,
      change_7d: mktData?.price_change_percentage_7d ?? 0,
      volume_24h: mktData?.total_volume?.usd ?? 0,
      ath: mktData?.ath?.usd ?? 0,
      atl: mktData?.atl?.usd ?? 0,
      genesis_date: coin.genesis_date ?? null,
      hashing_algorithm: coin.hashing_algorithm ?? null,
      country_origin: coin.country_origin ?? null,
      homepage: coin.links?.homepage?.[0] ?? '',
      twitter: coin.links?.twitter_screen_name
        ? `https://twitter.com/${coin.links.twitter_screen_name}`
        : '',
      reddit: coin.links?.subreddit_url ?? '',
      github: coin.links?.repos_url?.github?.[0] ?? '',
      coingecko_url: `https://www.coingecko.com/en/coins/${coin.id}`,
      image: coin.image?.large ?? coin.image?.small ?? '',
      exchanges,
      deepAnalysis,
      relatedHeadlines,
    };

    cgCache.set(upper, { data: detail, ts: Date.now() });
    return Response.json(detail);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    return Response.json({ error: msg }, { status: 500 });
  }
}

async function generateDeepAnalysis(ctx: {
  name: string;
  ticker: string;
  price: number;
  change24h: number;
  change7d: number;
  marketCap: number;
  description: string;
  headlines: string[];
}): Promise<string> {
  const headlineBlock = ctx.headlines.length
    ? `\nRecent headlines:\n${ctx.headlines.map((h, i) => `${i + 1}. ${h}`).join('\n')}`
    : '';

  const prompt = `You are a senior crypto analyst. Write a concise 4-6 sentence market analysis for ${ctx.name} (${ctx.ticker}).

Data:
- Price: $${ctx.price.toLocaleString()} | 24h: ${ctx.change24h >= 0 ? '+' : ''}${ctx.change24h.toFixed(2)}% | 7d: ${ctx.change7d >= 0 ? '+' : ''}${ctx.change7d.toFixed(2)}%
- Market cap: $${(ctx.marketCap / 1e9).toFixed(2)}B
- Project: ${ctx.description}${headlineBlock}

Cover: (1) current price momentum and what's driving it, (2) what the news means for this coin specifically, (3) key risks or catalysts to watch. Be specific and decisive — do not be vague.`;

  try {
    const completion = await getGroq().chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 400,
      temperature: 0.2,
    });
    return completion.choices[0]?.message?.content?.trim() ?? '';
  } catch {
    return '';
  }
}
