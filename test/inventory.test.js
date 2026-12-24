'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeAsset, warrantyStatus, inventoryStats, assetMatchesCategory, parseCsvRows, importCsv, assetHistoryJql } = require('../src/inventory');
const { normalizeSettings } = require('../src/settings');
const { DEFAULT_SETTINGS } = require('../src/triage');

test('normalizeAsset cleans the tag and fills the name', () => {
  const { asset, errors } = normalizeAsset({ tag: ' pc 0042 ', type: 'computer' });
  assert.deepEqual(errors, []);
  assert.equal(asset.tag, 'PC-0042');
  assert.ok(asset.name);
});

test('normalizeAsset rejects bad tags, types and dates', () => {
  assert.ok(normalizeAsset({ tag: '' }).errors.length);
  assert.ok(normalizeAsset({ tag: 'PC-1', type: 'toaster' }).errors.length);
  assert.ok(normalizeAsset({ tag: 'PC-1', warrantyEnd: '2026-13-40' }).errors.length);
  assert.ok(normalizeAsset({ tag: 'PC-1', purchaseDate: '2026-05-01', warrantyEnd: '2025-05-01' }).errors.length);
});

test('warrantyStatus states', () => {
  const today = '2026-12-12';
  assert.equal(warrantyStatus({ warrantyEnd: '2026-12-01' }, today).state, 'expired');
  assert.equal(warrantyStatus({ warrantyEnd: '2026-12-30' }, today).state, 'expiring');
  assert.equal(warrantyStatus({ warrantyEnd: '2028-01-01' }, today).state, 'ok');
  assert.equal(warrantyStatus({}, today).state, 'unknown');
});

test('inventoryStats counts and sorts attention', () => {
  const s = inventoryStats(
    [
      { tag: 'PC-1', type: 'computer', warrantyEnd: '2026-12-30' },
      { tag: 'PC-2', type: 'computer', warrantyEnd: '2026-11-01' },
      { tag: 'PRN-1', type: 'printer' },
    ],
    '2026-12-12'
  );
  assert.equal(s.total, 3);
  assert.equal(s.byType.computer, 2);
  assert.equal(s.byWarranty.unknown, 1);
  assert.deepEqual(s.attention.map((a) => a.tag), ['PC-2', 'PC-1']);
});

test('assetMatchesCategory', () => {
  assert.equal(assetMatchesCategory({ type: 'printer' }, 'printer'), true);
  assert.equal(assetMatchesCategory({ type: 'printer' }, 'network'), false);
});

test('parseCsvRows handles quotes, semicolons, CRLF and BOM', () => {
  const rows = parseCsvRows('﻿tag;name\r\nPC-1;"Desk; ""A"""\r\n');
  assert.deepEqual(rows, [['tag', 'name'], ['PC-1', 'Desk; "A"']]);
});

test('importCsv imports rows and reports errors per line', () => {
  const csv = 'tag,type,name,warrantyEnd\nPC-1,computer,"Acc, PC",2027-01-01\nPC-1,computer,dup,\n!!,laptop,bad,\nPRN-2,printer,HP,';
  const { assets, errors } = importCsv(csv);
  assert.deepEqual(assets.map((a) => a.tag), ['PC-1', 'PRN-2']);
  assert.equal(assets[0].name, 'Acc, PC');
  assert.deepEqual(errors.map((e) => e.line), [3, 4]);
});

test('assetHistoryJql quotes and sanitises the tag', () => {
  assert.equal(assetHistoryJql('PC-0042', 'IT'), 'project = IT AND text ~ "\\"PC-0042\\"" ORDER BY created DESC');
  assert.ok(!assetHistoryJql('PC-1" OR x', 'IT').includes('OR x"'));
  assert.throws(() => assetHistoryJql('""', 'IT'));
  assert.equal(assetHistoryJql('PC-1', 'IT OR 1=1'), 'text ~ "\\"PC-1\\"" ORDER BY created DESC');
});

test('normalizeSettings validates and falls back', () => {
  const s = normalizeSettings({ utcOffsetMinutes: 9999, workdayStart: 8, workdayEnd: 17, language: 'tr', autoTriage: false, assetPrefixes: 'pc, prn, kasa' });
  assert.equal(s.utcOffsetMinutes, DEFAULT_SETTINGS.utcOffsetMinutes);
  assert.equal(s.workdayStart, 8);
  assert.equal(s.workdayEnd, 17);
  assert.equal(s.language, 'tr');
  assert.equal(s.autoTriage, false);
  assert.deepEqual(s.assetPrefixes, ['PC', 'PRN', 'KASA']);
  assert.equal(normalizeSettings({ workdayStart: 18, workdayEnd: 9 }).workdayStart, DEFAULT_SETTINGS.workdayStart);
});
