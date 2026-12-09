// Possible duplicates among the contacts that will print (D30): flags only, never changes data.
// Two rules:
// - same address: house number + street (USPS Pub 28 spellings) + unit + ZIP5 (city when there is no ZIP);
// - same name at a different address (probably moved): same surname and a shared first name
//   (exact, or one a prefix of the other, 3+ letters) for every first name of the shorter list.
import { colOfRole, fieldValue, hasAddress, renderLines } from './fields.js';
import { isEmptyRow } from './model.js';

// USPS Publication 28, appendix C1 (street suffixes): standard abbreviation -> other spellings.
const SUFFIX = {
  aly: 'allee alley ally', anx: 'anex annex annx', arc: 'arcade', ave: 'av aven avenu avenue avn avnue',
  byu: 'bayoo bayou', bch: 'beach', bnd: 'bend', blf: 'bluf bluff', blfs: 'bluffs', btm: 'bot bottm bottom',
  blvd: 'boul boulevard boulv', br: 'brnch branch', brg: 'brdge bridge', brk: 'brook', brks: 'brooks',
  bg: 'burg', bgs: 'burgs', byp: 'bypa bypas bypass byps', cp: 'camp cmp', cyn: 'canyn canyon cnyn',
  cpe: 'cape', cswy: 'causeway causwa', ctr: 'cen cent center centr centre cnter cntr', ctrs: 'centers',
  cir: 'circ circl circle crcl crcle', cirs: 'circles', clf: 'cliff', clfs: 'cliffs', clb: 'club',
  cmn: 'common', cmns: 'commons', cor: 'corner', cors: 'corners', crse: 'course', ct: 'court crt',
  cts: 'courts', cv: 'cove', cvs: 'coves', crk: 'creek', cres: 'crescent crsent crsnt', crst: 'crest',
  xing: 'crossing crssng', xrd: 'crossroad', xrds: 'crossroads', curv: 'curve', dl: 'dale', dm: 'dam',
  dv: 'div divide dvd', dr: 'driv drive drv', drs: 'drives', est: 'estate', ests: 'estates',
  expy: 'exp expr express expressway expw', ext: 'extension extn extnsn', exts: 'extensions', fls: 'falls',
  fry: 'ferry frry', fld: 'field', flds: 'fields', flt: 'flat', flts: 'flats', frd: 'ford', frds: 'fords',
  frst: 'forest forests', frg: 'forg forge', frgs: 'forges', frk: 'fork', frks: 'forks', ft: 'fort frt',
  fwy: 'freeway freewy frway frwy', gdn: 'garden gardn grden grdn', gdns: 'gardens grdns',
  gtwy: 'gateway gatewy gatway gtway', gln: 'glen', glns: 'glens', grn: 'green', grns: 'greens',
  grv: 'grov grove', grvs: 'groves', hbr: 'harb harbor harbr hrbor', hbrs: 'harbors', hvn: 'haven',
  hts: 'ht heights', hwy: 'highway highwy hiway hiwy hway', hl: 'hill', hls: 'hills',
  holw: 'hllw hollow hollows holws', inlt: 'inlet', is: 'island islnd', iss: 'islands islnds', isle: 'isles',
  jct: 'jction jctn junction junctn juncton', jcts: 'jctns junctions', ky: 'key', kys: 'keys',
  knl: 'knol knoll', knls: 'knolls', lk: 'lake', lks: 'lakes', lndg: 'landing lndng', ln: 'lane',
  lgt: 'light', lgts: 'lights', lf: 'loaf', lck: 'lock', lcks: 'locks', ldg: 'ldge lodg lodge', loop: 'loops',
  mnr: 'manor', mnrs: 'manors', mdw: 'meadow', mdws: 'mdw meadows medows', ml: 'mill', mls: 'mills',
  msn: 'missn mssn', mtwy: 'motorway', mt: 'mnt mount', mtn: 'mntain mntn mountain mountin mtin',
  mtns: 'mntns mountains', nck: 'neck', orch: 'orchard orchrd', ovl: 'oval', opas: 'overpass',
  park: 'prk parks', pkwy: 'parkway parkwy pkway pky parkways pkwys', pass: 'passage', psge: 'passage',
  pne: 'pine', pnes: 'pines', pl: 'place', pln: 'plain', plns: 'plains', plz: 'plaza plza', pt: 'point',
  pts: 'points', prt: 'port', prts: 'ports', pr: 'prairie prr', radl: 'rad radial radiel', rnch: 'ranch ranches rnchs',
  rpd: 'rapid', rpds: 'rapids', rst: 'rest', rdg: 'rdge ridge', rdgs: 'ridges', riv: 'river rvr rivr',
  rd: 'road', rds: 'roads', rte: 'route', shl: 'shoal', shls: 'shoals', shr: 'shoar shore', shrs: 'shoars shores',
  skwy: 'skyway', spg: 'spng spring sprng', spgs: 'spngs springs sprngs', sq: 'sqr sqre squ square',
  sqs: 'sqrs squares', sta: 'station statn stn', stra: 'strav straven stravenue stravn strvn strvnue',
  strm: 'stream streme', st: 'street strt str', sts: 'streets', smt: 'sumit sumitt summit', ter: 'terr terrace',
  trwy: 'throughway', trce: 'trace traces', trak: 'track tracks trk trks', trfy: 'trafficway',
  trl: 'trail trails trls', trlr: 'trailer trlrs', tunl: 'tunel tunls tunnel tunnels tunnl', tpke: 'trnpk turnpike turnpk',
  upas: 'underpass', un: 'union', uns: 'unions', vly: 'valley vally vlly', vlys: 'valleys', via: 'vdct viadct viaduct',
  vw: 'view', vws: 'views', vlg: 'vill villag village villg villiage', vlgs: 'villages', vl: 'ville',
  vis: 'vist vista vst vsta', walk: 'walks', wl: 'well', wls: 'wells', way: 'wy',
};
// Directions (dropped from the key: "S. Main" and "Main" are the same mailbox far more often than not).
const DIRS = new Set('n s e w ne nw se sw north south east west northeast northwest southeast southwest'.split(' '));
// Appendix C2: secondary unit designators; the number after one is the unit.
const UNITS = new Set('# apt apartment unit ste suite rm room fl floor bldg building lot trlr spc space dept'.split(' '));
// Cities, only when there is no ZIP.
const CITY = { hts: 'heights', twp: 'township', mt: 'mount', ft: 'fort', st: 'saint', pt: 'point' };
// Words in name cells that are not names.
const FILLER = new Set('the and family families kids kid boys girls children child jr sr ii iii mr mrs ms miss dr'.split(' '));

