'use strict';
// Ship looks (build + paint) that other players get to see. The server only
// checks shape: ids are short lowercase words, colours are #rrggbb, the hull
// number is 0-99. Each client still checks ids against its own paint library.

const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[a-z0-9_-]{1,20}$/;
const COLOURS = ['hull', 'accent', 'stripe', 'trim', 'glow', 'patternCol', 'emblemCol', 'numCol'];
const IDS = ['finish', 'pattern', 'emblem', 'nose', 'wrap'];

function cleanSkin(s) {
  const o = {};
  if (!s || typeof s !== 'object' || Array.isArray(s)) return o;
  const own = function (k) { return Object.prototype.hasOwnProperty.call(s, k); };
  COLOURS.forEach(function (k) { if (own(k) && typeof s[k] === 'string' && HEX.test(s[k])) o[k] = s[k].toLowerCase(); });
  IDS.forEach(function (k) { if (own(k) && typeof s[k] === 'string' && ID.test(s[k])) o[k] = s[k]; });
  if (own('num') && typeof s.num === 'number' && s.num >= 0 && s.num <= 99) o.num = Math.floor(s.num);
  return o;
}

function cleanBuild(b) {
  if (!b || typeof b !== 'object') return null;
  const id = function (s) { return typeof s === 'string' && ID.test(s) ? s : null; };
  const w = Array.isArray(b.weapons) ? b.weapons.slice(0, 2).map(id) : [];
  return { hull: id(b.hull), core: id(b.core), wings: id(b.wings), engine: id(b.engine), nose: id(b.nose), missile: id(b.missile), weapons: w };
}

// What a match roster carries per pilot
function cleanLook(build, skin) {
  const b = cleanBuild(build);
  return b ? { build: b, skin: cleanSkin(skin) } : null;
}

module.exports = { cleanSkin, cleanBuild, cleanLook };
