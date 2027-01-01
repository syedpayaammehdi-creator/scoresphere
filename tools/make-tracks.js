'use strict';
// Designs the Race mode circuits and writes them into js/race.js.
//   node tools/make-tracks.js <world 0-4>   prints that world's best circuit as JSON
//   node tools/make-tracks.js write f1 f2…  puts circuits (one JSON file each) into js/race.js
// For each world it tries many planet seeds and random loops, lifts each loop
// clear of the ground, and throws away any that pass near a rock, bend too
// tightly or climb too steeply. What's left is scored for being low and twisty.
const fs = require('fs'), path = require('path');
const T = require('../js/terrain.js').generate ? require('../js/terrain.js') : globalThis.AegisTerrain;
const W = (function () { const w = require('../js/weather.js'); return w.dome ? w : globalThis.AegisWeather; }());
const THREE = require('../lib/three.min.js');
const R = require('../js/race.js');
const NAMES = [['crystal', 'CRYSTAL RUN'], ['ribcage', 'RIBCAGE'], ['freefall', 'FREEFALL'], ['meltdown', 'MELTDOWN'], ['monolith', 'MONOLITH RING']];
const GATES = 14;

function check(gates, maps, cols, dome) {
  const P = R.path(gates), o = { p: [0, 0, 0], d: [0, 0, 0] };
  let low = 1e9, rock = 1e9, tight = 0, steep = 0, sum = 0, n = 0, turn = 0, flips = 0, last = 0, ymin = 1e9, ymax = -1e9, bad = 0;
  for (let s = 0; s < P.len; s += 4) {
    P.at(s, o);
    const [x, y, z] = o.p;
    let gr = -1e9;
    for (const m of maps) for (let a = 0; a < 9; a++) {
      const r = a ? 9 : 0, t = a * Math.PI / 4;
      gr = Math.max(gr, m.heightAt(x + Math.cos(t) * r, z + Math.sin(t) * r));
    }
    low = Math.min(low, y - gr); sum += y - gr; n++;
    let near = 1e9;
    for (const c of cols) {
      const ex = c.t === 'b' ? c.hw : c.r, ez = c.t === 'b' ? c.hd : c.r;
      const dx = Math.max(0, Math.abs(x - c.cx) - ex), dy = Math.max(0, Math.abs(y - c.cy) - c.hh), dz = Math.max(0, Math.abs(z - c.cz) - ez);
      near = Math.min(near, dx * dx + dy * dy + dz * dz);
    }
    near = Math.sqrt(near); rock = Math.min(rock, near); bad += Math.max(0, 9.5 - near) + Math.max(0, 9.5 - (y - gr));
    bad += Math.max(0, W.domeF(dome, x, y + 14, z) - 0.86) * 60;
    for (const v of maps[0].vents) bad += Math.max(0, v.r + 8 - Math.hypot(x - v.x, z - v.z)) * 0.3;
    for (const v of maps[0].wells) bad += Math.max(0, v.r * 0.45 - Math.hypot(x - v.x, y - v.y, z - v.z)) * 0.3;
    const b = P.bend(s); tight = Math.max(tight, Math.abs(b)); turn += Math.abs(b) * 4; steep = Math.max(steep, Math.abs(o.d[1])); bad += Math.max(0, Math.abs(b) - 0.026) * 300 + Math.max(0, Math.abs(o.d[1]) - 0.45) * 20;
    if (Math.abs(b) > 0.006) { const sg = Math.sign(b); if (last && sg !== last) flips++; last = sg; }
    ymin = Math.min(ymin, y); ymax = Math.max(ymax, y);
  }
  const gap = gates.map((g, i) => { const h = gates[(i + 1) % gates.length]; return Math.hypot(g[0] - h[0], g[1] - h[1], g[2] - h[2]); });
  bad += Math.max(0, 50 - Math.min.apply(null, gap)) + Math.max(0, 900 - P.len) * 0.1;
  return { bad, P, low, rock, tight, steep, avg: sum / n, turn, flips, rise: ymax - ymin };
}

