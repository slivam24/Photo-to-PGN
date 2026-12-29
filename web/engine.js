/*
 * Photo-to-PGN: šachový motor Stockfish (lite, jedno vlákno) ve workeru.
 * ChessEngine(fens) -> Promise<{ pozice: { tah UCI: centipěšce } }>, všechny tahy na hloubku 6.
 *
 * Licence: GNU GPL 3 nebo novější.
 */
(function (root) {
  'use strict';

  let sf = null;
  function engine(fens) {
    if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') return Promise.reject(new Error('bez motoru'));
    if (!sf) { sf = new Worker('stockfish-19-lite-single.js'); sf.postMessage('uci'); sf.postMessage('setoption name MultiPV value 250'); }
    return new Promise((resolve, reject) => {
      const out = {}; let i = 0, moves = {};
      // motor, který se nenačte nebo neodpovídá, se vypne (aplikace jede dál bez něj)
      let timer;
      const fail = e => { clearTimeout(timer); if (sf) sf.terminate(); sf = null; reject(e); };
      const wait = () => { clearTimeout(timer); timer = setTimeout(() => fail(new Error('motor neodpovídá')), 30000); };
      // ucinewgame: bez vyčištění paměti motoru závisí ohodnocení na pozicích rozebraných předtím (stejná partie by dala jiné návrhy)
      const go = () => { wait(); sf.postMessage('ucinewgame'); sf.postMessage('position fen ' + fens[i]); sf.postMessage('go depth 6'); };
      sf.onerror = fail;
      sf.onmessage = e => {
        const line = String(e.data), m = line.match(/^info depth 6 .*multipv \d+ score (cp|mate) (-?\d+) .* pv (\S+)/);
        if (m) moves[m[3]] = m[1] === 'cp' ? +m[2] : (+m[2] > 0 ? 10000 : -10000);
        if (/^bestmove/.test(line)) { out[Scoresheet.fenKey(fens[i])] = moves; moves = {}; if (++i < fens.length) go(); else { clearTimeout(timer); resolve(out); } }
      };
      go();
    });
  }
  // jeden motor pro celou stránku: dotazy jdou po sobě
  let last = Promise.resolve();
  root.ChessEngine = fens => (last = last.catch(() => {}).then(() => engine(fens)));
})(typeof self !== 'undefined' ? self : this);
