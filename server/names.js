'use strict';
// Changing your username.
//
// An account's key (the lowercase name it was created with) never changes: ranks,
// saves, friends, messages and penalties all hang off it. A rename only changes the
// name shown and typed. `resolve` turns any name a player types into the key.
// The original name stays reserved for its owner, so nobody can sign up with it and
// pass for them (and their old name still signs them in).

const { classify } = require('./moderation.js');

const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const RENAME_GAP_MS = 24 * 3600 * 1000;

function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
function lower(name) { return String(name || '').trim().toLowerCase(); }
// Everyone sees names, so the chat rules apply to a new one, also with the words run
// together. Harmless words that happen to contain a bad one are taken out first.
const HARMLESS = /spic(e|y|ing|ier|iness)|(su|au|per)spici?|nigeria|snigger|scunthorpe|shii?take/g;
const STRONG = /fuck|cunt|shit|bitch|whore/;
function rude(name) {
  const flat = lower(name).replace(/_/g, '').replace(HARMLESS, '.');
  const digits = flat.replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's');
  if (STRONG.test(flat) || STRONG.test(digits)) return true;
  return classify(lower(name).replace(/_/g, ' ')).level !== 'clean' && flat.indexOf('.') < 0 || classify(flat.split('').join(' ')).level !== 'clean';
}

function createNames(accounts, opts) {
  const now = (opts && opts.now) || Date.now;
  const index = new Map();                    // current lowercase name -> key, for renamed accounts

  function load() {
    index.clear();
    Object.keys(accounts).forEach(function (k) { const n = lower(accounts[k].user); if (n !== k) index.set(n, k); });
  }
  // The account key for a name, or null
  function resolve(name) {
    const n = lower(name);
    return has(accounts, n) ? n : index.get(n) || null;
  }
  // `in`: names like "constructor" can't be account keys either
  function taken(name) { const n = lower(name); return n in accounts || index.has(n); }

  // -> { ok, name } or { error }
  function rename(key, wanted) {
    const acc = has(accounts, key) ? accounts[key] : null, name = String(wanted || '').trim(), n = lower(name);
    if (!acc) return { error: 'Sign in first.' };
    if (!NAME_RE.test(name)) return { error: 'Username: 3-16 letters, numbers or _.' };
    if (name === acc.user) return { error: 'That\'s already your username.' };
    const wait = (acc.renamed || 0) + RENAME_GAP_MS - now();
    if (wait > 0) {
      const h = Math.ceil(wait / 3600000);
      return { error: 'You can change your username once a day. Try again in ' + h + (h === 1 ? ' hour.' : ' hours.') };
    }
    if (taken(n) && resolve(n) !== key) return { error: 'That username is taken.' };
    if (rude(name)) return { error: 'Pick a different username. That one breaks the chat rules.' };
    index.delete(lower(acc.user));
    acc.user = name; acc.renamed = now();
    if (n !== key) index.set(n, key);
    return { ok: true, name: name };
  }
  return { load, resolve, taken, rename };
}

module.exports = { createNames, NAME_RE, RENAME_GAP_MS };
