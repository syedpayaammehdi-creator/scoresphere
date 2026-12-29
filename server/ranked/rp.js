'use strict';
// Post-match RP calculator.
//
//   win  +25 RP, loss -20 RP (wins outweigh losses: 4 wins climbs a tier)
//   draw  0 RP
//   underdog = player whose tier is below the opposing team's average tier.
//     win:  +8 RP per tier of gap, up to +20
//     loss: 6 RP less per tier of gap, losing at most half the usual amount
//   leaving early always counts as a full loss (no underdog relief)
//   rank floors: RP never drops below the floor of the highest milestone tier
//   the player has reached (see tiers.js)

const { tierOf, floorRp, TOP_TIER } = require('./tiers.js');

const BASE_WIN = 25;
const BASE_LOSS = 20;
const UNDERDOG_WIN_PER_TIER = 8, UNDERDOG_WIN_CAP = 20;
const UNDERDOG_LOSS_PER_TIER = 6, MIN_LOSS = Math.ceil(BASE_LOSS / 2);

// p: { rp, peakRp, tier }   ctx: { result: 'win'|'loss'|'draw', opponentAvgTier, left, share }
// share: part of the usual RP at stake (half when the other team is all bots)
function calcRp(p, ctx) {
  const before = p.rp;
  const peak = Math.max(p.peakRp || 0, before);
  const gap = Math.max(0, ctx.opponentAvgTier - tierOf(before));   // >0: playing up
  let delta = 0, underdogBonus = 0;

  if (ctx.result === 'win') {
    underdogBonus = Math.min(UNDERDOG_WIN_CAP, Math.round(gap * UNDERDOG_WIN_PER_TIER));
    delta = BASE_WIN + underdogBonus;
  } else if (ctx.result === 'loss') {
    const relief = ctx.left ? 0 : Math.round(gap * UNDERDOG_LOSS_PER_TIER);
    underdogBonus = Math.min(relief, BASE_LOSS - MIN_LOSS);
    delta = -(BASE_LOSS - underdogBonus);
  }

  if (ctx.share && !ctx.left) delta = Math.round(delta * ctx.share);

  let after = Math.max(0, before + delta);
  const floor = floorRp(peak);
  const floorSaved = after < floor;
  if (floorSaved) after = floor;

  const tierBefore = tierOf(before), tierAfter = tierOf(after);
  return {
    rpBefore: before, rpAfter: after, delta: after - before,
    underdogBonus: underdogBonus, floorSaved: floorSaved, floorRp: floor,
    tierBefore: tierBefore, tierAfter: tierAfter,
    promoted: tierAfter > tierBefore, demoted: tierAfter < tierBefore,
    peakRp: Math.max(peak, after),
  };
}

// Decides each team's result from team scores (sum of member kills)
function teamResults(scoreA, scoreB) {
  if (scoreA === scoreB) return { a: 'draw', b: 'draw' };
  return scoreA > scoreB ? { a: 'win', b: 'loss' } : { a: 'loss', b: 'win' };
}

module.exports = { calcRp, teamResults, BASE_WIN, BASE_LOSS, UNDERDOG_WIN_CAP, MIN_LOSS, TOP_TIER };
