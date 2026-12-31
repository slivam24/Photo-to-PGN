// Zkouška stránky turnaje (web/turnaj.html) a čtení přes Claude klíčem autora na hlavní stránce v prohlížeči: umělé fotky, odpověď Claude API je napodobená.
// Hlavně hlídá, že se podpis nikdy neodešle ani neuloží.
// Spuštění: node scripts/e2e-turnaj.mjs [složka pro snímky]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const outDir = process.argv[2] || 'scripts/out';
mkdirSync(outDir, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };
const server = createServer((req, res) => {
  const p = join('web', decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
  res.end(readFileSync(p));
}).listen(0);
const check = (cond, msg) => { if (!cond) { console.error('CHYBA: ' + msg); process.exitCode = 1; } else console.log('ok  ' + msg); };

const OPERA = 'e4 e5 Jf3 d6 d4 Sg4 dxe5 Sxf3 Dxf3 dxe5 Sc4 Jf6 Db3 De7 Jc3 c6 Sg5 b5 Jxb5 cxb5 Sxb5+ Jbd7 0-0-0 Vd8 Vxd7 Vxd7 Vd1 De6 Sxd7+ Jxd7 Db8+ Jxb8 Vd8#'.split(' ');
const SPANISH = 'e4 e5 Jf3 Jc6 Sb5 a6 Sa4 Jf6 0-0 Se7 Ve1 b5 Sb3 d6 c3 0-0 h3 Jb8 d4 Jbd7'.split(' ');
const reply = (w, b, moves, result) => '```\nBílý: ' + w + '\nČerný: ' + b + '\nTurnaj:\nDatum:\nVýsledek: ' + result + moves.reduce((s, m, i) => s + (i % 2 ? ' | ' + m : '\n' + (i / 2 + 1) + '. ' + m), '') + '\n```';
const PGN = [['Máslo, Daniel', 'Jansa, Vlastimil'], ['Řeháček, Jan', 'Novák, David'], ['Wichs, Jakub', 'Přibyl, Jakub']]
  .map(([w, b], i) => `[Event "Rapid"]\r\n[Site ""]\r\n[Date "2026.??.??"]\r\n[Round "1.${i + 1}"]\r\n[White "${w}"]\r\n[Black "${b}"]\r\n[Result "*"]\r\n[WhiteFideId "57${i}"]\r\n[ECO "A00"]\r\n[PlyCount "0"]\r\n\r\n*\r\n`).join('\r\n');

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, acceptDownloads: true });
let page = await context.newPage();
const errors = [];
let refuse = false, retake = false; const asked = [], advised = []; // advised: dotaz, jestli číst fotku bez viditelné tabulky
const watch = p => { p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { if (/tabulku tahů/.test(d.message())) { advised.push(d.message()); return retake ? d.dismiss() : d.accept(); } asked.push(d.message()); return refuse ? d.dismiss() : d.accept(); }); };
watch(page);
// „Fotka“: barva pozadí každé části řekne, který partiář to je, červené pruhy jsou podpisy
const photo = (colors, signs = true) => page.evaluate(([colors, signs]) => {
  const c = document.createElement('canvas'); c.width = 800 * colors.length; c.height = 1000;
  const x = c.getContext('2d');
  colors.forEach((f, i) => { x.fillStyle = f; x.fillRect(800 * i, 0, 800, 1000); if (signs) { x.fillStyle = '#f00'; x.fillRect(800 * i + 500, 700, 200, 60); } });
  return c.toDataURL('image/png').split(',')[1];
}, [colors, signs]);
const at = async b64 => page.evaluate(async b => { // barva v levém horním rohu a počet červených bodů
  const i = new Image(); i.src = 'data:image/jpeg;base64,' + b; await i.decode();
  const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data; let red = 0;
  for (let k = 0; k < d.length; k += 4) if (d[k] > 180 && d[k + 1] < 90 && d[k + 2] < 90) red++;
  return { red, w: c.width, h: c.height, key: [d[40 * 4], d[40 * 4 + 1], d[40 * 4 + 2]].map(v => (v > 220 ? 'f' : '8')).join('') };
}, b64);
// podle barvy pozadí: co „Claude“ přečte
const ANSWERS = { fff: reply('Maslo D.', 'JANSA', OPERA, '1-0'), f8f: reply('xx', 'Jansa', OPERA, '1-0'), '8ff': reply('Řeháček', 'Novák', SPANISH, '1/2-1/2'), ff8: reply('???', '???', SPANISH.slice(0, 6), '') };
const sent = []; let broken = false;
await context.route('https://api.anthropic.com/**', async route => {
  const b = JSON.parse(route.request().postData()), img = b.messages[0].content.find(c => c.type === 'image'), info = await at(img.source.data);
  if (broken) { await route.fulfill({ status: 401, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: '{"type":"error","error":{"type":"authentication_error","message":"x"}}' }); return; }
  sent.push({ info, model: b.model });
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify(Object.assign({ type }, data))}\n\n`;
  await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' }, body:
    ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5000, output_tokens: 1 } } }) +
    ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }) + ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: ANSWERS[info.key] || '' } }) + ev('content_block_stop', { index: 0 }) +
    ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1000 } }) + ev('message_stop', {}) });
});

// Otevřená partie zabere celou stránku, ostatní je vidět až po návratu na seznam
const home = async () => { if (await page.isVisible('#backBtn')) { await page.click('#backBtn'); await page.waitForSelector('#gamesCard', { state: 'visible' }); } };
const url = `http://localhost:${server.address().port}/turnaj.html`;
await page.goto(url);
check(await page.isChecked('input[value=own]') && await page.isHidden('#claudeBox') && await page.isHidden('#batchBox'), 'turnaj začíná na vlastní čtečce');
check(await page.isHidden('#readBtn') && (await page.textContent('#steps [aria-current]')).startsWith('Fotky'), 'průvodce začíná u fotek');
await page.click('#setNow'); await page.check('input[value=claude]'); // zbytek zkouší čtení Claudem, volba zůstane i po znovunačtení
await page.setInputFiles('#pgnInput', { name: 'rapid.pgn', mimeType: 'text/plain', buffer: Buffer.from(PGN) });
await page.waitForFunction(() => /3 partií/.test(document.querySelector('#pgnInfo').textContent));
const file = async (name, colors, signs) => ({ name, mimeType: 'image/png', buffer: Buffer.from(await photo(colors, signs), 'base64') });
await page.setInputFiles('#photoInput', [await file('stul-1.png', ['#ffffff', '#ff80ff']), await file('stul-2.png', ['#80ffff']), await file('stul-3.png', ['#ffff80'], false)]);
check(await page.isDisabled('#readBtn'), 'neprojité fotky nejdou odeslat');
const stored = () => page.evaluate(() => new Promise(ok => { const r = indexedDB.open('photo-to-pgn-turnaj'); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').getAllKeys(); q.onsuccess = () => { r.result.close(); ok(q.result.filter(k => (k[0] === 'p' && k !== 'pgn') || k[0] === 'f').length); }; }; }));
check(await stored() === 0, 'neprojité fotky se neukládají');

// Hromadné potvrzení; u fotky bez tabulky aplikace nepozná natočení a otevře ji k nahlédnutí
let looked = 0;
const covered = async () => {
  await page.click('#coveredBtn');
  await page.waitForFunction(() => document.querySelector('#hideBtn').hidden && !document.querySelector('#coveredBtn').disabled);
  while (await page.locator('#editor').evaluate(d => d.open)) {
    await page.waitForSelector('#okBtn:not([disabled])');
    if (/možná otočená/.test(await page.textContent('#turnNote'))) looked++;
    const title = await page.textContent('#hEditor');
    await page.click('#okBtn');
    await page.waitForFunction(t => !document.querySelector('#editor').open || document.querySelector('#hEditor').textContent !== t, title);
  }
};
// Schování podpisů: táhnout obdélník přes podpis
const drag = async (x0, y0, x1, y1) => {
  const b = await page.locator('#stage canvas').boundingBox();
  await page.mouse.move(b.x + b.width * x0, b.y + b.height * y0); await page.mouse.down();
  await page.mouse.move(b.x + b.width * (x0 + x1) / 2, b.y + b.height * (y0 + y1) / 2); await page.mouse.move(b.x + b.width * x1, b.y + b.height * y1); await page.mouse.up();
};
await page.click('#hideBtn');
await page.waitForSelector('#okBtn:not([disabled])');
await page.check('#two'); await page.waitForSelector('#okBtn:not([disabled])');
await drag(0.29, 0.68, 0.46, 0.78);
await drag(0.79, 0.68, 0.96, 0.78);
await drag(0.1, 0.1, 0.2, 0.2);
await page.locator('.mask').nth(2).click();
check(await page.locator('.mask').count() === 2, 'klepnutím se obdélník zruší');
await page.screenshot({ path: join(outDir, 'turnaj-podpisy.png') });
await page.click('#okBtn');
await page.waitForFunction(() => /stul-2/.test(document.querySelector('#hEditor').textContent) && !document.querySelector('#okBtn').disabled);
await page.click('#rotBtn'); await page.waitForSelector('#okBtn:not([disabled])'); // podpis po otočení doprava: x = 1 − y
await drag(0.22, 0.60, 0.32, 0.90);
await page.click('#okBtn');
await page.waitForFunction(() => /stul-3/.test(document.querySelector('#hEditor').textContent) && !document.querySelector('#okBtn').disabled);
await page.click('#editor button[type=submit]');
await covered();
await page.waitForFunction(() => document.querySelector('#hideBtn').hidden);
check(await stored() === 6, 'projité fotky se uloží');

// Čtení: špatný klíč nechá fotky k dalšímu pokusu
await page.fill('#apiKey', 'sk-ant-test');
broken = true;
await page.click('#readBtn');
await page.waitForSelector('#readStatus.err');
broken = false;
check(/\(4,/.test(await page.textContent('#readBtn')), 'po chybě zůstanou všechny partiáře k přečtení');
await page.click('#readBtn');
await page.waitForFunction(() => /Hotovo/.test(document.querySelector('#readStatus').textContent));
check(sent.length === 4 && sent.every(s => s.model === 'claude-sonnet-5-6'), 'každý partiář zvlášť v jednom dotazu');
check(sent.every(s => s.info.red === 0), 'žádný podpis se neodeslal');
check(sent.filter(s => s.info.w === 800 && s.info.h === 1000).length === 3 && sent.some(s => s.info.w === 1000 && s.info.h === 800), 'společná fotka rozříznutá, otočená otočená');

// Přiřazení: oba listy 1. partie, 2. partie podle jmen, třetí čeká na člověka
const settled = () => page.waitForFunction(() => document.querySelector('#gamesInfo').textContent && !/počítá/.test(document.querySelector('#gamesInfo').textContent));
await settled();
const rows = () => page.$$eval('#games tr', t => t.map(r => r.children[2].textContent));
check((await rows())[0].startsWith('bez nejistot, 33') && !(await rows())[1].startsWith('chybí') && (await rows())[2] === 'chybí partiář', 'partiáře přiřazené: ' + (await rows()).join(' | '));
await page.waitForSelector('.loose img');
check(await page.locator('.loose').count() === 1, 'nejistý partiář čeká na výběr');
await page.screenshot({ path: join(outDir, 'turnaj.png'), fullPage: true });
check(await page.inputValue('.loose select') === '2' && /Přiřazení/.test(await page.textContent('#steps [aria-current]')), 'aplikace navrhne volnou partii podle pořadí fotek');
await page.click('#looseBtn');
await page.waitForFunction(() => document.querySelector('#looseCard').hidden);
await settled();
check((await rows())[2] !== 'chybí partiář', 'ručně vybraná partie');

// Klik do 300 ms po překreslení se zahazuje: počkat, až motor i přepočet na pozadí skončí a stránku už nic samo nepřekreslí
const calm = async () => {
  await page.waitForFunction(() => document.querySelector('#review .ss-mv') && !document.querySelector('.ss-wait') && !/motor prochází|ještě kontroluje/.test(document.querySelector('#review').textContent), null, { timeout: 60000 });
  await page.waitForTimeout(350);
};
// Kontrola tahů: opravit výsledek a potvrdit tah; po znovunačtení stránky práce zůstane
await home(); await page.click('#games tr:nth-child(3) button');
await page.waitForSelector('#photos img');
await calm();
await page.locator('#review .ss-head select').selectOption('0-1');
await page.click('.ss-mv[aria-label^="3. černý"]');
await calm();
await page.click('text=Tah je správně');
await page.waitForTimeout(3000); // motor dopočítá a uloží
await page.screenshot({ path: join(outDir, 'turnaj-kontrola.png'), fullPage: true });
// Telefon: tlačítko vysune partiář nahoru, šachovnice zůstane celá vidět pod ním, a zase ho schová
const peek = () => page.evaluate(() => { const s = document.querySelector('.photos-card'), b = document.querySelector('.ss-board').getBoundingClientRect(); return { fixed: getComputedStyle(s).position === 'fixed', board: b.top >= s.getBoundingClientRect().bottom && b.bottom <= innerHeight }; });
check(!await page.locator('.ss-peek').isVisible(), 'na širokém displeji tlačítko Partiář není');
await page.setViewportSize({ width: 375, height: 700 });
await page.waitForTimeout(350);
await page.click('.ss-peek');
const shownSheet = await peek();
await page.screenshot({ path: join(outDir, 'turnaj-telefon.png') });
check(shownSheet.fixed && shownSheet.board, 'na telefonu je vidět partiář i celá šachovnice');
await page.click('.ss-peek');
check(!(await peek()).fixed, 'druhé klepnutí partiář schová');
await page.setViewportSize({ width: 1200, height: 900 });
await page.close();
page = await context.newPage(); watch(page);
await page.goto(url);
await page.waitForFunction(() => document.querySelectorAll('#games tr').length === 3);
await settled();
await page.waitForFunction(() => !/Motor ještě hledá/.test(document.querySelector('#gamesInfo').textContent), null, { timeout: 60000 });
check(await page.evaluate(() => new Promise(ok => { indexedDB.databases().then(l => { const r = indexedDB.open(l[0].name); r.onsuccess = () => { const s = r.result.transaction(r.result.objectStoreNames).objectStore(r.result.objectStoreNames[0]), k = s.getAllKeys(), v = s.getAll(); v.onsuccess = () => { ok(k.result.every((x, i) => x[0] !== 'g' || !v.result[i].done || v.result[i].done.looked)); r.result.close(); }; }; }); })), 'motor projde na pozadí i neotevřené partie');
const [d] = await Promise.all([page.waitForEvent('download'), page.click('#downloadBtn')]);
const pgn = readFileSync(await d.path(), 'utf8');
check(d.suggestedFilename() === 'rapid-s-tahy.pgn' && (pgn.match(/\[Event /g) || []).length === 3, 'po znovunačtení se stáhne celý turnaj');
check(pgn.includes('Rd8# 1-0') && pgn.includes('[White "Máslo, Daniel"]') && pgn.includes('[WhiteFideId "570"]'), '1. partie s tahy a původní hlavičkou');
check(/\[Round "1\.2"\][^]*?\[Result "1\/2-1\/2"\][^]*?\[Round "1\.3"\][^]*?\[Result "0-1"\][^]*3\. Bb5 a6[^]*0-1\s*$/.test(pgn), 'výsledky z partiáře i z ruční opravy');
await page.setViewportSize({ width: 390, height: 844 });
check(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), 'na telefonu nic nepřetéká do strany');
await page.screenshot({ path: join(outDir, 'turnaj-mobil.png'), fullPage: true });
await page.click('.ph >> nth=0'); await page.waitForSelector('#okBtn:not([disabled])');
await page.screenshot({ path: join(outDir, 'turnaj-mobil-podpisy.png') });
await page.click('#editor button[type=submit]');
await home(); await page.click('#clearBtn');
await page.waitForFunction(() => document.querySelector('#gamesCard').hidden && !document.querySelector('#pgnInfo').textContent);
check(await stored() === 0, 'smazání turnaje smaže i fotky');

// Čtení přes Claude klíčem autora (Apps Script)
const shared = [], pairs = [], batches = []; let batchDone = null, pairAnswer = '', answer = '{"error":{"code":"stop"}}';
await context.route('https://script.google.com/**', async route => {
  const b = JSON.parse(route.request().postData()), json = o => route.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
  if (b.batch) { batches.push(b.batch); return json({ batch: 'msgbatch_' + batches.length }); }
  if (b.batchResult) return json(batchDone ? { results: batchDone } : { waiting: true });
  if (b.pair) {
    pairs.push(await Promise.all(b.pair.map(at)));
    await route.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: pairAnswer ? JSON.stringify({ text: pairAnswer }) : 'chyba' }); // starší skript společné čtení nezná
    return;
  }
  const info = await at(b.claude);
  shared.push({ info, keys: Object.keys(b).join(), urgent: b.urgent });
  await route.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: (answer !== 'limit' && answer) || (answer === 'limit' && !b.urgent && '{"error":{"code":"limit"}}') || JSON.stringify({ text: ANSWERS[info.key] }) });
});
await page.setViewportSize({ width: 1200, height: 900 });
// turnaj bez vlastního klíče
const direct = sent.length;
await page.setInputFiles('#pgnInput', { name: 'rapid.pgn', mimeType: 'text/plain', buffer: Buffer.from(PGN) });
await page.waitForFunction(() => /3 partií/.test(document.querySelector('#pgnInfo').textContent));
await page.setInputFiles('#photoInput', [await file('a.png', ['#ffffff'], false), await file('b.png', ['#80ffff'], false)]);
await covered();
await page.waitForFunction(() => document.querySelector('#hideBtn').hidden);
check(/\(2, autora to bude stát asi 2 Kč\)/.test(await page.textContent('#readBtn')), 'tlačítko ukáže cenu');
await page.click('#readBtn');
await page.waitForSelector('#readStatus.err');
check(/vyčerpaný/.test(await page.textContent('#readStatus')), 'vyčerpané denní maximum turnaj oznámí');
answer = 'limit'; asked.length = 0; // limit naplněný, uživatel potvrdí, že to nutně potřebuje
await page.click('#readBtn');
await page.waitForSelector('#tipCard:not([hidden])');
check(asked.length === 1 && /nutně potřebuješ/.test(asked[0]) && /Přečteno 2 z 2/.test(await page.textContent('#readStatus')), 'přes naplněný limit se zeptá jednou a dočte všechno');
await settled();
check((await rows())[0].startsWith('bez nejistot, 33') && (await rows())[1].startsWith('bez nejistot, 20'), 'turnaj přečtený klíčem autora');
check(sent.length === direct && /Přečtené partiáře: 2\. Autora to stálo asi 2 Kč/.test(await page.textContent('#tipText')), 'bez klíče platí autor a stránka ukáže kolik');
await page.screenshot({ path: join(outDir, 'turnaj-kod.png'), fullPage: true });

// Bez rozlosování: hlavička z partiáře, ruční úprava, znovunačtení, oddělení partiáře
await home(); await page.click('#clearBtn');
await page.waitForFunction(() => document.querySelector('#gamesCard').hidden && !document.querySelector('.ph'));
await page.setInputFiles('#photoInput', [await file('a.png', ['#ffffff'], false), await file('b.png', ['#80ffff'], false), await file('c.png', ['#ff80ff'], false), await file('d.png', ['#ffff80'], false)]);
await covered();
await page.waitForFunction(() => document.querySelector('#hideBtn').hidden);
await page.click('#readBtn:not([disabled])');
await page.waitForFunction(() => /Hotovo/.test(document.querySelector('#readStatus').textContent));
await settled();
const names = () => page.$$eval('#games tr', t => t.map(r => r.children[1].textContent));
check((await names()).join() === 'Maslo D. – JANSA,Řeháček – Novák,? – ? (d.png)' && await page.isHidden('#looseCard'), 'bez PGN vzniknou partie z partiářů, dva se stejnými tahy k sobě: ' + (await names()).join(' | '));
check((await rows())[2] === 'doplň jména hráčů' || /ověření/.test((await rows())[2]), 'nepřečtená jména čekají na člověka');
await home(); await page.click('#games tr:nth-child(3) button');
await page.waitForSelector('#photos img');
for (const [k, v] of [['Bílý', 'Dvořák, Petr'], ['Černý', 'Malý, Jan'], ['Turnaj', 'Rapid "A"'], ['Datum', '5. 1. 2027'], ['Kolo', '3']]) await page.locator('#review .ss-head label', { hasText: k }).locator('input').fill(v);
check(/3 Dvořák, Petr – Malý, Jan/.test(await page.textContent('#hReview')) && (await names())[2] === 'Dvořák, Petr – Malý, Jan' && /Dvořák/.test(await page.textContent('#photos select')), 'ruční hlavička se hned propíše');
await page.screenshot({ path: join(outDir, 'turnaj-bez-pgn.png'), fullPage: true });
await page.setViewportSize({ width: 390, height: 844 });
check(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), 'úprava hlavičky na telefonu nepřetéká');
await page.setViewportSize({ width: 1200, height: 900 });
await page.waitForTimeout(1500);
await page.reload();
await page.waitForFunction(() => document.querySelectorAll('#games tr').length === 3);
await settled();
const own = readFileSync(await (await Promise.all([page.waitForEvent('download'), page.click('#downloadBtn')]))[0].path(), 'utf8');
check((own.match(/\[Event /g) || []).length === 3 && /\[Event "Rapid \\"A\\""\]\n\[Site "\?"\]\n\[Date "2027\.01\.05"\]\n\[Round "3"\]\n\[White "Dvořák, Petr"\]\n\[Black "Malý, Jan"\][^]*3\. Bb5 a6/.test(own) && own.includes('Rd8# 1-0'), 'PGN s ruční hlavičkou i po znovunačtení');
// hromadné vyplnění: jen partie bez kola, ruční úpravy zůstanou
const fill = async (event, date, round) => { for (const [k, v] of [['Event', event], ['Date', date], ['Round', round]]) await page.fill('#fill' + k, v); await page.click('#fillForm button'); };
const heads = async () => { await home(); const t = readFileSync(await (await Promise.all([page.waitForEvent('download'), page.click('#downloadBtn')]))[0].path(), 'utf8'); return t.split(/\n(?=\[Event )/).map(g => ['Event', 'Date', 'Round', 'White'].map(k => g.match(new RegExp('\\[' + k + ' "(.*)"\\]'))[1]).join(';')); };
await page.click('#fillBox summary');
await fill('', '45. 1.', ''); check(/nerozumím/.test(await page.textContent('#fillStatus')), 'nesmyslné datum se odmítne');
await fill('Open', '6.1.2027', '1');
check(/partií: 2/.test(await page.textContent('#fillStatus')), 'hromadné vyplnění řekne, kolika partií se týká');
await page.locator('#fillBox').screenshot({ path: join(outDir, 'turnaj-hromadne.png') });
await page.click('#games tr:nth-child(2) button'); await page.waitForSelector('#review .ss-head');
check(await page.locator('#review .ss-head label', { hasText: 'Turnaj' }).locator('input').inputValue() === 'Open', 'hromadně vyplněný turnaj je v hlavičce partie');
await home();
await page.setViewportSize({ width: 390, height: 844 });
check(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), 'hromadné vyplnění na telefonu nepřetéká');
await page.setViewportSize({ width: 1200, height: 900 });
check((await heads()).join('|') === 'Open;2027.01.06;1;Maslo D.|Open;2027.01.06;1;Řeháček|Rapid \\"A\\";2027.01.05;3;Dvořák, Petr', 'partie s kolem zůstala: ' + (await heads()).join('|'));
await fill('X', '', ''); check(/už kolo mají/.test(await page.textContent('#fillStatus')), 'bez partií k vyplnění to řekne');
// první vyplnění přišlo uprostřed druhé kontroly motorem: motor po dokončení nesmí vrátit staré hlavičky
const engineIdle = () => page.waitForFunction(() => !/Motor ještě hledá/.test(document.querySelector('#gamesInfo').textContent));
await engineIdle(); await page.uncheck('#fillNew'); await fill('Vánoční', '', '');
await page.waitForTimeout(500); await page.reload();
await page.waitForFunction(() => document.querySelectorAll('#games tr').length === 3); await settled();
check((await heads()).join('|') === 'Vánoční;2027.01.06;1;Maslo D.|Vánoční;2027.01.06;1;Řeháček|Vánoční;2027.01.05;3;Dvořák, Petr', 'přepsání všech přežije znovunačtení i druhou kontrolu: ' + (await heads()).join('|'));
await home(); await page.click('#games tr:nth-child(1) button');
await page.waitForFunction(() => document.querySelectorAll('#photos img').length === 2);
await page.locator('#photos select').nth(1).selectOption({ label: 'Samostatná partie' });
await page.waitForFunction(() => document.querySelectorAll('#games tr').length === 4);
await settled();
check((await names()).join() === 'Maslo D. – JANSA,Řeháček – Novák,xx – Jansa,Dvořák, Petr – Malý, Jan', 'partiář jde oddělit do samostatné partie: ' + (await names()).join(' | '));
// odebraná fotka: nová partie po znovunačtení nesmí zdědit její opravy
await home(); await page.click('.ph >> nth=3'); await page.waitForSelector('#okBtn:not([disabled])'); await page.click('#dropBtn');
await page.waitForFunction(() => document.querySelectorAll('#games tr').length === 3);
await page.waitForTimeout(500);
await page.reload();
await page.waitForFunction(() => document.querySelectorAll('.ph').length === 3);
await page.setInputFiles('#photoInput', await file('e.png', ['#ffff80'], false));
await covered();
await page.click('#readBtn:not([disabled])');
await page.waitForFunction(() => document.querySelectorAll('#games tr').length === 4);
await settled();
check((await names())[3] === '? – ? (e.png)', 'nová partie nezdědí hlavičku odebrané fotky: ' + (await names())[3]);
// dodatečné rozlosování: přečtené partiáře se přiřadí bez dalšího čtení
const paid = shared.length;
await page.setInputFiles('#pgnInput', { name: 'rapid.pgn', mimeType: 'text/plain', buffer: Buffer.from(PGN) });
await page.waitForFunction(() => /3 partií/.test(document.querySelector('#pgnInfo').textContent));
await settled();
check((await rows())[0].startsWith('bez nejistot, 33') && shared.length === paid && (await rows())[2] === 'chybí partiář', 'rozlosování jde přidat i po čtení');
// Dva partiáře s tabulkou na jedné fotce: společné čtení; podpis pod tabulkou se do výřezů nedostane
const table = async (name, colors) => ({ name, mimeType: 'image/png', buffer: Buffer.from(await page.evaluate(colors => {
  const c = document.createElement('canvas'); c.width = 1000 * colors.length; c.height = 1400;
  const x = c.getContext('2d');
  colors.forEach((f, i) => {
    x.fillStyle = f || '#fff'; x.fillRect(1000 * i, 0, 1000, 1400); x.fillStyle = '#f00'; x.fillRect(1000 * i + 500, 1320, 200, 50); x.fillStyle = '#000';
    if (!f) return; // jen papír bez tabulky
    const left = 1000 * i + 50, top = 300, h = 46;
    for (let k = 0; k <= 21; k++) x.fillRect(left, top + k * h, 900, 3);
    for (let b = 0; b < 3; b++) [0, 60, 180].forEach(d => x.fillRect(left + b * 300 + d, top, 3, 21 * h)); x.fillRect(left + 900, top, 3, 21 * h + 3);
  });
  return c.toDataURL('image/png').split(',')[1];
}, colors), 'base64') });
const joint = async (text, colors = ['#ffffff', '#ff80ff']) => {
  await home(); await page.click('#clearBtn');
  await page.waitForFunction(() => document.querySelector('#gamesCard').hidden && !document.querySelector('.ph'));
  shared.length = pairs.length = 0; pairAnswer = text; answer = '';
  await page.check('#twoAll');
  await page.setInputFiles('#photoInput', await table('tabulka.png', colors));
  await covered();
  await page.waitForFunction(() => document.querySelector('#hideBtn').hidden);
  await page.click('#readBtn:not([disabled])');
  await page.waitForFunction(() => /Hotovo/.test(document.querySelector('#readStatus').textContent));
  await settled();
};
await joint(reply('Máslo Daniel', 'Jansa V.', OPERA, '1-0'));
check(pairs.length === 1 && pairs[0].length === 4 && !shared.length && pairs[0].every(i => i.red === 0), 'oba partiáře v jednom dotazu, podpis se neodeslal: ' + pairs.map(p => p.length) + ' / ' + shared.length);
check((await names()).join() === 'Máslo Daniel – Jansa V.' && /^bez nejistot, 33 půltahů$/.test((await rows())[0]), 'společné čtení dá jednu partii bez nejistot: ' + (await rows()).join(' | '));
await joint(reply('Máslo', 'Jansa', OPERA.map((m, i) => (i % 6 === 5 ? m + '~' + 'Kh8' : m)), '1-0'));
check(pairs.length === 1 && shared.length === 2 && /rozcházejí/.test((await rows())[0]), 'nejisté společné čtení se doplní čtením každého zvlášť a označí celou partii: ' + (await rows()).join(' | '));
await home(); await page.click('#games tr:nth-child(1) button');
await page.waitForSelector('#photos img');
check(/Projdi celou partii/.test(await page.textContent('#review')), 'kontrola vyzve k projití celé partie');
await page.waitForTimeout(500);
await page.reload();
await page.waitForFunction(() => document.querySelectorAll('#games tr').length === 1);
await settled();
check(/rozcházejí/.test((await rows())[0]) && await page.isDisabled('#readBtn'), 'nejistota přežije znovunačtení a nic se nečte znovu');
await joint(reply('Máslo', 'Jansa', OPERA.map((m, i) => m + '~' + (SPANISH[i] || '???')), ''), ['#ffffff', '#80ffff']);
check((await rows()).length === 2 && (await rows())[0].startsWith('bez nejistot, 33') && (await rows())[1].startsWith('bez nejistot, 20'), 'dvě různé partie na jedné fotce se rozdělí: ' + (await rows()).join(' | '));
// Levnější čtení v dávce: odeslat, zavřít stránku, vyzvednout
await home(); await page.click('#clearBtn');
await page.waitForFunction(() => document.querySelector('#gamesCard').hidden && !document.querySelector('.ph'));
await page.check('#twoAll');
await page.setInputFiles('#photoInput', await table('tabulka.png', ['#ffffff', '#ff80ff']));
await covered();
await page.waitForFunction(() => document.querySelector('#hideBtn').hidden);
shared.length = pairs.length = 0;
check(!await page.locator('#batchBtn').isVisible(), 'levnější čtení je schované');
await page.click('#batchBox summary');
await page.fill('#apiKey', 'sk-ant-test'); check(await page.isDisabled('#batchBtn'), 'levnější čtení nejde s vlastním klíčem'); await page.fill('#apiKey', '');
check(/\(2, asi 1 Kč\)/.test(await page.textContent('#batchBtn')), 'levnější čtení ukáže poloviční cenu');
await page.click('#batchBtn');
await page.waitForFunction(() => /Odesláno 2 z 2/.test(document.querySelector('#batchStatus').textContent));
const batched = await Promise.all(batches[0][0].pair.map(at));
check(batches.length === 1 && batches[0].length === 1 && batched.length === 4 && batched.every(i => i.red === 0), 'v dávce jdou oba partiáře v jednom dotazu a bez podpisu');
await page.reload();
await page.waitForSelector('#batchGet:not([hidden])');
check(await page.isDisabled('#readBtn') && await page.isDisabled('#batchBtn') && /čeká/.test(await page.textContent('.ph')), 'po znovunačtení fotka dál čeká a podruhé se neplatí');
await page.locator('#batchBox').screenshot({ path: join(outDir, 'turnaj-davka.png') });
await page.click('#batchGet');
await page.waitForFunction(() => /ještě čekají: 1/.test(document.querySelector('#batchStatus').textContent));
batchDone = { p1: { text: reply('Máslo', 'Jansa', OPERA.map((m, i) => (i % 6 === 5 ? m + '~' + 'Kh8' : m)), '1-0') } };
await page.click('#batchGet');
await page.waitForFunction(() => /Přečteno 2\. Zbývá 2/.test(document.querySelector('#batchStatus').textContent));
await settled();
batchDone = { 'p1-0': { text: ANSWERS.fff }, 'p1-1': { error: { code: 422, message: 'Čtení se nepovedlo.' } } };
await page.click('#batchBtn');
await page.waitForFunction(() => /Odesláno 2 z 2/.test(document.querySelector('#batchStatus').textContent));
check(batches[1].map(x => x.id).join() === 'p1-0,p1-1' && batches[1].every(x => x.claude), 'nejisté společné čtení se dá doplnit další dávkou');
await page.click('#batchGet');
await page.waitForFunction(() => /Nepovedlo se 1/.test(document.querySelector('#batchStatus').textContent));
await settled();
check((await rows()).length === 1 && !shared.length && !pairs.length && await page.isEnabled('#readBtn') && await page.isHidden('#batchGet'), 'výsledek dávky složí partii, nepovedený partiář jde přečíst znovu: ' + (await rows()).join(' | '));
await joint(reply('Máslo', 'Jansa', OPERA.map((m, i) => m + '~' + (SPANISH[i] || '???')), ''), ['#ffffff', '#80ffff']);
// Pomalý přepočet: nápis, stránka žije, a oprava se neztratí, ani když uživatel mezitím otevře jinou partii
await home(); await page.click('#games tr:nth-child(1) button');
await calm();
await page.evaluate(() => {
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (m) { if (m.job === 'reconcile') setTimeout(() => post.call(this, m), 1500); else post.call(this, m); };
  window.fast = () => { Worker.prototype.postMessage = post; };
});
await calm(); await page.click('.ss-mv[aria-label^="1. bílý"]'); await calm(); await page.locator('#review .ss-picks .ss-opt[aria-pressed="false"]').first().click();
await page.waitForSelector('.ss-wait', { state: 'visible' });
check(/Dopočítávám/.test(await page.textContent('.ss-wait')) && await page.evaluate(() => document.querySelector('#review .ss').inert) && await page.isDisabled('#downloadBtn'), 'při přepočtu je vidět nápis a nejde zadávat');
await page.screenshot({ path: join(outDir, 'turnaj-prepocet.png') });
await home(); await page.click('#games tr:nth-child(2) button');
await page.waitForFunction(() => /Řeháček/.test(document.querySelector('#hReview').textContent) && document.querySelector('#review .ss-mv'));
check(!await page.locator('.ss-mv.ok').count(), 'oprava nepřeskočí do jiné partie');
await page.evaluate(() => fast());
await settled();
await home(); await page.click('#games tr:nth-child(1) button');
await page.waitForFunction(() => /Jansa/i.test(document.querySelector('#hReview').textContent) && document.querySelector('#review .ss-mv'));
check(await page.locator('.ss-mv.ok').count() === 1 && await page.isEnabled('#downloadBtn'), 'oprava zůstala u své partie');
await joint('');
check(await page.isHidden('#tableNote'), 'u fotky s tabulkou se nic neradí');
check(pairs.length === 1 && shared.length === 2 && (await rows())[0].startsWith('bez nejistot, 33'), 'když společné čtení selže, přečte se každý zvlášť: ' + (await rows()).join(' | '));
check(looked > 0 && !await page.locator('.ph .err').count(), 'fotku, u které nepozná natočení, dá zkontrolovat: ' + looked);
// Podezřelé tahy: 4. Dh3 nechá dámu sebrat a soupeř to přehlédne; přehled je ukáže a projde i bez otevírání partie
const engineDone = () => page.waitForFunction(() => /^(?!.*Motor ještě hledá)/.test(document.querySelector('#gamesInfo').textContent), null, { timeout: 60000 });
const BLUNDER = 'd4 d5 Jc3 Jf6 Dd3 c6 Dh3 a6 a3 e6 Jf3 Se7'.split(' ');
await joint(reply('Máslo', 'Jansa', BLUNDER, '1-0'));
await engineDone();
const doubts = () => page.locator('#doubts tr td:nth-child(2)').allTextContents(), decide = text => page.locator('#review .ss-acts button', { hasText: text }).click();
const found = await doubts();
check(found.length > 0 && found[0] === '4. Dh3', 'přehled ukáže podezřelé tahy: ' + found.join(', '));
await page.click('#doubtBtn');
await page.waitForFunction(() => document.querySelectorAll('#crops canvas').length === 2);
check(/^Tah 4\. bílý/.test(await page.textContent('#review h4')) && /Platí Dh3/.test(await page.textContent('#review .ss-acts')), 'procházení začne na podezřelém tahu, vidět jsou výřezy z obou partiářů');
await page.screenshot({ path: join(outDir, 'turnaj-podezrele.png'), fullPage: true });
for (const _ of found) { await calm(); await decide('Nevím'); }
await page.waitForFunction(() => document.querySelector('#result').hidden);
check((await doubts()).length === found.length, 'nerozhodnuté tahy v přehledu zůstanou');
await page.click('#doubtBtn');
for (const _ of found) { await calm(); await page.click('#review .ss-acts .primary'); }
await page.waitForFunction(() => document.querySelector('#result').hidden && document.querySelector('#doubtBtn').disabled);
check(!(await doubts()).length && /nezbývá/.test(await page.textContent('#doubtStatus')), 'po rozhodnutí z přehledu zmizí');
check(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), 'přehled nepřetéká');

