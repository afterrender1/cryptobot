"""
Crypto Prediction Service — Binance edition
- Only coins listed on Binance (USDT pairs)
- 15-minute candles for all technical signals
- News sentiment from Next.js feed blended in
"""

import asyncio
import time
from datetime import datetime, timezone
from typing import Optional

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="Crypto Prediction Service")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["GET"], allow_headers=["*"])

_cache: dict = {"data": None, "ts": 0.0}
CACHE_TTL = 300  # 5 min

BINANCE_BASE = "https://api.binance.com/api/v3"

# Stablecoins and leveraged tokens to exclude
STABLECOINS = {"USDC", "BUSD", "TUSD", "USDP", "DAI", "FDUSD", "PYUSD",
               "USDD", "FRAX", "GUSD", "USDT", "SUSD", "USTC", "USDX"}
EXCLUDE_KEYWORDS = ["UP", "DOWN", "BULL", "BEAR", "3L", "3S", "2L", "2S"]


# ─── Indicator Calculations ──────────────────────────────────────────────────

def calc_ema(prices: list[float], period: int) -> float:
    k = 2 / (period + 1)
    ema = prices[0]
    for p in prices[1:]:
        ema = p * k + ema * (1 - k)
    return ema


def calc_rsi(closes: list[float], period: int = 14) -> Optional[float]:
    if len(closes) < period + 1:
        return None
    deltas = [closes[i] - closes[i - 1] for i in range(1, len(closes))]
    recent = deltas[-period:]
    avg_gain = sum(d for d in recent if d > 0) / period
    avg_loss = sum(abs(d) for d in recent if d < 0) / period
    if avg_loss == 0:
        return 100.0
    rs = avg_gain / avg_loss
    return round(100 - 100 / (1 + rs), 1)


def calc_macd(closes: list[float]) -> tuple[Optional[float], str]:
    """Returns (macd_value, signal_string) from 15m closes."""
    if len(closes) < 26:
        return None, "insufficient_data"
    ema12 = calc_ema(closes[-26:], 12)
    ema26 = calc_ema(closes[-26:], 26)
    macd = ema12 - ema26
    return round(macd, 6), "bullish_crossover" if macd > 0 else "bearish_crossover"


def pct_vs_ema(closes: list[float], period: int = 50) -> Optional[float]:
    if len(closes) < period:
        return None
    ema = calc_ema(closes[-period:], period)
    if ema == 0:
        return None
    return round((closes[-1] - ema) / ema * 100, 2)


def calc_volume_trend(volumes: list[float]) -> str:
    """Recent 5 candles vs prior 20 candles average volume."""
    if len(volumes) < 25:
        return "unknown"
    recent_avg = sum(volumes[-5:]) / 5
    prior_avg  = sum(volumes[-25:-5]) / 20
    if prior_avg == 0:
        return "unknown"
    ratio = recent_avg / prior_avg
    if ratio > 2.0: return "surging"
    if ratio > 1.3: return "increasing"
    if ratio < 0.6: return "declining"
    return "stable"


def candle_body_bias(opens: list[float], closes: list[float], n: int = 10) -> str:
    """Last n candles: how many closed bullish vs bearish."""
    if len(opens) < n:
        return "neutral"
    bull = sum(1 for i in range(-n, 0) if closes[i] > opens[i])
    if bull >= 7: return "bullish"
    if bull <= 3: return "bearish"
    return "neutral"


# ─── Scoring ────────────────────────────────────────────────────────────────

def rsi_score(rsi: Optional[float]) -> float:
    if rsi is None: return 50.0
    if rsi <= 20:   return 95.0
    if rsi <= 30:   return 82.0
    if rsi <= 40:   return 66.0
    if rsi <= 50:   return 55.0
    if rsi <= 60:   return 44.0
    if rsi <= 70:   return 32.0
    if rsi <= 80:   return 18.0
    return 8.0


def macd_score(signal: str) -> float:
    return 70.0 if "bullish" in signal else 30.0 if "bearish" in signal else 50.0


def ema_score(pct: Optional[float]) -> float:
    if pct is None:  return 50.0
    if pct > 5:      return 65.0
    if pct > 0:      return 57.0
    if pct > -5:     return 43.0
    if pct > -10:    return 33.0
    return 20.0


def volume_score(trend: str) -> float:
    return {"surging": 80.0, "increasing": 65.0, "stable": 50.0, "declining": 30.0}.get(trend, 50.0)


def bias_score(bias: str) -> float:
    return {"bullish": 70.0, "bearish": 30.0, "neutral": 50.0}.get(bias, 50.0)


def build_score(
    rsi: Optional[float], macd_sig: str,
    ema50_pct: Optional[float], vol_trend: str, body_bias: str,
    sentiment_score: float, news_count: int,
) -> float:
    tech = (
        rsi_score(rsi)       * 0.30 +
        macd_score(macd_sig) * 0.20 +
        ema_score(ema50_pct) * 0.20 +
        volume_score(vol_trend) * 0.15 +
        bias_score(body_bias)   * 0.15
    )
    sent_weight = 0.30 if news_count > 0 else 0.05
    return round(tech * (1 - sent_weight) + sentiment_score * sent_weight, 1)


