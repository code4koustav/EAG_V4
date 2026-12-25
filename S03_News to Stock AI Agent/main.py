import json
import os
import sys

from datetime import datetime
from zoneinfo import ZoneInfo

from agent import run_agent


LOG_DIR = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "logs"
)


class Tee:
    """Mirror everything printed to the terminal into a log file."""

    def __init__(self, *streams):
        self.streams = streams

    def write(self, data):
        for stream in self.streams:
            stream.write(data)
        return len(data)

    def flush(self):
        for stream in self.streams:
            stream.flush()


def save_run_json(path: str, payload: dict) -> None:

    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False, default=str)


def main():

    print("\n================================================")
    print("       AI NEWS-TO-STOCK INTELLIGENCE AGENT")
    print("================================================")

    user_prompt = input(
        "\nEnter your research query: "
    ).strip()

    if not user_prompt:
        print("\nError: Please enter a valid query.")
        return

    # One transcript (.log) and one structured result (.json) per run.

    os.makedirs(LOG_DIR, exist_ok=True)

    started_at = datetime.now(ZoneInfo("Asia/Kolkata"))
    run_id = started_at.strftime("run_%Y%m%d_%H%M%S")

    log_path = os.path.join(LOG_DIR, f"{run_id}.log")
    json_path = os.path.join(LOG_DIR, f"{run_id}.json")

    log_file = open(log_path, "w", encoding="utf-8")
    original_stdout = sys.stdout
    sys.stdout = Tee(original_stdout, log_file)

    print(f"\nRun ID : {run_id}")
    print(f"Query  : {user_prompt}")

    try:

        # Execute the agent.

        result = run_agent(user_prompt)

        save_run_json(json_path, {
            "run_id": run_id,
            "started_at": started_at.isoformat(),
            "user_prompt": user_prompt,
            **result
        })

        # ------------------------------------------
        # Display extracted intent
        # ------------------------------------------

        print("\n================================================")
        print("              EXTRACTED INTENT")
        print("================================================")

        print(
            json.dumps(
                result["intent"],
                indent=4
            )
        )

        # ------------------------------------------
        # Display tool execution summary
        # ------------------------------------------

        print("\n================================================")
        print("             TOOL EXECUTION SUMMARY")
        print("================================================")

        for tool_name in result["required_tools"]:

            tool_result = result["tool_results"].get(
                tool_name,
                {}
            )

            status = tool_result.get(
                "status",
                "not executed"
            )

            print(f"{tool_name:<35} : {status}")

        print("\nSuccessful tools:")
        print(result["successful_tools"])

        print("\nMissing tools:")
        print(result["missing_tools"])

        # ------------------------------------------
        # Display final LLM response
        # ------------------------------------------

        print("\n================================================")
        print("                 FINAL RESPONSE")
        print("================================================")

        if result["final_answer"]:

            print(result["final_answer"])

        else:

            print(
                "The agent did not produce a final response."
            )

        # ------------------------------------------
        # Overall execution status
        # ------------------------------------------

        if not result["missing_tools"]:

            print("\nAll required tools executed successfully.")

        else:

            print(
                "\nSome required tools were not executed "
                "successfully. Check the execution logs above."
            )

    except Exception as e:

        print("\n================================================")
        print("                 EXECUTION ERROR")
        print("================================================")

        print(str(e))

        save_run_json(json_path, {
            "run_id": run_id,
            "started_at": started_at.isoformat(),
            "user_prompt": user_prompt,
            "error": str(e)
        })

    finally:

        print(f"\nLogs saved:\n  {log_path}\n  {json_path}")

        sys.stdout = original_stdout
        log_file.close()


if __name__ == "__main__":
    main()