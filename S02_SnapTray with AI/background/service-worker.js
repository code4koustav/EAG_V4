importScripts("../services/storage-service.js");

const errorMessage = (error, fallback) =>
  error instanceof Error && error.message ? error.message : fallback;
let ocrQueue = Promise.resolve();
const summaryEndpoint = "http://127.0.0.1:8765/summarize";
const summaryConfigEndpoint = "http://127.0.0.1:8765/config";

function extractText(imageDataUrl) {
  blobFromDataUrl(imageDataUrl);
  const request = ocrQueue.then(async () => {
    const url = chrome.runtime.getURL("services/ocr-offscreen.html");
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [url]
    });
    if (!contexts.length) {
      await chrome.offscreen.createDocument({
        url: "services/ocr-offscreen.html",
        reasons: ["WORKERS"],
        justification: "Recognize text from snippet images locally using a packaged OCR worker."
      });
    }
    try {
      const result = await chrome.runtime.sendMessage({
        target: "ocr-offscreen",
        imageDataUrl
      });
      if (!result?.ok || typeof result.text !== "string") {
        throw new Error(result?.error || "The offline OCR engine could not extract text.");
      }
      return result.text;
    } finally {
      await chrome.offscreen.closeDocument();
    }
  });
  // Keep later requests running even when this request fails; its caller receives the error.
  ocrQueue = request.then(() => undefined, () => undefined);
  return request;
}

async function beginCapture(shape) {
  if (!["rectangle", "circle", "freeform"].includes(shape)) {
    throw new Error("Choose a valid selection shape.");
  }

  const [tab] = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true
  });
  if (!tab?.id) {
    throw new Error("No active tab is available to capture.");
  }

  await chrome.scripting.insertCSS({
    target: { tabId: tab.id },
    files: ["content/selection-overlay.css"]
  });
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: [
        "services/image-processing.js",
        "services/ocr-service.js",
        "services/summary-service.js",
        "content/selection-overlay.js"
      ]
    });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (selectedShape) => {
        window.startSnapTray(selectedShape);
      },
      args: [shape]
    });
  } catch (error) {
    try {
      await chrome.scripting.removeCSS({
        target: { tabId: tab.id },
        files: ["content/selection-overlay.css"]
      });
    } catch (cleanupError) {
      console.error("Could not remove the failed capture overlay styles.", cleanupError);
    }
    throw error;
  }
}

async function captureVisibleTab(sender) {
  const tab = sender.tab;
  if (!tab?.windowId || !tab.url) {
    throw new Error("The current page cannot be captured.");
  }
  if (!/^https?:/i.test(tab.url)) {
    throw new Error("SnapTray can capture regular HTTP and HTTPS pages only.");
  }

  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
    format: "png"
  });
  return {
    dataUrl,
    sourceUrl: tab.url,
    capturedAt: new Date().toISOString()
  };
}

async function loadSummaryOptions() {
  try {
    const response = await fetch(summaryConfigEndpoint);
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result?.ok || !Array.isArray(result.providers)) {
      throw new Error("The summary service returned an invalid response.");
    }
    return {
      defaultProvider: result.defaultProvider,
      providers: result.providers
    };
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error(
        "Could not connect to the local summary service. Start llm_call.py and try again."
      );
    }
    throw error;
  }
}

