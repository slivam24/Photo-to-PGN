// Zkouška hlavní stránky (web/index.html) s vlastní čtečkou na skutečných fotkách z testdata/:
// jeden partiář, oba partiáře na dvou fotkách, partiář s pokračováním na jedné fotce. Ven nesmí odejít nic než opravy se souhlasem.
// Fotky jsou jen lokálně (.gitignore), bez nich se zkouška přeskočí.
// Spuštění: node scripts/e2e-ctecka.mjs [složka pro snímky]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const outDir = process.argv[2] || 'scripts/out';
mkdirSync(outDir, { recursive: true });
const ID = 'fotka-12';
const FILES = ['fotka-12.jpg', 'fotka-12.pgn', 'fotka-01.webp', 'fotka-02.webp', 'fotka-01.pgn', 'fotka-09.webp', 'fotka-09.pgn', 'fotka-10.webp'];
if (!FILES.every(f => existsSync('testdata/' + f))) { console.log('Chybí ' + FILES.join(', ') + ' v testdata/, zkouška se přeskakuje.'); process.exit(0); }
const sans = pgn => (pgn.split(/\r?\n\r?\n/)[1] || '').replace(/\{[^}]*\}/g, ' ').split(/\s+/).filter(t => /^[a-hKQRBNO]/.test(t));
const truthOf = id => sans(readFileSync(`testdata/${id}.pgn`, 'utf8')), truth = truthOf(ID);
const exact = (pgn, id) => { const t = truthOf(id), got = sans(pgn); const n = t.findIndex((m, i) => got[i] !== m); return n < 0 ? t.length : n; }; // kolik půltahů od začátku sedí

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm' };
const server = createServer((req, res) => {
  const p = join('web', decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/$/, '/index.html'));
  if (!existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
  res.end(readFileSync(p));
}).listen(0);

const check = (cond, msg) => { if (!cond) { console.error('CHYBA: ' + msg); process.exitCode = 1; } else console.log('ok  ' + msg); };
const browser = await chromium.launch();

let reply = 'ok'; // odpověď Apps Scriptu na odeslané opravy
async function read(files) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const errors = [], sent = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route(/^https:/, async route => {
    sent.push(route.request().url());
    await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: reply });
  });
  await page.goto(`http://localhost:${server.address().port}/`);
  for (const [i, f] of files.entries()) { await page.setInputFiles('#fileInput', 'testdata/' + f); await page.waitForFunction(n => document.querySelectorAll('.thumb').length === n, i + 1); }
  const t = Date.now();
  await page.click('#readBtn:not([disabled])');
  await page.waitForFunction(() => /Přečteno|^$/.test(document.querySelector('#status').textContent) || document.querySelector('#status.err'), null, { timeout: 180000 });
  const seconds = Math.round((Date.now() - t) / 1000);
  await page.waitForFunction(() => !document.querySelector('#pgnCard').inert, null, { timeout: 60000 }); // konec partie se skládá na pozadí
  return { page, errors, sent, seconds, status: await page.textContent('#status'), pgn: await page.inputValue('#pgnOut') };
}

