/*
 * Photo-to-PGN: příjem oprav od uživatelů do Google Tabulky (Google Apps Script)
 * a čtení fotek přes Google Cloud Vision pro návštěvníky bez vlastního klíče.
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
 *
 * Čtení fotek ({ vision: JPEG v base64 }): klíč ke Cloud Vision je ve vlastnostech skriptu
 * (Nastavení projektu → Vlastnosti skriptu → VISION_KEY), ne ve veřejné stránce. Klíč omez v Google Cloud
 * jen na Cloud Vision API. Denní limit fotek (VISION_DAY_LIMIT) chrání účet: Cloud Vision sám denní limit nemá.
 */

const VISION_DAY_LIMIT = 100;
const FEEDBACK_DAY_LIMIT = 200; // oprav denně, ať adresu nejde zaplavit
const RESULTS = ['1-0', '0-1', '1/2-1/2', '*'];
const LANGS = ['czech', 'english', 'german', 'slovak', 'polish', 'hungarian', 'french', 'spanish', 'italian', 'dutch', 'unknown', ''];

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d && typeof d.vision === 'string') return vision(d.vision);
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
      if (sheet.getLastRow() > 50000 || !countToday('FEEDBACK_COUNT', FEEDBACK_DAY_LIMIT)) return out('plno');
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

// Přečte fotku přes Cloud Vision, nejvýš VISION_DAY_LIMIT fotek denně (pražský čas). Vrací odpověď Vision jako JSON,
// nebo { error: { code, message } }; code 'limit' = denní limit vyčerpán.
function vision(image) {
  const fail = (code, message) => json({ error: { code, message } });
  if (image.length < 100 || image.length > 15e6 || !/^[A-Za-z0-9+/=]+$/.test(image.slice(0, 1000))) return fail(400, 'Neplatná fotka.');
  const key = PropertiesService.getScriptProperties().getProperty('VISION_KEY');
  if (!key) return fail(500, 'Aplikace nemá nastavený klíč ke Cloud Vision.');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    // počítá se před voláním, aby se do limitu vešly i nepovedené pokusy
    if (!countToday('VISION_COUNT', VISION_DAY_LIMIT)) return fail('limit', 'Denní limit vyčerpán.');
  } finally {
    lock.releaseLock();
  }
  const res = UrlFetchApp.fetch('https://vision.googleapis.com/v1/images:annotate', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { 'X-Goog-Api-Key': key },
    payload: JSON.stringify({ requests: [{ image: { content: image }, features: [{ type: 'DOCUMENT_TEXT_DETECTION' }], imageContext: { languageHints: ['cs', 'en'] } }] })
  });
  const text = res.getContentText();
  if (res.getResponseCode() === 200) return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
  let err = null;
  try { err = JSON.parse(text).error; } catch (e) { /* prázdná odpověď */ }
  return fail(res.getResponseCode(), (err && err.message) || 'neznámá chyba');
}

// Denní počítadlo ve vlastnosti skriptu ('yyyy-MM-dd|n', pražský čas). Volat pod zámkem; false = limit vyčerpán.
function countToday(prop, limit) {
  const props = PropertiesService.getScriptProperties(), today = Utilities.formatDate(new Date(), 'Europe/Prague', 'yyyy-MM-dd');
  const [day, n] = (props.getProperty(prop) || '').split('|');
  const count = day === today ? +n : 0;
  if (count >= limit) return false;
  props.setProperty(prop, today + '|' + (count + 1));
  return true;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function out(text) {
  return ContentService.createTextOutput(text);
}
