'use strict';
// Moderation engine: chat toxicity, targeted harassment ("revenge arcs"),
// 5v5 cheat checks, and the escalating penalty ladder.
//
// Pure logic with an injectable clock and no I/O, so it is unit-testable.
// The server persists `state` (see toJSON/fromJSON) and appends the returned
// log entries to disk.

const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;

// ── Penalty ladder ────────────────────────────────────────────────────────────
// Rung = prior offenses in the last 30 days + a jump for the offense's severity,
// so a first slur lands straight on a suspension while a first bit of spam
// only earns a warning.
const LADDER = [
  { action: 'warning' },
  { action: 'mute',    ms: 10 * MIN },
  { action: 'suspend', ms: DAY },
  { action: 'suspend', ms: 7 * DAY },
];
const SEVERITY_JUMP = { 1: 0, 2: 1, 3: 2 };
const OFFENSE_WINDOW = 30 * DAY;

// ── Word lists (matched on normalized, de-leeted, de-duplicated words) ────────
// Slurs: always severe, whoever they're aimed at. Words that are usually
// innocent ("chink in the armor", the country Niger) are deliberately left out
// -- a false positive here means an automatic suspension.
const SLURS = ['nigger', 'nigga', 'faggot', 'fag', 'tranny', 'spic', 'kike', 'wetback', 'gook', 'raghead',
  'towelhead', 'beaner'];
// Encouraging self-harm: always severe.
const SELF_HARM = ['kys', 'kill yourself', 'kill urself', 'kill your self', 'kill ur self', 'neck yourself',
  'hang yourself', 'go die', 'end yourself', 'unalive yourself', 'drink bleach', 'slit your wrists'];
// Violence words only become a threat next to a real-world marker -- "i'll kill
// you" on its own is normal trash talk in a shooter.
const VIOLENCE = ['kill', 'hurt', 'beat', 'stab', 'shoot', 'find', 'come for', 'murder', 'hunt'];
// Threats that need no violence word
const THREATS = ['dox', 'swat you', 'know where you live', 'know where u live', 'leak your address', 'leak your ip'];
const REAL_WORLD = ['irl', 'in real life', 'where you live', 'where u live', 'your house', 'your address',
  'your family', 'your school', 'dox', 'swat', 'ip address'];
const INSULTS = ['idiot', 'stupid', 'moron', 'loser', 'trash', 'garbage', 'braindead', 'brain dead', 'dumb',
  'pathetic', 'worthless', 'ugly', 'clown', 'imbecile', 'cancer', 'waste of space', 'nobody likes you',
  'piece of shit', 'scum', 'disgusting', 'retard'];
const PROFANITY = ['fuck', 'shit', 'bitch', 'asshole', 'cunt', 'dick', 'pussy', 'slut', 'whore', 'bastard',
  'twat', 'wanker', 'douche', 'motherfucker'];
// Second-person markers: an insult only counts when it is aimed at someone.
const DIRECTED = ['you', 'u', 'ur', 'your', 'youre', 'yours', 'ya'];

// ── Text normalization ────────────────────────────────────────────────────────
const LEET = { '0': 'o', '1': 'i', '!': 'i', '|': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', '$': 's',
  '7': 't', '+': 't', '8': 'b', '9': 'g' };

function stripMarks(s) {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[​-‏⁠﻿]/g, '');
}
function dedupe(s) { return s.replace(/(.)\1+/g, '$1'); }

function prep(text) {
  let s = stripMarks(String(text || '').toLowerCase());
  s = s.replace(/(^|\s)@(?=\w)/g, '$1');                       // "@name" mentions
  // Leet only next to letters, so "gg 5" or "2v2" don't turn into words
  s = s.replace(/(?<=[a-z])[0134578@$|+9]|[0134578@$|+9](?=[a-z])/g, function (c) { return LEET[c]; });
  s = s.replace(/(?<=[a-z])!(?=[a-z])/g, 'i');
  // "k.y.s", "f-u-c-k", "s*h*i*t" -> joined (punctuation-separated single letters only)
  s = s.replace(/(?:[a-z][.\-_*,~]+){2,}[a-z]/g, function (m) { return m.replace(/[^a-z]/g, ''); });
  return s;
}

