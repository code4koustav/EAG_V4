const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { mkdtemp, cp, readFile, writeFile, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
let temporary;
let context;
let tray;
let worker;
let baseUrl;
let server;
let webpage;
let sampleId;
let blankId;

before(async () => {
  temporary = await mkdtemp(path.join(tmpdir(), "snaptray-ocr-test-"));
  const extension = path.join(temporary, "extension");
  const manifest = JSON.parse(await readFile(path.join(root, "manifest.json"), "utf8"));
  // Automated tests cannot click the actual toolbar action to grant activeTab.
  manifest.host_permissions = ["<all_urls>"];
  for (const name of ["background", "services", "content", "popup", "tray", "vendor", "logo.png"]) {
    await cp(path.join(root, name), path.join(extension, name), { recursive: true });
  }
  await writeFile(path.join(extension, "manifest.json"), JSON.stringify(manifest));
  context = await chromium.launchPersistentContext(path.join(temporary, "profile"), {
    channel: "chromium",
    headless: true,
    viewport: { width: 1000, height: 800 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
  baseUrl = `chrome-extension://${new URL(worker.url()).host}`;
  tray = await context.newPage();
  await tray.goto(`${baseUrl}/logo.png`);
  const ids = await tray.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 120;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const blank = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    ctx.fillStyle = "#000";
    ctx.font = "36px Arial";
    ctx.fillText("SnapTray OCR 123", 30, 70);
    const image = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    const request = indexedDB.open("snaptray", 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore("snippets", { keyPath: "id" });
      store.createIndex("capturedAt", "capturedAt");
      store.createIndex("category", "category");
    };
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const sampleId = crypto.randomUUID();
    const blankId = crypto.randomUUID();
    const transaction = db.transaction("snippets", "readwrite");
    for (const [id, imageBlob] of [[sampleId, image], [blankId, blank]]) {
      transaction.objectStore("snippets").add({
        id, imageBlob, category: "Other", selectionShape: "rectangle",
        sourceUrl: "https://example.com/", capturedAt: new Date().toISOString()
      });
    }
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
    return { sampleId, blankId };
  });
  ({ sampleId, blankId } = ids);
  await tray.goto(`${baseUrl}/tray/tray.html`);
  await tray.waitForFunction(() => snippets.length === 2);
  server = http.createServer((request, response) => {
    response.setHeader("Content-Type", "text/html");
    response.end('<!doctype html><html><body style="margin:0;background:white"><p style="position:absolute;left:80px;top:140px;margin:0;font:36px Arial;color:black">SnapTray OCR 123</p></body></html>');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  webpage = await context.newPage();
  await webpage.goto(`http://127.0.0.1:${server.address().port}/`);
  await context.setOffline(true);
}, { timeout: 60000 });

after(async () => {
  if (context) {
    await context.close();
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (temporary) {
    await rm(temporary, { recursive: true, force: true });
  }
});

test("tray extracts English offline from existing snippets, handles blanks and preserves images", { timeout: 120000 }, async () => {
  await tray.bringToFront();
  assert.equal(await tray.evaluate(() => snippets.some((snippet) => "category" in snippet)), false);
  await tray.evaluate((id) => openPreview(snippets.find((snippet) => snippet.id === id)), sampleId);
  await tray.locator(".extract-preview").click();
  await tray.waitForFunction(() => document.querySelector(".ocr-text").value.includes("SnapTray"), null, { timeout: 90000 });
  assert.equal((await tray.locator(".ocr-text").inputValue()).replace(/\s+/g, " "), "SnapTray OCR 123");
  // Keep test clipboard writes isolated from the user's system clipboard.
  await tray.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text) => { self.testCopiedText = text; },
        write: async (items) => { self.testCopiedImage = await items[0].getType("image/png"); }
      }
    });
  });
  await tray.locator(".copy-text").click();
  assert.equal(await tray.evaluate(() => self.testCopiedText), "SnapTray OCR 123");
  await tray.locator(".copy-preview").click();
  assert.equal(await tray.evaluate(() => self.testCopiedImage.size === activeSnippet.imageBlob.size), true);
  await tray.locator(".close-preview").click();
  await tray.evaluate((id) => openPreview(snippets.find((snippet) => snippet.id === id)), blankId);
  await tray.locator(".extract-preview").click();
  await tray.waitForFunction(() => !document.querySelector(".extract-preview").disabled && !document.querySelector(".ocr-result").hidden, null, { timeout: 90000 });
  assert.match(await tray.locator(".ocr-status").textContent(), /^No text found/);
  assert.equal(await tray.locator(".ocr-text").inputValue(), "");
  assert.equal(await tray.locator(".copy-text").isDisabled(), true);
  assert.equal(await tray.evaluate(() => snippets.length), 2);
  assert.equal(await worker.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })).length), 0);
});

