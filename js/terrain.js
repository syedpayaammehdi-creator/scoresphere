// Aegis Ops: procedural planet battlefields for 5v5.
//
// generate(seed, opts) is pure (no THREE) so the server and tests can use it:
// it returns a height grid with a carved river and tributary, flattened pads
// for rock tunnels (caves), crash sites, boulder/spire/tree placements and
// spawn points. build(THREE, map) turns that into meshes + box/cylinder
// colliders in the same format the game already uses for map obstacles.
//
// The same seed always gives the same planet, so every player in a ranked or
// online match flies over identical terrain.
(function (root) {
  'use strict';

  // ── Seeded randomness + noise ──────────────────────────────────────────────
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashStr(s) {
    s = String(s);
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  // 2D gradient noise, roughly -1..1
  function makeNoise(rand) {
    var perm = new Uint8Array(512), p = [];
    for (var i = 0; i < 256; i++) p[i] = i;
    for (i = 255; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), t = p[i]; p[i] = p[j]; p[j] = t; }
    for (i = 0; i < 512; i++) perm[i] = p[i & 255];
    var GX = [1, -1, 1, -1, 1.41, -1.41, 0, 0], GY = [1, 1, -1, -1, 0, 0, 1.41, -1.41];
    function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
    function grad(h, x, y) { h &= 7; return GX[h] * x + GY[h] * y; }
    return function (x, y) {
      var X = Math.floor(x), Y = Math.floor(y);
      var xf = x - X, yf = y - Y;
      X &= 255; Y &= 255;
      var aa = perm[perm[X] + Y], ab = perm[perm[X] + Y + 1];
      var ba = perm[perm[X + 1] + Y], bb = perm[perm[X + 1] + Y + 1];
      var u = fade(xf), v = fade(yf);
      var x1 = grad(aa, xf, yf) + u * (grad(ba, xf - 1, yf) - grad(aa, xf, yf));
      var x2 = grad(ab, xf, yf - 1) + u * (grad(bb, xf - 1, yf - 1) - grad(ab, xf, yf - 1));
      return (x1 + v * (x2 - x1)) * 0.95;
    };
  }
  function fbm(n, x, y, oct) {
    var s = 0, a = 1, f = 1, norm = 0;
    for (var i = 0; i < oct; i++) { s += a * n(x * f, y * f); norm += a; a *= 0.5; f *= 2.03; }
    return s / norm;
  }
  // Sharp mountain ridges, 0..1
  function ridged(n, x, y, oct) {
    var s = 0, a = 0.5, f = 1, w = 1;
    for (var i = 0; i < oct; i++) {
      var r = 1 - Math.abs(n(x * f, y * f));
      r *= r; r *= w; w = Math.min(1, Math.max(0, r * 2));
      s += r * a; a *= 0.5; f *= 2.1;
    }
    return Math.min(1, s * 1.1);
  }
  function smooth(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
  function mix(a, b, t) { return a + (b - a) * t; }

  // ── Worlds ─────────────────────────────────────────────────────────────────
  // Five alien battlefields. Each has its own unknown liquid, debris and a
  // gravity quirk that pushes every ship the same way (player and bots alike):
  //   gravity  steady vertical drift in m/s (+ floats you up, - drags you down)
  //   tide     gravity that swings up and down: amplitude (m/s), period (s)
  //   wells    gravity wells that drag ships toward their centre
  //   vents    geysers that erupt on a cycle and fling ships upward
  // Colours stay fairly dark: the sun is bright and bloom eats near-white.
  var BIOMES = [
    { id: 'velkarra', name: "VEL'KARRA", title: 'THE GLASS WORLD', element: 'quicksilver',
      brief: "Vel'Karra. Low gravity, you'll float if you let go of the stick. Those spires are living crystal: they'll gut a hull same as rock.",
      sky: [0x22124a, 0xa66cc4], fog: 0x7a5698, ground: 0x2a2440,
      pal: { bed: 0x2a2440, bank: 0x3a3358, low: 0x2e2a4a, mid: 0x38335c, high: 0x46406a, cliff: 0x24203a, peak: 0x7fc6d8 },
      rock: 0x3b3656, liquid: { color: 0x9fb4c8, emissive: 0x18283a, opacity: 1, metal: true },
      mount: 1.1, snow: 0.6, trees: 0.5, flora: 'crystal', tree: 0x2a8fa8, spires: 14, spireGlow: 0x2fc8ff, terrace: 0,
      gravity: 2.4, debris: 'shards' },
    { id: 'ossuar', name: 'OSSUAR', title: 'THE BONE FIELDS', element: 'verdigrine acid',
      brief: "Ossuar. Something the size of a moon died here. Dense air, heavy gravity, keep your nose up. Don't touch the green.",
      sky: [0x2e3a12, 0xb8b46a], fog: 0x989858, ground: 0x4a4632,
      pal: { bed: 0x3a3a1e, bank: 0x6a6448, low: 0x7a7458, mid: 0x8a8468, high: 0x767058, cliff: 0x504c3e, peak: 0xb2ac92 },
      rock: 0x7a7460, liquid: { color: 0x7ae030, emissive: 0x3a8a08, opacity: 0.92, glow: true },
      mount: 0.95, snow: 2, trees: 0.7, flora: 'fungus', tree: 0x5a2a4a, spires: 5, terrace: 0,
      gravity: -3.5, debris: 'ribs' },
    { id: 'nhalix', name: 'NHALIX', title: 'THE BROKEN WORLD', element: 'void tar',
      brief: "Nhalix. The planet's coming apart: rock hangs in the air and there are gravity wells out there. Fly near one and it'll drag you in.",
      sky: [0x081e24, 0x347a78], fog: 0x245e5e, ground: 0x141a1c,
      pal: { bed: 0x0e1214, bank: 0x182624, low: 0x1a3430, mid: 0x213c36, high: 0x1a2224, cliff: 0x111517, peak: 0x2f8a72 },
      rock: 0x1c2224, liquid: { color: 0x100616, emissive: 0x30084a, opacity: 1 },
      mount: 1.15, snow: 0.75, trees: 0.6, flora: 'fungus', tree: 0x16584a, spires: 5, terrace: 0,
      gravity: 0, wells: 3, debris: 'islands' },
    { id: 'pyrrhex', name: 'PYRRHEX', title: 'THE PLASMA WORLD', element: 'pyrrhic plasma',
      brief: "Pyrrhex. Heavy gravity and plasma vents. When a vent blows it'll throw you a hundred metres straight up, so use it or stay clear.",
      sky: [0x1a0614, 0x7a1c48], fog: 0x4e1632, ground: 0x1a0a12,
      pal: { bed: 0x1a0a12, bank: 0x2a1420, low: 0x22141c, mid: 0x2a1822, high: 0x1e121a, cliff: 0x140a10, peak: 0x4a2238 },
      rock: 0x1a1016, liquid: { color: 0xff2a9a, emissive: 0xe01a80, opacity: 1, lava: true },
      mount: 1.05, snow: 2, trees: 0, flora: null, tree: 0, spires: 10, spireGlow: 0xc0186a, terrace: 0,
      gravity: -5, vents: 6, debris: 'obsidian' },
    { id: 'aurum', name: 'AURUM SERE', title: 'THE TIDE WORLD', element: 'solvane',
      brief: "Aurum Sere. Gravity runs in tides here: every few seconds it pulls you down, then it lets go and lifts you. Whoever built those monoliths is long gone.",
      sky: [0x2e2210, 0xd0a458], fog: 0xb08a48, ground: 0x5a4a28,
      pal: { bed: 0x4a3c22, bank: 0x7a6234, low: 0x8a6c36, mid: 0x98763a, high: 0x7c6030, cliff: 0x5a4626, peak: 0xb08c4a },
      rock: 0x5e4a2c, liquid: { color: 0x2ae0c4, emissive: 0x0a8070, opacity: 0.88, glow: true },
      mount: 0.8, snow: 2, trees: 0, flora: null, tree: 0, spires: 4, terrace: 9,
      gravity: 0, tide: [5, 16], debris: 'monoliths' }
  ];

  // ── Generation ─────────────────────────────────────────────────────────────
  // opts: { res: grid cells per side (default 160), biome: index (default from seed) }
  function generate(seed, opts) {
    opts = opts || {};
    var seedNum = typeof seed === 'number' ? (seed >>> 0) : hashStr(seed);
    var rand = mulberry32(seedNum);
    var noise = makeNoise(rand), noise2 = makeNoise(rand);
    var biomeIdx = opts.biome !== undefined ? opts.biome : Math.floor(rand() * BIOMES.length);
    var bio = BIOMES[biomeIdx % BIOMES.length];

    var B = 260;                 // playable half-size
    var E = B + 150;             // grid half-size (rim mountains reach past the edge)
    var N = opts.res || 160;
    var cs = (2 * E) / N;
    var W = 6;                   // water level
    var ox = rand() * 1000, oz = rand() * 1000;

    // River: a meandering line across the map, rotated to a random heading
    var rAng = rand() * Math.PI, ca = Math.cos(rAng), sa = Math.sin(rAng);
    var a1 = 45 + rand() * 35, f1 = 0.006 + rand() * 0.004, p1 = rand() * 6.28;
    var a2 = 14 + rand() * 14, f2 = 0.017 + rand() * 0.01, p2 = rand() * 6.28;
    var river = [];
    for (var t = -E * 1.2; t <= E * 1.2; t += 6) {
      var v = a1 * Math.sin(t * f1 + p1) + a2 * Math.sin(t * f2 + p2);
      river.push([t * ca - v * sa, t * sa + v * ca]);
    }
    // Tributary: from a point off to one side, curving into the main river
    var trib = [], ti = Math.floor(river.length * (0.35 + rand() * 0.3));
    var join = river[ti], side = rand() < 0.5 ? -1 : 1;
    var nx = -sa * side, nz = ca * side;
    var start = [join[0] + nx * (B * 0.95) + ca * 60, join[1] + nz * (B * 0.95) + sa * 60];
    for (var k = 0; k <= 60; k++) {
      var u = k / 60, bend = Math.sin(u * Math.PI) * 40;
      trib.push([mix(start[0], join[0], u) + ca * bend, mix(start[1], join[1], u) + sa * bend]);
    }
    function distTo(line, x, z) {
      var best = 1e9;
      for (var i = 0; i < line.length - 1; i++) {
        var ax = line[i][0], az = line[i][1], bx = line[i + 1][0], bz = line[i + 1][1];
        var dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
        var q = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
        var ex = x - (ax + dx * q), ez = z - (az + dz * q), d = ex * ex + ez * ez;
        if (d < best) best = d;
      }
      return Math.sqrt(best);
    }

    // Spawns: our team on +z, the other team on -z
    var spawnA = { x: 0, z: B * 0.66 }, spawnB = { x: 0, z: -B * 0.66 };

    // Natural terrain before features
    function natural(x, z) {
      var X = x + ox, Z = z + oz;
      var base = fbm(noise, X * 0.0042, Z * 0.0042, 4) * 26;
      var mask = smooth(-0.15, 0.45, fbm(noise2, X * 0.0019, Z * 0.0019, 2));
      var rid = ridged(noise2, X * 0.0062, Z * 0.0062, 5);
      var h = 20 + base + Math.pow(rid, 1.5) * 92 * bio.mount * mask;
      // Rim: a mountain wall marks the edge of the battlefield
      var r = Math.max(Math.abs(x), Math.abs(z)) / B;
      h += smooth(0.8, 1.18, r) * (115 + 55 * rid);
      // Keep the spawn areas open
      var ds = Math.min(Math.hypot(x - spawnA.x, z - spawnA.z), Math.hypot(x - spawnB.x, z - spawnB.z));
      h = mix(Math.min(h, 34), h, smooth(40, 110, ds));
      h += fbm(noise, X * 0.035, Z * 0.035, 3) * 3.2;
      // Mesa steps, only well above the water so no flat shelf sits at the waterline
      var tb = W + 8;
      if (bio.terrace && h > tb) {
        var st = (h - tb) / bio.terrace, fl = Math.floor(st), fr = st - fl;
        h = tb + (fl + smooth(0.55, 0.95, fr)) * bio.terrace * 0.7 + (h - tb) * 0.3;
      }
      // Dry land stays clear of the water: only the rivers hold water
      return Math.max(h, W + 2.5 + Math.max(0, h - W) * 0.2);
    }

    // Caves: rock formations with a tunnel through them, on flattened pads
    var caves = [], tries = 0, wantCaves = 3;
    while (caves.length < wantCaves && tries++ < 400) {
      var cx = (rand() * 2 - 1) * B * 0.62, cz = (rand() * 2 - 1) * B * 0.62;
      if (Math.hypot(cx - spawnA.x, cz - spawnA.z) < 95 || Math.hypot(cx - spawnB.x, cz - spawnB.z) < 95) continue;
      if (distTo(river, cx, cz) < 55 || distTo(trib, cx, cz) < 45) continue;
      var ok = true;
      for (var c = 0; c < caves.length; c++) if (Math.hypot(cx - caves[c].x, cz - caves[c].z) < 150) ok = false;
      if (!ok) continue;
      var floor = natural(cx, cz);
      if (floor > 48) continue;
      caves.push({ x: cx, z: cz, ang: rand() * Math.PI, len: 54 + rand() * 30,
                   w: 17 + rand() * 6, h: 15 + rand() * 6, floor: Math.max(W + 3, floor) });
    }

    // Crash sites: wreckage in a scorched crater
    var crashes = [];
    tries = 0;
    while (crashes.length < 2 && tries++ < 300) {
      var kx = (rand() * 2 - 1) * B * 0.7, kz = (rand() * 2 - 1) * B * 0.7;
      if (distTo(river, kx, kz) < 30) continue;
      var far = true;
      for (c = 0; c < caves.length; c++) if (Math.hypot(kx - caves[c].x, kz - caves[c].z) < 70) far = false;
      for (c = 0; c < crashes.length; c++) if (Math.hypot(kx - crashes[c].x, kz - crashes[c].z) < 140) far = false;
      if (!far || natural(kx, kz) > 60) continue;
      crashes.push({ x: kx, z: kz, r: 26 + rand() * 12, ang: rand() * Math.PI * 2 });
    }

    // Final height = natural terrain, carved by water, flattened under caves
    function height(x, z) {
      var h = natural(x, z);
      // Broad valley around the river, then the channel itself
      var dr = Math.min(distTo(river, x, z), distTo(trib, x, z) + 4);
      var wr = distTo(trib, x, z) + 4 < distTo(river, x, z) ? 5 : 9;
      var valley = W + 4 + Math.max(0, dr - wr) * 0.55;
      h = mix(h, Math.min(h, valley), smooth(wr + 140, wr + 10, dr));
      // Wide, gentle banks: a narrow bank turns into a saw-tooth shoreline on the grid
      h = mix(W - 3, h, smooth(wr * 0.3, wr + 24, dr));
      for (var i = 0; i < caves.length; i++) {
        var cv = caves[i], d = Math.hypot(x - cv.x, z - cv.z), pad = cv.len * 0.62 + 10;
        h = mix(cv.floor, h, smooth(pad, pad + 30, d));
      }
      for (i = 0; i < crashes.length; i++) {
        var cr = crashes[i], dc = Math.hypot(x - cr.x, z - cr.z);
        if (dc < cr.r * 1.4) h = Math.max(W + 2, h - Math.cos(Math.min(1, dc / (cr.r * 1.4)) * Math.PI * 0.5) * 6);
      }
      return h;
    }

    var V = N + 1, H = new Float32Array(V * V), maxH = -1e9;
    for (var j = 0; j < V; j++) for (var i2 = 0; i2 < V; i2++) {
      var hv = height(-E + i2 * cs, -E + j * cs);
      H[j * V + i2] = hv; if (hv > maxH) maxH = hv;
    }

    // Height lookup that matches the rendered triangles exactly
    function heightAt(x, z) {
      var fx = (x + E) / cs, fz = (z + E) / cs;
      if (fx < 0) fx = 0; if (fz < 0) fz = 0;
      if (fx > N - 1e-4) fx = N - 1e-4; if (fz > N - 1e-4) fz = N - 1e-4;
      var ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
      var h00 = H[iz * V + ix], h10 = H[iz * V + ix + 1], h01 = H[(iz + 1) * V + ix], h11 = H[(iz + 1) * V + ix + 1];
      if (tx + tz <= 1) return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
      return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
    }
    function slopeAt(x, z) {
      var e = cs;
      return Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
    }

    // Boulders, spires, trees
    var boulders = [], spires = [], trees = [];
    var nB = opts.lite ? 26 : 44;
    for (tries = 0; boulders.length < nB && tries < 2000; tries++) {
      var bx = (rand() * 2 - 1) * B * 0.92, bz = (rand() * 2 - 1) * B * 0.92, by = heightAt(bx, bz);
      if (by < W + 0.5) continue;
      boulders.push({ x: bx, z: bz, y: by, r: 2 + rand() * rand() * 7, rot: rand() * 6.28 });
    }
    for (tries = 0; spires.length < bio.spires && tries < 600; tries++) {
      var px = (rand() * 2 - 1) * B * 0.75, pz = (rand() * 2 - 1) * B * 0.75, py = heightAt(px, pz);
      if (py < W + 1 || py > 60 || slopeAt(px, pz) > 0.5) continue;
      if (Math.hypot(px - spawnA.x, pz - spawnA.z) < 70 || Math.hypot(px - spawnB.x, pz - spawnB.z) < 70) continue;
      spires.push({ x: px, z: pz, y: py, r: 4 + rand() * 4, h: 28 + rand() * 38, lean: (rand() - 0.5) * 0.25, rot: rand() * 6.28 });
    }
    var nT = Math.round((opts.lite ? 260 : 650) * bio.trees);
    for (tries = 0; trees.length < nT && tries < nT * 8; tries++) {
      var tx2 = (rand() * 2 - 1) * E * 0.95, tz2 = (rand() * 2 - 1) * E * 0.95, ty = heightAt(tx2, tz2);
      if (ty < W + 1.5 || ty > maxH * 0.62 || slopeAt(tx2, tz2) > 0.75) continue;
      // Clumps: trees grow where a low-frequency noise says "forest"
      if (fbm(noise2, (tx2 + ox) * 0.008, (tz2 + oz) * 0.008, 2) < -0.05) continue;
      trees.push({ x: tx2, z: tz2, y: ty, s: 0.7 + rand() * 0.8 });
    }

    // Debris, gravity wells and vents: away from the spawns and the caves
    function clearOf(x, z, r) {
      if (Math.hypot(x - spawnA.x, z - spawnA.z) < r + 60 || Math.hypot(x - spawnB.x, z - spawnB.z) < r + 60) return false;
      for (var c = 0; c < caves.length; c++) if (Math.hypot(x - caves[c].x, z - caves[c].z) < r + caves[c].len * 0.7) return false;
      return true;
    }
    var debris = [], wells = [], vents = [], lite = opts.lite ? 0.6 : 1;
    function place(n, r, fn) {
      for (var tr = 0, got = 0; got < n && tr < n * 40; tr++) {
        var x = (rand() * 2 - 1) * B * 0.85, z = (rand() * 2 - 1) * B * 0.85;
        if (!clearOf(x, z, r)) continue;
        var ok = true;
        for (var q = 0; q < debris.length; q++) if (Math.hypot(x - debris[q].x, z - debris[q].z) < r + debris[q].r) { ok = false; break; }
        if (!ok) continue;
        var d = fn(x, z, heightAt(x, z)); if (!d) continue;
        d.x = x; d.z = z; d.rot = rand() * 6.28; debris.push(d); got++;
      }
    }
    if (bio.debris === 'shards') place(Math.round(34 * lite), 6, function (x, z, h) {
      return { t: 'shard', y: h + 24 + rand() * 70, r: 2.5 + rand() * rand() * 7, tilt: (rand() - 0.5) * 1.2, bob: rand() * 6.28 };
    });
    if (bio.debris === 'ribs') place(2, 70, function (x, z, h) {
      return h < 50 ? { t: 'ribs', y: h, r: 60, n: 8 + Math.floor(rand() * 3), span: 22 + rand() * 8 } : null;
    });
    if (bio.debris === 'islands') place(Math.round(8 * lite), 26, function (x, z, h) {
      return { t: 'island', y: h + 55 + rand() * 45, r: 13 + rand() * 13, bob: rand() * 6.28 };
    });
    if (bio.debris === 'obsidian') place(Math.round(26 * lite), 8, function (x, z, h) {
      return h < 60 ? { t: 'glass', y: h, r: 3 + rand() * 3, h: 12 + rand() * 24, lean: (rand() - 0.5) * 0.9 } : null;
    });
    if (bio.debris === 'monoliths') place(Math.round(9 * lite), 8, function (x, z, h) {
      return h < 55 ? { t: 'monolith', y: h, r: 4, h: 40 + rand() * 34, w: 5 + rand() * 3 } : null;
    });
    for (var wi = 0, wt = 0; wells.length < (bio.wells || 0) && wt < 300; wt++) {
      var wx = (rand() * 2 - 1) * B * 0.55, wz = (rand() * 2 - 1) * B * 0.55;
      if (!clearOf(wx, wz, 60)) continue;
      var near = false;
      for (wi = 0; wi < wells.length; wi++) if (Math.hypot(wx - wells[wi].x, wz - wells[wi].z) < 150) near = true;
      if (near) continue;
      wells.push({ x: wx, z: wz, y: heightAt(wx, wz) + 55 + rand() * 30, r: 95, s: 15 });
    }
    for (var vt = 0; vents.length < (bio.vents || 0) && vt < 400; vt++) {
      var vx = (rand() * 2 - 1) * B * 0.8, vz = (rand() * 2 - 1) * B * 0.8, vy = heightAt(vx, vz);
      if (vy < W + 2 || vy > 45 || !clearOf(vx, vz, 20)) continue;
      vents.push({ x: vx, z: vz, y: vy, r: 13, period: 9 + rand() * 5, dur: 2.6, phase: rand() * 12 });
    }
    function ventOn(v, t) { return ((t + v.phase) % v.period) < v.dur; }

    // The quirk: how far the world pushes a ship this second (m/s), at time t
    function force(x, y, z, t, out) {
      out.x = 0; out.y = bio.gravity || 0; out.z = 0;
      if (bio.tide) out.y += bio.tide[0] * Math.sin(t * Math.PI * 2 / bio.tide[1]);
      for (var i = 0; i < wells.length; i++) {
        var w = wells[i], dx = w.x - x, dy = w.y - y, dz = w.z - z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d > w.r || d < 4) continue;
        var k = w.s * (1 - d / w.r) / d;
        out.x += dx * k; out.y += dy * k; out.z += dz * k;
      }
      for (i = 0; i < vents.length; i++) {
        var v = vents[i];
        if (y - v.y < 150 && Math.hypot(x - v.x, z - v.z) < v.r && ventOn(v, t)) out.y += 42;
      }
      return out;
    }

    function spawnPoint(team) {
      var s = team === 'b' ? spawnB : spawnA, top = 0;
      for (var dx = -30; dx <= 30; dx += 10) for (var dz = -30; dz <= 30; dz += 10)
        top = Math.max(top, heightAt(s.x + dx, s.z + dz));
      return { x: s.x, y: top + 32, z: s.z, faceZ: team === 'b' ? 1 : -1 };
    }

    return {
      seed: seedNum, biome: bio, biomeIdx: biomeIdx % BIOMES.length, name: bio.name,
      B: B, E: E, N: N, cs: cs, heights: H, maxH: maxH, water: W, ceiling: 240,
      river: river, trib: trib, caves: caves, crashes: crashes,
      boulders: boulders, spires: spires, trees: trees, debris: debris, wells: wells, vents: vents,
      heightAt: heightAt, slopeAt: slopeAt, spawnPoint: spawnPoint, force: force, ventOn: ventOn
    };
  }

  // ── Meshes (needs THREE) ───────────────────────────────────────────────────
  // Returns { objects: [...], colliders: [...], water: mesh|null, update(dt) }
  function build(THREE, map, opts) {
    opts = opts || {};
    var bio = map.biome, N = map.N, V = N + 1, E = map.E, cs = map.cs, H = map.heights;
    var objects = [], colliders = [];
    var rand = mulberry32(map.seed ^ 0x9e3779b9);
    var noise = makeNoise(rand);

    // Terrain surface with per-vertex colours from height, slope and water
    var pos = new Float32Array(V * V * 3), col = new Float32Array(V * V * 3);
    var P = {}, k;
    for (k in bio.pal) P[k] = new THREE.Color(bio.pal[k]);
    var tmp = new THREE.Color(), tmp2 = new THREE.Color();
    var span = Math.max(40, map.maxH - map.water);
    for (var j = 0; j < V; j++) for (var i = 0; i < V; i++) {
      var idx = j * V + i, x = -E + i * cs, z = -E + j * cs, h = H[idx];
      pos[idx * 3] = x; pos[idx * 3 + 1] = h; pos[idx * 3 + 2] = z;
      var hl = H[j * V + Math.max(0, i - 1)], hr = H[j * V + Math.min(N, i + 1)];
      var hu = H[Math.max(0, j - 1) * V + i], hd = H[Math.min(N, j + 1) * V + i];
      var slope = Math.hypot(hr - hl, hd - hu) / (2 * cs);
      var e = (h - map.water) / span;
      if (h < map.water + 0.8) tmp.copy(P.bed);
      else if (h < map.water + 3.5) tmp.copy(P.bed).lerp(P.bank, (h - map.water - 0.8) / 2.7);
      else if (e < 0.25) tmp.copy(P.bank).lerp(P.low, smooth(0, 0.06, e - 0.02));
      else if (e < 0.5) tmp.copy(P.low).lerp(P.mid, (e - 0.25) / 0.25);
      else tmp.copy(P.mid).lerp(P.high, Math.min(1, (e - 0.5) / 0.3));
      tmp.lerp(P.cliff, smooth(0.55, 1.1, slope));
      if (e > bio.snow) tmp.lerp(P.peak, smooth(bio.snow, bio.snow + 0.08, e) * (1 - smooth(0.9, 1.4, slope)));
      for (var c = 0; c < map.crashes.length; c++) {
        var cr = map.crashes[c], dc = Math.hypot(x - cr.x, z - cr.z);
        if (dc < cr.r * 1.6) tmp.lerp(tmp2.setHex(0x161310), 0.75 * (1 - dc / (cr.r * 1.6)));
      }
      var jit = 1 + noise(x * 0.09, z * 0.09) * 0.09;
      col[idx * 3] = tmp.r * jit; col[idx * 3 + 1] = tmp.g * jit; col[idx * 3 + 2] = tmp.b * jit;
    }
    var ind = new (V * V > 65535 ? Uint32Array : Uint16Array)(N * N * 6), n = 0;
    for (j = 0; j < N; j++) for (i = 0; i < N; i++) {
      var a = j * V + i, b = a + 1, d = a + V, e2 = d + 1;
      ind[n++] = a; ind[n++] = d; ind[n++] = b;      // (i,j) (i,j+1) (i+1,j)
      ind[n++] = d; ind[n++] = e2; ind[n++] = b;     // (i,j+1) (i+1,j+1) (i+1,j)
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(ind, 1));
    g.computeVertexNormals();
    var ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97, metalness: 0 }));
    objects.push(ground);

    // Water (or lava) sheet: shows wherever the ground dips below it
    var liq = bio.liquid;
    var wMat = new THREE.MeshStandardMaterial({
      color: liq.color, emissive: liq.emissive, emissiveIntensity: liq.lava ? 0.9 : liq.glow ? 0.7 : 0.6,
      roughness: liq.lava ? 0.6 : liq.metal ? 0.08 : 0.12, metalness: liq.lava ? 0 : liq.metal ? 0.95 : 0.35,
      transparent: liq.opacity < 1, opacity: liq.opacity, depthWrite: liq.opacity >= 1,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2   // banks win ties with the water
    });
    var water = new THREE.Mesh(new THREE.PlaneGeometry(E * 2, E * 2, 1, 1), wMat);
    water.rotation.x = -Math.PI / 2; water.position.y = map.water;
    objects.push(water);

    // Rocky geometry helper: subdivided box, every vertex pushed by noise
    var rockMat = new THREE.MeshStandardMaterial({ color: bio.rock, roughness: 0.95, metalness: 0.02, flatShading: true });
    function rockBox(w, h, d, amp, segs) {
      segs = segs || 4;
      var geo = new THREE.BoxGeometry(w, h, d, segs, Math.max(2, segs - 1), segs);
      var p = geo.attributes.position;
      for (var q = 0; q < p.count; q++) {
        var vx = p.getX(q), vy = p.getY(q), vz = p.getZ(q);
        var s = noise(vx * 0.21 + 3.1, vz * 0.21 - vy * 0.17) * amp;
        p.setXYZ(q, vx + s * Math.sign(vx) * 0.8, vy + s * 0.5, vz + s * Math.sign(vz) * 0.8);
      }
      geo.computeVertexNormals();
      return geo;
    }
    function rockBlob(r, detail, squash) {
      var geo = new THREE.IcosahedronGeometry(r, detail || 1), p = geo.attributes.position;
      for (var q = 0; q < p.count; q++) {
        var vx = p.getX(q), vy = p.getY(q), vz = p.getZ(q);
        var s = 1 + noise(vx * 0.5 + 9, vz * 0.5 + vy * 0.4) * 0.35;
        p.setXYZ(q, vx * s, vy * s * (squash || 0.7), vz * s);
      }
      geo.computeVertexNormals();
      return geo;
    }
    // Box collider for an axis-aligned-in-local-space piece rotated by ang about Y
    function boxCol(cx, cy, cz, hw, hh, hd, ang) {
      var c = Math.abs(Math.cos(ang)), s = Math.abs(Math.sin(ang));
      colliders.push({ t: 'b', cx: cx, cy: cy, cz: cz, hw: hw * c + hd * s, hh: hh, hd: hw * s + hd * c });
    }

    // Caves: two walls + a thick roof, with rubble around the mouths.
    // Colliders are split into short segments so a rotated tunnel stays open.
    map.caves.forEach(function (cv) {
      var grp = new THREE.Group();
      grp.position.set(cv.x, cv.floor, cv.z); grp.rotation.y = cv.ang;
      var wallT = 9, roofT = 11, L = cv.len;
      [-1, 1].forEach(function (sd) {
        var wall = new THREE.Mesh(rockBox(wallT, cv.h + 8, L, 2.6, 5), rockMat);
        wall.position.set(sd * (cv.w / 2 + wallT / 2), (cv.h + 8) / 2 - 6, 0);
        grp.add(wall);
      });
      var roof = new THREE.Mesh(rockBox(cv.w + wallT * 2 + 6, roofT, L + 4, 3.2, 6), rockMat);
      roof.position.set(0, cv.h + roofT / 2 - 1, 0);
      grp.add(roof);
      // Bury the tunnel in a rocky hill: big boulders along both flanks and over the roof
      var R = wallT * 1.6, mounds = [];
      [-1, 1].forEach(function (sd) {
        [-0.28, 0.28].forEach(function (fz) {
          var mb = new THREE.Mesh(rockBlob(R * (0.9 + rand() * 0.25), 1, 0.85), rockMat);
          mb.position.set(sd * (cv.w / 2 + wallT * 0.5 + R), cv.h * 0.35, fz * L);
          grp.add(mb); mounds.push(mb.position);
        });
      });
      var cap = new THREE.Mesh(rockBlob((cv.w / 2 + wallT) * 1.15, 1, 0.45), rockMat);
      cap.position.set(0, cv.h + roofT * 0.7, 0); grp.add(cap);
      for (var r = 0; r < 6; r++) {
        var rb = new THREE.Mesh(rockBlob(2.5 + rand() * 3.5, 0, 0.7), rockMat);
        var end = r < 3 ? 1 : -1;
        rb.position.set((rand() < 0.5 ? -1 : 1) * (cv.w / 2 + wallT + 2 + rand() * 6), 1, end * (L / 2 + rand() * 6));
        grp.add(rb);
      }
      objects.push(grp);
      var ca = Math.cos(cv.ang), sa = Math.sin(cv.ang), segs = Math.ceil(L / 8);
      mounds.forEach(function (mp) {
        colliders.push({ t: 'c', cx: cv.x + mp.x * ca + mp.z * sa, cy: cv.floor + mp.y, cz: cv.z - mp.x * sa + mp.z * ca,
                         r: R * 0.85, hh: R * 0.8 });
      });
      for (var si = 0; si < segs; si++) {
        var lz = -L / 2 + (si + 0.5) * (L / segs);
        [-1, 1].forEach(function (sd) {
          var lx = sd * (cv.w / 2 + wallT / 2);
          boxCol(cv.x + lx * ca + lz * sa, cv.floor + (cv.h + 8) / 2 - 6, cv.z - lx * sa + lz * ca,
                 wallT / 2, (cv.h + 8) / 2, L / segs / 2, cv.ang);
        });
        // Roof: three strips across the width so the box stays tight when rotated
        for (var rx = -1; rx <= 1; rx++) {
          var lxr = rx * (cv.w + wallT * 2 + 6) / 3;
          boxCol(cv.x + lxr * ca + lz * sa, cv.floor + cv.h + roofT / 2 - 1, cv.z - lxr * sa + lz * ca,
                 (cv.w + wallT * 2 + 6) / 6, roofT / 2, L / segs / 2, cv.ang);
        }
      }
    });

    // Crash sites: hull sections half-buried in a scorched crater
    var hullMat = new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.55, metalness: 0.75, flatShading: true });
    var burnMat = new THREE.MeshStandardMaterial({ color: 0x1c1a18, roughness: 0.9, metalness: 0.3, flatShading: true });
    var glowMat = new THREE.MeshBasicMaterial({ color: 0xff7a2a });
    map.crashes.forEach(function (cr) {
      var ca = Math.cos(cr.ang), sa = Math.sin(cr.ang);
      var big = [{ l: 30, w: 9, h: 7, off: 0 }, { l: 16, w: 7, h: 6, off: 24 }, { l: 10, w: 12, h: 2.4, off: -20 }];
      big.forEach(function (pc, pi) {
        var px = cr.x + ca * pc.off, pz = cr.z + sa * pc.off, py = map.heightAt(px, pz);
        var m = new THREE.Mesh(rockBox(pc.w, pc.h, pc.l, 0.9, 3), pi === 2 ? burnMat : hullMat);
        m.position.set(px, py + pc.h * 0.25, pz);
        m.rotation.set((rand() - 0.5) * 0.5, -cr.ang + Math.PI / 2 + (rand() - 0.5) * 0.4, (rand() - 0.5) * 0.6);
        objects.push(m);
        boxCol(px, py + pc.h * 0.25, pz, pc.w / 2, pc.h / 2, pc.l / 2, -cr.ang + Math.PI / 2);
      });
      // Fin sticking out of the ground
      var fx = cr.x - ca * 10 + sa * 8, fz = cr.z - sa * 10 - ca * 8, fy = map.heightAt(fx, fz);
      var fin = new THREE.Mesh(new THREE.BoxGeometry(1.2, 16, 9), hullMat);
      fin.position.set(fx, fy + 6, fz); fin.rotation.set(0.35, cr.ang, 0.5);
      objects.push(fin);
      colliders.push({ t: 'c', cx: fx, cy: fy + 6, cz: fz, r: 5, hh: 8 });
      // Scattered fragments and a few smouldering embers
      for (var f = 0; f < 14; f++) {
        var ang = rand() * 6.28, dist = 8 + rand() * cr.r * 1.3;
        var sx = cr.x + Math.cos(ang) * dist, sz = cr.z + Math.sin(ang) * dist, sy = map.heightAt(sx, sz);
        var sz2 = 1 + rand() * 3;
        var frag = new THREE.Mesh(new THREE.BoxGeometry(sz2 * 1.6, sz2 * 0.5, sz2), rand() < 0.5 ? hullMat : burnMat);
        frag.position.set(sx, sy + sz2 * 0.2, sz); frag.rotation.set(rand() * 3, rand() * 3, rand() * 3);
        objects.push(frag);
        if (f < 4) {
          var ember = new THREE.Mesh(new THREE.SphereGeometry(0.5 + rand() * 0.5, 6, 4), glowMat);
          ember.position.set(sx + 1, sy + 0.4, sz); objects.push(ember);
        }
      }
    });

    // Boulders
    map.boulders.forEach(function (bd) {
      var m = new THREE.Mesh(rockBlob(bd.r, bd.r > 5 ? 1 : 0, 0.75), rockMat);
      m.position.set(bd.x, bd.y + bd.r * 0.3, bd.z); m.rotation.y = bd.rot;
      objects.push(m);
      if (bd.r > 2.5) colliders.push({ t: 'c', cx: bd.x, cy: bd.y + bd.r * 0.3, cz: bd.z, r: bd.r * 0.9, hh: bd.r * 0.75 });
    });

    // Spires: rock, or glowing crystal / plasma-veined glass on some worlds
    var spireMat = bio.spireGlow
      ? new THREE.MeshStandardMaterial({ color: bio.rock, emissive: bio.spireGlow, emissiveIntensity: 0.55, roughness: 0.25, metalness: 0.4, flatShading: true })
      : rockMat;
    map.spires.forEach(function (sp) {
      var geo = new THREE.CylinderGeometry(sp.r * 0.55, sp.r, sp.h, 7, 6), p = geo.attributes.position;
      for (var q = 0; q < p.count; q++) {
        var vx = p.getX(q), vy = p.getY(q), vz = p.getZ(q), s = 1 + noise(vx * 0.3 + vy * 0.15, vz * 0.3) * 0.3;
        p.setXYZ(q, vx * s + vy * sp.lean, vy, vz * s);
      }
      geo.computeVertexNormals();
      var m = new THREE.Mesh(geo, spireMat);
      m.position.set(sp.x, sp.y + sp.h / 2 - 2, sp.z); m.rotation.y = sp.rot;
      objects.push(m);
      colliders.push({ t: 'c', cx: sp.x, cy: sp.y + sp.h / 2 - 2, cz: sp.z, r: sp.r * 0.95, hh: sp.h / 2 });
    });

    // Trees: two instanced meshes (trunks + canopies); scenery only, no colliders
    if (map.trees.length && bio.tree) {
      // Alien flora: fungal caps on thin stalks, or clusters of crystal
      var cGeo = bio.flora === 'crystal' ? new THREE.OctahedronGeometry(2.4, 0) : new THREE.SphereGeometry(3.4, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2);
      if (bio.flora === 'crystal') cGeo.scale(0.8, 2.6, 0.8);
      var tGeo = new THREE.CylinderGeometry(bio.flora === 'crystal' ? 0.6 : 0.3, 0.55, 4, 5);
      var tMat = new THREE.MeshStandardMaterial({ color: bio.flora === 'crystal' ? bio.rock : 0x8a8070, roughness: 0.9 });
      var cMat = new THREE.MeshStandardMaterial({ color: bio.tree, emissive: bio.tree, emissiveIntensity: 0.35, roughness: 0.6, flatShading: true });
      var trunks = new THREE.InstancedMesh(tGeo, tMat, map.trees.length);
      var crowns = new THREE.InstancedMesh(cGeo, cMat, map.trees.length);
      var mtx = new THREE.Matrix4(), q4 = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
      map.trees.forEach(function (tr, ti) {
        sc.set(tr.s, tr.s, tr.s);
        mtx.compose(ps.set(tr.x, tr.y + 2 * tr.s - 0.5, tr.z), q4, sc); trunks.setMatrixAt(ti, mtx);
        mtx.compose(ps.set(tr.x, tr.y + (bio.flora === 'crystal' ? 6.5 : 3.6) * tr.s - 0.5, tr.z), q4, sc); crowns.setMatrixAt(ti, mtx);
      });
      objects.push(trunks, crowns);
    }

    // Debris: what makes each world strange
    var floaters = [];
    var shardMat = new THREE.MeshStandardMaterial({ color: 0x3a4a6a, emissive: bio.spireGlow || 0x2fc8ff, emissiveIntensity: 0.45, roughness: 0.2, metalness: 0.5, flatShading: true });
    var boneMat = new THREE.MeshStandardMaterial({ color: 0xa8a28a, roughness: 0.85, flatShading: true });
    var glassMat = new THREE.MeshStandardMaterial({ color: 0x0c0810, emissive: bio.spireGlow || 0xc0186a, emissiveIntensity: 0.25, roughness: 0.08, metalness: 0.6, flatShading: true });
    var monoMat = new THREE.MeshStandardMaterial({ color: 0x0e0d0c, roughness: 0.4, metalness: 0.6 });
    var glyphMat = new THREE.MeshBasicMaterial({ color: bio.liquid.color });
    map.debris.forEach(function (d) {
      if (d.t === 'shard') {
        var m = new THREE.Mesh(new THREE.OctahedronGeometry(d.r, 0), shardMat);
        m.scale.set(0.55, 1.9, 0.55); m.position.set(d.x, d.y, d.z); m.rotation.set(d.tilt, d.rot, d.tilt * 0.5);
        objects.push(m); floaters.push({ m: m, y: d.y, ph: d.bob, amp: 1.2, spin: 0.15 });
        if (d.r > 4) colliders.push({ t: 'c', cx: d.x, cy: d.y, cz: d.z, r: d.r * 0.6, hh: d.r * 1.6 });
      } else if (d.t === 'island') {
        var grp = new THREE.Group();
        var top = new THREE.Mesh(rockBlob(d.r, 1, 0.42), rockMat); grp.add(top);
        var root2 = new THREE.Mesh(new THREE.ConeGeometry(d.r * 0.8, d.r * 1.5, 7), rockMat);
        root2.rotation.x = Math.PI; root2.position.y = -d.r * 0.85; grp.add(root2);
        for (var b2 = 0; b2 < 4; b2++) {
          var chip = new THREE.Mesh(rockBlob(1.5 + rand() * 2.5, 0, 0.8), rockMat);
          var a2 = rand() * 6.28; chip.position.set(Math.cos(a2) * d.r * 1.4, -d.r * (0.4 + rand()), Math.sin(a2) * d.r * 1.4); grp.add(chip);
        }
        grp.position.set(d.x, d.y, d.z); grp.rotation.y = d.rot;
        objects.push(grp); floaters.push({ m: grp, y: d.y, ph: d.bob, amp: 1.6, spin: 0.02 });
        colliders.push({ t: 'c', cx: d.x, cy: d.y - d.r * 0.3, cz: d.z, r: d.r * 0.92, hh: d.r * 0.9 });
      } else if (d.t === 'ribs') {
        // A fossil: a spine of arching ribs and a skull at one end
        var ca2 = Math.cos(d.rot), sa2 = Math.sin(d.rot), step = 15;
        for (var r2 = 0; r2 < d.n; r2++) {
          var off = (r2 - (d.n - 1) / 2) * step, rx2 = d.x + ca2 * off, rz2 = d.z + sa2 * off;
          var sz = d.span * (1 - Math.abs(r2 - d.n * 0.4) / d.n * 0.8);
          var rib = new THREE.Mesh(new THREE.TorusGeometry(sz, 1.3 + sz * 0.03, 6, 18, Math.PI * 1.15), boneMat);
          rib.position.set(rx2, map.heightAt(rx2, rz2) - sz * 0.15, rz2); rib.rotation.set(0, -d.rot + Math.PI / 2, -0.08 * Math.PI);
          objects.push(rib);
          [-1, 1].forEach(function (sd) {   // the two feet of each rib are solid
            var fx2 = rx2 - sa2 * sz * sd, fz2 = rz2 + ca2 * sz * sd, fy2 = map.heightAt(fx2, fz2);
            colliders.push({ t: 'c', cx: fx2, cy: fy2 + sz * 0.4, cz: fz2, r: 2.4, hh: sz * 0.45 });
          });
          var vert = new THREE.Mesh(rockBlob(2.6, 0, 0.8), boneMat);
          vert.position.set(rx2, map.heightAt(rx2, rz2) + sz * 0.82, rz2); objects.push(vert);
        }
        var sk = new THREE.Mesh(rockBlob(11, 1, 0.7), boneMat), skx = d.x + ca2 * (d.n / 2 + 1.2) * step, skz = d.z + sa2 * (d.n / 2 + 1.2) * step;
        sk.position.set(skx, map.heightAt(skx, skz) + 4, skz); objects.push(sk);
        colliders.push({ t: 'c', cx: skx, cy: map.heightAt(skx, skz) + 4, cz: skz, r: 10, hh: 8 });
      } else if (d.t === 'glass') {
        var gm = new THREE.Mesh(new THREE.ConeGeometry(d.r, d.h, 4), glassMat);
        gm.position.set(d.x, d.y + d.h * 0.4, d.z); gm.rotation.set(d.lean, d.rot, d.lean * 0.6);
        objects.push(gm);
        colliders.push({ t: 'c', cx: d.x, cy: d.y + d.h * 0.4, cz: d.z, r: d.r * 0.8, hh: d.h * 0.45 });
      } else if (d.t === 'monolith') {
        var mg = new THREE.Group();
        var slab = new THREE.Mesh(new THREE.BoxGeometry(d.w, d.h, d.w * 0.45), monoMat); slab.position.y = d.h / 2; mg.add(slab);
        for (var gy = 0; gy < 5; gy++) {
          var gl = new THREE.Mesh(new THREE.PlaneGeometry(d.w * 0.5, 0.7), glyphMat);
          gl.position.set(0, d.h * (0.3 + gy * 0.12), d.w * 0.23); mg.add(gl);
        }
        mg.position.set(d.x, d.y - 2, d.z); mg.rotation.set((rand() - 0.5) * 0.12, d.rot, (rand() - 0.5) * 0.12);
        objects.push(mg);
        colliders.push({ t: 'c', cx: d.x, cy: d.y + d.h / 2 - 2, cz: d.z, r: d.w * 0.55, hh: d.h / 2 });
      }
    });

    // Gravity wells: a slowly turning lens of warped light with a dark heart
    var wellFx = [];
    map.wells.forEach(function (w) {
      var g2 = new THREE.Group(); g2.position.set(w.x, w.y, w.z);
      var core = new THREE.Mesh(new THREE.SphereGeometry(5, 16, 12), new THREE.MeshBasicMaterial({ color: 0x050208 }));
      var halo = new THREE.Mesh(new THREE.SphereGeometry(9, 20, 14), new THREE.MeshBasicMaterial({ color: 0x8a4aff, transparent: true, opacity: 0.25, depthWrite: false }));
      g2.add(core, halo);
      for (var rr = 0; rr < 3; rr++) {
        var ring = new THREE.Mesh(new THREE.TorusGeometry(16 + rr * 13, 0.5, 6, 48),
          new THREE.MeshBasicMaterial({ color: 0x6a3aff, transparent: true, opacity: 0.35 - rr * 0.08, depthWrite: false }));
        ring.rotation.set(rand() * 3, rand() * 3, 0); g2.add(ring);
      }
      var reach = new THREE.Mesh(new THREE.SphereGeometry(w.r, 24, 16), new THREE.MeshBasicMaterial({ color: 0x6a3aff, transparent: true, opacity: 0.05, depthWrite: false, side: THREE.BackSide }));
      g2.add(reach);
      objects.push(g2); wellFx.push(g2);
    });

    // Vents: a glowing crater; when it blows, a column of plasma
    var ventFx = [];
    map.vents.forEach(function (v) {
      var lip = new THREE.Mesh(new THREE.TorusGeometry(v.r * 0.8, 2, 6, 20), rockMat);
      lip.rotation.x = Math.PI / 2; lip.position.set(v.x, v.y + 0.5, v.z); objects.push(lip);
      var pool = new THREE.Mesh(new THREE.CircleGeometry(v.r * 0.75, 20), new THREE.MeshBasicMaterial({ color: bio.liquid.color }));
      pool.rotation.x = -Math.PI / 2; pool.position.set(v.x, v.y + 0.7, v.z); objects.push(pool);
      var col = new THREE.Mesh(new THREE.CylinderGeometry(v.r * 0.55, v.r * 0.8, 150, 14, 1, true),
        new THREE.MeshBasicMaterial({ color: bio.liquid.color, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
      col.position.set(v.x, v.y + 75, v.z); col.visible = false; objects.push(col);
      ventFx.push({ v: v, col: col });
    });

    // Sky dome with a zenith-to-horizon gradient
    var skyGeo = new THREE.SphereGeometry(1500, 32, 16), sp2 = skyGeo.attributes.position;
    var skyCol = new Float32Array(sp2.count * 3), top = new THREE.Color(bio.sky[0]), hor = new THREE.Color(bio.sky[1]);
    for (var q = 0; q < sp2.count; q++) {
      var t = Math.max(0, sp2.getY(q) / 1500);
      tmp.copy(hor).lerp(top, Math.pow(t, 0.6));
      skyCol[q * 3] = tmp.r; skyCol[q * 3 + 1] = tmp.g; skyCol[q * 3 + 2] = tmp.b;
    }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(skyCol, 3));
    var sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    sky.renderOrder = -10;
    objects.push(sky);

    // Daylight from the sky above and bounce light from the ground
    objects.push(new THREE.HemisphereLight(bio.sky[1], bio.ground, bio.liquid.lava ? 0.55 : 0.75));

    var t0 = 0;
    return {
      objects: objects, colliders: colliders, water: water, sky: sky,
      fog: new THREE.Fog(bio.fog, 160, 1150),
      // t: the match clock, so vents erupt when map.force says they do
      update: function (dt, camPos, t) {
        t0 = t !== undefined ? t : t0 + dt;
        if (liq.lava) wMat.emissiveIntensity = 0.75 + Math.sin(t0 * 1.3) * 0.15;
        for (var i = 0; i < floaters.length; i++) {
          var f = floaters[i]; f.m.position.y = f.y + Math.sin(t0 * 0.6 + f.ph) * f.amp; f.m.rotation.y += f.spin * dt;
        }
        for (i = 0; i < wellFx.length; i++) {
          var w = wellFx[i]; w.rotation.y += dt * 0.5;
          for (var c = 2; c < 5; c++) w.children[c].rotation.z += dt * (0.6 + c * 0.3);
          w.children[1].scale.setScalar(1 + Math.sin(t0 * 2.4 + i) * 0.12);
        }
        for (i = 0; i < ventFx.length; i++) {
          var vf = ventFx[i], ph = (t0 + vf.v.phase) % vf.v.period, on = ph < vf.v.dur;
          vf.col.visible = on || ph > vf.v.period - 0.8;          // a short sputter before it blows
          vf.col.scale.set(on ? 1 : 0.35, on ? Math.min(1, ph / 0.3) : 0.12, on ? 1 : 0.35);
          vf.col.position.y = vf.v.y + 75 * vf.col.scale.y;
        }
        if (camPos) sky.position.copy(camPos);
      }
    };
  }

  var api = { BIOMES: BIOMES, generate: generate, build: build, hashStr: hashStr };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AegisTerrain = api;
})(typeof window !== 'undefined' ? window : this);
