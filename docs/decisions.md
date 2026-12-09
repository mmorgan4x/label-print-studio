# Decisions

## D1
**Static site, plain HTML/JS ES modules, no build.** Hosted on GitHub Pages, public repo. SheetJS is vendored for Excel. PWA: manifest, icons, `sw.js` precaches a FILES list, `launchQueue` opens .xlsx/.csv. Rejected: a framework + bundler (no gain for a single-page tool; harder to keep working offline).

## D2
**Contacts + mail merge model.** Worksheets are free-form (any columns, editable headers, typing past the last column adds one). The label side owns one text template (`{First Name} {Last Name}` ...) for all worksheets; tokens resolve by exact header name, then by detected role (first/last/full name, street, city/state/zip and a combined "City State ZIP", email, phone, copies). Empty lines are dropped and stray separators tidied. Import never shows a mapping dialog. Rejected: a fixed address schema with an import mapper (breaks on real-world sheets).

## D3
**Outputs on the right: Mailing labels, Email list, Phone list.** One include checkbox per contact feeds all three. Source is chosen with `Source: All worksheets / Active worksheet` in the output tab row (default all, hidden with one worksheet). History: outputs first combined all worksheets always, then a "Combine all worksheets" checkbox on the label side (default on, disabled with one worksheet), then a toggle by the worksheet tabs, then this dropdown (labelled "From:", renamed "Source:"). Rejected: the checkbox (looked label-only); the tab-bar toggle (read as a grid setting).

## D4
**Storage.** localStorage key `label-print-studio:v2`, no migration from older formats. Save/Open is one .xlsx: a sheet per worksheet with a visible first column `Print` (TRUE/FALSE), plus a hidden `_label_print_studio` sheet holding settings, column widths and cell fills as JSON. Rejected: real Excel in-cell checkboxes (SheetJS cannot write the feature part; patching the zip risks "damaged file"); Excel 365 users can select the Print column and use Insert > Checkbox.

## D5
**One undo history for the whole document.** Every `save()` compares the document (worksheets, label/email/phone settings, custom sheets) with the last version and records a step when it changed, so every change is undoable. Back-to-back changes with the same coalesce key (drags) are one step. View settings (zoom, pane split, theme, active worksheet) are not part of it. The newest 50 steps are kept across reloads (capped ~2 MB, restored only if they match the saved document). Rejected: per-worksheet row snapshots (missed settings changes); time-based coalescing (merged separate quick actions).

