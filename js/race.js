// Aegis Ops: Race mode. Circuits, the racing line and the AI rivals.
//
// Everything here is pure (no THREE, no clock), so the game, the server and the
// tests share it. A rival's whole race is a function of (circuit, seed, grid
// slot, time), stepped in fixed slices: every player in an online race sees the
// same AI pilots in the same place without the server sending them.
//
// The circuits are made by tools/make-tracks.js, which checks that the racing
// line clears the ground and every rock on that world.
(function (root) {
  'use strict';
  var LAPS = 3, GATE_R = 13, GRID = 6, STEP = 1 / 30;
  // ship speeds are m/s: a stock ship cruises at 28 and boosts to 45
  var LEVELS = [
    { id: 'rookie', name: 'ROOKIE', pace: 25, corner: 0.75, boost: 0.10, pay: 1 },
    { id: 'ace',    name: 'ACE',    pace: 29, corner: 0.86, boost: 0.22, pay: 1.5 },
    { id: 'legend', name: 'LEGEND', pace: 31, corner: 0.92, boost: 0.28, pay: 2.2 }
  ];
  var PRIZES = [400, 240, 140, 60, 40, 20];
  /*<TRACKS>*/
  var TRACKS = [
    { id: "crystal", name: "CRYSTAL RUN", biome: 0, seed: 31698, len: 1132, gates: [[139.4,48.7,-8.7],[115.7,57.4,35.1],[76.5,43.1,115],[-1.4,34.3,159.4],[-54.6,47.8,153.9],[-114.1,46,144.5],[-174.4,65.5,51.9],[-127.6,55.4,-29],[-93.8,71.2,-78.3],[-66.4,46.4,-137.2],[-14.3,43.1,-184.5],[101.5,26.5,-161.1],[180.1,45.3,-136.4],[199.8,43.2,-68.6]] },
    { id: "ribcage", name: "RIBCAGE", biome: 1, seed: 32692, len: 1357, gates: [[163.8,102.5,-6.1],[208.4,83.9,-50.9],[199,41.7,-155.4],[51.1,40.9,-179],[-37.1,70,-189.4],[-109,44,-136.8],[-181.5,54.6,-60.6],[-158.9,79.5,28.7],[-125.3,57,94.7],[-123.7,43.5,166.9],[-58.2,68.8,227.3],[24.3,42.7,209],[61.7,78.2,125.8],[75.2,73.2,54.3]] },
    { id: "freefall", name: "FREEFALL", biome: 2, seed: 33698, len: 1203, gates: [[205.8,53.5,25.2],[137.2,36.6,-75],[109.2,46.5,-144.6],[41.9,59.1,-165.4],[-42.5,44.2,-159.8],[-100.5,76,-75.8],[-152.9,91.9,-45.3],[-223.7,77.8,2.2],[-213,66.2,72.5],[-114.2,55.8,108.4],[-37.8,48.1,157],[31.6,61.4,128.5],[78.6,43.3,98.7],[174.9,42.3,86.3]] },
    { id: "meltdown", name: "MELTDOWN", biome: 3, seed: 34692, len: 1164, gates: [[130.2,31.9,-5.2],[75.6,51.3,48.1],[69,50.4,133.2],[8.3,35.6,194.9],[-64.6,50.2,194.7],[-102.7,60.2,137.3],[-139.4,57,73.1],[-111.4,62.9,-3.5],[-112.5,51.4,-64.4],[-107,66.7,-168.6],[-36.4,49.7,-200.3],[33.5,47.2,-157],[129.5,41.5,-147.8],[168.9,54.1,-72.1]] },
    { id: "monolith", name: "MONOLITH RING", biome: 4, seed: 35696, len: 1179, gates: [[171.8,38.7,3.3],[174.7,45,62.4],[94.6,48.5,153],[27.6,43,161.9],[-66.8,57,169.8],[-117.1,33.2,121.8],[-182,36.1,49.2],[-219,47.5,-26.9],[-175.2,29.1,-96.3],[-117.8,44.7,-158],[-40.1,79.7,-134],[10.1,65.5,-117.9],[115.9,34.1,-115.9],[161.2,51.4,-45.2]] }
  ];
  /*</TRACKS>*/

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ── The racing line: a closed Catmull-Rom curve through the gates ──────────
  // path.at(s, out) gives the point s metres round the lap and the heading there.
  var SUB = 24;
  function cr(a, b, c, d, t) {
    return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  }
  function path(gates) {
    var n = gates.length, P = [], S = [0], i, j, k;
    for (i = 0; i < n; i++) for (j = 0; j < SUB; j++) {
      var g = [gates[(i + n - 1) % n], gates[i], gates[(i + 1) % n], gates[(i + 2) % n]], p = [];
      for (k = 0; k < 3; k++) p.push(cr(g[0][k], g[1][k], g[2][k], g[3][k], j / SUB));
      P.push(p);
    }
    var m = P.length;
    for (i = 0; i < m; i++) { var q = P[(i + 1) % m]; S.push(S[i] + Math.hypot(q[0] - P[i][0], q[1] - P[i][1], q[2] - P[i][2])); }
    var len = S[m];
    function seg(s) {
      s = ((s % len) + len) % len;
      var lo = 0, hi = m;
      while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (S[mid] <= s) lo = mid; else hi = mid; }
      return lo;
    }
    function dir(i, o) { var a = P[(i + m - 1) % m], b = P[(i + 1) % m], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1; o[0] = (b[0] - a[0]) / l; o[1] = (b[1] - a[1]) / l; o[2] = (b[2] - a[2]) / l; }
    var d0 = [0, 0, 0], d1 = [0, 0, 0];
    function at(s, o) {
      s = ((s % len) + len) % len;
      var i = seg(s), a = P[i], b = P[(i + 1) % m], f = (s - S[i]) / ((S[i + 1] - S[i]) || 1);
      dir(i, d0); dir((i + 1) % m, d1);
      for (var k = 0; k < 3; k++) { o.p[k] = a[k] + (b[k] - a[k]) * f; o.d[k] = d0[k] + (d1[k] - d0[k]) * f; }
      var l = Math.hypot(o.d[0], o.d[1], o.d[2]) || 1; o.d[0] /= l; o.d[1] /= l; o.d[2] /= l;
      return o;
    }
    // How hard the line bends around s: radians per metre, signed (+ = left)
    var A = { p: [0, 0, 0], d: [0, 0, 0] }, B = { p: [0, 0, 0], d: [0, 0, 0] };
    function bend(s) {
      at(s - 12, A); at(s + 12, B);
      var c = Math.max(-1, Math.min(1, A.d[0] * B.d[0] + A.d[1] * B.d[1] + A.d[2] * B.d[2]));
      return Math.acos(c) / 24 * (A.d[2] * B.d[0] - A.d[0] * B.d[2] >= 0 ? 1 : -1);
    }
    return { len: len, at: at, bend: bend, n: n, gateS: function (i) { return S[((i % n) + n) % n * SUB]; } };
  }

  // Start grid: two columns, pole position nearest the line. Gate 0 is the line.
  function gridSlot(slot) { return { back: 16 + Math.floor(slot / 2) * 11 + (slot % 2) * 5, side: slot % 2 ? 5.5 : -5.5 }; }

  // ── AI rivals ──────────────────────────────────────────────────────────────
  // k scales how fast they fly, to match the ship a player brings
  function rival(P, seed, slot, level, laps, k) {
    k = k || 1;
    var L = LEVELS[level] || LEVELS[1], rnd = mulberry32((seed + slot * 7919) | 0), g = gridSlot(slot);
    var skill = 0.94 + rnd() * 0.12, lane = (rnd() - 0.5) * 8, hgt = (rnd() - 0.5) * 5, w1 = 0.15 + rnd() * 0.2, w2 = rnd() * 6.28, nerve = rnd();
    var total = P.len * (laps || LAPS), R = { s: -g.back, v: 0, t: 0, boosting: false, done: 0, side: g.side, up: 0, total: total };
    var fuel = 1, react = 0.1 + rnd() * 0.35, slipT = 6 + rnd() * 25, slip = 0;
    function step() {
      R.t += STEP;
      if (R.t < react) return;
      var far = Math.max(Math.abs(P.bend(R.s + R.v * 0.9)), Math.abs(P.bend(R.s + R.v * 0.35)));
      // corner speed: v = grip / bend, where grip is the turn rate the pilot dares
      var want = L.pace * k * skill, corner = L.corner * k * (0.9 + nerve * 0.2) / Math.max(0.006, far);
      R.boosting = R.boosting ? fuel > 0.02 && corner > want * 1.15 : fuel > 0.6 && corner > want * 1.5;
      if (R.boosting) { want *= 1 + L.boost * 1.6; fuel -= 0.25 * STEP; } else fuel = Math.min(1, fuel + 0.09 * STEP);
      // everyone runs wide now and then; rookies more often
      slipT -= STEP; if (slipT <= 0) { slip = 1.1; slipT = (14 + rnd() * 30) * (0.6 + L.corner * 0.6); }
      if (slip > 0) { slip -= STEP; want *= 0.72; }
      want = Math.min(want, corner);
      if (R.s > total) want = L.pace * k * 0.7;
      R.v += (want - R.v) * (1 - Math.exp(-(want > R.v ? 1.2 : 2.2) * STEP));
      var s0 = R.s; R.s += R.v * STEP;
      if (!R.done && R.s >= total) R.done = R.t - (R.s - total) / Math.max(1, R.v);
      var e = Math.min(1, R.t / 5);
      R.side = g.side + (lane + Math.sin(R.t * w1 + w2) * 2 + slip * 1.4 - g.side) * e;
      R.up = (hgt + Math.cos(R.t * w1 * 1.3 + w2) * 1.5) * e;
      return s0;
    }
    R.to = function (t) { while (R.t + STEP <= t) step(); return R; };
    return R;
  }
  // When a rival will cross the line (the race is decided by the seed, so this is exact)
  function finishTime(P, seed, slot, level, laps, k) { var r = rival(P, seed, slot, level, laps, k); while (!r.done && r.t < 900) r.to(r.t + 1); return r.done; }

  root.AegisRace = { LAPS: LAPS, GATE_R: GATE_R, GRID: GRID, LEVELS: LEVELS, PRIZES: PRIZES, TRACKS: TRACKS, STEP: STEP,
                     path: path, gridSlot: gridSlot, rival: rival, finishTime: finishTime, rng: mulberry32 };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.AegisRace;
}(typeof window !== 'undefined' ? window : globalThis));
