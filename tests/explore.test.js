'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createExplore, LOBBY_MAX, RINGS, PRIZE, COUNTDOWN_MS } = require('../server/explore.js');

function setup(opts) {
  let t = 1000000;
  const clock = { now: function () { return t; }, add: function (ms) { t += ms; } };
  const ex = createExplore(Object.assign({ now: clock.now, rand: (function () { let s = 1; return function () { s = (s * 16807) % 2147483647; return s / 2147483647; }; }()) }, opts || {}));
  const inbox = {};
  function pilot(id, sys, user) {
    inbox[id] = [];
    const nid = ex.join({ id: id, user: user || id, name: id.toUpperCase(), sys: sys || 0, build: { hull: 'frame', core: 'vanguard', wings: 'sparrow', engine: 'ion', weapons: ['twin', 'twin'] },
                          out: function (m) { inbox[id].push(m); } });
    return nid;
  }
  function last(id, type) { const L = inbox[id].filter(function (m) { return m.type === type; }); return L[L.length - 1]; }
  function at(id, p) { return ex.state(id, { p: p, q: [0, 0, 0, 1], v: [0, 0, 0] }); }
  return { ex, clock, inbox, pilot, last, at };
}

// Fly a racer through ring i: move them there, then wait a plausible time
function flyTo(s, id, p) { s.clock.add(6000); s.at(id, p); }

test('pilots in the same system see each other; other systems do not', function () {
  const s = setup();
  s.pilot('a', 2); s.pilot('b', 2); s.pilot('c', 5);
  assert.strictEqual(s.last('b', 'ex_hello').peers.length, 1);
  assert.strictEqual(s.last('a', 'ex_peer').peer.name, 'B');
  assert.strictEqual(s.last('c', 'ex_hello').peers.length, 0);
  s.at('a', [10, 0, 0]); s.at('b', [20, 0, 0]); s.at('c', [0, 0, 0]);
  s.ex.tick();
  assert.strictEqual(s.last('a', 'ex_snap').s.length, 2);
  assert.strictEqual(s.last('c', 'ex_snap'), undefined);     // alone: no snapshots
});

test('lobbies split into instances of LOBBY_MAX', function () {
  const s = setup();
  for (let i = 0; i < LOBBY_MAX + 3; i++) s.pilot('p' + i, 1);
  assert.strictEqual(s.ex.lobbySize(1, 0), LOBBY_MAX);
  assert.strictEqual(s.ex.lobbySize(1, 1), 3);
});

test('leaving tells the lobby and clears the lobby when empty', function () {
  const s = setup();
  const na = s.pilot('a', 0); s.pilot('b', 0);
  s.ex.leave('a');
  assert.strictEqual(s.last('b', 'ex_gone').nid, na);
  s.ex.leave('b');
  assert.strictEqual(s.ex.lobbySize(0, 0), 0);
});

test('rejects bad state', function () {
  const s = setup();
  s.pilot('a', 0);
  assert.strictEqual(s.at('a', [NaN, 0, 0]), false);
  assert.strictEqual(s.at('a', [99999, 0, 0]), false);
  assert.strictEqual(s.ex.state('a', { p: [0, 0, 0], q: [0, 0], v: [0, 0, 0] }), false);
  assert.strictEqual(s.at('a', [5, 5, 5]), true);
});

test('challenge needs both pilots in space and close', function () {
  const s = setup();
  s.pilot('a', 0); const nb = s.pilot('b', 0);
  assert.strictEqual(s.ex.challenge('a', nb), false);           // nobody has flown yet (docked)
  s.at('a', [0, 0, 0]); s.at('b', [5000, 0, 0]);
  assert.strictEqual(s.ex.challenge('a', nb), false);           // too far
  s.at('b', [100, 0, 0]);
  s.clock.add(5000);
  assert.strictEqual(s.ex.challenge('a', nb), true);
  assert.strictEqual(s.last('b', 'race_invite').name, 'A');
});

test('blocked pilots cannot challenge each other', function () {
  const s = setup({ blocked: function (x, y) { return (x === 'a' && y === 'b') || (x === 'b' && y === 'a'); } });
  s.pilot('a', 0); const nb = s.pilot('b', 0);
  s.at('a', [0, 0, 0]); s.at('b', [50, 0, 0]);
  assert.strictEqual(s.ex.challenge('a', nb), false);
  assert.strictEqual(s.last('b', 'race_invite'), undefined);
});

test('declining tells the challenger; expired invites cannot be accepted', function () {
  const s = setup();
  const na = s.pilot('a', 0), nb = s.pilot('b', 0);
  s.at('a', [0, 0, 0]); s.at('b', [50, 0, 0]);
  s.ex.challenge('a', nb);
  s.ex.answer('b', na, false);
  assert.strictEqual(s.last('a', 'race_declined').name, 'B');
  s.clock.add(5000); s.ex.challenge('a', nb);
  s.clock.add(25000);
  assert.strictEqual(s.ex.answer('b', na, true), false);
});

