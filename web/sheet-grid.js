/*
 * Photo-to-PGN: tabulka tahů na fotce partiáře. Z linek tabulky najde, kde leží políčko daného tahu,
 * a poskládá řádky dvou partiářů vedle sebe pro společné čtení.
 *
 * Počítá se jen s tabulkou o sloupcích číslo, bílý, černý (jednou až třikrát vedle sebe) a s fotkou nastojato.
 * Když linky neodpovídají, vrátí null a ukáže se celá fotka.
 *
 * Licence: GNU GPL 3 nebo novější.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SheetGrid = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_BLOCKS = 3; // nejvíc 3 bloky vedle sebe (3 × 20 tahů)
  const SIZE = 1400; // delší strana zmenšené fotky, na které se linky hledají

  // Rozmazané a bledé linky: kolikrát a o kolik musí být tmavší než okolí. Zkouší se, až když běžné hledání nic nenajde.
  const FAINT = [[0.97, 0], [0.975, 1], [0.99, 1]];

  // Inkoust a linky: tmavší než okolí; o bod rozšířené, ať mírně prohnutá linka drží
  function inkMask(gray, w, h, [part, less] = [0.93, 2]) {
    const sum = new Float64Array((w + 1) * (h + 1)), ink = new Uint8Array(w * h), out = new Uint8Array(w * h), R = 12;
    for (let y = 0; y < h; y++) for (let x = 0, line = 0; x < w; x++) sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + (line += gray[y * w + x]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
      const mean = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      ink[y * w + x] = gray[y * w + x] < mean * part - less ? 1 : 0;
    }
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; out[i] = ink[i] | ink[i - 1] | ink[i + 1] | ink[i - w] | ink[i + w]; }
    return out;
  }

  /**
   * Dlouhé skoro rovnoběžné čáry. at(s, t) = inkoust v bodě s podél čáry a t napříč; čára je t v bodech s0 a s1.
   * Vrací [{ a, b, v }] podle polohy: a, b = t na začátku a na konci, v = pokrytá část čáry.
   */
  function lines(at, s0, s1, size, min, near) {
    const span = Math.round((s1 - s0) * 0.16), step = 5, found = [];
    for (let a = 0; a < size; a++) for (let d = -span; d <= span; d += 2) {
      const b = a + d;
      if (b < 0 || b >= size) continue;
      let n = 0, all = 0;
      for (let s = s0; s < s1; s += step) { n += at(s, Math.round(a + d * (s - s0) / (s1 - s0))); all++; }
      if (n / all >= min) found.push({ a, b, v: n / all });
    }
    found.sort((x, y) => y.v - x.v);
    const out = [];
    for (const l of found) if (!out.some(o => Math.abs((o.a + o.b) - (l.a + l.b)) / 2 < near || (o.a - l.a) * (o.b - l.b) < 0)) out.push(l);
    return out.sort((x, y) => x.a + x.b - y.a - y.b);
  }

  const at = (l, f) => l.a + (l.b - l.a) * f;
  const mid = l => (l.a + l.b) / 2;
  const move = (l, d) => ({ a: l.a + d, b: l.b + d });

  /** Svislé čáry -> sloupce [[číslo, bílý, černý, konec], …]; zakryté čáry se dopočítají podle prvního bloku. light = jas svislých pruhů fotky. */
  function columns(v, width, light) {
    const near = (from, d, w) => { const p = mid(from) + d; return v.find(l => Math.abs(mid(l) - p) < w * 0.12); };
    // doplní bloky doprava; vrací počet skutečně nalezených čar
    const extend = (blocks, n, w) => {
      let seen = 0;
      while (blocks.length < MAX_BLOCKS) {
        const last = blocks[blocks.length - 1][3], line = (from, d) => { const l = near(from, d, w); if (l) seen++; return l || move(from, d); };
        const a = line(last, n), b = line(a, w), c = line(b, w);
        if (mid(c) > width + w * 0.3) break; // okraj posledního sloupce může být kousek za fotkou
        blocks.push([last, a, b, c]);
      }
      return seen;
    };
    let best = null, most = 0;
    for (const l0 of v) for (const l1 of v) for (const l2 of v) {
      const n = mid(l1) - mid(l0), w = mid(l2) - mid(l1);
      if (n <= 0 || w <= 0 || n > w * 0.8 || n < w * 0.15) continue;
      const l3 = near(l2, w, w);
      if (!l3) continue;
      const blocks = [[l0, l1, l2, l3]];
      const seen = 4 + extend(blocks, n, w); // na látce vedle papíru bývají falešné čáry, správné rozložení jich má nejvíc
      if (seen > most) { most = seen; best = { blocks, n, w }; }
    }
    if (!best) return [];
    // Blok na látce vlevo od papíru by posunul čísla tahů o celý sloupec
    // shortcut: pozná se jen podložka tmavší než papír; na světlé by bylo potřeba číst čísla řádků
    // nejtmavší ze tří sloupců: na látce může ležet papírek, který zakryje jen část bloku
    const glow = b => Math.min(...[0, 1, 2].map(i => { const part = light.slice(Math.max(0, Math.round(mid(b[i]))), Math.round(mid(b[i + 1]))); return part.reduce((x, y) => x + y, 0) / part.length; }));
    const { blocks, n, w } = best;
    while (blocks.length > 1 && glow(blocks[0]) < 0.65 * Math.max(...blocks.map(glow))) blocks.shift();
    // první blok těsně u okraje fotky: linky nejsou vidět, místo na papíru na něj ale zbývá
    const left = blocks[0].map(l => move(l, -(n + 2 * w)));
    if (blocks.length < MAX_BLOCKS && mid(left[0]) > -n && glow(left) >= 0.65 * Math.max(...blocks.map(glow))) blocks.unshift(left);
    extend(blocks, n, w);
    return blocks;
  }

  /** Nejdelší řada vodorovných čar se stejným odstupem; přeskočené čáry se dopočítají. */
  function chain(list) {
    let best = [], most = 0;
    list.forEach((first, i) => list.slice(i + 1).forEach(second => {
      const pitch = mid(second) - mid(first);
      if (pitch < 12) return;
      const out = [first, second];
      let score = 2; // dopočítaná čára ubírá, jinak by vyhrál i poloviční odstup
      for (let p = pitch, last = second, miss = 0; miss < 3;) {
        const y = mid(last) + p * (miss + 1), l = list.find(x => Math.abs(mid(x) - y) < p * 0.15);
        if (!l) { miss++; continue; }
        const step = (mid(l) - mid(last)) / (miss + 1);
        for (let k = 1; k <= miss; k++) out.push(move(last, step * k));
        score += 1 - 3 * miss;
        out.push(l); p = p * 0.7 + step * 0.3; last = l; miss = 0;
        if (score > most) { most = score; best = out.slice(); } // jen po poslední čáru, která se vyplatila
      }
    }));
    return best;
  }

  /**
   * Tabulka na šedé fotce (delší strana SIZE bodů). Vrací { rows, seen (řádků opravdu nalezených), blocks: [{ cols, lines }] } nebo null.
   * Sloupec je přímka x v závislosti na y, řádek y v závislosti na x mezi okraji bloku.
   * from: kde začíná pruh, ve kterém se hledají svislé čáry (podíl výšky); musí celý ležet v tabulce.
   */
  function find(gray, w, h, from = 0.4, sense) {
    const ink = inkMask(gray, w, h, sense), y0 = Math.round(h * from), y1 = Math.round(h * (from + 0.28));
    const light = Array.from({ length: w }, (_, x) => { let t = 0; for (let y = y0; y < y1; y++) t += gray[y * w + x]; return t / (y1 - y0); });
    const cols = columns(lines((s, t) => ink[s * w + t], y0, y1, w, 0.8, 12), w, light);
    if (!cols.length) return null;
    const blocks = cols.map(c => {
      const x0 = Math.max(0, Math.round(mid(c[0]))), x1 = Math.min(w - 1, Math.round(mid(c[3])));
      const glow = y => { let t = 0; for (let x = x0; x < x1; x++) t += gray[y * w + x]; return t / (x1 - x0); };
      const paper = light.slice(x0, x1).reduce((t, v) => t + v, 0) / (x1 - x0);
      // čáry na látce pod papírem k tabulce nepatří: těsně nad nimi je tma
      const l = x1 - x0 < 40 ? [] : lines((s, t) => ink[t * w + s], x0, x1, h, 0.75, 8).filter(q => glow(Math.max(0, Math.round(mid(q)) - 8)) > 0.5 * paper);
      return { cols: c, x0, x1, found: l, lines: chain(l) };
    });
    const ref = blocks.reduce((a, b) => (b.lines.length > a.lines.length ? b : a));
    // políčka se jmény nad tabulkou mívají stejný odstup, ale sloupce tahů jimi nevedou
    const crossed = i => [1, 2].some(k => {
      const top = mid(ref.lines[i]), bottom = mid(ref.lines[i + 1]);
      return [-3, 0, 3].some(d => { let t = 0, all = 0; for (let y = Math.max(0, Math.round(top)); y < Math.min(h, bottom); y++, all++) t += ink[y * w + Math.round(at(ref.cols[k], (y - y0) / (y1 - y0))) + d] || 0; return t > 0.6 * all; });
    });
    // řádků bývá 20, 25, 30…; nad nimi je obvykle řádek s nadpisem
    const fits = n => n >= 10 && n % 5 < 2, first = ref.lines.findIndex((_, i) => i < ref.lines.length - 1 && crossed(i));
    if (first > 0 && fits(ref.lines.length - 1 - first)) ref.lines.splice(0, first);
    const seen = ref.lines.length - 1;
    if (seen < 6) return null;
    const top = mid(ref.lines[0]), pitch = (mid(ref.lines[seen]) - top) / seen;
    if (ref.x1 - ref.x0 < pitch * 5.5) return null; // blok bývá 6 až 12krát širší než řádek; užší jsou náhodné čáry
    let head = seen % 5;
    if (seen < 20) {
      // Spodek tabulky zakrývá papírek: řádky se dopočítají do dvaceti, ale jen když je vidět ten první.
      // Pozná se podle nadpisu, ve kterém na rozdíl od řádků tahů není vytištěné číslo.
      const number = i => {
        let t = 0, all = 0;
        for (let y = Math.max(0, Math.round(top + (i + 0.25) * pitch)); y < top + (i + 0.75) * pitch; y++) {
          const f = (y - y0) / (y1 - y0), a = at(ref.cols[0], f), b = at(ref.cols[1], f);
          for (let x = Math.round(a * 0.65 + b * 0.35); x < a * 0.35 + b * 0.65; x++, all++) t += ink[y * w + x] || 0;
        }
        return all ? t / all : 0;
      };
      const usual = Array.from({ length: seen - 1 }, (_, i) => number(i + 1)).sort((a, b) => a - b)[(seen - 1) >> 1], blank = i => number(i) < usual * 0.6;
      head = blank(0) ? 1 : 0;
      if (usual < 0.05 || (!head && !blank(-1))) return null;
      while (ref.lines.length <= 20 + head) ref.lines.push(move(ref.lines[ref.lines.length - 1], pitch));
    } else if (!fits(seen)) return null;
    const n = ref.lines.length - 1;
    // sklon jedné čáry kolísá o pár bodů a o dva bloky dál by minula řádek: průměr s okolními
    const tilt = ref.lines.map((_, i) => { const part = ref.lines.slice(Math.max(0, i - 3), i + 4); return part.reduce((t, l) => t + l.b - l.a, 0) / part.length; });
    // ostatní bloky navážou na ten nejlépe vidět: vlastní čára, když je na čekaném místě, jinak protažená
    blocks.forEach(b => {
      if (b === ref) return;
      b.hits = 0;
      let off = 0; // o kolik se papír v tomto bloku prohnul proti protažené čáře
      b.lines = ref.lines.map((r, i) => {
        const pitch = mid(ref.lines[Math.min(i + 1, n)]) - mid(ref.lines[Math.min(i, n - 1)]);
        const ext = x => mid(r) + tilt[i] * ((x - ref.x0) / (ref.x1 - ref.x0) - 0.5), p = { a: ext(b.x0) + off, b: ext(b.x1) + off };
        const l = b.found.find(q => Math.abs(mid(q) - mid(p)) < pitch * 0.3);
        if (l) { off += mid(l) - mid(p); b.hits++; }
        return l || p;
      });
    });
    // blok vedle papíru žádné řádky nemá
    return { rows: n - head, seen: seen - head, y0, y1, blocks: blocks.filter(b => b === ref || b.hits >= 2).map(b => ({ cols: b.cols, x0: b.x0, x1: b.x1, lines: b.lines.slice(head) })) };
  }

  /**
   * Smí se věřit tabulce z citlivějšího hledání? Jen když jsou bledá i vytištěná čísla řádků a žádné nechybí.
   * Na ostré fotce se citlivější hledání plete ve třetině případů; na 50 uměle vybledlých listech s touhle pojistkou 47 správně, 1 o půl řádku vedle, 2 odmítnuté.
   */
  function pale(gray, w, h, grid) {
    if (grid.rows !== 20 || grid.seen < 20 || grid.blocks.length < 2) return false;
    const rows = Array.from({ length: grid.rows }, (_, i) => Math.max(...grid.blocks.map((b, k) => {
      const c = cell(grid, k * grid.rows + i + 1, 'w'), left = c.x - c.width / 2, y = c.y - Math.tan(c.angle) * c.width / 2, dots = [];
      for (let yy = Math.round(y - c.height * 0.3); yy < y + c.height * 0.3; yy++) for (let x = Math.round(left + c.from * 0.2); x < left + c.from * 0.8; x++) if (x >= 0 && x < w && yy >= 0 && yy < h) dots.push(gray[yy * w + x]);
      dots.sort((p, q) => p - q);
      return dots.length ? 1 - dots[Math.floor(dots.length * 0.06)] / (dots[dots.length >> 1] || 1) : 0; // o kolik je číslo tmavší než papír
    }))), usual = rows.slice().sort((p, q) => p - q)[rows.length >> 1];
    return usual < 0.25 && Math.min(...rows) > usual * 0.6;
  }

  /** Políčko tahu (color w/b) a okolí celého řádku: střed, natočení a rozměry v bodech zmenšené fotky; null mimo tabulku. */
  function cell(grid, number, color) {
    const b = grid.blocks[Math.floor((number - 1) / grid.rows)], i = (number - 1) % grid.rows;
    if (!b) return null;
    const top = b.lines[i], bottom = b.lines[i + 1], y = (mid(top) + mid(bottom)) / 2;
    const x = b.cols.map(c => at(c, (y - grid.y0) / (grid.y1 - grid.y0))), k = color === 'b' ? 2 : 1;
    return { x: (x[0] + x[3]) / 2, y, width: x[3] - x[0], height: mid(bottom) - mid(top), angle: Math.atan2(top.b - top.a, b.x1 - b.x0), from: x[k] - x[0], to: x[k + 1] - x[0] };
  }

  /* ---------- Prohlížeč ---------- */

  /** Kde na šedé fotce leží papír: nejdelší souvislý pruh světlých řádků a v něm sloupců. Vrací { x, y, w, h }. */
  function paper(gray, w, h) {
    const limit = gray.slice().sort()[Math.floor(gray.length * 0.95)] * 0.6;
    const run = (size, light) => {
      let best = [0, size], most = 0;
      for (let i = 0, start = 0, miss = 0; i <= size; i++) {
        if (i < size && light(i)) { if (miss > size * 0.03) start = i; miss = 0; if (i + 1 - start > most) { most = i + 1 - start; best = [start, i + 1]; } } else miss++;
      }
      return best;
    };
    const share = (n, at) => { let k = 0; for (let i = 0; i < n; i++) if (at(i) > limit) k++; return k / n > 0.4; };
    const [y0, y1] = run(h, y => share(w, x => gray[y * w + x])), [x0, x1] = run(w, x => share(y1 - y0, i => gray[(y0 + i) * w + x]));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  /** Tabulka na načteném obrázku (<img> nebo <canvas>), nebo null. */
  function detect(img) {
    for (const sense of [undefined, ...FAINT]) { const grid = search(img, sense); if (grid) return grid; }
    return null;
  }

  /** Když tabulku na celé fotce nenajde, fotku si přiblíží na papír. sense: citlivější hledání z FAINT, viz pale. */
  function search(img, sense) {
    const good = (g, r) => g && (!sense || pale(r.gray, r.w, r.h, g));
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
    // výřez fotky v bodech originálu -> šedý obrázek s delší stranou size
    const read = (box, size) => {
      const k = size / Math.max(box.w, box.h), c = document.createElement('canvas');
      c.width = Math.round(box.w * k); c.height = Math.round(box.h * k);
      const g = c.getContext('2d', { willReadFrequently: true });
      // na dva kroky: při zmenšení víc než na polovinu prohlížeč vynechává body a tenké linky by se rozpadly
      const half = document.createElement('canvas');
      half.width = c.width * 2; half.height = c.height * 2;
      half.getContext('2d').drawImage(img, box.x, box.y, box.w, box.h, 0, 0, half.width, half.height);
      g.drawImage(half, 0, 0, c.width, c.height);
      const d = g.getImageData(0, 0, c.width, c.height).data, gray = new Uint8Array(c.width * c.height);
      for (let i = 0; i < gray.length; i++) gray[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
      return { gray, w: c.width, h: c.height, k };
    };
    const full = { x: 0, y: 0, w: W, h: H }, whole = read(full, SIZE), first = find(whole.gray, whole.w, whole.h, 0.4, sense);
    if (first && first.seen >= 20 && good(first, whole)) return Object.assign(first, { scale: 1 / whole.k });
    const small = read(full, 200), p = paper(small.gray, small.w, small.h), box = { x: p.x / small.k, y: p.y / small.k, w: p.w / small.k, h: p.h / small.k };
    const near = read(box, SIZE);
    let best = null, most = 0;
    for (const [r, b, from] of [[near, box, 0.4], [near, box, 0.5], [near, box, 0.6], [whole, full, 0.5], [whole, full, 0.4]]) {
      const grid = find(r.gray, r.w, r.h, from, sense), score = grid && grid.blocks.length * 100 + grid.seen; // nejdřív co nejvíc sloupců, pak řádků
      if (!good(grid, r) || grid.blocks.length < 2 || score <= most) continue; // jediný sloupec řádků bývá jen kus tabulky
      // zpátky do souřadnic celé fotky (ve stejném měřítku)
      const dx = b.x * r.k, dy = b.y * r.k, shift = d => l => move(l, d);
      grid.y0 += dy; grid.y1 += dy;
      grid.blocks = grid.blocks.map(q => ({ cols: q.cols.map(shift(dx)), x0: q.x0 + dx, x1: q.x1 + dx, lines: q.lines.map(shift(dy)) }));
      best = Object.assign(grid, { scale: 1 / r.k }); most = score;
    }
    return best;
  }

  /**
   * O kolik čtvrtotáček po směru hodin otočit fotku (canvas), aby partiář stál nastojato; null, když to nejde poznat.
   * Na boku se tabulka nenajde; vzhůru nohama ano, ale má pod sebou víc papíru (hlavičku) než nad sebou.
   * faint: hledat citlivěji, pro fotku, na které běžné hledání nic nenašlo.
   */
  const breathe = () => new Promise(ok => setTimeout(ok)); // stránka mezi pokusy nezamrzne
  async function turn(photo, two, faint) {
    let best = null, most = 0;
    for (const r of [0, 1, 3, 2]) {
      const w = r % 2 ? photo.height : photo.width, h = r % 2 ? photo.width : photo.height, n = two ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
        c.width = Math.round(w / n); c.height = h;
        await breathe();
        x.translate(w / 2 - i * c.width, h / 2); x.rotate(r * Math.PI / 2); x.drawImage(photo, -photo.width / 2, -photo.height / 2);
        const grid = search(c, faint ? FAINT[0] : undefined);
        // na boku se občas najde náhodná mřížka: celá tabulka platí hned, jinak ta nejúplnější ze všech poloh
        if (!grid || grid.seen * grid.blocks.length <= most) continue;
        most = grid.seen * grid.blocks.length;
        const k = 200 / Math.max(c.width, h), s = document.createElement('canvas'), g = s.getContext('2d');
        s.width = Math.round(c.width * k); s.height = Math.round(h * k); g.drawImage(c, 0, 0, s.width, s.height);
        const p = paper(g.getImageData(0, 0, s.width, s.height).data.filter((_, j) => j % 4 === 1), s.width, s.height);
        const at = row => cell(grid, row, 'w').y * grid.scale * k;
        best = at(1) - p.y > p.y + p.h - at(grid.rows) ? r : (r + 2) % 4;
        if (most >= 60) return best;
      }
    }
    return best;
  }

  /** Kde (0–1) rozdělit fotku dvou partiářů vedle sebe: uprostřed mezi tabulkami; null, když se nenajde žádná. faint jako u turn. */
  async function gap(photo, faint) {
    let best = null, most = 0;
    for (const cut of [0.5, 0.47, 0.53, 0.56, 0.44, 0.59, 0.41]) {
      const x = Math.round(photo.width * cut), half = async (from, w) => {
        await breathe();
        const c = document.createElement('canvas');
        c.width = w; c.height = photo.height; c.getContext('2d').drawImage(photo, -from, 0);
        return search(c, faint ? FAINT[0] : undefined);
      }, l = await half(0, x), r = await half(x, photo.width - x);
      const n = [l, r].reduce((t, g) => t + (g ? Math.min(g.seen, 12) * g.blocks.length : 0), 0); // papírek přes spodek nesmí převážit celý sloupec
      if (n <= most) continue;
      most = n;
      const end = l && Math.max(...l.blocks.map(b => mid(b.cols[3]))) * l.scale, start = r && x + mid(r.blocks[0].cols[0]) * r.scale, edge = photo.width * 0.03;
      best = (l && r ? (end + start) / 2 : l ? end + edge : start - edge) / photo.width;
      if (n >= 72) break; // obě tabulky celé
    }
    return best;
  }

  /**
   * Narovnaný výřez řádku s tahem a kusem sousedních řádků, políčko tahu orámované; null, když tah v tabulce není.
   * last: poslední tah partie, výřez sahá o čtyři řádky níž (případně do dalšího sloupce), kde bývá napsaný výsledek.
   */
  function crop(img, grid, number, color, last) {
    const p = cell(grid, number, color);
    if (!p) return null;
    const around = 0.8, k = 900 / (p.width * 1.04), c = document.createElement('canvas'), g = c.getContext('2d'); // 900 bodů stačí i na jemném displeji
    const left = grid.rows - 1 - (number - 1) % grid.rows, below = last ? Math.min(4, left) : 0, next = below < 4 && last ? cell(grid, number + left + 1, 'w') : null;
    const main = p.height * (1 + 2 * around + below) * k, draw = (q, y, from, to) => { // řádek q středem na y, vidět je jen pruh od–do
      g.save();
      g.beginPath(); g.rect(0, from, c.width, to - from); g.clip();
      g.translate(c.width / 2, y); g.scale(k, k); g.rotate(-q.angle); g.translate(-q.x, -q.y); g.scale(1 / grid.scale, 1 / grid.scale);
      g.drawImage(img, 0, 0);
      g.restore();
    };
    c.width = 900; c.height = Math.round(main + (next ? next.height * (4 - below) * k : 0));
    draw(p, p.height * (0.5 + around) * k, 0, main);
    if (next) draw(next, main + next.height / 2 * k, main, c.height);
    g.strokeStyle = '#e8a400'; g.lineWidth = 5;
    const pad = p.height * 0.12;
    g.strokeRect((p.from + p.width * 0.02) * k, (p.height * around - pad) * k, (p.to - p.from) * k, (p.height + 2 * pad) * k);
    return c;
  }

  /**
   * Dva partiáře téže partie k jednomu dotazu: hlavičky pod sebou, pak stejné řádky vedle sebe, 20 tahů na obrázek.
   * imgs: dva načtené obrázky. Vrací [JPEG v base64], nebo null, když se na některém tabulka nenašla.
   */
  function strips(imgs) {
    const grids = imgs.map(detect), W = 440, GAP = 24; // užší řádek zlevní čtení, širší ho nezpřesnil
    if (grids.some(g => !g)) return null;
    // stejný formulář má stejně řádků; linky pod tabulkou (okraj papíru) někdy přidají pět navíc
    if (grids[0].blocks.length === grids[1].blocks.length) grids[0].rows = grids[1].rows = Math.min(grids[0].rows, grids[1].rows);
    const sheet = (w, h) => {
      const c = document.createElement('canvas'), x = c.getContext('2d');
      c.width = w; c.height = h; x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.fillStyle = '#000'; x.font = 'bold 22px sans-serif'; x.textAlign = 'center'; x.imageSmoothingQuality = 'high';
      return [c, x];
    };
    const total = 2 * W + GAP, base64 = c => c.toDataURL('image/jpeg', 0.85).split(',')[1];
    // hlavička: všechno nad prvním řádkem tahů, v šířce tabulky
    const tops = grids.map((g, i) => {
      const b = g.blocks, x0 = Math.max(0, mid(b[0].cols[0]) - 10), x1 = Math.min(imgs[i].naturalWidth / g.scale, mid(b[b.length - 1].cols[3]) + 10);
      const y = Math.max(1, Math.min(b[0].lines[0].a, b[0].lines[0].b));
      return { x: x0 * g.scale, w: (x1 - x0) * g.scale, h: y * g.scale };
    });
    const heights = tops.map(t => Math.min(Math.round(t.h * total / t.w), 700)), [head, hx] = sheet(total, heights[0] + heights[1] + 60);
    tops.forEach((t, i) => {
      const y = i * (heights[0] + 30), h = heights[i] * t.w / total; // vysoká hlavička: jen část u tabulky, tam jsou jména
      hx.fillText('PARTIÁŘ ' + 'AB'[i], total / 2, y + 23);
      hx.drawImage(imgs[i], t.x, t.h - h, t.w, h, 0, y + 30, total, heights[i]);
    });
    const out = [base64(head)], rows = Math.max(...grids.map(g => g.rows * g.blocks.length)), H = Math.round(W * 0.135);
    for (let from = 0; from < rows; from += 20) {
      const n = Math.min(20, rows - from), [c, x] = sheet(total, n * (H + 6) + 30);
      grids.forEach((g, i) => {
        const left = i * (W + GAP);
        x.fillText('PARTIÁŘ ' + 'AB'[i], left + W / 2, 23);
        for (let k = 0; k < n; k++) {
          const p = cell(g, from + k + 1, 'w');
          if (!p) continue;
          const top = 30 + k * (H + 6), s = W / (p.width * 1.02);
          x.save(); x.beginPath(); x.rect(left, top, W, H); x.clip();
          x.translate(left + W / 2, top + H / 2); x.scale(s, s); x.rotate(-p.angle); x.translate(-p.x, -p.y); x.scale(1 / g.scale, 1 / g.scale);
          x.drawImage(imgs[i], 0, 0);
          x.restore();
        }
      });
      out.push(base64(c));
    }
    return out;
  }

  const ADVICE = 'Vyfoť listy znovu zblízka, celé i s okraji, rovně a nastojato. Papírek na podpisu ať nezakrývá řádky s tahy; podpis můžeš schovat i tady v aplikaci.';
  /** Jakou část šířky obrázku (URL) zabírá tabulka tahů, 0 = nenašla se a společné čtení nepůjde. */
  async function widths(urls) {
    const out = [];
    for (const src of urls) {
      const img = new Image(); img.src = src; await img.decode();
      const g = detect(img);
      out.push(g ? (mid(g.blocks[g.blocks.length - 1].cols[3]) - mid(g.blocks[0].cols[0])) * g.scale / img.naturalWidth : 0);
    }
    return out;
  }
  /**
   * Půlka fotky, na které má být jeden partiář, a tabulka je v ní takhle úzká: nejspíš jsou tam listy dva.
   * Změřeno na 75 srpnových fotkách: 71 s dvěma listy aspoň 0,65, na všech čtyřech se čtyřmi listy je jedna půlka nejvýš 0,54.
   */
  const NARROW = 0.6;

  return { SIZE, ADVICE, find, paper, cell, detect, turn, gap, widths, NARROW, crop, strips };
});
