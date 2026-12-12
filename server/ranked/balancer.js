'use strict';
// Team balancer: splits an even-sized lobby into two equal-sized teams whose
// average tiers and average ship power are as close as possible.
//
// Lobbies are at most 10 players, so we can simply try every split: C(10,5) =
// 252, halved to 126 by always keeping the first player on team A. That gives
// the true optimum instead of a greedy approximation. Ties on tier average are
// broken by average RP, so two lobbies with the same tiers still come out fair.

function avg(list, key) { return list.length ? list.reduce(function (s, p) { return s + (p[key] || 0); }, 0) / list.length : 0; }

function* combinations(n, k, start, picked) {
  start = start || 0; picked = picked || [];
  if (picked.length === k) { yield picked.slice(); return; }
  for (let i = start; i <= n - (k - picked.length); i++) {
    picked.push(i);
    yield* combinations(n, k, i + 1, picked);
    picked.pop();
  }
}

// players: [{ id, tier, rp }]  ->  { a: [...], b: [...], tierGap, rpGap }
function balanceTeams(players) {
  if (players.length < 2 || players.length % 2) throw new Error('need an even number of players (got ' + players.length + ')');
  const n = players.length, half = n / 2;
  let best = null;
  for (const restIdx of combinations(n - 1, half - 1)) {
    const inA = new Set([0].concat(restIdx.map(function (i) { return i + 1; })));
    const a = [], b = [];
    players.forEach(function (p, i) { (inA.has(i) ? a : b).push(p); });
    const tierGap = Math.abs(avg(a, 'tier') - avg(b, 'tier'));
    const rpGap = Math.abs(avg(a, 'rp') - avg(b, 'rp'));
    // Ship power counts like tiers: 150 power of average gap ~ one tier
    const powerGap = Math.abs(avg(a, 'power') - avg(b, 'power'));
    const cost = tierGap + powerGap / 150;
    if (!best || cost < best.cost - 1e-9 || (Math.abs(cost - best.cost) < 1e-9 && rpGap < best.rpGap)) {
      best = { a: a, b: b, tierGap: tierGap, rpGap: rpGap, powerGap: powerGap, cost: cost };
    }
  }
  best.avgTierA = avg(best.a, 'tier');
  best.avgTierB = avg(best.b, 'tier');
  return best;
}

module.exports = { balanceTeams, avg };
