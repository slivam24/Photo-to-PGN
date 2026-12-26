/*
 * Photo-to-PGN: čtení partiáře vlastním modelem (ChatGPT, Claude, Gemini…).
 *
 * Uživatel zkopíruje PROMPT, pošle ho s fotkou svému modelu a odpověď vloží zpět; parse z ní udělá půltahy.
 * Model jen opisuje, pravidla kontroluje scoresheet-core.js.
 *
 * Licence: GNU GPL 3 nebo novější.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Transcript = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PROMPT = `Přepiš ručně psaný šachový partiář z přiložené fotky. Opisuj přesně to, co je napsané na papíře. Neopravuj tahy, ani když nedávají smysl nebo by podle pravidel nebyly možné: pravidla pak zkontroluje program. Nedoplňuj tahy podle známých zahájení a nic nehledej na webu.

Partiář má očíslované řádky, často ve více sloupcích (například 1–30 vlevo a 31–60 vpravo). V každém řádku je políčko pro tah bílého a políčko pro tah černého. Řiď se čísly řádků. Projdi všechny řádky až do konce partie a žádný nevynechej.

Odpověz jen v tomto tvaru, celé v jednom bloku kódu a bez dalšího textu:

Bílý: jméno
Černý: jméno
Turnaj: název
Datum: RRRR.MM.DD
Výsledek: 1-0, 0-1 nebo 1/2-1/2
1. tah bílého | tah černého
2. tah bílého | tah černého

Pravidla:
- Písmena figur nech v jazyce partiáře (česky K D V S J), nepřekládej je. Rošádu piš 0-0 nebo 0-0-0.
- Když si čtením nejsi jistý, napiš za tah otazník. Máš-li i jiné možné čtení, přidej ho za lomítko: Jf3?/Jf5
- Políčko, které nejde přečíst nebo je prázdné, zapiš jako ???
- Škrtnutý tah vynech a použij opravu.
- Údaj v hlavičce, který na listu není, nech prázdný.`;

  const HEAD = { 'bílý': 'white', 'černý': 'black', 'turnaj': 'event', 'datum': 'date', 'výsledek': 'result' };

  /** Odpověď modelu ve tvaru z PROMPT -> { headers, plies } (půltahy pro Scoresheet.orderPlies). */
  function parse(text) {
    const headers = {}, plies = [];
    String(text || '').replace(/[*`]/g, '').split(/\r?\n/).forEach(line => {
      const h = line.match(/^\s*(Bílý|Černý|Turnaj|Datum|Výsledek)\s*:\s*(.*?)\s*$/i);
      if (h) { headers[HEAD[h[1].toLowerCase()]] = h[2].replace(/^\?+$/, '').replace(/([^?])\?$/, '$1'); return; }
      const m = line.match(/^\s*(\d{1,3})\s*\.\s*(.*)$/);
      if (!m) return;
      // model někdy opíše i čas z hodin: "d4 1:30"
      const row = m[2].replace(/\s\(?\d{1,2}[:.]\d{2}(:\d{2})?\b\)?/g, '')
        // remíza v políčku tahu: lomítko jinak odděluje dvě možná čtení
        .replace(/(^|[\s|])1\/2(\s*[-:]\s*1\/2)?(?=\s|\||$)/g, '$1½');
      // chat někdy svislítko vynechá
      (row.includes('|') ? row.split('|') : row.trim().split(/\s+/)).slice(0, 2).forEach((cell, k) => {
        const [written, ...alternatives] = cell.split('/').map(x => x.replace(/\?/g, '').trim()).filter(Boolean);
        // ocr: přepis cizího modelu má podobné chyby jako OCR (kontrola podle pravidel, motor, návrhy)
        if (written) plies.push({ move_number: +m[1], color: k ? 'b' : 'w', written, san: '', alternatives, confidence: cell.includes('?') ? 'low' : 'high', unsure: cell.includes('?'), ocr: true });
      });
    });
    return { headers, plies };
  }

  return { PROMPT, parse };
});
