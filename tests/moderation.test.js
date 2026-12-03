'use strict';
// node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const { createModerator, classify, MIN, HOUR, DAY } = require('../server/moderation.js');

function clock(start) { let t = start || Date.UTC(2026, 11, 1, 12); return { now: () => t, add: ms => { t += ms; } }; }

// ── Classification: must NOT punish ordinary gaming chat ──────────────────────
test('normal and trash-talk chat is clean or merely mild', () => {
  const ok = [
    'gg', 'gg ez', "i'm gonna destroy you", "i'll kill you next round", 'nice shot!', 'you got me lol',
    'that boss is so hard', 'this map is trash', 'shit, missed', 'damn that was close', 'u r a legend',
    'skyscraper level was cool', 'spicy plasma build', 'contra vibes', 'who has the railgun?',
    'I know where the enemy is, find them', 'hunt the last one down', 'kill the tank first',
    'gg 5v5 was fun', 'r u ready', 'come for the boss fight', 'there is a chink in the boss armor',
  ];
  for (const m of ok) {
    const c = classify(m, ['ace']);
    assert.ok(c.level === 'clean' || c.level === 'mild', `"${m}" was ${c.level} (${c.reasons})`);
  }
});

test('insults aimed at a player are toxic, not severe', () => {
  for (const m of ['you are an idiot', 'ur trash', 'your so stupid', 'fuck you', 'ace is a loser', '@ace you clown'])
    assert.strictEqual(classify(m, ['ace']).level, 'toxic', m);
});

test('slurs, self-harm bait and real-world threats are severe, through evasion', () => {
  const bad = [
    'kys', 'k.y.s', 'k y s', 'KYS NOW', 'go kill yourself', 'just kill urself', 'k1ll y0urself',
    'f4ggot', 'n i g g e r', 'stupid nigga', 'fagg0t',
    'i will find where you live', 'gonna hurt you irl', "i'll dox you",
  ];
  for (const m of bad) assert.strictEqual(classify(m).level, 'severe', m);
});

test('targets are detected from names and @mentions', () => {
  assert.deepStrictEqual(classify('@Space_Ace you are trash', ['space_ace', 'bob']).targets, ['space_ace']);
  assert.deepStrictEqual(classify('nice one bob', ['space_ace', 'bob']).targets, ['bob']);
});

// ── Penalty ladder ────────────────────────────────────────────────────────────
test('toxic chat escalates: two warnings-in-chat, then an offense on the third insult', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  assert.strictEqual(mod.checkChat('bob', 'you are an idiot').penalty, null);
  assert.strictEqual(mod.checkChat('bob', 'ur trash').penalty, null);
  const r = mod.checkChat('bob', 'what a loser you are');
  assert.strictEqual(r.penalty.action, 'warning');
  assert.strictEqual(r.allow, true); // mild/toxic messages still go through, masked
});

test('repeat offenders climb: warning -> mute -> 24h -> 7d, and are flagged for review', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  const actions = [];
  for (let i = 0; i < 5; i++) { actions.push(mod.punish('bob', 'spam', 1, {}).action); c.add(HOUR); }
  assert.deepStrictEqual(actions, ['warning', 'mute', 'suspend', 'suspend', 'suspend']);
  assert.ok(mod.detail('bob').offenses.slice(-1)[0].reviewFlag);
});

test('a first slur skips straight to a 24h suspension that blocks login', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  const r = mod.checkChat('bob', 'f a g');
  assert.strictEqual(r.allow, false);
  assert.strictEqual(r.penalty.action, 'suspend');
  assert.strictEqual(r.penalty.until - c.now(), DAY);
  assert.strictEqual(mod.canLogin('bob').ok, false);
  c.add(DAY + MIN);
  assert.strictEqual(mod.canLogin('bob').ok, true);
});

test('muted players cannot chat until the mute ends', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  mod.punish('bob', 'spam', 1, {});                 // warning
  assert.strictEqual(mod.punish('bob', 'spam', 1, {}).action, 'mute');
  assert.strictEqual(mod.checkChat('bob', 'hello').allow, false);
  c.add(11 * MIN);
  assert.strictEqual(mod.checkChat('bob', 'hello').allow, true);
});

test('offenses older than 30 days stop counting', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  mod.punish('bob', 'spam', 1, {});
  c.add(31 * DAY);
  assert.strictEqual(mod.punish('bob', 'spam', 1, {}).action, 'warning');
});

test('admin lift and ban', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  mod.punish('bob', 'slur', 3, {});
  assert.strictEqual(mod.canLogin('bob').ok, false);
  mod.lift('bob');
  assert.strictEqual(mod.canLogin('bob').ok, true);
  mod.ban('bob', 'repeat harassment');
  assert.match(mod.canLogin('bob').reason, /permanently banned: repeat harassment/);
});

// ── Spam ──────────────────────────────────────────────────────────────────────
test('flooding and repeated messages are blocked; only one offense per burst', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  const words = ['alpha', 'bravo', 'charlie', 'delta', 'echo'];
  for (const w of words) { assert.strictEqual(mod.checkChat('bob', 'go ' + w).allow, true); c.add(500); }
  const r = mod.checkChat('bob', 'one more');
  assert.strictEqual(r.allow, false);
  assert.strictEqual(r.penalty.category, 'spam');
  assert.strictEqual(mod.checkChat('bob', 'and another').penalty, null);
});

