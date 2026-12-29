'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { TIERS, tierOf, tierName, floorRp } = require('../server/ranked/tiers.js');
const { createQueue, rangeFor } = require('../server/ranked/queue.js');
const { balanceTeams, avg } = require('../server/ranked/balancer.js');
const { calcRp, teamResults } = require('../server/ranked/rp.js');
const { load: loadParts, powerOf } = require('../server/power.js');
const { createRankedService, COUNTDOWN_MS, MATCH_MS, GRACE_MS } = require('../server/ranked/service.js');

function clock() { let t = 1e12; return { now: () => t, add: ms => { t += ms; } }; }

// ── Tiers ─────────────────────────────────────────────────────────────────────
test('15 tiers, 100 RP each, Rifter at the top', () => {
  assert.strictEqual(TIERS.length, 15);
  assert.strictEqual(tierName(tierOf(0)), 'Rookie');
  assert.strictEqual(tierName(tierOf(99)), 'Rookie');
  assert.strictEqual(tierName(tierOf(100)), 'Pilot');
  assert.strictEqual(tierName(tierOf(1400)), 'Rifter');
  assert.strictEqual(tierName(tierOf(5000)), 'Rifter');
});

test('rank floors only exist from Veteran up', () => {
  assert.strictEqual(floorRp(390), 0);            // Major: no floor
  assert.strictEqual(floorRp(450), 400);          // reached Veteran
  assert.strictEqual(floorRp(780), 600);          // Singularity -> Galactic floor
  assert.strictEqual(floorRp(1450), 1400);        // Rifter
});

// ── Queue expansion ───────────────────────────────────────────────────────────
test('window: ±0 for 15s, then +1 every 15s, hard cap ±3', () => {
  assert.deepStrictEqual([0, 14999, 15000, 29999, 30000, 45000, 90000, 9e6].map(rangeFor), [0, 0, 1, 1, 2, 3, 3, 3]);
});

test('players of adjacent tiers only match once both windows reach ±1', () => {
  const c = clock(), q = createQueue({ now: c.now, lobbySize: 2 });
  q.join('a', 5); c.add(10000); q.join('b', 6);
  assert.strictEqual(q.matchmake().length, 0);
  c.add(6000);                                    // a at ±1, b still ±0
  assert.strictEqual(q.matchmake().length, 0);
  c.add(10000);                                   // both ±1
  assert.deepStrictEqual(q.matchmake()[0].map(e => e.id).sort(), ['a', 'b']);
});

test('the ±3 cap holds for every pair, not just around the oldest player', () => {
  const c = clock(), q = createQueue({ now: c.now, lobbySize: 3 });
  q.join('low', 2); q.join('mid', 5); q.join('high', 8);   // low-high is 6 tiers apart
  c.add(500000);
  const lobbies = q.matchmake();
  for (const l of lobbies) {
    const ts = l.map(e => e.tier);
    assert.ok(Math.max(...ts) - Math.min(...ts) <= 3, 'lobby spans more than 3 tiers: ' + ts);
  }
  const high = lobbies.find(l => l.some(e => e.id === 'high'));
  assert.ok(!high || high.length === 1, 'tier 8 must fly alone with bots rather than join tier 2');
});

test('exact-tier players match immediately in a full lobby', () => {
  const c = clock(), q = createQueue({ now: c.now });
  for (let i = 0; i < 10; i++) q.join('p' + i, 7);
  const lobbies = q.matchmake();
  assert.strictEqual(lobbies.length, 1);
  assert.strictEqual(lobbies[0].length, 10);
  assert.strictEqual(q.size(), 0);
});

test('a thin queue starts a smaller even match after waiting at the cap', () => {
  const c = clock(), q = createQueue({ now: c.now });
  q.join('a', 3); q.join('b', 4); q.join('c', 5);
  c.add(45000); assert.strictEqual(q.matchmake().length, 0);
  c.add(15000);
  const lobby = q.matchmake()[0];
  assert.strictEqual(lobby.length, 2);            // odd player out keeps waiting
  assert.strictEqual(q.size(), 1);
});

