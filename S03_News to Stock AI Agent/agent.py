import os
import re
import json

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from dotenv import load_dotenv
from ollama import Client
from pydantic import BaseModel, ValidationError

from tool_schemas import (
    StockResearchRequest,
    TickerLookupInput,
    StockHistoryInput,
    FinancialNewsInput,
    PriceMovementInput,
    NewsPriceCorrelationInput
)

from tools import (
    resolve_stock_ticker,
    ticker_has_price_data,
    fetch_stock_history,
    fetch_financial_news,
    calculate_price_movement,
    correlate_news_prices
)


# =====================================================
# CONFIGURATION
# =====================================================

load_dotenv()

OLLAMA_URL = os.getenv("OLLAMA_URL")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL")

if not OLLAMA_URL:
    raise ValueError("OLLAMA_URL is missing from .env")

if not OLLAMA_MODEL:
    raise ValueError("OLLAMA_MODEL is missing from .env")

client = Client(host=OLLAMA_URL)

MAX_ITERATIONS = 12


# =====================================================
# STEP 1: INTENT EXTRACTION
# =====================================================

def extract_user_intent(user_prompt: str) -> StockResearchRequest:

    system_prompt = """
    You are an intent extraction agent for a financial
    news and stock intelligence application.

    Extract the user's research requirements.

    Rules:

    1. Extract company name.
    2. Extract stock ticker.
    3. If ticker is uncertain, use UNRESOLVED.
    4. Default analysis period to 30 days.
    5. Include news by default.
    6. Include price history by default.
    7. Identify the appropriate analysis type.

    Analysis types:

    - news_price_correlation
    - price_analysis
    - news_analysis

    Return only structured data matching the schema.
    """

    response = client.chat(
        model=OLLAMA_MODEL,
        messages=[
            {
                "role": "system",
                "content": system_prompt
            },
            {
                "role": "user",
                "content": user_prompt
            }
        ],
        format=StockResearchRequest.model_json_schema(),
        options={"temperature": 0}
    )

    content = response.message.content

    if not content:
        raise ValueError("Ollama returned empty intent output.")

    return StockResearchRequest.model_validate_json(content)


# =====================================================
# STEP 2: BUILD OLLAMA TOOL DEFINITIONS FROM PYDANTIC
# =====================================================

def create_tool_schema(
    tool_name: str,
    description: str,
    pydantic_model: type[BaseModel],
    hidden_fields: tuple[str, ...] = ()
):

    schema = pydantic_model.model_json_schema()

    # Keep the JSON Schema fields needed for tool parameters.
    parameters = {
        key: schema[key]
        for key in ("type", "properties", "required")
        if key in schema
    }

    # Large data fields are injected by the agent, so the LLM never has to
    # re-type them as tool arguments.
    parameters["properties"] = {
        name: prop
        for name, prop in parameters.get("properties", {}).items()
        if name not in hidden_fields
    }

    parameters["required"] = [
        name
        for name in parameters.get("required", [])
        if name not in hidden_fields
    ]

    return {
        "type": "function",
        "function": {
            "name": tool_name,
            "description": description,
            "parameters": parameters
        }
    }


# =====================================================
# STEP 3: TOOL REGISTRY
# =====================================================

TOOL_REGISTRY = {

    # Run by the agent in code (not chosen by the LLM) for reliable tickers.
    "resolve_stock_ticker": {
        "schema": TickerLookupInput,
        "function": resolve_stock_ticker,
        "description": "Resolve a company name to a validated stock ticker.",
        "visible_to_llm": False
    },

    "fetch_stock_history": {
        "schema": StockHistoryInput,
        "function": fetch_stock_history,
        "description": "Fetch historical stock prices."
    },

    "fetch_financial_news": {
        "schema": FinancialNewsInput,
        "function": fetch_financial_news,
        "description": "Fetch financial news for a company."
    },

    "calculate_price_movement": {
        "schema": PriceMovementInput,
        "function": calculate_price_movement,
        "description": (
            "Calculate daily stock price movements from the stock history "
            "already fetched. Takes no arguments; data is supplied "
            "automatically."
        )
    },

    "correlate_news_prices": {
        "schema": NewsPriceCorrelationInput,
        "function": correlate_news_prices,
        "description": (
            "Correlate the fetched news with the calculated price movements. "
            "Takes no arguments; data is supplied automatically."
        )
    }
}


