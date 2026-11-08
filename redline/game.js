'use strict';
(function(){

// ══════════════════════════════════════════════════════════════════════════
//  REDLINE — open-world arcade racer with impulse-based crash physics
// ══════════════════════════════════════════════════════════════════════════

var hasTouchScreen = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);

// ══════════════════════════════════════════════════════════════════════════
//  AUDIO — synthesized procedurally (no sound files shipped with this game,
//  matching everything else here being generated rather than asset-loaded).
//  initAudio() must run from a real user gesture (autoplay policy), so it's
//  called from the "Enter The City" click, not at script load.
// ══════════════════════════════════════════════════════════════════════════
function ssIsMuted(){ try{ return localStorage.getItem('ss_muted')==='1'; }catch(e){ return false; } }
function ssSetMuted(m){ try{ localStorage.setItem('ss_muted', m?'1':'0'); }catch(e){} }

var audioCtx=null, masterGain=null, engineOsc=null, engineOsc2=null, engineFilter=null, engineGain=null;
function initAudio(){
  if (audioCtx) { if (audioCtx.state==='suspended') audioCtx.resume(); return; }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain(); masterGain.gain.value = ssIsMuted()?0:0.35; masterGain.connect(audioCtx.destination);

    engineFilter = audioCtx.createBiquadFilter(); engineFilter.type='lowpass'; engineFilter.frequency.value=500;
    engineGain = audioCtx.createGain(); engineGain.gain.value = 0;
    engineFilter.connect(engineGain); engineGain.connect(masterGain);
    engineOsc  = audioCtx.createOscillator(); engineOsc.type='sawtooth';  engineOsc.frequency.value=55;
    engineOsc2 = audioCtx.createOscillator(); engineOsc2.type='sawtooth'; engineOsc2.frequency.value=55.6; // slight detune, thickens the tone
    engineOsc.connect(engineFilter); engineOsc2.connect(engineFilter);
    engineOsc.start(); engineOsc2.start();
  } catch(e){ audioCtx=null; }
}
function updateEngineAudio(speedRatio, throttleOn){
  if (!audioCtx) return;
  var now = audioCtx.currentTime;
  var freq = 50 + speedRatio*270;
  engineOsc.frequency.setTargetAtTime(freq, now, 0.06);
  engineOsc2.frequency.setTargetAtTime(freq*1.01, now, 0.06);
  engineFilter.frequency.setTargetAtTime(350+speedRatio*2400, now, 0.1);
  engineGain.gain.setTargetAtTime(0.05+speedRatio*0.16+(throttleOn?0.05:0), now, 0.1);
}
function playCrashSound(severity){
  if (!audioCtx) return;
  var dur = 0.16 + severity*0.28;
  var n = Math.max(1, Math.floor(audioCtx.sampleRate*dur));
  var buffer = audioCtx.createBuffer(1, n, audioCtx.sampleRate);
  var data = buffer.getChannelData(0);
  for (var i=0;i<n;i++) data[i] = (Math.random()*2-1) * Math.pow(1-i/n, 2);
  var noise = audioCtx.createBufferSource(); noise.buffer = buffer;
  var filter = audioCtx.createBiquadFilter(); filter.type='lowpass'; filter.frequency.value = 250+severity*1400;
  var gain = audioCtx.createGain(); gain.gain.value = Math.min(1, 0.35+severity*0.65);
  noise.connect(filter); filter.connect(gain); gain.connect(masterGain);
  noise.start(audioCtx.currentTime);
}
function playUiTick(freq){
  if (!audioCtx) return;
  var osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
  osc.type='square'; osc.frequency.value = freq||880;
  gain.gain.value = 0.06;
  gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime+0.12);
  osc.connect(gain); gain.connect(masterGain);
  osc.start(); osc.stop(audioCtx.currentTime+0.12);
}

// ── Renderer / scene / camera ───────────────────────────────────────────────
var canvas = document.getElementById('canvas');
var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace || THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping || THREE.ReinhardToneMapping || 0;
renderer.toneMappingExposure = 1.0;

var scene = new THREE.Scene();
scene.background = new THREE.Color(0x05060c);
scene.fog = new THREE.FogExp2(0x05060c, 0.0017);

var camera = new THREE.PerspectiveCamera(70, window.innerWidth/window.innerHeight, 0.1, 2000);

window.addEventListener('resize', function(){
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth/window.innerHeight;
  camera.updateProjectionMatrix();
  if (fxaaPass) fxaaPass.material.uniforms['resolution'].value.set(1/(window.innerWidth*renderer.getPixelRatio()), 1/(window.innerHeight*renderer.getPixelRatio()));
  if (bloomPass) bloomPass.setSize(window.innerWidth, window.innerHeight);
});

// ── Lighting / day-night cycle ──────────────────────────────────────────
var ambientLight = new THREE.AmbientLight(0x2a2a44, 1.4);
scene.add(ambientLight);
var sun = new THREE.DirectionalLight(0x6a7dff, 0.9);
sun.position.set(-200, 300, -150);
scene.add(sun);

// A full lap of the sky every DAY_CYCLE_SECONDS of real play. dayTime 0 = midnight,
// 0.25 = dawn, 0.5 = noon, 0.75 = dusk. Everything below (sky, fog, sun, ambient,
// window glow, streetlights) derives from this one value each frame.
var DAY_CYCLE_SECONDS = 240;
var dayTime = 0.88; // start a little before dawn -- the city's still lit up on arrival
var windowMats = [];   // building side materials, so their glow can dim in daylight
var streetlightBulbs = []; // {light, bulbMat} pairs so lamps can switch off by day

function updateDayNight(dt){
  dayTime = (dayTime + dt/DAY_CYCLE_SECONDS) % 1;
  var sunAngle = dayTime*Math.PI*2;
  var sunHeight = -Math.cos(sunAngle); // -1 midnight, 0 horizon, +1 noon
  var dayFactor = THREE.MathUtils.clamp((sunHeight+0.12)/0.28, 0, 1); // 0 full night, 1 full day
  var horizonGlow = 1 - Math.abs(THREE.MathUtils.clamp(sunHeight/0.35,-1,1)); // peaks right at sunrise/sunset

  var nightSky = new THREE.Color(0x05060c), daySky = new THREE.Color(0x6fb8ec), duskSky = new THREE.Color(0xff8a4a);
  var skyColor = nightSky.clone().lerp(daySky, dayFactor).lerp(duskSky, horizonGlow*0.55);
  scene.background.copy(skyColor);
  scene.fog.color.copy(skyColor);
  scene.fog.density = 0.0017 - dayFactor*0.0006;

  var nightAmb = new THREE.Color(0x2a2a44), dayAmb = new THREE.Color(0xcfe6ff);
  ambientLight.color.copy(nightAmb.clone().lerp(dayAmb, dayFactor));
  ambientLight.intensity = 1.0 + dayFactor*0.55;

  var nightSun = new THREE.Color(0x6a7dff), daySun = new THREE.Color(0xfff6e0), duskSun = new THREE.Color(0xff7a3d);
  sun.color.copy(nightSun.clone().lerp(daySun, dayFactor).lerp(duskSun, horizonGlow*0.7));
  sun.intensity = 0.45 + Math.max(0,sunHeight)*1.15;
  var sunDist = 400;
  sun.position.set(Math.cos(sunAngle)*sunDist, Math.max(sunHeight,-0.15)*sunDist+40, -150);

  // Building windows and streetlamps glow at night, fade out through the day.
  var nightGlow = 1 - dayFactor*0.94;
  for (var i=0;i<windowMats.length;i++) windowMats[i].emissiveIntensity = 0.55*nightGlow;
  for (var i=0;i<streetlightBulbs.length;i++){
    streetlightBulbs[i].light.intensity = 0.6*nightGlow;
    streetlightBulbs[i].bulbMat.opacity = 0.3+0.7*nightGlow;
  }

  // Bloom's threshold/strength were tuned for a dark night scene where only neon and
  // windows are bright. In full daylight, ordinary sunlit surfaces cross that same
  // threshold too and the whole frame blooms out to white -- so bloom itself needs to
  // fade with the sun, both to fix that and because heavy bloom reads as night-neon,
  // not daylight, anyway.
  if (bloomPass){
    bloomPass.strength = 1.1 * (1 - dayFactor*0.8);
    bloomPass.threshold = 0.18 + dayFactor*0.55;
  }
}

var _daytimeEl=null, _daytimeIconEl=null;
function updateDaytimeReadout(){
  if (!_daytimeEl){ _daytimeEl=document.getElementById('daytime-val'); _daytimeIconEl=document.getElementById('daytime-icon'); }
  if (!_daytimeEl) return;
  var totalMin = Math.floor(dayTime*24*60);
  var hh = Math.floor(totalMin/60), mm = totalMin%60;
  _daytimeEl.textContent = (hh<10?'0':'')+hh+':'+(mm<10?'0':'')+mm;
  _daytimeIconEl.innerHTML = (dayTime>0.23 && dayTime<0.77) ? '&#9728;' : '&#9789;'; // sun / moon
}

// ── Bloom / FXAA post ───────────────────────────────────────────────────────
var composer=null, bloomPass=null, fxaaPass=null;
try {
  composer = new THREE.EffectComposer(renderer);
  composer.addPass(new THREE.RenderPass(scene, camera));
  bloomPass = new THREE.UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 1.1, 0.55, 0.18);
  composer.addPass(bloomPass);
  if (typeof THREE.ShaderPass === 'function' && typeof THREE.FXAAShader !== 'undefined') {
    fxaaPass = new THREE.ShaderPass(THREE.FXAAShader);
    fxaaPass.material.uniforms['resolution'].value.set(1/(window.innerWidth*renderer.getPixelRatio()), 1/(window.innerHeight*renderer.getPixelRatio()));
    fxaaPass.renderToScreen = true;
    composer.addPass(fxaaPass);
  }
} catch(e) { composer = null; }

// ── Ground ───────────────────────────────────────────────────────────────
var WORLD_R = 1500; // bigger map -- the mountain ring further down closes off the edge
var PLAYABLE_R = WORLD_R*0.78; // actual drivable boundary, safely inside the foothills (~WORLD_R*0.86+)
function makeAsphaltTexture(){
  var c = document.createElement('canvas'); c.width=256; c.height=256;
  var ctx = c.getContext('2d');
  ctx.fillStyle = '#33343d'; ctx.fillRect(0,0,256,256);
  for (var i=0;i<2600;i++){
    var x=Math.random()*256, y=Math.random()*256, s=0.6+Math.random()*1.4;
    ctx.fillStyle = 'rgba(255,255,255,'+(Math.random()*0.05).toFixed(3)+')';
    ctx.fillRect(x,y,s,s);
  }
  for (var i=0;i<14;i++){
    var x=Math.random()*256, y=Math.random()*256, r=18+Math.random()*44;
    var g=ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,'rgba(0,0,0,0.18)'); g.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=g; ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill();
  }
  var tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(135,135);
  return tex;
}
var groundMat = new THREE.MeshStandardMaterial({ map: makeAsphaltTexture(), color: 0xaaaab5, roughness: 1 });
var ground = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_R*2.4, WORLD_R*2.4, 1, 1), groundMat);
ground.rotation.x = -Math.PI/2;
scene.add(ground);

// Road material (grid of streets drawn as flat dark strips above ground)
var roadMat = new THREE.MeshStandardMaterial({ color: 0x55565f, roughness: 0.9 });
var laneMat = new THREE.MeshBasicMaterial({ color: 0xffcc33 });

function addRoadStrip(cx, cz, w, l, rotY){
  var m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), roadMat);
  m.rotation.x = -Math.PI/2; m.rotation.z = rotY || 0;
  m.position.set(cx, 0.02, cz);
  scene.add(m);
}
function addLaneLine(cx, cz, w, l, rotY){
  var m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), laneMat);
  m.rotation.x = -Math.PI/2; m.rotation.z = rotY || 0;
  m.position.set(cx, 0.03, cz);
  m.material.transparent = true; m.material.opacity = 0.5;
  scene.add(m);
}

// ── Collidables ──────────────────────────────────────────────────────────
// AABB colliders (buildings) and segment colliders (guardrails)
var aabbColliders = []; // {minX,maxX,minZ,maxZ,h}
var segColliders   = []; // {x1,z1,x2,z2,r}

// A handful of pre-baked window-grid textures (warm and cool tints, varying lit-window
// density) reused across buildings — cheap to draw once, cloned per-building only to
// set an individual repeat count so the window rows line up with each tower's height.
var WINDOW_TEX_SOURCES = (function(){
  function bake(baseColor, litRatio){
    var cw=48, ch=96;
    var c = document.createElement('canvas'); c.width=cw; c.height=ch;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#0a0a10'; ctx.fillRect(0,0,cw,ch);
    var cols=5, rows=11, padX=2, padY=2;
    var cellW=cw/cols, cellH=ch/rows;
    for (var r=0;r<rows;r++){
      for (var col=0;col<cols;col++){
        var lit = Math.random()<litRatio;
        ctx.fillStyle = lit ? baseColor : 'rgba(255,255,255,0.05)';
        ctx.fillRect(col*cellW+padX, r*cellH+padY, cellW-padX*2, cellH-padY*2);
      }
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }
  return [ bake('#ffb066',0.4), bake('#5fd6ff',0.32), bake('#ffe08a',0.28), bake('#8fd8ff',0.45) ];
})();

function windowSideMat(w, h){
  var winSrc = WINDOW_TEX_SOURCES[Math.floor(Math.random()*WINDOW_TEX_SOURCES.length)];
  var winTex = winSrc.clone(); winTex.needsUpdate = true;
  winTex.repeat.set(Math.max(1,Math.round(w/9)), Math.max(1,Math.round(h/9)));
  return new THREE.MeshStandardMaterial({ map: winTex, emissiveMap: winTex, emissive: 0xffffff, emissiveIntensity: 0.55, color: 0x2a2c36, roughness: 0.8 });
}
// A single storey block: window-textured sides, plain roof/floor caps. cy is the
// world-space Y of the block's own center (not its base), so callers stack these directly.
function addTier(group, cx, cy, cz, w, h, d, roofMat){
  var sideMat = windowSideMat(w, h);
  windowMats.push(sideMat);
  var m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), [sideMat, sideMat, roofMat, roofMat, sideMat, sideMat]);
  m.position.set(cx, cy, cz);
  group.add(m);
}
// A protruding cornice/parapet ledge marking a setback or the podium line — the detail
// that makes a silhouette read as an actual building rather than a stack of boxes.
function addLedge(group, cx, cy, cz, w, d, mat){
  var ledge = new THREE.Mesh(new THREE.BoxGeometry(w+0.7,0.4,d+0.7), mat);
  ledge.position.set(cx,cy,cz);
  group.add(ledge);
}

