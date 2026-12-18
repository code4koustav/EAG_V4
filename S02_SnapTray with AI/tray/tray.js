const grid = document.querySelector(".snippet-grid");
const totalCount = document.querySelector(".total-count strong");
const statusMessage = document.querySelector(".status");
const preview = document.querySelector(".preview");
const extractButton = document.querySelector(".extract-preview");
const summaryButton = document.querySelector(".generate-summary");
const ocrResult = document.querySelector(".ocr-result");
const ocrStatus = document.querySelector(".ocr-status");
const ocrText = document.querySelector(".ocr-text");
const copyTextButton = document.querySelector(".copy-text");
const summaryResult = document.querySelector(".summary-result");
const summaryStatus = document.querySelector(".summary-status");
const summaryText = document.querySelector(".summary-text");
const copySummaryButton = document.querySelector(".copy-summary");
const summaryOptions = document.querySelector(".summary-options");
const summaryProvider = document.querySelector(".summary-provider");
const summaryModel = document.querySelector(".summary-model");
const runSummaryButton = document.querySelector(".run-summary");
let getSummarySelection = null;
let snippets = [];
let activeSnippet = null;
let objectUrls = [];
let previewVersion = 0;

function setStatus(text) {
  statusMessage.textContent = text;
  statusMessage.hidden = !text;
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown date"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function domainFor(snippet) {
  try {
    return snippet.sourceDomain || new URL(snippet.sourceUrl).hostname;
  } catch {
    return snippet.sourceUrl || "Unknown source";
  }
}

function makeEmptyState() {
  const state = document.createElement("div");
  state.className = "empty-state";
  state.innerHTML = `
    <span class="empty-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24"><path d="M5 5.5h14v13H5zM8 3v5m8-5v5M8 11h8"/></svg>
    </span>
    <h2>Your tray is empty</h2>
    <p>Capture a snippet from any webpage to see it here. Click the SnapTray extension icon to get started.</p>
  `;
  return state;
}

function createCard(snippet) {
  const card = document.createElement("article");
  card.className = "snippet-card";
  card.tabIndex = 0;
  card.setAttribute("aria-label", `Snippet from ${domainFor(snippet)}`);
  const imageUrl = URL.createObjectURL(snippet.imageBlob);
  objectUrls.push(imageUrl);
  card.innerHTML = `
    <div class="thumbnail"><img alt="Captured webpage snippet" loading="lazy"></div>
    <div class="card-body">
      <div class="card-heading">
        <div class="card-actions">
          <button type="button" class="copy-card">Copy</button>
          <button type="button" class="delete-card">Delete</button>
        </div>
      </div>
      <p class="source-domain"></p>
      <time class="captured-time"></time>
    </div>
  `;
  card.querySelector("img").src = imageUrl;
  card.querySelector(".source-domain").textContent = domainFor(snippet);
  card.querySelector(".captured-time").dateTime = snippet.capturedAt;
  card.querySelector(".captured-time").textContent = formatDate(snippet.capturedAt);
  card.addEventListener("click", () => openPreview(snippet));
  card.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openPreview(snippet);
    }
  });
  card.querySelector(".copy-card").addEventListener("click", (event) => {
    event.stopPropagation();
    copySnippet(snippet);
  });
  card.querySelector(".delete-card").addEventListener("click", (event) => {
    event.stopPropagation();
    deleteSnippet(snippet);
  });
  return card;
}

function render() {
  for (const url of objectUrls) {
    URL.revokeObjectURL(url);
  }
  objectUrls = [];
  totalCount.textContent = String(snippets.length);
  grid.replaceChildren();
  if (snippets.length === 0) {
    grid.append(makeEmptyState());
    return;
  }
  for (const snippet of snippets) {
    grid.append(createCard(snippet));
  }
}

async function loadSnippets() {
  setStatus("Loading your snippets…");
  try {
    snippets = await SnapTrayStorage.list();
    render();
    setStatus("");
  } catch (error) {
    setStatus(error.message || "Saved snippets could not be loaded.");
  }
}