def signal_label(score: float) -> str:
    if score >= 72: return "Strong Buy"
    if score >= 58: return "Buy"
    if score >= 45: return "Hold"
    if score >= 32: return "Caution"
    return "Avoid"


# ─── Recommendation ──────────────────────────────────────────────────────────

def build_recommendation(
    name: str, signal: str,
    rsi: Optional[float], macd_sig: str,
    ema50_pct: Optional[float], vol_trend: str, body_bias: str,
    sentiment_score: float, news_count: int,
) -> dict:
    if signal == "Strong Buy":
        verdict = "BUY NOW"
        action = (
            f"{name} is showing strong bullish confluence on the 15-minute chart. "
            + (f"RSI at {rsi} is oversold — high-probability reversal zone on this timeframe. " if rsi and rsi < 35 else "")
            + ("MACD has crossed bullish, confirming buying momentum is picking up. " if "bullish" in macd_sig else "")
            + (f"Price is {ema50_pct:.1f}% above the 15m EMA50 — short-term trend is intact. " if ema50_pct and ema50_pct > 0 else "")
            + ("Volume is surging, confirming the move has real buying pressure behind it. " if vol_trend == "surging" else "")
            + (f"News sentiment is positive ({news_count} articles). " if news_count > 0 and sentiment_score >= 65 else "")
            + "This is a valid entry on the current 15-minute timeframe."
        ).strip()
    elif signal == "Buy":
        verdict = "CONSIDER BUYING"
        action = (
            f"{name} shows a decent 15-minute setup. "
            + (f"RSI at {rsi} has room to run before hitting overbought. " if rsi and rsi < 55 else "")
            + ("MACD momentum is bullish. " if "bullish" in macd_sig else "")
            + ("Most recent candles are closing bullish — buyers dominating sellers. " if body_bias == "bullish" else "")
            + "Consider a small entry and add if it confirms. Watch for volume to increase."
        ).strip()
    elif signal == "Hold":
        verdict = "WAIT — NO EDGE"
        action = (
            f"{name} has no clear 15-minute signal right now. "
            + (f"RSI at {rsi} is neutral. " if rsi and 40 <= rsi <= 60 else "")
            + "The market is undecided — candles are mixed with no volume confirmation. "
            + "Stay out until a clearer setup prints."
        ).strip()
    elif signal == "Caution":
        verdict = "AVOID — WEAK"
        action = (
            f"{name} is showing weakness on the 15-minute chart. "
            + (f"RSI at {rsi} — still elevated with downside risk. " if rsi and rsi > 60 else "")
            + ("MACD has crossed bearish — momentum is shifting down. " if "bearish" in macd_sig else "")
            + ("Volume is declining — sellers are absorbing any bounces. " if vol_trend == "declining" else "")
            + "Do not enter. Tighten stop-loss on existing positions."
        ).strip()
    else:
        verdict = "DO NOT BUY"
        action = (
            f"{name} is bearish on the 15-minute chart. "
            + (f"RSI at {rsi} — overbought, correction is likely. " if rsi and rsi > 70 else "")
            + ("MACD confirms the bearish trend. " if "bearish" in macd_sig else "")
            + ("Most candles are closing red — sellers are in control. " if body_bias == "bearish" else "")
            + (f"Bearish news sentiment adds pressure ({news_count} articles). " if news_count > 0 and sentiment_score <= 35 else "")
            + "Wait for a full reset before considering entry."
        ).strip()

    risks = []
    if rsi and rsi > 65: risks.append(f"RSI {rsi} overbought on 15m")
    if rsi and rsi < 25: risks.append("very oversold — could flush lower before reversing")
    if vol_trend == "declining": risks.append("volume declining — move may lack conviction")
    if ema50_pct and ema50_pct < -10: risks.append(f"price {abs(ema50_pct):.0f}% below 15m EMA50")
    if news_count == 0: risks.append("no news coverage — pure technical signal")

    return {
        "verdict": verdict,
        "action": action,
        "risk_note": ("Key risks: " + "; ".join(risks) + ".") if risks else "No major red flags.",
    }


# ─── Sentiment Map ───────────────────────────────────────────────────────────

