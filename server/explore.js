'use strict';
const { cleanBuild, cleanSkin } = require('./skin.js');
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
// Legions: every pilot belongs to one of LEGIONS teams for good (the account
// record holds it; the server passes it in). Legion-mates can't hurt each other
// and share puzzle rewards.
//
// PvP: exploration is peaceful. A pilot who declares PvP can shoot, and be shot
// by, other declared pilots from other legions, but only once at least PVP_MIN
// pilots in the lobby have declared (the lobby's "war" is live). Clients fill the
// empty lobby slots with AI pilots while the war is on. Standing down takes effect
// PVP_OFF_MS after the request, and never within PVP_COMBAT_MS of a fight.
// Hits are reported by the shooter and checked here (both declared, same
// lobby, in range, damage capped per second); the victim reports its death.
//
// Puzzles: each lobby keeps PZ_ACTIVE puzzles out in the system. The first
// pilot to solve one claims it (they must be at it); it vanishes for everyone,
// the solver and legion-mates within PZ_SHARE_R are paid, and another spawns
// somewhere else a little later.
//
// I/O is injected (now, rand, member.out) so this is unit-testable.

const SNAP_HZ = 8;
const LOBBY_MAX = 16;
const SYSTEMS = 12;           // the lore cluster (game.js LORE_SYS)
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
const LEGIONS = 3;
const PVP_MIN = 4;                // declared pilots a lobby needs before anyone can fight
const PVP_OFF_MS = 10000;         // standing down takes this long...
const PVP_COMBAT_MS = 15000;      // ...and can't finish within this long of a hit
const HIT_RANGE = 1500;           // m: farther than any gun reaches
const HIT_MAX = 400;              // most damage one hit report can carry
const DPS_MAX = 900;              // most damage one shooter can deal per second

// ECLIPSE stuns pilots in PvP. The shooter's client only asks; the server checks the
// shooter really carries ECLIPSE and that the target isn't still stun-immune, so nobody
// can be locked in place shot after shot.
const PLAYER_STUN = 1.5;          // seconds a hit pilot is held
const STUN_IMMUNE = 2.5;          // seconds after a stun ends before the next one can land
function stunFor(build, target, t) {
  if (!build || !Array.isArray(build.weapons) || build.weapons.indexOf('railgun') < 0) return 0;
  if (t < (target.stunFree || 0)) return 0;
  target.stunFree = t + (PLAYER_STUN + STUN_IMMUNE) * 1000;
  return PLAYER_STUN;
}
const KILL_PRIZE = 400;
const KILL_GAP_MS = 5 * 60000;    // the same victim pays a killer once per 5 min
const PZ_ACTIVE = 3;
const PZ_TYPES = ['seq', 'align', 'tune'];
const PZ_SOLVE_R = 520;           // m: the solver must be at the puzzle (the client nudges it clear of rocks)
const PZ_SHARE_R = 900;           // m: legion-mates this close share the reward
const PZ_MIN_MS = 4000;           // a puzzle can't be solved in its first seconds
const PZ_RESPAWN_MS = [15000, 35000];
const PZ_PRIZE = 500;

function finite(a, n) {
  if (!Array.isArray(a) || a.length !== n) return false;
  for (let i = 0; i < n; i++) if (typeof a[i] !== 'number' || !isFinite(a[i])) return false;
  return true;
}
function round(x, k) { const m = Math.pow(10, k); return Math.round(x * m) / m; }
function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }

