// Zkouška kontroly tahů v prohlížeči: přepis partie se vloží na hlavní stránce jako od vlastního modelu, nic se nikam neposílá.
// Navíc nakreslený partiář přečtený vlastní čtečkou, hledání řezu a otočení na nakreslených tabulkách, výpadek šachového motoru a turnaj otevřený ve dvou kartách.
// Spuštění: node scripts/e2e-kontrola.mjs [složka pro snímky]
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
const moves = OPERA.map(cz);
Object.assign(moves, { 5: '5g4?/Sg4', 12: 'Dh3?/Db3', 21: 'Jd7?', 25: 'V:d7' }); // 7. Dh3 je špatně přečtené, pravidla to opraví
const TEXT = 'Bílý: Morphy, Paul\nČerný: Brunšvik a Isouard\nTurnaj: Pařížská opera\nDatum: 2. 11. 1858\nVýsledek: 1–0' + moves.map((m, i) => (i % 2 ? ' | ' + m : '\n' + (i / 2 + 1) + '. ' + m)).join('');

// Malý server pro složku web/
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.png': 'image/png', '.wasm': 'application/wasm' };
const server = createServer((req, res) => {
  const p = join('web', decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/$/, '/index.html'));
  if (p.endsWith('favicon.ico')) { res.writeHead(204); res.end(); return; }
  if (!existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
  res.end(readFileSync(p));
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
await ctx.route(/^https:/, r => r.abort()); // zkouška nesmí nic poslat ven
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto(`http://localhost:${port}/index.html`);
await page.evaluate(() => { document.getElementById('ownBox').open = true; });
await page.fill('#own1', TEXT);
await page.click('#ownBtn');
await page.waitForSelector('#result:not([hidden])', { timeout: 20000 });
await page.evaluate(() => new Promise(ok => { const t = setInterval(() => { if (!document.getElementById('pgnCard').inert) { clearInterval(t); ok(); } }, 50); }));

const check = (cond, msg) => { if (!cond) { console.error('CHYBA: ' + msg); process.exitCode = 1; } else console.log('ok  ' + msg); };
let pgn = await page.inputValue('#pgnOut');
check(pgn.includes('[White "Morphy, Paul"]') && pgn.includes('[Date "1858.11.02"]'), 'hlavička v PGN');
check(/12\. O-O-O Rd8/.test(pgn), 'tahy v PGN');
check(pgn.includes('7. Qb3 Qe7'), 'špatně přečtené Dh3 opraveno na Qb3 podle pravidel');
check(pgn.trim().endsWith('17. Rd8# 1-0'), 'celá partie až do matu');
const guarded = () => page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })));
const before = await guarded();
await Promise.all([page.waitForEvent('download'), page.click('#downloadBtn')]);
check(before && !await guarded(), 'zavření stránky varuje jen před ztrátou nestažené partie');
const flagged = await page.$$eval('.ss-mv.flag', els => els.length);
check(flagged >= 2, 'nejisté tahy zvýrazněné (' + flagged + ')');
await page.screenshot({ path: join(outDir, 'web-vysledek.png'), fullPage: true });

// Oprava tahu ručně: u 11... vybrat Jfd7 místo Jbd7
// Klik do 300 ms po překreslení se zahazuje: počkat, až motor i přepočet na pozadí skončí a stránku už nic samo nepřekreslí
const calm = async () => {
  await page.waitForFunction(() => !document.querySelector('.ss-wait') && !/motor prochází|ještě kontroluje/.test(document.querySelector('#review').textContent), null, { timeout: 60000 });
  await page.waitForTimeout(350);
};
await calm();
await page.click('.ss-mv[aria-label^="11. černý"]');
await calm();
// tah je buď mezi návrhy (tlačítka), nebo v nabídce Jiný tah
if (await page.$('.ss-detail select option[value="Nfd7"]')) await page.selectOption('.ss-detail select', 'Nfd7');
else await page.click('.ss-detail .ss-opt:has-text("fd7")');
await calm();
pgn = await page.inputValue('#pgnOut');
check(pgn.includes('Nfd7'), 'ruční oprava se promítne do PGN');
check(await guarded(), 'po opravě stažené partie zase varuje');

