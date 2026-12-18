async function recognize(imageDataUrl) {
  let worker;
  let timeout;
  let rejectFailure;
  const failure = new Promise((resolve, reject) => {
    rejectFailure = reject;
    timeout = setTimeout(() => reject(new Error("Text extraction timed out. Try a smaller snippet.")), 90000);
  });
  const heartbeat = setInterval(() => {
    chrome.runtime.sendMessage({ type: "OCR_KEEPALIVE" }).catch((error) => {
      console.error("SnapTray OCR connection was interrupted.", error);
      rejectFailure(new Error("Text extraction was interrupted. Please try again."));
    });
  }, 20000);
  const initialization = Tesseract.createWorker("eng", 1, {
    workerPath: chrome.runtime.getURL("vendor/ocr/worker.min.js"),
    corePath: chrome.runtime.getURL("vendor/ocr"),
    langPath: chrome.runtime.getURL("vendor/ocr"),
    workerBlobURL: false,
    cacheMethod: "none",
    errorHandler: (error) => rejectFailure(new Error(String(error)))
  });
  try {
    worker = await Promise.race([initialization, failure]);
    worker.worker.onerror = (event) => rejectFailure(new Error(event.message || "The OCR worker failed."));
    const result = await Promise.race([worker.recognize(imageDataUrl), failure]);
    return result.data.text.trim();
  } finally {
    clearTimeout(timeout);
    clearInterval(heartbeat);
    if (worker) {
      await worker.terminate();
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target !== "ocr-offscreen" || sender.id !== chrome.runtime.id) {
    return false;
  }
  recognize(message.imageDataUrl)
    .then((text) => sendResponse({ ok: true, text }))
    .catch((error) => sendResponse({
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }));
  return true;
});
