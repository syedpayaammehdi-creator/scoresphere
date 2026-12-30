// 5v5 battlefields: alien weather, the dome shield and the land beyond it.
//
// The forecast comes from the map seed and runs on the match clock, so every pilot in
// an online match flies through the same storm at the same moment. Each storm has a
// direction it hits from: anything solid between you and it is cover. A storm works like
// this: a warning (`warn` seconds to find cover), then `dur` seconds of weather.
//
//   ion    ION SHOWER    lightning: a jolt that hurts, drains boost and breaks your lock
//   cryo   CRYO STORM    ices up the ship: slow, and it keeps cutting at the hull
//   flare  SOLAR FLARE   burns whatever the sun can see
//   fog    FOG SWEEP     a wall of fog crosses the map: no radar, no lock, no markers
//
// Works in Node too (forecast, dome, cover), so it can be tested without a browser.
(function (root) {
  'use strict';

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function smooth(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

  // elev: how high in the sky it comes from (radians). Low = long shadows behind the hills.
  var TYPES = {
    ion:   { id: 'ion',   name: 'ION SHOWER',  elev: 0.40, dur: 13, col: 0xa88bff, css: '#b79cff',
             warn: 'Ion shower coming in. Get something solid between you and it, or it\'ll fry your systems.' },
    cryo:  { id: 'cryo',  name: 'CRYO STORM',  elev: 0.29, dur: 13, col: 0xbfe9ff, css: '#a8e4ff',
             warn: 'Cryo storm inbound. It\'ll ice your engines solid. Get out of the wind.' },
    flare: { id: 'flare', name: 'SOLAR FLARE', elev: 0.29, dur: 11, col: 0xffb347, css: '#ffb347',
             warn: 'Solar flare! If you can see the sun, it can see you. Get in the shade.' },
    fog:   { id: 'fog',   name: 'FOG SWEEP',   elev: 0.18, dur: 20, col: 0x9fc9b4, css: '#9fe0c0',
             warn: 'Fog wall rolling across the map. Your sensors go blind inside it unless you\'re behind cover.' }
  };
  var WARN = 8, FOG_BAND = 230;

  function forecast(seed) {
    var rand = mulberry32((seed ^ 0x57ea7e4) >>> 0), ids = ['ion', 'cryo', 'flare', 'fog'], out = [];
    for (var i = ids.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), s = ids[i]; ids[i] = ids[j]; ids[j] = s; }
    var t = 12 + rand() * 5;
    for (var k = 0; k < 12; k++) {
      var T = TYPES[ids[k % ids.length]], a = rand() * Math.PI * 2, c = Math.cos(T.elev);
      out.push({ type: T.id, T: T, warnAt: t, at: t + WARN, end: t + WARN + T.dur,
                 from: { x: Math.cos(a) * c, y: Math.sin(T.elev), z: Math.sin(a) * c },     // towards the storm
                 go: { x: -Math.cos(a), z: -Math.sin(a) } });                                // the way it travels
      t += WARN + T.dur + 7 + rand() * 4;
    }
    return out;
  }
  // The storm that matters at time t: { s, phase: 'warn'|'on', left } or null
  function at(list, t) {
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (t >= s.warnAt && t < s.at) return { s: s, phase: 'warn', left: s.at - t };
      if (t >= s.at && t < s.end) return { s: s, phase: 'on', left: s.end - t };
    }
    return null;
  }

  // ── Dome: a superellipsoid, flatter on top than a ball so there's room to fly ──
  function dome(map) { return { R: 300, H: map.ceiling + 30, p: 2.6 }; }
  function domeF(d, x, y, z) { return Math.pow(Math.sqrt(x * x + z * z) / d.R, d.p) + (y > 0 ? Math.pow(y / d.H, d.p) : 0); }
  // Pull a point back inside, `pad` metres clear of the wall. True if it was touching.
  function domeClamp(d, pos, pad) {
    var lim = Math.pow(1 - pad / d.R, d.p), f = domeF(d, pos.x, pos.y, pos.z);
    if (f <= lim) return false;
    var k = Math.pow(lim / f, 1 / d.p);
    pos.x *= k; pos.z *= k; if (pos.y > 0) pos.y *= k;
    return true;
  }

  // The fog wall: how far its leading edge has travelled at time t
  function fogFront(s, d, t) { return -d.R + (t - s.at) / s.T.dur * (2 * d.R + FOG_BAND); }
  function inFog(s, d, x, z, t) { var q = x * s.go.x + z * s.go.z, f = fogFront(s, d, t); return q < f && q > f - FOG_BAND; }

  // Is anything solid between this point and the storm?
  function covered(s, x, y, z, solid) {
    var f = s.from;
    for (var q = 5; q < 240; q += q < 60 ? 3 : 6) if (solid(x + f.x * q, y + f.y * q, z + f.z * q)) return true;
    return false;
  }
  // Places on the map that are out of this storm, with room to fly in
  function shelters(map, d, s, solid) {
    var out = [], step = 22, R = d.R * 0.88;
    for (var x = -R; x <= R; x += step) for (var z = -R; z <= R; z += step) {
      if (x * x + z * z > R * R) continue;
      var y = Math.max(map.heightAt(x, z), map.water) + 15;
      if (solid(x, y, z) || solid(x + 7, y, z) || solid(x - 7, y, z) || solid(x, y, z + 7) || solid(x, y, z - 7)) continue;
      if (!covered(s, x, y + 7, z, solid) || !covered(s, x + 5, y, z, solid) || !covered(s, x - 5, y, z, solid)) continue;
      out.push({ x: x, y: y, z: z });
    }
    return out;
  }
  function nearest(list, x, y, z) {
    var b = null, bd = 1e18;
    for (var i = 0; i < list.length; i++) {
      var c = list[i], dx = c.x - x, dy = c.y - y, dz = c.z - z, q = dx * dx + dy * dy * 1.5 + dz * dz;
      if (q < bd) { bd = q; b = c; }
    }
    return b;
  }

  // ── Everything you see ─────────────────────────────────────────────────────
  // Returns { objects, dome, update(dt, camera, t, now, exposure), hit(pos), bolt(from, to) }
  function build(THREE, map, d, lite) {
    var rand = mulberry32((map.seed ^ 0x2f6e2b1) >>> 0), bio = map.biome, objects = [], E = map.E;
    var NOISE = 'float h21(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}' +
      'float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}';

    // The land beyond the shield: the terrain carries on into far ranges, so the view
    // through the dome never ends in a cliff.
    var RN = lite ? 14 : 22, TN = lite ? 72 : 120, vp = [], vc = [], vi = [], P = {}, k, i, j;
    for (k in bio.pal) P[k] = new THREE.Color(bio.pal[k]);
    var ph = [rand() * 6.28, rand() * 6.28, rand() * 6.28, rand() * 6.28], c = new THREE.Color();
    for (i = 0; i <= RN; i++) for (j = 0; j <= TN; j++) {
      var r = 390 + Math.pow(i / RN, 1.5) * 1000, a = j / TN * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
      var out = Math.max(Math.abs(x), Math.abs(z)) - E, hE = map.heightAt(x, z);
      var n = 0.5 + 0.5 * Math.sin(a * 5 + ph[0] + r * 0.004), m = Math.abs(Math.sin(a * 11 + ph[1] + Math.sin(r * 0.011 + ph[2]) * 1.6)), w = Math.abs(Math.sin(a * 23 + r * 0.02 + ph[3]));
      var far = map.water - 4 + (n * 70 + (1 - m) * 120 + (1 - w) * 34) * smooth(480, 950, r) * (0.7 + bio.mount * 0.4);
      var h = out < 0 ? hE - 14 : hE + (far - hE) * smooth(0, 240, out);
      vp.push(x, h, z);
      var e = (h - map.water) / 170;
      c.copy(e < 0.02 ? P.bed : P.low).lerp(P.high, Math.max(0, Math.min(1, e))); if (e > bio.snow) c.lerp(P.peak, 0.7);
      vc.push(c.r, c.g, c.b);
      if (i < RN && j < TN) { var q = i * (TN + 1) + j; vi.push(q, q + 1, q + TN + 1, q + 1, q + TN + 2, q + TN + 1); }
    }
    var fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(vp, 3)); fg.setAttribute('color', new THREE.Float32BufferAttribute(vc, 3));
    fg.setIndex(vi); fg.computeVertexNormals();
    objects.push(new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide, flatShading: true })));
    var sea = new THREE.Mesh(new THREE.RingGeometry(E - 4, 1450, 48, 1), new THREE.MeshStandardMaterial({ color: bio.liquid.color, emissive: bio.liquid.emissive, emissiveIntensity: 0.5, roughness: 0.3, metalness: 0.3 }));
    sea.rotation.x = -Math.PI / 2; sea.position.y = map.water - 0.6; objects.push(sea);

    // Worlds hanging in the sky. They follow the camera, so they stay infinitely far away
    var follow = new THREE.Group(); objects.push(follow);
    for (i = 0; i < 2; i++) {
      var ma = rand() * 6.28, me = 0.22 + rand() * 0.4, mr = i ? 45 + rand() * 30 : 120 + rand() * 80;
      var disc = new THREE.Mesh(new THREE.SphereGeometry(mr, 28, 18), new THREE.ShaderMaterial({
        uniforms: { a: { value: new THREE.Color(bio.sky[1]).lerp(new THREE.Color(i ? 0xffffff : bio.pal.peak), 0.45) }, b: { value: new THREE.Color(bio.sky[1]) },
                    l: { value: new THREE.Vector3(rand() - 0.5, 0.6, rand() - 0.5).normalize() }, s: { value: rand() * 40 } },
        vertexShader: 'varying vec3 n;varying vec3 p;void main(){n=normal;p=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: NOISE + 'uniform vec3 a;uniform vec3 b;uniform vec3 l;uniform float s;varying vec3 n;varying vec3 p;void main(){float d=smoothstep(-.15,.75,dot(normalize(n),l));' +
          'float t=vn(vec2(p.y*9.+vn(p.xz*4.+s)*1.4,s))*.5+vn(p.xy*7.+s)*.5;gl_FragColor=vec4(mix(b,a*(.62+.45*t),d*.85),1.);}',
        depthWrite: false, fog: false }));
      disc.position.set(Math.cos(ma) * Math.cos(me), Math.sin(me), Math.sin(ma) * Math.cos(me)).multiplyScalar(1350);
      disc.renderOrder = -9; follow.add(disc);
    }

    // The dome: hexes that light up near you, and ring where something hits them
    var DU = 80, DV = lite ? 20 : 30, dp = [], du = [], di = [];
    for (i = 0; i <= DV; i++) for (j = 0; j <= DU; j++) {
      var v = i / DV * Math.PI / 2, u = j / DU * Math.PI * 2, cr = Math.pow(Math.cos(v), 2 / d.p), sy = Math.pow(Math.sin(v), 2 / d.p);
      dp.push(Math.cos(u) * d.R * cr, i === 0 ? -30 : sy * d.H, Math.sin(u) * d.R * cr);
      du.push(j / DU * 150, i / DV * 34);
      if (i < DV && j < DU) { q = i * (DU + 1) + j; di.push(q, q + DU + 1, q + 1, q + 1, q + DU + 1, q + DU + 2); }
    }
    var dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(dp, 3)); dg.setAttribute('uv', new THREE.Float32BufferAttribute(du, 2)); dg.setIndex(di);
    var HITS = 6, hits = []; for (i = 0; i < HITS; i++) hits.push(new THREE.Vector4(0, -999, 0, 9));
    var dCol = new THREE.Color(0x59d2ff);
    var dMat = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, cam: { value: new THREE.Vector3() }, col: { value: dCol }, hit: { value: hits } },
      vertexShader: 'varying vec3 w;varying vec2 q;void main(){q=uv;w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}',
      fragmentShader: 'uniform float t;uniform vec3 cam;uniform vec3 col;uniform vec4 hit[' + HITS + '];varying vec3 w;varying vec2 q;' +
        'float hx(vec2 p){p=abs(p);return max(dot(p,vec2(.5,.8660254)),p.x);}' +
        'void main(){vec2 r=vec2(1.,1.7320508),h=r*.5;vec2 a=mod(q,r)-h,b=mod(q-h,r)-h;vec2 g=dot(a,a)<dot(b,b)?a:b;' +
        'float line=smoothstep(.40,.5,hx(g));float dist=distance(w,cam);float near=1.-smoothstep(25.,150.,dist);' +
        'float band=pow(.5+.5*sin(w.y*.035-t*.9),12.);float low=1.-smoothstep(0.,120.,w.y);' +
        'float al=.06+low*.06+line*(.11+near*.36)+near*.05+band*(.03+line*.10);' +
        'for(int i=0;i<' + HITS + ';i++){float s=distance(w,hit[i].xyz),ag=hit[i].w;if(ag<1.2){float ring=1.-smoothstep(0.,9.,abs(s-ag*70.));al+=(ring*.55+(1.-smoothstep(0.,26.,s))*.5)*(1.-ag/1.2)*(.35+line);}}' +
        'gl_FragColor=vec4(col*(.75+near*.35),min(.85,al));}',
      transparent: true, depthWrite: false, side: THREE.DoubleSide });
    var domeMesh = new THREE.Mesh(dg, dMat); domeMesh.renderOrder = 6; domeMesh.frustumCulled = false; objects.push(domeMesh);
    var hi = 0;

    // Rain, ice, embers: one field of streaks that wraps round the camera
    var N = lite ? 420 : 1000, sb = new Float32Array(N * 12), sc = new Float32Array(N * 12), si = [];
    for (i = 0; i < N; i++) {
      var bx = rand(), by = rand(), bz = rand(), sd = rand();
      for (j = 0; j < 4; j++) { o3(sb, i * 4 + j, bx, by, bz); o3(sc, i * 4 + j, j >> 1, (j & 1) * 2 - 1, sd); }
      si.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
    }
    function o3(A, n, a1, b1, c1) { A[n * 3] = a1; A[n * 3 + 1] = b1; A[n * 3 + 2] = c1; }
    var sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sb, 3)); sg.setAttribute('k', new THREE.BufferAttribute(sc, 3)); sg.setIndex(si);
    var sMat = new THREE.ShaderMaterial({
      uniforms: { cam: { value: new THREE.Vector3() }, vel: { value: new THREE.Vector3() }, t: { value: 0 }, len: { value: 6 }, wid: { value: 0.1 }, col: { value: new THREE.Color() }, al: { value: 0 }, box: { value: 130 } },
      vertexShader: 'attribute vec3 k;uniform vec3 cam;uniform vec3 vel;uniform float t;uniform float len;uniform float wid;uniform float box;varying float f;' +
        'void main(){vec3 v=vel*(.75+k.z*.5);vec3 p=cam+mod(position*box+v*t-cam,vec3(box))-box*.5;vec3 d=normalize(vel);vec3 e=p-cam;float ds=length(e);' +
        'p+=d*len*k.x+normalize(cross(d,e)+vec3(.0001))*wid*k.y*(.5+ds*.022);f=(1.-smoothstep(box*.3,box*.5,ds))*smoothstep(3.,12.,ds)*(1.-k.x*.75);gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}',
      fragmentShader: 'uniform vec3 col;uniform float al;varying float f;void main(){gl_FragColor=vec4(col,f*al);}',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    var rain = new THREE.Mesh(sg, sMat); rain.frustumCulled = false; rain.visible = false; rain.renderOrder = 4; objects.push(rain);
    var LOOK = { ion: [150, 15, 0.10, 0x9c7bff, 0.8], cryo: [105, 2.6, 0.17, 0xcfefff, 0.9], flare: [34, 1.3, 0.13, 0xff9a3a, 0.75], fog: [40, 1.6, 0.12, 0xa8d8c0, 0.35] };

    // The flare's sun: you can only see it when you're not in the shade
    var sun = new THREE.Mesh(new THREE.PlaneGeometry(1100, 1100), new THREE.ShaderMaterial({
      uniforms: { al: { value: 0 }, t: { value: 0 } }, vertexShader: 'varying vec2 p;void main(){p=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'uniform float al;uniform float t;varying vec2 p;void main(){float r=length(p),a=atan(p.y,p.x);float core=1.-smoothstep(.10,.125,r);' +
        'float ray=.5+.5*sin(a*9.+t*.8)*sin(a*5.-t*.5);float g=pow(max(0.,1.-r),3.)*(.7+.5*ray);gl_FragColor=vec4(mix(vec3(1.,.45,.10),vec3(1.,.86,.55),core+g*.4),(core+g)*al);}',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    sun.visible = false; sun.renderOrder = -8; objects.push(sun);

    // The fog wall: sheets of drifting fog crossing the map
    var FL = lite ? 3 : 4, curt = new THREE.Group(), cMat = [];
    for (i = 0; i < FL; i++) {
      var fm = new THREE.ShaderMaterial({
        uniforms: { al: { value: 0 }, t: { value: 0 }, s: { value: i * 7.3 }, col: { value: new THREE.Color(bio.fog).lerp(new THREE.Color(0xbfe0d0), 0.45) } },
        vertexShader: 'varying vec2 p;void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: NOISE + 'uniform float al;uniform float t;uniform float s;uniform vec3 col;varying vec2 p;void main(){vec2 q=p*vec2(11.,4.)+vec2(s+t*.12,-t*.05);' +
          'float n=vn(q)*.55+vn(q*2.3)*.3+vn(q*5.)*.15;float top=1.-smoothstep(.35,.95,p.y+n*.35-.15);float e=smoothstep(0.,.12,p.x)*(1.-smoothstep(.88,1.,p.x));gl_FragColor=vec4(col*(.75+n*.4),al*e*top*smoothstep(.15,.6,n+.2));}',
        transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
      var pl = new THREE.Mesh(new THREE.PlaneGeometry(1000, 300), fm); pl.position.set(0, 120, -i * FOG_BAND / (FL - 1)); pl.renderOrder = 5; curt.add(pl); cMat.push(fm);
    }
    curt.visible = false; objects.push(curt);

    // Lightning
    var bolts = [], BS = 12;
    for (i = 0; i < 4; i++) {
      var bg = new THREE.BufferGeometry(), bi = [];
      bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array((BS + 1) * 4 * 3), 3));
      for (j = 0; j < BS; j++) for (k = 0; k < 2; k++) { q = j * 4 + k * 2; bi.push(q, q + 1, q + 4, q + 1, q + 5, q + 4); }
      bg.setIndex(bi);
      var bm = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ color: 0xd9c8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
      bm.frustumCulled = false; bm.visible = false; bm.userData.t = 0; objects.push(bm); bolts.push(bm);
    }
    var bn = 0;
    function bolt(from, to) {
      var m = bolts[bn++ % bolts.length], A = m.geometry.attributes.position, L = from.distanceTo(to), w = 0.9;
      for (var s = 0; s <= BS; s++) {
        var u = s / BS, jg = s === 0 || s === BS ? 0 : L * 0.05;
        var px = from.x + (to.x - from.x) * u + (Math.random() - 0.5) * jg, py = from.y + (to.y - from.y) * u, pz = from.z + (to.z - from.z) * u + (Math.random() - 0.5) * jg;
        A.setXYZ(s * 4, px - w, py, pz); A.setXYZ(s * 4 + 1, px + w, py, pz); A.setXYZ(s * 4 + 2, px, py, pz - w); A.setXYZ(s * 4 + 3, px, py, pz + w);
      }
      A.needsUpdate = true; m.visible = true; m.userData.t = 0.32;
    }

    var level = 0, cur = null;
    function update(dt, camPos, t, now, expo) {
      dMat.uniforms.t.value = t; dMat.uniforms.cam.value.copy(camPos);
      for (var h = 0; h < HITS; h++) hits[h].w += dt;
      follow.position.copy(camPos);
      for (h = 0; h < bolts.length; h++) if (bolts[h].visible) { var m = bolts[h]; m.userData.t -= dt; m.material.opacity = Math.max(0, m.userData.t / 0.32) * (Math.random() < 0.25 ? 0.4 : 1); if (m.userData.t <= 0) m.visible = false; }
      // the storm builds through the warning, and dies away over a couple of seconds
      var goal = now ? (now.phase === 'on' ? 1 : 0.35 * (1 - now.left / WARN)) : 0;
      if (now) cur = now.s;
      level += (goal - level) * Math.min(1, dt * (goal > level ? 1.6 : 1.1)); if (level < 0.004) level = 0;
      var id = cur && cur.type, K = id && LOOK[id];
      rain.visible = sun.visible = false; curt.visible = false;
      if (!level || !K) return level;
      rain.visible = true;
      var U = sMat.uniforms; U.cam.value.copy(camPos); U.t.value = t; U.len.value = K[1]; U.wid.value = K[2]; U.col.value.setHex(K[3]);
      U.vel.value.set(-cur.from.x, -cur.from.y, -cur.from.z).multiplyScalar(K[0]);
      U.al.value = K[4] * level * (0.3 + 0.7 * expo);                       // it thins out when you're behind something
      if (id === 'flare') {
        sun.visible = true; sun.position.set(camPos.x + cur.from.x * 1300, camPos.y + cur.from.y * 1300, camPos.z + cur.from.z * 1300); sun.lookAt(camPos);
        sun.material.uniforms.al.value = level * (0.92 + 0.08 * Math.sin(t * 7)); sun.material.uniforms.t.value = t;
        sun.scale.setScalar(0.6 + level * 0.6);
      }
      if (id === 'fog') {
        var f = fogFront(cur, d, t);
        curt.visible = true; curt.position.set(cur.go.x * f, 0, cur.go.z * f); curt.rotation.y = Math.atan2(cur.go.x, cur.go.z);
        for (h = 0; h < cMat.length; h++) { cMat[h].uniforms.t.value = t; cMat[h].uniforms.al.value = Math.min(1, level * 2.4) * 0.8; }
      }
      return level;
    }
    return { objects: objects, dome: domeMesh, bolt: bolt, update: update, storm: function () { return cur; },
             hit: function (p) { hits[hi++ % HITS].set(p.x, p.y, p.z, 0); } };
  }

  var api = { TYPES: TYPES, WARN: WARN, FOG_BAND: FOG_BAND, forecast: forecast, at: at, dome: dome, domeF: domeF, domeClamp: domeClamp, fogFront: fogFront,
              inFog: inFog, covered: covered, shelters: shelters, nearest: nearest, build: build };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AegisWeather = api;
})(typeof window !== 'undefined' ? window : this);