# Tool inputs that hold large datasets and are filled from stored results.
# tool name -> {tool argument: key in the agent's data store}
AUTO_INPUTS = {
    "calculate_price_movement": {"stock_history": "stock_history"},
    "correlate_news_prices": {
        "news_articles": "news_articles",
        "stock_movements": "stock_movements"
    }
}

# Which result field of each tool is stored for later tools.
RESULT_STORE = {
    "fetch_stock_history": ("data", "stock_history"),
    "fetch_financial_news": ("articles", "news_articles"),
    "calculate_price_movement": ("movements", "stock_movements")
}


# Generate tool definitions using the corresponding Pydantic schemas.

OLLAMA_TOOLS = [

    create_tool_schema(
        tool_name=name,
        description=details["description"],
        pydantic_model=details["schema"],
        hidden_fields=tuple(AUTO_INPUTS.get(name, {}))
    )

    for name, details in TOOL_REGISTRY.items()
    if details.get("visible_to_llm", True)

]


# =====================================================
# COMPACT TOOL OUTPUT FOR THE LLM
# =====================================================

def compact_for_llm(tool_name: str, result: dict) -> dict:

    if result.get("status") != "success":
        return result

    if tool_name == "fetch_stock_history":

        rows = result["data"]
        closes = [row["close"] for row in rows]

        return {
            "status": "success",
            "ticker": result["ticker"],
            "records_returned": len(rows),
            "first": {"date": rows[0]["date"], "close": rows[0]["close"]},
            "last": {"date": rows[-1]["date"], "close": rows[-1]["close"]},
            "highest_close": max(closes),
            "lowest_close": min(closes),
            "note": "Full data stored by the agent for later tools."
        }

    if tool_name == "fetch_financial_news":

        compact = {
            key: result[key]
            for key in (
                "status", "company", "total_articles",
                "returned_articles", "note"
            )
            if key in result
        }

        compact["articles"] = [
            {
                "title": article.get("title"),
                "source": article.get("source"),
                "published_at": article.get("published_at")
            }
            for article in result["articles"]
        ]

        compact["note_to_agent"] = (
            "Only the latest articles are used (limit applied by the agent); "
            "the full list is stored for later tools."
        )

        return compact

    if tool_name == "calculate_price_movement":

        movements = result["movements"]

        largest = sorted(
            movements,
            key=lambda m: abs(m["daily_change_pct"]),
            reverse=True
        )[:5]

        return {
            "status": "success",
            "total_records": len(movements),
            "largest_moves": largest,
            "note": "Full data stored by the agent for later tools."
        }

    if tool_name == "correlate_news_prices":

        rows = result["correlations"]

        return {
            "status": "success",
            "total_correlations": len(rows),
            "correlations": [
                {
                    "news_title": row["news_title"],
                    "news_date": row["news_date"],
                    "same_day_change_pct": row["same_day_change_pct"],
                    "next_trading_date": row["next_trading_date"],
                    "next_day_change_pct": row["next_day_change_pct"]
                }
                for row in rows[:20]
            ]
        }

    return result


# =====================================================
# FALLBACK PARSER FOR TEXT-FORMAT TOOL CALLS
# =====================================================

_FUNCTION_RE = re.compile(
    r"<function=([\w\-]+)>(.*?)</function>", re.DOTALL
)

_PARAMETER_RE = re.compile(
    r"<parameter=([\w\-]+)>\s*(.*?)\s*</parameter>", re.DOTALL
)


def parse_text_tool_calls(content: str) -> list[tuple[str, dict]]:

    calls = []

    for name, body in _FUNCTION_RE.findall(content):

        if (
            name not in TOOL_REGISTRY
            or not TOOL_REGISTRY[name].get("visible_to_llm", True)
        ):
            continue

        arguments = {
            key: value.strip()
            for key, value in _PARAMETER_RE.findall(body)
        }

        calls.append((name, arguments))

    return calls


# =====================================================
# STEP 4: REQUIRED TOOLS BASED ON ANALYSIS TYPE
# =====================================================

def get_required_tools(intent: StockResearchRequest):

    if intent.analysis_type == "news_price_correlation":

        return [
            "fetch_stock_history",
            "fetch_financial_news",
            "calculate_price_movement",
            "correlate_news_prices"
        ]

    elif intent.analysis_type == "price_analysis":

        return [
            "fetch_stock_history",
            "calculate_price_movement"
        ]

    elif intent.analysis_type == "news_analysis":

        return [
            "fetch_financial_news"
        ]

    return []


