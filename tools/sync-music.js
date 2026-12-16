#!/usr/bin/env node
// Keeps the game's soundtrack in step with your GarageBand songs.
//
//  - finds GarageBand projects (*.band) on the Desktop and in ~/Music/GarageBand
//  - exports any project that's new or changed since its last export
//    (drives GarageBand: Share > Export Song to Disk, AAC, into ~/Music/GarageBand)
//  - also picks up songs you exported yourself (m4a / mp3 / wav in ~/Music/GarageBand)
//  - copies each song into music/<name>.<ext> and writes music/tracks.json,
//    which the game reads at startup to build its playlists
//
// Where a song plays comes from tools/music-roles.json (new songs get the "*" roles).
// tools/build-itch.sh runs this before every build.
//
// usage: node tools/sync-music.js [--no-export]
// env:   NO_GB_EXPORT=1             never drive GarageBand (only use existing exports)
//        MUSIC_PROJECT_DIRS=a:b     where to look for .band projects
//        MUSIC_EXPORT_DIR=dir       where GarageBand exports land
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const HOME = process.env.HOME;
const ROOT = path.resolve(__dirname, '..');
const OUT = process.env.MUSIC_OUT || path.join(ROOT, 'music');
const PROJECT_DIRS = (process.env.MUSIC_PROJECT_DIRS || [path.join(HOME, 'Desktop'), path.join(HOME, 'Music', 'GarageBand')].join(':')).split(':').filter(Boolean);
const EXPORT_DIR = process.env.MUSIC_EXPORT_DIR || path.join(HOME, 'Music', 'GarageBand');
const NO_EXPORT = process.argv.includes('--no-export') || process.env.NO_GB_EXPORT === '1';
const AUDIO = /\.(m4a|mp3|wav)$/i;

const log = (m) => console.log('[music] ' + m);
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'track';
const titleCase = (s) => s.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
// "Kill Streak 1 - 16:12:2026, 7.38 pm.m4a" -> "Kill Streak"; "My Tune.mp3" -> "My Tune"
function songName(file) {
  let n = file.replace(AUDIO, '');
  n = n.replace(/ - \d{1,2}[:/.]\d{1,2}[:/.]\d{2,4}.*$/, '');
  return n.trim();
}
function ls(dir) { try { return fs.readdirSync(dir); } catch (e) { return []; } }
// a .band is a folder: its newest file says when the song was last edited
function newestMtime(p) {
  let st; try { st = fs.statSync(p); } catch (e) { return 0; }
  if (!st.isDirectory()) return st.mtimeMs;
  let m = 0;
  for (const f of ls(p)) if (f !== 'Output') m = Math.max(m, newestMtime(path.join(p, f)));
  return m;
}

let roles = {};
try { roles = JSON.parse(fs.readFileSync(path.join(__dirname, 'music-roles.json'), 'utf8')); } catch (e) { log('no tools/music-roles.json, every song goes everywhere'); }
const roleKeys = Object.keys(roles).reduce((o, k) => (o[k.toLowerCase()] = roles[k], o), {});
const skip = new Set((roles.skip || []).map((s) => s.toLowerCase()));
const rolesFor = (title) => roleKeys[title.toLowerCase()] || roles['*'] || ['menu', 'fight'];

// ── 1. what's out there ──
const songs = new Map();          // key: slug -> { title, band, bandM, exp, expM }
// GarageBand opens some projects as a copy ("Song 1.band") and names the export after
// the copy, so "Song 1" counts as "Song" whenever a project called "Song" exists
const bands = [];
for (const dir of PROJECT_DIRS) for (const f of ls(dir)) if (/\.band$/i.test(f)) bands.push({ dir, f, name: f.replace(/\.band$/i, '') });
const baseNames = new Set(bands.map((b) => slug(b.name)));
const canonical = (t) => { const m = /^(.*) \d+$/.exec(t); return m && baseNames.has(slug(m[1])) ? m[1] : t; };
const get = (title) => { title = canonical(title); const k = slug(title); if (!songs.has(k)) songs.set(k, { title }); return songs.get(k); };
for (const { dir, f, name } of bands) {
  const s = get(name);
  const p = path.join(dir, f), m = newestMtime(p);
  if (!s.band || m > s.bandM) { s.band = p; s.bandM = m; }
}
function scanExports() {
  for (const f of ls(EXPORT_DIR)) {
    if (!AUDIO.test(f)) continue;
    const s = get(songName(f)), p = path.join(EXPORT_DIR, f), m = fs.statSync(p).mtimeMs;
    if (!s.exp || m > s.expM) { s.exp = p; s.expM = m; }
  }
}
scanExports();

