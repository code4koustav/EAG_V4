(() => {
  const hostId = "snaptray-shadow-host";
  const modeNames = {
    rectangle: "Rectangle",
    circle: "Circle",
    freeform: "Freeform"
  };

  function startSnapTray(shape) {
    if (!modeNames[shape]) {
      return;
    }
    window.__snapTrayCleanup?.(false);
    const host = document.createElement("div");
    host.id = hostId;
    document.documentElement.append(host);
    const shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `
      :host { all: initial; }
      * { box-sizing: border-box; }
      .layer {
        position: fixed; inset: 0; overflow: hidden; touch-action: none;
        cursor: crosshair; user-select: none; -webkit-user-select: none;
        font: 13px/1.45 Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        color: #172033;
      }
      svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
      .toolbar {
        position: fixed; z-index: 2; top: 16px; left: 50%; transform: translateX(-50%);
        display: flex; flex-wrap: wrap; align-items: center; justify-content: center;
        gap: 12px; max-width: calc(100vw - 24px);
        padding: 10px 12px; border: 1px solid #e5e7eb; border-radius: 12px;
        background: #fff; box-shadow: 0 8px 28px #17203330; cursor: default;
      }
      .copy { min-width: 154px; }
      .mode { display: block; color: #172033; font-weight: 650; }
      .hint { display: block; color: #667085; font-size: 12px; white-space: nowrap; }
      button {
        border: 1px solid #d0d5dd; border-radius: 8px; padding: 7px 11px;
        background: #fff; color: #344054; font: inherit; font-weight: 600; cursor: pointer;
      }
      button:focus-visible { outline: 3px solid #9db1ff; outline-offset: 2px; }
      button.primary { border-color: #3659d9; background: #3659d9; color: #fff; }
      button:disabled { opacity: .48; cursor: not-allowed; }
      .message { position: fixed; z-index: 3; left: 50%; bottom: 24px; transform: translateX(-50%);
        max-width: calc(100vw - 24px); border-radius: 9px; padding: 9px 13px;
        color: #fff; background: #172033; box-shadow: 0 4px 16px #17203330; text-align: center; }
      .text-result { position: fixed; z-index: 3; left: 50%; bottom: 20px; transform: translateX(-50%);
        width: min(600px, calc(100vw - 24px)); max-height: 55vh; overflow: auto;
        padding: 16px; border: 1px solid #e5e7eb; border-radius: 12px;
        background: #fff; box-shadow: 0 8px 28px #17203330; cursor: default; }
      .text-result[hidden] { display: none; }
      .text-result label { font-weight: 650; }
      .text-status { color: #667085; }
      .text-output { display: block; width: 100%; margin: 10px 0; padding: 10px;
        border: 1px solid #d0d5dd; border-radius: 8px; font: inherit; color: #172033;
        background: #fff; resize: vertical; user-select: text; -webkit-user-select: text; }
      .summary-options { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px; margin: 10px 0; }
      .summary-options[hidden] { display: none; }
      .summary-options label { display: grid; gap: 4px; font-weight: 600; font-size: 12px; }
      .summary-options select { min-width: 140px; max-width: 100%; padding: 7px 8px;
        border: 1px solid #d0d5dd; border-radius: 8px; background: #fff; color: #172033; font: inherit; }
      .text-actions { display: flex; flex-wrap: wrap; gap: 8px; }
      .text-result .summary { border-color: #6941c6; color: #6941c6; background: #f9f5ff; }
      @media (max-width: 480px) {
        .toolbar { top: 8px; gap: 7px; padding: 8px; }
        .copy { min-width: 110px; }
        .hint { white-space: normal; }
        button { padding: 7px 8px; }
      }
    `;
    const layer = document.createElement("div");
    layer.className = "layer";
    layer.innerHTML = `
      <svg aria-hidden="true">
        <path class="shade" fill="#101828" fill-opacity=".38" fill-rule="evenodd"></path>
        <path class="outline" fill="none" stroke="#5273ff" stroke-width="2.5"></path>
      </svg>
      <div class="toolbar" role="group" aria-label="SnapTray capture controls">
        <div class="copy">
          <span class="mode">${modeNames[shape]} snip</span>
          <span class="hint">Drag to select an area</span>
        </div>
        <button class="cancel" type="button">Cancel</button>
        <button class="extract" type="button" disabled>Extract text</button>
        <button class="summary" type="button" disabled>AI Summary</button>
        <button class="primary capture" type="button" disabled>Capture</button>
      </div>
      <div class="message" role="status" aria-live="polite" hidden></div>
      <section class="text-result" aria-label="Snapshot text result" hidden>
        <label class="text-label" for="snaptray-text">Extracted text</label>
        <p class="text-status" role="status" aria-live="polite"></p>
        <div class="summary-options" hidden>
          <label>Provider <select class="summary-provider"></select></label>
          <label>Model <select class="summary-model"></select></label>
          <button class="primary run-summary" type="button">Generate</button>
        </div>
        <textarea id="snaptray-text" class="text-output" rows="6" readonly></textarea>
        <div class="text-actions">
          <button class="copy-text" type="button" disabled>Copy text</button>
          <button class="summary" type="button" disabled>AI Summary</button>
          <button class="done" type="button">Done</button>
        </div>
      </section>
    `;
    shadow.append(style, layer);

    const toolbar = layer.querySelector(".toolbar");
    const captureButton = layer.querySelector(".capture");
    const extractButton = layer.querySelector(".extract");
    const toolbarSummaryButton = layer.querySelector(".toolbar .summary");
    const cancelButton = layer.querySelector(".cancel");
    const textResult = layer.querySelector(".text-result");
    const resultSummaryButton = textResult.querySelector(".summary");
    const textLabel = layer.querySelector(".text-label");
    const textStatus = layer.querySelector(".text-status");
    const textOutput = layer.querySelector(".text-output");
    const copyTextButton = layer.querySelector(".copy-text");
    const summaryOptions = layer.querySelector(".summary-options");
    const summaryProvider = layer.querySelector(".summary-provider");
    const summaryModel = layer.querySelector(".summary-model");
    const runSummaryButton = layer.querySelector(".run-summary");
    let getSummarySelection = null;
    const shade = layer.querySelector(".shade");
    const outline = layer.querySelector(".outline");
    const hint = layer.querySelector(".hint");
    const message = layer.querySelector(".message");
    const svg = layer.querySelector("svg");
    let drawing = false;
    let selection;
    let disposed = false;
    let busy = false;
    let capturedImage = null;
    let capturedMetadata = null;
    let closeTimer;

    function setMessage(text) {
      message.textContent = text;
      message.hidden = !text;
    }

    function getSelectionPath() {
      if (!selection) {
        return "";
      }
      if (shape === "rectangle") {
        const left = Math.min(selection.start.x, selection.end.x);
        const top = Math.min(selection.start.y, selection.end.y);
        const right = Math.max(selection.start.x, selection.end.x);
        const bottom = Math.max(selection.start.y, selection.end.y);
        return `M${left} ${top}H${right}V${bottom}H${left}Z`;
      }
      if (shape === "circle") {
        const { center, radius } = selection;
        return `M${center.x - radius} ${center.y}A${radius} ${radius} 0 1 0 ${center.x + radius} ${center.y}A${radius} ${radius} 0 1 0 ${center.x - radius} ${center.y}Z`;
      }
      if (!selection.points.length) {
        return "";
      }
      return `M${selection.points.map((point) => `${point.x} ${point.y}`).join("L")}Z`;
    }

    function renderSelection() {
      const width = window.innerWidth;
      const height = window.innerHeight;
      svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
      const path = getSelectionPath();
      shade.setAttribute("d", `M0 0H${width}V${height}H0Z ${path}`);
      outline.setAttribute("d", path);
      const valid = isValidSelection();
      captureButton.disabled = !valid || busy || Boolean(capturedImage);
      extractButton.disabled = !valid || busy;
      toolbarSummaryButton.disabled = !valid || busy;
      resultSummaryButton.disabled = busy;
      hint.textContent = capturedImage
        ? "Saved. Extract text or summarize this snapshot"
        : valid
          ? "Selection ready to capture"
          : shape === "circle"
            ? "Drag from the center to set the radius"
            : "Drag to select an area";
    }

    function isValidSelection() {
      if (!selection) {
        return false;
      }
      if (shape === "rectangle") {
        return Math.abs(selection.end.x - selection.start.x) >= 5 &&
          Math.abs(selection.end.y - selection.start.y) >= 5;
      }
      if (shape === "circle") {
        return selection.radius >= 4;
      }
      if (selection.points.length < 3) {
        return false;
      }
      const xs = selection.points.map((point) => point.x);
      const ys = selection.points.map((point) => point.y);
      const area = selection.points.reduce((sum, point, index) => {
        const next = selection.points[(index + 1) % selection.points.length];
        return sum + point.x * next.y - next.x * point.y;
      }, 0) / 2;
      return Math.max(...xs) - Math.min(...xs) >= 5 &&
        Math.max(...ys) - Math.min(...ys) >= 5 &&
        Math.abs(area) >= 25;
    }

    function pointFromEvent(event) {
      return {
        x: Math.max(0, Math.min(window.innerWidth, event.clientX)),
        y: Math.max(0, Math.min(window.innerHeight, event.clientY))
      };
    }

    function onPointerDown(event) {
      if (busy || event.button !== 0 ||
          event.composedPath().includes(toolbar) || event.composedPath().includes(textResult)) {
        return;
      }
      event.preventDefault();
      setMessage("");
      window.clearTimeout(closeTimer);
      capturedImage = null;
      captureButton.textContent = "Capture";
      textResult.hidden = true;
      const point = pointFromEvent(event);
      drawing = true;
      if (shape === "rectangle") {
        selection = { shape, start: point, end: point };
      } else if (shape === "circle") {
        selection = { shape, center: point, radius: 0 };
      } else {
        selection = { shape, points: [point] };
      }
      layer.setPointerCapture(event.pointerId);
      renderSelection();
    }

    function onPointerMove(event) {
      if (!drawing || !selection) {
        return;
      }
      event.preventDefault();
      const point = pointFromEvent(event);
      if (shape === "rectangle") {
        selection.end = point;
      } else if (shape === "circle") {
        selection.radius = Math.hypot(
          point.x - selection.center.x,
          point.y - selection.center.y
        );
      } else {
        const last = selection.points[selection.points.length - 1];
        if (Math.hypot(point.x - last.x, point.y - last.y) >= 2) {
          selection.points.push(point);
        }
      }
      renderSelection();
    }

    function onPointerUp(event) {
      if (!drawing) {
        return;
      }
      drawing = false;
      if (layer.hasPointerCapture(event.pointerId)) {
        layer.releasePointerCapture(event.pointerId);
      }
      if (shape === "freeform" && selection.points.length > 2) {
        selection.points.push(selection.points[0]);
      }
      renderSelection();
      if (!isValidSelection()) {
        setMessage("Select a slightly larger area to capture.");
      }
    }

    function removeOverlay(removeStyles = true) {
      if (disposed) {
        return;
      }
      disposed = true;
      window.clearTimeout(closeTimer);
      host.remove();
      if (window.__snapTrayCleanup === removeOverlay) {
        delete window.__snapTrayCleanup;
      }
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", renderSelection, true);
      if (removeStyles) {
        chrome.runtime.sendMessage({ type: "REMOVE_OVERLAY_STYLE" })
          .then((result) => {
            if (!result?.ok) {
              console.error(result?.error || "SnapTray overlay styles could not be removed.");
            }
          })
          .catch((error) => console.error("SnapTray overlay cleanup failed.", error));
      }
    }

    function setHostVisible(visible) {
      if (visible) {
        host.style.removeProperty("display");
      } else {
        host.style.setProperty("display", "none", "important");
      }
    }

    function onKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        removeOverlay();
      }
    }

    async function openSummaryPicker() {
      if (!isValidSelection() || busy) {
        return;
      }
      textResult.hidden = false;
      textLabel.textContent = "AI summary";
      textOutput.hidden = true;
      summaryOptions.hidden = true;
      textStatus.textContent = "Loading available models...";
      try {
        const getSelection = await SnapTraySummary.attachPicker(
          summaryProvider,
          summaryModel
        );
        if (disposed) {
          return;
        }
        getSummarySelection = getSelection;
        summaryOptions.hidden = false;
        textStatus.textContent = "Choose a provider and model, then generate.";
      } catch (error) {
        if (!disposed) {
          textStatus.textContent =
            error instanceof Error
              ? error.message
              : "The available models could not be loaded.";
        }
      }
    }

    async function onCapture(action = "capture") {
      const shouldExtract = action === "extract";
      const shouldSummarize = action === "summary";
      if (!isValidSelection() || busy || (action === "capture" && capturedImage)) {
        return;
      }
      if (shouldSummarize && !getSummarySelection) {
        return;
      }
      const summarySelection = shouldSummarize ? getSummarySelection() : {};
      busy = true;
      runSummaryButton.disabled = true;
      window.clearTimeout(closeTimer);
      captureButton.disabled = true;
      extractButton.disabled = true;
      toolbarSummaryButton.disabled = true;
      resultSummaryButton.disabled = true;
      if (shouldExtract) {
        extractButton.textContent = "Extracting...";
      } else if (shouldSummarize) {
        toolbarSummaryButton.textContent = "Generating...";
        resultSummaryButton.textContent = "Generating...";
      } else {
        captureButton.textContent = "Capturing…";
      }
      const savedSelection = structuredClone(selection);
      const selectedShape = shape;
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      setMessage("");
      try {
        if (!capturedImage) {
          setHostVisible(false);
          const capture = await chrome.runtime.sendMessage({ type: "CAPTURE_VISIBLE" });
          if (!capture?.ok) {
            throw new Error(capture?.error || "The webpage screenshot could not be captured.");
          }
          const imageDataUrl = await SnapTrayImageProcessor.crop(
            capture.dataUrl,
            savedSelection,
            viewportWidth,
            viewportHeight
          );
          if (disposed) {
            return;
          }
          const result = await chrome.runtime.sendMessage({
            type: "SAVE_SNIPPET",
            imageDataUrl,
            sourceUrl: capture.sourceUrl,
            capturedAt: capture.capturedAt,
            selectionShape: selectedShape
          });
          if (!result?.ok) {
            throw new Error(result?.error || "The snippet could not be saved.");
          }
          capturedImage = imageDataUrl;
          capturedMetadata = {
            sourceUrl: capture.sourceUrl,
            capturedAt: capture.capturedAt
          };
        }
        if (disposed) {
          return;
        }
        setHostVisible(true);
        captureButton.textContent = "Saved";
        if (shouldExtract || shouldSummarize) {
          textResult.hidden = false;
          textLabel.textContent = shouldSummarize
            ? "AI summary"
            : "Extracted text";
          textOutput.value = "";
          textOutput.hidden = shouldSummarize;
          copyTextButton.disabled = true;
          textStatus.textContent = shouldSummarize
            ? "Generating..."
            : "Snippet saved. Extracting English text locally...";
          let text = await SnapTrayOCR.extract(capturedImage);
          if (disposed) {
            return;
          }
          if (shouldSummarize) {
            if (!text.trim()) {
              throw new Error("No text was found in this snapshot. Try a clearer capture.");
            }
            text = SnapTraySummary.format(
              await SnapTraySummary.generate(
                { text, ...capturedMetadata, ...summarySelection },
                (partial) => {
                  if (disposed || !partial) {
                    return;
                  }
                  textOutput.value = partial;
                  textOutput.hidden = false;
                  textOutput.scrollTop = textOutput.scrollHeight;
                  textStatus.textContent = "";
                }
              )
            );
          }
          if (disposed) {
            return;
          }
          textOutput.value = text;
          textOutput.hidden = false;
          copyTextButton.disabled = !text;
          textStatus.textContent = text
            ? shouldSummarize ? "" : "Text ready to copy."
            : "No text found. Try a clearer or larger snippet.";
        } else {
          setMessage("Snippet saved to your tray.");
          closeTimer = window.setTimeout(removeOverlay, 900);
        }
      } catch (error) {
        if (disposed) {
          return;
        }
        setHostVisible(true);
        const detail = error instanceof Error ? error.message : "SnapTray could not complete this action.";
        if (capturedImage && (shouldExtract || shouldSummarize)) {
          textResult.hidden = false;
          textOutput.hidden = shouldSummarize;
          textStatus.textContent = shouldSummarize
            ? detail
            : `Text extraction failed: ${detail}`;
        } else {
          setMessage(detail);
          captureButton.textContent = "Capture";
        }
      } finally {
        busy = false;
        runSummaryButton.disabled = false;
        extractButton.textContent = "Extract text";
        toolbarSummaryButton.textContent = "AI Summary";
        resultSummaryButton.textContent = "AI Summary";
        if (!disposed) {
          renderSelection();
        }
      }
    }

    function onCancel() {
      removeOverlay();
    }

    function preventPageAction(event) {
      if (event.composedPath().includes(textResult)) {
        return;
      }
      event.preventDefault();
    }

    layer.addEventListener("pointerdown", onPointerDown);
    layer.addEventListener("pointermove", onPointerMove);
    layer.addEventListener("pointerup", onPointerUp);
    layer.addEventListener("pointercancel", onPointerUp);
    layer.addEventListener("wheel", preventPageAction, { passive: false });
    layer.addEventListener("contextmenu", preventPageAction);
    cancelButton.addEventListener("click", onCancel);
    captureButton.addEventListener("click", () => onCapture());
    extractButton.addEventListener("click", () => onCapture("extract"));
    toolbarSummaryButton.addEventListener("click", openSummaryPicker);
    resultSummaryButton.addEventListener("click", openSummaryPicker);
    runSummaryButton.addEventListener("click", () => onCapture("summary"));
    layer.querySelector(".done").addEventListener("click", removeOverlay);
    copyTextButton.addEventListener("click", async () => {
      try {
        if (!navigator.clipboard?.writeText) {
          throw new Error("Clipboard writing is unavailable. Select the text and copy it manually.");
        }
        await navigator.clipboard.writeText(textOutput.value);
        textStatus.textContent = "Text copied to the clipboard.";
      } catch (error) {
        textStatus.textContent = error.message || "Text could not be copied.";
      }
    });
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", renderSelection, true);
    window.__snapTrayCleanup = removeOverlay;
    renderSelection();
    cancelButton.focus();
  }

  window.startSnapTray = startSnapTray;
})();