// Široký displej: šachovnice vedle tahů, při potvrzování se nic neposune a vybraný tah je v seznamu vidět
await page.setViewportSize({ width: 1400, height: 800 });
const places = () => page.evaluate(() => { const [d, ...r] = ['.ss-detail', '.ss-board', '.ss-acts', '.ss-opts select', '.ss-moves', '.ss-mv.cur'].map(q => document.querySelector(q).getBoundingClientRect()), m = r[3], c = r.pop();
  return { at: r.map(x => [x.left - d.left, x.top - d.top, x.width, x.height].map(Math.round).join()).join(' '), ok: m.left >= d.right && c.top >= m.top && c.bottom <= m.bottom && document.documentElement.scrollWidth <= innerWidth }; });
const spots = [];
for (const move of ['1. bílý', '7. bílý', '16. černý', '2. černý']) { await page.click('.ss-mv[aria-label^="' + move + '"]'); await calm(); spots.push(await places()); }
check(spots.every(x => x.ok && x.at === spots[0].at), 'tři sloupce: všechno drží na místě: ' + [...new Set(spots.map(x => x.at))].join(' | '));
check(await page.locator('.ss-board [data-file]').count() === 8 && await page.locator('.ss-board [data-rank]').count() === 8, 'souřadnice na šachovnici');
await page.setViewportSize({ width: 1200, height: 900 });

// Klik do stojící stránky: než se provede, stránka se překreslí na jiný tah, a nesmí zapsat nic
await calm();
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
check(await page.evaluate(() => !document.querySelector('#kousky .ss-wait') && calls.join() === 'hotovo,edit') && /^Tah 1\. černý/.test(await page.textContent('#kousky h4')), 'po potvrzení se jde rovnou na další tah, PGN ještě čeká');
await page.waitForTimeout(350); await page.evaluate(() => { document.querySelector('#kousky .ss-btn.primary').click(); go(); }); // oprava uprostřed výpočtu na pozadí
await page.evaluate(() => { const t = setInterval(() => go(), 50); return kousky.settled().then(() => clearInterval(t)); });
check(await page.evaluate(() => Object.keys(kousky.getState().forced).join() === '0,1' && !kousky.partial() && kousky.getStats().flagged === 1 && calls.at(-1) === 'hotovo'), 'oprava během výpočtu na pozadí se neztratí');
const fix = await page.evaluate(() => {
  const board = document.querySelector('#kousky .ss-board'), pick = document.querySelector('#kousky .ss-picks .ss-opt[aria-pressed="false"]'), to = pick.lastChild.nodeName === '#text' ? pick.textContent : pick.childNodes[1].data;
  pick.click();
  return { to: to.slice(-2), on: document.querySelector('#kousky .ss-board .to').dataset.sq, same: board === document.querySelector('#kousky .ss-board'), locked: document.querySelector('#kousky .ss').inert, clear: getComputedStyle(document.querySelector('#kousky .ss')).opacity === '1', waits: kousky.partial() };
});
check(fix.to === fix.on && fix.same && fix.locked && fix.clear && fix.waits, 'opravený tah je na šachovnici hned, stránka se nepřestaví ani nezešedne: ' + JSON.stringify(fix));
await page.evaluate(() => { const t = setInterval(() => go(), 50); return kousky.settled().then(() => clearInterval(t)); });
check(await page.evaluate(() => !document.querySelector('#kousky .ss').inert && !document.querySelector('#kousky .ss-wait') && !kousky.partial()), 'po dopočítání opravy jde pokračovat');
await page.evaluate(() => document.getElementById('kousky').remove());

