'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const S = require('../web/scoresheet-core.js');
const T = require('../web/transcript.js');

// Morphy – vévoda Brunšvický a hrabě Isouard, Paříž 1858
const OPERA = 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#'.split(' ');

// Převod do české notace tak, jak by ji psal hráč rukou
function toCzech(san) {
  return san.replace(/[NBRQ]/g, c => ({ N: 'J', B: 'S', R: 'V', Q: 'D' })[c]).replace('O-O-O', '0-0-0');
}
function plies(written, sans) {
  return written.map((w, i) => ({ move_number: Math.floor(i / 2) + 1, color: i % 2 ? 'b' : 'w', written: w, san: sans ? sans[i] : '', alternatives: [], confidence: 'high' }));
}

test('normalizace zápisu', () => {
  assert.deepEqual(S.normalizeWritten('Jf3', 'czech'), ['Nf3']);
  assert.deepEqual(S.normalizeWritten('S:c4+', 'czech'), ['Bc4']);
  assert.deepEqual(S.normalizeWritten('e2-e4', 'czech'), ['e2e4']);
  assert.deepEqual(S.normalizeWritten('exd5', 'czech'), ['ed5']);
  assert.deepEqual(S.normalizeWritten('e8D', 'czech'), ['e8Q']);
  // hráč píše velkými písmeny; DXC4 může být dáma i pěšec
  assert.deepEqual(['VAE1', 'B8=D', 'D4', 'DXC4'].map(t => S.normalizeWritten(t, 'czech')), [['Rae1'], ['b8Q'], ['d4'], ['Qc4', 'dc4']]);
  // rozlišení až za polem
  assert.deepEqual(['Je2g', 'Ve8(c)'].map(t => S.normalizeWritten(t, 'czech')), [['Nge2'], ['Rce8']]);
  assert.deepEqual(S.normalizeWritten('e8=Q', 'english'), ['e8Q']);
  assert.deepEqual(S.normalizeWritten('0-0', 'czech'), ['O-O']);
  assert.deepEqual(S.normalizeWritten('O-O-O', null), ['O-O-O']);
  assert.deepEqual(S.normalizeWritten('Sf3', 'german'), ['Nf3']);
  assert.deepEqual(S.normalizeWritten('♘f3', 'czech'), ['Nf3']);
  assert.deepEqual(S.normalizeWritten('Крe2', 'russian'), ['Ke2']);
  assert.ok(S.normalizeWritten('Sf3', null).includes('Bf3'));
  assert.ok(S.normalizeWritten('Sf3', null).includes('Nf3'));
});

test('čistý český zápis projde celý a bez označení', () => {
  const r = S.reconcile(plies(OPERA.map(toCzech)), { Chess, lang: 'czech' });
  assert.equal(r.stoppedAt, -1);
  assert.deepEqual(r.plies.map(p => p.san), OPERA);
  assert.ok(r.gameOver);
});

test('rukopisné chyby se opraví podle pravidel', () => {
  const w = OPERA.map(toCzech);
  w[5] = '5g4';     // S jako 5
  w[6] = 'de';      // dxe5 zkráceně
  w[7] = 'S:f3';
  w[9] = 'de5';
  w[11] = 'Jf6';
  w[17] = '65';     // b5 jako 65
  w[22] = '000';    // dlouhá rošáda bez pomlček
  w[30] = 'Db8';
  const r = S.reconcile(plies(w), { Chess, lang: 'czech' });
  assert.equal(r.stoppedAt, -1);
  assert.deepEqual(r.plies.map(p => p.san), OPERA);
  assert.ok(r.plies[5].flagged, '5g4 má být označený jako nejistý');
  assert.ok(r.plies[17].flagged);
  assert.ok(!r.plies[0].flagged);
});

test('neznámý jazyk notace se pozná z legality', () => {
  const r = S.reconcile(plies(OPERA.map(toCzech)), { Chess });
  assert.deepEqual(r.plies.map(p => p.san), OPERA);
});

test('nejednoznačný tah figurou je označený', () => {
  const w = OPERA.map(toCzech);
  w[21] = 'Jd7'; // Jbd7 i Jfd7 jsou možné
  const r = S.reconcile(plies(w), { Chess, lang: 'czech' });
  assert.equal(r.stoppedAt, -1);
  assert.ok(r.plies[21].flagged);
  assert.ok(['Nbd7', 'Nfd7'].includes(r.plies[21].san));
  assert.ok(r.plies[21].options.some(o => o.san === 'Nbd7') && r.plies[21].options.some(o => o.san === 'Nfd7'));
});

test('Claudův odhad rozhodne nejednoznačnost', () => {
  const w = OPERA.map(toCzech);
  w[21] = 'Jd7';
  const r = S.reconcile(plies(w, OPERA), { Chess, lang: 'czech' });
  assert.equal(r.plies[21].san, 'Nbd7');
});

test('nesmyslný tah zastaví přepis a vynucená oprava pokračuje', () => {
  const w = OPERA.map(toCzech);
  w[12] = 'Kh8'; // bílý král na h8 nemůže
  const r = S.reconcile(plies(w), { Chess, lang: 'czech' });
  assert.equal(r.stoppedAt, 12);
  assert.deepEqual(r.plies.slice(0, 12).map(p => p.san), OPERA.slice(0, 12));
  assert.ok(r.plies[12].legal.includes('Qb3'));
  const r2 = S.reconcile(plies(w), { Chess, lang: 'czech', forced: { 12: 'Qb3' } });
  assert.equal(r2.stoppedAt, -1);
  assert.deepEqual(r2.plies.map(p => p.san), OPERA);
});

test('špatná ruční oprava zastaví přepis místo vymýšlení tahů', () => {
  // S Jfd7 zůstane jezdec na b8 a 12... Vd8 není možné
  const r = S.reconcile(plies(OPERA.map(toCzech)), { Chess, lang: 'czech', forced: { 21: 'Nfd7' } });
  assert.equal(r.plies[21].san, 'Nfd7');
  assert.equal(r.stoppedAt, 23);
});

test('přeskočený tah v partiáři se doplní jako prázdné místo', () => {
  const p = plies(OPERA.map(toCzech)).filter((x, i) => i !== 9);
  const ordered = S.orderPlies(p);
  assert.equal(ordered.length, OPERA.length);
  assert.ok(ordered[9].missing);
  const r = S.reconcile(ordered, { Chess, lang: 'czech' });
  assert.equal(r.stoppedAt, 9);
});

