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
    // Hráč píše velkými písmeny i sloupce (VAE1, B4, DXC4)
    const caps = /[A-H][1-8]/.test(t) && !/[a-z]/.test(t);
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
      if (caps) s = s.replace(/[A-H]/g, c => c.toLowerCase());
      // Proměna: písmeno figury za řadou 1 nebo 8
      s = s.replace(/([18])([A-Za-zА-Яа-я]{1,2})$/, (all, rank, p) => {
        const up = p.length === 1 ? p.toUpperCase() : p;
        const m = Object.prototype.hasOwnProperty.call(map, up) ? map[up] : (l === 'english' && 'QRBN'.includes(up) ? up : null);
        return m ? rank + m : all;
      });
      // Rozlišení napsané až za polem: Je2g, Ve8(c)
      if (piece) s = s.replace(/^([a-h][1-8])([a-h1-8])$/, '$2$1');
      const keys = [(piece || '') + s];
      // D4, DC4: první písmeno může být i sloupec pěšce
      if (caps && piece && /^[A-H]/.test(t)) { if (!/^[a-h]/.test(s)) keys.pop(); keys.push(t[0].toLowerCase() + s); }
      keys.forEach(key => { if (key && !out.includes(key)) out.push(key); });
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
  const distCache = new Map();
  function similarity(cand, keys) {
    let best = 0;
    for (const [k, w] of keys) {
      if (cand === k) { if (w > best) best = w; continue; }
      if (w < 0.9) continue; // přibližné porovnání jen s plnými tvary tahu
      const len = Math.max(cand.length, k.length);
      if (Math.abs(cand.length - k.length) >= Math.max(2, len * 0.75)) continue; // vzdálenost je aspoň rozdíl délek, shoda by vyšla 0
      const pair = cand + ' ' + k; // tytéž dvojice se v partii porovnávají pořád dokola
      if (distCache.size > 50000) distCache.clear();
      if (!distCache.has(pair)) distCache.set(pair, distance(cand, k));
      const dist = distCache.get(pair);
      const s = w * 0.8 * Math.max(0, 1 - dist / Math.max(2, len * 0.75));
      if (s > best) best = s;
    }
    return best;
  }

  /* ---------- Typické záměny OCR ---------- */

  // Výchozí tabulka: znak přečtený OCR -> [[skutečný znak, váha]]; '' znamená, že znak na papíře není.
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
  /** Možná skutečná znění textu přečteného OCR, s vahou: [[text, váha]], nejpravděpodobnější první. */
  function ocrVariants(text, limit) {
    let beams = [['', 1]];
    for (const ch of String(text || '')) {
      const opts = [];
      const row = OCR_BASE[ch] || [];
      opts.push([ch, NOTATION_CHAR.test(ch) ? 1 : 0.4]);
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

  // Kandidáti jednoho půltahu: [[klíč, váha, jen přesná shoda]]
  function plyCandidates(ply, lang) {
    if (ply.texts) return readerCandidates(ply, lang);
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

  // Vlastní čtečka dává ke každému políčku víc možných čtení s logaritmem pravděpodobnosti (texts, z druhého partiáře alsoTexts).
  // Pravděpodobnosti obou listů se násobí. TEXT_WEIGHT zmenšuje rozdíly, ať může rozhodnout pokračování partie:
  // na 25 srpnových listech dalo 0,1 nejméně oprav (0,05 i 0,15 víc).
  const TEXT_WEIGHT = 0.1;
  function readerCandidates(ply, lang) {
    const sheets = [ply.texts, ply.alsoTexts].filter(Boolean).map(list => {
      const keys = new Map();
      list.forEach(([t, l]) => normalizeWritten(t, lang).forEach(k => { if (!(keys.get(k) >= l)) keys.set(k, l); }));
      return { keys, other: Math.min(-7, ...keys.values()) - 1 }; // čtení, které mezi možnými není, je ještě méně pravděpodobné
    });
    const chance = k => sum(sheets.map(s => (s.keys.has(k) ? s.keys.get(k) : s.other)));
    const all = new Set(sheets.flatMap(s => [...s.keys.keys()])), top = Math.max(...[...all].map(chance));
    // podobné tahy se hledají jen k hlavnímu čtení z každého listu, ostatní čtení platí jen přesně
    const main = new Set([ply.written].concat(ply.also || []).flatMap(t => normalizeWritten(t, lang)));
    return [...new Set([...main, ...all])].map(k => [k, 0.98 * Math.exp(TEXT_WEIGHT * (chance(k) - top)), !main.has(k)]);
  }
  const candCache = new Map();
  function cachedCandidates(p, lang) {
    const k = [lang, p.san, p.written, !!p.ocr, (p.alternatives || []).join(","), (p.also || []).join(","), p.texts, p.alsoTexts].join("|");
    if (candCache.size > 5000) candCache.clear();
    if (!candCache.has(k)) candCache.set(k, plyCandidates(p, lang));
    return candCache.get(k);
  }
  function scoreMoves(moves, cands) {
    return moves.map(m => {
      const keys = moveKeys(m);
      let s = 0;
      for (const [k, w, only] of cands) {
        if (w <= s) continue;
        const v = w * (only ? Math.max(0, ...keys.filter(x => x[0] === k).map(x => x[1])) : similarity(k, keys));
        if (v > s) s = v;
      }
      return { m, s };
    }).sort((a, b) => b.s - a.s);
  }

  // Čtečka: jaký díl pravděpodobnosti všech tahů, které jdou v pozici zahrát, připadá na tah m (0 až 1)
  function readShare(p, m, moves, lang) {
    const sheets = [p.texts, p.alsoTexts].filter(Boolean).map(list => list.map(([t, l]) => [normalizeWritten(t, lang), Math.exp(l), t.includes('x')]));
    const value = v => { const keys = moveKeys(v).filter(x => x[1] >= 0.9); return sheets.reduce((s, list) => s * (1e-4 + sum(list.filter(([t, , takes]) => (!takes || v.captured) && keys.some(x => t.includes(x[0]))).map(x => x[1]))), 1); };
    return value(m) / sum(moves.map(value));
  }

  // Pro suspicious(): zaměnitelné znaky cílového pole a o kolik musí podobný tah sedět s pokračováním líp (měřeno na 1.–4. kole srpnového turnaje)
  const LOOKALIKE = new Set(['27', '17', '14', '45', '49', '35', '56', '38', '68', 'ag', 'ce', 'bh', 'ef', 'cf', 'ad', 'dg', 'eg', 'af', 'ac', 'ae', 'fh', 'gh']);
  const FOLLOW_GAIN = 0.7, FOLLOW_STOP = Math.log(0.35);
  const follow = x => Math.log(Math.max(0.1, x.s)) - (x.empty ? NO_CAPTURE : 0); // jak zápis dalšího tahu sedí
  const TWIN_BACK = 40, NO_CAPTURE = 1; // jak daleko zpátky hledat druhou stejnou figuru; cena braní, které nemá co vzít
  // Zbytek partie musí s druhou figurou sedět skoro přesně (100 partií: správný výběr −0,1, sedm chybných −1,8 a hůř)
  const TWIN_FIT = -1;
  const followCache = new Map(); // tatáž partie se počítá na pozadí, po otevření i po každé opravě

  // Legální tahy a pozice po tahu se při každé opravě počítají znovu pro tytéž pozice; chess.js je na to pomalý.
  const movesCache = new Map(), fenCache = new Map();
  function legalMoves(C, fen) {
    if (movesCache.size > 10000) movesCache.clear();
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
  function orderPlies(plies, info) {
    const idx = p => (p.move_number - 1) * 2 + (p.color === 'b' ? 1 : 0);
    const valid = (plies || []).filter(p => p && Number.isFinite(+p.move_number) && (p.written || p.san));
    valid.forEach(p => { p.move_number = +p.move_number; p.color = p.color === 'b' ? 'b' : 'w'; });
    const last = valid.reduce((mx, p) => Math.max(mx, idx(p)), -1);
    const out = [];
    for (let i = 0; i <= last; i++) {
      const num = Math.floor(i / 2) + 1, color = i % 2 ? 'b' : 'w';
      const p = valid.find(q => idx(q) === i);
      out.push(p ? Object.assign({}, p) : { move_number: num, color, written: '', san: '', alternatives: [], confidence: 'low', missing: true });
    }
    // Za koncem partie bývá v políčkách výsledek nebo kus podpisu. Konec partie je:
    //  - výsledek zapsaný do políčka tahu (½ čte OCR i jako 7/2), tah to být nemůže,
    //  - aspoň dva prázdné řádky (4 půltahy), za kterými jsou nejvýš 2 popsaná políčka (z vlastní čtečky 3: na 159 listech ubylo 9 tahů navíc, žádný skutečný).
    const filled = p => !!(p.written || p.san);
    const text = p => (p.written || '').trim();
    let cut = out.findIndex(p => !p.san && /^(1[-:]0|0[-:]1|1\/2|7\/2|½|1\/2-(1\/2)?)$/.test(text(p)));
    if (cut >= 0 && info) info.result = normResult(text(out[cut]).replace(/^7\//, '1/'));
    if (cut < 0) cut = out.length;
    for (let i = 0, gap = 0; i < cut; i++) {
      if (filled(out[i])) { gap = 0; continue; }
      if (++gap >= 4 && out.slice(i + 1, cut).filter(filled).length <= (out[0].texts ? 3 : 2)) { cut = i - gap + 1; break; }
    }
    // Čtečka si v prázdných políčkách občas vymyslí tah: za prázdným řádkem nejvýš 3 popsaná políčka a všechna nejistá (160 listů: ubylo 33 tahů navíc, jeden skutečný)
    // Za pěti prázdnými řádky jich může být kolik chce, na krátkém pokračování jich čtečka ve vzdáleném sloupci našla 8 (203 listů: ubyly jen vymyšlené)
    for (let i = 1; i < cut - 1; i++) {
      const rest = out.slice(i + 2, cut).filter(filled);
      if (!filled(out[i]) && !filled(out[i + 1]) && (rest.length <= 3 || !out.slice(i, i + 10).some(filled)) && rest.every(p => p.texts && p.unsure)) cut = i;
    }
    out.length = cut;
    // Výsledek rozdělený do dvou políček (0 a 1) nebo nečitelný na konci
    const tail = [];
    while (out.length && !out[out.length - 1].san && /^([01]°?|=)?$/.test(text(out[out.length - 1]))) tail.unshift(text(out.pop()).replace('°', ''));
    const pair = tail.filter(Boolean).join('-');
    if (info && !info.result && (pair === '1-0' || pair === '0-1')) info.result = pair;
    return out;
  }

  /* ---------- Notace každého listu zvlášť ---------- */

  const CZECH = { K: 'K', Q: 'D', R: 'V', B: 'S', N: 'J' };
  const LANG_CZ = { english: 'anglicky', german: 'německy', polish: 'polsky', hungarian: 'maďarsky', french: 'francouzsky', spanish: 'španělsky', italian: 'italsky', dutch: 'nizozemsky', russian: 'azbukou' };
  // Azbuka přečtená latinkou; a naopak sloupce psané azbukou
  const CYRILLIC = { K: 'К', C: 'С', F: 'Ф', L: 'Л' };
  const CYRILLIC_FILES = { 'а': 'a', 'в': 'b', 'с': 'c', 'е': 'e' };
  function czechText(text, lang) {
    let t = String(text || '').trim();
    if (lang === 'russian') t = t.replace(/^[КKк][рpРP]/, 'Кр').replace(/^[KCFL]/, c => CYRILLIC[c]).replace(/[авсе]/g, c => CYRILLIC_FILES[c]);
    const map = LANGS[lang], piece = c => (map[c] ? CZECH[map[c]] : map[c]);
    const own = lang === 'russian' && t.startsWith('Кр') ? 'Кр' : /^[a-h]/.test(t) ? '' : (t[0] || '').toUpperCase(); // malé a–h je sloupec
    if (own in map) t = piece(own) + t.slice(own.length);
    return t.replace(/([18][=/(]?)(\p{L})(?=\)?[+#!?]*$)/u, (all, rank, p) => (map[p.toUpperCase()] ? rank + piece(p.toUpperCase()) : all));
  }
  /** Zápis v notaci lang -> tentýž s českými písmeny figur. */
  const toCzech = (plies, lang) => (lang === 'czech' || lang === 'slovak' ? plies : plies.map(p => {
    const caps = /^[A-H]/.test(p.written || '') && !/[a-z]/.test(p.written); // B4, BXC4: u velkých písmen může být první i sloupec
    return Object.assign({}, p, { written: czechText(p.written, lang), texts: p.texts && p.texts.map(([t, l]) => [czechText(t, lang), l]), alternatives: (p.alternatives || []).map(x => czechText(x, lang)).concat(caps ? p.written : []) });
  }));

  // Podíl písmen figur na listu, která v dané notaci něco znamenají
  function lettersKnown(plies, lang) {
    const known = Object.keys(LANGS[lang]).concat(lang === 'russian' ? Object.keys(CYRILLIC) : []);
    const letters = plies.map(p => (p.written || '').trim()).filter(t => t && !/^[0OoОa-hавсе\P{L}]/u.test(t) && (/[a-z]/.test(t) || !/^[A-H]/.test(t))).map(t => (/^[КK][рp]/.test(t) ? 'Кр' : t[0].toUpperCase()));
    return letters.length < 5 ? null : letters.filter(c => known.includes(c) || (c === 'Кр' && known.includes('K'))).length / letters.length;
  }
  const notationFit = (plies, lang, Chess) => reconcile(toCzech(plies.slice(0, 40), lang), { Chess, lang: 'czech', quick: true }).plies.reduce((sum, p) => sum + (p.san && p.written ? p.score : 0), 0);
  const OTHER_NOTATION = 0.25; // o kolik víc písmen musí jiná notace znát, než zvolená

  /**
   * List jednoho hráče převedený na česká písmena figur -> { plies, lang }. lang je zvolená notace; když se podle písmen
   * hodí výrazně líp jiná a partie s ní sedí aspoň stejně, použije se ta. Každý hráč může psát jinak.
   */
  function asCzech(plies, { Chess, lang }) {
    const chosen = LANGS[lang] ? lang : 'czech', base = lettersKnown(plies, chosen);
    let best = chosen;
    if (base !== null) {
      const share = {}; LANG_NAMES.forEach(l => { share[l] = lettersKnown(plies, l); });
      const top = LANG_NAMES.reduce((a, b) => (share[b] > share[a] ? b : a), chosen);
      if (share[top] >= base + OTHER_NOTATION && notationFit(plies, top, Chess) >= notationFit(plies, chosen, Chess)) best = top;
    }
    return { plies: toCzech(plies, best), lang: best };
  }
  /** Poznámka pro uživatele, že tahy ukazuje jinými písmeny, než jaká jsou na papíře. langs: notace listů. */
  const notationNote = langs => langs.map((l, i) => (LANG_CZ[l] ? (langs.length > 1 ? (i + 1) + '. partiář' : 'partiář') + ' je psaný ' + LANG_CZ[l] + ', písmena figur jsou převedená do češtiny' : '')).filter(Boolean).join('; ');

  const unsureShare = plies => plies.filter(p => p.unsure).length / plies.length;
  const target = p => ((p.written || '').toLowerCase().match(/[a-h][1-8]/g) || []).pop(); // cílové pole tahu, na notaci nezáleží
  const sameTargets = (a, b) => a.filter((p, i) => target(p) && b[i] && target(p) === target(b[i])).length;
  /**
   * Dva listy z jedné fotky (výstupy orderPlies). cells = kolik políček má tabulka na prvním z nich.
   * Partiáře obou hráčů vrátí jako dvě čtení; pokračování téže partie na dalším listu připojí k prvnímu; jinou partii vynechá.
   */
  function photoSheets(a, b, cells) {
    // aspoň 15 % stejných cílových polí: dva nejhůř čitelné partiáře téže partie jich měly 28 %, pokračovací list 7 %
    if (sameTargets(a, b) >= 0.15 * Math.min(a.length, b.length)) return [a, b];
    return a.length >= cells - 1 ? [renumber(a.concat(blanks(cells - a.length), b))] : [a];
  }
  const blanks = n => Array.from({ length: n }, () => ({ written: '', san: '', alternatives: [], confidence: 'low', missing: true }));
  const renumber = plies => plies.map((p, i) => Object.assign({}, p, { move_number: (i >> 1) + 1, color: i % 2 ? 'b' : 'w' }));
  // Jak dobře zápis sedí na hratelnou partii: shoda s tahem u každého půltahu, za místem, kde to dál nejde, 0
  const fitScores = (plies, options, start) => reconcile(plies, { Chess: options.Chess, lang: options.lang, quick: true, start, beam: start && 2 }).plies.map(p => (p.san && p.written ? p.score : 0));
  // Pozice před půltahem at (nebo dřív, když tam zápis dohrát nejde)
  function positionNear(plies, at, options) {
    const g = new (getChess(options))(), read = at > 0 ? reconcile(plies, { Chess: options.Chess, lang: options.lang, quick: true }).plies : [];
    let i = 0;
    while (i < at && read[i].san) g.move(read[i++].san);
    return { fen: g.fen(), at: i };
  }
  const sum = list => list.reduce((s, x) => s + x, 0);
  const fit = (plies, options) => sum(fitScores(plies, options)) / plies.length;

  /**
   * Hráč někdy zapomene zapsat tah, nebo má řádek navíc, a zbytek jeho listu je posunutý. Vloží prázdná místa nebo vynechá
   * řádky navíc, aby si stejné tahy odpovídaly. Posun nemusí platit do konce listu, hráč se může později srovnat.
   * options { Chess, lang }: jestli tah chybí na jednom listu, nebo přebývá na druhém, rozhodne, s čím jde partie líp dohrát.
   */
  const MIN_SHIFT_GAIN = 4; // o kolik shodných tahů víc musí posun přinést
  const MAX_SHIFT = 4; // půltahy
  const SURE_LEAD = 0.02; // 38 partií s uměle vynechaným nebo přidaným řádkem
  function alignSheets(a, b, options) {
    const start = [a, b], hit = (x, y) => (x && x === y ? 1 : 0);
    for (let step = 0; step < 8; step++) {
      const x = a.map(target), y = b.map(target);
      let best = null;
      for (const inA of [true, false]) for (let n = 1; n <= MAX_SHIFT; n++) {
        const [short, long] = inA ? [x, y] : [y, x];
        for (let i = short.length - 1, gain = 0; i >= 0; i--) {
          gain = Math.max(0, gain) + hit(short[i], long[i + n]) - hit(short[i], long[i]);
          if (gain < MIN_SHIFT_GAIN) continue;
          if (!best || gain > best.gain) best = { gain, inA, n, i, first: i };
          else if (gain === best.gain && inA === best.inA && n === best.n) best.first = i; // posun mohl začít kdekoli mezi first a i
        }
      }
      if (!best) break;
      const { n } = best, [short, long] = best.inA ? [a, b] : [b, a];
      let i = best.i, drop = false, tie = true;
      if (options && options.Chess) {
        // jak celé okolí posunu sedí na hratelnou partii: bez tahů navíc (row), nebo s nimi (gap, na druhém listu chybí)
        // Společný začátek stačí přehrát jednou, možná místa se zkoušejí od pozice kousek před posunem
        const { fen, at } = positionNear(mergeAligned(short.slice(0, best.first), long.slice(0, best.first)), best.first - 8, options);
        const goesOn = (i, extra) => {
          const before = mergeAligned(short.slice(0, i), long.slice(0, i)), after = mergeAligned(short.slice(i, best.i + 20), long.slice(i + n, best.i + n + 20));
          const s = fitScores(renumber(before.concat(extra, after)).slice(at), options, fen).slice(best.first - at);
          return sum(s) / s.length;
        };
        let row = -1, gap = -1, rowAt = i, gapAt = i;
        for (let k = best.first; k <= best.i; k++) {
          const without = goesOn(k, []), withExtra = goesOn(k, long.slice(k, k + n));
          if (without > row + 0.01) { row = without; rowAt = k; }
          if (withExtra > gap + 0.01) { gap = withExtra; gapAt = k; }
        }
        drop = row > gap + SURE_LEAD;
        tie = Math.abs(row - gap) <= SURE_LEAD;
        i = drop ? rowAt : gapAt;
      }
      // nerozhodně: celý řádek navíc, nečitelný a na hůř čitelném listu, je spíš zmatek v zápisu než tah, který druhý hráč zapomněl
      if (tie && n === 2 && long.slice(i, i + n).every(p => p.unsure) && unsureShare(long) > unsureShare(short)) drop = true;
      const fixed = (drop ? long : short).slice();
      if (drop) fixed.splice(i, n); else fixed.splice(i, 0, ...blanks(n));
      if (best.inA !== drop) a = renumber(fixed); else b = renumber(fixed);
    }
    return sameTargets(a, b) > sameTargets(...start) ? [a, b] : start;
  }

  /**
   * Tah, který hráč zapomněl zapsat a na druhém listu není (nebo druhý list není): zbytek zápisu pak nejde zahrát.
   * Najde, kde chybí, a dá tam prázdné políčko (gap) k doplnění. from = pořadí půltahu v původním zápisu.
   * Celý vynechaný řádek nehledá: partie jde většinou zahrát i bez něj a na 42 partiích přinesl hlavně falešné mezery.
   * Jen pro přepis od Clauda (trusted), u slabšího OCR by hledal mezery všude.
   */
  const GAP_LOOK = 24, GAP_GAIN = 4, GAP_FIT = 0.7, GAP_AFTER = 0.79;
  function fillGaps(plies, options) {
    let list = plies.map((p, i) => Object.assign({}, p, { from: i }));
    if (!plies.some(p => p.trusted)) return list;
    const insert = (l, j) => l.slice(0, j).concat(Object.assign(blanks(1)[0], { gap: true }), l.slice(j));
    const gaps = [];
    for (let l = list; gaps.length < 4;) {
      const read = reconcile(l, { Chess: options.Chess, lang: options.lang, quick: true }).plies, s = read.map(p => (p.san && p.written ? p.score : 0));
      const bad = s.findIndex((x, i) => i <= s.length - 6 && sum(s.slice(i, i + 8)) / Math.min(8, s.length - i) < GAP_FIT);
      if (bad < 0) break;
      // hraje se od pozice kousek před místem, kde to přestalo sedět
      const g = new (getChess(options))();
      let first = 0;
      while (first < bad - 8 && read[first].san) g.move(read[first++].san);
      const part = l.slice(first, bad + GAP_LOOK), start = g.fen();
      const tries = [], near = 10; // napřed jen kousek za mezeru, celý výhled jen pro tři nejlepší místa
      for (let j = Math.max(0, bad - 4 - first); j <= Math.min(part.length - 4, bad + 6 - first); j++) tries.push({ j, v: sum(fitScores(insert(part.slice(0, bad + near - first), j), options, start)) });
      tries.sort((x, y) => y.v - x.v).splice(3);
      tries.forEach(t => { t.v = sum(fitScores(insert(part, t.j), options, start)); });
      const best = tries.reduce((m, t) => (!m || t.v > m.v + 0.3 ? t : m), null);
      if (!best || best.v < sum(fitScores(part, options, start)) + GAP_GAIN) break;
      // za pravou mezerou sedí zápis hned; jinak je špatně přečtený některý dřívější tah a mezera by jen posunula zbytek
      const after = fitScores(insert(part, best.j), options, start).slice(best.j + 1, best.j + 9);
      if (sum(after) / after.length < GAP_AFTER) break;
      gaps.push(first + best.j);
      l = insert(l, first + best.j);
    }
    gaps.forEach(j => { list = insert(list, j); });
    return gaps.length ? renumber(list) : list;
  }

  /**
   * Kam se posunul půltah po novém čtení (druhý partiář ukázal vynechaný tah): paper = zápisy, ke kterým patřily ruční opravy,
   * plies = nový zápis. Vrací pro každý starý index nový, nebo -1, když nejde poznat.
   */
  function follows(paper, plies) {
    const n = paper.length, m = plies.length, clean = t => (t || '').trim();
    const texts = plies.map(p => [p.written].concat(p.also || [], (p.sheets || []).map(x => x.written)).map(clean));
    const like = (i, j) => { // stejný zápis, nebo aspoň stejné cílové pole (jiná notace, úplnější čtení)
      const t = clean(paper[i]), to = target({ written: t });
      return !t ? 0 : texts[j].includes(t) ? 3 : to && texts[j].some(x => target({ written: x }) === to) ? 2 : 0;
    };
    const best = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], like(i, j) && like(i, j) + best[i + 1][j + 1]);
    const out = new Array(n).fill(-1);
    for (let i = 0, j = 0; i < n && j < m;) {
      if (like(i, j) && best[i][j] === like(i, j) + best[i + 1][j + 1]) out[i++] = j++;
      else if (best[i][j] === best[i + 1][j]) i++; else j++;
    }
    // prázdné nebo úplně jinak přečtené políčko: podle sousedů, když se mezi nimi nic neposunulo
    const known = out.slice();
    return out.map((j, i) => {
      if (j >= 0) return j;
      let a = i, b = i;
      while (a >= 0 && known[a] < 0) a--;
      while (b < n && known[b] < 0) b++;
      const before = a < 0 ? 0 : known[a] - a, after = b < n ? known[b] - b : before;
      return before === after && i + before < m ? i + before : -1;
    });
  }

  /**
   * Dva partiáře téže partie (zápis bílého a černého): ke každému půltahu z prvního přidá čtení
   * z druhého (also). Prázdné políčko se vezme z druhého partiáře. Vstup i výstup jako orderPlies.
   * Partiář, který se s druhým z větší části neshoduje a sám jde dohrát výrazně hůř, je nečitelný a vynechá se.
   * U vlastní čtečky se nevynechává: dohrání zkazí i dobrému listu jediný špatný tah a z obou listů je méně potvrzování.
   * Jen když srovnání podle nečitelného listu posunulo ten jistější a oba dohromady pak nejdou dohrát líp, platí samotný jistější, jak je na papíře.
   */
  function mergeSheets(a, b, options) {
    const paper = [a, b];
    [a, b] = alignSheets(a, b, options);
    if (options && options.Chess && sameTargets(a, b) < Math.max(a.length, b.length) / 2) {
      if (paper.every(s => s.some(p => p.texts))) {
        const sure = unsureShare(paper[0]) <= unsureShare(paper[1]) ? 0 : 1;
        const both = mergeAligned(a, b);
        return [a, b][sure] === paper[sure] || fit(both, options) > fit(mergeAligned(...paper), options) + SURE_LEAD ? both : paper[sure];
      }
      const lead = fit(a, options) - fit(b, options);
      if (Math.abs(lead) > 0.15) return lead > 0 ? a : b;
    }
    return mergeAligned(a, b);
  }
  function mergeAligned(a, b) {
    const texts = p => p.texts || [[p.written, 0]]; // jeden list čtečkou, druhý Claudem
    const out = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const p = Object.assign({}, a[i] || b[i]), q = b[i];
      if (a[i] && q && (q.written || '').trim()) {
        p.sheets = [a[i], q];
        if (!(p.written || '').trim()) Object.assign(p, { written: q.written, texts: q.texts, confidence_value: q.confidence_value, alternatives: q.alternatives, ocr: q.ocr, confidence: q.confidence, unsure: q.unsure, trusted: q.trusted, missing: false });
        else if (p.unsure && !q.unsure) Object.assign(p, { written: q.written, texts: q.texts, confidence_value: q.confidence_value, alternatives: q.alternatives, confidence: q.confidence, unsure: false, also: [p.written], alsoTexts: q.texts && texts(p) }); // jisté čtení na druhém listu má přednost
        else Object.assign(p, { also: [q.written], alsoTexts: p.texts && texts(q) });
        p.ocr = p.ocr || q.ocr;
      }
      out.push(p);
    }
    return out;
  }

  // Záměny, kterými se listy obou hráčů běžně liší (v anglických písmenech figur): řada z pohledu soupeře, spletená figura,
  // podobné písmo. Z 30 listů srpnového turnaje; jen k potvrzení tahu, při výběru tahu čtení zhoršily.
  const SLIPS = new Set(['27', '18', '45', '36', 'BN', 'NR', 'BQ', 'NQ', 'fh', 'fg', 'dg', 'eh', 'de', 'cd', 'dh', 'gh', 'ab']);
  // Tahy, na které zápis sedí přesně
  const exactMoves = (written, moves, lang) => {
    const t = normalizeWritten(written, lang);
    return moves.filter(m => moveKeys(m).some(([k, w]) => w >= 0.9 && t.includes(k)));
  };
  /**
   * Potvrzují tah oba partiáře? Buď ho mají oba přesně, nebo jeden přesně a druhý při čtení váhal, má ho jako jiné možné čtení,
   * nebo se liší jednou běžnou záměnou. Záměna neřekne, kdo se spletl, proto platí jen s rozborem motoru (byEngine).
   */
  function sheetsAgree(p, chosen, moves, lang, byEngine) {
    if (!p.trusted || !p.sheets) return false;
    // zápis bez rozlišení (Vd8 při dvou věžích) sedí na víc tahů, sám nic nepotvrzuje
    const fits = p.sheets.map(x => exactMoves(x.written, moves, lang)), has = f => f.some(m => m.san === chosen.san), only = f => f.length === 1 && has(f);
    if (fits.every(has)) return fits.some(only);
    const slip = t => normalizeWritten(t, lang).some(c => moveKeys(chosen).some(([k, w]) => {
      if (w < 0.9 || c.length !== k.length) return false;
      const diff = [...c].map((x, i) => [x, k[i]]).filter(([x, y]) => x !== y);
      return diff.length === 1 && (CONFUSE[diff[0].join('')] || SLIPS.has(diff[0].sort().join('')));
    }));
    return p.sheets.some((x, i) => {
      const o = p.sheets[1 - i];
      return only(fits[i]) && ((!x.unsure && (o.unsure || (byEngine && slip(o.written)))) || (o.alternatives || []).some(t => has(exactMoves(t, moves, lang))));
    });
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
  // tahu doplněného do prázdného políčka (to se pak rozhodne podle pokračování partie).
  // Přepis od Sonnetu (trusted) je spolehlivější než OCR, obvyklost tahu má poloviční váhu: 4 partie po dvou listech 7 oprav místo 10
  const TRUSTED = 0.5;
  const PRIOR_A = 0.3, BLANK_SCORE = 0.3;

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
  // Jediný partiář nemá s čím porovnat: tah ke kontrole, když je tah lišící se jen častou záměnou (znak pole nebo figura) podle motoru
  // aspoň o pěšce lepší. 28 partií: 8 z 21 neoznačených chyb za 1 kontrolu na partii navíc
  const SINGLE_SLIPS = new Set(['fh', 'fg', 'bf', 'bh', 'ce', 'ae', 'dh', 'ag', '45', '27', 'de', '23', '56', 'bn', 'nr', 'nq', 'qr']);
  function betterSlip(evals, fen, m, moves) {
    const loss = engineLoss(evals, fen, m);
    return loss >= 100 && moves.some(v => {
      const diff = [v.piece + v.to, m.piece + m.to].map(x => [...x]), k = [0, 1, 2].filter(j => diff[0][j] !== diff[1][j]);
      return k.length === 1 && SINGLE_SLIPS.has([diff[0][k[0]], diff[1][k[0]]].sort().join('')) && loss - engineLoss(evals, fen, v) >= 100;
    });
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

  let lastTrace = {}; // cesta z posledního kousku
  /**
   * Hlavní funkce: z přečtených půltahů složí nejpravděpodobnější platnou partii.
   * options: { Chess, lang, forced: { [indexPůltahu]: 'SAN' }, evals, second: { plies, lang } }
   * second = jiné čtení téže partie; tah, na kterém se obě neshodnou, se označí ke kontrole (quick: samo se nekontroluje).
   * budget = kolik ms smí trvat hledání podezřelých tahů; na které nezbyl čas, mají pending a další volání naváže.
   * start = pozice, od které se hraje, když plies nejsou od začátku partie; beam = kolik cest sledovat (10).
   * Vrací { plies: [...], stoppedAt, fen } — stoppedAt je index prvního půltahu, který nešel
   * přiřadit k žádnému legálnímu tahu (nebo -1, když prošla celá partie).
   */
  function reconcile(plies, options) {
    options = options || {};
    const ChessC = getChess(options);
    const forced = options.forced || {};
    const second = options.second ? reconcile(options.second.plies, { Chess: ChessC, lang: options.second.lang, forced, evals: options.evals, quick: true }).plies : [];
    const lang = options.lang && LANGS[options.lang] ? options.lang : null;
    const list = plies;
    const cands = list.map(p => cachedCandidates(p, lang));
    const ocrList = list.some(p => p.ocr);
    const stopLog = Math.log(ocrList ? STOP_SCORE_OCR : STOP_SCORE);

    // na papíře je braní figurou, ale tah nic nebere
    const emptyCapture = (i, m) => list[i].trusted && !m.captured && (list[i].sheets || [list[i]]).some(x => /[KQRBNDVSJ].*[x:]/.test(x.written || ''));

    // Nejpravděpodobnější cesta půltahy from..to-1 z pozice fen, před kterou se hrálo last0.
    // twins: braní, které nemá co vzít, cestu zhorší; jen při hledání druhé figury, jinak rozhoduje zápis (hráč se mohl splést)
    // floor: jakmile žádná cesta nemůže mít součet follow() aspoň takový, vrátí null
    function trace(fen, last0, from, to, evals, floor, twins) {
      let beams = [{ fen, logp: 0, q: 0, path: [] }];
      let done = [];
      for (let i = from; i < to; i++) {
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
            // tah, který mají přesně oba partiáře, motor ani obvyklost nepřebije
            if (list[i].trusted && list[i].sheets) {
              const both = list[i].sheets.map(x => exactMoves(x.written, moves, lang)).reduce((a, c) => a.filter(m => c.includes(m)));
              if (both.length) all = all.filter(x => both.includes(x.m));
            }
            const last = b.path.length ? b.path[b.path.length - 1].m : last0;
            if (ocrList) all = all.map(x => ({ m: x.m, s: x.s, p: Math.pow(Math.pow(humanPrior(x.m, last, i), PRIOR_A) * enginePrior(evals, b.fen, x.m), list[i].trusted ? TRUSTED : 1) })).sort((a, c) => c.s * c.p - a.s * a.p || c.s - a.s);
            scored = all.filter(x => x.s >= MIN_SCORE).slice(0, 4);
            // Text z OCR: nejisté čtení nechat rozhodnout pokračováním partie, sledovat všechny podobně dobré tahy
            if (!scored.length && list[i].ocr && all[0] && all[0].s >= MIN_SCORE_OCR) scored = all.filter(x => x.s >= all[0].s * OCR_RATIO).slice(0, 3);
            // Jasná shoda: druhou možnost není třeba zkoumat (výrazně zrychlí čisté zápisy)
            if (scored.length > 1 && scored[0].s >= 0.95 && scored[1].s < 0.7) scored = scored.slice(0, 1);
            if (!scored.length && ocrList && !list[i].written && !list[i].also) scored = all.map(x => ({ m: x.m, s: BLANK_SCORE, p: x.p })).sort((a, c) => c.p - a.p).slice(0, 3);
          }
          if (!scored.length) { done.push(b); continue; }
          const pmax = Math.max(...scored.map(x => x.p || 1));
          for (const x of scored) {
            x.empty = twins && emptyCapture(i, x.m);
            next.push({ fen: fenAfter(ChessC, b.fen, x.m.san), logp: b.logp + Math.log(x.s * ((x.p || 1) / pmax)) - (x.empty ? NO_CAPTURE : 0), q: b.q + follow(x), path: b.path.concat([{ san: x.m.san, s: x.s, m: x.m, empty: x.empty }]) });
          }
        }
        if (!next.length) break;
        if (next.every(n => n.q < floor) && done.every(b => b.q + (to - from - b.path.length) * FOLLOW_STOP < floor)) return null;
        // Stejné pozice sloučit, nechat nejlepší
        const seen = new Map();
        next.sort((a, b) => b.logp - a.logp).forEach(n => { const k = n.fen.split(' ').slice(0, 4).join(' '); if (!seen.has(k)) seen.set(k, n); });
        // Varianty výrazně horší než nejlepší (víc než 10krát méně pravděpodobné) dál nesledovat
        const top = next[0].logp;
        beams = [...seen.values()].filter(n => n.logp >= top - 2.3).slice(0, options.beam || 10);
      }
      done = done.concat(beams);
      const total = b => b.logp + (to - from - b.path.length) * stopLog;
      done.sort((a, b) => (total(b) - total(a)) || (b.path.length - a.path.length));
      return done[0].path;
    }
    /**
     * Na stejné pole mohly dvě stejné figury a na papíře (nebo ve čtení) je ta špatná: pozná se to až později, když braní nemá co vzít
     * nebo se přepis zastaví. Vrátí se proto zpátky, zkusí druhou figuru, a když s ní zbytek sedí skoro přesně a výrazně líp, vybere ji (twin: ukáže se ke kontrole).
     */
    function fixTwins(path) {
      const last = list.length;
      for (let t = 0; t <= path.length && t < last; t++) {
        if (t < path.length && (forced[t] || !emptyCapture(t, path[t].m))) continue;
        const to = Math.min(last, t + 21), from = Math.max(0, t - TWIN_BACK);
        const fens = [options.start || START_FEN];
        for (let i = 0; i < t; i++) fens.push(fenAfter(ChessC, fens[i], path[i].san));
        const fits = (p, at) => { let q = 0; for (let k = at; k < to; k++) q += p[k - at] ? follow({ s: p[k - at].s, empty: emptyCapture(k, p[k - at].m) }) : FOLLOW_STOP; return q; };
        let found = null;
        for (let i = t - 1; i >= from; i--) {
          const m = path[i].m;
          if (forced[i] || m.piece === 'p') continue;
          for (const v of legalMoves(ChessC, fens[i])) {
            if (v.san === m.san || v.piece !== m.piece || v.to !== m.to) continue;
            const now = fits(path.slice(i + 1), i + 1), rest = trace(fenAfter(ChessC, fens[i], v.san), v, i + 1, to, options.evals, Math.max(now + FOLLOW_GAIN, TWIN_FIT), true);
            const fit = rest ? fits(rest, i + 1) : -Infinity, gain = fit >= TWIN_FIT ? fit - now : 0;
            if (gain >= FOLLOW_GAIN && (!found || gain > found.gain)) found = { i, v, gain };
          }
        }
        if (!found) continue;
        const { i, v } = found, s = scoreMoves(legalMoves(ChessC, fens[i]), cands[i]).find(x => x.m.san === v.san).s;
        path = path.slice(0, i).concat({ san: v.san, s, m: v, twin: true }, trace(fenAfter(ChessC, fens[i], v.san), v, i + 1, last, options.evals, undefined, true));
      }
      return path;
    }
    // po kouscích (budget): cesta je pro všechny kousky stejná, dokud se nezmění zápis, opravy nebo rozbor motoru
    const same = options.budget && JSON.stringify([lang, forced, list, Object.keys(options.evals || {}).length]);
    const best = { path: same && same === lastTrace.key ? lastTrace.path : (options.quick || !list.some(p => p.trusted) ? p => p : fixTwins)(trace(options.start || START_FEN, null, 0, list.length, options.evals)) };
    if (same) lastTrace = { key: same, path: best.path };

    /**
     * Přepis od Clauda napíše i špatný tah s jistotou. Tah se proto ukáže ke kontrole, když je na papíře braní a tah nic nebere,
     * nebo když podobně psaný tah (Dh5 místo Db5) sedí s dalšími 20 půltahy výrazně líp.
     */
    const deadline = options.budget ? Date.now() + options.budget : Infinity;
    function suspicious(i, fen, m, moves) {
      if (emptyCapture(i, m)) return true;
      const similar = moves.filter(v => {
        if (v.san === m.san || v.piece !== m.piece) return false;
        if (v.to === m.to) return v.piece !== 'p' || v.san.length === m.san.length;
        const diff = [0, 1].filter(k => v.to[k] !== m.to[k]);
        return diff.length === 1 && LOOKALIKE.has([v.to[diff[0]], m.to[diff[0]]].sort().join(''));
      });
      if (!similar.length) return false;
      const to = Math.min(list.length, i + 21);
      const sum = path => { let t = 0; for (let k = 0; k < to - i - 1; k++) t += path[k] ? follow(path[k]) : FOLLOW_STOP; return t; };
      // pokračování sedí skoro přesně, líp už to nejde: ušetří většinu počítání
      if (sum(best.path.slice(i + 1, to)) >= -FOLLOW_GAIN) return false;
      const key = lang + fen + m.san + list.slice(i + 1, to).map((p, k) => forced[i + 1 + k] || p.written + '/' + (p.also || '') + (p.alternatives || '')).join();
      if (followCache.size > 20000) followCache.clear();
      if (!followCache.has(key)) {
        if (Date.now() > deadline) return null;
        const path = (v, floor) => trace(fenAfter(ChessC, fen, v.san), v, i + 1, to, null, floor);
        const need = sum(path(m)) + FOLLOW_GAIN;
        followCache.set(key, need < 0 && similar.some(v => { const p = path(v, need); return !!p && sum(p) > need; }));
      }
      return followCache.get(key);
    }

    // Výsledek po půltazích, s nabídkou dalších tahů pro opravu
    const g = new ChessC(options.start);
    const out = [];
    let lastMove = null;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const moves = legalMoves(ChessC, g.fen());
      const scored = scoreMoves(moves, cands[i]);
      // Pořadí pro ruční opravu: nejdřív tahy, na které sedí text, pak obvyklé tahy (i u prázdného políčka)
      const ranked = scored.map(x => ({ san: x.m.san, s: x.s, p: Math.pow(humanPrior(x.m, lastMove, i), PRIOR_A) * enginePrior(options.evals, g.fen(), x.m) }))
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
        const next = scored.find(x => x.m.san !== chosen.san);
        const margin = chosen.s - (next ? next.s : 0);
        if (p.claudeConfidence) item.flagged = !item.forced && (p.claudeConfidence !== 'high' || chosen.san !== p.san);
        // Text z OCR: bez ověření jen tah s jasným náskokem před druhým (měřeno na 11 fotkách: náskok 0,3 a víc je správně v 96 %)
        // nebo když text sedí na tah nejlíp, motor ho bere a druhý tah podle textu hrubě ztrácí (11 fotek: o 26 % méně kontrol, správně v 95 %)
        else if (sheetsAgree(p, chosen.m, moves, lang, engineLoss(options.evals, g.fen(), chosen.m) != null)) item.flagged = false;
        // Vlastní čtečka: tah ke kontrole, když jasně nevede nad ostatními hratelnými tahy, nebo je jeho text sám velmi nejistý.
        // 25 listů na ladění, 24 na ověření: o 9 % méně kontrol než podle odstupu jako u OCR a tichých chyb 31 místo 34
        else if (p.texts) item.flagged = !item.forced && (p.confidence_value < 0.5 || readShare(p, chosen.m, moves, lang) < 0.99);
        else if (p.ocr) {
          const lc = engineLoss(options.evals, g.fen(), chosen.m), alt = next && next.s > 0.05 ? engineLoss(options.evals, g.fen(), next.m) : null;
          const engineSure = chosen.s >= 0.2 && margin >= 0.02 && lc != null && lc <= 30 && (!next || next.s <= 0.05 || (alt != null && alt - lc >= 200));
          // p.unsure: otazník od vlastního modelu (měřeno na 8 listech od Sonnetu: 14 z 27 špatných neoznačených tahů ho mělo)
          item.flagged = !item.forced && (!!p.unsure || ((chosen.s < 0.4 || margin < 0.3) && !engineSure));
        }
        else item.flagged = !item.forced && (chosen.s < 0.9 || margin < 0.08 || p.confidence === 'low' || p.confidence === 'medium' || !!p.missing ||
          (p.san && normalizeWritten(p.san, 'english')[0] !== moveKeys(moves.find(m => m.san === chosen.san))[0][0]));
        if (chosen.twin && !item.forced) item.flagged = true;
        if (!options.quick && !item.flagged && !item.forced && p.trusted) {
          const doubt = suspicious(i, g.fen(), chosen.m, moves);
          item.flagged = !!doubt || (!p.sheets && betterSlip(options.evals, g.fen(), chosen.m, moves));
          if (doubt === null && !item.flagged) item.pending = true;
        }
        if (!item.forced && second[i] && second[i].san && second[i].san !== chosen.san) item.flagged = true;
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

  /**
   * Druhá kontrola hotové partie: tahy, které prošly, ale nejspíš jsou špatně. plies = výsledek reconcile(), evals = rozbor motoru.
   * Vrací { [půltah]: důvod }:
   *   paper: SAN    na papíře je jiný tah, který jde zahrát i se zbytkem partie, a zvolený tah nesedí na žádný zápis (options.lang)
   *   better: SAN   tah lišící se jedním znakem je aspoň o pěšce lepší a zbytek partie s ním jde zahrát
   *   missed: true  hrubá chyba, kterou soupeř přehlédl (sám hned ztratil aspoň 3 pěšce); špatně může být i dřívější tah
   *   check: true   na papíře (stačí u jednoho hráče) je šach a tah ho nedává
   * 87 správných partií: 0,7 zbytečných upozornění na partii a 0,3 kvůli šachu; z 522 podstrčených záměn upozorní na 57 % (na tah nebo do 6 půltahů za ním).
   */
  const DOUBT_LOSS = 100, MISSED_LOSS = 300, DECIDED = 1000;
  function secondLook(plies, evals, options) {
    const ChessC = getChess(options), g = new ChessC(), sans = plies.map(p => p.san), out = {};
    let lost = 0;
    for (let i = 0; i < plies.length; i++) {
      const fen = g.fen(), moves = g.moves({ verbose: true }), m = g.move(sans[i]);
      if (!m) break;
      if (!/[+#]/.test(m.san) && [plies[i].written].concat(plies[i].also || []).some(w => /[+#]/.test(w || ''))) out[i] = { check: true };
      const goesOn = v => { const t = new ChessC(fen); t.move(v.san); return sans.slice(i + 1).every(s => t.move(s, { sloppy: true })); };
      const read = [plies[i].written].concat(plies[i].also || []).map(w => exactMoves(w || '', moves, options.lang));
      const paper = !read.some(r => r.some(v => v.san === m.san)) && read.filter(r => r.length === 1).map(r => r[0]).find(goesOn);
      if (paper) out[i] = { paper: paper.san };
      const loss = engineLoss(evals, fen, m), before = lost;
      lost = loss;
      if (!(loss >= DOUBT_LOSS)) continue;
      const best = Math.max.apply(null, Object.values(evals[fenKey(fen)]));
      if (Math.abs(best) >= DECIDED && Math.abs(best - loss) >= DECIDED) continue; // rozhodnutá partie: ztráta nic neříká
      const better = moves.map(v => ({ v, loss: engineLoss(evals, fen, v) }))
        .filter(x => loss - x.loss >= DOUBT_LOSS && (x.v.piece === 'p') === (m.piece === 'p') && [...x.v.piece + x.v.to].filter((c, k) => c !== (m.piece + m.to)[k]).length === 1)
        .sort((a, b) => a.loss - b.loss)
        .find(x => goesOn(x.v));
      if (paper) continue;
      if (better) out[i] = { better: better.v.san };
      else if (loss >= MISSED_LOSS && before >= MISSED_LOSS && !out[i - 1]) out[i - 1] = { missed: true };
    }
    return out;
  }

  /* ---------- PGN ---------- */

  const RESULTS = ['1-0', '0-1', '1/2-1/2', '*'];
  function normResult(r) {
    const t = String(r || '').toLowerCase().replace(/\s+/g, '').replace(/½/g, '1/2').replace(/[:–—−]/g, '-').replace(/,/g, '.');
    // remíza i useknutá nebo s chybou OCR v druhé půlce (1/2-, 1/2-112)
    if (/^1\/2(-|$)/.test(t) || t === '0.5-0.5' || /^rem[ií](s|za)$/.test(t) || t === '=') return '1/2-1/2';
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
    if (!y || !mo || !da || new Date(Date.UTC(y, mo - 1, da)).getUTCDate() !== +da) return '????.??.??'; // i 31. února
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
    return txt + '\n' + movetext(sans, h.Result, options) + '\n';
  }

  /** Tahy s čísly, komentáři a výsledkem, zalomené na 79 znaků. options: { comments: { půltah: text }, tail } */
  function movetext(sans, result, options) {
    const comments = (options && options.comments) || {};
    const parts = [];
    sans.forEach((san, i) => {
      if (i % 2 === 0) parts.push(i / 2 + 1 + '.');
      parts.push(san);
      if (comments[i]) parts.push('{' + String(comments[i]).replace(/[{}]/g, '') + '}');
    });
    if (options && options.tail) parts.push('{' + String(options.tail).replace(/[{}]/g, '') + '}');
    parts.push(result);
    let line = '', body = '';
    parts.forEach(p => { if (line && line.length + 1 + p.length > 79) { body += line + '\n'; line = p; } else line = line ? line + ' ' + p : p; });
    return body + line;
  }

  return { normalizeWritten, asCzech, toCzech, notationNote, orderPlies, photoSheets, alignSheets, mergeSheets, fillGaps, follows, reconcile, secondLook, fenKey, buildPgn, movetext, normResult, normDate, ocrVariants };
});
