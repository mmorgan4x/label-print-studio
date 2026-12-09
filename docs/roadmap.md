# Roadmap

## Now (resume here)
- Last done (2026-12-08): possible-duplicate marks (D30); labels multi-select (D28), one app icon everywhere, pane drawers (D27). Before: title bar overlay and jump list tried and removed (D26); versioned cache (D25). Versions 0.0.x-beta until the user says 1.0.0 (D24).
- Offered, waiting for a yes:
  - [ ] Open in mail app: a dropdown with Gmail / Outlook.com web compose (mailto does nothing when Windows has no default mail app)
  - [ ] Merge / Split columns (e.g. First + Last into Name, "City, ST ZIP" into three)
  - [ ] Bold icons as "B" glyphs instead of thick lines
  - [ ] Installed app: reuse the open window when a file is opened (`launch_handler`), share target, warn on close with unsaved file changes
- Open questions from the transcript review:
  - [ ] Reset menu items were asked to be red (2026-12-07); the Office restyle made all menu text neutral. Keep neutral or bring red back for Reset?
- Watch: the sheet is clipped at 80% zoom below ~1440 px wide (auto split floor is 50%).

## Next (planned, 2026-12-08)
- [x] Duplicate detector: possible duplicates flagged in the grid and on labels (D30). Scrollbar map marks the selection. Later maybe: a standard nickname list (Bob/Robert), a "next duplicate" menu item
- [ ] Pop out the outputs pane to its own window (second monitor): move the pane's DOM into a same-origin pop-up so both windows share one state, undo and save; menus, dialogs, toasts and shortcuts open in the pane's window; the main window shows the collapsed strip "in another window · Bring back"; closing the main window closes the pop-out
- [ ] File bar redo (top bar: File, Save, Undo/Redo, file name, search)
- [ ] Output toolbars redo (labels, email and phone toolbars)
- [ ] More settings
- [ ] App rename (the app is now contacts + outputs, not only labels)
- [ ] Import wizard / manager: preview the file, confirm or change each column's mapping (header -> field role, skip, new column) before rows land; remember mappings per source. Revisits the raw import with no dialog
- [ ] Duplicate merge manager: walk the flagged groups (D30), pick per field which value to keep (or keep both rows), merge with Undo. Revisits D30's "no merging"
- [ ] Select and Filter menus (top bar, like Excel's Find & Select and Data > Filter): Select duplicates / checked / unchecked rows, empty email/phone/address cells, all search matches (cells or rows); Filter with the Show filters (D31) plus search "show only matches"
- [ ] Envelope printing: a new output that prints each contact's address straight on envelopes (common sizes such as #10, A7, custom), with an optional return address in the top-left corner

## Done
- [x] Free-form worksheets, raw import (CSV/Excel), header paste and column matching
- [x] Mail merge template + Format label dialog (presets, field chips, copies column, record preview, missing-field warning)
- [x] Outputs: mailing labels (10 Avery sheets + custom sizes), email list, phone list; Source: All worksheets / Active worksheet
- [x] Save/Open .xlsx with Print column, widths, fills, settings
- [x] "New version · What's new" toast on the first start of a new version (GitHub compare link)
- [x] Download PDF (D32): made in the app with no library (labels drawn at 600 dpi + invisible searchable text, prints at actual size), or the browser's Save as PDF (Settings)
- [x] Grid Show menu: filter to possible duplicates, checked, unchecked, missing address/email/phone (D31)
- [x] Grid: Excel-style selection, move/copy by dragging the border, fill handle (all four directions), sort from headers, find/replace, fills, autofit
- [x] Label style: font picker (installed fonts), size, horizontal + vertical align, bold none/title/all, text color
- [x] Office look, design tokens, menu icons, app dropdowns, palettes, Settings dialog (theme)
- [x] One undo history for everything, kept across reloads
- [x] PWA (offline, file handler)
- [x] Both panes on the canvas grey: grid card, label settings card, email/phone toolbar cards and list cards

## Later
- [ ] More printers / label kinds beyond US Letter Avery sheets
- [ ] Cloud: optional sign-in, workbooks stored online and synced across devices (local-first stays the default; works offline, syncs when back)
- [ ] Sharing: private link to a workbook (view or edit), several people on one list
- [ ] Native desktop app next to the PWA (Electron, or Tauri for ~10 MB): same code plus a small native layer (own title bar at full height, no Chrome buttons, file open/save, native updater; service worker off). Installers on GitHub releases. Signing: SignPath Foundation (free for open source, Windows) or Azure Trusted Signing (~$10/month); Mac needs Apple Developer ($99/yr). Only worth it when something needs it (e.g. printing without the dialog).
