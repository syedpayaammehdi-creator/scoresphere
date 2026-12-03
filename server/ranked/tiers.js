'use strict';
// Rank ladder: 15 tiers, 100 RP each. RP is the only stored number; the tier
// is always derived from it.

const TIERS = ['Rookie', 'Pilot', 'Captain', 'Major', 'Veteran', 'Planetary', 'Galactic', 'Singularity',
  'Cataclysmic', 'Universal', 'Multiversal', 'Chosen', 'Ascending', 'Transcending', 'Rifter'];
const RP_PER_TIER = 100;
const TOP_TIER = TIERS.length - 1;

// Demotion protection: once a player has reached one of these tiers they can
// never drop below its first RP. Floors start at Veteran so the early climb
// stays fast in both directions, and get denser toward the top.
const FLOOR_TIERS = [4, 6, 8, 10, 12, 14]; // Veteran, Galactic, Cataclysmic, Multiversal, Ascending, Rifter

function tierOf(rp) { return Math.max(0, Math.min(TOP_TIER, Math.floor(rp / RP_PER_TIER))); }
function tierName(tier) { return TIERS[Math.max(0, Math.min(TOP_TIER, tier))]; }
function tierStartRp(tier) { return tier * RP_PER_TIER; }

// RP the player can never fall below, given the highest RP they have ever held
function floorRp(peakRp) {
  const peakTier = tierOf(peakRp);
  let floor = 0;
  for (const t of FLOOR_TIERS) if (t <= peakTier) floor = tierStartRp(t);
  return floor;
}

// Display info for one player's standing
function describe(rp, peakRp) {
  const tier = tierOf(rp);
  return {
    rp: rp, tier: tier, name: tierName(tier),
    progress: tier === TOP_TIER ? rp - tierStartRp(TOP_TIER) : rp - tierStartRp(tier),   // RP into the tier
    floorRp: floorRp(Math.max(rp, peakRp || 0)),
  };
}

module.exports = { TIERS, RP_PER_TIER, TOP_TIER, FLOOR_TIERS, tierOf, tierName, tierStartRp, floorRp, describe };