// Vynechaný tah: 10. tah bílého na papíře chybí, zbytek partie zůstane na svém místě a výřezy ukazují správná políčka
await joint(reply('Máslo', 'Jansa', OPERA.filter((_, i) => i !== 20), '1-0'));
await home(); await page.click('#games tr:nth-child(1) button');
await page.waitForSelector('#photos img');
await calm(); await page.click('.ss-mv[aria-label^="11. bílý"]');
check(await page.textContent('.ss-mv.cur') !== null && /„Sxb5\+“|nic \(prázdné/.test(await page.textContent('#review .ss-detail')), 'mezera v zápisu má prázdné políčko: ' + (await page.textContent('#review .ss-detail p')));
await calm(); await page.click('.ss-mv[aria-label^="11. bílý"]');
check(/nejspíš chybí tah/.test(await page.textContent('#review .ss-detail')) && await page.isHidden('#crops'), 'u chybějícího tahu to řekne a neukazuje cizí výřez');
await calm();
await page.locator('#review .ss-opts select').selectOption('Bxb5+').catch(() => page.locator('#review .ss-opt', { hasText: 'Sxb5+' }).first().click());
await page.waitForFunction(() => /Rd8#|33/.test(document.querySelector('#games').textContent));
await home();
const [gap] = await Promise.all([page.waitForEvent('download'), page.click('#downloadBtn')]);
check(/Vd8#|Rd8#/.test(readFileSync(await gap.path(), 'utf8')), 'po doplnění vynechaného tahu sedí partie až do matu');

// Druhý hráč píše azbukou, listy se čtou každý zvlášť: notace se pozná sama
await home(); await page.click('#clearBtn');
await page.waitForFunction(() => document.querySelector('#gamesCard').hidden && !document.querySelector('.ph'));
await page.uncheck('#twoAll');
const cyrillic = OPERA.map(m => m.replace(/[DVSJ]/g, c => ({ D: 'Ф', V: 'Л', S: 'С', J: 'К' })[c]));
for (const [moves, name] of [[OPERA, 'cesky.png'], [cyrillic, 'azbukou.png']]) {
  pairAnswer = ''; answer = JSON.stringify({ text: reply('Máslo', 'Jansa', moves, '1-0') });
  await page.setInputFiles('#photoInput', await file(name, ['#ffffff'], false));
  await covered();
  await page.click('#readBtn:not([disabled])');
  await page.waitForFunction(() => /Hotovo/.test(document.querySelector('#readStatus').textContent));
  await settled();
}
check((await rows()).length === 1 && /^bez nejistot, 33 půltahů$/.test((await rows())[0]), 'partiář psaný azbukou se spojí s českým a sedí: ' + (await rows()).join(' | '));
await home(); await page.click('#games tr:nth-child(1) button');
await page.waitForSelector('#review .ss-notes');
check(/2\. partiář je psaný azbukou/.test(await page.textContent('#review .ss-notes')), 'kontrola řekne, že písmena figur převedla');

// Pokračování na dalším listu: připojí se k partii a vidět je jen list s kontrolovaným tahem
const { Chess } = require('../web/chess.js'), long = new Chess();
for (let seed = 7; long.history().length < 130;) { seed = (seed * 1103515245 + 12345) % 2147483648; const m = long.moves(); long.move(m[(seed >> 8) % m.length]); if (long.game_over()) long.undo(); }
const czech = long.history().map(m => m.replace(/[QRBN]/g, c => ({ Q: 'D', R: 'V', B: 'S', N: 'J' })[c]).replace(/O/g, '0'));
await joint(reply('Máslo', 'Jansa', czech.slice(0, 120), ''));
pairAnswer = reply('', '', czech.slice(120), '1-0');
await page.setInputFiles('#photoInput', await table('pokracovani.png', ['#ffffff', '#ff80ff']));
await covered();
await page.click('#readBtn:not([disabled])');
await page.waitForFunction(() => /Hotovo/.test(document.querySelector('#readStatus').textContent));
await settled();
check((await rows()).length === 1 && (await names())[0] === 'Máslo – Jansa' && !await page.locator('.loose').count(), 'pokračování se připojí ke své partii: ' + (await rows()).join(' | '));
await home(); await page.click('#games tr:nth-child(1) button');
await page.waitForFunction(() => document.querySelectorAll('#photos .sheet').length === 4);
const sheetsAt = async move => { await calm(); await page.click('.ss-mv[aria-label^="' + move + '"]'); return (await page.$$eval('#photos .sheet', l => l.map(x => (x.hidden ? 0 : 1)).join(''))) + ' ' + (await page.locator('#crops div').allTextContents()).join(', '); };
const seen = [await sheetsAt('60. černý'), await sheetsAt('61. bílý')];
check(seen.join('; ') === '1010 1. partiář, 2. partiář; 0101 1. partiář, pokračování, 2. partiář, pokračování', 'u každého hráče je vidět jen list s tahem: ' + seen.join('; '));
await page.screenshot({ path: join(outDir, 'turnaj-pokracovani.png'), fullPage: true });
await page.click('#bothBtn');
check(await page.locator('#photos .sheet:visible').count() === 4, 'druhý list je na jedno klepnutí');
await page.click('#bothBtn');
await page.setViewportSize({ width: 390, height: 844 });
check(await page.locator('#photos .sheet:visible').count() === 2 && !await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), 'pokračování na telefonu nepřetéká');
await page.locator('.photos-card').screenshot({ path: join(outDir, 'turnaj-pokracovani-mobil.png') });
await page.setViewportSize({ width: 1200, height: 900 });

// Hromadné přiřazení: pokračování druhého hráče je na fotce před jeho prvním listem
await home(); await page.click('#clearBtn');
await page.waitForFunction(() => document.querySelector('#gamesCard').hidden && !document.querySelector('.ph'));
await page.setInputFiles('#pgnInput', { name: 'rapid.pgn', mimeType: 'text/plain', buffer: Buffer.from(PGN) });
await page.waitForFunction(() => /3 partií/.test(document.querySelector('#pgnInfo').textContent));
await page.uncheck('#twoAll');
for (const [i, moves] of [czech.slice(0, 120), czech.slice(120), czech.slice(120), czech.slice(0, 120)].entries()) {
  answer = JSON.stringify({ text: reply('', '', moves, '') });
  await page.setInputFiles('#photoInput', await file('list' + i + '.png', ['#ffffff'], false));
  await covered();
  await page.click('#readBtn:not([disabled])');
  await page.waitForFunction(() => /Hotovo/.test(document.querySelector('#readStatus').textContent));
}
await page.waitForFunction(() => document.querySelectorAll('.loose').length === 4);
for (const s of await page.locator('.loose select').all()) await s.selectOption('0');
await page.click('#looseBtn');
check(!await page.locator('.loose').count() && !await page.textContent('#looseStatus'), 'pokračování před prvním listem se přiřadí taky: ' + await page.textContent('#looseStatus'));
await page.check('#twoAll');
await home(); await page.click('#clearBtn');
await page.waitForFunction(() => document.querySelector('#gamesCard').hidden && !document.querySelector('.ph'));

// fotka na boku se otočí sama
const side = await file('x.png', ['#ffffff']);
side.buffer = Buffer.from(await page.evaluate(async src => {
  const m = new Image(); m.src = src; await m.decode();
  const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = m.height; c.height = m.width;
  x.translate(c.width / 2, c.height / 2); x.rotate(-Math.PI / 2); x.drawImage(m, -m.width / 2, -m.height / 2);
  return c.toDataURL('image/png').split(',')[1];
}, 'data:image/png;base64,' + (await table('x.png', ['#ffffff'])).buffer.toString('base64')), 'base64');
await page.setInputFiles('#photoInput', side);
await home();
await page.uncheck('#twoAll');
await page.click('#hideBtn');
await page.waitForSelector('#okBtn:not([disabled])');
check(/sama otočila/.test(await page.textContent('#turnNote')) && await page.locator('#stage canvas').evaluate(c => c.height > c.width), 'fotku na boku aplikace sama otočí a řekne to');
await page.click('#rotBtn'); await page.waitForSelector('#okBtn:not([disabled])');
check(await page.locator('#stage canvas').evaluate(c => c.height < c.width) && !await page.textContent('#turnNote'), 'uživatel ji může otočit jinak');
await page.click('#editor button[type=submit]');
await covered();
check(/Otočené fotky: 1/.test(await page.textContent('#photoStatus')) && await page.locator('.ph img').last().evaluate(i => i.decode().then(() => i.naturalHeight > i.naturalWidth)), 'hromadně připravená fotka na boku se otočí taky');
await page.check('#twoAll');
await page.setInputFiles('#photoInput', await table('ctyri.png', ['#ffffff', '', '#ffffff', '']));
await covered();
check(/víc než dva/.test(await page.locator('.ph').last().textContent()) && /nejvýš dva/.test(await page.textContent('#tableNote')) && await page.locator('.ph', { hasText: 'víc než dva' }).count() === 1, 'na fotku s víc než dvěma listy aplikace upozorní');
shared.length = pairs.length = 0; answer = 'limit'; refuse = true;
// hlavní stránka, společná fotka dvou partiářů
await page.goto(url.replace('turnaj.html', 'index.html'));
await page.click('#setNow');
check(await page.isChecked('input[value=own]') && await page.isVisible('#ownInfo') && await page.isHidden('#readBtn') && await page.isHidden('#sharedBtn'), 'hlavní stránka začíná na vlastní čtečce');
await page.check('input[value=claude]');
check(/Claude/.test(await page.textContent('#setNow')) && await page.isHidden('#ownInfo') && await page.isVisible('#claudeInfo'), 'přepnutí na Claude vymění vysvětlení');
await page.reload();
await page.setInputFiles('#fileInput', await file('spolu.png', ['#ffffff', '#ff80ff']));
await page.waitForSelector('#sharedBtn:not([disabled])');
check(await page.isChecked('input[value=claude]') && await page.isHidden('#readBtn'), 'volba čtení se pamatuje');
await page.click('#sharedBtn:not([disabled])');
await page.waitForSelector('#okBtn:not([disabled])');
await page.click('#editor button[type=submit]');
check(!shared.length && await page.isEnabled('#sharedBtn'), 'zavřené okno podpisů nic neodešle');
await page.click('#sharedBtn');
await page.waitForSelector('#okBtn:not([disabled])');
await page.check('#two'); await page.waitForSelector('#okBtn:not([disabled])');
await drag(0.29, 0.68, 0.46, 0.78);
await drag(0.79, 0.68, 0.96, 0.78);
retake = true;
await page.click('#okBtn');
await page.waitForSelector('#status.err');
check(advised.length === 1 && !shared.length && /zblízka/.test(await page.textContent('#status')), 'fotka bez viditelné tabulky: před placením poradí, jak ji vyfotit');
retake = false;
await page.click('#sharedBtn');
await page.waitForFunction(() => /vyčerpaný/.test(document.querySelector('#status').textContent));
check(/vyčerpaný/.test(await page.textContent('#status')) && await page.isHidden('#tipCard'), 'odmítnuté pokračování přes limit nic nečte');
refuse = false;
answer = '{"error":{"code":"stop"}}'; asked.length = 0;
await page.evaluate(() => { document.querySelector('#status').textContent = ''; }); // stejná hláška tu visí z minulého kroku
await page.click('#sharedBtn');
await page.waitForFunction(() => /vyčerpaný/.test(document.querySelector('#status').textContent));
check(!asked.length, 'po denním maximu se pokračování nenabízí');
answer = 'limit';
await page.click('#sharedBtn');
await page.waitForSelector('#tipCard:not([hidden])');
check(shared.length === 5 && shared.filter(s => s.urgent).length === 2 && shared.every(s => s.info.red === 0 && s.keys === 'claude,urgent'), 'přes server autora jde každý partiář zvlášť a bez podpisu: ' + shared.length);
check((await page.inputValue('#pgnOut')).includes('Rd8# 1-0') && await page.locator('.shot').count() === 2, 'partie přečtená klíčem autora, obě fotky k porovnání');
check(await page.evaluate(() => { const i = document.querySelector('#tipCard img'); return i.decode().then(() => i.naturalWidth > 0); }), 'QR kód se zobrazí');
await page.locator('#tipCard').screenshot({ path: join(outDir, 'prispevek.png') });
await page.click('#sharedBtn');
await page.waitForFunction(() => /Přečteno/.test(document.querySelector('#status').textContent));
check(shared.length === 5, 'přečtený partiář se neplatí znovu');
await page.setViewportSize({ width: 390, height: 844 });
check(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), 'hlavní stránka na telefonu nepřetéká');
await page.screenshot({ path: join(outDir, 'hlavni-mobil.png'), fullPage: true });
// hlavní stránka, dva partiáře s tabulkou: společné čtení, jisté i nejisté
await page.setViewportSize({ width: 1280, height: 900 });
answer = '';
for (const [moves, single] of [[OPERA, 0], [OPERA.map((m, i) => (i % 6 === 5 ? m + '~Kh8' : m)), 2]]) {
  shared.length = pairs.length = 0; pairAnswer = reply('Máslo', 'Jansa', moves, '1-0');
  await page.reload();
  await page.setInputFiles('#fileInput', await table('spolu.png', ['#ffffff', '#ff80ff']));
  await page.click('#sharedBtn:not([disabled])');
  await page.waitForSelector('#okBtn:not([disabled])');
  await page.check('#two'); await page.waitForSelector('#okBtn:not([disabled])');
  await page.click('#okBtn');
  await page.waitForFunction(() => /Přečteno/.test(document.querySelector('#status').textContent) || document.querySelector('#status.err'));
  const text = await page.innerText('body');
  check(pairs.length === 1 && shared.length === single && (await page.inputValue('#pgnOut')).includes('Rd8# 1-0') && /Projdi celou partii/.test(text) === !!single, 'hlavní stránka, společné čtení ' + (single ? 'nejisté' : 'jisté') + ': ' + pairs.length + ' / ' + shared.length + ' / ' + await page.textContent('#status'));
}
// hlavní stránka, vlastní klíč ke Claude
await page.reload();
await page.click('#setNow'); await page.click('#keyBox summary'); await page.fill('#claudeKey', 'sk-ant-test'); await page.check('#rememberClaude');
check(await page.isVisible('#claudeOwn') && await page.isHidden('#claudeInfo'), 's vlastním klíčem stránka řekne, že platí uživatel');
await page.reload();
check(await page.inputValue('#claudeKey') === 'sk-ant-test' && await page.isVisible('#claudeOwn'), 'klíč ke Claude se pamatuje');
await page.setInputFiles('#fileInput', await file('sam.png', ['#ffffff']));
sent.length = shared.length = pairs.length = 0; broken = true;
await page.click('#sharedBtn:not([disabled])');
await page.waitForSelector('#okBtn:not([disabled])');
await drag(0.6, 0.68, 0.9, 0.78);
await page.click('#okBtn');
await page.waitForSelector('#status.err');
check(/Klíč k Claude API nebyl přijat/.test(await page.textContent('#status')), 'špatný klíč: srozumitelná hláška');
broken = false;
await page.click('#sharedBtn:not([disabled])');
await page.waitForFunction(() => /Přečteno/.test(document.querySelector('#status').textContent));
check(sent.length === 1 && sent[0].info.red === 0 && !shared.length && !pairs.length && /stálo tě to asi 0,02 USD/.test(await page.textContent('#status')) && await page.isHidden('#tipCard') && (await page.inputValue('#pgnOut')).includes('Rd8#'), 'vlastním klíčem jde fotka bez podpisu přímo do Claude API: ' + await page.textContent('#status'));
await page.click('#setNow'); await page.uncheck('#rememberClaude');
check(await page.evaluate(() => localStorage.getItem('photo-to-pgn-key')) === null, 'odškrtnutím se klíč z prohlížeče smaže');
check(!errors.length, 'bez chyb v konzoli' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
server.close();
