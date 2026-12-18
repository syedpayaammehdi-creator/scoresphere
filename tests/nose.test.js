'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { load, powerOf, starterPower } = require('../server/power.js');
const { cleanSkin, cleanBuild } = require('../server/skin.js');
const P = load();

test('noses: old builds get the standard nose; a nose adds hull, agility and crash protection', function () {
  const base = { hull: 'frame', core: 'vanguard', wings: 'sparrow', engine: 'ion', weapons: ['twin', 'twin'] };
  // a build from before noses compiles exactly like one with the standard nose
  assert.strictEqual(powerOf(base), powerOf(Object.assign({}, base, { nose: 'nosecone' })));
  assert.strictEqual(powerOf(base), starterPower());
  const std = P.compileBuild(Object.assign({}, base, { nose: 'nosecone' }));
  const ram = P.compileBuild(Object.assign({}, base, { nose: 'ram' }));
  const lance = P.compileBuild(Object.assign({}, base, { nose: 'lance' }));
  assert.ok(ram.hp > std.hp && ram.ram < 0.5 && std.ram === 1, 'ram: hp ' + ram.hp + ' crash x' + ram.ram);
  assert.ok(lance.agility > std.agility * 1.1, 'lance agility ' + lance.agility);
  // upgrading a nose softens crashes further
  const up = P.compileBuild(Object.assign({}, base, { nose: 'ram' }), function () { return P.MAX_PART_LEVEL; });
  assert.ok(up.ram < ram.ram);
  // a non-nose in the nose slot is no build
  assert.strictEqual(powerOf(Object.assign({}, base, { nose: 'twin' })), null);
  assert.strictEqual(P.STARTER_BUILD.nose, 'nosecone');
});

test('the look relay keeps the nose and Prestige Wraps', function () {
  assert.strictEqual(cleanBuild({ hull: 'frame', core: 'vanguard', wings: 'sparrow', engine: 'ion', nose: 'ram', weapons: ['twin', 'twin'] }).nose, 'ram');
  assert.deepStrictEqual(cleanSkin({ wrap: 'horizon' }), { wrap: 'horizon' });
});
