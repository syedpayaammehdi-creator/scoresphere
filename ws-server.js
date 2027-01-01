'use strict';
const http   = require('http');
const crypto = require('crypto');
const fs     = require('fs');
const path   = require('path');
const net    = require('net');
const { createModerator } = require('./server/moderation.js');
const { createRankedService } = require('./server/ranked/service.js');
const { teamScores, noteSquad } = require('./server/ranked/score.js');
const { createSync, SNAP_HZ } = require('./server/netsync.js');
const { cleanLook } = require('./server/skin.js');
const { createSocial } = require('./server/social.js');
const { createNames } = require('./server/names.js');
const { createStore } = require('./server/store.js');
const { createRacing } = require('./server/racing.js');
const { createExplore, SNAP_HZ: EX_HZ, LEGIONS: EX_LEGIONS } = require('./server/explore.js');
const { powerOf, load: loadParts } = require('./server/power.js');
const { createSaveCheck } = require('./server/savecheck.js');

const PORT     = process.env.PORT || 8080;
const WS_GUID  = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const ROOT     = __dirname;
// Behind a reverse proxy (e.g. Caddy for HTTPS) every request comes from
// 127.0.0.1; set TRUST_PROXY=1 so rate limits use the real client address.
// On Render (which sets RENDER=true) it is on unless TRUST_PROXY=0.
const TRUST_PROXY = process.env.TRUST_PROXY === '1' ||
  (process.env.RENDER === 'true' && process.env.TRUST_PROXY !== '0');
const MIME     = {'.html':'text/html','.js':'application/javascript','.css':'text/css',
                  '.json':'application/json','.ttf':'font/ttf','.woff2':'font/woff2',
                  '.ogg':'audio/ogg','.wav':'audio/wav','.mp3':'audio/mpeg','.m4a':'audio/mp4',
                  '.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
// Only the game itself is public -- server code, data, tools and tests are not
const PUBLIC_FILES = ['/index.html', '/game.js', '/config.js'];
const PUBLIC_DIRS  = ['/music/', '/lib/', '/fonts/', '/sounds/', '/js/'];
const MAX_WS_BUFFER = 1024*1024;

// ── Persistent data ───────────────────────────────────────────────────────────
// Upstash Redis in production (Render's free disk is wiped on restart), JSON
// files in DATA_DIR otherwise. Everything is loaded into memory at startup
// (see main() at the bottom) and saved back as records change.
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, '.data');
const store = createStore({ dataDir: DATA_DIR,
  upstashUrl: process.env.UPSTASH_REDIS_REST_URL, upstashToken: process.env.UPSTASH_REDIS_REST_TOKEN });

// Browsers may only open game sockets from these pages: the itch.io player, Newgrounds,
// local development, and anything listed in ALLOWED_ORIGINS (comma-separated).
// Non-browser clients send no Origin and are still subject to auth + moderation.
const EXTRA_ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map(function (o) { return o.trim(); }).filter(Boolean);
function originAllowed(origin) {
  if (!origin) return true;
  // The downloadable version is opened from a folder, and browsers send one of these for a
  // local file. Sign-in uses a token in the message, never a cookie, so another page
  // connecting this way gets no more than any non-browser client already does.
  if (origin === 'null' || origin === 'file://') return true;
  let host;
  try { host = new URL(origin).hostname; } catch (e) { return false; }
  return host === 'localhost' || host === '127.0.0.1' || /(^|\.)itch\.zone$/.test(host) || /(^|\.)itch\.io$/.test(host) ||
         /(^|\.)hwcdn\.net$/.test(host) ||
         /(^|\.)newgrounds\.com$/.test(host) || /(^|\.)ungrounded\.net$/.test(host) ||   // Newgrounds page + its game iframe host
         EXTRA_ORIGINS.indexOf(origin) !== -1;
}

// Admin API token: ADMIN_TOKEN in production (then the admin API is reachable
// remotely over HTTPS with that token); otherwise a local file, loopback only.
let adminToken = process.env.ADMIN_TOKEN || '';
const ADMIN_REMOTE = !!adminToken;
if (!adminToken) {
  const ADMIN_FILE = path.join(DATA_DIR, 'admin-token');
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  try { adminToken = fs.readFileSync(ADMIN_FILE, 'utf8').trim(); } catch (e) {}
  if (!adminToken) { adminToken = crypto.randomBytes(24).toString('hex'); fs.writeFileSync(ADMIN_FILE, adminToken + '\n', { mode: 0o600 }); }
}

// ── Accounts ──────────────────────────────────────────────────────────────────
// key (lowercase of the name it was created with, never changes)
//   -> { user: shown name, salt, hash, created, sessions: [sha256(token)], renamed: time }
const accounts = {};             // filled in main()
let saveAccounts = function () {};
const names = createNames(accounts);

function scrypt(pass, salt) {
  return new Promise(function (resolve, reject) {
    crypto.scrypt(pass, salt, 64, function (err, key) { if (err) reject(err); else resolve(key); });
  });
}
function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex'); }
function newSession(acc) {
  const token = crypto.randomBytes(32).toString('hex');
  acc.sessions = (acc.sessions || []).concat(sha256(token)).slice(-5);
  saveAccounts();
  return token;
}

// Per-IP attempt limiter for login/signup (brute force, account spam)
const attempts = new Map();
function limited(ip, kind, max, windowMs) {
  const k = kind + ':' + ip, t = Date.now();
  const list = (attempts.get(k) || []).filter(function (x) { return t - x < windowMs; });
  attempts.set(k, list);
  return list.length >= max;
}
function noteAttempt(ip, kind) { const k = kind + ':' + ip; (attempts.get(k) || attempts.set(k, []).get(k)).push(Date.now()); }

// ── Moderation ────────────────────────────────────────────────────────────────
const mod = createModerator({ resolve: names.resolve });
const saveCheck = loadParts() ? createSaveCheck({ parts: loadParts() }) : null;
let saveModPlayers = function () {}, saveModGrudges = function () {};
function saveMod() { saveModPlayers(); saveModGrudges(); }
function logLine(entry) {
  store.appendLog(Object.assign({ at: new Date().toISOString() }, entry)).catch(function (e) { console.error('log failed', e.message); });
}