// Každé čtení na vlastní stránce, dvě naráz
let [r, pair] = await Promise.all([read([ID + '.jpg']), read(['fotka-01.webp', 'fotka-02.webp'])]);
const [next, none] = await Promise.all([read(['fotka-09.webp']), read(['fotka-10.webp'])]);
check(!pair.errors.length && await pair.page.locator('.shot').count() === 2 && exact(pair.pgn, 'fotka-01') > 20, 'oba partiáře ze dvou fotek: ' + exact(pair.pgn, 'fotka-01') + ' půltahů od začátku správně, ' + pair.seconds + ' s, ' + pair.status);
check(!next.errors.length && await next.page.locator('.shot').count() === 2 && !/obou hráčů/.test(next.status), 'pokračování na druhém listu se připojí: ' + next.status);
check(/Na fotce není vidět celá tabulka/.test(none.status) && !none.errors.length, 'zmačkaný list bez tabulky: srozumitelná hláška');
check(![r, pair, next, none].some(x => x.sent.length), 'při čtení neodejde z prohlížeče nic');
for (const x of [pair, next, none]) await x.page.close();
const read1 = sans(r.pgn);
// Přesnost čtení měří scripts/chyby.mjs; tady jen, že stránka složí partii a nejisté tahy označí
check(read1.length >= 10 && read1[0] === truth[0], `stránka složila partii (${read1.length} půltahů, 1. ${read1[0]})`);
const flagged = await r.page.$$eval('.ss-mv.flag, .ss-mv.stop', els => els.length);
check(flagged > 0, `nejisté tahy označené k ověření (${flagged})`);
check(await r.page.locator('.shot .mark').isVisible() || await r.page.click('.ss-mv >> nth=0').then(() => r.page.locator('.shot .mark').isVisible()), 'políčko tahu je na fotce zvýrazněné');
await r.page.screenshot({ path: join(outDir, 'ctecka.png'), fullPage: true });
// Tah přetažením figury: 1. tah zahrát znovu, jen myší
const still = async () => { await r.page.waitForFunction(() => !document.querySelector('.ss-wait') && !/motor prochází/.test(document.querySelector('#review').textContent), null, { timeout: 60000 }); await r.page.waitForTimeout(350); };
await still();
await r.page.click('.ss-mv >> nth=0');
await r.page.waitForTimeout(350);
await r.page.locator('.ss-board').scrollIntoViewIfNeeded();
const [from, to] = [await r.page.locator('.ss-board .from').boundingBox(), await r.page.locator('.ss-board .to').boundingBox()], mid = b => [b.x + b.width / 2, b.y + b.height / 2];
await r.page.mouse.move(...mid(from)); await r.page.mouse.down(); await r.page.mouse.move(...mid(to), { steps: 4 }); await r.page.mouse.up();
await still();
check(await r.page.locator('.ss-mv >> nth=0').evaluate(e => e.classList.contains('ok')), 'přetažení figury potvrdí tah');
check(!r.errors.length, 'bez chyb v konzoli' + (r.errors.length ? ': ' + r.errors.join(' | ') : ''));
// Klepnutí do fotky vybere tah
const markAt = () => r.page.locator('.shot .mark').evaluate(m => ({ x: m.offsetLeft + m.offsetWidth / 2, y: m.offsetTop + m.offsetHeight / 2 }));
await still(); await r.page.click('.ss-mv[aria-label^="3. černý"]'); await still();
const place = await markAt();
await r.page.click('.ss-mv >> nth=0'); await still();
const first = await markAt();
await r.page.locator('.shot').click({ position: place }); await still();
const picked = await markAt();
check(Math.hypot(first.x - place.x, first.y - place.y) > 20 && Math.hypot(picked.x - place.x, picked.y - place.y) < 2, 'klepnutí do fotky vybere tah');

// Výsledek partie tlačítkem: partii ukončit po 3. tahu černého, u posledního tahu se ukážou tlačítka
// motor po dopočítání může vybrat jiný tah a klik hned po překreslení se zahazuje
const calm = async () => { await r.page.waitForFunction(() => !document.querySelector('.ss-wait') && !/motor prochází/.test(document.querySelector('#review').textContent), null, { timeout: 60000 }); await r.page.waitForTimeout(350); };
await calm();
await r.page.click('.ss-mv[aria-label^="3. černý"]');
await calm();
await r.page.click('text=Partie skončila tímto tahem');
await calm();
if (!await r.page.locator('.ss-result').count()) { await r.page.click('.ss-mv[aria-label^="3. černý"]'); await calm(); }
await r.page.click('.ss-result button:has-text("1-0")');
check((await r.page.inputValue('#pgnOut')).trim().endsWith('1-0'), 'výsledek 1-0 tlačítkem');
check(!r.errors.length, 'bez chyb v konzoli' + (r.errors.length ? ': ' + r.errors.join(' | ') : ''));

