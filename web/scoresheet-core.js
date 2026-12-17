/*
 * Photo-to-PGN: jádro, které z přečtených zápisů tahů složí platnou partii.
 *
 * Claude přečte z fotky, co je na partiáři napsáno (a k tomu svůj odhad tahu).
 * Ručně psaný zápis ale bývá nejednoznačný (S/5, b/6, 1/7, chybějící braní, přeskočený tah).
 * Tady se proto každý přečtený tah porovná se všemi tahy, které jsou v dané pozici
 * podle pravidel možné, a prohledávání s několika souběžnými variantami (beam search)
 * vybere posloupnost legálních tahů, která přečtenému textu odpovídá nejlépe.
 * Nejisté tahy se označí, aby je člověk mohl zkontrolovat a opravit.
 *
 * Funguje v prohlížeči (window.Scoresheet) i v Node.js (require). Potřebuje chess.js 0.10.x
 * (globální Chess, nebo předaný v options.Chess).
 *
 * Licence: GNU GPL 3 nebo novější.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Scoresheet = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  /* ---------- Notace v různých jazycích ---------- */

  // Písmena figur -> anglická notace (prázdný řetězec = pěšec)
  const LANGS = {
    english:   { K: 'K', Q: 'Q', R: 'R', B: 'B', N: 'N', P: '' },
    czech:     { K: 'K', D: 'Q', V: 'R', S: 'B', J: 'N', P: '' },
    slovak:    { K: 'K', D: 'Q', V: 'R', S: 'B', J: 'N', P: '' },
    german:    { K: 'K', D: 'Q', T: 'R', L: 'B', S: 'N', B: '' },
    polish:    { K: 'K', H: 'Q', W: 'R', G: 'B', S: 'N', P: '' },
    hungarian: { K: 'K', V: 'Q', B: 'R', F: 'B', H: 'N', G: '' },
    french:    { R: 'K', D: 'Q', T: 'R', F: 'B', C: 'N', P: '' },
    spanish:   { R: 'K', D: 'Q', T: 'R', A: 'B', C: 'N', P: '' },
    italian:   { R: 'K', D: 'Q', T: 'R', A: 'B', C: 'N', P: '' },
    dutch:     { K: 'K', D: 'Q', T: 'R', L: 'B', P: 'N' },
    russian:   { 'Кр': 'K', 'Ф': 'Q', 'Л': 'R', 'С': 'B', 'К': 'N', 'п': '' }
  };
  const LANG_NAMES = Object.keys(LANGS);
  const FIGURINES = { '♔': 'K', '♚': 'K', '♕': 'Q', '♛': 'Q', '♖': 'R', '♜': 'R', '♗': 'B', '♝': 'B', '♘': 'N', '♞': 'N', '♙': '', '♟': '' };

  /**
   * Upraví zapsaný tah do jednotného tvaru v anglické notaci bez znaků braní a šachu:
   * "Jf3" -> "Nf3", "S:c4" -> "Bc4", "e2-e4" -> "e2e4", "exd5" -> "ed5", "e8D" -> "e8Q", "0-0" -> "O-O".
   * Vrací pole možných výkladů (u neznámého jazyka se vyzkouší všechny).
   */
  function normalizeWritten(text, lang) {
    let t = String(text == null ? '' : text).trim();
    if (!t) return [];
    t = t.replace(/[♔♚♕♛♖♜♗♝♘♞♙♟]/g, ch => FIGURINES[ch]);
    t = t.replace(/\s*e\.\s*p\.?\s*$/i, '').replace(/\s+ep$/i, '');
    t = t.replace(/[+#†‡!?]/g, '').replace(/\s+/g, '');
    if (/^[0OoО]-?[0OoО]-?[0OoО]$/.test(t)) return ['O-O-O'];
    if (/^[0OoО]-?[0OoО]$/.test(t)) return ['O-O'];
    t = t.replace(/[x×:Xх]/g, '').replace(/[-–—=/()]/g, '');
    if (!t) return [];
    const langs = lang && LANGS[lang] ? [lang] : LANG_NAMES;
    const out = [];
    langs.forEach(l => {
      const map = LANGS[l];
      let s = t;
      // Písmeno figury na začátku (výjimečně psané malým písmenem, pokud nejde o sloupec a–h)
      let piece = null;
      if (l === 'russian' && s.startsWith('Кр')) { piece = 'K'; s = s.slice(2); }
      else {
        const c = s[0];
        if (Object.prototype.hasOwnProperty.call(map, c)) { piece = map[c]; s = s.slice(1); }
        else if (/[A-Z]/.test(c) && 'KQRBN'.includes(c) && l === 'english') { piece = c; s = s.slice(1); }
        else if (/[i-z]/.test(c) && Object.prototype.hasOwnProperty.call(map, c.toUpperCase())) { piece = map[c.toUpperCase()]; s = s.slice(1); }
      }
      // Proměna: písmeno figury za řadou 1 nebo 8
      s = s.replace(/([18])([A-Za-zА-Яа-я]{1,2})$/, (all, rank, p) => {
        const up = p.length === 1 ? p.toUpperCase() : p;
        const m = Object.prototype.hasOwnProperty.call(map, up) ? map[up] : (l === 'english' && 'QRBN'.includes(up) ? up : null);
        return m ? rank + m : all;
      });
      const key = (piece || '') + s;
      if (key && !out.includes(key)) out.push(key);
    });
    return out;
  }

  /* ---------- Klíče legálního tahu ---------- */

  // Všechny podoby, jak lze daný legální tah zapsat, s vahou (1 = přesný zápis)
  function moveKeys(m) {
    if (m.flags.includes('k')) return [['O-O', 1]];
    if (m.flags.includes('q')) return [['O-O-O', 1]];
    const P = m.piece === 'p' ? '' : m.piece.toUpperCase();
    const promo = m.promotion ? m.promotion.toUpperCase() : '';
    const san = m.san.replace(/[+#=x]/g, '');
    const keys = [[san, 1], [P + m.from + m.to + promo, 1]];
    const add = (k, w) => { if (!keys.some(x => x[0] === k)) keys.push([k, w]); };
    if (m.piece === 'p') {
      if (m.captured) {
        add(m.from[0] + m.to[0] + promo, 0.9);          // "ed" místo "exd5"
        add(m.to + promo, 0.55);                        // chybí sloupec braní
      }
      if (promo) add(san.replace(/[QRBN]$/, ''), promo === 'Q' ? 0.85 : 0.4); // chybí proměněná figura
    } else {
      add(P + m.to, 0.92);                              // chybí rozlišení (Jf3 místo Jgf3)
      add(P + m.from[0] + m.to, 0.95);                  // přebytečné rozlišení
      add(P + m.from[1] + m.to, 0.95);
      add(m.from + m.to, 0.7);                          // dlouhá notace bez figury
      add(m.to, 0.3);                                   // jen cílové pole
    }
    return keys;
  }

  /* ---------- Podobnost řetězců s ohledem na záměny v rukopisu ---------- */

  const CONFUSE = {};
  ['17', '38', '56', '6b', '49', '9g', '0O', '0D', '0Q', '5S', '5B', '5N', '2Z', '8B', 'ad', 'ce', 'hb', 'hk', 'ft', 'gq', 'eo', 'co', 'uv', 'NK', 'RB', 'QO', 'ef', 'ae', 'oa', '23', '35', '14', '1l']
    .forEach(p => { CONFUSE[p[0] + p[1]] = 0.35; CONFUSE[p[1] + p[0]] = 0.35; });
  function subCost(a, b) {
    if (a === b) return 0;
    if (a.toLowerCase() === b.toLowerCase()) return 0.25;
    return CONFUSE[a + b] || 1;
  }
  // Damerau-Levenshteinova vzdálenost s levnějšími záměnami podobných znaků
  function distance(a, b) {
    const n = a.length, m = b.length;
    if (!n) return m;
    if (!m) return n;
    const d = [];
    for (let i = 0; i <= n; i++) { d.push(new Array(m + 1).fill(0)); d[i][0] = i; }
    for (let j = 0; j <= m; j++) d[0][j] = j;
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + subCost(a[i - 1], b[j - 1]));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 0.5);
        d[i][j] = v;
      }
    }
    return d[n][m];
  }
  function similarity(cand, keys) {
    let best = 0;
    for (const [k, w] of keys) {
      if (cand === k) { if (w > best) best = w; continue; }
      if (w < 0.9) continue; // přibližné porovnání jen s plnými tvary tahu
      const len = Math.max(cand.length, k.length);
      if (Math.abs(cand.length - k.length) >= Math.max(2, len * 0.75)) continue; // vzdálenost je aspoň rozdíl délek, shoda by vyšla 0
      const dist = distance(cand, k);
      const s = w * 0.8 * Math.max(0, 1 - dist / Math.max(2, len * 0.75));
      if (s > best) best = s;
    }
    return best;
  }

  /* ---------- Typické záměny OCR ---------- */

  // Výchozí tabulka: znak přečtený OCR -> [[skutečný znak, váha]]; '' znamená, že znak na papíře není.
  // Doplňuje se statistikou z fotek se známou partií (scripts/chyby.mjs, data/zameny.json).
  const OCR_BASE = {
    '√': [['J', 0.9]], '№': [['J', 0.9]], '7': [['J', 0.6]], '5': [['S', 0.7]], '$': [['S', 0.8]],
    '9': [['g', 0.9]], '6': [['b', 0.8]], '&': [['b', 0.7]], '2': [['d', 0.6], ['b', 0.4]], 'α': [['d', 0.8], ['a', 0.6]],
    '₤': [['f', 0.8]], '/': [['f', 0.5], ['', 0.5]], '<': [['c', 0.8]], '€': [['c', 0.8], ['e', 0.6]], 'C': [['c', 0.8], ['S', 0.4]],
    'z': [['2', 0.7]], 'Z': [['2', 0.7]], 'r': [['5', 0.6]], 'B': [['D', 0.6]], 'h': [['b', 0.5]], 'k': [['K', 0.9]],
    'l': [['1', 0.9]], 'I': [['1', 0.8]], 'o': [['0', 0.8]], 'O': [['0', 0.9]], 'U': [['V', 0.8]], 'y': [['7', 0.6]],
    'G': [['6', 0.6]], 't': [['x', 0.6]], 'X': [['x', 0.9]], 'e': [['c', 0.4]], 'c': [['e', 0.4]], 'E': [['e', 0.7]],
    "'": [['', 0.9]], '.': [['', 0.9]], ',': [['', 0.9]], '`': [['', 0.9]], '+': [['', 0.5]], '|': [['1', 0.5], ['', 0.5]]
  };
  const NOTATION_CHAR = /[a-h1-8KQRBNDVSJTLxX:+\-=#0O]/;
  let ocrTable = OCR_BASE;

  /**
   * Doplní tabulku záměn o statistiku: counts = { přečteno: { skutečnost: počet } }
   * (shoda se počítá jako přečteno === skutečnost). Statistika má přednost před odhadem.
   */
  function setOcrStats(counts) {
    // Výchozí odhad se počítá jako PRIOR pozorování, skutečné výskyty ho postupně přebíjejí
    const PRIOR = 3;
    const t = {};
    Object.keys(OCR_BASE).forEach(k => { t[k] = OCR_BASE[k].slice(); });
    Object.keys(counts || {}).forEach(o => {
      const row = counts[o];
      const total = Object.values(row).reduce((a, b) => a + b, 0);
      if (!total) return;
      const base = new Map((OCR_BASE[o] || []).map(([c, w]) => [c, w]));
      const keys = new Set([...base.keys(), ...Object.keys(row)]);
      keys.delete(o);
      const list = [];
      keys.forEach(c => {
        const w = ((base.has(c) ? base.get(c) : 0.3) * PRIOR + (row[c] || 0)) / (PRIOR + total);
        if (w >= 0.05) list.push([c, Math.min(0.95, w)]);
      });
      list.sort((a, b) => b[1] - a[1]);
      const keep0 = NOTATION_CHAR.test(o) ? 1 : 0.4;
      list.keep = (keep0 * PRIOR + (row[o] || 0)) / (PRIOR + total);
      t[o] = list;
    });
    ocrTable = t;
    candCache.clear();
    return t;
  }

  /** Možná skutečná znění textu přečteného OCR, s vahou: [[text, váha]], nejpravděpodobnější první. */
  function ocrVariants(text, limit) {
    let beams = [['', 1]];
    for (const ch of String(text || '')) {
      const opts = [];
      const row = ocrTable[ch] || [];
      const keep = row.keep != null ? Math.max(0.3, row.keep) : (NOTATION_CHAR.test(ch) ? 1 : 0.4);
      opts.push([ch, keep]);
      row.forEach(([c, w]) => opts.push([c, w]));
      const next = [];
      beams.forEach(([s, w]) => opts.forEach(([c, v]) => next.push([s + c, w * v])));
      next.sort((a, b) => b[1] - a[1]);
      beams = next.slice(0, 60);
    }
    const seen = new Map();
    beams.forEach(([s, w]) => { if (s && (!seen.has(s) || seen.get(s) < w)) seen.set(s, w); });
    return [...seen.entries()].slice(0, limit || 40);
  }

  /* ---------- Hodnocení legálních tahů v pozici ---------- */

  // Kandidáti jednoho půltahu: [{ keys: [...], weight }]
  function plyCandidates(ply, lang) {
    const best = new Map(); // stejné klíče sloučit, ponechat nejvyšší váhu
    const push = (keys, w) => keys.forEach(k => { if (!best.has(k) || best.get(k) < w) best.set(k, w); });
    if (ply.san) push(normalizeWritten(ply.san, 'english'), 1);
    if (ply.written) push(normalizeWritten(ply.written, lang), 0.98);
    // Text z OCR: vyzkoušet i znění s typickými záměnami znaků
    if (ply.ocr && ply.written) ocrVariants(ply.written).forEach(([v, w]) => push(normalizeWritten(v, lang), 0.97 * w));
    (ply.alternatives || []).forEach(a => {
      push(normalizeWritten(a, lang), 0.85);
      if (lang !== 'english') push(normalizeWritten(a, 'english'), 0.8);
    });
    // Čtení téhož půltahu z partiáře soupeře: tah, na který sedí oba zápisy, je skoro jistý
    (ply.also || []).forEach(t => {
      const other = plyCandidates({ written: t, ocr: ply.ocr }, lang);
      other.forEach(([k, w]) => best.set(k, 1 - (1 - (best.get(k) || 0)) * (1 - w)));
    });
    return [...best.entries()];
  }
  const candCache = new Map();
  function cachedCandidates(p, lang) {
    const k = [lang, p.san, p.written, !!p.ocr, (p.alternatives || []).join(","), (p.also || []).join(",")].join("|");
    if (candCache.size > 5000) candCache.clear();
    if (!candCache.has(k)) candCache.set(k, plyCandidates(p, lang));
    return candCache.get(k);
  }
  function scoreMoves(moves, cands) {
    return moves.map(m => {
      const keys = moveKeys(m);
      let s = 0;
      for (const [k, w] of cands) {
        if (w <= s) continue;
        const v = w * similarity(k, keys);
        if (v > s) s = v;
      }
      return { m, s };
    }).sort((a, b) => b.s - a.s);
  }

  // Legální tahy a pozice po tahu se při každé opravě počítají znovu pro tytéž pozice; chess.js je na to pomalý.
  const movesCache = new Map(), fenCache = new Map();
  function legalMoves(C, fen) {
    if (movesCache.size > 20000) movesCache.clear();
    if (!movesCache.has(fen)) movesCache.set(fen, new C(fen).moves({ verbose: true }));
    return movesCache.get(fen);
  }
  function fenAfter(C, fen, san) {
    const k = fen + "|" + san;
    if (fenCache.size > 50000) fenCache.clear();
    if (!fenCache.has(k)) { const g = new C(fen); g.move(san); fenCache.set(k, g.fen()); }
    return fenCache.get(k);
  }

  function getChess(options) {
    const C = (options && options.Chess) || (typeof Chess !== 'undefined' ? Chess : null); // eslint-disable-line no-undef
    if (!C) throw new Error('Chybí knihovna chess.js.');
    return C;
  }

  /**
   * Seřadí přečtené půltahy podle čísla tahu a barvy a doplní prázdná místa (přeskočené tahy).
   * Vstup: [{ move_number, color: 'w'|'b', written, san, alternatives, confidence }]
   */
  // info (nepovinné): sem se zapíše výsledek, pokud byl zapsaný do políček tahů za koncem partie
  function orderPlies(plies, startFen, info) {
    const firstBlack = startFen && startFen.split(' ')[1] === 'b';
    const firstNum = startFen ? (parseInt(startFen.split(' ')[5], 10) || 1) : 1;
    const idx = p => (p.move_number - firstNum) * 2 + (p.color === 'b' ? 1 : 0) - (firstBlack ? 1 : 0);
    const valid = (plies || []).filter(p => p && Number.isFinite(+p.move_number) && (p.written || p.san));
    valid.forEach(p => { p.move_number = +p.move_number; p.color = p.color === 'b' ? 'b' : 'w'; });
    const last = valid.reduce((mx, p) => Math.max(mx, idx(p)), -1);
    const out = [];
    for (let i = 0; i <= last; i++) {
      const num = firstNum + Math.floor((i + (firstBlack ? 1 : 0)) / 2);
      const color = (i + (firstBlack ? 1 : 0)) % 2 ? 'b' : 'w';
      const p = valid.find(q => idx(q) === i);
      out.push(p ? Object.assign({}, p) : { move_number: num, color, written: '', san: '', alternatives: [], confidence: 'low', missing: true });
    }
    // Za koncem partie bývá v políčkách výsledek nebo kus podpisu. Konec partie je:
    //  - výsledek zapsaný do políčka tahu (½ čte OCR i jako 7/2), tah to být nemůže,
    //  - aspoň dva prázdné řádky (4 půltahy), za kterými jsou nejvýš 2 popsaná políčka.
    const filled = p => !!(p.written || p.san);
    const text = p => (p.written || '').trim();
    let cut = out.findIndex(p => !p.san && /^(1[-:]0|0[-:]1|1\/2|7\/2|½|1\/2-(1\/2)?)$/.test(text(p)));
    if (cut >= 0 && info) info.result = normResult(text(out[cut]).replace(/^7\//, '1/'));
    if (cut < 0) cut = out.length;
    for (let i = 0, gap = 0; i < cut; i++) {
      if (filled(out[i])) { gap = 0; continue; }
      if (++gap >= 4 && out.slice(i + 1, cut).filter(filled).length <= 2) { cut = i - gap + 1; break; }
    }
    out.length = cut;
    // Výsledek rozdělený do dvou políček (0 a 1) nebo nečitelný na konci
    const tail = [];
    while (out.length && !out[out.length - 1].san && /^([01]°?|=)?$/.test(text(out[out.length - 1]))) tail.unshift(text(out.pop()).replace('°', ''));
    const pair = tail.filter(Boolean).join('-');
    if (info && !info.result && (pair === '1-0' || pair === '0-1')) info.result = pair;
    return out;
  }

  /**
   * Dva partiáře téže partie (zápis bílého a černého): ke každému půltahu z prvního přidá čtení
   * z druhého (also). Prázdné políčko se vezme z druhého partiáře. Vstup i výstup jako orderPlies.
   */
  function mergeSheets(a, b) {
    const out = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const p = Object.assign({}, a[i] || b[i]), q = b[i];
      if (a[i] && q && (q.written || '').trim()) {
        if (!(p.written || '').trim()) Object.assign(p, { written: q.written, ocr: q.ocr, confidence: q.confidence, missing: false });
        else p.also = [q.written];
        p.ocr = p.ocr || q.ocr;
      }
      out.push(p);
    }
    return out;
  }

  const MIN_SCORE = 0.5;
  // Zastavit přepis stojí za každý nepřiřazený půltah tolik jako shoda s jistotou STOP_SCORE.
  // Cesta se slabými shodami tak prohraje s cestou, která se poctivě zastaví a zeptá.
  // U textu z OCR je čtení slabší, zastavení se proto trestá víc a přednost má cesta, kterou potvrdí další tahy.
  const STOP_SCORE = 0.6, STOP_SCORE_OCR = 0.35;
  // U textu z OCR se přijme i slabší shoda, pokud má jasný náskok před druhým nejlepším tahem
  const MIN_SCORE_OCR = 0.2, OCR_MARGIN = 0.1;
  // Nejisté čtení z OCR: sledovat až 3 tahy se skóre aspoň OCR_RATIO nejlepšího, rozhodne pokračování partie
  const OCR_RATIO = 0.75;
  // Váha šachové pravděpodobnosti proti přečtenému textu (vyšší přebije i jasně přečtený tah) a skóre
  // tahu doplněného do prázdného políčka (to se pak rozhodne podle pokračování partie). Nápověda u prázdného políčka
  // násobí obvyklost tahu (HINT_FLOOR + podobnost textu): na 13 partiích o 14 % méně ručních oprav (0,3 dalo o 1 % horší).
  const PRIOR_A = 0.3, BLANK_SCORE = 0.3, HINT_FLOOR = 0.1;

  // Jak obvyklý je tah v partii (poměr četnosti u zahraných tahů proti všem legálním, z ručně psaných partií).
  // Rozhoduje mezi tahy, na které přečtený text sedí stejně: 1. e4 je mnohem častější než 1. a4.
  // Šachový motor: tah, který proti nejlepšímu ztrácí, člověk hraje méně často (100 centipěšců = e krát méně; měřeno na 11 fotkách)
  function fenKey(fen) { return fen.split(' ').slice(0, 4).join(' '); }
  // ztráta tahu proti nejlepšímu v centipěšcích, null bez rozboru
  function engineLoss(evals, fen, m) {
    const e = evals && evals[fenKey(fen)], vals = e ? Object.values(e) : [];
    if (!vals.length) return null;
    const mine = e[m.from + m.to + (m.promotion || '')];
    return Math.max.apply(null, vals) - (mine == null ? Math.min.apply(null, vals) : mine);
  }
  function enginePrior(evals, fen, m) {
    const loss = engineLoss(evals, fen, m);
    return loss == null ? 1 : Math.max(0.1, Math.exp(-loss / 100));
  }

  function humanPrior(m, last, ply) {
    let w = 1;
    if (m.flags.includes('k') || m.flags.includes('q')) w *= 8;
    else if (m.piece === 'k') w *= ply < 60 ? 0.7 : 2;
    if (m.captured) w *= last && last.captured && last.to === m.to ? 12 : 2;
    if (m.san.includes('+')) w *= 1.8;
    if (ply < 20 && 'nb'.includes(m.piece) && '18'.includes(m.from[1])) w *= 1.8;
    if (ply < 20 && m.piece === 'q') w *= 0.5;
    if (ply < 16 && m.piece === 'p') w *= 'cdef'.includes(m.to[0]) ? 2.2 : 0.4;
    return w;
  }

  /**
   * Hlavní funkce: z přečtených půltahů složí nejpravděpodobnější platnou partii.
   * options: { Chess, startFen, lang, forced: { [indexPůltahu]: 'SAN' }, beam }
   * Vrací { plies: [...], stoppedAt, fen } — stoppedAt je index prvního půltahu, který nešel
   * přiřadit k žádnému legálnímu tahu (nebo -1, když prošla celá partie).
   */
  function reconcile(plies, options) {
    options = options || {};
    const ChessC = getChess(options);
    const startFen = options.startFen || START_FEN;
    const forced = options.forced || {};
    const lang = options.lang && LANGS[options.lang] ? options.lang : null;
    const width = options.beam || 10;
    const list = plies;
    const cands = list.map(p => cachedCandidates(p, lang));
    // prázdné políčko s nápovědou (text, který rozvržení nepovažovalo za tah): podobnost jen přidá váhu obvyklosti tahu
    const hintCands = list.map(p => !p.written && p.hint ? cachedCandidates({ written: p.hint, ocr: true }, lang) : null);
    const hintW = (i, moves) => { const h = hintCands[i] ? scoreMoves(moves, hintCands[i]) : null; return m => h ? HINT_FLOOR + (h.find(x => x.m === m) || { s: 0 }).s : 1; };
    const ocrList = list.some(p => p.ocr);
    const stopLog = Math.log(ocrList ? STOP_SCORE_OCR : STOP_SCORE);

    let beams = [{ fen: startFen, logp: 0, path: [] }];
    let done = [];
    for (let i = 0; i < list.length; i++) {
      const next = [];
      for (const b of beams) {
        const moves = legalMoves(ChessC, b.fen);
        let scored;
        if (forced[i]) {
          const f = normalizeWritten(forced[i], 'english')[0];
          scored = moves.filter(m => m.san === forced[i] || moveKeys(m)[0][0] === f).map(m => ({ m, s: 1 }));
        }
        // Ručně vybraný tah, který po dřívější opravě není legální, se nahradí čtením z papíru
        if (!forced[i] || !scored.length) {
          let all = scoreMoves(moves, cands[i]);
          const last = b.path.length ? b.path[b.path.length - 1].m : null;
          if (ocrList) all = all.map(x => ({ m: x.m, s: x.s, p: Math.pow(humanPrior(x.m, last, i), PRIOR_A) * enginePrior(options.evals, b.fen, x.m) })).sort((a, c) => c.s * c.p - a.s * a.p || c.s - a.s);
          scored = all.filter(x => x.s >= MIN_SCORE).slice(0, 4);
          // Text z OCR: nejisté čtení nechat rozhodnout pokračováním partie, sledovat všechny podobně dobré tahy
          if (!scored.length && list[i].ocr && all[0] && all[0].s >= MIN_SCORE_OCR) scored = all.filter(x => x.s >= all[0].s * OCR_RATIO).slice(0, 3);
          // Jasná shoda: druhou možnost není třeba zkoumat (výrazně zrychlí čisté zápisy)
          if (scored.length > 1 && scored[0].s >= 0.95 && scored[1].s < 0.7) scored = scored.slice(0, 1);
          if (!scored.length && ocrList && !list[i].written && !list[i].also) { const hw = hintW(i, moves); scored = all.map(x => ({ m: x.m, s: BLANK_SCORE, p: x.p * hw(x.m) })).sort((a, c) => c.p - a.p).slice(0, 3); }
        }
        if (!scored.length) { done.push(b); continue; }
        const pmax = Math.max(...scored.map(x => x.p || 1));
        for (const x of scored) {
          next.push({ fen: fenAfter(ChessC, b.fen, x.m.san), logp: b.logp + Math.log(x.s * ((x.p || 1) / pmax)), path: b.path.concat([{ san: x.m.san, s: x.s, m: x.m }]) });
        }
      }
      if (!next.length) break;
      // Stejné pozice sloučit, nechat nejlepší
      const seen = new Map();
      next.sort((a, b) => b.logp - a.logp).forEach(n => { const k = n.fen.split(' ').slice(0, 4).join(' '); if (!seen.has(k)) seen.set(k, n); });
      // Varianty výrazně horší než nejlepší (víc než 10krát méně pravděpodobné) dál nesledovat
      const top = next[0].logp;
      beams = [...seen.values()].filter(n => n.logp >= top - 2.3).slice(0, width);
    }
    done = done.concat(beams);
    const total = b => b.logp + (list.length - b.path.length) * stopLog;
    done.sort((a, b) => (total(b) - total(a)) || (b.path.length - a.path.length));
    const best = done[0];

    // Výsledek po půltazích, s nabídkou dalších tahů pro opravu
    const g = new ChessC(startFen);
    const out = [];
    let lastMove = null;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const moves = g.moves({ verbose: true });
      const scored = scoreMoves(moves, cands[i]);
      // Pořadí pro ruční opravu: nejdřív tahy, na které sedí text, pak obvyklé tahy (i u prázdného políčka)
      const hw = hintW(i, moves);
      const ranked = scored.map(x => ({ san: x.m.san, s: x.s, p: Math.pow(humanPrior(x.m, lastMove, i), PRIOR_A) * enginePrior(options.evals, g.fen(), x.m) * hw(x.m) }))
        .sort((a, b) => (b.s + 0.02) * b.p - (a.s + 0.02) * a.p).map(x => x.san);
      const chosen = best.path[i];
      const item = {
        index: i, move_number: p.move_number, color: p.color,
        written: p.written || '', also: p.also || [], claude: p.san || '', confidence: p.confidence || '',
        missing: !!p.missing, ocr: !!p.ocr,
        san: chosen ? chosen.san : null,
        score: chosen ? chosen.s : 0,
        forced: !!(forced[i] && chosen && chosen.san === forced[i]),
        options: scored.slice(0, 8).filter(x => x.s > 0.05).map(x => ({ san: x.m.san, score: Math.round(x.s * 100) / 100 })),
        legal: moves.map(m => m.san), ranked
      };
      if (chosen) {
        const second = scored.find(x => x.m.san !== chosen.san);
        const margin = chosen.s - (second ? second.s : 0);
        if (p.claudeConfidence) item.flagged = !item.forced && (p.claudeConfidence !== 'high' || chosen.san !== p.san);
        // Text z OCR: bez ověření jen tah s jasným náskokem před druhým (měřeno na 11 fotkách: náskok 0,3 a víc je správně v 96 %)
        // nebo když text sedí na tah nejlíp, motor ho bere a druhý tah podle textu hrubě ztrácí (11 fotek: o 26 % méně kontrol, správně v 95 %)
        else if (p.ocr) {
          const lc = engineLoss(options.evals, g.fen(), chosen.m), alt = second && second.s > 0.05 ? engineLoss(options.evals, g.fen(), second.m) : null;
          const engineSure = chosen.s >= 0.2 && margin >= 0.02 && lc != null && lc <= 30 && (!second || second.s <= 0.05 || (alt != null && alt - lc >= 200));
          item.flagged = !item.forced && (chosen.s < 0.4 || margin < 0.3) && !engineSure;
        }
        else item.flagged = !item.forced && (chosen.s < 0.9 || margin < 0.08 || p.confidence === 'low' || p.confidence === 'medium' || !!p.missing ||
          (p.san && normalizeWritten(p.san, 'english')[0] !== moveKeys(moves.find(m => m.san === chosen.san))[0][0]));
        lastMove = g.move(chosen.san);
      } else {
        item.flagged = true;
      }
      out.push(item);
      if (!chosen) {
        // Zbytek jen jako přečtený text, bez pozice
        for (let j = i + 1; j < list.length; j++) {
          const q = list[j];
          out.push({ index: j, move_number: q.move_number, color: q.color, written: q.written || '', claude: q.san || '',
            confidence: q.confidence || '', missing: !!q.missing, ocr: !!q.ocr, san: null, score: 0, flagged: true, forced: !!forced[j], options: [], legal: [] });
        }
        break;
      }
    }
    const stoppedAt = out.findIndex(x => !x.san);
    return { plies: out, stoppedAt, fen: g.fen(), gameOver: g.game_over() };
  }

  /* ---------- PGN ---------- */

  const RESULTS = ['1-0', '0-1', '1/2-1/2', '*'];
  function normResult(r) {
    const t = String(r || '').replace(/\s+/g, '').replace(/½/g, '1/2').replace(/:/g, '-');
    // remíza i useknutá nebo s chybou OCR v druhé půlce (1/2-, 1/2-112)
    if (/^1\/2(-|$)/.test(t) || t === '0.5-0.5' || t === 'remis' || t === '=') return '1/2-1/2';
    return RESULTS.includes(t) ? t : '*';
  }
  // Datum ze zápisu: rok.měsíc.den nebo den.měsíc.rok (rok i dvojmístný). OCR plete 1 a 7 a v roce 0 a 9
  // (2926.77.28), proto se nemožné číslo opraví, když to jde jednoznačně.
  function normDate(d) {
    const t = String(d || '').trim();
    if (!t) return '????.??.??';
    let y, mo, da, m = t.match(/^(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})$/);
    if (m) [, y, mo, da] = m;
    else if ((m = t.match(/^(\d{1,2})\s*[.\-/]\s*(\d{1,2})\s*[.\-/ ]\s*(\d{4}|\d{2})$/))) [, da, mo, y] = m;
    else if ((m = t.match(/^(\d{4})$/))) return m[1] + '.??.??';
    else return '????.??.??';
    const fix = (v, max) => (+v >= 1 && +v <= max ? v : (+v.replace(/7/g, '1') >= 1 && +v.replace(/7/g, '1') <= max ? v.replace(/7/g, '1') : null));
    if (y.length === 2) y = '20' + y;
    else if (+y > 2099) y = /^2\d\d\d$/.test(y) ? '20' + y.slice(2) : null;
    mo = fix(mo, 12); da = fix(da, 31);
    if (!y || !mo || !da) return '????.??.??';
    return y + '.' + mo.padStart(2, '0') + '.' + da.padStart(2, '0');
  }
  function pgnEsc(v) { return String(v == null || v === '' ? '?' : v).replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }

  /** Sestaví PGN z hlavičky a seznamu tahů v SAN. */
  function buildPgn(headers, sans, options) {
    headers = headers || {};
    const h = {
      Event: headers.event, Site: headers.site, Date: normDate(headers.date), Round: headers.round,
      White: headers.white, Black: headers.black, Result: normResult(headers.result)
    };
    let txt = Object.keys(h).map(k => '[' + k + ' "' + pgnEsc(h[k]) + '"]').join('\n') + '\n';
    if (headers.white_elo) txt += '[WhiteElo "' + pgnEsc(headers.white_elo) + '"]\n';
    if (headers.black_elo) txt += '[BlackElo "' + pgnEsc(headers.black_elo) + '"]\n';
    const startFen = options && options.startFen;
    if (startFen && startFen !== START_FEN) txt += '[SetUp "1"]\n[FEN "' + startFen + '"]\n';
    const comments = (options && options.comments) || {};
    const firstBlack = startFen && startFen.split(' ')[1] === 'b';
    let num = startFen ? (parseInt(startFen.split(' ')[5], 10) || 1) : 1;
    const parts = [];
    sans.forEach((san, i) => {
      const black = (i + (firstBlack ? 1 : 0)) % 2 === 1;
      if (!black) parts.push(num + '.');
      else if (i === 0) parts.push(num + '...');
      parts.push(san);
      if (comments[i]) parts.push('{' + String(comments[i]).replace(/[{}]/g, '') + '}');
      if (black) num++;
    });
    if (options && options.tail) parts.push('{' + String(options.tail).replace(/[{}]/g, '') + '}');
    parts.push(h.Result);
    let line = '', body = '';
    parts.forEach(p => { if (line && line.length + 1 + p.length > 79) { body += line + '\n'; line = p; } else line = line ? line + ' ' + p : p; });
    body += line;
    return txt + '\n' + body + '\n';
  }

  return { START_FEN, LANGS, normalizeWritten, moveKeys, distance, orderPlies, mergeSheets, reconcile, fenKey, buildPgn, normResult, normDate, ocrVariants, setOcrStats, OCR_BASE };
});