const userSockets = new Map();   // username key -> Set of sockets
// Cloud save as the game sees it (server-side bookkeeping like the anti-cheat allowance stays private)
function publicSave(rec) { return rec ? { main: rec.main, explore: rec.explore } : null; }

// Ranked matchmaking goes by ship power, so the build has to be one the account
// really owns: every part must be in the (server-checked) cloud save, and part
// levels come from that save, not from what the client claims.
function ownedBuild(u, build) {
  const P = loadParts();
  const main = saves[u] && saves[u].main;
  if (!P || !build || typeof build !== 'object') return { build: build };
  build = P.retireParts({ build: build }).build;             // a game version from before a part was removed
  const owned = (main && main.ownedParts && typeof main.ownedParts === 'object') ? main.ownedParts : null;
  const ids = [build.hull, build.core, build.wings, build.engine, build.nose, build.missile].concat(Array.isArray(build.weapons) ? build.weapons.slice(0, 2) : []);
  const levels = {};
  for (const id of ids) {
    if (typeof id !== 'string') continue;
    const starter = [P.STARTER_BUILD.hull, P.STARTER_BUILD.core, P.STARTER_BUILD.wings, P.STARTER_BUILD.engine, P.STARTER_BUILD.nose, P.STARTER_BUILD.missile].concat(P.STARTER_BUILD.weapons).indexOf(id) !== -1;
    const lv = owned && Object.prototype.hasOwnProperty.call(owned, id) ? Math.floor(+owned[id]) || 1 : (starter ? 1 : 0);
    if (!lv) return { error: 'Your ship uses parts that aren\'t on your account yet. Let your progress sync, then try again.' };
    levels[id] = lv;
  }
  return { build: Object.assign({}, build, { levels: levels }) };
}

function socketsOf(u) { return userSockets.get(u) || new Set(); }

function fmtUntil(t) { return t ? new Date(t).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : ''; }

// Applies a penalty from the moderator: log it, persist it, tell the player, enforce it
function enforce(pen) {
  if (!pen) return;
  logLine(pen.log);
  saveMod();
  const u = pen.user;
  const until = fmtUntil(pen.until);
  if (pen.action === 'warning') {
    socketsOf(u).forEach(function (s) { send(s, { type: 'mod_notice', level: 'warning', text: 'Warning: ' + pen.category + '. Further offenses lead to mutes and suspensions.' }); });
  } else if (pen.action === 'mute') {
    socketsOf(u).forEach(function (s) { send(s, { type: 'mod_status', mutedUntil: pen.until, text: 'Muted until ' + until + ' for ' + pen.category + '.' }); });
  } else if (pen.action === 'suspend') {
    kickUser(u, 'Your account is suspended until ' + until + ' for ' + pen.category + '.', pen.until);
  }
}
function kickUser(u, reason, until) {
  socketsOf(u).forEach(function (s) {
    send(s, { type: 'suspended', reason: reason, until: until || 0 });
    setTimeout(function () { try { s.destroy(); } catch (e) {} }, 100);
  });
}

// ── Ranked ────────────────────────────────────────────────────────────────────
const ranks = {};                // username key -> { rp, peakRp, wins, losses, draws }; filled in main()
let saveRanks = function () {};
const ranked = createRankedService({
  // Testing only: RANKED_LOBBY_SIZE=2 lets two players fill a lobby (default 10 = 5v5)
  lobbySize: parseInt(process.env.RANKED_LOBBY_SIZE || '10', 10),
  send: function (u, msg) { socketsOf(u).forEach(function (s) { send(s, msg); }); },
  look: function (u) { return rankedLooks.get(u) || null; },
  makeBots: function (rank, n, taken) { return makeBots(rank, n, taken); },
  store: {
    get: function (u) { return ranks[u] ? JSON.parse(JSON.stringify(ranks[u])) : null; },
    set: function (u, r) { ranks[u] = r; saveRanks(); },
  },
});
const rankedReports = new Map();   // username -> { startedAt, lastKills } for the cheat checks

// ── Cloud saves ───────────────────────────────────────────────────────────────
// Browsers can lose local storage (Safari wipes third-party storage, which is
// what an itch.io game frame is), so each pilot's progress also lives here.
// One record per user: { main: {...}, explore: {...} }; each part carries the
// client's timestamp `t` and an older copy never replaces a newer one.
const saves = {};
let saveSaves = function () {};
const SAVE_PARTS = { main: 1, explore: 1 };
const SAVE_MAX_BYTES = 60000;

// ── Friends, private messages, blocking, play-together (server/social.js) ────
const socialData = {}, dmData = {};
let saveSocial = function () {}, saveDms = function () {};
function userStatus(u) {
  const set = socketsOf(u);
  if (!set.size) return 'offline';
  if (ranked.inMatch(u)) return 'match';
  for (const s of set) if (s._room && s._room.state === 'playing') return 'match';
  return 'online';
}
const social = createSocial({
  social: socialData, dms: dmData,
  send: function (u, msg) { socketsOf(u).forEach(function (s) { send(s, msg); }); },
  // Own keys only: names like "__proto__" would otherwise count as accounts
  exists: function (u) { return Object.prototype.hasOwnProperty.call(accounts, u); },
  resolve: names.resolve,
  display: function (u) { return accounts[u] ? accounts[u].user : u; },
  status: userStatus,
  checkText: function (u, text) {
    const r = mod.checkChat(u, text, knownNames());
    enforce(r.penalty);
    return r;
  },
  onChange: function () { saveSocial(); },
  onDmChange: function () { saveDms(); },
});
// Friends see each other come online / go offline
function presenceChanged(u) { social.friendsOf(u).forEach(function (f) { if (socketsOf(f).size) social.push(f); }); }

