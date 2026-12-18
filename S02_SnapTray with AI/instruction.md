SnapTray --- Chrome Extension Implementation Instructions
1. Project Overview
1.1 Product name
SnapTray --- Smart Visual Clipboard
1.2 Product objective
Build a lightweight Google Chrome extension that lets a user capture
selected portions of a webpage, keep those captures in a persistent
visual tray, automatically assign each capture to a simple category,
group captures by category, and retain the source webpage URL.

The extension is intended for a class assignment. Prioritize a reliable,
polished, easy-to-demonstrate implementation over advanced
functionality.
1.3 Core user story
As a Chrome user, I want to capture a rectangular, circular, or freeform
portion of the current webpage, have it saved automatically in my
SnapTray, see it grouped under a suitable category, and be able to
identify the webpage from which it came.
1.4 In-scope features
1. Rectangular, circular, and freeform snipping.
2. A persistent visual tray containing captured snippets.
3. Automatic categorization into a small fixed set of categories.
4. Category-based grouping and filtering in the tray.
5. Source URL and capture timestamp stored with every snippet.
1.5 Explicitly out of scope
Do not implement: - AI/LLM-based categorization or semantic search. -
OCR-based text extraction or search. - Cloud sync, user accounts, or a
backend server. - Sharing, collaboration, or team workspaces. -
Annotation tools, drawing, or image editing beyond clipping/masking. -
Full-page capture unless it is trivial and does not delay the core
features. - Complex tagging, nested folders, or user-defined
categories. - Analytics or telemetry.

Do not add features simply because they seem useful. Keep the project
focused on the five in-scope capabilities.
2. Recommended Technology and Architecture
Use the simplest maintainable implementation compatible with Chrome
Extension Manifest V3.
2.1 Recommended stack
- Platform: Google Chrome Extension, Manifest V3.
- Language: JavaScript, HTML, and CSS.
- UI: Vanilla HTML/CSS/JavaScript is preferred for simplicity. Use
  React only if the project starter already uses it.
- Capture: chrome.tabs.captureVisibleTab() for capturing the
  visible tab.
- Selection overlay: A content script that displays the selection
  interface over the webpage.
- Image processing: HTML Canvas API for cropping and applying
  circular/freeform masks.
- Persistence: IndexedDB for screenshot blobs and metadata.
- Extension settings and small preferences: chrome.storage.local
  if needed.
- Background coordination: Manifest V3 service worker.
Avoid introducing a database server or external API.
2.2 Suggested component structure
Organize the code into clear modules. Adapt filenames to the existing
repository if one already exists.
snaptray/
├── manifest.json
├── background/
│   └── service-worker.js
├── content/
│   ├── selection-overlay.js
│   └── selection-overlay.css
├── popup/
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
├── tray/
│   ├── tray.html
│   ├── tray.css
│   └── tray.js
├── services/
│   ├── capture-service.js
│   ├── image-processing.js
│   ├── storage-service.js
│   └── categorization-service.js
├── assets/
│   └── icons/
└── README.md
The exact structure may be adjusted, but keep capture, image processing,
storage, categorization, and UI responsibilities separate.
2.3 Architecture flow
1. The user clicks the SnapTray extension icon.
2. The extension popup opens.
3. The user chooses a selection shape: Rectangle, Circle, or Freeform.
4. The background service worker coordinates capture and injects or
   activates the selection overlay.
5. The content script lets the user select an area on the webpage.
6. The extension captures the visible tab and crops the selected region
   using Canvas.
7. For circle and freeform modes, Canvas applies a transparent mask
   outside the selected shape.
8. The capture service obtains the active tab URL and capture
   timestamp.
9. The categorization service assigns one category using lightweight
   local heuristics.
10. The storage service saves the image and its metadata in IndexedDB.
11. The user can open the tray and view the new snippet in the
    appropriate category.
Important implementation detail: captureVisibleTab() captures a
rectangular image of the visible tab. The extension must map the
selection overlay's viewport coordinates to the captured bitmap
dimensions before cropping. Account for devicePixelRatio and browser
zoom where possible. Test this carefully.
3. UI and Visual Design Requirements
3.1 Overall design direction
Create a clean, modern, lightweight productivity interface. The UI
should feel like a polished Chrome utility rather than a large web
application.

