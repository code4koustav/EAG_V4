import csv
import os
import re
import openai
import json
import shlex
import threading
import time
import urllib.request
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, ValidationError, field_validator


DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8765
MAX_REQUEST_BYTES = 100_000
LOG_PATH = Path(
    os.getenv("SNAPTRAY_LLM_LOG", Path(__file__).with_name("llm_calls.csv"))
)
OUTPUT_DIR = Path(
    os.getenv("SNAPTRAY_OUTPUT_DIR", Path(__file__).with_name("output"))
)
LOG_FIELDS = [
    "timestamp",
    "provider",
    "model",
    "latency_ms",
    "input_tokens",
    "output_tokens",
    "json_validation",
]
_log_lock = threading.Lock()


def parse_env_value(raw_value):
    """Parse a quoted .env value and discard an optional inline comment."""
    values = shlex.split(raw_value, comments=True, posix=True)
    if len(values) == 0:
        return ""
    if len(values) > 1:
        raise ValueError("Unquoted .env values cannot contain whitespace.")
    return values[0]


def load_local_env(path=".env"):
    """Load missing process variables from a simple local .env file."""
    try:
        with open(path, encoding="utf-8") as env_file:
            for raw_line in env_file:
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, value = line.split("=", 1)
                key = key.strip()
                key = key.removeprefix("export ").strip()
                if key:
                    os.environ.setdefault(key, parse_env_value(value))
    except FileNotFoundError:
        return


load_local_env()


def first_env(*names, default=""):
    """Return the first configured environment value among aliases."""
    for name in names:
        value = os.getenv(name, "").strip()
        if value:
            return value
    return default


def ollama_base_url():
    """Return an Ollama OpenAI-compatible base URL."""
    base_url = first_env(
        "OLLAMA_URL",
        "OLLAMA_BASE_URL",
        default="http://127.0.0.1:11434",
    ).rstrip("/")
    return base_url if base_url.endswith("/v1") else f"{base_url}/v1"


def archive_outdated_log():
    """Move a log written with an older column layout out of the way."""
    try:
        with open(LOG_PATH, encoding="utf-8", newline="") as log_file:
            header = next(csv.reader(log_file), None)
    except (FileNotFoundError, OSError):
        return
    if header and header != LOG_FIELDS:
        LOG_PATH.replace(LOG_PATH.with_name(f"{LOG_PATH.stem}.old{LOG_PATH.suffix}"))