// ── Real-time ship sync (server/netsync.js) ───────────────────────────────────
// Casual rooms join their humans as 's<socket id>' (the lobby has its own
// socket); ranked matches join players as 'u:<username>' on their main socket.
const sync = createSync();
const rankedLooks = new Map();   // user -> { build, skin } sent with ranked_queue_join
setInterval(sync.tick, Math.round(1000 / SNAP_HZ));
// Online races (server/racing.js), keyed per socket
const racing = createRacing();
setInterval(racing.tick, 125);
// Exploration lobbies + races (server/explore.js), keyed per socket
const explore = createExplore({ blocked: function (a, b) {
  return social.blockedBy(a).indexOf(b) >= 0 || social.blockedBy(b).indexOf(a) >= 0;
} });
setInterval(explore.tick, Math.round(1000 / EX_HZ));
function syncId(socket) {
  if (socket._sid && sync.inGroup('s' + socket._sid)) return 's' + socket._sid;
  if (socket._user && sync.inGroup('u:' + socket._user)) return 'u:' + socket._user;
  return null;
}

setInterval(function () {
  const r = ranked.tick();
  r.started.forEach(function (m) {
    m.teams.a.concat(m.teams.b).forEach(function (u) { rankedReports.set(u, { startedAt: m.startsAt, lastKills: 0 }); });
    ['a', 'b'].forEach(function (side) {
      m.teams[side].forEach(function (u) {
        sync.join('rk:' + m.id, { id: 'u:' + u, name: accounts[u] ? accounts[u].user : u, team: side, look: rankedLooks.get(u) || null,
          out: function (msg) { socketsOf(u).forEach(function (s) { send(s, msg); }); } });
      });
    });
  });
  r.finished.forEach(function (list) {
    list.forEach(function (res) { rankedReports.delete(res.id); rankedLooks.delete(res.id); if (res.matchId) sync.endGroup('rk:' + res.matchId); });
  });
  // Live search window for everyone still queued
  userSockets.forEach(function (set, u) {
    const st = ranked.queueStatus(u);
    if (st) set.forEach(function (s) { send(s, Object.assign({ type: 'ranked_queue' }, st)); });
  });
}, 1000).unref();

// ── WebSocket protocol ────────────────────────────────────────
function wsHandshake(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return false; }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );
  return true;
}

function wsDecode(buf) {
  const msgs = []; let off = 0;
  while (off + 2 <= buf.length) {
    const op = buf[off] & 0x0f, masked = (buf[off+1]>>7)&1;
    let plen = buf[off+1] & 0x7f, ho = off + 2;
    if (plen === 126) { if (ho+2 > buf.length) break; plen = buf.readUInt16BE(ho); ho+=2; }
    else if (plen === 127) { if (ho+8 > buf.length) break; plen = Number(buf.readBigUInt64BE(ho)); ho+=8; }
    const mk = ho; if (masked) ho+=4;
    if (ho+plen > buf.length) break;
    if (op === 8) { msgs.push(null); off=ho+plen; break; }
    if (op === 1 || op === 2) {
      const pay = Buffer.alloc(plen);
      for (let i=0;i<plen;i++) pay[i] = masked ? buf[ho+i]^buf[mk+(i&3)] : buf[ho+i];
      msgs.push(pay.toString('utf8'));
    }
    off = ho+plen;
  }
  return { msgs, rem: buf.slice(off) };
}

function wsEncode(obj) {
  const pay = Buffer.from(typeof obj==='string'?obj:JSON.stringify(obj));
  const L=pay.length;
  let hdr;
  if (L<126)       hdr=Buffer.from([0x81,L]);
  else if(L<65536) { hdr=Buffer.alloc(4);hdr[0]=0x81;hdr[1]=126;hdr.writeUInt16BE(L,2); }
  else             { hdr=Buffer.alloc(10);hdr[0]=0x81;hdr[1]=127;hdr.writeBigUInt64BE(BigInt(L),2); }
  return Buffer.concat([hdr,pay]);
}

function send(socket, msg) {
  if (!socket||socket.destroyed) return;
  try { socket.write(wsEncode(msg)); } catch(e){}
}

function broadcast(room, msg, except) {
  const frame = wsEncode(msg);
  for (const p of room.players)
    if (p.socket && !p.socket.destroyed && p.socket!==except)
      try { p.socket.write(frame); } catch(e){}
}

// ── Global chat ───────────────────────────────────────────────
const chatSockets = new Set();
const chatHistory = [];
const CHAT_HISTORY_MAX = 50;
const CHAT_MIN_INTERVAL_MS = 800;
const recentChatters = new Map();  // display name -> last seen; lets harassment detection see who left

function broadcastChat(msg) {
  const frame = wsEncode(msg);
  for (const s of chatSockets)
    if (!s.destroyed) try { s.write(frame); } catch(e){}
}
function knownNames() {
  const t = Date.now(), names = [];
  recentChatters.forEach(function (seen, name) { if (t - seen < 86400000) names.push(name); else recentChatters.delete(name); });
  return names;
}

// ── 5v5 rooms ─────────────────────────────────────────────────
const rooms = new Map();
let rid = 1;
const ROOM_MAX_PLAYERS = 10;
const ROOM_FILL_MS = parseInt(process.env.ROOM_FILL_MS || '20000', 10);   // wait for more humans, then bots take the empty seats
const ROOM_COUNTDOWN_MS = 5000;     // the full line-up stays on screen this long before the match

function mkRoom() {
  const r = {id:'r'+(rid++), maxP:ROOM_MAX_PLAYERS, players:[], state:'lobby', fillTimer:null, startedAt:0};
  rooms.set(r.id, r);
  return r;
}

function findLobby() {
  for (const r of rooms.values())
    if (r.state==='lobby' && r.players.length < r.maxP) return r;
  return null;
}

// Casual rooms are two teams of 5: even slots are team A, odd slots team B
function teamOf(slot) { return slot % 2 ? 'b' : 'a'; }
function roomScore(room) {
  const list = room.players.filter(function (p) { return !p.isBot; });
  const s = teamScores(list.filter(function (p) { return teamOf(p.slot) === 'a'; }), list.filter(function (p) { return teamOf(p.slot) === 'b'; }));
  broadcast(room, { type: 'room_score', a: s.a, b: s.b });
}