// ── 2. export new / edited projects ──
function waitForExport(since) {
  const deadline = Date.now() + 15 * 60 * 1000;
  let last = null, size = -1;
  while (Date.now() < deadline) {
    execFileSync('sleep', ['3']);
    const fresh = ls(EXPORT_DIR).filter((f) => AUDIO.test(f)).map((f) => path.join(EXPORT_DIR, f))
      .filter((p) => fs.statSync(p).mtimeMs >= since).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
    if (fresh) {
      const sz = fs.statSync(fresh).size;
      if (fresh === last && sz === size && sz > 100000) return fresh;
      last = fresh; size = sz;
    }
  }
  return null;
}
for (const s of songs.values()) {
  if (!s.band || skip.has(s.title.toLowerCase())) continue;
  if (s.exp && s.expM >= s.bandM - 5000) continue;            // export is up to date
  const why = s.exp ? 'edited since its last export' : 'new';
  if (NO_EXPORT) { log(`"${s.title}" is ${why} but exporting is off; ${s.exp ? 'using the old export' : 'skipping it'}`); continue; }
  log(`"${s.title}" is ${why}: exporting it from GarageBand (GarageBand will open; this can take a few minutes)...`);
  const t0 = Date.now() - 2000;
  let r = '';
  try { r = execFileSync('osascript', [path.join(__dirname, 'gb-export.applescript'), s.band, s.title], { encoding: 'utf8', timeout: 12 * 60 * 1000 }).trim(); }
  catch (e) { r = 'ERROR ' + (e.stderr || e.message).toString().trim(); }
  if (r !== 'OK') { log(`  couldn't export "${s.title}": ${r}. Export it yourself (Share > Export Song to Disk) and build again.`); continue; }
  const f = waitForExport(t0);
  if (!f) { log(`  export of "${s.title}" never appeared in ${EXPORT_DIR}`); continue; }
  s.exp = f; s.expM = fs.statSync(f).mtimeMs;
  log(`  exported: ${path.basename(f)}`);
}

// ── 3. copy into music/ and write the track list ──
fs.mkdirSync(OUT, { recursive: true });
let prev = {};
try { for (const t of JSON.parse(fs.readFileSync(path.join(OUT, 'tracks.json'), 'utf8')).tracks || []) prev[t.file] = t.title; } catch (e) {}
const tracks = [], kept = new Set();
for (const s of songs.values()) {
  if (!s.exp || skip.has(s.title.toLowerCase())) continue;
  const file = slug(s.title) + path.extname(s.exp).toLowerCase(), dst = path.join(OUT, file);
  let same = false;
  try { const a = fs.statSync(dst); same = a.size === fs.statSync(s.exp).size && a.mtimeMs >= s.expM; } catch (e) {}
  if (!same) { fs.copyFileSync(s.exp, dst); log(`added ${file}  (${s.title})`); }
  // one file per song: drop an older copy in another format
  for (const f of ls(OUT)) if (f !== file && AUDIO.test(f) && f.replace(AUDIO, '') === slug(s.title)) fs.unlinkSync(path.join(OUT, f));
  tracks.push({ file, title: s.title, roles: rolesFor(s.title) }); kept.add(file);
}
// songs already in music/ whose project/export isn't around any more stay in the game
for (const f of ls(OUT)) {
  if (!AUDIO.test(f) || kept.has(f)) continue;
  const title = prev[f] || titleCase(f.replace(AUDIO, ''));
  if (skip.has(title.toLowerCase())) { fs.unlinkSync(path.join(OUT, f)); log(`removed ${f} (listed under "skip")`); continue; }
  tracks.push({ file: f, title, roles: rolesFor(title) });
}
tracks.sort((a, b) => a.title.localeCompare(b.title));
fs.writeFileSync(path.join(OUT, 'tracks.json'), JSON.stringify({ tracks }, null, 2) + '\n');
log(tracks.length + ' songs: ' + tracks.map((t) => `${t.title} [${t.roles.join(', ')}]`).join(' · '));
