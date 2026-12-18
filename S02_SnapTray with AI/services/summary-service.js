(() => {
  function generate(input, onPartial) {
    if (!input || typeof input.text !== "string" || !input.text.trim()) {
      return Promise.reject(
        new Error("Extract text from the snapshot before generating a summary.")
      );
    }

    return new Promise((resolve, reject) => {
      let result = null;
      let settled = false;
      const port = chrome.runtime.connect({ name: "snaptray-summary" });
      const finish = (callback, value) => {
        if (!settled) {
          settled = true;
          callback(value);
        }
      };

      port.onMessage.addListener((message) => {
        if (typeof message?.partial === "string") {
          if (typeof onPartial === "function") {
            onPartial(message.partial);
          }
        } else if (message?.result && typeof message.result.summary === "string") {
          result = message.result;
        } else if (message?.done === true) {
          port.disconnect();
          if (result) {
            finish(resolve, result);
          } else {
            finish(reject, new Error("The summary service returned an invalid response."));
          }
        } else if (typeof message?.error === "string") {
          port.disconnect();
          finish(reject, new Error(message.error));
        }
      });
      port.onDisconnect.addListener(() => {
        finish(reject, new Error("The summary connection closed unexpectedly. Try again."));
      });
      port.postMessage({
        type: "STREAM_SUMMARY",
        text: input.text,
        sourceUrl: input.sourceUrl || "",
        capturedAt: input.capturedAt || "",
        provider: input.provider || "",
        model: input.model || ""
      });
    });
  }

  async function loadOptions() {
    const result = await chrome.runtime.sendMessage({ type: "GET_SUMMARY_OPTIONS" });
    if (!result?.ok || !Array.isArray(result.providers) || !result.providers.length) {
      throw new Error(result?.error || "No AI provider is available.");
    }
    return result;
  }

  // Fills the provider and model selects and returns a getter for the current choice.
  async function attachPicker(providerSelect, modelSelect) {
    const { providers, defaultProvider } = await loadOptions();
    const fillModels = () => {
      const provider = providers.find((entry) => entry.id === providerSelect.value);
      modelSelect.replaceChildren(
        ...(provider?.models || []).map((name) => new Option(name, name))
      );
      modelSelect.value = provider?.defaultModel || "";
    };
    providerSelect.replaceChildren(
      ...providers.map((entry) => new Option(entry.label || entry.id, entry.id))
    );
    providerSelect.value = providers.some((entry) => entry.id === defaultProvider)
      ? defaultProvider
      : providers[0].id;
    providerSelect.onchange = fillModels;
    fillModels();
    return () => ({ provider: providerSelect.value, model: modelSelect.value });
  }

  // Turns the validated summary object into readable plain text.
  function format(result) {
    const lines = [result.summary];
    const section = (title, items) => {
      if (Array.isArray(items) && items.length) {
        lines.push("", `${title}:`, ...items.map((item) => `• ${item}`));
      }
    };
    section("Key points", result.key_points);
    section("Action items", result.action_items);
    return lines.join("\n");
  }

  self.SnapTraySummary = { generate, attachPicker, format };
})();
