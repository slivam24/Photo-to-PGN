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
 *
 * Čtení partiáře přes Claude ({ claude: JPEG v base64 }, oba partiáře partie naráz { pair: [JPEG v base64] }): platí autor, klíč je ve vlastnosti skriptu CLAUDE_KEY.
 * Zadání, model i délka odpovědi jsou napevno tady, aby adresa nešla použít na nic jiného. Denní limit CLAUDE_DAY_LIMIT;
 * po vyčerpání jde pokračovat, když uživatel potvrdí, že to nutně potřebuje ({ urgent: true }), nejvýš do CLAUDE_DAY_MAX;
 * dávka { batch: [{ id, claude | pair }] } stojí polovinu, vrátí { batch: id } a výsledek se vyzvedne přes { batchResult: id } (nejpozději za 24 hodin);
 * z prohlížeče ji volat nejde, Claude API dávky cizím stránkám nepovoluje;
 * druhou pojistkou je měsíční strop na platform.claude.com (Spend limits). Fotka se neukládá.
 */

const VISION_DAY_LIMIT = 100;
const CLAUDE_DAY_LIMIT = 200; // partiářů; jeden zvlášť asi 0,75 Kč, dva naráz asi 1,20 Kč s DPH
const CLAUDE_DAY_MAX = 400;
const FEEDBACK_DAY_LIMIT = 200; // oprav denně, ať adresu nejde zaplavit
const RESULTS = ['1-0', '0-1', '1/2-1/2', '*'];
const LANGS = ['czech', 'english', 'german', 'slovak', 'polish', 'hungarian', 'french', 'spanish', 'italian', 'dutch', 'unknown', ''];

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d && typeof d.vision === 'string') return vision(d.vision);
    if (d && Array.isArray(d.batch)) return batch(d.batch, d.urgent === true);
    if (d && typeof d.batchResult === 'string') return batchResult(d.batchResult);
    if (d && typeof d.claude === 'string') return claude(d, d.urgent === true);
    // oba partiáře partie naráz: hlavička a řádky po dvaceti tazích
    if (d && Array.isArray(d.pair)) return claude(d, d.urgent === true);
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

// Zadání pro Claude, stejné jako PROMPT ve web/transcript.js (hlídá test)
const CLAUDE_PROMPT = `Přepiš ručně psaný šachový partiář z přiložené fotky. Opisuj přesně to, co je napsané na papíře. Neopravuj tahy, ani když nedávají smysl nebo by podle pravidel nebyly možné: pravidla pak zkontroluje program. Nedoplňuj tahy podle známých zahájení a nic nehledej na webu.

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

// Zadání pro oba partiáře naráz, stejné jako PAIR_PROMPT ve web/transcript.js (hlídá test)
const CLAUDE_PAIR_PROMPT = `Na obrázcích jsou ručně psané šachové partiáře jedné partie, partiář A a partiář B: každý hráč zapisoval stejnou partii po svém. Na prvním obrázku jsou hlavičky obou partiářů. Další obrázky jsou rozstříhané po řádcích: vlevo je řádek z partiáře A, vpravo tentýž řádek z partiáře B. V každém řádku je číslo tahu, tah bílého a tah černého.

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

const fail = (code, message) => json({ error: { code, message } });

// Dotaz na jeden partiář ({ claude: JPEG }) nebo oba naráz ({ pair: [JPEG] }); null = neplatná fotka
function claudeParams(d) {
  const pair = Array.isArray(d.pair), images = pair ? d.pair : [d.claude];
  if (pair && (images.length < 2 || images.length > 6)) return null;
  // jen JPEG (base64 začíná /9j/), dohromady nejvýš asi 5 MB
  if (!images.every(x => typeof x === 'string' && x.length >= 100 && /^\/9j\/[A-Za-z0-9+/=]+$/.test(x.slice(0, 1000))) || images.join('').length > 7e6) return null;
  // max_tokens drží nejvyšší možnou cenu jednoho čtení
  return { model: 'claude-sonnet-5-6', max_tokens: pair ? 16000 : 8000, output_config: { effort: pair ? 'low' : 'medium' },
    messages: [{ role: 'user', content: images.map(x => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: x } })).concat({ type: 'text', text: pair ? CLAUDE_PAIR_PROMPT : CLAUDE_PROMPT }) }] };
}

