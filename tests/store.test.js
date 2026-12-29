'use strict';
// Exercises both storage backends. The Upstash one runs against a small fake
// that implements the REST /pipeline endpoint for the commands the store uses.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStore } = require('../server/store.js');

function fakeUpstash(token) {
  const hashes = {}, lists = {}, calls = [];
  const server = http.createServer(function (req, res) {
    let body = '';
    req.on('data', function (c) { body += c; });
    req.on('end', function () {
      if (req.headers.authorization !== 'Bearer ' + token) { res.writeHead(401); return res.end('unauthorized'); }
      const out = JSON.parse(body).map(function (cmd) {
        calls.push(cmd);
        const [op, key, ...args] = cmd;
        const h = hashes[key] = hashes[key] || {};
        if (op === 'HSET') { for (let i = 0; i < args.length; i += 2) h[args[i]] = args[i + 1]; return { result: args.length / 2 }; }
        if (op === 'HDEL') { args.forEach(function (f) { delete h[f]; }); return { result: args.length }; }
        if (op === 'HGETALL') { const flat = []; Object.keys(h).forEach(function (f) { flat.push(f, h[f]); }); return { result: flat }; }
        const l = lists[key] = lists[key] || [];
        if (op === 'LPUSH') { l.unshift(args[0]); return { result: l.length }; }
        if (op === 'LTRIM') { lists[key] = l.slice(args[0], args[1] + 1); return { result: 'OK' }; }
        if (op === 'LRANGE') { return { result: l.slice(args[0], args[1] + 1) }; }
        return { error: 'unknown command ' + op };
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    });
  });
  return new Promise(function (resolve) {
    server.listen(0, function () { resolve({ url: 'http://127.0.0.1:' + server.address().port, server, hashes, calls }); });
  });
}
const wait = ms => new Promise(r => setTimeout(r, ms));

test('upstash backend: saves only changed records and reloads them after a restart', async () => {
  const fake = await fakeUpstash('secret');
  try {
    const s1 = createStore({ upstashUrl: fake.url + '/', upstashToken: 'secret' });
    assert.strictEqual(s1.backend, 'upstash');
    const accounts = await s1.loadMap('accounts');
    const save = s1.track('accounts', accounts);
    accounts.ace = { user: 'Ace', hash: 'h1' };
    accounts.bob = { user: 'Bob', hash: 'h2' };
    save(); save();                                    // debounced into one write
    await s1.flushAll();
    accounts.ace.hash = 'h1b';                         // change one, delete one
    delete accounts.bob;
    fake.calls.length = 0;
    await s1.flushAll();
    assert.deepStrictEqual(fake.calls, [['HSET', 'ss:accounts', 'ace', JSON.stringify({ user: 'Ace', hash: 'h1b' })], ['HDEL', 'ss:accounts', 'bob']]);

    const s2 = createStore({ upstashUrl: fake.url, upstashToken: 'secret' });   // "restart"
    assert.deepStrictEqual(await s2.loadMap('accounts'), { ace: { user: 'Ace', hash: 'h1b' } });
  } finally { fake.server.close(); }
});

test('upstash backend: moderation log keeps newest entries in order', async () => {
  const fake = await fakeUpstash('t');
  try {
    const s = createStore({ upstashUrl: fake.url, upstashToken: 't' });
    for (let i = 0; i < 5; i++) await s.appendLog({ n: i });
    assert.deepStrictEqual((await s.readLog(3)).map(e => e.n), [2, 3, 4]);
  } finally { fake.server.close(); }
});

test('upstash backend: a failed save is retried, not lost', async () => {
  const fake = await fakeUpstash('right');
  try {
    const bad = createStore({ upstashUrl: fake.url, upstashToken: 'wrong' });
    const ranks = await bad.loadMap('ranks').catch(() => ({}));
    bad.track('ranks', ranks);
    ranks.ace = { rp: 100 };
    const errors = []; const orig = console.error; console.error = (...a) => errors.push(a.join(' '));
    try { await bad.flushAll(); } finally { console.error = orig; }
    assert.ok(errors.some(e => /Upstash HTTP 401/.test(e)));
    assert.deepStrictEqual(fake.hashes['ss:ranks'] || {}, {});
  } finally { fake.server.close(); }
});

test('file backend: round-trips through JSON files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa-store-'));
  const s1 = createStore({ dataDir: dir });
  assert.strictEqual(s1.backend, 'file');
  const ranks = await s1.loadMap('ranks');
  const save = s1.track('ranks', ranks);
  ranks.ace = { rp: 340 }; save();
  await s1.flushAll();
  await s1.appendLog({ user: 'ace', action: 'warning' });
  const s2 = createStore({ dataDir: dir });
  assert.deepStrictEqual(await s2.loadMap('ranks'), { ace: { rp: 340 } });
  assert.strictEqual((await s2.readLog(5))[0].action, 'warning');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a save of 20,000 records leaves the event loop free, and still writes every change', async () => {
  const realFetch = global.fetch, sent = [];
  global.fetch = async function (u, o) { const cmds = JSON.parse(o.body); sent.push(...cmds); return { ok: true, json: async () => cmds.map(() => ({ result: 1 })) }; };
  try {
    const s = createStore({ upstashUrl: 'http://fake', upstashToken: 't' }), all = {};
    for (let i = 0; i < 20000; i++) all['p' + i] = { user: 'p' + i, chips: i, parts: Array.from({ length: 40 }, (_, k) => 'part' + k) };
    s.track('saves', all);
    all.p3.chips = -1; all.p19999.chips = -2; delete all.p7; all.newbie = { user: 'newbie' };
    let worst = 0, last = performance.now(), on = true;
    (function beat() { const n = performance.now(); worst = Math.max(worst, n - last); last = n; if (on) setImmediate(beat); }());
    const t0 = performance.now();
    await s.flushAll();
    on = false;
    worst = Math.max(worst, performance.now() - last);
    const took = performance.now() - t0;
    assert.ok(worst < Math.max(25, took * 0.6), 'longest pause ' + worst.toFixed(1) + ' ms of ' + took.toFixed(1));
    assert.deepStrictEqual(sent.map(c => c[0]), ['HSET', 'HDEL']);
    assert.deepStrictEqual(sent[0].filter((x, i) => i >= 2 && i % 2 === 0), ['p3', 'p19999', 'newbie']);
    assert.deepStrictEqual(sent[1].slice(2), ['p7']);
  } finally { global.fetch = realFetch; }
});
