'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('../server/power.js');
const { createSaveCheck, CHIP_RATE, CHIP_BURST } = require('../server/savecheck.js');

const P = load();
function rig(start) {
  let t = start || 1e12;
  const sc = createSaveCheck({ parts: P, now: function () { return t; } });
  return { sc: sc, adv: function (ms) { t += ms; }, now: function () { return t; } };
}
const START = { chips: 0, campaignBestLevel: 0, ownedParts: { frame: 1, vanguard: 1, sparrow: 1, ion: 1, twin: 1 }, skillRating: 50, t: 1 };
const cheapPart = Object.keys(P.PART_BY_ID).map(function (k) { return P.PART_BY_ID[k]; })
  .filter(function (p) { return p.cost > 0 && !p.campaignReward && !START.ownedParts[p.id]; })
  .sort(function (a, b) { return a.cost - b.cost; })[0];

test('a normal session passes: clear a level, earn its reward, buy a part', function () {
  const r = rig(), created = r.now() - 3600e3;
  let ac = null, prev = START;
  r.adv(60e3);
  let next = Object.assign({}, prev, { chips: 12500, campaignBestLevel: 1 });
  let out = r.sc.checkMain(prev, next, ac, created);
  assert.ok(out.ok, JSON.stringify(out)); ac = out.ac; prev = next;
  r.adv(5e3);
  next = Object.assign({}, prev, { chips: prev.chips - cheapPart.cost, ownedParts: Object.assign({}, prev.ownedParts, { [cheapPart.id]: 1 }) });
  assert.ok(next.chips >= 0, 'test needs a part cheaper than one level reward');
  out = r.sc.checkMain(prev, next, ac, created);
  assert.ok(out.ok, 'buying with earned chips is fine: ' + JSON.stringify(out));
});

test('editing chips to a billion is refused and flagged as tampering', function () {
  const r = rig(), out = r.sc.checkMain(START, Object.assign({}, START, { chips: 1e9 }), { t: r.now(), chips: CHIP_BURST, lvl: 3 }, r.now() - 1e6);
  assert.strictEqual(out.ok, false);
  assert.strictEqual(out.severe, true);
});

test('free parts are counted as chips: owning everything at max level is refused', function () {
  const r = rig(), all = {};
  Object.keys(P.PART_BY_ID).forEach(function (id) { if (!P.PART_BY_ID[id].campaignReward) all[id] = P.MAX_PART_LEVEL; });
  const out = r.sc.checkMain(START, Object.assign({}, START, { ownedParts: all }), { t: r.now(), chips: CHIP_BURST, lvl: 3 }, r.now());
  assert.strictEqual(out.ok, false);
  assert.match(out.reason, /too fast/);
});

test('chips earned steadily within the real earn rate are never refused', function () {
  const r = rig(), created = r.now();
  let ac = null, prev = START;
  for (let i = 0; i < 200; i++) {
    r.adv(30e3);                                   // a save every 30 s, earning the max rate
    const next = Object.assign({}, prev, { chips: prev.chips + CHIP_RATE * 30 });
    const out = r.sc.checkMain(prev, next, ac, created);
    assert.ok(out.ok, 'save ' + i + ': ' + JSON.stringify(out));
    ac = out.ac; prev = next;
  }
});

test('offline play still syncs: the allowance refills while away', function () {
  const r = rig(), created = r.now();
  let out = r.sc.checkMain(START, Object.assign({}, START, { chips: 1000 }), null, created);
  assert.ok(out.ok);
  r.adv(3600e3);                                    // an hour away, then a big sync... capped by the burst
  const prev = Object.assign({}, START, { chips: 1000 });
  out = r.sc.checkMain(prev, Object.assign({}, prev, { chips: 1000 + CHIP_BURST - 1 }), out.ac, created);
  assert.ok(out.ok, JSON.stringify(out));
});

test('campaign levels cannot jump', function () {
  const r = rig(), created = r.now();
  const out = r.sc.checkMain(START, Object.assign({}, START, { campaignBestLevel: 200 }), { t: r.now(), chips: CHIP_BURST, lvl: 3 }, created);
  assert.strictEqual(out.ok, false);
  assert.strictEqual(out.severe, true);
  r.adv(10e3);
  const ok = r.sc.checkMain(START, Object.assign({}, START, { campaignBestLevel: 1 }), { t: r.now() - 10e3, chips: CHIP_BURST, lvl: 3 }, created);
  assert.ok(ok.ok);
});