function addBuilding(cx, cz, w, d, h, color){
  var roofMat = new THREE.MeshStandardMaterial({ color: color || 0x22242e, roughness: 0.9 });
  var trimMat = new THREE.MeshStandardMaterial({ color: 0x0e0f16, roughness: 0.7, metalness: 0.2 });
  var group = new THREE.Group();
  var archetype = Math.random();
  var footprintW = w, footprintD = d;

  if (archetype < 0.28) {
    // Slab — a clean single tower. Kept as an option so the skyline isn't uniformly busy.
    addTier(group, 0, h/2, 0, w, h, d, roofMat);

  } else if (archetype < 0.52) {
    // Podium + setback tower: a wide low base (the street-level "podium" of a real
    // high-rise) with a narrower, often off-center tower rising out of it.
    var podiumH = Math.min(h*0.22, 9+Math.random()*4);
    addTier(group, 0, podiumH/2, 0, w, podiumH, d, roofMat);
    addLedge(group, 0, podiumH, 0, w, d, trimMat);
    var towerW = w*(0.55+Math.random()*0.15), towerD = d*(0.55+Math.random()*0.15);
    var offX = (w-towerW)*0.35*(Math.random()<0.5?-1:1);
    var towerH = h-podiumH;
    addTier(group, offX, podiumH+towerH/2, 0, towerW, towerH, towerD, roofMat);

  } else if (archetype < 0.8) {
    // Stepped setback tower: three tiers, each narrower than the last, each transition
    // marked with a real cornice ledge — the classic 1920s-skyscraper silhouette.
    var h1=h*0.42, h2=h*0.33, h3=h-h1-h2;
    var w2=w*0.74, d2=d*0.74, w3=w*0.5, d3=d*0.5;
    var y=0;
    addTier(group, 0, y+h1/2, 0, w, h1, d, roofMat); y+=h1;
    addLedge(group, 0, y, 0, w2, d2, trimMat);
    addTier(group, 0, y+h2/2, 0, w2, h2, d2, roofMat); y+=h2;
    addLedge(group, 0, y, 0, w3, d3, trimMat);
    addTier(group, 0, y+h3/2, 0, w3, h3, d3, roofMat);

  } else {
    // Twin block: two slim towers sharing one footprint with a gap between them —
    // breaks up the skyline rhythm so not every building is a single monolith.
    var gap = w*0.22, halfW = (w-gap)/2;
    addTier(group, -(halfW/2+gap/2), h/2, 0, halfW, h, d, roofMat);
    addTier(group,  (halfW/2+gap/2), h/2, 0, halfW, h, d, roofMat);
  }

  group.position.set(cx,0,cz);
  scene.add(group);

  // Rooftop clutter on taller buildings — small AC/vent blocks and an antenna, so the
  // skyline reads as a real city rather than a field of identical box tops.
  if (h > 22 && Math.random() < 0.6) {
    var acMat = new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.8 });
    for (var i=0;i<1+Math.floor(Math.random()*2);i++){
      var ac = new THREE.Mesh(new THREE.BoxGeometry(w*0.14,1.4,w*0.14), acMat);
      ac.position.set(cx+(Math.random()-0.5)*w*0.4, h+0.7, cz+(Math.random()-0.5)*d*0.4);
      scene.add(ac);
    }
    if (Math.random()<0.5){
      var ant = new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.06,5,5), acMat);
      ant.position.set(cx, h+2.5, cz); scene.add(ant);
      var beacon = new THREE.Mesh(new THREE.SphereGeometry(0.22,6,6), new THREE.MeshBasicMaterial({color:0xff2233}));
      beacon.position.set(cx, h+5, cz); scene.add(beacon);
    }
  }
  // Collision uses the base footprint at full height — a simplification (the real mesh
  // narrows higher up) but a correct and cheap one, since nothing in this game flies.
  aabbColliders.push({ minX:cx-footprintW/2, maxX:cx+footprintW/2, minZ:cz-footprintD/2, maxZ:cz+footprintD/2, h:h });
}

function addGuardrail(x1,z1,x2,z2){
  var dx=x2-x1, dz=z2-z1, len=Math.sqrt(dx*dx+dz*dz);
  var geo = new THREE.BoxGeometry(len, 0.9, 0.25);
  var mat = new THREE.MeshStandardMaterial({ color:0x888899, emissive:0x111122, roughness:0.5, metalness:0.4 });
  var m = new THREE.Mesh(geo, mat);
  m.position.set((x1+x2)/2, 0.45, (z1+z2)/2);
  m.rotation.y = -Math.atan2(dz,dx);
  scene.add(m);
  segColliders.push({ x1:x1,z1:z1,x2:x2,z2:z2, r:0.5 });
}

function addStreetlight(x,z){
  var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08,0.08,5,6), new THREE.MeshStandardMaterial({color:0x333340}));
  pole.position.set(x,2.5,z); scene.add(pole);
  var bulbMat = new THREE.MeshBasicMaterial({color:0xffd97a, transparent:true, opacity:1});
  var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.3,8,8), bulbMat);
  lamp.position.set(x,5,z); scene.add(lamp);
  var pl = new THREE.PointLight(0xffcc66, 0.6, 16);
  pl.position.set(x,5,z); scene.add(pl);
  streetlightBulbs.push({ light: pl, bulbMat: bulbMat });
  aabbColliders.push({ minX:x-0.3, maxX:x+0.3, minZ:z-0.3, maxZ:z+0.3, h:5 });
}

// ── World generation ─────────────────────────────────────────────────────
// Downtown grid (city blocks) centered at origin
var BLOCK = 46, STREET_W = 14, GRID_N = 7; // 7x7 blocks
var downtownHalf = (GRID_N*(BLOCK+STREET_W))/2;
for (var gx=0; gx<GRID_N; gx++){
  for (var gz=0; gz<GRID_N; gz++){
    var cx = -downtownHalf + gx*(BLOCK+STREET_W) + BLOCK/2 + STREET_W/2;
    var cz = -downtownHalf + gz*(BLOCK+STREET_W) + BLOCK/2 + STREET_W/2;
    // the dead-center block becomes a real park instead of an empty lot
    if (gx===3 && gz===3) { buildPark(cx,cz); continue; }
    var h = 10 + Math.random()*46;
    var col = [0x1c1e2a,0x201a26,0x161b28,0x241c1a][Math.floor(Math.random()*4)];
    addBuilding(cx, cz, BLOCK*0.82, BLOCK*0.82, h, col);
    if (Math.random()<0.4) addStreetlight(cx + BLOCK*0.55, cz);
  }
}
// downtown streets (visual strips)
for (var i=0;i<=GRID_N;i++){
  var p = -downtownHalf + i*(BLOCK+STREET_W);
  addRoadStrip(p, 0, STREET_W, downtownHalf*2+40, 0);
  addRoadStrip(0, p, downtownHalf*2+40, STREET_W, Math.PI/2);
}
for (var i=0;i<=GRID_N;i++){
  var p = -downtownHalf + i*(BLOCK+STREET_W);
  addLaneLine(p, 0, 0.4, downtownHalf*2+40, 0);
}

// Highway loop (oval) around downtown
var HW_RX = downtownHalf + 220, HW_RZ = downtownHalf + 170, HW_SEG = 48;
var highwayPts = [];
for (var s=0; s<HW_SEG; s++){
  var a = (s/HW_SEG)*Math.PI*2;
  highwayPts.push(new THREE.Vector3(Math.cos(a)*HW_RX, 0, Math.sin(a)*HW_RZ));
}
for (var s=0; s<HW_SEG; s++){
  var p0 = highwayPts[s], p1 = highwayPts[(s+1)%HW_SEG];
  var dx=p1.x-p0.x, dz=p1.z-p0.z, len=Math.sqrt(dx*dx+dz*dz), ang=Math.atan2(dz,dx);
  addRoadStrip((p0.x+p1.x)/2, (p0.z+p1.z)/2, 22, len+2, -ang);
  // guardrails on both edges
  var nx=-dz/len, nz=dx/len;
  addGuardrail(p0.x+nx*11, p0.z+nz*11, p1.x+nx*11, p1.z+nz*11);
  addGuardrail(p0.x-nx*11, p0.z-nz*11, p1.x-nx*11, p1.z-nz*11);
}

// ── Central park (fills the one deliberately-empty downtown block) ────────
function addTree(x,z){
  var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3,0.4,3,6), new THREE.MeshStandardMaterial({color:0x4a3524,roughness:0.9}));
  trunk.position.set(x,1.5,z); scene.add(trunk);
  var leaves = new THREE.Mesh(new THREE.SphereGeometry(2.4,8,6), new THREE.MeshStandardMaterial({color:0x1f4d2a,roughness:0.9}));
  leaves.position.set(x,4.2,z); scene.add(leaves);
  aabbColliders.push({minX:x-0.4,maxX:x+0.4,minZ:z-0.4,maxZ:z+0.4,h:3});
}
function buildPark(cx, cz){
  var pr = BLOCK*0.44;
  var grass = new THREE.Mesh(new THREE.CircleGeometry(pr,24), new THREE.MeshStandardMaterial({color:0x1a3a1f,roughness:1}));
  grass.rotation.x=-Math.PI/2; grass.position.set(cx,0.03,cz); scene.add(grass);
  var path = new THREE.Mesh(new THREE.RingGeometry(pr*0.55,pr*0.62,24), new THREE.MeshStandardMaterial({color:0x3a3226,roughness:1}));
  path.rotation.x=-Math.PI/2; path.position.set(cx,0.04,cz); scene.add(path);
  // fountain
  var base = new THREE.Mesh(new THREE.CylinderGeometry(4,4.4,1,16), new THREE.MeshStandardMaterial({color:0x555560,roughness:0.6}));
  base.position.set(cx,0.5,cz); scene.add(base);
  var water = new THREE.Mesh(new THREE.CylinderGeometry(3.4,3.4,0.3,16), new THREE.MeshStandardMaterial({color:0x2a6ea0,emissive:0x0a2a40,emissiveIntensity:0.5,roughness:0.2}));
  water.position.set(cx,1.05,cz); scene.add(water);
  var fl = new THREE.PointLight(0x66ccff, 0.5, 20); fl.position.set(cx,3,cz); scene.add(fl);
  aabbColliders.push({minX:cx-4.4,maxX:cx+4.4,minZ:cz-4.4,maxZ:cz+4.4,h:1});
  for (var i=0;i<10;i++){
    var a=Math.random()*Math.PI*2, r=pr*0.68+Math.random()*pr*0.28;
    addTree(cx+Math.cos(a)*r, cz+Math.sin(a)*r);
  }
  for (var i=0;i<4;i++){
    var a=(i/4)*Math.PI*2, bx=cx+Math.cos(a)*pr*0.58, bz=cz+Math.sin(a)*pr*0.58;
    var bench=new THREE.Mesh(new THREE.BoxGeometry(2.4,0.5,0.8), new THREE.MeshStandardMaterial({color:0x5a4530,roughness:0.8}));
    bench.position.set(bx,0.3,bz); bench.rotation.y=a; scene.add(bench);
  }
  for (var i=0;i<6;i++){
    var a=(i/6)*Math.PI*2;
    addStreetlight(cx+Math.cos(a)*pr*0.85, cz+Math.sin(a)*pr*0.85);
  }
}

// ── River + waterfront district (west of downtown) ─────────────────────────
var RIVER_X = -downtownHalf - 55, RIVER_W = 46, RIVER_LEN = downtownHalf*2+200, RIVER_GAP = STREET_W/2+4;
var riverMat = new THREE.MeshStandardMaterial({ color:0x0e3a55, roughness:0.15, metalness:0.35, emissive:0x061c2c, emissiveIntensity:0.5 });
var river = new THREE.Mesh(new THREE.PlaneGeometry(RIVER_W, RIVER_LEN), riverMat);
river.rotation.x=-Math.PI/2; river.position.set(RIVER_X, 0.05, 0);
scene.add(river);
[[-RIVER_LEN/2,-RIVER_GAP],[RIVER_GAP,RIVER_LEN/2]].forEach(function(seg){
  addGuardrail(RIVER_X-RIVER_W/2, seg[0], RIVER_X-RIVER_W/2, seg[1]);
  addGuardrail(RIVER_X+RIVER_W/2, seg[0], RIVER_X+RIVER_W/2, seg[1]);
});
// promenade lamps along both banks
for (var i=0;i<10;i++){
  var pz = -RIVER_LEN/2 + (i+0.5)*(RIVER_LEN/10);
  if (Math.abs(pz) < RIVER_GAP+6) continue;
  addStreetlight(RIVER_X-RIVER_W/2-4, pz);
  addStreetlight(RIVER_X+RIVER_W/2+4, pz);
}
// the bridge crossing it, lined up with downtown's central east-west street
addRoadStrip(RIVER_X, 0, RIVER_W+30, STREET_W, Math.PI/2);
addGuardrail(RIVER_X-RIVER_W/2-15, STREET_W/2, RIVER_X+RIVER_W/2+15, STREET_W/2);
addGuardrail(RIVER_X-RIVER_W/2-15, -STREET_W/2, RIVER_X+RIVER_W/2+15, -STREET_W/2);
// a small waterfront district on the far bank
var waterfrontX = RIVER_X - RIVER_W/2 - 70;
for (var i=0;i<8;i++){
  var wx = waterfrontX + (Math.random()-0.5)*100;
  var wz = (Math.random()-0.5)*(RIVER_LEN*0.65);
  addBuilding(wx, wz, 26+Math.random()*20, 26+Math.random()*20, 10+Math.random()*24, [0x1c2430,0x24201c][Math.floor(Math.random()*2)]);
}
addRoadStrip(waterfrontX, 0, 40, RIVER_LEN*0.7, 0);
addRoadStrip(RIVER_X-RIVER_W/2-20, 0, 40, STREET_W, Math.PI/2); // approach road connecting bridge to waterfront street