function startRace(s) {
  const na = s.pilot('a', 0), nb = s.pilot('b', 0);
  s.at('a', [0, 0, 0]); s.at('b', [50, 0, 0]);
  s.ex.challenge('a', nb);
  s.ex.answer('b', na, true);
  return { na, nb, start: s.last('a', 'race_start') };
}

test('accepting starts a race with the same course for both', function () {
  const s = setup();
  const r = startRace(s);
  const sb = s.last('b', 'race_start');
  assert.ok(r.start);
  assert.strictEqual(r.start.rings.length, RINGS);
  assert.deepStrictEqual(r.start.rings, sb.rings);
  assert.notDeepStrictEqual(r.start.grid, sb.grid);
  assert.strictEqual(r.start.rival.name, 'B');
});

test('rings must be flown in order, after the countdown, at the ring and at a believable speed', function () {
  const s = setup();
  const r = startRace(s), rid = r.start.rid, rings = r.start.rings;
  s.at('a', rings[0]);
  assert.strictEqual(s.ex.ring('a', rid, 0), false);           // countdown still running
  s.clock.add(COUNTDOWN_MS + 50);
  s.at('a', r.start.grid);
  assert.strictEqual(s.ex.ring('a', rid, 0), false);           // not at the ring
  s.clock.add(5000); s.at('a', rings[0]);
  assert.strictEqual(s.ex.ring('a', rid, 1), false);           // out of order
  assert.strictEqual(s.ex.ring('a', rid, 0), true);
  assert.strictEqual(s.last('b', 'race_prog').n, 1);
  s.clock.add(100); s.at('a', rings[1]);
  assert.strictEqual(s.ex.ring('a', rid, 1), false);           // ~200 m in 0.1 s: too fast
});

test('first through the last ring wins the prize; the loser gets nothing; prize has a cooldown', function () {
  const s = setup();
  let r = startRace(s);
  s.clock.add(COUNTDOWN_MS);
  r.start.rings.forEach(function (p, i) { flyTo(s, 'a', p); assert.strictEqual(s.ex.ring('a', r.start.rid, i), true); });
  const ea = s.last('a', 'race_end'), eb = s.last('b', 'race_end');
  assert.strictEqual(ea.winner, r.na); assert.strictEqual(ea.prize, PRIZE); assert.strictEqual(ea.why, 'finish');
  assert.strictEqual(eb.winner, r.na); assert.strictEqual(eb.prize, 0);
  // Rematch straight away: still a win, no second prize yet
  s.clock.add(5000);
  s.at('a', [0, 0, 0]); s.at('b', [50, 0, 0]);
  s.ex.challenge('a', r.nb); s.ex.answer('b', r.na, true);
  const st2 = s.last('a', 'race_start');
  s.clock.add(COUNTDOWN_MS);
  st2.rings.forEach(function (p, i) { flyTo(s, 'a', p); s.ex.ring('a', st2.rid, i); });
  assert.strictEqual(s.last('a', 'race_end').prize, 0);
});

test('quitting or leaving mid-race hands the win to the rival with no prize; before the start it is called off', function () {
  const s = setup();
  let r = startRace(s);
  s.ex.quit('b');
  assert.strictEqual(s.last('a', 'race_end').winner, 0);        // countdown: called off
  s.clock.add(5000);
  s.at('a', [0, 0, 0]); s.at('b', [50, 0, 0]);
  s.ex.challenge('a', r.nb); s.ex.answer('b', r.na, true);
  s.clock.add(COUNTDOWN_MS + 10);
  s.ex.leave('a');
  const e = s.last('b', 'race_end');
  assert.strictEqual(e.winner, r.nb); assert.strictEqual(e.prize, 0); assert.strictEqual(e.why, 'left');
});

test('races time out', function () {
  const s = setup();
  startRace(s);
  s.clock.add(COUNTDOWN_MS + 5 * 60000);
  s.ex.tick();
  assert.strictEqual(s.last('a', 'race_end').why, 'timeout');
});

test('a reconnect replaces the old ship instead of leaving a ghost', function () {
  const s = setup();
  s.pilot('b', 0);
  const old = s.pilot('a1', 0, 'alice');
  s.pilot('a2', 0, 'alice');
  const hello = s.last('a2', 'ex_hello');
  assert.deepStrictEqual(hello.peers.map(function (p) { return p.name; }), ['B']);
  assert.strictEqual(s.last('b', 'ex_gone').nid, old);
  assert.strictEqual(s.ex.lobbySize(0, 0), 2);
});
