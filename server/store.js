'use strict';
// Persistent storage for accounts, ranks and moderation.
//
// Two backends with the same interface:
//   - file:    JSON files in DATA_DIR (local development)
//   - upstash: Upstash Redis over its REST API (production on Render, whose free
//              tier wipes the local disk on every restart). Each collection is a
//              Redis hash, one field per player, so only changed records are
//              written. Uses the built-in fetch -- no extra dependencies.
// Picked automatically: upstash when UPSTASH_REDIS_REST_URL and
// UPSTASH_REDIS_REST_TOKEN are set, otherwise files.

const fs = require('fs');
const path = require('path');

const PREFIX = 'ss:';
const LOG_KEY = PREFIX + 'modlog';
const LOG_MAX = 1000;
const FLUSH_MS = 1000;

function createStore(opts) {
  const url = (opts.upstashUrl || '').replace(/\/+$/, '');
  return url && opts.upstashToken ? upstashStore(url, opts.upstashToken) : fileStore(opts.dataDir);
}

// Common change tracking: remembers what was last written per field and only
// sends fields whose JSON changed (plus deletions), debounced.
// Finding the changes means serialising every record, so it is done in slices of
// a few ms with the event loop free in between: with 10,000 accounts one pass
// would otherwise freeze every running match for ~60 ms.
const SLICE_MS = 4;
function tracker(writeChanges) {
  const tracked = {};    // name -> { obj, snap: {field: json}, timer, busy: Promise }
  function track(name, obj, initialSnap) {
    tracked[name] = { obj: obj, snap: initialSnap || {}, timer: null, busy: Promise.resolve() };
    return function save() {
      const t = tracked[name];
      if (t.timer) return;
      t.timer = setTimeout(function () { t.timer = null; flush(name); }, FLUSH_MS);
      if (t.timer.unref) t.timer.unref();
    };
  }
  // One flush at a time per collection, so an older value can never land after a newer one
  function flush(name) {
    const t = tracked[name];
    t.busy = t.busy.then(function () { return flushNow(name, t); });
    return t.busy;
  }
  async function flushNow(name, t) {
    const sets = {}, dels = [], keys = Object.keys(t.obj);
    let until = performance.now() + SLICE_MS;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!(k in t.obj)) continue;                               // deleted while we were yielding
      const j = JSON.stringify(t.obj[k]);
      if (t.snap[k] !== j) sets[k] = j;
      if ((i & 15) === 15 && performance.now() > until) {
        await new Promise(setImmediate);
        until = performance.now() + SLICE_MS;
      }
    }
    Object.keys(t.snap).forEach(function (k) { if (!(k in t.obj)) dels.push(k); });
    if (!Object.keys(sets).length && !dels.length) return;
    try {
      await writeChanges(name, t.obj, sets, dels);
      Object.keys(sets).forEach(function (k) { t.snap[k] = sets[k]; });
      dels.forEach(function (k) { delete t.snap[k]; });
    } catch (e) {
      console.error('[store] save of ' + name + ' failed, will retry:', e.message);
      setTimeout(function () { flush(name); }, 5000).unref();
    }
  }
  async function flushAll() { await Promise.all(Object.keys(tracked).map(flush)); }
  return { track: track, flushAll: flushAll };
}

function snapOf(obj) { const s = {}; Object.keys(obj).forEach(function (k) { s[k] = JSON.stringify(obj[k]); }); return s; }

// ── Files (local development) ─────────────────────────────────────────────────
function fileStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const file = function (name) { return path.join(dataDir, name + '.json'); };
  const logFile = path.join(dataDir, 'moderation-log.jsonl');
  const t = tracker(async function (name, obj) {
    const tmp = file(name) + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 });
    fs.renameSync(tmp, file(name));
  });
  return {
    backend: 'file',
    loadMap: async function (name) {
      try { return JSON.parse(fs.readFileSync(file(name), 'utf8')) || {}; } catch (e) { return {}; }
    },
    track: function (name, obj) { return t.track(name, obj, snapOf(obj)); },
    appendLog: async function (entry) { fs.appendFileSync(logFile, JSON.stringify(entry) + '\n', { mode: 0o600 }); },
    readLog: async function (n) {
      try { return fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).slice(-n).map(function (l) { return JSON.parse(l); }); }
      catch (e) { return []; }
    },
    flushAll: t.flushAll,
  };
}

// ── Upstash Redis (production) ────────────────────────────────────────────────
function upstashStore(url, token) {
  async function pipeline(cmds) {
    const out = [];
    for (let i = 0; i < cmds.length; i += 200) {                  // keep requests small
      const res = await fetch(url + '/pipeline', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(cmds.slice(i, i + 200)),
      });
      if (!res.ok) throw new Error('Upstash HTTP ' + res.status + ': ' + (await res.text()).slice(0, 200));
      const body = await res.json();
      body.forEach(function (r) { if (r.error) throw new Error('Upstash: ' + r.error); out.push(r.result); });
    }
    return out;
  }
  const t = tracker(async function (name, obj, sets, dels) {
    const cmds = [], key = PREFIX + name;
    const fields = Object.keys(sets);
    for (let i = 0; i < fields.length; i += 100) {
      const cmd = ['HSET', key];
      fields.slice(i, i + 100).forEach(function (f) { cmd.push(f, sets[f]); });
      cmds.push(cmd);
    }
    if (dels.length) cmds.push(['HDEL', key].concat(dels));
    await pipeline(cmds);
  });
  return {
    backend: 'upstash',
    loadMap: async function (name) {
      const flat = (await pipeline([['HGETALL', PREFIX + name]]))[0] || [];
      const obj = {};
      for (let i = 0; i < flat.length; i += 2) { try { obj[flat[i]] = JSON.parse(flat[i + 1]); } catch (e) {} }
      return obj;
    },
    track: function (name, obj) { return t.track(name, obj, snapOf(obj)); },
    appendLog: async function (entry) { await pipeline([['LPUSH', LOG_KEY, JSON.stringify(entry)], ['LTRIM', LOG_KEY, 0, LOG_MAX - 1]]); },
    readLog: async function (n) {
      const rows = (await pipeline([['LRANGE', LOG_KEY, 0, n - 1]]))[0] || [];
      return rows.map(function (r) { try { return JSON.parse(r); } catch (e) { return r; } }).reverse();
    },
    flushAll: t.flushAll,
  };
}

module.exports = { createStore };
