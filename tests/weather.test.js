const test = require('node:test'), assert = require('node:assert');
const T = require('../js/terrain.js'), W = require('../js/weather.js');
const seeds = ['room:r1', 'ranked:m1', 7, 99, 12345, 'a', 'b', 'c'];
function world(seed) { const m = T.generate(seed, { res: 112 }); return { m, d: W.dome(m), solid: (x, y, z) => y < m.heightAt(x, z) }; }

test('the forecast is the same for everyone on the same map', () => {
  assert.deepStrictEqual(W.forecast(42), W.forecast(42));
  assert.notDeepStrictEqual(W.forecast(42).map(s => s.from), W.forecast(43).map(s => s.from));
});
test('a two-minute match gets at least three different storms, each with a warning first', () => {
  for (let i = 0; i < 200; i++) {
    const L = W.forecast(i * 7919), inMatch = L.filter(s => s.at + 5 < 120);
    assert.ok(new Set(inMatch.map(s => s.type)).size >= 3, 'seed ' + i);
    L.forEach((s, k) => { assert.strictEqual(s.at - s.warnAt, W.WARN); if (k) assert.ok(s.warnAt > L[k - 1].end + 5); });
    assert.ok(L[0].warnAt >= 10);
  }
});
test('at() reports warning, storm and calm', () => {
  const L = W.forecast(5), s = L[0];
  assert.strictEqual(W.at(L, 0), null);
  assert.strictEqual(W.at(L, s.warnAt + 1).phase, 'warn');
  assert.strictEqual(W.at(L, s.at + 1).phase, 'on');
  assert.strictEqual(W.at(L, s.end + 1), null);
});
test('the dome holds both spawns and pushes anything outside back in', () => {
  for (const seed of seeds) {
    const { m, d } = world(seed);
    for (const t of ['a', 'b']) { const p = m.spawnPoint(t); assert.ok(W.domeF(d, p.x, p.y, p.z) < 0.9, seed + t); }
    for (const p of [{ x: 900, y: 50, z: 0 }, { x: 0, y: 900, z: 0 }, { x: -250, y: 200, z: 250 }]) {
      assert.strictEqual(W.domeClamp(d, p, 2), true); assert.ok(W.domeF(d, p.x, p.y, p.z) < 1);
      assert.strictEqual(W.domeClamp(d, p, 1), false);
    }
  }
});
test('every storm on every map has cover within reach', () => {
  for (const seed of seeds) {
    const { m, d, solid } = world(seed);
    for (const s of W.forecast(m.seed).slice(0, 4)) {
      const L = W.shelters(m, d, s, solid);
      assert.ok(L.length >= 8, seed + ' ' + s.type + ' ' + L.length);
      let far = 0, n = 0;
      for (let x = -200; x <= 200; x += 40) for (let z = -200; z <= 200; z += 40) { const c = W.nearest(L, x, 40, z); n++; if (Math.hypot(c.x - x, c.z - z) > 215) far++; }
      assert.ok(far / n < 0.2, seed + ' ' + s.type + ' far ' + far + '/' + n);
      for (const c of L) assert.ok(W.covered(s, c.x, c.y + 7, c.z, solid));
    }
  }
});
test('the fog wall crosses the whole map', () => {
  const { d } = world(3), s = W.forecast(3).find(q => q.type === 'fog');
  for (const p of [[0, 0], [250, 0], [-250, 0], [0, 250], [0, -250]]) {
    let on = 0; for (let t = s.at; t < s.end; t += 0.1) if (W.inFog(s, d, p[0], p[1], t)) on += 0.1;
    assert.ok(on > 3 && on < 8, p + ' ' + on);
  }
});
