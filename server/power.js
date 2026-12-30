'use strict';
// Ship power for matchmaking, computed on the server from the same parts table
// the game uses (the <PARTS> block of game.js), so clients send their build,
// never a power number.

const fs = require('fs');
const path = require('path');

let P = null;
function load(file) {
  if (P) return P;
  try {
    const src = fs.readFileSync(file || path.join(__dirname, '..', 'game.js'), 'utf8');
    const m = src.match(/\/\/ <PARTS>[^\n]*\n([\s\S]*?)\/\/ <\/PARTS>/);
    if (m) P = new Function(m[1] + '\nreturn { retireParts, livePart, compileBuild, STARTER_BUILD, MAX_PART_LEVEL, PART_BY_ID, upgradeCost, rankValue, migrateLevel, PARTS_V, cosmeticKeys, isCosmeticKey, spraysValue, HANGAR_TIERS, hangarTier, tierStats, partTier, botPilot, rankForPower, botBuild, liveryItems: function (k) { return LIVERY_BY_KEY[k] ? LIVERY_BY_KEY[k].items : null; } };')();
  } catch (e) { P = null; }
  return P;
}

function id(s) { return typeof s === 'string' && /^[a-z0-9_-]{1,20}$/.test(s) ? s : null; }

// build: { hull, core, wings, engine, nose, missile, weapons:[a,b], levels:{ partId: 1..5 } }
// Returns the build's power, or null if it isn't a legal build.
function powerOf(build) {
  const p = load();
  if (!p || !build || typeof build !== 'object') return null;
  const b = { hull: id(build.hull) || 'frame', core: p.livePart(id(build.core)), wings: id(build.wings), engine: id(build.engine), nose: id(build.nose) || 'nosecone', missile: id(build.missile) || 'stdmsl',
              weapons: Array.isArray(build.weapons) ? build.weapons.slice(0, 2).map(id) : [] };
  const lv0 = build.levels && typeof build.levels === 'object' ? build.levels : {};
  const lv = p.retireParts({ ownedParts: lv0, partsV: p.PARTS_V }).ownedParts;
  const c = p.compileBuild(b, function (pid) {
    const v = Math.floor(+lv[pid] || 1);
    return Math.max(1, Math.min(p.MAX_PART_LEVEL || 5, v));
  });
  return c ? c.power : null;
}

function starterPower() { const p = load(); return p ? p.compileBuild(p.STARTER_BUILD).power : null; }

module.exports = { powerOf, starterPower, load };