Design principles: - Use a neutral light background. - Use a restrained
blue or indigo accent for primary actions. - Use dark text with muted
grey secondary text. - Use rounded corners consistently, but avoid
excessive pill-shaped controls. - Use subtle borders and shadows. - Use
consistent spacing and readable typography. - Keep controls discoverable
and labels explicit. - Make the interface responsive within Chrome popup
dimensions and in a full tray page or side panel.

Suggested visual tokens (adjust if the existing project has a design
system): - App background: #F7F8FA - Surface/card: #FFFFFF - Primary
text: #172033 - Secondary text: #667085 - Border: #E5E7EB -
Primary accent: #3659D9 - Success: #16845B - Border radius:
10--14px - Use a system font stack such as
Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif.

Do not use emoji as the main interface icons. Use simple inline SVG
icons or a small consistent icon set if one is already installed.
3.2 Extension popup
When the user clicks the Chrome extension icon, show a compact popup.

Required layout: - Header: SnapTray icon and product name. - A short
helper line: "Capture and keep useful snippets." - A primary action
labelled Start snipping. - Three clearly visible shape options: -
Rectangle - Circle - Freeform - A secondary action labelled Open
tray. - A small count such as "12 snippets saved" if the count is
available.

Interaction: - The user chooses a shape and clicks Start snipping, or
selects a shape first and then starts. - The popup should close when
capture begins if required by Chrome's popup lifecycle. - Open tray
navigates to the extension's tray page.

Success criteria: - Popup opens reliably from the extension icon. - All
three selection modes are clearly labelled and selectable. - Start
snipping activates the chosen mode. - Open tray opens the tray
interface. - The saved snippet count reflects the actual number of
stored records.
3.3 Selection overlay
The selection UI appears on top of the active webpage.

Required appearance: - A subtle semi-transparent dark overlay over the
page. - A compact floating toolbar near the top or near the selection,
without obscuring the selected content. - Toolbar displays the active
mode and concise instructions, such as "Drag to select an area". - A
visible selection outline with a clear accent border. - Buttons:
Cancel and Capture. Capture should be disabled until a valid
selection exists. - Escape key cancels the selection. - Cursor changes
appropriately while selecting.

Selection modes: - Rectangle: User clicks and drags to create a
rectangular selection. - Circle: User clicks and drags to define a
circular selection. The resulting saved image should retain the circular
region and have transparency outside the circle. - Freeform: User
clicks and drags to draw a freeform path. Close the path when the user
releases the pointer; the resulting image should retain the selected
shape and have transparency outside it.

Usability requirements: - Prevent accidental page scrolling or text
selection while the selection overlay is active. - Ensure the overlay is
removed after capture or cancellation. - Do not leave event listeners or
injected UI behind after the operation. - Handle a zero-size or
extremely small selection gracefully with a helpful message.

Success criteria: - All three shapes can be drawn using mouse input. -
The selection preview matches the area that will be captured. - Cancel
and Escape exit cleanly without saving anything. - Capture saves only
the selected region. - Circle and freeform captures have transparent
pixels outside the selected shape. - The underlying webpage returns to
normal interaction after capture or cancellation.
3.4 Visual tray page
The tray is the main interface for browsing saved snippets. Prefer
opening it as a dedicated extension page or side panel if the chosen
implementation supports it reliably. A full extension tab is acceptable
and easier to implement.

Required layout:

Top header - SnapTray logo/name on the left. - Subtitle: "Your
captured snippets, all in one place." - Total snippet count on the
right.

Category navigation - All - Code - Text - Image - Chart - Diagram -
Other

Show a count beside each category when possible. The selected category
must be visually distinct.

Snippet grid - Display snippets in a responsive card grid. - Each
card contains: - Image thumbnail, preserving transparency where
applicable. - Automatically assigned category label. - Source domain or
shortened URL. - Capture date/time in a subtle style. - A copy button. -
A delete button. - Use a consistent thumbnail area and card
dimensions. - Clicking a card may open a larger preview or detail view.
Keep this simple.

