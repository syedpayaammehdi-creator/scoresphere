'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { cleanSkin, cleanBuild, cleanLook } = require('../server/skin.js');
const { createSync } = require('../server/netsync.js');
const { createExplore } = require('../server/explore.js');

const BUILD = { hull: 'phantom', core: 'tempest', wings: 'trident', engine: 'pulse', weapons: ['plasmapair', 'hyper'] };
const SKIN = { hull: '#C0392B', accent: '#111316', finish: 'gloss', pattern: 'camo', patternCol: '#7a5c3a', emblem: 'skull', emblemCol: '#e7eaee', nose: 'shark', num: 7, numCol: '#ffffff' };

test('cleanSkin keeps valid fields and lowercases colours', function () {
  const s = cleanSkin(SKIN);
  assert.strictEqual(s.hull, '#c0392b');
  assert.strictEqual(s.pattern, 'camo');
  assert.strictEqual(s.num, 7);
  assert.strictEqual(Object.keys(s).length, Object.keys(SKIN).length);
});

test('cleanSkin drops junk: bad colours, markup, unknown keys, out-of-range numbers', function () {
  const s = cleanSkin({ hull: 'red', accent: '#12345', stripe: 'url(javascript:x)', emblem: '<img src=x>', nose: 'a'.repeat(40),
                        num: 100, extra: 'x', __proto__: { glow: '#ffffff' } });
  assert.deepStrictEqual(s, {});
  assert.deepStrictEqual(cleanSkin({ num: -1 }), {});
  assert.deepStrictEqual(cleanSkin({ num: 3.7 }), { num: 3 });
  assert.deepStrictEqual(cleanSkin(null), {});
  assert.deepStrictEqual(cleanSkin([1, 2]), {});
  assert.deepStrictEqual(cleanSkin('#ffffff'), {});
});

test('cleanLook needs a build; the skin is optional', function () {
  assert.strictEqual(cleanLook(null, SKIN), null);
  const l = cleanLook(BUILD, undefined);
  assert.deepStrictEqual(l.skin, {});
  assert.strictEqual(l.build.core, 'tempest');
  assert.strictEqual(cleanBuild({ hull: '../x', core: 'tempest', weapons: ['a', 'b', 'c'] }).hull, null);
  assert.strictEqual(cleanBuild({ weapons: ['a', 'b', 'c'] }).weapons.length, 2);
});

test('match rosters carry each pilot\'s ship and paint', function () {
  const sync = createSync({ now: function () { return 1000; } });
  const inbox = { a: [], b: [] };
  sync.join('g', { id: 'a', name: 'A', team: 'a', look: cleanLook(BUILD, SKIN), out: function (m) { inbox.a.push(m); } });
  sync.join('g', { id: 'b', name: 'B', team: 'b', out: function (m) { inbox.b.push(m); } });
  const hello = inbox.b.filter(function (m) { return m.type === 'pvp_hello'; })[0];
  const a = hello.roster.filter(function (r) { return r.name === 'A'; })[0];
  const b = hello.roster.filter(function (r) { return r.name === 'B'; })[0];
  assert.strictEqual(a.build.wings, 'trident');
  assert.strictEqual(a.skin.emblem, 'skull');
  assert.strictEqual(b.build, undefined);          // no look sent: others draw a stand-in ship
  assert.strictEqual(b.skin, undefined);
});

test('explore peers carry a cleaned skin', function () {
  const ex = createExplore({ now: function () { return 1000; } });
  const inbox = { a: [], b: [] };
  ex.join({ id: 'a', user: 'a', name: 'A', sys: 1, build: BUILD, skin: Object.assign({ bogus: 1, hull: 'nope' }, { emblem: 'star' }), out: function (m) { inbox.a.push(m); } });
  ex.join({ id: 'b', user: 'b', name: 'B', sys: 1, build: BUILD, out: function (m) { inbox.b.push(m); } });
  const hello = inbox.b.filter(function (m) { return m.type === 'ex_hello'; })[0];
  assert.deepStrictEqual(hello.peers[0].skin, { emblem: 'star' });
  const peer = inbox.a.filter(function (m) { return m.type === 'ex_peer'; })[0];
  assert.deepStrictEqual(peer.peer.skin, {});
});