// Industrial district (east of downtown, past the highway)
var indX = HW_RX + 260;
for (var i=0;i<10;i++){
  var cx = indX + (Math.random()-0.5)*260;
  var cz = (Math.random()-0.5)*420;
  addBuilding(cx, cz, 30+Math.random()*40, 30+Math.random()*40, 8+Math.random()*10, 0x1a1d16);
}
addRoadStrip(indX, 0, 60, 500, 0);
addRoadStrip((indX+HW_RX)/2, 0, 700, 40, 0); // connector road

// Static parked-car props (also collidable, small)
function addProp(x,z){
  var m = new THREE.Mesh(new THREE.BoxGeometry(1.8,1,3.8), new THREE.MeshStandardMaterial({color:0x333344}));
  m.position.set(x,0.5,z); scene.add(m);
  aabbColliders.push({minX:x-0.9,maxX:x+0.9,minZ:z-1.9,maxZ:z+1.9,h:1});
}
for (var i=0;i<40;i++){
  var side = Math.random()<0.5?-1:1;
  addProp((Math.random()-0.5)*downtownHalf*1.8, side*(downtownHalf*0.15+Math.random()*downtownHalf*1.4));
}

// ── Neon skyline glow strip (visual only, no collision) ─────────────────────
var skyRing = new THREE.Mesh(new THREE.RingGeometry(WORLD_R*0.9, WORLD_R*1.4, 32),
  new THREE.MeshBasicMaterial({ color:0x2a1440, transparent:true, opacity:0.25, side:THREE.DoubleSide }));
skyRing.rotation.x = -Math.PI/2; skyRing.position.y = 0.01;
scene.add(skyRing);

// ── Mountain range — closes off the map instead of an empty horizon. These
// are purely a backdrop (no per-peak collision); the actual drivable
// boundary (PLAYABLE_R, used below) sits well inside the foothills so the
// car is stopped by the invisible edge long before it could reach the
// mountain geometry itself.
function buildMountainRing(){
  var rockMat = new THREE.MeshStandardMaterial({ color:0x33323e, roughness:1, flatShading:true });
  var rockMat2 = new THREE.MeshStandardMaterial({ color:0x272632, roughness:1, flatShading:true });
  var snowMat = new THREE.MeshStandardMaterial({ color:0xe4eaf4, roughness:0.85, flatShading:true });

  var PEAKS = 90;
  for (var i=0;i<PEAKS;i++){
    var a = (i/PEAKS)*Math.PI*2 + (Math.random()-0.5)*0.06;
    var r = WORLD_R*1.0 + Math.random()*WORLD_R*0.35;
    var h = 150 + Math.random()*230;
    var baseR = 95 + Math.random()*150;
    var segs = 6 + Math.floor(Math.random()*3);
    var px = Math.cos(a)*r, pz = Math.sin(a)*r;
    var peak = new THREE.Mesh(new THREE.ConeGeometry(baseR, h, segs), Math.random()<0.5?rockMat:rockMat2);
    peak.position.set(px, h/2-8, pz);
    peak.rotation.y = Math.random()*Math.PI*2;
    scene.add(peak);
    if (h > 260){ // only the tallest peaks get a snow cap
      var cap = new THREE.Mesh(new THREE.ConeGeometry(baseR*0.4, h*0.3, segs), snowMat);
      cap.position.set(px, h*0.87-8, pz);
      cap.rotation.y = peak.rotation.y;
      scene.add(cap);
    }
  }
  // closer, shorter foothill row for parallax depth in front of the main range
  var FOOTHILLS = 60;
  for (var i=0;i<FOOTHILLS;i++){
    var a = (i/FOOTHILLS)*Math.PI*2 + (Math.random()-0.5)*0.1;
    var r = WORLD_R*0.86 + Math.random()*WORLD_R*0.1;
    var h = 55 + Math.random()*75;
    var baseR = 55 + Math.random()*75;
    var hill = new THREE.Mesh(new THREE.ConeGeometry(baseR, h, 6), rockMat2);
    hill.position.set(Math.cos(a)*r, h/2-5, Math.sin(a)*r);
    hill.rotation.y = Math.random()*Math.PI*2;
    scene.add(hill);
  }
}
buildMountainRing();

// ── Particle pool (crash sparks/debris) ─────────────────────────────────────
var particles = [];
var partGeo = new THREE.BoxGeometry(0.18,0.18,0.18);
function burst(pos, color, count, power){
  count = count||14; power = power||8;
  for (var i=0;i<count;i++){
    var mat = new THREE.MeshBasicMaterial({ color: color||0xffaa33 });
    var m = new THREE.Mesh(partGeo, mat);
    m.position.copy(pos);
    scene.add(m);
    var ang = Math.random()*Math.PI*2, ele = Math.random()*Math.PI*0.5;
    var v = new THREE.Vector3(Math.cos(ang)*Math.cos(ele), Math.sin(ele)+0.4, Math.sin(ang)*Math.cos(ele)).multiplyScalar(power*(0.4+Math.random()*0.8));
    particles.push({ mesh:m, vel:v, life: 0.5+Math.random()*0.6, max: 1.1 });
  }
}
function updateParticles(dt){
  for (var i=particles.length-1;i>=0;i--){
    var p=particles[i];
    if (p.isSmoke){ p.vel.y += 1.4*dt; p.vel.multiplyScalar(1-0.6*dt); p.mesh.scale.multiplyScalar(1+0.7*dt); }
    else p.vel.y -= 18*dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.life -= dt;
    p.mesh.material.opacity = Math.max(0, (p.life/p.max) * (p.isSmoke?0.35:1));
    p.mesh.material.transparent = true;
    if (!p.isSmoke) p.mesh.scale.setScalar(Math.max(0.05, p.life/p.max));
    if (p.life<=0){ scene.remove(p.mesh); p.mesh.material.dispose(); particles.splice(i,1); }
  }
}
// ══════════════════════════════════════════════════════════════════════════
//  SOFT-BODY CHASSIS — an invisible node-and-beam skeleton inside each car.
//  The visible body panel is not deformed directly; it's skinned to this
//  frame (each panel vertex follows a blend of its 2 nearest chassis nodes),
//  so a crumple actually propagates through connected structure the way a
//  real unibody does, instead of every vertex reacting independently to
//  whatever's nearest the impact point.
// ══════════════════════════════════════════════════════════════════════════
var CHASSIS_STATIONS_Z = [-2.3,-1.15,0,1.15,2.3]; // rear -> front
var CHASSIS_RAILS_X = [-0.95, 0.95];               // left / right
var CHASSIS_LEVELS_Y = [-0.275, 0.275];             // sill / beltline
function chassisNodeIndex(si,ri,li){ return si*4 + ri*2 + li; }

var CHASSIS_TEMPLATE = (function(){
  var nodes = [];
  for (var si=0; si<5; si++)
    for (var ri=0; ri<2; ri++)
      for (var li=0; li<2; li++)
        nodes.push({ x: CHASSIS_RAILS_X[ri], y: CHASSIS_LEVELS_Y[li], z: CHASSIS_STATIONS_Z[si] });
  var beamPairs = [];
  function pair(i,j){ beamPairs.push([i,j]); }
  for (var ri=0; ri<2; ri++) for (var li=0; li<2; li++)               // longitudinal rails
    for (var si=0; si<4; si++) pair(chassisNodeIndex(si,ri,li), chassisNodeIndex(si+1,ri,li));
  for (var si=0; si<5; si++) for (var li=0; li<2; li++)               // lateral cross-members
    pair(chassisNodeIndex(si,0,li), chassisNodeIndex(si,1,li));
  for (var si=0; si<5; si++) for (var ri=0; ri<2; ri++)               // vertical pillars
    pair(chassisNodeIndex(si,ri,0), chassisNodeIndex(si,ri,1));
  for (var ri=0; ri<2; ri++) for (var si=0; si<4; si++){              // side diagonal bracing (shear/torsion)
    pair(chassisNodeIndex(si,ri,0), chassisNodeIndex(si+1,ri,1));
    pair(chassisNodeIndex(si,ri,1), chassisNodeIndex(si+1,ri,0));
  }
  var beams = beamPairs.map(function(p){
    var a=nodes[p[0]], b=nodes[p[1]];
    var rest = Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z);
    return { a:p[0], b:p[1], rest:rest };
  });
  return { nodes: nodes, beams: beams };
})();

function buildChassis(){
  var nodes = CHASSIS_TEMPLATE.nodes.map(function(n){
    return { rx:n.x, ry:n.y, rz:n.z, x:n.x, y:n.y, z:n.z, vx:0, vy:0, vz:0 };
  });
  var beams = CHASSIS_TEMPLATE.beams.map(function(b){ return { a:b.a, b:b.b, rest:b.rest, plasticRest:b.rest }; });
  return { nodes: nodes, beams: beams, dirty: false, settleTimer: 0 };
}

// Which 2 chassis nodes (and blend weight) each body-mesh vertex follows — purely a
// function of REST positions, so every car's identical body geometry shares one binding.
var BODY_CHASSIS_BINDING = null;
function computeBodyChassisBinding(origPosArray, vertCount){
  var nodes = CHASSIS_TEMPLATE.nodes;
  var n1 = new Int16Array(vertCount), n2 = new Int16Array(vertCount);
  var w1 = new Float32Array(vertCount), w2 = new Float32Array(vertCount);
  for (var i=0;i<vertCount;i++){
    var vx=origPosArray[i*3], vy=origPosArray[i*3+1], vz=origPosArray[i*3+2];
    var bestD=Infinity, bestI=0, secondD=Infinity, secondI=0;
    for (var k=0;k<nodes.length;k++){
      var nd=nodes[k], dx=vx-nd.x, dy=vy-nd.y, dz=vz-nd.z, d=dx*dx+dy*dy+dz*dz;
      if (d<bestD){ secondD=bestD; secondI=bestI; bestD=d; bestI=k; }
      else if (d<secondD){ secondD=d; secondI=k; }
    }
    var d1=Math.sqrt(bestD)+0.02, d2=Math.sqrt(secondD)+0.02;
    var iw1=1/d1, iw2=1/d2, sum=iw1+iw2;
    n1[i]=bestI; n2[i]=secondI; w1[i]=iw1/sum; w2[i]=iw2/sum;
  }
  return { n1:n1, n2:n2, w1:w1, w2:w2 };
}

function updateChassis(car, dt){
  var ch = car.chassis;
  if (!ch || !ch.dirty) return;
  var nodes=ch.nodes, beams=ch.beams, k=140, plasticThreshold=0.05, plasticRate=0.22;
  for (var i=0;i<beams.length;i++){
    var bm=beams[i], a=nodes[bm.a], b=nodes[bm.b];
    var dx=b.x-a.x, dy=b.y-a.y, dz=b.z-a.z, len=Math.sqrt(dx*dx+dy*dy+dz*dz)||0.0001;
    var diff = len - bm.plasticRest;
    var fx=(dx/len)*diff*k, fy=(dy/len)*diff*k, fz=(dz/len)*diff*k;
    a.vx+=fx*dt; a.vy+=fy*dt; a.vz+=fz*dt;
    b.vx-=fx*dt; b.vy-=fy*dt; b.vz-=fz*dt;
    // Permanent set: once a beam is stressed past its elastic range, part of that
    // stretch/compression becomes the new "rest" length — this is what makes a dent
    // stay a dent instead of springing back to a pristine shape.
    if (Math.abs(diff) > bm.rest*plasticThreshold) bm.plasticRest += (len-bm.plasticRest)*plasticRate;
  }
  var stillMoving=false;
  for (var i=0;i<nodes.length;i++){
    var n=nodes[i];
    n.vx*=0.5; n.vy*=0.5; n.vz*=0.5;
    n.x+=n.vx*dt; n.y+=n.vy*dt; n.z+=n.vz*dt;
    var ox=n.x-n.rx, oy=n.y-n.ry, oz=n.z-n.rz, od=Math.sqrt(ox*ox+oy*oy+oz*oz), maxD=0.6;
    if (od>maxD){ var s=maxD/od; n.x=n.rx+ox*s; n.y=n.ry+oy*s; n.z=n.rz+oz*s; n.vx*=0.3; n.vy*=0.3; n.vz*=0.3; }
    if (Math.abs(n.vx)+Math.abs(n.vy)+Math.abs(n.vz) > 0.02) stillMoving=true;
  }
  syncBodyMeshToChassis(car);
  ch.settleTimer -= dt;
  if (!stillMoving && ch.settleTimer<=0) ch.dirty=false;
}

