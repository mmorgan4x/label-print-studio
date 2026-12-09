# Notes

## Code map
- `js/app.js` wiring (menus, toolbar, mutate/afterChange, undo, settings) · `js/grid.js` spreadsheet · `js/selection.js` selection math (union of Ctrl+click ranges: counts, whole rows/columns, one-box check, subtract; no DOM) · `js/preview.js` label sheet + print HTML · `js/format.js` Format label dialog · `js/fields.js` roles + template engine · `js/model.js` sheets, layout, sort helpers · `js/store.js` state, save, undo · `js/outputs.js` email/phone · `js/workspace.js` .xlsx save/open · `js/ui.js` menus, palette, dialogs, toasts, dropdowns, autofill blocking · `js/icons.js` menu icons.

## Gotchas
- `sw.js` caches a FILES list: add every new JS file there or it breaks offline.
- All document changes must end in `save()`: that is where undo steps are recorded (D5). Grid changes go through `mutate(fn, { key })`; pass the same `key` for one drag to make one step.
- Undo/redo replace `state.tabs`, `state.out`, etc. with new objects: read them from `state` each time, never keep references.
- Menus from inside a modal `<dialog>` must be appended to the dialog (`menuHost()` in ui.js), or they render behind it.
- Enhanced selects patch the element's `value` setter so code that sets `.value` updates the button.
- Chrome ignores `autocomplete="off"` when it guesses an address field from nearby text; the grid editor is a one-line textarea because autofill never attaches to textareas.
- Pasting 2+ rows of unique short text into an empty worksheet treats the first row as headers (`hasHeaderRow` heuristic).
- localStorage writes need `Storage.prototype.setItem = () => {}` before reload in tests that reset state (the page saves on unload).

## Service worker
- Local dev: `sw.js` keeps `VERSION = 'dev'`, files stay in `js/` and `css/`, everything network-first. The deploy workflow (`.github/workflows/pages.yml`) builds the versioned layout; `build.sh` in the scratchpad mirrors it for local tests (`swtest.mjs` simulates deploys A -> B -> offline -> C).
- Testing gotcha: a local Python server answers by file time; builds made in the same second look "not modified". Give each simulated build a different mtime.
- Network throttling in CDP is per target: apply it to the service worker target too, or "slow" and "offline" numbers are fake.

## Installed app
- The title bar color comes from the `theme-color` meta, which `applyTheme()` sets from `--panel` (so a forced light/dark theme matches). Window controls overlay and jump list shortcuts were tried and removed (D26).

## App icon
- One design everywhere: `icons/icon.svg`, a blue label (Fluent blue `#0f6cbd`, rounded) with two white lines. The PNGs (192, 512 on transparent; maskable 512 and apple-touch 180 full-bleed blue with the lines) are rendered by `icons/make-icons.mjs` (headless Chrome over CDP); the tab icon (data URI) and the top bar logo in `index.html` are the same drawing (the logo with `--accent`, so it follows dark mode).

## Label outlines
- Sheet preview and test page draw label outlines as one SVG path per sheet (`edgePath` in `js/preview.js`). Separate outlines (CSS outline per label, or one `<rect>` each) draw a shared edge twice, and at fractional zoom/DPI the antialiasing doubles: touching labels look like a thick double line. Hover and selection are two more paths in the same SVG (`outline()` in preview.js; selection drawn above hover; no hover on a selected label), not CSS outlines: a CSS outline lands on slightly different pixels and the grey edge shows beside it (a double border).

## Menu icons
- `icon: 'check'` is the blue current-choice mark in menus (`ui.js` adds `.ck`). For an action that checks something use `tick` (same drawing, normal color).

