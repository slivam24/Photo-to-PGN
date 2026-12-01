// Testy scoresheet-reader.js, které nepotřebují prohlížeč ani spojení s API.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadReader() {
  let called = false;
  const self = { AnthropicSDK: { Anthropic: function () { called = true; throw new Error('API se nemělo volat'); } } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'scoresheet-reader.js'), 'utf8'), { self });
  return { R: self.ScoresheetReader, wasCalled: () => called };
}

test('příliš velké soubory odmítne ještě před odesláním', async () => {
  const { R, wasCalled } = loadReader();
  const big = { kind: 'pdf', mediaType: 'application/pdf', data: 'A'.repeat(16 * 1024 * 1024) };
  await assert.rejects(R.read({ apiKey: 'k', files: [big, big] }), /dohromady příliš velké/);
  assert.strictEqual(wasCalled(), false);
});