function syncBodyMeshToChassis(car){
  var body = car.mesh.userData.body;
  var geo = body.geometry, pos = geo.attributes.position, orig = geo.userData.origPos;
  var bind = BODY_CHASSIS_BINDING, nodes = car.chassis.nodes;
  for (var i=0;i<pos.count;i++){
    var node1=nodes[bind.n1[i]], node2=nodes[bind.n2[i]], wgt1=bind.w1[i], wgt2=bind.w2[i];
    var dx=(node1.x-node1.rx)*wgt1 + (node2.x-node2.rx)*wgt2;
    var dy=(node1.y-node1.ry)*wgt1 + (node2.y-node2.ry)*wgt2;
    var dz=(node1.z-node1.rz)*wgt1 + (node2.z-node2.rz)*wgt2;
    pos.setXYZ(i, orig[i*3]+dx, orig[i*3+1]+dy, orig[i*3+2]+dz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

function applyChassisImpulse(car, localPt, localNormal, strength){
  var ch = car.chassis, nodes = ch.nodes;
  var radius = 0.85 + strength*0.95, push = 12 + strength*30;
  for (var i=0;i<nodes.length;i++){
    var n=nodes[i], dx=n.x-localPt.x, dy=n.y-localPt.y, dz=n.z-localPt.z;
    var d=Math.sqrt(dx*dx+dy*dy+dz*dz);
    if (d>radius) continue;
    var t=1-d/radius, falloff=t*t*(3-2*t);
    n.vx += localNormal.x*push*falloff;
    n.vy += localNormal.y*push*falloff*0.5;
    n.vz += localNormal.z*push*falloff;
  }
  ch.dirty = true; ch.settleTimer = Math.max(ch.settleTimer, 1.0);
}

// worldPt/worldNx/worldNz -> local car space, then apply an impulse to the nearby
// chassis nodes (the frame does the deforming; the panel just follows it).
var _dfM4 = new THREE.Matrix4(), _dfLocalPt = new THREE.Vector3(), _dfLocalN = new THREE.Vector3();
function deformCarBody(car, worldPt, worldNx, worldNz, severity){
  var body = car.mesh.userData.body;
  car.mesh.updateMatrixWorld(true);
  _dfLocalPt.copy(worldPt);
  body.worldToLocal(_dfLocalPt);
  // Collision detection treats the car as a circle sized to its LENGTH (radius 2.3) for
  // simplicity, even though the body is only 0.95 half-width — so on a side or oblique
  // hit, the reported contact point can land outside the car's real rectangular footprint
  // entirely, which would put it out of reach of every chassis node. Clamp it back onto
  // the actual body volume so the impulse always lands on real structure.
  _dfLocalPt.x = THREE.MathUtils.clamp(_dfLocalPt.x, -0.95, 0.95);
  _dfLocalPt.z = THREE.MathUtils.clamp(_dfLocalPt.z, -2.3, 2.3);
  _dfM4.extractRotation(body.matrixWorld).invert();
  _dfLocalN.set(worldNx,0,worldNz).applyMatrix4(_dfM4).normalize();
  applyChassisImpulse(car, _dfLocalPt, _dfLocalN, severity);
}

var smokeCooldownByCarId = new WeakMap();
function emitSmoke(car){
  var dmg = car.damage;
  if (dmg < 45) return;
  var cd = smokeCooldownByCarId.get(car) || 0;
  if (cd > 0){ smokeCooldownByCarId.set(car, cd-1); return; }
  smokeCooldownByCarId.set(car, Math.max(2, Math.floor(8 - dmg/15))); // heavier damage = denser smoke
  var fwd = car.forwardVec();
  var mat = new THREE.MeshBasicMaterial({ color: dmg>80?0x1a1a1a:0x555555 });
  var m = new THREE.Mesh(partGeo, mat);
  m.position.set(car.x + fwd.x*1.7, 0.55, car.z + fwd.z*1.7);
  m.scale.setScalar(0.6);
  scene.add(m);
  particles.push({ mesh:m, vel:new THREE.Vector3((Math.random()-0.5)*0.5,1.2+Math.random()*0.6,(Math.random()-0.5)*0.5), life:1.2+Math.random()*0.6, max:1.8, isSmoke:true });
}

var nitroCooldownByCarId = new WeakMap();
function emitNitroFlame(car){
  var cd = nitroCooldownByCarId.get(car) || 0;
  if (cd > 0){ nitroCooldownByCarId.set(car, cd-1); return; }
  nitroCooldownByCarId.set(car, 1); // every other frame -- dense enough to read as a jet, cheap enough not to matter
  var fwd = car.forwardVec();
  var mat = new THREE.MeshBasicMaterial({ color: Math.random()<0.5?0x00e5ff:0x66ffff });
  var m = new THREE.Mesh(partGeo, mat);
  m.position.set(car.x - fwd.x*2.35 + (Math.random()-0.5)*0.3, 0.42, car.z - fwd.z*2.35 + (Math.random()-0.5)*0.3);
  m.scale.setScalar(0.55+Math.random()*0.3);
  scene.add(m);
  var kick = 6+Math.random()*3;
  particles.push({ mesh:m, vel:new THREE.Vector3(-fwd.x*kick+(Math.random()-0.5)*1.2, 0.3+Math.random()*0.5, -fwd.z*kick+(Math.random()-0.5)*1.2), life:0.22+Math.random()*0.1, max:0.32 });
}

// ── Skid marks ───────────────────────────────────────────────────────────
var skidGroup = new THREE.Group(); scene.add(skidGroup);
var skidMat = new THREE.MeshBasicMaterial({ color:0x090909, transparent:true, opacity:0.5 });
var skidCount = 0;
function addSkid(x,z,ang){
  if (skidCount++ % 2 !== 0) return; // thin out
  var m = new THREE.Mesh(new THREE.PlaneGeometry(0.5,1.2), skidMat.clone());
  m.rotation.x=-Math.PI/2; m.rotation.z=-ang;
  m.position.set(x,0.025,z);
  skidGroup.add(m);
  if (skidGroup.children.length>260) skidGroup.remove(skidGroup.children[0]);
}

// ══════════════════════════════════════════════════════════════════════════
//  CAR
// ══════════════════════════════════════════════════════════════════════════
function buildCarMesh(bodyColor, isCop){
  var g = new THREE.Group();
  var bodyMat = new THREE.MeshStandardMaterial({ color:bodyColor, roughness:0.28, metalness:0.65, envMapIntensity:1.2 });
  var glassMat = new THREE.MeshStandardMaterial({ color:0x0a0c12, roughness:0.08, metalness:0.2 });
  var trimMat = new THREE.MeshStandardMaterial({ color:0x15161c, roughness:0.5, metalness:0.6 });

  // Lower body — extends the full length of the car including what used to be separate
  // front/rear bumper boxes, so the whole shell (the part that actually takes impacts) is
  // one continuous soft-body mesh instead of a rigid bumper bolted onto a dentable box.
  var bodyGeo = new THREE.BoxGeometry(1.9,0.55,4.6, 7,4,16); // dense grid so dents look like real crumples
  bodyGeo.userData.origPos = bodyGeo.attributes.position.array.slice();
  // Every car shares this exact body geometry, so the vertex->chassis-node binding
  // (purely a function of rest positions) only needs computing once, ever.
  if (!BODY_CHASSIS_BINDING) BODY_CHASSIS_BINDING = computeBodyChassisBinding(bodyGeo.userData.origPos, bodyGeo.attributes.position.count);
  var body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 0.48; g.add(body); g.userData.body = body;
  var beltline = new THREE.Mesh(new THREE.BoxGeometry(1.96,0.16,3.2), bodyMat);
  beltline.position.set(0,0.78,0); g.add(beltline);

  // Cabin/greenhouse with raked windshield + rear glass (angled boxes, not just a flat block)
  var cabin = new THREE.Mesh(new THREE.BoxGeometry(1.55,0.5,2.0), bodyMat);
  cabin.position.set(0,1.05,-0.15); g.add(cabin);
  var windshield = new THREE.Mesh(new THREE.BoxGeometry(1.45,0.42,0.06), glassMat);
  windshield.position.set(0,1.08,0.8); windshield.rotation.x = -0.32; g.add(windshield);
  var rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.45,0.38,0.06), glassMat);
  rearGlass.position.set(0,1.02,-1.1); rearGlass.rotation.x = 0.3; g.add(rearGlass);
  var sideGlassL = new THREE.Mesh(new THREE.BoxGeometry(0.04,0.34,1.7), glassMat);
  sideGlassL.position.set(-0.77,1.05,-0.15); g.add(sideGlassL);
  var sideGlassR = sideGlassL.clone(); sideGlassR.position.x = 0.77; g.add(sideGlassR);

  // Mirrors
  [-1, 1].forEach(function(side){
    var mirror = new THREE.Mesh(new THREE.BoxGeometry(0.1,0.1,0.22), trimMat);
    mirror.position.set(side*1.0, 0.85, 0.55); g.add(mirror);
  });

  // Rear valance trim only — the front bumper is no longer a separate rigid mesh, it's
  // now part of the deformable body shell above so a head-on hit actually crumples it.
  var rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.85,0.4,0.2), trimMat);
  rearBumper.position.set(0,0.4,-2.25); g.add(rearBumper);

  // Wheels with a simple rim disc so they read as more than plain cylinders
  var wheelGeo = new THREE.CylinderGeometry(0.36,0.36,0.32,12);
  var wheelMat = new THREE.MeshStandardMaterial({ color:0x0c0c0c, roughness:0.75 });
  var rimGeo = new THREE.CylinderGeometry(0.2,0.2,0.34,8);
  var rimMat = new THREE.MeshStandardMaterial({ color:0xaaaaaa, roughness:0.35, metalness:0.85 });
  var wheels = [];
  [[-0.95,1.3],[0.95,1.3],[-0.95,-1.3],[0.95,-1.3]].forEach(function(p){
    var wg = new THREE.Group();
    var w = new THREE.Mesh(wheelGeo, wheelMat); w.rotation.z = Math.PI/2; wg.add(w);
    var rim = new THREE.Mesh(rimGeo, rimMat); rim.rotation.z = Math.PI/2; wg.add(rim);
    wg.position.set(p[0],0.36,p[1]); g.add(wg); wheels.push(wg);
  });
  g.userData.wheels = wheels;

  // Headlights — two, one per side (previously a stray clone/reference mixup produced
  // three overlapping spheres with one side missing its own independent instance)
  var hl1 = new THREE.PointLight(0xbfe0ff, isCop?0.9:1.4, isCop?14:20);
  hl1.position.set(0,0.6,2.45); g.add(hl1);
  var hlGeo = new THREE.SphereGeometry(0.12,6,6);
  var hlMat = new THREE.MeshBasicMaterial({color:0xdff2ff});
  [-0.7, 0.7].forEach(function(sx){
    var hlMesh = new THREE.Mesh(hlGeo, hlMat);
    hlMesh.position.set(sx,0.55,2.25); g.add(hlMesh);
  });

  // Taillights — dim always-on running-light glow, brightening sharply under braking.
  var tailMat = new THREE.MeshStandardMaterial({ color:0x330006, emissive:0xff2233, emissiveIntensity:0.35, roughness:0.4 });
  var tl = new THREE.Mesh(new THREE.BoxGeometry(1.6,0.15,0.05), tailMat);
  tl.position.set(0,0.55,-2.28); g.add(tl); g.userData.tail = tl;
  // Reverse lights — small white lamps, off unless the car is actually backing up.
  var reverseMat = new THREE.MeshStandardMaterial({ color:0x222222, emissive:0xffffff, emissiveIntensity:0, roughness:0.4 });
  var reverseGeo = new THREE.BoxGeometry(0.3,0.12,0.05);
  var rvL = new THREE.Mesh(reverseGeo, reverseMat); rvL.position.set(-0.65,0.55,-2.28); g.add(rvL);
  var rvR = new THREE.Mesh(reverseGeo, reverseMat.clone()); rvR.position.set(0.65,0.55,-2.28); g.add(rvR);
  g.userData.reverseLights = [rvL, rvR];

  if (isCop) {
    var bar = new THREE.Mesh(new THREE.BoxGeometry(0.8,0.2,0.35), new THREE.MeshStandardMaterial({color:0x111111}));
    bar.position.set(0,1.28,-0.2); g.add(bar);
    var red = new THREE.PointLight(0xff2233, 0, 20); red.position.set(-0.25,1.35,-0.2); g.add(red); g.userData.copRed=red;
    var blue = new THREE.PointLight(0x2255ff, 0, 20); blue.position.set(0.25,1.35,-0.2); g.add(blue); g.userData.copBlue=blue;
  } else {
    // Small rear spoiler — purely cosmetic, gives non-cop cars a sportier silhouette
    var spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.5,0.06,0.3), trimMat);
    spoiler.position.set(0,0.98,-1.85); g.add(spoiler);
    var strutGeo = new THREE.BoxGeometry(0.06,0.22,0.06);
    [-0.6,0.6].forEach(function(sx){
      var strut = new THREE.Mesh(strutGeo, trimMat);
      strut.position.set(sx,0.86,-1.85); g.add(strut);
    });
  }
  return g;
}

// ══════════════════════════════════════════════════════════════════════════
//  CAR TIERS / ECONOMY — Garage cars, purchased with money earned from
//  circuit-race wins and cop-chase survivals.
// ══════════════════════════════════════════════════════════════════════════
var CAR_TIERS = [
  { id:'starter', name:'STARTER',      cost:0,    color:0xff2233, speedMul:1.00, accelMul:1.00, turnMul:1.00, nitroMul:1.00 },
  { id:'sport',   name:'SPORT COUPE',  cost:900,  color:0x00e5ff, speedMul:1.15, accelMul:1.15, turnMul:1.05, nitroMul:1.10 },
  { id:'muscle',  name:'MUSCLE V8',    cost:1800, color:0xff8800, speedMul:1.28, accelMul:1.32, turnMul:0.95, nitroMul:1.15 },
  { id:'super',   name:'HYPERCAR',     cost:3200, color:0xe8e8f0, speedMul:1.45, accelMul:1.45, turnMul:1.18, nitroMul:1.35 }
];
function tierById(id){ for (var i=0;i<CAR_TIERS.length;i++) if (CAR_TIERS[i].id===id) return CAR_TIERS[i]; return CAR_TIERS[0]; }

function loadMoney(){ var v = parseInt(localStorage.getItem('redline_money'),10); return isNaN(v) ? 500 : v; }
function saveMoney(v){ try { localStorage.setItem('redline_money', String(v)); } catch(e){} }
function loadGarage(){
  try {
    var g = JSON.parse(localStorage.getItem('redline_garage'));
    if (g && g.owned && g.owned.length) return g;
  } catch(e){}
  return { owned:['starter'], selected:'starter' };
}
function saveGarage(g){ try { localStorage.setItem('redline_garage', JSON.stringify(g)); } catch(e){} }

