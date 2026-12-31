/*
 * Photo-to-PGN: turnaj – přiřazení přečtených partiářů k partiím z rozlosování a doplnění tahů do PGN.
 *
 * Pořadatel dodá PGN z losovacího programu (partie bez tahů). Partiář se k partii přiřadí podle dvojice jmen,
 * a když jména nestačí, podle shody tahů s jiným partiářem. Nejistý zůstane nepřiřazený, vybere ho člověk.
 *
 * Licence: GNU GPL 3 nebo novější.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./scoresheet-core.js') : root.Scoresheet);
  if (node) module.exports = api;
  else root.Tournament = api;
})(typeof self !== 'undefined' ? self : this, function (Scoresheet) {
  'use strict';

  const SHEETS_PER_GAME = 2;
  const strip = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  /** Bajty souboru PGN -> text; losovací programy ukládají UTF-8 nebo Windows-1250. */
  function decode(bytes) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (e) { return new TextDecoder('windows-1250').decode(bytes); }
  }

  /** PGN s rozlosováním -> [{ raw, white, black, round, result }]. */
  function parse(text) {
    return String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n(?=\[Event )/).map(t => t.trim()).filter(t => /^\[\w+ "/.test(t)).map(raw => {
      const tag = k => ((raw.match(new RegExp('^\\[' + k + ' "((?:[^"\\\\]|\\\\.)*)"\\]', 'm')) || [])[1] || '').replace(/\\(.)/g, '$1').trim();
      return { raw, white: tag('White'), black: tag('Black'), round: tag('Round'), result: Scoresheet.normResult(tag('Result')) };
    });
  }

  /* ---------- Přiřazení ---------- */

  function like(a, b) { // podobnost dvou slov 0–1
    if (a === b) return 1;
    let row = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return 1 - row[b.length] / Math.max(a.length, b.length, 1);
  }
  // Velký turnaj porovná statisíce dvojic, úprava textu se proto dělá pro každé jméno a list jen jednou
  const wordCache = new Map(), cellCache = new WeakMap();
  const words = s => {
    if (!wordCache.has(s)) wordCache.set(s, strip(s).split(/[^a-z]+/).filter(Boolean));
    return wordCache.get(s);
  };
  const cells = plies => {
    if (!cellCache.has(plies)) cellCache.set(plies, plies.map(p => strip(p.written).replace(/[^a-z0-9]/g, '')));
    return cellCache.get(plies);
  };
  // Jméno z partiáře („Kešner Jakub“, „SVOBODA“) proti jménu z PGN („Kesner, Jakub“): hlavně příjmení
  function nameScore(read, name) {
    const r = words(read), [surname, first] = String(name).split(',').map(words);
    if (!r.length || !surname.length) return 0;
    const best = w => Math.max(...r.map(x => like(x, w)));
    const main = best(surname.slice().sort((a, b) => b.length - a.length)[0]);
    if (r.length < 2 || !first || !first.length) return main;
    return 0.75 * main + 0.25 * Math.max(...r.map(x => (x.length === 1 && x === first[0][0] ? 1 : like(x, first[0]))));
  }

  /** Podíl stejně zapsaných tahů ve dvou čteních (late: jen v druhé půlce); null, když jich je na srovnání málo. */
  function agreement(a, b, late) {
    const x = cells(a), y = cells(b), same = [];
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] && y[i]) same.push(x[i] === y[i]);
    if (same.length < 20) return null;
    const part = late ? same.slice(same.length >> 1) : same;
    return part.filter(Boolean).length / part.length;
  }
  // Změřeno na 8 partiářích: tatáž partie aspoň 0,60 (Sonnet), různé partie nejvýš 0,10
  // Vlastní čtečka čte hůř: na 148 srpnových listech mají různé partie nejvýš 0,26 (v druhé půlce i celé naráz 0,10), po srovnání listů 98 % pod 0,12
  const LIMITS = { same: 0.4, late: 0.4, different: 0.2 }, READER_LIMITS = { same: 0.3, late: 0.2, different: 0.12 };
  const limits = (a, b) => (a.concat(b).some(p => p.texts) ? READER_LIMITS : LIMITS);
  const sameGame = (a, b) => agreement(a, b) >= limits(a, b).same;

  /* ---------- Pokračování na dalším listu ---------- */

  /**
   * Je list pokračováním partie? Čísla tahů má zase od 1, ale jeho tahy ze základního postavení zahrát nejdou.
   * Z 8 půltahů musí přesně sedět aspoň 3; podobnost nestačí, hůř čtené pokračování „Vc4 Kg5“ se podobá na „c4 g5“.
   * U kratšího zápisu rozhoduje podobnost. Vlastní čtečka na srpnovém turnaji: omylem 3 ze 178 prvních listů, poznáno všech 8 pokračování.
   */
  function isNext(plies, Chess) {
    const start = plies.slice(0, 8);
    if (start.filter(p => p.written).length < 2) return false;
    const tidy = s => s.replace(/[^\w]|x/g, '').toLowerCase(), czech = san => san.replace(/[NBRQO]/g, c => ({ N: 'J', B: 'S', R: 'V', Q: 'D', O: '0' })[c]);
    const read = Scoresheet.reconcile(start, { Chess, quick: true }).plies.filter(p => p.san && p.written);
    if (start.length === 8) return read.filter(p => tidy(czech(p.san)) === tidy(p.written)).length < 3;
    return read.reduce((sum, p) => sum + p.score, 0) / start.length < 0.7;
  }

  /** Volné místo v partii pro další list: první listy jsou nejvýš dva, pokračování jen ke každému z nich. Bez prvních listů jsou „pokračování“ špatně poznané partiáře hráčů. */
  const room = (next, firsts, nexts) => (next ? nexts < (firsts || SHEETS_PER_GAME) : firsts < SHEETS_PER_GAME);

  /** Půltahy obou listů jednoho hráče za sebou; part = na kterém listu tah je. rows: kolik řádků má první list. */
  function join(first, rows, next) {
    const out = first.map(p => Object.assign({}, p, { part: 0 }));
    // nečitelný konec prvního listu se doplní prázdnými tahy; delší prázdno znamená, že hráč list nedopsal
    const end = 2 * (rows - Math.ceil(first.length / 2) <= 2 ? Math.max(rows, Math.ceil(first.length / 2)) : Math.ceil(first.length / 2));
    while (out.length < end) out.push({ written: '', san: '', alternatives: [], confidence: 'low', missing: true, at: out.length, part: 0 });
    return out.concat(next.map(p => Object.assign({}, p, { part: 1 }))).map((p, i) => Object.assign(p, { move_number: (i >> 1) + 1, color: i % 2 ? 'b' : 'w' }));
  }

  /** Ke kterému prvnímu listu partie pokračování patří: pole indexů do firsts (-1 = žádný nezbyl). Listy { photo, k } podle pořadí fotek (order). */
  function pairNext(firsts, nexts, order) {
    const used = new Set(), at = x => order.indexOf(x.photo);
    return nexts.map(n => {
      const free = firsts.map((f, i) => i).filter(i => !used.has(i));
      const before = free.filter(i => at(firsts[i]) < at(n));
      let i = free.find(i => firsts[i].photo === n.photo);
      if (i == null && nexts.some(m => m !== n && m.photo === n.photo)) i = free.find(i => firsts[i].k === n.k && firsts.some((f, j) => j !== i && f.photo === firsts[i].photo));
      if (i == null && before.length && firsts.some(f => at(f) > at(n))) i = before[before.length - 1]; // fotky jdou po hráčích
      if (i == null) i = free[0];
      if (i == null) return -1;
      used.add(i);
      return i;
    });
  }

  const LONG = 50; // na dalším listu pokračuje jen partie, která má na prvním aspoň tolik půltahů
  // Pokračování patří k partii z předchozí fotky, jinak k jediné dlouhé partii, které chybí; jinak vybere člověk
  function placeNexts(reads, out, byName) {
    reads.forEach((r, i) => {
      if (!r.next || out[i] != null) return;
      const at = g => reads.filter((q, j) => out[j] === g), room = g => {
        const firsts = at(g).filter(q => !q.next);
        return firsts.some(q => q.plies.length >= LONG) && at(g).length - firsts.length < firsts.length;
      };
      const near = reads.findIndex(q => !q.next && q.photo === r.photo), before = reads.map((q, j) => (j < i && !q.next ? j : -1)).filter(j => j >= 0).pop();
      const named = byName(r), last = out[near >= 0 ? near : before], all = [...new Set(out)].filter(g => g != null && g >= 0 && room(g));
      if (named != null) { if (room(named)) out[i] = named; }
      else if (last != null && last >= 0 && room(last)) out[i] = last;
      else if (all.length === 1) out[i] = all[0];
    });
    return out;
  }

  /**
   * Doplní partii k nepřiřazeným čtením. reads: [{ headers: { white, black }, plies, game }], game = index partie nebo null.
   * Pokračování na dalším listu má next: true. Vrací nové pole hodnot game (null = nejisté, vybere člověk).
   */
  function assign(games, reads) {
    const out = reads.map(r => (r.game == null ? null : r.game));
    const count = (g, next) => out.filter((x, i) => x === g && !!reads[i].next === next).length;
    const free = (g, next) => room(next, count(g, false), count(g, true));
    const scores = reads.map((r, i) => (out[i] != null ? null : games.map(g => [nameScore(r.headers.white, g.white), nameScore(r.headers.black, g.black)])));
    const pick = list => { // jasně nejlepší partie, jinak null
      const s = list.map(([w, b], g) => [(w + b) / 2, g]).sort((x, y) => y[0] - x[0]);
      return s.length && s[0][0] >= 0.7 && (s.length < 2 || s[0][0] - s[1][0] >= 0.1) ? s[0][1] : null;
    };
    const put = (i, g) => { if (g == null || out[i] != null || !free(g, !!reads[i].next)) return false; out[i] = g; return true; };
    reads.forEach((r, i) => { if (out[i] == null && !r.next) put(i, pick(scores[i])); });
    // Jména nestačila: stejné tahy jako jiný partiář
    for (let again = true; again;) {
      again = false;
      reads.forEach((r, i) => reads.forEach((q, j) => {
        if (i === j || out[i] != null || r.next || q.next || q.game === -1 || !sameGame(r.plies, q.plies)) return;
        if (out[j] != null) { again = put(i, out[j]) || again; return; }
        const g = pick(scores[i].map(([w, b], k) => [Math.max(w, scores[j][k][0]), Math.max(b, scores[j][k][1])])); // z každého listu čitelnější jméno
        if (put(i, g)) { put(j, g); again = true; }
      }));
    }
    // Čtečka jména nečte: stačí vybrat partii u jednoho partiáře, druhý ze stejné fotky jde s ním
    reads.forEach((r, i) => {
      if (out[i] != null || r.headers.white || r.headers.black) return;
      const j = reads.findIndex((q, k) => k !== i && q.photo === r.photo && !q.next === !r.next && out[k] != null && out[k] >= 0);
      if (j >= 0 && !different(r.plies, reads[j].plies)) put(i, out[j]);
    });
    return placeNexts(reads, out, r => pick(scores[reads.indexOf(r)]));
  }

  /**
   * Návrh partií pro listy, které podle jmen ani tahů přiřadit nejdou: fotky bývají ve stejném pořadí jako rozlosování,
   * další fotka tedy dostane další volnou partii. Přiřazené listy pořadí určují, takže po ruční opravě se posunou i návrhy za ní.
   * reads jako u assign, v pořadí fotek; list s prázdnými plies (nepřečtený) si místo v pořadí drží. Vrací game, null = volná partie nezbyla.
   */
  function propose(games, reads) {
    let out = group(reads, games.length);
    // celá fotka „pokračování“, ke kterým není první list: špatně poznané partiáře obou hráčů
    const lost = reads.map((r, i) => out[i] == null && reads.some((q, j) => j !== i && q.photo === r.photo && out[j] == null));
    if (lost.includes(true)) out = group(reads.map((r, i) => (lost[i] ? Object.assign({}, r, { next: false }) : r)), games.length);
    const taken = new Set(reads.map(r => r.game)), found = new Map();
    let at = -1;
    return out.map(g => {
      if (g == null || g < 0) return g;
      if (g < games.length) { at = g; return g; }
      if (!found.has(g)) {
        let k = at + 1;
        while (taken.has(k)) k++;
        found.set(g, k < games.length ? k : null);
        if (k < games.length) { taken.add(k); at = k; }
      }
      return found.get(g);
    });
  }

  /** Dva partiáře téže partie (oba hráči)? null, když je na srovnání málo tahů. */
  const mates = (a, b) => { const s = agreement(...Scoresheet.alignSheets(a, b)); return s === null ? null : s >= limits(a, b).different; };
  const different = (a, b) => mates(a, b) === false;

  /**
   * Dva listy, které uživatel vyfotil zvlášť: null = partiáře obou hráčů, jinak pořadí [první list, pokračování].
   * Krátké pokračování nemá dost tahů na porovnání, to pozná až isNext. Na 56 srpnových dvojicích se soupeř s pokračováním nespletl.
   */
  function nextOf(a, b, Chess) {
    const same = mates(a, b), [na, nb] = [a, b].map(p => isNext(p, Chess));
    if (same === null ? !na && !nb : same) return null;
    return na && !nb ? [1, 0] : [0, 1];
  }

  /**
   * Bez rozlosování: partiáře téže partie k sobě, ostatní dostanou novou partii (čísla od next). reads jako u assign, navíc photo.
   * Partiáře z různých fotek spojí jen shoda i v druhé půlce tahů: stejné zahájení mívají i různé partie.
   */
  function group(reads, next) {
    const out = reads.map(r => (r.game == null ? null : r.game));
    reads.forEach((r, i) => {
      if (out[i] != null || r.next) return;
      const free = j => !reads[j].next && out[j] != null && out[j] >= 0 && out.filter((x, k) => x === out[j] && !reads[k].next).length < SHEETS_PER_GAME;
      let j = reads.findIndex((q, k) => free(k) && sameGame(r.plies, q.plies) && agreement(r.plies, q.plies, true) >= limits(r.plies, q.plies).late);
      if (j < 0) j = reads.findIndex((q, k) => free(k) && q.photo === r.photo && !different(r.plies, q.plies));
      out[i] = j < 0 ? next++ : out[j];
    });
    return placeNexts(reads, out, () => null);
  }

  /* ---------- Doplnění PGN ---------- */

  /**
   * Partie z rozlosování s doplněnými tahy. Hlavička zůstane, změní se jen Result, PlyCount
   * a zmizí ECO A00, které losovací program dává partiím bez tahů.
   * done: { sans, comments, tail, result }
   */
  function fill(game, done) {
    const read = Scoresheet.normResult(done.result), result = read !== '*' ? read : game.result;
    const head = game.raw.split('\n').filter(l => /^\[\w+ "/.test(l) && !/^\[ECO "A00"\]/.test(l))
      .map(l => l.replace(/^\[Result ".*"\]/, '[Result "' + result + '"]').replace(/^\[PlyCount ".*"\]/, '[PlyCount "' + done.sans.length + '"]'));
    return head.join('\n') + '\n\n' + Scoresheet.movetext(done.sans, result, done);
  }
  /** Celé PGN: done[index partie] = doplněk, ostatní partie zůstanou, jak byly. */
  function build(games, done) {
    return games.map((g, i) => (done[i] && done[i].sans.length ? fill(g, done[i]) : g.raw)).join('\n\n') + '\n';
  }

  return { decode, parse, different, mates, room, isNext, nextOf, join, pairNext, assign, group, propose, build };
});