// Bots fly at the lobby's rank: a pilot's ranked tier, or for someone who has
// never played ranked, the tier whose ships are about as strong as theirs
function pilotRank(user, power) {
  const s = ranked.standing(user), parts = loadParts();
  if (s.wins + s.losses + s.draws > 0 || !parts) return s.tier;
  return parts.rankForPower(power);
}
function makeBots(rank, n, taken) {
  const parts = loadParts(), out = [];
  for (let i = 0; i < n; i++) out.push(parts ? parts.botPilot(rank, Math.random, taken) : { name: 'Pilot ' + (i + 1), isBot: true, tier: rank, build: null, skin: {} });
  return out;
}
function fillBots(room) {
  const humans = room.players.filter(function (p) { return p.socket; });
  const rank = humans.length ? humans.reduce(function (s, p) { return s + p.tier; }, 0) / humans.length : 0;
  const bots = makeBots(rank, room.maxP - room.players.length, room.players.map(function (p) { return p.name; }));
  bots.forEach(function (b) { room.players.push(Object.assign(b, { slot: freeSlot(room, null), socket: null })); });
  room.players.sort(function (a, b) { return a.slot - b.slot; });
}
// What the lobby viewer shows for one pilot: name, rank and ship
function lobbyCard(p) {
  const look = p.look || {};
  return { slot: p.slot, name: p.name, isBot: !!p.isBot, team: teamOf(p.slot), tier: p.tier || 0, build: p.isBot ? p.build : look.build || null, skin: p.isBot ? p.skin : look.skin || {} };
}
function sendLobby(room) {
  const cards = room.players.map(lobbyCard), startsIn = room.fillAt ? Math.max(0, room.fillAt - Date.now()) : null;
  room.players.forEach(function (p) { if (p.socket) send(p.socket, { type: 'lobby', roomId: room.id, yourSlot: p.slot, startsIn: startsIn, players: cards }); });
}

function tryStart(room) {
  if (room.state!=='lobby'||room.players.length===0) return;
  if (room.fillTimer){clearTimeout(room.fillTimer);room.fillTimer=null;}
  fillBots(room);
  room.state='playing';
  room.startedAt=Date.now();
  const list=room.players.map(lobbyCard);
  for (const p of room.players) {
    if (p.socket) {
      p.socket._match = { startedAt: room.startedAt, lastKills: 0 };
      send(p.socket,{type:'start',yourSlot:p.slot,yourTeam:teamOf(p.slot),players:list,startsIn:ROOM_COUNTDOWN_MS});
      const sock = p.socket;
      sync.join(room.id, { id: 's' + sock._sid, name: p.name, team: teamOf(p.slot), look: sock._look || null, out: function (msg) { send(sock, msg); } });
    }
  }
}

function freeSlot(room, team) {
  const used = {};
  room.players.forEach(function (p) { used[p.slot] = 1; });
  for (let s = 0; s < room.maxP; s++) if (!used[s] && (!team || teamOf(s) === team)) return s;
  for (let s = 0; s < room.maxP; s++) if (!used[s]) return s;
  return -1;
}
function joinRoom(socket, name) {
  // A friend you accepted an invite from: sit in their lobby, on their team
  let room = null, team = null;
  const partner = socket._user && social.partnerOf(socket._user);
  if (partner) {
    for (const r of rooms.values()) {
      if (r.state !== 'lobby' || r.players.length >= r.maxP) continue;
      const mate = r.players.find(function (p) { return p.socket && p.socket._user === partner; });
      if (mate) { room = r; team = teamOf(mate.slot); break; }
    }
    if (room) { social.seated(socket._user); social.seated(partner); }
  }
  if (!room) room = findLobby() || mkRoom();
  const slot = freeSlot(room, team);
  const p={slot,name,socket,isBot:false,look:socket._look||null,tier:pilotRank(socket._user, socket._power)};
  socket._room=room; socket._player=p;
  room.players.push(p);
  room.players.sort(function (a, b) { return a.slot - b.slot; });
  broadcast(room,{type:'joined',slot,name},socket);
  // Start immediately if full, else wait 20s for more humans before filling with bots
  if (room.players.length>=room.maxP) { sendLobby(room); tryStart(room); }
  else if (!room.fillTimer) { room.fillAt=Date.now()+ROOM_FILL_MS; room.fillTimer=setTimeout(()=>tryStart(room),ROOM_FILL_MS); }
  if (room.state==='lobby') sendLobby(room);
}

// ── Auth ──────────────────────────────────────────────────────
function authOk(socket, key, token) {
  const acc = accounts[key];
  if (socket._user && socket._user !== key) socketsOf(socket._user).delete(socket);
  socket._user = key;
  socket._display = acc.user;
  if (!userSockets.has(key)) userSockets.set(key, new Set());
  userSockets.get(key).add(socket);
  const st = mod.status(key);
  send(socket, { type: 'auth_ok', user: acc.user, id: key, token: token || undefined, mutedUntil: st.mutedUntil || 0,
                  rank: ranked.standing(key), legion: acc.legion == null ? null : acc.legion });
  if (userSockets.get(key).size === 1) presenceChanged(key);
}
function authErr(socket, msg, extra) { send(socket, Object.assign({ type: 'auth_err', msg: msg }, extra || {})); }
function loginBlocked(socket, key) {
  const c = mod.canLogin(key);
  if (c.ok) return false;
  authErr(socket, c.reason + (c.until ? ' Ends ' + fmtUntil(c.until) + '.' : ''), { suspended: true, until: c.until || 0 });
  return true;
}

