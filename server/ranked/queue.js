'use strict';
// Dynamic ranked queue.
//
// Each waiting player has a search window around their own tier that widens
// over time: exact tier (±0) for the first 15s, then +1 tier every 15s, up to a
// hard cap of ±3. Two players may share a lobby only if each one's window
// contains the other's tier, so the ±3 cap holds for every player in the lobby
// -- not just for whoever has waited longest.
//
// Ship power works the same way: two ships match only if their power ratio is
// inside both players' power windows (±12% at first, widening every 15s to a
// ±45% cap), so a starter ship never meets a maxed legendary one. A player
// whose power is unknown (old client) matches on tier alone.

const EXPAND_EVERY_MS = 15000;
const MAX_RANGE = 3;
const LOBBY_SIZE = 10;            // 5v5
// Once the oldest player has sat at the ±3 cap this long without a full
// lobby, start a smaller match rather than wait forever: an even number of humans
// (down to 1v1), or one pilot alone. Bots take every empty seat.
const PARTIAL_AFTER_MS = EXPAND_EVERY_MS * MAX_RANGE + 15000;   // 60s
const MIN_LOBBY = 2;
const SOLO_AFTER_MS = PARTIAL_AFTER_MS + 15000;                 // 75s: nobody else fits, fly with bots

function rangeFor(waitedMs) {
  return Math.min(MAX_RANGE, Math.floor(Math.max(0, waitedMs) / EXPAND_EVERY_MS));
}

// Seconds until the window next widens (null once at the cap) -- for the UI
function nextExpansionIn(waitedMs) {
  if (rangeFor(waitedMs) >= MAX_RANGE) return null;
  return Math.ceil((EXPAND_EVERY_MS - (waitedMs % EXPAND_EVERY_MS)) / 1000);
}

const POWER_STEPS = [0.12, 0.2, 0.3, 0.45];      // allowed |ln(powerA / powerB)| by range step
function powerRangeFor(waitedMs) { return POWER_STEPS[rangeFor(waitedMs)]; }

function compatible(a, b, now) {
  const diff = Math.abs(a.tier - b.tier);
  if (!(diff <= rangeFor(now - a.joinedAt) && diff <= rangeFor(now - b.joinedAt))) return false;
  if (!(a.power > 0) || !(b.power > 0)) return true;
  const gap = Math.abs(Math.log(a.power / b.power));
  return gap <= powerRangeFor(now - a.joinedAt) + 1e-9 && gap <= powerRangeFor(now - b.joinedAt) + 1e-9;
}

function createQueue(opts) {
  opts = opts || {};
  const now = opts.now || Date.now;
  const lobbySize = opts.lobbySize || LOBBY_SIZE;
  const waiting = new Map();      // id -> { id, tier, joinedAt }

  function join(id, tier, power) {
    if (!waiting.has(id)) waiting.set(id, { id: id, tier: tier, power: power > 0 ? power : null, joinedAt: now() });
    return status(id);
  }
  function leave(id) { return waiting.delete(id); }
  function has(id) { return waiting.has(id); }
  function size() { return waiting.size; }

  function status(id) {
    const e = waiting.get(id);
    if (!e) return null;
    const waited = now() - e.joinedAt;
    return { tier: e.tier, waitedMs: waited, range: rangeFor(waited), nextExpansionIn: nextExpansionIn(waited),
             minTier: Math.max(0, e.tier - rangeFor(waited)), maxTier: e.tier + rangeFor(waited), queued: waiting.size,
             botsIn: Math.max(0, Math.ceil((SOLO_AFTER_MS - waited) / 1000)),
             power: e.power, powerRange: Math.round((Math.exp(powerRangeFor(waited)) - 1) * 100) };
  }

  // Greedy grouping around the longest waiter: take players in wait order and
  // keep each one who is mutually compatible with everyone already picked.
  function groupFor(anchor, pool, t) {
    const group = [anchor];
    for (const c of pool) {
      if (c === anchor) continue;
      if (group.every(function (g) { return compatible(g, c, t); })) group.push(c);
      if (group.length === lobbySize) break;
    }
    return group;
  }

  // Pulls every lobby that can start right now out of the queue.
  // Returns an array of lobbies; each lobby is an array of queue entries.
  function matchmake() {
    const t = now();
    const lobbies = [];
    let pool = Array.from(waiting.values()).sort(function (a, b) { return a.joinedAt - b.joinedAt; });
    for (let i = 0; i < pool.length; i++) {
      const anchor = pool[i];
      if (!waiting.has(anchor.id)) continue;
      const group = groupFor(anchor, pool.filter(function (p) { return waiting.has(p.id); }), t);
      let take = 0;
      if (group.length >= lobbySize) take = lobbySize;
      else if (t - anchor.joinedAt >= PARTIAL_AFTER_MS && group.length >= MIN_LOBBY) take = group.length - (group.length % 2);
      else if (t - anchor.joinedAt >= SOLO_AFTER_MS) take = 1;
      if (take) {
        const lobby = group.slice(0, take);
        lobby.forEach(function (p) { waiting.delete(p.id); });
        lobbies.push(lobby);
      }
    }
    return lobbies;
  }

  return { join, leave, has, size, status, matchmake };
}

module.exports = { createQueue, rangeFor, powerRangeFor, nextExpansionIn, compatible, POWER_STEPS,
  EXPAND_EVERY_MS, MAX_RANGE, LOBBY_SIZE, PARTIAL_AFTER_MS, SOLO_AFTER_MS, MIN_LOBBY };
