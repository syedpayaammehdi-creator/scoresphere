#!/usr/bin/env node
// Scores every legal ship build using the exact <PARTS> code from game.js and
// reports how far apart the strongest and weakest builds are.
//   node tools/balance-check.js [path/to/file-with-PARTS-block]
'use strict';
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(process.argv[2] || path.join(__dirname, '..', 'game.js'), 'utf8');
const m = src.match(/\/\/ <PARTS>[^\n]*\n([\s\S]*?)\/\/ <\/PARTS>/);
if (!m) { console.error('No <PARTS> block found'); process.exit(1); }
const P = new Function(m[1] + '\nreturn { CORES, HULLS, WINGS, ENGINES, WEAPONS, compileBuild, weaponBurst, weaponHeatPerSec, partMult, isSpecialWeapon, MAX_PART_LEVEL, upgradeCost, rankValue, SPRAY_COST, LIVERY_BY_KEY };')();

// Weapon-only view: the weapon paired with a TWIN CANNON on the starter ship
console.log('\nWEAPONS (paired with a twin cannon on the starter ship)');
console.log('size  name               burst  sustained  mass');
for (const w of P.WEAPONS) {
  const c = P.compileBuild({ hull: 'frame', core: 'vanguard', wings: 'sparrow', engine: 'ion', weapons: [w.id, 'twin'] });
  console.log(` ${w.size}    ${w.name.padEnd(18)} ${String(c.burst).padStart(5)}  ${String(c.sustained).padStart(9)}  ${c.mass.toFixed(2)}`);
}

// Core only picks the ability, so it doesn't change the score: fix it
const rows = [];
for (const hull of P.HULLS) for (const wings of P.WINGS) for (const eng of P.ENGINES)
  for (let i = 0; i < P.WEAPONS.length; i++) for (let j = i; j < P.WEAPONS.length; j++) {
    const weapons = [P.WEAPONS[i].id, P.WEAPONS[j].id];
    const c = P.compileBuild({ hull: hull.id, core: 'vanguard', wings: wings.id, engine: eng.id, weapons });
    if (c) rows.push({ c, name: `${hull.id}/${wings.id}/${eng.id}/${weapons.join('+')}` });
  }
rows.sort((a, b) => a.c.power - b.c.power);
const pw = rows.map(r => r.c.power);
const pct = q => pw[Math.min(pw.length - 1, Math.floor(q * pw.length))];
console.log(`\n${rows.length} legal builds (all parts level 1)`);
console.log(`power  min ${pw[0]}  p10 ${pct(0.1)}  median ${pct(0.5)}  p90 ${pct(0.9)}  max ${pw[pw.length - 1]}`);
console.log(`spread max/min ${(pw[pw.length - 1] / pw[0]).toFixed(2)}x   p90/p10 ${(pct(0.9) / pct(0.1)).toFixed(2)}x`);

// Per-part medians show whether any single part dominates
for (const [label, list, key] of [['HULL', P.HULLS, 0], ['WINGS', P.WINGS, 1], ['THRUSTERS', P.ENGINES, 2]]) {
  console.log(`\nmedian power by ${label}`);
  for (const part of list) {
    const ps = rows.filter(r => r.name.split('/')[key] === part.id).map(r => r.c.power).sort((a, b) => a - b);
    console.log(`  ${part.id.padEnd(11)} ${ps[Math.floor(ps.length / 2)]}`);
  }
}
console.log('\nweakest 3:'); rows.slice(0, 3).forEach(r => console.log(`  ${r.c.power}  ${r.name}  burst ${r.c.burst} sus ${r.c.sustained} ehp ${r.c.ehp}`));
console.log('strongest 3:'); rows.slice(-3).forEach(r => console.log(`  ${r.c.power}  ${r.name}  burst ${r.c.burst} sus ${r.c.sustained} ehp ${r.c.ehp}`));
const SB = { hull: 'frame', core: 'vanguard', wings: 'sparrow', engine: 'ion', weapons: ['twin', 'twin'] };
const starter = P.compileBuild(SB);
console.log(`\nstarter build power ${starter.power} (burst ${starter.burst}, sustained ${starter.sustained}, hp ${starter.hp})`);
const maxed = P.compileBuild(SB, () => P.MAX_PART_LEVEL);
console.log(`same build fully upgraded: ${maxed.power} (${(maxed.power / starter.power).toFixed(2)}x)`);
const bad = P.compileBuild({ hull: 'frame', core: 'vanguard', wings: 'sparrow', engine: 'ion', weapons: ['ionlance', 'swarm'] });
console.log(`two special weapons rejected: ${bad === null}`);

// Progression cost: buying every legendary, and taking one part to rank 4
const all = [].concat(P.CORES, P.HULLS, P.WINGS, P.ENGINES, P.WEAPONS);
const leg = all.filter(p => p.rarity === 'legendary');
const buyLeg = leg.reduce((s, p) => s + p.cost, 0);
const maxCost = p => { let c = 0; for (let l = 2; l <= P.MAX_PART_LEVEL; l++) c += P.upgradeCost(p, l); return c; };
console.log(`\nlegendary parts: ${leg.length}, buy all: ${buyLeg.toLocaleString()} chips`);
const ex = leg[0];
console.log(`one legendary (${ex.name}) to rank 4 max: ${maxCost(ex).toLocaleString()} chips + ${P.rankValue(ex, P.MAX_PART_LEVEL)} artifacts`);
const sprKeys = Object.keys(P.SPRAY_COST), wraps = sprKeys.filter(k => /^wrap:/.test(k)).map(k => P.SPRAY_COST[k]);
const sprAll = sprKeys.filter(k => !/^wrap:/.test(k)).reduce((a, k) => a + P.SPRAY_COST[k], 0);
const livs = Object.values(P.LIVERY_BY_KEY).map(l => l.cost);
console.log(`premium cosmetics: ${sprKeys.length - wraps.length} items, all: ${sprAll} sprays; liveries ${Math.min(...livs)}-${Math.max(...livs)} sprays`);
console.log(`prestige wraps: ${wraps.length}, ${Math.min(...wraps)}-${Math.max(...wraps)} sprays each, all: ${wraps.reduce((a, b) => a + b, 0)}`);
