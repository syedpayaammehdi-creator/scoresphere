'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { load, powerOf } = require('../server/power.js');
const { createSaveCheck } = require('../server/savecheck.js');
const P = load();
const BASE = { chips: 100, artifacts: 0, partsV: P.PARTS_V, campaignBestLevel: 0, skillRating: 50, t: 1 };
const START = { frame: 1, vanguard: 1, sparrow: 1, ion: 1, nosecone: 1, stdmsl: 1, twin: 1 };
const save = (parts, more) => Object.assign({}, BASE, { ownedParts: Object.assign({}, START, parts) }, more);

test('COMET is gone and its owners get SPECTRE at the same level', () => {
  assert.ok(!P.PART_BY_ID.comet);
  const d = P.retireParts(save({ comet: 9 }, { build: { hull: 'frame', core: 'comet' } }));
  assert.strictEqual(d.ownedParts.spectre, 9);
  assert.ok(!('comet' in d.ownedParts));
  assert.strictEqual(d.build.core, 'spectre');
  assert.strictEqual(d.chips, 100);
  assert.deepStrictEqual(P.retireParts(d), d);                     // running it again changes nothing
});

test('owning both keeps the higher level and pays back the other', () => {
  const a = P.retireParts(save({ comet: 1, spectre: 8 }));
  assert.strictEqual(a.ownedParts.spectre, 8);
  assert.ok(a.chips >= 100 + 10000);
  const b = P.retireParts(save({ comet: 8, spectre: 1 }));
  assert.strictEqual(b.ownedParts.spectre, 8);
  assert.strictEqual(b.chips, 100 + P.PART_BY_ID.spectre.cost);
  assert.strictEqual(P.retireParts(save({ comet: 8, spectre: 8 })).artifacts, P.rankValue(P.PART_BY_ID.spectre, 8));
});

test('the anti-cheat accepts the swap, from a new or an old game version', () => {
  const sc = createSaveCheck({ parts: P, now: () => 5e12 }), empty = { t: 5e12, chips: 0, lvl: 0, art: 0, spr: 0 };
  const old = save({ comet: 24, spectre: 24 });
  assert.ok(sc.checkMain(old, P.retireParts(old), empty, 1).ok);
  assert.ok(sc.checkMain(P.retireParts(old), old, empty, 1).ok);
  assert.ok(!sc.checkMain(save({}), save({ comet: 24 }), empty, 1).ok);       // still not free
  assert.match(sc.checkMain(save({}), save({ comet: 999 }), empty, 1).reason, /unknown part/);
});

test('a build sent with COMET still flies', () => {
  const b = core => ({ hull: 'frame', core, wings: 'sparrow', engine: 'ion', weapons: ['twin', 'twin'], levels: { [core]: 7 } });
  assert.strictEqual(powerOf(b('comet')), powerOf(b('spectre')));
});