// Nepovedené další čtení nechá předchozí výsledek použitelný
await r.page.click('.thumb button');
await r.page.setInputFiles('#fileInput', 'testdata/fotka-10.webp');
await r.page.click('#readBtn:not([disabled])');
await r.page.waitForSelector('#status.err', { timeout: 60000 });
await r.page.click('.ss-mv >> nth=0');
check(await r.page.locator('.shot .mark').isVisible(), 'po nepovedeném čtení zůstane zvýraznění na fotce');
// Odeslání oprav: úspěch jen když server odpoví ok
await r.page.check('#feedbackConsent');
reply = 'plno';
await r.page.click('#feedbackBtn');
await r.page.waitForFunction(() => document.querySelector('#feedbackStatus').textContent);
check(/Neuloženo/.test(await r.page.textContent('#feedbackStatus')) && await r.page.isEnabled('#feedbackBtn'), 'neuložené opravy stránka přizná: ' + await r.page.textContent('#feedbackStatus'));
reply = 'ok';
await r.page.click('#feedbackBtn');
await r.page.waitForFunction(() => /Odesláno/.test(document.querySelector('#feedbackStatus').textContent));
check(r.sent.length === 2 && r.sent.every(u => u.startsWith('https://script.google.com/')), 'odešly jen opravy');

// 3. Přepis vlastním modelem po čtení čtečkou: odeslání oprav se skryje
const p = r.page;
await p.click('#ownBox summary'); await p.click('#setNow');
await p.click('#ownBtn');
check(/nejsou žádné tahy/.test(await p.textContent('#ownStatus')), 'prázdný přepis se odmítne');
const text = truth.reduce((s, m, i) => s + (i % 2 ? ' | ' : '\n' + (i / 2 + 1) + '. ') + m, 'Bílý: Test Hráč\nVýsledek: 1-0');
await p.selectOption('#notation', 'english');
await p.fill('#own1', text);
await p.fill('#own2', text);
await p.click('#ownBtn');
await p.waitForFunction(() => /Přepis načten/.test(document.querySelector('#ownStatus').textContent));
await still(); // než motor projde celou partii, může na chvíli prohodit podobně psané tahy (1. f4 a 9. e4)
const own = await p.inputValue('#pgnOut');
check(sans(own).join(' ') === truth.join(' '), 'přepis od modelu dá celou partii');
check(own.includes('[White "Test Hráč"]') && own.trim().endsWith('1-0'), 'hlavička a výsledek z přepisu');
check(await p.locator('.shot').count() === 1, 'fotka zůstala');
check(await p.isHidden('#feedbackBox') && await p.isHidden('#claudeBox'), 'odeslání oprav a dočtení Claudem skryté');
// Bez fotky i bez předchozího čtení
await p.reload();
await p.click('#ownBox summary'); await p.click('#setNow');
await p.selectOption('#notation', 'english');
await p.fill('#own1', text);
await p.click('#ownBtn');
await p.waitForFunction(() => /Přepis načten/.test(document.querySelector('#ownStatus').textContent));
check(sans(await p.inputValue('#pgnOut')).length === truth.length && await p.isHidden('#photosCard'), 'přepis funguje i bez fotky');
check(!r.errors.length, 'přepis bez chyb v konzoli' + (r.errors.length ? ': ' + r.errors.join(' | ') : ''));
// Psaní do hlavičky, zatímco motor na pozadí překresluje: kurzor zůstane a číslice nevybírají tahy
await p.reload();
await p.click('#ownBox summary'); await p.click('#setNow');
await p.selectOption('#notation', 'english');
await p.fill('#own1', text);
await p.click('#ownBtn');
await p.waitForSelector('.ss-hint:has-text("motor prochází")');
const event = p.locator('.ss-head input').nth(2);
await event.focus();
await p.evaluate(() => { document.querySelector('#review .ss').dataset.old = '1'; });
let typed = '';
for (let k = 0; k < 600 && (await p.locator('#review .ss[data-old]').count() || k % 10); k++) { await p.keyboard.type(String(k % 10)); typed += k % 10; await p.waitForTimeout(50); }
await p.keyboard.type('9'); typed += '9';
check(!await p.locator('#review .ss[data-old]').count(), 'motor během psaní překreslil kontrolu');
check(await event.inputValue() === typed && !await p.locator('.ss-mv.ok').count(), 'psaní do hlavičky motor nepřeruší a nepotvrdí tahy');
// Enter na rozbalovacím nadpisu ho rozbalí, tah nepotvrdí
await p.focus('#ownBox summary');
await p.keyboard.press('Enter');
check(!await p.evaluate(() => document.querySelector('#ownBox').open) && !await p.locator('.ss-mv.ok').count(), 'Enter na nadpisu nepotvrdí tah');
await browser.close();
server.close();
