
from pydantic import BaseModel, Field
from typing import Literal, Optional


# ------------------------------------------------
# 0. Ticker Lookup Tool Schema
# ------------------------------------------------

class TickerLookupInput(BaseModel):

    company_name: str = Field(
        description="Company name to find the stock ticker for"
    )

    preferred_exchange: Optional[str] = Field(
        default=None,
        description="Preferred exchange, e.g. NSE or BSE"
    )


# ------------------------------------------------
# 1. User Intent Schema
# ------------------------------------------------

class StockResearchRequest(BaseModel):

    company_name: str = Field(
        description="Name of the company to investigate"
    )

    stock_ticker: str = Field(
        description="Stock ticker symbol, e.g. TATAMOTORS.NS"
    )

    analysis_days: int = Field(
        default=30,
        ge=1,
        le=365,
        description="Number of days for historical analysis"
    )

    include_news: bool = Field(
        default=True,
        description="Whether financial news should be retrieved"
    )

    include_price_history: bool = Field(
        default=True,
        description="Whether historical stock prices should be retrieved"
    )

    analysis_type: Literal[
        "news_price_correlation",
        "price_analysis",
        "news_analysis"
    ] = Field(
        description="Type of financial analysis requested"
    )


# ------------------------------------------------
# 2. Stock History Tool Schema
# ------------------------------------------------

class StockHistoryInput(BaseModel):

    ticker: str = Field(
        description="Stock ticker symbol"
    )

    days: int = Field(
        default=30,
        ge=1,
        le=365,
        description="Number of historical days"
    )


# ------------------------------------------------
# 3. Financial News Tool Schema
# ------------------------------------------------

class FinancialNewsInput(BaseModel):

    company: str = Field(
        description="Company name to search financial news for"
    )

    from_date: str = Field(
        description="News start date in YYYY-MM-DD format"
    )

    to_date: str = Field(
        description="News end date in YYYY-MM-DD format"
    )


# ------------------------------------------------
# 4. Price Movement Tool Schema
# ------------------------------------------------

class PriceMovementInput(BaseModel):

    stock_history: list[dict] = Field(
        description="Historical stock price records"
    )


# ------------------------------------------------
# 5. News-Price Correlation Tool Schema
# ------------------------------------------------

class NewsPriceCorrelationInput(BaseModel):

    news_articles: list[dict] = Field(
        description="List of financial news articles"
    )

    stock_movements: list[dict] = Field(
        description="List of daily stock price movements"
    )