const ALIAS = new Map();
for (const [std, alts] of Object.entries(SUFFIX)) { ALIAS.set(std, std); for (const a of alts.split(' ')) if (!ALIAS.has(a)) ALIAS.set(a, std); }

const str = (v) => (v == null ? '' : String(v)).trim();
const words = (s) => str(s).toLowerCase().replace(/#/g, ' # ').replace(/[^a-z0-9# ]+/g, ' ').split(/\s+/).filter(Boolean);

// "17446 Plaza Cerado #68", "Apt 4" -> { num: '17446', street: 'plaza cerado', unit: '68' }
function streetKey(street, street2) {
  const w = words(street);
  if (!w.length || !/^\d/.test(w[0])) return null; // no house number: can't tell mailboxes apart
  const num = w.shift();
  let unit = '';
  const take = (ws) => {
    const out = [];
    for (let i = 0; i < ws.length; i++) {
      if (UNITS.has(ws[i]) && i + 1 < ws.length) { unit = ws[i + 1].replace(/^#/, ''); i++; continue; }
      if (UNITS.has(ws[i])) continue;
      out.push(ws[i]);
    }
    return out;
  };
  const core = take(w).filter((x) => !DIRS.has(x)).map((x) => ALIAS.get(x) || x);
  const w2 = words(street2);
  if (w2.length) { const rest = take(w2); if (!unit && rest.length === 1) unit = rest[0]; }
  // The trailing suffix is dropped too ("Memorial Shoreway Dr" = "Memorial Shoreway") when a name is left.
  if (core.length > 1 && ALIAS.has(core.at(-1))) core.pop();
  if (!core.length) return null;
  return { num, street: core.join(' '), unit };
}

function addressKey(tab, row) {
  const v = (role) => { const id = colOfRole(tab, role); return id ? str(row.cells[id]) : ''; };
  const s = streetKey(v('street'), v('street2'));
  if (!s) return null;
  const zip = (fieldValue(tab, row, 'ZIP').match(/\d{5}/) || [])[0];
  const city = words(fieldValue(tab, row, 'City')).map((x) => CITY[x] || x).join(' ');
  const where = zip || city;
  if (!where) return null;
  return `${s.num}|${s.street}|${s.unit}|${where}`;
}

// Surname plus first names: "Nikki, Chris, & Raelynn" -> ['nikki','chris','raelynn'].
function nameKey(tab, row) {
  const v = (role) => { const id = colOfRole(tab, role); return id ? str(row.cells[id]) : ''; };
  const clean = (s) => s.replace(/\([^)]*\)|"[^"]*"/g, ' ');
  let last = v('last'), first = v('first');
  if (!last && !first) {
    const full = clean(v('full')).split(/\s+/).filter(Boolean);
    last = full.pop() || ''; first = full.join(' ');
  }
  let sur = words(clean(last)).filter((x) => !FILLER.has(x)).join(' ');
  const parts = clean(first).split(/,|&|\+|\band\b/i).map((p) => words(p).filter((x) => !FILLER.has(x)));
  // Surname written in the first-name cell ("Family" | "The Smith"): take it from there.
  if (!sur) { const lastPart = parts.findLast((p) => p.length); sur = lastPart?.pop() || ''; }
  const firsts = [...new Set(parts.map((p) => p[0]).filter((x) => x && x.length >= 2))];
  return sur && firsts.length ? { sur, firsts } : null;
}
const sameFirst = (a, b) => a === b || (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a)));

