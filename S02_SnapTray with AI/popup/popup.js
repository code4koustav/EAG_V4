const shapeOptions = [...document.querySelectorAll(".shape-option")];
const startButton = document.querySelector(".start-button");
const trayButton = document.querySelector(".tray-button");
const countLabel = document.querySelector(".saved-count");
const errorLabel = document.querySelector(".error");

function showError(error) {
  errorLabel.textContent = error;
  errorLabel.hidden = false;
}

for (const option of shapeOptions) {
  option.addEventListener("change", () => {
    for (const item of shapeOptions) {
      item.classList.toggle("selected", item.querySelector("input").checked);
    }
  });
}

SnapTrayStorage.count()
  .then((count) => {
    countLabel.textContent = `${count} ${count === 1 ? "snippet" : "snippets"} saved`;
  })
  .catch((error) => {
    countLabel.textContent = "Saved snippet count unavailable";
    showError(error.message || "Could not read saved snippets.");
  });

startButton.addEventListener("click", async () => {
  errorLabel.hidden = true;
  startButton.disabled = true;
  try {
    const shape = document.querySelector('input[name="shape"]:checked').value;
    const result = await chrome.runtime.sendMessage({ type: "START_CAPTURE", shape });
    if (!result?.ok) {
      throw new Error(result?.error || "SnapTray could not start a capture.");
    }
    window.close();
  } catch (error) {
    showError(error.message || "SnapTray could not start a capture.");
    startButton.disabled = false;
  }
});

trayButton.addEventListener("click", async () => {
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL("tray/tray.html") });
    window.close();
  } catch (error) {
    showError(error.message || "The tray could not be opened.");
  }
});
