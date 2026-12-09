// Selection math, no DOM. A selection is a list of ranges {ar, ac, fr, fc, wr?, wc?}: anchor and focus cell,
// plus whole-row / whole-column flags from header clicks. Ctrl+click adds ranges; everything here works on their
// union, so overlapping cells count once. "Data" is rows 0..nr-1 and columns 0..nc-1 (the extent Select all uses).

export const norm = (g) => ({ r1: Math.min(g.ar, g.fr), r2: Math.max(g.ar, g.fr), c1: Math.min(g.ac, g.fc), c2: Math.max(g.ac, g.fc) });

// Sorted [a, b] intervals with overlapping or touching ones joined.
export function merge(list) {
  const out = [];
  for (const [a, b] of list.sort((x, y) => x[0] - y[0])) {
    const t = out.at(-1);
    if (t && a <= t[1] + 1) t[1] = Math.max(t[1], b); else out.push([a, b]);
  }
  return out;
}
// Selected column intervals in row r, and row intervals in column c (ns: normalized ranges).
export const rowSpans = (ns, r) => merge(ns.filter((x) => r >= x.r1 && r <= x.r2).map((x) => [x.c1, x.c2]));
export const colSpans = (ns, c) => merge(ns.filter((x) => c >= x.c1 && c <= x.c2).map((x) => [x.r1, x.r2]));
const covers = (spans, lo, hi) => spans.some(([a, b]) => a <= lo && b >= hi);
// Row r / column c is selected across all its data cells (cells past the data may be selected too).
export const fullRow = (ns, r, nc) => nc > 0 && covers(rowSpans(ns, r), 0, nc - 1);
export const fullCol = (ns, c, nr) => nr > 0 && covers(colSpans(ns, c), 0, nr - 1);

export const contains = (ns, r, c) => ns.some((n) => r >= n.r1 && r <= n.r2 && c >= n.c1 && c <= n.c2);
export const overlaps = (ns, x) => ns.some((n) => n.r1 <= x.r2 && n.r2 >= x.r1 && n.c1 <= x.c2 && n.c2 >= x.c1);
export const bounds = (ns) => ({ r1: Math.min(...ns.map((x) => x.r1)), r2: Math.max(...ns.map((x) => x.r2)), c1: Math.min(...ns.map((x) => x.c1)), c2: Math.max(...ns.map((x) => x.c2)) });

// The selection as one rectangle {r1, r2, c1, c2}, or null when the union isn't exactly one rectangle.
export function box(ns) {
  if (ns.length === 1) return ns[0];
  const b = bounds(ns);
  if ((b.r2 - b.r1 + 1) * (b.c2 - b.c1 + 1) > 200000) return null; // too big to check: no box
  for (let r = b.r1; r <= b.r2; r++) if (!covers(rowSpans(ns, r), b.c1, b.c2)) return null;
  return b;
}

// Every data cell is selected (whatever else is). False with no data.
export function isAll(ns, nr, nc) {
  if (!nr || !nc) return false;
  for (let r = 0; r < nr; r++) if (!fullRow(ns, r, nc)) return false;
  return true;
}

// Counts for the status bar. cells: selected cells, overlaps once. rows / cols: how many whole rows / columns the
// selection is, when it is only whole ones; those count their data cells only. all: every data cell is selected.
export function stats(ns, nr, nc) {
  if (isAll(ns, nr, nc)) return { cells: nr * nc, rows: nr, cols: nc, all: true };
  const b = bounds(ns);
  let cells = 0, rowsWhole = 0, colsWhole = 0, onlyRows = nc > 0, onlyCols = nr > 0;
  for (let r = b.r1; r <= b.r2; r++) {
    const iv = rowSpans(ns, r);
    if (!iv.length) continue;
    for (const [a, z] of iv) cells += z - a + 1;
    if (covers(iv, 0, nc - 1)) rowsWhole++; else onlyRows = false;
  }
  for (let c = b.c1; c <= b.c2; c++) {
    const iv = colSpans(ns, c);
    if (!iv.length) continue;
    if (covers(iv, 0, nr - 1)) colsWhole++; else onlyCols = false;
  }
  if (onlyRows && rowsWhole) return { cells: rowsWhole * nc, rows: rowsWhole, cols: 0 };
  if (onlyCols && colsWhole) return { cells: colsWhole * nr, rows: 0, cols: colsWhole };
  return { cells, rows: 0, cols: 0 };
}

// Ranges with rectangle x taken out: each range it overlaps becomes up to four pieces around it. A piece keeps
// its whole-row / whole-column flag only if it still spans the same columns / rows.
export function subtract(ranges, x) {
  const out = [];
  for (const g of ranges) {
    const n = norm(g);
    if (n.r1 > x.r2 || n.r2 < x.r1 || n.c1 > x.c2 || n.c2 < x.c1) { out.push(g); continue; }
    const piece = (r1, r2, c1, c2) => { if (r1 <= r2 && c1 <= c2) out.push({ ar: r1, ac: c1, fr: r2, fc: c2, wr: g.wr && c1 === n.c1 && c2 === n.c2, wc: g.wc && r1 === n.r1 && r2 === n.r2 }); };
    piece(n.r1, x.r1 - 1, n.c1, n.c2); // above
    piece(x.r2 + 1, n.r2, n.c1, n.c2); // below
    const m1 = Math.max(n.r1, x.r1), m2 = Math.min(n.r2, x.r2);
    piece(m1, m2, n.c1, x.c1 - 1); // left
    piece(m1, m2, x.c2 + 1, n.c2); // right
  }
  return out;
}
