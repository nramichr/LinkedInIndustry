
# LinkedIn Instant Industry Badge

A Manifest V3 Chrome Extension that extracts a company's **industry** and **size** from LinkedIn job postings and displays a high-visibility glass badge directly beside the job title — so you can scan listings instantly while bulk applying, without scrolling down to "About the company".

This was built using IBM Bob. As a student we were given access to 50 tokens and fortunately I didn't use all of them so I was able to create a add-on that helps when you're applying for jobs on a general bulk manner on LinkedIn.
These are advanced techniques that I personally haven't learned myself and throughout building this I was able to learn some things.

---

## Installation

1. **Download / clone** this folder (`linkedin-industry-badge/`) to your computer.
2. Open Chrome and navigate to `chrome://extensions`.
3. Toggle **Developer mode** on (top-right switch).
4. Click **Load unpacked** and select the `linkedin-industry-badge/` folder.
5. The extension icon (🏷) appears in your toolbar. Navigate to any LinkedIn job and the badge appears automatically.

---

## File Structure

```
linkedin-industry-badge/
├── manifest.json   — MV3 manifest (storage permission + LinkedIn host permission)
├── content.js      — MutationObserver, DOM extractor, badge injector, Apply dimmer
├── styles.css      — Scoped liib-* CSS (glass pill + blocked-button styles)
├── popup.html      — Settings UI (target / blocked industry lists)
├── popup.js        — Reads/writes chrome.storage.sync, notifies open tabs
└── README.md       — This file
```

---

## How It Works

### Badge States

| Colour | Meaning |
|--------|---------|
| 🟢 Green pill | Industry matches one of your **Target** keywords |
| 🔴 Red pill   | Industry matches one of your **Blocked** keywords — Apply button also dims to 45% opacity with a hover warning |
| 🔵 Blue pill  | Neutral — industry found but not in either list |
| ⏳ Shimmer   | "About the company" section is still loading — retries for up to 3 seconds |
| ⚪ Grey      | Industry could not be found after 3 seconds |

### SPA Navigation

LinkedIn is a Single-Page Application. The extension uses:
- A single `MutationObserver` on `document.body` (debounced 300 ms) to detect DOM changes.
- A 500 ms `setInterval` URL poller to catch `history.pushState` navigations that don't fire DOM events.
- Both are started once and reused — no memory leaks.

### Lazy-Load Retry

LinkedIn's "About the company" section loads asynchronously. The extension:
1. Shows a `⏳ Loading industry…` badge immediately.
2. Retries the DOM extraction every 300 ms, up to 10 times (3 seconds total).
3. Shows `🏢 Industry not found` if still absent after 3 seconds.

---

## Popup Settings

Click the 🏷 toolbar icon to open the popup:

- **Target Industries** — comma-separated keywords (e.g. `Software Development, Fintech, Healthcare`). Matching is case-insensitive and substring-based, so `"software"` matches `"Software Development"`.
- **Blocked Industries** — same format. Matched jobs dim the Apply button with a warning tooltip.
- Click **Save & Apply to Open Tabs** (or press **Ctrl+Enter** / **Cmd+Enter**) to save and immediately update all open LinkedIn tabs.

---

## RAM & Performance

| Metric | Value |
|--------|-------|
| JS heap per tab | < 2 KB |
| MutationObserver instances | 1 (shared, never re-created) |
| Network requests | 0 |
| Persistent timers | 0 (all retry timers self-cancel) |
| Storage polling | 0 (event-driven via `chrome.storage.onChanged`) |

---

## Selector Debugging

LinkedIn frequently changes its CSS class names. If the badge stops appearing:

### Step 1 — Check the title element
Open DevTools on a LinkedIn job page and run:
```js
// Should return the job title h1
document.querySelector('[class*="jobs-unified-top-card"] h1')
  || document.querySelector('main h1')
  || document.querySelector('h1');
```

### Step 2 — Check the company section
```js
// Should return the "About the company" container
document.querySelector('[class*="jobs-company"]')
  || document.querySelector('[class*="job-details-about-company"]');
```

### Step 3 — Find the metadata line manually
```js
// Look for the "X · Y employees" text anywhere on the page
[...document.querySelectorAll('span, li')].find(el =>
  /employees/i.test(el.textContent) && el.textContent.length < 100
)?.textContent;
```

### Step 4 — Update content.js selectors
If LinkedIn has changed its DOM, update the selector arrays at the top of these functions in `content.js`:
- `findTitleEl()` — the `containers` array (line ~135)
- `extractCompanyData()` — the `companyEl` querySelector string (line ~170)

---

## Manual Verification Checklist

### SPA Job Switching
- [ ] Open LinkedIn Jobs search (`/jobs/search/`).
- [ ] Click a job in the left-hand list — badge appears beside the title.
- [ ] Click a different job — old badge disappears, new badge appears (no duplicates).
- [ ] Click rapidly between 5+ jobs — only one badge is ever visible at a time.

### Badge Color Coding
- [ ] Open popup, add `Software Development` to Target Industries, save.
- [ ] Open a Software Engineering job — badge is **green**.
- [ ] Add the job's industry to Blocked Industries, save — badge turns **red** immediately.
- [ ] Remove it from both lists, save — badge turns **blue** (neutral).

### Blocked Apply Button
- [ ] With a blocked industry active, the Easy Apply button is dimmed to ~45% opacity.
- [ ] Hovering the dimmed button shows the `"⚠ Blocked industry"` tooltip.
- [ ] Saving with that industry removed from Blocked list restores the button to full opacity.

### Missing Industry Edge Cases
- [ ] Open a job posting where "About the company" loads slowly — shimmer badge appears first, then resolves.
- [ ] Open a job with no company info — `🏢 Industry not found` badge appears after ~3 seconds.
- [ ] Navigate to a non-job LinkedIn page (e.g. feed) — no badge is injected.

### Standalone Job Page
- [ ] Open a `/jobs/view/` URL directly — badge appears correctly.

---

## Troubleshooting

| Symptom | Likely Cause | Fix |
|---------|-------------|-----|
| No badge on job pages | Extension not injected | Check `chrome://extensions` → extension is enabled; reload the tab |
| Badge shows "Industry not found" always | LinkedIn changed DOM | Follow Selector Debugging steps above |
| Badge duplicates on fast navigation | Debounce race | Reload the extension; this shouldn't happen in normal use |
| Popup shows orange dot | Not on a LinkedIn tab | Navigate to LinkedIn first |
| Apply button not dimming | Button text changed | Check `findApplyButtons()` in `content.js` and add the new button text |
