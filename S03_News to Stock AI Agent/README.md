# Youtube demo link : https://youtu.be/cspUViqpXwo

# AI News-to-Stock Intelligence Agent

An AI-powered financial research application that analyses company-related news and stock price movements using a local Large Language Model (LLM), Python tools, and structured data validation.

The application accepts natural language queries, extracts the user's research intent, retrieves financial news and historical stock prices, calculates price movements, and correlates news events with stock performance.

## 1\. Project Objective

Build an AI agent that can investigate publicly traded companies by combining financial news and historical stock market data.

For example, a user can ask:

> Analyse Reliance Industries news and stock price movements over the last 30 days. Use NSE ticker RELIANCE.NS.

The application extracts the company, stock ticker, analysis period, and requested analysis type before executing the relevant tools.

## 2\. Key Features

* **Natural Language Understanding:** Uses a locally hosted LLM through Ollama to understand user queries.
* **Structured Intent Extraction:** Uses Pydantic models to convert natural language into validated structured data.
* **Stock Market Data Retrieval:** Fetches historical stock prices using Yahoo Finance through `yfinance`.
* **Financial News Retrieval:** Retrieves company-related financial news using NewsAPI.
* **Price Movement Analysis:** Calculates daily percentage changes in stock prices.
* **News and Stock Correlation:** Associates news publication dates with same-day and subsequent trading-day price movements.
* **Local LLM Execution:** Uses Ollama to run the language model locally.

## 3\. Technology Stack

|Component|Technology|
|-|-|
|Programming language|Python|
|LLM runtime|Ollama|
|LLM integration|Ollama Python SDK|
|Structured validation|Pydantic|
|Stock market data|yfinance|
|Financial news|NewsAPI|
|Data processing|Pandas|
|Environment configuration|python-dotenv|
|Frontend (planned)|HTML, CSS, JavaScript|

## 4\. Project Structure

```text
news\_stock\_agent/
│
├── main.py
├── agent.py
├── tools.py
├── tool\_schemas.py
├── requirements.txt
├── .env
│
├── frontend/
│   ├── index.html
│   ├── style.css
│   └── script.js
│
└── logs/
    └── execution\_history.json
```

### File Responsibilities

|File|Responsibility|
|-|-|
|`main.py`|Application entry point; accepts user queries and displays results.|
|`agent.py`|Handles LLM interaction, intent extraction, and agent orchestration.|
|`tools.py`|Contains the actual implementations of data retrieval and analysis tools.|
|`tool\_schemas.py`|Defines Pydantic models for structured inputs and validation.|
|`.env`|Stores configuration and API credentials.|
|`requirements.txt`|Lists project dependencies.|
|`frontend/`|Planned web-based user interface.|
|`logs/`|Stores execution history and agent outputs.|

## 5\. Available Tools

The application currently contains four core tools.

### Tool 1: Fetch Stock History

**Function:** `fetch\_stock\_history()`

Retrieves historical stock market data, including:

* Opening price
* Highest price
* Lowest price
* Closing price
* Trading volume

**Data source:** Yahoo Finance through `yfinance`.

### Tool 2: Fetch Financial News

**Function:** `fetch\_financial\_news()`

Retrieves financial news articles for a company within a specified date range.

The retrieved information includes:

* Article title
* Description
* News source
* Publication timestamp
* Article URL

**Data source:** NewsAPI.

### Tool 3: Calculate Price Movement

**Function:** `calculate\_price\_movement()`

Processes historical stock data and calculates daily percentage changes based on consecutive trading-day closing prices.

Formula:

\[
Daily\\ Change\\ (%) =
\\frac{Current\\ Close - Previous\\ Close}
{Previous\\ Close} \\times 100
]

### Tool 4: Correlate News with Stock Movements

**Function:** `correlate\_news\_prices()`

Associates financial news articles with corresponding stock price movements.

It captures:

* News publication date
* Same-day stock price movement, when available
* Next available trading date
* Next trading day's price movement

This provides an initial event-to-price association. It does not establish that a news event caused a particular stock movement.