Empty state When no snippets exist, show a friendly empty state: - A
simple visual/icon. - Heading: "Your tray is empty" - Supporting text:
"Capture a snippet from any webpage to see it here." - A clear
instruction to click the SnapTray extension icon.

No-results state If a category has no snippets, show "No snippets in
this category yet" and a short hint to capture something.

Success criteria: - Tray displays all saved snippets after reopening
Chrome or reloading the extension. - Category navigation filters the
grid correctly. - Each card displays its category, source, and capture
time. - Copy copies the image to the clipboard where supported; if image
clipboard writing is unavailable, show a clear fallback or error rather
than silently failing. - Delete removes the selected snippet from
IndexedDB and updates the visible grid and counts. - Empty and
no-results states render correctly. - The layout remains usable at
typical desktop and narrow extension widths.
3.5 Snippet detail / preview
When a user clicks a snippet card, show a simple larger preview.

Include: - Larger image preview. - Category. - Full source URL,
clickable to open in a new tab. - Capture date and time. - Copy image
action. - Delete action. - Close/back action.

Success criteria: - Preview shows the correct image and metadata. -
Source link opens the original page. - Copy and delete actions work from
the preview. - Closing the preview returns the user to the same category
and scroll position where practical.
4. Functional Implementation Steps and Success Criteria
Implement in the sequence below. Do not move to the next step until the
current step meets its success criteria.
Step 1 --- Inspect the repository and establish the baseline
Tasks: 1. Inspect the existing project files and identify the current
framework, build process, and package manager. 2. If the repository is
empty, initialize a minimal Chrome Extension project. 3. Do not
overwrite existing working code without understanding it. 4. Create a
short implementation plan and identify any required permissions. 5. Keep
dependencies minimal.

Deliverable: - A working project skeleton. - A short note describing the
project structure and how to load it in Chrome.

Success criteria: - The project structure is clear. - Existing files and
conventions are respected. - The extension can be loaded as an unpacked
extension, even if the UI is initially minimal. - No unnecessary
dependencies are added.
Step 2 --- Create the Manifest V3 extension shell
Tasks: 1. Create or update manifest.json. 2. Define the extension
name, description, version, icons, popup entry point, background service
worker, and content scripts as required. 3. Request only the permissions
needed for the implementation. Likely permissions may include
activeTab, scripting, storage, and access to the relevant tab
APIs. Use the narrowest permissions possible. 4. Avoid broad host
permissions unless they are genuinely required. 5. Ensure all referenced
paths exist.

Deliverable: - A valid Manifest V3 extension that loads in Chrome.

Success criteria: - Chrome loads the extension without manifest
errors. - The extension icon appears in the toolbar. - Clicking the icon
opens the popup. - No unnecessary permissions are requested. - No errors
appear in the extension service worker console during basic startup.
Step 3 --- Build the popup UI
Tasks: 1. Implement the popup layout described in Section 3.2. 2. Add
the three shape selection controls. 3. Add Start snipping and Open tray
actions. 4. Add a saved-snippet count. 5. Add clear hover, focus,
selected, and disabled states. 6. Keep the popup compact and visually
consistent.

Deliverable: - A functional popup UI with working navigation and
selection state.

Success criteria: - Popup looks polished and matches the design
requirements. - Rectangle, Circle, and Freeform can be selected. - Start
snipping passes the selected mode to the capture flow. - Open tray
navigates to the tray page. - Popup has no broken controls or console
errors.
Step 4 --- Implement the selection overlay
Tasks: 1. Create the content-script selection overlay. 2. Add the
darkened backdrop and floating toolbar. 3. Implement pointer-based
drawing for rectangle mode. 4. Implement circle mode using a
drag-defined circular region. 5. Implement freeform mode using a pointer
path. 6. Add Capture and Cancel controls. 7. Add Escape-key
cancellation. 8. Prevent page scrolling and text selection only while
the overlay is active. 9. Clean up the overlay and event listeners after
completion.

Deliverable: - A selection overlay that supports all three shapes.