// ── Team balancer ─────────────────────────────────────────────────────────────
test('balancer finds equal average tiers when they exist', () => {
  const tiers = [14, 0, 7, 7, 3, 11, 5, 9, 2, 12];
  const t = balanceTeams(tiers.map((tier, i) => ({ id: 'p' + i, tier, rp: tier * 100 })));
  assert.strictEqual(t.a.length, 5); assert.strictEqual(t.b.length, 5);
  assert.strictEqual(t.tierGap, 0);
  assert.strictEqual(avg(t.a, 'tier'), avg(t.b, 'tier'));
});

test('balancer minimises the gap when perfect balance is impossible', () => {
  const t = balanceTeams([{ id: 'x', tier: 4, rp: 400 }, { id: 'y', tier: 6, rp: 600 }]);
  assert.strictEqual(t.tierGap, 2);
  const t4 = balanceTeams([4, 4, 5, 6].map((tier, i) => ({ id: i, tier, rp: tier * 100 })));
  assert.strictEqual(t4.tierGap, 0.5);            // {4,6} vs {4,5} is the best possible
});

test('balancer breaks tier ties by RP', () => {
  const t = balanceTeams([{ id: 1, tier: 5, rp: 599 }, { id: 2, tier: 5, rp: 500 }, { id: 3, tier: 5, rp: 598 }, { id: 4, tier: 5, rp: 501 }]);
  assert.strictEqual(t.rpGap, 0);
});

// ── RP calculator ─────────────────────────────────────────────────────────────
test('even match: +25 for a win, -20 for a loss, 0 for a draw', () => {
  assert.strictEqual(calcRp({ rp: 250 }, { result: 'win', opponentAvgTier: 2 }).delta, 25);
  assert.strictEqual(calcRp({ rp: 250 }, { result: 'loss', opponentAvgTier: 2 }).delta, -20);
  assert.strictEqual(calcRp({ rp: 250 }, { result: 'draw', opponentAvgTier: 2 }).delta, 0);
});

test('underdogs earn more for wins and lose less for defeats (capped)', () => {
  const win = calcRp({ rp: 300 }, { result: 'win', opponentAvgTier: 5 });   // 2 tiers below
  assert.strictEqual(win.delta, 25 + 16); assert.strictEqual(win.underdogBonus, 16);
  assert.strictEqual(calcRp({ rp: 0 }, { result: 'win', opponentAvgTier: 6 }).delta, 45);   // bonus capped at +20
  assert.strictEqual(calcRp({ rp: 300 }, { result: 'loss', opponentAvgTier: 4 }).delta, -14);
  assert.strictEqual(calcRp({ rp: 300 }, { result: 'loss', opponentAvgTier: 6 }).delta, -10); // never below half
  assert.strictEqual(calcRp({ rp: 600 }, { result: 'win', opponentAvgTier: 3 }).delta, 25);   // favourites: base only
});

test('leaving is a full loss with no underdog relief', () => {
  assert.strictEqual(calcRp({ rp: 300 }, { result: 'loss', opponentAvgTier: 6, left: true }).delta, -20);
});

test('fast climb: four wins is a promotion', () => {
  let rp = 0, peak = 0;
  for (let i = 0; i < 4; i++) { const r = calcRp({ rp, peakRp: peak }, { result: 'win', opponentAvgTier: 0 }); rp = r.rpAfter; peak = r.peakRp; }
  assert.strictEqual(tierName(tierOf(rp)), 'Pilot');
});

test('rank floors stop demotion at higher ranks but not below Veteran', () => {
  const r = calcRp({ rp: 610, peakRp: 650 }, { result: 'loss', opponentAvgTier: 6 });
  assert.strictEqual(r.rpAfter, 600); assert.ok(r.floorSaved); assert.ok(!r.demoted);
  const low = calcRp({ rp: 305, peakRp: 330 }, { result: 'loss', opponentAvgTier: 3 });
  assert.strictEqual(low.rpAfter, 285); assert.ok(low.demoted);
  const zero = calcRp({ rp: 5 }, { result: 'loss', opponentAvgTier: 0 });
  assert.strictEqual(zero.rpAfter, 0);
});

test('team results', () => {
  assert.deepStrictEqual(teamResults(30, 20), { a: 'win', b: 'loss' });
  assert.deepStrictEqual(teamResults(5, 5), { a: 'draw', b: 'draw' });
});