function Car(opts){
  this.mesh = buildCarMesh(opts.color, opts.isCop);
  scene.add(this.mesh);
  this.x = opts.x||0; this.z = opts.z||0; this.heading = opts.heading||0;
  this.speed = 0;          // forward speed, world units/sec (approx mph*0.42)
  this.angularVel = 0;     // spin from crashes, rad/sec
  this.damage = 0;         // 0..100
  this.wrecked = false;
  this.wreckTimer = 0;
  this.isPlayer = !!opts.isPlayer;
  this.isCop = !!opts.isCop;
  this.isAI = !!opts.isAI;
  this.driftSlip = 0;      // lateral slip angle offset while drifting
  this.radius = 2.3; // matches the extended body length now that bumpers are part of the shell
  this.lap = 0; this.nextCP = 0; this.progress = 0;
  this.waypoints = opts.waypoints || null;
  this.wpIndex = 0;
  this.hitFlash = 0;
  this.stunTimer = 0; // brief post-crash window where throttle/brake input is ignored, so the bounce-back can separate the car from what it hit
  this.busted = 0; // cop-chase capture meter
  this.chassis = buildChassis(); // invisible node-and-beam skeleton driving crumple deformation
  // Per-car performance stats — default to the base tier, overridden for the player's
  // selected garage car so different cars actually feel different to drive.
  var tier = opts.tier || CAR_TIERS[0];
  this.maxSpeed = MAX_SPEED * tier.speedMul;
  this.maxSpeedNitro = MAX_SPEED_NITRO * tier.speedMul;
  this.accel = ACCEL * tier.accelMul;
  this.turnRate = TURN_RATE * tier.turnMul;
  this.nitroDrainMul = 1 / tier.nitroMul; // better nitro tier = slower drain
}
Car.prototype.forwardVec = function(){ return new THREE.Vector3(-Math.sin(this.heading),0,Math.cos(this.heading)); };

var MAX_SPEED = 46, MAX_SPEED_NITRO = 66, ACCEL = 26, BRAKE_DECEL = 46, DRAG = 9, REVERSE_MAX = 16;
var TURN_RATE = 2.6; // rad/sec at low speed

Car.prototype.updatePhysics = function(dt, input){
  if (this.wrecked) {
    this.wreckTimer -= dt;
    this.speed *= 0.9;
    if (this.wreckTimer<=0) this.wrecked=false, this.damage=Math.min(this.damage,60);
  }
  var throttle = input.throttle, brake = input.brake, steer = input.steer, drift = input.drift, nitro = input.nitro;

  var speedFactor = Math.min(1, Math.abs(this.speed)/this.maxSpeed);
  var turnRate;
  if (Math.abs(this.speed) < 2) turnRate = this.turnRate * 0.5; // low-speed pivot, e.g. wheels turning near a stop
  else turnRate = this.turnRate * (1 - speedFactor*0.55) * (this.speed<0?-1:1);
  this.heading += steer * turnRate * dt * (drift?1.5:1);

  // spin from crash impulses decays
  if (Math.abs(this.angularVel)>0.001){
    this.heading += this.angularVel*dt;
    this.angularVel *= Math.max(0, 1 - 2.2*dt);
  }

  if (this.stunTimer>0) this.stunTimer -= dt;
  var stunned = this.stunTimer>0;

  var maxFwd = nitro && this.nitroFuel>0 ? this.maxSpeedNitro : this.maxSpeed;
  if (throttle>0 && !stunned){
    this.speed += this.accel*(nitro&&this.nitroFuel>0?1.7:1)*dt;
    this.speed = Math.min(this.speed, maxFwd);
  } else if (brake>0 && !stunned){
    if (this.speed>0.5) this.speed -= BRAKE_DECEL*dt;
    else this.speed = Math.max(this.speed-this.accel*0.6*dt, -REVERSE_MAX);
  } else {
    if (this.speed>0) this.speed = Math.max(0, this.speed-DRAG*dt);
    else if (this.speed<0) this.speed = Math.min(0, this.speed+DRAG*dt);
  }

  // drift: lateral slip builds while handbrake+turning at speed, decays otherwise
  var targetSlip = (drift && Math.abs(this.speed)>6) ? steer*-0.55 : 0;
  this.driftSlip += (targetSlip - this.driftSlip) * Math.min(1, 6*dt);

  var fwd = this.forwardVec();
  var right = new THREE.Vector3(fwd.z,0,-fwd.x);
  var moveDir = fwd.clone().addScaledVector(right, this.driftSlip).normalize();
  this.prevX=this.x; this.prevZ=this.z;
  this.x += moveDir.x*this.speed*dt;
  this.z += moveDir.z*this.speed*dt;

  if (drift && Math.abs(this.speed)>10) addSkid(this.x,this.z,this.heading);

  // visual
  this.mesh.position.set(this.x,0,this.z);
  this.mesh.rotation.y = -this.heading;
  var lean = THREE.MathUtils.clamp(-steer*0.12*speedFactor, -0.16,0.16);
  var pitchLean = THREE.MathUtils.clamp((throttle-brake)*-0.03,-0.05,0.05);
  this.mesh.rotation.z = lean;
  this.mesh.rotation.x = pitchLean;
  var wheels = this.mesh.userData.wheels;
  for (var i=0;i<wheels.length;i++) wheels[i].rotation.x -= this.speed*dt*1.2;
  this.mesh.userData.tail.material.emissiveIntensity = brake>0 ? 2.2 : 0.35;
  var reverseGlow = this.speed<-0.2 ? 1.6 : 0;
  var revLights = this.mesh.userData.reverseLights;
  revLights[0].material.emissiveIntensity = reverseGlow; revLights[1].material.emissiveIntensity = reverseGlow;
  if (this.mesh.userData.copRed){
    var t=performance.now()*0.006;
    this.mesh.userData.copRed.intensity = (Math.sin(t)>0)?3:0;
    this.mesh.userData.copBlue.intensity = (Math.sin(t)>0)?0:3;
  }
  if (this.hitFlash>0){
    this.hitFlash -= dt;
    this.mesh.userData.body.material.emissive.setHex(0x551100);
  } else {
    this.mesh.userData.body.material.emissive.setHex(0x000000);
  }
};

Car.prototype.applyDamage = function(amount){
  this.damage = Math.min(100, this.damage+amount);
  this.hitFlash = 0.15;
  if (this.damage>=100 && !this.wrecked){ this.wrecked=true; this.wreckTimer=2.2; burst(new THREE.Vector3(this.x,0.6,this.z), 0xff5500, 26, 12); }
};

// ── Collision resolution ────────────────────────────────────────────────────
function closestPointOnAABB(px,pz,b){
  return { x: THREE.MathUtils.clamp(px,b.minX,b.maxX), z: THREE.MathUtils.clamp(pz,b.minZ,b.maxZ) };
}
function closestPointOnSeg(px,pz,s){
  var dx=s.x2-s.x1, dz=s.z2-s.z1;
  var len2 = dx*dx+dz*dz || 1;
  var t = THREE.MathUtils.clamp(((px-s.x1)*dx+(pz-s.z1)*dz)/len2, 0, 1);
  return { x: s.x1+dx*t, z: s.z1+dz*t };
}

function resolveCrash(car, nx, nz, penetration, impactSpeed, contactX, contactZ){
  // Always resolve interpenetration geometrically, even for merely-resting contact
  // (no damage/bounce implied) — this alone must never be skipped or the car visibly clips.
  car.x += nx*(penetration+0.12); car.z += nz*(penetration+0.12);
  var fwd = car.forwardVec();
  var vx = fwd.x*car.speed, vz = fwd.z*car.speed;
  var vn = vx*nx + vz*nz; // velocity component along normal (negative = into surface)
  var headOn = Math.abs(fwd.x*nx+fwd.z*nz); // 0 glancing .. 1 head-on

  // Require a real closing speed, not just trivial creep, to count as an actual crash —
  // otherwise a car resting against a wall re-triggers "vn<0" every single frame forever
  // (throttle re-applies a hair of inward speed each frame, satisfying vn<0 endlessly).
  if (vn < -1.0){
    var restitution = 0.25;
    vx -= nx*vn*(1+restitution);
    vz -= nz*vn*(1+restitution);
    // extra tangential scrub
    vx *= 0.86; vz *= 0.86;
    car.speed = Math.sign(vx*fwd.x+vz*fwd.z || 1) * Math.sqrt(vx*vx+vz*vz);
    var sev = Math.min(1, Math.abs(impactSpeed)/MAX_SPEED_NITRO);
    var dmg = sev*sev*45*(0.4+headOn*0.9);
    car.applyDamage(dmg);
    // angular kick — more spin on glancing hits, less on dead-on
    var cross = fwd.x*nz - fwd.z*nx;
    car.angularVel += (cross>=0?1:-1) * sev * (1.2 + (1-headOn)*3.5) * (0.6+Math.random()*0.6);
    // Use the actual geometric contact point (the closest point on whatever was hit),
    // not an approximation from car.center - normal*radius: car.radius is sized to the
    // car's LENGTH (2.3), so projecting by it in an arbitrary hit direction way overshoots
    // on anything but a dead-straight hit — on a side hit it lands far outside the car's
    // 0.95-unit half-width, spreading the "dent" across the whole chassis instead of
    // landing at the real strike location.
    burst(new THREE.Vector3(contactX, 0.6, contactZ), 0xffaa33, 10+sev*16, 6+sev*10);
    if (sev>0.05) deformCarBody(car, new THREE.Vector3(contactX, 0.55, contactZ), nx, nz, sev);
    if (car.isPlayer){ shakeAmt = Math.max(shakeAmt, 0.15+sev*0.6); playCrashSound(sev); }
    if (car.isPlayer && window.__RL_DEBUG) console.log('[world-crash] pen='+penetration.toFixed(3)+' sev='+sev.toFixed(3)+' dmg='+dmg.toFixed(2)+' newSpeed='+car.speed.toFixed(2)+' pos=('+car.x.toFixed(2)+','+car.z.toFixed(2)+')');
    // Brief control lockout on a real hit so the bounce-back can actually separate
    // the car from what it hit, instead of the player re-flooring straight back into it.
    car.stunTimer = Math.max(car.stunTimer, 0.15+sev*0.5);
  }
}

function collideCarWithWorld(car, dt){
  var hitThisFrame = false, avgNx = 0, avgNz = 0, hitCount = 0;
  // At high speed the discrete per-frame check can catch a hit only after the car has
  // already penetrated deep enough that its CENTER is nearly at the wall -- "closest
  // point to car center" then lands near the car's middle even on a dead-straight nose
  // hit. Anchoring the contact-point lookup to the car's actual nose position instead
  // (used only for where the crumple lands, not for the separation physics below, which
  // still correctly uses the center) keeps the dent where the car actually struck.
  var fwdV = car.forwardVec();
  var noseX = car.x + fwdV.x*car.radius*0.9, noseZ = car.z + fwdV.z*car.radius*0.9;
  for (var i=0;i<aabbColliders.length;i++){
    var b = aabbColliders[i];
    var cp = closestPointOnAABB(car.x,car.z,b);
    var dx=car.x-cp.x, dz=car.z-cp.z, dist=Math.sqrt(dx*dx+dz*dz);
    if (dist < car.radius){
      var nosePt = closestPointOnAABB(noseX,noseZ,b);
      var nx,nz;
      if (dist>0.0001){ nx=dx/dist; nz=dz/dist; } else { nx=1; nz=0; }
      var pen = car.radius-dist;
      var speedAtHit = car.speed;
      resolveCrash(car, nx, nz, pen, speedAtHit, nosePt.x, nosePt.z);
      hitThisFrame = true; avgNx += nx; avgNz += nz; hitCount++;
    }
  }
  for (var i=0;i<segColliders.length;i++){
    var s = segColliders[i];
    var cp = closestPointOnSeg(car.x,car.z,s);
    var dx=car.x-cp.x, dz=car.z-cp.z, dist=Math.sqrt(dx*dx+dz*dz);
    var minD = car.radius+s.r;
    if (dist < minD){
      var nosePt = closestPointOnSeg(noseX,noseZ,s);
      var nx,nz;
      if (dist>0.0001){ nx=dx/dist; nz=dz/dist; } else { nx=1; nz=0; }
      resolveCrash(car, nx, nz, minD-dist, car.speed, nosePt.x, nosePt.z);
      hitThisFrame = true; avgNx += nx; avgNz += nz; hitCount++;
    }
  }
  // world boundary — kept well inside where the mountain foothills start (see
  // buildMountainRing) so the car is stopped by this invisible wall long before it
  // could reach the actual mountain geometry. There's no discrete collider to take
  // a closest-point from, so approximate the contact point as where the car's edge
  // meets the boundary circle.
  var d = Math.sqrt(car.x*car.x+car.z*car.z);
  if (d > PLAYABLE_R){
    var nx=-car.x/d, nz=-car.z/d;
    resolveCrash(car, nx, nz, d-PLAYABLE_R, car.speed, car.x-nx*car.radius, car.z-nz*car.radius);
    hitThisFrame = true; avgNx += nx; avgNz += nz; hitCount++;
  }

  // Safety net: whatever the exact geometric cause (e.g. a car caught between two
  // adjacent guardrail segments around a curve, each shove undoing the other's), a
  // car should never be able to grind in roughly the same spot indefinitely. Track
  // real elapsed time + actual displacement (not a per-frame streak, which a subtle
  // hit/no-hit alternation between adjacent colliders could reset before it fires)
  // and force a decisive separation once it's clear the car isn't making progress.
  if (car._stuckCheckX==null){ car._stuckCheckX=car.x; car._stuckCheckZ=car.z; car._stuckCheckT=0; car._stuckDamaged=false; }
  car._stuckCheckT += dt||0;
  if (hitThisFrame) car._stuckDamaged = true;
  if (car._stuckCheckT > 0.4){
    var moved = Math.hypot(car.x-car._stuckCheckX, car.z-car._stuckCheckZ);
    if (moved < 1.2 && car._stuckDamaged){
      var mnx = hitCount>0 ? avgNx/hitCount : (car.x-car._stuckCheckX)||1;
      var mnz = hitCount>0 ? avgNz/hitCount : (car.z-car._stuckCheckZ)||0;
      var mlen = Math.hypot(mnx,mnz) || 1;
      car.x += (mnx/mlen)*6.5; car.z += (mnz/mlen)*6.5;
      car.speed = 0; car.driftSlip = 0; car.angularVel = 0; car.stunTimer = Math.max(car.stunTimer, 0.6);
    }
    car._stuckCheckX = car.x; car._stuckCheckZ = car.z; car._stuckCheckT = 0; car._stuckDamaged = false;
  }
}