async function handleAuth(socket, msg) {
  const ip = socket._ip;
  const uname = String(msg.user || '').trim();
  if (msg.type === 'signup') {
    const key = uname.toLowerCase();
    if (limited(ip, 'signup', 5, 3600000)) return authErr(socket, 'Too many new accounts from this network. Try again later.');
    if (!/^[A-Za-z0-9_]{3,16}$/.test(uname)) return authErr(socket, 'Username: 3-16 letters, numbers or _.');
    const pass = String(msg.pass || '');
    if (pass.length < 6 || pass.length > 72) return authErr(socket, 'Password must be 6-72 characters.');
    if (names.taken(key)) return authErr(socket, 'That username is taken.');
    noteAttempt(ip, 'signup');
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = (await scrypt(pass, salt)).toString('hex');
    if (names.taken(key)) return authErr(socket, 'That username is taken.');
    accounts[key] = { user: uname, salt: salt, hash: hash, created: Date.now(), sessions: [] };
    return authOk(socket, key, newSession(accounts[key]));
  }
  const key = names.resolve(uname);          // the name now, or the one it was created with
  if (msg.type === 'login') {
    if (limited(ip, 'login', 10, 600000)) return authErr(socket, 'Too many failed logins. Wait a few minutes.');
    const acc = accounts[key];
    const salt = acc ? acc.salt : '00';
    const got = await scrypt(String(msg.pass || ''), salt);   // same work either way, so timing doesn't reveal usernames
    if (!acc || !crypto.timingSafeEqual(got, Buffer.from(acc.hash, 'hex'))) {
      noteAttempt(ip, 'login');
      return authErr(socket, 'Wrong username or password.');
    }
    if (loginBlocked(socket, key)) return;
    return authOk(socket, key, newSession(acc));
  }
  if (msg.type === 'login_token') {
    const acc = accounts[key];
    if (!acc || !msg.token || (acc.sessions || []).indexOf(sha256(String(msg.token))) === -1)
      return authErr(socket, 'Session expired, please sign in again.', { expired: true });
    if (loginBlocked(socket, key)) return;
    return authOk(socket, key, null);
  }
  if (msg.type === 'logout') {
    const acc = socket._user && accounts[socket._user];
    if (acc && msg.token) { acc.sessions = (acc.sessions || []).filter(function (h) { return h !== sha256(String(msg.token)); }); saveAccounts(); }
    if (socket._user) socketsOf(socket._user).delete(socket);
    chatSockets.delete(socket);
    explore.leave('x' + socket._sid); racing.leave('x' + socket._sid);
    socket._user = null; socket._display = null; socket._chatName = null;
  }
}

// Shown name changed: every open window of this pilot, and everyone who has them on a list
function rename(socket, wanted) {
  const u = socket._user, old = accounts[u] && accounts[u].user;
  const err = function (text) { send(socket, { type: 'rename_err', msg: text }); };
  // A line-up already shows the old name to nine other people
  let busy = !!ranked.inMatch(u) || !!ranked.queueStatus(u);
  socketsOf(u).forEach(function (s) { if (s._room) busy = true; });
  if (busy) return err('Finish your match or leave the queue first.');
  const r = names.rename(u, wanted);
  if (r.error) return err(r.error);
  saveAccounts();
  logLine({ kind: 'rename', user: u, from: old, to: r.name });
  socketsOf(u).forEach(function (s) {
    s._display = r.name;
    if (s._chatName) { s._chatName = r.name; recentChatters.set(r.name, Date.now()); }
    send(s, { type: 'renamed', user: r.name });
  });
  userSockets.forEach(function (set, v) { if (set.size && v !== u && social.knows(v, u)) social.push(v); });
}

// ── Message handler ───────────────────────────────────────────
const KNOWN_TYPES = { join:1, ally_kills:1, chat_join:1, chat_msg:1, chat_leave:1, ping:1, pong:1,
                      signup:1, login:1, login_token:1, logout:1, rename:1,
                      ranked_queue_join:1, ranked_queue_leave:1, ranked_report:1, ranked_standing:1, ranked_forfeit:1,
                      pvp_state:1, pvp_hit:1, pvp_died:1, save_get:1, save_put:1,
                      friends_list:1, friend_add:1, friend_accept:1, friend_decline:1, friend_cancel:1, friend_remove:1,
                      friend_block:1, friend_unblock:1, dm_send:1, dm_history:1, friend_invite:1, invite_answer:1,
                      ex_join:1, ex_leave:1, ex_state:1, race_challenge:1, race_answer:1, race_ring:1, race_quit:1,
                      rc_join:1, rc_leave:1, rc_state:1, rc_gate:1,
                      legion_pick:1, ex_pvp:1, ex_hit:1, ex_died:1, pz_solve:1 };
// Ship-sync traffic is high-rate by design (15 state updates/s), so it skips the
// general flood counter and has its own per-socket caps in the handlers below
const HIGH_RATE = { pvp_state:1, pvp_hit:1, ex_state:1, ex_hit:1, rc_state:1 };

