// Statistika chyb OCR: porovná, co Google Cloud Vision přečetl z fotky partiáře, se správnou partií.
//
// Do složky testdata/ dej dvojice se stejným názvem:  <název>.jpg|png|webp  a  <název>.pgn (správná partie).
// Spuštění:  node scripts/chyby.mjs [--jazyk czech] [--znovu] [--bez-motoru]
//   - odpovědi OCR se ukládají do testdata/<název>.vision.json (každá fotka stojí 1 z 1000 bezplatných jednotek
//     měsíčně jen poprvé; --znovu je načte znovu),
//   - klíč: proměnná GOOGLE_VISION_KEY, nebo ho doplní síťová proxy prostředí,
//   - výsledek: nejčastější záměny znaků, data/zameny.json (pro scoresheet-core.js) a odhad,
//     kolik tahů by bylo nutné zadat ručně (u každé fotky se tabulka spočítá jen z ostatních fotek),
//   - šachový motor Stockfish jako v aplikaci (web/index.html); ohodnocení pozic se ukládá do scripts/out/stockfish.json.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
const { Chess } = require('chess.js');
const S = require('../web/scoresheet-core.js');
const L = require('../web/ocr-layout.js');
const V = require('../web/vision-ocr.js');

const args = process.argv.slice(2);
const lang = args.includes('--jazyk') ? args[args.indexOf('--jazyk') + 1] : 'czech';
const DIR = 'testdata';
const ids = readdirSync(DIR).filter(f => f.endsWith('.pgn')).map(f => f.slice(0, -4))
  // stačí i uložená odpověď OCR bez fotky (testovací partie z oprav uživatelů, scripts/opravy-testy.mjs)
  .filter(id => ['jpg', 'jpeg', 'png', 'webp', 'vision.json'].some(e => existsSync(join(DIR, id + '.' + e))));
// Adresa příjmu oprav: proměnná FEEDBACK_URL, jinak ta, kam posílá aplikace (web/index.html)
const feedbackUrl = process.env.FEEDBACK_URL || (readFileSync('web/index.html', 'utf8').match(/const FEEDBACK_URL = '([^']*)'/) || [])[1];
const feedbackOn = !!feedbackUrl && !args.includes('--bez-oprav');
if (!ids.length && !feedbackOn) { console.log('V testdata/ není žádná dvojice fotka + PGN a není nastavená adresa oprav FEEDBACK_URL.'); process.exit(0); }

// Zápis tahu tak, jak ho hráči obvykle píšou (několik podob)
const LETTERS = { czech: { N: 'J', B: 'S', R: 'V', Q: 'D', K: 'K' }, english: { N: 'N', B: 'B', R: 'R', Q: 'Q', K: 'K' }, german: { N: 'S', B: 'L', R: 'T', Q: 'D', K: 'K' } }[lang] || {};
function writtenForms(san) {
  let t = san.replace(/[+#]/g, '').replace(/=/, '').replace(/[NBRQK]/g, c => LETTERS[c] || c);
  if (t === 'O-O') return ['0-0', '00', 'O-O'];
  if (t === 'O-O-O') return ['0-0-0', '000', 'O-O-O'];
  const forms = new Set([t, t.replace('x', ''), t.replace('x', ':')]);
  [...forms].forEach(f => { forms.add(f.replace(/^([A-Z])[a-h1-8](?=x?:?[a-h][1-8])/, '$1')); });
  return [...forms];
}
function align(a, b) { // a = OCR, b = skutečnost; vrací dvojice [přečteno, skutečnost]
  const n = a.length, m = b.length, d = [];
  for (let i = 0; i <= n; i++) { d.push([]); for (let j = 0; j <= m; j++) d[i][j] = i === 0 ? j : j === 0 ? i : 0; }
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  const pairs = []; let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) { pairs.push([a[i - 1], b[j - 1]]); i--; j--; }
    else if (i > 0 && d[i][j] === d[i - 1][j] + 1) { pairs.push([a[i - 1], '']); i--; }
    else { pairs.push(['', b[j - 1]]); j--; }
  }
  return { cost: d[n][m], pairs };
}