// Exact: the printed label text is the same (case and spacing ignored), so the two labels would be identical.
const labelText = (tab, row, format) => renderLines(tab, row, format).join('\n').toLowerCase().replace(/[ \t]+/g, ' ').trim();

// tabs: the worksheets being printed; format: the label template. Rows are matched only within their own worksheet.
// Returns Map key ('tabId:row') -> { exact: [ref], addr: [ref], name: [ref] } (direct matches), ref = { key, tab, r }.
export function findDupes(tabs, format) {
  const res = new Map();
  for (const tab of tabs) findInTab(tab, format, res);
  return res;
}
function findInTab(tab, format, res) {
  const items = [];
  tab.rows.forEach((row, r) => {
    if (row.print === false || isEmptyRow(row) || !hasAddress(tab, row)) return;
    items.push({ key: `${tab.id}:${r}`, tab, r, row, text: labelText(tab, row, format), addr: addressKey(tab, row), name: nameKey(tab, row) });
  });
  const linked = new Set(); // pairs already linked, so each pair gets one kind (the strongest)
  const link = (a, b, kind) => {
    const pk = a.key < b.key ? `${a.key}|${b.key}` : `${b.key}|${a.key}`;
    if (linked.has(pk)) return;
    linked.add(pk);
    for (const [x, y] of [[a, b], [b, a]]) {
      if (!res.has(x.key)) res.set(x.key, { exact: [], addr: [], name: [] });
      res.get(x.key)[kind].push({ key: y.key, tab: y.tab, r: y.r });
    }
  };
  const pairsBy = (keyOf, kind) => {
    const m = new Map();
    for (const it of items) { const k = keyOf(it); if (!k) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(it); }
    for (const list of m.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) link(list[i], list[j], kind);
  };
  pairsBy((it) => it.text, 'exact');
  pairsBy((it) => it.addr, 'addr');
  // Names: bucket by surname + first 2 letters of each first name, then compare inside a bucket.
  const byName = new Map();
  for (const it of items) if (it.name) for (const f of it.name.firsts) {
    const k = `${it.name.sur}|${f.slice(0, 2)}`;
    if (!byName.has(k)) byName.set(k, new Set());
    byName.get(k).add(it);
  }
  for (const set of byName.values()) {
    const list = [...set];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.addr && a.addr === b.addr) continue; // same address: already flagged as that
      // Every first name of the shorter list must be in the other ("Bob" = "Bob & Kate", but "Tom & Fran" != "Fran & Kathy").
      const [s1, s2] = a.name.firsts.length <= b.name.firsts.length ? [a.name.firsts, b.name.firsts] : [b.name.firsts, a.name.firsts];
      if (s1.every((x) => s2.some((y) => sameFirst(x, y)))) link(a, b, 'name');
    }
  }
}

