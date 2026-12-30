'use strict';
// Anti-cheat for cloud saves. The game uploads its whole progress record
// (chips, owned parts, campaign level...) and the server used to store it as
// sent, so editing localStorage or the game code minted anything. Now every
// upload is checked against the account's last accepted save:
//
//  * shape: known part ids, part levels 1..MAX, numbers in range, the
//    campaign-reward core only after beating level 200;
//  * chips: everything gained since the last save (chips now - chips before +
//    the price of every part bought or upgraded in between) must fit an
//    allowance that refills at the fastest rate a real player can earn
//    (campaign level rewards top out around 30k a level);
//  * campaign: levels can only go up as fast as they can be flown.
//
// Allowances are token buckets on server time, so offline play still syncs
// (the bucket refills while you're away) but nobody progresses faster than the
// best legitimate player. Small overshoots are just refused; blatant ones are
// reported as tampering.

const ART_RATE = 1 / 15;        // Artifacts (exploration puzzles) per second: one per 15s...
const ART_BURST = 40;           // ...with up to this many banked
const MAX_ARTIFACTS = 1e7;
const SPRAY_RATE = 1 / 120;     // Sprays (premium cosmetics currency) per second: one per 2 min...
const SPRAY_BURST = 40;         // ...with up to this many banked
const MAX_SPRAYS = 1e6;
const CHIP_RATE = 500;          // chips per second of server time (30k/min)
const CHIP_BURST = 250000;      // one sale of a full 16-slot cargo hold in a 0.0-security system (~180k)
const LVL_EVERY = 10000;        // ms per campaign level
const LVL_BURST = 3;
const MAX_CHIPS = 2e9;
const MAX_LEVEL = 200;