async function ocrOf(id) {
  const cache = join(DIR, id + '.vision.json');
  if (existsSync(cache) && !args.includes('--znovu')) return JSON.parse(readFileSync(cache, 'utf8'));
  const ext = ['jpg', 'jpeg', 'png', 'webp'].find(e => existsSync(join(DIR, id + '.' + e)));
  const r = await V.annotate(readFileSync(join(DIR, id + '.' + ext)).toString('base64'), { apiKey: process.env.GOOGLE_VISION_KEY });
  const json = { responses: [r] };
  writeFileSync(cache, JSON.stringify(json));
  return json;
}

// Záměny znaků mezi přečteným textem a skutečným tahem; vrací true při přesné shodě
function countPair(counts, missing, written, san) {
  const best = writtenForms(san).map(f => align(written, f)).sort((x, y) => x.cost - y.cost)[0];
  best.pairs.forEach(([o, t]) => {
    if (o === '') { missing[t] = (missing[t] || 0) + 1; return; }
    counts[o] = counts[o] || {}; counts[o][t] = (counts[o][t] || 0) + 1;
  });
  return best.cost === 0;
}

// Stockfish jako v aplikaci: každý tah v pozici ohodnocený na hloubku 6 (centipěšce z pohledu hráče na tahu)
const EVALS_FILE = 'scripts/out/stockfish.json';
// klíč je celý FEN: Stockfish mírně mění ohodnocení podle počítadla 50 tahů, bez něj by výsledek závisel na pořadí běhů
const evalCache = existsSync(EVALS_FILE) ? JSON.parse(readFileSync(EVALS_FILE, 'utf8')) : {};
let sf = null;
function engine(fens) {
  if (!sf) {
    sf = spawn(process.execPath, ['web/stockfish-19-lite-single.js']);
    sf.stdin.write('uci\nsetoption name MultiPV value 250\n');
    sf.buf = ''; sf.stdout.on('data', d => { sf.buf += d; let k; while ((k = sf.buf.indexOf('\n')) >= 0) { const line = sf.buf.slice(0, k); sf.buf = sf.buf.slice(k + 1); sf.onLine(line); } });
  }
  return new Promise(resolve => {
    let i = 0, moves = {};
    const go = () => sf.stdin.write('ucinewgame\nposition fen ' + fens[i] + '\ngo depth 6\n'); // jako aplikace: ohodnocení nezávislé na pořadí
    sf.onLine = line => {
      const m = line.match(/^info depth 6 .*multipv \d+ score (cp|mate) (-?\d+) .* pv (\S+)/);
      if (m) moves[m[3]] = m[1] === 'cp' ? +m[2] : (+m[2] > 0 ? 10000 : -10000);
      if (/^bestmove/.test(line)) { evalCache[fens[i]] = moves; moves = {}; if (++i < fens.length) go(); else resolve(); }
    };
    go();
  });
}
const useEngine = !args.includes('--bez-motoru') && existsSync('web/stockfish-19-lite-single.js');

const sheets = [];
for (const id of ids) {
  const g = new Chess();
  if (!g.load_pgn(readFileSync(join(DIR, id + '.pgn'), 'utf8'), { sloppy: true })) { console.log(id + ': PGN nejde načíst, přeskakuji.'); continue; }
  const truth = g.history();
  const lay = L.layout((await ocrOf(id)).responses[0]);
  const byKey = new Map(lay.plies.map(p => [p.move_number + p.color, p]));
  const counts = {}, missing = {};
  let exact = 0, read = 0, empty = 0;
  truth.forEach((san, i) => {
    const p = byKey.get((Math.floor(i / 2) + 1) + (i % 2 ? 'b' : 'w'));
    if (!p) { empty++; return; }
    read++;
    if (countPair(counts, missing, p.written, san)) exact++;
  });
  sheets.push({ id, truth, lay, counts, missing, exact, read, empty });
}

