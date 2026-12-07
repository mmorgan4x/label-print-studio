# Label Print Studio

Print address labels on common Avery sheets (5160, 5161, 5162, 5163, 5164, 5167, 5195, 5168, 5126, 5165) from your browser. No account, no install, no upload: everything stays in your browser.

**Live:** https://mmorgan4x.github.io/label-print-studio/

## Features

- **Address grid** that works like Excel: range selection, keyboard navigation, copy/paste from Excel or Google Sheets, fill down/right and fill handle, insert/delete rows, sort, find & replace, undo/redo, resizable and auto-fit columns.
- **Tabs**: keep several address lists (e.g. "Holiday cards", "Return address"). Saved automatically in this browser.
- **Import** CSV or Excel (`.xlsx`, `.xls`, `.ods`). Columns are matched automatically and can be adjusted. Each worksheet becomes its own tab. Leading zeros in ZIP codes are restored, and a combined "City, ST ZIP" column is split.
- **Live preview** of the sheet, synced with the grid: click a label to select its row, double-click to edit it in place.
- **Copies per address**, a **Print** checkbox per row, and **Start at label N** for partly used sheets (or right-click a spot in the preview).
- Font, size, alignment and bold name. Long lines shrink to fit the label.
- **Test page** (Print ▾ menu) prints faint label outlines on plain paper so you can check alignment.
- Separate zoom for the grid and the sheet preview (slider, or Ctrl + mouse wheel).
- Light and dark theme (follows your system).

## Printing tips

Print at **100% / Actual size** with margins **None** (or Default) and headers/footers **off**. Paper: Letter.

## Development

Plain HTML, CSS and JavaScript modules, no build step. Serve the folder with any static server, e.g.:

```sh
python -m http.server 8000
```

Label sheets are defined in `js/model.js` (`TEMPLATES`); add more there.

Excel import uses [SheetJS Community Edition](https://sheetjs.com/) (Apache 2.0), vendored in `vendor/sheetjs/` and loaded only when you import a spreadsheet.