def build_sentiment_map(news_items: list) -> dict:
    SENT_SCORE = {"very_positive": 90, "positive": 70, "neutral": 50, "negative": 30, "very_negative": 10}
    acc: dict = {}

    def add(ticker: str, sentiment: str, weight: float):
        s = SENT_SCORE.get(sentiment, 50) * weight
        if ticker not in acc:
            acc[ticker] = {"total": 0.0, "weight": 0.0, "count": 0}
        acc[ticker]["total"] += s
        acc[ticker]["weight"] += weight
        acc[ticker]["count"] += 1

    for item in news_items:
        a = item.get("analysis", {})
        w = a.get("severity", 1) * a.get("confidence", 0.5)
        sent = a.get("sentiment", "neutral")
        primary = a.get("primary_affected")
        if primary: add(primary, sent, w * 1.5)
        for c in a.get("coins_mentioned", []):
            t = c.get("ticker")
            if t and t != primary: add(t, sent, w)
        for c in a.get("contagion_coins", []):
            t = c.get("ticker")
            if t: add(t, sent, w * 0.4)

    return {
        ticker: {"score": round(v["total"] / v["weight"], 1), "count": v["count"]}
        for ticker, v in acc.items() if v["weight"] > 0
    }


# ─── Main Endpoint ───────────────────────────────────────────────────────────

@app.get("/predict")
async def predict():
    if _cache["data"] and time.time() - _cache["ts"] < CACHE_TTL:
        return _cache["data"]

    async with httpx.AsyncClient(timeout=30) as client:
        # 1. All Binance 24h tickers
        resp = await client.get(f"{BINANCE_BASE}/ticker/24hr")
        resp.raise_for_status()
        all_tickers: list = resp.json()

        # Filter to USDT pairs, exclude stables + leveraged tokens
        usdt = []
        for t in all_tickers:
            sym: str = t["symbol"]
            if not sym.endswith("USDT"):
                continue
            ticker = sym[:-4]
            if ticker in STABLECOINS:
                continue
            if any(kw in ticker for kw in EXCLUDE_KEYWORDS):
                continue
            usdt.append({
                "symbol": sym,
                "ticker": ticker,
                "price": float(t["lastPrice"]),
                "change_24h": float(t["priceChangePercent"]),
                "quote_volume": float(t["quoteVolume"]),
                "count": int(t["count"]),
            })

        # Top 60 by USDT trading volume
        usdt.sort(key=lambda x: x["quote_volume"], reverse=True)
        top = usdt[:60]

        # 2. News sentiment
        sentiment_map: dict = {}
        try:
            nr = await client.get("http://localhost:3000/api/news", timeout=12.0)
            if nr.status_code == 200:
                sentiment_map = build_sentiment_map(nr.json().get("news", []))
        except Exception:
            pass

        # 3. Fetch 15m klines in parallel (semaphore to respect rate limits)
        sem = asyncio.Semaphore(20)

        async def fetch_klines(symbol: str) -> list:
            async with sem:
                try:
                    r = await client.get(
                        f"{BINANCE_BASE}/klines",
                        params={"symbol": symbol, "interval": "15m", "limit": 100},
                        timeout=10.0,
                    )
                    return r.json() if r.status_code == 200 else []
                except Exception:
                    return []

        klines_list = await asyncio.gather(*[fetch_klines(c["symbol"]) for c in top])

        # 4. Score each coin
        predictions = []
        for coin, klines in zip(top, klines_list):
            if not klines or len(klines) < 30:
                continue

            closes  = [float(k[4]) for k in klines]
            opens   = [float(k[1]) for k in klines]
            volumes = [float(k[5]) for k in klines]

            rsi       = calc_rsi(closes)
            _, macd_s = calc_macd(closes)
            ema50_pct = pct_vs_ema(closes, 50)
            vol_trend = calc_volume_trend(volumes)
            body_bias = candle_body_bias(opens, closes)

            sent = sentiment_map.get(coin["ticker"], {"score": 50.0, "count": 0})
            score = build_score(rsi, macd_s, ema50_pct, vol_trend, body_bias, sent["score"], sent["count"])
            sig   = signal_label(score)

            predictions.append({
                "rank": 0,
                "ticker": coin["ticker"],
                "name": coin["ticker"],
                "symbol": coin["symbol"],
                "price_usd": coin["price"],
                "change_24h": round(coin["change_24h"], 2),
                "volume_24h_usdt": round(coin["quote_volume"]),
                "score": score,
                "signal": sig,
                "technical": {
                    "rsi": rsi,
                    "macd": macd_s,
                    "ema50_pct": ema50_pct,
                    "volume_trend": vol_trend,
                    "candle_bias": body_bias,
                    "timeframe": "15m",
                },
                "sentiment_score": sent["score"],
                "news_count": sent["count"],
                "recommendation": build_recommendation(
                    coin["ticker"], sig, rsi, macd_s,
                    ema50_pct, vol_trend, body_bias,
                    sent["score"], sent["count"],
                ),
            })

        predictions.sort(key=lambda x: x["score"], reverse=True)
        for i, p in enumerate(predictions):
            p["rank"] = i + 1

    result = {
        "predictions": predictions,
        "top_picks": [p for p in predictions if p["signal"] in ("Strong Buy", "Buy")][:15],
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "sentiment_coverage": len(sentiment_map),
        "source": "Binance",
        "timeframe": "15m",
        "total_coins": len(predictions),
    }
    _cache["data"] = result
    _cache["ts"] = time.time()
    return result


@app.get("/health")
async def health():
    return {"status": "ok"}
