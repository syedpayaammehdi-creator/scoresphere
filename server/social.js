'use strict';
// Friends, private messages, blocking and "play together" invites.
//
// State per user (persisted): { friends: [], incoming: [], outgoing: [], blocked: [] }
// holding lowercase usernames. Private messages keep the last DM_KEEP lines per
// pair. Everything a client receives goes through deps.send(user, msg).
//
// deps: { send(user, msg), exists(user), display(user), status(user) -> 'offline'|'online'|'match',
//         checkText(user, text) -> { allow, text, notice? }, now(), onChange(), onDmChange() }

const MAX_FRIENDS = 100, MAX_PENDING = 50, MAX_BLOCKED = 200;
const DM_KEEP = 40, DM_MAX_LEN = 300, DM_MIN_GAP_MS = 600;
const INVITE_TTL_MS = 120000;

function pairKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
function without(list, x) { const i = list.indexOf(x); if (i >= 0) list.splice(i, 1); }

function createSocial(deps) {
  const now = deps.now || Date.now;
  const social = deps.social || {};          // user -> record (persisted map)
  const dms = deps.dms || {};                // 'a|b' -> [{ f, t, ts }] (persisted map)
  const lastDm = new Map();                  // user -> time of last DM sent
  const invites = new Map();                 // invitee -> { from, at }
  const parties = new Map();                 // user -> { with, at }  (accepted invites, until both have joined)
  const resolve = deps.resolve || function (n) { return String(n || '').trim().toLowerCase(); };   // typed name -> account key
  const changed = deps.onChange || function () {};
  const dmChanged = deps.onDmChange || function () {};

  function rec(u) {
    let r = social[u];
    if (!r) r = social[u] = { friends: [], incoming: [], outgoing: [], blocked: [] };
    ['friends', 'incoming', 'outgoing', 'blocked'].forEach(function (k) { if (!Array.isArray(r[k])) r[k] = []; });
    return r;
  }
  function blockedEither(a, b) { return rec(a).blocked.indexOf(b) >= 0 || rec(b).blocked.indexOf(a) >= 0; }
  function isFriend(a, b) { return rec(a).friends.indexOf(b) >= 0; }
  function entry(u) { return { user: u, name: deps.display(u), status: deps.status(u) }; }

  function list(u) {
    const r = rec(u);
    return { type: 'friends_list',
             friends: r.friends.map(entry), incoming: r.incoming.map(entry), outgoing: r.outgoing.map(entry),
             blocked: r.blocked.map(function (b) { return { user: b, name: deps.display(b) }; }) };
  }
  function push(u) { deps.send(u, list(u)); }
  function err(u, text) { deps.send(u, { type: 'friends_error', text: text }); return false; }

  function befriend(a, b) {
    const ra = rec(a), rb = rec(b);
    without(ra.incoming, b); without(ra.outgoing, b); without(rb.incoming, a); without(rb.outgoing, a);
    if (ra.friends.indexOf(b) < 0) ra.friends.push(b);
    if (rb.friends.indexOf(a) < 0) rb.friends.push(a);
  }

  // ── Requests ───────────────────────────────────────────────────────────────
  function request(u, name) {
    const to = resolve(name);
    if (!to || !deps.exists(to)) return err(u, 'No pilot called "' + String(name || '').slice(0, 16) + '".');
    if (to === u) return err(u, "You can't add yourself.");
    if (blockedEither(u, to)) return err(u, "You can't add that pilot.");
    const ru = rec(u), rt = rec(to);
    if (isFriend(u, to)) return err(u, deps.display(to) + ' is already your friend.');
    if (ru.friends.length >= MAX_FRIENDS || rt.friends.length >= MAX_FRIENDS) return err(u, 'Friends list is full.');
    if (ru.incoming.indexOf(to) >= 0) { befriend(u, to); changed(); push(u); push(to); return true; }   // they asked first
    if (ru.outgoing.indexOf(to) >= 0) return err(u, 'Request already sent.');
    if (ru.outgoing.length >= MAX_PENDING || rt.incoming.length >= MAX_PENDING) return err(u, 'Too many pending requests.');
    ru.outgoing.push(to); rt.incoming.push(u);
    changed(); push(u); push(to);
    deps.send(to, { type: 'friend_request', from: u, name: deps.display(u) });
    return true;
  }
  function accept(u, from) {
    if (rec(u).incoming.indexOf(from) < 0) return false;
    if (blockedEither(u, from)) return false;
    befriend(u, from); changed(); push(u); push(from);
    deps.send(from, { type: 'friend_accepted', user: u, name: deps.display(u) });
    return true;
  }
  function decline(u, from) {
    const ru = rec(u); if (ru.incoming.indexOf(from) < 0) return false;
    without(ru.incoming, from); without(rec(from).outgoing, u);
    changed(); push(u); push(from); return true;
  }
  function cancel(u, to) {
    const ru = rec(u); if (ru.outgoing.indexOf(to) < 0) return false;
    without(ru.outgoing, to); without(rec(to).incoming, u);
    changed(); push(u); push(to); return true;
  }
  function remove(u, other) {
    if (!isFriend(u, other)) return false;
    without(rec(u).friends, other); without(rec(other).friends, u);
    changed(); push(u); push(other); return true;
  }

  // ── Blocking ───────────────────────────────────────────────────────────────
  function block(u, name) {
    const b = resolve(name);
    if (!b || b === u || !deps.exists(b)) return err(u, 'No pilot called "' + String(name || '').slice(0, 16) + '".');
    const ru = rec(u), rb = rec(b);
    if (ru.blocked.indexOf(b) >= 0) return true;
    if (ru.blocked.length >= MAX_BLOCKED) return err(u, 'Block list is full.');
    without(ru.friends, b); without(rb.friends, u);
    without(ru.incoming, b); without(ru.outgoing, b); without(rb.incoming, u); without(rb.outgoing, u);
    ru.blocked.push(b);
    if (invites.get(u) && invites.get(u).from === b) invites.delete(u);
    if (invites.get(b) && invites.get(b).from === u) invites.delete(b);
    changed(); push(u); push(b);
    return true;
  }
  function unblock(u, b) {
    const ru = rec(u); if (ru.blocked.indexOf(b) < 0) return false;
    without(ru.blocked, b); changed(); push(u); return true;
  }
  function blockedBy(u) { return rec(u).blocked.slice(); }

  // ── Private messages ───────────────────────────────────────────────────────
  function dm(u, to, text) {
    if (!isFriend(u, to)) return err(u, 'You can only message friends.');
    if (blockedEither(u, to)) return false;
    const t = now();
    if (t - (lastDm.get(u) || 0) < DM_MIN_GAP_MS) return false;
    let body = String(text || '').slice(0, DM_MAX_LEN).trim();
    if (!body) return false;
    const chk = deps.checkText ? deps.checkText(u, body) : { allow: true, text: body };
    if (chk.notice) deps.send(u, { type: 'mod_notice', level: chk.allow ? 'info' : 'blocked', text: chk.notice });
    if (!chk.allow) return false;
    lastDm.set(u, t);
    const k = pairKey(u, to), line = { f: u, t: chk.text, ts: t };
    const h = dms[k] || (dms[k] = []);
    h.push(line); if (h.length > DM_KEEP) h.splice(0, h.length - DM_KEEP);
    dmChanged();
    const out = { type: 'dm', from: u, to: to, name: deps.display(u), text: line.t, ts: t };
    deps.send(to, out); deps.send(u, out);
    return true;
  }
  function history(u, other) {
    if (!isFriend(u, other)) return { type: 'dm_history', with: other, lines: [] };
    return { type: 'dm_history', with: other, lines: (dms[pairKey(u, other)] || []).slice() };
  }

  // ── Play together ──────────────────────────────────────────────────────────
  function invite(u, to) {
    if (!isFriend(u, to)) return err(u, 'You can only invite friends.');
    if (blockedEither(u, to)) return false;
    if (deps.status(to) === 'offline') return err(u, deps.display(to) + ' is offline.');
    if (deps.status(to) === 'match') return err(u, deps.display(to) + ' is in a match right now.');
    invites.set(to, { from: u, at: now() });
    deps.send(to, { type: 'friend_invite', from: u, name: deps.display(u) });
    deps.send(u, { type: 'friends_notice', text: 'Invite sent to ' + deps.display(to) + '.' });
    return true;
  }
  function answerInvite(u, from, yes) {
    const inv = invites.get(u);
    if (!inv || inv.from !== from || now() - inv.at > INVITE_TTL_MS) { invites.delete(u); return err(u, 'That invite has expired.'); }
    invites.delete(u);
    if (!yes) { deps.send(from, { type: 'friends_notice', text: deps.display(u) + ' declined your invite.' }); return true; }
    const t = now();
    parties.set(u, { with: from, at: t }); parties.set(from, { with: u, at: t });
    // Both clients open the online 5v5 lobby; the server seats them together
    deps.send(from, { type: 'party_go', with: u, name: deps.display(u) });
    deps.send(u, { type: 'party_go', with: from, name: deps.display(from) });
    return true;
  }
  // Who this user should be seated with (if an accepted invite is still fresh)
  function partnerOf(u) {
    const p = parties.get(u);
    if (!p) return null;
    if (now() - p.at > INVITE_TTL_MS) { parties.delete(u); return null; }
    return p.with;
  }
  function seated(u) { parties.delete(u); }

  // Does u have o anywhere on their lists (so o's name is on u's screen)?
  function knows(u, o) { const r = rec(u); return ['friends', 'incoming', 'outgoing', 'blocked'].some(function (k) { return r[k].indexOf(o) >= 0; }); }

  return { knows, list, push, request, accept, decline, cancel, remove, block, unblock, blockedBy,
           dm, history, invite, answerInvite, partnerOf, seated, isFriend,
           friendsOf: function (u) { return rec(u).friends.slice(); } };
}

module.exports = { createSocial, pairKey, MAX_FRIENDS, DM_KEEP, INVITE_TTL_MS };
