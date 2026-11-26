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
const P = new Function(m[1] + '\nreturn { CORES, WINGS, ENGINES, WEAPONS, compileBuild, weaponBurst, weaponHeatPerSec, partMult };')();

// Weapon-only view: one gun alone on Sparrow-like cooling, to see per-size bands
console.log('\nWEAPONS (single weapon, cooling 1.0)');
console.log('size  name               burst  heat/s  sustained');
for (const w of P.WEAPONS) {
  const fake = { core: 'vanguard', wings: w.size === 'H' ? 'lancer' : w.size === 'M' ? 'kestrel' : 'sparrow', engine: 'ion',
                 weapons: w.size === 'H' ? [w.id] : w.size === 'M' ? [w.id, null] : [w.id, null] };
  const c = P.compileBuild(fake);
  console.log(` ${w.size}    ${w.name.padEnd(18)} ${String(c.burst).padStart(5)}  ${P.weaponHeatPerSec(c.mounts[0].w).toFixed(1).padStart(6)}  ${String(c.sustained).padStart(9)}`);
}

const bySize = { L: [], M: [], H: [] };
P.WEAPONS.forEach(w => bySize[w.size].push(w.id));

function* loadouts(slots, i = 0, acc = []) {
  if (i === slots.length) { yield acc.slice(); return; }
  for (const id of bySize[slots[i].s]) { acc.push(id); yield* loadouts(slots, i + 1, acc); acc.pop(); }
}

const rows = [];
for (const core of P.CORES) for (const wings of P.WINGS) for (const eng of P.ENGINES) {
  for (const weapons of loadouts(wings.mounts)) {
    const c = P.compileBuild({ core: core.id, wings: wings.id, engine: eng.id, weapons });
    if (c) rows.push({ c, name: `${core.id}/${wings.id}/${eng.id}/${weapons.join('+')}` });
  }
}
rows.sort((a, b) => a.c.power - b.c.power);
const pw = rows.map(r => r.c.power);
const pct = q => pw[Math.min(pw.length - 1, Math.floor(q * pw.length))];
console.log(`\n${rows.length} legal builds (all parts level 1)`);
console.log(`power  min ${pw[0]}  p10 ${pct(0.1)}  median ${pct(0.5)}  p90 ${pct(0.9)}  max ${pw[pw.length - 1]}`);
console.log(`spread max/min ${(pw[pw.length - 1] / pw[0]).toFixed(2)}x   p90/p10 ${(pct(0.9) / pct(0.1)).toFixed(2)}x`);

// Per-wings and per-core medians show whether any single part dominates
for (const [label, list, key] of [['WINGS', P.WINGS, 1], ['ENGINE', P.ENGINES, 2], ['CORE', P.CORES, 0]]) {
  console.log(`\nmedian power by ${label}`);
  for (const part of list) {
    const ps = rows.filter(r => r.name.split('/')[key] === part.id).map(r => r.c.power).sort((a, b) => a - b);
    console.log(`  ${part.id.padEnd(11)} ${ps[Math.floor(ps.length / 2)]}`);
  }
}
console.log('\nweakest 3:'); rows.slice(0, 3).forEach(r => console.log(`  ${r.c.power}  ${r.name}  burst ${r.c.burst} sus ${r.c.sustained} ehp ${r.c.ehp}`));
console.log('strongest 3:'); rows.slice(-3).forEach(r => console.log(`  ${r.c.power}  ${r.name}  burst ${r.c.burst} sus ${r.c.sustained} ehp ${r.c.ehp}`));
const starter = P.compileBuild({ core: 'vanguard', wings: 'sparrow', engine: 'ion', weapons: ['twin', 'twin'] });
console.log(`\nstarter build power ${starter.power} (burst ${starter.burst}, sustained ${starter.sustained}, hp ${starter.hp})`);
const maxed = P.compileBuild({ core: 'vanguard', wings: 'sparrow', engine: 'ion', weapons: ['twin', 'twin'] }, () => 5);
console.log(`same build fully upgraded: ${maxed.power} (${(maxed.power / starter.power).toFixed(2)}x)`);
