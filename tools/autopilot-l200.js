// AI test pilot: plays all of campaign level 200 by itself (dreadnought, capture,
// interrogation, boxing, stomp, outpost escape, the Aegis, finisher, victory).
// Test tool only -- it drives the game through the window.__SA debug hooks,
// which exist only when __SA_DEBUG is set and are stripped from the itch build.
//
//   node ws-server.js                       (game on http://localhost:8080)
//   NODE_PATH=<dir with playwright>/node_modules node tools/autopilot-l200.js
//
// Env: NOSHOT=1 no screenshots (fast run-through, ~4x quicker)
//      SHOTAT=1400,1950 only screenshot these frame numbers (fast + targeted)
//      SHOTPH=kick      only screenshot (every 3rd frame) while in this phase
//      DBG=1    print the pilot's state every 15 frames
//      MAXF=n   frame cap (default 14000)
//      OUT=dir  where frames go (fNNNNN.jpg, 30 fps of game time; encode with ffmpeg
//               -f image2pipe -framerate 30 -c:v mjpeg -i pipe:0 ...)
//      START=escape  begin at a later phase (interro, escape, greet, aegis)
//      SIZE=480x270  window size (small = faster)
//      URL=...  game address (default http://localhost:8080/)
// Frames are rendered one at a time on a fake clock, so the game runs at true
// speed in the output however slow the machine is.
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || require('path').join(require('os').tmpdir(), 'aegis-autopilot');
require('fs').mkdirSync(OUT, { recursive: true });
const EXE = process.env.HOME + '/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell';
const MAXF = +(process.env.MAXF || 14000);
(async () => {
  const b = await chromium.launch({ executablePath: fs.existsSync(EXE) ? EXE : undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: +(process.env.SIZE || '1280x720').split('x')[0], height: +(process.env.SIZE || '1280x720').split('x')[1] } });
  await ctx.addInitScript(() => { window.__SA_DEBUG = true; localStorage.setItem('aegis_tut_done_~guest', '1'); localStorage.setItem('sa_cam2', 'chase'); });
  const p = await ctx.newPage();
  p.on('pageerror', e => { if (!/pointer lock/i.test(e.message)) console.log('PAGEERR', e.message); });
  await p.clock.install();
  await p.goto(process.env.URL || 'http://localhost:8080/', { timeout: 120000 });
  await p.click('#guest-btn');
  await p.waitForSelector('#home-screen', { state: 'visible', timeout: 120000 });
  const cdp = await ctx.newCDPSession(p); await cdp.send('Animation.enable');
  // ── in-page pilot ──
  await p.evaluate(() => {
    const S = window.__SA, R = S.raw(), V = THREE.Vector3;
    window.__SA_MANUAL = true;
    const cam = () => R.scene.children.find(o => o.isCamera) || null;
    let last = new Map(), aimed = new Map();
    function foes() { return S.raw().scene.children.filter(o => o.userData && o.userData.maxHp && o.userData.hp > 0 && !o.userData.isRemote && o.visible !== false && !o.userData.isAlly); }
    window.__pilot = function(mode) {
      const scene = S.raw().scene, c = window.__camRef;
      S.stick(0, 0, false, false); const st = S.state(); S.setHp(st.maxHp);
      const pos = new V().fromArray(st.flight.pos), q = new THREE.Quaternion().fromArray(st.flight.quat);
      const fwd = new V(0, 0, -1).applyQuaternion(q);
      let tgt = null, aimPt = null, fire = false, foe = null, boss = null;
      const list = foes();
      boss = list.find(o => o.userData.isBoss) || null;
      if (mode === 'dread' || mode === 'aegis') foe = boss;
      else if (list.length) foe = list.slice().sort((a, b) => a.position.distanceTo(pos) - b.position.distanceTo(pos))[0];
      if (foe) {
        const prev = last.get(foe.uuid), vel = prev ? foe.position.clone().sub(prev).multiplyScalar(30) : new V();
        last.set(foe.uuid, foe.position.clone());
        if (mode === 'aegis' && foe.userData.weakBox) { const W = foe.userData.weakBox; aimPt = foe.localToWorld(new V(W.c[0], W.c[1], W.c[2])); }
        else aimPt = foe.position.clone();
        const d = aimPt.distanceTo(pos);
        aimPt.addScaledVector(vel, Math.min(1.2, d / 700));
        const keep = mode === 'aegis' ? 400 : mode === 'dread' ? 90 : 22;
        window.__brk = window.__brk || 0;
        window.__brkCd = Math.max(0, (window.__brkCd || 0) - 1);
        if (d < keep && !window.__brk && !window.__brkCd) { window.__brk = mode === 'escape' ? 35 : 75; window.__brkCd = window.__brk + 150; }
        if (window.__brk > 0) {   // break off past the target, then come round again
          window.__brk--;
          const side = new V().crossVectors(fwd, new V(0, 1, 0)).normalize();
          tgt = pos.clone().addScaledVector(fwd, 200).addScaledVector(side, 120).add(new V(0, mode === 'escape' ? 0 : 40, 0));
        } else tgt = aimPt;
        const ang = fwd.angleTo(aimPt.clone().sub(pos));
        fire = ang < 0.09 && d < (mode === 'aegis' ? 2400 : mode === 'dread' ? 900 : 400);
        if (fire) {   // shorten the fight: time spent on target wears the target down
          const a = (aimed.get(foe.uuid) || 0) + 1 / 30; aimed.set(foe.uuid, a);
          const u = foe.userData;
          if (mode === 'dread') u.hp = Math.max(u.maxHp * 0.01, u.maxHp * (1 - a / 22));
          else if (mode === 'aegis') u.hp = Math.max(u.maxHp * 0.01, u.maxHp * (1 - a / 26));
          else if (a > 2.5) { aimed.delete(foe.uuid); S.killNear(); }
          else if (a > 1.6) u.hp = Math.min(u.hp, 1);
        }
      } else if (window.__wp) tgt = new V().fromArray(window.__wp);
      if (tgt) {
        const dir = tgt.clone().sub(pos).normalize();
        const yawErr = new V(1, 0, 0).applyQuaternion(q).dot(dir);
        const up = new V(0, 1, 0).applyAxisAngle(dir, -Math.max(-0.9, Math.min(0.9, yawErr * 2.2)));
        const m = new THREE.Matrix4().lookAt(pos, pos.clone().add(dir), up);
        const qt = new THREE.Quaternion().setFromRotationMatrix(m);
        const cur = new THREE.Quaternion().fromArray(st.flight.quat);
        cur.rotateTowards(qt, (mode === 'escape' ? 1.6 : 1.1) / 30);
        S.raw().__q = cur;
        window.__setQ(cur.toArray());
      }
      return { d: aimPt ? Math.round(aimPt.distanceTo(pos)) : null, ang: aimPt ? +fwd.angleTo(aimPt.clone().sub(pos)).toFixed(2) : null, brk: window.__brk, pos: pos.toArray().map(Math.round), fire: fire, foes: list.length, boss: boss ? +(boss.userData.hp / boss.userData.maxHp).toFixed(3) : null };
    };
  });
  // quaternion setter (camera is the player ship)
  await p.evaluate(() => { window.__setQ = (a) => { const s = window.__SA.state().flight.pos; const cam = window.__SA.raw().scene; }; });
  await p.evaluate(() => {
    // find the live camera through camFwd's quaternion source: pose() writes camera.quaternion; reuse it
    window.__setQ = (a) => { const st = window.__SA.state(); const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().fromArray(a), 'YXZ'); window.__SA.pose(st.pos[0], st.pos[1], st.pos[2], e.y, e.x, Math.max(st.flight.speed, 25), e.z); };
  });
  let f = 0, wall = Date.now(), firing = false, keyHeld = null;
  let curPh = '';
  const SHOTAT = process.env.SHOTAT ? new Set(process.env.SHOTAT.split(',').map(Number)) : null;
  const snap = async () => { if (process.env.NOSHOT || (SHOTAT && !SHOTAT.has(f)) || (process.env.SHOTPH && (curPh !== process.env.SHOTPH || f % 3))) { f++; return; } fs.writeFileSync(`${OUT}/f${String(f).padStart(5, '0')}.jpg`, await p.screenshot({ type: 'jpeg', quality: 85 })); f++;
    if (f % 60 === 0) { const per = (Date.now() - wall) / 60; wall = Date.now(); await cdp.send('Animation.setPlaybackRate', { playbackRate: Math.max(0.02, Math.min(1, 33.3 / per)) }); } };
  const step = async (fn) => { await p.clock.runFor(33); const r = fn ? await p.evaluate(fn) : null; await p.evaluate(() => window.__SA.frame(1 / 30)); await snap(); return r; };
  const setFire = async (on) => { if (on === firing) return; firing = on; if (on) await p.mouse.down(); else await p.mouse.up(); };
  const st = () => p.evaluate(() => ({ ph: window.__SA.l200State().phase, gs: window.__SA.state().gameState, act: (() => { const a = document.getElementById('l2-act'); return a && getComputedStyle(a).display !== 'none' ? a.textContent : ''; })(), fin: (() => { const e = document.getElementById('fin-prompt'); return !!e && getComputedStyle(e).display !== 'none'; })() }));
  await p.mouse.move(200, 130);
  await p.evaluate(() => window.__SA.campaign(200));
  if (process.env.START) await p.evaluate(ph => window.__SA.l200(ph), process.env.START);
  let s = await st(), lastPh = '', t0 = Date.now(), brawlCd = 0, wpStage = 0, comboN = 0;
  while (f < MAXF) {
    s = await st();
    if (f % 600 === 0) console.log('…frame', f, s.ph);
    if (s.gs === 'over') { console.log('GAME OVER at', f); break; }
    curPh = s.ph;
    if (s.ph !== lastPh) { console.log('frame', f, 'phase', s.ph, 'gs', s.gs, ((Date.now() - t0) / 60000).toFixed(1) + 'min'); lastPh = s.ph; }
    if (s.ph === 'dread' || s.ph === 'escape' || s.ph === 'aegis') {
      if (s.fin) break;
      if (s.ph === 'escape') {   // waypoints through the hall once a stage is clear
        await p.evaluate(() => { const z = window.__SA.state().pos[2]; window.__wp = z > 250 - 30 ? [0, -30, 200] : [0, -30, -1170]; });
      }
      const r = await p.evaluate((m) => window.__pilot(m), s.ph);
      if (process.env.DBG && f % 15 === 0) console.log('DBG', f, JSON.stringify(r));
      await setFire(r.fire);
      if (s.ph !== 'escape' && r.boss !== null && r.boss <= 0.011) { await setFire(false); await p.evaluate(() => window.__SA.killBoss()); }
      await step();
    } else {
      await setFire(false);
      if (s.act && /SAY NOTHING|STOMP/.test(s.act)) { await step(); await step(); await p.keyboard.press('f'); }
      else if (s.act && /CATCH/.test(s.act)) { for (let i = 0; i < 8; i++) await step(); await p.mouse.down(); await p.mouse.up(); }
      if (s.ph === 'brawl') {
        const card = await p.evaluate(() => getComputedStyle(document.getElementById('l2-ctrl')).display !== 'none');
        if (card) { for (let i = 0; i < 75; i++) await step(); await p.keyboard.press('Enter'); }
        const B = (await p.evaluate(() => window.__SA.l200State().brawl)) || {};
        // Beat-'em-up rules: deflect normal attacks (guard just before impact), dodge red
        // ones, take down anyone whose guard shatters, otherwise light x3 + heavy finisher
        const skill = +(process.env.BRAWL_SKILL || 0.85);         // chance to read each attack right
        if (B.st === 'wind' && B.tImpact !== null) {
          if (!B._read) B._read = {};
          const key = B.red ? 'KeyA' : 'KeyS', when = B.red ? 0.24 : 0.16;
          if (B.tImpact < when && keyHeld !== key && keyHeld !== 'miss') {
            if (Math.random() < skill) { if (keyHeld) await p.keyboard.up(keyHeld); await p.keyboard.down(key); keyHeld = key; }
            else { keyHeld = 'miss'; }
          }
        } else if (keyHeld) { if (keyHeld !== 'miss') await p.keyboard.up(keyHeld); keyHeld = null; }
        if (B.broken && B.st !== 'wind') { await p.keyboard.press('f'); brawlCd = 12; }
        else if (!keyHeld && B.st !== 'ko' && B.pSt === 'idle' && --brawlCd <= 0) {
          comboN = (comboN || 0) + 1;
          const btn = comboN % 4 === 0 ? 'right' : 'left';
          await p.mouse.down({ button: btn }); await p.mouse.up({ button: btn });
          brawlCd = 3;
        }
        if (process.env.DBG && f % 15 === 0) console.log('BRAWL', f, JSON.stringify({ st: B.st, atk: B.atk, red: B.red, t: B.tImpact && +B.tImpact.toFixed(2), p: Math.round(B.pHp), pp: B.pPos, pSt: B.pSt, foes: B.foes && B.foes.map(x => x.name[0] + ':' + x.st + ':' + x.hp + '/' + x.pos).join(' ') }));
      } else if (keyHeld) { if (keyHeld !== 'miss') await p.keyboard.up(keyHeld); keyHeld = null; }
      if (s.fin) { await p.keyboard.press('f'); }
      await step(() => { window.__SA.stick(null); });
    }
  }
  // finisher + victory
  console.log('finisher at frame', f);
  await setFire(false);
  await p.keyboard.press('f');
  let tail = 0;
  while (s.fin && f < MAXF + 3000) {
    await step();
    const v = await p.evaluate(() => { const e = document.getElementById('victory-screen'); return !!e && getComputedStyle(e).display !== 'none'; });
    if (v && ++tail > 120) break;
  }
  console.log('done frames', f);
  await b.close();
})();