Success criteria: - Rectangle, circle, and freeform selections can be
drawn. - The selection outline is visible and tracks pointer movement. -
Invalid or tiny selections cannot be captured. - Cancel and Escape
remove the overlay. - Normal webpage interaction is restored after the
overlay closes. - The overlay works on ordinary webpages without
breaking page layout.
Step 5 --- Implement screenshot capture and image processing
Tasks: 1. Capture the active visible tab using the appropriate Chrome
API. 2. Record the selection coordinates from the overlay. 3. Convert
viewport coordinates to screenshot bitmap coordinates, accounting for
device pixel ratio and zoom as far as practical. 4. Crop the captured
screenshot to the selected bounding box using Canvas. 5. For circle
mode, clip the crop to a circular path. 6. For freeform mode, clip the
crop to the recorded freeform path. 7. Export the processed image as a
PNG blob so transparent regions remain transparent. 8. Validate image
dimensions and handle capture failures.

Deliverable: - A capture service that returns the selected region as an
image blob.

Success criteria: - The saved image matches the selected webpage
region. - Rectangle captures have the expected rectangular crop. -
Circle and freeform captures have transparent backgrounds outside their
selection. - Cropping is correctly aligned on common display scaling
settings. - Capture errors are handled with a visible message. - The
extension does not save the entire screenshot when only a selected
region was requested.
Step 6 --- Implement persistent local storage
Tasks: 1. Create an IndexedDB database for snippets. 2. Store each image
as a Blob. 3. Store metadata in the same record or a related object
store: - Unique ID. - Image blob. - Category. - Original source URL. -
Source domain, if useful. - Capture timestamp. - Selection shape. 4.
Implement create, read/list, delete, and count operations. 5. Handle
database initialization and version upgrades safely. 6. Do not store
large image blobs in chrome.storage.sync.

Suggested record:
{
  id: "unique-id",
  imageBlob: Blob,
  category: "Code",
  sourceUrl: "https://example.com/docs",
  sourceDomain: "example.com",
  capturedAt: "2026-12-06T10:30:00.000Z",
  selectionShape: "rectangle"
}
Deliverable: - A storage service that persists and retrieves snippets.

Success criteria: - A captured snippet remains available after closing
and reopening the tray. - A captured snippet remains available after
closing and reopening Chrome. - Each record contains its image and
required metadata. - Delete removes the record and its image data. -
Storage errors are surfaced clearly. - No image data is lost during
normal tray navigation or popup closure.
Step 7 --- Implement automatic categorization
Tasks: 1. Create a lightweight categorization service. 2. Use simple
local heuristics; do not call an LLM or external API. 3. Use a small
fixed category set: - Code - Text - Image - Chart - Diagram - Other 4.
Keep the categorization logic isolated so it can be improved later. 5.
Prefer a predictable rule-based approach that is easy to explain in the
assignment. 6. If reliable classification is not possible, assign
Other rather than pretending to know the content.

Possible simple heuristics: - Code: Use lightweight visual cues such
as monospaced-looking text regions, code editor/documentation styling,
or simple image heuristics. Do not claim perfect code recognition. -
Chart: Use basic visual cues such as chart-like axes, bars, lines,
or plot regions if a simple heuristic is feasible. - Diagram: Use
simple visual cues such as connected boxes, arrows, and flow-like
structures if feasible. - Text: Use a simple local heuristic based
on the visual appearance of text-heavy regions, if feasible. -
Image: Use as a fallback for clearly image-dominant captures. -
Other: Use when no category can be assigned confidently.

Important: - Avoid adding OCR solely to make categorization work. -
Avoid large machine-learning models or remote services. - If robust
visual categorization would take too long, implement a transparent,
documented heuristic and use Other as a safe fallback. Do not
misrepresent heuristic classification as AI.

Deliverable: - A categorization function that returns one of the fixed
categories for each new snippet.

Success criteria: - Every new snippet receives exactly one category. -
Category is stored with the snippet. - The logic runs locally without
external API calls. - Uncertain cases fall back to Other. -
Categorization does not block or noticeably delay saving. - The approach
and its limitations are documented.
Step 8 --- Build the visual tray and category grouping
Tasks: 1. Implement the tray page described in Section 3.4. 2. Load
snippets from IndexedDB. 3. Render the snippet grid. 4. Add category
navigation and category counts. 5. Filter snippets when a category is
selected. 6. Add copy and delete controls. 7. Show the source domain/URL
and capture timestamp on each card. 8. Add empty and no-results states.
9. Ensure the newest snippets appear first.

