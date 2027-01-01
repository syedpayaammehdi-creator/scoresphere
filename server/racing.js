'use strict';
const { cleanBuild, cleanSkin } = require('./skin.js');
const Race = require('../js/race.js');
// Online races (the Race mode, js/race.js).
//
// Pilots who pick ONLINE wait in one lobby. It launches OPEN_MS after the first
// one arrives, sooner once there's company, at once when the grid is full. The
// server picks the circuit and a seed; every client fills the empty grid slots
// with AI rivals worked out from that seed, so they match without being sent.
//
// Clients report each gate; the server checks order, place and speed, keeps the
// clock and tells everyone who crossed the line and when. I/O is injected.

const MAX = Race.GRID;
const OPEN_MS = 20000, PAIR_MS = 10000, FULL_MS = 3000;
const START_MS = 9000;              // time to build the planet, then the lights
const RACE_MS = 8 * 60000;
const MAX_SPEED = 160;              // m/s, faster than any ship
const SLACK = 45;                   // a reported position may lag by this much (m)
const POS_LIMIT = 2000;

function num3(a, n) { return Array.isArray(a) && a.length === n && a.every(function (x) { return typeof x === 'number' && isFinite(x); }); }
function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
function rd(x, k) { const m = Math.pow(10, k); return Math.round(x * m) / m; }

function createRacing(deps) {
  const now = (deps && deps.now) || Date.now, rand = (deps && deps.rand) || Math.random;
  const members = new Map();        // id -> member
  const races = new Set();
  let lobby = [], launchAt = 0, seq = 1;

  function tellLobby() {
    const names = lobby.map(function (m) { return m.name; });
    lobby.forEach(function (m, i) { m.out({ type: 'rc_lobby', names: names, you: i, max: MAX, startIn: Math.max(0, launchAt - now()) }); });
  }
  function join(x) {
    leave(x.id);
    const user = String(x.user || x.id);
    // one seat per account: a second tab or a reconnect takes the old one's place
    members.forEach(function (o) { if (o.user === user) leave(o.id); });
    const m = { id: x.id, user: user, name: String(x.name || 'Pilot').slice(0, 16), build: cleanBuild(x.build), skin: cleanSkin(x.skin), out: x.out,
                race: null, slot: -1, st: null, n: 0, at: 0, p: null, done: 0 };
    members.set(m.id, m);
    if (!lobby.length) launchAt = now() + OPEN_MS;
    lobby.push(m);
    if (lobby.length >= 2) launchAt = Math.min(launchAt, now() + PAIR_MS);
    if (lobby.length >= MAX) launchAt = Math.min(launchAt, now() + FULL_MS);
    tellLobby();
    return true;
  }
  function leave(id) {
    const m = members.get(id); if (!m) return;
    members.delete(id);
    if (m.race) {
      const r = m.race; r.list = r.list.filter(function (o) { return o !== m; });
      r.list.forEach(function (o) { o.out({ type: 'rc_gone', slot: m.slot }); });
      if (!r.list.length) races.delete(r);
    } else { lobby = lobby.filter(function (o) { return o !== m; }); if (lobby.length) tellLobby(); }
  }
  function launch() {
    const list = lobby.slice(0, MAX); lobby = lobby.slice(MAX);
    if (lobby.length) launchAt = now() + OPEN_MS;
    const ti = Math.floor(rand() * Race.TRACKS.length), slots = [0, 1, 2, 3, 4, 5].slice(0, MAX);
    for (let i = slots.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)), t = slots[i]; slots[i] = slots[j]; slots[j] = t; }
    const gates = Race.TRACKS[ti].gates;
    const r = { id: seq++, list: list, gates: gates, last: gates.length * Race.LAPS, startAt: now() + START_MS };
    list.forEach(function (m, i) { m.race = r; m.slot = slots[i]; m.n = 0; m.at = r.startAt; m.p = null; m.st = null; m.done = 0; });
    const grid = list.map(function (m) { return { slot: m.slot, name: m.name, build: m.build, skin: m.skin }; });
    const seed = Math.floor(rand() * 1e9);
    races.add(r);
    list.forEach(function (m) { m.out({ type: 'rc_start', rid: r.id, track: ti, seed: seed, slot: m.slot, grid: grid, startIn: START_MS }); });
    if (lobby.length) tellLobby();
  }
  function state(id, msg) {
    const m = members.get(id);
    if (!m || !m.race || !num3(msg.p, 3) || !num3(msg.q, 4) || !num3(msg.v, 3)) return false;
    if (msg.p.some(function (x) { return Math.abs(x) > POS_LIMIT; })) return false;
    const l = Math.hypot(msg.q[0], msg.q[1], msg.q[2], msg.q[3]) || 1;
    m.st = [m.slot].concat(msg.p.map(function (x) { return rd(x, 1); }), msg.q.map(function (x) { return rd(x / l, 4); }), msg.v.map(function (x) { return rd(Math.max(-300, Math.min(300, x)), 1); }));
    return true;
  }
  // Flew through gate n of the whole race (0 = the start line)
  function gate(id, rid, n) {
    const m = members.get(id), r = m && m.race, t = now();
    if (!r || r.id !== (rid | 0) || m.done || (n | 0) !== m.n || t < r.startAt - 250 || !m.st) return false;
    const g = r.gates[m.n % r.gates.length], here = m.st.slice(1, 4);
    if (dist(here, g) > Race.GATE_R + SLACK) return false;
    if (m.p && dist(m.p, g) > MAX_SPEED * Math.max(0.05, (t - m.at) / 1000) + SLACK) return false;
    m.p = g; m.at = t; m.n++;
    r.list.forEach(function (o) { if (o !== m) o.out({ type: 'rc_prog', slot: m.slot, n: m.n }); });
    if (m.n > r.last) {
      m.done = Math.max(1, t - r.startAt);
      r.list.forEach(function (o) { o.out({ type: 'rc_fin', slot: m.slot, ms: m.done }); });
    }
    return true;
  }
  function tick() {
    const t = now();
    if (lobby.length && t >= launchAt) launch();
    races.forEach(function (r) {
      if (t - r.startAt > RACE_MS) { r.list.slice().forEach(function (m) { m.out({ type: 'rc_over' }); leave(m.id); }); races.delete(r); return; }
      if (r.list.length < 2) return;
      const s = []; r.list.forEach(function (m) { if (m.st) s.push(m.st); });
      r.list.forEach(function (m) { m.out({ type: 'rc_snap', t: t, s: s.filter(function (x) { return x[0] !== m.slot; }) }); });
    });
  }
  return { join: join, leave: leave, state: state, gate: gate, tick: tick, _count: function () { return { lobby: lobby.length, races: races.size, members: members.size }; } };
}
module.exports = { createRacing, OPEN_MS, PAIR_MS, FULL_MS, START_MS, MAX };
