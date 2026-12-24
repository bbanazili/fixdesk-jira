'use strict';
const { DEFAULT_SETTINGS } = require('./triage');

/** Validate settings coming from the inventory page; unknown or bad values fall back to defaults. */
function normalizeSettings(input = {}) {
  const s = { ...DEFAULT_SETTINGS };
  const int = (v, min, max) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= min && n <= max ? n : null;
  };
  const off = int(input.utcOffsetMinutes, -720, 840);
  if (off !== null) s.utcOffsetMinutes = off;
  const start = int(input.workdayStart, 0, 23);
  const end = int(input.workdayEnd, 1, 24);
  if (start !== null && end !== null && end > start) {
    s.workdayStart = start;
    s.workdayEnd = end;
  }
  if (Array.isArray(input.workdays)) {
    const days = [...new Set(input.workdays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
    if (days.length) s.workdays = days;
  }
  if (input.language === 'tr' || input.language === 'en') s.language = input.language;
  if (typeof input.autoTriage === 'boolean') s.autoTriage = input.autoTriage;
  if (Array.isArray(input.assetPrefixes) || typeof input.assetPrefixes === 'string') {
    const list = (Array.isArray(input.assetPrefixes) ? input.assetPrefixes : input.assetPrefixes.split(/[,\s]+/))
      .map((p) => String(p).toUpperCase().replace(/[^A-Z0-9]/g, ''))
      .filter((p) => p.length >= 1 && p.length <= 6);
    const uniq = [...new Set(list)].slice(0, 40);
    if (uniq.length) s.assetPrefixes = uniq;
  }
  return s;
}

module.exports = { normalizeSettings };
