// Čtečka ručně psaných tahů v prohlížeči: ctecka.onnx + onnxruntime-web. Z projektu Ctecka-partiaru.
// Licence: GNU GPL 3 nebo novější.
import * as ort from './ort.wasm.min.mjs';

const H = 64, W = 192, T = 48, CHARS = 'KDVSJNBRQabcdefgh12345678x0-', C = CHARS.length + 1;
const SURE = .9; // čtení s menší jistotou je nejisté: u dvou listů má přednost jisté a nejisté tahy za koncem partie se vynechají

ort.env.wasm.wasmPaths = new URL('./', import.meta.url).href;
ort.env.wasm.proxy = true; // počítá mimo stránku, aby nezamrzla
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1; // víc jader jde jen s hlavičkami COOP a COEP

let loading;
/** Stáhne čtečku (jen poprvé, asi 14 MB). Dá se zavolat dopředu. */
export const load = () => loading ||= ort.InferenceSession.create(new URL('./ctecka.onnx', import.meta.url).href, { executionProviders: ['wasm'] }).catch(e => { loading = null; throw e; });

// Zmenšení jako Image.resize(BILINEAR) v Pillow, na kterém se čtečka učila: průměruje, plátno prohlížeče čte jinak.
function resize(src, n, lines, m, at, put) {
  const scale = n / m, r = Math.max(1, scale);
  for (let i = 0; i < m; i++) {
    const c = (i + .5) * scale, lo = Math.max(0, Math.floor(c - r + .5)), hi = Math.min(n, Math.floor(c + r + .5)), k = [];
    let sum = 0;
    for (let j = lo; j < hi; j++) sum += k[j - lo] = Math.max(0, 1 - Math.abs((j + .5 - c) / r));
    for (let l = 0; l < lines; l++) {
      let v = 0;
      for (let j = lo; j < hi; j++) v += src[at(j, l)] * k[j - lo];
      put(i, l, Math.round(v / sum));
    }
  }
}

/** Políčko (ImageData) -> šedý obrázek 64×192 v rozsahu 0..1, stejně jako fit v uceni.py. */
export function fit({ data, width: w, height: h }) {
  const g = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = (data[4 * i] * 19595 + data[4 * i + 1] * 38470 + data[4 * i + 2] * 7471 + 32768) >> 16;
  const m = Math.min(W, Math.max(16, Math.round(1.2 * w * H / h))), a = new Uint8Array(m * h), b = new Uint8Array(m * H);
  resize(g, w, h, m, (j, l) => l * w + j, (i, l, v) => { a[l * m + i] = v; });
  resize(a, h, m, H, (j, l) => j * m + l, (i, l, v) => { b[i * m + l] = v; });
  const s = b.slice().sort(), paper = Math.floor((s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2);
  const out = new Float32Array(H * W).fill(paper / 255);
  for (let y = 0; y < H; y++) for (let x = 0; x < m; x++) out[y * W + x] = b[y * m + x] / 255;
  return out;
}

/** Výstup sítě pro jedno políčko -> [text, jistota]; jistota = pravděpodobnost textu přes všechna zarovnání (CTC). */
export function decode(d, o) {
  const p = [], ids = [];
  for (let t = 0, last = 0; t < T; t++) {
    const row = Array.from(d.subarray(o + t * C, o + (t + 1) * C)), top = Math.max(...row), e = row.map(v => Math.exp(v - top)), sum = e.reduce((x, y) => x + y);
    p.push(e.map(v => v / sum));
    const c = row.indexOf(top);
    if (c && c !== last) ids.push(c);
    last = c;
  }
  const l = [0, ...ids.flatMap(c => [c, 0])];
  let a = l.map((c, i) => i < 2 ? p[0][c] : 0);
  for (let t = 1; t < T; t++) a = l.map((c, i) => p[t][c] * (a[i] + (a[i - 1] || 0) + (c && c !== l[i - 2] ? a[i - 2] || 0 : 0)));
  return [ids.map(c => CHARS[c - 1]).join(''), a.at(-1) + (a.at(-2) || 0)];
}

/** Nejpravděpodobnější texty políčka (hledání po předponách, CTC): [[text, logaritmus pravděpodobnosti]], nejlepší první. */
export function texts(d, o, width = 24, keep = 16) {
  const add = (x, y) => { const m = Math.max(x, y); return m === -Infinity ? m : m + Math.log1p(Math.exp(Math.min(x, y) - m)); };
  let beams = new Map([['', [0, -Infinity]]]); // text -> [končí mezerou, končí znakem]
  for (let t = 0; t < T; t++) {
    const row = Array.from(d.subarray(o + t * C, o + (t + 1) * C)), top = Math.max(...row), norm = top + Math.log(row.reduce((s, v) => s + Math.exp(v - top), 0));
    const p = row.map(v => v - norm), next = new Map(), at = k => next.get(k) || next.set(k, [-Infinity, -Infinity]).get(k);
    for (const [text, [blank, char]] of beams) {
      const all = add(blank, char), same = at(text);
      same[0] = add(same[0], all + p[0]);
      for (let c = 1; c < C; c++) {
        if (p[c] < -9) continue;
        const ch = CHARS[c - 1], longer = at(text + ch), twice = text.endsWith(ch);
        if (twice) same[1] = add(same[1], char + p[c]); // stejný znak znovu jen přes mezeru
        longer[1] = add(longer[1], (twice ? blank : all) + p[c]);
      }
    }
    beams = new Map([...next].sort((a, b) => add(...b[1]) - add(...a[1])).slice(0, width));
  }
  return [...beams].map(([text, v]) => [text, Math.round(add(...v) * 100) / 100]).filter(x => x[0]).slice(0, keep);
}

/** Políčka z fit -> [[text, jistota, texts]]; prázdné políčko má text ''. */
export async function read(cells, onProgress, batch = 8) {
  const session = await load(), out = [];
  for (let k = 0; k < cells.length; k += batch) {
    const part = cells.slice(k, k + batch), x = new Float32Array(part.length * H * W);
    part.forEach((c, i) => x.set(c, i * H * W));
    const { tah, prazdne } = await session.run({ x: new ort.Tensor('float32', x, [part.length, 1, H, W]) });
    part.forEach((_, i) => {
      const blank = decode(prazdne.data, i * T * C);
      out.push(blank[0] ? [...decode(tah.data, i * T * C), texts(tah.data, i * T * C)] : blank);
    });
    if (onProgress) onProgress(out.length / cells.length);
  }
  return out;
}

// Políčko tahu s 20 % řádku nad a pod a 4 % do stran, výška 96 bodů, šedé: přesně tak vypadala políčka při učení.
function cut(SheetGrid, img, grid, number, color) {
  const p = SheetGrid.cell(grid, number, color), pad = (p.to - p.from) * .04, k = 96 / (p.height * 1.4), c = document.createElement('canvas');
  c.width = Math.round((p.to - p.from + 2 * pad) * k); c.height = 96;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.translate(c.width / 2, 48); g.scale(k, k); g.translate(p.width / 2 - (p.from + p.to) / 2, 0); g.rotate(-p.angle); g.translate(-p.x, -p.y); g.scale(1 / grid.scale, 1 / grid.scale);
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, 96);
  for (let i = 0; i < d.data.length; i += 4) d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.round(.2126 * d.data[i] + .7152 * d.data[i + 1] + .0722 * d.data[i + 2]); // ne ctx.filter, ten Safari neumí
  return d;
}

