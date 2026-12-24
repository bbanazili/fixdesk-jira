'use strict';
/**
 * Forge KVS (app storage) wrapper. Assets are stored one per key ("asset:PC-0042");
 * team settings under "settings". Data never leaves Atlassian's platform.
 */
const { kvs, WhereConditions } = require('@forge/kvs');
const { normalizeSettings } = require('./settings');

const ASSET_PREFIX = 'asset:';
const SETTINGS_KEY = 'settings';

async function getSettings() {
  return normalizeSettings((await kvs.get(SETTINGS_KEY)) || {});
}

async function saveSettings(input) {
  const s = normalizeSettings(input);
  await kvs.set(SETTINGS_KEY, s);
  return s;
}

async function getAsset(tag) {
  return (await kvs.get(ASSET_PREFIX + String(tag).toUpperCase())) || null;
}

async function putAsset(asset) {
  const now = new Date().toISOString();
  const prev = await getAsset(asset.tag);
  const value = { ...asset, createdAt: prev ? prev.createdAt : now, updatedAt: now };
  await kvs.set(ASSET_PREFIX + asset.tag, value);
  return value;
}

async function deleteAsset(tag) {
  await kvs.delete(ASSET_PREFIX + String(tag).toUpperCase());
}

/** All assets, following cursors (KVS returns at most 100 per page). */
async function listAssets(max = 2000) {
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(ASSET_PREFIX)).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    for (const r of page.results || []) out.push(r.value);
    cursor = page.nextCursor;
  } while (cursor && out.length < max);
  return out.sort((a, b) => a.tag.localeCompare(b.tag));
}

async function getAssets(tags) {
  const found = await Promise.all((tags || []).map((t) => getAsset(t)));
  return found.filter(Boolean);
}

module.exports = { getSettings, saveSettings, getAsset, putAsset, deleteAsset, listAssets, getAssets };
