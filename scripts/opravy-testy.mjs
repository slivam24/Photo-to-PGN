// Testovací partie z oprav odeslaných uživateli (verze 2, scripts/opravy-apps-script.gs).
// Vstup: Google Tabulka s opravami stažená jako CSV (Soubor → Stáhnout → CSV).
// Výstup: testdata/oprava-NNN.vision.json (přečtená tabulka ve tvaru odpovědi Google Vision, u dvou partiářů
// dvě odpovědi) a testdata/oprava-NNN.pgn (opravené tahy a výsledek). Do repozitáře se nedávají.
// Spuštění: node scripts/opravy-testy.mjs opravy.csv
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { Chess } = require('chess.js');
const L = require('../web/ocr-layout.js');

const file = process.argv[2];
if (!file) { console.log('Použití: node scripts/opravy-testy.mjs opravy.csv'); process.exit(1); }

// CSV podle RFC 4180: pole v uvozovkách, "" uvnitř je uvozovka
function parseCsv(text) {
  const rows = [[]]; let f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { rows[rows.length - 1].push(f); f = ''; }
    else if (c === '\n') { rows[rows.length - 1].push(f.replace(/\r$/, '')); f = ''; rows.push([]); }
    else f += c;
  }
  rows[rows.length - 1].push(f);
  return rows.filter(r => r.length > 1);
}

let n = 0, skipped = 0;
for (const [, lang, pliesJson, result, ...ocr] of parseCsv(readFileSync(file, 'utf8'))) {
  const sheets = ocr.filter(Boolean);
  if (!sheets.length) continue; // verze 1: bez přečtené tabulky
  let plies;
  try { plies = JSON.parse(pliesJson); } catch { skipped++; continue; }
  const g = new Chess();
  if (!plies.every(p => g.move(String(p[1]), { sloppy: true }))) { skipped++; continue; }
  const id = 'oprava-' + String(++n).padStart(3, '0');
  writeFileSync(`testdata/${id}.vision.json`, JSON.stringify({ responses: sheets.map(s => L.responseFromWords(JSON.parse(s))) }));
  g.header('Result', result || '*');
  writeFileSync(`testdata/${id}.pgn`, g.pgn() + '\n');
  console.log(id, lang, plies.length + ' půltahů', result || '*');
}
console.log(`Hotovo: ${n} testovacích partií` + (skipped ? `, ${skipped} přeskočeno (tahy nejdou přehrát)` : ''));
