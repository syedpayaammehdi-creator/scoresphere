'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createSocial, DM_KEEP, INVITE_TTL_MS } = require('../server/social.js');

function setup(opts) {
  let t = 1e12;
  const box = {}, users = { ann: 'Ann', bob: 'Bob', cat: 'Cat' };
  const status = Object.assign({ ann: 'online', bob: 'online', cat: 'offline' }, (opts && opts.status) || {});
  const s = createSocial({
    now: () => t,
    send: (u, m) => { (box[u] = box[u] || []).push(m); },
    exists: u => !!users[u], display: u => users[u] || u, status: u => status[u] || 'offline',
    checkText: (u, text) => /badword/.test(text) ? { allow: false, notice: 'blocked' } : { allow: true, text: text },
  });
  const last = (u, type) => (box[u] || []).filter(m => m.type === type).pop();
  return { s, box, last, tick: ms => { t += ms; }, status };
}

test('request + accept makes both sides friends', () => {
  const { s, last } = setup();
  assert.ok(s.request('ann', 'Bob'));
  assert.deepStrictEqual(last('bob', 'friends_list').incoming.map(e => e.user), ['ann']);
  assert.ok(last('bob', 'friend_request'));
  assert.ok(s.accept('bob', 'ann'));
  assert.ok(s.isFriend('ann', 'bob') && s.isFriend('bob', 'ann'));
  assert.deepStrictEqual(last('ann', 'friends_list').friends.map(e => [e.user, e.status]), [['bob', 'online']]);
});

test('mutual requests auto-accept; bad targets are refused', () => {
  const { s, last } = setup();
  s.request('ann', 'bob');
  assert.ok(s.request('bob', 'ann'));
  assert.ok(s.isFriend('ann', 'bob'));
  assert.strictEqual(s.request('ann', 'nobody'), false);
  assert.match(last('ann', 'friends_error').text, /No pilot/);
  assert.strictEqual(s.request('ann', 'ann'), false);
  assert.strictEqual(s.request('ann', 'bob'), false);              // already friends
});

test('decline, cancel and remove clean up both sides', () => {
  const { s } = setup();
  s.request('ann', 'bob'); assert.ok(s.decline('bob', 'ann'));
  assert.strictEqual(s.list('ann').outgoing.length, 0);
  s.request('ann', 'bob'); assert.ok(s.cancel('ann', 'bob'));
  assert.strictEqual(s.list('bob').incoming.length, 0);
  s.request('ann', 'bob'); s.accept('bob', 'ann');
  assert.ok(s.remove('bob', 'ann'));
  assert.strictEqual(s.isFriend('ann', 'bob'), false);
});

test('blocking ends the friendship and stops requests, messages and invites both ways', () => {
  const { s } = setup();
  s.request('ann', 'bob'); s.accept('bob', 'ann');
  assert.ok(s.block('ann', 'Bob'));
  assert.strictEqual(s.isFriend('bob', 'ann'), false);
  assert.strictEqual(s.request('bob', 'ann'), false);
  assert.strictEqual(s.request('ann', 'bob'), false);
  assert.strictEqual(s.dm('bob', 'ann', 'hi'), false);
  assert.deepStrictEqual(s.blockedBy('ann'), ['bob']);
  assert.ok(s.unblock('ann', 'bob'));
  assert.ok(s.request('bob', 'ann'));
});

test('private messages: friends only, moderated, rate limited, history capped', () => {
  const { s, last, tick } = setup();
  assert.strictEqual(s.dm('ann', 'bob', 'hi'), false);              // not friends yet
  s.request('ann', 'bob'); s.accept('bob', 'ann');
  assert.ok(s.dm('ann', 'bob', 'hello'));
  assert.strictEqual(last('bob', 'dm').text, 'hello');
  assert.strictEqual(last('ann', 'dm').text, 'hello');              // echoed to sender
  assert.strictEqual(s.dm('ann', 'bob', 'too fast'), false);
  tick(1000);
  assert.strictEqual(s.dm('ann', 'bob', 'badword'), false);         // moderation
  for (let i = 0; i < DM_KEEP + 5; i++) { tick(1000); s.dm('bob', 'ann', 'm' + i); }
  const h = s.history('ann', 'bob').lines;
  assert.strictEqual(h.length, DM_KEEP);
  assert.strictEqual(h[h.length - 1].t, 'm' + (DM_KEEP + 4));
});

