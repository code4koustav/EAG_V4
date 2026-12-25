
import difflib
import os
import time
import requests
import yfinance as yf
import pandas as pd

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from dotenv import load_dotenv


load_dotenv()

# CA bundle for requests and yfinance (curl_cffi). Corporate proxies re-sign
# HTTPS traffic, so default to the macOS system bundle, which trusts them.
# Override with CA_BUNDLE in .env.
_SYSTEM_CA_BUNDLE = "/etc/ssl/cert.pem"

_ca_bundle = os.getenv("CA_BUNDLE") or (
    _SYSTEM_CA_BUNDLE if os.path.exists(_SYSTEM_CA_BUNDLE) else None
)

if _ca_bundle:
    for _var in ("REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE", "SSL_CERT_FILE"):
        os.environ.setdefault(_var, _ca_bundle)

# Maximum number of news articles used per request (newest first)
MAX_NEWS_ARTICLES = 10

# Exchange preferred when a company is listed on several (e.g. NSE, BSE)
PREFERRED_EXCHANGE = os.getenv("PREFERRED_EXCHANGE", "NSE").strip().upper()


# =====================================================
# TOOL 0: RESOLVE STOCK TICKER FROM COMPANY NAME
# =====================================================

def ticker_has_price_data(ticker: str) -> bool:
    """True if Yahoo Finance returns recent prices for the ticker."""

    try:
        return not yf.Ticker(ticker).history(period="5d").empty
    except Exception:
        return False


def resolve_stock_ticker(
    company_name: str,
    preferred_exchange: str | None = None
):

    try:

        if not company_name or not company_name.strip():
            raise ValueError("Company name cannot be empty.")

        exchange = (preferred_exchange or PREFERRED_EXCHANGE).strip().upper()

        equities = []

        # Yahoo's search can return nothing on a cold first request.
        for attempt in range(3):

            search = yf.Search(
                company_name,
                max_results=10,
                news_count=0,
                lists_count=0
            )

            equities = [
                quote for quote in search.quotes
                if quote.get("quoteType") == "EQUITY" and quote.get("symbol")
            ]

            if equities:
                break

            time.sleep(1)

        if not equities:
            raise ValueError(
                f"No listed equity found for '{company_name}'."
            )

        def score(quote):

            names = [
                quote.get("longname") or "",
                quote.get("shortname") or ""
            ]

            similarity = max(
                difflib.SequenceMatcher(
                    None, company_name.lower(), name.lower()
                ).ratio()
                for name in names
            )

            on_exchange = exchange in (
                str(quote.get("exchange", "")).upper(),
                str(quote.get("exchDisp", "")).upper()
            )

            return (on_exchange, similarity)

        # Preferred exchange first, then closest name; ties keep Yahoo's order.
        ranked = sorted(equities, key=score, reverse=True)

        chosen = next(
            (
                quote for quote in ranked[:3]
                if ticker_has_price_data(quote["symbol"])
            ),
            None
        )

        if chosen is None:
            raise ValueError(
                f"No candidate for '{company_name}' returned price data."
            )

        alternatives = [
            {
                "ticker": quote["symbol"],
                "name": quote.get("longname") or quote.get("shortname"),
                "exchange": quote.get("exchDisp") or quote.get("exchange")
            }
            for quote in ranked
            if quote["symbol"] != chosen["symbol"]
        ][:5]

        return {
            "status": "success",
            "company_name": company_name,
            "ticker": chosen["symbol"],
            "name": chosen.get("longname") or chosen.get("shortname"),
            "exchange": chosen.get("exchDisp") or chosen.get("exchange"),
            "preferred_exchange": exchange,
            "alternatives": alternatives
        }

    except Exception as e:

        return {
            "status": "error",
            "message": f"Ticker resolution failed: {str(e)}"
        }


# =====================================================
# TOOL 1: FETCH HISTORICAL STOCK DATA
# =====================================================

def fetch_stock_history(ticker: str, days: int = 30):

    try:

        if not ticker or ticker.upper() == "UNRESOLVED":
            raise ValueError("A valid stock ticker is required.")

        if not isinstance(days, int) or isinstance(days, bool) or not 1 <= days <= 365:
            raise ValueError("Days must be between 1 and 365.")

        end_date = date.today() + timedelta(days=1)
        start_date = date.today() - timedelta(days=days)

        stock = yf.Ticker(ticker)

        history = stock.history(
            start=start_date.isoformat(),
            end=end_date.isoformat(),
            interval="1d",
            auto_adjust=False,
            actions=False
        )

        if history.empty:
            raise ValueError(f"No stock data found for {ticker}.")

        records = []

        for timestamp, row in history.iterrows():

            records.append({

                "date": pd.Timestamp(timestamp).date().isoformat(),

                "open": round(float(row["Open"]), 2),

                "high": round(float(row["High"]), 2),

                "low": round(float(row["Low"]), 2),

                "close": round(float(row["Close"]), 2),

                "volume": int(row["Volume"])

            })

        return {
            "status": "success",
            "ticker": ticker,
            "records_returned": len(records),
            "data": records
        }

    except Exception as e:

        return {
            "status": "error",
            "message": f"Stock history retrieval failed: {str(e)}"
        }


# =====================================================
# TOOL 2: FETCH FINANCIAL NEWS
# =====================================================

