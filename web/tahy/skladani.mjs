// Skládání partie z vlastní čtečky: jak na políčko sedí každý možný tah + jak je ten tah mezi lidmi obvyklý
// (tahy.onnx podle pozice a posledních 4 půltahů, zpřesněný Stockfishem: tah, který hodně kazí pozici, je méně obvyklý).
// Licence: GNU GPL 3 nebo novější.

const T = 48, CHARS = 'KDVSJNBRQabcdefgh12345678x0-', C = CHARS.length + 1; // stejné jako v ctecka.mjs
// Hodnoty, se kterými je skládání změřené: o kolik půltahů dopředu hledat, kolik cest sledovat, o kolik smí být cesta horší, nejhorší hodnocení políčka
const AHEAD = 5, FIRST = 10, WIDTH = 6, GAP = 14, FLOOR = -15;
// Bez otazníku je tah, který má mezi možnými tahy (čtení a obvyklost dohromady) aspoň takový podíl. Na 120 zápisech (9 340 půltahů) zbytečných
// otazníků 2341 a tichých chyb 15; s .998 to je 1992 a 21, s .9995 jen o tichou chybu míň, ale otazníků o 16 % víc
const SURE = .999;
// Posunutý řádek (hráč vynechal tah nebo přeskočil řádek): o kolik políček vedle hledat, z kolika půltahů dopředu, nejhorší hodnocení políčka,
// cena prázdného políčka (jinak se posun utíká za konec zápisu), cena každého přeskočeného zápisu nebo chybějícího tahu (jinak se posunem obchází
// dřívější špatný tah), o kolik musí posun sedět líp a jak špatně musí čtení na jeden půltah sedět, aby se vůbec hledal.
// reach: hledá se jen do tolika půltahů za posledním tahem od uživatele. V neprošlé partii si čtečka posun vymyslela na 18 ze 149 listů a skládání trvalo skoro dvakrát déle
const SHIFT = { by: [1, 2, 3, 4, -1, -2], look: 12, floor: -8, blank: -3, each: -8, gain: 14, poor: -1.5, reach: 3 };

/* ---------- Čtečka: pravděpodobnost, že je v políčku napsaný daný tah ---------- */
const CZ = { N: 'J', B: 'S', R: 'V', Q: 'D' }, EN = { J: 'N', S: 'B', V: 'R', D: 'Q' };
const czech = san => san.replace(/[NBRQ]/g, c => CZ[c]).replace(/O/g, '0');
const memo = new Map();
/** Jak se dá tah napsat: s x i bez, s rozlišením i bez, figura česky i anglicky. */
export function forms(san) {
  if (!memo.has(san)) {
    const m = czech(san).replace(/[+#=]/g, ''), out = new Set([m, m.replace('x', '')]);
    for (const f of [...out]) out.add(f.replace(/^([KDVSJ])[a-h1-8]{1,2}(x?[a-h][1-8])$/, '$1$2'));
    for (const f of [...out]) if (EN[f[0]]) out.add(EN[f[0]] + f.slice(1));
    memo.set(san, [...out]);
  }
  return memo.get(san);
}
function logSoftmax(d) {
  const out = new Float32Array(T * C);
  for (let t = 0; t < T; t++) {
    let top = -Infinity, sum = 0;
    for (let c = 0; c < C; c++) top = Math.max(top, d[t * C + c]);
    for (let c = 0; c < C; c++) sum += Math.exp(d[t * C + c] - top);
    for (let c = 0; c < C; c++) out[t * C + c] = d[t * C + c] - top - Math.log(sum);
  }
  return out;
}
const add = (a, b) => (a === -Infinity ? b : b === -Infinity ? a : a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b)));
// Možná čtení [[text, logaritmus pravděpodobnosti]]; co mezi nimi není, je ještě o něco méně pravděpodobné
const listed = texts => { const m = new Map(texts), other = Math.min(...m.values()) - 1; return f => m.get(f) ?? other; };
/** Logaritmus pravděpodobnosti textu přes všechna zarovnání (CTC). */
function ctc(lp, text) {
  const y = [0];
  for (const c of text) y.push(CHARS.indexOf(c) + 1, 0);
  const n = y.length;
  let p = new Float64Array(n).fill(-Infinity);
  p[0] = lp[0]; p[1] = lp[y[1]];
  for (let t = 1; t < T; t++) {
    const q = new Float64Array(n);
    for (let s = 0; s < n; s++) {
      let v = p[s];
      if (s) v = add(v, p[s - 1]);
      if (s > 1 && y[s] && y[s] !== y[s - 2]) v = add(v, p[s - 2]);
      q[s] = v + lp[t * C + y[s]];
    }
    p = q;
  }
  return add(p[n - 1], p[n - 2]);
}

