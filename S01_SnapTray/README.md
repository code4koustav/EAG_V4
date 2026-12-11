# youtube video link - https://youtu.be/fkG-JT6RKmU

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
3. Click **Capture**. The cropped PNG is saved with the page URL and capture time; Circle and Freeform keep transparency outside the selected shape.
4. Alternatively, click **Extract text** after selecting a region. This saves the snippet and shows extracted English text on the current webpage without opening the tray. Click **Copy text**, select another region, or click **Done** to close the overlay.
5. Click **Open tray** to browse saved cards. Open a card for its full source URL, **Copy image**, **Extract text**, or **Delete**. Extracted text appears in the preview with a **Copy text** button.
6. Reload the tray or restart Chrome and confirm saved snippets remain. Try the extension on a `chrome://` page to see the unsupported-page message.

## Offline text extraction

OCR uses bundled Tesseract.js and English language data entirely within the extension. Images and text are never sent to an external service, including on the first extraction. Recognition may take several seconds and works best with clear, upright, printed English text. Blank images report that no text was found; failures are shown beside the extraction controls and can be retried. Only images are saved: extracted text is displayed for copying and is not stored.

Copying text on a webpage can be restricted by its clipboard policy, particularly on HTTP pages. If copying is unavailable, select the extracted text and copy it manually, or extract it again from the tray.

## Development

The runtime files in `vendor/ocr` are bundled and include third-party licenses. To refresh these files from the pinned dependencies, run `npm ci --ignore-scripts` followed by `npm run vendor:ocr` (requires internet access for dependency and license downloads). For browser regression checks, install the test browser with `npx playwright install chromium`, then run `npm test`. Tests use a temporary browser profile and verify OCR with network access disabled.

## Limitations

Chrome restricts extension injection and visible-tab capture on internal pages, the Web Store, and some protected content. Image clipboard writes also depend on Chrome clipboard support and user activation; failures are reported in the tray. Captures are stored only in this browser profile and are not synced.

## Permissions

The extension requests `activeTab`, `scripting`, and `offscreen`. It injects the selection UI after the user starts a capture and stores snippet records in extension-local IndexedDB. The offscreen permission runs a local OCR worker, which is closed after each extraction. Its content security policy permits local WebAssembly for OCR, but does not allow remote scripts or OCR network services.
