'use strict';
// 5v5 team scores from the pilots' own reports (casual rooms and ranked).
//
// Every client flies its own AI squadmates and AI rivals for the seats no human
// holds, so a report has three numbers: the pilot's own kills, the kills of
// their AI wingmen, and what their side lost. A team scores the sum of its
// pilots' own kills plus ONE set of wingman kills (the average, or a team with
// more humans would count the same wingmen several times). A team of bots only
// scores what the humans report losing to it.

const WING_MAX = 200;
function count(v) { return Number.isInteger(v) && v > 0 ? Math.min(WING_MAX, v) : 0; }

// Keep the highest wingman kills / losses a pilot has reported on `rec`
function noteSquad(rec, msg) {
  rec.wing = Math.max(rec.wing || 0, count(msg.wing));
  if (msg.lost !== undefined) rec.lost = Math.max(rec.lost || 0, count(msg.lost));
  return rec;
}
function avg(list, key) {
  const v = list.map(function (p) { return p[key]; }).filter(function (x) { return x !== undefined; });
  return v.length ? Math.round(v.reduce(function (s, x) { return s + x; }, 0) / v.length) : 0;
}
// a, b: the HUMAN pilots of each team, [{ kills, wing, lost, left }]
function teamScores(a, b) {
  const side = function (us, them) {
    if (!us.length) return avg(them.filter(function (p) { return !p.left; }), 'lost');
    const here = us.filter(function (p) { return !p.left; });
    return here.reduce(function (s, p) { return s + (p.kills || 0); }, 0) + avg(here, 'wing');
  };
  return { a: side(a, b), b: side(b, a) };
}

module.exports = { teamScores, noteSquad };
