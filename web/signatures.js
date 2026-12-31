/*
 * Photo-to-PGN: schování podpisů na fotce partiáře před uložením a odesláním.
 * Okno, ve kterém se přes podpisy přetáhnou obdélníky, fotka se otočí a dva partiáře vedle sebe se rozdělí.
 *
 * Licence: GNU GPL 3 nebo novější.
 */
(function (root) {
  'use strict';

  const CSS = `
dialog { color: var(--fg); background: var(--surface); border: 1px solid var(--line); border-radius: 10px; padding: 14px; width: min(1100px, 100vw - 16px); max-width: none; max-height: calc(100dvh - 16px); }
dialog::backdrop { background: rgba(0,0,0,.6); }
dialog form { display: grid; gap: 10px; }
dialog h2 { margin: 0; font-size: 17px; }
.stage { justify-self: center; position: relative; line-height: 0; touch-action: none; cursor: crosshair; user-select: none; }
.stage canvas { max-width: 100%; max-height: calc(100dvh - 270px); min-height: 160px; }
.stage .mask { position: absolute; background: #777; border: 1px solid #fff; }
.stage .cut { position: absolute; top: 0; bottom: 0; border-left: 3px dashed var(--accent); pointer-events: none; }
dialog input[type=range] { width: min(320px, 100%); accent-color: var(--accent); }
dialog [hidden] { display: none !important; }
`;
  const HTML = `
  <form method="dialog">
    <h2 id="hEditor"></h2>
    <p class="note">Přetáhni obdélník přes každý podpis. Klepnutím na obdélník ho zrušíš.</p>
    <p class="note" id="turnNote" role="status"></p>
    <div class="stage" id="stage"></div>
    <div class="row">
      <button class="btn" type="button" id="rotBtn">Otočit</button>
      <label class="check" id="twoBox"><input type="checkbox" id="two"> Dva partiáře vedle sebe</label>
      <input type="range" id="cut" min="20" max="80" step="0.5" aria-label="Kde je předěl mezi partiáři">
    </div>
    <div class="row">
      <button class="btn primary" type="button" id="okBtn"></button>
      <button class="btn" type="button" id="dropBtn">Odebrat fotku</button>
      <button class="btn" type="submit">Zavřít</button>
    </div>
  </form>`;
  const $ = id => document.getElementById(id);
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

  // Nakreslí fotku otočenou o rot čtvrtotáček a s obdélníky masks { x, y, w, h } (0–1) přes podpisy
  async function draw(blob, rot, masks, maxEdge) {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image(); img.src = url;
      await img.decode().catch(() => { throw new Error('obrázek nejde otevřít'); });
      const k = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight)), w = img.naturalWidth * k, h = img.naturalHeight * k;
      const c = el('canvas', { width: Math.round(rot % 2 ? h : w), height: Math.round(rot % 2 ? w : h) }), x = c.getContext('2d');
      x.translate(c.width / 2, c.height / 2); x.rotate(rot * Math.PI / 2); x.drawImage(img, -w / 2, -h / 2, w, h); x.resetTransform();
      x.fillStyle = '#777';
      masks.forEach(m => x.fillRect(Math.floor(m.x * c.width), Math.floor(m.y * c.height), Math.ceil(m.w * c.width) + 1, Math.ceil(m.h * c.height) + 1));
      return c;
    } finally { URL.revokeObjectURL(url); }
  }
  // O kolik čtvrtotáček fotku otočit, aby partiář stál nastojato; null, když to nejde poznat
  const turn = async (blob, two) => { const c = await draw(blob, 0, [], 2800); return await SheetGrid.turn(c, two) ?? SheetGrid.turn(c, two, true); };
  // Kde (0–1) vede předěl mezi dvěma partiáři na fotce otočené o rot; null, když se nenajde ani jedna tabulka
  const gap = async (blob, rot) => { const c = await draw(blob, rot, [], 2800); return await SheetGrid.gap(c) ?? SheetGrid.gap(c, true); };
  const toBlob = c => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('fotku nejde uložit'))), 'image/jpeg', 0.92));
  // Levý (k = 0) nebo pravý partiář z fotky rozdělené v místě cut (0–1)
  async function half(blob, cut, k) {
    const c = await draw(blob, 0, [], 1e6), x = Math.round(c.width * cut), w = k ? c.width - x : x;
    const out = el('canvas', { width: w, height: c.height });
    out.getContext('2d').drawImage(c, k ? -x : 0, 0);
    return toBlob(out);
  }

  let ed = null; // { opts, blob, rot, masks, canvas, hand (otočil uživatel), cutSet (předěl už je daný) }
  /**
   * Otevře okno s fotkou. opts: { blob, title, okText, two, cut, noTwo, auto (fotku samo otočit), onOk({ rot, masks, two, cut }), onDrop() }
   * onOk vrátí false, když se nic nestalo a okno má zůstat, jak je.
   */
  function edit(opts) {
    ed = { opts, blob: opts.blob, rot: 0, masks: [], note: '', cutSet: !!opts.two && !opts.auto };
    $('hEditor').textContent = opts.title;
    $('two').checked = !!opts.two; $('cut').value = (opts.cut || 0.5) * 100; $('twoBox').hidden = !!opts.noTwo;
    $('okBtn').textContent = opts.okText;
    $('stage').replaceChildren(); $('turnNote').textContent = '';
    if (!$('editor').open) $('editor').showModal();
    return drawStage(opts.auto);
  }
  const close = () => $('editor').close();
  async function drawStage(auto) {
    const e = ed, my = e.draw = (e.draw || 0) + 1, old = () => e !== ed || my !== e.draw; // platí jen poslední překreslení
    $('okBtn').disabled = $('rotBtn').disabled = true;
    $('turnNote').textContent = auto || ($('two').checked && !e.cutSet) ? 'Hledám na fotce tabulku tahů…' : e.note;
    try {
      if (auto) {
        const r = await turn(e.blob, $('two').checked);
        if (old()) return;
        e.rot = r || 0;
        e.note = r ? 'Aplikace fotku sama otočila. Když stojí špatně, klepni na Otočit.' : r === null ? 'Fotka je možná otočená, aplikace to nepoznala. Když leží na boku nebo je vzhůru nohama, klepni na Otočit.' : '';
      }
      const cut = $('two').checked && !e.cutSet ? await gap(e.blob, e.rot) : null;
      if (old()) return;
      $('turnNote').textContent = e.note;
      if (cut && !e.cutSet) $('cut').value = cut * 100;
      const c = await draw(e.blob, e.rot, [], 1600);
      if (old()) return;
      e.canvas = c;
    } catch (err) { if (!old()) $('turnNote').textContent = '', $('stage').replaceChildren(el('p', { textContent: 'Tuhle fotku nejde otevřít (' + err.message + '). Odeber ji.' })); return; }
    $('okBtn').disabled = $('rotBtn').disabled = false;
    drawMasks();
  }
  function drawMasks() {
    $('cut').hidden = !$('two').checked;
    const pct = v => v * 100 + '%';
    const kids = ed.masks.map((m, i) => {
      const d = el('div', { className: 'mask', title: 'Zrušit' });
      Object.assign(d.style, { left: pct(m.x), top: pct(m.y), width: pct(m.w), height: pct(m.h) });
      d.dataset.i = i;
      return d;
    });
    if ($('two').checked) { const c = el('div', { className: 'cut' }); c.style.left = $('cut').value + '%'; kids.push(c); }
    $('stage').replaceChildren(ed.canvas, ...kids);
  }
  document.head.append(el('style', { textContent: CSS }));
  const dialog = el('dialog', { id: 'editor', innerHTML: HTML });
  dialog.setAttribute('aria-labelledby', 'hEditor');
  document.body.append(dialog);
  $('cut').oninput = () => { ed.cutSet = true; drawMasks(); };
  // dva partiáře se hledají každý ve své půlce: natočení určit znovu, dokud do fotky uživatel nesáhl
  $('two').onchange = () => drawStage(ed.opts.auto && !ed.hand && !ed.masks.length);
  $('rotBtn').onclick = () => { ed.hand = true; ed.note = ''; ed.rot = (ed.rot + 1) % 4; ed.masks = ed.masks.map(m => ({ x: 1 - m.y - m.h, y: m.x, w: m.h, h: m.w })); drawStage(); };
  $('stage').addEventListener('pointerdown', e => {
    if (!ed || !ed.canvas || e.button || $('okBtn').disabled) return; // při hledání se fotka ještě může otočit
    e.preventDefault();
    const r = ed.canvas.getBoundingClientRect(), hit = e.target.dataset.i;
    const at = q => [Math.min(1, Math.max(0, (q.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (q.clientY - r.top) / r.height))];
    const [x0, y0] = at(e), m = { x: x0, y: y0, w: 0, h: 0 }, masks = ed.masks;
    $('stage').setPointerCapture(e.pointerId);
    const move = q => { const [x, y] = at(q); Object.assign(m, { x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) }); if (!masks.includes(m)) masks.push(m); drawMasks(); };
    const up = () => {
      $('stage').removeEventListener('pointermove', move); $('stage').removeEventListener('pointerup', up); $('stage').removeEventListener('pointercancel', up);
      if (m.w * r.width < 6 || m.h * r.height < 6) { // jen klepnutí
        if (masks.includes(m)) masks.splice(masks.indexOf(m), 1);
        if (hit != null) masks.splice(+hit, 1);
      }
      drawMasks();
    };
    $('stage').addEventListener('pointermove', move); $('stage').addEventListener('pointerup', up); $('stage').addEventListener('pointercancel', up);
  });
  $('okBtn').onclick = async () => {
    const e = ed;
    $('okBtn').disabled = true;
    let done = false;
    try { done = await e.opts.onOk({ rot: e.rot, masks: e.masks, two: $('two').checked, cut: $('cut').value / 100 }); }
    catch (err) { if (e === ed) $('turnNote').textContent = 'Fotku se nepodařilo připravit (' + err.message + '). Zkus to znovu, nebo ji odeber a vyfoť znovu.'; }
    if (done === false && e === ed) $('okBtn').disabled = false;
  };
  $('dropBtn').onclick = () => ed.opts.onDrop();

  root.Signatures = { edit, close, draw, turn, gap, half, toBlob };
})(typeof self !== 'undefined' ? self : this);
