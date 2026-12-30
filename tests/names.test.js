'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createNames, RENAME_GAP_MS } = require('../server/names.js');
const { createSocial } = require('../server/social.js');
const { createModerator } = require('../server/moderation.js');

function setup() {
  let t = 1e12;
  const acc = { ann: { user: 'Ann' }, bob: { user: 'Bob' } };
  const names = createNames(acc, { now: () => t });
  names.load();
  return { acc, names, tick: ms => { t += ms; } };
}

test('a rename changes the shown name and keeps the account key', () => {
  const { acc, names } = setup();
  assert.deepStrictEqual(names.rename('ann', ' Falcon_7 '), { ok: true, name: 'Falcon_7' });
  assert.strictEqual(acc.ann.user, 'Falcon_7');
  assert.strictEqual(names.resolve('FALCON_7'), 'ann');
  assert.strictEqual(names.resolve('ann'), 'ann');                 // the old name still finds them
  assert.strictEqual(names.resolve('nobody'), null);
});

test('names in use, or reserved by a renamed pilot, are refused', () => {
  const { names, tick } = setup();
  assert.match(names.rename('ann', 'BOB').error, /taken/);
  assert.ok(names.rename('ann', 'Falcon').ok);
  assert.ok(names.taken('ann') && names.taken('falcon'));
  assert.match(names.rename('bob', 'Ann').error, /taken/);
  assert.match(names.rename('bob', 'falcon').error, /taken/);
  assert.match(names.rename('bob', 'constructor').error, /taken/);
  assert.match(names.rename('bob', '__proto__').error, /taken/);
  tick(RENAME_GAP_MS);
  assert.ok(names.rename('ann', 'ANN').ok);                        // back to the original
  assert.ok(!names.taken('falcon'));
  assert.ok(names.rename('bob', 'Falcon').ok);
});

test('once a day, valid names only, and no slurs', () => {
  const { acc, names, tick } = setup();
  ['ab', 'has space', 'way_too_long_a_name', '<b>x</b>', ''].forEach(n => assert.match(names.rename('ann', n).error, /3-16/));
  assert.match(names.rename('ann', 'Ann').error, /already/);
  ['fuck_you', 'FuckYou', 'f_u_c_k', 'sh1thead', 'kys'].forEach(n => assert.match(names.rename('ann', n).error || '', /different/, n));
  ['Spice_Lord', 'Nigeria', 'Suspicious', 'Raccoon', 'Assassin', 'Scunthorpe', 'Death_Star'].forEach(n => assert.ok(setup().names.rename('ann', n).ok, n));
  assert.strictEqual(acc.ann.renamed, undefined);                  // a refused name doesn't use up the day
  assert.ok(names.rename('ann', 'Ace').ok);
  assert.match(names.rename('ann', 'Ace2').error, /once a day/);
  tick(RENAME_GAP_MS - 1000);
  assert.match(names.rename('ann', 'Ace2').error, /1 hour\./);
  tick(1000);
  assert.ok(names.rename('ann', 'Ace2').ok);
});

test('the name index is rebuilt after a restart', () => {
  const { acc, names } = setup();
  names.rename('ann', 'Falcon');
  const again = createNames(JSON.parse(JSON.stringify(acc)));
  again.load();
  assert.strictEqual(again.resolve('falcon'), 'ann');
});

test('friends can be added by the new name or the old one', () => {
  const { acc, names } = setup();
  names.rename('bob', 'Falcon');
  const s = createSocial({ send() {}, exists: u => !!acc[u], display: u => acc[u].user, status: () => 'online', resolve: names.resolve });
  assert.ok(s.request('ann', 'falcon'));
  assert.strictEqual(s.list('ann').outgoing[0].user, 'bob');
  assert.strictEqual(s.list('ann').outgoing[0].name, 'Falcon');
  assert.ok(s.knows('bob', 'ann') && s.knows('ann', 'bob'));
  assert.strictEqual(s.request('bob', 'Falcon'), false);           // yourself
  assert.ok(s.block('ann', 'Bob'));
  assert.deepStrictEqual(s.blockedBy('ann'), ['bob']);
});

test('harassment is tracked against the account, not the name', () => {
  const { names, acc } = setup();
  names.rename('bob', 'Falcon');
  const m = createModerator({ resolve: names.resolve });
  m.checkChat('ann', 'Falcon you are an idiot', ['Falcon']);
  assert.ok(m.state.grudges['ann>bob'], JSON.stringify(m.state.grudges));
  assert.ok(acc.bob);
});
