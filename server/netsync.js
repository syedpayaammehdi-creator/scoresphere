'use strict';
// Real-time ship sync for 5v5 (casual rooms and ranked matches).
//
// Every client is authoritative for its own ship, so local controls have no
// network delay. Clients send their state ~15x/s; the server sanity-checks it
// (finite numbers, inside the arena, no teleporting), keeps the latest per
// player and sends each group a snapshot at SNAP_HZ. Clients draw other ships
// a little in the past, interpolating between snapshots.
//
// Hits are detected by the shooter against those interpolated ships. The
// server caps damage and hit rate and checks the range against its own latest
// positions before passing the hit to the target, who applies it and reports
// its own death (crediting whoever hit it last).
//
// I/O is injected (now, member.out) so this is unit-testable.

const SNAP_HZ = 15;
const MAX_SPEED = 170;          // arena units/s: afterburner on the fastest build is ~90
const TELEPORT_SLACK = 40;      // extra distance allowed between two updates
const POS_LIMIT = 1500;         // |x|,|z| and y must stay inside this box
const MAX_HIT_DMG = 120;
const MAX_HITS_PER_SEC = 25;
const HIT_RANGE = 800;
const KILL_CREDIT_MS = 8000;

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

function finite(a, n) {
  if (!Array.isArray(a) || a.length !== n) return false;
  for (let i = 0; i < n; i++) if (typeof a[i] !== 'number' || !isFinite(a[i])) return false;
  return true;
}
function round(x, k) { const m = Math.pow(10, k); return Math.round(x * m) / m; }
function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }

function createSync(deps) {
  const now = (deps && deps.now) || Date.now;
  const groups = new Map();       // groupId -> { id, members: Map(nid -> member), seq }
  const where = new Map();        // member id -> { group, nid }

  function roster(g) {
    return Array.from(g.members.values()).map(function (m) {
      const r = { nid: m.nid, name: m.name, team: m.team };
      if (m.look) { r.build = m.look.build; r.skin = m.look.skin; }
      return r;
    });
  }
  function toAll(g, msg, except) {
    g.members.forEach(function (m) { if (m !== except) m.out(msg); });
  }
  function find(id) {
    const w = where.get(id);
    if (!w) return null;
    const g = groups.get(w.group);
    const m = g && g.members.get(w.nid);
    return m ? { g: g, m: m } : null;
  }

  // member: { id, name, team: 'a'|'b', look?: { build, skin } (already cleaned), out(msg) }
  function join(groupId, member) {
    leave(member.id);
    let g = groups.get(groupId);
    if (!g) { g = { id: groupId, members: new Map(), seq: 1 }; groups.set(groupId, g); }
    const m = { id: member.id, nid: g.seq++, name: String(member.name || 'Pilot').slice(0, 16), team: member.team === 'b' ? 'b' : 'a', look: member.look || null,
                out: member.out, st: null, hp: 0, mhp: 0, alive: true, hitsT: 0, hits: 0, lastHitBy: null };
    g.members.set(m.nid, m);
    where.set(m.id, { group: groupId, nid: m.nid });
    m.out({ type: 'pvp_hello', you: m.nid, team: m.team, roster: roster(g), hz: SNAP_HZ });
    toAll(g, { type: 'pvp_roster', roster: roster(g) }, m);
    return m.nid;
  }

  function leave(id) {
    const f = find(id);
    where.delete(id);
    if (!f) return;
    f.g.members.delete(f.m.nid);
    if (!f.g.members.size) groups.delete(f.g.id);
    else toAll(f.g, { type: 'pvp_roster', roster: roster(f.g) });
  }

  function endGroup(groupId) {
    const g = groups.get(groupId);
    if (!g) return;
    g.members.forEach(function (m) { where.delete(m.id); });
    groups.delete(groupId);
  }

  // msg: { p:[x,y,z], q:[x,y,z,w], v:[x,y,z], hp, mhp, alive }
  // Returns false when the update is rejected.
  function state(id, msg) {
    const f = find(id);
    if (!f || !msg || !finite(msg.p, 3) || !finite(msg.q, 4) || !finite(msg.v, 3)) return false;
    const p = msg.p, t = now(), m = f.m;
    if (Math.abs(p[0]) > POS_LIMIT || Math.abs(p[2]) > POS_LIMIT || Math.abs(p[1]) > POS_LIMIT) return false;
    const alive = msg.alive !== false;
    // A living ship can't move faster than the fastest build (respawns may jump)
    if (m.st && m.alive && alive) {
      const dt = Math.max(0.05, (t - m.st.at) / 1000);
      if (dist(p, m.st.p) > MAX_SPEED * dt + TELEPORT_SLACK) return false;
    }
    const ql = Math.hypot(msg.q[0], msg.q[1], msg.q[2], msg.q[3]) || 1;
    m.st = { p: p.map(function (x) { return round(x, 2); }), q: msg.q.map(function (x) { return round(x / ql, 4); }),
             v: msg.v.map(function (x) { return round(Math.max(-MAX_SPEED, Math.min(MAX_SPEED, x)), 2); }), at: t };
    m.mhp = Math.max(1, Math.min(2000, +msg.mhp || 1));
    m.hp = Math.max(0, Math.min(m.mhp, +msg.hp || 0));
    if (alive && !m.alive) m.lastHitBy = null;    // respawned: old damage no longer earns the kill
    m.alive = alive;
    return true;
  }

  // msg: { to: nid, dmg }  Returns the damage passed on (0 = rejected).
  function hit(id, msg) {
    const f = find(id);
    if (!f || !msg) return 0;
    const shooter = f.m, target = f.g.members.get(msg.to | 0), t = now();
    if (!target || target === shooter || target.team === shooter.team) return 0;
    if (!shooter.alive || !target.alive || !shooter.st || !target.st) return 0;
    if (t - shooter.hitsT >= 1000) { shooter.hitsT = t; shooter.hits = 0; }
    if (++shooter.hits > MAX_HITS_PER_SEC) return 0;
    if (dist(shooter.st.p, target.st.p) > HIT_RANGE) return 0;
    const dmg = Math.max(0, Math.min(MAX_HIT_DMG, +msg.dmg || 0));
    if (!dmg) return 0;
    target.lastHitBy = { nid: shooter.nid, at: t };
    const stun = msg.stun ? stunFor(shooter.look && shooter.look.build, target, t) : 0;
    target.out(stun ? { type: 'pvp_hurt', from: shooter.nid, dmg: round(dmg, 1), stun: stun } : { type: 'pvp_hurt', from: shooter.nid, dmg: round(dmg, 1) });
    return dmg;
  }

  // The target reports its own death. Returns the killer's member id (or null).
  function died(id) {
    const f = find(id);
    if (!f || !f.m.alive) return null;
    const v = f.m, t = now();
    v.alive = false;
    const lh = v.lastHitBy;
    const killer = lh && t - lh.at <= KILL_CREDIT_MS ? f.g.members.get(lh.nid) : null;
    v.lastHitBy = null;
    toAll(f.g, { type: 'pvp_kill', killer: killer ? killer.nid : 0, victim: v.nid });
    return killer ? killer.id : null;
  }

  // Call SNAP_HZ times a second
  function tick() {
    const t = now();
    groups.forEach(function (g) {
      const s = [];
      g.members.forEach(function (m) {
        if (!m.st) return;
        s.push([m.nid].concat(m.st.p, m.st.q, m.st.v, [Math.round(m.hp), Math.round(m.mhp), m.alive ? 1 : 0]));
      });
      if (s.length) toAll(g, { type: 'pvp_snap', t: t, s: s });
    });
  }

  return { join, leave, endGroup, state, hit, died, tick,
           inGroup: function (id) { return where.has(id); },
           size: function (groupId) { const g = groups.get(groupId); return g ? g.members.size : 0; } };
}

module.exports = { PLAYER_STUN, STUN_IMMUNE, createSync, SNAP_HZ, MAX_SPEED, MAX_HIT_DMG, MAX_HITS_PER_SEC, HIT_RANGE, KILL_CREDIT_MS };