/* ---------- Model obvyklých tahů ---------- */
const sq = a => a.charCodeAt(0) - 97 + 8 * (a.charCodeAt(1) - 49);
/** Pozice -> 17 vrstev 8×8 z pohledu hráče na tahu. */
function planes(fen, x, o) {
  const [board, side, castling, ep] = fen.split(' '), flip = side === 'b' ? 56 : 0;
  board.split('/').forEach((row, i) => {
    let c = 0;
    for (const h of row) {
      if (h >= '1' && h <= '8') { c += +h; continue; }
      const own = (h !== h.toLowerCase()) === (side === 'w');
      x[o + ('pnbrqk'.indexOf(h.toLowerCase()) + (own ? 0 : 6)) * 64 + (((7 - i) * 8 + c) ^ flip)] = 1;
      c++;
    }
  });
  [...(side === 'w' ? 'KQkq' : 'kqKQ')].forEach((h, j) => { if (castling.includes(h)) x.fill(1, o + (12 + j) * 64, o + (13 + j) * 64); });
  if (ep !== '-') x[o + 16 * 64 + (sq(ep) ^ flip)] = 1;
}
/** Poslední 4 půltahy (e7e5 e2e4, nejnovější první) -> 8 vrstev: odkud a kam, z pohledu hráče na tahu. */
function previous(fen, x, o) {
  const [position, moves = ''] = fen.split(' | '), flip = position.split(' ')[1] === 'b' ? 56 : 0;
  moves.split(' ').filter(Boolean).forEach((m, k) => {
    x[o + 2 * k * 64 + (sq(m) ^ flip)] = 1;
    x[o + (2 * k + 1) * 64 + (sq(m.slice(2)) ^ flip)] = 1;
  });
}
let loading;
/** Stáhne model (jen poprvé, 4,8 MB) a spustí Stockfishe. Dá se zavolat dopředu. onnxruntime-web i jeho nastavení je společné se čtečkou. */
export const load = () => loading ||= (async () => {
  engines ||= Array.from({ length: ENGINES }, start);
  await import('../ctecka/ctecka.mjs');
  const ort = await import('../ctecka/ort.wasm.min.mjs');
  const session = await ort.InferenceSession.create(new URL('./tahy.onnx', import.meta.url).href, { executionProviders: ['wasm'] });
  return async (x, ratings, moves) => (await session.run({ planes: new ort.Tensor('float32', x, [ratings.length, 17, 8, 8]), rating: new ort.Tensor('float32', ratings, [ratings.length]), predchozi: new ort.Tensor('float32', moves, [ratings.length, 8, 8, 8]) })).logits.data;
})().catch(e => { loading = null; throw e; });

