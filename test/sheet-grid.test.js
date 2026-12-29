'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../web/sheet-grid.js');

// Šedá fotka: tmavá látka, na ní světlý papír s tabulkou 3 × 20 tahů a nadpisem
function photo(w, h, sheet) {
  const g = new Uint8Array(w * h).fill(50), box = (x0, y0, x1, y1, v) => { for (let y = Math.round(y0); y < y1; y++) for (let x = Math.round(x0); x < x1; x++) g[y * w + x] = v; };
  box(sheet.x, sheet.y, sheet.x + sheet.w, sheet.y + sheet.h, 220);
  const left = sheet.x + sheet.w * 0.05, block = sheet.w * 0.3, top = sheet.y + sheet.h * 0.38, pitch = sheet.h * 0.027, right = left + 3 * block;
  for (let i = 0; i <= 21; i++) box(left, top + i * pitch, right, top + i * pitch + 2, 60);
  for (let k = 0; k <= 9; k++) { const x = left + Math.floor(k / 3) * block + [0, 0.2, 0.6][k % 3] * block; box(x, top, x + 2, top + 21 * pitch, 60); }
  return { g, left, block, top, pitch, right, box };
}

test('tabulka na listu přes celou fotku', () => {
  const p = photo(1000, 1400, { x: 30, y: 30, w: 940, h: 1340 }), grid = G.find(p.g, 1000, 1400), c = G.cell(grid, 1, 'w');
  assert.strictEqual(grid.rows + 'x' + grid.blocks.length, '20x3');
  assert.ok(Math.abs(c.y - (p.top + 1.5 * p.pitch)) < 4, 'první tah je pod nadpisem');
});

test('políčka se jmény nad tabulkou nejsou řádky tahů', () => {
  const p = photo(1000, 1400, { x: 30, y: 30, w: 940, h: 1340 });
  for (let i = 1; i <= 5; i++) p.box(p.left, p.top - i * p.pitch, p.right, p.top - i * p.pitch + 2, 60);
  const grid = G.find(p.g, 1000, 1400);
  assert.strictEqual(grid.rows, 20);
  assert.ok(Math.abs(G.cell(grid, 1, 'w').y - (p.top + 1.5 * p.pitch)) < 4);
});

test('čáry na látce pod papírem nejsou řádky tahů', () => {
  const p = photo(1000, 1400, { x: 30, y: 30, w: 940, h: 1150 });
  for (let y = p.top + 22 * p.pitch; y < 1390; y += p.pitch) if (y > 1190) p.box(p.left, y, p.right, y + 2, 10);
  assert.strictEqual(G.find(p.g, 1000, 1400).rows, 20);
});

test('papír se na fotce najde i s látkou kolem', () => {
  const g = new Uint8Array(140 * 200).fill(50);
  for (let y = 60; y < 180; y++) g.fill(220, y * 140 + 30, y * 140 + 120);
  const b = G.paper(g, 140, 200);
  assert.deepStrictEqual(b, { x: 30, y: 60, w: 90, h: 120 });
});

// Papírek přes spodek tabulky; digits = ve sloupci čísel jsou vytištěná čísla řádků (v nadpisu ne)
const covered = (from, digits) => {
  const p = photo(1000, 1400, { x: 30, y: 30, w: 940, h: 1340 });
  if (digits) for (let i = 1; i <= 20; i++) for (let k = 0; k < 3; k++) p.box(p.left + (k + 0.07) * p.block, p.top + (i + 0.2) * p.pitch, p.left + (k + 0.13) * p.block, p.top + (i + 0.8) * p.pitch, 60);
  p.box(p.left - 10, p.top + from * p.pitch, p.right + 10, 1360, 235);
  return p;
};

test('zakrytý spodek tabulky se dopočítá', () => {
  const p = covered(13.5, true), grid = G.find(p.g, 1000, 1400, 0.4), c = G.cell(grid, 40, 'w');
  assert.deepStrictEqual([grid.rows, grid.seen, grid.blocks.length], [20, 12, 3]);
  assert.ok(Math.abs(G.cell(grid, 1, 'w').y - (p.top + 1.5 * p.pitch)) < 4);
  assert.ok(Math.abs(c.y - (p.top + 20.5 * p.pitch)) < 8);
});

test('kus tabulky bez viditelného nadpisu se nedopočítává', () => {
  assert.strictEqual(G.find(covered(13.5, false).g, 1000, 1400, 0.4), null);
  const p = covered(17.5, true);
  p.box(p.left - 10, p.top - 60, p.right + 10, p.top + 3.5 * p.pitch, 235); // zakrytý i nadpis a první řádky
  assert.strictEqual(G.find(p.g, 1000, 1400, 0.4), null);
});
