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

const sheetCount = body => (body.ocr || []).filter(t => t.length).length;
let reply = null; // jiná odpověď Apps Scriptu než přečtená fotka
// Přečte fotku na nové stránce; vrátí zachycený požadavek a PGN
async function read(key) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  let request = null;
  const answer = async route => {
    request = { url: route.request().url(), headers: route.request().headers(), body: JSON.parse(route.request().postData()) };
    await route.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: reply || vision });
  };
  await page.route('https://vision.googleapis.com/**', answer);
  await page.route('https://script.google.com/**', answer);
  await page.goto(`http://localhost:${server.address().port}/`);
  if (key) { await page.click('#keyBox summary'); await page.fill('#apiKey', key); }
  await page.setInputFiles('#fileInput', `testdata/${ID}.jpg`);
  await page.waitForSelector('#readBtn:not([disabled])');
  await page.click('#readBtn');
  await page.waitForSelector('#result:not([hidden])', { timeout: 60000 });
  await page.waitForFunction(() => document.querySelector('#pgnOut').value.length > 0);
  return { page, get request() { return request; }, errors, pgn: await page.inputValue('#pgnOut') };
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
await r.page.close();

// 2. Bez klíče: přes Apps Script aplikace, se stejným výsledkem
r = await read('');
check(r.request.url.startsWith('https://script.google.com/'), 'bez klíče jde fotka přes Apps Script');
check(typeof r.request.body.vision === 'string' && r.request.body.vision.length > 100000 && !r.request.body.requests, 'Apps Script dostane jen fotku');
check(sans(r.pgn).join(' ') === read1.join(' '), 'stejné tahy jako s vlastním klíčem');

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
reply = '{"error":{"code":"limit"}}';
await r.page.click('#readBtn');
await r.page.waitForSelector('#status.err');
await r.page.click('.ss-mv >> nth=0');
check(await r.page.locator('.shot .mark').isVisible(), 'po nepovedeném čtení zůstane zvýraznění na fotce');
// Odeslání oprav: úspěch jen když server odpoví ok
await r.page.check('#feedbackConsent');
reply = 'plno';
await r.page.click('#feedbackBtn');
await r.page.waitForFunction(() => document.querySelector('#feedbackStatus').textContent);
check(/Neuloženo/.test(await r.page.textContent('#feedbackStatus')) && await r.page.isEnabled('#feedbackBtn'), 'neuložené opravy stránka přizná');
reply = 'ok';
await r.page.click('#feedbackBtn');
await r.page.waitForFunction(() => /Odesláno/.test(document.querySelector('#feedbackStatus').textContent));
check(sheetCount(r.request.body) === 1, 'opravy odešly i s přečtenou tabulkou');
reply = null;

// 3. Přepis vlastním modelem po čtení Googlem: fotka zůstane i se zvýrazněním, odeslání oprav OCR se skryje
const p = r.page;
await p.click('#ownBox summary');
await p.click('#ownBtn');
check(/nejsou žádné tahy/.test(await p.textContent('#ownStatus')), 'prázdný přepis se odmítne');
const text = truth.reduce((s, m, i) => s + (i % 2 ? ' | ' : '\n' + (i / 2 + 1) + '. ') + m, 'Bílý: Test Hráč\nVýsledek: 1-0');
await p.selectOption('#notation', 'english');
await p.fill('#own1', text);
await p.fill('#own2', text);
await p.click('#ownBtn');
await p.waitForFunction(() => /Přepis načten/.test(document.querySelector('#ownStatus').textContent));
const own = await p.inputValue('#pgnOut');
check(sans(own).join(' ') === truth.join(' '), 'přepis od modelu dá celou partii');
check(own.includes('[White "Test Hráč"]') && own.trim().endsWith('1-0'), 'hlavička a výsledek z přepisu');
check(await p.locator('.shot').count() === 1 && await p.locator('.shot .mark').isVisible(), 'fotka se zvýrazněným políčkem zůstala');
check(await p.isHidden('#feedbackBox') && await p.isHidden('#claudeBox'), 'odeslání oprav OCR a dočtení Claudem skryté');
// Bez fotky i bez předchozího čtení
await p.reload();
await p.click('#ownBox summary');
await p.selectOption('#notation', 'english');
await p.fill('#own1', text);
await p.click('#ownBtn');
await p.waitForFunction(() => /Přepis načten/.test(document.querySelector('#ownStatus').textContent));
check(sans(await p.inputValue('#pgnOut')).length === truth.length && await p.isHidden('#photosCard'), 'přepis funguje i bez fotky');
check(!r.errors.length, 'přepis bez chyb v konzoli' + (r.errors.length ? ': ' + r.errors.join(' | ') : ''));
// Psaní do hlavičky, zatímco motor na pozadí překresluje: kurzor zůstane a číslice nevybírají tahy
await p.reload();
await p.click('#ownBox summary');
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
