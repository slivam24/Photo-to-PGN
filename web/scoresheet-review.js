/*
 * Photo-to-PGN: kontrola a oprava přečteného partiáře.
 *
 * Zobrazí hlavičku a tahy, nejisté tahy zvýrazní a po klepnutí na tah nabídne
 * pozici před tahem, co je na papíře, a legální tahy k výběru. Každá oprava
 * znovu přepočítá zbytek partie (scoresheet-core.js, na pozadí přes compute.js).
 *
 * Používá barvy z CSS proměnných hostitelské stránky (--bg, --surface, --fg, --muted,
 * --line, --accent, --accent-fg, --accent-soft, --warn, --font-mono).
 *
 * Licence: GNU GPL 3 nebo novější.
 */
(function (root) {
  'use strict';

  const CSS = `
.ss { display: grid; gap: 12px; }
.ss-sum { margin: 0; font-size: 14px; }
.ss-sum b { font-weight: 600; }
.ss-sum.bad { color: var(--warn); }
.ss-all { display: flex; gap: 8px; align-items: center; margin: 6px 0 0; font-size: 14px; }
.ss-crop:empty { display: none; }
.ss-h { margin: 8px 0 0; font-size: 15px; }
.ss-notes { margin: 0; font-size: 13px; color: var(--muted); }
.ss-head { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.ss-head label { display: grid; gap: 3px; font-size: 13px; color: var(--muted); }
.ss-head input, .ss-head select { font: inherit; color: var(--fg); background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 7px 9px; width: 100%; min-width: 0; }
.ss-moves { display: grid; grid-template-columns: auto 1fr 1fr; gap: 3px 4px; align-items: stretch; font-family: var(--font-mono); font-size: 14px; }
.ss-num { color: var(--muted); padding: 6px 4px 0 0; text-align: right; font-size: 13px; }
.ss-mv { font: inherit; text-align: left; color: var(--fg); background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 5px 8px; min-height: 34px; cursor: pointer; display: flex; flex-direction: column; justify-content: center; min-width: 0; }
.ss-mv small { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ss-mv.flag { border-color: var(--warn); background: color-mix(in srgb, var(--warn) 10%, var(--surface)); }
.ss-mv.ok { border-color: var(--accent); }
.ss-mv.stop { border-style: dashed; border-color: var(--warn); color: var(--muted); font-style: italic; }
.ss-mv.cur { outline: 2px solid var(--accent); outline-offset: 1px; }
.ss-mv:disabled { opacity: .55; cursor: default; }
.ss-legend { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12px; color: var(--muted); margin: 0; }
.ss-legend i { display: inline-block; width: 12px; height: 12px; border-radius: 3px; border: 1px solid var(--line); vertical-align: -2px; margin-right: 4px; background: var(--surface); }
.ss-legend i.flag { border-color: var(--warn); background: color-mix(in srgb, var(--warn) 15%, var(--surface)); }
.ss-legend i.ok { border-color: var(--accent); }
.ss-detail { border: 1px solid var(--line); border-radius: 8px; background: var(--surface); padding: 12px; display: grid; gap: 10px; }
.ss-detail h4 { margin: 0; font-size: 15px; font-weight: 600; }
.ss-detail p { margin: 0; font-size: 14px; }
.ss-detail .ss-written { font-family: var(--font-mono); font-weight: 600; }
.ss-row { display: flex; gap: 12px; align-items: flex-start; flex-wrap: wrap; }
.ss-board { display: grid; grid-template-columns: repeat(8, 1fr); width: min(320px, 100%); aspect-ratio: 1; border: 1px solid var(--line); flex: none; }
.ss-board div { background-position: center; background-size: 100% 100%; background-repeat: no-repeat; }
.ss-board .l { background-color: #eeeed2; } .ss-board .d { background-color: #769656; }
.ss-board div { cursor: pointer; } .ss-board .sel { box-shadow: inset 0 0 0 4px #e8a400; } .ss-board .tgt { box-shadow: inset 0 0 0 4px rgba(232,164,0,.6); }
.ss-eng { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; width: 100%; font-size: 13px; color: var(--muted); }
.ss-board .from { box-shadow: inset 0 0 0 3px rgba(47,107,79,.55); } .ss-board .to { box-shadow: inset 0 0 0 3px rgba(47,107,79,.95); }
/* Figury: sada cburnett (Colin M. L. Burnett, GPL), převzaté z PGN editoru */
.ss-board .p-wp { background-image: url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0NSIgaGVpZ2h0PSI0NSI+PHBhdGggZD0iTTIyLjUgOWMtMi4yMSAwLTQgMS43OS00IDQgMCAuODkuMjkgMS43MS43OCAyLjM4QzE3LjMzIDE2LjUgMTYgMTguNTkgMTYgMjFjMCAyLjAzLjk0IDMuODQgMi40MSA1LjAzLTMgMS4wNi03LjQxIDUuNTUtNy40MSAxMy40N2gyM2MwLTcuOTItNC40MS0xMi40MS03LjQxLTEzLjQ3IDEuNDctMS4xOSAyLjQxLTMgMi40MS01LjAzIDAtMi40MS0xLjMzLTQuNS0zLjI4LTUuNjIuNDktLjY3Ljc4LTEuNDkuNzgtMi4zOCAwLTIuMjEtMS43OS00LTQtNHoiIGZpbGw9IiNmZmYiIHN0cm9rZT0iIzAwMCIgc3Ryb2tlLXdpZHRoPSIxLjUiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPjwvc3ZnPg=='); }
.ss-board .p-wb { background-image: url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0NSIgaGVpZ2h0PSI0NSI+PGcgZmlsbD0ibm9uZSIgZmlsbC1ydWxlPSJldmVub2RkIiBzdHJva2U9IiMwMDAiIHN0cm9rZS13aWR0aD0iMS41IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxnIGZpbGw9IiNmZmYiIHN0cm9rZS1saW5lY2FwPSJidXR0Ij48cGF0aCBkPSJNOSAzNmMzLjM5LS45NyAxMC4xMS40MyAxMy41LTIgMy4zOSAyLjQzIDEwLjExIDEuMDMgMTMuNSAyIDAgMCAxLjY1LjU0IDMgMi0uNjguOTctMS42NS45OS0zIC41LTMuMzktLjk3LTEwLjExLjQ2LTEzLjUtMS0zLjM5IDEuNDYtMTAuMTEuMDMtMTMuNSAxLTEuMzU0LjQ5LTIuMzIzLjQ3LTMtLjUgMS4zNTQtMS45NCAzLTIgMy0yeiIvPjxwYXRoIGQ9Ik0xNSAzMmMyLjUgMi41IDEyLjUgMi41IDE1IDAgLjUtMS41IDAtMiAwLTIgMC0yLjUtMi41LTQtMi41LTQgNS41LTEuNSA2LTExLjUtNS0xNS41LTExIDQtMTAuNSAxNC01IDE1LjUgMCAwLTIuNSAxLjUtMi41IDQgMCAwLS41LjUgMCAyeiIvPjxwYXRoIGQ9Ik0yNSA4YTIuNSAyLjUgMCAxIDEtNSAwIDIuNSAyLjUgMCAxIDEgNSAweiIvPjwvZz48cGF0aCBkPSJNMTcuNSAyNmgxME0xNSAzMGgxNW0tNy41LTE0LjV2NU0yMCAxOGg1IiBzdHJva2UtbGluZWpvaW49Im1pdGVyIi8+PC9nPjwvc3ZnPg=='); }
.ss-board .p-wn { background-image: url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0NSIgaGVpZ2h0PSI0NSI+PGcgZmlsbD0ibm9uZSIgZmlsbC1ydWxlPSJldmVub2RkIiBzdHJva2U9IiMwMDAiIHN0cm9rZS13aWR0aD0iMS41IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxwYXRoIGQ9Ik0yMiAxMGMxMC41IDEgMTYuNSA4IDE2IDI5SDE1YzAtOSAxMC02LjUgOC0yMSIgZmlsbD0iI2ZmZiIvPjxwYXRoIGQ9Ik0yNCAxOGMuMzggMi45MS01LjU1IDcuMzctOCA5LTMgMi0yLjgyIDQuMzQtNSA0LTEuMDQyLS45NCAxLjQxLTMuMDQgMC0zLTEgMCAuMTkgMS4yMy0xIDItMSAwLTQuMDAzIDEtNC00IDAtMiA2LTEyIDYtMTJzMS44OS0xLjkgMi0zLjVjLS43My0uOTk0LS41LTItLjUtMyAxLTEgMyAyLjUgMyAyLjVoMnMuNzgtMS45OTIgMi41LTNjMSAwIDEgMyAxIDMiIGZpbGw9IiNmZmYiLz48cGF0aCBkPSJNOS41IDI1LjVhLjUuNSAwIDEgMS0xIDAgLjUuNSAwIDEgMSAxIDB6bTUuNDMzLTkuNzVhLjUgMS41IDMwIDEgMS0uODY2LS41LjUgMS41IDMwIDEgMSAuODY2LjV6IiBmaWxsPSIjMDAwIi8+PC9nPjwvc3ZnPg=='); }
.ss-board .p-wr { background-image: url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0NSIgaGVpZ2h0PSI0NSI+PGcgZmlsbD0iI2ZmZiIgZmlsbC1ydWxlPSJldmVub2RkIiBzdHJva2U9IiMwMDAiIHN0cm9rZS13aWR0aD0iMS41IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxwYXRoIGQ9Ik05IDM5aDI3di0zSDl2M3ptMy0zdi00aDIxdjRIMTJ6bS0xLTIyVjloNHYyaDVWOWg1djJoNVY5aDR2NSIgc3Ryb2tlLWxpbmVjYXA9ImJ1dHQiLz48cGF0aCBkPSJNMzQgMTRsLTMgM0gxNGwtMy0zIi8+PHBhdGggZD0iTTMxIDE3djEyLjVIMTRWMTciIHN0cm9rZS1saW5lY2FwPSJidXR0IiBzdHJva2UtbGluZWpvaW49Im1pdGVyIi8+PHBhdGggZD0iTTMxIDI5LjVsMS41IDIuNWgtMjBsMS41LTIuNSIvPjxwYXRoIGQ9Ik0xMSAxNGgyMyIgZmlsbD0ibm9uZSIgc3Ryb2tlLWxpbmVqb2luPSJtaXRlciIvPjwvZz48L3N2Zz4='); }
.ss-board .p-wq { background-image: url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0NSIgaGVpZ2h0PSI0NSI+PGcgZmlsbD0iI2ZmZiIgZmlsbC1ydWxlPSJldmVub2RkIiBzdHJva2U9IiMwMDAiIHN0cm9rZS13aWR0aD0iMS41IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxwYXRoIGQ9Ik04IDEyYTIgMiAwIDEgMS00IDAgMiAyIDAgMSAxIDQgMHptMTYuNS00LjVhMiAyIDAgMSAxLTQgMCAyIDIgMCAxIDEgNCAwek00MSAxMmEyIDIgMCAxIDEtNCAwIDIgMiAwIDEgMSA0IDB6TTE2IDguNWEyIDIgMCAxIDEtNCAwIDIgMiAwIDEgMSA0IDB6TTMzIDlhMiAyIDAgMSAxLTQgMCAyIDIgMCAxIDEgNCAweiIvPjxwYXRoIGQ9Ik05IDI2YzguNS0xLjUgMjEtMS41IDI3IDBsMi0xMi03IDExVjExbC01LjUgMTMuNS0zLTE1LTMgMTUtNS41LTE0VjI1TDcgMTRsMiAxMnoiIHN0cm9rZS1saW5lY2FwPSJidXR0Ii8+PHBhdGggZD0iTTkgMjZjMCAyIDEuNSAyIDIuNSA0IDEgMS41IDEgMSAuNSAzLjUtMS41IDEtMS41IDIuNS0xLjUgMi41LTEuNSAxLjUuNSAyLjUuNSAyLjUgNi41IDEgMTYuNSAxIDIzIDAgMCAwIDEuNS0xIDAtMi41IDAgMCAuNS0xLjUtMS0yLjUtLjUtMi41LS41LTIgLjUtMy41IDEtMiAyLjUtMiAyLjUtNC04LjUtMS41LTE4LjUtMS41LTI3IDB6IiBzdHJva2UtbGluZWNhcD0iYnV0dCIvPjxwYXRoIGQ9Ik0xMS41IDMwYzMuNS0xIDE4LjUtMSAyMiAwTTEyIDMzLjVjNi0xIDE1LTEgMjEgMCIgZmlsbD0ibm9uZSIvPjwvZz48L3N2Zz4='); }
.ss-board .p-wk { background-image: url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0NSIgaGVpZ2h0PSI0NSI+PGcgZmlsbD0ibm9uZSIgZmlsbC1ydWxlPSJldmVub2RkIiBzdHJva2U9IiMwMDAiIHN0cm9rZS13aWR0aD0iMS41IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxwYXRoIGQ9Ik0yMi41IDExLjYzVjZNMjAgOGg1IiBzdHJva2UtbGluZWpvaW49Im1pdGVyIi8+PHBhdGggZD0iTTIyLjUgMjVzNC41LTcuNSAzLTEwLjVjMCAwLTEtMi41LTMtMi41cy0zIDIuNS0zIDIuNWMtMS41IDMgMyAxMC41IDMgMTAuNSIgZmlsbD0iI2ZmZiIgc3Ryb2tlLWxpbmVjYXA9ImJ1dHQiIHN0cm9rZS1saW5lam9pbj0ibWl0ZXIiLz48cGF0aCBkPSJNMTEuNSAzN2M1LjUgMy41IDE1LjUgMy41IDIxIDB2LTdzOS00LjUgNi0xMC41Yy00LTYuNS0xMy41LTMuNS0xNiA0VjI3di0zLjVjLTMuNS03LjUtMTMtMTAuNS0xNi00LTMgNiA1IDEwIDUgMTBWMzd6IiBmaWxsPSIjZmZmIi8+PHBhdGggZD0iTTExLjUgMzBjNS41LTMgMTUuNS0zIDIxIDBtLTIxIDMuNWM1LjUtMyAxNS41LTMgMjEgMG0tMjEgMy41YzUuNS0zIDE1LjUtMyAyMSAwIi8+PC9nPjwvc3ZnPg=='); }
.ss-board .p-bp { background-image: url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0NSIgaGVpZ2h0PSI0NSI+PHBhdGggZD0iTTIyLjUgOWMtMi4yMSAwLTQgMS43OS00IDQgMCAuODkuMjkgMS43MS43OCAyLjM4QzE3LjMzIDE2LjUgMTYgMTguNTkgMTYgMjFjMCAyLjAzLjk0IDMuODQgMi40MSA1LjAzLTMgMS4wNi03LjQxIDUuNTUtNy40MSAxMy40N2gyM2MwLTcuOTItNC40MS0xMi40MS03LjQxLTEzLjQ3IDEuNDctMS4xOSAyLjQxLTMgMi40MS01LjAzIDAtMi40MS0xLjMzLTQuNS0zLjI4LTUuNjIuNDktLjY3Ljc4LTEuNDkuNzgtMi4zOCAwLTIuMjEtMS43OS00LTQtNHoiIHN0cm9rZT0iIzAwMCIgc3Ryb2tlLXdpZHRoPSIxLjUiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPjwvc3ZnPg=='); }
.ss-board .p-bb { background-image: url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0NSIgaGVpZ2h0PSI0NSI+PGcgZmlsbD0ibm9uZSIgZmlsbC1ydWxlPSJldmVub2RkIiBzdHJva2U9IiMwMDAiIHN0cm9rZS13aWR0aD0iMS41IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxnIGZpbGw9IiMwMDAiIHN0cm9rZS1saW5lY2FwPSJidXR0Ij48cGF0aCBkPSJNOSAzNmMzLjM5LS45NyAxMC4xMS40MyAxMy41LTIgMy4zOSAyLjQzIDEwLjExIDEuMDMgMTMuNSAyIDAgMCAxLjY1LjU0IDMgMi0uNjguOTctMS42NS45OS0zIC41LTMuMzktLjk3LTEwLjExLjQ2LTEzLjUtMS0zLjM5IDEuNDYtMTAuMTEuMDMtMTMuNSAxLTEuMzU0LjQ5LTIuMzIzLjQ3LTMtLjUgMS4zNTQtMS45NCAzLTIgMy0yeiIvPjxwYXRoIGQ9Ik0xNSAzMmMyLjUgMi41IDEyLjUgMi41IDE1IDAgLjUtMS41IDAtMiAwLTIgMC0yLjUtMi41LTQtMi41LTQgNS41LTEuNSA2LTExLjUtNS0xNS41LTExIDQtMTAuNSAxNC01IDE1LjUgMCAwLTIuNSAxLjUtMi41IDQgMCAwLS41LjUgMCAyeiIvPjxwYXRoIGQ9Ik0yNSA4YTIuNSAyLjUgMCAxIDEtNSAwIDIuNSAyLjUgMCAxIDEgNSAweiIvPjwvZz48cGF0aCBkPSJNMTcuNSAyNmgxME0xNSAzMGgxNW0tNy41LTE0LjV2NU0yMCAxOGg1IiBzdHJva2U9IiNlY2VjZWMiIHN0cm9rZS1saW5lam9pbj0ibWl0ZXIiLz48L2c+PC9zdmc+'); }
.ss-board .p-bn { background-image: url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0NSIgaGVpZ2h0PSI0NSI+PGcgZmlsbD0ibm9uZSIgZmlsbC1ydWxlPSJldmVub2RkIiBzdHJva2U9IiMwMDAiIHN0cm9rZS13aWR0aD0iMS41IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxwYXRoIGQ9Ik0yMiAxMGMxMC41IDEgMTYuNSA4IDE2IDI5SDE1YzAtOSAxMC02LjUgOC0yMSIgZmlsbD0iIzAwMCIvPjxwYXRoIGQ9Ik0yNCAxOGMuMzggMi45MS01LjU1IDcuMzctOCA5LTMgMi0yLjgyIDQuMzQtNSA0LTEuMDQyLS45NCAxLjQxLTMuMDQgMC0zLTEgMCAuMTkgMS4yMy0xIDItMSAwLTQuMDAzIDEtNC00IDAtMiA2LTEyIDYtMTJzMS44OS0xLjkgMi0zLjVjLS43My0uOTk0LS41LTItLjUtMyAxLTEgMyAyLjUgMyAyLjVoMnMuNzgtMS45OTIgMi41LTNjMSAwIDEgMyAxIDMiIGZpbGw9IiMwMDAiLz48cGF0aCBkPSJNOS41IDI1LjVhLjUuNSAwIDEgMS0xIDAgLjUuNSAwIDEgMSAxIDB6bTUuNDMzLTkuNzVhLjUgMS41IDMwIDEgMS0uODY2LS41LjUgMS41IDMwIDEgMSAuODY2LjV6IiBmaWxsPSIjZWNlY2VjIiBzdHJva2U9IiNlY2VjZWMiLz48cGF0aCBkPSJNMjQuNTUgMTAuNGwtLjQ1IDEuNDUuNS4xNWMzLjE1IDEgNS42NSAyLjQ5IDcuOSA2Ljc1UzM1Ljc1IDI5LjA2IDM1LjI1IDM5bC0uMDUuNWgyLjI1bC4wNS0uNWMuNS0xMC4wNi0uODgtMTYuODUtMy4yNS0yMS4zNC0yLjM3LTQuNDktNS43OS02LjY0LTkuMTktNy4xNmwtLjUxLS4xeiIgZmlsbD0iI2VjZWNlYyIgc3Ryb2tlPSJub25lIi8+PC9nPjwvc3ZnPg=='); }
.ss-board .p-br { background-image: url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0NSIgaGVpZ2h0PSI0NSI+PGcgZmlsbC1ydWxlPSJldmVub2RkIiBzdHJva2U9IiMwMDAiIHN0cm9rZS13aWR0aD0iMS41IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxwYXRoIGQ9Ik05IDM5aDI3di0zSDl2M3ptMy41LTdsMS41LTIuNWgxN2wxLjUgMi41aC0yMHptLS41IDR2LTRoMjF2NEgxMnoiIHN0cm9rZS1saW5lY2FwPSJidXR0Ii8+PHBhdGggZD0iTTE0IDI5LjV2LTEzaDE3djEzSDE0eiIgc3Ryb2tlLWxpbmVjYXA9ImJ1dHQiIHN0cm9rZS1saW5lam9pbj0ibWl0ZXIiLz48cGF0aCBkPSJNMTQgMTYuNUwxMSAxNGgyM2wtMyAyLjVIMTR6TTExIDE0VjloNHYyaDVWOWg1djJoNVY5aDR2NUgxMXoiIHN0cm9rZS1saW5lY2FwPSJidXR0Ii8+PHBhdGggZD0iTTEyIDM1LjVoMjFtLTIwLTRoMTltLTE4LTJoMTdtLTE3LTEzaDE3TTExIDE0aDIzIiBmaWxsPSJub25lIiBzdHJva2U9IiNlY2VjZWMiIHN0cm9rZS13aWR0aD0iMSIgc3Ryb2tlLWxpbmVqb2luPSJtaXRlciIvPjwvZz48L3N2Zz4='); }
.ss-board .p-bq { background-image: url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0NSIgaGVpZ2h0PSI0NSI+PGcgZmlsbC1ydWxlPSJldmVub2RkIiBzdHJva2U9IiMwMDAiIHN0cm9rZS13aWR0aD0iMS41IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxnIHN0cm9rZT0ibm9uZSI+PGNpcmNsZSBjeD0iNiIgY3k9IjEyIiByPSIyLjc1Ii8+PGNpcmNsZSBjeD0iMTQiIGN5PSI5IiByPSIyLjc1Ii8+PGNpcmNsZSBjeD0iMjIuNSIgY3k9IjgiIHI9IjIuNzUiLz48Y2lyY2xlIGN4PSIzMSIgY3k9IjkiIHI9IjIuNzUiLz48Y2lyY2xlIGN4PSIzOSIgY3k9IjEyIiByPSIyLjc1Ii8+PC9nPjxwYXRoIGQ9Ik05IDI2YzguNS0xLjUgMjEtMS41IDI3IDBsMi41LTEyLjVMMzEgMjVsLS4zLTE0LjEtNS4yIDEzLjYtMy0xNC41LTMgMTQuNS01LjItMTMuNkwxNCAyNSA2LjUgMTMuNSA5IDI2eiIgc3Ryb2tlLWxpbmVjYXA9ImJ1dHQiLz48cGF0aCBkPSJNOSAyNmMwIDIgMS41IDIgMi41IDQgMSAxLjUgMSAxIC41IDMuNS0xLjUgMS0xLjUgMi41LTEuNSAyLjUtMS41IDEuNS41IDIuNS41IDIuNSA2LjUgMSAxNi41IDEgMjMgMCAwIDAgMS41LTEgMC0yLjUgMCAwIC41LTEuNS0xLTIuNS0uNS0yLjUtLjUtMiAuNS0zLjUgMS0yIDIuNS0yIDIuNS00LTguNS0xLjUtMTguNS0xLjUtMjcgMHoiIHN0cm9rZS1saW5lY2FwPSJidXR0Ii8+PHBhdGggZD0iTTExIDM4LjVhMzUgMzUgMSAwIDAgMjMgMCIgZmlsbD0ibm9uZSIgc3Ryb2tlLWxpbmVjYXA9ImJ1dHQiLz48cGF0aCBkPSJNMTEgMjlhMzUgMzUgMSAwIDEgMjMgMG0tMjEuNSAyLjVoMjBtLTIxIDNhMzUgMzUgMSAwIDAgMjIgMG0tMjMgM2EzNSAzNSAxIDAgMCAyNCAwIiBmaWxsPSJub25lIiBzdHJva2U9IiNlY2VjZWMiLz48L2c+PC9zdmc+'); }
.ss-board .p-bk { background-image: url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0NSIgaGVpZ2h0PSI0NSI+PGcgZmlsbD0ibm9uZSIgZmlsbC1ydWxlPSJldmVub2RkIiBzdHJva2U9IiMwMDAiIHN0cm9rZS13aWR0aD0iMS41IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxwYXRoIGQ9Ik0yMi41IDExLjYzVjYiIHN0cm9rZS1saW5lam9pbj0ibWl0ZXIiLz48cGF0aCBkPSJNMjIuNSAyNXM0LjUtNy41IDMtMTAuNWMwIDAtMS0yLjUtMy0yLjVzLTMgMi41LTMgMi41Yy0xLjUgMyAzIDEwLjUgMyAxMC41IiBmaWxsPSIjMDAwIiBzdHJva2UtbGluZWNhcD0iYnV0dCIgc3Ryb2tlLWxpbmVqb2luPSJtaXRlciIvPjxwYXRoIGQ9Ik0xMS41IDM3YzUuNSAzLjUgMTUuNSAzLjUgMjEgMHYtN3M5LTQuNSA2LTEwLjVjLTQtNi41LTEzLjUtMy41LTE2IDRWMjd2LTMuNWMtMy41LTcuNS0xMy0xMC41LTE2LTQtMyA2IDUgMTAgNSAxMFYzN3oiIGZpbGw9IiMwMDAiLz48cGF0aCBkPSJNMjAgOGg1IiBzdHJva2UtbGluZWpvaW49Im1pdGVyIi8+PHBhdGggZD0iTTMyIDI5LjVzOC41LTQgNi4wMy05LjY1QzM0LjE1IDE0IDI1IDE4IDIyLjUgMjQuNWwuMDEgMi4xLS4wMS0yLjFDMjAgMTggOS45MDYgMTQgNi45OTcgMTkuODVjLTIuNDk3IDUuNjUgNC44NTMgOSA0Ljg1MyA5IiBzdHJva2U9IiNlY2VjZWMiLz48cGF0aCBkPSJNMTEuNSAzMGM1LjUtMyAxNS41LTMgMjEgMG0tMjEgMy41YzUuNS0zIDE1LjUtMyAyMSAwbS0yMSAzLjVjNS41LTMgMTUuNS0zIDIxIDAiIHN0cm9rZT0iI2VjZWNlYyIvPjwvZz48L3N2Zz4='); }
/* Souřadnice v krajních polích */
.ss-board div { position: relative; }
.ss-board [data-rank]::before, .ss-board [data-file]::after { position: absolute; font: 600 10px/1 var(--font-ui, inherit); pointer-events: none; color: #4b6634; }
.ss-board .d::before, .ss-board .d::after { color: #fff; }
.ss-board [data-rank]::before { content: attr(data-rank); left: 2px; top: 2px; }
.ss-board [data-file]::after { content: attr(data-file); right: 2px; bottom: 2px; }
.ss-board .drag::before, .ss-board .drag::after { content: none; }
.ss-opts { display: flex; flex-wrap: wrap; gap: 6px; flex: 1; min-width: 160px; align-content: flex-start; }
.ss-opt { font: inherit; font-family: var(--font-mono); font-size: 14px; color: var(--fg); background: var(--bg); border: 1px solid var(--line); border-radius: 6px; padding: 6px 10px; cursor: pointer; }
.ss-opt kbd { font: 11px var(--font-ui, inherit); color: var(--muted); margin-right: 6px; }
.ss-opt[aria-pressed="true"] kbd { color: inherit; }
.ss-hint { color: var(--muted); font-size: 12px; margin: 6px 0 0; }
@media (pointer: coarse) { .ss-hint { display: none; } .ss-opt { min-width: 64px; min-height: 44px; font-size: 16px; } .ss-opt kbd { display: none; } }
/* Jak moc se návrh podobá zápisu: délka proužku */
.ss-picks { display: flex; flex-wrap: wrap; gap: 6px; align-content: flex-start; width: 100%; }
.ss-bar { display: block; height: 4px; margin-top: 3px; border-radius: 2px; background: linear-gradient(currentColor, currentColor) no-repeat 0 0 / calc(var(--p) * 100%) 100%, color-mix(in srgb, currentColor 18%, transparent); }
.ss-say { display: grid; gap: 6px; align-content: start; }
.ss-opt[aria-pressed="true"] { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }
.ss-detail select { font: inherit; font-family: var(--font-mono); color: var(--fg); background: var(--bg); border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px; }
.ss-acts { display: flex; flex-wrap: wrap; gap: 8px; }
.ss-btn { font: inherit; font-weight: 500; font-size: 14px; color: var(--fg); background: var(--bg); border: 1px solid var(--line); border-radius: 6px; padding: 7px 12px; cursor: pointer; min-height: 38px; }
.ss-btn.primary { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }
.ss-btn:disabled { opacity: .45; cursor: default; }
/* Přepočet: malý nápis, ukáže se, až když trvá déle než okamžik */
.ss-wait { position: fixed; left: 50%; bottom: 12px; transform: translateX(-50%); z-index: 5; margin: 0; padding: 4px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: var(--muted); font-size: 13px; white-space: nowrap; animation: ss-show 0s .25s both; }
@keyframes ss-show { from { visibility: hidden; } to { visibility: visible; } }
.ss-board .own { touch-action: none; }
.ss-board .drag { position: relative; z-index: 1; background-color: transparent; box-shadow: none; pointer-events: none; }
/* Úzký displej: fotky partiáře se tlačítkem vysunou do horní poloviny obrazovky, šachovnice zůstane vidět pod nimi */
.ss-peek { display: none; }
@media (max-width: 899px) {
  .ss-peek { display: block; position: fixed; right: 12px; bottom: 12px; z-index: 11; font: inherit; font-weight: 600; min-height: 48px; padding: 10px 18px; border: 1px solid var(--accent-fg); border-radius: 24px; background: var(--accent); color: var(--accent-fg); box-shadow: 0 2px 10px rgba(0,0,0,.35); cursor: pointer; }
  [hidden] + .ss-peek { display: none; }
  .ss-sheet.open { position: fixed; inset: 0 0 auto; z-index: 10; height: 45svh; overflow: auto; overscroll-behavior: contain; margin: 0; padding: 8px; border-radius: 0 0 10px 10px; box-shadow: 0 4px 16px rgba(0,0,0,.35); }
  .ss-sheet.open + .ss-peek { inset: 4px 4px auto auto; width: 44px; min-height: 44px; padding: 0; }
  :root:has(.ss-sheet.open) .ss-end { display: none; } /* ať se pod partiář vejde potvrzení i šachovnice */
  .ss-sheet.open summary { display: none; }
  :root:has(.ss-sheet.open) { scroll-padding-top: calc(45svh + 8px); }
}
/* Široký displej: šachovnice | tahy | (fotky na stránce vedle). Vše má pevné místo, při přepočtu se mění jen obsah. */
@media (min-width: 1280px) {
  .ss { --board: clamp(320px, min(23vw, 100vh - 400px), 480px); grid-template-columns: auto minmax(0, 1fr); }
  .ss > * { grid-column: 1 / -1; }
  .ss > .ss-detail { grid-column: 1; width: calc(var(--board) + 228px); align-content: start; }
  .ss-detail + .ss-moves { grid-column: 2; height: 0; min-height: 100%; overflow: auto; align-content: start; padding: 3px; }
  .ss-head { grid-template-columns: repeat(4, 1fr); }
  .ss-say { height: 104px; overflow: auto; }
  .ss-acts { height: 84px; align-content: flex-start; }
  .ss-row { flex-wrap: nowrap; }
  .ss-board { width: var(--board); }
  .ss-opts { min-width: 0; height: var(--board); }
  .ss-picks { display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: 36px; height: 204px; }
  .ss-opts .ss-opt { padding: 4px 8px; text-align: left; white-space: nowrap; }
  .ss-opts .ss-eng .ss-opt { padding: 4px 6px; font-size: 13px; }
  .ss-opts select { width: 100%; }
}
@media (max-width: 380px) { .ss-head { grid-template-columns: 1fr; } }
`;

  const CZ = { N: 'J', B: 'S', R: 'V', Q: 'D', K: 'K' };
    const RESULTS = [['*', 'neznámý (*)'], ['1-0', '1-0'], ['0-1', '0-1'], ['1/2-1/2', '½-½']];
  const HEAD_FIELDS = [['white', 'Bílý'], ['black', 'Černý'], ['event', 'Turnaj'], ['site', 'Místo'], ['date', 'Datum'], ['round', 'Kolo']];

  function el(tag, attrs, children) {
    const e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(k => {
      if (k === 'class') e.className = attrs[k];
      else if (k === 'text') e.textContent = attrs[k];
      else if (k.startsWith('on')) e[k] = attrs[k]; // vlastnost, ať ji jde převzít v morph
      else if (attrs[k] !== false && attrs[k] != null) e.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    (children || []).forEach(c => { if (c != null) e.append(c); });
    return e;
  }

  // Předělá strom a podle b a nechá na místě všechno, co je stejné: celé nové vykreslení na telefonu problikne
  function morph(a, b) {
    if (a.className === 'ss-crop' && b.className === 'ss-crop') return; // výřez fotky sem dává stránka
    if (a.nodeName !== b.nodeName) return a.replaceWith(b);
    if (a.nodeType !== 1) { if (a.data !== b.data) a.data = b.data; return; }
    for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
    for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
    ['onclick', 'oninput', 'onchange', 'onpointerdown'].forEach(k => { a[k] = b[k]; });
    const kids = [...b.childNodes];
    while (a.childNodes.length > kids.length) a.lastChild.remove();
    kids.forEach((k, i) => { if (a.childNodes[i]) morph(a.childNodes[i], k); else a.append(k); });
    // hodnota, kterou uživatel změnil, se atributem nepřepíše
    if (a.type === 'checkbox') a.checked = b.checked;
    else if (/^(INPUT|SELECT)$/.test(a.nodeName) && a.value !== b.value) a.value = b.value;
  }

  const evals = root.ScoresheetCompute.evals;

  let cssAdded = false;
  function addCss() {
    if (cssAdded) return;
    cssAdded = true;
    document.head.append(el('style', { text: CSS }));
  }

  /**
   * Vytvoří kontrolu partiáře v daném prvku.
   * options: { Chess, czech (zobrazit českou notaci), onSelect(půltah) – vybraný půltah při kontrole, run – vlastní ScoresheetCompute,
   *   sheet – prvek s fotkami partiáře (<details>), který na úzkém displeji vysune tlačítko, onPeek() – vysunul se,
   *   onEdit() – uživatel něco změnil a partie se teprve přepočítává, onChange() – přepočítáno }
   */
  function create(container, options) {
    addCss();
    options = options || {};
    const Core = root.Scoresheet;
    const ChessC = options.Chess || root.Chess;
    const run = options.run || root.ScoresheetCompute.create();
    let czech = !!options.czech;
    let data = null;      // odpověď od Clauda
    let plies = [];       // seřazené půltahy
    let forced = {};      // ručně vybrané tahy { index: SAN }
    let res = null;       // výsledek Scoresheet.reconcile
    let cur = -1;         // vybraný půltah
    // Projít všechny tahy: potvrdit každý podle fotky, ne jen označené (aplikace některé špatné tahy neoznačí).
    // quick (turnaj): jen označené, dokud si uživatel nezvolí jinak; partie se čtením na rozpacích (data.doubt) se projde celá vždycky
    const ALL = options.quick ? 'ss-check-all-turnaj' : 'ss-check-all';
    let wantAll = !options.quick;
    try { wantAll = (localStorage.getItem(ALL) || (wantAll ? '1' : '0')) !== '0'; } catch (e) { /* bez úložiště */ }
    let checkAll = wantAll;
    // onlyDoubts: projít jen nejisté a podezřelé tahy (turnaj, přehled podezřelých tahů); skipped = tam odložené přes „Nevím“
    let onlyDoubts = false, skipped = {};
    const needsCheck = (p, i) => !p.san || (!!doubts[i] && !skipped[i]) || (!forced[i] && ((checkAll && !onlyDoubts) || p.flagged));
    let headers = {};

    const sheet = options.sheet;
    if (sheet) {
      const peek = el('button', { class: 'ss-peek', type: 'button', 'aria-expanded': 'false', text: 'Partiář', onclick: () => {
        const on = sheet.classList.toggle('open');
        peek.textContent = on ? '✕' : 'Partiář'; peek.setAttribute('aria-label', on ? 'Schovat partiář' : 'Ukázat partiář'); peek.setAttribute('aria-expanded', String(on));
        if (on) { sheet.open = true; sheet.scrollTop = 0; if (options.onPeek) options.onPeek(); }
        scrollToCur();
      } });
      sheet.classList.add('ss-sheet'); sheet.after(peek);
    }

    const show = san => (czech && san) ? san.replace(/[NBRQK]/g, c => CZ[c]) : (san || '');

    const langOf = n => (n && n !== 'unknown' && n !== 'figurine' ? n : null);
    let turn = 0; // pořadí přepočtu, platí jen výsledek posledního
    // Do konce výpočtu platí předchozí výsledek; vrátí false, když mezitím začal novější
    // soon: tahy jsou spočítané hned, ale u dlouhé špatně čitelné partie trvá, než se u všech pozná, jestli je dát ověřit.
    // Uživatel proto pokračuje, jakmile je hotový kousek před ním, zbytek se doplní na pozadí (finish).
    // Zápis z vlastní čtečky skládá tahy/skladani.mjs, reconcile k jeho tahům jen doplní nabídku. Bez modelu skládá reconcile jako dřív.
    async function recompute(soon) {
      const my = ++turn, lang = langOf(data.notation);
      // hotové jsou tahy před open: uživatel může pokračovat, když je mezi nimi další k potvrzení
      const enough = (open, ahead, doubt) => soon && options.onEdit && !onlyDoubts && open > cur + ahead && plies.slice(cur + 1, open).some((p, i) => !forced[cur + 1 + i] && (checkAll || doubt(cur + 1 + i)));
      if (composed !== plies) { composed = plies; compose = composer(plies); }
      const own = await compose;
      if (my !== turn) return false;
      let r, open, made = null, list = plies;
      if (own) do {
        while (piece) await piece.catch(() => {});
        if (my !== turn) return false;
        piece = own(forced, BUDGET);
        try { made = await piece; } catch (e) { made = null; break; } finally { piece = null; }
        if (!document.hidden) await new Promise(ok => setTimeout(ok)); // skládá se v hlavním vlákně: mezi kousky pustit klepnutí a překreslení
        if (my !== turn) return false;
      } while (!made.done && !enough(made.sans.length, 2, i => made.unsure[i]));
      if (made) list = placed(plies, made.state);
      const ready = made && !made.done ? made.sans.length : list.length; // zbytek se teprve skládá, hledat v něm tahy podle pravidel by jen zdržovalo
      do { // po kouscích, ať další oprava nečeká na dokončení celého výpočtu
        while (piece) await piece.catch(() => {}); // ve frontě nesmí čekat kousek, který už nikdo nepotřebuje
        if (my !== turn) return false;
        piece = run('reconcile', list.slice(0, ready), { lang, forced: made ? Object.assign({}, forced, made.sans) : forced, budget: BUDGET, second: data.second && { plies: secondPlies.slice(0, ready), lang: langOf(data.second.notation) } });
        try { r = await piece; } finally { piece = null; }
        if (my !== turn) return false;
        if (made) r.plies.forEach((p, i) => {
          if (i >= made.sans.length) return;
          p.forced = forced[i] === p.san;
          p.flagged = !p.san || (!p.forced && made.unsure[i]);
        });
        // was = tah z předchozího výsledku, ať seznam neproblikne
        for (let i = ready; i < list.length; i++) { const q = list[i], old = res && res.plies[i]; r.plies.push({ index: i, move_number: q.move_number, color: q.color, written: q.written || '', san: null, was: old && (old.san || old.was), pending: true, options: [], legal: [] }); }
        open = r.plies.findIndex(p => p.pending);
      } while (!made && open >= 0 && !enough(open, AHEAD, i => r.plies[i].flagged));
      // Ruční volby, které po dřívější opravě přestaly být legální, zapomenout
      if (!made || made.done) Object.keys(forced).forEach(k => { if (!r.plies[k] || !r.plies[k].forced) delete forced[k]; });
      const need = unknown(r), found = {};
      // Druhá kontrola: když v partii není nic nejistého, vrátí podezřelé tahy, i ty už potvrzené (Scoresheet.secondLook)
      if (open < 0 && !analysing && !need.length && r.plies.length && !r.plies.some((p, i) => !p.san || (p.flagged && !forced[i]))) {
        const key = r.plies.map(p => p.san + p.written + p.also).join() + !!engine;
        if (key !== lookKey) {
          const l = await run('secondLook', r.plies, lang);
          if (my !== turn) return false;
          looked = l; lookKey = key;
        }
        Object.keys(looked).forEach(i => { if (rechecked[i] !== r.plies[i].san) found[i] = looked[i]; });
      }
      res = r; doubts = found; view = list;
      if (need.length && ready === list.length) analyse(need); // motor až na celou partii, ať nebere výkon skládání
      if (open >= 0) rest = finish(false);
      return true;
    }
    let view = [], placed = null; // půltahy v pořadí, jak se hrálo: když hráč vynechal tah nebo řádek, liší se od plies (pořadí na papíře)
    let composed = null, compose = null; // zápis a jeho skládání; null, když není z vlastní čtečky nebo se model nestáhl
    async function composer(list) {
      if (!list.some(p => p.texts)) return null;
      try {
        const m = await import('./tahy/skladani.mjs');
        if (!m.usable(list)) return null;
        await m.load();
        placed = m.placed;
        return m.composer(m.cells(list), { Chess: ChessC, shifts: gaps && !list.some(p => p.sheets) });
      } catch (e) { return null; }
    }
    let piece = null;     // kousek, který se právě počítá
    const BUDGET = 150, AHEAD = 10; // ms na jeden kousek; kolik půltahů před uživatelem musí být hotových
    let rest = null;
    const partial = () => !!res && res.plies.some(p => p.pending);
    // Dopočítá partii na pozadí. finished: uživatel už ji měl projitou
    async function finish(finished) {
      if (!await recompute()) return; // otevírá se jiná partie, nebo mezitím uživatel něco změnil
      if (finished && firstProblem(-1) >= 0) cur = firstProblem(-1); // rovnou na podezřelý tah
      if (cur < 0) cur = nextStep(-1);
      if (res.stoppedAt >= 0 && res.stoppedAt < cur) cur = res.stoppedAt; // vybraný tah už není dosažitelný: na tah, kde se přepis zastavil
      render(); changed();
    }

    // Úprava od uživatele nebo nová partie: po dobu výpočtu nejde zadávat a točí se kolečko, pak after()
    let job = null;
    async function start(work, after) {
      const p = job = work();
      showWait();
      let ok = false;
      try { ok = await p; } finally { if (job === p) { job = null; endWait(); if (!ok) render(); } else ok = false; }
      if (ok) after();
      return ok;
    }
    function edit(work, after) {
      const p = start(work, () => { if (after) after(); render(); changed(); });
      if (options.onEdit) options.onEdit();
      return p;
    }
    function endWait() {
      container.querySelectorAll('.ss-wait').forEach(w => w.remove());
      const w = container.querySelector('.ss');
      if (w) w.inert = false;
    }
    function showWait() {
      const w = container.querySelector('.ss');
      if (w) w.inert = true;
      if (!container.querySelector('.ss-wait')) container.append(el('p', { class: 'ss-wait', role: 'status' }, ['Dopočítávám…']));
    }

    let doubts = {};      // podezřelé tahy { index: důvod }
    let rechecked = {};   // podezřelé tahy, které uživatel potvrdil nebo opravil { index: SAN }, znovu se nevrací
    let lookKey = '', looked = {};

    // Šachový motor (options.engine(fens) -> Promise<{ pozice: { tah UCI: centipěšce } }>): na pozadí rozebere
    // pozice přečtené varianty a přepočítá; nová varianta má nové pozice, dokud se neustálí
    let engine = options.engine || null, analysing = false, work = null;
    function unknown(r) { // pozice varianty, které motor ještě nerozebral
      const g = new ChessC(), need = [];
      if (engine && !analysing) for (const p of r.plies) {
        if (!(Core.fenKey(g.fen()) in evals)) need.push(g.fen()); // i pozice tahu, u kterého se přepis zastavil
        if (!p.san || !g.move(p.san)) break;
      }
      return need;
    }
    function analyse(need) {
      analysing = true;
      const finished = firstProblem(-1) < 0;
      work = engine(need).then(found => {
        need.forEach(f => { const k = Core.fenKey(f); evals[k] = found[k] || {}; });
      }, () => { engine = null; }).then(async () => {
        analysing = false;
        while (job) await job.catch(() => {}); // úprava uživatele má přednost
        if (res) await finish(finished);
      });
    }
    // Až bude všechno spočítané, i motor
    async function settled() { for (let w, r; w !== work || r !== rest || job;) { w = work; r = rest; await w; await r; await job; } }
    // dokud není hotová celá partie, stránka na výsledek dál čeká
    function changed() { const f = partial() ? options.onEdit : options.onChange; if (f) f(); }

    function firstProblem(from) {
      if (!res) return -1;
      const n = res.plies.length;
      for (let k = 0; k < n; k++) {
        const i = (from + 1 + k) % n;
        const p = res.plies[i];
        if (needsCheck(p, i)) return i;
      }
      return -1;
    }

    // Výsledek: zadaný, jinak podle matu na konci
    function result() {
      if (headers.result && headers.result !== '*') return headers.result;
      const p = res && res.plies[res.plies.length - 1];
      return p && /#$/.test(p.san || '') ? (p.color === 'w' ? '1-0' : '0-1') : '*';
    }
    // Další tah k ověření; když už žádný není a chybí výsledek, poslední tah partie, kde se zadává
    function nextStep(from) {
      const nx = firstProblem(from), n = res ? res.plies.length : 0;
      return nx < 0 && !onlyDoubts && n && res.plies[n - 1].san && result() === '*' ? n - 1 : nx;
    }

    // saved (nepovinné): dřívější ruční práce z getState(); mode { onlyDoubts: projít jen nejisté a podezřelé tahy, at: na kterém tahu začít }
    function load(readData, saved, mode) {
      clear();
      data = readData;
      headers = Object.assign({ white: '', black: '', event: '', site: '', date: '', round: '', result: '' }, data.headers || {});
      headers.result = Core.normResult(headers.result);
      headers.date = Core.normDate(headers.date) === '????.??.??' ? (headers.date || '') : Core.normDate(headers.date);
      onlyDoubts = !!(mode && mode.onlyDoubts); skipped = {}; checkAll = wantAll || !!data.doubt;
      // Práce uložená před hledáním vynechaných tahů počítá pořadí bez mezer
      gaps = saved ? !!saved.gaps : true;
      tail = null; lookKey = ''; engine = options.engine || null; // po výpadku zkusit motor znovu
      forced = saved ? Object.assign({}, saved.forced) : {};
      rechecked = Object.assign({}, saved && saved.rechecked);
      if (saved) Object.assign(headers, saved.headers || { result: saved.result }); // starší uložená práce má jen výsledek
      return start(async () => {
        if (!await layout()) return false;
        let end = saved ? saved.end : null;
        if (saved && saved.paper) { // nové čtení mohlo tahy posunout: opravy jdou za svým zápisem (starší uložená práce zápis nemá)
          const to = Core.follows(saved.paper, plies), move = o => Object.fromEntries(Object.keys(o).filter(i => !(to[i] < 0)).map(i => [to[i] ?? i, o[i]]));
          forced = move(forced); rechecked = move(rechecked);
          if (end != null) end = to[end - 1] >= 0 ? to[end - 1] + 1 : null;
        }
        if (end != null && end < plies.length) { tail = plies.slice(end); plies = plies.slice(0, end); }
        return recompute(true);
      }, () => {
        cur = res.stoppedAt >= 0 ? res.stoppedAt : mode && mode.at != null ? mode.at : nextStep(-1);
        render();
      });
    }
    // Zahodí zobrazenou partii i její rozdělaný přepočet
    function clear() {
      turn++; job = null; res = null; doubts = {}; cur = -1; shown = null; look = '';
      if (options.onSelect) options.onSelect(null);
      container.textContent = ''; showWait();
    }

    // Půltahy podle zápisu; tam, kde na papíře chybí tah, prázdné políčko k doplnění (Scoresheet.fillGaps)
    let gaps = true, secondPlies = [];
    async function layout() {
      const my = turn, read = Core.orderPlies(data.plies || []);
      const list = gaps ? await run('fillGaps', read, langOf(data.notation)) : read;
      if (my !== turn) return false;
      plies = gaps ? list.slice() : list.map((p, i) => Object.assign({}, p, { from: i }));
      const other = data.second && data.second.plies;
      secondPlies = other ? plies.map(p => other[p.from] || Object.assign({}, p, { written: '', also: [], alternatives: [], texts: undefined, alsoTexts: undefined })) : [];
      return true;
    }
    // Žádný tah tu nechybí: zpět k pořadí na papíře, volby před první mezerou platí dál
    function noGaps() {
      const first = view.findIndex(p => p.gap);
      gaps = false; tail = null;
      Object.keys(forced).forEach(k => { if (+k >= first) delete forced[k]; });
      edit(async () => await layout() && recompute(true), () => { cur = Math.max(0, firstProblem(first - 1)); });
    }

    // Konec partie u tahu i: zápis za ním (tahy navíc, výsledek, poznámky) se odloží a jde vrátit
    let tail = null;
    function endAfter(i) {
      if (i == null) { plies = plies.concat(tail || []); tail = null; }
      else {
        const end = Math.max(...view.slice(0, i + 1).map((p, k) => (p.paper == null ? k : p.paper))) + 1; // kolik políček na papíře to je
        tail = plies.slice(end).concat(tail || []); plies = plies.slice(0, end); Object.keys(forced).forEach(k => { if (+k > i) delete forced[k]; });
      }
      edit(() => recompute(true));
    }

    function setForced(i, san) {
      if (san) forced[i] = san; else { delete forced[i]; delete rechecked[i]; }
      if (san && doubts[i]) rechecked[i] = san;
      // ruční volby za opraveným tahem, které už nejsou legální, se zahodí v reconcile (spadne na čtení)
      const p = res.plies[i];
      // Jen potvrzený tah partii nemění: další tah k ověření se ukáže hned a zbytek se přepočítá na pozadí
      if (san && san === p.san) {
        p.forced = true; p.flagged = false; delete doubts[i];
        const nx = firstProblem(i);
        if (nx >= 0 && !waits(nx)) {
          if (options.onEdit) options.onEdit();
          rest = finish(false);
          return Promise.resolve(true);
        }
      } else if (san) { // opravený tah je na šachovnici vidět hned, tahy za ním se teprve skládají
        res = Object.assign({}, res, { stoppedAt: -1, plies: res.plies.map((q, k) => (k < i ? q : Object.assign({}, q, k > i ? { pending: true } : { san, forced: true, flagged: false }))) });
        delete doubts[i];
        render();
      }
      return edit(() => recompute(true));
    }

    // Tahy přečtené Claudem z výřezu fotky: doplní se jako jeho čtení, ruční potvrzení zůstává na uživateli
    function applyReadings(list) {
      (list || []).forEach(r => {
        if (!r.san) return;
        const i = (r.move_number - 1) * 2 + (r.color === 'b' ? 1 : 0);
        while (plies.length <= i) plies.push({ move_number: Math.floor(plies.length / 2) + 1, color: plies.length % 2 ? 'b' : 'w', written: '', san: '', alternatives: [], missing: true });
        plies[i] = Object.assign({}, plies[i], { san: r.san, claudeConfidence: r.confidence || 'low' });
      });
      composed = null;
      return edit(() => recompute(), () => { if (res.stoppedAt >= 0) cur = res.stoppedAt; });
    }

    const waits = i => !!res.plies[i].pending && !res.plies[i].san; // ještě není složený
    const blocked = i => (res.stoppedAt >= 0 && i > res.stoppedAt) || waits(i); // tah bez známé pozice
    function stats(from) {
      const done = res.plies.filter(p => p.san || p.pending).length;
      const flagged = res.plies.filter((p, i) => p.san && (doubts[i] || (p.flagged && !forced[i]))).length;
      const unsure = res.plies.findIndex((p, i) => i >= (from || 0) && ((!p.san && !p.pending) || (p.flagged && !forced[i]))); // první nepřečtený nebo nejistý tah od indexu from
      return { done, total: res.plies.length, finished: !partial() && firstProblem(-1) < 0, flagged, stopped: res.stoppedAt, unsure, shifted: view.some((p, i) => p.paper != null && p.paper !== i) };
    }

    function moveLabel(p) {
      return p.move_number + (p.color === 'w' ? '. bílý' : '. černý');
    }

    // Šachovnice; s legal a onMove se na ní dá táhnout: klik na figuru, pak na cílové pole
    let boardSel = null; // { cur, square }
    function renderBoard(fen, move, legal, onMove) {
      const b = el('div', { class: 'ss-board', 'aria-hidden': 'true', 'data-fen': fen });
      const sel = boardSel && boardSel.cur === cur ? boardSel.square : null;
      const play = (from, to) => {
        const m = legal.filter(x => x.from === from && x.to === to);
        if (m.length) { boardSel = null; onMove((m.find(x => x.promotion === 'q') || m[0]).san); } // shortcut: proměna vždy v dámu, jinou figuru vybrat v seznamu
        return m.length > 0;
      };
      const click = name => {
        if (sel && play(sel, name)) return;
        boardSel = legal.some(x => x.from === name) && name !== sel ? { cur, square: name } : null;
        render();
      };
      // přetažení figury prstem nebo myší; puštění na jiné pole, kam táhnout nejde, nic neudělá
      const drag = (name, e) => {
        if (stale(e) || !e.isPrimary || e.button) return;
        const d = e.currentTarget, board = d.parentNode, at = cur; // na stránce můžou být starší uzly než d a b odsud (morph)
        const move = v => { const x = v.clientX - e.clientX, y = v.clientY - e.clientY; if (Math.hypot(x, y) > 8) d.classList.add('drag'); d.style.transform = d.classList.contains('drag') ? 'translate(' + x + 'px,' + y + 'px)' : ''; };
        const end = v => {
          ['pointermove', 'pointerup', 'pointercancel'].forEach((t, k) => root.removeEventListener(t, k ? end : move));
          const to = v.type === 'pointerup' && d.isConnected && cur === at && board.dataset.fen === fen && d.classList.contains('drag') && document.elementFromPoint(v.clientX, v.clientY);
          d.classList.remove('drag'); d.style.transform = '';
          if (to && to.dataset.sq && board.contains(to) && to !== d) play(name, to.dataset.sq);
        };
        ['pointermove', 'pointerup', 'pointercancel'].forEach((t, k) => root.addEventListener(t, k ? end : move));
      };
      const rows = fen.split(' ')[0].split('/');
      rows.forEach((row, r) => {
        let f = 0;
        for (const ch of row) {
          if (/\d/.test(ch)) { for (let k = 0; k < +ch; k++) { b.append(sq(r, f, '')); f++; } }
          else { b.append(sq(r, f, ch)); f++; }
        }
      });
      function sq(r, f, p) {
        const name = 'abcdefgh'[f] + (8 - r);
        let cls = (r + f) % 2 ? 'd' : 'l';
        if (move && move.from === name) cls += ' from';
        if (move && move.to === name) cls += ' to';
        if (sel === name) cls += ' sel';
        if (sel && legal.some(x => x.from === sel && x.to === name)) cls += ' tgt';
        const d = el('div', { class: cls });
        d.dataset.sq = name;
        if (f === 0) d.dataset.rank = 8 - r;
        if (r === 7) d.dataset.file = name[0];
        if (legal) d.onclick = () => click(name);
        if (legal && legal.some(x => x.from === name)) { d.classList.add('own'); d.onpointerdown = e => drag(name, e); }
        if (p) d.classList.add('p-' + (p === p.toUpperCase() ? 'w' : 'b') + p.toLowerCase());
        return d;
      }
      return b;
    }

    function positionBefore(i) {
      const g = new ChessC();
      for (let k = 0; k < i; k++) { if (!res.plies[k].san || !g.move(res.plies[k].san)) return null; }
      return g;
    }

    const other = d => d && (d.paper || d.better); // tah, který druhá kontrola nabízí místo zvoleného
    const doubtText = d => (d.paper
      ? 'Na papíře je přečtený tah ' + show(d.paper) + ', který jde zahrát i se zbytkem partie, zvolený je ale jiný.'
      : d.better
      ? 'Podobně psaný tah ' + show(d.better) + ' je podle motoru výrazně lepší a zbytek partie jde zahrát i s ním. Mohl se ale splést i hráč.'
      : d.missed ? 'Je to hrubá chyba, které si soupeř nevšiml. Špatně přečtený může být i některý z předchozích tahů.'
      : 'Na papíře (aspoň u jednoho hráče) je šach, tento tah ale šach nedává. Chyba může být i v některém z předchozích tahů.');

    function renderDetail() {
      if (cur < 0 || !res.plies[cur]) return null;
      const p = res.plies[cur];
      const g = positionBefore(cur);
      const box = el('div', { class: 'ss-detail', 'aria-live': 'polite' });
      box.append(el('h4', { text: 'Tah ' + moveLabel(p) }), el('div', { class: 'ss-crop' }));
      const w = p.written ? el('span', { class: 'ss-written', text: '„' + p.written + '“' }) : el('span', { text: 'nic (prázdné políčko)' });
      const line = el('p', null, [p.ocr ? 'Přečteno: ' : 'Na papíře: ', w]);
      if (p.also && p.also.length) line.append(', na partiáři soupeře: ', el('span', { class: 'ss-written', text: '„' + p.also[0] + '“' }));
      if (p.claude && Core.normalizeWritten(p.claude, 'english')[0] !== Core.normalizeWritten(p.san || '', 'english')[0]) line.append(', Claude četl ' + show(p.claude));
      const say = el('div', { class: 'ss-say' }, [line]);
      box.append(say);
      if (!g) {
        box.append(el('p', { text: 'Nejdřív oprav dřívější tah, u kterého se přepis zastavil.' }));
        return box;
      }
      const legal = g.moves({ verbose: true });
      const chosen = p.san ? legal.find(m => m.san === p.san) : null;
      if (view[cur].gap && !forced[cur]) say.append(el('p', { text: 'Na papíře tu nejspíš chybí tah: další zápis bez něj nejde zahrát. Vyber, co se hrálo, zbytek partie pak zůstane na svém místě.' }));
      else if (!p.san) say.append(el('p', { text: 'Tento zápis neodpovídá žádnému tahu, který je v pozici možný. Vyber správný tah, přepis pak pokračuje dál.' }));
      else if (doubts[cur]) say.append(el('p', { text: 'Podezřelý tah, porovnej ho ještě jednou s fotkou. ' + doubtText(doubts[cur]) }));
      else if (forced[cur]) say.append(el('p', { text: 'Tah jsi potvrdil(a) ručně.' }));
      else if (p.flagged) say.append(el('p', { text: 'Čtení není jisté. Zkontroluj tah podle fotky.' }));
      else if (checkAll && !onlyDoubts) say.append(el('p', { text: 'Porovnej tah s fotkou a potvrď ho.' }));
      if (analysing) say.append(el('p', { class: 'ss-hint', text: 'Šachový motor prochází partii, návrhy se ještě můžou upřesnit.' }));

      // Potvrzení hned pod přečteným textem: na telefonu je vidět spolu s výřezem fotky, bez posouvání pod šachovnici
      const acts = el('div', { class: 'ss-acts' });
      if (p.san && (!forced[cur] || doubts[cur])) acts.append(el('button', { class: 'ss-btn primary', type: 'button', onclick: () => pick(p.san) }, [doubts[cur] ? 'Platí ' + show(p.san) : 'Tah je správně']));
      if (other(doubts[cur])) acts.append(el('button', { class: 'ss-btn', type: 'button', onclick: () => pick(other(doubts[cur])) }, ['Platí ' + show(other(doubts[cur]))]));
      if (view[cur].gap) acts.append(el('button', { class: 'ss-btn', type: 'button', onclick: noGaps }, ['Žádný tah tu nechybí']));
      if (forced[cur]) acts.append(el('button', { class: 'ss-btn', type: 'button', onclick: () => setForced(cur, null) }, ['Vrátit původní čtení']));
      const nx = nextStep(cur);
      if (onlyDoubts && doubts[cur]) acts.append(el('button', { class: 'ss-btn', type: 'button', onclick: () => { skipped[cur] = true; goNext(); } }, ['Nevím']));
      else acts.append(el('button', { class: 'ss-btn', type: 'button', disabled: nx < 0 || nx === cur || waits(nx), onclick: goNext }, [checkAll && !onlyDoubts ? 'Přeskočit' : 'Další k ověření']));
      if (p.san && cur < res.plies.length - 1) acts.append(el('button', { class: 'ss-btn ss-end', type: 'button', onclick: () => endAfter(cur) }, ['Partie skončila tímto tahem']));
      if (tail && cur === res.plies.length - 1) acts.append(el('button', { class: 'ss-btn', type: 'button', onclick: () => endAfter(null) }, ['Vrátit tahy za koncem']));
      box.append(acts);
      // U posledního tahu výsledek jedním klepnutím. Vlastní čtečka ho nečte: z 200 srpnových listů by jich spolehlivě přečetla jen pětinu.
      if (p.san && cur === res.plies.length - 1) box.append(el('div', { class: 'ss-eng ss-result' }, [result() === '*' ? 'Doplň výsledek, bývá napsaný pod posledním tahem:' : 'Výsledek partie:'].concat(RESULTS.filter(([v]) => v !== '*').map(([v, t]) =>
        el('button', { class: 'ss-opt', type: 'button', 'aria-pressed': String(result() === v), onclick: () => { headers.result = headers.result === v ? '*' : v; render(); changed(); } }, [t])))));

      // Návrhy pro opravu jedním ťuknutím (nebo klávesou 1–9): vybraný tah, pak tahy podle textu a obvyklosti
      const opts = el('div', { class: 'ss-opts' }), list = el('div', { class: 'ss-picks' });
      const score = new Map((p.options || []).map(o => [o.san, o.score]));
      const order = [p.san, other(doubts[cur])].concat(p.ranked || (p.options || []).map(o => o.san)).filter((s, k, a) => s && a.indexOf(s) === k);
      picks = order.slice(0, 9);
      picks.forEach((san, k) => {
        const kids = [el('kbd', { text: String(k + 1) }), show(san)];
        const like = score.get(san) > 0.05 && Math.round(score.get(san) * 100) + ' %';
        if (like) kids.push(el('span', { class: 'ss-bar', style: '--p:' + Math.min(1, score.get(san)) }));
        list.append(el('button', { class: 'ss-opt', type: 'button', title: like && 'Podobnost se zápisem ' + like, 'aria-pressed': String(san === p.san), onclick: () => pick(san) }, kids));
      });
      opts.append(list);
      const rest = order.slice(9).concat(legal.map(m => m.san).filter(s => !order.includes(s)));
      const sel = el('select', { 'aria-label': 'Jiný tah', onchange: e => { const v = e.target.value; e.target.blur(); if (v) pick(v); } }, // bez blur by další klávesa vybrala tah tady
        [el('option', { value: '', text: 'Jiný tah…' })].concat(rest.map(s => el('option', { value: s, text: show(s) }))));
      opts.append(sel);
      // Tři nejlepší tahy podle motoru (na 11 fotkách byl zahraný tah mezi nimi v 75 %)
      const ev = evals[Core.fenKey(g.fen())];
      const top = ev ? Object.keys(ev).sort((a, b) => ev[b] - ev[a]).slice(0, 3).map(u => (legal.find(m => m.from + m.to + (m.promotion || '') === u) || {}).san).filter(Boolean) : [];
      if (top.length) opts.append(el('div', { class: 'ss-eng' }, ['Nejlepší podle motoru:'].concat(top.map(san =>
        el('button', { class: 'ss-opt', type: 'button', 'aria-pressed': String(san === p.san), onclick: () => pick(san) }, [show(san)])))));
      box.append(el('div', { class: 'ss-row' }, [renderBoard(g.fen(), chosen, legal, pick), opts]));

      box.append(el('p', { class: 'ss-hint', text: 'Tah zadáš i na šachovnici (přetáhni figuru, nebo klikni na ni a pak na pole). Klávesy 1–9 vyberou návrh, Enter potvrdí přečtený tah, šipky přejdou na sousední tah. Tah vybereš i klepnutím do fotky partiáře. Po volbě se přejde na další tah k ověření.' }));
      return box;
    }

    // Volba tahu: potvrdit a rovnou přejít na další tah k ověření
    let picks = [];
    async function pick(san) { if (await setForced(cur, san)) goNext(); }
    if (typeof document !== 'undefined') document.addEventListener('keydown', e => {
      if (!res || job || cur < 0 || e.ctrlKey || e.metaKey || e.altKey || !container.isConnected || !container.offsetParent) return;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target && e.target.tagName) || '') || (e.target && e.target.isContentEditable)) return;
      const n = +e.key;
      if ((n || e.key === 'Enter') && stale(e)) return;
      if (n >= 1 && n <= picks.length) { e.preventDefault(); pick(picks[n - 1]); }
      else if (e.key === 'Enter' && res.plies[cur] && res.plies[cur].san && !/^(BUTTON|SUMMARY|A)$/.test((e.target && e.target.tagName) || '')) { e.preventDefault(); pick(res.plies[cur].san); }
      // šipky: ← → o půltah, ↑ ↓ o řádek partiáře (celý tah)
      else if (e.key in ARROWS && select(cur + ARROWS[e.key])) e.preventDefault();
    });
    const ARROWS = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -2, ArrowDown: 2 };

    // Vybrat půltah (index); tahy za místem, kde se přepis zastavil, vybrat nejde
    function select(i) {
      if (!res || job || i < 0 || i >= res.plies.length || i === cur || blocked(i)) return false;
      cur = i; render(); scrollToCur();
      return true;
    }
    // Vybere další tah k ověření; false, když už žádný není
    function selectNext() { const nx = firstProblem(cur); if (nx >= 0 && nx !== cur && !waits(nx)) { cur = nx; render(); scrollToCur(); } return nx >= 0; }
    function selectMove(n, color) { return select(res ? res.plies.findIndex(p => p.move_number === n && p.color === color) : -1); }

    function goNext() {
      const nx = nextStep(cur);
      if (nx >= 0) { cur = nx; render(); scrollToCur(); }
      else if (onlyDoubts && options.onDone) options.onDone();
    }
    // Po přechodu na další tah držet na obrazovce šachovnici a návrhy (ne seznam tahů); když už jsou vidět, nic se neposune
    function scrollToCur() {
      const d = container.querySelector('.ss-detail');
      // pod vysunutým partiářem začít potvrzením, ať se vejde i šachovnice
      if (d && sheet && sheet.classList.contains('open') && getComputedStyle(sheet).position === 'fixed') { (d.querySelector('.ss-acts') || d).scrollIntoView({ block: 'start' }); const b = d.querySelector('.ss-board'); if (b) b.scrollIntoView({ block: 'nearest' }); return; }
      // vyšší než obrazovka (telefon): začátek s výřezem fotky a potvrzením
      if (d && d.scrollIntoView) d.scrollIntoView({ block: d.offsetHeight > window.innerHeight ? 'start' : 'nearest' });
    }

    // Stránka se může zaseknout a motor ji překreslí sám: klik nebo klávesa z té doby mířily na starou
    // obrazovku a zapsaly by jiný tah, proto se zahodí (timeStamp = kdy uživatel klikl, ne kdy se klik zpracoval)
    let drawn = -1000, drawnCur = -1, look = '', shown = null; // shown: políčko, které stránka ukazuje na fotce
    const stale = e => e.isTrusted && e.timeStamp < drawn + 300;
    container.addEventListener('click', e => { if (stale(e)) { e.stopPropagation(); e.preventDefault(); } }, true);

    function render() {
      if (!res) return;
      // Klávesy patří vybranému tahu, ne tlačítku, na které se kleplo naposled; hlavičku a otevřený výběr tahu překreslení nepřeruší
      const act = document.activeElement;
      if (container.contains(act) && !act.closest('.ss-head') && (act.tagName !== 'SELECT' || cur !== drawnCur)) act.blur();
      drawnCur = cur;
      const wrap = el('div', { class: 'ss' });
      const s = stats();

      let sum;
      if (s.stopped >= 0) {
        const p = res.plies[s.stopped];
        sum = el('p', { class: 'ss-sum bad' }, ['Přepis se zastavil u tahu ', el('b', { text: moveLabel(p) }), '. Vyber správný tah, zbytek partie se pak doplní.']);
      } else if (Object.keys(doubts).length) {
        sum = el('p', { class: 'ss-sum' }, ['Druhá kontrola našla podezřelé tahy: ', el('b', { text: String(s.flagged) }), ' (zvýrazněné). Porovnej je ještě jednou s fotkou.']);
      } else if (s.flagged) {
        sum = el('p', { class: 'ss-sum' }, ['Přečteno ', el('b', { text: s.done + ' půltahů' }), ', k ověření ', el('b', { text: String(s.flagged) }), ' (zvýrazněné).']);
      } else {
        sum = el('p', { class: 'ss-sum' }, ['Přečteno ', el('b', { text: s.done + ' půltahů' }), ', všechny tahy odpovídají pravidlům.']);
      }
      if (partial()) sum.append(' Zbytek partie se ještě kontroluje.');
      if (engineDown()) sum.append(' Šachový motor neběží, podezřelé tahy proto nehledá.');
      wrap.append(sum);
      const confirmed = res.plies.filter((p, i) => p.san && forced[i]).length;
      if (!onlyDoubts) wrap.append(el('label', { class: 'ss-all' }, [el('input', { type: 'checkbox', checked: checkAll, onchange: e => {
        checkAll = wantAll = e.target.checked;
        try { localStorage.setItem(ALL, checkAll ? '1' : '0'); } catch (err) { /* bez úložiště */ }
        render();
      } }), ' Projít všechny tahy a každý potvrdit podle fotky' + (checkAll ? ' (potvrzeno ' + confirmed + ' z ' + res.plies.length + ')' : '')]));
      if (data.notes) wrap.append(el('p', { class: 'ss-notes', text: 'Poznámka ke čtení: ' + data.notes }));

      // Hlavička až za tahy: na telefonu by jinak byla mezi souhrnem a kontrolovaným tahem
      const head = el('div', { class: 'ss-head' });
      HEAD_FIELDS.forEach(([k, label]) => {
        head.append(el('label', null, [label, el('input', { value: headers[k] || '', autocomplete: 'off', oninput: e => { headers[k] = e.target.value; changed(); } })]));
      });
      head.append(el('label', null, ['Výsledek', el('select', { onchange: e => { headers.result = e.target.value; changed(); } },
        RESULTS.map(([v, t]) => { const o = el('option', { value: v, text: t }); if (result() === v) o.selected = true; return o; }))]));

      const detail = renderDetail();
      const moves = el('div', { class: 'ss-moves', role: 'list', 'aria-label': 'Přečtené tahy' });
      res.plies.forEach((p, i) => {
        if (p.color === 'w' || i === 0) {
          moves.append(el('span', { class: 'ss-num', text: p.move_number + '.' }));
          if (p.color === 'b') moves.append(el('span'));
        }
        let cls = 'ss-mv';
        if (!p.san) cls += p.pending ? '' : ' stop';
        else if (forced[i] && !doubts[i]) cls += ' ok';
        else if (p.flagged || doubts[i]) cls += ' flag';
        if (i === cur) cls += ' cur';
        const kids = [p.san || p.was ? show(p.san || p.was) : (p.written || '—')];
        if (p.san && (doubts[i] || (p.flagged && !forced[i])) && p.written) kids.push(el('small', { text: p.written }));
        moves.append(el('button', { class: cls, type: 'button', role: 'listitem', disabled: blocked(i),
          'aria-label': moveLabel(p) + ': ' + (p.san ? show(p.san) : p.pending ? 'dopočítává se' : 'nepřečteno') + (doubts[i] || (p.flagged && !forced[i]) ? ', k ověření' : ''),
          onclick: () => { cur = i; render(); } }, kids));
      });
      if (cur >= 0 && detail) wrap.append(detail);
      wrap.append(moves);
      wrap.append(el('p', { class: 'ss-legend' }, [
        el('span', null, [el('i', { class: 'flag' }), 'k ověření']),
        el('span', null, [el('i', { class: 'ok' }), 'potvrzeno']),
        el('span', { text: 'Klepnutím na tah ho zkontroluješ nebo změníš.' })
      ]), el('h4', { class: 'ss-h', text: 'Kdo hrál a jak to dopadlo' }), head);
      wrap.inert = !!job;
      const old = container.querySelector('.ss');
      if (old) morph(old, wrap); else container.prepend(wrap);
      // stránka dá výřez fotky do .ss-crop, proto až teď
      const p = cur >= 0 && res.plies[cur], last = !!(p && p.san) && cur === res.plies.length - 1, cell = p ? cur + '.' + view[cur].from + last : '';
      if (options.onSelect && cell !== shown) { shown = cell; options.onSelect(p ? Object.assign({ from: view[cur].from, last }, p) : null); }
      // seznam tahů s vlastním posuvníkem (široký displej): vybraný tah musí být vidět
      const list = container.querySelector('.ss-moves'), at = list.querySelector('.cur');
      if (list.scrollHeight > list.clientHeight) {
        const m = list.getBoundingClientRect(), c = at && at.getBoundingClientRect();
        if (c && (c.top < m.top || c.bottom > m.bottom)) list.scrollTop += c.top - m.top - m.height / 3;
      }
      // klik se zahazuje, jen když se pod prstem opravdu něco změnilo: vybraný tah, pozice, nápis nebo místo tlačítka
      const board = container.querySelector('.ss-board');
      const now = [cur, board && board.dataset.fen, ...[...container.querySelectorAll('.ss-detail button')].map(x => [x.textContent, x.offsetLeft, x.offsetTop])].join('|');
      if (now !== look) { look = now; drawn = performance.now(); }
    }

    function getSans() {
      if (!res) return [];
      const out = [];
      for (const p of res.plies) { if (!p.san) break; out.push(p.san); }
      return out;
    }
    function getComments() {
      const c = {};
      if (!res) return c;
      res.plies.forEach((p, i) => { if (p.san && p.flagged && !forced[i]) c[i] = 'nejisté čtení: ' + (p.written || '?'); else if (doubts[i]) c[i] = 'podezřelý tah, na papíře: ' + (p.written || '?'); });
      return c;
    }
    function getState() { return { forced: Object.assign({}, forced), rechecked: Object.assign({}, rechecked), headers: Object.assign({}, headers), gaps, end: tail ? plies.length : null, paper: plies.concat(tail || []).map(p => p.written || '') }; }
    const engineDown = () => !!options.engine && !engine; // motor se nenačetl nebo neodpovídá
    // Podezřelé tahy pro přehled: { i, move: '16… Dd8', text: důvod }
    function getDoubts() { return Object.keys(doubts).map(i => { const p = res.plies[i]; return { i: +i, move: p.move_number + (p.color === 'w' ? '. ' : '… ') + show(p.san), text: doubtText(doubts[i]) }; }); }
    function getHeaders() { return Object.assign({}, headers, { result: result() }); }
    // Zbytek zápisu, který se nepodařilo převést na tahy, jako text k ručnímu doplnění
    function getRest() {
      if (!res || res.stoppedAt < 0) return '';
      const rest = res.plies.slice(res.stoppedAt).map(p => (p.color === 'w' ? p.move_number + '. ' : (p === res.plies[res.stoppedAt] ? p.move_number + '... ' : '')) + (p.written || '?'));
      return 'Nepřečteno, doplnit ručně: ' + rest.join(' ');
    }
    function getPgn(opts) {
      return Core.buildPgn(getHeaders(), getSans(), { comments: opts && opts.markUncertain ? getComments() : null, tail: getRest() });
    }
    // Pro odeslání oprav (se souhlasem): [přečteno OCR, tah v SAN, 0 jistý | 1 ověřený uživatelem | 2 neověřený nejistý]
    function getFeedback() {
      const out = [];
      if (!res) return out;
      for (let i = 0; i < res.plies.length && res.plies[i].san; i++) {
        const p = res.plies[i];
        out.push([p.ocr ? p.written : '', p.san, forced[i] ? 1 : p.flagged ? 2 : 0]);
      }
      return out;
    }
    function getStats(from) { return res ? stats(from) : null; }
    function setCzech(v) { czech = !!v; render(); }

    return { load, clear, render, selectMove, selectNext, applyReadings, getFeedback, getSans, getHeaders, getState, getPgn, getComments, getDoubts, getRest, getStats, setCzech, settled, partial, engineDown, busy: () => analysing };
  }

  root.ScoresheetReview = { create };
})(typeof self !== 'undefined' ? self : this);
