// Zkouška stránky s Claudem (web/claude.html) v prohlížeči bez skutečného Claude API: odpověď API se nahradí připravenou.
// Spuštění: node scripts/e2e-mock.mjs [složka pro snímky]
// Ověří, že stránka pošle správný požadavek (model, obrázek, schéma) a z odpovědi složí platné PGN.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const outDir = process.argv[2] || 'scripts/out';
mkdirSync(outDir, { recursive: true });

// Partie Morphy – Brunšvik a Isouard v české notaci, s několika chybami, jaké dělá ruka nebo čtení
const OPERA = 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#'.split(' ');
const cz = s => s.replace(/[NBRQ]/g, c => ({ N: 'J', B: 'S', R: 'V', Q: 'D' })[c]).replace('O-O-O', '0-0-0');
const plies = OPERA.map((san, i) => ({ move_number: Math.floor(i / 2) + 1, color: i % 2 ? 'b' : 'w', written: cz(san), san, alternatives: [], confidence: 'high' }));
Object.assign(plies[5], { written: '5g4', confidence: 'medium', alternatives: ['Sg4'] });
Object.assign(plies[12], { written: 'Dh3', san: 'Qh3', confidence: 'low', alternatives: ['Db3'] }); // špatně přečteno, legalita to opraví
Object.assign(plies[21], { written: 'Jd7', confidence: 'medium' });
Object.assign(plies[25], { written: 'V:d7' });
const DATA = {
  headers: { white: 'Morphy, Paul', black: 'Brunšvik a Isouard', white_elo: '', black_elo: '', event: 'Pařížská opera', site: 'Paříž', date: '2. 11. 1858', round: '', result: '1-0' },
  notation: 'czech', plies, notes: 'Tah 7 bílého je špatně čitelný.'
};

function sse(text) {
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify(Object.assign({ type }, data))}\n\n`;
  let out = ev('message_start', { message: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5200, output_tokens: 1 } } });
  out += ev('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } });
  out += ev('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 'sig' } });
  out += ev('content_block_stop', { index: 0 });
  out += ev('content_block_start', { index: 1, content_block: { type: 'text', text: '' } });
  for (let i = 0; i < text.length; i += 500) out += ev('content_block_delta', { index: 1, delta: { type: 'text_delta', text: text.slice(i, i + 500) } });
  out += ev('content_block_stop', { index: 1 });
  out += ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 6100 } });
  out += ev('message_stop', {});
  return out;
}

// Malý server pro složku web/
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.wasm': 'application/wasm' };
const server = createServer((req, res) => {
  const p = join('web', decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/$/, '/index.html'));
  if (!existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
  res.end(readFileSync(p));
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

// Vyrobit „fotku“ partiáře na plátně (rukopisné písmo jen napodobené)
const sheet = await page.evaluate(({ moves }) => {
  const c = document.createElement('canvas'); c.width = 1240; c.height = 1754;
  const g = c.getContext('2d');
  g.fillStyle = '#fbfaf5'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#222'; g.font = 'bold 44px serif'; g.fillText('PARTIÁŘ', 520, 90);
  g.font = '28px sans-serif'; g.fillText('Bílý:', 80, 170); g.fillText('Černý:', 80, 220); g.fillText('Turnaj:', 700, 170); g.fillText('Datum:', 700, 220);
  g.fillStyle = '#1b3fa0'; g.font = 'italic 34px "Comic Sans MS", cursive';
  g.fillText('Morphy', 180, 170); g.fillText('Brunšvik + Isouard', 190, 220); g.fillText('Opera Paříž', 820, 170); g.fillText('2.11.1858', 820, 220);
  g.strokeStyle = '#999'; g.lineWidth = 1.5;
  for (let r = 0; r <= 30; r++) { g.beginPath(); g.moveTo(80, 280 + r * 46); g.lineTo(1160, 280 + r * 46); g.stroke(); }
  [80, 140, 340, 540, 620, 680, 880, 1080, 1160].forEach(x => { g.beginPath(); g.moveTo(x, 280); g.lineTo(x, 280 + 30 * 46); g.stroke(); });
  g.fillStyle = '#444'; g.font = '22px sans-serif';
  for (let r = 0; r < 30; r++) { g.fillText(String(r + 1), 92, 313 + r * 46); g.fillText(String(r + 31), 632, 313 + r * 46); }
  g.fillStyle = '#1b3fa0'; g.font = 'italic 32px "Comic Sans MS", cursive';
  moves.forEach((m, i) => { const row = Math.floor(i / 2); g.fillText(m, i % 2 ? 360 : 160, 314 + row * 46 + (i % 3) - 1); });
  g.font = 'italic 40px "Comic Sans MS", cursive'; g.fillText('1 - 0', 900, 1740 - 40);
  return c.toDataURL('image/png').split(',')[1];
}, { moves: plies.map(p => p.written) });
const sheetPath = join(outDir, 'partiar-ukazka.png');
(await import('node:fs')).writeFileSync(sheetPath, Buffer.from(sheet, 'base64'));

let request = null;
await page.route('https://api.anthropic.com/**', async route => {
  const r = route.request();
  request = { url: r.url(), headers: r.headers(), body: JSON.parse(r.postData()) };
  await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' }, body: sse(JSON.stringify(DATA)) });
});

await page.goto(`http://localhost:${port}/claude.html`);
await page.fill('#apiKey', 'sk-ant-test');
await page.setInputFiles('#fileInput', sheetPath);
await page.waitForSelector('.thumb img');
await page.click('#readBtn');
await page.waitForSelector('#result:not([hidden])', { timeout: 20000 });