// Volání Claude API klíčem autora. Vrací { r: odpověď }, nebo { error }; sheets = kolik partiářů započítat do denního limitu
// (code 'limit' = vyčerpáno, ale s urgent jde pokračovat; 'stop' = vyčerpané i maximum).
function anthropic(path, payload, sheets, urgent) {
  const key = PropertiesService.getScriptProperties().getProperty('CLAUDE_KEY');
  if (!key) return { error: fail(500, 'Čtení přes Claude není zapnuté.') };
  if (sheets) {
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      if (!countToday('CLAUDE_COUNT', urgent ? CLAUDE_DAY_MAX : CLAUDE_DAY_LIMIT, sheets)) return { error: fail(urgent ? 'stop' : 'limit', 'Denní limit vyčerpán.') };
    } finally {
      lock.releaseLock();
    }
  }
  let res, r = null;
  try {
    res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages' + path, Object.assign({
      muteHttpExceptions: true, timeoutSeconds: 180, headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
    }, payload ? { method: 'post', contentType: 'application/json', payload: JSON.stringify(payload) } : {}));
    // výsledky dávky jsou po řádcích
    r = /\/results$/.test(path) && res.getResponseCode() === 200 ? res.getContentText().split('\n').filter(Boolean).map(l => JSON.parse(l)) : JSON.parse(res.getContentText());
  } catch (e) {
    return { error: fail(504, 'Claude neodpověděl včas. Zkus to znovu.') };
  }
  // podrobnosti (kredit, klíč) patří autorovi do záznamů, ne na veřejnou adresu
  if (res.getResponseCode() !== 200) { console.error(res.getContentText()); return { error: fail(res.getResponseCode(), 'Služba je teď nedostupná.') }; }
  return { r };
}

// Zpráva Claude -> { text }, nebo { error }
const answer = r => (r.stop_reason !== 'end_turn' ? { error: { code: 422, message: r.stop_reason === 'refusal' ? 'Claude odmítl fotku zpracovat.' : 'Odpověď se nedokončila.' } }
  : { text: r.content.filter(b => b.type === 'text').map(b => b.text).join('') });

// Opíše jeden partiář nebo oba naráz, nejvýš CLAUDE_DAY_LIMIT denně. Vrací { text }, nebo { error: { code, message } }.
function claude(d, urgent) {
  const params = claudeParams(d);
  if (!params) return fail(400, 'Neplatná fotka.');
  const { r, error } = anthropic('', params, d.pair ? 2 : 1, urgent);
  return error || json(answer(r));
}

// Dávka: list = [{ id, claude | pair }]. Vrací { batch: id dávky }.
function batch(list, urgent) {
  const requests = list.map(x => ({ custom_id: x && x.id, params: x && claudeParams(x) }));
  if (!list.length || list.length > 100 || !requests.every(x => /^[\w-]{1,64}$/.test(x.custom_id) && x.params)) return fail(400, 'Neplatná fotka.');
  const { r, error } = anthropic('/batches', { requests }, list.reduce((n, x) => n + (x.pair ? 2 : 1), 0), urgent);
  return error || json({ batch: r.id });
}

// Vrací { waiting: true }, dokud dávka běží, potom { results: { id: { text } | { error } } }.
function batchResult(id) {
  if (!/^msgbatch_\w{1,60}$/.test(id)) return fail(400, 'Neplatná dávka.');
  const state = anthropic('/batches/' + id);
  if (state.error) return state.error;
  if (state.r.processing_status !== 'ended') return json({ waiting: true });
  const { r, error } = anthropic('/batches/' + id + '/results');
  if (error) return error;
  const results = {};
  r.forEach(x => { results[x.custom_id] = x.result.type === 'succeeded' ? answer(x.result.message) : { error: { code: 422, message: 'Čtení se v dávce nestihlo nebo nepovedlo.' } }; });
  return json({ results });
}

// Denní počítadlo ve vlastnosti skriptu ('yyyy-MM-dd|n', pražský čas). Volat pod zámkem; false = limit vyčerpán.
function countToday(prop, limit, add = 1) {
  const props = PropertiesService.getScriptProperties(), today = Utilities.formatDate(new Date(), 'Europe/Prague', 'yyyy-MM-dd');
  const [day, n] = (props.getProperty(prop) || '').split('|');
  const count = day === today ? +n : 0;
  if (count + add > limit) return false;
  props.setProperty(prop, today + '|' + (count + add));
  return true;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function out(text) {
  return ContentService.createTextOutput(text);
}
