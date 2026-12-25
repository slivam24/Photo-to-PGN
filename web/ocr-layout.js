/*
 * Photo-to-PGN: rozložení partiáře z výsledku OCR (Google Cloud Vision).
 *
 * OCR vrací jen znaky a jejich polohu na fotce. Tady se z toho pozná, který zápis patří
 * ke kterému tahu a barvě. Využívá se to, co OCR čte spolehlivě, protože je to vytištěné:
 *  - čísla tahů (1, 2, 3 … 40) v číselných sloupcích dají polohu řádků,
 *  - nadpisy sloupců (Bílý / Černý, White / Black, Weiss / Schwarz) dají polohu sloupců.
 * Funguje tak pro české formuláře (číslo vlevo, pak bílý a černý) i pro formuláře s číslem
 * uprostřed (bílý vlevo, černý vpravo).
 *
 * Licence: GNU GPL 3 nebo novější.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OcrLayout = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const strip = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function lev(a, b) {
    const d = [];
    for (let i = 0; i <= a.length; i++) { d.push([i]); for (let j = 1; j <= b.length; j++) d[i][j] = i ? 0 : j; }
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  const WHITE = ['bily', 'white', 'weiss', 'biale', 'feher', 'blancs'];
  const BLACK = ['cerny', 'black', 'schwarz', 'czarne', 'fekete', 'noirs'];
  function labelKind(text) {
    const t = strip(text).replace(/[^a-z]/g, '');
    if (t.length < 4 || t.length > 8) return null;
    const dist = list => Math.min(...list.map(w => lev(t, w) - (w.length > 4 ? 2 : 1)));
    const dw = dist(WHITE), db = dist(BLACK);
    if (Math.min(dw, db) > 0 || dw === db) return null;
    return dw < db ? 'w' : 'b';
  }

  function boxOf(bb, turn) {
    const v = (bb.vertices || []).map(q => (turn || (p => p))({ x: q.x || 0, y: q.y || 0 }));
    const xs = v.map(q => q.x), ys = v.map(q => q.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return { x0, x1, y0, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  }

  /** Slova a znaky z odpovědi Vision (images:annotate, DOCUMENT_TEXT_DETECTION). */
  function wordsFrom(response) {
    const words = [];
    const fta = response && response.fullTextAnnotation;
    if (!fta) return words;
    fta.pages.forEach(page => {
      const k = uprightTurn(page), turn = TURNS[k](page.width || 0, page.height || 0);
      words.quarter = k;
      page.blocks.forEach(b => b.paragraphs.forEach(p => p.words.forEach(w => {
        const symbols = w.symbols.map(s => Object.assign(boxOf(s.boundingBox, turn), { t: s.text, conf: s.confidence == null ? 1 : s.confidence }));
        words.push(Object.assign(boxOf(w.boundingBox, turn), { text: symbols.map(s => s.t).join(''), symbols, conf: w.confidence == null ? 1 : w.confidence }));
      })));
    });
    return words;
  }

  // Fotka na šířku: Vision dává rohy slova v pořadí čtení, takže směr od 1. ke 2. rohu ukazuje, kam běží text.
  // Podle převažujícího směru vrátí funkci, která souřadnice otočí tak, aby se text četl zleva doprava.
  // Otočení souřadnic o k čtvrtotáček (k = 1: text běžel dolů, fotka leží na boku)
  const TURNS = [() => null, (W, H) => q => ({ x: q.y, y: W - q.x }), (W, H) => q => ({ x: W - q.x, y: H - q.y }), (W, H) => q => ({ x: H - q.y, y: q.x })];
  function uprightTurn(page) {
    const votes = [0, 0, 0, 0]; // text běží doprava, dolů, doleva, nahoru
    page.blocks.forEach(b => b.paragraphs.forEach(p => p.words.forEach(w => {
      const v = (w.boundingBox && w.boundingBox.vertices) || [];
      if (v.length < 2 || w.symbols.length < 2) return;
      const dx = (v[1].x || 0) - (v[0].x || 0), dy = (v[1].y || 0) - (v[0].y || 0);
      votes[Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : (dy >= 0 ? 1 : 3)]++;
    })));
    const k = votes.indexOf(Math.max(...votes));
    const W = page.width || 0, H = page.height || 0;
    return k;
  }

  /* ---------- Číselné sloupce: řádky tahů ---------- */

  // Kandidáti na vytištěná čísla tahů: samostatná čísla 1–99, nebo číslo na začátku slova ("2f4")
  function numberTokens(words) {
    const out = [];
    words.forEach(w => {
      const m = w.text.match(/^(\d{1,2})(?=\D|$)/);
      if (!m) return;
      const n = +m[1];
      if (n < 1 || n > 99) return;
      const syms = w.symbols.slice(0, m[1].length);
      const b = { x0: Math.min(...syms.map(s => s.x0)), x1: Math.max(...syms.map(s => s.x1)), y0: Math.min(...syms.map(s => s.y0)), y1: Math.max(...syms.map(s => s.y1)) };
      out.push({ n, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, x0: b.x0, x1: b.x1, h: b.y1 - b.y0, pure: m[1].length === w.text.length, word: w, len: m[1].length });
    });
    return out;
  }

  // Najde sloupce s čísly tahů: přímka y = a + b·n, na které leží aspoň 5 čísel
  function findNumberColumns(tokens) {
    const cols = [];
    let rest = tokens.slice();
    for (let guard = 0; guard < 12 && rest.length >= 5; guard++) {
      let best = null;
      for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) {
        const p = rest[i], q = rest[j];
        if (p.n === q.n || Math.abs(p.cx - q.cx) > 3 * Math.max(p.h, q.h, 8)) continue;
        const b = (q.cy - p.cy) / (q.n - p.n);
        if (b < 4) continue; // řádky jdou shora dolů a mají nějakou výšku
        const a = p.cy - b * p.n;
        const xs = (p.cx + q.cx) / 2;
        const inl = rest.filter(t => Math.abs(a + b * t.n - t.cy) < 0.3 * b && Math.abs(t.cx - xs) < Math.max(2.5 * b, 30));
        // jedno číslo na řádek
        const uniq = new Set(inl.map(t => t.n));
        if (uniq.size >= 5 && (!best || uniq.size > best.count || (uniq.size === best.count && inl.filter(t => t.pure).length > best.pure)))
          best = { a, b, count: uniq.size, pure: inl.filter(t => t.pure).length, inl };
      }
      if (!best) break;
      // zpřesnit přímku metodou nejmenších čtverců
      const ins = best.inl;
      const mn = ins.reduce((s, t) => s + t.n, 0) / ins.length, my = ins.reduce((s, t) => s + t.cy, 0) / ins.length;
      const sxx = ins.reduce((s, t) => s + (t.n - mn) ** 2, 0), sxy = ins.reduce((s, t) => s + (t.n - mn) * (t.cy - my), 0);
      const b = sxx ? sxy / sxx : best.b, a = my - b * mn;
      const ns = ins.map(t => t.n);
      let from = Math.min(...ns), to = Math.max(...ns);
      // Formuláře mají bloky po 10 řádcích (1–20, 21–40, 1–30 …); doplnit nepřečtená čísla na okrajích
      from = Math.floor((from - 1) / 10) * 10 + 1;
      to = Math.ceil(to / 10) * 10;
      const xs = ins.map(t => t.cx).sort((p, q) => p - q);
      cols.push({ a, b, from, to, x: xs[Math.floor(xs.length / 2)], x0: Math.min(...ins.map(t => t.x0)), x1: Math.max(...ins.map(t => t.x1)), tokens: ins });
      rest = rest.filter(t => !ins.includes(t));
    }
    return cols;
  }

  // Sloupce rozdělí na listy (na jednom listu se čísla tahů neopakují) a vybere, co patří k partii:
  // list, kde je zapsaný i poslední řádek, pokračuje dalším listem od tahu 1 (pokračovací partiář,
  // tahy se přečíslují); jinak zůstane jen list s nejvíc přečtenými čísly (druhý list je kopie nebo omyl).
  // Sloupce vynechaného listu zůstanou označené dropped, aby jeho text nepadl do vybraného listu.
  function arrangeSheets(cols, words) {
    if (!cols.length) return cols;
    cols.sort((p, q) => q.tokens.length - p.tokens.length);
    const B = cols[0].b, top = c => c.a + c.b * c.from;
    const sheets = [];
    cols.filter(c => Math.abs(c.b / B - 1) < 0.25).forEach(c => {
      const fits = s => s.every(k => !(c.from <= k.to && k.from <= c.to) && (c.x - k.x) * (c.from - k.from) > 0 &&
        Math.abs(top(c) - top(k)) < 3 * B && Math.abs(c.x - k.x) < 15 * B * Math.max(1, Math.round(Math.abs(c.from - k.from) / (k.to - k.from + 1))));
      const s = sheets.find(fits);
      if (s) s.push(c); else sheets.push([c]);
    });
    const printed = new Set();
    cols.forEach(c => c.tokens.forEach(t => t.word.symbols.slice(0, t.len).forEach(sy => printed.add(sy))));
    const filled = s => {
      const c = s.reduce((p, q) => (q.to > p.to ? q : p)), y = c.a + c.b * c.to;
      return words.some(w => w.symbols.some(sy => !printed.has(sy) && Math.abs(sy.cy - y) < 0.5 * c.b && sy.cx > c.x1 && sy.cx < c.x1 + 4 * c.b));
    };
    const tokens = s => s.reduce((n, c) => n + c.tokens.length, 0);
    const pos = s => Math.min(...s.map(c => c.x0)) + 0.01 * Math.min(...s.map(top));
    const full = sheets.filter(filled).sort((p, q) => pos(p) - pos(q));
    const order = full.concat(sheets.filter(s => !full.includes(s)).sort((p, q) => tokens(q) - tokens(p)));
    // shortcut: dvě kopie téže dlouhé partie (obě s vyplněným posledním řádkem) se slijí za sebe; řešit, až se taková fotka objeví
    const out = order[0].slice();
    for (let i = 1, off = 0; i < order.length && filled(order[i - 1]) && order[i].some(c => c.from === 1); i++) {
      off += Math.max(...order[i - 1].map(c => c.to));
      order[i].forEach(c => { c.from += off; c.to += off; c.a -= c.b * off; c.tokens.forEach(t => { t.n += off; }); out.push(c); });
    }
    order.filter(s => !s.some(c => out.includes(c)) && s.some(c => c.from === 1) && tokens(s) >= 10)
      .forEach(s => s.forEach(c => { c.dropped = true; out.push(c); }));
    return out.sort((p, q) => p.from - q.from);
  }

  /* ---------- Sloupce bílý / černý ---------- */

  function findLabels(words) {
    return words.map(w => ({ w, kind: labelKind(w.text) })).filter(x => x.kind).map(x => Object.assign({}, x.w, { kind: x.kind }));
  }

  // Ke každému číselnému sloupci najde dvojici nadpisů Bílý a Černý těsně nad tabulkou
  function assignColumns(numCols, labels) {
    const used = new Set();
    numCols.forEach(c => {
      const top = c.a + c.b * c.from;
      const near = labels.filter(l => l.cy < top - 0.3 * c.b && l.cy > top - 3.5 * c.b && !used.has(l));
      const others = numCols.filter(o => o !== c).map(o => o.x);
      let best = null;
      near.filter(l => l.kind === 'w').forEach(w => near.filter(l => l.kind === 'b').forEach(b => {
        if (b.cx <= w.cx || Math.abs(w.cy - b.cy) > 0.8 * c.b) return;
        const lo = Math.min(w.cx, c.x), hi = Math.max(b.cx, c.x);
        if (others.some(ox => ox > lo && ox < hi)) return;
        const score = Math.abs(w.cx - c.x) + Math.abs(b.cx - c.x) + 2 * (top - Math.max(w.cy, b.cy));
        if (!best || score < best.score) best = { w, b, score };
      }));
      if (best) { used.add(best.w); used.add(best.b); c.white = best.w.cx; c.black = best.b.cx; return; }
      // Bez nadpisů: běžný český formulář, bílý a černý vpravo od čísla, každý zhruba stejně široký
      const next = others.filter(ox => ox > c.x).sort((p, q) => p - q)[0];
      const width = next ? (next - c.x1) / 2 : Math.max(c.b * 4, 60);
      c.white = c.x1 + width / 2; c.black = c.x1 + width * 1.5;
      c.guessed = true;
    });
    return numCols;
  }

  /**
   * Hlavní funkce: z odpovědi Vision vytvoří půltahy { move_number, color, written, confidence }.
   * Vrací { plies, columns, headers, words }.
   */
  function layout(response) { return layoutWords(wordsFrom(response)); }

  // Změřeno na 12 fotkách a 4 společných: táž partie aspoň 0,187, různé partie nejvýš 0,167 (166 dvojic)
  const SAME_GAME = 0.177;
  // Podobnost dvou čtení téhož zápisu: průměr přes políčka přečtená na obou listech (0–1)
  function similarity(a, b) {
    const other = new Map(b.map(p => [p.move_number + p.color, strip(p.written)]));
    const s = a.filter(p => other.has(p.move_number + p.color)).map(p => {
      const w = strip(p.written), t = other.get(p.move_number + p.color);
      return 1 - lev(w, t) / Math.max(w.length, t.length, 1);
    });
    return s.length < 10 ? 0 : s.reduce((x, y) => x + y, 0) / s.length;
  }

  /**
   * Partiáře obou hráčů vedle sebe na jedné fotce: vrátí [levý, pravý], každý jako layout() se souřadnicemi
   * od svého levého okraje a s výřezem crop { x0, x1 } v narovnané fotce. Jinak [layout(response)].
   * shortcut: listy pod sebou se nerozdělí (zůstane jeden jako dřív); doplnit, až je tak bude někdo fotit
   */
  function layoutSheets(response) {
    const words = wordsFrom(response), one = layout(response);
    const cols = findNumberColumns(numberTokens(words)), B = cols.length && cols[0].b;
    const row = cols.filter(c => Math.abs(c.b / B - 1) < 0.25).sort((p, q) => p.x - q.x);
    // Druhý list začíná tam, kde se čísla tahů zleva doprava přestanou zvyšovat
    const k = row.findIndex((c, i) => i && c.from <= row[i - 1].from);
    if (k < 0) return [one];
    const c = assignColumns(row, findLabels(words))[k];
    const x = Math.round(Math.min(c.x0, c.white - Math.abs(c.black - c.white) / 2) - c.b); // číslo tahu může být i uprostřed
    const shift = o => Object.assign({}, o, { x0: o.x0 - x, x1: o.x1 - x, cx: o.cx - x });
    const left = words.filter(w => w.cx < x), right = words.filter(w => w.cx >= x).map(w => Object.assign(shift(w), { symbols: w.symbols.map(shift) }));
    left.quarter = right.quarter = words.quarter;
    const a = layoutWords(left), b = layoutWords(right);
    // Jiná partie nebo pokračovací list: nechat na arrangeSheets
    if (a.error || b.error || similarity(a.plies, b.plies) < SAME_GAME) return [one];
    a.crop = { x0: 0, x1: x }; b.crop = { x0: x };
    return [a, b];
  }

  function layoutWords(words) {
    const allCols = assignColumns(arrangeSheets(findNumberColumns(numberTokens(words)), words), findLabels(words));
    const numCols = allCols.filter(c => !c.dropped);
    if (!numCols.length) return { plies: [], columns: [], headers: headerInfo(words, null), words, error: 'Na fotce se nepodařilo najít čísla tahů.' };
    const numberSyms = new Set();
    allCols.forEach(c => c.tokens.forEach(t => t.word.symbols.slice(0, t.len).forEach(s => numberSyms.add(s))));
    const tableTop = Math.min(...numCols.map(c => c.a + c.b * (c.from - 0.5)));
    const tableBottom = Math.max(...numCols.map(c => c.a + c.b * (c.to + 0.5)));
    const labelWords = new Set(findLabels(words).map(l => l.text + '@' + l.cx + ',' + l.cy));
    // Geometrie pro šikmou nebo perspektivně zkreslenou fotku:
    //  - sklon sloupců: poloha čísla tahu ve sloupci x = xc + xd·n,
    //  - sklon řádků: řádek k v levém bloku a řádek k v pravém bloku leží na stejné tištěné čáře.
    allCols.forEach(c => {
      const ts = c.tokens, mn = ts.reduce((a, t) => a + t.n, 0) / ts.length, mx = ts.reduce((a, t) => a + t.cx, 0) / ts.length;
      const sxx = ts.reduce((a, t) => a + (t.n - mn) ** 2, 0);
      c.xd = sxx ? ts.reduce((a, t) => a + (t.n - mn) * (t.cx - mx), 0) / sxx : 0;
      c.xc = mx - c.xd * mn;
    });
    const numX = (c, n) => c.xc + c.xd * n;
    const numY = (c, n) => c.a + c.b * n;
    function slopeAt(c, n) {
      const k = n - c.from;
      const partners = numCols.filter(p => p !== c && p.to - p.from === c.to - c.from);
      if (!partners.length) return globalSlope;
      const p = partners.sort((u, v) => Math.abs(numX(v, v.from) - numX(c, c.from)) - Math.abs(numX(u, u.from) - numX(c, c.from)))[0];
      const m = p.from + k, dx = numX(p, m) - numX(c, n);
      return Math.abs(dx) > 1 ? (numY(p, m) - numY(c, n)) / dx : 0;
    }
    let globalSlope = 0;
    globalSlope = numCols.length > 1 ? slopeAt(numCols[0], numCols[0].from + Math.round((numCols[0].to - numCols[0].from) / 2)) : 0;
    const rowY = (c, n, x) => numY(c, n) + slopeAt(c, n) * (x - numX(c, n));
    const colX = (c, x0, n) => x0 + c.xd * (n - (c.from - 1));

    // číslice v kterémkoli číselném sloupci je vytištěné číslo tahu
    const printedNumber = s => /\d/.test(s.t) && numCols.some(c => { const n = Math.round((s.cy - c.a) / c.b), x = numX(c, n), half = (c.x1 - c.x0) / 2 + 0.3 * c.b; return Math.abs(s.cx - x) < half; });

    // Čas u tahu (1:30, 1.30, 130) na formulářích s kolonkou na čas: do textu tahu nepatří.
    // Tah má nejvýš dvě číslice za sebou, čas aspoň tři. Splyne-li čas s tahem (e41:30), první číslice patří tahu.
    const timeSyms = new Set();
    words.forEach(word => {
      // bez vytištěného čísla tahu, které OCR někdy slije s tahem (4 a g3 jako 493)
      const syms = word.symbols.filter(sy => !numberSyms.has(sy) && !printedNumber(sy)), w = { symbols: syms, text: syms.map(sy => sy.t).join('') };
      const re = /[0-9][0-9:.,]*/g;
      let m;
      while ((m = re.exec(w.text))) {
        const digits = m[0].replace(/[^0-9]/g, '');
        if (digits.length < 3 || /^0+$/.test(digits)) continue;
        const skip = digits.length >= 4 && m.index > 0 && /[a-h]/i.test(w.text[m.index - 1]) ? 1 : 0;
        // Čas má nejvýš 4 číslice; co za ním následuje, bývá další tah (1:31 a g6 přečteno jako 131096)
        const t = m[0].slice(skip), len = (t.match(/^\d{1,2}[:.,]\d{2}|^\d{1,4}/) || [t])[0].length;
        w.symbols.slice(m.index + skip, m.index + skip + len).forEach(sy => timeSyms.add(sy));
      }
    });
    // Sloupce bez nadpisů: rovnoměrný odhad upřesnit podle toho, kde v bloku opravdu je text tahů
    // (dvě skupiny podle vodorovné polohy). Bez toho kolonky na čas posunou černý tah k bílému.
    numCols.filter(c => c.guessed).forEach(c => {
      const next = numCols.filter(o => o.x > c.x).map(o => o.x).sort((p, q) => p - q)[0];
      const xs = [];
      words.forEach(w => {
        if (labelWords.has(w.text + '@' + w.cx + ',' + w.cy)) return;
        w.symbols.forEach(sy => {
          if (numberSyms.has(sy) || timeSyms.has(sy)) return;
          const n = Math.round((sy.cy - c.a) / c.b);
          const x = sy.cx - c.xd * (n - (c.from - 1));
          if (n >= c.from && n <= c.to && x > c.x && (next == null || x < next)) xs.push(x); // c.x1 bývá zkreslené číslem slitým s tahem
        });
      });
      let wx = c.white, bx = c.black;
      for (let k = 0; k < 10; k++) {
        const W = xs.filter(x => Math.abs(x - wx) <= Math.abs(x - bx)), B = xs.filter(x => Math.abs(x - wx) > Math.abs(x - bx));
        if (W.length < 5 || B.length < 5) return;
        wx = W.reduce((a, x) => a + x, 0) / W.length; bx = B.reduce((a, x) => a + x, 0) / B.length;
      }
      c.white = wx; c.black = bx;
    });

    const cells = new Map();
    words.forEach(w => {
      // patička formuláře (www.partiare.cz) do tahů nepatří
      if (labelWords.has(w.text + '@' + w.cx + ',' + w.cy) || /www|https?:|\.(cz|sk|com|org|de)\b/i.test(w.text)) return;
      w.symbols.forEach(s => {
        if (numberSyms.has(s) || timeSyms.has(s)) return;
        // číslice v kterémkoli číselném sloupci je vytištěné číslo tahu
        if (printedNumber(s)) return;
        // nejbližší řádek a sloupec bílý/černý ze všech bloků
        let best = null;
        allCols.forEach(c => {
          let n0 = Math.round((s.cy - c.a) / c.b), n = null, dy = Infinity;
          for (let k = n0 - 2; k <= n0 + 2; k++) {
            const d = Math.abs(s.cy - rowY(c, k, s.cx));
            if (d < dy) { dy = d; n = k; }
          }
          if (n < c.from || n > c.to || dy > 0.75 * c.b) return;
          [['w', colX(c, c.white, n)], ['b', colX(c, c.black, n)]].forEach(([color, x]) => {
            const d = Math.abs(s.cx - x);
            if (!best || d < best.d) best = { d, n, color, c };
          });
        });
        if (!best || best.c.dropped) return;
        const key = best.n + best.color;
        if (!cells.has(key)) cells.set(key, { move_number: best.n, color: best.color, syms: [] });
        cells.get(key).syms.push(s);
      });
    });
    let plies = [...cells.values()].map(c => {
      c.syms.sort((p, q) => p.cx - q.cx);
      const text = c.syms.map(s => s.t).join('');
      const conf = Math.min(...c.syms.map(s => s.conf));
      return { move_number: c.move_number, color: c.color, written: text, san: '', alternatives: [], ocr: true, ocrConfidence: Math.round(conf * 100) / 100,
        confidence: conf > 0.85 ? 'high' : conf > 0.6 ? 'medium' : 'low' };
    });
    // Text, který se za tah nepovažuje (bez a–h a 1–8, čas, vytištěné číslo), zůstane u prázdného políčka jako slabá nápověda:
    // „565“ bývá Sb5, „K“ král (scoresheet-core.js, HINT_FLOOR).
    const hints = new Map();
    plies.filter(p => !(/[a-h1-8]/i.test(p.written) || /^[0O]/.test(p.written))).forEach(p => hints.set(p.move_number + p.color, p.written));
    plies = plies.filter(p => /[a-h1-8]/i.test(p.written) || /^[0O]/.test(p.written))
      .sort((p, q) => p.move_number - q.move_number || (p.color === 'w' ? -1 : 1));
    // Obdélník řádku tahu n (číslo, bílý a černý tah) v narovnaných souřadnicích, pro výřez z fotky
    function rowBox(n) {
      const c = numCols.find(q => n >= q.from && n <= q.to);
      if (!c) return null;
      const xa = Math.min(numX(c, n), colX(c, c.white, n)) - c.b, xb = Math.max(colX(c, c.white, n), colX(c, c.black, n)) + Math.abs(c.black - c.white) * 0.6;
      const ya = rowY(c, n, xa), yb = rowY(c, n, xb);
      return { x0: xa, x1: xb, y0: Math.min(ya, yb) - 0.6 * c.b, y1: Math.max(ya, yb) + 0.6 * c.b };
    }
    // Políčko půltahu v narovnaných souřadnicích (pro zvýraznění na fotce)
    function cellBox(n, color) {
      const c = numCols.find(q => n >= q.from && n <= q.to);
      if (!c) return null;
      const half = Math.abs(c.black - c.white) / 2, x = colX(c, color === 'b' ? c.black : c.white, n), y = rowY(c, n, x);
      return { x0: x - 1.1 * half, x1: x + 1.1 * half, y0: y - 0.7 * c.b, y1: y + 0.7 * c.b };
    }
    // Slova z tabulky tahů pro odeslání oprav, bez hlavičky se jmény (layout z nich dá stejné půltahy;
    // ověřeno na 12 fotkách). Formát: [text, x0, y0, x1, y1, [[znak, x0, y0, x1, y1, jistota]…]]
    function tableWords() {
      const boxes = [];
      // řádek o kus širší, ať se vejde i text přetékající přes čáru (rozhoduje o rozdělení sloupců)
      numCols.forEach(c => { for (let n = c.from; n <= c.to; n++) { const b = rowBox(n); boxes.push({ x0: b.x0 - c.b, x1: b.x1 + c.b, y0: b.y0 - c.b, y1: b.y1 + c.b }); } });
      const r = v => Math.round(v);
      return words.filter(w => labelKind(w.text) || boxes.some(b => w.cx >= b.x0 && w.cx <= b.x1 && w.cy >= b.y0 && w.cy <= b.y1))
        .map(w => [w.text, r(w.x0), r(w.y0), r(w.x1), r(w.y1), w.symbols.map(q => [q.t, r(q.x0), r(q.y0), r(q.x1), r(q.y1), Math.round(q.conf * 100) / 100])]);
    }
    // nápověda z textu zahozeného jako čas nebo číslo tahu ve stejném políčku
    words.forEach(w => w.symbols.forEach(s => {
      if (!(timeSyms.has(s) || numberSyms.has(s) || printedNumber(s))) return;
      const keys = new Set();
      numCols.forEach(c => { for (const color of ['w', 'b']) { const n = Math.round((s.cy - c.a) / c.b), b = n >= c.from && n <= c.to && cellBox(n, color);
        if (b && s.cx > b.x0 && s.cx < b.x1 && s.cy > b.y0 && s.cy < b.y1 && !cells.has(n + color)) keys.add(n + color); } });
      keys.forEach(k => hints.set(k, (hints.get(k) || '') + s.t));
    }));

    return { plies, hints, quarter: words.quarter || 0, rowBox, cellBox, tableWords, columns: numCols.map(c => ({ from: c.from, to: c.to, x: c.x, rowHeight: c.b, white: c.white, black: c.black, guessed: !!c.guessed })),
      headers: headerInfo(words, tableTop), result: resultInfo(words, tableBottom, numCols), words };
  }

  /* ---------- Hlavička partie ---------- */

  const HEAD = [
    ['white', /^(b[ií]l[ýy]|white|weiss)/i],
    ['black', /^([čc]ern[ýy]|black|schwarz)/i],
    ['event', /^(turnaj|sout[eě][žz]|tournament|turnier|event)/i],
    ['site', /^(m[ií]sto|site|ort)/i],
    ['date', /^(datum|date)/i],
    ['round', /^(kolo|round|runde)/i],
    ['result', /^(v[ýy]sledek|result|ergebnis)/i]
  ];
  function headerInfo(words, tableTop) {
    const area = words.filter(w => tableTop == null || w.cy < tableTop);
    const lines = [];
    area.slice().sort((p, q) => p.cy - q.cy).forEach(w => {
      const line = lines.find(l => Math.abs(l.cy - w.cy) < Math.max(l.h, w.h) * 0.6);
      if (line) { line.words.push(w); line.cy = (line.cy * (line.words.length - 1) + w.cy) / line.words.length; }
      else lines.push({ cy: w.cy, h: w.h, words: [w] });
    });
    const out = {};
    lines.forEach(l => {
      l.words.sort((p, q) => p.cx - q.cx);
      let cur = null;
      l.words.forEach(w => {
        const t = w.text.replace(/[.:…_-]+$/, '');
        const kind = labelKind(t);
        const lab = (kind ? [kind === 'w' ? 'white' : 'black'] : null) || HEAD.find(([, re]) => re.test(t)) ||
          (/^(výk|vyk|elo|třída|trida|utk[aá]n[ií]|mr)$/i.test(strip(t)) || /^(výk|vyk)/i.test(t) ? ['skip'] : null);
        // spojky a části nadpisů ("Místo a datum", "Turnaj - zápas")
        if (/^(a|-|–|,|z[aá]pas|match)$/i.test(t)) return;
        if (lab) { cur = lab[0]; return; }
        if (!cur || cur === 'skip' || /^[.:…_-]+$/.test(w.text)) return;
        if (out[cur] && out[cur].done) return;
        out[cur] = out[cur] || { text: '' };
        out[cur].text += (out[cur].text ? ' ' : '') + w.text.replace(/^[.:…]+|[.…]+$/g, '');
      });
      Object.values(out).forEach(v => { v.done = true; });
    });
    const h = {};
    Object.keys(out).forEach(k => { const v = out[k].text.trim().replace(/^[,.\s]+|[,.\s]+$/g, ''); if ((v.match(/\p{L}/gu) || []).length >= 2 || /\d/.test(v)) h[k] = v; });
    const all = area.map(w => w.text).join(' ');
    // datum kdekoli v hlavičce: 29.11.2026, 29.11.26, 29.11 26, 13.12 / 26, 2026.11.29
    const dm = all.match(/\b\d{4}\s*[.\-/]\s*\d{1,2}\s*[.\-/]\s*\d{1,2}\b|\b\d{1,2}\s*[.\-/]\s*\d{1,2}\s*[.\-/ ]\s*(\d{4}|\d{2})\b/);
    if (dm) h.date = dm[0].replace(/\s*([.\-/ ])\s*/g, '$1').replace(/\s+/g, ' ');
    else if (h.date && !/^\d{4}$/.test(h.date)) delete h.date;
    // kolo je číslo, cokoli jiného je přečtený nadpis vedle
    if (h.round) { const r = h.round.match(/^\d{1,2}\b/); if (r) h.round = r[0]; else delete h.round; }
    return h;
  }
  // Výsledek zapsaný rukou v tabulce ("bílý vzdal", "1-0"); vytištěné volby pod tabulkou se nepočítají
  function resultInfo(words, tableBottom, numCols) {
    const top = Math.min(...numCols.map(c => c.a + c.b * (c.from - 0.5)));
    const txt = strip(words.filter(w => w.cy > top && w.cy < tableBottom).map(w => w.text).join(' '));
    if (/bil[yý]\s*v?zdal|white\s*resign/.test(txt)) return '0-1';
    if (/[cč]ern[yý]\s*v?zdal|black\s*resign/.test(txt)) return '1-0';
    return '';
  }

  // Odpověď ve tvaru Google Vision ze slov z tableWords (pro testy z odeslaných oprav)
  function responseFromWords(list) {
    const box = (x0, y0, x1, y1) => ({ vertices: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] });
    const words = list.map(([, x0, y0, x1, y1, syms]) => ({ boundingBox: box(x0, y0, x1, y1), symbols: syms.map(([t, a, b, c, d, conf]) => ({ text: t, confidence: conf, boundingBox: box(a, b, c, d) })) }));
    return { fullTextAnnotation: { pages: [{ width: 0, height: 0, blocks: [{ paragraphs: [{ words }] }] }] } };
  }

  return { wordsFrom, layout, layoutSheets, labelKind, responseFromWords };
});
