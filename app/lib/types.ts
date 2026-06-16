export type EventType =
  | 'exploit_hack'
  | 'regulation'
  | 'listing'
  | 'delisting'
  | 'partnership'
  | 'macro'
  | 'whale_movement'
  | 'legal'
  | 'technical_upgrade'
  | 'rumor'
  | 'other';

export type Sentiment = 'very_negative' | 'negative' | 'neutral' | 'positive' | 'very_positive';
export type Direction = 'down' | 'up' | 'flat';
export type Magnitude = '<2%' | '2-5%' | '5-15%' | '>15%';
export type TimeHorizon = 'minutes-hours' | 'hours-days' | 'days+';
export type OverallImpact = 'low' | 'moderate' | 'high';

export interface CoinMention {
  ticker: string;
  name: string;
}

export interface ContagionCoin {
  ticker: string;
  reason: string;
}

export interface NewsAnalysis {
  coins_mentioned: CoinMention[];
  event_type: EventType;
  sentiment: Sentiment;
  severity: number;
  primary_affected: string | null;
  contagion_coins: ContagionCoin[];
  predicted_direction: Direction;
  estimated_magnitude: Magnitude;
  time_horizon: TimeHorizon;
  overall_market_impact: OverallImpact;
  overall_impact_reason: string;
  likely_already_priced_in: boolean;
  confidence: number;
  reasoning: string;
}

export interface AnalyzedNewsItem extends RawNewsItem {
  analysis: NewsAnalysis;
}

export interface RawNewsItem {
  id: string;
  title: string;
  snippet: string;
  url: string;
  published_at: string;
  source: string;
}

export interface MarketContext {
  btc_price: number;
  btc_24h: number;
  eth_price: number;
  eth_24h: number;
  trend: 'bearish' | 'bullish' | 'sideways';
}

export interface NewsApiResponse {
  news: AnalyzedNewsItem[];
  market: MarketContext | null;
}
