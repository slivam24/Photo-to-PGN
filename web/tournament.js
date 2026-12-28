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
  const SAME_GAME = 0.4;

  /**
   * Doplní partii k nepřiřazeným čtením. reads: [{ headers: { white, black }, plies, game }], game = index partie nebo null.
   * Vrací nové pole hodnot game (null = nejisté, vybere člověk).
   */
  function assign(games, reads) {
    const out = reads.map(r => (r.game == null ? null : r.game));
    const free = g => out.filter(x => x === g).length < SHEETS_PER_GAME;
    const scores = reads.map((r, i) => (out[i] != null ? null : games.map(g => [nameScore(r.headers.white, g.white), nameScore(r.headers.black, g.black)])));
    const pick = list => { // jasně nejlepší partie, jinak null
      const s = list.map(([w, b], g) => [(w + b) / 2, g]).sort((x, y) => y[0] - x[0]);
      return s.length && s[0][0] >= 0.7 && (s.length < 2 || s[0][0] - s[1][0] >= 0.1) ? s[0][1] : null;
    };
    const put = (i, g) => { if (g == null || out[i] != null || !free(g)) return false; out[i] = g; return true; };
    reads.forEach((r, i) => { if (out[i] == null) put(i, pick(scores[i])); });
    // Jména nestačila: stejné tahy jako jiný partiář
    for (let again = true; again;) {
      again = false;
      reads.forEach((r, i) => reads.forEach((q, j) => {
        if (i === j || out[i] != null || q.game === -1 || !(agreement(r.plies, q.plies) >= SAME_GAME)) return;
        if (out[j] != null) { again = put(i, out[j]) || again; return; }
        const g = pick(scores[i].map(([w, b], k) => [Math.max(w, scores[j][k][0]), Math.max(b, scores[j][k][1])])); // z každého listu čitelnější jméno
        if (put(i, g)) { put(j, g); again = true; }
      }));
    }
    return out;
  }

  const different = (a, b) => { const s = agreement(...Scoresheet.alignSheets(a, b)); return s !== null && s < 0.2; };

  /**
   * Bez rozlosování: partiáře téže partie k sobě, ostatní dostanou novou partii (čísla od next). reads jako u assign, navíc photo.
   * Partiáře z různých fotek spojí jen shoda i v druhé půlce tahů: stejné zahájení mívají i různé partie.
   */
  function group(reads, next) {
    const out = reads.map(r => (r.game == null ? null : r.game));
    reads.forEach((r, i) => {
      if (out[i] != null) return;
      const free = j => out[j] != null && out[j] >= 0 && out.filter(x => x === out[j]).length < SHEETS_PER_GAME;
      let j = reads.findIndex((q, k) => free(k) && agreement(r.plies, q.plies) >= SAME_GAME && agreement(r.plies, q.plies, true) >= SAME_GAME);
      if (j < 0) j = reads.findIndex((q, k) => free(k) && q.photo === r.photo && !different(r.plies, q.plies));
      out[i] = j < 0 ? next++ : out[j];
    });
    return out;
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

  return { decode, parse, different, assign, group, build, SHEETS_PER_GAME };
});