test('an old account syncing a big first save is allowed by its age', function () {
  const r = rig(), created = r.now() - 30 * 24 * 3600e3;
  const big = Object.assign({}, START, { chips: 400000, campaignBestLevel: 120 });
  assert.ok(r.sc.checkMain(null, big, null, created).ok);
  const r2 = rig(), fresh = r2.now() - 60e3;      // ...but a brand-new account can't upload a maxed save
  assert.strictEqual(r2.sc.checkMain(null, big, null, fresh).ok, false);
});

test('shape: the campaign core needs level 200, unknown parts and bad levels are refused', function () {
  const sc = rig().sc;
  assert.match(sc.badShape(Object.assign({}, START, { ownedParts: { armageddon: 1 } })), /campaign reward/);
  assert.strictEqual(sc.badShape(Object.assign({}, START, { campaignBestLevel: 200, ownedParts: { armageddon: 1 } })), null);
  assert.match(sc.badShape(Object.assign({}, START, { ownedParts: { godgun: 1 } })), /unknown part/);
  assert.match(sc.badShape(Object.assign({}, START, { ownedParts: { twin: 99 } })), /level/);
  assert.match(sc.badShape(Object.assign({}, START, { campaignBestLevel: 1.5 })), /campaign/);
  assert.match(sc.badShape(Object.assign({}, START, { skillRating: 500 })), /skill/);
  const r = rig(), out = r.sc.checkMain(START, Object.assign({}, START, { ownedParts: { godgun: 1 } }), null, r.now());
  assert.strictEqual(out.ok, false);
  assert.strictEqual(out.severe, false, 'unknown part could be a version mismatch: refuse, do not punish');
});

test('spending chips never trips anything', function () {
  const r = rig(), created = r.now() - 3600e3;
  const rich = Object.assign({}, START, { chips: 50000 });
  const out = r.sc.checkMain(rich, Object.assign({}, rich, { chips: 100 }), { t: r.now(), chips: 0, lvl: 0 }, created);
  assert.ok(out.ok, JSON.stringify(out));
});

test('an old account that already has a cloud save gets no account-age windfall', function () {
  const r = rig(), created = r.now() - 365 * 24 * 3600e3;
  const prev = Object.assign({}, START, { chips: 5000, campaignBestLevel: 10 });
  const out = r.sc.checkMain(prev, Object.assign({}, prev, { chips: 5000 + CHIP_BURST * 4 }), null, created);
  assert.strictEqual(out.ok, false);
  assert.ok(r.sc.checkMain(prev, Object.assign({}, prev, { chips: 5000 + 30000, campaignBestLevel: 11 }), null, created).ok);
});

test('artifacts: earned at a normal pace pass; a big jump or a bad value is refused', function () {
  const { ART_BURST } = require('../server/savecheck.js');
  const r = rig(), created = r.now() - 3600e3;
  let out = r.sc.checkMain(START, Object.assign({}, START, { artifacts: 3, t: 2 }), null, created);
  assert.ok(out.ok, JSON.stringify(out));
  const ac = out.ac, prev = Object.assign({}, START, { artifacts: 3 });
  r.adv(30e3);
  assert.ok(r.sc.checkMain(prev, Object.assign({}, prev, { artifacts: 6 }), ac, created).ok);
  const big = r.sc.checkMain(prev, Object.assign({}, prev, { artifacts: 3 + ART_BURST * 20 }), ac, created);
  assert.strictEqual(big.ok, false); assert.strictEqual(big.severe, true);
  assert.strictEqual(r.sc.checkMain(prev, Object.assign({}, prev, { artifacts: -1 }), ac, created).reason, 'artifacts out of range');
  assert.strictEqual(r.sc.checkMain(prev, Object.assign({}, prev, { artifacts: 2.5 }), ac, created).ok, false);
});

