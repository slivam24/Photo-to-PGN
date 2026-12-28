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

  // Jeden partiář čtený aplikací: model si hlídá pozici (12 partiářů srpnového turnaje: 124 špatných políček z 1045 místo 167 s PROMPT)
  const SHEET_PROMPT = `Na obrázku je ručně psaný šachový partiář jedné partie. Má očíslované řádky ve více sloupcích. V každém řádku je číslo tahu, tah bílého a tah černého. Projdi všechny řádky až do konce partie.

Opiš tahy, ale opisuj jen to, co je opravdu napsané. Průběžně si hlídej postavení figur. Když je znak nejasný, vyber čtení, které je v dané pozici možný tah a sedí i s dalšími tahy. Tah, který písmu neodpovídá, nikdy nevymýšlej.

Občas se stane, že hráč tah vynechá nebo zapíše navíc a další tahy jsou pak posunuté o políčko. Piš je do políček tak, jak jsou na papíře, a nic neposouvej.

Odpověz jen řádky v tomto tvaru, bez dalšího textu:
Bílý: jméno
Černý: jméno
Turnaj: název
Datum: RRRR.MM.DD
Výsledek: 1-0, 0-1 nebo 1/2-1/2
1. tah bílého | tah černého
2. tah bílého | tah černého

Pravidla:
- Figury piš česky: K král, D dáma, V věž, S střelec, J jezdec, i když je hráč píše jinak (anglicky K Q R B N) nebo velkými písmeny. Rošáda 0-0 nebo 0-0-0.
- Když si čtením nejsi jistý, napiš za něj otazník a za lomítko druhé možné čtení: Jf3?/Jf5
- Políčko, které nejde přečíst, zapiš jako ???
- Škrtnutý tah vynech a použij opravu. Po posledním tahu partie skonči.
- Výsledek bývá i za posledním tahem. Údaj hlavičky, který na listu není, nech prázdný.`;

  // Oba partiáře téže partie v jednom dotazu, obrázky skládá SheetGrid.strips
  const PAIR_PROMPT = `Na obrázcích jsou ručně psané šachové partiáře jedné partie, partiář A a partiář B: každý hráč zapisoval stejnou partii po svém. Na prvním obrázku jsou hlavičky obou partiářů. Další obrázky jsou rozstříhané po řádcích: vlevo je řádek z partiáře A, vpravo tentýž řádek z partiáře B. V každém řádku je číslo tahu, tah bílého a tah černého.

Opiš tahy. Písmo jednoho hráče ti pomůže rozluštit druhého, ale opisuj jen to, co je opravdu napsané. Průběžně si hlídej postavení figur. Když je znak nejasný, vyber čtení, které je v dané pozici možný tah. Tah, který písmu neodpovídá, nikdy nevymýšlej.

Občas se stane, že jeden hráč tah vynechá nebo zapíše navíc. Jeho další tahy jsou pak proti druhému partiáři posunuté o políčko nebo o řádek. Poznáš to tak, že se zápisy několikrát za sebou neshodují, ale sedí s vedlejším políčkem nebo řádkem druhého partiáře. V takovém případě k sobě přiřaď tahy, které k sobě patří, a napiš partii ve správném pořadí, každý tah jednou. Čísla tahů pak piš podle skutečného průběhu partie, ne podle řádku na papíře. Když si řádky odpovídají, nic neposouvej: jeden špatně čitelný nebo odlišný tah ještě posun není.

Odpověz jen řádky v tomto tvaru, bez dalšího textu:
Bílý: jméno
Černý: jméno
Turnaj: název
Datum: RRRR.MM.DD
Výsledek: 1-0, 0-1 nebo 1/2-1/2
1. tah bílého | tah černého
2. tah bílého | tah černého

Pravidla:
- Figury piš česky: K král, D dáma, V věž, S střelec, J jezdec, i když je hráč píše jinak (anglicky K Q R B N) nebo velkými písmeny. Rošáda 0-0 nebo 0-0-0.
- Když oba partiáře ukazují stejný tah, napiš ho jednou. Když jeden napsal totéž úplněji (Vfe1 a Ve1), napiš úplnější podobu.
- Když ukazují různé tahy, napiš oba a odděl je vlnovkou, nejdřív A, potom B: Vc4~Ve4
- Když je čitelný jen jeden, napiš jen ten. Když žádný, napiš ???
- Když si čtením nejsi jistý, napiš za něj otazník a za lomítko druhé možné čtení: Jf3?/Jf5
- Škrtnutý tah vynech a použij opravu. Po posledním tahu partie skonči.
- Hlavičku slož z obou partiářů, vyber čitelnější zápis. Výsledek bývá i za posledním tahem. Údaj, který na žádném není, nech prázdný.`;

  // Od tohoto podílu nejistých nebo rozdílných políček se partiáře přečtou i každý zvlášť
  // (srpnový turnaj, 27 partií: 4 partie nad hranicí, mezi nimi všechny s posunutými řádky)
  const DOUBT = 0.1;

  /** Odpověď na PAIR_PROMPT -> { texts: [přepis A, přepis B] ve tvaru z PROMPT, doubt: přečíst i zvlášť }. */
  function splitPair(text) {
    const halves = [[], []];
    let cells = 0, unsure = 0;
    String(text || '').split(/\r?\n/).forEach(line => {
      const m = line.match(/^(\s*\d{1,3}\s*\.)(.*)$/);
      if (!m) { halves.forEach(h => h.push(line)); return; }
      const row = m[2].split('|').map(c => c.trim());
      row.filter(Boolean).forEach(c => { cells++; if (/[~?]/.test(c)) unsure++; });
      halves.forEach((h, k) => h.push(m[1] + ' ' + row.map(c => { const q = c.split('~'); return (q[k] || q[0]).trim(); }).join(' | ')));
    });
    return { texts: halves.map(h => h.join('\n')), doubt: unsure >= cells * DOUBT };
  }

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
        if (/^\p{L}{5,}$/u.test(written)) return; // slovo, ne tah: „vzdal“, „remis“
        if (written) plies.push({ move_number: +m[1], color: k ? 'b' : 'w', written, san: '', alternatives, confidence: cell.includes('?') ? 'low' : 'high', unsure: cell.includes('?'), ocr: true });
      });
    });
    return { headers, plies };
  }

  return { PROMPT, SHEET_PROMPT, PAIR_PROMPT, splitPair, parse };
});
