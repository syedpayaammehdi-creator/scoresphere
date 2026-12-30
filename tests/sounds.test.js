'use strict';
// iPads and iPhones can't be relied on to decode Ogg, so every effect the game loads must be a plain WAV that exists
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

test('every sound effect is a 16-bit PCM WAV that ships with the game', () => {
  const src = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
  const files = src.match(/'sounds\/[^']+'/g).map(s => s.slice(1, -1));
  assert.ok(files.length >= 9);
  files.forEach(f => {
    const b = fs.readFileSync(path.join(ROOT, f));
    assert.strictEqual(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWAVE', f);
    assert.strictEqual(b.readUInt16LE(20), 1, f + ' is not PCM');
    assert.strictEqual(b.readUInt16LE(34), 16, f + ' is not 16-bit');
  });
});