function createExplore(deps) {
  const now = (deps && deps.now) || Date.now;
  const rand = (deps && deps.rand) || Math.random;
  const blocked = (deps && deps.blocked) || function () { return false; };
  const lobbies = new Map();      // key 'sys:inst' -> { key, sys, members: Map(nid -> m) }
  const members = new Map();      // member id -> m
  const races = new Map();        // race id -> race
  const prizeAt = new Map();      // user -> last prize time
  let seq = 1, raceSeq = 1;

  function peer(m) { return { nid: m.nid, name: m.name, build: m.build, skin: m.skin, legion: m.legion, pvp: pvpOn(m) }; }
  function legionOf(x) { x = x == null ? null : x | 0; return x !== null && x >= 0 && x < LEGIONS ? x : null; }
  function pvpOn(m) { return !!(m.pvp && m.pvp.on); }
  function toLobby(L, msg, except) { L.members.forEach(function (m) { if (m !== except) m.out(msg); }); }

  // member: { id, user, name, sys, build, skin, out(msg) }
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
      if (!c) { c = { key: key, sys: sys, members: new Map(), pz: new Map(), pzNext: now() }; lobbies.set(key, c); }
      if (c.members.size < LOBBY_MAX) L = c;
    }
    const m = { id: member.id, user: user, nid: seq++, name: String(member.name || 'Pilot').slice(0, 16),
                build: cleanBuild(member.build), skin: cleanSkin(member.skin), out: member.out, lobby: L, st: null, docked: true,
                invite: null, chalT: 0, race: null, legion: legionOf(member.legion), pvp: null,
                dps: { t: 0, n: 0 }, kills: new Map() };
    const others = Array.from(L.members.values()).map(peer);
    L.members.set(m.nid, m);
    members.set(m.id, m);
    fillPuzzles(L);
    m.out({ type: 'ex_hello', you: m.nid, sys: sys, peers: others, hz: SNAP_HZ, legion: m.legion, pz: Array.from(L.pz.values()).map(pzPublic) });
    toLobby(L, { type: 'ex_peer', peer: peer(m) }, m);
    L.warKey = null; warCheck(L);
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
    else { toLobby(m.lobby, { type: 'ex_gone', nid: m.nid }); warCheck(m.lobby); }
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

  // A pilot picked their legion while in a system: everyone there sees it at once
  function setLegion(id, legion) {
    const m = members.get(id);
    if (!m) return false;
    m.legion = legionOf(legion);
    toLobby(m.lobby, { type: 'ex_legion', nid: m.nid, legion: m.legion });
    warCheck(m.lobby);
    return true;
  }

  // ── PvP ──
  function warOf(L) {
    let declared = 0; const legions = new Array(LEGIONS).fill(0);
    L.members.forEach(function (o) { if (pvpOn(o)) declared++; if (o.legion !== null) legions[o.legion]++; });
    return { type: 'ex_war', live: declared >= PVP_MIN, declared: declared, need: PVP_MIN, humans: L.members.size, legions: legions };
  }
  // Tell the lobby when the war starts/stops, or its head-count changes
  function warCheck(L) {
    if (!L || !L.members.size) return;
    const w = warOf(L), key = [w.live, w.declared, w.humans].concat(w.legions).join(',');
    if (key === L.warKey) return;
    L.warKey = key; L.war = w.live;
    toLobby(L, w);
  }
  function warLive(m) { return !!(m && m.lobby.war); }
  function setPvp(id, on) {
    const m = members.get(id);
    if (!m) return false;
    const t = now();
    if (on) {
      if (!pvpOn(m)) { m.pvp = { on: true, at: t, lastHit: 0, offAt: 0 }; toLobby(m.lobby, { type: 'ex_pvp', nid: m.nid, on: true }); }
      else m.pvp.offAt = 0;                              // changed their mind: stay declared
      m.out({ type: 'ex_pvp', nid: m.nid, on: true, you: true });
      warCheck(m.lobby);
      return true;
    }
    if (!pvpOn(m)) return false;
    m.pvp.offAt = t + PVP_OFF_MS;
    m.out({ type: 'ex_pvp', nid: m.nid, on: true, you: true, offIn: offDelay(m, t) });
    return true;
  }
  function offDelay(m, t) { return Math.max(0, Math.max(m.pvp.offAt, m.pvp.lastHit + PVP_COMBAT_MS) - t); }
  function standDown(m) { m.pvp = null; toLobby(m.lobby, { type: 'ex_pvp', nid: m.nid, on: false }); m.out({ type: 'ex_pvp', nid: m.nid, on: false, you: true }); warCheck(m.lobby); }

  // shooter reports a hit on pilot `to`
  function hit(id, msg) {
    const m = members.get(id);
    if (!m || !msg) return false;
    const o = m.lobby.members.get(msg.to | 0);
    const dmg = Number(msg.dmg);
    if (!o || o === m || !isFinite(dmg) || dmg <= 0) return false;
    if (!pvpOn(m) || !pvpOn(o) || !warLive(m)) return false;
    if (m.legion !== null && m.legion === o.legion) return false;
    if (!m.st || !o.st || m.docked || o.docked || m.race || o.race) return false;
    if (dist(m.st.p, o.st.p) > HIT_RANGE) return false;
    const t = now();
    if (t - m.dps.t >= 1000) { m.dps.t = t; m.dps.n = 0; }
    const d = Math.min(HIT_MAX, dmg, DPS_MAX - m.dps.n);
    if (d <= 0) return false;
    m.dps.n += d;
    m.pvp.lastHit = o.pvp.lastHit = t;
    o.lastBy = { nid: m.nid, at: t };
    const stun = msg.stun ? stunFor(m.build, o, t) : 0;
    o.out(stun ? { type: 'ex_hurt', from: m.nid, dmg: round(d, 1), stun: stun } : { type: 'ex_hurt', from: m.nid, dmg: round(d, 1) });
    return true;
  }
  // a pilot's ship was destroyed; `by` is who they say did it (checked against the last hit)
  function died(id) {
    const m = members.get(id);
    if (!m) return false;
    const t = now(), lb = m.lastBy;
    const k = lb && t - lb.at < 10000 ? m.lobby.members.get(lb.nid) : null;
    let prize = 0;
    if (k) {
      const last = k.kills.get(m.user) || 0;
      if (t - last >= KILL_GAP_MS) { prize = KILL_PRIZE; k.kills.set(m.user, t); }
      k.out({ type: 'ex_kill_prize', victim: m.name, prize: prize });
    }
    toLobby(m.lobby, { type: 'ex_killfeed', victim: m.name, by: k ? k.name : '' });
    m.lastBy = null;
    if (pvpOn(m)) standDown(m);
    return true;
  }

  // ── Puzzles ──
  function pzPublic(z) { return { id: z.id, type: z.type, seed: z.seed, p: z.p }; }
  function pzPos() {
    const a = rand() * Math.PI * 2, r = 700 + rand() * 1500;
    return [round(Math.cos(a) * r, 1), round((rand() - 0.5) * 500, 1), round(Math.sin(a) * r, 1)];
  }
  let pzSeq = 1;
  function spawnPuzzle(L) {
    const z = { id: pzSeq++, type: PZ_TYPES[Math.floor(rand() * PZ_TYPES.length)], seed: Math.floor(rand() * 2147483647), p: pzPos(), at: now() };
    L.pz.set(z.id, z);
    return z;
  }
  function fillPuzzles(L) { while (L.pz.size < PZ_ACTIVE) spawnPuzzle(L); }
  function solve(id, pzId) {
    const m = members.get(id);
    if (!m) return false;
    const L = m.lobby, z = L.pz.get(pzId | 0), t = now();
    if (!z) { m.out({ type: 'pz_gone', id: pzId | 0, by: 0, name: '' }); return false; }
    if (!m.st || m.docked || dist(m.st.p, z.p) > PZ_SOLVE_R || t - z.at < PZ_MIN_MS) return false;
    L.pz.delete(z.id);
    toLobby(L, { type: 'pz_gone', id: z.id, by: m.nid, name: m.name });
    L.members.forEach(function (o) {
      const near = o.st && !o.docked && dist(o.st.p, z.p) <= PZ_SHARE_R;
      if (o === m || (near && m.legion !== null && o.legion === m.legion)) o.out({ type: 'pz_reward', id: z.id, chips: PZ_PRIZE, solver: m.name, you: o === m });
    });
    L.pzNext = Math.max(L.pzNext, t + PZ_RESPAWN_MS[0] + rand() * (PZ_RESPAWN_MS[1] - PZ_RESPAWN_MS[0]));
    return true;
  }

  function tick() {
    const t = now();
    members.forEach(function (m) { if (pvpOn(m) && m.pvp.offAt && offDelay(m, t) <= 0) standDown(m); });
    lobbies.forEach(function (L) {
      if (L.pz.size < PZ_ACTIVE && t >= L.pzNext) {
        const z = spawnPuzzle(L);
        L.pzNext = t + PZ_RESPAWN_MS[0] / 3;
        toLobby(L, { type: 'pz_spawn', pz: pzPublic(z) });
      }
    });
    races.forEach(function (r) { if (t - r.startAt > RACE_MAX_MS) finish(r, null, 'timeout'); });
    members.forEach(function (m) { if (m.invite && t - m.invite.at > INVITE_MS) m.invite = null; });
    lobbies.forEach(function (L) {
      if (L.members.size < 2) return;
      const s = [];
      L.members.forEach(function (m) { if (m.st) s.push([m.nid].concat(m.st.p, m.st.q, m.st.v)); });
      toLobby(L, { type: 'ex_snap', t: t, s: s });
    });
  }

  return { join, leave, state, challenge, answer, ring, quit, tick, setPvp, setLegion, hit, died, solve,
           war: function (sys, inst) { const L = lobbies.get(sys + ':' + (inst || 0)); return L ? warOf(L) : null; },
           puzzles: function (sys, inst) { const L = lobbies.get(sys + ':' + (inst || 0)); return L ? Array.from(L.pz.values()).map(pzPublic) : []; },
           has: function (id) { return members.has(id); },
           lobbySize: function (sys, inst) { const L = lobbies.get(sys + ':' + (inst || 0)); return L ? L.members.size : 0; } };
}

module.exports = { PLAYER_STUN, STUN_IMMUNE, createExplore, SNAP_HZ, LOBBY_MAX, RINGS, RING_R, PRIZE, PRIZE_GAP_MS, COUNTDOWN_MS, CHALLENGE_RANGE,
  LEGIONS, PVP_MIN, PVP_OFF_MS, PVP_COMBAT_MS, KILL_PRIZE, PZ_ACTIVE, PZ_PRIZE, PZ_SOLVE_R, PZ_SHARE_R, PZ_MIN_MS };