test('PGN', () => {
  const pgn = S.buildPgn({ white: 'Morphy, Paul', black: 'Duke Karl / Count Isouard', event: 'Paris', date: '2. 11. 1858', result: '1-0' }, OPERA);
  assert.match(pgn, /\[Date "1858\.11\.02"\]/);
  assert.match(pgn, /\[Result "1-0"\]/);
  assert.match(pgn, /17\. Rd8# 1-0\n$/);
  const g = new Chess();
  assert.ok(g.load_pgn(pgn));
  assert.equal(g.history().length, OPERA.length);
});

test('rychlost: 120 půltahů bez určeného jazyka', () => {
  const g = new Chess();
  const sans = [];
  // deterministická dlouhá partie: vždy první tah v abecedním pořadí, který nedává mat ani pat
  while (sans.length < 120 && !g.game_over()) {
    const m = g.moves().sort()[sans.length % 7] || g.moves()[0];
    g.move(m); sans.push(m);
  }
  const t = Date.now();
  const r = S.reconcile(plies(sans.map(toCzech)), { Chess });
  const ms = Date.now() - t;
  assert.deepEqual(r.plies.map(p => p.san), sans);
  assert.ok(ms < 5000, 'trvalo ' + ms + ' ms');
  console.log('120 půltahů:', ms, 'ms');
});

test('OCR: varianty typických záměn', () => {
  assert.equal(S.ocrVariants('√3')[0][0], 'J3');
  assert.equal(S.ocrVariants('S94')[0][0], 'Sg4');
  assert.ok(S.ocrVariants('ax&5').some(([v]) => v === 'axb5'));
});

test('OCR: chyby rozpoznávání se opraví podle pravidel', () => {
  const w = OPERA.map(toCzech);
  w[5] = 'S94'; w[17] = '65'; w[18] = 'Jx65'; w[19] = 'cx&5'; w[13] = 'De7\''; w[22] = '0-O-0';
  const p = plies(w).map(x => Object.assign(x, { ocr: true, confidence: 'low' }));
  const r = S.reconcile(p, { Chess, lang: 'czech' });
  assert.equal(r.stoppedAt, -1);
  assert.deepEqual(r.plies.map(x => x.san), OPERA);
  assert.ok(r.plies.filter(x => x.flagged).length <= 6, 'k ověření jen nejisté tahy');
});

test('dva listy na jedné fotce: oba hráči, pokračování, nebo jiná partie', () => {
  const ply = words => words.map((w, i) => ({ move_number: (i >> 1) + 1, color: i % 2 ? 'b' : 'w', written: w }));
  const texts = sheets => sheets.map(s => s.map(p => p.written).join(' '));
  const game = 'e4 e5 Jf3 Jc6 Sb5 a6 Sa4 Jf6 0-0 Se7 Ve1 b5 Sb3 d6 c3 0-0 h3 Jb8 d4 Jbd7'.split(' '), other = game.map((w, i) => (i % 3 ? 'h6' : w)), next = ['c4', 'c6'];
  assert.deepEqual(texts(S.photoSheets(ply(game), ply(other), 20)), [game.join(' '), other.join(' ')]); // i špatně čitelný druhý list
  const joined = S.photoSheets(ply(game), ply(next), 20);
  assert.deepEqual(texts(joined), [game.concat(next).join(' ')]);
  assert.deepEqual([joined[0][20].move_number, joined[0][21].color], [11, 'b']);
  assert.deepEqual(texts(S.photoSheets(ply(game.slice(0, 18)), ply(next), 20)), [game.slice(0, 18).join(' ')]); // první list není plný, pokračovat nemá co
});

test('nejistý tah z OCR rozhodne pokračování partie a je označený k ověření', () => {
  const plies = ['er', 'e5', 'Sc4'].map((w, i) => ({ move_number: Math.floor(i / 2) + 1, color: i % 2 ? 'b' : 'w', written: w, ocr: true }));
  const r = S.reconcile(plies, { Chess, lang: 'czech' });
  assert.equal(r.stoppedAt, -1);
  assert.match(r.plies[0].san, /^e[34]$/);
  assert.ok(r.plies[0].flagged);
  assert.equal(r.plies[2].san, 'Bc4');
});

test('OCR: mezi stejně přečtenými tahy vyhraje obvyklejší, prázdné políčko se doplní', () => {
  const mk = a => a.map((w, i) => ({ move_number: Math.floor(i / 2) + 1, color: i % 2 ? 'b' : 'w', written: w, ocr: !!w }));
  const r = S.reconcile(mk(['4', 'e5']), { Chess, lang: 'czech' });
  assert.match(r.plies[0].san, /^[cdef]4$/);
  assert.ok(r.plies[0].flagged);
  const b = S.reconcile(mk(['e4', '', 'Jf3', 'Jc6']), { Chess, lang: 'czech' });
  assert.equal(b.stoppedAt, -1);
  assert.ok(b.plies[1].flagged);
});

test('za koncem partie se výsledek ani podpis nečtou jako tahy', () => {
  const cells = list => list.map((w, i) => ({ move_number: Math.floor(i / 2) + 1, color: i % 2 ? 'b' : 'w', written: w }));
  const game = ['e4', 'e5', 'Jf3', 'Jc6', 'Sb5', 'a6', '', 'Jf6', '0-0', 'Se7'];
  const pad = n => Array(n).fill('');
  assert.equal(S.orderPlies(cells(game.concat(['1-0']))).length, 10);
  assert.equal(S.orderPlies(cells(game.concat(['0', '1']))).length, 10);
  assert.equal(S.orderPlies(cells(game.concat(pad(5), ['TheKe', 'H']))).length, 10);
  // díra uprostřed partie zůstane
  assert.equal(S.orderPlies(cells(game.concat(pad(6), game))).length, 26);
});

test('hlavička: datum s chybami OCR a výsledek zapsaný do políček tahů', () => {
  assert.equal(S.normDate('2926.77.28'), '2026.11.28');
  assert.equal(S.normDate('29.77.2026'), '2026.11.29');
  assert.equal(S.normDate('29.11.26'), '2026.11.29');
  assert.equal(S.normDate('13.12/26'), '2026.12.13');
  assert.equal(S.normDate('4'), '????.??.??');
  const cells = list => list.map((w, i) => ({ move_number: Math.floor(i / 2) + 1, color: i % 2 ? 'b' : 'w', written: w }));
  const game = ['e4', 'e5', 'Jf3', 'Jc6'];
  for (const [tail, r] of [[['7/2'], '1/2-1/2'], [['0:1'], '0-1'], [['0', '1'], '0-1'], [['1°', '0'], '1-0'], [[], undefined]]) {
    const info = {};
    S.orderPlies(cells(game.concat(tail)), info);
    assert.equal(info.result, r, tail.join(' '));
  }
});

test('přepis vlastním modelem: tvar ze zadání i s ozdobami okolo', () => {
  const t = T.parse('Tady je přepis:\n```\nBílý: Novák Jan?\nČerný: ???\nTurnaj:\nDatum: 2026.11.29\nVýsledek: 1-0\n1. e4 | e5\n2. Jf3?/Jf5 | ???\n**3.** Sb5 a6\n4. 0-0 |\n```');
  assert.deepEqual(t.headers, { white: 'Novák Jan', black: '', event: '', date: '2026.11.29', result: '1-0' });
  assert.deepEqual(t.plies.map(p => p.move_number + p.color + ' ' + p.written), ['1w e4', '1b e5', '2w Jf3', '3w Sb5', '3b a6', '4w 0-0']);
  assert.deepEqual([t.plies[2].alternatives, t.plies[2].confidence, t.plies[0].confidence], [['Jf5'], 'low', 'high']);
  assert.deepEqual(T.parse('Fotku nevidím.').plies, []);
  // remíza zapsaná do políčka tahu
  for (const cell of ['1/2-1/2 |', '1/2 | 1/2', '| 1/2 - 1/2']) {
    const info = {};
    assert.equal(S.orderPlies(T.parse('1. e4 | e5\n2. Jf3 | Jc6\n3. ' + cell).plies, info).length, 4);
    assert.equal(info.result, '1/2-1/2');
  }
  // otazník modelu: tah k ověření, na dvou listech jen když si není jistý ani jeden
  const flags = plies => S.reconcile(plies, { Chess, lang: 'czech' }).plies.map(p => p.flagged);
  const a = S.orderPlies(T.parse('1. e4 | e5\n2. Jf3? | Jc6').plies), sure = S.orderPlies(T.parse('1. e4 | e5\n2. Jf3 | Jc6').plies);
  assert.deepEqual(flags(a), [false, false, true, false]);
  assert.deepEqual(flags(S.mergeSheets(a, sure)), [false, false, false, false]);
  assert.deepEqual(flags(S.mergeSheets(a, a)), [false, false, true, false]);
  // přepis od Sonnetu: přesně přečtený tah nepřebije obvyklejší (OCR čte a6 často z d6)
  const ruy = S.orderPlies(T.parse('1. e4 | e5\n2. Jf3 | Jc6\n3. Sb5 | a6').plies).map(p => Object.assign(p, { trusted: true }));
  assert.equal(S.reconcile(ruy, { Chess, lang: 'czech' }).plies[5].san, 'a6');
  // časy z hodin u tahů
  assert.deepEqual(T.parse('1. d4 1:30 | Jf6 (1:29)\n2. c4? 0:05/c5 0:05 | 0-0 1:02:33\n3. e4 1:32 d6 1:31').plies.map(p => p.written), ['d4', 'Jf6', 'c4', '0-0', 'e4', 'd6']);
  const r = S.reconcile(S.orderPlies(T.parse(toCzech(OPERA.reduce((s, m, i) => s + (i % 2 ? ' | ' + m : '\n' + (i / 2 + 1) + '. ' + m), ''))).plies), { Chess, lang: 'czech' });
  assert.deepEqual(r.plies.map(p => p.san), OPERA);
});

test('dva partiáře téže partie: čtení se doplní a shoda rozhodne', () => {
  const cells = list => S.orderPlies(list.map((w, i) => ({ move_number: Math.floor(i / 2) + 1, color: i % 2 ? 'b' : 'w', written: w, ocr: true })));
  const a = cells(['e4', 'e5', 'Jf3', '', 'Sc4', 'Sc5', 'c3', 'Jt6']);
  const b = cells(['e4', 'e5', 'Jf3', 'Jc6', 'Sc4', 'Sc5', 'c3', 'Jf6']);
  const merged = S.mergeSheets(a, b);
  assert.equal(merged[3].written, 'Jc6');
  assert.deepEqual(merged[7].also, ['Jf6']);
  const r = S.reconcile(merged, { Chess, lang: 'czech' });
  assert.deepEqual(r.plies.map(p => p.san), ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6']);
  assert.ok(!r.plies[7].flagged);
});

test('čtečka: rozhodnou i další možná čtení a vymyšlené tahy za koncem se vynechají', async () => {
  const cell = (i, texts) => ({ move_number: (i >> 1) + 1, color: i % 2 ? 'b' : 'w', written: texts[0][0], ocr: true, texts, confidence_value: Math.exp(texts[0][1]), unsure: texts[0][1] < Math.log(0.9) });
  const sure = (list, from = 0) => list.map((t, i) => cell(i + from, [[t, -0.01]]));
  // Jf4 zahrát nejde; podobnější e4 ani f4 čtečka nenabízí, Vg1 ano
  const list = S.orderPlies([...sure(['e4', 'e5', 'Jf3', 'Jc6']), cell(4, [['Jf4', -0.5], ['Vg1', -1]]), ...sure(['Jf6'], 5), cell(8, [['h6', -0.7]])]);
  assert.equal(list.length, 6);
  const r = S.reconcile(list, { Chess, lang: 'czech' }).plies;
  assert.deepEqual(r.map(p => p.san), ['e4', 'e5', 'Nf3', 'Nc6', 'Rg1', 'Nf6']);
  assert.deepEqual(r.map(p => p.flagged), [false, false, false, false, false, false]);
  // dvě čtení, která jdou obě zahrát, jsou ke kontrole; druhý partiář rozhodne
  const doubt = S.orderPlies([cell(0, [['d4', -0.6], ['e4', -0.8]])]), other = S.orderPlies(sure(['e4']));
  assert.ok(S.reconcile(doubt, { Chess, lang: 'czech' }).plies[0].flagged);
  const both = S.reconcile(S.mergeSheets(doubt, other), { Chess, lang: 'czech' }).plies[0];
  assert.equal(both.san, 'e4');
  assert.ok(!both.flagged);

  // výstup sítě: 48 kroků po 29 znacích (0 = nic); „d4“ a méně pravděpodobné „d6“
  globalThis.self = globalThis;
  const { texts, decode } = await import('../web/ctecka/ctecka.mjs'), chars = ' KDVSJNBRQabcdefgh12345678x0-', out = new Float32Array(48 * 29).fill(-20);
  for (let t = 0; t < 48; t++) out[t * 29] = 0;
  const put = (t, c, v) => { out[t * 29 + chars.indexOf(c)] = v; };
  put(10, 'd', 5); put(20, '4', 3); put(20, '6', 2);
  assert.deepEqual(texts(out, 0).slice(0, 2).map(x => x[0]), ['d4', 'd6']);
  assert.ok(Math.abs(Math.exp(texts(out, 0)[0][1]) - decode(out, 0)[1]) < 0.01);
});

test('turnaj z vlastní čtečky: listy se spojí i při horším čtení a druhý list z fotky jde s prvním', () => {
  const T = require('../web/tournament.js');
  const files = 'abcdefgh', mix = (i, n) => Math.floor(Math.abs(Math.sin(i * 12.9 + n * 78.2)) * 43758) % 64, game = (n, wrong, texts) => ({ headers: {}, game: null, plies: Array.from({ length: 40 }, (_, i) => {
    const k = mix(i, n), written = 'J' + files[(k + (i % 5 < wrong ? 3 : 0)) % 8] + ((k >> 3) + 1);
    return { move_number: (i >> 1) + 1, color: i % 2 ? 'b' : 'w', written, texts: texts && [[written, -0.1]] };
  }) });
  const at = (r, photo, g) => Object.assign(r, { photo, game: g == null ? null : g });
  // b má stejně jen asi třetinu tahů: pod prahem Clauda, nad prahem čtečky
  const a = game(1, 0, true), b = game(1, 3, true), c = game(5, 0, true);
  b.plies[3].written = b.plies[4].written = b.plies[33].written = b.plies[34].written = 'Jh8';
  assert.deepEqual(T.group([at(a, 1), at(b, 2), at(c, 3)], 0), [0, 0, 1]);
  const plain = r => Object.assign({}, r, { plies: r.plies.map(p => Object.assign({}, p, { texts: undefined })) });
  assert.deepEqual(T.group([plain(a), plain(b), plain(c)], 0), [0, 1, 2]);
  // bez jmen: vybraná partie platí i pro druhý list z téže fotky, jiná partie na fotce zůstane na uživateli
  const games = [{ white: 'A, B', black: 'C, D' }, { white: 'E, F', black: 'G, H' }];
  assert.deepEqual(T.assign(games, [at(a, 1, 1), at(b, 1)]), [1, 1]);
  assert.deepEqual(T.assign(games, [at(a, 1, 1), at(c, 1)]), [1, null]);
});

test('druhá kontrola: na papíře je jiný tah, který jde zahrát i se zbytkem partie', () => {
  const plies = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'].map((san, i) => ({ san, written: ['e4', 'e5', 'Jf3', 'Jc6', 'Sb5', 'Jf6'][i], also: i === 5 ? ['Jh6'] : [] }));
  assert.deepEqual(S.secondLook(plies, {}, { Chess, lang: 'czech' }), { 4: { paper: 'Bb5' } });
});

test('tah, který na papíře chybí nebo přebývá, nerozhodí zbytek partie', () => {
  const opt = { Chess, lang: 'czech' }, written = OPERA.map(toCzech);
  const read = list => S.orderPlies(list.map((w, i) => ({ move_number: (i >> 1) + 1, color: i % 2 ? 'b' : 'w', written: w, ocr: true, trusted: true })));
  const without = i => written.filter((_, k) => k !== i);
  // jediný list, chybí tah bílého nebo černého: prázdné políčko a za ním všechno na svém místě
  for (const i of [9, 20]) {
    const plies = S.fillGaps(read(without(i)), opt), at = plies.findIndex(p => p.gap);
    assert.equal(plies.length, OPERA.length);
    assert.equal(at, i);
    assert.deepEqual(plies.slice(i + 2).map(p => [p.written, p.from]), written.slice(i + 2).map((w, k) => [w, i + 1 + k]));
    const r = S.reconcile(plies, { ...opt, forced: { [at]: OPERA[at] } });
    assert.deepEqual(r.plies.map(p => p.san), OPERA);
  }
  // celý zápis zůstane, jak je, a u slabšího OCR se mezery nehledají
  assert.ok(!S.fillGaps(read(written), opt).some(p => p.gap));
  assert.ok(!S.fillGaps(read(without(9)).map(p => ({ ...p, trusted: false })), opt).some(p => p.gap));
  // řádek navíc (hráč zapsal dva tahy podruhé), i čitelný, se vynechá; dobrý list se neposune
  const extra = read([...written.slice(0, 14), 'Db3', 'De7', ...written.slice(14)]);
  for (const pair of [[extra, read(written)], [read(written), extra]]) {
    assert.deepEqual(S.reconcile(S.mergeSheets(...pair, opt), opt).plies.map(p => p.san), OPERA);
  }
  // hráč se srovnal: řádek vynechaný ve 4. tahu a jiný navíc v 11. tahu
  const back = read([...written.slice(0, 6), ...written.slice(8, 20), 'Jxb5', 'cxb5', ...written.slice(20)]);
  assert.deepEqual(S.reconcile(S.mergeSheets(back, read(written), opt), opt).plies.map(p => p.san), OPERA);
});

test('dva partiáře: vynechaný tah posune zbytek listu, jisté čtení má přednost, slovo není tah', () => {
  const read = text => S.orderPlies(T.parse(text).plies).map(p => Object.assign(p, { trusted: true }));
  const rows = list => list.reduce((s, m, i) => s + (i % 2 ? ' | ' + m : '\n' + (i / 2 + 1) + '. ' + m), '');
  const written = OPERA.map(toCzech), without = (i, n) => written.filter((_, k) => k < i || k >= i + n);
  const { different } = require('../web/tournament.js');
  // celý tah, tah jen jednoho hráče i dva vynechané tahy; na prvním i druhém listu
  for (const short of [without(7, 2), without(8, 2), without(9, 1), without(20, 2).filter((_, k) => k !== 7 && k !== 8)]) {
    const full = read(rows(written)), other = read(rows(short));
    for (const pair of [[full, other], [other, full]]) {
      const r = S.reconcile(S.mergeSheets(...pair), { Chess, lang: 'czech' });
      assert.deepEqual(r.plies.map(p => p.san), OPERA);
      assert.equal(different(...pair), false);
    }
  }
  // nečitelný řádek navíc na hůř čitelném listu se vynechá, čitelný se bere jako tah, který druhý hráč zapomněl
  const extra = (w, b) => read(rows([...written.slice(0, 14), w, b, ...written.slice(14)])), clean = read(rows(written));
  for (const pair of [[extra('Vf1?', 'De7?'), clean], [clean, extra('Vf1?', 'De7?')]]) {
    assert.deepEqual(S.reconcile(S.mergeSheets(...pair), { Chess, lang: 'czech' }).plies.map(p => p.san), OPERA);
  }
  assert.ok(S.alignSheets(extra('Vf1', 'De7'), clean)[1][14].missing);
  // stejně dlouhé zápisy se neposouvají
  const same = read(rows(written));
  assert.deepEqual(S.alignSheets(same, same), [same, same]);
  // jeden list váhá mezi Db6 a Sd6, druhý má jistě Db6
  const caro = '1. e4 | c6\n2. d4 | d5\n3. Jc3 | dxe4\n4. Jxe4 | Jf6\n5. Jxf6+ | exf6\n6. Sf4 | ';
  const sure = read(caro + 'Db6'), unsure = read(caro + 'Db6?/Sd6');
  for (const pair of [[sure, unsure], [unsure, sure]]) assert.equal(S.reconcile(S.mergeSheets(...pair), { Chess, lang: 'czech' }).plies[11].san, 'Qb6');
  assert.deepEqual(T.parse('1. e4 | cxd\n2. vzdal? | ???').plies.map(p => p.written), ['e4', 'cxd']);
  // vlastní čtečka: neshodné listy platí oba; jen když by srovnání podle nečitelného listu posunulo ten jistý, platí sám jistý
  const own = (list, doubt) => S.orderPlies(list.map((w, i) => ({ move_number: (i >> 1) + 1, color: i % 2 ? 'b' : 'w', written: w, texts: [[w, 0]], unsure: doubt(i) })));
  const good = own(written.map((m, i) => (i === 1 ? 'Vh1' : m)), i => i === 1), bad = own(written.map((m, i) => (i >= 8 && i < 14 ? written[i - 2] : 'a6')), () => true), opt = { Chess, lang: 'czech' };
  for (const pair of [[good, bad], [bad, good]]) assert.equal(S.mergeSheets(...pair, opt), good);
  assert.ok(S.mergeSheets(good, own(written.map((m, i) => (i % 3 ? 'a6' : m)), () => true), opt).some(p => p.sheets));
  // jistý list vynechal tah a posun mu pomůže: platí oba, vynechaný tah se vezme z druhého
  const short = own(without(9, 1), () => false), part = own(written.map((m, i) => (i >= 6 && i < 15 ? m : '')), () => true);
  for (const pair of [[short, part], [part, short]]) assert.equal(S.mergeSheets(...pair, opt).length, written.length);
});

test('tabulka na fotce: políčko tahu se najde i nakřivo, s vynechanými čarami a zakrytým rohem', () => {
  const G = require('../web/sheet-grid.js'), w = 1050, h = 1400, tilt = 0.03;
  const draw = () => {
    const g = new Uint8Array(w * h).fill(200), dot = (x, y) => { const i = Math.round(y + x * tilt) * w + Math.round(x - y * tilt); g[i] = g[i + 1] = g[i + w] = 60; };
    const xs = [0, 50, 160, 270, 320, 430, 540, 590, 700, 810].map(x => x + 130);
    xs.forEach(x => { for (let y = 450; y <= 450 + 21 * 38; y++) dot(x, y); });
    for (let r = 0; r <= 21; r++) for (let x = xs[0]; x <= xs[9]; x++) if (r !== 7 || x > 500) dot(x, 450 + r * 38);
    for (const y of [380, 402]) for (let x = 130; x <= 940; x++) dot(x, y); // políčka hlavičky nad tabulkou
    return g;
  };
  const g = draw();
  for (let y = 1050; y < h; y++) for (let x = 650; x < w; x++) g[y * w + x] = 210; // papírek přes podpisy
  const grid = G.find(g, w, h);
  assert.deepEqual([grid.rows, grid.blocks.length], [20, 3]);
  // střed řádku tahu 1, 7, 20, 33 a 45: nadpis je řádek 0
  for (const [n, block, row] of [[1, 0, 1], [7, 0, 7], [20, 0, 20], [33, 1, 13], [45, 2, 5]]) {
    const c = G.cell(grid, n, 'b'), x = 130 + block * 270 + 135, y = 450 + (row + 0.5) * 38;
    assert.ok(Math.abs(c.y - (y + x * tilt)) < 8 && Math.abs(c.x - (x - y * tilt)) < 8, n + ': ' + c.x + ', ' + c.y);
    assert.ok(Math.abs(c.from - 160) < 8 && Math.abs(c.to - 270) < 8);
  }
  assert.equal(G.cell(grid, 61, 'w'), null);
  // tmavá látka vlevo s falešnými čarami není první sloupec: první blok zůstane na papíře
  const cloth = new Uint8Array(w * h).fill(90), dot = (x, y) => { cloth[y * w + x] = cloth[y * w + x + 1] = 20; };
  for (let y = 0; y < h; y++) for (let x = 270; x < w; x++) cloth[y * w + x] = 200;
  for (const x of [35, 80, 180, 280, 325, 425, 525, 570, 670, 770, 815, 915, 1015]) for (let y = 450; y <= 450 + 21 * 38; y++) dot(x, y);
  for (let r = 0; r <= 21; r++) for (let x = r % 4 ? 280 : 35; x <= 1015; x++) dot(x, 450 + r * 38), dot(x, 451 + r * 38);
  const beside = G.find(cloth, w, h);
  assert.equal(beside.blocks.length, 3);
  assert.ok(Math.abs(beside.blocks[0].x0 - 280) < 8, 'první blok od ' + beside.blocks[0].x0);
  assert.equal(G.find(new Uint8Array(w * h).fill(200), w, h), null);
});

test('návrhy pro ruční opravu: i u prázdného políčka jsou obvyklé tahy první', () => {
  const plies = ['e4', ''].map((w, i) => ({ move_number: 1, color: i ? 'b' : 'w', written: w, ocr: true }));
  const r = S.reconcile(plies, { Chess, lang: 'czech' });
  assert.equal(r.plies[1].ranked.length, 20);
  assert.ok(r.plies[1].ranked.slice(0, 6).some(s => ['e5', 'c5', 'e6', 'c6', 'd5', 'd6', 'Nf6', 'Nc6'].includes(s)), r.plies[1].ranked.join(' '));
  assert.ok(r.plies[1].ranked.indexOf('a5') > 9);
});

test('šachový motor: tah, který ztrácí, má menší váhu', () => {
  // prázdné políčko 2. tahu bílého: motor dává 300 centipěšců navíc jen tahu Dh5
  const plies = ['e4', 'e5', ''].map((w, i) => ({ move_number: Math.floor(i / 2) + 1, color: i % 2 ? 'b' : 'w', written: w, ocr: true }));
  const g = new Chess(); g.move('e4'); g.move('e5');
  const base = S.reconcile(plies, { Chess, lang: 'czech' }).plies[2].ranked;
  const evals = { [S.fenKey(g.fen())]: Object.fromEntries(g.moves({ verbose: true }).map(m => [m.from + m.to, m.san === 'Qh5' ? 0 : -300])) };
  const withEngine = S.reconcile(plies, { Chess, lang: 'czech', evals }).plies[2].ranked;
  assert.ok(withEngine.indexOf('Qh5') < base.indexOf('Qh5'), base.indexOf('Qh5') + ' -> ' + withEngine.indexOf('Qh5'));
  assert.equal(withEngine[0], 'Qh5');
});

test('šachový motor: tah, který text i motor jasně preferují, není potřeba ověřovat', () => {
  // „d9“ sedí nejlíp na d4, o něco hůř na a4; motor: a4 ztrácí 300 centipěšců
  const plies = ['e4', 'e5', 'd9'].map((w, i) => ({ move_number: Math.floor(i / 2) + 1, color: i % 2 ? 'b' : 'w', written: w, ocr: true }));
  assert.equal(S.reconcile(plies, { Chess, lang: 'czech' }).plies[2].flagged, true);
  const g = new Chess(); g.move('e4'); g.move('e5');
  const evals = { [S.fenKey(g.fen())]: Object.fromEntries(g.moves({ verbose: true }).map(m => [m.from + m.to, m.san === 'a4' ? -300 : 0])) };
  const p = S.reconcile(plies, { Chess, lang: 'czech', evals }).plies[2];
  assert.equal(p.san, 'd4');
  assert.equal(p.flagged, false);
});

test('výsledek: useknutá remíza z OCR', () => {
  for (const r of ['1/2-', '1/2-112', '½-½', '1/2']) assert.equal(S.normResult(r), '1/2-1/2', r);
  assert.equal(S.normResult('1/23'), '*');
});

/* ---------- Turnaj ---------- */
const Tour = require('../web/tournament.js');
const DRAW = [['Máslo, Daniel', 'Jansa, Vlastimil'], ['Wichs, Jakub', 'Řeháček, Oldřich'], ['Tureček, Václav', 'Řeháček, Jan'], ['Řeháček, Jan   ml.', 'Novák, David'], ['Bartos, Jan', 'Kubat, Miroslav']]
  .map(([w, b], i) => `[Event "Rapid "]\r\n[Site ""]\r\n[Round "1.${i + 1}"]\r\n[White "${w}"]\r\n[Black "${b}"]\r\n[Result "*"]\r\n[WhiteFideId "57${i}"]\r\n[ECO "A00"]\r\n[PlyCount "0"]\r\n\r\n*\r\n`).join('\r\n');
// čtení partiáře: tahy první nebo jiné partie
const sheetRead = (white, black, moves = OPERA) => ({ headers: { white, black }, plies: moves.map(w => ({ written: w })), game: null });

test('turnaj: rozlosování z losovacího programu, i ve Windows-1250', () => {
  const g = Tour.parse(DRAW);
  assert.equal(g.length, 5);
  assert.deepEqual([g[3].white, g[3].black, g[3].round, g[3].result], ['Řeháček, Jan   ml.', 'Novák, David', '1.4', '*']);
  assert.equal(Tour.decode(new Uint8Array([0xD8, 0x65, 0x68, 0xE1, 0xE8])), 'Řeháč');
  assert.equal(Tour.decode(new TextEncoder().encode('Řeháč')), 'Řeháč');
});

test('turnaj: partiář se přiřadí podle dvojice jmen, nejistý zůstane na člověku', () => {
  const g = Tour.parse(DRAW), other = OPERA.map(m => m + 'x'), third = OPERA.map(m => 'y' + m);
  const one = (w, b, m) => Tour.assign(g, [sheetRead(w, b, m)])[0];
  assert.equal(one('Řeháček Jan', 'Novák'), 3); // dva Janové Řeháčkové: rozhodne soupeř
  assert.equal(one('Tureček', 'Řeháček Jan'), 2);
  assert.equal(one('MASLO', 'JANZA V.'), 0);
  assert.equal(one('DAMPE', 'KODÁT'), null);
  assert.equal(one('', ''), null);
  // nečitelná jména: stejné tahy jako jiný partiář téže partie
  assert.deepEqual(Tour.assign(g, [sheetRead('DAMPE', 'KODÁT'), sheetRead('Máslo', 'Jansa', other), sheetRead('Bartoš Jan', 'Kubát? Miroslav')]), [4, 0, 4]);
  // na každém listu je čitelné jen jedno jméno
  assert.deepEqual(Tour.assign(g, [sheetRead('Wichs', 'xx'), sheetRead('qq', 'Řeháček O')]), [1, 1]);
  // třetí partiář k partii se sám nepřidá, ruční volba platí
  assert.deepEqual(Tour.assign(g, [sheetRead('Máslo', 'Jansa'), sheetRead('Máslo', 'Jansa'), sheetRead('Máslo', 'Jansa')]), [0, 0, null]);
  assert.deepEqual(Tour.assign(g, [Object.assign(sheetRead('Máslo', 'Jansa', third), { game: 1 })]), [1]);
  assert.deepEqual(Tour.assign(g, [Object.assign(sheetRead('Máslo', 'Jansa'), { game: -1 }), sheetRead('?', '?')]), [-1, null]);
});

test('turnaj: tahy se doplní, hlavička a ostatní partie zůstanou', () => {
  const g = Tour.parse(DRAW);
  const out = Tour.parse(Tour.build(g, { 1: { sans: ['e4', 'e5', 'Nf3'], comments: { 2: 'nejisté čtení: 7f3' }, tail: 'dál {ne}', result: '1:0' } }));
  assert.equal(out.length, 5);
  [0, 2, 3, 4].forEach(i => assert.equal(out[i].raw, g[i].raw));
  assert.ok(out[1].raw.includes('[White "Wichs, Jakub"]') && out[1].raw.includes('[WhiteFideId "571"]') && out[1].raw.includes('[PlyCount "3"]') && !out[1].raw.includes('ECO'));
  assert.ok(out[1].raw.endsWith('\n\n1. e4 e5 2. Nf3 {nejisté čtení: 7f3} {dál ne} 1-0'));
  assert.equal(out[1].result, '1-0');
  // nepřečtený výsledek nepřepíše ten z PGN
  g[0].result = '0-1';
  assert.ok(Tour.build(g, { 0: { sans: ['e4'], result: '' } }).includes('1. e4 0-1'));
});

test('turnaj bez rozlosování: partiáře téže partie k sobě, ostatní zvlášť', () => {
  const read = (photo, moves, game = null) => Object.assign(sheetRead('', '', moves), { photo, game });
  const other = OPERA.map(m => m + 'x'), opening = OPERA.map((m, i) => (i < OPERA.length / 2 ? m : 'y' + m));
  assert.deepEqual(Tour.group([read(1, OPERA), read(2, other), read(3, OPERA)], 0), [0, 1, 0]);
  assert.deepEqual(Tour.group([read(1, OPERA), read(2, opening)], 0), [0, 1]); // jen stejné zahájení
  assert.deepEqual(Tour.group([read(1, OPERA.slice(0, 8)), read(1, OPERA.slice(0, 8)), read(2, OPERA.slice(0, 8))], 0), [0, 0, 1]); // krátká partie: rozhodne fotka
  assert.deepEqual(Tour.group([read(1, OPERA), read(1, other)], 0), [0, 1]); // na fotce dvě různé partie
  assert.deepEqual(Tour.group([read(1, OPERA, 4), read(1, OPERA, 4), read(1, OPERA), read(2, OPERA, -1)], 7), [4, 4, 7, -1]); // třetí se nepřidá, ruční volba platí
});

// Dlouhá partie z náhodných tahů (pokaždé stejná): 60 řádků na prvním listu, zbytek na dalším
const longGame = plies => {
  const g = new Chess();
  for (let seed = 7; g.history().length < plies;) { seed = (seed * 1103515245 + 12345) % 2147483648; const m = g.moves(); g.move(m[(seed >> 8) % m.length]); if (g.game_over()) g.undo(); }
  return g.history();
};
const paper = moves => S.orderPlies(moves.map((written, i) => ({ move_number: (i >> 1) + 1, color: i % 2 ? 'b' : 'w', written })), {}).map((p, i) => Object.assign(p, { at: i, trusted: true }));

test('notace se pozná u každého listu zvlášť a převede na česká písmena', () => {
  const letters = { english: 'QRBNK', czech: 'DVSJK', german: 'DTLSK', polish: 'HWGSK', russian: ['Ф', 'Л', 'С', 'К', 'Кр'], latin: ['F', 'L', 'C', 'K', 'Kp'] };
  const write = (moves, l) => moves.map(m => m.replace(/[QRBNK]/g, c => letters[l]['QRBNK'.indexOf(c)]).replace(/O/g, '0'));
  const czech = write(OPERA, 'czech');
  for (const l in letters) for (const lang of ['czech', 'english', 'unknown']) {
    const r = S.asCzech(paper(write(OPERA, l)), { Chess, lang });
    assert.equal(r.lang, l === 'latin' ? 'russian' : l, l + ', zvoleno ' + lang);
    assert.deepEqual(r.plies.map(p => p.written), czech);
  }
  // proměna, druhé možné čtení, sloupce psané azbukou; velké B může být i sloupec
  const ply = S.toCzech([{ written: 'e8=D+', alternatives: ['Sf3'] }, { written: 'Sf3' }], 'german');
  assert.deepEqual([ply[0].written, ply[0].alternatives, ply[1].written], ['e8=D+', ['Jf3'], 'Jf3']);
  assert.equal(S.toCzech([{ written: 'Кс3' }], 'russian')[0].written, 'Jc3');
  assert.deepEqual(S.toCzech([{ written: 'B4' }], 'english')[0].alternatives, ['B4']);
  // málo tahů nebo prázdný list: platí zvolená notace
  assert.equal(S.asCzech(paper(['e4', 'e5', 'Sf3']), { Chess, lang: 'czech' }).lang, 'czech');
  assert.equal(S.asCzech([], { Chess, lang: 'german' }).lang, 'german');
  assert.equal(S.notationNote(['czech', 'russian']), '2. partiář je psaný azbukou, písmena figur jsou převedená do češtiny');
  assert.equal(S.notationNote(['czech', null]), '');
});

test('turnaj: pokračování na dalším listu se pozná a připojí, u každého hráče od jeho tahu', () => {
  const moves = longGame(140), first = moves.slice(0, 120), late = moves.filter((_, i) => i !== 50 && i !== 51); // druhý hráč vynechal řádek
  assert.ok(!Tour.isNext(paper(first), Chess) && !Tour.isNext(paper(OPERA.slice(0, 4)), Chess) && !Tour.isNext([], Chess));
  assert.ok(Tour.isNext(paper(moves.slice(120)), Chess) && Tour.isNext(paper(late.slice(120)), Chess));
  // skutečný list 2.07 z vlastní čtečky: tahy se podobají na c4 g5 Dc2 c5, přesně ale sedí jen dva
  assert.ok(Tour.isNext(paper(['Vc4', 'Kg5', 'Vc4', 'Jc5', 'Vfc3', 'Vf6', 'f3', 'Kg8', 'e0', 'f4']), Chess));
  const a = Tour.join(paper(first), 60, paper(moves.slice(120))), b = Tour.join(paper(late.slice(0, 120)), 60, paper(late.slice(120)));
  assert.deepEqual([a.length, a[120].part, a[120].at, a[120].move_number, a[119].part], [140, 1, 0, 61, 0]);
  const [x, y] = S.alignSheets(a, b, { Chess });
  assert.deepEqual([x.findIndex(p => p.part === 1), y.findIndex(p => p.part === 1)], [120, 122]); // přechod je u každého jinde
  assert.deepEqual(S.reconcile(S.mergeSheets(a, b, { Chess }), { Chess }).plies.map(p => p.san), moves);
  // hlavní stránka: dvě fotky jsou buď od obou hráčů, nebo první list a pokračování v jakémkoli pořadí
  assert.equal(Tour.nextOf(paper(first), paper(late.slice(0, 120)), Chess), null);
  assert.deepEqual(Tour.nextOf(paper(first), paper(moves.slice(120)), Chess), [0, 1]);
  assert.deepEqual(Tour.nextOf(paper(moves.slice(120)), paper(first), Chess), [1, 0]);
  // poslední řádek prvního listu nečitelný: pokračování se neposune; nedopsaný list: naváže se hned
  assert.equal(Tour.join(paper(first.slice(0, 118)), 60, paper(moves.slice(120))).findIndex(p => p.part), 120);
  assert.equal(Tour.join(paper(first.slice(0, 99)), 60, paper(moves.slice(100))).findIndex(p => p.part), 100);
});

test('vymyšlené tahy daleko za koncem zápisu se odříznou, jisté zůstanou', () => {
  const cell = (n, unsure) => ({ move_number: n, color: 'w', written: 'g5', texts: [], unsure });
  const sheet = (from, unsure) => [1, 2, 3].map(n => cell(n, true)).concat([0, 1, 2, 3, 4].map(i => cell(from + i, unsure)));
  assert.deepEqual([S.orderPlies(sheet(52, true), {}).length, S.orderPlies(sheet(6, true), {}).length, S.orderPlies(sheet(52, false), {}).length], [5, 19, 111]);
});

test('turnaj: pokračování patří k partii z předchozí fotky, jinak vybere člověk', () => {
  const long = i => OPERA.concat(OPERA).map(m => i + m), read = (photo, moves, next, game = null) => Object.assign(sheetRead('', '', moves), { photo, next, game });
  const more = photo => read(photo, ['Kg1', 'Kg8'], true);
  assert.deepEqual(Tour.group([read(1, long(1)), read(1, long(1)), more(2), more(2), read(3, long(3)), more(4)], 0), [0, 0, 0, 0, 1, 1]);
  assert.deepEqual(Tour.group([read(1, long(1)), read(2, OPERA), more(3)], 0), [0, 1, 0]); // předchozí partie je krátká, dlouhá je jediná
  assert.deepEqual(Tour.group([read(1, long(1)), read(2, long(2)), read(3, OPERA), more(4)], 0), [0, 1, 2, null]);
  assert.deepEqual(Tour.group([read(1, long(1)), more(2), more(3)], 0), [0, 0, null]); // jeden hráč, dvě pokračování
  const g = Tour.parse(DRAW);
  assert.deepEqual(Tour.assign(g, [sheetRead('Máslo', 'Jansa', long(1)), sheetRead('Wichs', 'Řeháček O', long(2)), Object.assign(sheetRead('Máslo', 'Jansa', ['Kg1', 'Kg8']), { next: true })]), [0, 1, 0]); // jména mají přednost
  // který list komu: strana společné fotky, jinak pořadí fotek
  const f = (photo, k = 0) => ({ photo, k }), order = [1, 2, 3, 4];
  assert.deepEqual(Tour.pairNext([f(1, 0), f(1, 1)], [f(2, 1), f(2, 0)], order), [1, 0]);
  assert.deepEqual(Tour.pairNext([f(1), f(2)], [f(3), f(4)], order), [0, 1]);
  assert.deepEqual(Tour.pairNext([f(1), f(3)], [f(2), f(4)], order), [0, 1]);
  assert.deepEqual(Tour.pairNext([f(1), f(3)], [f(4)], order), [0]);
  assert.deepEqual(Tour.pairNext([f(1)], [f(2), f(3)], order), [0, -1]);
});

test('turnaj: partie se navrhnou podle pořadí fotek, ruční volba posune další', () => {
  const g = Tour.parse(DRAW), m = i => OPERA.map(x => i + x), read = (photo, moves, game = null, next = false) => Object.assign(sheetRead('', '', moves), { photo, game, next });
  const pair = (photo, ...rest) => [read(photo, m(photo), ...rest), read(photo, m(photo), ...rest)];
  assert.deepEqual(Tour.propose(g, [...pair(1), ...pair(2), ...pair(3)]), [0, 0, 1, 1, 2, 2]);
  assert.deepEqual(Tour.propose(g, [...pair(1), ...pair(2, 3), ...pair(3), ...pair(4)]), [0, 0, 3, 3, 4, 4, null, null]); // po partii 3 zbývá jen poslední
  assert.deepEqual(Tour.propose(g, [...pair(1, 1), ...pair(2, -1), ...pair(3)]), [1, 1, -1, -1, 2, 2]); // nepoužitá fotka místo nezabírá
  assert.deepEqual(Tour.propose(g, [read(1, []), read(1, []), ...pair(2)]), [0, 0, 1, 1]); // nepřečtená ano
  assert.deepEqual(Tour.propose(g, [read(1, m(1)), read(2, m(1)), read(3, m(2))]), [0, 0, 1]); // každý list na své fotce
  // celá fotka mylně poznaná jako pokračování je normální partie, skutečné pokračování pořadí neposune
  assert.deepEqual(Tour.propose(g, [...pair(1, null, true), ...pair(2)]), [0, 0, 1, 1]);
  const long = m(1).concat(m(2)), more = () => read(2, ['Kg1', 'Kg8'], null, true);
  assert.deepEqual(Tour.propose(g, [read(1, long), read(1, long), more(), more(), ...pair(3)]), [0, 0, 0, 0, 1, 1]);
  // dvě „pokračování“ bez prvních listů se do partie vejdou obě, a stačí vybrat jedno
  assert.deepEqual([Tour.room(true, 0, 1), Tour.room(true, 0, 2), Tour.room(true, 1, 1), Tour.room(true, 2, 1), Tour.room(false, 2, 0)], [true, false, false, true, false]);
  const [a, b] = pair(1, null, true); a.game = 2;
  assert.deepEqual(Tour.assign(g, [a, b]), [2, 2]);
});

test('jediný partiář: podobný tah, který je podle motoru aspoň o pěšce lepší, je ke kontrole', () => {
  const g = new Chess(); ['e4', 'e5', 'Nf3', 'Nc6'].forEach(m => g.move(m));
  const flag = (last, best, gain) => {
    const plies = S.orderPlies(T.parse('1. e4 | e5\n2. Jf3 | Jc6\n3. ' + last).plies).map(p => Object.assign(p, { trusted: true }));
    const evals = { [S.fenKey(g.fen())]: Object.fromEntries(g.moves({ verbose: true }).map(m => [m.from + m.to, m.san === best ? gain : 0])) };
    return S.reconcile(plies, { Chess, lang: 'czech', evals }).plies[4].flagged;
  };
  assert.equal(flag('Sc4', 'Be2', 300), false); // jiné pole, žádná častá záměna
  assert.equal(flag('Ve2', 'Rg1', 300), true); // nemožný tah
  assert.equal(flag('a4', 'h4', 150), false); // a/h se neplete
  assert.equal(flag('d4', 'd3', 150), false); // 3/4 se neplete
  assert.equal(flag('Sb5', 'Ba6', 50), false);
  assert.equal(flag('a4', 'g4', 150), true); // a/g
  assert.equal(flag('a4', 'g4', 90), false); // rozdíl pod pěšce
  assert.equal(flag('S:c4', 'Bc4', 0), true); // křížek, ale nic se nebere
});

test('dva partiáře: shodný tah a běžná záměna se nemusí kontrolovat', () => {
  const read = text => S.orderPlies(T.parse(text).plies).map(p => Object.assign(p, { trusted: true }));
  const flag = (a, b, evals) => { const p = S.reconcile(S.mergeSheets(read(a), read(b)), { Chess, lang: 'czech', evals }).plies.pop(); return [p.san, p.flagged]; };
  const start = '1. e4 | e5\n2. Jf3 | Jc6\n3. ', evals = {};
  const g = new Chess(); ['e4', 'e5', 'Nf3', 'Nc6'].forEach(m => g.move(m));
  evals[S.fenKey(g.fen())] = Object.fromEntries(g.moves({ verbose: true }).map(m => [m.from + m.to, 0]));
  assert.deepEqual(flag(start + 'Sb5', start + 'Sb5?'), ['Bb5', false]); // stačí, že váhalo jedno čtení
  assert.deepEqual(flag(start + 'Sc4', start + 'Sc5?', evals), ['Bc4', false]); // 4 a 5: řada z pohledu soupeře
  assert.equal(flag(start + 'Sc4?', start + 'Sc4?', evals)[1], false); // dva hráči nezávisle totéž
  assert.deepEqual(flag(start + 'Sc4', start + 'h3?'), ['Bc4', false]); // jisté čtení přebije váhající
  assert.equal(flag(start + 'Sc4', start + 'h3')[1], true); // dvě jistá čtení proti sobě rozhodne člověk
  assert.deepEqual(flag(start + 'Sc4?', start + 'Sa1?/Sc4'), ['Bc4', false]); // druhé čtení má tah jako náhradní
  // tah, který mají oba, nepřebije ani motor
  const bad = {}; bad[S.fenKey(g.fen())] = Object.fromEntries(g.moves({ verbose: true }).map(m => [m.from + m.to, m.san === 'b3' ? 0 : -900]));
  assert.deepEqual(flag(start + 'h3', start + 'h3', bad), ['h3', false]);
  // Jd2 při dvou jezdcích (b1, f3) sedí na dva tahy
  const two = '1. d4 | d5\n2. Jf3 | Jf6\n3. Sf4 | e6\n4. Jd2';
  assert.equal(flag(two, two)[1], true);
});

test('společné čtení obou partiářů: rozdělení odpovědi, pochybnost a kontroly', () => {
  const row = (n, w, b) => `${n}. ${w} | ${b}`;
  const sure = Array.from({ length: 9 }, (_, i) => row(i + 1, 'a', 'b')).join('\n');
  const one = T.splitPair('Bílý: Novák\nVýsledek: 1-0\n' + sure + '\n10. Vc4~Ve4 | Jf3?/Jf5');
  assert.equal(one.doubt, true); // 2 z 20
  assert.ok(one.texts[0].endsWith('10. Vc4 | Jf3?/Jf5') && one.texts[1].endsWith('10. Ve4 | Jf3?/Jf5'));
  assert.equal(T.parse(one.texts[1]).headers.white, 'Novák');
  assert.equal(T.splitPair(sure + '\n10. Vc4~Ve4 | Jf5').doubt, false);

  const read = text => { const t = T.splitPair(text).texts.map(x => S.orderPlies(T.parse(x).plies).map(p => Object.assign(p, { trusted: true }))); return S.mergeSheets(...t); };
  const flags = (text, second) => S.reconcile(read(text), { Chess, lang: 'czech', second: second && { plies: read(second), lang: 'czech' } }).plies.filter(p => p.flagged).map(p => p.san);
  const game = '1. e4 | e5\n2. Jf3 | Jc6\n3. Sb5 | a6\n4. ';
  assert.deepEqual(flags(game + 'Sa4 | Jf6'), []);
  assert.deepEqual(flags(game + 'Sa4 | Jf6', game + 'Sa4 | Jge7'), ['Nf6']); // čtení každého zvlášť říká jiný tah
  assert.deepEqual(flags('1. e4 | e5\n2. Jxf3 | Jc6'), ['Nf3']); // na papíře braní, tah nic nebere
  // Vb3 místo Vh3 (b a h se pletou): z b3 se na h6 brát nedá
  assert.ok(flags('1. a4 | a5\n2. Va3 | h6\n3. Vb3 | d6\n4. Vxh6 | Jxh6\n5. d3 | Jf5').includes('Rb3'));
  assert.deepEqual(flags('1. a4 | a5\n2. Va3 | h6\n3. Vh3 | d6\n4. Vxh6 | Jxh6\n5. d3 | Jf5'), []);
});

test('na stejné pole mohly dvě stejné figury: braní, které nemá co vzít, ukáže na tu druhou', () => {
  // Bažantová – Mrišo, 2026: oba listy přečtené 29...Vch8, hrálo se Vhh8; chybu prozradí až 35. Vxc8
  const sans = ('e4 g6 d4 d6 Nc3 Bg7 f4 e6 Nf3 Ne7 Bc4 Nd7 Be3 a6 a4 b6 O-O O-O Qd2 Bb7 Rad1 d5 Bd3 c5 e5 cxd4 Nxd4 Nc5 Qf2 Qd7 Nb3 Nxb3 cxb3 Nc6 Bxb6 Rfc8 Bb1 Bf8 Ne4 Be7 Bc5 Qe8 ' +
    'Bxe7 Qxe7 Nf6+ Kg7 Rd3 Rh8 Rh3 h5 Rg3 Rh6 Rc1 Rah8 Qb6 Rc8 Rgc3 Rhh8 Bd3 Qb4 Qf2 Qd4 Qxd4 Nxd4 b4 Rhd8 Rc7 Bc6 Rxc8 Rxc8 b5 axb5 axb5 Bb7 Rxc8 Bxc8 Ne8+ Kf8 Nd6 Bd7 b6 Nc6').split(' ');
  const go = (at57, forced) => S.reconcile(plies(sans.map((s, i) => (i === 57 ? at57 : i === 65 ? 'Vd8' : toCzech(s)))).map(p => Object.assign(p, { trusted: true, ocr: true })), { Chess, lang: 'czech', forced }).plies;
  const fixed = go('Vch8');
  assert.deepEqual(fixed.map(p => p.san), sans);
  assert.ok(fixed[57].flagged, 'vybraná figura se ukáže ke kontrole');
  assert.ok(!go('Vhh8')[57].flagged);
  assert.equal(go('Vch8', { 57: 'Rch8' })[57].san, 'Rch8', 'ruční volba platí');
});

test('kontrola po kouscích: tahy jsou hned, na co nezbyl čas, má pending, a nakonec vyjde totéž', () => {
  const plies = S.orderPlies(T.parse('1. a4 | a5\n2. Va3 | h6\n3. Vb3 | d6\n4. Vxh6 | Jxh6\n5. d3 | Jf5\n6. c3 | e5').plies).map(p => Object.assign(p, { trusted: true }));
  const go = budget => S.reconcile(plies, { Chess, lang: 'czech', budget }).plies;
  const part = go(-1), whole = go(), again = go(-1); // -1: čas už vypršel
  assert.ok(part.some(p => p.pending && p.san === 'Rb3'));
  assert.deepEqual(part.map(p => p.san), whole.map(p => p.san));
  assert.ok(whole.some(p => p.flagged && p.san === 'Rb3') && !whole.some(p => p.pending));
  assert.deepEqual(again, whole);
});

test('druhá kontrola: podobně psaný výrazně lepší tah, přehlédnutá hrubka a šach, který tah nedává', () => {
  const line = (sans, extra) => sans.map((san, i) => Object.assign({ san, written: san, also: [san] }, (extra || {})[i]));
  // rozbor: všechny tahy za 0, jen u vyjmenovaných půltahů jinak
  const evalsOf = (sans, vals) => { const g = new Chess(), out = {}; sans.forEach((s, i) => { out[S.fenKey(g.fen())] = Object.assign(Object.fromEntries(g.moves({ verbose: true }).map(m => [m.from + m.to, 0])), vals[i]); g.move(s); }); return out; };
  const look = (sans, vals, extra) => S.secondLook(line(sans, extra), evalsOf(sans, vals), { Chess });
  const sans = ['e4', 'e5', 'Bc4', 'Nf6', 'Nc3', 'Nc6', 'd3', 'd6'], bad = { b1c3: -900, g1f3: 50 };
  assert.deepEqual(look(sans, { 4: bad }), { 4: { better: 'Nf3' } });
  assert.deepEqual(look(sans, { 4: { b1c3: -900, g1f3: -850, g1h3: -850, b1a3: -850, c2c3: -850 } }), {}, 'podobný tah není lepší');
  assert.deepEqual(look(sans, { 4: { b1c3: -50 } }), {});
  assert.deepEqual(look(sans.concat('Nd5'), { 4: bad }), {}, 'zbytek partie by s podobným tahem nešel zahrát');
  assert.deepEqual(look(sans.concat('Nd5'), { 4: bad, 5: { b8c6: -900, b8a6: -900, c7c6: -900 } }), { 4: { missed: true } });
  assert.deepEqual(look(sans, {}, { 6: { written: 'd3+', also: ['d3+'] } }), { 6: { check: true } });
  assert.deepEqual(look(sans, {}, { 6: { also: ['d3+'] } }), { 6: { check: true } }, 'šach napsal jen jeden hráč');
  assert.deepEqual(S.secondLook(line(sans), {}, { Chess }), {}, 'bez motoru');
});

test('ruční opravy jdou za svým zápisem, když druhý partiář ukáže vynechaný tah', () => {
  const plies = list => list.map(written => ({ written }));
  const old = ['e4', 'e5', 'Jf3', 'Sb5', 'a6', 'Sa4', 'Jf6', ''];
  assert.deepEqual(S.follows(old, plies(['e4', 'e5', 'Jf3', 'Jc6', 'Sb5', 'a6', 'Sa4', 'Jf6', ''])), [0, 1, 2, 4, 5, 6, 7, 8]);
  // beze změny, v jiné notaci, s čtením od soupeře i s úplně jiným čtením zůstanou na místě
  assert.deepEqual(S.follows(old, plies(old)), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(S.follows(old, plies(['e4', 'e5', 'Nf3', 'Bb5', 'xx', 'Ba4', 'Nf6', ''])), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(S.follows(['e4', 'Jc6'], [{ written: 'e4' }, { written: 'Jf6', also: ['Jc6'] }]), [0, 1]);
  assert.deepEqual(S.follows(['e4', 'e5', 'Jf3'], plies(['e4'])), [0, -1, -1]);
});

test('výsledek s dlouhou pomlčkou, čárkou i slovem, neexistující den', () => {
  assert.deepEqual(['1–0', '0—1', '0,5-0,5', '1/2 – 1/2', 'Remis', 'remíza', '1 : 0', 'x'].map(S.normResult), ['1-0', '0-1', '1/2-1/2', '1/2-1/2', '1/2-1/2', '1/2-1/2', '1-0', '*']);
  assert.deepEqual(['31.2.2026', '29.2.2028', '5. 1. 2027'].map(S.normDate), ['????.??.??', '2028.02.29', '2027.01.05']);
});

test('konec partie z vlastní čtečky: za dvěma prázdnými řádky se zahodí i tři vymyšlené tahy', () => {
  const ply = (i, written, texts) => ({ move_number: (i >> 1) + 1, color: i % 2 ? 'b' : 'w', written, texts, unsure: false });
  const sheet = texts => ['e4', 'e5', 'Jf3', 'Jc6', '', '', '', '', 'Jd4', 'g6', 'g4'].map((t, i) => ply(i, t, texts && [[t, -0.1]]));
  assert.equal(S.orderPlies(sheet(true)).length, 4);
  assert.equal(S.orderPlies(sheet(false)).length, 11); // z jiného čtení jen dva
});

test('skládání zápisu z vlastní čtečky: rozhodne čtení i obvyklost, opravy platí a po kouscích vyjde totéž', async () => {
  const { composer, usable, cells } = await import('../web/tahy/skladani.mjs');
  const sheet = ['e4', 'e5', 'Jf3', 'Jc6', 'Sb5', 'a6'].map((t, i) => ({ written: t, texts: [[t, -0.05], [i === 5 ? 'h6' : 'x', -4]], san: '' }));
  const predict = async (x, ratings) => new Float32Array(ratings.length * 4096); // všechny tahy stejně obvyklé
  const make = l => composer(cells(l), { Chess, predict }), all = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'];
  assert.deepEqual((await make(sheet)()).sans, all);
  const steps = make(sheet);
  let r, n = 0;
  do { r = await steps({}, -1); n++; } while (!r.done);
  assert.ok(n > 1);
  assert.deepEqual(r.sans, all);
  r = await steps({ 5: 'h6' });
  assert.deepEqual([r.sans[5], r.unsure[5], r.sans[4]], ['h6', false, 'Bb5']);
  // nic přečteného: tah se doplní, ale jen k ověření; tah dočtený Claudem z výřezu platí
  const hole = sheet.map((p, i) => (i === 2 ? { written: '', san: '' } : p));
  assert.equal((await make(hole)()).unsure[2], true);
  assert.equal((await make(hole.map((p, i) => (i === 2 ? { ...p, san: 'Nh3', claudeConfidence: 'high' } : p)))()).sans[2], 'Nh3');
  // otazník: přečtený text nemusí sedět přesně, stačí, že jiný možný tah skoro nepřichází v úvahu
  const doubt = async (texts, san) => { const x = await make([{ written: texts[0][0], texts, san: '' }])({ 0: undefined }); assert.equal(x.sans[0], san); return x.unsure[0]; };
  assert.equal(await doubt([['Jg3', -0.5], ['Jf3', -1], ['x', -14]], 'Nf3'), false);
  assert.equal(await doubt([['Jf3', -0.5], ['Jh3', -4], ['x', -14]], 'Nf3'), true);
  // model dostane poslední půltahy z pohledu hráče na tahu; tah, který hodně kazí pozici, je méně obvyklý
  const fresh = async (l, options) => (await import('../web/tahy/skladani.mjs?' + Math.random())).composer(cells(l), { Chess, predict, ...options })(); // paměť pozic je společná, tady je potřeba prázdná
  let moves;
  const watch = async (x, ratings, previous) => { if (x.length) moves = previous.slice(-512); return new Float32Array(ratings.length * 4096); };
  const evaluate = async fens => fens.map(f => Object.fromEntries(new Chess(f).moves({ verbose: true }).map(m => [m.from + m.to + (m.promotion || ''), m.san === 'Nf3' ? 0 : -900])));
  const unclear = [{ written: 'Jh3', texts: [['Jh3', -1], ['Jf3', -1.1]], san: '' }];
  assert.equal((await fresh(unclear)).sans[0], 'Nh3');
  assert.equal((await fresh(unclear, { evaluate })).sans[0], 'Nf3');
  assert.equal((await fresh(unclear, { evaluate: async () => null })).sans[0], 'Nh3'); // motor nejede
  await fresh([{ written: 'c4', texts: [['c4', 0], ['x', -30]], san: '' }, { written: '', san: '' }], { predict: watch });
  assert.deepEqual([...moves.keys()].filter(i => moves[i]), [50, 64 + 34]); // c2 a c4, pro černého převrácené
  // jeden list od Clauda: skládá se jako dřív
  assert.equal(usable(sheet), true);
  assert.equal(usable([{ texts: sheet[0].texts, sheets: [sheet[0], { written: 'e4' }] }]), false);
  assert.equal(usable([{ written: 'e4' }]), false);
});

test('posunutý řádek: přeskočený zápis vypadne, vynechaný tah dostane prázdné políčko', async () => {
  const { composer, cells, placed } = await import('../web/tahy/skladani.mjs');
  const sans = 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8 d4 Nbd7'.split(' '), cz = { N: 'J', B: 'S', R: 'V', Q: 'D' };
  const sheet = list => list.map(s => { const t = s.replace(/[NBRQ]/g, c => cz[c]).replace(/O/g, '0'); return { written: t, texts: [[t, -0.05], ['x', -9]], san: '' }; });
  const predict = async (x, ratings) => new Float32Array(ratings.length * 4096), make = (l, shifts = true) => composer(cells(l), { Chess, predict, shifts });
  // řádek navíc: tah zapsaný špatně a hned pod tím znovu
  const extra = sheet([...sans.slice(0, 6), 'Bxa6', 'Qe7', ...sans.slice(6)]);
  const given = n => Object.fromEntries(sans.slice(0, n).map((s, i) => [i, s])), shifted = make(extra);
  assert.ok((await shifted()).state.every(([off]) => !off)); // dokud uživatel nic nepotvrdil, posun se nehledá
  let r = await shifted(given(6));
  assert.deepEqual(r.sans, sans);
  assert.deepEqual(placed(extra, r.state).map(p => p.paper), sans.map((_, i) => (i < 6 ? i : i + 2)));
  assert.notDeepEqual((await make(extra, false)(given(6))).sans.slice(0, 20), sans);
  // vynechaný tah černého: půltah k doplnění, zbytek na svém místě
  const less = sheet([...sans.slice(0, 5), ...sans.slice(6)]);
  const whole = make(less), first = await whole(given(5));
  assert.deepEqual(first.sans.slice(6, 17), sans.slice(6, 17));
  assert.deepEqual(placed(less, first.state).map((p, i) => (p.gap ? i : -1)).filter(i => i >= 0), [5]);
  assert.ok(first.unsure[5]);
  // po kouscích totéž a oprava nezmění dřívější tahy
  const steps = make(less);
  let n = 0;
  do { r = await steps(given(5), -1); n++; } while (!r.done && n < 99);
  assert.deepEqual([r.sans, r.state], [first.sans, first.state]);
  n = 0;
  do { r = await steps({ ...given(5), 12: 'd4' }, -1); n++; } while (!r.done && n < 99);
  assert.ok(n < 99);
  assert.deepEqual(r.sans.slice(0, 12), first.sans.slice(0, 12));
  // zápis bez posunu zůstane, jak je
  assert.deepEqual((await make(sheet(sans))(given(12))).state.every(([off]) => !off), true);
});