function sum(list) {
  const c = {};
  list.forEach(s => Object.keys(s.counts).forEach(o => Object.keys(s.counts[o]).forEach(t => { c[o] = c[o] || {}; c[o][t] = (c[o][t] || 0) + s.counts[o][t]; })));
  return c;
}
async function simulate(sheet, stats, withEngine) {
  S.setOcrStats(stats);
  const plies = S.orderPlies(sheet.lay.plies.map(p => Object.assign({}, p))).slice(0, sheet.truth.length);
  plies.forEach(p => { if (p.missing) p.hint = sheet.lay.hints.get(p.move_number + p.color); });
  while (plies.length < sheet.truth.length) plies.push({ move_number: Math.floor(plies.length / 2) + 1, color: plies.length % 2 ? 'b' : 'w', written: '', san: '', alternatives: [], missing: true });
  const forced = {}, evals = {}, silent = []; let fixes = 0, oneClick = 0, r;
  for (;;) {
    // Jako aplikace: motor rozebere pozice vybrané varianty a přepočítá, dokud se varianta neustálí.
    // Pro další opravu rozhoduje jen začátek varianty do první chyby, dál se pozice nerozebírají (jinak hodiny).
    for (let k = 0; k < 30; k++) {
      r = S.reconcile(plies, { Chess, lang, forced, evals: withEngine ? evals : undefined });
      if (!withEngine) break;
      const g = new Chess(), need = []; let added = 0; const bad = r.plies.findIndex((p, j) => p.san !== sheet.truth[j]);
      for (const p of (bad < 0 ? r.plies : r.plies.slice(0, bad + 3))) {
        const key = S.fenKey(g.fen());
        if (!(key in evals)) { added++; if (g.fen() in evalCache) evals[key] = evalCache[g.fen()]; else need.push(g.fen()); }
        if (!p.san || !g.move(p.san)) break;
      }
      if (!added) break; // nová ohodnocení (i z uložené cache) vyžadují nový přepočet
      if (need.length) await engine(need);
      need.forEach(f => { evals[S.fenKey(f)] = evalCache[f]; });
    }
    // Jako uživatel: opravit první špatně vybraný tah, dokud není celá partie správně. Zastavení bývá až důsledkem
    // dřívější chyby (jezdec na a6 místo f6 a pak nejde rošáda), oprava jen místa zastavení by se zacyklila.
    // Špatný tah, který aplikace neoznačila a není to místo zastavení, musí uživatel najít sám (tichá chyba).
    const i = r.plies.findIndex((p, k) => p.san !== sheet.truth[k]);
    if (i < 0) break;
    if (!r.plies[i].flagged && i !== r.stoppedAt) silent.push(Object.assign({ truth: sheet.truth[i] }, r.plies[i]));
    if (forced[i] === sheet.truth[i]) throw new Error(sheet.id + ': správný tah ' + sheet.truth[i] + ' u půltahu ' + i + ' nejde vynutit');
    // jedním klepnutím: správný tah je mezi 9 návrhy (vybraný tah a pořadí jako v aplikaci)
    const p = r.plies[i], order = [p.san].concat(p.ranked || (p.options || []).map(o => o.san)).filter((x, k, a) => x && a.indexOf(x) === k);
    if (order.slice(0, 9).includes(sheet.truth[i])) oneClick++;
    forced[i] = sheet.truth[i]; fixes++;
  }
  return { fixes, oneClick, wrongUnflagged: silent };
}

// Opravy odeslané uživateli se souhlasem (scripts/opravy-apps-script.gs). Bere se jen partie, která jde
// přehrát podle pravidel, a jen tahy jisté nebo ověřené uživatelem (nejisté neověřené by mohly být špatně).
const feedback = { counts: {}, missing: {}, games: 0, pairs: 0 };
if (feedbackOn) {
  const rows = await fetch(feedbackUrl).then(r => r.json()).catch(e => { console.log('Opravy se nepodařilo načíst:', e.message); return []; });
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row.lang !== lang || !Array.isArray(row.plies)) continue;
    const g = new Chess();
    if (!row.plies.every(p => Array.isArray(p) && g.move(String(p[1]), { sloppy: true }))) continue;
    feedback.games++;
    row.plies.forEach(([w, san, f]) => { if (w && f !== 2 && String(w).length <= 24) { feedback.pairs++; countPair(feedback.counts, feedback.missing, String(w), san); } });
  }
  console.log('Opravy od uživatelů: ' + feedback.games + ' partií, ' + feedback.pairs + ' přečtených tahů');
}

