/*
 * Photo-to-PGN: přečtení partiáře z fotky nebo skenu přes Claude API.
 *
 * Potřebuje přibalené Anthropic SDK (web/anthropic-sdk.js, globální AnthropicSDK).
 * Fotky se zmenší na nejvyšší rozlišení, které model využije (2576 px na delší straně),
 * a pošlou se spolu s návodem, co z partiáře přečíst. Kontrolu tahů podle pravidel pak dělá scoresheet-core.js.
 *
 * Licence: GNU GPL 3 nebo novější.
 */
(function (root) {
  'use strict';

  const MODEL = 'claude-opus-5-5';
  const MAX_EDGE = 2576;        // nejdelší strana obrázku, kterou model ještě využije
  const MAX_PIXELS = 3.75e6;    // a nejvyšší počet pixelů
  const str = { type: 'string' };

  /* ---------- Příprava souborů ---------- */

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Obrázek se nepodařilo otevřít.'));
      img.src = url;
    });
  }

  /**
   * Připraví fotku k odeslání: zmenší ji a převede do JPEG.
   * Vrací { data (base64), preview (URL pro náhled), name, width, height }.
   */
  async function prepareFile(file) {
    const name = file.name || 'partiar';
    const srcUrl = URL.createObjectURL(file);
    try {
      const img = await loadImage(srcUrl); // prohlížeč sám otočí fotku podle údajů z fotoaparátu
      const w = img.naturalWidth, h = img.naturalHeight;
      if (!w || !h) throw new Error('Obrázek je prázdný.');
      const scale = Math.min(1, MAX_EDGE / Math.max(w, h), Math.sqrt(MAX_PIXELS / (w * h)));
      const cw = Math.round(w * scale), ch = Math.round(h * scale);
      const canvas = document.createElement('canvas');
      canvas.width = cw; canvas.height = ch;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cw, ch);
      ctx.drawImage(img, 0, 0, cw, ch);
      const url = canvas.toDataURL('image/jpeg', 0.9);
      return { data: url.split(',')[1], preview: url, name, width: cw, height: ch };
    } finally {
      URL.revokeObjectURL(srcUrl);
    }
  }

  /* ---------- Volání Claude API ---------- */

  function sdk() {
    const S = root.AnthropicSDK;
    if (!S || !S.Anthropic) throw new Error('Chybí knihovna Anthropic SDK (anthropic-sdk.js).');
    return S;
  }

  function friendlyError(err) {
    const S = root.AnthropicSDK || {};
    const status = err && err.status;
    if (S.AuthenticationError && err instanceof S.AuthenticationError) return 'Klíč k Claude API nebyl přijat. Zkontroluj ho v nastavení.';
    if (S.PermissionDeniedError && err instanceof S.PermissionDeniedError) return 'Klíč nemá k tomuto modelu přístup.';
    if (S.RateLimitError && err instanceof S.RateLimitError) return 'Příliš mnoho požadavků najednou. Zkus to za chvíli znovu.';
    if (S.APIUserAbortError && err instanceof S.APIUserAbortError) return 'Čtení zrušeno.';
    if (S.APIConnectionError && err instanceof S.APIConnectionError) return 'Nepodařilo se spojit se serverem. Je telefon připojený k internetu?';
    if (S.BadRequestError && err instanceof S.BadRequestError) {
      const m = String(err.message || '');
      if (/credit balance/i.test(m)) return 'Na účtu Claude API došel kredit. Dobij ho na platform.claude.com.';
      return 'Server požadavek odmítl: ' + m;
    }
    if (status === 529 || (S.InternalServerError && err instanceof S.InternalServerError)) return 'Server je teď přetížený. Zkus to za chvíli znovu.';
    return (err && err.message) ? err.message : 'Neznámá chyba.';
  }

  const CELLS_SCHEMA = {
    type: 'object', additionalProperties: false, required: ['plies'],
    properties: { plies: { type: 'array', items: {
      type: 'object', additionalProperties: false, required: ['move_number', 'color', 'san', 'confidence'],
      properties: { move_number: { type: 'integer' }, color: { type: 'string', enum: ['w', 'b'] }, san: str, confidence: { type: 'string', enum: ['high', 'medium', 'low'] } }
    } } }
  };

  /**
   * Přečte jen několik řádků partiáře, u kterých se zastavilo čtení z OCR (výřez z fotky).
   * opts: { apiKey, image (JPEG base64), sans (dosud zahrané tahy v SAN), from: { move_number, color }, notation, signal }
   * Vrací { plies: [{ move_number, color, san, confidence }], usage }.
   */
  async function readCells(opts) {
    const S = sdk();
    if (!opts.apiKey) throw new Error('Chybí klíč k Claude API.');
    const client = new S.Anthropic({ apiKey: opts.apiKey.trim(), dangerouslyAllowBrowser: true, maxRetries: 2 });
    const moves = opts.sans.map((s, i) => (i % 2 ? '' : (i / 2 + 1) + '. ') + s).join(' ');
    const text = [
      'The image shows consecutive rows of a handwritten chess scoresheet, top to bottom. Each row has the printed move number,',
      'White\'s move and Black\'s move. Piece letters are in ' + (opts.notation && opts.notation !== 'unknown' ? opts.notation : 'an unknown') + ' notation.',
      'Moves played so far: ' + (moves || '(none, starting position)') + '.',
      'Read the moves from move ' + opts.from.move_number + ' ' + (opts.from.color === 'w' ? 'White' : 'Black') + ' onward, in order, as long as you can.',
      'Replay them on a board: each must be legal in the position, in standard English SAN. Use the position to resolve unclear',
      'handwriting. Stop at the first cell that is empty or that you cannot read as any legal move.',
      'confidence: "high" when the handwriting clearly matches, "medium" when you chose between readings, "low" when guessing.'
    ].join('\n');
    let message;
    try {
      message = await client.beta.messages.create({
        model: MODEL, max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
        output_config: { effort: 'high', format: { type: 'json_schema', schema: CELLS_SCHEMA } },
        messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: opts.image } }, { type: 'text', text }] }]
      }, { signal: opts.signal });
    } catch (err) {
      throw new Error(friendlyError(err));
    }
    if (message.stop_reason === 'refusal') throw new Error('Claude odmítl výřez zpracovat.');
    let data;
    try { data = JSON.parse(message.content.filter(b => b.type === 'text').map(b => b.text).join('')); } catch (e) { throw new Error('Odpověď se nepodařilo přečíst. Zkus to znovu.'); }
    return { plies: (data && data.plies) || [], usage: message.usage };
  }

  const jpeg = data => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } });
  const SHEET_MODEL = 'claude-sonnet-5-6';
  /**
   * Opíše jeden partiář, nebo oba partiáře partie naráz. opts: { apiKey, images ([JPEG base64]), prompt, effort, signal }
   * Vrací { text, cost (USD) }. Chyba s fatal = true se bude opakovat u každé fotky (klíč, kredit).
   */
  async function readSheet(opts) {
    const S = sdk();
    const client = new S.Anthropic({ apiKey: opts.apiKey, dangerouslyAllowBrowser: true, maxRetries: 4 });
    let message;
    try {
      message = await client.beta.messages.stream({
        model: SHEET_MODEL, max_tokens: 32000,
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
        output_config: { effort: opts.effort },
        messages: [{ role: 'user', content: opts.images.map(jpeg).concat({ type: 'text', text: opts.prompt }) }]
      }, { signal: opts.signal }).finalMessage();
    } catch (err) {
      throw Object.assign(new Error(friendlyError(err)), { fatal: err.status === 401 || err.status === 403 || /credit balance/i.test(err.message) });
    }
    if (message.stop_reason !== 'end_turn') throw new Error(message.stop_reason === 'refusal' ? 'Claude odmítl fotku zpracovat.' : 'Odpověď se nedokončila.');
    return { text: message.content.filter(b => b.type === 'text').map(b => b.text).join(''), cost: estimateCost(message.usage, 2, 10) };
  }

  /**
   * Totéž klíčem autora přes Apps Script (scripts/opravy-apps-script.gs: zadání, model i denní limit jsou tam).
   * opts: { url, image (JPEG base64, jeden partiář) | pair ([JPEG base64], oba), urgent, signal }. Vrací text přepisu.
   * Chyba s fatal = true se bude opakovat u každé fotky; s limit = true jde pokračovat s urgent (askUrgent).
   */
  const readShared = async opts => (await callShared(opts.url, Object.assign(opts.pair ? { pair: opts.pair } : { claude: opts.image }, { urgent: opts.urgent }), opts.signal)).text;

  /** Dotaz na Apps Script; vrací odpověď { text }, u dávky { batch }, { waiting } nebo { results } (viz scripts/opravy-apps-script.gs). */
  async function callShared(url, body, signal) {
    let json = null;
    try {
      json = await (await fetch(url, { method: 'POST', body: JSON.stringify(body), signal })).json();
    } catch (e) {
      throw new Error(e && e.name === 'AbortError' ? 'Čtení zrušeno.' : 'Server aplikace neodpověděl. Zkus to za chvíli znovu.');
    }
    if (json && !json.error && (json.text || json.batch || json.waiting || json.results)) return json;
    const err = (json && json.error) || {};
    if (err.code === 'limit' || err.code === 'stop') throw Object.assign(new Error('Dnešní počet čtení přes Claude je vyčerpaný. Zkus to zítra.'), { fatal: true, limit: err.code === 'limit' });
    throw new Error('Claude fotku nepřečetl: ' + (err.message || 'neznámá chyba'));
  }

  /**
   * Přečte oba partiáře téže partie jedním dotazem. urls: obrázky obou partiářů, ask(images) -> text odpovědi.
   * Vrací { texts, doubt } (Transcript.splitPair), nebo null, když je potřeba číst každý zvlášť: nenašla se tabulka nebo se čtení nepovedlo.
   */
  async function readPair(urls, ask) {
    const images = await pairImages(urls);
    if (!images) return null;
    let text;
    try { text = await ask(images); }
    catch (e) { if (e.fatal || e.limit || e.name === 'AbortError' || /zrušeno/.test(e.message)) throw e; return null; }
    return pairOf(text);
  }
  const pairImages = async urls => root.SheetGrid.strips(await Promise.all(urls.map(loadImage)));
  function pairOf(text) {
    const pair = root.Transcript.splitPair(text);
    return root.Transcript.parse(pair.texts[0]).plies.length ? pair : null;
  }

  /** Limit je vyčerpaný: potřebuje to uživatel opravdu? */
  const askUrgent = () => confirm('Dnešní denní limit čtení přes Claude je naplněný. Každé další čtení platí autor aplikace ze svého.\n\nPokud to nutně potřebuješ, klepni na OK a čtení bude pokračovat. Jinak to prosím nech na zítra.');

  /** Přibližná cena v USD podle spotřeby; ceny za milion tokenů, výchozí Claude Opus 5.5. */
  function estimateCost(usage, inPrice = 4, outPrice = 20) {
    if (!usage) return null;
    const inTok = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) * 1.25 + (usage.cache_read_input_tokens || 0) * 0.1;
    return (inTok * inPrice + (usage.output_tokens || 0) * outPrice) / 1e6;
  }

  root.ScoresheetReader = { prepareFile, readCells, readSheet, readShared, callShared, readPair, pairImages, pairOf, askUrgent, estimateCost };
})(typeof self !== 'undefined' ? self : this);
