// Field roles, header auto-detection and the label template ("mail merge") engine.
// Columns are free-form; a template like "{First Name} {Last Name}" refers to fields by name.
// Each tab resolves a field by exact header name first, then by role (so {ZIP} finds "Postal Code").

const norm = (s) => String(s ?? '').toLowerCase().replace(/[_\-./]+/g, ' ').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
const str = (v) => (v == null ? '' : String(v)).trim();

export const ROLES = {
  first: /^(first|first name|firstname|given name|fname|first names|forename)$/,
  last: /^(last|last name|lastname|surname|family name|lname)$/,
  full: /^(name|names|full name|fullname|recipient|addressee|contact|contact name|mailing name|to|display name)$/,
  company: /^(company|company name|organization|organisation|business|org)$/,
  street: /^(street|street 1|address|address 1|address1|addr|addr 1|addr1|street address|address line 1|line 1|mailing address|mailing street)$/,
  street2: /^(street 2|address 2|address2|addr 2|addr2|address line 2|line 2|apt|apartment|suite|unit|apt suite)$/,
  city: /^(city|town|locality)$/,
  cityline: /^(city state zip|city st zip|city state zip code|city state postal code|citystatezip|csz)$/,
  state: /^(state|st|province|region|state province)$/,
  zip: /^(zip|zip code|zipcode|postal|postal code|postcode|zip postal code)$/,
  email: /^(e ?mail|e ?mail address|email 1|primary email|mail|email address)$/,
  phone: /^(phone|phone number|phone 1|tel|telephone|mobile|mobile phone|cell|cell phone|primary phone)$/,
  copies: /^(copies|copy|qty|quantity|count|labels|num labels)$/,
};
// Canonical names: used for new tabs and default template tokens.
export const CANON = {
  first: 'First Name', last: 'Last Name', full: 'Name', company: 'Company', street: 'Street', street2: 'Street 2',
  city: 'City', cityline: 'City State ZIP', state: 'State', zip: 'ZIP', email: 'Email', phone: 'Phone', copies: 'Copies',
};
export const ADDRESS_ROLES = ['street', 'street2', 'city', 'cityline', 'state', 'zip'];
export const DEFAULT_COLUMNS = ['first', 'last', 'street', 'street2', 'city', 'state', 'zip', 'email', 'phone'].map((r) => CANON[r]);
export const DEFAULT_TEMPLATE = '{First Name} {Last Name}\n{Company}\n{Street}\n{Street 2}\n{City}, {State} {ZIP}';

export function roleOf(header) {
  const n = norm(header);
  for (const [role, re] of Object.entries(ROLES)) if (re.test(n)) return role;
  return null;
}

// Per-tab lookup tables, cached until the tab's columns change.
const cache = new WeakMap();
export function colIndex(tab) {
  const sig = tab.cols.map((c) => `${c.id}=${c.name}`).join('|');
  const hit = cache.get(tab);
  if (hit && hit.sig === sig) return hit;
  const byName = new Map(), byRole = new Map();
  for (const c of tab.cols) {
    const n = norm(c.name);
    if (n && !byName.has(n)) byName.set(n, c.id);
    const r = roleOf(c.name);
    if (r && !byRole.has(r)) byRole.set(r, c.id);
  }
  const ix = { sig, byName, byRole };
  cache.set(tab, ix);
  return ix;
}
export const colOfRole = (tab, role) => colIndex(tab).byRole.get(role) || null;

const CITY_LINE = /^(.+?)[,\s]+([A-Za-z]{2})\.?\s+(\d{5}(?:-?\d{4})?)$/;
function cityLine(tab, row) {
  const id = colOfRole(tab, 'cityline');
  const v = id ? str(row.cells[id]) : '';
  if (!v) return null;
  const m = v.match(CITY_LINE);
  return m ? { city: m[1], state: m[2].toUpperCase(), zip: m[3] } : { city: v, state: '', zip: '' };
}

// Field id for a template token in this tab: exact header, else same role.
export function resolveToken(tab, token) {
  const ix = colIndex(tab);
  const n = norm(token);
  if (ix.byName.has(n)) return { col: ix.byName.get(n) };
  const role = roleOf(token);
  if (role && ix.byRole.has(role)) return { col: ix.byRole.get(role), role };
  return { role };
}

export function fieldValue(tab, row, token) {
  const { col, role } = resolveToken(tab, token);
  let v = col ? str(row.cells[col]) : '';
  if (!col) {
    // Fallbacks so one template works for differently shaped sheets.
    if (role === 'first' && !colOfRole(tab, 'last')) v = str(row.cells[colOfRole(tab, 'full')]);
    else if (role === 'full') v = [str(row.cells[colOfRole(tab, 'first')]), str(row.cells[colOfRole(tab, 'last')])].filter(Boolean).join(' ');
    else if (role === 'city' || role === 'state' || role === 'zip') v = cityLine(tab, row)?.[role] || '';
  }
  if ((role === 'state' || roleOf(token) === 'state') && /^[a-z]{2}$/i.test(v)) v = v.toUpperCase();
  return v;
}

// Removes separators left dangling by empty fields: ", CA 90210" -> "CA 90210", "Town,  " -> "Town".
function tidy(line) {
  return line
    .replace(/[ \t]+/g, ' ')
    .replace(/\s+([,;])/g, '$1')
    .replace(/([,;])(\s*[,;])+/g, '$1')
    .replace(/^[\s,;\-–·|]+|[\s,;\-–·|]+$/g, '')
    .trim();
}

export const tokensOf = (template) => [...String(template).matchAll(/\{([^{}]+)\}/g)].map((m) => m[1].trim());

// Label lines for one row: fill tokens, tidy each line, drop lines that end up empty.
export function renderLines(tab, row, template) {
  return String(template).split('\n')
    .map((line) => tidy(line.replace(/\{([^{}]+)\}/g, (_, t) => fieldValue(tab, row, t.trim()))))
    .filter(Boolean);
}

export function hasAddress(tab, row) {
  return ADDRESS_ROLES.some((r) => { const id = colOfRole(tab, r); return id && str(row.cells[id]); });
}

// copies: 'auto' (a Copies-like column if present), '' (always 1) or a header name.
export function copiesOf(tab, row, copies) {
  let id = null;
  if (copies === 'auto') id = colOfRole(tab, 'copies');
  else if (copies) id = resolveToken(tab, copies).col;
  if (!id) return 1;
  const s = str(row.cells[id]);
  if (s === '') return 1;
  const n = parseInt(s, 10);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 9999) : 1;
}

// Sample contact for previews when there is no data yet.
export const SAMPLE = {
  first: 'John', last: 'Doe', full: 'John Doe', company: '', street: '123 Main St', street2: 'Apt 4',
  city: 'Anytown', state: 'CA', zip: '90210', email: 'john.doe@example.com', phone: '(555) 123-4567', copies: '1',
};
