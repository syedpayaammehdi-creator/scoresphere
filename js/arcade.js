// ── ARCADE ─────────────────────────────────────────────────────────────────
// A self-contained roguelike: first-person 3D, chunky pixel/voxel look, waves of
// marching invaders and five bosses (~30 min a run). Standard ship only; upgrades
// are picked up during the run and nothing carries over to (or from) the main game.
// Controls: W/S pitch, A/D turn, Q/E bank, right click fires both guns, Space ability.
// The flyable space is boxed in by asteroid walls: an invisible barrier stops you
// at the rocks. game.js launches it with AegisArcade.start({ muted, onExit }).
(function () {
  'use strict';
  var T = window.THREE;
  var A = { active: false };
  window.AegisArcade = A;
  if (!T) return;

  // ── World layout ──────────────────────────────────────────────────────────
  var BX = 125, BY = 70, BZMAX = 60, PZ = 40;  // the tunnel's open cross-section; the ship sits at z = PZ
  var XLIM = 118;                                    // formation edge limit
  var FORM_Z0 = -400, BREACH_Z = 60, ADV = 18, STEP = 3.2;
  var SX = 22, SY = 18, VOX = 1.6;
  var SPEED = 24, HEAT_COOL = 25;
  var GL_H = 270, EB_MAX = 420;
  // enemy shot colours: each boss gun has its own, so you can read what's coming
  var EC = { std: new T.Color(0xff44ee), wave: new T.Color(0x44e6ff), spiral: new T.Color(0xffd23c), ring: new T.Color(0xff8a2a),
             wall: new T.Color(0xff4455), snipe: new T.Color(0xffffff), seek: new T.Color(0x66ff66), flak: new T.Color(0xc77dff) };

  // ── Pixel font (5x7, original glyphs) ─────────────────────────────────────
  var G = {
    A:['.###.','#...#','#...#','#####','#...#','#...#','#...#'], B:['####.','#...#','#...#','####.','#...#','#...#','####.'],
    C:['.###.','#...#','#....','#....','#....','#...#','.###.'], D:['####.','#...#','#...#','#...#','#...#','#...#','####.'],
    E:['#####','#....','#....','####.','#....','#....','#####'], F:['#####','#....','#....','####.','#....','#....','#....'],
    G:['.###.','#...#','#....','#.###','#...#','#...#','.####'], H:['#...#','#...#','#...#','#####','#...#','#...#','#...#'],
    I:['.###.','..#..','..#..','..#..','..#..','..#..','.###.'], J:['..###','...#.','...#.','...#.','...#.','#..#.','.##..'],
    K:['#...#','#..#.','#.#..','##...','#.#..','#..#.','#...#'], L:['#....','#....','#....','#....','#....','#....','#####'],
    M:['#...#','##.##','#.#.#','#.#.#','#...#','#...#','#...#'], N:['#...#','#...#','##..#','#.#.#','#..##','#...#','#...#'],
    O:['.###.','#...#','#...#','#...#','#...#','#...#','.###.'], P:['####.','#...#','#...#','####.','#....','#....','#....'],
    Q:['.###.','#...#','#...#','#...#','#.#.#','#..#.','.##.#'], R:['####.','#...#','#...#','####.','#.#..','#..#.','#...#'],
    S:['.####','#....','#....','.###.','....#','....#','####.'], T:['#####','..#..','..#..','..#..','..#..','..#..','..#..'],
    U:['#...#','#...#','#...#','#...#','#...#','#...#','.###.'], V:['#...#','#...#','#...#','#...#','#...#','.#.#.','..#..'],
    W:['#...#','#...#','#...#','#.#.#','#.#.#','#.#.#','.#.#.'], X:['#...#','#...#','.#.#.','..#..','.#.#.','#...#','#...#'],
    Y:['#...#','#...#','.#.#.','..#..','..#..','..#..','..#..'], Z:['#####','....#','...#.','..#..','.#...','#....','#####'],
    '0':['.###.','#...#','#..##','#.#.#','##..#','#...#','.###.'], '1':['..#..','.##..','..#..','..#..','..#..','..#..','.###.'],
    '2':['.###.','#...#','....#','...#.','..#..','.#...','#####'], '3':['#####','...#.','..#..','...#.','....#','#...#','.###.'],
    '4':['...#.','..##.','.#.#.','#..#.','#####','...#.','...#.'], '5':['#####','#....','####.','....#','....#','#...#','.###.'],
    '6':['..##.','.#...','#....','####.','#...#','#...#','.###.'], '7':['#####','....#','...#.','..#..','.#...','.#...','.#...'],
    '8':['.###.','#...#','#...#','.###.','#...#','#...#','.###.'], '9':['.###.','#...#','#...#','.####','....#','...#.','.##..'],
    '.':['.....','.....','.....','.....','.....','.##..','.##..'], ',':['.....','.....','.....','.....','.##..','..#..','.#...'],
    ':':['.....','.##..','.##..','.....','.##..','.##..','.....'], '!':['..#..','..#..','..#..','..#..','..#..','.....','..#..'],
    '?':['.###.','#...#','....#','...#.','..#..','.....','..#..'], '-':['.....','.....','.....','#####','.....','.....','.....'],
    '+':['.....','..#..','..#..','#####','..#..','..#..','.....'], '/':['....#','....#','...#.','..#..','.#...','#....','#....'],
    '%':['##..#','##..#','...#.','..#..','.#...','#..##','#..##'], '(':['...#.','..#..','.#...','.#...','.#...','..#..','...#.'],
    ')':['.#...','..#..','...#.','...#.','...#.','..#..','.#...'], '<':['...#.','..#..','.#...','#....','.#...','..#..','...#.'],
    '>':['.#...','..#..','...#.','....#','...#.','..#..','.#...'], '=':['.....','.....','#####','.....','#####','.....','.....'],
    "'":['..#..','..#..','.....','.....','.....','.....','.....'], '*':['.....','#.#.#','.###.','#####','.###.','#.#.#','.....'],
    '^':['..#..','.###.','#.#.#','..#..','..#..','..#..','.....'], '|':['..#..','..#..','..#..','..#..','..#..','..#..','..#..'],
    '#':['.#.#.','#####','.#.#.','.#.#.','#####','.#.#.','.....']
  };
  var _atlas = {};
  function atlas(col) {
    if (_atlas[col]) return _atlas[col];
    var keys = Object.keys(G), c = document.createElement('canvas');
    c.width = keys.length * 6; c.height = 7;
    var x = c.getContext('2d'); x.fillStyle = col;
    var map = {};
    keys.forEach(function (k, i) {
      map[k] = i * 6;
      G[k].forEach(function (row, ry) { for (var rx = 0; rx < 5; rx++) if (row[rx] === '#') x.fillRect(i * 6 + rx, ry, 1, 1); });
    });
    return (_atlas[col] = { c: c, map: map });
  }
  function textW(s, sc) { return s.length * 6 * (sc || 1) - (sc || 1); }
  function text(s, x, y, col, sc, align) {
    sc = sc || 1; s = String(s).toUpperCase();
    var a = atlas(col || '#fff');
    if (align === 'c') x -= textW(s, sc) / 2; else if (align === 'r') x -= textW(s, sc);
    x = Math.round(x); y = Math.round(y);
    for (var i = 0; i < s.length; i++) {
      var o = a.map[s[i]];
      if (o !== undefined) hud.drawImage(a.c, o, 0, 5, 7, x + i * 6 * sc, y, 5 * sc, 7 * sc);
    }
  }
  function wrap(s, n) {
    var out = [], line = '';
    s.split(' ').forEach(function (w) {
      if ((line + ' ' + w).trim().length > n) { out.push(line.trim()); line = w; } else line += ' ' + w;
    });
    if (line.trim()) out.push(line.trim());
    return out;
  }

  // ── Voxel geometry from pixel rows ────────────────────────────────────────
  var FACES = [
    { n: [1, 0, 0],  u: [0, 1, 0], v: [0, 0, 1] }, { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
    { n: [0, 1, 0],  u: [0, 0, 1], v: [1, 0, 0] }, { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
    { n: [0, 0, 1],  u: [1, 0, 0], v: [0, 1, 0] }, { n: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0] }
  ];
  function mirror(rows) { return rows.map(function (r) { return r + r.slice(0, -1).split('').reverse().join(''); }); }
  function voxGeo(rows, pal, vs, depth) {
    var h = rows.length, w = rows[0].length, pos = [], nor = [], col = [], idx = [], c = new T.Color();
    function filled(x, y, d) { return x >= 0 && y >= 0 && x < w && y < h && d >= 0 && d < depth && rows[y][x] !== '.' && rows[y][x] !== undefined; }
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var ch = rows[y][x]; if (ch === '.' || ch === undefined) continue;
      c.setHex(pal[ch] !== undefined ? pal[ch] : 0xffffff);
      for (var d = 0; d < depth; d++) {
        var cx = (x - (w - 1) / 2) * vs, cy = ((h - 1) / 2 - y) * vs, cz = (d - (depth - 1) / 2) * vs;
        for (var f = 0; f < 6; f++) {
          var F = FACES[f], nx = x + F.n[0], ny = y - F.n[1], nd = d + F.n[2];
          if (filled(nx, ny, nd)) continue;
          var b = pos.length / 3, hs = vs / 2;
          var corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
          var shade = F.n[1] > 0 ? 1.08 : F.n[2] > 0 ? 1 : 0.86;
          for (var k = 0; k < 4; k++) {
            var su = corners[k][0], sv = corners[k][1];
            pos.push(cx + (F.n[0] + su * F.u[0] + sv * F.v[0]) * hs, cy + (F.n[1] + su * F.u[1] + sv * F.v[1]) * hs, cz + (F.n[2] + su * F.u[2] + sv * F.v[2]) * hs);
            nor.push(F.n[0], F.n[1], F.n[2]);
            col.push(Math.min(1, c.r * shade), Math.min(1, c.g * shade), Math.min(1, c.b * shade));
          }
          idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
        }
      }
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeBoundingSphere();
    return g;
  }

  // ── Invader designs (original) ────────────────────────────────────────────
  var TYPES = {
    eye:    { hp: 2, pts: 10, col: 0x55ff66, acc: 0xffffaa, f: [
      ['..#####..', '.##ooo##.', '##o#o#o##', '##ooooo##', '.#######.', '..#...#..', '.#.....#.', '#.......#'],
      ['..#####..', '.##ooo##.', '##o#o#o##', '##ooooo##', '.#######.', '..#...#..', '..#...#..', '.##...##.']] },
    manta:  { hp: 3, pts: 20, col: 0x44ddff, acc: 0xffffff, f: [
      ['#.........#', '##.......##', '###.###.###', '###########', '#.##ooo##.#', '..#######..', '...#...#...', '..#.....#..'],
      ['#.........#', '#.........#', '##.#####.##', '###########', '..##ooo##..', '..#######..', '..#.....#..', '...#...#...']] },
    spiker: { hp: 3, pts: 30, col: 0xff55cc, acc: 0xffff66, f: [
      ['....#....', '...###...', '..#####..', '.##o#o##.', '#########', '..#.#.#..', '.#.#.#.#.', '#.......#'],
      ['....#....', '...###...', '..#####..', '.##o#o##.', '#########', '..#.#.#..', '..#.#.#..', '.#.#.#.#.']] },
    brute:  { hp: 8, pts: 40, col: 0xffaa33, acc: 0xff3322, f: [
      ['..#######..', '.#########.', '##ooo#ooo##', '###########', '#.#.#.#.#.#', '###########', '.##.....##.', '##.......##'],
      ['..#######..', '.#########.', '##ooo#ooo##', '###########', '#.#.#.#.#.#', '###########', '.##.....##.', '.##.....##.']] },
    gunner: { hp: 5, pts: 50, col: 0xff4455, acc: 0xffee88, gun: true, f: [
      ['.....#.....', '....###....', '.#.#####.#.', '###########', '##.o###o.##', '###########', '#.#.....#.#', '..##...##..'],
      ['.....#.....', '....###....', '.#.#####.#.', '###########', '##.o###o.##', '###########', '#.#.....#.#', '.##.....##.']] }
  };
  var UFO_ROWS = ['.....#####.....', '...#########...', '.##o##o#o##o##.', '###############', '..###..#..###..', '...#.......#...'];

  var BOSSES = [
    { name: 'BROODMOTHER', hp: 1100, col: 0x77ff88, acc: 0xff44aa, rows: [
      '......#######......', '....###########....', '..###ooo###ooo###..', '.######o###o######.', '###################',
      '##.###.#####.###.##', '###################', '..##.##.....##.##..', '.##...#.....#...##.', '##.....#...#.....##', '#.......#.#.......#'] },
    { name: 'TWIN WARDENS', hp: 800, col: 0x55ccff, acc: 0xffffff, twin: true, rows: [
      '......#......', '.....###.....', '....#####....', '...##ooo##...', '..####o####..', '.###########.',
      '##.#######.##', '#..##.#.##..#', '...##...##...', '..##.....##..', '..#.......#..'] },
    { name: 'BULWARK', hp: 2000, col: 0xffcc44, acc: 0xff5522, plates: 4, rows: [
      '.....#.....', '....###....', '...#####...', '..##ooo##..', '.##ooooo##.', '###oo#oo###', '.##ooooo##.',
      '..##ooo##..', '...#####...', '....###....', '.....#.....'] },
    { name: 'HIVE CROWN', hp: 6000, col: 0xcc66ff, acc: 0x66ffee, rows: mirror([
      '#...#...#..', '##.###.###.', '###########', '####ooo####', '###o###o###', '###########', '.##.##.##.#', '..#..#..#..', '.#..#..#...', '#..#..#....']) },
    { name: 'OVERMIND', hp: 12000, col: 0xff4466, acc: 0xffee55, plates: 3, rows: mirror([
      '........####', '.....#######', '...#########', '..###ooo####', '.###o###o###', '############', '##.###.#####',
      '#..##..#####', '..##..##...#', '.##..##....#', '##..##.....#', '#..#........']) }
  ];

  // ── Upgrades (found during the run only) ──────────────────────────────────
  var CARDS = [
    { id: 'dmg',   name: 'PLASMA CORE',   max: 8, desc: '+20% gun damage.' },
    { id: 'rate',  name: 'AUTOLOADER',    max: 6, desc: 'Guns fire 15% faster.' },
    { id: 'cool',  name: 'COOLANT LOOP',  max: 6, desc: 'Heat drains 25% faster.' },
    { id: 'sink',  name: 'BAFFLES',       max: 5, desc: 'Each volley builds 15% less heat.' },
    { id: 'spread',name: 'SPLIT BARRELS', max: 2, desc: 'Each gun fires one more angled bolt.' },
    { id: 'pierce',name: 'PHASE TIPS',    max: 3, desc: 'Bolts pass through one more target.' },
    { id: 'hull',  name: 'ARMOR PLATE',   max: 6, desc: '+25 max hull and a full repair.' },
    { id: 'patch', name: 'FIELD REPAIR',  max: 99, desc: 'Repair 60 hull.' },
    { id: 'shcd',  name: 'CAPACITOR',     max: 4, desc: 'Shield recharges 20% faster.' },
    { id: 'shdur', name: 'EMITTER',       max: 3, desc: 'Shield lasts 1.5 s longer.' },
    { id: 'vent',  name: 'KILL VENT',     max: 3, desc: 'Every kill vents 8 heat.' },
    { id: 'turn',  name: 'GYROS',         max: 3, desc: 'Pitch, turn and bank 15% faster.' },
    { id: 'crit',  name: 'HOT CELLS',     max: 4, desc: '10% chance a bolt deals double.' },
    { id: 'velo',  name: 'LONG RAILS',    max: 3, desc: 'Bolts fly 30% faster.' }
  ];
  var RARES = [
    { id: 'life',  name: 'SPARE HULL',    max: 9, desc: 'One extra life.' },
    { id: 'gun',   name: 'WING GUNS',     max: 2, desc: 'Another pair of guns. Volleys build a little more heat.' },
    { id: 'big',   name: 'TWIN REACTOR',  max: 3, desc: '+50% gun damage.' },
    { id: 'over',  name: 'COLD SHIELD',   max: 1, desc: 'No heat build-up while the shield is up.' },
    { id: 'arc',   name: 'ARC ROUNDS',    max: 2, desc: 'Hits jump to one nearby invader for 50%.' },
    { id: 'nova',  name: 'SHOCKWAVE',     max: 1, desc: 'Raising the shield wipes enemy shots within 70 m.' },
    { id: 'shabs', name: 'HARDLIGHT',     max: 1, desc: 'Shield blocks 80% of damage, not 55%.' }
  ];
  var CARD_BY = {}; CARDS.concat(RARES).forEach(function (c) { CARD_BY[c.id] = c; });

  // ── State ─────────────────────────────────────────────────────────────────
  var opts = {}, built = false, raf = 0, last = 0, manual = false;
  var root, glCv, hudCv, hud, R, scene, cam, nose, muzL, muzR, stars, shieldMesh;
  var W = 480, H = GL_H;
  var S, U, P, F, invaders, boss, PB, EB, ufo, beams, debris;
  var keys = {}, just = {}, mouse = { fire: false, click: null, x: 0, y: 0, freshR: false };
  var touch = { on: false, sx: 0, sy: 0, fire: false, ab: false, rl: 0 };
  var padPrev = [], padState = { yaw: 0, pitch: 0, roll: 0, fire: false };
  var settings = { invert: false };
  try { settings.invert = localStorage.getItem('aegis_arcade_invert') === '1'; } catch (e) {}
  var V1 = new T.Vector3(), V2 = new T.Vector3(), V3 = new T.Vector3(), Q1 = new T.Quaternion(), E1 = new T.Euler(), M1 = new T.Matrix4();
  var ZF = new T.Vector3(0, 0, -1), Z1 = new T.Vector3(0, 0, 1);
  var geoCache = {}, matVox;

  function best() { try { return +(localStorage.getItem('aegis_arcade_best') || 0); } catch (e) { return 0; } }
  function saveBest() { try { if (S.score > best()) localStorage.setItem('aegis_arcade_best', String(S.score)); } catch (e) {} }

  // ── Saved run: written as you play, so leaving (or closing the tab) keeps it ──
  // Holds the exact wave state (which invaders are left, boss health), so quitting
  // can't undo damage, lost lives or a hand of cards. Cleared by game over / victory.
  function runKey() { var u = ''; try { u = opts.user ? opts.user() : ''; } catch (e) {} return 'aegis_arcade_run' + (u ? '_' + u : ''); }
  function clearRun() { try { localStorage.removeItem(runKey()); } catch (e) {} }
  function saveRun() {
    if (!S || !F || (S.mode !== 'play' && S.mode !== 'pause' && S.mode !== 'card')) return;
    var d = { v: 1, sector: S.sector, wave: S.wave, score: S.score, time: S.time, lives: S.lives, kills: S.kills, U: U, hull: P.hull, abCd: P.abCd };
    if (S.cards) { d.cards = S.cards.map(function (c) { return c.id; }); d.rare = !!S.rare; }
    else if (S.clearT > 0) d.clear = true;
    else if (boss) d.boss = boss.parts.filter(function (p) { return p.core; }).map(function (p) { return Math.max(0, p.hp); });
    else { d.F = [F.x, F.z, F.dir, F.iv0]; d.inv = invaders.filter(function (v) { return v.hp > 0 && !v.free; }).map(function (v) { return [v.r, v.c, v.hp]; }); }
    try { localStorage.setItem(runKey(), JSON.stringify(d)); } catch (e) {}
    S.saveT = 3;
  }
  function loadRun() {
    try {
      var d = JSON.parse(localStorage.getItem(runKey()) || 'null');
      return d && d.v === 1 && d.sector >= 1 && d.sector <= 5 && d.wave >= 1 && d.wave <= 5 && d.lives >= 0 && d.hull > 0 && d.U ? d : null;
    } catch (e) { return null; }
  }
  function resumeRun(d) {
    freshRun();
    S.sector = d.sector; S.wave = d.wave; S.score = d.score || 0; S.time = d.time || 0; S.lives = d.lives; S.kills = d.kills || 0;
    Object.keys(U).forEach(function (k) { U[k] = +d.U[k] || 0; });
    P.hull = Math.min(st().maxHull, d.hull); P.abCd = d.abCd || 0; P.inv = 2.5;
    if (d.cards) {
      S.cards = d.cards.map(function (id) { return CARD_BY[id]; }).filter(Boolean);
      S.rare = !!d.rare; S.sel = 0; S.cardDelay = 0.6; S.mode = 'card';
    } else if (d.clear) S.clearT = 0.8;
    else {
      startWave();
      if (d.boss && boss) {
        boss.parts.filter(function (p) { return p.core; }).forEach(function (p, i) { p.hp = Math.min(p.max, +d.boss[i] || 0); if (p.hp <= 0) { p.gone = true; p.mesh.visible = false; } });
        boss.phase = bossPhase(boss);
      } else if (d.inv && !boss) {
        var hp = {}; d.inv.forEach(function (a) { hp[a[0] + ',' + a[1]] = a[2]; });
        invaders = invaders.filter(function (v) { var h = hp[v.r + ',' + v.c]; if (h) { v.hp = h; return true; } scene.remove(v.mesh); return false; });
        if (d.F) { F.x = d.F[0]; F.z = d.F[1]; F.dir = d.F[2] < 0 ? -1 : 1; F.iv0 = d.F[3]; }
      }
    }
    saveRun();
  }

  // ── Audio (synth bleeps, honours the game's mute) ─────────────────────────
  var ac = null, mg = null, noiseBuf = null;
  function muted() { try { return opts.muted ? !!opts.muted() : false; } catch (e) { return false; } }
  function actx() {
    if (ac) return ac;
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      mg = ac.createGain(); mg.gain.value = 0.22; mg.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.6, ac.sampleRate);
      var d = noiseBuf.getChannelData(0); for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { ac = null; }
    return ac;
  }
  // iPads only (re)start sound from inside a tap, and pause it after a call or app switch
  ['touchend', 'pointerup', 'mousedown', 'keydown'].forEach(function (ev) {
    window.addEventListener(ev, function () { if (A.active && !muted() && actx() && ac.state !== 'running') { var r = ac.resume(); if (r && r.catch) r.catch(function () {}); } }, true);
  });
  function snd(type, f0, f1, dur, vol) {
    if (muted() || !actx()) return;
    var t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g); g.connect(mg); o.start(t); o.stop(t + dur + 0.02);
  }
  function boom(vol, dur) {
    if (muted() || !actx()) return;
    var t = ac.currentTime, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.setValueAtTime(1800, t); f.frequency.exponentialRampToValueAtTime(120, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(mg); s.start(t); s.stop(t + dur);
  }

  // ── Build the scene once ──────────────────────────────────────────────────
  function build() {
    built = true;
    var css = document.createElement('style');
    css.textContent =
      '#arcade-screen{position:fixed;inset:0;z-index:9000;background:#05030c;display:none;cursor:crosshair;user-select:none;-webkit-user-select:none;touch-action:none}' +
      '#arcade-screen canvas{position:absolute;inset:0;width:100%;height:100%;image-rendering:pixelated;image-rendering:crisp-edges}' +
      '#arc-touch{position:absolute;inset:0;display:none}' +
      '#arc-touch .ab{position:absolute;width:74px;height:74px;border:3px solid #fff;background:rgba(0,0,0,.25);color:#fff;font:700 13px monospace;display:flex;align-items:center;justify-content:center}' +
      '#arc-touch .ab.on{background:rgba(255,255,255,.3)}';
    document.head.appendChild(css);
    root = document.createElement('div'); root.id = 'arcade-screen';
    glCv = document.createElement('canvas'); hudCv = document.createElement('canvas');
    root.appendChild(glCv); root.appendChild(hudCv);
    document.body.appendChild(root);
    hud = hudCv.getContext('2d');

    R = new T.WebGLRenderer({ canvas: glCv, antialias: false, powerPreference: 'high-performance' });
    R.setPixelRatio(1);
    scene = new T.Scene();
    scene.background = new T.Color(0x05030c);
    scene.fog = new T.Fog(0x0a0616, 420, 1250);
    cam = new T.PerspectiveCamera(74, 16 / 9, 0.1, 2600);
    scene.add(cam);
    scene.add(new T.AmbientLight(0x7070b0, 0.62));
    var sun = new T.DirectionalLight(0xfff2dd, 0.95); sun.position.set(0.5, 1, 0.35); scene.add(sun);
    var rim = new T.DirectionalLight(0x6644ff, 0.35); rim.position.set(-0.6, -0.4, -1); scene.add(rim);
    matVox = new T.MeshLambertMaterial({ vertexColors: true });

    // stars
    var sp = [];
    for (var i = 0; i < 1400; i++) {
      V1.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize().multiplyScalar(2200);
      sp.push(V1.x, V1.y, V1.z);
    }
    var sg = new T.BufferGeometry(); sg.setAttribute('position', new T.Float32BufferAttribute(sp, 3));
    stars = new T.Points(sg, new T.PointsMaterial({ color: 0xffffff, size: 1, sizeAttenuation: false, fog: false }));
    scene.add(stars);

    buildRocks();

    // the nose: a little voxel nosecone low in view, nothing else of the ship
    var noseRows = ['....#....', '...###...', '...#o#...', '..##o##..', '..##o##..', '.###o###.', '.###o###.', '####o####', '####o####', '#########', '##.....##'];
    var ng = voxGeo(noseRows, { '#': 0xb9c2cf, 'o': 0xff8a00 }, 0.1, 2);
    ng.rotateX(-Math.PI / 2);
    nose = new T.Mesh(ng, new T.MeshLambertMaterial({ vertexColors: true, fog: false }));
    nose.position.set(0, -1.05, -1.9); nose.rotation.x = 0.1;
    cam.add(nose);
    var mm = new T.MeshBasicMaterial({ color: 0xffee88, fog: false });
    muzL = new T.Mesh(new T.BoxGeometry(0.07, 0.07, 0.18), mm); muzR = muzL.clone();
    muzL.position.set(-0.55, -0.62, -2.2); muzR.position.set(0.55, -0.62, -2.2);
    cam.add(muzL); cam.add(muzR); muzL.visible = muzR.visible = false;
    shieldMesh = new T.Mesh(new T.IcosahedronGeometry(3.2, 1), new T.MeshBasicMaterial({ color: 0x55aaff, wireframe: true, transparent: true, opacity: 0.0, fog: false, side: T.DoubleSide, depthWrite: false }));
    cam.add(shieldMesh);

    // bolt pools
    PB = pool(220, new T.BoxGeometry(0.55, 0.55, 5.5), 0xffee66);
    EB = pool(EB_MAX, new T.BoxGeometry(1.4, 1.4, 2.6), 0xffffff);
    for (var ei = 0; ei < EB_MAX; ei++) EB.mesh.setColorAt(ei, EC.std);
    debris = pool(700, new T.BoxGeometry(1, 1, 1), 0xffffff, true);
    beams = [];

    window.addEventListener('resize', resize);
    bindInput();
    buildTouch();
  }
  function pool(n, geo, col, colored) {
    var m = new T.InstancedMesh(geo, colored ? new T.MeshLambertMaterial({ color: 0xffffff }) : new T.MeshBasicMaterial({ color: col, fog: false }), n);
    m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.frustumCulled = false;
    if (colored) { for (var i = 0; i < n; i++) m.setColorAt(i, new T.Color(1, 1, 1)); }
    scene.add(m);
    return { mesh: m, n: n, list: [] };
  }
  function flushPool(pl, orient) {
    var m = pl.mesh, i;
    for (i = 0; i < pl.list.length && i < pl.n; i++) {
      var b = pl.list[i], s = b.s || 1;
      if (orient) Q1.setFromUnitVectors(Z1, b.d); else Q1.setFromEuler(E1.set(b.rx || 0, b.ry || 0, 0));
      M1.compose(b.p, Q1, V3.set(s, s, s)); m.setMatrixAt(i, M1);
      if (b.c && m.instanceColor) m.setColorAt(i, b.c);
    }
    m.count = Math.min(pl.list.length, pl.n);
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  // An endless asteroid tunnel: three segments that scroll past as you fly and
  // wrap round to the far end. Your ship never really moves forward; the tunnel does.
  var SEG = 600, segs = [], scrollV = 0;
  function buildRocks() {
    var c = new T.Color(), geo = new T.IcosahedronGeometry(1, 0), mat = new T.MeshLambertMaterial({ color: 0xffffff });
    var dmat = new T.PointsMaterial({ color: 0x9a90b8, size: 1, sizeAttenuation: false });
    for (var k = 0; k < 3; k++) {
      var list = [], i;
      for (i = 0; i < 230; i++) {   // side walls
        var sd = Math.random() < 0.5 ? -1 : 1, sz = rnd(6, 22);
        list.push([sd * rnd(BX + 14 + sz, BX + 100), rnd(-150, 150), rnd(-SEG, 0), sz]);
      }
      for (i = 0; i < 190; i++) {   // floor + ceiling
        var sd2 = Math.random() < 0.5 ? -1 : 1, s2 = rnd(6, 22);
        list.push([rnd(-BX - 100, BX + 100), sd2 * rnd(BY + 12 + s2, BY + 90), rnd(-SEG, 0), s2]);
      }
      var m = new T.InstancedMesh(geo, mat, list.length);
      list.forEach(function (r, n) {
        Q1.setFromEuler(E1.set(rnd(0, 6), rnd(0, 6), rnd(0, 6)));
        M1.compose(V1.set(r[0], r[1], r[2]), Q1, V2.set(r[3] * rnd(0.7, 1.3), r[3] * rnd(0.6, 1.1), r[3] * rnd(0.7, 1.3)));
        m.setMatrixAt(n, M1);
        var g = rnd(0.32, 0.55); c.setRGB(g * 1.05, g * 0.92, g * 0.86); m.setColorAt(n, c);
      });
      var dust = [];   // specks of grit inside the tunnel so you can feel the speed
      for (i = 0; i < 160; i++) dust.push(rnd(-BX, BX), rnd(-BY, BY), rnd(-SEG, 0));
      var dg = new T.BufferGeometry(); dg.setAttribute('position', new T.Float32BufferAttribute(dust, 3));
      var grp = new T.Group(); grp.add(m); grp.add(new T.Points(dg, dmat));
      grp.position.z = 250 - k * SEG;
      scene.add(grp); segs.push(grp);
    }
  }
  function scrollTunnel(dz) {
    segs.forEach(function (g) {
      g.position.z += dz;
      if (g.position.z - SEG > 250) g.position.z -= 3 * SEG;
      else if (g.position.z < 250 - 2 * SEG) g.position.z += 3 * SEG;
    });
  }
  function resize() {
    if (!built) return;
    H = window.innerHeight < 560 ? 200 : GL_H;
    W = Math.max(240, Math.round(H * window.innerWidth / Math.max(1, window.innerHeight)));
    R.setSize(W, H, false);
    hudCv.width = W; hudCv.height = H;
    hud.imageSmoothingEnabled = false;
    cam.aspect = W / H; cam.updateProjectionMatrix();
  }

  // ── Input ─────────────────────────────────────────────────────────────────
  function bindInput() {
    var gameKeys = /^(Key[A-Z]|Digit\d|Space|Enter|Escape|Arrow\w+|Tab|Shift\w*)$/;
    window.addEventListener('keydown', function (e) {
      if (!A.active) return;
      e.stopPropagation();
      if (gameKeys.test(e.code)) e.preventDefault();
      if (!keys[e.code]) just[e.code] = true;
      keys[e.code] = true;
    }, true);
    window.addEventListener('keyup', function (e) { if (!A.active) return; e.stopPropagation(); keys[e.code] = false; }, true);
    window.addEventListener('mousedown', function (e) {
      if (!A.active) return; e.stopPropagation();
      // left OR right click fires (trackpads can't easily hold a right click);
      // outside of play a left click is a menu click
      if (e.button === 2) { mouse.fireR = true; mouse.freshR = true; }
      if (e.button === 0) { mouse.click = hudXY(e); if (S && S.mode === 'play') mouse.fireL = true; }
      mouse.fire = mouse.fireL || mouse.fireR;
    }, true);
    window.addEventListener('mouseup', function (e) { if (!A.active) return; e.stopPropagation(); if (e.button === 2) mouse.fireR = false; if (e.button === 0) mouse.fireL = false; mouse.fire = mouse.fireL || mouse.fireR; }, true);
    window.addEventListener('mousemove', function (e) { if (!A.active) return; var p = hudXY(e); mouse.x = p.x; mouse.y = p.y; }, true);
    window.addEventListener('contextmenu', function (e) { if (A.active) { e.preventDefault(); e.stopPropagation(); } }, true);
    window.addEventListener('pagehide', function () { if (A.active) saveRun(); });
    window.addEventListener('blur', function () { if (A.active) { keys = {}; mouse.fire = mouse.fireL = mouse.fireR = false; if (S && S.mode === 'play') S.mode = 'pause', S.sel = 0; } });
  }
  function hudXY(e) { return { x: e.clientX / window.innerWidth * W, y: e.clientY / window.innerHeight * H }; }
  function buildTouch() {
    if (!('ontouchstart' in window)) return;
    var tl = document.createElement('div'); tl.id = 'arc-touch'; root.appendChild(tl);
    function btn(label, css, on, off) {
      var b = document.createElement('div'); b.className = 'ab'; b.textContent = label; b.style.cssText = css; tl.appendChild(b);
      b.addEventListener('touchstart', function (e) { e.preventDefault(); b.classList.add('on'); on(); }, { passive: false });
      b.addEventListener('touchend', function (e) { e.preventDefault(); b.classList.remove('on'); if (off) off(); }, { passive: false });
      return b;
    }
    btn('FIRE', 'right:24px;bottom:120px;width:96px;height:96px', function () { touch.fire = true; mouse.freshR = true; }, function () { touch.fire = false; });
    btn('SHIELD', 'right:134px;bottom:40px', function () { just.Space = true; });
    btn('BANK L', 'right:220px;bottom:150px', function () { touch.rl = 1; }, function () { touch.rl = 0; });
    btn('BANK R', 'right:134px;bottom:150px', function () { touch.rl = -1; }, function () { touch.rl = 0; });
    btn('II', 'left:50%;top:10px;width:50px;height:40px;margin-left:-25px', function () { just.Escape = true; });
    var id = null, ox = 0, oy = 0;
    tl.addEventListener('touchstart', function (e) {
      var t = e.changedTouches[0];
      if (t.clientX < window.innerWidth * 0.45 && id === null) { id = t.identifier; ox = t.clientX; oy = t.clientY; }
      var p = hudXY(t); mouse.click = p;
    });
    tl.addEventListener('touchmove', function (e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i]; if (t.identifier !== id) continue;
        touch.sx = Math.max(-1, Math.min(1, (t.clientX - ox) / 60)); touch.sy = Math.max(-1, Math.min(1, (t.clientY - oy) / 60));
      }
      e.preventDefault();
    }, { passive: false });
    tl.addEventListener('touchend', function (e) {
      for (var i = 0; i < e.changedTouches.length; i++) if (e.changedTouches[i].identifier === id) { id = null; touch.sx = touch.sy = 0; }
    });
    touch.el = tl;
  }
  function pollPad() {
    var gps = navigator.getGamepads ? navigator.getGamepads() : [], gp = null;
    for (var i = 0; i < gps.length; i++) if (gps[i] && gps[i].connected) { gp = gps[i]; break; }
    padState.yaw = padState.pitch = padState.roll = 0; padState.fire = false;
    if (!gp) return;
    function dz(v) { return Math.abs(v) < 0.18 ? 0 : v; }
    padState.yaw = -dz(gp.axes[0] || 0);
    padState.pitch = dz(gp.axes[1] || 0);             // stick forward = nose down
    var b = gp.buttons.map(function (x) { return x && (x.pressed || x.value > 0.5); });
    padState.roll = (b[4] ? 1 : 0) - (b[5] ? 1 : 0);
    padState.fire = !!(b[7] || b[6]);
    function edge(k, code) { if (b[k] && !padPrev[k]) just[code] = true; }
    edge(0, 'Space'); edge(2, 'Space'); edge(9, 'Escape'); edge(1, 'PadBack');
    edge(12, 'ArrowUp'); edge(13, 'ArrowDown'); edge(14, 'ArrowLeft'); edge(15, 'ArrowRight');
    if ((b[7] || b[6]) && !(padPrev[7] || padPrev[6])) mouse.freshR = true;
    padPrev = b;
  }

  // ── Run setup ─────────────────────────────────────────────────────────────
  function newRun() { freshRun(); startWave(); }
  function freshRun() {
    S = { mode: 'play', sector: 1, wave: 1, score: 0, time: 0, lives: 3, banner: '', bannerT: 0, clearT: 0, msgT: 0, msg: '', hitT: 0,
          ufoT: 25, diveT: 6, fireAcc: 0, cards: null, sel: 0, cardDelay: 0, limitT: 0, shake: 0, breachT: 0, kills: 0 };
    U = {}; CARDS.concat(RARES).forEach(function (c) { U[c.id] = 0; });
    P = { pos: new T.Vector3(0, 0, 40), q: new T.Quaternion(), av: new T.Vector3(), hull: 100, heat: 0, over: false,
          fireT: 0, abCd: 0, abT: 0, inv: 2, muz: 0 };
    PB.list.length = 0; EB.list.length = 0; debris.list.length = 0;
    clearEnemies();
  }
  function st() {
    return {
      dmg: (1 + 0.2 * U.dmg) * (1 + 0.5 * U.big), rate: 1 + 0.15 * U.rate, cool: 1 + 0.25 * U.cool, heat: Math.pow(0.85, U.sink) * (1 + 0.25 * U.gun),
      spread: U.spread, pierce: U.pierce, maxHull: 100 + 25 * U.hull, shCd: 17 / (1 + 0.2 * U.shcd), shDur: 4 + 1.5 * U.shdur,
      shAbs: U.shabs ? 0.8 : 0.55, vent: 8 * U.vent, turn: 1 + 0.15 * U.turn, crit: 0.1 * U.crit, velo: 1 + 0.3 * U.velo, guns: 1 + U.gun
    };
  }
  function clearEnemies() {
    if (invaders) invaders.forEach(function (v) { scene.remove(v.mesh); });
    invaders = [];
    if (boss) boss.parts.forEach(function (p) { scene.remove(p.mesh); });
    boss = null;
    if (ufo) scene.remove(ufo.mesh); ufo = null;
    beams.forEach(function (b) { scene.remove(b.mesh); }); beams = [];
  }
  function typeGeo(t, fr) {
    var k = t + fr;
    if (!geoCache[k]) { var d = TYPES[t]; geoCache[k] = voxGeo(d.f[fr], { '#': d.col, 'o': d.acc }, VOX, 2); }
    return geoCache[k];
  }
  function waveSpec(s, w) {
    var cols = Math.min(10, 7 + Math.floor((s + w) / 3)), rows = Math.min(5, 3 + (w >= 3 ? 1 : 0) + (s >= 3 ? 1 : 0)), types = [];
    for (var r = 0; r < rows; r++) types.push(r === 0 ? 'spiker' : r === rows - 1 ? 'eye' : 'manta');
    if (s >= 2 && w >= 2) types[1] = 'brute';
    if (s >= 3) types[0] = 'gunner';
    if (s >= 4 && w >= 3) types[rows - 2] = 'brute';
    if (s >= 5) types[2] = 'gunner';
    return { cols: cols, rows: rows, types: types, fire: 0.42 * (1 + 0.3 * (s - 1)) * (1 + 0.12 * (w - 1)),
             iv: 0.62 - 0.03 * s - 0.02 * w, dive: s >= 2 ? Math.max(2.2, 7.5 - s - w * 0.4) : 0, bolt: 62 + 9 * s + 3 * w,
             hp: 0.75 * (1 + 0.55 * (s - 1)) * (1 + 0.06 * (w - 1)) };
  }
  function startWave() {
    clearEnemies();
    EB.list.length = 0;
    S.clearT = 0;
    if (S.wave === 5) { startBoss(S.sector); saveRun(); return; }
    var sp = waveSpec(S.sector, S.wave);
    F = { x: 0, y: 8, z: FORM_Z0, dir: 1, t: 0.8, iv0: sp.iv, frame: 0, cols: sp.cols, rows: sp.rows, spec: sp, total: sp.cols * sp.rows };
    for (var r = 0; r < sp.rows; r++) for (var c = 0; c < sp.cols; c++) {
      var ty = sp.types[r], d = TYPES[ty];
      var m = new T.Mesh(typeGeo(ty, 0), matVox);
      var v = { type: ty, d: d, hp: Math.ceil(d.hp * sp.hp), mesh: m, c: c, r: r, st: 'f', p: new T.Vector3(), v: new T.Vector3(), flash: 0, rad: d.f[0][0].length * VOX * 0.55 };
      v.max = v.hp;
      slotPos(v, v.p); m.position.copy(v.p);
      scene.add(m); invaders.push(v);
    }
    S.diveT = sp.dive || 99; S.ufoT = rnd(18, 30);
    banner('SECTOR ' + S.sector + '  WAVE ' + S.wave);
    saveRun();
  }
  function slotPos(v, out) {
    return out.set(F.x + (v.c - (F.cols - 1) / 2) * SX, F.y + ((F.rows - 1) / 2 - v.r) * SY, F.z);
  }
  function banner(t) { S.banner = t; S.bannerT = 2.6; }
  function msg(t, d) { S.msg = t; S.msgT = d || 1.6; }

  // ── Bosses ────────────────────────────────────────────────────────────────
  function bossMat(def) { return new T.MeshLambertMaterial({ vertexColors: true, emissive: 0x000000 }); }
  function startBoss(n) {
    var def = BOSSES[n - 1], bossHp = Math.round(def.hp * 0.78);
    var geo = voxGeo(def.rows, { '#': def.col, 'o': def.acc }, 2.3, 3);
    boss = { def: def, n: n, t: 0, parts: [], phase: 1, slot: -1, gun: null, rest: 2.2, cx: 0, cy: 6, cz: -320 };
    var cnt = def.twin ? 2 : 1;
    for (var i = 0; i < cnt; i++) {
      var mesh = new T.Mesh(geo, bossMat(def));
      scene.add(mesh);
      boss.parts.push({ mesh: mesh, core: true, hp: bossHp, max: bossHp, rad: def.rows[0].length * 2.3 * 0.46, flash: 0, id: i, p: mesh.position });
    }
    if (def.plates) addPlates(def.plates, n === 5);
    banner('WARNING  ' + def.name);
    snd('square', 90, 60, 1.2, 0.4);
  }
  function addPlates(k, hidden) {
    var pg = new T.BoxGeometry(13, 14, 3), pm = new T.MeshLambertMaterial({ color: 0x8890a0 });
    for (var i = 0; i < k; i++) {
      var m = new T.Mesh(pg, pm); m.visible = !hidden; scene.add(m);
      boss.parts.push({ mesh: m, plate: true, a: i / k * Math.PI * 2, p: m.position, hidden: hidden });
    }
  }
  function bossCoreHp() { var h = 0, m = 0; boss.parts.forEach(function (p) { if (p.core) { h += Math.max(0, p.hp); m += p.max; } }); return [h, m]; }
  function aimAt(from, spd, spread, out) {
    out.copy(P.pos).add(V3.set(rnd(-spread, spread), rnd(-spread, spread), rnd(-spread, spread))).sub(from).normalize().multiplyScalar(spd);
    return out;
  }
  function eShot(from, vel, dmg, s, col) {
    var e = { p: from.clone(), v: vel.clone(), d: vel.clone().normalize(), life: 9, dmg: dmg, s: s || 1, c: col || EC.std, t: 0 };
    if (EB.list.length < EB_MAX) EB.list.push(e);   // never more than can be drawn: no invisible shots
    return e;
  }
  function fan(from, n, spreadAng, spd, dmg) {
    var base = aimAt(from, 1, 0, new T.Vector3());
    var side = V2.crossVectors(base, new T.Vector3(0, 1, 0)).normalize();
    for (var i = 0; i < n; i++) {
      var a = (i - (n - 1) / 2) * spreadAng;
      var d = base.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a)).normalize().multiplyScalar(spd);
      eShot(from, d, dmg);
    }
  }
  function ring(from, n, spd, dmg) {
    var base = aimAt(from, 1, 0, new T.Vector3()), up = new T.Vector3(0, 1, 0), side = new T.Vector3().crossVectors(base, up).normalize();
    up.crossVectors(side, base).normalize();
    for (var i = 0; i < n; i++) {
      var a = i / n * Math.PI * 2;
      var d = base.clone().addScaledVector(side, Math.cos(a) * 0.32).addScaledVector(up, Math.sin(a) * 0.32).normalize().multiplyScalar(spd);
      eShot(from, d, dmg, 1.2, EC.ring);
    }
  }
  function spawnDiver(from, ty) {
    var d = TYPES[ty || 'eye'];
    var m = new T.Mesh(typeGeo(ty || 'eye', 0), matVox);
    var v = { type: ty || 'eye', d: d, hp: Math.ceil(d.hp * (1 + 0.55 * (S.sector - 1))), mesh: m, st: 'dive', p: from.clone(), v: new T.Vector3(), flash: 0, rad: 6, free: true, t: 0 };
    v.max = v.hp; aimAt(v.p, 50 + 8 * S.sector, 0, v.v);
    m.position.copy(v.p); scene.add(m); invaders.push(v);
  }
  function startBeam(from) {
    var mat = new T.MeshBasicMaterial({ color: 0xff3355, transparent: true, opacity: 0.35, fog: false });
    var m = new T.Mesh(new T.BoxGeometry(1, 1, 1), mat); scene.add(m);
    var side = Math.random() < 0.5 ? -1 : 1;
    beams.push({ mesh: m, t: 0, tele: 1.3, dur: 2.4, x0: -side * (BX + 10), x1: side * (BX + 10), y: P.pos.y, z: P.pos.z, from: from, dmg: 45 + 6 * S.sector });
    snd('sawtooth', 220, 440, 1.2, 0.12);
  }
  function updBoss(dt) {
    var b = boss, s = S.sector;
    b.t += dt;
    var bdmg = 12 + 3 * s, bspd = 70 + 8 * s;
    if (b.n === 5 && b.phase >= 2) b.parts.forEach(function (p) { if (p.plate && p.hidden) { p.hidden = false; p.mesh.visible = true; } });
    var cores = b.parts.filter(function (p) { return p.core && p.hp > 0; });
    // movement
    if (b.n === 2) {
      cores.forEach(function (p) {
        var a = b.t * 0.5 + p.id * Math.PI;
        p.mesh.position.set(Math.cos(a) * 62, 6 + Math.sin(a * 1.7) * 22, -190 + Math.sin(a) * 25);
      });
    } else {
      var mv = b.n === 5 ? [70, 26, 0.28] : b.n === 3 ? [40, 10, 0.25] : [62, 16, 0.33];
      b.cx = Math.sin(b.t * mv[2]) * mv[0]; b.cy = 6 + Math.sin(b.t * mv[2] * 1.6) * mv[1]; b.cz = b.n === 5 ? -215 + Math.sin(b.t * 0.2) * 25 : -200;
      cores.forEach(function (p) { p.mesh.position.set(b.cx, b.cy, b.cz); });
    }
    cores.forEach(function (p) { p.mesh.lookAt(P.pos.x * 0.2, P.pos.y * 0.2 + p.mesh.position.y * 0.8, P.pos.z); });
    // plates orbit the core in a horizontal ring: shoot through the gaps
    var ps = b.parts.filter(function (p) { return p.plate && !p.hidden; });
    ps.forEach(function (p) {
      p.a += dt * (b.n === 5 ? 1.1 : 0.85);
      var r = 19;
      p.mesh.position.set(b.cx + Math.sin(p.a) * r, b.cy, b.cz + Math.cos(p.a) * r);
      p.mesh.rotation.y = p.a;
    });
    if (!cores.length) return;
    updGuns(dt, cores, bdmg, bspd);
  }

  // Boss weapons. Each boss carries a different set per phase (100 / 66 / 33% health) and
  // rotates through it: a few seconds of one gun, a short breather, then the next.
  function coneShots(from, n, r, spd, dmg, size, col, a0) {
    var f = aimAt(from, 1, 0, new T.Vector3()), side = new T.Vector3().crossVectors(f, new T.Vector3(0, 1, 0)).normalize(), up = new T.Vector3().crossVectors(side, f);
    for (var i = 0; i < n; i++) {
      var a = (a0 || 0) + i / n * Math.PI * 2;
      eShot(from, f.clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize().multiplyScalar(spd), dmg, size, col);
    }
  }
  var GUNS = {
    fan:    { name: 'FAN GUNS', every: 1.4, fire: function (b, src, d, v) { fan(src, 5 + b.phase * 2, 0.07, v, d); snd('square', 320, 140, 0.25, 0.1); } },
    burst:  { name: 'BURST CANNON', every: 0.13, fire: function (b, src, d, v, k) {
      if (k % 10 > 4) return; eShot(src, aimAt(src, v * 1.35, 3, V1), d * 0.8); snd('square', 500, 300, 0.08, 0.06); } },
    ring:   { name: 'RING BLASTER', every: 1.6, fire: function (b, src, d, v) { ring(src, 14 + b.phase * 2, v * 0.85, d); snd('triangle', 200, 90, 0.4, 0.15); } },
    spiral: { name: 'SPIRAL CANNON', every: 0.16, fire: function (b, src, d, v, k) {
      coneShots(src, b.phase === 3 ? 3 : 2, 0.05 + 0.27 * Math.abs(Math.sin(k * 0.09)), v, d * 0.6, 0.9, EC.spiral, k * 0.42);
      if (k % 2 === 0) snd('square', 640, 420, 0.05, 0.04); } },
    wave:   { name: 'SERPENT GUNS', every: 0.42, fire: function (b, src, d, v) {
      for (var i = -1; i <= 1; i += 2) { var e = eShot(src, aimAt(src, v * 0.95, 2, V1), d * 0.8, 1.1, EC.wave); e.side = new T.Vector3(i, 0, 0); }
      snd('sine', 420, 700, 0.12, 0.08); } },
    wall:   { name: 'BARRAGE WALL', every: 2.8, fire: function (b, src, d, v) {
      var ox = rnd(-9, 9), oy = rnd(-9, 9);
      for (var x = -120; x <= 120; x += 20) for (var y = -60; y <= 60; y += 20) eShot(V1.set(x + ox, y + oy, src.z + 12), V2.set(0, 0, v * 0.8), d * 0.8, 1.2, EC.wall);
      snd('sawtooth', 140, 60, 0.6, 0.16); } },
    snipe:  { name: 'RAIL SNIPER', every: 1.5, fire: function (b, src, d) {
      var m = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, fog: false })); scene.add(m);
      beams.push({ mesh: m, t: 0, snipe: true, tele: 0.8, from: src, at: P.pos.clone(), dmg: d * 1.6 });
      snd('sine', 300, 1200, 0.7, 0.08); } },
    seek:   { name: 'SEEKER ORBS', every: 2, fire: function (b, src, d, v) {
      for (var i = 0; i < 1 + b.phase; i++) { var e = eShot(src, V1.set(rnd(-1, 1), rnd(-0.7, 0.7), 1).normalize().multiplyScalar(v * 0.6), d * 1.2, 2.2, EC.seek); e.seek = 5; e.hp = 2 * S.sector; }
      snd('triangle', 260, 520, 0.3, 0.12); } },
    flak:   { name: 'FLAK MORTAR', every: 1.5, fire: function (b, src, d, v) {
      var e = eShot(src, aimAt(src, v, 14, V1), d, 2.4, EC.flak); e.fuse = src.distanceTo(P.pos) * 0.5 / v; snd('square', 150, 70, 0.3, 0.14); } },
    beam:   { name: 'SWEEP BEAM', every: 4.2, fire: function (b, src) { if (!beams.length) startBeam(src); } },
    brood:  { name: 'BROOD LAUNCHER', every: 1.5, fire: function (b, src) { if (invaders.length < 6 + b.phase) spawnDiver(src, b.n > 1 && Math.random() < 0.5 ? 'spiker' : 'eye'); } }
  };
  var LOADOUT = [
    [['fan', 'brood'], ['wave', 'fan', 'brood'], ['seek', 'spiral', 'brood', 'wave']],
    [['burst', 'snipe'], ['flak', 'burst', 'wave'], ['spiral', 'snipe', 'burst', 'flak']],
    [['ring', 'burst'], ['wall', 'flak', 'ring'], ['spiral', 'wall', 'snipe', 'ring']],
    [['beam', 'brood', 'fan'], ['seek', 'beam', 'wave'], ['spiral', 'beam', 'seek', 'brood']],
    [['fan', 'flak', 'brood'], ['ring', 'snipe', 'wall', 'seek'], ['beam', 'spiral', 'wave', 'wall', 'seek']]
  ];
  function bossPhase(b) { var h = bossCoreHp(), f = h[0] / h[1]; return f > 0.66 ? 1 : f > 0.33 ? 2 : 3; }
  function updGuns(dt, cores, dmg, spd) {
    var b = boss, ph = bossPhase(b);
    if (ph > b.phase) {                          // new phase: shots cleared, new guns
      b.phase = ph; b.slot = -1; b.gun = null; b.rest = 1.8;
      EB.list.length = 0; beams.forEach(function (x) { scene.remove(x.mesh); }); beams = [];
      cores.forEach(function (p) { burst(p.mesh.position, b.def.acc, 40, 16); });
      msg('PHASE ' + ph + '  NEW WEAPONS', 2); boom(0.5, 0.8); S.shake = 0.3;
      return;
    }
    if (!b.gun) {
      b.rest -= dt;
      if (b.rest > 0) return;
      var set = LOADOUT[b.n - 1][b.phase - 1];
      b.slot = (b.slot + 1) % set.length; b.gun = set[b.slot]; b.gunT = 6; b.shotT = 0.5; b.shots = 0;
    }
    var g = GUNS[b.gun];
    b.gunT -= dt; b.shotT -= dt;
    if (b.shotT <= 0) {
      // twins: take turns with single shots, swap every salvo with rapid guns
      var who = cores[(g.every < 0.3 ? Math.floor(b.shots / 10) : b.shots) % cores.length];
      g.fire(b, who.mesh.position, dmg, spd, b.shots);
      b.shots++; b.shotT = g.every * (g.every < 0.3 ? 1 : [1, 0.88, 0.76][b.phase - 1]);
    }
    if (b.gunT <= 0) { b.gun = null; b.rest = 1.1; }
  }
  function updBeams(dt) {
    for (var i = beams.length - 1; i >= 0; i--) {
      var bm = beams[i]; bm.t += dt;
      if (bm.snipe) {                            // rail sniper: a thin aim line, then one very fast shot down it
        var dir = V2.copy(bm.at).sub(bm.from).normalize(), ln = bm.from.distanceTo(bm.at) + 40;
        bm.mesh.scale.set(0.5, 0.5, ln); bm.mesh.position.copy(bm.from).addScaledVector(dir, ln / 2); bm.mesh.lookAt(bm.at);
        bm.mesh.material.opacity = Math.sin(bm.t * 40) > 0 ? 0.6 : 0.2;
        if (bm.t >= bm.tele) { eShot(bm.from, dir.multiplyScalar(300), bm.dmg, 1.6, EC.snipe); snd('sawtooth', 1400, 200, 0.2, 0.14); scene.remove(bm.mesh); beams.splice(i, 1); }
        continue;
      }
      var from = boss && boss.parts[0] ? boss.parts[0].mesh.position : bm.from;
      var k = bm.t < bm.tele ? 0 : Math.min(1, (bm.t - bm.tele) / bm.dur);
      var tgt = V1.set(bm.x0 + (bm.x1 - bm.x0) * k, bm.y, bm.z);
      var len = from.distanceTo(tgt) + 60, mid = V2.copy(tgt).sub(from).normalize();
      var active = bm.t >= bm.tele;
      var th = active ? 2.6 : 0.5;
      bm.mesh.scale.set(th, th, len);
      bm.mesh.position.copy(from).addScaledVector(mid, len / 2);
      bm.mesh.lookAt(tgt);
      bm.mesh.material.opacity = active ? 0.85 : (Math.sin(bm.t * 30) > 0 ? 0.5 : 0.15);
      if (active) {
        // distance from the player to the beam line
        var ap = V3.copy(P.pos).sub(from), tt = ap.dot(mid);
        var dist = ap.sub(V2.copy(mid).multiplyScalar(tt)).length();
        if (tt > 0 && dist < 4) hurt(bm.dmg * dt, true);
      }
      if (bm.t > bm.tele + bm.dur) { scene.remove(bm.mesh); beams.splice(i, 1); }
    }
  }

  // ── Player ────────────────────────────────────────────────────────────────
  function input() {
    var inv = settings.invert ? -1 : 1;
    var pitch = ((keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0)) * inv;
    var yaw = (keys.KeyA ? 1 : 0) - (keys.KeyD ? 1 : 0);
    var roll = (keys.KeyQ ? 1 : 0) - (keys.KeyE ? 1 : 0);
    pitch += -padState.pitch * inv; yaw += padState.yaw; roll += padState.roll;
    pitch += -touch.sy * inv; yaw += -touch.sx; roll += touch.rl;
    return { pitch: clamp1(pitch), yaw: clamp1(yaw), roll: clamp1(roll), fire: mouse.fire || padState.fire || touch.fire };
  }
  function clamp1(v) { return Math.max(-1, Math.min(1, v)); }
  function updPlayer(dt, s) {
    var inp = A._bot ? A._bot(dt) : input();
    var k = Math.min(1, dt * 7);
    P.av.x += (inp.pitch * 1.35 * s.turn - P.av.x) * k;
    P.av.y += (inp.yaw * 1.25 * s.turn - P.av.y) * k;
    P.av.z += (inp.roll * 2.4 * s.turn - P.av.z) * k;
    Q1.setFromEuler(E1.set(P.av.x * dt, P.av.y * dt, P.av.z * dt, 'XYZ'));
    P.q.multiply(Q1).normalize();
    var fwd = V1.copy(ZF).applyQuaternion(P.q);
    // sideways / up-down motion is real; forward motion scrolls the tunnel instead,
    // so the swarm keeps its distance however far you fly
    P.pos.x += fwd.x * SPEED * dt; P.pos.y += fwd.y * SPEED * dt; P.pos.z = PZ;
    scrollTunnel(-fwd.z * SPEED * dt);
    var lim = false;
    if (P.pos.x > BX) { P.pos.x = BX; lim = true; } if (P.pos.x < -BX) { P.pos.x = -BX; lim = true; }
    if (P.pos.y > BY) { P.pos.y = BY; lim = true; } if (P.pos.y < -BY) { P.pos.y = -BY; lim = true; }
    if (lim && S.limitT <= 0) { S.limitT = 0.35; S.shake = Math.max(S.shake, 0.12); snd('sawtooth', 90, 50, 0.12, 0.05); }   // scraping the tunnel wall
    // heat + guns
    P.heat = Math.max(0, P.heat - HEAT_COOL * s.cool * dt);
    if (P.over && P.heat <= 0) { P.over = false; snd('triangle', 300, 600, 0.2, 0.12); }
    P.fireT -= dt; P.inv = Math.max(0, P.inv - dt); P.muz -= dt;
    if (inp.fire && P.fireT <= 0 && !P.over) volley(s, fwd);
    // ability: SHIELD (the standard core's)
    P.abCd = Math.max(0, P.abCd - dt); P.abT = Math.max(0, P.abT - dt);
    if (just.Space && P.abCd <= 0) {
      P.abT = s.shDur; P.abCd = s.shCd; snd('sine', 300, 900, 0.4, 0.2);
      if (U.nova) {
        for (var i = EB.list.length - 1; i >= 0; i--) if (EB.list[i].p.distanceTo(P.pos) < 70) { spark(EB.list[i].p, 0xff44ee, 3); EB.list.splice(i, 1); }
      }
    }
    muzL.visible = muzR.visible = P.muz > 0;
    shieldMesh.material.opacity = P.abT > 0 ? 0.14 + 0.06 * Math.sin(S.time * 20) : 0;
    shieldMesh.rotation.y += dt;
    cam.position.copy(P.pos); cam.quaternion.copy(P.q);
    if (S.shake > 0) { S.shake -= dt; cam.position.x += rnd(-0.3, 0.3) * S.shake * 3; cam.position.y += rnd(-0.3, 0.3) * S.shake * 3; }
  }
  function volley(s, fwd) {
    P.fireT = 0.13 / s.rate;
    if (!(U.over && P.abT > 0)) P.heat += 6 * s.heat;
    if (P.heat >= 100) { P.heat = 100; P.over = true; msg('OVERHEAT', 1.2); snd('sawtooth', 400, 80, 0.5, 0.15); }
    for (var g = 0; g < s.guns; g++) {
      for (var side = -1; side <= 1; side += 2) {
        var ox = side * (1.1 + g * 1.6), oy = -0.85 - g * 0.25;
        for (var k = -s.spread; k <= s.spread; k++) {
          var a = k * 0.03;
          var d = new T.Vector3(Math.sin(a) * 1, 0, -Math.cos(a)).applyQuaternion(P.q).normalize();
          var p = new T.Vector3(ox, oy, -2.4).applyQuaternion(P.q).add(P.pos);
          PB.list.push({ p: p, d: d, spd: 360 * s.velo, life: 2.6, dmg: s.dmg * (Math.random() < s.crit ? 2 : 1), pierce: s.pierce, hit: [] });
        }
      }
    }
    P.muz = 0.05;
    snd('square', 880, 220, 0.07, 0.05);
  }
  function hurt(d, cont) {
    if (P.inv > 0 || S.mode !== 'play' || A._god) return;
    if (P.abT > 0) d *= 1 - st().shAbs;
    P.hull -= d; S.hitT = cont ? Math.max(S.hitT, 0.15) : 0.35; if (!cont) { S.shake = 0.25; snd('sawtooth', 160, 50, 0.25, 0.2); }
    if (P.hull <= 0) die();
  }
  function die() {
    burst(P.pos.clone().addScaledVector(V1.copy(ZF).applyQuaternion(P.q), 6), 0xb9c2cf, 50, 18);
    boom(0.6, 1.2);
    S.lives--;
    if (S.lives < 0) { S.mode = 'over'; S.overT = 0; saveBest(); clearRun(); return; }
    var s = st();
    P.hull = s.maxHull; P.heat = 0; P.over = false; P.inv = 2.5;
    EB.list.length = 0;
    P.pos.set(0, 0, 40); P.q.identity(); P.av.set(0, 0, 0);
    msg('SHIP LOST  ' + Math.max(0, S.lives) + ' LEFT', 2);
    saveRun();
  }

  // ── Projectiles + hits ────────────────────────────────────────────────────
  function segSphere(p0, d, len, c, r) {   // returns hit distance along the segment, or -1
    var m = V3.copy(p0).sub(c), b = m.dot(d), cc = m.lengthSq() - r * r;
    if (cc > 0 && b > 0) return -1;
    var disc = b * b - cc; if (disc < 0) return -1;
    var t = -b - Math.sqrt(disc); if (t < 0) t = 0;
    return t <= len ? t : -1;
  }
  function updBolts(dt, s) {
    var i, j;
    for (i = PB.list.length - 1; i >= 0; i--) {
      var b = PB.list[i], len = b.spd * dt, dead = false;
      b.life -= dt;
      // find the nearest thing along this step
      var bestT = 1e9, bestO = null, bestK = null;
      for (j = 0; j < invaders.length; j++) {
        var v = invaders[j]; if (v.hp <= 0 || b.hit.indexOf(v) >= 0) continue;
        var t = segSphere(b.p, b.d, len, v.p, v.rad);
        if (t >= 0 && t < bestT) { bestT = t; bestO = v; bestK = 'inv'; }
      }
      if (ufo) { var tu = segSphere(b.p, b.d, len, ufo.mesh.position, 11); if (tu >= 0 && tu < bestT) { bestT = tu; bestO = ufo; bestK = 'ufo'; } }
      if (boss) boss.parts.forEach(function (p) {
        if (p.core && p.hp <= 0) return; if (p.hidden) return; if (b.hit.indexOf(p) >= 0) return;
        var tb = segSphere(b.p, b.d, len, p.mesh.position, p.plate ? 8.5 : p.rad);
        if (tb >= 0 && tb < bestT) { bestT = tb; bestO = p; bestK = p.plate ? 'plate' : 'boss'; }
      });
      for (j = 0; j < EB.list.length; j++) {
        if (!EB.list[j].hp) continue;
        var to = segSphere(b.p, b.d, len, EB.list[j].p, 4); if (to >= 0 && to < bestT) { bestT = to; bestO = EB.list[j]; bestK = 'orb'; }
      }
      if (bestO) {
        var hp = V2.copy(b.p).addScaledVector(b.d, bestT);
        if (bestK === 'plate') { spark(hp, 0xffffff, 3); dead = true; snd('square', 1200, 900, 0.03, 0.03); }
        else {
          if (bestK === 'inv') hitInvader(bestO, b.dmg, hp, s);
          else if (bestK === 'orb') {
            bestO.hp -= b.dmg; spark(hp, 0x66ff66, 2);
            if (bestO.hp <= 0) { burst(bestO.p, 0x66ff66, 10, 8, 0.7); S.score += 10 * S.sector; EB.list.splice(EB.list.indexOf(bestO), 1); snd('square', 900, 300, 0.1, 0.06); }
          }
          else if (bestK === 'ufo') { ufo.hp -= b.dmg; spark(hp, 0xffffff, 3); if (ufo.hp <= 0) killUfo(); }
          else { bestO.hp -= b.dmg; bestO.flash = 0.06; spark(hp, 0xffff88, 2); }
          b.hit.push(bestO);
          if (b.pierce-- <= 0) dead = true;
        }
      }
      b.p.addScaledVector(b.d, len);
      if (dead || b.life <= 0) PB.list.splice(i, 1);
    }
    for (i = EB.list.length - 1; i >= 0; i--) {
      var e = EB.list[i]; if (!e) continue;   // dying clears the list mid-loop
      e.t += dt;
      if (e.seek && e.t < e.seek) {           // seeker orb: turns slowly, gives up after a while
        V1.copy(P.pos).sub(e.p).normalize().multiplyScalar(e.v.length());
        e.v.lerp(V1, Math.min(1, dt * 1.1));
      }
      if (e.fuse && e.t >= e.fuse) {          // flak shell: bursts into a cone of shards
        EB.list.splice(i, 1); burst(e.p, 0xc77dff, 8, 8, 0.6); boom(0.15, 0.25);
        coneShots(e.p, 10, 0.2, 85, e.dmg * 0.7, 0.8, EC.flak);
        continue;
      }
      var ev = V1.copy(e.v);
      if (e.side) ev.addScaledVector(e.side, Math.cos(e.t * 4) * 42);   // snaking shot
      var l2 = ev.length() * dt;
      e.d.copy(ev).normalize();
      e.life -= dt; e.rx = (e.rx || 0) + dt * 9; e.ry = (e.ry || 0) + dt * 7;
      if (segSphere(e.p, e.d, l2, P.pos, 3.4) >= 0) { hurt(e.dmg); spark(e.p, e.c.getHex(), 4); EB.list.splice(i, 1); continue; }
      e.p.addScaledVector(e.d, l2);
      if (e.life <= 0 || e.p.z > BZMAX + 60) EB.list.splice(i, 1);
    }
  }
  function hitInvader(v, dmg, at, s) {
    v.hp -= dmg; v.flash = 0.07; spark(at, 0xffffff, 2);
    if (v.hp <= 0) killInvader(v, s);
    else snd('square', 700, 500, 0.03, 0.03);
    if (U.arc) {
      var near = null, nd = 40;
      invaders.forEach(function (o) { if (o !== v && o.hp > 0) { var dd = o.p.distanceTo(v.p); if (dd < nd) { nd = dd; near = o; } } });
      if (near) { near.hp -= dmg * 0.5 * U.arc; near.flash = 0.07; spark(near.p, 0x88ccff, 2); if (near.hp <= 0) killInvader(near, s); }
    }
  }
  function killInvader(v, s) {
    if (v.dead) return; v.dead = true; v.hp = 0;
    S.score += v.d.pts * S.sector; S.kills++;
    burst(v.p, v.d.col, 16, 10);
    boom(0.18, 0.35);
    if (s.vent) P.heat = Math.max(0, P.heat - s.vent);
  }
  function killUfo() {
    var pts = [100, 150, 200, 300][Math.floor(Math.random() * 4)] * S.sector;
    S.score += pts; msg('BONUS ' + pts + '  +15 HULL', 1.8);
    P.hull = Math.min(st().maxHull, P.hull + 15);
    burst(ufo.mesh.position, 0xffffff, 26, 14); boom(0.4, 0.6);
    scene.remove(ufo.mesh); ufo = null;
  }
  function spark(p, col, n) { burst(p, col, n, 6, 0.35); }
  function burst(p, col, n, spd, size) {
    var c = new T.Color(col);
    for (var i = 0; i < n && debris.list.length < debris.n; i++) {
      debris.list.push({ p: p.clone(), v: new T.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(0.3, 1) * spd * 3), life: rnd(0.5, 1.1), s: size || rnd(0.8, 1.8), s0: 0, c: c, rx: rnd(0, 6), ry: rnd(0, 6) });
    }
  }
  function updDebris(dt) {
    for (var i = debris.list.length - 1; i >= 0; i--) {
      var d = debris.list[i];
      if (!d.s0) d.s0 = d.s;
      d.life -= dt; d.p.addScaledVector(d.v, dt); d.v.multiplyScalar(1 - dt * 1.5); d.rx += dt * 4; d.ry += dt * 3;
      d.s = d.s0 * Math.max(0, Math.min(1, d.life * 2));
      if (d.life <= 0) debris.list.splice(i, 1);
    }
  }

  // ── Invaders ──────────────────────────────────────────────────────────────
  function updInvaders(dt) {
    var i, alive = invaders.filter(function (v) { return v.hp > 0; });
    // formation march (step, step, step... edge: advance + turn round)
    if (F && !boss) {
      var form = alive.filter(function (v) { return !v.free && v.st !== 'dive'; });
      var cnt = invaders.filter(function (v) { return !v.free && v.hp > 0; }).length;
      F.t -= dt;
      if (F.t <= 0 && cnt) {
        F.t = Math.max(0.06, F.iv0 * (0.22 + 0.78 * cnt / F.total));
        var minC = 99, maxC = -1;
        invaders.forEach(function (v) { if (!v.free && v.hp > 0) { minC = Math.min(minC, v.c); maxC = Math.max(maxC, v.c); } });
        var hw = 6.5, nx = F.x + F.dir * STEP;
        var lo = nx + (minC - (F.cols - 1) / 2) * SX - hw, hi = nx + (maxC - (F.cols - 1) / 2) * SX + hw;
        if (hi > XLIM || lo < -XLIM) { F.z += ADV; F.dir = -F.dir; } else F.x = nx;
        F.frame ^= 1;
        invaders.forEach(function (v) { if (!v.free) v.mesh.geometry = typeGeo(v.type, F.frame); });
        snd('square', F.frame ? 98 : 82, 60, 0.09, 0.12);
        if (F.z >= BREACH_Z) breach();
      }
      // firing
      S.fireAcc += dt * F.spec.fire * (0.5 + 0.5 * Math.min(1, form.length / 10));
      while (S.fireAcc >= 1 && form.length) {
        S.fireAcc -= 1;
        var sh = form[Math.floor(Math.random() * form.length)];
        var dmg = 10 + 3 * S.sector;
        if (sh.d.gun) fan(sh.p, 3, 0.06, F.spec.bolt, dmg); else eShot(sh.p, aimAt(sh.p, F.spec.bolt, 8, V1), dmg);
        snd('square', 260, 120, 0.08, 0.04);
      }
      // divers
      if (F.spec.dive) {
        S.diveT -= dt;
        if (S.diveT <= 0 && form.length > 2) {
          var dv = form[Math.floor(Math.random() * form.length)];
          dv.st = 'dive'; dv.t = 0; aimAt(dv.p, 48 + 8 * S.sector, 0, dv.v);
          S.diveT = F.spec.dive * rnd(0.7, 1.3);
          snd('sawtooth', 600, 200, 0.5, 0.06);
        }
      }
    }
    for (i = 0; i < invaders.length; i++) {
      var v = invaders[i];
      if (v.hp <= 0) continue;
      if (v.st === 'f' && !v.free) { slotPos(v, V1); v.p.lerp(V1, Math.min(1, dt * 18)); }
      else if (v.st === 'dive') {
        v.t += dt;
        var want = V1.copy(P.pos).sub(v.p).normalize().multiplyScalar(v.v.length());
        if (v.p.z < P.pos.z - 25) v.v.lerp(want, Math.min(1, dt * 0.9));
        v.p.addScaledVector(v.v, dt);
        if (v.p.distanceTo(P.pos) < v.rad + 2.5) { hurt(25 + 3 * S.sector); killInvader(v, st()); continue; }
        if (v.p.z > P.pos.z + 30 || v.t > 9 || v.p.z > BZMAX + 40) {
          if (v.free) { v.hp = 0; v.dead = true; } else v.st = 'ret';
        }
      } else if (v.st === 'ret') {
        slotPos(v, V1);
        V2.copy(V1).sub(v.p); var dl = V2.length();
        if (dl < 4) v.st = 'f'; else v.p.addScaledVector(V2.normalize(), Math.min(dl, 140 * dt));
      }
      v.mesh.position.copy(v.p);
      if (v.st === 'dive') v.mesh.lookAt(P.pos); else v.mesh.rotation.set(0, 0, 0);
      v.mesh.material = v.flash > 0 ? FLASH : matVox; v.flash -= dt;
    }
    for (i = invaders.length - 1; i >= 0; i--) if (invaders[i].hp <= 0) { scene.remove(invaders[i].mesh); invaders.splice(i, 1); }
    // bonus saucer
    if (!boss) {
      S.ufoT -= dt;
      if (S.ufoT <= 0 && !ufo) {
        var g = geoCache.ufo || (geoCache.ufo = voxGeo(UFO_ROWS, { '#': 0xff3344, 'o': 0xffffff }, 1.8, 2));
        var m = new T.Mesh(g, matVox), sd = Math.random() < 0.5 ? -1 : 1;
        m.position.set(-sd * (BX + 30), BY - 6, Math.max(F.z - 30, -450)); scene.add(m);
        ufo = { mesh: m, dir: sd, hp: 4 * (1 + 0.5 * (S.sector - 1)) };
        S.ufoT = rnd(28, 42);
      }
    }
    if (ufo) {
      ufo.mesh.position.x += ufo.dir * 34 * dt; ufo.mesh.rotation.y += dt * 2;
      if (Math.abs(ufo.mesh.position.x) > BX + 40) { scene.remove(ufo.mesh); ufo = null; }
      else if (Math.random() < dt * 3) snd('sine', 660, 640, 0.08, 0.03);
    }
  }
  var FLASH = new T.MeshBasicMaterial({ color: 0xffffff });
  function breach() {
    S.breachT = 2; msg('BREACH!  -1 LIFE', 2.2); boom(0.7, 1);
    S.lives--;
    if (S.lives < 0) { S.mode = 'over'; S.overT = 0; saveBest(); clearRun(); return; }
    F.z = FORM_Z0 + 80; F.iv0 *= 1.05;
    saveRun();
  }

  // ── Flow: waves, cards, bosses ────────────────────────────────────────────
  function updFlow(dt) {
    if (S.clearT > 0) {
      S.clearT -= dt;
      if (S.clearT <= 0) openCards(S.wave === 5);
      return;
    }
    if (boss) {
      var cores = boss.parts.filter(function (p) { return p.core; });
      cores.forEach(function (p) {
        if (p.hp <= 0 && !p.gone) {
          p.gone = true; burst(p.mesh.position, boss.def.col, 80, 22); burst(p.mesh.position, boss.def.acc, 40, 14); boom(0.9, 1.6); S.shake = 0.6;
          p.mesh.visible = false;
        }
        p.mesh.material.emissive.setHex(p.flash > 0 ? 0x666666 : 0x000000); p.flash -= dt;
      });
      if (cores.every(function (p) { return p.hp <= 0; })) {
        S.score += 5000 * S.sector;
        invaders.forEach(function (v) { if (v.hp > 0) { v.hp = 0; burst(v.p, v.d.col, 10, 8); } });
        EB.list.length = 0;
        boss.parts.forEach(function (p) { scene.remove(p.mesh); }); boss = null;
        beams.forEach(function (b) { scene.remove(b.mesh); }); beams = [];
        banner(S.sector === 5 ? 'THE SWARM IS BROKEN' : 'SECTOR ' + S.sector + ' CLEAR');
        S.clearT = 2.6;
      }
      return;
    }
    if (!invaders.length) {
      if (ufo) { scene.remove(ufo.mesh); ufo = null; }
      S.score += 250 * S.sector;
      banner('WAVE CLEAR');
      S.clearT = 1.6;
    }
  }
  function openCards(rare) {
    if (rare && S.sector === 5) { S.mode = 'win'; S.overT = 0; S.score += S.lives * 2500; saveBest(); clearRun(); return; }
    var pool = (rare ? RARES : CARDS).filter(function (c) { return U[c.id] < c.max; });
    var pick = [];
    while (pick.length < 3 && pool.length) pick.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    S.cards = pick; S.rare = rare; S.sel = 1; S.mode = 'card'; S.cardDelay = 0.6; mouse.freshR = false; just = {};
    PB.list.length = 0; EB.list.length = 0;
    saveRun();
  }
  function takeCard(c) {
    U[c.id]++;
    var s = st();
    if (c.id === 'hull') P.hull = s.maxHull;
    if (c.id === 'patch') P.hull = Math.min(s.maxHull, P.hull + 60);
    if (c.id === 'life') S.lives++;
    snd('square', 520, 1040, 0.25, 0.15);
    S.cards = null; S.mode = 'play';
    if (S.wave === 5) { S.sector++; S.wave = 1; P.hull = Math.min(s.maxHull, P.hull + 40); } else S.wave++;
    P.heat = 0; P.over = false; P.inv = 1.5;
    startWave();
  }

  // ── Main tick ─────────────────────────────────────────────────────────────
  function tick(dt) {
    pollPad();
    if (just.Escape) {
      if (S.mode === 'play') { S.mode = 'pause'; S.sel = 0; }
      else if (S.mode === 'pause') S.mode = 'play';
      else if (S.mode === 'title' || S.mode === 'over' || S.mode === 'win') { A.stop(); return; }
    }
    if (S.mode === 'title') tickTitle(dt);
    else if (S.mode === 'play') {
      var s = st();
      S.time += dt;
      updPlayer(dt, s);
      updInvaders(dt);
      if (boss) { updBoss(dt); updBeams(dt); }
      updBolts(dt, s);
      updFlow(dt);
      S.saveT = (S.saveT || 0) - dt; if (S.saveT <= 0) saveRun();
      S.bannerT -= dt; S.msgT -= dt; S.hitT -= dt; S.limitT -= dt; S.breachT -= dt;
    } else if (S.mode === 'card') tickCards(dt);
    else if (S.mode === 'pause') tickPause();
    else if (S.mode === 'over' || S.mode === 'win') {
      S.overT += dt;
      if (S.overT > 1.2 && (just.Space || just.Enter || mouse.freshR || mouse.click)) { newRun(); }
    }
    updDebris(dt);
    stars.position.copy(cam.position);
    just = {}; mouse.click = null; mouse.freshR = false;
  }
  function tickTitle(dt) {
    S.t = (S.t || 0) + dt;
    cam.position.set(Math.sin(S.t * 0.15) * 30, 4 + Math.sin(S.t * 0.2) * 8, 40);
    scrollTunnel(dt * 18);
    cam.quaternion.setFromEuler(E1.set(0.02, Math.sin(S.t * 0.15) * 0.15, Math.sin(S.t * 0.1) * 0.05));
    F.t -= dt;
    if (F.t <= 0) {
      F.t = 0.5; var nx = F.x + F.dir * STEP;
      if (Math.abs(nx) + (F.cols - 1) / 2 * SX + 6 > XLIM) F.dir = -F.dir; else F.x = nx;
      F.frame ^= 1; invaders.forEach(function (v) { v.mesh.geometry = typeGeo(v.type, F.frame); });
    }
    invaders.forEach(function (v) { slotPos(v, v.p); v.mesh.position.copy(v.p); });
    var sv = S.saved, go = just.Space || just.Enter || mouse.freshR;
    if (!sv) { if (go || mouse.click) newRun(); return; }
    if (just.KeyW || just.ArrowUp || just.KeyS || just.ArrowDown) S.sel = S.sel ? 0 : 1;
    if (mouse.click) for (var i = 0; i < 2; i++) if (Math.abs(mouse.click.y - (titleY(i) + 3)) < 7 && Math.abs(mouse.click.x - W / 2) < 130) { S.sel = i; go = true; }
    if (go) { if (S.sel) newRun(); else resumeRun(sv); }
  }
  function titleTop() { return H < 260 ? 6 : Math.round(H * 0.14); }
  function titleY(i) { return titleTop() + 154 + i * 12; }
  function tickCards(dt) {
    S.cardDelay -= dt;
    if (S.cardDelay > 0) return;
    var n = S.cards.length;
    if (!n) { S.mode = 'play'; S.wave === 5 ? (S.sector++, S.wave = 1) : S.wave++; startWave(); return; }
    if (just.KeyA || just.ArrowLeft) S.sel = (S.sel + n - 1) % n;
    if (just.KeyD || just.ArrowRight) S.sel = (S.sel + 1) % n;
    if (just.Digit1 && n > 0) return takeCard(S.cards[0]);
    if (just.Digit2 && n > 1) return takeCard(S.cards[1]);
    if (just.Digit3 && n > 2) return takeCard(S.cards[2]);
    var hover = cardAt(mouse.x, mouse.y); if (hover >= 0 && (mouse.moved !== mouse.x + mouse.y)) { S.sel = hover; mouse.moved = mouse.x + mouse.y; }
    if (mouse.click) { var c = cardAt(mouse.click.x, mouse.click.y); if (c >= 0) return takeCard(S.cards[c]); }
    if (just.Space || just.Enter || mouse.freshR) return takeCard(S.cards[S.sel]);
  }
  function cardRects() {
    var n = S.cards.length, cw = Math.min(130, Math.floor((W - 40) / 3)), ch = 96, gap = 10;
    var x0 = Math.round(W / 2 - (n * cw + (n - 1) * gap) / 2), y0 = Math.round(H / 2 - ch / 2 + 6);
    var out = []; for (var i = 0; i < n; i++) out.push({ x: x0 + i * (cw + gap), y: y0, w: cw, h: ch });
    return out;
  }
  function cardAt(x, y) { var r = cardRects(); for (var i = 0; i < r.length; i++) if (x >= r[i].x && x <= r[i].x + r[i].w && y >= r[i].y && y <= r[i].y + r[i].h) return i; return -1; }
  var PAUSE_ITEMS = ['RESUME', 'INVERT PITCH', 'SAVE AND QUIT'];
  function tickPause() {
    if (just.KeyW || just.ArrowUp) S.sel = (S.sel + 2) % 3;
    if (just.KeyS || just.ArrowDown) S.sel = (S.sel + 1) % 3;
    if (just.PadBack) { S.mode = 'play'; return; }
    var pick = -1;
    if (just.Space || just.Enter) pick = S.sel;
    if (mouse.click) for (var i = 0; i < 3; i++) { var y = H / 2 - 10 + i * 14; if (Math.abs(mouse.click.y - (y + 3)) < 7) pick = i; }
    if (pick === 0) S.mode = 'play';
    else if (pick === 1) { settings.invert = !settings.invert; try { localStorage.setItem('aegis_arcade_invert', settings.invert ? '1' : '0'); } catch (e) {} }
    else if (pick === 2) { saveBest(); A.stop(); }
  }

  // ── HUD ───────────────────────────────────────────────────────────────────
  var C = { w: '#ffffff', g: '#5f6', y: '#ffe14a', r: '#ff4455', c: '#4df', m: '#f5c', o: '#ffa033', d: '#8a8fa8' };
  function bar(x, y, w, h, f, col, back) {
    hud.fillStyle = back || '#222538'; hud.fillRect(x, y, w, h);
    hud.fillStyle = col; hud.fillRect(x, y, Math.round(w * Math.max(0, Math.min(1, f))), h);
  }
  function pad6(n) { return ('000000' + Math.floor(n)).slice(-6); }
  function clock(t) { var m = Math.floor(t / 60), s = Math.floor(t % 60); return m + ':' + (s < 10 ? '0' : '') + s; }
  function drawHud() {
    hud.clearRect(0, 0, W, H);
    if (S.mode === 'title') return drawTitle();
    var s = st();
    // damage / shield frame
    if (S.hitT > 0) { hud.fillStyle = 'rgba(255,40,60,' + Math.min(0.5, S.hitT) + ')'; frame(4); }
    if (P.abT > 0) { hud.fillStyle = 'rgba(80,170,255,0.45)'; frame(2); }
    // crosshair
    var cx = Math.round(W / 2), cy = Math.round(H / 2);
    hud.fillStyle = P.over ? C.r : '#fff';
    hud.fillRect(cx - 6, cy, 4, 1); hud.fillRect(cx + 3, cy, 4, 1); hud.fillRect(cx, cy - 6, 1, 4); hud.fillRect(cx, cy + 3, 1, 4);
    // top bar
    text('SCORE', 6, 5, C.d); text(pad6(S.score), 6, 14, C.w);
    text('HI', 50, 5, C.d); text(pad6(Math.max(best(), S.score)), 50, 14, C.y);
    if (boss) {
      var hp = bossCoreHp();
      text(boss.def.name, W / 2, 5, C.r, 1, 'c');
      bar(Math.round(W / 2 - 80), 15, 160, 4, hp[0] / hp[1], C.r);
      if (boss.gun) text(GUNS[boss.gun].name, W / 2, 23, C.o, 1, 'c');
    } else text('SECTOR ' + S.sector + '  WAVE ' + S.wave + '/4', W / 2, 5, C.w, 1, 'c');
    text(clock(S.time), W - 6, 5, C.d, 1, 'r');
    for (var i = 0; i < Math.min(S.lives, 8); i++) lifeIcon(W - 12 - i * 11, 15);
    // bottom
    text('HULL', 6, H - 20, C.d); bar(6, H - 10, 70, 4, P.hull / s.maxHull, P.hull / s.maxHull < 0.3 ? C.r : C.g);
    text(P.over ? 'OVERHEAT' : 'HEAT', W - 6, H - 20, P.over ? (Math.sin(S.time * 18) > 0 ? C.r : C.y) : C.d, 1, 'r');
    bar(W - 76, H - 10, 70, 4, P.heat / 100, P.over ? C.r : P.heat > 70 ? C.o : C.y);
    var ab = P.abT > 0 ? 'SHIELD UP' : P.abCd > 0 ? 'SHIELD ' + Math.ceil(P.abCd) : 'SHIELD READY';
    text(ab, 84, H - 20, P.abT > 0 ? C.c : P.abCd > 0 ? C.d : C.c);
    bar(84, H - 10, 50, 4, P.abT > 0 ? P.abT / s.shDur : 1 - P.abCd / s.shCd, C.c);
    // how close the swarm is to breaking through
    if (F && !boss && invaders.length) {
      var f = (F.z - FORM_Z0) / (BREACH_Z - FORM_Z0);
      text('SWARM', W - 6, H - 34, f > 0.75 ? C.r : C.d, 1, 'r'); bar(W - 76, H - 25, 34, 3, f, f > 0.75 ? C.r : C.m);
    }
    // off-screen pointer to the swarm / boss
    var tgt = boss ? (boss.parts.filter(function (p) { return p.core && p.hp > 0; })[0] || {}).mesh : null;
    var tp = tgt ? tgt.position : (F && invaders.length ? V2.set(F.x, F.y, F.z) : null);
    if (tp) pointer(tp);
    if (S.mode !== 'play') S.bannerT = S.msgT = S.limitT = 0;
    if (S.bannerT > 0) text(S.banner, W / 2, H * 0.3, C.y, 2, 'c');
    if (S.msgT > 0) text(S.msg, W / 2, H * 0.3 + 22, C.r, 1, 'c');
    if (S.mode === 'card') drawCards();
    if (S.mode === 'pause') drawPause();
    if (S.mode === 'over' || S.mode === 'win') drawOver();
  }
  function frame(t) { hud.fillRect(0, 0, W, t); hud.fillRect(0, H - t, W, t); hud.fillRect(0, 0, t, H); hud.fillRect(W - t, 0, t, H); }
  function lifeIcon(x, y) {
    hud.fillStyle = '#b9c2cf';
    hud.fillRect(x + 3, y, 2, 2); hud.fillRect(x + 2, y + 2, 4, 2); hud.fillRect(x, y + 4, 8, 2); hud.fillStyle = '#ff8a00'; hud.fillRect(x + 3, y + 2, 2, 3);
  }
  function pointer(p) {
    V3.copy(p).project(cam);
    var behind = V3.z > 1;
    var inView = !behind && Math.abs(V3.x) < 0.95 && Math.abs(V3.y) < 0.9;
    if (inView) return;
    var x = V3.x, y = V3.y; if (behind) { x = -x; y = -y; }
    var a = Math.atan2(-y, x), r = Math.min(W, H) * 0.42;
    var px = W / 2 + Math.cos(a) * r, py = H / 2 + Math.sin(a) * r;
    hud.fillStyle = boss ? C.r : C.m;
    for (var i = 0; i < 4; i++) {
      var ox = Math.cos(a) * (3 - i) * 2, oy = Math.sin(a) * (3 - i) * 2, pw = i + 1;
      for (var k = -pw; k <= pw; k++) hud.fillRect(Math.round(px + ox - Math.sin(a) * k), Math.round(py + oy + Math.cos(a) * k), 1, 1);
    }
  }
  function panel(x, y, w, h, border) {
    hud.fillStyle = 'rgba(5,3,14,0.88)'; hud.fillRect(x, y, w, h);
    hud.fillStyle = border; hud.fillRect(x, y, w, 1); hud.fillRect(x, y + h - 1, w, 1); hud.fillRect(x, y, 1, h); hud.fillRect(x + w - 1, y, 1, h);
  }
  function drawCards() {
    if (!S.cards.length) return;
    text(S.rare ? 'BOSS SALVAGE - PICK ONE' : 'PICK AN UPGRADE', W / 2, H / 2 - 64, S.rare ? C.m : C.y, 1, 'c');
    cardRects().forEach(function (r, i) {
      var c = S.cards[i], on = i === S.sel;
      panel(r.x, r.y, r.w, r.h, on ? (S.rare ? C.m : C.y) : '#555a77');
      if (on) { hud.fillStyle = S.rare ? C.m : C.y; hud.fillRect(r.x, r.y, r.w, 2); }
      text(String(i + 1), r.x + 5, r.y + 5, C.d);
      text(c.name, r.x + r.w / 2, r.y + 16, S.rare ? C.m : C.c, 1, 'c');
      var lv = U[c.id]; if (c.max < 99) text(lv + '/' + c.max, r.x + r.w - 5, r.y + 5, C.d, 1, 'r');
      wrap(c.desc, Math.floor((r.w - 10) / 6)).forEach(function (l, k) { text(l, r.x + 6, r.y + 34 + k * 10, C.w); });
    });
    text('1 2 3 / A D + SPACE / CLICK', W / 2, H / 2 + 62, C.d, 1, 'c');
  }
  function drawPause() {
    panel(Math.round(W / 2 - 80), Math.round(H / 2 - 36), 160, 82, C.y);
    text('PAUSED', W / 2, H / 2 - 28, C.y, 1, 'c');
    PAUSE_ITEMS.forEach(function (t, i) {
      var l = i === 1 ? t + ': ' + (settings.invert ? 'ON' : 'OFF') : t;
      text((S.sel === i ? '> ' : '  ') + l, W / 2, H / 2 - 10 + i * 14, S.sel === i ? C.w : C.d, 1, 'c');
    });
    text('YOUR RUN IS SAVED', W / 2, H / 2 + 34, C.d, 1, 'c');
  }
  function drawOver() {
    var win = S.mode === 'win';
    panel(Math.round(W / 2 - 110), Math.round(H / 2 - 56), 220, 120, win ? C.g : C.r);
    text(win ? 'RUN COMPLETE' : 'GAME OVER', W / 2, H / 2 - 46, win ? C.g : C.r, 2, 'c');
    text('SCORE ' + S.score, W / 2, H / 2 - 18, C.w, 1, 'c');
    text('BEST  ' + Math.max(best(), S.score), W / 2, H / 2 - 6, C.y, 1, 'c');
    text((win ? 'ALL 5 SECTORS' : 'SECTOR ' + S.sector + ' WAVE ' + Math.min(S.wave, 4) + (S.wave === 5 ? ' BOSS' : '')) + '  ' + clock(S.time), W / 2, H / 2 + 6, C.d, 1, 'c');
    text('KILLS ' + S.kills, W / 2, H / 2 + 18, C.d, 1, 'c');
    if (S.overT > 1.2) { text('SPACE / CLICK: NEW RUN', W / 2, H / 2 + 36, C.w, 1, 'c'); text('ESC: BACK TO MENU', W / 2, H / 2 + 48, C.d, 1, 'c'); }
  }
  function drawTitle() {
    var y = titleTop();
    hud.fillStyle = 'rgba(5,3,14,0.72)'; hud.fillRect(Math.round(W / 2 - 150), y - 10, 300, 196);
    text('ARCADE', W / 2, y, C.g, 4, 'c');
    text('AEGIS OPS  -  SWARM RUN', W / 2, y + 34, C.y, 1, 'c');
    var rows = [['W / S', 'PITCH' + (settings.invert ? ' (INVERTED)' : '')], ['A / D', 'TURN'], ['Q / E', 'BANK'], ['LEFT / RIGHT CLICK', 'FIRE BOTH GUNS'], ['SPACE', 'SHIELD'], ['ESC', 'PAUSE']];
    rows.forEach(function (r, i) { text(r[0], W / 2 - 8, y + 54 + i * 11, C.c, 1, 'r'); text(r[1], W / 2 + 8, y + 54 + i * 11, C.w); });
    text('5 SECTORS  5 BOSSES  ABOUT 30 MINUTES', W / 2, y + 126, C.d, 1, 'c');
    text('STANDARD SHIP. UPGRADES ARE FOUND IN THE RUN.', W / 2, y + 137, C.d, 1, 'c');
    if (S.saved) {
      ['CONTINUE: SECTOR ' + S.saved.sector + (S.saved.wave === 5 ? ' BOSS' : ' WAVE ' + S.saved.wave) + '  ' + S.saved.score, 'NEW RUN (ERASES THE SAVE)'].forEach(function (t, i) {
        text((S.sel === i ? '> ' : '  ') + t, W / 2, titleY(i), S.sel === i ? C.y : C.d, 1, 'c');
      });
    } else text('LEAVE ANY TIME: YOUR RUN IS SAVED.', W / 2, y + 148, C.d, 1, 'c');
    if (!S.saved && Math.sin(S.t * 5) > -0.3) text('SPACE / CLICK TO LAUNCH', W / 2, y + 164, C.y, 1, 'c');
    text('HI ' + pad6(best()) + '    ESC: BACK', W / 2, H - 14, C.d, 1, 'c');
  }

  // ── Loop + public API ─────────────────────────────────────────────────────
  function render() {
    if (PB) { flushPool(PB, true); flushPool(EB, false); flushPool(debris, false); }
    R.render(scene, cam);
    drawHud();
  }
  function loop(t) {
    if (!A.active) return;
    raf = requestAnimationFrame(loop);
    var dt = Math.min(0.05, Math.max(0, (t - last) / 1000)); last = t;
    if (manual) return;
    tick(dt); render();
  }
  function demo() {
    clearEnemies();
    F = { x: 0, y: 8, z: -260, dir: 1, t: 0.5, iv0: 0.5, frame: 0, cols: 8, rows: 4, spec: waveSpec(1, 1), total: 32 };
    var types = ['spiker', 'manta', 'manta', 'eye'];
    for (var r = 0; r < 4; r++) for (var c = 0; c < 8; c++) {
      var m = new T.Mesh(typeGeo(types[r], 0), matVox), v = { type: types[r], d: TYPES[types[r]], hp: 1, mesh: m, c: c, r: r, st: 'f', p: new T.Vector3() };
      slotPos(v, v.p); m.position.copy(v.p); scene.add(m); invaders.push(v);
    }
  }
  A.start = function (o) {
    opts = o || {};
    if (!built) build();
    resize();
    keys = {}; just = {}; mouse.fire = mouse.fireL = mouse.fireR = false;
    S = { mode: 'title', t: 0, sel: 0, saved: loadRun() }; U = {}; CARDS.concat(RARES).forEach(function (c) { U[c.id] = 0; });
    P = { pos: new T.Vector3(0, 0, 40), q: new T.Quaternion(), av: new T.Vector3(), hull: 100, heat: 0, abT: 0, abCd: 0, muz: 0 };
    if (PB) { PB.list.length = 0; EB.list.length = 0; debris.list.length = 0; }
    demo();
    root.style.display = 'block';
    if (touch.el) touch.el.style.display = 'block';
    A.active = true; last = performance.now();
    if (ac && ac.state !== 'running') ac.resume();
    cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
  };
  A.stop = function () {
    if (!A.active) return;
    saveRun();
    A.active = false; cancelAnimationFrame(raf);
    root.style.display = 'none';
    clearEnemies();
    keys = {}; mouse.fire = mouse.fireL = mouse.fireR = false;
    if (ac && ac.state === 'running') ac.suspend();
    if (opts.onExit) opts.onExit();
  };

  // Test hooks (local only: the arcade has no rewards, so nothing here touches an account)
  if (window.__SA_DEBUG) A._dbg = {
    manual: function (on) { manual = !!on; },
    step: function (n, dt) { for (var i = 0; i < n; i++) { tick(dt || 1 / 30); if (!A.active) break; } render(); },
    state: function () {
      return { mode: S.mode, sector: S.sector, wave: S.wave, score: S.score, lives: S.lives, time: S.time, hull: P.hull, heat: P.heat, over: P.over,
               inv: invaders.length, boss: boss ? boss.def.name : null, bossHp: boss ? bossCoreHp()[0] : 0, pos: P.pos.toArray(), cards: S.cards ? S.cards.map(function (c) { return c.id; }) : null,
               U: JSON.parse(JSON.stringify(U)), formZ: F ? F.z : null, eb: EB.list.length, pb: PB.list.length, abT: P.abT, abCd: P.abCd, W: W, H: H };
    },
    key: function (code, down) { if (down && !keys[code]) just[code] = true; keys[code] = !!down; },
    fire: function (on) { mouse.fire = !!on; if (on) mouse.freshR = true; },
    god: function (on) { A._god = !!on; },
    shootMe: function (off) { var from = new T.Vector3(P.pos.x + off, P.pos.y, P.pos.z - 120); eShot(from, new T.Vector3(0, 0, 90), 10); },
    face: function () { P.pos.set(0, 0, PZ); P.q.identity(); P.av.set(0, 0, 0); },
    goto: function (sec, wave) { S.sector = sec; S.wave = wave; S.mode = 'play'; S.cards = null; startWave(); },
    killWave: function () { invaders.forEach(function (v) { v.hp = 0; }); if (boss) boss.parts.forEach(function (p) { if (p.core) p.hp = 0; }); },
    bossHp: function (f) { if (boss) boss.parts.forEach(function (p) { if (p.core) p.hp = p.max * f; }); },
    gun: function () { return boss ? [boss.phase, boss.gun] : null; },
    alive: function () { return invaders.filter(function (v) { return v.hp > 0; }).length; },
    pick: function (i) { if (S.cards) takeCard(S.cards[i || 0]); },
    bot: function (on) {
      // test pilot: points the nose at the nearest target (with lead) and feathers the trigger.
      // Test-only, it is never part of the game (no aim assist for players).
      if (!on) { A._bot = null; return; }
      A._bot = function (dt) {
        var tg = null, bd = 1e9;
        if (boss) boss.parts.forEach(function (p) { if (p.core && p.hp > 0) { var d = p.mesh.position.distanceTo(P.pos); if (d < bd) { bd = d; tg = p.mesh.position; } } });
        if (!tg) invaders.forEach(function (v) { if (v.hp > 0) { var d = v.p.distanceTo(P.pos) - (v.st === 'dive' ? 300 : 0); if (d < bd) { bd = d; tg = v.p; } } });
        var fire = false;
        if (tg) {
          var aim = tg.clone();
          if (A._bt === tg && dt > 0) aim.addScaledVector(tg.clone().sub(A._bp).divideScalar(dt), tg.distanceTo(P.pos) / 360);   // lead
          A._bt = tg; A._bp = tg.clone();
          var m = new T.Matrix4().lookAt(P.pos, aim, new T.Vector3(0, 1, 0));
          var q = new T.Quaternion().setFromRotationMatrix(m);
          P.q.slerp(q, Math.min(1, dt * 3));
          fire = !P.over && P.heat < 85 && V1.copy(ZF).applyQuaternion(P.q).angleTo(aim.sub(P.pos).normalize()) < 0.05;
        }
        if (P.hull < 60 && P.abCd <= 0) just.Space = true;
        return { pitch: 0, yaw: 0, roll: 0, fire: fire };
      };
    }
  };
})();
