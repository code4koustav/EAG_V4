"use strict";

const $ = (id) => document.getElementById(id);

const form = $("run-form");
const promptEl = $("prompt");
const runBtn = $("run-btn");
const statusEl = $("status");
const stepsEl = $("steps");
const logCard = $("log-card");
const errorEl = $("error");
const resultEl = $("result");

const state = { chart: null, mode: "candles" };

// ---------- Helpers ----------

function esc(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inline(text) {
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`(.+?)`/g, "<code>$1</code>");
}

// Minimal markdown: headings, bullet/numbered lists, bold, code.
function renderMarkdown(md) {
  const out = [];
  let list = null;

  const closeList = () => {
    if (list) {
      out.push(`</${list}>`);
      list = null;
    }
  };

  const openList = (type) => {
    if (list !== type) {
      closeList();
      out.push(`<${type}>`);
      list = type;
    }
  };

  for (const raw of md.split("\n")) {
    const line = raw.trimEnd();
    let m;

    if (!line.trim()) {
      closeList();
    } else if ((m = line.match(/^(#{1,4})\s+(.*)/))) {
      closeList();
      const level = Math.min(m[1].length + 2, 5);
      out.push(`<h${level}>${inline(m[2])}</h${level}>`);
    } else if ((m = line.match(/^\s*[-*]\s+(.*)/))) {
      openList("ul");
      out.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = line.match(/^\s*\d+\.\s+(.*)/))) {
      openList("ol");
      out.push(`<li>${inline(m[1])}</li>`);
    } else {
      closeList();
      out.push(`<p>${inline(line)}</p>`);
    }
  }

  closeList();
  return out.join("");
}

function pct(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return "n/a";
  return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function signClass(value) {
  if (value === null || value === undefined) return "flat";
  return value > 0 ? "up" : value < 0 ? "down" : "flat";
}

function currencyFor(ticker) {
  if (/\.(NS|BO)$/i.test(ticker)) return "\u20B9";
  if (!ticker.includes(".")) return "$";
  return "";
}

function compact(value) {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

function safeUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

// ---------- Progress tracker ----------

const STAGES = [
  { id: "intent", label: "Understand" },
  { id: "ticker", label: "Ticker" },
  { id: "prices", label: "Prices", tool: "fetch_stock_history" },
  { id: "movement", label: "Movement", tool: "calculate_price_movement" },
  { id: "news", label: "News", tool: "fetch_financial_news" },
  { id: "correlate", label: "Correlate", tool: "correlate_news_prices" },
  { id: "summary", label: "Summary" },
];

const STAGE_BY_TOOL = Object.fromEntries(STAGES.filter((s) => s.tool).map((s) => [s.tool, s.id]));
const stageState = {};
let currentStage = null;
let guessedStage = null;

// While the model is deciding, show the next expected stage as active so the
// tracker never looks frozen. It is corrected when the real tool call arrives.
function guessNextStage() {
  const next = STAGES.slice(2).find((s) => !stageState[s.id]);
  guessedStage = next ? next.id : null;
  if (next) setStage(next.id, "active");
}

function renderTracker() {
  const list = $("tracker");
  list.innerHTML = "";

  for (const stage of STAGES) {
    const li = document.createElement("li");
    li.dataset.stage = stage.id;
    li.dataset.state = stageState[stage.id] || "pending";
    const icon = document.createElement("span");
    icon.className = "icon";
    icon.textContent = li.dataset.state === "done" ? "\u2713" : li.dataset.state === "failed" ? "\u2715" : "";
    li.append(icon, stage.label);
    list.appendChild(li);
  }
}

function setStage(id, value) {
  stageState[id] = value;
  renderTracker();
}

function resetTracker() {
  for (const stage of STAGES) delete stageState[stage.id];
  currentStage = null;
  guessedStage = null;
  $("tracker").hidden = false;
  setStage("intent", "active");
}

function trackLog(text) {
  let m;

  if (text.startsWith("[TICKER]")) {
    if (stageState.intent === "active") stageState.intent = "done";
    if (text.includes("Lookup failed")) setStage("ticker", "failed");
    else if (/confirmed|Resolved|Falling back/.test(text)) setStage("ticker", "done");
    else if (stageState.ticker !== "done") setStage("ticker", "active");
  } else if (text.startsWith("[STEP 2]")) {
    if (stageState.intent === "active") stageState.intent = "done";
    if (stageState.ticker === "active") stageState.ticker = "done";
    else if (!stageState.ticker) stageState.ticker = "skipped";
    guessNextStage();
  } else if ((m = text.match(/^\[TOOL CALL\]\s+(\w+)/)) && STAGE_BY_TOOL[m[1]]) {
    if (stageState.ticker === "active") stageState.ticker = "done";
    if (!stageState.ticker) stageState.ticker = "skipped";

    const actual = STAGE_BY_TOOL[m[1]];

    if (guessedStage && guessedStage !== actual && stageState[guessedStage] === "active") {
      delete stageState[guessedStage];
    }

    guessedStage = null;
    currentStage = actual;
    setStage(currentStage, "active");
  } else if ((m = text.match(/"status": "(success|error)"/)) && currentStage) {
    setStage(currentStage, m[1] === "success" ? "done" : "failed");
    currentStage = null;
    guessNextStage();
  } else if (text.startsWith("[AGENT] Final response") || text.includes("Requesting final summary")) {
    if (guessedStage && guessedStage !== "summary" && stageState[guessedStage] === "active") {
      delete stageState[guessedStage];
    }

    guessedStage = null;
    setStage("summary", "active");
  }
}

function finishTracker(missingTools) {
  const missingStages = new Set((missingTools || []).map((t) => STAGE_BY_TOOL[t]));

  // A stage that was only a guess and never really ran is not "done".
  if (guessedStage && guessedStage !== "summary" && stageState[guessedStage] === "active") {
    delete stageState[guessedStage];
  }

  for (const stage of STAGES) {
    const current = stageState[stage.id];

    if (stage.id === "summary" || current === "active") stageState[stage.id] = "done";
    else if (!current) stageState[stage.id] = missingStages.has(stage.id) ? "failed" : "skipped";
  }

  guessedStage = null;
  renderTracker();
}

function failTracker() {
  for (const stage of STAGES) {
    if (stageState[stage.id] === "active") stageState[stage.id] = "failed";
  }

  renderTracker();
}

// ---------- Live execution log ----------

function lineClass(text) {
  if (/^=+$|^-+$/.test(text.trim())) return "rule";
  if (text.startsWith("[STEP")) return "step";
  if (text.startsWith("[TOOL CALL]")) return "tool";
  if (text.startsWith("[REASONING]") || text.startsWith("[THINKING]")) return "reason";
  if (text.startsWith("[TICKER]")) return "ticker";
  if (text.startsWith("[TOOL RESULT]")) return "result";
  if (text.startsWith("[AGENT]")) return "agent";
  if (text.startsWith("==========") || text.includes("EXECUTION ERROR")) return "step";
  if (/"status": "error"/.test(text)) return "fail";
  return "";
}

function appendStep(text) {
  const nearBottom = stepsEl.scrollHeight - stepsEl.scrollTop - stepsEl.clientHeight < 40;

  const div = document.createElement("div");
  div.textContent = text;
  div.className = lineClass(text);
  stepsEl.appendChild(div);

  $("log-count").textContent = `(${stepsEl.children.length} lines)`;

  if (nearBottom) stepsEl.scrollTop = stepsEl.scrollHeight;
  trackLog(text);
}

// ---------- Result: header, stats, news ----------

function addChip(parent, label, kind = "") {
  const span = document.createElement("span");
  span.className = `chip ${kind}`.trim();
  span.textContent = label;
  parent.appendChild(span);
}

function renderHeader(data) {
  const intent = data.intent;
  const chart = data.chart;

  $("q-company").textContent = intent.company_name;

  const chips = $("chips");
  chips.innerHTML = "";

  const badge = document.createElement("span");
  badge.className = `badge ${intent.stock_ticker === "UNRESOLVED" ? "warn" : ""}`.trim();
  badge.textContent = intent.stock_ticker;
  chips.appendChild(badge);

  if (data.missing_tools.length) {
    addChip(chips, `not completed: ${data.missing_tools.join(", ")}`, "warn");
  }

  const quote = $("quote-price");

  if (!chart || !chart.prices.length) {
    quote.hidden = true;
    return;
  }

  const cur = currencyFor(chart.ticker);
  const last = chart.prices[chart.prices.length - 1];

  quote.hidden = false;
  $("q-close").textContent = `${cur}${last.close.toFixed(2)}`;
  const pill = $("q-change");
  pill.className = `pill ${signClass(last.change_pct)}`;
  pill.textContent = `${last.change_pct > 0 ? "\u25B2" : last.change_pct < 0 ? "\u25BC" : ""} ${pct(last.change_pct)}`.trim();
  $("q-date").textContent = `last session ${last.date}`;
}

function renderStats(chart) {
  const stats = $("stats");

  if (!chart || chart.prices.length < 2) {
    stats.hidden = true;
    return;
  }

  const cur = currencyFor(chart.ticker);
  const prices = chart.prices;
  const first = prices[0];
  const last = prices[prices.length - 1];
  const change = ((last.close - first.close) / first.close) * 100;
  const high = prices.reduce((a, b) => (b.high > a.high ? b : a));
  const low = prices.reduce((a, b) => (b.low < a.low ? b : a));
  const avgVolume = prices.reduce((sum, p) => sum + p.volume, 0) / prices.length;

  const items = [
    { name: "Last close", value: `${cur}${last.close.toFixed(2)}`, note: last.date },
    { name: `${chart.days}-day change`, value: pct(change), cls: signClass(change), note: `from ${cur}${first.close.toFixed(2)}` },
    { name: "Period high", value: `${cur}${high.high.toFixed(2)}`, note: high.date },
    { name: "Period low", value: `${cur}${low.low.toFixed(2)}`, note: low.date },
    { name: "Avg volume", value: compact(avgVolume), note: "shares / day" },
  ];

  stats.innerHTML = items
    .map((item) =>
      `<div class="stat"><div class="name">${esc(item.name)}</div>` +
      `<div class="value ${item.cls || ""}">${esc(item.value)}</div>` +
      `<div class="note">${esc(item.note)}</div></div>`)
    .join("");

  stats.hidden = false;
}

function renderNews(chart) {
  const card = $("news-card");
  const list = $("news-list");
  const items = chart ? [...chart.news].sort((a, b) => b.date.localeCompare(a.date)) : [];

  list.innerHTML = "";
  card.hidden = items.length === 0;
  $("two-col").classList.toggle("single", items.length === 0);

  for (const item of items) {
    const li = document.createElement("li");
    li.className = "news-item";

    const url = item.url ? safeUrl(item.url) : null;
    const title = esc(item.title || "(untitled)");
    const titleHtml = url
      ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${title}</a>`
      : `<span class="title">${title}</span>`;

    li.innerHTML =
      `<div class="meta">${esc(item.date)}${item.source ? " \u00B7 " + esc(item.source) : ""}</div>` +
      titleHtml +
      `<div class="moves">` +
      `<span class="mv">Same day <b class="${signClass(item.same_day_change_pct)}">${pct(item.same_day_change_pct)}</b></span>` +
      `<span class="mv">Next day <b class="${signClass(item.next_day_change_pct)}">${pct(item.next_day_change_pct)}</b></span>` +
      `</div>`;

    list.appendChild(li);
  }
}

// ---------- Chart ----------

function renderChart() {
  const chart = state.chart;
  const card = $("chart-card");

  if (!chart || chart.prices.length < 2) {
    card.hidden = true;
    return;
  }

  card.hidden = false;
  $("chart-title").textContent = `${chart.ticker} \u00B7 last ${chart.days} days`;

  const prices = chart.prices;
  const n = prices.length;
  const cur = currencyFor(chart.ticker);
  const candles = state.mode === "candles";

  const W = 880, H = 396;
  const padL = 60, padR = 66;
  const priceTop = 14, priceBot = 280;
  const volTop = 298, volBot = 350;
  const labelY = 376;
  const innerW = W - padL - padR;
  const step = innerW / n;
  const bodyW = Math.max(2, Math.min(18, step * 0.62));

  const x = (i) => padL + step * (i + 0.5);

  let lo = Math.min(...prices.map((p) => (candles ? p.low : p.close)));
  let hi = Math.max(...prices.map((p) => (candles ? p.high : p.close)));
  const margin = (hi - lo || hi * 0.02) * 0.08;
  lo -= margin;
  hi += margin;

  const y = (v) => priceTop + (1 - (v - lo) / (hi - lo)) * (priceBot - priceTop);
  const maxVol = Math.max(...prices.map((p) => p.volume), 1);
  const vy = (v) => volBot - (v / maxVol) * (volBot - volTop);
  const decimals = hi - lo > 40 ? 0 : 2;

  const first = prices[0];
  const last = prices[n - 1];
  const trendUp = last.close >= first.close;
  const trendColor = trendUp ? "#22c55e" : "#ef4444";

  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(chart.ticker)} price chart">`;
  svg += `<defs><linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${trendColor}" stop-opacity=".30"/>` +
    `<stop offset="1" stop-color="${trendColor}" stop-opacity="0"/></linearGradient></defs>`;

  for (let i = 0; i <= 4; i++) {
    const value = lo + ((hi - lo) * i) / 4;
    svg += `<line x1="${padL}" x2="${W - padR}" y1="${y(value)}" y2="${y(value)}" stroke="#fff" stroke-opacity=".06"/>` +
      `<text x="${padL - 8}" y="${y(value) + 4}" text-anchor="end">${value.toFixed(decimals)}</text>`;
  }

  const ticks = Math.min(7, n);
  for (let i = 0; i < ticks; i++) {
    const idx = Math.round((i / Math.max(ticks - 1, 1)) * (n - 1));
    svg += `<text x="${x(idx)}" y="${labelY}" text-anchor="middle">${prices[idx].date.slice(5)}</text>`;
  }

  // Volume bars
  prices.forEach((p, i) => {
    const up = p.close >= p.open;
    svg += `<rect x="${x(i) - bodyW / 2}" y="${vy(p.volume)}" width="${bodyW}" height="${Math.max(volBot - vy(p.volume), 1)}" ` +
      `rx="1.5" fill="${up ? "#22c55e" : "#ef4444"}" opacity=".45"/>`;
  });

  if (candles) {
    prices.forEach((p, i) => {
      const up = p.close >= p.open;
      const color = up ? "#22c55e" : "#ef4444";
      const top = y(Math.max(p.open, p.close));
      const bottom = y(Math.min(p.open, p.close));
      svg += `<line x1="${x(i)}" x2="${x(i)}" y1="${y(p.high)}" y2="${y(p.low)}" stroke="${color}" stroke-width="1.6"/>` +
        `<rect x="${x(i) - bodyW / 2}" y="${top}" width="${bodyW}" height="${Math.max(bottom - top, 1.5)}" rx="1.5" fill="${color}"/>`;
    });
  } else {
    const path = prices.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.close).toFixed(1)}`).join(" ");
    svg += `<path d="${path} L${x(n - 1).toFixed(1)},${priceBot} L${x(0).toFixed(1)},${priceBot} Z" fill="url(#areaGrad)"/>` +
      `<path d="${path}" fill="none" stroke="${trendColor}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`;
  }

  // Last-price tag
  const ly = y(last.close);
  svg += `<line x1="${padL}" x2="${W - padR}" y1="${ly}" y2="${ly}" stroke="${trendColor}" stroke-dasharray="4 4" stroke-opacity=".7"/>` +
    `<rect x="${W - padR + 2}" y="${ly - 10}" width="60" height="20" rx="5" fill="${trendColor}"/>` +
    `<text x="${W - padR + 32}" y="${ly + 4}" text-anchor="middle" style="fill:#04121a;font-weight:700">${last.close.toFixed(2)}</text>`;

  // News published on (or just before) a trading day
  const newsByIndex = new Map();
  for (const item of chart.news) {
    const idx = prices.findIndex((p) => p.date >= item.date);
    if (idx >= 0) {
      if (!newsByIndex.has(idx)) newsByIndex.set(idx, []);
      newsByIndex.get(idx).push(item);
    }
  }

  for (const idx of newsByIndex.keys()) {
    svg += `<line x1="${x(idx)}" x2="${x(idx)}" y1="${priceTop}" y2="${priceBot}" stroke="#fbbf24" stroke-opacity=".18" stroke-dasharray="3 4"/>` +
      `<circle cx="${x(idx)}" cy="${priceBot - 8}" r="5" fill="#fbbf24" stroke="#0b1120" stroke-width="2"/>`;
  }

  svg += `<line id="hover-line" y1="${priceTop}" y2="${volBot}" stroke="#9aa5b5" stroke-opacity=".7" stroke-dasharray="4 3" display="none"/>` +
    `<rect id="hover-area" x="${padL}" y="${priceTop}" width="${innerW}" height="${volBot - priceTop}" fill="transparent"/></svg>` +
    `<div id="tooltip" class="tooltip" hidden></div>`;

  const wrap = $("chart");
  wrap.innerHTML = `<div class="chart-inner">${svg}</div>`;

  const svgEl = wrap.querySelector("svg");
  const area = $("hover-area");
  const line = $("hover-line");
  const tooltip = $("tooltip");

  area.addEventListener("pointermove", (event) => {
    const rect = svgEl.getBoundingClientRect();
    const svgX = ((event.clientX - rect.left) / rect.width) * W;
    const idx = Math.max(0, Math.min(n - 1, Math.floor((svgX - padL) / step)));
    const p = prices[idx];

    line.setAttribute("x1", x(idx));
    line.setAttribute("x2", x(idx));
    line.removeAttribute("display");

    const row = (label, value, cls = "") => `<div class="row"><span>${label}</span><span class="${cls}">${value}</span></div>`;

    let html = `<strong>${esc(p.date)}</strong>` +
      row("Open", cur + p.open.toFixed(2)) +
      row("High", cur + p.high.toFixed(2)) +
      row("Low", cur + p.low.toFixed(2)) +
      row("Close", cur + p.close.toFixed(2)) +
      row("Change", pct(p.change_pct), signClass(p.change_pct)) +
      row("Volume", compact(p.volume));

    for (const item of newsByIndex.get(idx) || []) {
      html += `<div class="news">\u25CF ${esc(item.title || "")}<br>` +
        `<span class="sub">next day </span><span class="${signClass(item.next_day_change_pct)}">${pct(item.next_day_change_pct)}</span></div>`;
    }

    tooltip.innerHTML = html;
    tooltip.hidden = false;

    const px = (x(idx) / W) * rect.width;
    const flip = idx > n * 0.55;
    tooltip.style.left = `${flip ? px - tooltip.offsetWidth - 14 : px + 14}px`;
    tooltip.style.top = "8px";
  });

  area.addEventListener("pointerleave", () => {
    line.setAttribute("display", "none");
    tooltip.hidden = true;
  });
}

document.querySelectorAll(".toggle button").forEach((button) => {
  button.addEventListener("click", () => {
    state.mode = button.dataset.mode;
    document.querySelectorAll(".toggle button").forEach((b) => b.classList.toggle("on", b === button));
    renderChart();
  });
});

// ---------- Result ----------

function renderResult(data) {
  state.chart = data.chart;

  renderHeader(data);
  renderStats(data.chart);
  renderChart();
  renderNews(data.chart);

  $("answer").innerHTML = data.final_answer
    ? renderMarkdown(data.final_answer)
    : "<p class='sub'>The agent did not produce a final response.</p>";

  finishTracker(data.missing_tools);
  resultEl.hidden = false;

  resultEl.scrollIntoView({ behavior: "smooth", block: "start" });
}

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
}

// ---------- Run ----------

function handleEvent(event) {
  if (event.type === "log") appendStep(event.text);
  else if (event.type === "result") renderResult(event.data);
  else if (event.type === "error") {
    showError(event.message);
    failTracker();
  }
}

async function runAnalysis(prompt) {
  const response = await fetch("/api/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt }),
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${response.status})`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) handleEvent(JSON.parse(line));
    }
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const prompt = promptEl.value.trim();
  if (!prompt) {
    showError("Please enter a research query.");
    return;
  }

  errorEl.hidden = true;
  resultEl.hidden = true;
  stepsEl.innerHTML = "";
  $("log-count").textContent = "";
  logCard.hidden = false;
  logCard.open = true;
  runBtn.disabled = true;
  $("live-badge").hidden = false;
  statusEl.textContent = "Running... this can take a minute or two.";
  resetTracker();
  $("tracker").scrollIntoView({ behavior: "smooth", block: "center" });

  try {
    await runAnalysis(prompt);
    statusEl.textContent = "Done.";
  } catch (err) {
    showError(err.message);
    failTracker();
    statusEl.textContent = "";
  } finally {
    runBtn.disabled = false;
    $("live-badge").hidden = true;
  }
});

promptEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
    form.requestSubmit();
  }
});