/* ---------- Stockfish: o kolik tah kazí pozici ---------- */
// Změřené nastavení: hloubka jako při učení (6 vyšla hůř), obvyklost^POWER · e^(−LOSS · ztráta šance na výhru)
const DEPTH = 4, POWER = .7, LOSS = 17;
// Vlastní motory, ne ChessEngine z engine.js: ten má jinou hloubku a rozbor celé partie by skládání zdržoval
const ENGINES = Math.max(1, Math.min(3, (globalThis.navigator?.hardwareConcurrency || 2) - 1));
let engines, broken = false;
function start() {
  const w = new Worker(new URL('../stockfish-19-lite-single.js', import.meta.url));
  let last = Promise.resolve(), dead;
  const failed = new Promise((_, reject) => { dead = reject; }); // chyba může přijít dřív než první dotaz
  failed.catch(() => {});
  w.onerror = () => dead(new Error('motor se nenačetl'));
  w.postMessage('uci'); w.postMessage('setoption name MultiPV value 256');
  const ask = fen => new Promise((resolve, reject) => {
    let moves = {};
    const timer = setTimeout(() => reject(new Error('motor neodpovídá')), 30000), end = f => v => { clearTimeout(timer); f(v); };
    failed.catch(end(reject));
    w.onmessage = e => {
      const line = String(e.data), m = line.match(/ multipv (\d+) score (cp|mate) (-?\d+) (\w+).* pv (\S+)/);
      if (m && !/bound/.test(m[4])) {
        if (m[1] === '1') moves = {}; // začíná další hloubka
        moves[m[5]] = m[2] === 'cp' ? +m[3] : (m[3] > 0 ? 10000 : -10000);
      }
      if (/^bestmove/.test(line)) end(resolve)(moves);
    };
    // ucinewgame: jinak ohodnocení závisí na pozicích rozebraných předtím a stejná partie by vyšla pokaždé jinak
    w.postMessage('ucinewgame'); w.postMessage('position fen ' + fen); w.postMessage('go depth ' + DEPTH);
  });
  return { ask: fen => (last = last.then(() => ask(fen))), stop: () => w.terminate() };
}
/** [fen] -> [{ tah UCI: centipěšce }], nebo null, když motor nejede: skládá se dál jen s modelem. */
async function stockfish(fens) {
  if (broken) return null;
  try { return await Promise.all(fens.map((f, i) => engines[i % engines.length].ask(f))); }
  catch (e) { broken = true; engines.forEach(w => w.stop()); return null; }
}

/* ---------- Skládání ---------- */
/**
 * Připraví skládání jedné partie. cells = pro každý půltah políčka z jednoho nebo obou partiářů:
 *   [{ texts (možná čtení [[text, logaritmus pravděpodobnosti]]) }], prázdné pole = nic přečteného.
 *   Místo texts může být raw = celý výstup čtečky pro políčko, 48×29 čísel.
 * options: { Chess, white, black (rating, nemusí být), shifts (kolem tahů od uživatele hledat posunuté řádky, jen pro jediný partiář),
 *   predict a evaluate (jen pro zkoušku mimo prohlížeč; bez evaluate se tam Stockfish nepoužije) }
 * Vrací compose(forced, budget) -> { sans: [SAN], unsure: [true = dát ke kontrole], done, state }; forced = { půltah: SAN } od uživatele.
 * state = ke každému půltahu [o kolik políček dál na papíře leží, od kterého půltahu to platí]; políčka podle něj srovná placed.
 * budget (ms, nemusí být): po téhle době vrátí jen hotový začátek a done = false, další volání naváže.
 * Volá se znovu po každé opravě, hotové výpočty si pamatuje. sans končí dřív, když partie skončila matem nebo patem.
 */