function design(biome, budgetMs) {
  const rnd = R.rng(3169 + biome * 101), t0 = Date.now();
  let best = null;
  for (let sd = 1; Date.now() - t0 < budgetMs; sd++) {
    const seed = 31690 + biome * 1000 + sd;
    const maps = [T.generate(seed, { biome, res: 160 }), T.generate(seed, { biome, res: 112, lite: true })];
    const cols = T.build(THREE, maps[0]).colliders.concat(T.build(THREE, maps[1]).colliders), dome = W.dome(maps[0]);
    for (let k = 0; k < 4; k++) {
      // a wobbly loop: a ring whose radius swings in and out
      const a1 = rnd() * 6.28, a2 = rnd() * 6.28, a3 = rnd() * 6.28, k1 = 0.1 + rnd() * 0.2, k2 = 0.1 + rnd() * 0.25, k3 = rnd() * 0.12, R0 = 130 + rnd() * 30, flip = rnd() < 0.5 ? 1 : -1;
      let pts = [];
      for (let i = 0; i < GATES; i++) {
        const t = i / GATES * Math.PI * 2 * flip, r = R0 * (1 + k1 * Math.sin(2 * t + a1) + k2 * Math.sin(3 * t + a2) + k3 * Math.sin(4 * t + a3));
        pts.push([Math.cos(t) * r * 1.08, 0, Math.sin(t) * r]);
      }
      // even out the spacing
      let P = R.path(pts); const o = { p: [0, 0, 0], d: [0, 0, 0] };
      pts = pts.map((_, i) => P.at(i / GATES * P.len, o).p.slice()); P = R.path(pts);
      // lift clear of the ground (looking 1/2 a gap either side), then smooth
      const need = pts.map((_, i) => {
        let h = -1e9; for (let d = -0.5; d <= 0.5; d += 0.1) { P.at((i + d) / GATES * P.len, o); for (const m of maps) for (let a = 0; a < 9; a++) h = Math.max(h, m.heightAt(o.p[0] + (a ? Math.cos(a) * 10 : 0), o.p[2] + (a ? Math.sin(a) * 10 : 0))); }
        return h + 15;
      });
      let y = need.slice();
      for (let it = 0; it < 30; it++) y = y.map((v, i) => Math.max(need[i], (y[(i + GATES - 1) % GATES] + 2 * v + y[(i + 1) % GATES]) / 4));
      pts.forEach((p, i) => { p[1] = y[i]; });
      const val = c => -c.bad * 25 + c.flips * 6 + c.turn * 3 - c.avg * 1.3 + c.rise * 0.3 + c.P.len * 0.02;
      let c = check(pts, maps, cols, dome), v = val(c);
      if (c.bad > 900) continue;
      // nudge one gate at a time while it helps
      for (let it = 0; it < 420 && Date.now() - t0 < budgetMs; it++) {
        const q = pts.map(p => p.slice()), g = q[Math.floor(rnd() * GATES)], amp = it < 200 ? 1 : 0.5;
        g[0] += (rnd() - 0.5) * 50 * amp; g[1] += (rnd() - 0.55) * 34 * amp; g[2] += (rnd() - 0.5) * 50 * amp;
        const c2 = check(q, maps, cols, dome), v2 = val(c2);
        if (v2 > v) { pts = q; c = c2; v = v2; }
        if (it === 160 && c.bad > 60) break;
      }
      if (c.bad > 0.01) continue;
      const out = pts.map(p => p.map(n => Math.round(n * 10) / 10));
      if (!best || v > best.score) best = { score: v, seed, biome, gates: out, info: { len: Math.round(c.P.len), low: +c.low.toFixed(1), rock: +c.rock.toFixed(1), avg: +c.avg.toFixed(1), flips: c.flips, rise: Math.round(c.rise), tight: +c.tight.toFixed(3), steep: +c.steep.toFixed(2) } };
    }
  }
  return best;
}

if (process.argv[2] === 'write') {
  const list = process.argv.slice(3).map(f => JSON.parse(fs.readFileSync(f, 'utf8'))).sort((a, b) => a.biome - b.biome);
  const f = path.join(__dirname, '../js/race.js'); let s = fs.readFileSync(f, 'utf8');
  const body = list.map(t => '    { id: ' + JSON.stringify(NAMES[t.biome][0]) + ', name: ' + JSON.stringify(NAMES[t.biome][1]) + ', biome: ' + t.biome + ', seed: ' + t.seed + ', len: ' + t.info.len + ', gates: ' + JSON.stringify(t.gates) + ' }').join(',\n');
  s = s.replace(/\/\*<TRACKS>\*\/[\s\S]*?\/\*<\/TRACKS>\*\//, '/*<TRACKS>*/\n  var TRACKS = [\n' + body + '\n  ];\n  /*</TRACKS>*/');
  fs.writeFileSync(f, s);
} else if (process.argv[2] !== undefined) {
  const b = design(+process.argv[2], (+process.argv[3] || 45) * 1000);
  console.log(JSON.stringify(b));
}
module.exports = { check };