const check = (cond, msg) => { if (!cond) { console.error('CHYBA: ' + msg); process.exitCode = 1; } else console.log('ok  ' + msg); };
check(request && request.url.includes('/v1/messages'), 'požadavek na /v1/messages');
check(request.body.model === 'claude-opus-5-5', 'model claude-opus-5-5');
check(request.body.stream === true, 'streamování');
check((request.headers['anthropic-beta'] || '').includes('server-side-fallback-2026-07-01'), 'beta záhlaví fallbacku');
check(request.body.fallbacks === 'default', 'fallbacks: default');
check(request.headers['authorization'] === 'Bearer sk-ant-test' || request.headers['x-api-key'] === 'sk-ant-test', 'klíč v záhlaví požadavku');
check(request.body.output_config && request.body.output_config.format.type === 'json_schema', 'strukturovaný výstup');
check(request.body.thinking && request.body.thinking.type === 'adaptive', 'adaptivní přemýšlení');
const img = request.body.messages[0].content.find(c => c.type === 'image');
check(img && img.source.media_type === 'image/jpeg' && img.source.data.length > 10000, 'obrázek JPEG v požadavku');

let pgn = await page.inputValue('#pgnOut');
check(pgn.includes('[White "Morphy, Paul"]') && pgn.includes('[Date "1858.11.02"]'), 'hlavička v PGN');
check(/12\. O-O-O Rd8/.test(pgn), 'tahy v PGN');
check(pgn.includes('7. Qb3 Qe7'), 'špatně přečtené Dh3 opraveno na Qb3 podle pravidel');
check(pgn.trim().endsWith('17. Rd8# 1-0'), 'celá partie až do matu');
const flagged = await page.$$eval('.ss-mv.flag', els => els.length);
check(flagged >= 2, 'nejisté tahy zvýrazněné (' + flagged + ')');
await page.screenshot({ path: join(outDir, 'web-vysledek.png'), fullPage: true });

// Oprava tahu ručně: u 11... vybrat Jfd7 místo Jbd7
await page.click('.ss-mv[aria-label^="11. černý"]');
await page.waitForTimeout(350); // klik hned po překreslení se zahazuje
// tah je buď mezi návrhy (tlačítka), nebo v nabídce Jiný tah
if (await page.$('.ss-detail select option[value="Nfd7"]')) await page.selectOption('.ss-detail select', 'Nfd7');
else await page.click('.ss-detail .ss-opt:has-text("fd7")');
await page.waitForSelector('.ss-wait', { state: 'detached' });
pgn = await page.inputValue('#pgnOut');
check(pgn.includes('Nfd7'), 'ruční oprava se promítne do PGN');

// Klik do stojící stránky: než se provede, stránka se překreslí na jiný tah, a nesmí zapsat nic
await page.waitForTimeout(3000); // motor dopočítá
const now = () => page.textContent('.ss-detail h4');
const at = await page.locator('.ss-mv[aria-label^="5. bílý"]').boundingBox();
await page.evaluate(() => setTimeout(() => { const t = performance.now(); while (performance.now() - t < 900); document.querySelector('.ss-mv[aria-label^="9. bílý"]').click(); }, 50));
await new Promise(r => setTimeout(r, 200));
await page.mouse.click(at.x + 5, at.y + 5);
await page.waitForTimeout(400);
check(/^Tah 9\. bílý/.test(await now()), 'klik na starou obrazovku se zahodí: ' + await now());
await page.click('.ss-mv[aria-label^="5. bílý"]'); await page.waitForTimeout(100);
check(/^Tah 5\. bílý/.test(await now()), 'další klik už platí: ' + await now());