function collideCarCar(a,b){
  var dx=a.x-b.x, dz=a.z-b.z, dist=Math.sqrt(dx*dx+dz*dz);
  var minD = a.radius+b.radius;
  if (dist < minD && dist>0.001){
    var nx=dx/dist, nz=dz/dist;
    // push fully apart (plus a small margin) rather than splitting the gap in half —
    // halving it left cars sitting just inside minD, re-triggering next frame forever
    var sep = (minD-dist)+0.08;
    a.x += nx*sep*0.5; a.z += nz*sep*0.5;
    b.x -= nx*sep*0.5; b.z -= nz*sep*0.5;

    // Only a real hit if the cars are actually closing on each other, not just resting
    // in contact — otherwise two stopped/grazing cars would grind damage forever.
    var relVx = (a.forwardVec().x*a.speed) - (b.forwardVec().x*b.speed);
    var relVz = (a.forwardVec().z*a.speed) - (b.forwardVec().z*b.speed);
    var closingSpeed = -(relVx*nx + relVz*nz); // positive = closing
    if (closingSpeed > 1.5){
      var sev = Math.min(1, closingSpeed/(MAX_SPEED*1.4));
      a.applyDamage(sev*sev*30);
      b.applyDamage(sev*sev*30);
      a.angularVel += sev*2.2*(Math.random()<0.5?1:-1);
      b.angularVel += sev*2.2*(Math.random()<0.5?1:-1);
      a.speed *= 0.5; b.speed *= 0.5;
      burst(new THREE.Vector3((a.x+b.x)/2,0.6,(a.z+b.z)/2), 0xffcc55, 16, 9);
      var midPt = new THREE.Vector3((a.x+b.x)/2, 0.55, (a.z+b.z)/2);
      deformCarBody(a, midPt, nx, nz, sev);
      deformCarBody(b, midPt, -nx, -nz, sev);
      if (a.isPlayer||b.isPlayer){ shakeAmt = Math.max(shakeAmt, 0.3+sev*0.5); playCrashSound(sev); }
      if ((a.isPlayer||b.isPlayer) && window.__RL_DEBUG) console.log('[car-crash] closingSpeed='+closingSpeed.toFixed(2)+' sev='+sev.toFixed(3)+' dist='+dist.toFixed(3)+' minD='+minD.toFixed(2));
      var stun = 0.15+sev*0.5;
      a.stunTimer = Math.max(a.stunTimer, stun);
      b.stunTimer = Math.max(b.stunTimer, stun);
    }
  }
}

// ══════════════════════════════════════════════════════════════════════════
//  GAME STATE
// ══════════════════════════════════════════════════════════════════════════
var gameState = 'menu'; // menu|playing|paused|results|busted
// mode = which activity is currently active INSIDE the one persistent world.
// 'free' is the default state the player is in most of the time; driving through
// the race gate or into the chase zone below switches to 'circuit'/'copchase'
// without leaving the world, and finishing returns to 'free' in the same session.
var mode = 'free';
var player, traffic=[], cops=[], racers=[];
var camMode = 'chase';
var shakeAmt = 0;
var raceTime=0, raceLaps=3, checkpoints=[], copTimer=0, bustMeter=0;
var heatLevel=1, heatTimer=0, HEAT_MAX=5, HEAT_INTERVAL=9; // Unbound-style escalation: more cops join the longer you run
var startPos = new THREE.Vector3(0, 0, downtownHalf+STREET_W*0.5+30);
var playerMoney = loadMoney();
var garage = loadGarage();

// ── Multiple race routes + chase zones scattered across the map, Unbound-style,
// instead of one lonely gate and one lonely cop zone. Each route keeps its own
// checkpoint loop; whichever one you drive into gets loaded into `checkpoints`.
var trafficLoopR = downtownHalf*0.7;
var RACE_ROUTES = [
  { id:'highway',   name:'HIGHWAY LOOP',    laps:3,
    checkpoints:(function(){ var c=[]; for (var i=0;i<HW_SEG;i+=6) c.push({x:highwayPts[i].x,z:highwayPts[i].z}); return c; })() },
  { id:'downtown',  name:'DOWNTOWN SPRINT', laps:2,
    checkpoints:[{x:-trafficLoopR,z:-trafficLoopR},{x:trafficLoopR,z:-trafficLoopR},{x:trafficLoopR,z:trafficLoopR},{x:-trafficLoopR,z:trafficLoopR}] },
  { id:'waterfront',name:'WATERFRONT DASH', laps:2,
    checkpoints:[{x:RIVER_X-RIVER_W/2-15,z:0},{x:waterfrontX,z:RIVER_LEN*0.28},{x:RIVER_X+RIVER_W/2+15,z:0},{x:waterfrontX,z:-RIVER_LEN*0.28}] }
];
RACE_ROUTES[0].gateX = RACE_ROUTES[0].checkpoints[0].x; RACE_ROUTES[0].gateZ = RACE_ROUTES[0].checkpoints[0].z;
RACE_ROUTES[1].gateX = -trafficLoopR; RACE_ROUTES[1].gateZ = -trafficLoopR;
RACE_ROUTES[2].gateX = RIVER_X-RIVER_W/2-15; RACE_ROUTES[2].gateZ = 0;

var CHASE_ZONES = [
  { x: downtownHalf*0.55, z: -downtownHalf*0.55, r: 20 },
  { x: indX, z: 0, r: 24 },
  { x: waterfrontX, z: 0, r: 22 }
];

var activeRoute = null;
var gateRings = [], chaseRings = [];
(function buildTriggerMarkers(){
  RACE_ROUTES.forEach(function(route){
    var r = 16;
    var gateRing = new THREE.Mesh(new THREE.TorusGeometry(r*0.7, 0.6, 8, 24),
      new THREE.MeshBasicMaterial({ color:0xffcc00, transparent:true, opacity:0.75 }));
    gateRing.position.set(route.gateX, 4, route.gateZ);
    gateRing.rotation.x = Math.PI/2;
    scene.add(gateRing);
    var gateLight = new THREE.PointLight(0xffcc00, 2, 40); gateLight.position.set(route.gateX, 3, route.gateZ); scene.add(gateLight);
    gateRings.push({ mesh:gateRing, route:route, r:r });
  });
  CHASE_ZONES.forEach(function(zone){
    var chaseRing = new THREE.Mesh(new THREE.RingGeometry(zone.r*0.85, zone.r, 32),
      new THREE.MeshBasicMaterial({ color:0xff2233, transparent:true, opacity:0.5, side:THREE.DoubleSide }));
    chaseRing.position.set(zone.x, 0.08, zone.z);
    chaseRing.rotation.x = -Math.PI/2;
    scene.add(chaseRing);
    var chaseLight = new THREE.PointLight(0xff2233, 1.6, 45); chaseLight.position.set(zone.x, 3, zone.z); scene.add(chaseLight);
    chaseRings.push({ mesh:chaseRing, zone:zone });
  });
})();
function updateTriggerMarkers(t){
  gateRings.forEach(function(g){ g.mesh.rotation.z = t*0.6; });
  chaseRings.forEach(function(c){ c.mesh.material.opacity = 0.35 + Math.sin(t*3)*0.15; });
}

function trafficWaypoints(){
  // simple rectangular loop through downtown streets
  var r = downtownHalf*0.7;
  return [{x:-r,z:-r},{x:r,z:-r},{x:r,z:r},{x:-r,z:r}];
}

function resetWorldEntities(){
  traffic.forEach(function(c){ scene.remove(c.mesh); });
  cops.forEach(function(c){ scene.remove(c.mesh); });
  racers.forEach(function(c){ scene.remove(c.mesh); });
  traffic=[]; cops=[]; racers=[];
}

function spawnTraffic(n){
  var wp = trafficWaypoints();
  for (var i=0;i<n;i++){
    var p = wp[i%wp.length];
    var c = new Car({ x:p.x+(Math.random()-0.5)*10, z:p.z+(Math.random()-0.5)*10, color:[0x3355ff,0x22cc66,0xcccccc,0xdddd33][i%4], isAI:true, waypoints:wp, heading:Math.random()*Math.PI*2 });
    c.wpIndex = i%wp.length;
    traffic.push(c);
  }
}
function spawnRacers(n){
  for (var i=0;i<n;i++){
    var p = checkpoints[0];
    var c = new Car({ x:p.x+(i+1)*4, z:p.z, color:[0xff5533,0x33ff88,0xffaa33][i%3], isAI:true });
    c.nextCP = 1; c.lap=0;
    racers.push(c);
  }
}
function spawnCops(n){
  for (var i=0;i<n;i++){
    var ang = Math.random()*Math.PI*2;
    var c = new Car({ x:player.x+Math.cos(ang)*40, z:player.z+Math.sin(ang)*40, color:0x111133, isCop:true, isAI:true });
    cops.push(c);
  }
}

// simple AI: steer toward a target point
function aiSteerToward(car, tx, tz, dt, aggressive){
  var dx=tx-car.x, dz=tz-car.z;
  var targetHeading = Math.atan2(-dx,dz); // matches forwardVec's (-sin(h), cos(h)) convention
  var diff = targetHeading - car.heading;
  while (diff>Math.PI) diff-=Math.PI*2; while (diff<-Math.PI) diff+=Math.PI*2;
  var steer = THREE.MathUtils.clamp(diff*1.4, -1, 1);
  var dist = Math.sqrt(dx*dx+dz*dz);
  var throttle = dist>4 ? 1 : 0.3;
  car.updatePhysics(dt, { throttle:throttle, brake:0, steer:steer, drift:aggressive&&Math.abs(steer)>0.6, nitro:false });
}

function updateTraffic(dt){
  traffic.forEach(function(c){
    var wp = c.waypoints[c.wpIndex];
    var d = Math.hypot(wp.x-c.x, wp.z-c.z);
    if (d<8) c.wpIndex = (c.wpIndex+1)%c.waypoints.length;
    aiSteerToward(c, wp.x, wp.z, dt, false);
    collideCarWithWorld(c, dt);
    updateChassis(c, dt);
  });
}
function updateRacers(dt){
  racers.forEach(function(c){
    var cp = checkpoints[c.nextCP];
    var d = Math.hypot(cp.x-c.x, cp.z-c.z);
    if (d<14){ c.nextCP=(c.nextCP+1)%checkpoints.length; if (c.nextCP===0) c.lap++; }
    aiSteerToward(c, cp.x, cp.z, dt, true);
    collideCarWithWorld(c, dt);
    updateChassis(c, dt);
  });
}
function updateCops(dt){
  // Heat escalates the longer you evade -- more cops join, and they lean on you
  // harder -- until you either get busted or outlast HEAT_MAX and shake them.
  heatTimer += dt;
  if (heatTimer >= HEAT_INTERVAL && heatLevel < HEAT_MAX){
    heatTimer = 0; heatLevel++;
    spawnCops(1);
    showTrigger('HEAT '+heatLevel, '#ff3355');
  }
  var heatBustMul = 1 + (heatLevel-1)*0.22;
  cops.forEach(function(c){
    aiSteerToward(c, player.x, player.z, dt, true);
    collideCarWithWorld(c, dt);
    updateChassis(c, dt);
    var d = Math.hypot(player.x-c.x, player.z-c.z);
    if (d < 6){
      bustMeter += dt*38*heatBustMul;
      collideCarCar(player, c);
    } else {
      bustMeter = Math.max(0, bustMeter - dt*14);
    }
  });
  updateHeatHud();
  if (bustMeter>=100 && gameState==='playing') doBusted();
  else if (raceTime>=CHASE_SURVIVE_TO_WIN && gameState==='playing') doChaseWon();
}

// ══════════════════════════════════════════════════════════════════════════
//  INPUT
// ══════════════════════════════════════════════════════════════════════════
var keys = {};
window.addEventListener('keydown', function(e){
  keys[e.code]=true;
  if (e.code==='KeyC' && gameState==='playing') camMode = camMode==='chase'?'far':'chase';
  if ((e.code==='KeyP'||e.code==='Escape') ){
    if (gameState==='playing') pauseGame();
    else if (gameState==='paused') resumeGame();
  }
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].indexOf(e.code)>=0) e.preventDefault();
});
window.addEventListener('keyup', function(e){ keys[e.code]=false; });

// Conventional mobile-racer layout: left/right are simple hold buttons (same binary
// on/off feel as the A/D keys on PC), not a drag-anywhere analog zone -- matches how
// almost every simple arcade racer does touch steering.
var touchLeft=false, touchRight=false;
var touchGas=false, touchBrake=false, touchDrift=false, touchNitro=false;

function initTouch(){
  if (!hasTouchScreen) return;
  document.getElementById('touch-controls').style.display='block';
  document.getElementById('touch-pause').style.display='flex';

  function btn(id, on, off){
    var el=document.getElementById(id);
    el.addEventListener('touchstart', function(e){ e.preventDefault(); on(); el.classList.add('active'); }, {passive:false});
    el.addEventListener('touchend', function(e){ e.preventDefault(); off(); el.classList.remove('active'); }, {passive:false});
    el.addEventListener('touchcancel', function(e){ e.preventDefault(); off(); el.classList.remove('active'); }, {passive:false});
  }
  btn('touch-left', function(){touchLeft=true;}, function(){touchLeft=false;});
  btn('touch-right', function(){touchRight=true;}, function(){touchRight=false;});
  btn('touch-gas', function(){touchGas=true;}, function(){touchGas=false;});
  btn('touch-brake', function(){touchBrake=true;}, function(){touchBrake=false;});
  btn('touch-drift', function(){touchDrift=true;}, function(){touchDrift=false;});
  btn('touch-nitro', function(){touchNitro=true;}, function(){touchNitro=false;});
  document.getElementById('touch-cam').addEventListener('touchstart', function(e){
    e.preventDefault();
    if (gameState==='playing') camMode = camMode==='chase'?'far':'chase';
  }, {passive:false});
  document.getElementById('touch-pause').addEventListener('touchstart', function(e){
    e.preventDefault();
    if (gameState==='playing') pauseGame(); else if (gameState==='paused') resumeGame();
  }, {passive:false});
}
initTouch();

