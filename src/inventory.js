'use strict';
/**
 * FixDesk asset inventory: validation, warranty tracking, CSV import and the JQL that
 * finds every ticket an asset appeared in. Pure functions, no Forge imports.
 */

const ASSET_TYPES = {
  computer: { label: 'Desktop PC', category: 'computer' },
  laptop: { label: 'Laptop', category: 'computer' },
  monitor: { label: 'Monitor', category: 'computer' },
  printer: { label: 'Printer / MFP', category: 'printer' },
  camera: { label: 'IP camera', category: 'cctv' },
  nvr: { label: 'NVR / DVR recorder', category: 'cctv' },
  switch: { label: 'Network switch', category: 'network' },
  router: { label: 'Router / modem / firewall', category: 'network' },
  'access-point': { label: 'Wi-Fi access point', category: 'network' },
  ups: { label: 'UPS', category: 'power' },
  server: { label: 'Server / NAS', category: 'computer' },
  phone: { label: 'IP phone / PBX', category: 'phone' },
  other: { label: 'Other', category: 'general' },
};

const TAG_RE = /^[A-Z0-9][A-Z0-9-]{1,19}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TEXT = 120;
const WARRANTY_SOON_DAYS = 30;

function clean(v, max = MAX_TEXT) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
}

function validDate(s) {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Validate and normalise user input. Returns { asset, errors }. */
function normalizeAsset(input = {}) {
  const errors = [];
  const tag = clean(input.tag, 20).toUpperCase().replace(/\s+/g, '-');
  if (!TAG_RE.test(tag)) errors.push('Tag must be 2-20 letters, digits or dashes, e.g. PC-0042.');

  let type = clean(input.type, 20).toLowerCase();
  if (!ASSET_TYPES[type]) {
    if (type) errors.push(`Unknown type "${type}". Use one of: ${Object.keys(ASSET_TYPES).join(', ')}.`);
    type = 'other';
  }

  const asset = {
    tag,
    type,
    name: clean(input.name),
    location: clean(input.location),
    assignedTo: clean(input.assignedTo),
    serial: clean(input.serial, 60),
    purchaseDate: clean(input.purchaseDate, 10),
    warrantyEnd: clean(input.warrantyEnd, 10),
    notes: clean(input.notes, 500),
  };
  for (const f of ['purchaseDate', 'warrantyEnd']) {
    if (asset[f] && !validDate(asset[f])) errors.push(`${f} must be a date like 2027-03-31.`);
  }
  if (asset.purchaseDate && asset.warrantyEnd && validDate(asset.purchaseDate) && validDate(asset.warrantyEnd) &&
      asset.warrantyEnd < asset.purchaseDate) {
    errors.push('Warranty end is before the purchase date.');
  }
  if (!asset.name) asset.name = ASSET_TYPES[type].label;
  return { asset, errors };
}

function daysBetween(fromIso, toIso) {
  return Math.round((new Date(`${toIso}T00:00:00Z`) - new Date(`${fromIso}T00:00:00Z`)) / 86400000);
}

/** Warranty state on `today` (YYYY-MM-DD): unknown / expired / expiring / ok. */
function warrantyStatus(asset, today) {
  if (!asset || !asset.warrantyEnd || !validDate(asset.warrantyEnd)) return { state: 'unknown', days: null };
  const days = daysBetween(today, asset.warrantyEnd);
  if (days < 0) return { state: 'expired', days };
  if (days <= WARRANTY_SOON_DAYS) return { state: 'expiring', days };
  return { state: 'ok', days };
}

/** Counts by type and warranty state, plus the assets that need attention. */
function inventoryStats(assets, today) {
  const byType = {};
  const byWarranty = { ok: 0, expiring: 0, expired: 0, unknown: 0 };
  const attention = [];
  for (const a of assets || []) {
    byType[a.type] = (byType[a.type] || 0) + 1;
    const w = warrantyStatus(a, today);
    byWarranty[w.state] += 1;
    if (w.state === 'expiring' || w.state === 'expired') attention.push({ tag: a.tag, name: a.name, ...w });
  }
  attention.sort((x, y) => x.days - y.days);
  return { total: (assets || []).length, byType, byWarranty, attention };
}

/** Does the asset type fit the ticket's category? Helps spot a wrong tag in a ticket. */
function assetMatchesCategory(asset, category) {
  if (!asset || !category || category === 'general') return true;
  const t = ASSET_TYPES[asset.type];
  return !t || t.category === 'general' || t.category === category;
}

/** Minimal CSV parser: commas, double-quoted fields, "" escapes, CRLF. */
function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === ';') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

const CSV_COLUMNS = ['tag', 'type', 'name', 'location', 'assignedTo', 'serial', 'purchaseDate', 'warrantyEnd', 'notes'];

/**
 * Import assets from CSV. The first row must be a header using the column names above
 * (case-insensitive; "assigned to" / "warranty end" spellings accepted).
 * Returns { assets, errors: [{ line, messages }] }.
 */
function importCsv(text, maxRows = 500) {
  const rows = parseCsvRows(text);
  if (!rows.length) return { assets: [], errors: [{ line: 1, messages: ['The file is empty.'] }] };
  const key = (h) => h.toLowerCase().replace(/[\s_-]/g, '');
  const header = rows[0].map((h) => CSV_COLUMNS.find((c) => key(c) === key(h)) || null);
  if (!header.includes('tag')) return { assets: [], errors: [{ line: 1, messages: ['Header must contain a "tag" column.'] }] };

  const assets = [];
  const errors = [];
  const seen = new Set();
  rows.slice(1, maxRows + 1).forEach((r, i) => {
    const input = {};
    header.forEach((col, j) => { if (col) input[col] = r[j]; });
    const { asset, errors: errs } = normalizeAsset(input);
    if (seen.has(asset.tag)) errs.push(`Duplicate tag ${asset.tag} in the file.`);
    if (errs.length) errors.push({ line: i + 2, messages: errs });
    else { seen.add(asset.tag); assets.push(asset); }
  });
  if (rows.length - 1 > maxRows) errors.push({ line: maxRows + 2, messages: [`Only the first ${maxRows} rows were read.`] });
  return { assets, errors };
}

/** JQL that finds tickets mentioning an asset tag (text search), newest first. */
function assetHistoryJql(tag, projectKey) {
  const safeTag = String(tag || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!safeTag) throw new Error('Asset tag is empty.');
  const project = projectKey && /^[A-Z][A-Z0-9_]+$/.test(projectKey) ? `project = ${projectKey} AND ` : '';
  return `${project}text ~ "\\"${safeTag}\\"" ORDER BY created DESC`;
}

module.exports = {
  ASSET_TYPES,
  CSV_COLUMNS,
  WARRANTY_SOON_DAYS,
  normalizeAsset,
  warrantyStatus,
  inventoryStats,
  assetMatchesCategory,
  parseCsvRows,
  importCsv,
  assetHistoryJql,
};