// Výpadek motoru: kontrola to řekne a s další partií ho zkusí znovu
check(await page.evaluate(async () => {
  let calls = 0; const box = document.createElement('div'); document.body.append(box);
  const r = ScoresheetReview.create(box, { engine: () => { calls++; return Promise.reject(new Error('x')); } }), one = { headers: {}, notation: 'english', plies: ['h4', 'h5'].map((written, i) => ({ move_number: 1, color: 'wb'[i], written, trusted: true })) };
  await r.load(one); await r.settled(); const down = r.engineDown() && /motor neběží/.test(box.textContent);
  await r.load(one); await r.settled(); box.remove();
  return down && calls === 2;
}), 'výpadek motoru je vidět a příště se zkusí znovu');

// Dva nakreslené partiáře vedle sebe, předěl ve 44 % šířky
const found = await page.evaluate(async () => {
  const c = document.createElement('canvas'); c.width = 2000; c.height = 1300;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 2000, 1300); x.strokeStyle = '#333'; x.lineWidth = 3;
  for (const left of [40, 960]) for (let b = 0; b < 3; b++) {
    const x0 = left + b * 256, xs = [0, 36, 146, 256].map(v => x0 + v);
    for (let r = 0; r <= 20; r++) { x.beginPath(); x.moveTo(xs[0], 380 + r * 34); x.lineTo(xs[3], 380 + r * 34); x.stroke(); }
    xs.forEach(v => { x.beginPath(); x.moveTo(v, 380); x.lineTo(v, 380 + 20 * 34); x.stroke(); });
    x.fillStyle = '#333'; x.font = '20px sans-serif'; for (let r = 0; r < 20; r++) x.fillText(b * 20 + r + 1, x0 + 5, 404 + r * 34);
  }
  const side = document.createElement('canvas'); side.width = 1300; side.height = 2000;
  const y = side.getContext('2d'); y.translate(1300, 0); y.rotate(Math.PI / 2); y.drawImage(c, 0, 0); // leží na boku
  const pale = document.createElement('canvas'); pale.width = 2000; pale.height = 1300; // bledé linky
  const z = pale.getContext('2d'); z.fillStyle = '#fff'; z.fillRect(0, 0, 2000, 1300); z.globalAlpha = 0.07; z.drawImage(c, 0, 0);
  const left = document.createElement('canvas'); left.width = 900; left.height = 1300; left.getContext('2d').drawImage(pale, 0, 0);
  return { pale: [await SheetGrid.turn(pale, true), await SheetGrid.turn(pale, true, true), (SheetGrid.detect(left) || {}).seen], cut: await SheetGrid.gap(c), up: await SheetGrid.turn(c, true), side: await SheetGrid.turn(side, true), sheets: [0, 1].map(k => { const h = document.createElement('canvas'); h.width = 1000; h.height = 1300; h.getContext('2d').drawImage(c, k ? -900 : 0, 0); const g = SheetGrid.detect(h); return g && g.blocks.length + 'x' + g.rows; }) };
});
check(found.cut > 0.42 && found.cut < 0.48 && found.up === 0 && found.side === 3, 'řez a otočení na nakreslených tabulkách: ' + JSON.stringify(found));
check(found.pale.join() === ',0,20', 'bledá tabulka se najde až citlivějším hledáním');

