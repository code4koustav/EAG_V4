# SnapTray — Smart Visual Clipboard

SnapTray is a local-only Chrome Manifest V3 extension for capturing rectangular, circular, or freeform regions of a webpage. It keeps transparent PNG captures and their source URL, timestamp, and selection shape in IndexedDB on this browser. The supplied `logo.png` is used as the extension and interface logo.

## Install in Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select this project folder.
4. Pin SnapTray from the extensions menu if it is not already visible.

Chrome 116 or newer is required. No build step, package installation, account, or network service is required to use the extension; its English OCR engine and language data are included.

## Use and test

1. Open a regular HTTP or HTTPS webpage, click the SnapTray toolbar icon, choose Rectangle, Circle, or Freeform, then click **Start snipping**.
2. Drag a region. For Circle, start at the circle center and drag to set its radius. Press **Escape** or click **Cancel** to exit without saving.
3. Click **Capture**. The cropped PNG is saved with the page URL and capture time; Circle and Freeform keep transparency outside the selected shape. After selecting an area, click **AI Summary** to save the snapshot and summarize its extracted text immediately.
4. Alternatively, click **Extract text** after selecting a region. This saves the snippet and shows extracted English text on the current webpage without opening the tray. Click **Copy text**, select another region, or click **Done** to close the overlay.
5. Click **Open tray** to browse saved cards. Open a card for its full source URL, **Copy image**, **Extract text**, **AI Summary**, or **Delete**. Extracted text appears in the preview with a **Copy text** button.
6. Reload the tray or restart Chrome and confirm saved snippets remain. Try the extension on a `chrome://` page to see the unsupported-page message.

## Offline text extraction

OCR uses bundled Tesseract.js and English language data entirely within the extension. Images and text are never sent to an external service, including on the first extraction. Recognition may take several seconds and works best with clear, upright, printed English text. Blank images report that no text was found; failures are shown beside the extraction controls and can be retried. Only images are saved: extracted text is displayed for copying and is not stored.

Copying text on a webpage can be restricted by its clipboard policy, particularly on HTTP pages. If copying is unavailable, select the extracted text and copy it manually, or extract it again from the tray.

## LLM snapshot summaries

**AI Summary** first extracts text from the selected snapshot locally, then sends that text and its source metadata to the configured enterprise or local Ollama model through `llm_call.py`. The image itself is not sent to the model.

Install the Python dependency and configure the server environment:

```bash
python -m pip install openai
python llm_call.py
```

Create a `.env` file beside `llm_call.py`. The script loads it automatically and shell environment variables take precedence. Select one provider and configure it:

```dotenv
# Local Ollama
PROVIDER="OLLAMA"
OLLAMA_URL="http://127.0.0.1:11434"
OLLAMA_MODEL="qwen3-coder:30b"
```

```dotenv
# Enterprise endpoint
PROVIDER="EP"
EP_LLM_ENDPOINT="https://your-enterprise-endpoint.example/"
EP_API_KEY="replace-me"
EP_MODEL="your-model-name"
EP_API_VERSION="2024-10-21"
```

Ollama model names are read directly from `OLLAMA_MODEL`, so switching among installed coding, summarization, or vision-capable models requires only changing that value. The service remains generic; a given model still only receives the capabilities represented in the request. The current summary request sends OCR text, not image pixels.

The service accepts requests only from Chrome extension pages and keeps provider credentials in the Python process rather than the extension. Do not run `py_compile` or import `llm_call.py` while the project is loaded as an unpacked extension, because Python may create a `__pycache__` directory whose underscore-prefixed name Chrome reserves. If that happens, delete the directory and reload the extension. Use `SNAPTRAY_LLM_PORT` to change the server port; the extension endpoint must be updated to match.

### LLM call log

Successful summary calls are appended to `llm_calls.csv` with provider, model, latency, token usage, and JSON validation status:

| Timestamp | Provider | Model | Latency (ms) | Input tokens | Output tokens | JSON validation |
| --- | --- | --- | ---: | ---: | ---: | --- |
| 2026-12-17T13:53:26+05:30 | OLLAMA | gemma3:27b | 25439 | 758 | 276 | passed |
| 2026-12-17T13:53:50+05:30 | OLLAMA | qwen3-coder:30b | 15640 | 754 | 281 | passed |
| 2026-12-17T13:53:59+05:30 | EP | gpt-5.6-terra | 3023 | 778 | 228 | passed |
| 2026-12-17T13:55:28+05:30 | OLLAMA | gemma3:27b | 11911 | 142 | 71 | passed |
| 2026-12-17T13:55:30+05:30 | EP | gpt-5.6-terra | 1356 | 196 | 67 | passed |
| 2026-12-17T13:56:11+05:30 | OLLAMA | gemma3:27b | 15681 | 532 | 249 | passed |
| 2026-12-17T13:56:29+05:30 | OLLAMA | qwen3-coder:30b | 15827 | 537 | 313 | passed |
| 2026-12-17T13:56:35+05:30 | EP | gpt-5.6-terra | 2852 | 564 | 256 | passed |
| 2026-12-17T14:06:05+05:30 | OLLAMA | gemma3:27b | 20465 | 395 | 200 | passed |
| 2026-12-17T14:06:21+05:30 | OLLAMA | qwen3-coder:30b | 14925 | 390 | 248 | passed |
| 2026-12-17T14:06:33+05:30 | EP | gpt-5.6-terra | 3077 | 426 | 194 | passed |
| 2026-12-17T14:18:20+05:30 | OLLAMA | gemma3:27b | 21973 | 409 | 224 | passed |
| 2026-12-18T13:35:38+05:30 | OLLAMA | gemma3:27b | 26121 | 394 | 198 | passed |
| 2026-12-18T13:35:57+05:30 | OLLAMA | qwen3-coder:30b | 9589 | 379 | 252 | passed |
| 2026-12-18T13:36:05+05:30 | EP | gpt-5.6-terra | 2797 | 421 | 198 | passed |
| 2026-12-18T13:38:03+05:30 | OLLAMA | gemma3:27b | 19321 | 370 | 186 | passed |
| 2026-12-18T13:40:37+05:30 | OLLAMA | gemma3:27b | 10861 | 408 | 154 | passed |
| 2026-12-18T13:40:55+05:30 | OLLAMA | qwen3-coder:30b | 9332 | 405 | 256 | passed |
| 2026-12-18T13:41:10+05:30 | EP | gpt-5.6-terra | 2775 | 435 | 197 | passed |

### Sample summary output

Each validated response is also saved as an individual JSON file in `output/`. For example, `output/summary_20261218_134110_233819.json` contains:

```json
{
  "timestamp": "2026-12-18T13:41:10+05:30",
  "provider": "EP",
  "model": "gpt-5.6-terra",
  "result": {
    "summary": "The paper proposes the Transformer, an attention-only neural architecture for sequence transduction. On two machine translation benchmarks, it outperforms prior models while training more efficiently, reaching 28.4 BLEU for WMT 2014 English-to-German and 41.0 BLEU for English-to-French.",
    "key_points": [
      "Introduces the Transformer, a sequence transduction architecture based entirely on attention mechanisms.",
      "Eliminates recurrent and convolutional layers used in prior encoder-decoder models.",
      "Reports better translation quality, greater parallelizability, and substantially reduced training time.",
      "Achieves 28.4 BLEU on WMT 2014 English-to-German, over 2 BLEU above prior best results including ensembles.",
      "Achieves a 41.0 single-model BLEU score on WMT 2014 English-to-French.",
      "The English-to-French model trained for 3.5 days on eight GPUs."
    ]
  }
}
```

## Development

The runtime files in `vendor/ocr` are bundled and include third-party licenses. To refresh these files from the pinned dependencies, run `npm ci --ignore-scripts` followed by `npm run vendor:ocr` (requires internet access for dependency and license downloads). For browser regression checks, install the test browser with `npx playwright install chromium`, then run `npm test`. Tests use a temporary browser profile and verify OCR with network access disabled.

## Limitations

Chrome restricts extension injection and visible-tab capture on internal pages, the Web Store, and some protected content. Image clipboard writes also depend on Chrome clipboard support and user activation; failures are reported in the tray. Captures are stored only in this browser profile and are not synced.

## Permissions

The extension requests `activeTab`, `scripting`, `offscreen`, and access to the localhost summary service. It injects the selection UI after the user starts a capture and stores snippet records in extension-local IndexedDB. The offscreen permission runs a local OCR worker, which is closed after each extraction. Its content security policy permits local WebAssembly for OCR and the configured localhost summary endpoint, but does not allow remote scripts.