# =====================================================
# STEP 5: EXECUTE TOOL WITH PYDANTIC VALIDATION
# =====================================================

def execute_tool(
    tool_name: str,
    arguments: dict
):

    if tool_name not in TOOL_REGISTRY:

        return {
            "status": "error",
            "message": f"Unknown tool: {tool_name}"
        }

    tool_details = TOOL_REGISTRY[tool_name]

    schema = tool_details["schema"]
    function = tool_details["function"]

    try:

        # Validate LLM-generated arguments.

        validated_input = schema.model_validate(arguments)

        print("\n[SCHEMA VALIDATION] Successful")
        print(f"Tool: {tool_name}")
        print(f"Schema: {schema.__name__}")

        # Execute the actual Python tool.

        result = function(**validated_input.model_dump())

        return result

    except ValidationError as e:

        return {
            "status": "error",
            "message": "Pydantic validation failed.",
            "details": e.errors()
        }

    except Exception as e:

        return {
            "status": "error",
            "message": str(e)
        }


# =====================================================
# STEP 5b: ENSURE A VALID STOCK TICKER
# =====================================================

def ensure_valid_ticker(intent: StockResearchRequest, user_prompt: str):
    """Trust only tickers the user typed; otherwise resolve by company name."""

    ticker = intent.stock_ticker.strip()

    print("\n[TICKER] Verifying stock ticker...")

    unresolved = ticker.upper() == "UNRESOLVED"

    typed_by_user = (
        not unresolved
        and re.search(
            rf"(?<![A-Za-z0-9.]){re.escape(ticker)}(?![A-Za-z0-9])",
            user_prompt,
            re.IGNORECASE
        ) is not None
    )

    if typed_by_user and ticker_has_price_data(ticker):

        print(f"[TICKER] '{ticker}' (from your query) confirmed with Yahoo Finance.")

        return intent, {
            "source": "user_query",
            "ticker": ticker,
            "validated": True
        }

    if unresolved:
        reason = "no ticker was extracted"
    elif typed_by_user:
        reason = f"'{ticker}' from your query returned no price data"
    else:
        reason = f"'{ticker}' was guessed by the LLM, not given in your query"

    print(
        f"[TICKER] {reason}; looking up "
        f"'{intent.company_name}' on Yahoo Finance..."
    )

    result = execute_tool(
        "resolve_stock_ticker",
        {"company_name": intent.company_name}
    )

    if result.get("status") != "success":

        print(f"[TICKER] Lookup failed: {result.get('message')}")

        # Fall back to the LLM's ticker only if it really has price data.
        if not unresolved and ticker_has_price_data(ticker):

            print(f"[TICKER] Falling back to LLM-extracted '{ticker}'.")

            return intent, {
                "source": "llm_guess",
                "ticker": ticker,
                "validated": True,
                "message": result.get("message")
            }

        return (
            intent.model_copy(update={"stock_ticker": "UNRESOLVED"}),
            {
                "source": "lookup",
                "ticker": "UNRESOLVED",
                "validated": False,
                "message": result.get("message")
            }
        )

    print(
        f"[TICKER] Resolved '{intent.company_name}' -> {result['ticker']} "
        f"({result['name']}, {result['exchange']})"
    )

    if result["alternatives"]:

        print(
            "[TICKER] Other candidates: "
            + ", ".join(
                f"{alt['ticker']} ({alt['exchange']})"
                for alt in result["alternatives"]
            )
        )

    return (
        intent.model_copy(update={"stock_ticker": result["ticker"]}),
        {
            "source": "lookup",
            "ticker": result["ticker"],
            "validated": True,
            "name": result["name"],
            "exchange": result["exchange"],
            "alternatives": result["alternatives"]
        }
    )

# =====================================================
# STEP 6: AGENT EXECUTION LOOP
# =====================================================