// Klíč je FEN a za ' | ' poslední 4 půltahy, nejnovější první
const positions = new Map(); // společné všem partiím: tatáž se v turnaji počítá na pozadí i po otevření; naposledy použité jsou na konci
const evals = new Map(); // ohodnocení od Stockfishe podle FEN: na předchozích tazích nezávisí
export function composer(cells, { Chess, white = 0, black = 0, shifts = false, predict, evaluate = predict ? null : stockfish } = {}) {
  const chance = c => { if (!c.raw) return listed(c.texts); const lp = logSoftmax(c.raw); return f => ctc(lp, f); };
  const read = cells.map(l => l.filter(c => c.raw || c.texts?.length).map(c => ({ chance: chance(c), seen: new Map() })));
  const decided = new Map();

  function fit(c, san) {
    if (!c.seen.has(san)) c.seen.set(san, Math.max(FLOOR, ...forms(san).map(f => { if (!c.seen.has('=' + f)) c.seen.set('=' + f, c.chance(f)); return c.seen.get('=' + f); })));
    return c.seen.get(san);
  }
  const position = fen => {
    const p = positions.get(fen) || { moves: new Chess(fen.split(' |')[0]).moves({ verbose: true }).map(m => ({ m, san: m.san })) };
    positions.delete(fen); positions.set(fen, p);
    if (positions.size > 5000) positions.delete(positions.keys().next().value); // nejdéle nepoužitou; právě počítané musí zůstat
    return p;
  };
  const after = (fen, x) => x.fen ||= (() => {
    const [f, moves = ''] = fen.split(' | '), g = new Chess(f);
    g.move(x.m);
    return g.fen() + ' | ' + [x.m.from + x.m.to, ...moves.split(' ').filter(Boolean)].slice(0, 4).join(' ');
  })();
  // pro každou pozici šance hráče na tahu po každém tahu { e2e4: 0 až 1 }, nebo undefined
  async function chances(list) {
    if (!evaluate) return [];
    const fens = list.map(f => f.split(' |')[0]), need = [...new Set(fens)].filter(f => !evals.has(f)), known = new Map(fens.map(f => [f, evals.get(f)]));
    const found = need.length ? await evaluate(need) : [];
    if (!found) return [];
    need.forEach((f, i) => {
      const c = {};
      for (const [m, cp] of Object.entries(found[i])) if (!m[4] || m[4] === 'q') c[m.slice(0, 4)] = 1 / (1 + Math.exp(-.00368 * cp));
      known.set(f, c); evals.set(f, c);
      if (evals.size > 5000) evals.delete(evals.keys().next().value);
    });
    return fens.map(f => known.get(f));
  }
  // doplní k tahům v pozicích logaritmus pravděpodobnosti, že by je člověk zahrál
  async function usual(fens) {
    const need = [...new Set(fens)].filter(f => !position(f).done && position(f).moves.length);
    if (!need.length) return;
    const x = new Float32Array(need.length * 17 * 64), ratings = new Float32Array(need.length), moves = new Float32Array(need.length * 8 * 64);
    need.forEach((f, n) => { planes(f, x, n * 17 * 64); previous(f, moves, n * 8 * 64); ratings[n] = +(f.split(' ')[1] === 'w' ? white : black) || 0; });
    const net = predict || await load(), [won, out] = await Promise.all([chances(need), net(x, ratings, moves)]); // motor počítá souběžně se sítí
    need.forEach((f, n) => {
      const flip = f.split(' ')[1] === 'b' ? 56 : 0, p = position(f), v = p.moves.map(({ m }) => out[n * 4096 + (sq(m.from) ^ flip) * 64 + (sq(m.to) ^ flip)]), c = won[n];
      if (c && p.moves.every(({ m }) => m.from + m.to in c)) {
        const best = Math.max(...Object.values(c));
        p.moves.forEach(({ m }, i) => { v[i] = POWER * v[i] - LOSS * (best - c[m.from + m.to]); });
      }
      const top = Math.max(...v), sum = v.reduce((s, y) => s + Math.exp(y - top), 0);
      p.moves.forEach((q, i) => { q.lp = Math.log(Math.exp(v[i] - top) / sum + 1e-9); });
      p.done = true;
    });
  }
  // políčko půltahu j při posunu off, který platí od půltahu from (při záporném posunu tahy těsně před from na papíře chybí)
  const cell = (j, off, from) => (j < from ? [] : read[j + off]) || [];
  // Jak na políčka od půltahu i do end sedí nejlepší možné pokračování: [součet, první tah]. Jen podle čtení, odhad obvyklých tahů by trval dlouho
  const ahead = new Map();
  async function follow(fen, i, end, off, from, forced) {
    const key = [fen, i, end, off, from, Array.from({ length: SHIFT.look }, (_, k) => forced[i + k] || '')].join();
    if (ahead.has(key)) return ahead.get(key);
    let paths = [{ fen, s: 0, first: null }];
    for (let j = i; j < end; j++) {
      const here = cell(j, off, from), moves = paths.flatMap(b => position(b.fen).moves.map(q => ({ b, q }))), given = moves.filter(x => x.q.san === forced[j]);
      const next = (given.length ? given : moves).map(({ b, q }) => ({ from: b.fen, q, s: b.s + (here.length ? here.reduce((s, c) => s + Math.max(SHIFT.floor, fit(c, q.san)), 0) : SHIFT.blank), first: b.first || q.san }));
      if (!next.length) break;
      paths = next.sort((a, b) => b.s - a.s).slice(0, 5);
      if (j + 1 < end) paths.forEach(d => { d.fen = after(d.from, d.q); });
    }
    const out = [paths[0].s, paths[0].first];
    ahead.set(key, out);
    return out;
  }
  // O kolik líp než dosavadní pořadí sedí nejlepší posun: [zisk, posun, od kterého půltahu, první tah bez posunu]
  async function gain(fen, i, off, from, forced) {
    const end = Math.min(cells.length - off, i + SHIFT.look);
    if (cells.length - off - i < 6) return [0];
    const [now, first] = await follow(fen, i, end, off, from, forced);
    if (now / (end - i) > SHIFT.poor) return [0];
    let best = [0];
    for (const d of SHIFT.by) {
      const f = d < 0 ? i - d : i, [s] = await follow(fen, i, end, off + d, f, forced);
      const g = s - now + SHIFT.each * (d < 0 ? -d : read.slice(i + off, i + off + d).filter(c => c.length).length);
      if (g > best[0]) best = [g, off + d, f, first];
    }
    return best;
  }
  // nejlepší tah v pozici podle čtení, obvyklosti a pokračování o AHEAD půltahů dál
  async function decide(fen, i, forced, off, from) {
    const end = Math.min(cells.length - off, i + 1 + AHEAD);
    const score = (q, j) => q.lp + cell(j, off, from).reduce((s, c) => s + fit(c, q.san), 0);
    let paths = [{ fen, s: 0, first: null }];
    for (let j = i; j < end; j++) {
      await usual(paths.map(b => b.fen));
      let next = [];
      // tah od uživatele je jistý: cesty, ve kterých nejde zahrát, se zahodí (když nejde v žádné, rozhoduje čtení)
      if (forced[j]) next = paths.flatMap(b => position(b.fen).moves.filter(q => q.san === forced[j]).map(q => ({ from: b.fen, q, s: b.s, first: b.first || q.san })));
      if (!next.length) for (const b of paths) {
        for (const q of position(b.fen).moves) next.push({ from: b.fen, q, s: b.s + score(q, j), first: b.first || q.san });
      }
      if (!next.length) break;
      next.sort((a, b) => b.s - a.s);
      paths = next.slice(0, j === i ? FIRST : WIDTH).filter(d => d.s >= next[0].s - GAP);
      if (paths.every(d => d.first === paths[0].first)) break; // rozhodnuto, pokračování už nic nezmění
      if (j + 1 < end) paths.forEach(d => { d.fen = after(d.from, d.q); });
    }
    if (!paths[0].first) return null;
    const sums = {};
    for (const d of paths) sums[d.first] = (sums[d.first] || 0) + Math.exp(d.s - paths[0].s);
    const [san] = Object.entries(sums).sort((a, b) => b[1] - a[1])[0];
    const moves = position(fen).moves, own = score(moves.find(q => q.san === san), i);
    return { san, unsure: 1 / moves.reduce((s, q) => s + Math.exp(score(q, i) - own), 0) < SURE };
  }

  let last = { forced: {}, hold: {}, sans: [], unsure: [], state: [] };
  return async function compose(given = {}, budget = Infinity) {
    const deadline = Date.now() + budget;
    let done = true;
    const forced = { ...given }, sans = [], unsure = [], state = [];
    // Tahy před první změněnou opravou zůstanou: uživatel opravoval v pozici, která po nich vznikla
    const edited = Math.min(...[...new Set([...Object.keys(forced), ...Object.keys(last.forced)])].filter(i => forced[i] !== last.forced[i]).map(Number));
    // Posun ale mohl začít i kousek před opravou, proto se hledá znovu odtud
    const kept = Math.min(last.sans.length, edited - (shifts ? SHIFT.look : 0));
    const hold = edited === Infinity ? last.hold : { ...Object.fromEntries(last.sans.slice(0, edited).map((san, i) => [i, san])), ...forced };
    const reach = Math.max(...Object.keys(forced).map(Number)) + SHIFT.reach; // bez oprav -Infinity
    let fen = new Chess().fen(), off = 0, from = 0;
    for (let i = 0; i < cells.length - off; i++) {
      if (i < kept) {
        sans.push(last.sans[i]); unsure.push(last.unsure[i]); state.push([off, from] = last.state[i]);
        fen = after(fen, position(fen).moves.find(q => q.san === last.sans[i]));
        continue;
      }
      let moved = false;
      if (shifts && i <= reach) {
        const g = await gain(fen, i, off, from, hold);
        if (g[0] >= SHIFT.gain) { // posun mohl začít až o tah dál: počkat, dokud zisk roste
          const q = position(fen).moves.find(q => q.san === g[3]), later = await gain(after(fen, q), i + 1, off, from, hold);
          if (later[0] <= g[0]) { [, off, from] = g; moved = true; }
        }
      }
      const key = [i, fen, off, from, Array.from({ length: AHEAD + 1 }, (_, k) => hold[i + k] || '')].join();
      if (!decided.has(key)) decided.set(key, await decide(fen, i, hold, off, from));
      const d = decided.get(key);
      if (!d) break;
      sans.push(d.san); unsure.push((d.unsure || moved) && forced[i] !== d.san); state.push([off, from]);
      fen = after(fen, position(fen).moves.find(q => q.san === d.san));
      if (Date.now() > deadline && i + 1 < cells.length - off) { done = false; break; }
    }
    last = { forced, hold, sans, unsure, state };
    return { sans, unsure, done, state };
  };
}