Deliverable: - A working visual tray with category-based grouping.

Success criteria: - All saved snippets are displayed. - Category filters
show only matching snippets. - Counts match the actual stored records. -
New captures appear without requiring manual data entry. - Source and
timestamp are visible. - Delete updates the tray and counts
immediately. - Empty and no-results states work correctly.
Step 9 --- Implement source tracking and snippet preview
Tasks: 1. Capture the active tab URL at the time of capture. 2. Store
the URL with the snippet record. 3. Display a shortened domain on the
card. 4. Display the full URL in the detail/preview view. 5. Make the
source URL clickable and open it in a new tab. 6. Display the capture
date and time in a readable format. 7. Ensure source metadata is not
overwritten when the user navigates to another page.

Deliverable: - Source-aware snippet cards and a detail view.

Success criteria: - Every snippet has the correct source URL captured at
the time of capture. - The displayed domain matches the original
webpage. - The full URL is available in the preview. - Clicking the
source opens the correct page. - Timestamp reflects the capture time,
not the time the tray was opened.
Step 10 --- Implement copy, delete, and basic error handling
Tasks: 1. Implement copy-to-clipboard for image blobs using supported
browser clipboard APIs. 2. Check browser support and permissions before
attempting clipboard writes. 3. Provide a visible success or error
message. 4. Implement delete with a clear interaction. A simple
confirmation is acceptable. 5. Handle missing records, invalid image
blobs, unavailable tabs, restricted browser pages, and IndexedDB
failures. 6. Do not silently swallow errors.

Deliverable: - Reliable basic snippet actions and user feedback.

Success criteria: - Copy works in supported Chrome contexts. - If copy
is unavailable, the user receives a clear message and can still download
or open the image if that fallback is implemented. - Delete removes the
selected record. - Errors are understandable and do not crash the
extension. - No action appears successful when it has failed.
Step 11 --- Polish the UI and accessibility
Tasks: 1. Review popup, overlay, tray, and preview against Section 3. 2.
Standardize spacing, typography, borders, colors, and button styles. 3.
Add visible keyboard focus states. 4. Ensure buttons have accessible
names. 5. Ensure text contrast is readable. 6. Add loading states while
snippets are retrieved or images are processed. 7. Add short
success/error feedback messages. 8. Test narrow layouts and long source
URLs.

Deliverable: - A consistent and polished user interface.

Success criteria: - All screens look like parts of the same product. -
Controls have clear labels and visible focus states. - Long URLs do not
break the layout. - Loading, empty, success, and error states are
handled. - No major visual overflow or clipped controls occur.
Step 12 --- End-to-end testing and demonstration readiness
Tasks: 1. Load the extension in Chrome using chrome://extensions and
Developer mode. 2. Test rectangular capture on a normal webpage. 3. Test
circular capture. 4. Test freeform capture. 5. Verify transparency
outside non-rectangular captures. 6. Verify source URL and timestamp. 7.
Verify category assignment and category filtering. 8. Verify persistence
after closing and reopening the tray. 9. Verify persistence after
restarting Chrome. 10. Verify copy and delete. 11. Test restricted pages
and show a friendly message where capture is unavailable. 12. Check the
service worker and page consoles for errors.

Deliverable: - A working demonstration build and a concise README.

Success criteria: - All five core capabilities work in a complete user
journey. - No critical console errors occur during the demonstration. -
Captures persist and display the correct source metadata. - Category
filtering works. - The extension handles unsupported pages gracefully. -
A new user can install and understand the extension using the README.
5. Data Model
Use a simple snippet record. A suggested structure is:
{
  id: "generated-unique-id",
  imageBlob: Blob,
  category: "Code",
  sourceUrl: "https://example.com/page",
  sourceDomain: "example.com",
  capturedAt: "ISO-8601 timestamp",
  selectionShape: "rectangle" // rectangle | circle | freeform
}
Required fields: - id - imageBlob - category - sourceUrl -
capturedAt - selectionShape

