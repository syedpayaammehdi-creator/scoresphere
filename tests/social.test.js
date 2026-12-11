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