test('invites: friends who are online and not in a match; accepting pairs them up', () => {
  const { s, last, tick, status } = setup();
  s.request('ann', 'bob'); s.accept('bob', 'ann');
  s.request('ann', 'cat'); s.accept('cat', 'ann');
  assert.strictEqual(s.invite('ann', 'cat'), false);                // offline
  status.bob = 'match';
  assert.strictEqual(s.invite('ann', 'bob'), false);                // busy
  status.bob = 'online';
  assert.ok(s.invite('ann', 'bob'));
  assert.strictEqual(last('bob', 'friend_invite').from, 'ann');
  assert.ok(s.answerInvite('bob', 'ann', true));
  assert.ok(last('ann', 'party_go') && last('bob', 'party_go'));
  assert.strictEqual(s.partnerOf('ann'), 'bob');
  assert.strictEqual(s.partnerOf('bob'), 'ann');
  tick(INVITE_TTL_MS + 1);
  assert.strictEqual(s.partnerOf('ann'), null);                     // stale party expires
  s.invite('ann', 'bob'); tick(INVITE_TTL_MS + 1);
  assert.strictEqual(s.answerInvite('bob', 'ann', true), false);    // stale invite
});

// ── Against the real server ───────────────────────────────────────────────────
const os = require('node:os'), fs = require('node:fs'), path = require('node:path'), net = require('node:net');
const { spawn } = require('node:child_process');