sourceDomain is a convenience field and can be derived from
sourceUrl.

Do not store duplicate copies of the same image unless required by the
implementation.
6. Chrome Extension and Browser Constraints
The implementation must respect Chrome Extension Manifest V3 rules.
1. Use a service worker for background coordination; do not assume it
   stays alive indefinitely.
2. Persist important state in IndexedDB rather than relying on
   in-memory service-worker variables.
3. Request only the permissions required for the active capture flow.
4. Some pages, including Chrome internal pages and the Chrome Web
   Store, cannot be scripted or captured in the same way as ordinary
   webpages. Detect failures and show a helpful message.
5. The popup may close when the user starts a capture. Design the flow
   so the selection operation continues independently of popup state.
6. Clipboard image writes may require a secure context and user
   activation. Test the chosen implementation in Chrome.
7. Ensure the source URL is read from the active tab at capture time.
8. Avoid injecting scripts into pages without the user explicitly
   initiating the capture action.
7. Quality and Implementation Rules for the Coding Assistant
Follow these rules throughout development:
- First inspect the repository; do not assume it is empty.
- Implement incrementally in the order of the steps above.
- After each step, run the relevant checks and report whether its
  success criteria pass.
- Do not claim a step is complete if it has not been tested.
- Keep code modular, readable, and commented where the logic is
  non-obvious.
- Avoid unnecessary dependencies and external services.
- Do not introduce a backend, account system, cloud storage, AI
  service, OCR, or semantic search.
- Do not hardcode sample snippets into the real tray. Use sample data
  only in a clearly separated mock/demo mode, if needed for UI
  development.
- Use clear user-facing error messages.
- Keep category names consistent everywhere.
- Make sure image blobs and metadata are stored together logically.
- Do not leave placeholder buttons or non-functional controls in the
  final build.
- If a technical limitation prevents an exact behavior, explain it and
  implement the simplest honest fallback.
- At the end, provide a summary of files changed, how to load the
  extension, how to test each feature, and any known limitations.
8. Final Acceptance Checklist
The assignment is complete only when the following checklist is
satisfied.
Capture
- [ ] User can start capture from the Chrome extension popup.
- [ ] Rectangle selection works.
- [ ] Circle selection works.
- [ ] Freeform selection works.
- [ ] Capture and Cancel controls work.
- [ ] Escape cancels the operation.
- [ ] Non-rectangular captures have transparent areas outside the
  selected shape.
Tray and persistence
- [ ] Captures are automatically saved.
- [ ] Tray displays saved snippets as thumbnails.
- [ ] Snippets remain available after reopening the tray.
- [ ] Snippets remain available after restarting Chrome.
- [ ] Newest snippets appear first.
Categorization and grouping
- [ ] Each snippet receives one category.
- [ ] Categories are Code, Text, Image, Chart, Diagram, and Other.
- [ ] Category is stored with the snippet.
- [ ] Category filters and counts work.
- [ ] Uncertain classification falls back to Other.
Source tracking
- [ ] Original source URL is stored at capture time.
- [ ] Source domain is shown on the snippet card.
- [ ] Full source URL is available in preview.
- [ ] Source link opens the original webpage.
- [ ] Capture timestamp is displayed.
Snippet actions and quality
- [ ] Copy action works or provides an honest fallback.
- [ ] Delete action works.
- [ ] Empty and no-results states are implemented.
- [ ] Errors are shown clearly.
- [ ] No major UI layout issues remain.
- [ ] README explains installation and testing.
9. Final Deliverables
At the end of the assignment, provide:
1. Complete Chrome Extension source code.
2. Valid Manifest V3 configuration.
3. Working popup, selection overlay, and visual tray.
4. Local IndexedDB persistence.
5. Automatic category assignment and category filtering.
6. Source URL and timestamp tracking.
7. README with installation and test instructions.
8. A short list of known limitations, especially around heuristic
   categorization and restricted browser pages.
Final product principle: SnapTray should do a small number of things
well: capture a selected visual region, save it, group it sensibly, and
remember where it came from.