// Tooltips: one phrase for all of a row's matches.
//   "2 duplicates (rows 1, 2)"            every match is exact
//   "possible duplicate, moved? (row 1)"  every match is the same name at another address
//   "2 possible duplicates? (rows 3, 4)"  anything else (same address, or a mix of kinds)
// who(ref) names a match: a row number (grid) or the contact's name (labels); whoMoved for the moved-only phrase.
function tip(d, who, whoMoved = who) {
  const all = [...d.exact, ...d.addr, ...d.name].sort((a, b) => a.r - b.r);
  const n = all.length, s = n === 1 ? '' : 's', num = n > 1 ? `${n} ` : '';
  const moved = d.name.length === n;
  const names = all.map(moved ? whoMoved : who).join(', '); // all of them, however many
  const out = d.exact.length === n ? `${num}duplicate${s}` : moved ? `${num}possible duplicate${s}, moved?` : `${num}possible duplicate${s}?`;
  return `${out.charAt(0).toUpperCase()}${out.slice(1)} (${names})`;
}
// Grid row numbers: "rows 3, 4".
export function rowTip(d) {
  const t = tip(d, (x) => String(x.r + 1));
  return t.replace(/\((\d+)\)/g, '(row $1)').replace(/\((\d+(, \d+)+)\)/g, '(rows $1)');
}
// Labels: no row numbers. One match: "Possible duplicate of A?"; several: "4 possible duplicates: A, B and C" (a repeated
// name is listed once); moved: "Possible duplicate, moved to X?" / "2 possible duplicates, moved to X or Y?".
export function labelTip(d) {
  const who = (x) => fieldValue(x.tab, x.tab.rows[x.r], 'Name') || `row ${x.r + 1}`;
  const where = (x) => { const id = colOfRole(x.tab, 'street'); return (id && str(x.tab.rows[x.r].cells[id])) || who(x); };
  const all = [...d.exact, ...d.addr, ...d.name].sort((a, b) => a.r - b.r);
  const n = all.length;
  const join = (f, word) => { const u = [...new Set(all.map(f))]; return u.length > 1 ? `${u.slice(0, -1).join(', ')} ${word} ${u.at(-1)}` : u[0]; };
  const exact = d.exact.length === n;
  if (d.name.length === n) return `${n > 1 ? `${n} possible duplicates` : 'Possible duplicate'}, moved to ${join(where, 'or')}?`;
  if (n === 1) return `${exact ? 'Duplicate' : 'Possible duplicate'} of ${join(who, 'and')}${exact ? '' : '?'}`;
  return `${n} ${exact ? 'duplicates' : 'possible duplicates'}: ${join(who, 'and')}`;
}
