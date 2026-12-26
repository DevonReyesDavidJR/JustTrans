# JustTrans Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** MV3 extension that overlays Vietnamese translations on manhwa images, translating 6 pages ahead, using free-tier Gemini Flash-Lite.

**Architecture:** The content script finds images, schedules groups and draws overlays. The service worker downloads images, stitches and tiles them, calls Gemini, caches results. Pure logic sits in classic scripts attached to `globalThis.MT`, so Node, the worker and the page all load the same files.

**Tech Stack:** Plain JavaScript, Chrome MV3, `node --test`, Playwright. No build step, no dependencies.

**Spec:** ../specs/2026-12-26-manhwa-translator-design.md

## Global Constraints
- Models: `gemini-3.5-flash-lite`, fallback `gemini-3.1-flash-lite`, no others.
- No image leaves the browser before the user presses "Dịch trang này".
- Look-ahead: 6 images, at least 6 viewports; 2 concurrent, 1 after a rate limit.
- The key lives in `chrome.storage.local`, seeded from gitignored `config.local.json`; sent only in the `x-goog-api-key` header to Google.
- Model output is inserted with `textContent` only. UI copy is Vietnamese.

## Review Focus
- Rate-limited on both models: wait, then resume without user action (Task 2, 4).
- Bubble split across two image files: one overlay, not two halves (Task 1, 3).
- Lazy images with placeholder `src`: translated before scrolled into view (Task 4).
- Image host refuses hotlinks: Referer is sent; screenshot fallback otherwise (Task 3, 4).
- Reader swaps images without a page load: old overlays disappear (Task 4).

### Task 1: Pure logic
**Files:** `src/tiling.js`, `src/schedule.js`, `src/series.js`, `test/core.test.js`
**Produces:** `MT.planTiles(total, uniform, opts) -> [{y0,y1}]`; `MT.dedupe(regions) -> regions`; `MT.toImageRegion(box, spans) -> {img,x,y,w,h}`; `MT.pickGroups(state) -> groupIds`; `MT.seriesKey(url) -> string`
- [x] Tests: cuts land on uniform rows; overlap when none; full coverage; halves merge; look-ahead reaches 6 images; visible group first; a jump drops the old area; chapter URLs of one series share a key
- [x] Implement; `node --test test/` passes

### Task 2: Gemini client
**Files:** `src/gemini.js`, `test/gemini.test.js`
**Produces:** `MT.translateTiles({key,tiles,notes,context,fetch,exhausted}) -> {boxes}`; throws `MT.ApiError` with `kind` in `key|rate|quota|blocked|network|format` and `retryMs`
- [x] Tests: happy path; fallback on 5xx, rate and daily quota; bad JSON retried once; blocked; bad key does not fall back; malformed boxes dropped; key absent from URL
- [x] Implement; tests pass

### Task 3: Worker
**Files:** `manifest.json`, `src/background.js`, `src/pipeline.js`, `src/cache.js`
**Consumes:** Tasks 1, 2. **Produces:** messages `translate`, `capture`, `start`, `checkKey`, `clearCache`
- [x] Download with Referer, stitch, tile, translate, colour-sample, cache by image bytes + notes

### Task 4: Page
**Files:** `src/finder.js`, `src/content.js`, `popup.*`, `options.*`, `test/e2e.js`
**Consumes:** Task 3 messages.
- [x] E2E in Chromium with a fake reader: each Review Focus line, original/translated toggle, stop, no request before the click
- [x] One run against the real API; look at the screenshots
- [x] `README.md` in Vietnamese; zip
