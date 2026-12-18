(() => {
  async function extract(imageDataUrl) {
    if (typeof imageDataUrl !== "string" ||
        !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(imageDataUrl)) {
      throw new Error("Choose a valid PNG snippet to extract text.");
    }
    const result = await chrome.runtime.sendMessage({ type: "EXTRACT_TEXT", imageDataUrl });
    if (!result?.ok || typeof result.text !== "string") {
      throw new Error(result?.error || "Text could not be extracted from this snippet.");
    }
    return result.text;
  }

  function fromBlob(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error("The snippet image could not be read."));
      reader.onabort = () => reject(new Error("Reading the snippet image was cancelled."));
      reader.readAsDataURL(blob);
    });
  }

  self.SnapTrayOCR = { extract, fromBlob };
})();
