import json
import os
import queue
import sys
import threading

from datetime import datetime
from zoneinfo import ZoneInfo

from flask import Flask, Response, jsonify, request

from agent import run_agent
from main import LOG_DIR, Tee, save_run_json


FRONTEND_DIR = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "frontend"
)

MAX_PROMPT_LENGTH = 1000

app = Flask(__name__, static_folder=FRONTEND_DIR, static_url_path="")

# The agent prints its steps to stdout, which is redirected per run,
# so only one run can be active at a time.
RUN_LOCK = threading.Lock()


class QueueWriter:
    """File-like object that turns printed lines into stream events."""

    def __init__(self, events: queue.Queue):
        self.events = events
        self.buffer = ""

    def write(self, data):
        self.buffer += data

        while "\n" in self.buffer:
            line, self.buffer = self.buffer.split("\n", 1)
            self.events.put({"type": "log", "text": line})

        return len(data)

    def flush(self):
        pass

    def close(self):
        if self.buffer:
            self.events.put({"type": "log", "text": self.buffer})
            self.buffer = ""


def build_response_payload(run_id: str, result: dict) -> dict:
    """Pick what the UI needs: answer, intent and chart data."""

    tool_results = result["tool_results"]

    history = tool_results.get("fetch_stock_history", {})
    movements = tool_results.get("calculate_price_movement", {})
    correlations = tool_results.get("correlate_news_prices", {})

    chart = None

    if history.get("status") == "success":

        change_by_date = {
            m["date"]: m["daily_change_pct"]
            for m in movements.get("movements", [])
        }

        chart = {
            "ticker": history["ticker"],
            "days": result["intent"]["analysis_days"],
            "prices": [
                {
                    "date": row["date"],
                    "open": row["open"],
                    "high": row["high"],
                    "low": row["low"],
                    "close": row["close"],
                    "volume": row["volume"],
                    "change_pct": change_by_date.get(row["date"])
                }
                for row in history["data"]
            ],
            "news": [
                {
                    "date": item["news_date"],
                    "title": item["news_title"],
                    "source": item.get("news_source"),
                    "url": item.get("news_url"),
                    "same_day_change_pct": item["same_day_change_pct"],
                    "next_day_change_pct": item["next_day_change_pct"]
                }
                for item in correlations.get("correlations", [])
            ]
        }

    return {
        "run_id": run_id,
        "intent": result["intent"],
        "ticker_resolution": result.get("ticker_resolution"),
        "successful_tools": result["successful_tools"],
        "missing_tools": result["missing_tools"],
        "final_answer": result["final_answer"],
        "chart": chart
    }


def run_job(user_prompt: str, events: queue.Queue) -> None:

    started_at = datetime.now(ZoneInfo("Asia/Kolkata"))
    run_id = started_at.strftime("run_%Y%m%d_%H%M%S")

    os.makedirs(LOG_DIR, exist_ok=True)

    log_path = os.path.join(LOG_DIR, f"{run_id}.log")
    json_path = os.path.join(LOG_DIR, f"{run_id}.json")

    log_file = open(log_path, "w", encoding="utf-8")
    writer = QueueWriter(events)

    original_stdout = sys.stdout
    sys.stdout = Tee(writer, log_file)

    try:

        print(f"Run ID : {run_id}")
        print(f"Query  : {user_prompt}")

        result = run_agent(user_prompt)

        save_run_json(json_path, {
            "run_id": run_id,
            "started_at": started_at.isoformat(),
            "user_prompt": user_prompt,
            **result
        })

        print(f"\nLogs saved:\n  {log_path}\n  {json_path}")

        events.put({
            "type": "result",
            "data": build_response_payload(run_id, result)
        })

    except Exception as e:

        print(f"\nEXECUTION ERROR: {e}")

        save_run_json(json_path, {
            "run_id": run_id,
            "started_at": started_at.isoformat(),
            "user_prompt": user_prompt,
            "error": str(e)
        })

        events.put({"type": "error", "message": str(e)})

    finally:

        sys.stdout = original_stdout
        writer.close()
        log_file.close()

        events.put(None)
        RUN_LOCK.release()


@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.post("/api/run")
def api_run():

    body = request.get_json(silent=True) or {}
    user_prompt = str(body.get("prompt", "")).strip()

    if not user_prompt:
        return jsonify(error="Please enter a research query."), 400

    if len(user_prompt) > MAX_PROMPT_LENGTH:
        return jsonify(
            error=f"Query is too long (max {MAX_PROMPT_LENGTH} characters)."
        ), 400

    if not RUN_LOCK.acquire(blocking=False):
        return jsonify(
            error="Another analysis is already running. Please wait."
        ), 409

    events = queue.Queue()

    threading.Thread(
        target=run_job,
        args=(user_prompt, events),
        daemon=True
    ).start()

    def stream():

        while True:

            event = events.get()

            if event is None:
                break

            yield json.dumps(event, default=str) + "\n"

    return Response(
        stream(),
        mimetype="application/x-ndjson",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    )


if __name__ == "__main__":

    port = int(os.getenv("PORT", "8000"))

    print(f"Open http://127.0.0.1:{port} in your browser")

    # Bound to localhost only: the app has no authentication.
    app.run(host="127.0.0.1", port=port, debug=False, threaded=True)