def save_output(provider, model, result):
    """Write one validated summary to its own JSON file in the output folder."""
    now = datetime.now().astimezone()
    try:
        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        path = OUTPUT_DIR / f"summary_{now.strftime('%Y%m%d_%H%M%S_%f')}.json"
        payload = {
            "timestamp": now.isoformat(timespec="seconds"),
            "provider": provider,
            "model": model,
            "result": result,
        }
        path.write_text(
            json.dumps(payload, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
    except OSError as error:
        print(f"Could not save summary output: {error}", flush=True)


def log_llm_call(
    provider, model, latency_ms, input_tokens, output_tokens, json_validation=""
):
    """Append one row per LLM call to the CSV log."""
    try:
        with _log_lock:
            archive_outdated_log()
            is_new = not LOG_PATH.exists() or LOG_PATH.stat().st_size == 0
            with open(LOG_PATH, "a", newline="", encoding="utf-8") as log_file:
                writer = csv.writer(log_file)
                if is_new:
                    writer.writerow(LOG_FIELDS)
                writer.writerow([
                    datetime.now().astimezone().isoformat(timespec="seconds"),
                    provider,
                    model,
                    round(latency_ms),
                    input_tokens,
                    output_tokens,
                    json_validation,
                ])
    except OSError as error:
        print(f"Could not write LLM log: {error}", flush=True)


SYSTEM_PROMPT = (
    "Summarize the supplied screenshot text accurately and concisely. "
    "Preserve important names, numbers, dates, errors, and information. "
    "Do not invent facts that are not present. "
    "Reply with a single JSON object only, with no markdown or extra text."
)


class SnapshotSummary(BaseModel):
    """Schema every model reply must follow."""

    model_config = ConfigDict(extra="forbid")

    summary: str
    key_points: list[str]

    @field_validator("summary")
    @classmethod
    def summary_not_blank(cls, value):
        if not value.strip():
            raise ValueError("summary must not be blank")
        return value.strip()

    @field_validator("key_points")
    @classmethod
    def limit_key_points(cls, value):
        if len(value) > 8:
            raise ValueError("key_points must contain at most 8 items")
        return [item.strip() for item in value if item.strip()]


RESPONSE_FORMAT = {
    "type": "json_schema",
    "json_schema": {
        "name": "snapshot_summary",
        "strict": True,
        "schema": SnapshotSummary.model_json_schema(),
    },
}


EP_ALIASES = {"EP", "ENTERPRISE", "AZURE"}


def normalize_provider(name):
    name = (name or "").strip().upper()
    return "EP" if name in EP_ALIASES else name


def default_provider():
    return normalize_provider(
        first_env("PROVIDER", "LLM_PROVIDER", default="EP")
    )


def ollama_models():
    """List installed Ollama models, or [] when Ollama is unreachable."""
    base_url = ollama_base_url().removesuffix("/v1")
    try:
        with urllib.request.urlopen(f"{base_url}/api/tags", timeout=2) as response:
            data = json.load(response)
        return [m["name"] for m in data.get("models", []) if m.get("name")]
    except (OSError, ValueError, KeyError, TypeError):
        return []


def ep_models():
    configured = [
        name.strip()
        for name in first_env("EP_MODELS").split(",")
        if name.strip()
    ]
    single = first_env("EP_MODEL", "MODEL")
    if single and single not in configured:
        configured.insert(0, single)
    return configured


def provider_catalog():
    """Describe the providers and models a request may choose from."""
    ollama_default = first_env("OLLAMA_MODEL", "MODEL")
    ollama_list = ollama_models()
    if ollama_default and ollama_default not in ollama_list:
        ollama_list.insert(0, ollama_default)

    ep_configured = bool(first_env("EP_LLM_ENDPOINT", "LLM_ENDPOINT")) and bool(
        first_env("EP_API_KEY", "API_KEY")
    )
    ep_list = ep_models() if ep_configured else []
    return [
        {
            "id": "OLLAMA",
            "label": "Ollama (local)",
            "available": bool(ollama_list),
            "defaultModel": ollama_default or (ollama_list[0] if ollama_list else ""),
            "models": ollama_list,
        },
        {
            "id": "EP",
            "label": "Enterprise endpoint",
            "available": bool(ep_list),
            "defaultModel": ep_list[0] if ep_list else "",
            "models": ep_list,
        },
    ]


def resolve_selection(provider, model):
    """Validate a client-chosen provider/model against the configured catalog."""
    for value in (provider, model):
        if value is not None and not isinstance(value, str):
            raise ValueError("Provider and model must be strings.")
    chosen = normalize_provider(provider) or default_provider()
    entry = next((e for e in provider_catalog() if e["id"] == chosen), None)
    if not entry or not entry["available"]:
        raise ValueError(f"Provider '{chosen}' is not available.")
    chosen_model = (model or "").strip() or entry["defaultModel"]
    if chosen_model not in entry["models"]:
        raise ValueError(f"Model '{chosen_model}' is not available for {chosen}.")
    return chosen, chosen_model


def build_client(max_tokens, provider=None, model=None):
    """Return (client, provider label, model, token limit arguments)."""
    provider = normalize_provider(provider) or default_provider()


    if provider == "OLLAMA":
        model = model or first_env("OLLAMA_MODEL", "MODEL")
        if not model:
            raise RuntimeError(
                "Missing required environment variable(s): OLLAMA_MODEL"
            )
        client = openai.OpenAI(
            base_url=ollama_base_url(),
            api_key="ollama",  # required by the SDK, ignored by Ollama
        )
        return client, "OLLAMA", model, {"max_tokens": max_tokens}

    if provider == "EP":
        endpoint = first_env("EP_LLM_ENDPOINT", "LLM_ENDPOINT")
        api_key = first_env("EP_API_KEY", "API_KEY")
        model = model or first_env("EP_MODEL", "MODEL")
        missing = [
            name
            for name, value in (
                ("EP_LLM_ENDPOINT", endpoint),
                ("EP_API_KEY", api_key),
                ("EP_MODEL", model),
            )
            if not value
        ]
        if missing:
            raise RuntimeError(
                f"Missing required environment variable(s): {', '.join(missing)}"
            )
        client = openai.AzureOpenAI(
            api_version=first_env(
                "EP_API_VERSION",
                "AZURE_OPENAI_API_VERSION",
                default="2024-10-21",
            ),
            azure_endpoint=endpoint,
            api_key=api_key,
        )
        return client, "EP", model, {"max_completion_tokens": max_tokens}

    raise RuntimeError(
        f"Unsupported PROVIDER '{provider}'. Expected OLLAMA or EP."
    )


def chat_messages(prompt):
    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": prompt},
    ]


_ESCAPES = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f"}


def partial_summary(raw):
    """Return the part of the "summary" string value received so far."""
    match = re.search(r'"summary"\s*:\s*"', raw)
    if not match:
        return ""
    out = []
    i = match.end()
    while i < len(raw):
        char = raw[i]
        if char == '"':
            break
        if char != "\\":
            out.append(char)
            i += 1
            continue
        if i + 1 >= len(raw):
            break
        escaped = raw[i + 1]
        if escaped == "u":
            if i + 6 > len(raw):
                break
            try:
                out.append(chr(int(raw[i + 2:i + 6], 16)))
            except ValueError:
                pass
            i += 6
            continue
        out.append(_ESCAPES.get(escaped, escaped))
        i += 2
    return "".join(out)


def request_completion(client, model, token_args, messages, on_progress=None):
    """Run one call, streaming the summary text to on_progress; return the reply."""
    started = time.perf_counter()
    stream = client.chat.completions.create(
        model=model,
        messages=messages,
        response_format=RESPONSE_FORMAT,
        stream=True,
        stream_options={"include_usage": True},
        **token_args,
    )
    raw = ""
    usage = None
    sent = ""
    try:
        for chunk in stream:
            if getattr(chunk, "usage", None):
                usage = chunk.usage
            if not chunk.choices:
                continue
            delta = chunk.choices[0].delta.content
            if not isinstance(delta, str) or not delta:
                continue
            raw += delta
            if on_progress:
                partial = partial_summary(raw)
                if partial != sent:
                    sent = partial
                    on_progress(partial)
    finally:
        stream.close()
    return (
        raw,
        (time.perf_counter() - started) * 1000,
        getattr(usage, "prompt_tokens", ""),
        getattr(usage, "completion_tokens", ""),
    )


def call_enterprise_llm(
    prompt, max_tokens=5000, provider=None, model=None, on_progress=None
):
    """Return a schema-valid summary dict, retrying once with the validation error."""
    client, provider, model, token_args = build_client(max_tokens, provider, model)
    messages = chat_messages(prompt)
    last_error = ""

    for attempt in range(2):
        raw, latency_ms, input_tokens, output_tokens = request_completion(
            client, model, token_args, messages, on_progress
        )
        try:
            result = SnapshotSummary.model_validate_json(raw)
        except ValidationError as error:
            last_error = "; ".join(
                f"{'.'.join(str(part) for part in item['loc']) or 'reply'}: {item['msg']}"
                for item in error.errors()
            )[:500]
            log_llm_call(
                provider, model, latency_ms, input_tokens, output_tokens, "failed"
            )
            print(f"Reply failed validation (attempt {attempt + 1}): {last_error}", flush=True)
            messages = messages + [
                {"role": "assistant", "content": raw},
                {
                    "role": "user",
                    "content": (
                        f"Your reply failed JSON validation: {last_error}\n"
                        "Return only corrected JSON that matches the schema."
                    ),
                },
            ]
            continue
        log_llm_call(
            provider, model, latency_ms, input_tokens, output_tokens, "passed"
        )
        validated = result.model_dump()
        save_output(provider, model, validated)
        return validated

    raise RuntimeError(
        "The model did not return a valid structured summary after one retry."
    )


def build_summary_prompt(text, source_url="", captured_at=""):
    if not isinstance(text, str) or not text.strip():
        raise ValueError("Snapshot text is required.")

    return (
        "Create a concise summary of this webpage snapshot as JSON with the keys "
        '"summary" (string), "key_points" (array of up to 8 short strings) \n\n'
        f"Source URL: {source_url or 'Unknown'}\n"
        f"Captured at: {captured_at or 'Unknown'}\n\n"
        f"Snapshot text:\n{text.strip()}"
    )


def summarize_snapshot(
    text, source_url="", captured_at="", provider=None, model=None, on_progress=None
):
    """Build a snapshot summary prompt and return the validated summary."""
    return call_enterprise_llm(
        build_summary_prompt(text, source_url, captured_at),
        provider=provider,
        model=model,
        on_progress=on_progress,
    )


class SummaryHandler(BaseHTTPRequestHandler):
    server_version = "SnapTrayLLM/1.0"

    def _origin(self):
        origin = self.headers.get("Origin", "")
        return origin if origin.startswith("chrome-extension://") else None

    def _send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        origin = self._origin()
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        origin = self._origin()
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            if self.headers.get("Access-Control-Request-Private-Network") == "true":
                self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()

    def do_GET(self):
        if urlparse(self.path).path == "/health":
            self._send_json(200, {"ok": True})
            return
        if urlparse(self.path).path == "/config":
            catalog = [e for e in provider_catalog() if e["available"]]
            default = default_provider()
            if catalog and not any(e["id"] == default for e in catalog):
                default = catalog[0]["id"]
            self._send_json(
                200, {"ok": True, "defaultProvider": default, "providers": catalog}
            )
            return
        self._send_json(404, {"error": "Not found."})

    def _write_line(self, payload):
        self.wfile.write(json.dumps(payload).encode("utf-8") + b"\n")
        self.wfile.flush()

    def _stream_summary(self, text, source_url, captured_at, provider, model):
        """Send newline-delimited JSON events: live partial text, then the validated result."""
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        origin = self._origin()
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.end_headers()
        try:
            result = summarize_snapshot(
                text,
                source_url,
                captured_at,
                provider,
                model,
                on_progress=lambda partial: self._write_line({"partial": partial}),
            )
            self._write_line({"result": result})
            self._write_line({"done": True})
        except (BrokenPipeError, ConnectionResetError):
            pass  # the extension cancelled the request
        except Exception as error:
            print(f"Summary request failed: {error}", flush=True)
            message = (
                str(error)
                if isinstance(error, RuntimeError)
                else "The summary service could not reach the configured LLM."
            )
            try:
                self._write_line({"error": message})
            except OSError:
                pass

    def do_POST(self):
        if urlparse(self.path).path != "/summarize":
            self._send_json(404, {"error": "Not found."})
            return
        if not self._origin():
            self._send_json(
                403,
                {"error": "Summary requests must come from a Chrome extension."},
            )
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
            if content_length <= 0 or content_length > MAX_REQUEST_BYTES:
                raise ValueError("The summary request is missing or too large.")
            request = json.loads(self.rfile.read(content_length))
            if not isinstance(request, dict):
                raise ValueError("The summary request must be a JSON object.")
            text = request.get("text")
            source_url = request.get("sourceUrl", "")
            captured_at = request.get("capturedAt", "")
            provider = request.get("provider")
            model = request.get("model")
            if provider is not None or model is not None:
                provider, model = resolve_selection(provider, model)
            if request.get("stream") is True:
                build_summary_prompt(text, source_url, captured_at)
                self._stream_summary(text, source_url, captured_at, provider, model)
                return
            summary = summarize_snapshot(
                text, source_url, captured_at, provider, model
            )
            self._send_json(200, {"ok": True, "summary": summary})
        except (json.JSONDecodeError, TypeError, ValueError) as error:
            self._send_json(400, {"ok": False, "error": str(error)})
        except Exception as error:
            print(f"Summary request failed: {error}", flush=True)
            self._send_json(
                502,
                {
                    "ok": False,
                    "error": "The summary service could not reach the configured LLM.",
                },
            )

    def log_message(self, format_string, *args):
        print(f"{self.address_string()} - {format_string % args}", flush=True)


def main():
    host = os.getenv("SNAPTRAY_LLM_HOST", DEFAULT_HOST)
    port = int(os.getenv("SNAPTRAY_LLM_PORT", str(DEFAULT_PORT)))
    server = ThreadingHTTPServer((host, port), SummaryHandler)
    print(
        f"SnapTray LLM service listening on http://{host}:{port}",
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping SnapTray LLM service.", flush=True)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()