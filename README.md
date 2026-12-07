# Label Print Studio

Keep contact lists on the left; turn them into **mailing labels**, an **email list** or a **phone list** on the right. Labels print on common Avery sheets (5160, 5161, 5162, 5163, 5164, 5167, 5195, 5168, 5126, 5165). No account, no install, no upload: everything stays in your browser.

**Live:** https://mmorgan4x.github.io/label-print-studio/

## Features

- **Address grid** that works like Excel: range selection, keyboard navigation, copy/paste from Excel or Google Sheets, fill down/right and fill handle, insert/delete rows, sort, find & replace, undo/redo, resizable and auto-fit columns.
- **Contacts**: a spreadsheet with your own columns. New tabs start with First Name, Last Name, Street, Street 2, City, State, ZIP, Email, Phone; rename headers (double-click or F2) and type in the empty columns on the right to add more. A checkbox per contact (and an all/none checkbox at the top) decides who goes into every output.
- **Tabs**: keep several lists (e.g. "Family", "Work"). Outputs include the checked contacts from **all** tabs. Saved automatically in this browser.
- **Email list**: copy with `;` or `,` separators, optionally as `Name <email>`, open in your mail app (BCC), or download CSV. Duplicates are removed.
- **Phone list**: copy one per line or comma-separated, or download CSV. Duplicates are removed.
- **Import** CSV or Excel (`.xlsx`, `.xls`, `.ods`) with no questions: each worksheet becomes a tab with its own columns, and ZIP leading zeros are restored.
- **Label format** (mail merge): a template like `{First Name} {Last Name}` / `{Street}` / `{City}, {State} {ZIP}` finds columns by name or meaning (Postal Code = ZIP, a single Name column, a combined "City, ST ZIP" column). Edit it with **Format** and preview it on a sample contact or your rows.
- **Live label preview** of the sheet, synced with the grid: click a label to select its row, double-click to edit it in place.
- **Copies per contact**, a **Print** checkbox per row, and **Start at label N** for partly used sheets (or right-click a spot in the preview).
- Font, size, alignment and bold name. Long lines shrink to fit the label.
- **Test page** (Print ▾ menu) prints faint label outlines on plain paper so you can check alignment.
- Separate zoom for the grid and the sheet preview (slider, or Ctrl + mouse wheel).
- Light and dark theme (follows your system).
- **Installable app (PWA)**: install from Chrome or Edge (install icon in the address bar) or Add to Home Screen on phones. Works offline, and the installed app can open `.xlsx` / `.csv` files.

## Printing tips

Print at **100% / Actual size** with margins **None** (or Default) and headers/footers **off**. Paper: Letter.

## Development

Plain HTML, CSS and JavaScript modules, no build step. Serve the folder with any static server, e.g.:

```sh
python -m http.server 8000
```

Label sheets are defined in `js/model.js` (`TEMPLATES`); add more there.

Excel import uses [SheetJS Community Edition](https://sheetjs.com/) (Apache 2.0), vendored in `vendor/sheetjs/` and loaded only when you import a spreadsheet.
