'use strict';
// Ranked match lifecycle: queue -> balanced teams -> live score race -> RP.
//
// Online play simulates enemies on each client (there is no ship-vs-ship
// netcode), so a ranked match is a team score race: both teams fight their
// own AI waves for MATCH_MS and the team with more combined kills wins. Kill
// counts arrive through the server's cheat checks before they reach here.
//
// I/O is injected (send, store, now) so the whole flow is unit-testable.

const { createQueue } = require('./queue.js');
const { balanceTeams } = require('./balancer.js');
const { calcRp, teamResults } = require('./rp.js');
const { tierOf, describe } = require('./tiers.js');
const { teamScores } = require('./score.js');

const COUNTDOWN_MS = 5000;     // between "match found" and the start
const MATCH_MS     = 120000;   // matches the client's 2:00 team-battle timer
const GRACE_MS     = 4000;     // lets the last kill report arrive
const TEAM_SIZE    = 5;
const BOT_RP_SHARE = 0.5;      // a match against bots alone moves RP half as much

function createRankedService(deps) {
  const now = deps.now || Date.now;
  const send = deps.send;                       // (userId, msg)
  const store = deps.store;                     // { get(id) -> record|null, set(id, record) }
  const queue = createQueue({ now: now, lobbySize: deps.lobbySize });
  const matches = new Map();                    // matchId -> match
  const playerMatch = new Map();                // userId -> matchId
  const look = deps.look || function () { return null; };                 // (userId) -> { build, skin } | null
  const makeBots = deps.makeBots || function () { return []; };           // (rank, n, takenNames) -> [{ name, isBot, tier, build, skin }]
  const names = new Map();                      // userId -> display name
  let seq = 1;

  function record(id) {
    return store.get(id) || { rp: 0, peakRp: 0, wins: 0, losses: 0, draws: 0 };
  }
  function standing(id) {
    const r = record(id);
    return Object.assign(describe(r.rp, r.peakRp), { wins: r.wins, losses: r.losses, draws: r.draws });
  }

  // ── Queue ──────────────────────────────────────────────────────────────────
  function joinQueue(id, name, power) {
    if (playerMatch.has(id)) return { error: 'Already in a ranked match.' };
    names.set(id, name || id);
    const st = queue.join(id, tierOf(record(id).rp), power);
    return { status: st };
  }
  function leaveQueue(id) { return queue.leave(id); }
  function queueStatus(id) { return queue.status(id); }

  // ── Matches ────────────────────────────────────────────────────────────────
  function startMatch(lobby) {
    // Unknown power counts as the lobby's average so it doesn't skew the split
    const known = lobby.filter(function (e) { return e.power > 0; });
    const avgP = known.length ? known.reduce(function (s, e) { return s + e.power; }, 0) / known.length : 0;
    const players = lobby.map(function (e) { return { id: e.id, tier: e.tier, rp: record(e.id).rp, power: e.power > 0 ? e.power : avgP }; });
    // One pilot nobody could be matched with: they fly against a full bot team
    const teams = players.length > 1 ? balanceTeams(players) : { a: players, b: [], avgTierA: players[0].tier, avgTierB: players[0].tier };
    const t = now();
    const match = {
      id: 'm' + (seq++), startsAt: t + COUNTDOWN_MS, endsAt: t + COUNTDOWN_MS + MATCH_MS,
      teams: { a: teams.a.map(function (p) { return p.id; }), b: teams.b.map(function (p) { return p.id; }) },
      avgTier: { a: teams.avgTierA, b: teams.avgTierB },
      kills: {}, squad: {}, left: {}, done: false,
    };
    matches.set(match.id, match);
    // Empty seats go to bots at the lobby's average rank
    const rank = players.reduce(function (sum, p) { return sum + p.tier; }, 0) / players.length;
    const taken = players.map(function (p) { return names.get(p.id) || p.id; });
    match.bots = { a: makeBots(rank, TEAM_SIZE - match.teams.a.length, taken), b: makeBots(rank, TEAM_SIZE - match.teams.b.length, taken) };
    ['a', 'b'].forEach(function (side) {
      const other = side === 'a' ? 'b' : 'a';
      const roster = function (s) { return match.teams[s].map(function (pid) {
        const l = look(pid) || {};
        return { name: names.get(pid) || pid, tier: tierOf(record(pid).rp), build: l.build || null, skin: l.skin || {} };
      }).concat(match.bots[s]); };
      match.teams[side].forEach(function (pid) {
        playerMatch.set(pid, match.id);
        match.kills[pid] = 0;
        send(pid, { type: 'ranked_match', matchId: match.id, team: side, startsIn: COUNTDOWN_MS, durationMs: MATCH_MS,
          teammates: roster(side), opponents: roster(other),
          avgTier: Math.round(match.avgTier[side] * 10) / 10, opponentAvgTier: Math.round(match.avgTier[other] * 10) / 10 });
      });
    });
    return match;
  }

  function scores(match) {
    const side = function (s) { return match.teams[s].map(function (pid) { return Object.assign({ kills: match.kills[pid] || 0, left: !!match.left[pid] }, match.squad[pid]); }); };
    return teamScores(side('a'), side('b'));
  }

  // A player's latest (already cheat-checked) kill total for their ranked match
  // squad: { wing, lost } from score.js noteSquad
  function report(id, kills, squad) {
    const match = matches.get(playerMatch.get(id));
    if (!match || match.done || now() < match.startsAt || match.left[id]) return false;
    match.kills[id] = Math.max(match.kills[id] || 0, kills);
    if (squad) match.squad[id] = squad;
    const s = scores(match);
    match.teams.a.concat(match.teams.b).forEach(function (pid) {
      const mine = match.teams.a.indexOf(pid) !== -1 ? 'a' : 'b';
      send(pid, { type: 'ranked_score', ours: s[mine], theirs: s[mine === 'a' ? 'b' : 'a'] });
    });
    return true;
  }

  // Leaving (disconnect, quitting, getting suspended) forfeits: the player's
  // kills stop counting and they take a full loss.
  function leave(id) {
    queue.leave(id);
    const match = matches.get(playerMatch.get(id));
    if (match && !match.done) match.left[id] = true;
  }

  function finish(match) {
    match.done = true;
    const s = scores(match), res = teamResults(s.a, s.b);
    const results = [];
    ['a', 'b'].forEach(function (side) {
      const other = side === 'a' ? 'b' : 'a';
      match.teams[side].forEach(function (pid) {
        const left = !!match.left[pid];
        const result = left ? 'loss' : res[side];
        const r = record(pid);
        const calc = calcRp({ rp: r.rp, peakRp: r.peakRp }, { result: result, opponentAvgTier: match.avgTier[other], left: left,
          share: match.teams[other].length ? 1 : BOT_RP_SHARE });
        r.rp = calc.rpAfter; r.peakRp = calc.peakRp;
        if (result === 'win') r.wins++; else if (result === 'loss') r.losses++; else r.draws++;
        store.set(pid, r);
        playerMatch.delete(pid);
        const out = Object.assign({ type: 'ranked_result', matchId: match.id, result: result, left: left,
          ours: s[side], theirs: s[other], vsBots: !match.teams[other].length }, calc, { standing: standing(pid) });
        results.push(Object.assign({ id: pid }, out));
        send(pid, out);
      });
    });
    matches.delete(match.id);
    return results;
  }

  // Run about once a second: forms new matches and ends finished ones
  function tick() {
    const started = queue.matchmake().map(startMatch);
    const finished = [];
    matches.forEach(function (m) { if (!m.done && now() >= m.endsAt + GRACE_MS) finished.push(finish(m)); });
    return { started: started, finished: finished };
  }

  return { joinQueue, leaveQueue, queueStatus, report, leave, tick, standing,
           inMatch: function (id) { return playerMatch.has(id); },
           matchStart: function (id) { const m = matches.get(playerMatch.get(id)); return m ? m.startsAt : 0; } };
}

module.exports = { createRankedService, COUNTDOWN_MS, MATCH_MS, GRACE_MS };