def run_agent(user_prompt: str):

    if not user_prompt or not user_prompt.strip():
        raise ValueError("User prompt cannot be empty.")

    # -------------------------------------------------
    # 6.1 Extract user intent
    # -------------------------------------------------

    print("\n[STEP 1] Extracting user intent...")

    intent = extract_user_intent(user_prompt)

    print("\nExtracted Intent:")
    print(intent.model_dump_json(indent=4))

    required_tools = get_required_tools(intent)

    # -------------------------------------------------
    # 6.1b Resolve and validate the stock ticker
    # -------------------------------------------------

    ticker_resolution = None

    if "fetch_stock_history" in required_tools:

        intent, ticker_resolution = ensure_valid_ticker(intent, user_prompt)
    # Calculate exact financial news date range.

    today = datetime.now(
        ZoneInfo("Asia/Kolkata")
    ).date()

    from_date = (
        today - timedelta(days=intent.analysis_days)
    ).isoformat()

    # News is limited to completed days, so the range ends yesterday.
    to_date = (today - timedelta(days=1)).isoformat()

    # -------------------------------------------------
    # 6.2 Prepare conversation history
    # -------------------------------------------------

    system_prompt = f"""
    You are an AI financial research agent.

    Your job is to investigate a company using the
    available financial data tools.

    USER INTENT:
    {intent.model_dump_json()}

    FINANCIAL NEWS DATE RANGE:
    From: {from_date}
    To: {to_date}

    REQUIRED TOOLS:
    {json.dumps(required_tools)}

    IMPORTANT EXECUTION RULES:

    1. You must use the available tools.
    2. For news_price_correlation, successfully execute
       all four required tools.
    3. For price_analysis, execute stock history and
       price movement tools.
    4. For news_analysis, execute the news tool.
    5. Use the extracted company name and ticker.
    6. Use the extracted analysis period.
    7. Use the exact news date range supplied above.
    8. Do not invent stock prices or news articles.
    9. Do not call calculate_price_movement until
       stock history is available.
    10. Do not call correlate_news_prices until both
        news articles and stock movements are available.
    11. calculate_price_movement and correlate_news_prices
        take no arguments. The agent supplies the stored data
        automatically, so call them with empty arguments.
    12. Tool arguments must match their schemas.
    13. Once all required tools have succeeded, provide
        a final research summary based only on tool results.
        State that news-price association is date-based and
        does not prove causation, and is not investment advice.
    14. Before each tool call, briefly state your reasoning.

    You are operating in an iterative tool-calling loop.
    Continue calling tools until the required work is
    completed. Do not provide the final answer prematurely.
    """

    messages = [

        {
            "role": "system",
            "content": system_prompt
        },

        {
            "role": "user",
            "content": user_prompt
        }

    ]

    # -------------------------------------------------
    # 6.3 Track execution
    # -------------------------------------------------

    tool_results = {}
    tool_call_log = {}
    data_store = {}

    final_answer = ""

    # -------------------------------------------------
    # 6.4 LLM tool-calling loop
    # -------------------------------------------------

    print("\n[STEP 2] Starting LLM tool-calling loop...")

    for iteration in range(MAX_ITERATIONS):

        print(f"\n========== AGENT ITERATION {iteration + 1} ==========")

        response = client.chat(

            model=OLLAMA_MODEL,

            messages=messages,

            tools=OLLAMA_TOOLS,

            options={"temperature": 0, "num_ctx": 16384}

        )

        # Append assistant message to complete history.

        messages.append(response.message)

        thinking = getattr(response.message, "thinking", None)

        if thinking:
            print(f"\n[THINKING] {thinking}")

        tool_calls = [
            (call.function.name, dict(call.function.arguments or {}))
            for call in (response.message.tool_calls or [])
        ]

        # qwen3-coder sometimes writes the call as plain text after prose.

        if not tool_calls and response.message.content:

            tool_calls = parse_text_tool_calls(response.message.content)

        if tool_calls and response.message.content:

            prose = response.message.content.split("<function=")[0]
            prose = prose.replace("<tool_call>", "").strip()

            if prose:
                print(f"\n[REASONING] {prose}")

        # -------------------------------------------------
        # Check whether the LLM wants to call tools
        # -------------------------------------------------

        if not tool_calls:

            successful_tools = [

                name for name in required_tools

                if tool_results.get(name, {}).get("status") == "success"

            ]

            missing_tools = [

                name for name in required_tools

                if name not in successful_tools

            ]

            # Ask the LLM to continue if required tools
            # have not completed successfully.

            if missing_tools:

                print("\n[AGENT] Required tools are still missing:")
                print(missing_tools)

                # Drop the empty reply so it does not pollute the history.
                if not response.message.content:
                    messages.pop()

                next_tool = missing_tools[0]

                messages.append({

                    "role": "user",

                    "content": (
                        "You have not successfully executed all required tools. "
                        "Still required: "
                        f"{json.dumps(missing_tools)}. "
                        f"Call the tool '{next_tool}' now."
                    )

                })

                continue

            final_answer = response.message.content or ""

            print("\n[AGENT] Final response received.")

            break

        # -------------------------------------------------
        # Execute each requested tool
        # -------------------------------------------------

        for tool_name, arguments in tool_calls:

            print("\n--------------------------------------")
            print(f"[TOOL CALL] {tool_name}")
            print("--------------------------------------")

            # Inject stored datasets so the LLM does not re-type them.

            # Always use the validated ticker and requested period,
            # never the LLM's own values.

            if tool_name == "fetch_stock_history":
                arguments["ticker"] = intent.stock_ticker
                arguments["days"] = intent.analysis_days

            missing_inputs = []

            for arg_name, store_key in AUTO_INPUTS.get(tool_name, {}).items():

                if store_key in data_store:
                    arguments[arg_name] = data_store[store_key]
                else:
                    missing_inputs.append(store_key)

            print(
                "Arguments:",
                {
                    key: (
                        f"<{len(value)} records>"
                        if isinstance(value, list) else value
                    )
                    for key, value in arguments.items()
                }
            )

            # Avoid unnecessarily repeating successful tools.

            if (
                tool_name in tool_results
                and tool_results[tool_name].get("status") == "success"
            ):

                result = tool_results[tool_name]

                print("[TOOL] Returning previously successful result.")

            elif missing_inputs:

                result = {
                    "status": "error",
                    "message": (
                        "Missing prerequisite data: "
                        f"{missing_inputs}. Run the tools that produce it first."
                    )
                }

            else:

                # Validate and execute the requested tool.

                result = execute_tool(
                    tool_name=tool_name,
                    arguments=arguments
                )

                if tool_name in TOOL_REGISTRY:

                    tool_call_log.setdefault(tool_name, 0)

                    tool_call_log[tool_name] += 1

                tool_results[tool_name] = result

                if (
                    result.get("status") == "success"
                    and tool_name in RESULT_STORE
                ):

                    field, store_key = RESULT_STORE[tool_name]
                    data_store[store_key] = result[field]

            print("\n[TOOL RESULT]")
            print(
                json.dumps(
                    {
                        "status": result.get("status"),
                        "message": result.get("message"),
                        "record_count": (
                            result.get("records_returned")
                            or result.get("returned_articles")
                            or result.get("total_records")
                            or result.get("total_correlations")
                        )
                    },
                    indent=4,
                    default=str
                )
            )

            # -------------------------------------------------
            # Add compact tool output to conversation history
            # -------------------------------------------------

            messages.append({

                "role": "tool",

                "tool_name": tool_name,

                "content": json.dumps(
                    compact_for_llm(tool_name, result),
                    ensure_ascii=False,
                    default=str
                )

            })

    # =====================================================
    # STEP 7: EXECUTION SUMMARY
    # =====================================================

    successful_tools = [

        name for name in required_tools

        if tool_results.get(name, {}).get("status") == "success"

    ]

    missing_tools = [

        name for name in required_tools

        if name not in successful_tools

    ]

    # If the loop ended without a summary, ask for one without tools.

    if not final_answer and tool_results:

        print("\n[AGENT] Requesting final summary...")

        messages.append({

            "role": "user",

            "content": (
                "Stop calling tools. Write the final research summary now "
                "using only the tool results above. Mention any tool that "
                "failed or was not executed. News-price association is "
                "date-based, does not prove causation, and is not "
                "investment advice."
            )

        })

        summary_response = client.chat(

            model=OLLAMA_MODEL,

            messages=messages,

            options={"temperature": 0, "num_ctx": 16384}

        )

        final_answer = summary_response.message.content or ""

    return {

        "intent": intent.model_dump(),

        "ticker_resolution": ticker_resolution,

        "required_tools": required_tools,

        "successful_tools": successful_tools,

        "missing_tools": missing_tools,

        "tool_results": tool_results,

        "tool_call_log": tool_call_log,

        "final_answer": final_answer

    }