test('ranks: old level saves migrate at equal power; a rank-up must be paid in artifacts', function () {
  assert.strictEqual(P.MAX_PART_LEVEL, 24);
  assert.strictEqual(P.migrateLevel(5), 15);
  const r = rig(), created = r.now() - 3600e3;
  // An old-format cloud save (levels 1..5) and the same save migrated by a new client: no gain
  const old = Object.assign({}, START, { ownedParts: Object.assign({}, START.ownedParts, { twin: 5 }), t: 1 });
  const mig = Object.assign({}, old, { ownedParts: Object.assign({}, START.ownedParts, { twin: 15 }), partsV: P.PARTS_V, t: 2 });
  let out = r.sc.checkMain(old, mig, null, created);
  assert.ok(out.ok, JSON.stringify(out));
  let ac = out.ac;
  // frame at rank 1 with 5 pips (step 6): rank 2 costs artifacts, not chips
  const frame = P.PART_BY_ID.frame, cost2 = P.rankValue(frame, 7);
  assert.strictEqual(P.upgradeCost(frame, 7), 0);
  assert.ok(cost2 > 0 && cost2 <= 40, 'rank 2 cost ' + cost2);
  const base = Object.assign({}, mig, { ownedParts: Object.assign({}, mig.ownedParts, { frame: 6 }), artifacts: 0 });
  // ranking up for free, far over the allowance: refused
  const free = r.sc.checkMain(base, Object.assign({}, base, { ownedParts: Object.assign({}, base.ownedParts, { frame: 24, twin: 24 }) }), ac, created);
  assert.strictEqual(free.ok, false); assert.match(free.reason, /artifacts/);
  // earned the artifacts, then spent them on the rank: fine
  r.adv(60e3);
  const earned = Object.assign({}, base, { artifacts: cost2 });
  out = r.sc.checkMain(base, earned, ac, created); assert.ok(out.ok, JSON.stringify(out)); ac = out.ac;
  r.adv(5e3);
  out = r.sc.checkMain(earned, Object.assign({}, earned, { artifacts: 0, ownedParts: Object.assign({}, earned.ownedParts, { frame: 7 }) }), ac, created);
  assert.ok(out.ok, JSON.stringify(out));
});

test('sprays: unlocks must be paid; a bundle counts once; unowned premium paint is refused', function () {
  const { SPRAY_BURST } = require('../server/savecheck.js');
  const r = rig(), created = r.now() - 3600e3;
  const base = Object.assign({}, START, { sprays: 0, unlocks: {}, t: 1 });
  let out = r.sc.checkMain(base, Object.assign({}, base, { sprays: 3, t: 2 }), null, created);
  assert.ok(out.ok, JSON.stringify(out));
  let ac = out.ac;
  const has3 = Object.assign({}, base, { sprays: 3 });
  // a premium livery for free (no sprays spent): refused, and big ones are tampering
  const free = r.sc.checkMain(has3, Object.assign({}, has3, { unlocks: { 'liv:GLITCH': 1, 'liv:DRAGONFIRE': 1, 'liv:VOID WALKER': 1 } }), ac, created);
  assert.strictEqual(free.ok, false); assert.match(free.reason, /sprays/); assert.strictEqual(free.severe, false);
  const huge = r.sc.checkMain(has3, Object.assign({}, has3, { sprays: 3 + SPRAY_BURST * 40 }), ac, created);
  assert.strictEqual(huge.ok, false); assert.strictEqual(huge.severe, true);
  // earn 40 over time, then buy GOLD RUSH (40, chrome + crown): fine, and its items may be worn
  r.adv(3600e3);
  const rich = Object.assign({}, base, { sprays: 40 });
  out = r.sc.checkMain(has3, rich, ac, created); assert.ok(out.ok, JSON.stringify(out)); ac = out.ac;
  const gold = { hull: '#d4a62a', finish: 'chrome', emblem: 'crown' };
  out = r.sc.checkMain(rich, Object.assign({}, rich, { sprays: 0, unlocks: { 'liv:GOLD RUSH': 1 }, skin: gold }), ac, created);
  assert.ok(out.ok, JSON.stringify(out));
  // wearing a premium pattern that isn't owned: refused (not flagged)
  const worn = r.sc.checkMain(rich, Object.assign({}, rich, { skin: { pattern: 'galaxy' } }), ac, created);
  assert.strictEqual(worn.ok, false); assert.strictEqual(worn.severe, false);
  // free library items need no unlock; unknown keys are refused
  assert.ok(!r.sc.badShape(Object.assign({}, rich, { skin: { pattern: 'camo', emblem: 'planet', finish: 'gloss' } })));
  assert.match(r.sc.badShape(Object.assign({}, rich, { unlocks: { 'pat:nope': 1 } })), /unknown cosmetic/);
  // prestige wraps: expensive, and wearing one unbought is refused
  assert.ok(P.spraysValue({ 'wrap:horizon': 1 }) >= 400);
  assert.match(r.sc.badShape(Object.assign({}, rich, { skin: { wrap: 'horizon' } })), /unknown cosmetic in skin wrap:horizon/);
  assert.ok(!r.sc.badShape(Object.assign({}, rich, { unlocks: { 'wrap:horizon': 1 }, skin: { wrap: 'horizon' } })));
  // bundle math: buying a livery and one of its items separately never counts more than paid
  assert.strictEqual(P.spraysValue({ 'liv:GOLD RUSH': 1, 'fin:chrome': 1 }), P.spraysValue({ 'liv:GOLD RUSH': 1 }));
});