// ── Revenge arc / targeted harassment ─────────────────────────────────────────
test('one hostile message at a player is not harassment; a sustained pattern is', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  const users = ['bob', 'ace'];
  assert.strictEqual(mod.checkChat('bob', 'ace you idiot', users).penalty, null);
  c.add(15 * MIN);
  assert.strictEqual(mod.checkChat('bob', 'ace is trash', users).penalty, null);
  c.add(15 * MIN);
  mod.checkChat('bob', 'ace you loser', users);       // 3 toxic -> spread out so no toxic-chat offense yet
  c.add(15 * MIN);
  const r = mod.checkChat('bob', 'ace still garbage', users);
  assert.ok(r.penalty, 'expected a harassment penalty');
  assert.match(r.penalty.category, /targeted harassment of ace/);
  assert.strictEqual(r.allow, false);
});

test('a grudge carried over days and following the target after they join is a revenge arc', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  const users = ['bob', 'ace'];
  mod.checkChat('bob', 'ace you idiot', users);
  c.add(20 * HOUR);                                   // next day, ace logs back in
  mod.noteJoin('ace'); c.add(MIN);
  mod.checkChat('bob', 'ace is back, trash', users);
  c.add(3 * HOUR); mod.noteJoin('ace'); c.add(MIN);
  const r = mod.checkChat('bob', 'ace you clown', users);
  assert.ok(r.penalty, 'expected a revenge-arc penalty');
  assert.match(r.penalty.category, /revenge arc/);
  assert.strictEqual(r.penalty.action, 'suspend');
  assert.ok(r.penalty.log.evidence.daysActive >= 2);
});

test('grudges fade: the same two insults a week apart do not add up', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  for (let i = 0; i < 4; i++) {
    assert.strictEqual(mod.checkChat('bob', 'ace you idiot', ['ace']).penalty, null, 'round ' + i);
    c.add(7 * DAY);
  }
});

test('grudge state survives a server restart', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  mod.checkChat('bob', 'ace you idiot', ['ace']);
  const saved = JSON.parse(JSON.stringify(mod.toJSON()));
  const mod2 = createModerator({ now: c.now });
  mod2.load(saved);
  assert.ok(mod2.state.grudges['bob>ace'].score > 0);
});

// ── 5v5 cheat checks ──────────────────────────────────────────────────────────
test('plausible match reports pass', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  const match = { startedAt: c.now(), lastKills: 0 };
  for (let s = 0; s <= 120; s += 2) {
    c.add(2000);
    assert.strictEqual(mod.checkMatchReport('bob', { kills: Math.floor(s / 4), hp: 300 }, match), null);
  }
});

test('impossible kill rates, rewinding counters and junk values are flagged as cheating', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  const m1 = { startedAt: c.now(), lastKills: 0 };
  c.add(10000);
  assert.strictEqual(mod.checkMatchReport('a', { kills: 40, hp: 300 }, m1).category, 'impossible kill rate');
  const m2 = { startedAt: c.now(), lastKills: 9 };
  assert.strictEqual(mod.checkMatchReport('b', { kills: 3, hp: 300 }, m2).category, 'tampered match report');
  for (const bad of [{ kills: 1.5, hp: 1 }, { kills: 2, hp: 99999 }, { kills: '9', hp: 10 }, { kills: 2, hp: NaN }])
    assert.strictEqual(mod.checkMatchReport('c', bad, { startedAt: c.now(), lastKills: 0 }).severity, 3);
});

test('message floods and junk traffic are detected', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  const conn = {};
  let pen = null;
  for (let i = 0; i < 60; i++) pen = mod.checkTraffic('bob', conn, 'ok') || pen;
  assert.strictEqual(pen.category, 'message flooding');
  assert.ok(mod.shouldDrop(conn));
  const conn2 = {};
  pen = null;
  for (let i = 0; i < 20; i++) { c.add(1000); pen = mod.checkTraffic('eve', conn2, 'bad') || pen; }
  assert.strictEqual(pen.category, 'protocol tampering');
});

test('two pilots who just opened chat together are not "following" each other', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  mod.noteJoin('ace'); mod.noteJoin('bob');
  assert.strictEqual(mod.checkChat('bob', 'ace you idiot', ['ace']).penalty, null);
  c.add(60000);
  assert.strictEqual(mod.checkChat('bob', 'ace is trash', ['ace']).penalty, null);
});

test('one message never stacks two penalties', () => {
  const c = clock(), mod = createModerator({ now: c.now });
  for (const m of ['ace you idiot', 'ace is trash']) { mod.checkChat('bob', m, ['ace']); c.add(20 * MIN); }
  const r = mod.checkChat('bob', 'kys ace', ['ace']);
  assert.strictEqual(mod.detail('bob').offenses.length, 1);
  assert.strictEqual(r.penalty.category, 'self-harm encouragement');
});