// Space-padded, de-leeted, de-duplicated string for whole-word matching
function normalize(text) {
  let s = prep(text).replace(/[^a-z\s']/g, ' ').replace(/'/g, '');
  s = dedupe(s).replace(/\s+/g, ' ').trim();
  return ' ' + s + ' ';
}
// "k y s" style evasion: runs of 3+ space-separated single letters, joined.
// Kept separate (and only checked for severe terms) because ordinary chat like
// "u r a" is also single letters.
function spacedRuns(text) {
  const out = [];
  const s = prep(text).replace(/[^a-z\s]/g, ' ');
  const re = /(?:^|\s)((?:[a-z]\s+){2,}[a-z])(?=\s|$)/g;
  let m;
  while ((m = re.exec(s))) out.push(dedupe(m[1].replace(/\s+/g, '')));
  return out;
}

function esc(w) { return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
// Whole-word matchers; `suffix` allows endings like idiot-s, fuck-ing, kill-ed.
// Short words get no suffix so e.g. "spic" can't match "spicy".
function matcher(list, suffix) {
  const res = list.map(function (w) {
    const n = normalize(w).trim();
    const sfx = suffix && n.length > 4 ? '[a-z]{0,' + suffix + '}' : (suffix ? 's?' : '');
    return { word: w, re: new RegExp('(^| )' + esc(n) + sfx + '( |$)'), flat: n.replace(/ /g, '') };
  });
  return function (norm) {
    for (let i = 0; i < res.length; i++) if (res[i].re.test(norm)) return res[i].word;
    return null;
  };
}
function flatMatcher(list) {
  const flats = list.map(function (w) { return { word: w, flat: normalize(w).replace(/ /g, '') }; })
    .filter(function (x) { return x.flat.length >= 3; });
  return function (runs) {
    for (let i = 0; i < runs.length; i++)
      for (let j = 0; j < flats.length; j++) if (runs[i].indexOf(flats[j].flat) !== -1) return flats[j].word;
    return null;
  };
}
const M = {
  slur: matcher(SLURS, 3), selfHarm: matcher(SELF_HARM, 0), violence: matcher(VIOLENCE, 3),
  realWorld: matcher(REAL_WORLD, 0), threat: matcher(THREATS, 3), insult: matcher(INSULTS, 3), profanity: matcher(PROFANITY, 4),
  directed: matcher(DIRECTED, 0),
  spelledSlur: flatMatcher(SLURS), spelledSelfHarm: flatMatcher(SELF_HARM),
};

// Classifies one chat message. Returns { level: 'clean'|'mild'|'toxic'|'severe', reasons[], targets[] }
function classify(text, knownUsers) {
  const norm = normalize(text), runs = spacedRuns(text);
  const reasons = [];
  let level = 'clean';
  if (M.slur(norm) || M.spelledSlur(runs)) { reasons.push('slur'); level = 'severe'; }
  if (M.selfHarm(norm) || M.spelledSelfHarm(runs)) { reasons.push('self-harm encouragement'); level = 'severe'; }
  if ((M.violence(norm) && M.realWorld(norm)) || M.threat(norm)) { reasons.push('real-world threat'); level = 'severe'; }

  const targets = [];
  (knownUsers || []).forEach(function (u) {
    const n = normalize(u).trim();
    if (n.length >= 3 && new RegExp('(^| )' + esc(n) + '( |$)').test(norm)) targets.push(u.toLowerCase());
  });
  const aimed = !!M.directed(norm) || targets.length > 0;
  const insult = M.insult(norm), prof = M.profanity(norm);
  if (level !== 'severe') {
    if (aimed && (insult || prof)) { reasons.push('insult aimed at a player'); level = 'toxic'; }
    else if (prof) level = 'mild';
  }
  return { level: level, reasons: reasons, targets: targets };
}

// Masks profanity for display (mild messages still go through)
function maskProfanity(text) {
  return String(text).replace(new RegExp('\\b(' + PROFANITY.join('|') + ')\\w*', 'gi'), function (m) {
    return m[0] + '*'.repeat(Math.max(1, m.length - 1));
  });
}

// ── Moderator ─────────────────────────────────────────────────────────────────
function createModerator(opts) {
  opts = opts || {};
  const now = opts.now || Date.now;
  const keyOf = function (name) { return (opts.resolve && opts.resolve(name)) || String(name).toLowerCase(); };   // shown name -> account
  // Persisted state. Keys are lowercase usernames.
  const state = { players: {}, grudges: {} };
  // Transient (per-process) state
  const chatRecent = {};   // user -> [{t, norm}]
  const toxicPts = {};     // user -> [{t, pts}]
  const lastJoin = {};     // user -> time they last joined chat
  const sockets = new WeakMap();

  function player(u) {
    if (!state.players[u]) state.players[u] = { offenses: [], muteUntil: 0, suspendUntil: 0, banned: false, banReason: '' };
    return state.players[u];
  }

  // Records an offense and returns the penalty applied + a log entry
  function punish(u, category, severity, evidence) {
    const p = player(u), t = now();
    const recent = p.offenses.filter(function (o) { return t - o.t < OFFENSE_WINDOW; }).length;
    const rung = Math.min(LADDER.length - 1, recent + (SEVERITY_JUMP[severity] || 0));
    const step = LADDER[rung];
    const offense = { t: t, category: category, severity: severity, action: step.action, evidence: evidence };
    if (step.action === 'mute') p.muteUntil = Math.max(p.muteUntil, t + step.ms);
    if (step.action === 'suspend') p.suspendUntil = Math.max(p.suspendUntil, t + step.ms);
    offense.until = step.ms ? t + step.ms : 0;
    // Repeat offenders at the top rung get flagged for a human decision on a permanent ban
    offense.reviewFlag = recent + (SEVERITY_JUMP[severity] || 0) >= LADDER.length;
    p.offenses.push(offense);
    if (p.offenses.length > 50) p.offenses = p.offenses.slice(-50);
    return { user: u, category: category, severity: severity, action: step.action, until: offense.until,
             reviewFlag: offense.reviewFlag, log: Object.assign({ user: u }, offense) };
  }

  function status(u) {
    const p = state.players[u], t = now();
    if (!p) return { banned: false, suspendedUntil: 0, mutedUntil: 0 };
    return { banned: p.banned, banReason: p.banReason,
             suspendedUntil: p.suspendUntil > t ? p.suspendUntil : 0,
             mutedUntil: p.muteUntil > t ? p.muteUntil : 0 };
  }
  function canLogin(u) {
    const s = status(u);
    if (s.banned) return { ok: false, reason: 'This account is permanently banned' + (s.banReason ? ': ' + s.banReason : '') + '.' };
    if (s.suspendedUntil) {
      const last = state.players[u].offenses.slice(-1)[0];
      return { ok: false, until: s.suspendedUntil,
               reason: 'This account is suspended' + (last ? ' for ' + last.category : '') + '.' };
    }
    return { ok: true };
  }

  // ── Revenge arc / targeted harassment ──────────────────────────────────────
  // A grudge is a per-(sender -> target) score that decays with a 24h half-life
  // and is persisted, so a feud carries across sessions and days.
  const GRUDGE_HALF_LIFE = DAY, GRUDGE_TRIGGER = 3.5;  // ~4 hostile messages at one person within an hour
  function grudge(from, to) {
    const k = from + '>' + to, t = now();
    let g = state.grudges[k];
    if (!g) g = state.grudges[k] = { score: 0, t: t, days: [], followed: 0 };
    g.score *= Math.pow(0.5, (t - g.t) / GRUDGE_HALF_LIFE);
    g.t = t;
    return g;
  }
  function noteJoin(u) { lastJoin[u] = now(); }

  // ── Chat ─────────────────────────────────────────────────────────────────────
  // Returns { allow, text (to broadcast), notice (to sender), penalty (or null) }
  function checkChat(u, text, knownUsers) {
    const t = now();
    const st = status(u);
    if (st.banned || st.suspendedUntil) return { allow: false, notice: 'Your account is suspended.' };
    if (st.mutedUntil) return { allow: false, notice: 'You are muted until ' + new Date(st.mutedUntil).toISOString() + '.' };

    // Spam: flooding or the same message repeated
    const recent = (chatRecent[u] = (chatRecent[u] || []).filter(function (m) { return t - m.t < MIN; }));
    const norm = normalize(text);
    const burst = recent.filter(function (m) { return t - m.t < 5000; }).length;
    const repeats = recent.filter(function (m) { return m.norm === norm; }).length;
    recent.push({ t: t, norm: norm });
    if (burst >= 5 || repeats >= 3) {
      const already = recent.some(function (m) { return m.spamFlagged; });
      recent[recent.length - 1].spamFlagged = true;
      const pen = already ? null : punish(u, 'spam', 1, { message: text, burst: burst + 1, repeats: repeats + 1 });
      return { allow: false, notice: 'Slow down — repeated or rapid-fire messages are blocked.', penalty: pen };
    }

    const others = (knownUsers || []).filter(function (n) { return keyOf(n) !== u; });
    const c = classify(text, others);
    let penalty = null, allow = true, notice = null;

    if (c.level === 'severe') {
      allow = false;
      notice = 'Message blocked: ' + c.reasons.join(', ') + '.';
      penalty = punish(u, c.reasons[0], 3, { message: text });
    } else if (c.level === 'toxic') {
      // One insult is a warning shot; three within 10 minutes is an offense
      const pts = (toxicPts[u] = (toxicPts[u] || []).filter(function (p) { return t - p.t < 10 * MIN; }));
      pts.push({ t: t, text: text });
      if (pts.length >= 3) {
        penalty = punish(u, 'toxic chat', 1, { messages: pts.map(function (p) { return p.text; }) });
        toxicPts[u] = [];
      } else {
        notice = 'Keep it civil — insulting other pilots leads to mutes and suspensions.';
      }
    }

    // Hostility aimed at named players feeds the grudge tracker
    if ((c.level === 'toxic' || c.level === 'severe') && c.targets.length) {
      c.targets.map(keyOf).forEach(function (target) {
        const g = grudge(u, target);
        let w = c.level === 'severe' ? 2 : 1;
        // Following someone: an existing grudge, the target leaves and comes back,
        // and the sender goes after them within 3 minutes of that return. Merely
        // being in chat at the same time as a fresh join doesn't count.
        const joined = lastJoin[target];
        if (joined && g.score > 0.5 && g.lastHostileAt && joined > g.lastHostileAt &&
            t - joined < 3 * MIN && g.lastFollowJoin !== joined) {
          w *= 2; g.followed++; g.lastFollowJoin = joined;
        }
        g.score += w;
        g.lastHostileAt = t;
        const day = Math.floor(t / DAY);
        if (g.days.indexOf(day) === -1) g.days.push(day);
        if (g.days.length > 14) g.days = g.days.slice(-14);
        // One message, one penalty: if it was already punished (e.g. a slur),
        // the grudge still grows but doesn't add a second offense on top
        if (g.score >= GRUDGE_TRIGGER && !penalty) {
          const arc = g.days.length >= 2 || g.followed >= 2;
          const hp = punish(u, arc ? 'revenge arc (sustained targeting of ' + target + ')' : 'targeted harassment of ' + target,
            arc ? 3 : 2, { target: target, message: text, grudgeScore: Math.round(g.score * 10) / 10,
                          daysActive: g.days.length, followedAfterJoin: g.followed });
          g.score -= GRUDGE_TRIGGER;
          penalty = hp;
          if (allow) { allow = false; notice = 'Message blocked: repeated targeting of another pilot.'; }
        }
      });
    }

    return { allow: allow, text: c.level === 'clean' ? text : maskProfanity(text), notice: notice, penalty: penalty };
  }

  // ── 5v5 cheat checks ───────────────────────────────────────────────────────
  // The game is simulated on each client, so the server can only sanity-check
  // what clients report. Five AI enemies respawn every 15s, so kills can't
  // outpace 5 per 15s of match time (+2 slack for multi-kills at a boundary).
  const MAX_REPORT_HP = 600; // highest possible hull is ~415 (all parts max level)
  function maxKillsAt(elapsedMs) { return 5 + 5 * Math.ceil(elapsedMs / 15000) + 2; }

  function checkMatchReport(u, report, match) {
    const kills = report.kills, hp = report.hp;
    if (typeof kills !== 'number' || !Number.isInteger(kills) || kills < 0 || kills > 1e6 ||
        typeof hp !== 'number' || !isFinite(hp) || hp < 0 || hp > MAX_REPORT_HP) {
      return punish(u, 'tampered match report', 3, { kills: kills, hp: hp });
    }
    if (kills < (match.lastKills || 0)) {
      return punish(u, 'tampered match report', 3, { kills: kills, previous: match.lastKills });
    }
    const elapsed = now() - match.startedAt;
    if (kills > maxKillsAt(elapsed)) {
      return punish(u, 'impossible kill rate', 3, { kills: kills, seconds: Math.round(elapsed / 1000), maxPossible: maxKillsAt(elapsed) });
    }
    match.lastKills = kills;
    return null;
  }

  // Message flood / junk traffic on a socket (per-connection counters live on `conn`)
  function checkTraffic(u, conn, kind) {
    const t = now();
    conn.times = (conn.times || []).filter(function (x) { return t - x < 2000; });
    conn.times.push(t);
    if (kind === 'bad') {
      conn.bad = (conn.bad || []).filter(function (x) { return t - x < MIN; });
      conn.bad.push(t);
      if (conn.bad.length === 20 && u) return punish(u, 'protocol tampering', 2, { badMessagesPerMinute: 20 });
    }
    if (conn.times.length === 60 && u) return punish(u, 'message flooding', 1, { messagesIn2s: 60 });
    return null;
  }
  function shouldDrop(conn) { return (conn.times || []).length >= 60; }

  // ── Admin ────────────────────────────────────────────────────────────────────
  function lift(u) {
    const p = state.players[u]; if (!p) return false;
    p.muteUntil = 0; p.suspendUntil = 0; p.banned = false; p.banReason = '';
    return true;
  }
  function ban(u, reason) { const p = player(u); p.banned = true; p.banReason = reason || ''; return true; }
  function summary() {
    const t = now();
    return Object.keys(state.players).map(function (u) {
      const p = state.players[u], s = status(u);
      return { user: u, banned: p.banned, suspendedUntil: s.suspendedUntil, mutedUntil: s.mutedUntil,
               offenses30d: p.offenses.filter(function (o) { return t - o.t < OFFENSE_WINDOW; }).length,
               needsReview: p.offenses.some(function (o) { return o.reviewFlag; }) && !p.banned,
               last: p.offenses.slice(-1)[0] || null };
    });
  }
  function detail(u) { return state.players[u] ? JSON.parse(JSON.stringify(state.players[u])) : null; }

  return {
    state: state, classify: classify, checkChat: checkChat, checkMatchReport: checkMatchReport,
    checkTraffic: checkTraffic, shouldDrop: shouldDrop, noteJoin: noteJoin, status: status, canLogin: canLogin,
    punish: punish, lift: lift, ban: ban, summary: summary, detail: detail,
    toJSON: function () { return state; },
    load: function (data) {
      if (data && data.players) state.players = data.players;
      if (data && data.grudges) state.grudges = data.grudges;
    },
  };
}

module.exports = { createModerator, classify, normalize, maskProfanity, LADDER, MIN, HOUR, DAY };