// ── Hangar tiers ──
function cheapest(rarity, kind) {
  return Object.keys(P.PART_BY_ID).map(function (k) { return P.PART_BY_ID[k]; })
    .filter(function (p) { return p.rarity === rarity && !p.campaignReward && p.cost > 0 && (!kind || p.kind === kind) && !START.ownedParts[p.id]; })
    .sort(function (a, b) { return a.cost - b.cost; })[0];
}
test('hangar tiers: a rare part at Tier I is refused (not as tampering)', function () {
  const r = rig(), rare = cheapest('rare');
  r.adv(3600e3);
  const out = r.sc.checkMain(START, Object.assign({}, START, { chips: 0, ownedParts: Object.assign({}, START.ownedParts, { [rare.id]: 1 }) }), null, r.now() - 7200e3);
  assert.strictEqual(out.ok, false);
  assert.match(out.reason, /hangar tier/);
  assert.strictEqual(out.severe, false);
});
test('hangar tiers: meeting Tier II in the same sync allows a rare part', function () {
  const r = rig(), rare = cheapest('rare');
  const weps = Object.keys(P.PART_BY_ID).map(function (k) { return P.PART_BY_ID[k]; })
    .filter(function (p) { return p.kind === 'weapon' && p.rarity === 'common' && !START.ownedParts[p.id] && p.cost > 0; }).slice(0, 2);
  const owned = Object.assign({}, START.ownedParts, { frame: 6, twin: 4 });   // 5 + 3 = 8 chip upgrades, no rank-ups
  weps.forEach(function (w) { owned[w.id] = 1; });
  owned[rare.id] = 1;
  r.adv(3600e3);
  const prev = Object.assign({}, START, { campaignBestLevel: 5, partsV: P.PARTS_V });
  const out = r.sc.checkMain(prev, Object.assign({}, prev, { ownedParts: owned }), null, r.now() - 7200e3);
  assert.ok(out.ok, JSON.stringify(out));
  assert.strictEqual(P.hangarTier(owned, 5), 2);
});
test('hangar tiers: parts owned before tiers existed stay valid', function () {
  const r = rig(), leg = cheapest('legendary');
  const vet = Object.assign({}, START, { ownedParts: Object.assign({}, START.ownedParts, { [leg.id]: 1 }) });
  r.adv(60e3);
  const out = r.sc.checkMain(vet, Object.assign({}, vet, { chips: 1000 }), null, r.now() - 7200e3);
  assert.ok(out.ok, JSON.stringify(out));
});
test('hangar tiers: every tier is reachable with the parts the tier below sells', function () {
  const parts = Object.keys(P.PART_BY_ID).map(function (k) { return P.PART_BY_ID[k]; }).filter(function (p) { return !p.campaignReward; });
  for (let i = 1; i < P.HANGAR_TIERS.length; i++) {
    const T = P.HANGAR_TIERS[i], avail = parts.filter(function (p) { return P.partTier(p) < T.n; });
    assert.ok(avail.filter(function (p) { return p.kind === 'weapon'; }).length >= (T.req.weapons || 0), T.name + ' weapons');
    assert.ok(avail.length >= (T.req.parts || 0), T.name + ' parts');
    assert.ok(avail.length * (P.MAX_PART_LEVEL - 4) >= (T.req.upgrades || 0), T.name + ' upgrades');
  }
});