function readInput(){
  var steer = 0;
  if (keys['ArrowLeft']||keys['KeyA']||touchLeft) steer -= 1;
  if (keys['ArrowRight']||keys['KeyD']||touchRight) steer += 1;
  var throttle = (keys['ArrowUp']||keys['KeyW']||touchGas) ? 1 : 0;
  var brake = (keys['ArrowDown']||keys['KeyS']||touchBrake) ? 1 : 0;
  var drift = !!(keys['Space']||touchDrift);
  var nitro = !!(keys['ShiftLeft']||keys['ShiftRight']||touchNitro);
  return { throttle:throttle, brake:brake, steer:steer, drift:drift, nitro:nitro };
}

// ══════════════════════════════════════════════════════════════════════════
//  SCREENS / FLOW
// ══════════════════════════════════════════════════════════════════════════
var homeScreen=document.getElementById('home-screen'), pauseScreen=document.getElementById('pause-screen');
var resultsScreen=document.getElementById('results-screen'), bustedScreen=document.getElementById('busted-screen');
var garageScreen=document.getElementById('garage-screen');
var hud=document.getElementById('hud'), pauseBtnHud=document.getElementById('pause-btn-hud');
var bustedFlash=document.getElementById('busted-flash');
var bestDisplay=document.getElementById('best-display');
var triggerToast=document.getElementById('trigger-toast'), rewardToast=document.getElementById('reward-toast');

function loadBest(){
  try { return JSON.parse(localStorage.getItem('redline_best')) || {}; } catch(e){ return {}; }
}
function saveBest(obj){
  try { localStorage.setItem('redline_best', JSON.stringify(obj)); } catch(e){}
}
function refreshBestDisplay(){
  var b = loadBest();
  var parts=[];
  if (b.circuit) parts.push('Best Circuit: '+fmtTime(b.circuit));
  if (b.copchase) parts.push('Best Chase: '+fmtTime(b.copchase));
  bestDisplay.textContent = parts.join('   ·   ');
}
function fmtTime(s){
  var m=Math.floor(s/60), sec=(s%60).toFixed(1);
  return (m>0?m+':':'')+(m>0&&sec<10?'0':'')+sec;
}
refreshBestDisplay();

function refreshMoneyDisplays(){
  var txt = '$'+playerMoney.toLocaleString();
  document.getElementById('home-money').textContent = txt;
  document.getElementById('garage-money').textContent = txt;
}
refreshMoneyDisplays();

function awardMoney(amount, label){
  playerMoney += amount; saveMoney(playerMoney);
  refreshMoneyDisplays();
  rewardToast.textContent = '+$'+amount.toLocaleString()+(label?' — '+label:'');
  rewardToast.classList.add('show');
  setTimeout(function(){ rewardToast.classList.remove('show'); }, 2200);
  playUiTick(1200);
}

// ══════════════════════════════════════════════════════════════════════════
//  SKILL CHAIN — Forza-style free-roam scoring: drift, near-misses and
//  sustained speed build a combo that decays if you go quiet, and cashes
//  out automatically when the chain ends. Runs only while mode==='free' so
//  it never fights with race/chase timing logic.
// ══════════════════════════════════════════════════════════════════════════
var skillPoints=0, skillMult=1, skillTimer=0, SKILL_CHAIN_TIMEOUT=3.0;
var nearMissCooldowns = new WeakMap();
var skillPanel=null, skillValEl=null;

function addSkillSilent(points){
  if (points<=0) return;
  skillPoints += points*skillMult;
  skillTimer = SKILL_CHAIN_TIMEOUT;
  skillMult = Math.min(5, 1 + skillPoints/450);
}
function addSkillEvent(points, label){
  addSkillSilent(points);
  showTrigger('+'+Math.round(points*skillMult)+' '+label, '#00e5ff');
}
function updateSkillHud(){
  if (!skillPanel){ skillPanel=document.getElementById('skill-panel'); skillValEl=document.getElementById('skill-val'); }
  if (!skillPanel) return;
  if (skillPoints > 0){
    skillPanel.style.display='block';
    skillValEl.textContent = Math.round(skillPoints)+' × '+skillMult.toFixed(1);
  } else {
    skillPanel.style.display='none';
  }
}
// Pays out and clears whatever's in the chain right now -- used both by the normal
// idle-timeout path and when a race/chase interrupts free roam, so an active chain
// never gets silently lost (or left stuck on-screen overlapping the race/chase HUD).
function bankSkillChain(){
  if (skillPoints > 0){
    var cash = Math.max(1, Math.round(skillPoints/8));
    awardMoney(cash, 'SKILL CHAIN');
  }
  skillPoints = 0; skillMult = 1; skillTimer = 0;
  updateSkillHud();
}
function updateSkillChain(dt){
  if (skillTimer > 0){
    skillTimer -= dt;
    if (skillTimer <= 0 && skillPoints > 0) bankSkillChain();
  }
  updateSkillHud();
  if (!player || player.wrecked) return;

  // Drift: sustained lateral slip at real speed.
  if (Math.abs(player.driftSlip) > 0.12 && Math.abs(player.speed) > 8){
    addSkillSilent(dt*35*Math.min(1, Math.abs(player.speed)/MAX_SPEED));
  }
  // Speed: trickle bonus for running close to top speed.
  if (Math.abs(player.speed) > player.maxSpeed*0.82){
    addSkillSilent(dt*10);
  }
  // Near miss: a close, fast pass on any traffic or cop car, cooldown per-car so
  // grazing the same car repeatedly doesn't spam the chain.
  var others = traffic.concat(cops);
  for (var i=0;i<others.length;i++){
    var o = others[i];
    var d = Math.hypot(o.x-player.x, o.z-player.z);
    if (d > 2.7 && d < 5.5 && Math.abs(player.speed) > 14){
      var lastT = nearMissCooldowns.get(o) || -99;
      if (raceTime - lastT > 1.2){
        nearMissCooldowns.set(o, raceTime);
        addSkillEvent(70, 'NEAR MISS');
      }
    }
  }
}

// ── Garage ───────────────────────────────────────────────────────────────
function renderGarage(){
  refreshMoneyDisplays();
  var grid = document.getElementById('garage-grid');
  grid.innerHTML = '';
  CAR_TIERS.forEach(function(t){
    var owned = garage.owned.indexOf(t.id)>=0;
    var selected = garage.selected===t.id;
    var card = document.createElement('div');
    card.className = 'gcard'+(selected?' selected':'');
    var statsHtml = 'SPEED '+Math.round(t.speedMul*100)+'%&nbsp;&nbsp;ACCEL '+Math.round(t.accelMul*100)+'%<br>HANDLING '+Math.round(t.turnMul*100)+'%&nbsp;&nbsp;NITRO '+Math.round(t.nitroMul*100)+'%';
    var btnHtml = selected
      ? '<button class="gcard-btn active" disabled>Equipped</button>'
      : owned
        ? '<button class="gcard-btn own" data-select="'+t.id+'">Select</button>'
        : '<button class="gcard-btn buy" data-buy="'+t.id+'" '+(playerMoney<t.cost?'disabled':'')+'>Buy — $'+t.cost.toLocaleString()+'</button>';
    card.innerHTML =
      '<div class="gcard-swatch" style="background:#'+t.color.toString(16).padStart(6,'0')+';box-shadow:0 0 18px #'+t.color.toString(16).padStart(6,'0')+'55;"></div>'+
      '<div class="gcard-name">'+t.name+'</div>'+
      '<div class="gcard-stats">'+statsHtml+'</div>'+
      btnHtml;
    grid.appendChild(card);
  });
  grid.querySelectorAll('[data-buy]').forEach(function(btn){
    btn.addEventListener('click', function(){
      var t = tierById(btn.dataset.buy);
      if (playerMoney < t.cost) return;
      playerMoney -= t.cost; saveMoney(playerMoney);
      garage.owned.push(t.id); garage.selected = t.id; saveGarage(garage);
      if (player) reskinPlayerCar();
      renderGarage();
    });
  });
  grid.querySelectorAll('[data-select]').forEach(function(btn){
    btn.addEventListener('click', function(){
      garage.selected = btn.dataset.select; saveGarage(garage);
      if (player) reskinPlayerCar();
      renderGarage();
    });
  });
}
function reskinPlayerCar(){
  var t = tierById(garage.selected);
  player.maxSpeed = MAX_SPEED*t.speedMul; player.maxSpeedNitro = MAX_SPEED_NITRO*t.speedMul;
  player.accel = ACCEL*t.accelMul; player.turnRate = TURN_RATE*t.turnMul; player.nitroDrainMul = 1/t.nitroMul;
  player.mesh.userData.body.material.color.setHex(t.color);
}

var garageReturnTo = 'home'; // 'home' or 'pause' — where btn-garage-back sends you
document.getElementById('btn-garage').addEventListener('click', function(){ garageReturnTo='home'; renderGarage(); showScreen('garage'); });
document.getElementById('btn-garage-pause').addEventListener('click', function(){ garageReturnTo='pause'; renderGarage(); pauseScreen.style.display='none'; showScreen('garage'); });
document.getElementById('btn-garage-back').addEventListener('click', function(){
  showScreen(garageReturnTo==='pause' ? null : 'home');
  if (garageReturnTo==='pause') pauseScreen.style.display='flex';
});

function showScreen(which){
  homeScreen.style.display = which==='home' ? 'flex' : 'none';
  garageScreen.style.display = which==='garage' ? 'flex' : 'none';
}

document.getElementById('btn-freeroam').addEventListener('click', enterCity);

var muteBtn = document.getElementById('mute-toggle');
function refreshMuteBtn(){ muteBtn.textContent = ssIsMuted()?'🔇 SOUND OFF':'🔊 SOUND ON'; }
muteBtn.addEventListener('click', function(){
  var m = !ssIsMuted(); ssSetMuted(m);
  if (masterGain) masterGain.gain.value = m?0:0.35;
  refreshMuteBtn();
});
refreshMuteBtn();
document.getElementById('btn-resume').addEventListener('click', resumeGame);
document.getElementById('btn-quit').addEventListener('click', goHome);
document.getElementById('btn-results-menu').addEventListener('click', goHome);
document.getElementById('btn-busted-menu').addEventListener('click', goHome);
document.getElementById('btn-results-continue').addEventListener('click', function(){ backToFreeRoam(); });
document.getElementById('btn-busted-continue').addEventListener('click', function(){ backToFreeRoam(); });
pauseBtnHud.addEventListener('click', function(){ if (gameState==='playing') pauseGame(); });
pauseBtnHud.style.display = hasTouchScreen ? 'none' : 'block';

function enterCity(){
  initAudio();
  mode = 'free';
  resetWorldEntities();
  player = new Car({ x:startPos.x, z:startPos.z, heading:Math.PI, isPlayer:true, tier:tierById(garage.selected) });
  reskinPlayerCar();
  spawnTraffic(8);
  raceTime = 0; bustMeter = 0;
  gameState='playing';
  showScreen(null); hud.style.display='block';
  setHudForMode();
  pauseBtnHud.style.display = hasTouchScreen ? 'none' : 'block';
}
function backToFreeRoam(){
  // Return to free-roam in the SAME session — the world, player position, and
  // damage all persist, only the race/chase actors and their HUD panels clear.
  racers.forEach(function(c){ scene.remove(c.mesh); }); racers=[];
  cops.forEach(function(c){ scene.remove(c.mesh); }); cops=[];
  mode = 'free'; bustMeter = 0;
  gameState = 'playing';
  resultsScreen.style.display='none'; bustedScreen.style.display='none';
  hud.style.display='block';
  setHudForMode();
}
function setHudForMode(){
  document.getElementById('lap-panel').style.display = mode==='circuit'?'block':'none';
  document.getElementById('pos-panel').style.display = mode==='circuit'?'block':'none';
  document.getElementById('timer-panel').style.display = (mode==='circuit'||mode==='copchase')?'block':'none';
  document.getElementById('heat-panel').style.display = mode==='copchase'?'block':'none';
  document.getElementById('cam-hint').textContent = mode==='circuit' ? (activeRoute?activeRoute.name+' — follow the compass':'follow the compass to the next checkpoint') : (mode==='copchase' ? 'lose the cops — avoid getting boxed in' : 'yellow gates = races · red zones = cop chase');
}
function updateHeatHud(){
  var el = document.getElementById('heat-val');
  if (el) el.textContent = '★'.repeat(heatLevel)+'☆'.repeat(HEAT_MAX-heatLevel);
}
function showTrigger(text, color){
  triggerToast.textContent = text;
  triggerToast.style.color = color; triggerToast.style.textShadow = '0 0 20px '+color;
  triggerToast.classList.add('show');
  setTimeout(function(){ triggerToast.classList.remove('show'); }, 1600);
  playUiTick(color==='#ff3355' ? 520 : 880); // lower/urgent tone for cop-red toasts, bright tone otherwise
}
function startCircuitRace(route){
  bankSkillChain();
  mode = 'circuit';
  activeRoute = route;
  checkpoints = route.checkpoints;
  spawnRacers(3);
  player.lap=0; player.nextCP=0; raceLaps=route.laps; raceTime=0;
  setHudForMode();
  showTrigger(route.name+' — GO!', '#ffcc00');
}
function startCopChase(){
  bankSkillChain();
  mode = 'copchase';
  spawnCops(2);
  bustMeter=0; raceTime=0;
  heatLevel=1; heatTimer=0;
  setHudForMode();
  showTrigger('COPS! GO GO GO', '#ff3355');
}
function checkWorldTriggers(){
  if (mode!=='free') return;
  for (var i=0;i<RACE_ROUTES.length;i++){
    var route = RACE_ROUTES[i];
    if (Math.hypot(player.x-route.gateX, player.z-route.gateZ) < 16) { startCircuitRace(route); return; }
  }
  for (var i=0;i<CHASE_ZONES.length;i++){
    var zone = CHASE_ZONES[i];
    if (Math.hypot(player.x-zone.x, player.z-zone.z) < zone.r) { startCopChase(); return; }
  }
}
function pauseGame(){ if (gameState!=='playing') return; gameState='paused'; pauseScreen.style.display='flex'; }
function resumeGame(){ if (gameState!=='paused') return; gameState='playing'; pauseScreen.style.display='none'; }
function goHome(){
  gameState='menu';
  homeScreen.style.display='flex'; hud.style.display='none'; pauseScreen.style.display='none';
  resultsScreen.style.display='none'; bustedScreen.style.display='none'; pauseBtnHud.style.display='none';
  refreshBestDisplay();
}
var RACE_PAYOUT = [700, 350, 150, 0]; // by place (1st..4th)
var CHASE_SURVIVE_TO_WIN = 45; // seconds of survival to escape the cops
var CHASE_WIN_PAYOUT = 550, CHASE_WIN_BONUS_PER_SEC = 6;