// Výsledek: když chybí, stránka přejde na poslední tah a zadá se jedním klepnutím; po matu se doplní sám
for (const [text, mate] of [['1. e4 | e5\n2. Jf3 | Jc6\n3. Sb5 | a6', false], ['1. f3 | e5\n2. g4 | Dh4', true]]) {
  await page.goto(`http://localhost:${port}/index.html`);
  await page.evaluate(() => { localStorage.setItem('ss-check-all', '0'); document.getElementById('ownBox').open = true; });
  await page.reload();
  await page.evaluate(() => { document.getElementById('ownBox').open = true; });
  await page.fill('#own1', text); await page.click('#ownBtn');
  await page.waitForFunction(() => document.querySelector('.ss-mv') && !document.querySelector('#pgnCard').inert, null, { timeout: 60000 });
  await page.waitForFunction(() => !document.querySelector('.ss-wait') && !/motor prochází/.test(document.querySelector('#review').textContent), null, { timeout: 60000 });
  if (mate) { check((await page.inputValue('#pgnOut')).includes('[Result "0-1"]'), 'po matu se výsledek doplní sám'); continue; }
  check(/a6/.test(await page.textContent('.ss-mv.cur')) && /Doplň výsledek/.test(await page.textContent('.ss-result')), 'když chybí jen výsledek, vybere se poslední tah');
  await page.waitForTimeout(500); await page.click('.ss-result button:has-text("0-1")');
  check((await page.inputValue('#pgnOut')).includes('[Result "0-1"]') && !/Doplň/.test(await page.textContent('.ss-result')), 'výsledek se zadá jedním klepnutím');
}
await page.evaluate(() => localStorage.removeItem('ss-check-all'));

// Nakreslený partiář přes vlastní čtečku: stáhne se, přečte tahy a ukáže je na fotce
const drawn = await page.evaluate(moves => {
  const c = document.createElement('canvas'), x = c.getContext('2d'), h = 46; c.width = 1000; c.height = 1400;
  x.fillStyle = '#fff'; x.fillRect(0, 0, 1000, 1400); x.fillStyle = '#000'; x.font = 'italic 32px sans-serif';
  for (let k = 0; k <= 21; k++) x.fillRect(50, 300 + k * h, 900, 3);
  for (let b = 0; b < 3; b++) [0, 60, 180].forEach(d => x.fillRect(50 + b * 300 + d, 300, 3, 21 * h)); x.fillRect(950, 300, 3, 21 * h + 3);
  moves.forEach((m, i) => x.fillText(m, 50 + (i % 2 ? 190 : 70), 300 + ((i >> 1) + 2) * h - 10));
  return c.toDataURL().split(',')[1];
}, OPERA.map(cz));
await page.goto(`http://localhost:${port}/index.html`);
await page.setInputFiles('#fileInput', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(drawn, 'base64') });
await page.click('#readBtn:not([disabled])');
await page.waitForFunction(() => /Přečteno/.test(document.querySelector('#status').textContent) || document.querySelector('#status.err'), null, { timeout: 120000 });
await page.waitForFunction(() => !document.querySelector('#pgnCard').inert, null, { timeout: 60000 }); // konec partie se skládá na pozadí
const own = await page.inputValue('#pgnOut');
check(/1\. e4 e5 2\. Nf3 d6/.test(own) && await page.locator('#crops canvas').count() === 1, 'vlastní čtečka přečte nakreslený partiář: ' + await page.textContent('#status') + ' ' + own.split('\n\n')[1]);
await page.waitForFunction(() => !document.querySelector('.ss-wait') && !/motor prochází|ještě kontroluje/.test(document.querySelector('#review').textContent), null, { timeout: 60000 });
check(await page.locator('#review .ss-crop canvas').count() === 1, 'výřez fotky nad šachovnicí přežije překreslení');
check(await page.evaluate(() => performance.getEntriesByType('resource').some(e => /tahy\.onnx/.test(e.name))), 'zápis z vlastní čtečky skládá model obvyklých tahů');

