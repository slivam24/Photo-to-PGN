// Apps Script (scripts/opravy-apps-script.gs) s napodobenými službami Google: kontrola dat na veřejné adrese a denní limit fotek
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '../scripts/opravy-apps-script.gs'), 'utf8');

function load(props) {
  const rows = [], fetched = [];
  const store = Object.assign({}, props);
  const g = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheets: () => [{ getLastRow: () => rows.length, appendRow: r => rows.push(r), getDataRange: () => ({ getValues: () => rows }) }] }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { createTextOutput: t => ({ text: t, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => store[k] || null, setProperty: (k, v) => { store[k] = v; } }) },
    Utilities: { formatDate: () => '2026-12-17' },
    UrlFetchApp: { fetch: (url, o) => { fetched.push({ url, o }); return { getResponseCode: () => 200, getContentText: () => '{"responses":[{"fullTextAnnotation":{}}]}' }; } }
  };
  const doPost = new Function(...Object.keys(g), src + '\nreturn doPost;')(...Object.values(g));
  const post = d => doPost({ postData: { contents: JSON.stringify(d) } }).text;
  return { post, rows, fetched, store };
}

test('Apps Script: opravy verze 1 a 2 projdou, nesmysl ne', () => {
  const s = load();
  assert.equal(s.post({ v: 1, lang: 'czech', plies: [['e4', 'e4', 0]] }), 'ok');
  assert.equal(s.post({ v: 2, lang: 'czech', plies: [['e4', 'e4', 0]], result: '1-0', ocr: [[['e4', 1, 2, 3, 4, []]]] }), 'ok');
  assert.deepEqual(s.rows[1].slice(1, 4), ['czech', '[["e4","e4",0]]', '1-0']);
  assert.equal(s.post({ v: 2, lang: 'czech', plies: [['e4', 'e4; DROP', 0]] }), 'chyba');
  assert.equal(s.post({ v: 3, lang: 'czech', plies: [['e4', 'e4', 0]] }), 'chyba');
  assert.equal(s.rows.length, 2);
});

test('Apps Script: nejvýš 200 oprav denně', () => {
  const s = load({ FEEDBACK_COUNT: '2026-12-17|199' });
  assert.equal(s.post({ v: 1, lang: 'czech', plies: [['e4', 'e4', 0]] }), 'ok');
  assert.equal(s.post({ v: 1, lang: 'czech', plies: [['e4', 'e4', 0]] }), 'plno');
  assert.equal(s.rows.length, 1);
});

test('Apps Script: čtení fotky s klíčem aplikace, nejvýš 100 denně', () => {
  const img = 'A'.repeat(200);
  assert.equal(JSON.parse(load().post({ vision: img })).error.code, 500); // bez VISION_KEY
  const s = load({ VISION_KEY: 'test-klic', VISION_COUNT: '2026-12-16|100' }); // včerejší počet se nepočítá
  for (let i = 0; i < 100; i++) assert.ok(JSON.parse(s.post({ vision: img })).responses);
  assert.equal(JSON.parse(s.post({ vision: img })).error.code, 'limit');
  assert.equal(s.fetched.length, 100);
  assert.equal(s.fetched[0].o.headers['X-Goog-Api-Key'], 'test-klic');
  assert.equal(JSON.parse(s.fetched[0].o.payload).requests[0].image.content, img);
  assert.equal(JSON.parse(s.post({ vision: '<script>' })).error.code, 400);
});