function handle(socket, raw) {
  let msg; try { msg = JSON.parse(raw); } catch (e) { msg = null; }
  const okShape = msg && typeof msg === 'object' && KNOWN_TYPES[msg.type];
  if (!(okShape && HIGH_RATE[msg.type])) enforce(mod.checkTraffic(socket._user, socket, okShape ? 'ok' : 'bad'));
  if (mod.shouldDrop(socket)) { socket.destroy(); return; }
  if (!okShape) return;

  if (msg.type === 'signup' || msg.type === 'login' || msg.type === 'login_token' || msg.type === 'logout') {
    handleAuth(socket, msg).catch(function (e) { console.error('auth error', e.message); authErr(socket, 'Server error, try again.'); });
    return;
  }
  if (msg.type === 'ping') { send(socket, { type: 'pong' }); return; }
  if (msg.type === 'pong') return;

  // Everything else needs a signed-in, non-suspended account
  if (!socket._user) { send(socket, { type: 'auth_required' }); return; }
  if (!mod.canLogin(socket._user).ok) { kickUser(socket._user, mod.canLogin(socket._user).reason); return; }

  const room = socket._room, player = socket._player;
  switch (msg.type) {
    case 'join':
      socket._look = cleanLook(msg.build, msg.skin);
      socket._power = powerOf(msg.build);
      if (!room) joinRoom(socket, socket._display);
      break;
    case 'ally_kills': {
      if (!room || !player || room.state !== 'playing' || !socket._match) break;
      const pen = mod.checkMatchReport(socket._user, { kills: msg.kills, hp: msg.hp }, socket._match);
      if (pen) { enforce(pen); break; }
      player.kills = Math.max(player.kills || 0, Math.max(0, msg.kills | 0));
      noteSquad(player, msg);
      broadcast(room, { type: 'ally_kills', slot: player.slot, kills: msg.kills, hp: Math.round(msg.hp) }, socket);
      roomScore(room);
      break;
    }
    // Real-time ship sync (casual rooms and ranked matches)
    case 'pvp_state': {
      const id = syncId(socket); if (!id) break;
      const t = Date.now();                          // at most 40 updates/s per socket
      if (t - (socket._pvpT || 0) >= 1000) { socket._pvpT = t; socket._pvpN = 0; }
      if (++socket._pvpN > 40) break;
      sync.state(id, msg);
      break;
    }
    case 'pvp_hit': {
      const id = syncId(socket); if (!id) break;
      const t = Date.now();                          // at most 30 hit reports/s per socket
      if (t - (socket._hitT || 0) >= 1000) { socket._hitT = t; socket._hitN = 0; }
      if (++socket._hitN > 30) break;
      sync.hit(id, msg);
      break;
    }
    case 'pvp_died': { const id = syncId(socket); if (id) sync.died(id); break; }
    // Race mode
    case 'rc_join':
      racing.join({ id: 'x' + socket._sid, user: socket._user, name: socket._display, build: msg.build, skin: msg.skin,
                    out: function (m) { send(socket, m); } });
      break;
    case 'rc_leave': racing.leave('x' + socket._sid); break;
    case 'rc_state': {
      const t = Date.now();                          // at most 20 updates/s per socket
      if (t - (socket._rcT || 0) >= 1000) { socket._rcT = t; socket._rcN = 0; }
      if (++socket._rcN > 20) break;
      racing.state('x' + socket._sid, msg);
      break;
    }
    case 'rc_gate': racing.gate('x' + socket._sid, msg.rid, msg.n); break;
    // Exploration lobbies + races. The game no longer starts races here (Race is its
    // own mode), but older downloaded builds still do, so the messages stay.
    case 'ex_join':
      explore.join({ id: 'x' + socket._sid, user: socket._user, name: socket._display, sys: msg.sys | 0, build: msg.build, skin: msg.skin,
                     legion: socket._user && accounts[socket._user] ? accounts[socket._user].legion : null,
                     out: function (m) { send(socket, m); } });
      break;
    case 'ex_leave': explore.leave('x' + socket._sid); break;
    case 'ex_state': {
      const t = Date.now();                          // at most 20 updates/s per socket
      if (t - (socket._exT || 0) >= 1000) { socket._exT = t; socket._exN = 0; }
      if (++socket._exN > 20) break;
      explore.state('x' + socket._sid, msg);
      break;
    }
    case 'race_challenge': explore.challenge('x' + socket._sid, msg.to); break;
    case 'race_answer':    explore.answer('x' + socket._sid, msg.from, !!msg.yes); break;
    case 'race_ring':      explore.ring('x' + socket._sid, msg.rid, msg.n); break;
    case 'race_quit':      explore.quit('x' + socket._sid, 'quit'); break;
    // A legion is chosen once and kept for good
    case 'legion_pick': {
      const acc = socket._user && accounts[socket._user];
      if (!acc) break;
      const L = msg.legion | 0;
      if (acc.legion == null && L >= 0 && L < EX_LEGIONS) {
        acc.legion = L; saveAccounts();
        socketsOf(socket._user).forEach(function (s) { explore.setLegion('x' + s._sid, L); });
      }
      socketsOf(socket._user).forEach(function (s) { send(s, { type: 'legion', legion: acc.legion == null ? null : acc.legion }); });
      break;
    }
    case 'ex_pvp':    explore.setPvp('x' + socket._sid, !!msg.on); break;
    case 'ex_hit': {
      const t = Date.now();                          // at most 30 hit reports/s per socket
      if (t - (socket._xhT || 0) >= 1000) { socket._xhT = t; socket._xhN = 0; }
      if (++socket._xhN > 30) break;
      explore.hit('x' + socket._sid, msg);
      break;
    }
    case 'ex_died':   explore.died('x' + socket._sid); break;
    case 'pz_solve':  explore.solve('x' + socket._sid, msg.id); break;

    case 'rename':         rename(socket, msg.name); break;
    case 'friends_list':   send(socket, social.list(socket._user)); break;
    case 'friend_add':     social.request(socket._user, msg.name); break;
    case 'friend_accept':  social.accept(socket._user, String(msg.user || '')); break;
    case 'friend_decline': social.decline(socket._user, String(msg.user || '')); break;
    case 'friend_cancel':  social.cancel(socket._user, String(msg.user || '')); break;
    case 'friend_remove':  social.remove(socket._user, String(msg.user || '')); break;
    case 'friend_block':   social.block(socket._user, msg.name || msg.user); break;
    case 'friend_unblock': social.unblock(socket._user, String(msg.user || '')); break;
    case 'dm_send':        social.dm(socket._user, String(msg.to || ''), msg.text); break;
    case 'dm_history':     send(socket, social.history(socket._user, String(msg.with || ''))); break;
    case 'friend_invite':  social.invite(socket._user, String(msg.user || '')); break;
    case 'invite_answer':  social.answerInvite(socket._user, String(msg.from || ''), !!msg.yes); break;

    case 'save_get':
      send(socket, { type: 'save_data', data: publicSave(saves[socket._user]) });
      break;
    case 'save_put': {
      if (!SAVE_PARTS[msg.part]) break;
      const t = Date.now();                          // at most one upload per second per socket, per save part
      socket._saveT = socket._saveT || {};           // (main + explore often save together: one mustn't drop the other)
      if (t - (socket._saveT[msg.part] || 0) < 1000) break;
      socket._saveT[msg.part] = t;
      if (!SAVE_PARTS[msg.part] || !msg.data || typeof msg.data !== 'object' || Array.isArray(msg.data)) break;
      const json = JSON.stringify(msg.data);
      if (json.length > SAVE_MAX_BYTES) break;
      const rec = saves[socket._user] || (saves[socket._user] = {});
      const prev = rec[msg.part];
      if (prev && (+prev.t || 0) > (+msg.data.t || 0)) break;     // never overwrite newer progress
      if (msg.part === 'main' && saveCheck) {
        const acct = accounts[socket._user];
        const r = saveCheck.checkMain(prev || null, msg.data, rec._ac, acct && acct.created);
        if (!r.ok) {
          logLine({ kind: 'save_rejected', user: socket._user, reason: r.reason, detail: r.detail || null });
          if (r.severe) enforce(mod.punish(socket._user, 'tampered save data', 2, Object.assign({ reason: r.reason }, r.detail || {})));
          // Put the player back on the last good save: stamp it newer than the upload so the game adopts it
          const good = Object.assign({}, prev || saveCheck.fresh(), { t: Math.max(Date.now(), (+msg.data.t || 0) + 1) });
          rec.main = good; saveSaves();
          send(socket, { type: 'save_data', data: publicSave(rec) });
          break;
        }
        rec._ac = r.ac;
      }
      const kept = JSON.parse(json);
      rec[msg.part] = msg.part === 'main' && loadParts() ? loadParts().retireParts(kept) : kept;
      saveSaves();
      break;
    }
    case 'chat_join':
      socket._chatName = socket._display;
      chatSockets.add(socket);
      mod.noteJoin(socket._user);
      recentChatters.set(socket._display, Date.now());
      send(socket, { type: 'chat_history', messages: chatHistory });
      broadcastChat({ type: 'chat_presence', count: chatSockets.size });
      break;
    case 'chat_msg': {
      if (!socket._chatName) break;
      const now = Date.now();
      if (socket._lastChatAt && now - socket._lastChatAt < CHAT_MIN_INTERVAL_MS) break;
      const text = String(msg.text || '').slice(0, 300).trim();
      if (!text) break;
      socket._lastChatAt = now;
      recentChatters.set(socket._display, now);
      const r = mod.checkChat(socket._user, text, knownNames());
      if (r.notice) send(socket, { type: 'mod_notice', level: r.allow ? 'info' : 'blocked', text: r.notice });
      enforce(r.penalty);
      if (!r.allow || !socket._chatName || socket.destroyed) break;
      const entry = { user: socket._chatName, text: r.text, ts: now };
      chatHistory.push(entry);
      if (chatHistory.length > CHAT_HISTORY_MAX) chatHistory.shift();
      broadcastChat({ type: 'chat_msg', user: entry.user, text: entry.text, ts: entry.ts });
      break;
    }
    case 'chat_leave':
      chatSockets.delete(socket);
      broadcastChat({ type: 'chat_presence', count: chatSockets.size });
      break;

    case 'ranked_queue_join': {
      const ob = ownedBuild(socket._user, msg.build);
      if (ob.error) { send(socket, { type: 'ranked_error', msg: ob.error }); break; }
      msg.build = ob.build;
      const r = ranked.joinQueue(socket._user, socket._display, powerOf(msg.build));
      if (r.error) send(socket, { type: 'ranked_error', msg: r.error });
      else { rankedLooks.set(socket._user, cleanLook(msg.build, msg.skin)); send(socket, Object.assign({ type: 'ranked_queue' }, r.status)); }
      break;
    }
    case 'ranked_queue_leave':
      ranked.leaveQueue(socket._user);
      send(socket, { type: 'ranked_queue_left' });
      break;
    case 'ranked_report': {
      const st = rankedReports.get(socket._user);
      if (!st || Date.now() < st.startedAt) break;
      const pen = mod.checkMatchReport(socket._user, { kills: msg.kills, hp: msg.hp }, st);
      if (pen) { enforce(pen); break; }
      ranked.report(socket._user, msg.kills, noteSquad({}, msg));
      break;
    }
    case 'ranked_forfeit':      // quit a running match from the pause menu
      ranked.leave(socket._user);
      sync.leave('u:' + socket._user);
      break;
    case 'ranked_standing':
      send(socket, { type: 'ranked_standing', rank: ranked.standing(socket._user) });
      break;
  }
}

