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

  // Inkoust a linky: tmavší než okolí; o bod rozšířené, ať mírně prohnutá linka drží
  function inkMask(gray, w, h) {
    const sum = new Float64Array((w + 1) * (h + 1)), ink = new Uint8Array(w * h), out = new Uint8Array(w * h), R = 12;
    for (let y = 0; y < h; y++) for (let x = 0, line = 0; x < w; x++) sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + (line += gray[y * w + x]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
      const mean = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      ink[y * w + x] = gray[y * w + x] < mean * 0.93 - 2 ? 1 : 0;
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
        if (mid(c) > width) break;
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
    const glow = b => { const part = light.slice(Math.max(0, Math.round(mid(b[0]))), Math.round(mid(b[3]))); return part.reduce((x, y) => x + y, 0) / part.length; };
    const { blocks, n, w } = best;
    while (blocks.length > 1 && glow(blocks[0]) < 0.65 * Math.max(...blocks.map(glow))) blocks.shift();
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
   * Tabulka na šedé fotce (delší strana SIZE bodů). Vrací { rows, blocks: [{ cols, lines }] } nebo null.
   * Sloupec je přímka x v závislosti na y, řádek y v závislosti na x mezi okraji bloku.
   */
  function find(gray, w, h) {
    const ink = inkMask(gray, w, h), y0 = Math.round(h * 0.4), y1 = Math.round(h * 0.68);
    const light = Array.from({ length: w }, (_, x) => { let t = 0; for (let y = y0; y < y1; y++) t += gray[y * w + x]; return t / (y1 - y0); });
    const cols = columns(lines((s, t) => ink[s * w + t], y0, y1, w, 0.8, 12), w, light);
    if (!cols.length) return null;
    const blocks = cols.map(c => {
      const x0 = Math.max(0, Math.round(mid(c[0]))), x1 = Math.min(w - 1, Math.round(mid(c[3])));
      const l = x1 - x0 < 40 ? [] : lines((s, t) => ink[t * w + s], x0, x1, h, 0.75, 8);
      return { cols: c, x0, x1, found: l, lines: chain(l) };
    });
    const ref = blocks.reduce((a, b) => (b.lines.length > a.lines.length ? b : a));
    // řádků bývá 20, 25, 30…; nad nimi je obvykle řádek s nadpisem
    const n = ref.lines.length - 1, head = n % 5 === 1 ? 1 : 0;
    if (n < 10 || (n - head) % 5) return null;
    // ostatní bloky navážou na ten nejlépe vidět: vlastní čára, když je na čekaném místě, jinak protažená
    blocks.forEach(b => {
      if (b === ref) return;
      b.hits = 0;
      let off = 0; // o kolik se papír v tomto bloku prohnul proti protažené čáře
      b.lines = ref.lines.map((r, i) => {
        const pitch = mid(ref.lines[Math.min(i + 1, n)]) - mid(ref.lines[Math.min(i, n - 1)]);
        const ext = x => at(r, (x - ref.x0) / (ref.x1 - ref.x0)), p = { a: ext(b.x0) + off, b: ext(b.x1) + off };
        const l = b.found.find(q => Math.abs(mid(q) - mid(p)) < pitch * 0.3);
        if (l) { off += mid(l) - mid(p); b.hits++; }
        return l || p;
      });
    });
    // blok vedle papíru žádné řádky nemá
    return { rows: n - head, y0, y1, blocks: blocks.filter(b => b === ref || b.hits >= 3).map(b => ({ cols: b.cols, x0: b.x0, x1: b.x1, lines: b.lines.slice(head) })) };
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

  /** Tabulka na načteném obrázku (<img>), nebo null. */
  function detect(img) {
    const k = SIZE / Math.max(img.naturalWidth, img.naturalHeight), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height).data, gray = new Uint8Array(c.width * c.height);
    for (let i = 0; i < gray.length; i++) gray[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
    const grid = find(gray, c.width, c.height);
    return grid && Object.assign(grid, { scale: 1 / k });
  }

  /** Narovnaný výřez řádku s tahem a kusem sousedních řádků, políčko tahu orámované; null, když tah v tabulce není. */
  function crop(img, grid, number, color) {
    const p = cell(grid, number, color);
    if (!p) return null;
    const around = 0.8, k = 900 / (p.width * 1.04), c = document.createElement('canvas'), g = c.getContext('2d'); // 900 bodů stačí i na jemném displeji
    c.width = 900; c.height = Math.round(p.height * (1 + 2 * around) * k);
    g.save();
    g.translate(c.width / 2, c.height / 2); g.scale(k, k); g.rotate(-p.angle); g.translate(-p.x, -p.y); g.scale(1 / grid.scale, 1 / grid.scale);
    g.drawImage(img, 0, 0);
    g.restore();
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

  return { SIZE, find, cell, detect, crop, strips };
});