// ── Full flow ─────────────────────────────────────────────────────────────────
test('service: queue -> balanced match -> scores -> RP paid out and saved', () => {
  const c = clock(), sent = [], db = {};
  db.ace = { rp: 720, peakRp: 720, wins: 0, losses: 0, draws: 0 };   // Singularity
  const svc = createRankedService({ now: c.now, lobbySize: 4,
    send: (id, m) => sent.push([id, m]), store: { get: id => db[id] ? JSON.parse(JSON.stringify(db[id])) : null, set: (id, r) => { db[id] = r; } } });
  svc.joinQueue('ace', 'Ace');
  ['bo', 'cy', 'di'].forEach(id => { db[id] = { rp: 520, peakRp: 520, wins: 0, losses: 0, draws: 0 }; svc.joinQueue(id, id); });
  c.add(31000);                                          // windows at ±2: tiers 5 and 7 can meet
  const { started } = svc.tick();
  assert.strictEqual(started.length, 1);
  const m = started[0];
  const aceTeam = m.teams.a.includes('ace') ? 'a' : 'b';
  assert.strictEqual(m.teams[aceTeam].length, 2);
  assert.ok(sent.some(([id, msg]) => id === 'ace' && msg.type === 'ranked_match'));

  c.add(COUNTDOWN_MS + 30000);
  m.teams[aceTeam].forEach(id => svc.report(id, 9));
  m.teams[aceTeam === 'a' ? 'b' : 'a'].forEach(id => svc.report(id, 4));
  svc.leave(m.teams[aceTeam === 'a' ? 'b' : 'a'][0]);   // one opponent rage-quits
  c.add(MATCH_MS + GRACE_MS);
  const { finished } = svc.tick();
  const res = finished[0];
  const ace = res.find(r => r.id === 'ace');
  assert.strictEqual(ace.result, 'win');
  assert.strictEqual(ace.delta, 25);                     // ace is the favourite: no bonus
  // The balancer put Ace (tier 7) with a tier 5 vs two tier 5s, so the other
  // team were the underdogs (avg 5 vs 6): their loss is softened, the quitter's isn't
  const loser = res.find(r => r.result === 'loss' && !r.left);
  assert.strictEqual(loser.delta, -14);
  assert.strictEqual(loser.underdogBonus, 6);
  const quitter = res.find(r => r.left);
  assert.strictEqual(quitter.delta, -20);
  assert.strictEqual(db.ace.wins, 1);
  assert.ok(!svc.inMatch('ace'));
});

// ── Ship power ────────────────────────────────────────────────────────────────
test('power: same-tier ships far apart in power do not match; the window widens with time', () => {
  const c = clock();
  const q = createQueue({ now: c.now, lobbySize: 2 });
  q.join('weak', 3, 533); q.join('mid', 3, 700);
  assert.strictEqual(q.matchmake().length, 0);                 // 31% apart: not at first
  c.add(45000);                                                 // ±45% window
  const L = q.matchmake();
  assert.strictEqual(L.length, 1);
  assert.deepStrictEqual(L[0].map(e => e.id).sort(), ['mid', 'weak']);
});

test('power: a starter ship never meets a maxed legendary one', () => {
  const c = clock();
  const q = createQueue({ now: c.now, lobbySize: 2 });
  q.join('starter', 3, 533); q.join('maxed', 3, 1114);
  c.add(60000); assert.strictEqual(q.matchmake().length, 0);
  c.add(10 * 60000);
  assert.deepStrictEqual(q.matchmake().map(l => l.length), [1, 1]);   // each alone with bots, never together
});

test('power: close ships match at once; unknown power matches on tier alone', () => {
  const c = clock();
  const q = createQueue({ now: c.now, lobbySize: 2 });
  q.join('a', 3, 600); q.join('b', 3, 640);
  assert.strictEqual(q.matchmake().length, 1);
  q.join('old', 3); q.join('x', 3, 1000);
  assert.strictEqual(q.matchmake().length, 1);
});

test('balancer evens out ship power when tiers are equal', () => {
  const ps = [1000, 990, 600, 610, 800, 790].map((p, i) => ({ id: 'p' + i, tier: 4, rp: 400, power: p }));
  const t = balanceTeams(ps);
  assert.ok(t.powerGap < 15, 'power gap ' + t.powerGap);
});