// Skládání po kouscích: konec partie nejde přečíst, ale dokud se skládá, není to zastavení (hodiny napřed: každý kousek je jeden půltah)
const partly = await page.evaluate(async sans => {
  const box = document.createElement('div'), now = Date.now, review = ScoresheetReview.create(box, { czech: true, onEdit() {} });
  const plies = sans.map((t, i) => ({ move_number: (i >> 1) + 1, color: i % 2 ? 'b' : 'w', written: i < 26 ? t : 'xx', texts: [[i < 26 ? t : 'xx', -0.01]], confidence_value: 0.99, ocr: true, san: '', alternatives: [] }));
  let t = now(); Date.now = () => (t += 200);
  try { await review.load({ plies, notation: 'czech' }); } finally { Date.now = now; }
  const first = { partial: review.partial(), st: review.getStats(), text: box.querySelector('.ss-sum').textContent };
  await review.settled();
  return { first, end: review.getStats(), partial: review.partial() };
}, OPERA.map(cz));
check(partly.first.partial && partly.first.st.stopped < 0 && partly.first.st.done === OPERA.length && !/zastavil/.test(partly.first.text), 'rozdělané skládání se nehlásí jako zastavené: ' + JSON.stringify(partly.first));
check(!partly.partial && partly.end.stopped < 0 && partly.end.flagged >= 7, 'na pozadí se doskládá celá partie a nečitelné tahy dá ověřit: ' + JSON.stringify(partly.end));
// Po opravě se čeká jen na pár dalších tahů; nesložené tahy nejdou vybrat a nehlásí se jako zastavené (hodiny zase napřed)
const fixed = await page.evaluate(async sans => {
  const box = document.body.appendChild(document.createElement('div')), now = Date.now, review = ScoresheetReview.create(box, { czech: true, onEdit() {} });
  await review.load({ plies: sans.map((t, i) => ({ move_number: (i >> 1) + 1, color: i % 2 ? 'b' : 'w', written: t, texts: [[t, -0.01]], confidence_value: 0.99, ocr: true, san: '', alternatives: [] })), notation: 'czech' });
  await review.settled();
  const mv = () => [...box.querySelectorAll('.ss-mv')], before = mv().map(x => x.firstChild.textContent);
  mv()[4].click(); // 3. d4
  let t = now(); Date.now = () => (t += 200);
  let mid;
  try {
    [...box.querySelectorAll('.ss-picks .ss-opt')].find(x => x.getAttribute('aria-pressed') !== 'true').click();
    while (box.querySelector('.ss-wait')) await new Promise(ok => setTimeout(ok, 5));
    mid = { title: box.querySelector('.ss-detail h4').textContent, off: mv().filter(x => x.disabled).length, red: mv().filter(x => x.classList.contains('stop')).length, same: mv().slice(-5).every((x, i) => x.firstChild.textContent === before.slice(-5)[i]) };
    await review.settled();
  } finally { Date.now = now; }
  const out = { mid, off: mv().filter(x => x.disabled).length, stopped: review.getStats().stopped, partial: review.partial(), n: review.getSans().length };
  box.remove();
  return out;
}, OPERA.map(cz));
check(fixed.mid.title === 'Tah 3. černý' && fixed.mid.off > 20 && !fixed.mid.red && fixed.mid.same && !fixed.partial && !fixed.off && fixed.stopped < 0 && fixed.n > 25, 'po opravě jde hned pokračovat, zbytek se doskládá na pozadí: ' + JSON.stringify(fixed));

// Mobilní šířka
await page.setViewportSize({ width: 390, height: 844 });
await page.screenshot({ path: join(outDir, 'web-mobil.png'), fullPage: false });
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
check(!overflow, 'na telefonu nic nepřetéká do strany');

// Chyba při přípravě fotky: hlášku je vidět a tlačítko jde zmáčknout znovu
await page.goto(`http://localhost:${port}/index.html`);
await page.setInputFiles('#fileInput', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 400; return c.toDataURL().split(',')[1]; }), 'base64') });
await page.waitForSelector('#sharedBtn:not([disabled])', { state: 'attached' });
await page.evaluate(() => document.getElementById('sharedBtn').click()); // otevře jen okno na podpisy, čte se až po jeho potvrzení
await page.waitForSelector('#okBtn:not([disabled])');
await page.evaluate(() => { HTMLCanvasElement.prototype.toBlob = () => { throw new Error('zkouška'); }; HTMLCanvasElement.prototype.toDataURL = HTMLCanvasElement.prototype.toBlob; });
await page.click('#okBtn');
await page.waitForFunction(() => /nepodařilo připravit/.test(document.getElementById('turnNote').textContent), null, { timeout: 10000 });
check(await page.isEnabled('#okBtn'), 'po chybě při přípravě fotky jde zkusit znovu');