async function copySnippet(snippet) {
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
      throw new Error("Image clipboard writing is not available here. Try a secure Chrome window.");
    }
    await navigator.clipboard.write([
      new ClipboardItem({ "image/png": snippet.imageBlob })
    ]);
    setStatus("Image copied to the clipboard.");
    window.setTimeout(() => setStatus(""), 2400);
  } catch (error) {
    setStatus(error.message || "The image could not be copied.");
  }
}

async function deleteSnippet(snippet) {
  if (!window.confirm("Delete this snippet from your tray?")) {
    return;
  }
  try {
    const deleted = await SnapTrayStorage.remove(snippet.id);
    if (!deleted) {
      throw new Error("This snippet was already removed.");
    }
    if (activeSnippet?.id === snippet.id) {
      preview.close();
      activeSnippet = null;
    }
    snippets = snippets.filter((item) => item.id !== snippet.id);
    render();
    setStatus("Snippet deleted.");
    window.setTimeout(() => setStatus(""), 2000);
  } catch (error) {
    setStatus(error.message || "The snippet could not be deleted.");
  }
}

function openPreview(snippet) {
  previewVersion += 1;
  activeSnippet = snippet;
  ocrResult.hidden = true;
  ocrText.value = "";
  ocrStatus.textContent = "";
  copyTextButton.disabled = true;
  extractButton.disabled = false;
  extractButton.textContent = "Extract text";
  summaryResult.hidden = true;
  summaryOptions.hidden = true;
  getSummarySelection = null;
  summaryText.value = "";
  summaryStatus.textContent = "";
  copySummaryButton.disabled = true;
  summaryButton.disabled = false;
  summaryButton.textContent = "AI Summary";
  const image = document.querySelector(".preview-image");
  const imageUrl = URL.createObjectURL(snippet.imageBlob);
  objectUrls.push(imageUrl);
  image.src = imageUrl;
  const source = document.querySelector(".preview-source");
  source.href = snippet.sourceUrl;
  source.textContent = snippet.sourceUrl;
  document.querySelector(".preview-time").textContent = formatDate(snippet.capturedAt);
  document.querySelector(".preview-time").dateTime = snippet.capturedAt;
  preview.showModal();
}

async function extractSnippetText() {
  if (!activeSnippet || extractButton.disabled) {
    return;
  }
  const snippet = activeSnippet;
  const version = previewVersion;
  extractButton.disabled = true;
  extractButton.textContent = "Extracting...";
  ocrResult.hidden = false;
  ocrText.value = "";
  copyTextButton.disabled = true;
  ocrStatus.textContent = "Extracting English text locally...";
  try {
    const text = await SnapTrayOCR.extract(await SnapTrayOCR.fromBlob(snippet.imageBlob));
    if (version !== previewVersion) {
      return;
    }
    ocrText.value = text;
    copyTextButton.disabled = !text;
    ocrStatus.textContent = text ? "Text ready to copy." : "No text found. Try a clearer or larger snippet.";
  } catch (error) {
    if (version === previewVersion) {
      ocrStatus.textContent = error.message || "Text could not be extracted.";
    }
  } finally {
    if (version === previewVersion) {
      extractButton.disabled = false;
      extractButton.textContent = "Extract text";
    }
  }
}

async function openSummaryPicker() {
  if (!activeSnippet || summaryButton.disabled) {
    return;
  }
  const version = previewVersion;
  summaryResult.hidden = false;
  summaryOptions.hidden = true;
  summaryStatus.textContent = "Loading available models...";
  try {
    const getSelection = await SnapTraySummary.attachPicker(summaryProvider, summaryModel);
    if (version !== previewVersion) {
      return;
    }
    getSummarySelection = getSelection;
    summaryOptions.hidden = false;
    summaryStatus.textContent = "Choose a provider and model, then generate.";
  } catch (error) {
    if (version === previewVersion) {
      summaryStatus.textContent =
        error.message || "The available models could not be loaded.";
    }
  }
}