async function requestSummary(input, onEvent, signal) {
  if (
    !input ||
    typeof input.text !== "string" ||
    !input.text.trim() ||
    typeof input.sourceUrl !== "string" ||
    typeof input.capturedAt !== "string"
  ) {
    throw new Error("The summary request is incomplete.");
  }

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort);
  let timedOut = false;
  // Restart the timer on every chunk so only a stalled response times out.
  let timeout;
  const resetTimeout = () => {
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 120000);
  };
  resetTimeout();
  try {
    const response = await fetch(summaryEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: input.text,
        sourceUrl: input.sourceUrl,
        capturedAt: input.capturedAt,
        stream: true,
        ...(input.provider ? { provider: input.provider } : {}),
        ...(input.model ? { model: input.model } : {})
      }),
      signal: controller.signal
    });
    if (!response.ok || !response.body) {
      const result = await response.json().catch(() => ({}));
      throw new Error(
        result?.error || "The summary service returned an invalid response."
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffered = "";
    let finished = false;
    const handleLine = (line) => {
      if (!line.trim()) {
        return;
      }
      const event = JSON.parse(line);
      if (typeof event.error === "string") {
        throw new Error(event.error);
      }
      if (typeof event.partial === "string") {
        onEvent({ partial: event.partial });
      }
      if (event.result && typeof event.result === "object") {
        onEvent({ result: event.result });
      }
      if (event.done === true) {
        finished = true;
      }
    };
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      resetTimeout();
      buffered += decoder.decode(value, { stream: true });
      const lines = buffered.split("\n");
      buffered = lines.pop();
      lines.forEach(handleLine);
    }
    handleLine(buffered + decoder.decode());
    if (!finished) {
      throw new Error("The summary response ended unexpectedly. Try again.");
    }
  } catch (error) {
    if (error.name === "AbortError") {
      if (timedOut) {
        throw new Error("Summary generation timed out. Try again.");
      }
      throw error;
    }
    if (error instanceof TypeError) {
      throw new Error(
        "Could not connect to the local summary service. Start llm_call.py and try again."
      );
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "snaptray-summary" || port.sender?.id !== chrome.runtime.id) {
    port.disconnect();
    return;
  }
  const controller = new AbortController();
  let started = false;
  port.onDisconnect.addListener(() => controller.abort());
  port.onMessage.addListener(async (message) => {
    if (started || message?.type !== "STREAM_SUMMARY") {
      return;
    }
    started = true;
    try {
      await requestSummary(
        message,
        (event) => port.postMessage(event),
        controller.signal
      );
      port.postMessage({ done: true });
    } catch (error) {
      if (!controller.signal.aborted) {
        port.postMessage({
          error: errorMessage(error, "The summary could not be generated.")
        });
      }
    }
  });
});

function blobFromDataUrl(dataUrl) {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl || "");
  if (!match) {
    throw new Error("The selected image could not be processed.");
  }
  const binary = atob(match[1]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: "image/png" });
}

async function handleMessage(message, sender) {
  switch (message?.type) {
    case "START_CAPTURE":
      await beginCapture(message.shape);
      return { ok: true };
    case "CAPTURE_VISIBLE":
      return { ok: true, ...(await captureVisibleTab(sender)) };
    case "SAVE_SNIPPET":
      if (
        typeof message.sourceUrl !== "string" ||
        !/^https?:/i.test(message.sourceUrl) ||
        Number.isNaN(Date.parse(message.capturedAt)) ||
        !["rectangle", "circle", "freeform"].includes(message.selectionShape)
      ) {
        throw new Error("The snippet metadata is incomplete or invalid.");
      }
      return {
        ok: true,
        snippet: await SnapTrayStorage.create({
          imageBlob: blobFromDataUrl(message.imageDataUrl),
          sourceUrl: message.sourceUrl,
          capturedAt: message.capturedAt,
          selectionShape: message.selectionShape
        })
      };
    case "EXTRACT_TEXT":
      return { ok: true, text: await extractText(message.imageDataUrl) };
    case "GET_SUMMARY_OPTIONS":
      return { ok: true, ...(await loadSummaryOptions()) };
    case "OCR_KEEPALIVE":
      if (sender.url !== chrome.runtime.getURL("services/ocr-offscreen.html")) {
        throw new Error("Invalid OCR connection.");
      }
      return { ok: true };
    case "REMOVE_OVERLAY_STYLE":
      if (sender.tab?.id) {
        await chrome.scripting.removeCSS({
          target: { tabId: sender.tab.id },
          files: ["content/selection-overlay.css"]
        });
      }
      return { ok: true };
    default:
      return { ok: false, error: "Unsupported SnapTray request." };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target === "ocr-offscreen" || sender.id !== chrome.runtime.id) {
    return false;
  }
  handleMessage(message, sender)
    .then(sendResponse)
    .catch((error) => {
      sendResponse({
        ok: false,
        error: errorMessage(error, "SnapTray could not complete that action.")
      });
    });
  return true;
});