// Turnaj vlastní čtečkou: dva nakreslené partiáře na fotce, partie se vybere jednou a druhý partiář jde s ním; nic se neodešle
await page.setViewportSize({ width: 1200, height: 900 });
const outside = []; page.on('request', r => { if (/^https?:/.test(r.url()) && !r.url().startsWith(`http://localhost:${port}/`)) outside.push(r.url()); });
await page.goto(`http://localhost:${port}/turnaj.html`);
const both = await page.evaluate(async src => {
  const i = new Image(); i.src = 'data:image/png;base64,' + src; await i.decode();
  const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = 2100; c.height = 1400; x.fillStyle = '#fff'; x.fillRect(0, 0, 2100, 1400);
  x.drawImage(i, 0, 0); x.drawImage(i, 1100, 0);
  return c.toDataURL().split(',')[1];
}, drawn);
const draw = [['Morphy, Paul', 'Vévoda, Karl'], ['Novák, Jan', 'Malý, Petr']].map(([w, b], i) => `[Event "Opera"]\n[Round "1.${i + 1}"]\n[White "${w}"]\n[Black "${b}"]\n[Result "*"]\n\n*\n`).join('\n');
await page.setInputFiles('#pgnInput', { name: 'opera.pgn', mimeType: 'text/plain', buffer: Buffer.from(draw) });
await page.check('#twoAll');
await page.setInputFiles('#photoInput', { name: 'dva.png', mimeType: 'image/png', buffer: Buffer.from(both, 'base64') });
page.once('dialog', d => d.accept());
await page.click('#coveredBtn');
await page.waitForFunction(() => /zdarma/.test(document.querySelector('#readBtn').textContent) && !document.querySelector('#readBtn').disabled, null, { timeout: 30000 });
await page.click('#readBtn:not([disabled])');
await page.waitForFunction(() => /^Hotovo/.test(document.querySelector('#readStatus').textContent), null, { timeout: 120000 });
check(/Přečteno 2 z 2/.test(await page.textContent('#readStatus')), 'turnaj přečte fotku vlastní čtečkou: ' + await page.textContent('#readStatus'));
check(await page.locator('#loose select').count() === 1 && await page.inputValue('#loose select') === '0', 'obě poloviny fotky dostanou návrh jedné partie');
await page.click('#looseBtn');
await page.waitForFunction(() => /ověření|půltahů/.test(document.querySelector('#games tr').textContent), null, { timeout: 60000 });
check(await page.isHidden('#looseCard') && !/jen 1 partiář/.test(await page.textContent('#games')), 'druhý partiář z fotky jde do stejné partie: ' + await page.textContent('#games tr'));
await page.click('#games button'); await page.waitForSelector('#photos img'); await page.waitForTimeout(1500);
await page.click('.ss-mv[aria-label^="3. bílý"]');
await page.waitForFunction(() => document.querySelectorAll('#crops canvas').length === 2, null, { timeout: 60000 }).catch(() => {});
check(await page.locator('#crops canvas').count() === 2, 'u kontrolovaného tahu jsou výřezy z obou partiářů');
const height = () => page.evaluate(() => document.querySelector('#crops canvas').height), short = await height();
await page.waitForFunction(() => !document.querySelector('.ss-wait') && !/motor prochází|ještě kontroluje/.test(document.querySelector('#review').textContent), null, { timeout: 60000 }); await page.waitForTimeout(350); // klik těsně po překreslení neplatí
await page.locator('.ss-mv').last().click(); await page.waitForTimeout(500);
check(await height() > short * 1.5, 'u posledního tahu je ve výřezu i místo pod ním, kde bývá výsledek');
const rows = page.locator('#review .ss-crop canvas');
check(await rows.count() === 2 && !await rows.first().isVisible(), 'na širokém displeji výřezy u tahu nejsou, fotka je vedle');
await page.setViewportSize({ width: 390, height: 844 });
check(await rows.first().isVisible() && await rows.last().isVisible(), 'na mobilu jsou řádky z obou partiářů přímo u tahu');
await page.click('.ss-peek'); check(!await rows.first().isVisible(), 'pod vysunutou fotkou se výřezy neopakují'); await page.click('.ss-peek');
await page.setViewportSize({ width: 1200, height: 900 });
await page.reload();
await page.waitForFunction(() => /ověření|půltahů/.test((document.querySelector('#games tr') || document.body).textContent), null, { timeout: 60000 });
check(await page.isDisabled('#readBtn'), 'po znovunačtení je partiář dál přečtený');
check(!outside.length, 'při čtení vlastní čtečkou se nic neodeslalo' + outside.join(' '));
page.once('dialog', d => d.accept());
await page.click('#clearBtn');
await page.waitForFunction(() => !document.querySelector('#games tr') && !document.querySelector('main').inert);

