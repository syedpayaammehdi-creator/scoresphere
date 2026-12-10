#!/usr/bin/env node
// Moderator review tool.
//   Production (Render):  SA_SERVER=https://your-app.onrender.com ADMIN_TOKEN=... node tools/mod.js review
//   Local development:    node tools/mod.js review   (uses localhost + .data/admin-token)
//
//   node tools/mod.js review            players flagged for review or currently penalized
//   node tools/mod.js player <name>     full record + evidence for one player
//   node tools/mod.js log [n]           last n moderation actions (default 30)
//   node tools/mod.js lift <name>       end a mute/suspension (e.g. a false positive)
//   node tools/mod.js ban <name> <why>  permanent ban (kicks them immediately)
//   node tools/mod.js unban <name>
'use strict';
const fs = require('fs');
const path = require('path');

const SERVER = (process.env.SA_SERVER || 'http://127.0.0.1:' + (process.env.PORT || 8080)).replace(/\/+$/, '');
let token = process.env.ADMIN_TOKEN;
if (!token) {
  const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '.data');
  try { token = fs.readFileSync(path.join(DATA_DIR, 'admin-token'), 'utf8').trim(); }
  catch (e) { console.error('Set ADMIN_TOKEN (production) or start the local server once to create .data/admin-token.'); process.exit(1); }
}

async function call(method, route, params) {
  const qs = new URLSearchParams(params || {}).toString();
  const res = await fetch(SERVER + '/__admin/' + route + (qs ? '?' + qs : ''), { method: method, headers: { 'x-admin-token': token } });
  const body = await res.text();
  let data; try { data = JSON.parse(body); } catch (e) { data = body; }
  if (res.status === 404 && typeof data === 'string') throw new Error('Not authorized (check ADMIN_TOKEN and SA_SERVER), or the server is still waking up.');
  if (res.status >= 400) throw new Error((data && data.error) || ('HTTP ' + res.status));
  return data;
}

function when(t) { return t ? new Date(t).toISOString().replace('T', ' ').slice(0, 16) : '-'; }

(async function () {
  const [cmd, name, ...rest] = process.argv.slice(2);
  try {
    if (cmd === 'review') {
      const rows = (await call('GET', 'players')).filter(function (p) {
        return p.needsReview || p.banned || p.suspendedUntil || p.mutedUntil;
      });
      if (!rows.length) return console.log('Nobody is penalized or waiting for review.');
      rows.sort(function (a, b) { return (b.needsReview - a.needsReview) || (b.offenses30d - a.offenses30d); });
      rows.forEach(function (p) {
        const state = p.banned ? 'BANNED' : p.suspendedUntil ? 'suspended to ' + when(p.suspendedUntil) : p.mutedUntil ? 'muted to ' + when(p.mutedUntil) : '';
        console.log((p.needsReview ? '[REVIEW] ' : '         ') + p.user.padEnd(16) + String(p.offenses30d).padStart(3) + ' offenses/30d  ' +
          state + (p.last ? '  last: ' + p.last.category : ''));
      });
    } else if (cmd === 'player' && name) {
      console.log(JSON.stringify(await call('GET', 'player', { u: name }), null, 2));
    } else if (cmd === 'log') {
      (await call('GET', 'log', { n: name || 30 })).forEach(function (e) {
        console.log(e.at + '  ' + String(e.user).padEnd(16) + (e.admin ? 'ADMIN ' + e.admin + (e.reason ? ' (' + e.reason + ')' : '')
          : e.action + ' — ' + e.category) + (e.evidence ? '  ' + JSON.stringify(e.evidence) : ''));
      });
    } else if ((cmd === 'lift' || cmd === 'unban') && name) {
      await call('POST', cmd, { u: name }); console.log(cmd + ': ' + name + ' can play and chat again.');
    } else if (cmd === 'ban' && name) {
      await call('POST', 'ban', { u: name, reason: rest.join(' ') }); console.log('banned ' + name);
    } else {
      console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 11).join('\n').replace(/^\/\/ ?/gm, ''));
    }
  } catch (e) { console.error('Error: ' + e.message); process.exit(1); }
})();
