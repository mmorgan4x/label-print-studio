# Decisions

## D1
**Static site, plain HTML/JS ES modules, no build.** Hosted on GitHub Pages, public repo. SheetJS is vendored for Excel. PWA: manifest, icons, `sw.js` precaches a FILES list, `launchQueue` opens .xlsx/.csv. Rejected: a framework + bundler (no gain for a single-page tool; harder to keep working offline).

## D2
**Contacts + mail merge model.** Worksheets are free-form (any columns, editable headers, typing past the last column adds one). The label side owns one text template (`{First Name} {Last Name}` ...) for all worksheets; tokens resolve by exact header name, then by detected role (first/last/full name, street, city/state/zip and a combined "City State ZIP", email, phone, copies). Empty lines are dropped and stray separators tidied. Import never shows a mapping dialog. Rejected: a fixed address schema with an import mapper (breaks on real-world sheets).

## D3
**Outputs on the right: Mailing labels, Email list, Phone list.** One include checkbox per contact feeds all three. Source is chosen with `From: All worksheets / This worksheet` in the output tab row (default all, hidden with one worksheet). Rejected: a checkbox in the label settings (looked label-only); a toggle by the worksheet tabs (read as a grid setting).

## D4
**Storage.** localStorage key `label-print-studio:v2`, no migration from older formats. Save/Open is one .xlsx: a sheet per worksheet with a visible first column `Print` (TRUE/FALSE), plus a hidden `_label_print_studio` sheet holding settings, column widths and cell fills as JSON. Rejected: real Excel in-cell checkboxes (SheetJS cannot write the feature part; patching the zip risks "damaged file"); Excel 365 users can select the Print column and use Insert > Checkbox.

## D5
**One undo history for the whole document.** Every `save()` compares the document (worksheets, label/email/phone settings, custom sheets) with the last version and records a step when it changed, so every change is undoable. Back-to-back changes with the same coalesce key (drags) are one step. View settings (zoom, pane split, theme, active worksheet) are not part of it. The newest 50 steps are kept across reloads (capped ~2 MB, restored only if they match the saved document). Rejected: per-worksheet row snapshots (missed settings changes); time-based coalescing (merged separate quick actions).

## D6
**Windows / Office look.** Square corners, Fluent blue, neutral grey pressed states, thin square-ended one-color icons, Office wording and placement, all from design tokens (no one-off colors). Rejected: the earlier rounded, bright-blue, Bootstrap-like style.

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