async function generateSnippetSummary() {
  if (!activeSnippet || summaryButton.disabled || !getSummarySelection) {
    return;
  }
  const selection = getSummarySelection();
  const snippet = activeSnippet;
  const version = previewVersion;
  summaryButton.disabled = true;
  runSummaryButton.disabled = true;
  summaryButton.textContent = "Generating...";
  summaryResult.hidden = false;
  summaryText.value = "";
  summaryText.hidden = true;
  copySummaryButton.disabled = true;
  summaryStatus.textContent = "Generating...";
  try {
    let text = ocrText.value.trim();
    if (!text) {
      text = await SnapTrayOCR.extract(
        await SnapTrayOCR.fromBlob(snippet.imageBlob)
      );
    }
    if (version !== previewVersion) {
      return;
    }
    if (!text.trim()) {
      throw new Error("No text was found in this snapshot. Try a clearer capture.");
    }
    const summary = SnapTraySummary.format(
      await SnapTraySummary.generate(
        {
          text,
          sourceUrl: snippet.sourceUrl,
          capturedAt: snippet.capturedAt,
          ...selection
        },
        (partial) => {
          if (version !== previewVersion || !partial) {
            return;
          }
          summaryText.value = partial;
          summaryText.hidden = false;
          summaryText.scrollTop = summaryText.scrollHeight;
          summaryStatus.textContent = "";
        }
      )
    );
    if (version !== previewVersion) {
      return;
    }
    summaryText.value = summary;
    summaryText.hidden = false;
    copySummaryButton.disabled = false;
    summaryStatus.textContent = "";
  } catch (error) {
    if (version === previewVersion) {
      summaryStatus.textContent =
        error.message || "The snapshot summary could not be generated.";
      summaryText.hidden = true;
    }
  } finally {
    if (version === previewVersion) {
      summaryButton.disabled = false;
      runSummaryButton.disabled = false;
      summaryButton.textContent = "AI Summary";
    }
  }
}

extractButton.addEventListener("click", extractSnippetText);
summaryButton.addEventListener("click", openSummaryPicker);
runSummaryButton.addEventListener("click", generateSnippetSummary);
copyTextButton.addEventListener("click", async () => {
  const version = previewVersion;
  try {
    if (!navigator.clipboard?.writeText) {
      throw new Error("Text clipboard writing is unavailable. Select the text and copy it manually.");
    }
    await navigator.clipboard.writeText(ocrText.value);
    if (version === previewVersion) {
      ocrStatus.textContent = "Text copied to the clipboard.";
    }
  } catch (error) {
    if (version === previewVersion) {
      ocrStatus.textContent = error.message || "Text could not be copied.";
    }
  }
});
copySummaryButton.addEventListener("click", async () => {
  const version = previewVersion;
  try {
    if (!navigator.clipboard?.writeText) {
      throw new Error("Summary clipboard writing is unavailable. Select the summary and copy it manually.");
    }
    await navigator.clipboard.writeText(summaryText.value);
    if (version === previewVersion) {
      summaryStatus.textContent = "Summary copied to the clipboard.";
    }
  } catch (error) {
    if (version === previewVersion) {
      summaryStatus.textContent = error.message || "The summary could not be copied.";
    }
  }
});

preview.addEventListener("close", () => {
  if (preview.open) {
    return;
  }
  previewVersion += 1;
  activeSnippet = null;
});
document.querySelector(".close-preview").addEventListener("click", () => preview.close());
preview.addEventListener("click", (event) => {
  if (event.target === preview) {
    preview.close();
  }
});
document.querySelector(".copy-preview").addEventListener("click", () => {
  if (activeSnippet) {
    copySnippet(activeSnippet);
  }
});
document.querySelector(".delete-preview").addEventListener("click", () => {
  if (activeSnippet) {
    deleteSnippet(activeSnippet);
  }
});
document.querySelector(".brand").addEventListener("click", (event) => event.preventDefault());

loadSnippets();