// Turnaj ve dvou kartách: druhá čeká, až se první zavře
await page.goto(`http://localhost:${port}/turnaj.html`);
await page.waitForSelector('main:not([inert])');
const other = await ctx.newPage();
await other.goto(page.url());
await other.waitForFunction(() => /jiné kartě/.test(document.getElementById('otherTab').textContent));
check(await other.evaluate(() => document.querySelector('main').inert), 'druhá karta s turnajem se nedá použít');
await page.close();
await other.waitForSelector('main:not([inert])');
check(await other.textContent('#otherTab') === '', 'po zavření první karty se druhá sama načte');

// Hlavní stránka: druhý list je pokračování, připojí se i v obráceném pořadí; po projití všech tahů tlačítko vede k PGN
const two = await ctx.newPage();
await two.goto(`http://localhost:${port}/index.html`);
two.on('pageerror', e => errors.push(e.message));
await two.click('#ownBox > summary');
await two.fill('#own1', '1. Vxd7 | Vxd7\n2. Vd1 | De6\n3. Sxd7+ | Jxd7\n4. Db8+ | Jxb8\n5. Vd8#');
await two.fill('#own2', '1. e4 | e5\n2. Jf3 | d6\n3. d4 | Sg4\n4. dxe5 | Sxf3\n5. Dxf3 | dxe5\n6. Sc4 | Jf6\n7. Db3 | De7\n8. Jc3 | c6\n9. Sg5 | b5\n10. Jxb5 | cxb5\n11. Sxb5+ | Jbd7\n12. 0-0-0 | Vd8');
await two.click('#ownBtn');
await two.waitForFunction(() => /Přepis načten/.test(document.querySelector('#ownStatus').textContent) && !document.querySelector('#pgnCard').inert);
check(/12\. O-O-O Rd8 13\. Rxd7 Rxd7/.test((await two.inputValue('#pgnOut')).replace(/\n/g, ' ')) && /17\. Rd8#/.test(await two.inputValue('#pgnOut')), 'pokračování na druhém listu se připojí');
const early = await two.isVisible('#doneBtn');
for (let i = 0; i < 40 && !await two.isVisible('#doneBtn'); i++) { await two.evaluate(() => { const b = document.querySelector('.ss-acts .primary'); if (b && !document.querySelector('.ss').inert) b.click(); }); await two.waitForTimeout(150); }
check(!early && await two.isVisible('#doneBtn'), 'po potvrzení všech tahů se ukáže cesta k PGN');
await two.close();

check(!errors.length, 'bez chyb v konzoli' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
server.close();