test("preview changes discard stale OCR results and errors allow retry", async () => {
  await tray.locator(".close-preview").click();
  await tray.evaluate((id) => {
    self.originalExtract = SnapTrayOCR.extract;
    SnapTrayOCR.extract = () => new Promise((resolve) => { self.finishOldOCR = resolve; });
    openPreview(snippets.find((snippet) => snippet.id === id));
  }, sampleId);
  await tray.locator(".extract-preview").click();
  await tray.waitForFunction(() => typeof self.finishOldOCR === "function");
  await tray.locator(".close-preview").click();
  await tray.evaluate((id) => {
    openPreview(snippets.find((snippet) => snippet.id === id));
    self.finishOldOCR("Old image text");
  }, blankId);
  assert.equal(await tray.locator(".ocr-result").isHidden(), true);
  assert.equal(await tray.locator(".ocr-text").inputValue(), "");
  await tray.evaluate(() => {
    SnapTrayOCR.extract = async () => { throw new Error("OCR test failure"); };
  });
  await tray.locator(".extract-preview").click();
  await tray.waitForFunction(() => document.querySelector(".ocr-status").textContent === "OCR test failure");
  assert.equal(await tray.locator(".extract-preview").isEnabled(), true);
  await tray.evaluate(() => { SnapTrayOCR.extract = async () => "Retry succeeded"; });
  await tray.locator(".extract-preview").click();
  await tray.waitForFunction(() => document.querySelector(".ocr-text").value === "Retry succeeded");
  await tray.evaluate(() => { SnapTrayOCR.extract = self.originalExtract; });
  await tray.locator(".close-preview").click();
});

test("preview generates and copies a summary through the local LLM service adapter", async () => {
  await worker.evaluate(() => {
    self.originalFetch = fetch;
    globalThis.fetch = async (url, options) => {
      if (String(url).endsWith("/config")) {
        return new Response(JSON.stringify({
          ok: true,
          defaultProvider: "OLLAMA",
          providers: [
            { id: "OLLAMA", label: "Ollama (local)", defaultModel: "local-a", models: ["local-a", "local-b"] },
            { id: "EP", label: "Enterprise endpoint", defaultModel: "ep-1", models: ["ep-1"] }
          ]
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      self.workerSummaryRequest = {
        url: String(url),
        payload: JSON.parse(options.body)
      };
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          const result = {
            summary: "Order 123 has a two-hour delay.",
            key_points: ["Order 123 delayed"],
            action_items: ["Notify the customer"]
          };
          controller.enqueue(encoder.encode(`${JSON.stringify({ result })}\n`));
          controller.enqueue(encoder.encode(`${JSON.stringify({ done: true })}\n`));
          controller.close();
        }
      });
      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "application/x-ndjson" }
      });
    };
  });
  await tray.evaluate((id) => {
    SnapTrayOCR.extract = async () => "Order 123 is delayed by 2 hours.";
    openPreview(snippets.find((snippet) => snippet.id === id));
  }, sampleId);
  await tray.locator(".generate-summary").click();
  await tray.locator(".summary-options").waitFor();
  assert.deepEqual(
    await tray.locator(".summary-provider option").allTextContents(),
    ["Ollama (local)", "Enterprise endpoint"]
  );
  await tray.locator(".summary-model").selectOption("local-b");
  await tray.locator(".run-summary").click();
  const expectedSummary = "Order 123 has a two-hour delay.\n\nKey points:\n• Order 123 delayed\n\nAction items:\n• Notify the customer";
  await tray.waitForFunction((expected) => document.querySelector(".summary-text").value === expected, expectedSummary);
  assert.equal(await tray.locator(".copy-summary").isDisabled(), false);
  assert.equal(await tray.locator(".summary-status").textContent(), "");
  assert.equal(
    await worker.evaluate(() => self.workerSummaryRequest.url),
    "http://127.0.0.1:8765/summarize"
  );
  assert.equal(
    await worker.evaluate(() => self.workerSummaryRequest.payload.text),
    "Order 123 is delayed by 2 hours."
  );
  assert.equal(await worker.evaluate(() => self.workerSummaryRequest.payload.stream), true);
  assert.equal(await worker.evaluate(() => self.workerSummaryRequest.payload.provider), "OLLAMA");
  assert.equal(await worker.evaluate(() => self.workerSummaryRequest.payload.model), "local-b");
  await tray.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text) => { self.testCopiedSummary = text; } }
    });
  });
  await tray.locator(".copy-summary").click();
  assert.equal(await tray.evaluate(() => self.testCopiedSummary), expectedSummary);
  await tray.evaluate(() => {
    SnapTrayOCR.extract = self.originalExtract;
  });
  await worker.evaluate(() => {
    globalThis.fetch = self.originalFetch;
  });
  await tray.locator(".close-preview").click();
});

