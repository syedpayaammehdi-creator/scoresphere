'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Race = require('../js/race.js');
const { createRacing, OPEN_MS, PAIR_MS, FULL_MS, START_MS, MAX } = require('../server/racing.js');
const BUILD = { hull: 'frame', core: 'vanguard', wings: 'sparrow', engine: 'ion', weapons: ['twin', 'twin'] };

function setup() {
  let t = 1e6; const box = {};
  const rc = createRacing({ now: () => t, rand: Race.rng(7) });
  return { rc, box, add: ms => { t += ms; },
    join: (id, user) => { box[id] = []; rc.join({ id, user: user || id, name: id.toUpperCase(), build: BUILD, out: m => box[id].push(m) }); },
    last: (id, ty) => box[id].filter(m => m.type === ty).pop() };
}
const at = (s, id, p) => s.rc.state(id, { p, q: [0, 0, 0, 1], v: [0, 0, 0] });
function started(ids) {
  const s = setup(); ids.forEach(i => s.join(i)); s.add(OPEN_MS); s.rc.tick();
  s.start = s.last(ids[0], 'rc_start'); s.gates = Race.TRACKS[s.start.track].gates; s.add(START_MS);
  return s;
}
function fly(s, id, n) { s.add(4000); at(s, id, s.gates[n % s.gates.length]); return s.rc.gate(id, s.start.rid, n); }

test('a lone pilot races after the wait; company shortens it; a full grid goes at once', () => {
  const a = setup(); a.join('a'); a.add(OPEN_MS - 1); a.rc.tick(); assert.ok(!a.last('a', 'rc_start'));
  a.add(1); a.rc.tick(); assert.ok(a.last('a', 'rc_start'));
  const b = setup(); b.join('a'); b.join('b'); b.add(PAIR_MS); b.rc.tick();
  assert.strictEqual(b.last('a', 'rc_start').grid.length, 2);
  const c = setup(); for (let i = 0; i < MAX; i++) c.join('p' + i); c.add(FULL_MS); c.rc.tick();
  assert.strictEqual(new Set(c.last('p0', 'rc_start').grid.map(g => g.slot)).size, MAX);
});
test('everyone gets the same circuit, seed and grid, and their own slot', () => {
  const s = started(['a', 'b']), a = s.last('a', 'rc_start'), b = s.last('b', 'rc_start');
  assert.deepStrictEqual([a.track, a.seed, a.grid], [b.track, b.seed, b.grid]);
  assert.notStrictEqual(a.slot, b.slot);
});
test('gates count only in order, at the gate, and no faster than a ship', () => {
  const s = started(['a', 'b']);
  assert.ok(!fly(s, 'a', 3));
  assert.ok(fly(s, 'a', 0));
  assert.strictEqual(s.last('b', 'rc_prog').n, 1);
  at(s, 'a', [0, 1000, 0]); s.add(4000); assert.ok(!s.rc.gate('a', s.start.rid, 1));
  const q = started(['a']); assert.ok(fly(q, 'a', 0)); at(q, 'a', q.gates[1]); q.rc.gate('a', q.start.rid, 1);
  at(q, 'a', q.gates[2]); q.add(10); at(q, 'a', q.gates[3]); assert.ok(!q.rc.gate('a', q.start.rid, 3));
});
test('crossing the line after the last lap finishes the race for everyone to see', () => {
  const s = started(['a', 'b']), total = s.gates.length * Race.LAPS;
  for (let n = 0; n <= total; n++) { assert.ok(!s.last('b', 'rc_fin')); assert.ok(fly(s, 'a', n), 'gate ' + n); }
  assert.strictEqual(s.last('b', 'rc_fin').ms, (total + 1) * 4000);
  assert.ok(!fly(s, 'a', total + 1));
});
test('leaving, double tabs and junk are handled, and nothing is left behind', () => {
  const s = setup(); s.join('a'); s.join('a2', 'a'); assert.strictEqual(s.rc._count().lobby, 1);
  const r = started(['a', 'b']);
  assert.ok(!r.rc.state('a', { p: [NaN, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0] })); assert.ok(!r.rc.state('a', {})); assert.ok(!r.rc.gate('zz', 1, 0));
  at(r, 'a', [1, 2, 3]); r.rc.tick(); assert.strictEqual(r.last('b', 'rc_snap').s.length, 1); assert.strictEqual(r.last('a', 'rc_snap').s.length, 0);
  r.rc.leave('a'); assert.ok(r.last('b', 'rc_gone')); r.rc.leave('b');
  assert.deepStrictEqual(r.rc._count(), { lobby: 0, races: 0, members: 0 });
});
test('AI rivals race the same whatever the frame rate, and always finish', () => {
  Race.TRACKS.forEach((T, i) => {
    const P = Race.path(T.gates), a = Race.rival(P, 9 + i, 3, 1), b = Race.rival(P, 9 + i, 3, 1);
    for (let t = 0; t < 60; t += 1 / 144) a.to(t); for (let t = 0; t < 60; t += 0.21) b.to(t); a.to(60); b.to(60);
    assert.strictEqual(a.s, b.s);
    const mean = l => { let k = 0; for (let s = 0; s < 12; s++) k += Race.finishTime(P, s * 31, s % 6, l); return k / 12; };
    assert.ok(mean(0) > mean(1) && mean(1) > mean(2)); assert.ok(mean(0) < 240);
  });
});
test('every circuit still clears the ground and rocks of its world', () => {
  const { check } = require('../tools/make-tracks.js'), Te = require('../js/terrain.js'), W = require('../js/weather.js'), THREE = require('../lib/three.min.js');
  Race.TRACKS.forEach(T => [[160, false], [112, true]].forEach(o => {
    const m = Te.generate(T.seed, { biome: T.biome, res: o[0], lite: o[1] }), c = check(T.gates, [m], Te.build(THREE, m).colliders, W.dome(m));
    assert.ok(c.low > 8 && c.rock > 8, T.name + ' ' + c.low + ' ' + c.rock);
  }));
});
