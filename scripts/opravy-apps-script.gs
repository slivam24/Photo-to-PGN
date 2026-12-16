/*
 * Photo-to-PGN: příjem oprav od uživatelů do Google Tabulky (Google Apps Script).
 *
 * Co se ukládá: jazyk notace a pro každý půltah, co přečetlo OCR, jaký tah to skutečně byl
 * a zda ho uživatel ověřil. Žádná fotka, jména ani hlavička partie.
 *
 * Nasazení (jednou):
 *  1. Vytvoř novou Google Tabulku, třeba „Photo-to-PGN opravy“.
 *  2. Rozšíření → Apps Script, smaž ukázkový kód a vlož celý tento soubor. Ulož.
 *  3. Nastavení projektu (ozubené kolo) → Vlastnosti skriptu → přidej READ_TOKEN
 *     s dlouhým náhodným textem. Ten slouží ke čtení oprav skriptem scripts/chyby.mjs.
 *  4. Nasadit → Nové nasazení → Typ: Webová aplikace. Spustit jako: Já. Přístup: Kdokoli.
 *     Potvrď oprávnění. Zkopíruj adresu webové aplikace (…/exec).
 *  5. Adresu vlož do FEEDBACK_URL ve web/index.html. Pro čtení nastav na svém počítači
 *     FEEDBACK_URL a FEEDBACK_READ_TOKEN (např. v .claude/settings.local.json).
 * Po změně kódu: Nasadit → Spravovat nasazení → upravit → Nová verze (adresa zůstane).
 */

const LANGS = ['czech', 'english', 'german', 'slovak', 'polish', 'hungarian', 'french', 'spanish', 'italian', 'dutch', 'unknown', ''];

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    // Kontrola tvaru: cokoli jiného se zahodí (adresa je veřejná)
    if (!d || d.v !== 1 || LANGS.indexOf(d.lang) < 0 || !Array.isArray(d.plies) || d.plies.length < 1 || d.plies.length > 400) return out('chyba');
    const ok = d.plies.every(p => Array.isArray(p) && p.length === 3 && typeof p[0] === 'string' && p[0].length <= 24 &&
      typeof p[1] === 'string' && /^[NBRQKa-hxO1-8=+#-]{2,8}$/.test(p[1]) && [0, 1, 2].indexOf(p[2]) >= 0);
    if (!ok) return out('chyba');
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
      if (sheet.getLastRow() > 50000) return out('plno');
      sheet.appendRow([new Date(), d.lang, JSON.stringify(d.plies)]);
    } finally {
      lock.releaseLock();
    }
    return out('ok');
  } catch (err) {
    return out('chyba');
  }
}

// Čtení všech oprav pro scripts/chyby.mjs: …/exec?token=READ_TOKEN
function doGet(e) {
  const token = PropertiesService.getScriptProperties().getProperty('READ_TOKEN');
  if (!token || !e.parameter || e.parameter.token !== token) return out('nepovoleno');
  const rows = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0].getDataRange().getValues();
  return ContentService.createTextOutput(JSON.stringify(rows.filter(r => r[2]).map(r => ({ lang: r[1], plies: JSON.parse(r[2]) }))))
    .setMimeType(ContentService.MimeType.JSON);
}

function out(text) {
  return ContentService.createTextOutput(text);
}