// Druhá kontrola: 4. Dh3 místo Dg3 nechá dámu sebrat a soupeř to přehlédne; po projití celé partie se vrátí ke kontrole a po potvrzení už ne
await page.addScriptTag({ url: new URL('engine.js', page.url()).href });
await page.evaluate(() => {
  localStorage.setItem('ss-check-all', '1');
  const box = document.createElement('div'); box.id = 'druha'; document.body.prepend(box);
  const sans = ['d4', 'd5', 'Nc3', 'Nf6', 'Qd3', 'c6', 'Qh3', 'a6', 'a3', 'e6', 'Nf3', 'Be7'];
  window.druha = ScoresheetReview.create(box, { czech: true, engine: ChessEngine });
  druha.load({ headers: {}, notation: 'english', plies: sans.map((san, i) => ({ move_number: (i >> 1) + 1, color: i % 2 ? 'b' : 'w', written: san, san, alternatives: [], confidence: i === 11 ? 'low' : 'high' })) });
});
await page.evaluate(() => druha.settled());
const suspect = () => page.locator('#druha .ss-detail p:has-text("Podezřelý tah")').count();
const confirm = async () => { await page.waitForTimeout(350); await page.click('#druha .ss-btn.primary'); await page.evaluate(() => druha.settled()); };
check((await page.evaluate(() => druha.getStats())).flagged === 1, 'dokud je v partii nejistý tah, druhá kontrola čeká');
for (let i = 0; i < 12; i++) { if (await suspect()) break; await confirm(); }
check(await suspect() === 1 && /^Tah 4\. bílý/.test(await page.textContent('#druha h4')), 'po projití partie se vrátí podezřelý tah: ' + await page.textContent('#druha h4'));
await page.locator('#druha').screenshot({ path: join(outDir, 'web-druha-kontrola.png') });
await confirm(); await confirm(); // i navazující 5. a3, které dámu nechalo viset
check(await suspect() === 0 && (await page.evaluate(() => druha.getStats())).flagged === 0, 'podruhé potvrzený tah se už nevrací');
await page.evaluate(() => document.getElementById('druha').remove());

// Dlouhá partie: po opravě se pokračuje, jakmile je hotový kousek před uživatelem, označení dalších tahů přijde samo
await page.evaluate(() => {
  const box = document.createElement('div'); box.id = 'kousky'; document.body.prepend(box);
  const sans = 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8 d4 Nbd7'.split(' '), run = ScoresheetCompute.create();
  window.calls = []; window.go = () => {}; let left = 0;
  // 17. půltah je nejistý, ale pozná se to až napodruhé; druhý kousek čeká na go()
  const slow = async (job, ...args) => {
    const r = await run(job, ...args);
    if (job !== 'reconcile') return r;
    if (left) { left = 0; await new Promise(ok => { go = ok; }); } else { left = 1; r.plies.forEach((p, i) => { if (i > 14) { p.pending = true; p.flagged = false; } }); }
    return r;
  };
  window.kousky = ScoresheetReview.create(box, { czech: true, run: slow, onEdit: () => calls.push('edit'), onChange: () => calls.push('hotovo') });
  kousky.load({ headers: {}, notation: 'english', plies: sans.map((san, i) => ({ move_number: (i >> 1) + 1, color: i % 2 ? 'b' : 'w', written: san, san, alternatives: [], confidence: i === 17 ? 'low' : 'high' })) });
});
await page.waitForSelector('#kousky .ss-detail');
check(await page.evaluate(() => kousky.partial() && !document.querySelector('#kousky .ss').inert) && /ještě kontroluje/.test(await page.textContent('#kousky .ss-sum')), 'začátek dlouhé partie jde kontrolovat hned');
await page.waitForTimeout(350);
await page.evaluate(() => go()); await page.evaluate(() => kousky.settled());
check(await page.evaluate(() => !kousky.partial() && kousky.getStats().flagged === 1 && calls.join() === 'hotovo'), 'označení vzdálených tahů se doplní na pozadí');
await page.waitForTimeout(350); await page.click('#kousky .ss-btn.primary');
await page.waitForSelector('#kousky .ss-wait', { state: 'detached' });
check(await page.evaluate(() => kousky.partial() && calls.join() === 'hotovo,edit,edit') && /^Tah 1\. černý/.test(await page.textContent('#kousky h4')), 'po potvrzení se jde rovnou na další tah, PGN ještě čeká');
await page.waitForTimeout(350); await page.evaluate(() => { document.querySelector('#kousky .ss-btn.primary').click(); go(); }); // oprava uprostřed výpočtu na pozadí
await page.evaluate(() => { const t = setInterval(() => go(), 50); return kousky.settled().then(() => clearInterval(t)); });
check(await page.evaluate(() => Object.keys(kousky.getState().forced).join() === '0,1' && !kousky.partial() && kousky.getStats().flagged === 1 && calls.at(-1) === 'hotovo'), 'oprava během výpočtu na pozadí se neztratí');
await page.evaluate(() => document.getElementById('kousky').remove());

// Mobilní šířka
await page.setViewportSize({ width: 390, height: 844 });
await page.screenshot({ path: join(outDir, 'web-mobil.png'), fullPage: false });
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
check(!overflow, 'na telefonu nic nepřetéká do strany');

check(!errors.length, 'bez chyb v konzoli' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
server.close();