test('server computes power from the build, never trusts a number', () => {
  const { powerOf, starterPower } = require('../server/power.js');
  assert.strictEqual(powerOf({ hull: 'frame', core: 'vanguard', wings: 'sparrow', engine: 'ion', weapons: ['twin', 'twin'] }), starterPower());
  const maxed = powerOf({ hull: 'bulwark', core: 'tempest', wings: 'warlord', engine: 'scout', weapons: ['venom', 'nova'],
                          levels: { bulwark: 99, tempest: 5, warlord: 5, scout: 5, venom: 5, nova: 5 } });
  assert.ok(maxed > starterPower() * 1.8);
  assert.strictEqual(powerOf({ power: 1 }), null);
  assert.strictEqual(powerOf({ hull: 'frame', core: 'vanguard', wings: 'sparrow', engine: 'ion', weapons: ['venom', 'ionlance'] }), null);
});

const { teamScores, noteSquad } = require('../server/ranked/score.js');
test('scores: own kills add up, shared AI wingmen count once, a bot team scores what humans lose', () => {
  const p = (kills, wing, lost, left) => ({ kills, wing, lost, left });
  assert.deepStrictEqual(teamScores([p(3, 4, 5)], []), { a: 7, b: 5 });
  assert.deepStrictEqual(teamScores([p(3, 4, 0), p(2, 6, 0)], [p(5, 5, 0)]), { a: 10, b: 10 });
  assert.deepStrictEqual(teamScores([p(3, 4, 5, true)], [p(1, 0, 0)]), { a: 0, b: 1 });
  assert.deepStrictEqual(noteSquad({ wing: 3 }, { wing: 2, lost: 4 }), { wing: 3, lost: 4 });
  assert.deepStrictEqual(noteSquad({}, { wing: 1e9, lost: 'x' }), { wing: 200, lost: 0 });
});

test('a pilot nobody can be matched with flies ranked with bots of their own rank, for half RP', () => {
  const c = clock(), sent = [], db = { ace: { rp: 720, peakRp: 720, wins: 3, losses: 0, draws: 0 } }, parts = loadParts();
  const svc = createRankedService({ now: c.now, look: () => ({ build: parts.STARTER_BUILD, skin: { hull: '#112233' } }),
    makeBots: (rank, n, taken) => Array.from({ length: n }, () => parts.botPilot(rank, Math.random, taken)),
    send: (id, m) => sent.push(m), store: { get: id => db[id] ? Object.assign({}, db[id]) : null, set: (id, r) => { db[id] = r; } } });
  svc.joinQueue('ace', 'Ace');
  c.add(74000); assert.strictEqual(svc.tick().started.length, 0);
  c.add(1000); assert.strictEqual(svc.tick().started.length, 1);
  const m = sent.find(x => x.type === 'ranked_match');
  assert.strictEqual(m.teammates.length, 5); assert.strictEqual(m.opponents.length, 5);
  assert.strictEqual(m.teammates[0].name, 'Ace'); assert.strictEqual(m.teammates[0].skin.hull, '#112233');
  const bots = m.teammates.slice(1).concat(m.opponents);
  assert.strictEqual(new Set(bots.map(b => b.name)).size, 9);
  bots.forEach(b => { assert.ok(b.isBot); assert.ok(Math.abs(b.tier - 7) <= 1, 'tier ' + b.tier); assert.ok(powerOf(b.build) > 0); });
  c.add(COUNTDOWN_MS + 30000);
  svc.report('ace', 6, { wing: 5, lost: 8 });
  assert.deepStrictEqual([sent.at(-1).ours, sent.at(-1).theirs], [11, 8]);
  c.add(MATCH_MS + GRACE_MS);
  const res = svc.tick().finished[0][0];
  assert.strictEqual(res.result, 'win'); assert.strictEqual(res.delta, 13); assert.ok(res.vsBots);
});

test('bot ships: legal builds, stronger with rank, and the newcomer estimate matches', () => {
  const parts = loadParts();
  const mean = t => { let s = 0; for (let i = 0; i < 200; i++) { const p = powerOf(parts.botBuild(t)); assert.ok(p > 0); s += p; } return s / 200; };
  const m = [0, 7, 14].map(mean);
  assert.ok(m[0] < m[1] * 0.9 && m[1] < m[2] * 0.9, m.join(' '));
  assert.strictEqual(parts.rankForPower(powerOf(parts.STARTER_BUILD)), 0);
  assert.ok(parts.rankForPower(m[2]) >= 12);
});
