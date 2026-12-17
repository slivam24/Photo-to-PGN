/*
 * Photo-to-PGN: příjem oprav od uživatelů do Google Tabulky (Google Apps Script).
 *
 * Co se ukládá: jazyk notace a pro každý půltah, co přečetlo OCR, jaký tah to skutečně byl
 * a zda ho uživatel ověřil. Od verze 2 navíc výsledek a přečtená tabulka tahů (slova s polohou,
 * sloupce D–F), ze které jde udělat test (scripts/opravy-testy.mjs). Žádná fotka, jména ani hlavička partie.
 *
 * Nasazení (jednou):
 *  1. Vytvoř novou Google Tabulku, třeba „Photo-to-PGN opravy“.
 *  2. Rozšíření → Apps Script, smaž ukázkový kód a vlož celý tento soubor. Ulož.
 *  3. Nasadit → Nové nasazení → Typ: Webová aplikace. Spustit jako: Já. Přístup: Kdokoli.
 *     Potvrď oprávnění. Zkopíruj adresu webové aplikace (…/exec).
 *  4. Adresu vlož do FEEDBACK_URL ve web/index.html. Odtud ji bere i scripts/chyby.mjs.
 * Opravy jsou anonymní (jen přečtený text a tahy), čtení je proto veřejné: …/exec vrátí všechny
 * (bez přečtené tabulky s polohou, ta je jen v Google Tabulce).
 * Po změně kódu: Nasadit → Spravovat nasazení → upravit → Nová verze (adresa zůstane).
 */

const RESULTS = ['1-0', '0-1', '1/2-1/2', '*'];
const LANGS = ['czech', 'english', 'german', 'slovak', 'polish', 'hungarian', 'french', 'spanish', 'italian', 'dutch', 'unknown', ''];

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    // Kontrola tvaru: cokoli jiného se zahodí (adresa je veřejná)
    if (!d || (d.v !== 1 && d.v !== 2) || LANGS.indexOf(d.lang) < 0 || !Array.isArray(d.plies) || d.plies.length < 1 || d.plies.length > 400) return out('chyba');
    const ok = d.plies.every(p => Array.isArray(p) && p.length === 3 && typeof p[0] === 'string' && p[0].length <= 24 &&
      typeof p[1] === 'string' && /^[NBRQKa-hxO1-8=+#-]{2,8}$/.test(p[1]) && [0, 1, 2].indexOf(p[2]) >= 0);
    if (!ok) return out('chyba');
    // Verze 2: výsledek a přečtená tabulka každé fotky (nejvýš 2), každá do vlastní buňky (limit buňky 50 000 znaků)
    const result = d.v === 2 && RESULTS.indexOf(d.result) >= 0 ? d.result : '';
    const ocr = d.v === 2 && Array.isArray(d.ocr) ? d.ocr.slice(0, 2).map(words => {
      const okWords = Array.isArray(words) && words.length <= 3000 && words.every(w => Array.isArray(w) && w.length === 6 && typeof w[0] === 'string' && w[0].length <= 60 && Array.isArray(w[5]));
      const json = okWords ? JSON.stringify(words) : '';
      return json.length <= 49000 ? json : '';
    }) : [];
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
      if (sheet.getLastRow() > 50000) return out('plno');
      sheet.appendRow([new Date(), d.lang, JSON.stringify(d.plies), result].concat(ocr));
    } finally {
      lock.releaseLock();
    }
    return out('ok');
  } catch (err) {
    return out('chyba');
  }
}

// Čtení všech oprav pro scripts/chyby.mjs
function doGet() {
  const rows = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0].getDataRange().getValues();
  return ContentService.createTextOutput(JSON.stringify(rows.filter(r => r[2]).map(r => ({ lang: r[1], plies: JSON.parse(r[2]) }))))
    .setMimeType(ContentService.MimeType.JSON);
}

function out(text) {
  return ContentService.createTextOutput(text);
}