function doFinishRace(place){
  gameState='results';
  hud.style.display='none';
  var payout = RACE_PAYOUT[Math.min(place,4)-1] || 0;
  document.getElementById('results-title').textContent = place===1 ? 'YOU WIN' : place+(place===2?'nd':place===3?'rd':'th')+' PLACE';
  document.getElementById('results-stats').innerHTML =
    '<div class="stat-row">TIME <span>'+fmtTime(raceTime)+'</span></div>' +
    '<div class="stat-row">FINISH <span>'+place+' / 4</span></div>' +
    (payout>0 ? '<div class="stat-row">PAYOUT <span style="color:#4ade80;">+$'+payout.toLocaleString()+'</span></div>' : '');
  var best = loadBest();
  if (place===1 && (!best.circuit || raceTime<best.circuit)){ best.circuit=raceTime; saveBest(best); }
  if (payout>0) awardMoney(payout, place===1?'RACE WON':'RACE FINISHED');
  resultsScreen.style.display='flex';
}
function doChaseWon(){
  gameState='results';
  hud.style.display='none';
  cops.forEach(function(c){ scene.remove(c.mesh); }); cops=[];
  var payout = Math.round((CHASE_WIN_PAYOUT + raceTime*CHASE_WIN_BONUS_PER_SEC) * (1 + (heatLevel-1)*0.35));
  document.getElementById('results-title').textContent = 'COPS LOST YOU';
  document.getElementById('results-stats').innerHTML =
    '<div class="stat-row">EVADED FOR <span>'+fmtTime(raceTime)+'</span></div>' +
    '<div class="stat-row">MAX HEAT <span>'+'★'.repeat(heatLevel)+'</span></div>' +
    '<div class="stat-row">PAYOUT <span style="color:#4ade80;">+$'+payout.toLocaleString()+'</span></div>';
  var best = loadBest();
  if (!best.copchase || raceTime>best.copchase){ best.copchase=raceTime; saveBest(best); }
  awardMoney(payout, 'EVADED THE COPS');
  resultsScreen.style.display='flex';
}
function doBusted(){
  gameState='busted';
  hud.style.display='none';
  bustedFlash.style.transition='none'; bustedFlash.style.opacity='0.8';
  setTimeout(function(){ bustedFlash.style.transition='opacity .6s'; bustedFlash.style.opacity='0'; }, 30);
  document.getElementById('busted-stats').innerHTML =
    '<div class="stat-row">SURVIVED <span>'+fmtTime(raceTime)+'</span></div>';
  var best = loadBest();
  if (!best.copchase || raceTime>best.copchase){ best.copchase=raceTime; saveBest(best); }
  bustedScreen.style.display='flex';
}

// ══════════════════════════════════════════════════════════════════════════
//  HUD RENDER
// ══════════════════════════════════════════════════════════════════════════
var speedoCtx = document.getElementById('speedo-canvas').getContext('2d');
var compassCtx = document.getElementById('compass-canvas').getContext('2d');
var minimapCtx = document.getElementById('minimap-canvas').getContext('2d');

function drawSpeedo(mph){
  var c=speedoCtx, W=150,H=150,cx=75,cy=75,r=62;
  c.clearRect(0,0,W,H);
  c.lineWidth=8; c.strokeStyle='rgba(255,255,255,0.12)';
  c.beginPath(); c.arc(cx,cy,r,Math.PI*0.7,Math.PI*2.3); c.stroke();
  var pct = Math.min(1, mph/160);
  c.strokeStyle = pct>0.85?'#ff3355':'#00e5ff';
  c.beginPath(); c.arc(cx,cy,r,Math.PI*0.7,Math.PI*0.7+pct*Math.PI*1.6); c.stroke();
  document.getElementById('speed-val').textContent = Math.round(mph);
}
function drawCompass(targetAngleRel){
  var c=compassCtx, W=90,H=90,cx=45,cy=45;
  c.clearRect(0,0,W,H);
  c.strokeStyle='rgba(0,229,255,0.4)'; c.lineWidth=1.5;
  c.beginPath(); c.arc(cx,cy,38,0,Math.PI*2); c.stroke();
  if (targetAngleRel===null) return;
  c.save(); c.translate(cx,cy); c.rotate(targetAngleRel);
  c.fillStyle='#ffcc00';
  c.beginPath(); c.moveTo(0,-30); c.lineTo(-8,-14); c.lineTo(8,-14); c.closePath(); c.fill();
  c.restore();
}
function drawMinimap(){
  var c=minimapCtx, W=130,H=130, scale=W/(WORLD_R*2.1);
  c.clearRect(0,0,W,H);
  c.save(); c.translate(W/2,H/2);

  // World edge, so how close you are to the mountain boundary is visible at a glance.
  c.strokeStyle='rgba(255,255,255,0.18)'; c.lineWidth=1;
  c.beginPath(); c.arc(0,0,PLAYABLE_R*scale,0,Math.PI*2); c.stroke();

  // Race gates / chase zones -- only worth cluttering the map with while actually
  // free-roaming and looking for one; once inside a race/chase the top-bar + compass
  // already cover navigation for that activity.
  if (mode==='free'){
    c.fillStyle='#ffcc00';
    RACE_ROUTES.forEach(function(route){
      c.save(); c.translate(route.gateX*scale, route.gateZ*scale); c.rotate(Math.PI/4);
      c.fillRect(-2.5,-2.5,5,5); c.restore();
    });
    c.strokeStyle='rgba(255,34,51,0.85)'; c.lineWidth=1.5;
    CHASE_ZONES.forEach(function(zone){
      c.beginPath(); c.arc(zone.x*scale, zone.z*scale, Math.max(3,zone.r*scale), 0, Math.PI*2); c.stroke();
    });
  }

  [player].concat(mode==='circuit'?racers:[]).concat(mode==='copchase'?cops:[]).forEach(function(e){
    if (!e) return;
    if (e===player){
      // Heading-aware arrow instead of a plain dot, so which way you're facing is
      // readable without having to glance up at the 3D view.
      c.save(); c.translate(e.x*scale, e.z*scale); c.rotate(e.heading+Math.PI);
      c.fillStyle='#ff3355';
      c.beginPath(); c.moveTo(0,-5); c.lineTo(-3.5,4); c.lineTo(3.5,4); c.closePath(); c.fill();
      c.restore();
    } else {
      c.fillStyle = e.isCop ? '#3388ff' : '#ffcc33';
      c.beginPath(); c.arc(e.x*scale, e.z*scale, 2.5, 0, Math.PI*2); c.fill();
    }
  });
  c.restore();
}

// ══════════════════════════════════════════════════════════════════════════
//  MAIN LOOP
// ══════════════════════════════════════════════════════════════════════════
var clock = new THREE.Clock();
function animate(){
  requestAnimationFrame(animate);
  var dt = Math.min(0.05, clock.getDelta());
  updateDayNight(dt);

  if (gameState==='playing'){
    raceTime += dt;
    var input = readInput();
    player.nitroFuel = player.nitroFuel==null?100:player.nitroFuel;
    var nitroActive = input.nitro && player.nitroFuel>0;
    if (nitroActive) player.nitroFuel = Math.max(0,player.nitroFuel-40*player.nitroDrainMul*dt);
    else player.nitroFuel = Math.min(100, player.nitroFuel+12*dt);
    player.updatePhysics(dt, input);
    collideCarWithWorld(player, dt);
    traffic.forEach(function(t){ collideCarCar(player,t); });
    updateChassis(player, dt);
    emitSmoke(player);
    if (nitroActive && Math.abs(player.speed)>4) emitNitroFlame(player);
    updateEngineAudio(Math.min(1,Math.abs(player.speed)/player.maxSpeed), input.throttle>0);

    updateTraffic(dt);
    if (mode==='circuit'){
      updateRacers(dt);
      racers.forEach(function(r){ traffic.forEach(function(t){ collideCarCar(r,t); }); });
      var cp = checkpoints[player.nextCP];
      var d = Math.hypot(cp.x-player.x, cp.z-player.z);
      if (d<14){
        player.nextCP=(player.nextCP+1)%checkpoints.length;
        if (player.nextCP===0){
          player.lap++;
          if (player.lap>=raceLaps){
            var ahead = racers.filter(function(r){ return r.lap>player.lap || (r.lap===player.lap&&r.nextCP>0); }).length;
            doFinishRace(ahead+1);
          }
        }
      }
      document.getElementById('lap-val').textContent = Math.min(player.lap+1,raceLaps)+'/'+raceLaps;
      var place = 1 + racers.filter(function(r){ return (r.lap*checkpoints.length+r.nextCP) > (player.lap*checkpoints.length+player.nextCP); }).length;
      document.getElementById('pos-val').textContent = place+(place===1?'st':place===2?'nd':place===3?'rd':'th');
      document.getElementById('timer-val').textContent = fmtTime(raceTime);
      var tang = Math.atan2(cp.x-player.x, cp.z-player.z) - player.heading;
      drawCompass(tang);
    } else if (mode==='copchase'){
      updateCops(dt);
      // Cops previously only collided with the world and the player, so a pack of
      // cruisers would drive straight through parked-in traffic (and each other) --
      // breaking both the visuals and the "use traffic to shake pursuers" tactic that
      // the chase-hint text already promises ("avoid getting boxed in").
      cops.forEach(function(c){ traffic.forEach(function(t){ collideCarCar(c,t); }); });
      for (var ci=0;ci<cops.length;ci++) for (var cj=ci+1;cj<cops.length;cj++) collideCarCar(cops[ci],cops[cj]);
      document.getElementById('timer-val').textContent = fmtTime(raceTime);
      var nearest=null, nd=1e9;
      cops.forEach(function(c){ var d=Math.hypot(c.x-player.x,c.z-player.z); if (d<nd){nd=d;nearest=c;} });
      if (nearest) drawCompass(Math.atan2(nearest.x-player.x, nearest.z-player.z) - player.heading);
    } else {
      checkWorldTriggers();
      updateSkillChain(dt);
      drawCompass(null);
    }

    updateTriggerMarkers(raceTime);
    updateParticles(dt);
    updateDaytimeReadout();
    drawMinimap();
    drawSpeedo(Math.abs(player.speed)*2.1);
    document.getElementById('gear-ind').textContent = player.speed<-0.2?'R':(player.speed>0.2?'D':'N');
    document.getElementById('nitro-bar-fill').style.width = (player.nitroFuel)+'%';
    document.getElementById('damage-bar-fill').style.width = player.damage+'%';
    document.getElementById('wrecked-label').style.display = player.wrecked?'block':'none';

    // camera
    var fwd = player.forwardVec();
    var camDist = camMode==='chase'?9:16, camH = camMode==='chase'?3.6:6.5;
    var desired = new THREE.Vector3(player.x - fwd.x*camDist, camH, player.z - fwd.z*camDist);
    camera.position.lerp(desired, Math.min(1, 6*dt));
    var lookAt = new THREE.Vector3(player.x + fwd.x*6, 1.2, player.z + fwd.z*6);
    if (shakeAmt>0.001){
      camera.position.x += (Math.random()-0.5)*shakeAmt;
      camera.position.y += (Math.random()-0.5)*shakeAmt;
      camera.position.z += (Math.random()-0.5)*shakeAmt;
      shakeAmt *= Math.max(0, 1-6*dt);
    }
    camera.lookAt(lookAt);
  }

  if (composer) composer.render(); else renderer.render(scene,camera);
}
camera.position.set(startPos.x, 8, startPos.z+14);
camera.lookAt(startPos.x,0,startPos.z);
if (window.__RL_DEBUG) window.__RL_SCENE = { scene:scene, camera:camera, renderer:renderer, player:function(){return player;},
  setDayTime:function(v){ dayTime=v; updateDayNight(0); },
  routes:RACE_ROUTES, zones:CHASE_ZONES,
  getMode:function(){ return mode; }, getHeat:function(){ return heatLevel; },
  teleport:function(x,z){ player.x=x; player.z=z; player.speed=0; },
  tickCops:function(dt,n){ for (var i=0;i<n;i++) updateCops(dt); },
  tickSkill:function(dt,n){ for (var i=0;i<n;i++) updateSkillChain(dt); },
  getSkill:function(){ return { points:skillPoints, mult:skillMult, timer:skillTimer }; },
  getMoney:function(){ return playerMoney; },
  getAudio:function(){ return audioCtx ? { state:audioCtx.state, engineGain:engineGain.gain.value, engineFreq:engineOsc.frequency.value } : null; } };
animate();

})();