const all = sum(sheets.concat([feedback]));
console.log('Fotky:', sheets.length, '| jazyk notace:', lang, '| šachový motor:', useEngine ? 'ano' : 'ne');
// Aplikace používá výchozí tabulku záměn (načítání zameny.json je ve web/index.html vypnuté); tabulka z ostatních fotek je pro srovnání
const total = { plies: 0, fixes: 0, oneClick: 0, silent: 0, tunedFixes: 0, tunedOneClick: 0 };
for (const s of sheets) {
  const loo = sum(sheets.filter(o => o !== s).concat([feedback]));
  const base = await simulate(s, {}, useEngine);
  const tuned = await simulate(s, loo, useEngine);
  total.plies += s.truth.length; total.fixes += base.fixes; total.oneClick += base.oneClick; total.silent += base.wrongUnflagged.length; total.tunedFixes += tuned.fixes; total.tunedOneClick += tuned.oneClick;
  console.log('\n== ' + s.id);
  console.log('  půltahů ' + s.truth.length + ', OCR něco přečetlo u ' + s.read + ', přesně ' + s.exact + ', prázdných ' + s.empty);
  console.log('  ručně zadat: ' + base.fixes + ' jako v aplikaci (z toho ' + base.oneClick + ' jedním klepnutím mezi návrhy), ' + tuned.fixes + ' s tabulkou záměn z ostatních fotek');
  console.log('  špatný tah bez označení (uživatel ho musí najít sám): ' + base.wrongUnflagged.length);
  base.wrongUnflagged.forEach(p => console.log('    ' + p.move_number + (p.color === 'w' ? '. ' : '… ') + p.san + ' místo ' + p.truth + ' (OCR „' + p.written + '“)'));
}
if (sf) { sf.kill(); mkdirSync('scripts/out', { recursive: true }); writeFileSync(EVALS_FILE, JSON.stringify(evalCache)); }
const pct = (a, b) => Math.round(100 * a / Math.max(1, b)) + ' %';
console.log('\nCelkem ' + total.plies + ' půltahů. Jako v aplikaci: ručně ' + total.fixes + ' (' + pct(total.fixes, total.plies) + '), z toho jedním klepnutím ' + total.oneClick + ' (' + pct(total.oneClick, total.fixes) + '), špatných tahů bez označení ' + total.silent + '.');
console.log('S tabulkou záměn z ostatních fotek: ručně ' + total.tunedFixes + ' (' + pct(total.tunedFixes, total.plies) + '), z toho jedním klepnutím ' + total.tunedOneClick + ' (' + pct(total.tunedOneClick, total.tunedFixes) + ').');

console.log('\nNejčastější záměny (přečteno → skutečnost):');
const list = [];
Object.keys(all).forEach(o => Object.keys(all[o]).forEach(t => { if (o !== t) list.push([all[o][t], o, t]); }));
list.sort((a, b) => b[0] - a[0]).slice(0, 25).forEach(([n, o, t]) => console.log('  ' + String(n).padStart(3) + '×  „' + o + '“ → ' + (t ? '„' + t + '“' : 'nic (znak navíc)')));
const miss = {};
sheets.forEach(s => Object.keys(s.missing).forEach(t => { miss[t] = (miss[t] || 0) + s.missing[t]; }));
const ml = Object.entries(miss).sort((a, b) => b[1] - a[1]).slice(0, 8);
if (ml.length) console.log('Nepřečtené znaky: ' + ml.map(([t, n]) => '„' + t + '“ ' + n + '×').join(', '));

mkdirSync('data', { recursive: true });
writeFileSync('data/zameny.json', JSON.stringify({ popis: 'Statistika záměn Google Cloud Vision: přečteno -> skutečnost -> počet. Vytváří scripts/chyby.mjs.', jazyk: lang, fotek: sheets.length, oprav: feedback.games, zameny: all }, null, 1) + '\n');
console.log('\nUloženo do data/zameny.json');