## Testing
- Server: `python -m http.server 8765 --bind 127.0.0.1` in the repo.
- Chrome: `"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu --remote-debugging-port=9333 --user-data-dir=<scratchpad>/lps-profileNN about:blank`, driven by a small CDP script (`cdp.mjs`: open, eval, send, shot).
- Regression: `t40.mjs` (17 checks: import, edit, columns, undo, save/reopen workbook, labels).
- Selection: `u_selection.mjs` (plain Node, random selections checked cell by cell against `js/selection.js`) and `t_selsnap.mjs out.json` (105 mouse/key selection cases; `t_fillup.mjs` for the fill handle in all four directions; `t_edge.mjs` for scrolling while a drag is held past an edge; records overlay, header colors, corner, status, labels, scroll map, data; diff two runs with `snapdiff.mjs` before/after touching selection code).
- Syntax check: copy the file to `chk.mjs` and run `node --check`.
- Clean up: stop processes whose command line matches `lps-profile|http\.server 876`.
- Deploy wait: Pages deploys from the Deploy workflow (not the branch). `id=$(gh run list -w Deploy -L 1 --json databaseId -q '.[0].databaseId'); gh run watch $id --exit-status`.
- Gotcha: the worksheet tab strip scrolls sideways (overflow), which clips anything hanging below it. To join the active tab to the grid card, the strip is transparent and stacked above the card, and the card is pulled up 1px so the white active tab covers its top border.
- Toasts: the box is a popover (top layer) and moves into an open modal dialog while one is open (a modal makes the rest of the page inert, so toasts outside it can't be clicked); openDialog moves it back to body on close.
- Deploy workflow: build and deploy are separate jobs; in one job deploy-pages sometimes could not see the just-uploaded artifact ("No artifacts named github-pages"). A failed run can be re-run with `gh run rerun <id>`.

## Load times
Live site, headless Chrome, median of 5 fresh profiles, ms from navigation to the first grid row. "Slow" = 300 ms round trip, 1.5 Mbps, applied to the page and the service worker; "later" = the browser's own HTTP cache expired (GitHub Pages keeps files 10 min).

| | before D25 (network-first everything) | after D25 (versioned cache) |
|---|---|---|
| first visit | 321 | 324 |
| next visit | 176 | 73 |
| next visit, slow network | 353 | 349 |
| hours later, slow network | 1751 | 356 |
| offline | 22 | 23 |

Slow-network starts now cost one round trip (the page); everything else comes from the cache. Script: scratchpad `perf.mjs <url> <runs>`.

## Duplicate marks (D30)
- `js/dupes.js` `findDupes(tabs)` returns `Map('tabId:row' -> {addr, name})` (direct matches) for flagged rows only. `app.js` `dupes()` memoizes it for one task (microtask reset, and cleared in `afterChange`/`fullRender`/`setAllTabs`), so grid and preview share one run per change.
- Related marks: `app.js` `dupRelOf(selectedRows)` gives the match set when the selection is one flagged row plus some of its direct matches; `grid.setDupRel` / `preview.setDupRel` add `.rel` (darker triangle).
- Grid: `markDupes()` runs after `render`/`refresh` and rewrites only row numbers whose tooltip changed (`.g-rh.dup`, `.dup-t` = 12px hit area, 6px triangle). Labels: `.lbl.dup::before` at the label's very corner (0.18in; rounded corners clip its tip); print HTML never gets the class.
- Test data shape that matters: three lists pasted together (blank / email / phone rows per household), "Family | The X" rows with the surname in the first-name column, "(Summer)" / quoted nicknames in names (stripped).

## Show filter (D31)
- `js/grid.js` works in view rows when filtered: `vmap` maps view row -> data row (`D(r)`), `inv` the other way (`V(d)`, undefined when hidden). `rows()` returns the shown rows, `all()` the worksheet's. Anything written inside `api.mutate` must use `D(...)`; `mutate`'s `rows` hint and `selectedRows()` / `selectRows()` / `setPrint()` / `refresh()` are data rows (the app and preview speak data rows). `selView()` is the view version for grid-internal use.
- The shown rows are kept as objects (`keep`), so edits don't make rows vanish; undo/redo replace the objects, and `syncView` notices (fewer found, others pass) and re-runs the filter.
- Filters live in `app.js` `showDefs()` (test(row, dataRow)); per worksheet in `showBy`, set again on tab switch.
- Test: scratchpad `t_filter.mjs`.

## PDF (D32)
- `js/pdf.js` `labelsPDF(printHTML(...))`: lays the pages out in `.pdf-stage` (off screen), reads each `.ln`'s baseline (zero-size inline-block probe), text box (Range) and clip box, draws the text area on a canvas at 600 dpi (grid anchored at the label corner), packs 4-bit gray, deflates, then `writePDF` writes catalog / pages / Helvetica / images / content streams / xref by hand.
- Print through the PDF: `app.js` `printPDF()` (Chromium only, `pdfPrinting()`); Ctrl+P still prints the pages (beforeprint). Headless can't show the print dialog: `t_pprint.mjs` only checks the frame loads and the page's own print isn't used.
- Test: scratchpad `t_pdf.mjs [outdir] [style json]` writes `app.pdf` and Chrome's `chrome.pdf` (Page.printToPDF of the same pages); `cmp_pdf.py <dir>` (PyMuPDF) compares page sizes, ink overlap, the text layer, and renders crops. `N=600 node t_pdfbig.mjs` for timing and size.

## What's new toast
- `app.js` stores `{v, c}` (version, commit) in localStorage `lps-seen-version`; when `COMMIT` differs from the stored one it shows "New version x" with What's new -> `REPO/compare/<old>...<new>`. Skipped in dev (`COMMIT` is empty) and on a first visit. Test by editing `js/version.js` locally (then `git checkout js/version.js`).

## Scrollbar map
- `js/grid.js` `drawMap()`: a canvas (`.g-map`, pointer-events none) laid over the grid's vertical scrollbar: the selection as a 2px blue lane on the scrollbar's left edge, drawn in snapped device pixels, leaving a light gap before the thumb (which starts ~3-4px in) (duplicates were tried there too and dropped: too dense). The track is the scrollbar height minus two arrow buttons (each as tall as the scrollbar is wide), so marks line up with the thumb; row y = arrow + (HEAD_H + r*ROW_H) * track / (scrollHeight / zoom). Vertical only: sheets rarely scroll sideways.
