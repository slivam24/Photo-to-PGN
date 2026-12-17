// Zkouška hlavní stránky (web/index.html) v prohlížeči bez volání Google Cloud Vision:
// odpověď Vision se nahradí uloženou skutečnou odpovědí z testdata/fotka-12.vision.json.
// Projde čtení s vlastním klíčem (přímo Vision) i bez klíče (přes Apps Script aplikace).
// Fotky jsou jen lokálně (.gitignore), bez nich se zkouška přeskočí.
// Spuštění: node scripts/e2e-vision.mjs [složka pro snímky]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const outDir = process.argv[2] || 'scripts/out';
mkdirSync(outDir, { recursive: true });
const ID = 'fotka-12';
if (!['jpg', 'vision.json', 'pgn'].every(e => existsSync(`testdata/${ID}.${e}`))) { console.log('Chybí testdata/' + ID + '.jpg, .vision.json nebo .pgn, zkouška se přeskakuje.'); process.exit(0); }
const vision = readFileSync(`testdata/${ID}.vision.json`, 'utf8');
const sans = pgn => (pgn.split(/\r?\n\r?\n/)[1] || '').replace(/\{[^}]*\}/g, ' ').split(/\s+/).filter(t => /^[a-hKQRBNO]/.test(t));
const truth = sans(readFileSync(`testdata/${ID}.pgn`, 'utf8'));

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm' };
const server = createServer((req, res) => {
  const p = join('web', decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/$/, '/index.html'));
  if (!existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
  res.end(readFileSync(p));
}).listen(0);

const check = (cond, msg) => { if (!cond) { console.error('CHYBA: ' + msg); process.exitCode = 1; } else console.log('ok  ' + msg); };
const browser = await chromium.launch();

// Přečte fotku na nové stránce; vrátí zachycený požadavek a PGN
async function read(key) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  let request = null;
  const answer = async route => {
    request = { url: route.request().url(), headers: route.request().headers(), body: JSON.parse(route.request().postData()) };
    await route.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: vision });
  };
  await page.route('https://vision.googleapis.com/**', answer);
  await page.route('https://script.google.com/**', answer);
  await page.goto(`http://localhost:${server.address().port}/`);
  if (key) await page.fill('#apiKey', key);
  await page.setInputFiles('#fileInput', `testdata/${ID}.jpg`);
  await page.waitForSelector('#readBtn:not([disabled])');
  await page.click('#readBtn');
  await page.waitForSelector('#result:not([hidden])', { timeout: 60000 });
  await page.waitForFunction(() => document.querySelector('#pgnOut').value.length > 0);
  return { page, request, errors, pgn: await page.inputValue('#pgnOut') };
}

// 1. Vlastní klíč: přímo Google Cloud Vision
let r = await read('AIza-test');
check(r.request.url.startsWith('https://vision.googleapis.com/'), 's vlastním klíčem jde fotka přímo do Vision');
check(r.request.headers['x-goog-api-key'] === 'AIza-test', 'klíč v záhlaví X-Goog-Api-Key');
check(r.request.body.requests[0].features[0].type === 'DOCUMENT_TEXT_DETECTION', 'rozpoznání ručně psaného textu');
const read1 = sans(r.pgn);
// Přesnost čtení měří scripts/chyby.mjs; tady jen, že stránka z odpovědi Vision složí partii a nejisté tahy označí
check(read1.length >= 10 && read1[0] === truth[0], `stránka složila partii (${read1.length} půltahů, 1. ${read1[0]})`);
const flagged = await r.page.$$eval('.ss-mv.flag, .ss-mv.stop', els => els.length);
check(flagged > 0, `nejisté tahy označené k ověření (${flagged})`);
check(r.pgn.includes('[Date "2026.11.01"]'), 'datum z hlavičky');
await r.page.screenshot({ path: join(outDir, 'vision-klic.png'), fullPage: true });
check(!r.errors.length, 'bez chyb v konzoli' + (r.errors.length ? ': ' + r.errors.join(' | ') : ''));
await r.page.close();

// 2. Bez klíče: přes Apps Script aplikace, se stejným výsledkem
r = await read('');
check(r.request.url.startsWith('https://script.google.com/'), 'bez klíče jde fotka přes Apps Script');
check(typeof r.request.body.vision === 'string' && r.request.body.vision.length > 100000 && !r.request.body.requests, 'Apps Script dostane jen fotku');
check(sans(r.pgn).join(' ') === read1.join(' '), 'stejné tahy jako s vlastním klíčem');

// Výsledek partie tlačítkem u posledního tahu
// Výsledek partie tlačítkem: partii ukončit po 3. tahu černého, u posledního tahu se ukážou tlačítka
await r.page.click('.ss-mv[aria-label^="3. černý"]');
await r.page.click('text=Partie skončila tímto tahem');
await r.page.click('.ss-result button:has-text("1-0")');
check((await r.page.inputValue('#pgnOut')).trim().endsWith('1-0'), 'výsledek 1-0 tlačítkem');
check(!r.errors.length, 'bez chyb v konzoli' + (r.errors.length ? ': ' + r.errors.join(' | ') : ''));
await browser.close();
server.close();
