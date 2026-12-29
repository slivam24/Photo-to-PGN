/*
 * Photo-to-PGN: skládání partie (scoresheet-core.js) mimo hlavní vlákno, ať stránka při výpočtu nezamrzne.
 * Tentýž soubor běží na stránce i jako worker. Když worker nejde spustit (otevřeno ze souboru), počítá se na stránce.
 *
 * ScoresheetCompute.create() -> run(úloha, ...argumenty) -> Promise; každý run má vlastní worker, úlohy v něm jdou po sobě.
 *
 * Licence: GNU GPL 3 nebo novější.
 */
(function (root) {
  'use strict';

  const evals = {}; // rozbor pozic motorem: na stránce společný všem kontrolám, worker má kopii
  const JOBS = {
    mergeSheets: (a, b, lang) => Scoresheet.mergeSheets(a, b, { Chess, lang }),
    alignSheets: (a, b, lang) => Scoresheet.alignSheets(a, b, { Chess, lang }),
    fillGaps: (plies, lang) => Scoresheet.fillGaps(plies, { Chess, lang }),
    reconcile: (plies, options) => Scoresheet.reconcile(plies, Object.assign({ Chess, evals }, options)),
    secondLook: (plies, lang) => Scoresheet.secondLook(plies, evals, { Chess, lang })
  };

  if (typeof document === 'undefined') {
    importScripts('chess.js', 'scoresheet-core.js');
    root.onmessage = ({ data: { id, job, args, found } }) => {
      Object.assign(evals, found);
      try { root.postMessage({ id, result: JOBS[job](...args) }); }
      catch (e) { root.postMessage({ id, error: e.message }); }
    };
    return;
  }

  // Nejpomalejší úlohy závisí jen na zápisu a tatáž partie se počítá na pozadí i po otevření: výsledek je společný celé stránce
  const memo = new Map(), MEMO = new Set(['mergeSheets', 'alignSheets', 'fillGaps']);

  function create() {
    let worker = null, sent = 0, last = 0;
    const waiting = new Map(); // id -> { job, args, resolve, reject }
    const local = w => { try { w.resolve(JOBS[w.job](...w.args)); } catch (e) { w.reject(e); } };
    function start() {
      try { worker = new Worker('compute.js'); } catch (e) { worker = false; return; }
      worker.onmessage = ({ data: { id, result, error } }) => {
        const w = waiting.get(id);
        waiting.delete(id);
        if (error) w.reject(new Error(error)); else w.resolve(result);
      };
      // worker se nenačetl: čekající úlohy dopočítá stránka
      worker.onerror = () => { worker.terminate(); worker = false; const all = [...waiting.values()]; waiting.clear(); all.forEach(local); };
    }
    const post = (job, args) => new Promise((resolve, reject) => {
      if (worker === null) start();
      const w = { job, args, resolve, reject };
      if (!worker) { setTimeout(() => local(w)); return; } // až se vykreslí kolečko
      const keys = Object.keys(evals).slice(sent), found = {}; // jen pozice, které worker ještě nemá
      keys.forEach(k => { found[k] = evals[k]; });
      sent += keys.length;
      waiting.set(++last, w);
      worker.postMessage({ id: last, job, args, found });
    });
    return (job, ...args) => {
      if (!MEMO.has(job)) return post(job, args);
      const key = job + JSON.stringify(args);
      if (!memo.has(key)) {
        if (memo.size > 300) memo.clear();
        const p = post(job, args);
        p.catch(() => memo.delete(key));
        memo.set(key, p);
      }
      return memo.get(key);
    };
  }

  root.ScoresheetCompute = { create, evals };
})(typeof self !== 'undefined' ? self : this);
