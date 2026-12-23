'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createSync, MAX_HIT_DMG, MAX_HITS_PER_SEC, KILL_CREDIT_MS, PLAYER_STUN, STUN_IMMUNE } = require('../server/netsync.js');

function clock() { let t = 1e12; return { now: () => t, add: ms => { t += ms; } }; }
function member(id, team, inbox) { return { id: id, name: id, team: team, out: m => inbox.push(m) }; }
function st(p, extra) { return Object.assign({ p: p, q: [0, 0, 0, 1], v: [0, 0, 0], hp: 200, mhp: 200, alive: true }, extra || {}); }

function setup() {
  const c = clock(), sync = createSync({ now: c.now });
  const box = { a: [], b: [], c: [] };
  const na = sync.join('m1', member('alice', 'a', box.a));
  const nb = sync.join('m1', member('bob', 'b', box.b));
  const nc = sync.join('m1', member('cara', 'a', box.c));
  return { c, sync, box, na, nb, nc };
}

test('join says hello with your id, team and the roster; others get the new roster', () => {
  const { box, na, nb } = setup();
  const hello = box.b.find(m => m.type === 'pvp_hello');
  assert.strictEqual(hello.you, nb);
  assert.strictEqual(hello.team, 'b');
  assert.deepStrictEqual(hello.roster.map(r => r.nid), [na, nb]);
  assert.ok(box.a.some(m => m.type === 'pvp_roster' && m.roster.length === 3));
});

test('snapshots carry every ship that has sent state', () => {
  const { c, sync, box, na, nb } = setup();
  assert.ok(sync.state('alice', st([1, 2, 3])));
  assert.ok(sync.state('bob', st([10, 20, 30])));
  c.add(66); sync.tick();
  const snap = box.c.filter(m => m.type === 'pvp_snap').pop();
  assert.strictEqual(snap.s.length, 2);
  const a = snap.s.find(r => r[0] === na), b = snap.s.find(r => r[0] === nb);
  assert.deepStrictEqual(a.slice(1, 4), [1, 2, 3]);
  assert.deepStrictEqual(b.slice(1, 4), [10, 20, 30]);
  assert.strictEqual(a[a.length - 1], 1);           // alive flag
});

test('bad or impossible state is rejected', () => {
  const { c, sync } = setup();
  assert.strictEqual(sync.state('alice', st([NaN, 0, 0])), false);
  assert.strictEqual(sync.state('alice', { p: [0, 0], q: [0, 0, 0, 1], v: [0, 0, 0] }), false);
  assert.strictEqual(sync.state('alice', st([99999, 0, 0])), false);
  assert.ok(sync.state('alice', st([0, 0, 0])));
  c.add(100);
  assert.ok(sync.state('alice', st([20, 0, 0])));                 // 200 u/s over 0.1 s, inside slack
  c.add(100);
  assert.strictEqual(sync.state('alice', st([500, 0, 0])), false); // teleport
  assert.strictEqual(sync.state('nobody', st([0, 0, 0])), false);  // not in a group
});

test('respawning may jump across the map', () => {
  const { c, sync } = setup();
  sync.state('alice', st([0, 0, 0]));
  c.add(100); sync.state('alice', st([0, 0, 0], { alive: false }));
  c.add(100); assert.ok(sync.state('alice', st([0, 0, 600])));
});

test('hits: only on living enemies, damage capped, range and rate checked', () => {
  const { c, sync, box, nb, nc } = setup();
  sync.state('alice', st([0, 0, 0])); sync.state('bob', st([50, 0, 0])); sync.state('cara', st([10, 0, 0]));
  assert.strictEqual(sync.hit('alice', { to: nc, dmg: 30 }), 0);              // teammate
  assert.strictEqual(sync.hit('alice', { to: nb, dmg: 9999 }), MAX_HIT_DMG);  // capped
  assert.ok(box.b.some(m => m.type === 'pvp_hurt' && m.dmg === MAX_HIT_DMG));
  c.add(1000);
  let ok = 0;
  for (let i = 0; i < MAX_HITS_PER_SEC + 10; i++) if (sync.hit('alice', { to: nb, dmg: 5 })) ok++;
  assert.strictEqual(ok, MAX_HITS_PER_SEC);
  c.add(1000);
  sync.state('bob', st([900, 0, 0], { alive: false })); c.add(10); sync.state('bob', st([900, 0, 0]));
  assert.strictEqual(sync.hit('alice', { to: nb, dmg: 10 }), 0);              // out of range
});

test('death credits whoever hit last, within the credit window', () => {
  const { c, sync, box, na, nb } = setup();
  sync.state('alice', st([0, 0, 0])); sync.state('bob', st([50, 0, 0]));
  sync.hit('alice', { to: nb, dmg: 50 });
  assert.strictEqual(sync.died('bob'), 'alice');
  const k = box.c.find(m => m.type === 'pvp_kill');
  assert.deepStrictEqual([k.killer, k.victim], [na, nb]);
  assert.strictEqual(sync.died('bob'), null);                                  // already dead
  c.add(100); sync.state('bob', st([50, 0, 0]));                              // respawn
  sync.hit('alice', { to: nb, dmg: 50 });
  c.add(KILL_CREDIT_MS + 1);
  assert.strictEqual(sync.died('bob'), null);                                  // too long ago
});

test('leaving updates the roster; the last one out removes the group', () => {
  const { sync, box } = setup();
  sync.leave('bob');
  assert.ok(box.a.some(m => m.type === 'pvp_roster' && m.roster.length === 2));
  sync.leave('alice'); sync.leave('cara');
  assert.strictEqual(sync.size('m1'), 0);
  assert.strictEqual(sync.inGroup('alice'), false);
});

test('ECLIPSE stun: only a real ECLIPSE carrier can stun, and never back-to-back', () => {
  const c = clock(), sync = createSync({ now: c.now }), box = { a: [], b: [], d: [] };
  const rail = { build: { hull: 'frame', core: 'vanguard', wings: 'sparrow', engine: 'ion', nose: 'nosecone', weapons: ['railgun', 'twin'] } };
  sync.join('m1', Object.assign(member('alice', 'a', box.a), { look: rail }));
  const nb = sync.join('m1', member('bob', 'b', box.b));
  sync.join('m1', member('dave', 'a', box.d));             // no look: can't stun
  sync.state('alice', st([0, 0, 0])); sync.state('bob', st([50, 0, 0])); sync.state('dave', st([5, 0, 0]));
  const hurt = () => box.b.filter(m => m.type === 'pvp_hurt').pop();
  sync.hit('dave', { to: nb, dmg: 10, stun: 1 });
  assert.strictEqual(hurt().stun, undefined);              // claims a stun without ECLIPSE: damage only
  sync.hit('alice', { to: nb, dmg: 10, stun: 1 });
  assert.strictEqual(hurt().stun, PLAYER_STUN);
  c.add(1000); sync.hit('alice', { to: nb, dmg: 10, stun: 1 });
  assert.strictEqual(hurt().stun, undefined);              // still stunned / immune
  c.add((PLAYER_STUN + STUN_IMMUNE) * 1000); sync.hit('alice', { to: nb, dmg: 10, stun: 1 });
  assert.strictEqual(hurt().stun, PLAYER_STUN);            // immunity over
  c.add(10000); sync.hit('alice', { to: nb, dmg: 10 });
  assert.strictEqual(hurt().stun, undefined);              // a normal hit never stuns
});