## 6\. Prerequisites

Before running the application, ensure that the following are installed:

1. Python 3.10 or later.
2. Ollama.
3. A locally downloaded Ollama model that supports structured output.
4. A NewsAPI API key.
5. Internet connectivity for external financial news and stock data retrieval.

## 7\. Installation and Setup

### Step 1: Clone or download the project

```bash
git clone <repository-url>
cd news\_stock\_agent
```

### Step 2: Create a virtual environment

```bash
python -m venv .venv
```

Activate the environment.

**macOS / Linux:**

```bash
source .venv/bin/activate
```

**Windows:**

```bash
.venv\\Scripts\\activate
```

### Step 3: Install dependencies

```bash
pip install -r requirements.txt
```

### Step 4: Configure Ollama

Ensure Ollama is installed and running.

Download a locally supported model:

```bash
ollama pull <your-model-name>
```

Verify the locally available models:

```bash
ollama list
```

### Step 5: Configure environment variables

Create a `.env` file in the project root.

```env
OLLAMA\_URL=http://localhost:11434
OLLAMA\_MODEL=your\_local\_model\_name
NEWS\_API\_KEY=your\_news\_api\_key
```

Replace the placeholders with your actual model name and NewsAPI key.

Do not commit `.env` or expose API credentials in source control.

## 8\. Running the Application

From the project root, execute:

```bash
python main.py
```

Enter a natural language query when prompted.

Example:

```text
Analyse Reliance Industries news and stock price
movements over the last 30 days.
Use NSE ticker RELIANCE.NS.
```

The application will extract the intent, retrieve the relevant data, calculate price movements, and perform the requested analysis where the required inputs are available.

### Web UI

```bash
python server.py
```

Open http://127.0.0.1:8000, type a query and click **Analyse**. The page streams every step the agent takes (the same output as the terminal), then shows a price chart for the requested period and the final response. Each run also writes `logs/run\_<timestamp>.log` (full transcript) and `logs/run\_<timestamp>.json` (structured result). Only one analysis can run at a time, and the server listens on localhost only.

## 9\. Current Execution Workflow

The current implementation follows a deterministic execution pipeline.

```text
User Query
    |
    v
Intent Extraction using Ollama
    |
    v
Stock Research Request
    |
    v
Fetch Stock History
    |
    v
Fetch Financial News
    |
    v
Calculate Price Movements
    |
    v
Correlate News with Stock Movements
    |
    v
Display Execution Results
```

Tool execution is currently orchestrated through predefined application logic. The autonomous LLM-driven tool-selection and iterative reasoning loop is a planned enhancement.

## 10\. Planned Enhancements

The following capabilities are planned for subsequent development:

* **LLM-driven Tool Selection:** Allow the LLM to decide which tools should be executed based on the user's query.
* **Agentic Execution Loop:** Maintain conversation history, execute selected tools, append their outputs, and send the updated history back to the LLM.
* **Pydantic Tool Validation:** Validate each tool's arguments against its corresponding input schema before execution.
* **Dynamic Tool Orchestration:** Allow the agent to select and execute multiple tools without relying on a fixed execution sequence.
* **Final Research Summary:** Generate an LLM-based explanation of relevant news and observed stock movements.
* **Execution Logging:** Persist user queries, tool calls, tool outputs, and final responses.
* **Web Frontend:** Build a simple HTML-based interface to interact with the agent.

## 11\. Important Notes

* Stock data and financial news are retrieved from external services and may be subject to availability, rate limits, and data coverage restrictions.
* NewsAPI historical article availability depends on the subscription plan.
* The application currently performs date-based news and price association, not statistical causality analysis.
* A missing or unresolved stock ticker must be handled before attempting stock history retrieval.
* This application is an experimental financial research and learning project. Its outputs should not be treated as investment recommendations.

\---

**Project:** AI News-to-Stock Intelligence Agent  
**Language:** Python  
**LLM Runtime:** Ollama  
**Architecture:** Local LLM with Python-based financial data tools