function createSaveCheck(opts) {
  const P = opts.parts;            // { PART_BY_ID, STARTER_BUILD, MAX_PART_LEVEL, upgradeCost }
  const now = opts.now || Date.now;
  const maxLv = P.MAX_PART_LEVEL || 5;

  function starterParts() {
    const S = P.STARTER_BUILD, o = {};
    [S.hull, S.core, S.wings, S.engine, S.nose, S.missile].concat(S.weapons).forEach(function (id) { if (id) o[id] = 1; });
    return o;
  }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isInt(v, lo, hi) { return typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi; }

  // What a part costs to own at `lvl` (buy price + every upgrade up to it)
  function costTo(part, lvl) {
    let c = part.campaignReward ? 0 : (part.cost || 0);
    for (let l = 2; l <= lvl; l++) c += P.upgradeCost(part, l);
    return c;
  }

  // Shape check. Returns a reason string or null.
  function badShape(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return 'not an object';
    if (d.chips !== undefined && !(typeof d.chips === 'number' && isFinite(d.chips) && d.chips >= 0 && d.chips <= MAX_CHIPS)) return 'chips out of range';
    if (d.artifacts !== undefined && !isInt(d.artifacts, 0, MAX_ARTIFACTS)) return 'artifacts out of range';
    if (d.sprays !== undefined && !isInt(d.sprays, 0, MAX_SPRAYS)) return 'sprays out of range';
    if (d.unlocks !== undefined) {
      if (!d.unlocks || typeof d.unlocks !== 'object' || Array.isArray(d.unlocks)) return 'unlocks malformed';
      for (const k of Object.keys(d.unlocks)) {
        if (P.isCosmeticKey && !P.isCosmeticKey(k)) return 'unknown cosmetic ' + String(k).slice(0, 24);
        if (d.unlocks[k] !== 1) return 'unlock malformed';
      }
    }
    if (d.skin && P.cosmeticKeys) {
      const u = d.unlocks || {};
      for (const k of P.cosmeticKeys(d.skin)) if (!own(u, k) && !coveredBy(u, k)) return 'unknown cosmetic in skin ' + k;
    }
    if (d.campaignBestLevel !== undefined && !isInt(d.campaignBestLevel, 0, MAX_LEVEL)) return 'campaign level out of range';
    if (d.skillRating !== undefined && !(typeof d.skillRating === 'number' && d.skillRating >= 0 && d.skillRating <= 100)) return 'skill rating out of range';
    if (d.ownedParts !== undefined) {
      if (!d.ownedParts || typeof d.ownedParts !== 'object' || Array.isArray(d.ownedParts)) return 'owned parts malformed';
      for (const id of Object.keys(d.ownedParts)) {
        if (!own(P.PART_BY_ID, id)) return 'unknown part ' + String(id).slice(0, 24);
        if (!isInt(d.ownedParts[id], 1, maxLv)) return 'part level out of range';
        if (P.PART_BY_ID[id].campaignReward && (d.campaignBestLevel || 0) < MAX_LEVEL) return 'campaign reward without beating the campaign';
      }
    }
    return null;
  }

  function coveredBy(u, k) {
    return Object.keys(u).some(function (lk) { return /^liv:/.test(lk) && liveryHas(lk, k); });
  }
  function liveryHas(lk, k) { return !!(P.liveryItems && (P.liveryItems(lk) || []).indexOf(k) >= 0); }
  function sprValue(d) { return P.spraysValue ? P.spraysValue((d && d.unlocks) || {}) : 0; }
  // Part levels in the current format (old saves had levels 1..5; now steps 1..MAX)
  function stepsOf(d) {
    const o = (d && d.ownedParts) || {}, out = {};
    const old = !d || d.partsV !== P.PARTS_V;
    Object.keys(o).forEach(function (id) { out[id] = old && P.migrateLevel ? P.migrateLevel(o[id]) : o[id]; });
    return out;
  }
  // Artifacts spent on rank-ups across all parts
  function artValue(owned) {
    let v = 0;
    Object.keys(owned || {}).forEach(function (id) { const p = P.PART_BY_ID[id]; if (p && P.rankValue) v += P.rankValue(p, Math.floor(owned[id]) || 1); });
    return v;
  }
  function partsValue(owned) {
    let v = 0;
    const st = starterParts();
    Object.keys(owned || {}).forEach(function (id) {
      const p = P.PART_BY_ID[id]; if (!p) return;
      const lvl = Math.max(1, Math.min(maxLv, Math.floor(owned[id]) || 1));
      v += own(st, id) ? costTo(p, lvl) - costTo(p, 1) : costTo(p, lvl);
    });
    return v;
  }

  // prev: last accepted main save (or null), next: the upload,
  // ac: the account's allowance state (mutated only when accepted),
  // created: account creation time (ms) for a first upload.
  // Returns { ok:true, ac } or { ok:false, reason, severe }
  function checkMain(prev, next, ac, created) {
    if (P.retireParts) { prev = P.retireParts(prev); next = P.retireParts(next); }   // parts no longer in the game
    const shape = badShape(next);
    // An unknown part can be an honest version mismatch (client updated before
    // the server), so only impossible numbers count as tampering
    if (shape) return { ok: false, reason: shape, severe: !/^unknown (part|cosmetic)/.test(shape) };
    const t = now();
    let a = ac && typeof ac.t === 'number' ? Object.assign({}, ac) : null;
    if (!a) {
      // First check for this account. Never synced before: the allowance has been
      // filling since signup (an old local save may arrive all at once). Already has
      // a cloud save (from before this check existed): just a normal full bucket.
      const since = prev ? 0 : Math.max(0, t - (created || t));
      a = { t: t, chips: CHIP_BURST + since / 1000 * CHIP_RATE, lvl: LVL_BURST + since / LVL_EVERY, art: ART_BURST + since / 1000 * ART_RATE, spr: SPRAY_BURST + since / 1000 * SPRAY_RATE };
    } else {
      if (typeof a.art !== 'number') a.art = ART_BURST;               // allowance from before Artifacts existed
      if (typeof a.spr !== 'number') a.spr = SPRAY_BURST;             // ...and before Sprays
      const dt = Math.max(0, t - a.t);
      a.chips = Math.min(CHIP_BURST, a.chips + dt / 1000 * CHIP_RATE);
      a.lvl = Math.min(LVL_BURST, a.lvl + dt / LVL_EVERY);
      a.art = Math.min(ART_BURST, a.art + dt / 1000 * ART_RATE);
      a.spr = Math.min(SPRAY_BURST, a.spr + dt / 1000 * SPRAY_RATE);
      a.t = t;
    }
    const base = prev && !badShape(prev) ? prev : { chips: 0, campaignBestLevel: 0, ownedParts: starterParts() };
    const nP = stepsOf(next), bP = stepsOf(base);
    const gain = ((+next.chips || 0) - (+base.chips || 0)) + Math.max(0, partsValue(nP) - partsValue(bP));
    const lvlGain = (next.campaignBestLevel || 0) - (base.campaignBestLevel || 0);
    // Artifacts held plus Artifacts spent on ranks: a rank-up without paying counts as a gain
    const artGain = ((next.artifacts || 0) + artValue(nP)) - ((base.artifacts || 0) + artValue(bP));
    // Sprays held plus Sprays spent on unlocks: an unlock without paying counts as a gain
    const sprGain = ((next.sprays || 0) + sprValue(next)) - ((base.sprays || 0) + sprValue(base));
    if (gain > a.chips) return { ok: false, reason: 'chips gained too fast', severe: gain > a.chips * 10 + 500000, detail: { gain: Math.round(gain), allowed: Math.round(a.chips) } };
    if (lvlGain > a.lvl) return { ok: false, reason: 'campaign levels gained too fast', severe: lvlGain > a.lvl + 20, detail: { levels: lvlGain, allowed: Math.floor(a.lvl) } };
    if (artGain > a.art) return { ok: false, reason: 'artifacts gained too fast', severe: artGain > a.art * 10 + 200, detail: { gain: artGain, allowed: Math.floor(a.art) } };
    if (sprGain > a.spr) return { ok: false, reason: 'sprays gained too fast', severe: sprGain > a.spr * 10 + 100, detail: { gain: sprGain, allowed: Math.floor(a.spr) } };
    // Hangar tiers: every part bought since the last save must be on sale at the
    // tier the player had reached. Parts bought earlier in the same sync can lift
    // the tier for the next ones, so accept in rounds. Parts owned before tiers
    // existed are never touched (only new ones are checked), and a first-ever
    // upload has no earlier save to compare with.
    if (prev && P.hangarTier && P.partTier) {
      const pool = {}, pending = [];
      Object.keys(nP).forEach(function (id) { if (own(bP, id)) pool[id] = nP[id]; else pending.push(id); });
      let moved = true;
      while (pending.length && moved) {
        moved = false;
        const tier = P.hangarTier(pool, next.campaignBestLevel || 0);
        for (let i = pending.length - 1; i >= 0; i--) {
          const id = pending[i];
          if (P.partTier(P.PART_BY_ID[id]) <= tier) { pool[id] = nP[id]; pending.splice(i, 1); moved = true; }
        }
      }
      if (pending.length) return { ok: false, reason: 'part above hangar tier', severe: false, detail: { parts: pending.slice(0, 5), tier: P.hangarTier(pool, next.campaignBestLevel || 0) } };
    }
    a.chips -= Math.max(0, gain);
    a.spr -= Math.max(0, sprGain);
    a.art -= Math.max(0, artGain);
    a.lvl -= Math.max(0, lvlGain);
    if (!ac || typeof ac.t !== 'number') { a.chips = Math.min(a.chips, CHIP_BURST); a.lvl = Math.min(a.lvl, LVL_BURST); a.art = Math.min(a.art, ART_BURST); a.spr = Math.min(a.spr, SPRAY_BURST); }
    return { ok: true, ac: a };
  }

  function fresh() { return { chips: 0, campaignBestLevel: 0, ownedParts: starterParts(), skillRating: 50, trainingProgress: [] }; }

  return { checkMain: checkMain, badShape: badShape, partsValue: partsValue, fresh: fresh };
}

module.exports = { createSaveCheck, CHIP_RATE, CHIP_BURST, LVL_EVERY, LVL_BURST, ART_RATE, ART_BURST, SPRAY_RATE, SPRAY_BURST };