test("queued OCR requests recover after an invalid image and release the worker", { timeout: 120000 }, async () => {
  const results = await tray.evaluate(async (id) => {
    const image = await SnapTrayOCR.fromBlob(snippets.find((snippet) => snippet.id === id).imageBlob);
    const results = await Promise.allSettled([
      SnapTrayOCR.extract("data:image/png;base64,bm90LWltYWdl"),
      SnapTrayOCR.extract(image),
      SnapTrayOCR.extract(image)
    ]);
    return results.map((result) => result.status === "fulfilled"
      ? { status: result.status, text: result.value }
      : { status: result.status, error: result.reason.message });
  }, sampleId);
  assert.equal(results[0].status, "rejected");
  assert.ok(results[0].error);
  for (const result of results.slice(1)) {
    assert.equal(result.status, "fulfilled");
    assert.equal(result.text.replace(/\s+/g, " "), "SnapTray OCR 123");
  }
  assert.equal(await worker.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })).length), 0);
});

test("capture shows text on the webpage and retry does not save duplicate snippets", { timeout: 120000 }, async () => {
  await webpage.bringToFront();
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id);
  await worker.evaluate(async (tabId) => {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        // Expose the shadow root only in the test's isolated world for UI assertions.
        const attach = Element.prototype.attachShadow;
        Element.prototype.attachShadow = function (options) {
          return attach.call(this, { ...options, mode: "open" });
        };
      }
    });
    await beginCapture("rectangle");
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const extract = SnapTrayOCR.extract;
        let first = true;
        SnapTrayOCR.extract = (image) => {
          if (first) {
            first = false;
            return Promise.reject(new Error("OCR test failure"));
          }
          return extract(image);
        };
        SnapTraySummary.attachPicker = async (providerSelect, modelSelect) => {
          providerSelect.replaceChildren(new Option("Test provider", "OLLAMA"));
          modelSelect.replaceChildren(new Option("test-model", "test-model"));
          return () => ({ provider: "OLLAMA", model: "test-model" });
        };
        SnapTraySummary.generate = async (input) => {
          return {
            summary: `Summary: ${input.text} Source: ${input.sourceUrl}`,
            key_points: [],
            action_items: []
          };
        };
      }
    });
  }, tabId);
  await webpage.mouse.move(60, 125);
  await webpage.mouse.down();
  await webpage.mouse.move(650, 220);
  await webpage.mouse.up();
  await webpage.locator(".extract").click();
  await webpage.locator(".text-status").filter({ hasText: "Text extraction failed: OCR test failure" }).waitFor();
  assert.equal(await worker.evaluate(() => SnapTrayStorage.count()), 3);
  await webpage.locator(".extract").click();
  await webpage.waitForFunction(() => document.querySelector("#snaptray-shadow-host").shadowRoot.querySelector(".text-output").value.includes("SnapTray"), null, { timeout: 90000 });
  assert.equal((await webpage.locator(".text-output").inputValue()).replace(/\s+/g, " "), "SnapTray OCR 123");
  await webpage.locator(".toolbar .summary").click();
  await webpage.locator(".summary-options").waitFor();
  await webpage.locator(".run-summary").click();
  await webpage.waitForFunction(() => document.querySelector("#snaptray-shadow-host").shadowRoot.querySelector(".text-output").value.includes("Summary: SnapTray"));
  assert.equal(
    (await webpage.locator(".text-output").inputValue()).replace(/\s+/g, " "),
    `Summary: SnapTray OCR 123 Source: http://127.0.0.1:${server.address().port}/`
  );
  assert.equal(await webpage.locator(".text-status").textContent(), "");
  assert.equal(await worker.evaluate(() => SnapTrayStorage.count()), 3);
  assert.equal(await webpage.url(), `http://127.0.0.1:${server.address().port}/`);
  await webpage.locator(".done").click();
  assert.equal(await webpage.locator("#snaptray-shadow-host").count(), 0);
  await tray.bringToFront();
  await tray.evaluate(() => loadSnippets());
  assert.equal(await tray.locator(".snippet-card").count(), 3);
  await tray.evaluate((id) => openPreview(snippets.find((snippet) => snippet.id === id)), blankId);
  tray.once("dialog", (dialog) => dialog.accept());
  await tray.locator(".delete-preview").click();
  await tray.waitForFunction(() => snippets.length === 2);
  assert.equal(await worker.evaluate(() => SnapTrayStorage.count()), 2);
});