// ── Disconnect ────────────────────────────────────────────────
function onClose(socket) {
  if (socket._user) {
    socketsOf(socket._user).delete(socket);
    // Last connection gone: leave the ranked queue, or forfeit a running match
    if (!socketsOf(socket._user).size) { ranked.leave(socket._user); sync.leave('u:' + socket._user); presenceChanged(socket._user); }
  }
  if (socket._sid) { sync.leave('s' + socket._sid); explore.leave('x' + socket._sid); racing.leave('x' + socket._sid); }
  if (chatSockets.has(socket)) {
    chatSockets.delete(socket);
    broadcastChat({type:'chat_presence',count:chatSockets.size});
  }
  const room=socket._room, player=socket._player;
  if (!room||!player) return;
  player.socket=null;
  // Left before the match started: free the slot so another pilot or a bot takes it
  if (room.state==='lobby') room.players.splice(room.players.indexOf(player),1);
  broadcast(room,{type:'left',slot:player.slot});
  if (room.state==='lobby') sendLobby(room);
  if (!room.players.some(p=>p.socket)) {
    if(room.fillTimer)clearTimeout(room.fillTimer);
    rooms.delete(room.id);
    sync.endGroup(room.id);
  }
}

// ── Admin API (moderator review) ─────────────────────────────
// Needs the admin token. With ADMIN_TOKEN set (production) it works remotely
// over HTTPS; without it, only from this machine. Use tools/mod.js.
const LOOPBACK = { '127.0.0.1':1, '::1':1, '::ffff:127.0.0.1':1 };
async function adminApi(req, res, url) {
  const q = new URL(req.url, 'http://x').searchParams;
  const ip = clientIp(req);
  if (limited(ip, 'admin', 10, 600000)) { res.writeHead(429); res.end('slow down'); return; }
  const token = String(req.headers['x-admin-token'] || '');
  const okToken = token.length === adminToken.length && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(adminToken));
  if ((!ADMIN_REMOTE && !LOOPBACK[req.socket.remoteAddress]) || !okToken) {
    noteAttempt(ip, 'admin'); res.writeHead(404); res.end('404'); return;
  }
  const json = function (code, obj) { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj, null, 2)); };
  const u = names.resolve(q.get('u')) || String(q.get('u') || '').toLowerCase();
  const route = req.method + ' ' + url.slice('/__admin/'.length);
  if (route === 'GET players') return json(200, mod.summary());
  if (route === 'GET player') return json(accounts[u] || mod.detail(u) ? 200 : 404,
    { user: u, name: accounts[u] ? accounts[u].user : null, exists: !!accounts[u], status: mod.status(u), record: mod.detail(u) });
  if (route === 'GET log') {
    const n = Math.max(1, Math.min(500, parseInt(q.get('n') || '30', 10)));
    return json(200, await store.readLog(n));
  }
  if (req.method === 'POST' && (route === 'POST lift' || route === 'POST unban')) {
    if (!mod.lift(u)) return json(404, { error: 'no moderation record for ' + u });
    logLine({ user: u, admin: route.split(' ')[1] }); saveMod();
    return json(200, { ok: true, status: mod.status(u) });
  }
  if (route === 'POST ban') {
    if (!accounts[u]) return json(404, { error: 'no account ' + u });
    const reason = String(q.get('reason') || '').slice(0, 200);
    mod.ban(u, reason);
    logLine({ user: u, admin: 'ban', reason: reason }); saveMod();
    kickUser(u, 'This account is permanently banned' + (reason ? ': ' + reason : '') + '.');
    return json(200, { ok: true, status: mod.status(u) });
  }
  json(404, { error: 'unknown admin route ' + route });
}