## D6
**Windows / Office look.** Square corners, Fluent blue, neutral grey pressed states, thin square-ended one-color icons, Office wording and placement, all from design tokens (no one-off colors). Changed: the first look used rounded corners and the iOS blue `#007aff` (user's pick at the time); replaced when the user asked for sharper, Windows/Office, "less like Bootstrap". Design tokens everywhere (asked twice: keep a token palette, no one-offs).

## D7
**Menus and dropdowns.** Every menu item has an icon; the current choice gets a blue check. All `<select>` elements are replaced by the app dropdown (button + menu); the hidden select stays the source of truth so code keeps using `.value` / `change`. Menus opened from a modal dialog are placed inside it.

## D8
**Layout like Excel.** Top bar: File, Save, Undo, Redo, centered Search. Worksheet tabs in a bar above the grid. Output tabs are ribbon-style text tabs with an underline. Label settings and Print sit in a floating card over the sheet canvas. Pane split is automatic (preview gets one sheet's width at 80%, 720 px; grid the rest, at least half) until the user drags; double-click the splitter to go back to auto. Settings dialog: theme, print checklist, reset pane sizes and zoom.

## D9
**Sorting is a one-time reorder.** The header shows a sorted mark only while the rows are still in that order; any edit, paste, insert or move that breaks it clears the mark. Rejected: a live sorted view (rows would jump while typing).

## D10
**Colors.** Cell fill (right-click, row number or column header menu) and label text color share one palette control: Standard tab (8 hue columns x 2 rows: red, orange, yellow, green, teal, blue, purple, gray) and a Custom tab (saturation/brightness square, hue bar, hex). Fills are light tints with dark text in both themes. Sheet thumbnails and the preview always look like paper (white page, grey labels).

## D11
**Double-click a label opens Format label on that contact.** Rejected: the small popup field editor on the label (duplicated the grid).

## D12
**Printing via CSS @page** (user's pick), with a printing checklist and a test page (outlines only) for alignment. Rejected (recommended but declined): generating a PDF in the browser.

## D13
**Include checkbox per contact, in a gutter left of the row numbers, not a grid column.** No cell highlight or cursor on it; the all/none box sits in the header corner. Left-out rows are dimmer, no strikethrough. The grid status bar says "N of M contacts checked" when not all are. Bulk on/off: select rows, toggle one. (Right-click Include / Leave out was added, then removed at the user's request.)

## D14
**Fonts: the app's own font menu.** Recently used (last 6) and Common at the top, "More fonts ›" submenu with the installed fonts (Local Font Access, loaded on request, names drawn in their font only when scrolled into view), a filter box, Refresh, and "Type a font name…". A font missing on this computer shows a warning on the button. Dividers only around the filter and the footer action.

## D15
**Zoom.** Grid and sheet zoom are independent: slider in each status bar, Ctrl+wheel like Office. Sheet zoom defaults to 80%; clicking the % resets the sheet to 100% (actual size) and the grid to 100%. Slider: thin bar, blue fill and thumb.

## D16
**Number inputs** always show their own up/down steppers, with no divider line next to them (both the horizontal and the vertical divider were tried and removed).

## D17
**Help and about live in File.** File › Help: Keyboard shortcuts, Printing tips, Send feedback (GitHub issue). File › About. Changed: a round "?" help button in the header was added, then removed; "View on GitHub" was dropped from Help. Links that leave the app show a ↗ icon.

## D18
**Theme.** First it simply followed the system (the theme picker was removed); later a Settings dialog added System / Light / Dark. The label sheet, its thumbnails and the test page always look like white paper.

## D19
**Worksheet tabs.** Started Chrome-like (dividers, lighter inactive tabs, darker strip, min width, no bold). Changed: moved under the grid with Excel-style scroll arrows, then back above the grid and the arrows removed (mouse wheel scrolls the strip). Now (rebuilt 2026-12-08 for consistency): the strip uses the sheet canvas grey `--canvas` like the label side; flat inactive tabs with thin separators; lighter hover (`--hover-on-canvas`); the active tab is white, joins the grid card below (no line between them) and has a blue underline; no bold. The grid sits in a card (no inner padding), floating on the same grey with a border (no shadow), matching the label side's card. Output tabs (Mailing labels, Email list, Phone list) use the same strip as the worksheet tabs (canvas grey, same height, padding and blue underline) but have no tab background, min width, close, + or separators. The whole right pane is on the canvas grey; the label settings, the email/phone toolbars and the list text sit in bordered white cards (no shadows).

## D20
**Grid selection looks like Excel.** Row/column headers turn grey for a cell selection and blue only when the whole row/column is selected. 1 px selection borders; several ranges get one merged outline; no active-cell box inside a multi-range selection. Drag a selection by its border to move it (Ctrl copies). Right-click a row number selects that row; Excel-style select-all triangle in the corner. Clicking outside hides the selection.

## D21
**What lives where (toolbars trimmed).** Import, Export and Reset are in the File menu (no Import / CSV buttons). Sort and Fit columns only in the column header menu (the toolbar buttons were removed). No +/- row buttons. Export is one item (current worksheet as CSV); email/phone CSV export was removed. Clear a worksheet: its tab menu (removed from File). Reset: File › Reset › All data / All settings / All data and settings, each with a confirm where Cancel is the outlined, focused button.

## D22
**Print is one plain button** in the label settings card (changed: first a split button in the output tab row with Print / Print test page, then the split button moved into the card, then the split was removed). The test page lives in File › Help › Print test page, and the "Before you print" dialog has a link that prints it right away (no second dialog). The test page draws faint grey label outlines only. No tooltip on Print.

## D23
**Status and wording.** Labels status bar: "Page N of M · N labels (all worksheets)". Say "worksheet" (not "tab" or "list") and "page" (not "sheet") for printed pages; "Combine all worksheets" became "Source: All worksheets"; the email/phone column picker is "Source field". No em dashes in UI text.

## D24
**Version `x.y.z[-suffix]`, stamped by the deploy workflow** (`.github/workflows/pages.yml` writes `js/version.js`; in the repo it says `dev`). The `VERSION` file holds x.y and an optional suffix; z is the number of commits since `VERSION` last changed, so it resets to 0 whenever x.y changes. Now in beta: `VERSION` is `0.0-beta`, giving 0.0.1-beta, 0.0.2-beta, ... until the user says to release; then `1.0` gives 1.0.0. After that: x only when saved files or browser data change so older ones can't open, or the app is renamed / rebuilt; y for something worth announcing (Claude bumps it when warranted and says so). About is laid out like a browser's About page: app icon and name, "Version … · Updated <date>", the version number linking to its commit (plain text until hovered; the separate commit link and the check-again button were removed), then an update line that checks as soon as About opens (spinner, then "up to date" with a blue check, or "Version x is ready" with Reload); no Check for updates button. Open copies (tab or installed app) fetch the server's `version.json` (never cached) on focus, every 30 minutes and when About opens; a different version shows a toast with Reload (the service worker is network-first, so a reload gets the new files). Changed: started as a hand-bumped date version `YYYY.MM.DD.N`, then x.y.<total commit count> (1.0.143), then this. Rejected: date + commit id (noisy), build number only, code names (no order), a local git hook (one PC only).

## D25
**Versioned cache: the page is network-first, the app files are stored per version.** The deploy workflow moves `js/` and `css/` into `v/<version>/` and points `index.html` and `sw.js` there. The service worker fetches the page network-first with a 1.5 s timeout (then the saved page); files under `v/<version>/` are cache-first (they never change); icons, manifest and SheetJS are network-first in a shared cache; `version.json` is never cached. Result: a fresh start after a deploy loads the new version directly (no reload, no prompt); every other start is instant; offline works; old and new files never mix; old versions' caches are deleted when the new worker takes over (about 0.2 MB per version, SheetJS shared). A window left open during a deploy still gets the "new version" toast. Going offline / back online shows a short toast. Locally (`VERSION = 'dev'`) everything is network-first, so edits show on reload. Rejected: network-first for every file (each start waits on the network; slow on weak connections; old and new files can mix mid-deploy); cache-first with an auto-reload after start (flashes the old version); `?v=` cache busting (modules import each other by name). Measured (live site, headless Chrome, median of 5, ms to first grid row): see docs/notes.md "Load times".

## D26
**Installed app: the top bar is the title bar, plus a taskbar jump list.** *(Changed 2026-12-08: removed both, the user preferred the normal title bar; Chrome's own caret, extensions icon and fixed ~32 px height could not be controlled. Kept: the title bar color follows the chosen theme. Full control would need a native app, see roadmap Later.)* The manifest asks for `window-controls-overlay` (Chrome/Edge on Windows/macOS, installed app only): the system title bar goes away and the top bar (icon, File, Save, Undo, Redo, file name, search) sits between the system buttons, like Excel. Empty space drags the window; the user can bring the normal title bar back with the chevron. The title bar color follows the chosen theme (the `theme-color` meta is set from `--panel`, not only from the system setting). The window title already shows "• name.xlsx · Label Print Studio" when there are unsaved changes (taskbar, Alt+Tab). Jump list (right-click the taskbar icon): New worksheet, Print labels, Email list, Phone list, as `./?do=<action>`. "Open file" is not in it: the file picker needs a click in the page. Not done (offered): `launch_handler` focus-existing, share target, close warning.

## D27
**Pane drawers: either pane collapses to a 28 px strip; one always stays open.** *(Changed 2026-12-08: the collapsed pane now takes no width; instead of the vertical strip, a floating tag on the window edge in the other pane's tab strip (icon only) opens it again.)* *(Changed 2026-12-08: the collapse buttons are the same edge tags (icon only) and stay visible; collapsing the only open pane opens the other one, so one is still always open.)* *(Changed 2026-12-08: the pane slides off / in like a drawer: it keeps its full width, sticks to the moving edge and is clipped by the window while its column animates; no fade, no reflow inside it (`setCollapsed` in app.js).)* A `«` / `»` button at the outer end of each tab strip hides its pane; the strip shows the pane's name vertically ("Worksheets", or the active output such as "Mailing labels") and opens it again on click. Dragging the splitter to an edge (under 12% or over 90%) also collapses that side and keeps the previous split. While one pane is collapsed the other's button is disabled (hidden, so nothing shifts) rather than swapping panes, which would feel like the app jumping. The grid's first column animates (.2 s), not on first paint and not while dragging. Remembered in `state.collapsed` (a view setting, not in undo); Settings > Reset pane sizes opens both. Off on small screens (panes stack). Rejected: auto-expanding the other pane when collapsing the last open one.

## D28
**Labels multi-select like Explorer / Excel.** Ctrl+click toggles a label, Shift+click selects the run from the anchor (last plain or Ctrl click) in sheet order, Ctrl+Shift+click adds the run, Shift+arrows extend. The grid selects the same rows (labels and rows stay one selection). Only labels of the active worksheet join a multi-selection, because the grid can only select rows of the sheet it shows; with "All worksheets" a Ctrl+click on another worksheet's label is ignored. The view keeps the clicked label in place (no jump to the first selected). *(Added 2026-12-08: dragging from a label's empty area selects the run like Shift+click, Ctrl+drag adds it; over the text itself the cursor is an I-beam and dragging selects text.)*

## D29
**Delete on labels unchecks their contacts, it does not delete them.** Delete / Backspace (or right-click > Don't print this label) on the selected labels clears their contacts' include box: the labels leave the sheet, the rows stay in the worksheet. A toast says how many were unchecked, with Undo. Rejected: deleting the rows (the right pane is an output; deleting data from it is surprising and easy to do by accident). Deleting contacts stays on the grid side.

## D30
**Possible duplicates are flagged, never merged or hidden.** Among the contacts that will print (checked, with an address), compared only within the same worksheet, three rules: exact (the printed label text is identical, ignoring case and spacing: "2 duplicates (rows 1, 2)"), plus (`js/dupes.js`): same address (house number + street with USPS Pub 28 suffix spellings, directions and the trailing suffix dropped, + unit + ZIP5, city when there is no ZIP), or same name at a different address (tooltips, same words on labels and in the grid, the grid adding the rows: "Duplicate of A (row 2)", "Possible duplicate of A? (row 2)", "4 possible duplicates: A, B, and C ×2 (rows 5, 6, 102, 103)", "Possible duplicate, moved to X? (row 82)"; any non-exact match makes it "possible"; same surname; every first name of the shorter list matches one in the other, exactly or by a 3+ letter prefix: probably moved). A small triangle in the row number's corner (and on the label, screen only) with a tooltip naming the other rows; clicking the triangle (row number or label corner) or right-click > Select duplicates (grid or label) selects that row and its direct matches (not everything chained to them: one person listed at a parent's house pulled in unrelated addresses). Selecting a flagged row (or it plus some of its direct matches) marks its set in the grid and on the labels with a darker orange triangle (tried: blue, fade, grow, tints, outlines, numbers, counts, brackets, focus dimming, squares). Computed live on each change, nothing stored; one setting turns it off. Unchecking one of a pair clears the flag, which is the fix anyway since only one should print. Rejected: merging rows (user: no), a review bar, a status bar count, "Not a duplicate" dismissals (seasonal homes are rare; unchecking covers them), nickname tables (personal nicknames can't be known; same address catches them), libpostal (far too big).