/* ---------- Napojení na kontrolu tahů (scoresheet-review.js) ---------- */
/** Jen pro zápis celý z vlastní čtečky: Claudovo čtení je přesnější a obvyklejší tah by ho kazil. */
export const usable = plies => plies.some(p => p.texts) && plies.every(p => (p.sheets || [p]).every(s => s.texts || !s.written));
/** Půltahy v pořadí, jak se hrálo: vynechaný tah dostane prázdné políčko (gap), přeskočený zápis vypadne. paper = pořadí políčka v plies. */
export const placed = (plies, state) => {
  const end = state.length ? state[state.length - 1] : [0, 0];
  return Array.from({ length: plies.length - end[0] }, (_, i) => {
    const [off, from] = state[i] || end, p = i >= from && plies[i + off];
    return { ...(p || { written: '', san: '', alternatives: [], confidence: 'low', gap: true }), move_number: (i >> 1) + 1, color: i % 2 ? 'b' : 'w', paper: p ? i + off : -1 };
  });
};
/** plies = půltahy s možnými čteními (texts), u dvou partiářů i se sheets; tah dočtený Claudem z výřezu je další čtení. */
export const cells = plies => plies.map(p => {
  const claude = p.claudeConfidence && p.san ? czech(p.san).replace(/[+#=]/g, '') : '';
  return (p.sheets || [p]).concat(claude ? { texts: [[claude, -.1], ['', p.claudeConfidence === 'high' ? -9 : -3]] } : []);
});
