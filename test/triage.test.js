'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { classify, prioritize, findAssetTags, addBusinessHours, slaState, triage, describeTriage, normalize } = require('../src/triage');

test('normalize folds Turkish letters', () => {
  assert.equal(normalize('YAZICI Çalışmıyor İnternet Göğüs'), 'yazici calismiyor internet gogus');
});

test('classify English tickets', () => {
  assert.equal(classify('Printer is jammed again', 'paper stuck in tray 2').category, 'printer');
  assert.equal(classify('No internet on 2nd floor', 'wifi connected but no internet').category, 'network');
  assert.equal(classify('Our POS terminal froze', '').category, 'computer');
  assert.equal(classify('Outlook keeps asking for password', '').category, 'email');
});

test('classify Turkish tickets, with and without Turkish letters', () => {
  assert.equal(classify('Yazıcı kağıt sıkıştırıyor', '').category, 'printer');
  assert.equal(classify('Yazici kagit sikistiriyor', '').category, 'printer');
  assert.equal(classify('İnternet yok', 'modem ışıkları yanıyor').category, 'network');
  assert.equal(classify('Kamera kayıt almıyor', 'NVR ekranı siyah').category, 'cctv');
});

test('classify falls back to general', () => {
  const c = classify('Hello', 'something odd');
  assert.equal(c.category, 'general');
  assert.equal(c.confidence, 0);
});

test('priority rules P1..P4', () => {
  assert.equal(prioritize('Server down, nobody can work', '').priority, 'P1');
  assert.equal(prioritize('Tüm ofiste internet yok', '').priority, 'P1');
  assert.equal(prioritize('Nobody in the office has internet', '').priority, 'P1');
  assert.equal(prioritize('POS çalışmıyor, satış yapamıyoruz', '').priority, 'P1');
  assert.equal(prioritize('My laptop does not start, urgent', '').priority, 'P2');
  assert.equal(prioritize('Bilgisayarım açılmıyor', '').priority, 'P2');
  assert.equal(prioritize('Internet is slow sometimes', '').priority, 'P3');
  assert.equal(prioritize('New user account request for Ali', '').priority, 'P4');
  assert.equal(prioritize('Yeni kullanıcı için talep', '').priority, 'P4');
});

test('whole-word guards avoid false positives', () => {
  // "posta" must not match "=pos"; "sorun" must not match "=soru"
  assert.notEqual(prioritize('E-posta ayarı', 'küçük bir sorun var').priority, 'P1');
  assert.notEqual(prioritize('', 'küçük bir sorun var').priority, 'P4');
});

test('findAssetTags finds, uppercases and dedupes tags', () => {
  assert.deepEqual(findAssetTags('pc-0042 and PRN-7, again PC-0042; not XPC-1 or PC-12a'), ['PC-0042', 'PRN-7']);
  assert.deepEqual(findAssetTags('Kamera CAM-03 ve NVR-1 kayıt yok'), ['CAM-03', 'NVR-1']);
  assert.deepEqual(findAssetTags('PC-1', []), []);
  assert.deepEqual(findAssetTags('BOX-9 here', ['BOX']), ['BOX-9']);
});

// 2026-12-14 is a Monday. TR time is UTC+3.
test('addBusinessHours within one day (TR)', () => {
  assert.equal(addBusinessHours(new Date('2026-12-14T07:00:00Z'), 4).toISOString(), '2026-12-14T11:00:00.000Z');
});

test('addBusinessHours rolls over the evening', () => {
  assert.equal(addBusinessHours(new Date('2026-12-14T14:00:00Z'), 4).toISOString(), '2026-12-15T09:00:00.000Z');
});

test('addBusinessHours skips the weekend', () => {
  // Friday 16:00 TR + 8h -> Monday 15:00 TR
  assert.equal(addBusinessHours(new Date('2026-12-18T13:00:00Z'), 8).toISOString(), '2026-12-21T12:00:00.000Z');
  // Saturday 11:00 TR + 1h -> Monday 10:00 TR
  assert.equal(addBusinessHours(new Date('2026-12-12T08:00:00Z'), 1).toISOString(), '2026-12-14T07:00:00.000Z');
});

test('addBusinessHours before opening starts at opening', () => {
  // Monday 07:30 TR + 1h -> 10:00 TR
  assert.equal(addBusinessHours(new Date('2026-12-14T04:30:00Z'), 1).toISOString(), '2026-12-14T07:00:00.000Z');
});

test('addBusinessHours honours the UTC offset setting', () => {
  const utc = { utcOffsetMinutes: 0 };
  assert.equal(addBusinessHours(new Date('2026-12-14T10:00:00Z'), 4, utc).toISOString(), '2026-12-14T14:00:00.000Z');
});

test('slaState ok / due-soon / breached', () => {
  const now = new Date('2026-12-14T10:00:00Z');
  assert.equal(slaState('2026-12-14T16:00:00Z', now, 8).state, 'ok');
  assert.equal(slaState('2026-12-14T11:00:00Z', now, 8).state, 'due-soon');
  assert.equal(slaState('2026-12-14T09:00:00Z', now, 8).state, 'breached');
});

test('triage returns a full report in Turkish', () => {
  const t = triage({
    summary: 'Muhasebe yazıcısı PRN-007 çalışmıyor',
    description: 'Kağıt sıkıştı uyarısı veriyor',
    createdAt: '2026-12-14T07:00:00Z',
    settings: { language: 'tr' },
  });
  assert.equal(t.category, 'printer');
  assert.equal(t.priority, 'P2');
  assert.equal(t.jiraPriority, 'High');
  assert.deepEqual(t.assetTags, ['PRN-007']);
  assert.deepEqual(t.labels, ['fixdesk-printer', 'fixdesk-p2']);
  assert.ok(t.checklist.length >= 3);
  assert.equal(t.sla.respondBy, '2026-12-14T09:00:00.000Z');
  assert.match(describeTriage(t), /P2/);
});