def fetch_financial_news(
    company: str,
    from_date: str,
    to_date: str
):

    try:

        if not company or not company.strip():
            raise ValueError("Company name cannot be empty.")

        start = date.fromisoformat(from_date)
        end = date.fromisoformat(to_date)

        if start > end:
            raise ValueError("Invalid date range.")

        # NewsAPI's free plan only serves roughly the last 30 days
        max_lookback = int(os.getenv("NEWS_MAX_LOOKBACK_DAYS", "29"))
        earliest = date.today() - timedelta(days=max_lookback)
        note = None

        if start < earliest:
            note = (
                f"from_date {from_date} is outside the NewsAPI lookback "
                f"window; clamped to {earliest.isoformat()}."
            )
            start = earliest
            from_date = start.isoformat()

        if start > end:
            raise ValueError("Invalid date range.")

        api_key = os.getenv("NEWS_API_KEY")

        if not api_key:
            raise ValueError("NEWS_API_KEY is missing.")

        url = "https://newsapi.org/v2/everything"

        params = {

            "q": f'"{company}"',

            "from": from_date,

            "to": to_date,

            "language": "en",

            "sortBy": "publishedAt",

            "pageSize": MAX_NEWS_ARTICLES

        }

        response = requests.get(
            url,
            params=params,
            headers={"X-Api-Key": api_key},
            timeout=20
        )

        response.raise_for_status()

        result = response.json()

        if result.get("status") != "ok":
            raise ValueError(
                result.get("message", "NewsAPI request failed.")
            )

        articles = []

        for article in result.get("articles", [])[:MAX_NEWS_ARTICLES]:

            articles.append({

                "title": article.get("title"),

                "description": article.get("description"),

                "source": article.get("source", {}).get("name"),

                "published_at": article.get("publishedAt"),

                "url": article.get("url")

            })

        news_response = {

            "status": "success",

            "company": company,

            "from_date": from_date,

            "to_date": to_date,

            "total_articles": result.get("totalResults", 0),

            "returned_articles": len(articles),

            "articles": articles

        }

        if note:
            news_response["note"] = note

        return news_response

    except Exception as e:

        return {
            "status": "error",
            "message": f"Financial news retrieval failed: {str(e)}"
        }


# =====================================================
# TOOL 3: CALCULATE DAILY STOCK PRICE MOVEMENT
# =====================================================

def calculate_price_movement(stock_history: list):

    try:

        if not stock_history or len(stock_history) < 2:
            raise ValueError(
                "At least two stock records are required."
            )

        df = pd.DataFrame(stock_history)

        if not {"date", "close"}.issubset(df.columns):
            raise ValueError(
                "Stock history must contain date and close fields."
            )

        df["date"] = pd.to_datetime(
            df["date"],
            errors="raise"
        )

        df["close"] = pd.to_numeric(
            df["close"],
            errors="raise"
        )

        if df["close"].isna().any() or (df["close"] <= 0).any():
            raise ValueError("Closing prices must be positive numbers.")

        df = df.sort_values("date")

        if df["date"].duplicated().any():
            raise ValueError("Duplicate stock dates found.")

        # Previous trading day's closing price
        df["previous_close"] = df["close"].shift(1)

        # Daily percentage change
        df["daily_change_pct"] = (
            (df["close"] - df["previous_close"])
            / df["previous_close"]
        ) * 100

        df = df.dropna(subset=["daily_change_pct"])

        movements = []

        for _, row in df.iterrows():

            movements.append({

                "date": row["date"].strftime("%Y-%m-%d"),

                "close": round(float(row["close"]), 2),

                "previous_close": round(
                    float(row["previous_close"]), 2
                ),

                "daily_change_pct": round(
                    float(row["daily_change_pct"]), 2
                )

            })

        return {

            "status": "success",

            "total_records": len(movements),

            "movements": movements

        }

    except Exception as e:

        return {
            "status": "error",
            "message": f"Price movement calculation failed: {str(e)}"
        }


# =====================================================
# TOOL 4: CORRELATE NEWS WITH STOCK MOVEMENTS
# =====================================================

def correlate_news_prices(
    news_articles: list,
    stock_movements: list
):

    try:

        if not news_articles:
            raise ValueError("No news articles provided.")

        if not stock_movements:
            raise ValueError("No stock movements provided.")

        movement_map = {
            movement["date"]: movement
            for movement in stock_movements
        }

        trading_dates = sorted(movement_map.keys())

        correlations = []

        for article in news_articles:

            published_at = article.get("published_at")

            if not published_at:
                continue

            # Convert publication timestamp to Indian time
            published_time = datetime.fromisoformat(
                published_at.replace("Z", "+00:00")
            )

            if published_time.tzinfo is None:
                raise ValueError(
                    "News publication timestamp must include timezone."
                )

            news_date = published_time.astimezone(
                ZoneInfo("Asia/Kolkata")
            ).date()

            news_date_str = news_date.isoformat()

            # Find next available trading day
            next_trading_date = next(
                (
                    trading_date
                    for trading_date in trading_dates
                    if trading_date > news_date_str
                ),
                None
            )

            same_day = movement_map.get(news_date_str)

            next_day = (
                movement_map.get(next_trading_date)
                if next_trading_date else None
            )

            correlations.append({

                "news_title": article.get("title"),

                "news_source": article.get("source"),

                "news_date": news_date_str,

                "news_url": article.get("url"),

                "same_day_change_pct": (
                    same_day["daily_change_pct"]
                    if same_day else None
                ),

                "next_trading_date": next_trading_date,

                "next_day_change_pct": (
                    next_day["daily_change_pct"]
                    if next_day else None
                )

            })

        return {

            "status": "success",

            "total_correlations": len(correlations),

            "correlations": correlations

        }

    except Exception as e:

        return {
            "status": "error",
            "message": f"News-price correlation failed: {str(e)}"
        }
