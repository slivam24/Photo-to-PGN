// Apps Script (scripts/opravy-apps-script.gs) s napodobenými službami Google: kontrola dat na veřejné adrese a denní limit fotek
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '../scripts/opravy-apps-script.gs'), 'utf8');

function load(props, reply = '{"responses":[{"fullTextAnnotation":{}}]}', code = 200) {
  const rows = [], fetched = [];
  const store = Object.assign({}, props);
  const g = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheets: () => [{ getLastRow: () => rows.length, appendRow: r => rows.push(r), getDataRange: () => ({ getValues: () => rows }) }] }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { createTextOutput: t => ({ text: t, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => store[k] || null, setProperty: (k, v) => { store[k] = v; } }) },
    Utilities: { formatDate: () => '2026-12-17' },
    console: { error() {} },
    UrlFetchApp: { fetch: (url, o) => { fetched.push({ url, o }); return { getResponseCode: () => code, getContentText: () => (typeof reply === 'function' ? reply(url) : reply) }; } }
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

test('Apps Script: partiář přes Claude, pevné zadání, 200 denně a s potvrzením 400', () => {
  const img = '/9j/' + 'A'.repeat(200), answer = (stop, text) => JSON.stringify({ stop_reason: stop, content: [{ type: 'thinking', thinking: '' }, { type: 'text', text }] });
  assert.equal(JSON.parse(load().post({ claude: img })).error.code, 500); // bez CLAUDE_KEY
  const s = load({ CLAUDE_KEY: 'test-klic' }, answer('end_turn', '1. e4 | e5'));
  assert.equal(JSON.parse(s.post({ claude: 'A'.repeat(200) })).error.code, 400); // není JPEG
  assert.deepEqual(JSON.parse(s.post({ claude: img, prompt: 'něco jiného', model: 'x' })), { text: '1. e4 | e5' });
  const sent = JSON.parse(s.fetched[0].o.payload);
  assert.equal(sent.messages[0].content[1].text, require('../web/transcript.js').PROMPT); // zadání z webu nejde podstrčit a je stejné jako v aplikaci
  assert.equal(sent.model, 'claude-sonnet-5-6');
  assert.equal(s.fetched[0].o.headers['x-api-key'], 'test-klic');
  for (let i = 1; i < 200; i++) assert.ok(JSON.parse(s.post({ claude: img })).text);
  assert.equal(JSON.parse(s.post({ claude: img })).error.code, 'limit');
  assert.equal(s.fetched.length, 200);
  // nutně potřebuje: pokračuje, ale jen do denního maxima
  assert.equal(JSON.parse(s.post({ claude: img, urgent: 'ano' })).error.code, 'limit');
  for (let i = 200; i < 400; i++) assert.ok(JSON.parse(s.post({ claude: img, urgent: true })).text);
  assert.equal(JSON.parse(s.post({ claude: img, urgent: true })).error.code, 'stop');
  assert.equal(s.fetched.length, 400);
  // chyba služby neprozradí podrobnosti účtu, nedokončená odpověď se nevydává za celou
  assert.ok(!load({ CLAUDE_KEY: 'k' }, '{"error":{"message":"credit balance"}}', 400).post({ claude: img }).includes('credit'));
  assert.equal(JSON.parse(load({ CLAUDE_KEY: 'k' }, answer('max_tokens', '1. e4')).post({ claude: img })).error.code, 422);
  assert.equal(JSON.parse(load({ CLAUDE_KEY: 'k' }, '<html>').post({ claude: img })).error.code, 504);
});

test('Apps Script: oba partiáře naráz, vlastní zadání, do limitu se počítají dva', () => {
  const img = '/9j/' + 'A'.repeat(200), s = load({ CLAUDE_KEY: 'k', CLAUDE_COUNT: '2026-12-17|197' }, JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: '1. e4 | e5' }] }));
  assert.deepEqual(JSON.parse(s.post({ pair: [img, img, img] })), { text: '1. e4 | e5' });
  const sent = JSON.parse(s.fetched[0].o.payload), content = sent.messages[0].content;
  assert.deepEqual(content.map(c => c.type), ['image', 'image', 'image', 'text']);
  assert.equal(content[3].text, require('../web/transcript.js').PAIR_PROMPT);
  assert.equal(sent.output_config.effort, 'low');
  assert.equal(JSON.parse(s.post({ pair: [img, img] })).error.code, 'limit'); // 199 + 2
  assert.equal(JSON.parse(s.post({ claude: img })).text, '1. e4 | e5');
  assert.equal(JSON.parse(s.post({ pair: [img, 'nesmysl'] })).error.code, 400);
  assert.equal(JSON.parse(s.post({ pair: Array(7).fill(img) })).error.code, 400);
  assert.equal(s.fetched.length, 2);
});

test('Apps Script: levnější čtení v dávce se odešle, počká a vyzvedne', () => {
  const img = '/9j/' + 'A'.repeat(200), ok = { type: 'succeeded', message: { stop_reason: 'end_turn', content: [{ type: 'text', text: '1. e4 | e5' }] } };
  let state = 'in_progress';
  const s = load({ CLAUDE_KEY: 'k', CLAUDE_COUNT: '2026-12-17|197' }, url => (/results$/.test(url) ? [{ custom_id: 'p1', result: ok }, { custom_id: 'p2-0', result: { type: 'expired' } }].map(x => JSON.stringify(x)).join('\n') + '\n' : JSON.stringify({ id: 'msgbatch_1', processing_status: state })));
  assert.deepEqual(JSON.parse(s.post({ batch: [{ id: 'p1', pair: [img, img] }, { id: 'p2-0', claude: img, model: 'x' }] })), { batch: 'msgbatch_1' });
  const { requests } = JSON.parse(s.fetched[0].o.payload), T = require('../web/transcript.js');
  assert.deepEqual(requests.map(r => [r.custom_id, r.params.model, r.params.output_config.effort, r.params.messages[0].content.at(-1).text]), [['p1', 'claude-sonnet-5-6', 'low', T.PAIR_PROMPT], ['p2-0', 'claude-sonnet-5-6', 'medium', T.PROMPT]]);
  assert.equal(JSON.parse(s.post({ batch: [{ id: 'p3', claude: img }] })).error.code, 'limit'); // 197 + 3 + 1
  assert.deepEqual(JSON.parse(s.post({ batchResult: 'msgbatch_1' })), { waiting: true });
  state = 'ended';
  const { results } = JSON.parse(s.post({ batchResult: 'msgbatch_1' }));
  assert.equal(results.p1.text, '1. e4 | e5');
  assert.equal(results['p2-0'].error.code, 422);
  const n = s.fetched.length;
  for (const bad of [{ batch: [] }, { batch: [null] }, { batch: [{ id: 'p 1', claude: img }] }, { batch: [{ id: 'p1', claude: 'nesmysl' }] }, { batchResult: '../../models' }]) assert.equal(JSON.parse(s.post(bad)).error.code, 400);
  assert.equal(s.fetched.length, n);
});
