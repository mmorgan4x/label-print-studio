# Label Print Studio

Contacts + mail merge in the browser: free-form worksheets on the left, outputs on the right (Mailing labels, Email list, Phone list). Public static site, plain HTML/JS ES modules, no build step, GitHub Pages (https://mmorgan4x.github.io/label-print-studio/).

## Rules
- **Design tokens only.** Every color, size, radius and spacing comes from the tokens at the top of `css/app.css` (base colors named once: `--white`, `--black`, `--blue`, `--blue-light`, `--red`, `--yellow`; then theme colors, paper colors, the derived tokens such as `--edge`, `--border-strong`, `--accent-line`, `--hover-on-bg`, and the `--fs-*`, `--r-*`, `--sp-*` scales). No one-off hex values or `color-mix(...)` in rules: if something new is needed, add a named token first and reuse it. The only raw colors allowed are intrinsic ones (the color picker's gradients, swatch data in `js/ui.js`). Check before committing: `grep -n "color-mix\|#[0-9a-f]\{3,6\}\b" css/app.css` should only hit the token blocks and the picker.
- **Windows / Office look (D6).** Square corners, Fluent blue `#0f6cbd` (dark `#479ef5`), grey pressed states (not blue), thin square-ended one-color line icons (`js/icons.js`), Excel/Office wording and placement. When unsure how something should look or behave, copy Excel / Office.
- Menus: every item has an icon (`icon:` key, from `js/icons.js`), shortcut on the right; the current choice shows a blue check. Native `<select>` is never shown: `js/ui.js` turns each one into the app dropdown automatically.
- Nothing moves on state changes: no bold (or other size changes) for active, selected, hover or pressed states on tabs, menu items or buttons; show state with color, background or an underline.
- UI text: no em dashes. Say "worksheet" for the left tabs, "page" for printed pages.
- Grid fields never get browser autofill (see `noAutofill` in `js/ui.js`); the cell editor is a textarea for that reason.
- New JS/CSS files must be added to `APP_FILES` in `sw.js` (precached per version, D25); new root files (icons, vendor) to `SHARED_FILES`.

## Workflow
- Versions (D24): the deploy workflow writes `js/version.js` as `x.y.<commits since VERSION last changed><suffix>` from the `VERSION` file (now `0.0-beta`: stays beta until the user says to go 1.0.0); never edit `js/version.js` by hand (it says `dev` in the repo). While in beta, leave `VERSION` alone. After 1.0.0: bump it yourself when warranted, without being asked (y for a change worth announcing such as a new output, import kind or major feature; x per D24) and say so in the report.
- Each change: implement, test in headless Chrome over CDP (see docs/notes.md "Testing"), run the regression test, commit (end the message with the Claude-Session trailer), push to `main`, wait for the Deploy workflow (`gh run watch` on the latest run, or the deploy-wait loop in docs/notes.md), report briefly.
- Scripted edits: write the edit script with the Write tool and run it; Bash heredocs collapse `\\` and break regexes.

## Docs (keep updated automatically, in the same commit as the change)
- New decision or changed approach -> `docs/decisions.md` (next D-number, why, rejected options).
- Gotcha / how something works -> `docs/notes.md`.
- Feature done, offered or planned -> `docs/roadmap.md` (keep "Now" current).
- Each work session -> one dated line in `docs/log.md`.
- Ideas, pricing, anything not agreed -> private notes `OneDrive/git-notes/label-print-studio/notes.md`, never in this public repo.

## Resuming
Read the "Now" section of `docs/roadmap.md`, `docs/notes.md`, the last ~10 lines of `docs/log.md`. Grep `docs/decisions.md` by D-number or topic instead of reading it whole.