// ── HTTP + WS server ──────────────────────────────────────────
// The address rate limits are counted against. It must be one the client can't choose.
const CLIENT_IP_HEADER = String(process.env.CLIENT_IP_HEADER || (process.env.RENDER === 'true' ? 'cf-connecting-ip' : '')).toLowerCase();
const PRIVATE_IP = /^(::ffff:)?(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)|^(::1$|f[cd]|fe80:)/i;
function clientIp(req) {
  if (TRUST_PROXY) {
    // Render's edge sets this one itself (and refuses requests that bring their own)
    const edge = CLIENT_IP_HEADER && String(req.headers[CLIENT_IP_HEADER] || '').trim();
    if (edge && net.isIP(edge)) return edge;
    // Proxies append to X-Forwarded-For, so only its right-hand end can be trusted:
    // whatever the client sent is on the left. Private hops are the host's own.
    const hops = String(req.headers['x-forwarded-for'] || '').split(',').map(function (h) { return h.trim(); }).filter(net.isIP);
    for (let i = hops.length - 1; i >= 0; i--) if (!PRIVATE_IP.test(hops[i])) return hops[i];
    if (hops.length) return hops[hops.length - 1];
  }
  return req.socket.remoteAddress || '?';
}

const server = http.createServer((req,res)=>{
  let url=req.url.split('?')[0]; if(url==='/')url='/index.html';
  if (url.startsWith('/__admin/')) return adminApi(req, res, url).catch(function (e) { res.writeHead(500); res.end(e.message); });
  if (url === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok ' + store.backend); return; }
  const full=path.resolve(ROOT,'.'+url);
  const rel='/'+path.relative(ROOT,full).split(path.sep).join('/');
  const allowed = full.startsWith(ROOT+path.sep) &&
    (PUBLIC_FILES.indexOf(rel) !== -1 || PUBLIC_DIRS.some(function (d) { return rel.startsWith(d); }));
  if(!allowed){res.writeHead(404);res.end('404');return;}
  fs.readFile(full,(err,data)=>{
    if(err){res.writeHead(404);res.end('404');return;}
    res.writeHead(200,{'Content-Type':MIME[path.extname(full)]||'application/octet-stream'});
    res.end(data);
  });
});

let sidSeq = 0;
server.on('upgrade',(req,socket)=>{
  if(!originAllowed(req.headers.origin)){socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');socket.destroy();return;}
  if(!wsHandshake(req,socket))return;
  socket._ip = clientIp(req);
  socket._wsBuffer=Buffer.alloc(0);
  socket._room=null; socket._player=null; socket._user=null; socket._sid=++sidSeq;
  socket.on('data',chunk=>{
    socket._wsBuffer=Buffer.concat([socket._wsBuffer,chunk]);
    if(socket._wsBuffer.length>MAX_WS_BUFFER){socket.destroy();return;}
    const {msgs,rem}=wsDecode(socket._wsBuffer);
    socket._wsBuffer=rem;
    for(const m of msgs){if(m===null){socket.destroy();return;}handle(socket,m);if(socket.destroyed)return;}
  });
  socket.on('close',()=>onClose(socket));
  socket.on('error',()=>{try{socket.destroy();}catch(e){}});
});

// Load every collection before accepting players, then track it for saving
async function main() {
  Object.assign(accounts, await store.loadMap('accounts'));
  names.load();
  Object.assign(ranks, await store.loadMap('ranks'));
  Object.assign(saves, await store.loadMap('saves'));
  if (loadParts()) Object.keys(saves).forEach(function (u) { if (saves[u] && saves[u].main) saves[u].main = loadParts().retireParts(saves[u].main); });
  Object.assign(socialData, await store.loadMap('social'));
  Object.assign(dmData, await store.loadMap('dms'));
  mod.load({ players: await store.loadMap('mod_players'), grudges: await store.loadMap('mod_grudges') });
  saveAccounts   = store.track('accounts', accounts);
  saveRanks      = store.track('ranks', ranks);
  saveSaves      = store.track('saves', saves);
  saveSocial     = store.track('social', socialData);
  saveDms        = store.track('dms', dmData);
  saveModPlayers = store.track('mod_players', mod.state.players);
  saveModGrudges = store.track('mod_grudges', mod.state.grudges);
  server.listen(PORT, function () {
    console.log('Aegis Ops: 3169 server -> http://localhost:' + PORT + '  (storage: ' + store.backend + ', ' +
      Object.keys(accounts).length + ' accounts)');
    keepAwake();
  });
}

// Render's free plan sleeps a service after 15 minutes without inbound
// traffic. Render sets RENDER_EXTERNAL_URL, so the server pings its own public
// address every 10 minutes; that request comes back in through Render's proxy
// and counts as traffic. Set KEEP_AWAKE=0 to turn it off.
function keepAwake() {
  const base = (process.env.KEEP_AWAKE_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
  if (!base || process.env.KEEP_AWAKE === '0') return;
  const ping = function () {
    fetch(base + '/healthz', { signal: AbortSignal.timeout(15000) })
      .catch(function (e) { console.error('[keep-awake] ping failed:', e.message); });
  };
  setInterval(ping, 10 * 60 * 1000).unref();
  console.log('[keep-awake] pinging ' + base + '/healthz every 10 minutes');
}
// Render stops services with SIGTERM: write pending changes before exiting
['SIGTERM', 'SIGINT'].forEach(function (sig) {
  process.on(sig, function () { store.flushAll().finally(function () { process.exit(0); }); });
});
main().catch(function (e) { console.error('startup failed:', e); process.exit(1); });