async function withServer(fn, extraEnv) {
  const port = await new Promise(function (r) { const s = net.createServer().listen(0, function () { const p = s.address().port; s.close(function () { r(p); }); }); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-test-'));
  const env = Object.assign({}, process.env, { PORT: String(port), DATA_DIR: dir, KEEP_AWAKE: '0' }, extraEnv || {});
  delete env.UPSTASH_REDIS_REST_URL; delete env.UPSTASH_REDIS_REST_TOKEN;
  const proc = spawn(process.execPath, [path.join(__dirname, '..', 'ws-server.js')], { env: env, stdio: ['ignore', 'pipe', 'inherit'] });
  const socks = [];
  const pilot = async function (name) {
    const ws = new WebSocket('ws://127.0.0.1:' + port), log = [], waits = [];
    socks.push(ws);
    ws.onmessage = function (e) { log.push(JSON.parse(e.data)); waits.splice(0).forEach(function (w) { w(); }); };
    await new Promise(function (r, x) { ws.onopen = r; ws.onerror = x; });
    const p = { ws: ws, send: function (m) { ws.send(JSON.stringify(m)); },
      wait: async function (type) {
        const end = Date.now() + 5000;
        for (;;) {
          const m = log.find(function (x) { return x.type === type; });
          if (m) return m;
          if (Date.now() > end) throw new Error('no ' + type + ' message');
          await new Promise(function (r) { waits.push(r); setTimeout(r, 200); });
        }
      } };
    p.send({ type: 'signup', user: name, pass: 'secret12' });
    await p.wait('auth_ok');
    return p;
  };
  try {
    await new Promise(function (r, x) { proc.stdout.once('data', r); proc.once('exit', function () { x(new Error('server exited')); }); });
    await fn(pilot, port);
  } finally {
    socks.forEach(function (s) { s.close(); });
    const gone = new Promise(function (r) { proc.once('exit', r); });
    if (proc.exitCode === null) { proc.kill(); await gone; }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('server: built-in object names are not accounts', async function () {
  await withServer(async function (pilot) {
    for (const [name, type] of [['__proto__', 'friend_add'], ['constructor', 'friend_add'], ['__proto__', 'friend_block']]) {
      const p = await pilot('p' + type.slice(7) + name.replace(/_/g, ''));
      p.send({ type: type, name: name });
      assert.match((await p.wait('friends_error')).text, /No pilot called/);
    }
  });
});

test('server: leaving a 5v5 lobby frees the slot', async function () {
  await withServer(async function (pilot) {
    const a = await pilot('alpha'), b = await pilot('bravo'), c = await pilot('carol');
    a.send({ type: 'join' }); await a.wait('lobby');
    b.send({ type: 'join' }); await b.wait('lobby');
    b.ws.close(); await a.wait('left');
    c.send({ type: 'join' });
    const lobby = await c.wait('lobby');
    assert.deepEqual(lobby.players.map(function (p) { return p.name; }), ['alpha', 'carol']);
    assert.equal(lobby.yourSlot, 1);
  });
});

// Ten wrong tries from one address, then it is locked out: a made-up address
// in a header must not count as a new one
async function lockedOutAfterTen(port, headersFor) {
  const codes = [];
  for (let i = 0; i < 11; i++) codes.push((await fetch('http://127.0.0.1:' + port + '/__admin/players', { headers: headersFor(i) })).status);
  return codes[9] === 404 && codes[10] === 429;
}
test('server: a spoofed X-Forwarded-For does not reset the login limits', async function () {
  await withServer(async function (pilot, port) {
    assert.ok(await lockedOutAfterTen(port, function (i) { return { 'x-forwarded-for': '9.9.9.' + i + ', 81.2.3.4, 10.0.0.7' }; }), 'proxy appends the real address on the right');
    assert.ok(!await lockedOutAfterTen(port, function (i) { return { 'x-forwarded-for': '9.9.9.9, 81.2.4.' + i + ', 10.0.0.7' }; }), 'different players keep their own limit');
  }, { TRUST_PROXY: '1', RENDER: '' });
  await withServer(async function (pilot, port) {
    assert.ok(await lockedOutAfterTen(port, function (i) { return { 'cf-connecting-ip': '81.2.3.4', 'x-forwarded-for': '9.9.9.' + i + ', 172.71.1.' + i }; }), "Render's edge header wins");
    assert.ok(!await lockedOutAfterTen(port, function (i) { return { 'cf-connecting-ip': '81.2.4.' + i, 'x-forwarded-for': '81.2.4.' + i + ', 172.71.1.1' }; }));
  }, { RENDER: 'true', TRUST_PROXY: '1' });
});

test('server: the 5v5 lobby shows every pilot with their ship, and bots take the empty seats', async function () {
  const { STARTER_BUILD } = require('../server/power.js').load();
  await withServer(async function (pilot) {
    const a = await pilot('alpha'), b = await pilot('bravo');
    a.send({ type: 'join', build: STARTER_BUILD, skin: { hull: '#abcdef' } }); await a.wait('lobby');
    b.send({ type: 'join', build: STARTER_BUILD, skin: {} });
    const lobby = await b.wait('lobby');
    assert.deepEqual(lobby.players.map(function (p) { return [p.name, p.team, p.build.core, p.skin.hull]; }), [['alpha', 'a', 'vanguard', '#abcdef'], ['bravo', 'b', 'vanguard', undefined]]);
    const start = await a.wait('start');
    assert.equal(start.players.length, 10);
    ['a', 'b'].forEach(function (t) { assert.equal(start.players.filter(function (p) { return p.team === t; }).length, 5); });
    start.players.filter(function (p) { return p.isBot; }).forEach(function (p) { assert.ok(p.build.weapons.length === 2 && p.tier <= 1); });
    a.send({ type: 'ally_kills', kills: 2, wing: 3, lost: 1, hp: 100 });
    assert.deepEqual(await b.wait('room_score'), { type: 'room_score', a: 5, b: 0 });
  }, { ROOM_FILL_MS: '700' });
});
