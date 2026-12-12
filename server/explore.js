'use strict';
// Exploration lobbies and pilot-vs-pilot races.
//
// Everyone explores the same cluster. Each star system is a lobby (split into
// instances of LOBBY_MAX). Members send their ship state a few times a second;
// the server sends each lobby a snapshot at SNAP_HZ so pilots see each other.
//
// Races: a pilot challenges someone in the same lobby. On accept the server
// lays out a ring course (it owns the ring positions, so it can check them),
// puts both on a start grid and counts down. Clients report each ring they fly
// through; the server checks order, position and speed. First through the
// last ring wins a small prize paid by the game (at most once per PRIZE_GAP).
// Nobody can lose anything.
//
// I/O is injected (now, rand, member.out) so this is unit-testable.

const SNAP_HZ = 8;
const LOBBY_MAX = 16;
const SYSTEMS = 8;
const POS_LIMIT = 20000;
const CHALLENGE_RANGE = 800;      // m between the two pilots to challenge
const INVITE_MS = 20000;
const CHALLENGE_GAP_MS = 4000;
const COUNTDOWN_MS = 4000;
const RACE_MAX_MS = 4 * 60000;
const RINGS = 8;
const RING_R = 14;                // ring radius (m)
const RING_SLACK = 45;            // reported position may lag the crossing by this much
const RACE_MAX_SPEED = 160;       // m/s: afterburner on the fastest build is ~90
const PRIZE = 300;
const PRIZE_GAP_MS = 3 * 60000;

function finite(a, n) {
  if (!Array.isArray(a) || a.length !== n) return false;
  for (let i = 0; i < n; i++) if (typeof a[i] !== 'number' || !isFinite(a[i])) return false;
  return true;
}
function round(x, k) { const m = Math.pow(10, k); return Math.round(x * m) / m; }
function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
function cleanBuild(b) {
  if (!b || typeof b !== 'object') return null;
  const id = function (s) { return typeof s === 'string' && /^[a-z0-9_-]{1,20}$/.test(s) ? s : null; };
  const w = Array.isArray(b.weapons) ? b.weapons.slice(0, 2).map(id) : [];
  return { hull: id(b.hull), core: id(b.core), wings: id(b.wings), engine: id(b.engine), weapons: w };
}