/**
 * Přečte jeden list natočený nastojato. img = <img> nebo <canvas>, grid = SheetGrid.detect(img).
 * Vrací popsaná políčka ve tvaru pro Scoresheet.orderPlies.
 * at = pořadí políčka v nalezené mřížce (pro SheetGrid.crop), confidence_value = jistota 0..1, texts = i další možná čtení.
 */
export async function readSheet(SheetGrid, img, grid, onProgress) {
  const at = Array.from({ length: grid.rows * grid.blocks.length * 2 }, (_, i) => i);
  const got = await read(at.map(i => fit(cut(SheetGrid, img, grid, (i >> 1) + 1, i % 2 ? 'b' : 'w'))), onProgress);
  return at.map(i => ({
    move_number: Math.floor((i >> 1) / grid.rows) * 20 + (i >> 1) % grid.rows + 1, // blok má vždy 20 řádků, i když se jich našlo méně
    color: i % 2 ? 'b' : 'w', written: got[i][0], san: '', alternatives: [], ocr: true, unsure: got[i][1] < SURE, at: i, confidence_value: got[i][1], texts: got[i][2],
  })).filter(p => p.written);
}

/**
 * Najde na fotce (<img> nebo <canvas>) partiář, sám ji otočí a když na ní zbývá místo, zkusí ji rozdělit na dva listy.
 * Vrací [{ canvas (list nastojato), grid }], prázdné pole, když se tabulka nenašla. single = na fotce je určitě jen jeden list.
 */
export async function findSheets(SheetGrid, img, single) {
  const found = await seek(SheetGrid, img, single);
  return found.length ? found : seek(SheetGrid, img, single, true); // rozmazaná nebo bledá tabulka
}
async function seek(SheetGrid, img, single, faint) {
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
  const turned = (r, edge) => {
    const k = Math.min(1, edge / Math.max(W, H)), w = Math.round(W * k), h = Math.round(H * k), c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = r % 2 ? h : w; c.height = r % 2 ? w : h;
    g.translate(c.width / 2, c.height / 2); g.rotate(r * Math.PI / 2); g.drawImage(img, -w / 2, -h / 2, w, h);
    return c;
  };
  const small = turned(0, 2800), one = await SheetGrid.turn(small, false, faint), sheet = one !== null && turned(one, 4600), grid = sheet && SheetGrid.detect(sheet);
  const alone = grid ? [{ canvas: sheet, grid }] : [];
  const mid = l => (l.a + l.b) / 2 * grid.scale, wide = () => mid(grid.blocks.at(-1).cols[3]) - mid(grid.blocks[0].cols[0]) > sheet.width * .55;
  if (single || (grid && sheet.height > sheet.width && grid.seen >= 20 && wide())) return alone; // vedle úzké tabulky může ležet druhý list
  const r = await SheetGrid.turn(small, true, faint), both = r !== null && turned(r, 4600), at = both && await SheetGrid.gap(turned(r, 2800), faint);
  if (!at) return alone;
  const x = Math.round(both.width * at), halves = [[0, x], [x, both.width - x]].map(([from, w]) => {
    const half = Object.assign(document.createElement('canvas'), { width: w, height: both.height });
    half.getContext('2d').drawImage(both, -from, 0);
    return { canvas: half, grid: SheetGrid.detect(half) };
  });
  // jediný list: v obou půlkách se najdou jen kusy tabulky
  return halves.every(h => h.grid) && halves.some(h => h.grid.seen >= 12) ? halves : alone;
}