function createExplore(deps) {
  const now = (deps && deps.now) || Date.now;
  const rand = (deps && deps.rand) || Math.random;
  const blocked = (deps && deps.blocked) || function () { return false; };
  const lobbies = new Map();      // key 'sys:inst' -> { key, sys, members: Map(nid -> m) }
  const members = new Map();      // member id -> m
  const races = new Map();        // race id -> race
  const prizeAt = new Map();      // user -> last prize time
  let seq = 1, raceSeq = 1;

  function peer(m) { return { nid: m.nid, name: m.name, build: m.build }; }
  function toLobby(L, msg, except) { L.members.forEach(function (m) { if (m !== except) m.out(msg); }); }

  // member: { id, user, name, sys, build, out(msg) }
  function join(member) {
    const sys = member.sys | 0;
    if (sys < 0 || sys >= SYSTEMS) return false;
    leave(member.id);
    // One ship per account: a reconnect replaces the old socket's ship at once
    // instead of leaving a ghost until the dead socket is noticed
    const user = String(member.user || member.id);
    members.forEach(function (o) { if (o.user === user) leave(o.id); });
    let L = null;
    for (let i = 0; !L; i++) {
      const key = sys + ':' + i;
      let c = lobbies.get(key);
      if (!c) { c = { key: key, sys: sys, members: new Map() }; lobbies.set(key, c); }
      if (c.members.size < LOBBY_MAX) L = c;
    }
    const m = { id: member.id, user: user, nid: seq++, name: String(member.name || 'Pilot').slice(0, 16),
                build: cleanBuild(member.build), out: member.out, lobby: L, st: null, docked: true,
                invite: null, chalT: 0, race: null };
    const others = Array.from(L.members.values()).map(peer);
    L.members.set(m.nid, m);
    members.set(m.id, m);
    m.out({ type: 'ex_hello', you: m.nid, sys: sys, peers: others, hz: SNAP_HZ });
    toLobby(L, { type: 'ex_peer', peer: peer(m) }, m);
    return m.nid;
  }

  function leave(id) {
    const m = members.get(id);
    if (!m) return;
    quit(id, 'left');
    members.delete(id);
    // Drop any invites aimed at this pilot or sent by them
    m.lobby.members.forEach(function (o) { if (o.invite && o.invite.to === m.nid) o.invite = null; });
    m.lobby.members.delete(m.nid);
    if (!m.lobby.members.size) lobbies.delete(m.lobby.key);
    else toLobby(m.lobby, { type: 'ex_gone', nid: m.nid });
  }

  // msg: { p:[x,y,z], q:[x,y,z,w], v:[x,y,z], d: docked }
  function state(id, msg) {
    const m = members.get(id);
    if (!m || !msg) return false;
    if (msg.d) { m.docked = true; m.st = null; quit(id, 'docked'); return true; }
    if (!finite(msg.p, 3) || !finite(msg.q, 4) || !finite(msg.v, 3)) return false;
    if (msg.p.some(function (x) { return Math.abs(x) > POS_LIMIT; })) return false;
    const ql = Math.hypot(msg.q[0], msg.q[1], msg.q[2], msg.q[3]) || 1;
    m.docked = false;
    m.st = { p: msg.p.map(function (x) { return round(x, 1); }), q: msg.q.map(function (x) { return round(x / ql, 4); }),
             v: msg.v.map(function (x) { return round(Math.max(-3000, Math.min(3000, x)), 1); }), at: now() };
    return true;
  }

  function sameLobby(a, b) { return a && b && a.lobby === b.lobby; }
  function err(m, text) { m.out({ type: 'race_error', text: text }); }

  // Challenge another pilot (by lobby id) to a race
  function challenge(id, to) {
    const m = members.get(id);
    if (!m) return false;
    const t = now();
    const o = m.lobby.members.get(to | 0);
    if (!o || o === m) { err(m, 'That pilot has left the system.'); return false; }
    if (t - m.chalT < CHALLENGE_GAP_MS) { err(m, 'Wait a moment before challenging again.'); return false; }
    if (blocked(m.user, o.user)) { err(m, "You can't challenge that pilot."); return false; }
    if (m.race) { err(m, 'You are already racing.'); return false; }
    if (o.race) { err(m, o.name + ' is already racing.'); return false; }
    if (!m.st || !o.st || m.docked || o.docked) { err(m, o.name + ' is docked.'); return false; }
    if (dist(m.st.p, o.st.p) > CHALLENGE_RANGE) { err(m, 'Fly closer to ' + o.name + ' to challenge them.'); return false; }
    m.chalT = t;
    m.invite = { to: o.nid, at: t };
    o.out({ type: 'race_invite', from: m.nid, name: m.name, ttl: INVITE_MS });
    m.out({ type: 'race_sent', to: o.nid, name: o.name, ttl: INVITE_MS });
    return true;
  }

  function answer(id, from, yes) {
    const o = members.get(id);
    if (!o) return false;
    const m = o.lobby.members.get(from | 0);
    if (!m || !m.invite || m.invite.to !== o.nid || now() - m.invite.at > INVITE_MS) { err(o, 'That challenge has expired.'); return false; }
    m.invite = null;
    if (!yes) { m.out({ type: 'race_declined', name: o.name }); return false; }
    if (m.race || o.race) { err(o, 'Race unavailable.'); return false; }
    if (!m.st || !o.st || m.docked || o.docked) { err(o, m.name + ' docked.'); err(m, 'The race was called off: someone docked.'); return false; }
    return start(m, o);
  }

  // Course: a winding line of rings from the midpoint of the two pilots,
  // heading away from the system centre's clutter is not guaranteed, so it
  // stays inside the system and gently curves; the last ring is the finish.
  function course(origin) {
    let yaw = rand() * Math.PI * 2, pitch = 0;
    // Prefer heading back toward the middle of the system when far out
    const r = Math.hypot(origin[0], origin[2]);
    if (r > 1200) yaw = Math.atan2(-origin[2], -origin[0]) + (rand() - 0.5) * 0.8;
    const pts = [];
    let p = origin.slice();
    for (let i = 0; i < RINGS; i++) {
      yaw += (rand() - 0.5) * 1.1;
      pitch = Math.max(-0.35, Math.min(0.35, pitch + (rand() - 0.5) * 0.5));
      const gap = i === 0 ? 110 : 190 + rand() * 90;
      p = [p[0] + Math.cos(yaw) * Math.cos(pitch) * gap, p[1] + Math.sin(pitch) * gap, p[2] + Math.sin(yaw) * Math.cos(pitch) * gap];
      // Keep within the system
      const h = Math.hypot(p[0], p[2]);
      if (h > 2300) { p[0] *= 2300 / h; p[2] *= 2300 / h; yaw += Math.PI * 0.4; }
      p[1] = Math.max(-500, Math.min(500, p[1]));
      pts.push(p.map(function (x) { return round(x, 1); }));
    }
    return pts;
  }

  function start(a, b) {
    const o = [(a.st.p[0] + b.st.p[0]) / 2, (a.st.p[1] + b.st.p[1]) / 2, (a.st.p[2] + b.st.p[2]) / 2];
    const rings = course(o);
    // Start grid: side by side, facing the first ring
    const f = [rings[0][0] - o[0], rings[0][1] - o[1], rings[0][2] - o[2]], fl = Math.hypot(f[0], f[1], f[2]) || 1;
    const side = [-f[2] / fl, 0, f[0] / fl], sl = Math.hypot(side[0], side[2]) || 1;
    const grid = [-1, 1].map(function (s) { return [o[0] + side[0] / sl * 14 * s, o[1], o[2] + side[2] / sl * 14 * s].map(function (x) { return round(x, 1); }); });
    const t = now();
    const race = { id: raceSeq++, a: a, b: b, rings: rings, startAt: t + COUNTDOWN_MS, prog: new Map(), done: false };
    [a, b].forEach(function (m, i) {
      m.race = race;
      race.prog.set(m.nid, { n: 0, at: race.startAt, p: grid[i] });
      const rival = i ? a : b;
      m.out({ type: 'race_start', rid: race.id, rings: rings, ringR: RING_R, grid: grid[i], look: rings[0],
              rival: { nid: rival.nid, name: rival.name }, startIn: COUNTDOWN_MS, maxMs: RACE_MAX_MS });
    });
    races.set(race.id, race);
    return race.id;
  }

  // A pilot flew through ring n (0-based). Returns true when accepted.
  function ring(id, rid, n) {
    const m = members.get(id);
    const race = m && m.race;
    if (!race || race.id !== (rid | 0) || race.done) return false;
    const pr = race.prog.get(m.nid), t = now();
    if ((n | 0) !== pr.n || t < race.startAt) return false;
    const rp = race.rings[pr.n];
    // Must actually be at the ring, and can't have got there faster than any ship flies
    if (!m.st || dist(m.st.p, rp) > RING_R + RING_SLACK) return false;
    const secs = Math.max(0.05, (t - pr.at) / 1000);
    if (dist(pr.p, rp) > RACE_MAX_SPEED * secs + RING_SLACK) return false;
    pr.n++; pr.at = t; pr.p = rp;
    const rival = race.a === m ? race.b : race.a;
    rival.out({ type: 'race_prog', rid: race.id, nid: m.nid, n: pr.n });
    if (pr.n >= race.rings.length) finish(race, m, 'finish');
    return true;
  }

  function finish(race, winner, why) {
    if (race.done) return;
    race.done = true;
    races.delete(race.id);
    const t = now();
    let prize = 0;
    if (winner && why === 'finish') {
      const last = prizeAt.get(winner.user) || 0;
      if (t - last >= PRIZE_GAP_MS) { prize = PRIZE; prizeAt.set(winner.user, t); }
    }
    const ms = Math.max(0, t - race.startAt);
    [race.a, race.b].forEach(function (m) {
      if (m.race === race) m.race = null;
      if (!members.has(m.id)) return;
      m.out({ type: 'race_end', rid: race.id, winner: winner ? winner.nid : 0, name: winner ? winner.name : '',
              why: why, ms: ms, prize: winner === m ? prize : 0 });
    });
  }

  // Quit (or leave the system / dock / disconnect): the rival wins without a prize
  function quit(id, why) {
    const m = members.get(id);
    const race = m && m.race;
    if (!race) return false;
    const rival = race.a === m ? race.b : race.a;
    finish(race, now() >= race.startAt ? rival : null, why || 'quit');
    return true;
  }

  function tick() {
    const t = now();
    races.forEach(function (r) { if (t - r.startAt > RACE_MAX_MS) finish(r, null, 'timeout'); });
    members.forEach(function (m) { if (m.invite && t - m.invite.at > INVITE_MS) m.invite = null; });
    lobbies.forEach(function (L) {
      if (L.members.size < 2) return;
      const s = [];
      L.members.forEach(function (m) { if (m.st) s.push([m.nid].concat(m.st.p, m.st.q, m.st.v)); });
      toLobby(L, { type: 'ex_snap', t: t, s: s });
    });
  }

  return { join, leave, state, challenge, answer, ring, quit, tick,
           has: function (id) { return members.has(id); },
           lobbySize: function (sys, inst) { const L = lobbies.get(sys + ':' + (inst || 0)); return L ? L.members.size : 0; } };
}

module.exports = { createExplore, SNAP_HZ, LOBBY_MAX, RINGS, RING_R, PRIZE, PRIZE_GAP_MS, COUNTDOWN_MS, CHALLENGE_RANGE };
