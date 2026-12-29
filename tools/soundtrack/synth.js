// Aegis Ops soundtrack generator: an original dubstep / heavy rock / chiptune composer and
// synth. Runs in a browser page (tools/make-music.js drives it headlessly) and
// renders each track with an OfflineAudioContext -- silent, faster than real
// time -- into 16-bit WAV. Nothing here ships with the game; only the encoded
// .m4a files do, so the music costs no CPU in play.
//
//   window.renderTrack(spec) -> Promise<base64 WAV>
//   spec: { kind: 'dub'|'rock'|'chip', seed, bpm, key (MIDI root), mood, intro }
'use strict';
(function () {
  var SR = 44100;

  // ── helpers ────────────────────────────────────────────────────────────────
  function rng(seed) {                         // mulberry32
    var a = seed >>> 0;
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  var MINOR = [0, 2, 3, 5, 7, 8, 10], PHRYG = [0, 1, 3, 5, 7, 8, 10], HARM = [0, 2, 3, 5, 7, 8, 11];
  function deg(scale, d) { var o = Math.floor(d / 7); return scale[((d % 7) + 7) % 7] + 12 * o; }
  function chordOf(scale, d) { return [deg(scale, d), deg(scale, d + 2), deg(scale, d + 4)]; }

  function noiseBuf(ctx) {
    var b = ctx.createBuffer(1, SR * 2, SR), d = b.getChannelData(0);
    var r = rng(99); for (var i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    return b;
  }
  function reverbIR(ctx, secs, decay) {
    var n = Math.floor(SR * secs), b = ctx.createBuffer(2, n, SR), r = rng(7);
    for (var c = 0; c < 2; c++) {
      var d = b.getChannelData(c), mean = 0, e = 0;
      for (var i = 0; i < n; i++) { d[i] = (r() * 2 - 1) * Math.pow(1 - i / n, decay); mean += d[i]; }
      mean /= n;
      for (i = 0; i < n; i++) { d[i] -= mean * Math.pow(1 - i / n, decay); e += d[i] * d[i]; }   // no DC gain: a noise IR boosts the lows otherwise
      var k = 1 / Math.sqrt(e); for (i = 0; i < n; i++) d[i] *= k;                             // unit energy
    }
    return b;
  }
  function driveCurve(k) {
    var n = 2048, c = new Float32Array(n);
    for (var i = 0; i < n; i++) { var x = i * 2 / n - 1; c[i] = (1 + k) * x / (1 + k * Math.abs(x)); }
    return c;
  }
  function pulseWave(ctx, duty) {             // NES-style pulse channel
    var N = 64, re = new Float32Array(N), im = new Float32Array(N);
    for (var n = 1; n < N; n++) im[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty);
    return ctx.createPeriodicWave(re, im);
  }

  // A small mixer: master compressor/limiter, reverb send, sidechain "pump" bus
  function makeMix(ctx) {
    var master = ctx.createGain(); master.gain.value = 0.84;
    var dcb = ctx.createBiquadFilter(); dcb.type = 'highpass'; dcb.frequency.value = 25; dcb.Q.value = 0.7;
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12; comp.knee.value = 6; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.18;
    var shelf = ctx.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = 95; shelf.gain.value = 6.5;  // weight in the low end
    var sat = ctx.createWaveShaper(); sat.curve = driveCurve(1.2);                                                      // gentle glue / density
    var lim = ctx.createDynamicsCompressor();                                                                         // brickwall: loud, never clipped
    lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.09;
    master.connect(dcb); dcb.connect(shelf); shelf.connect(sat); sat.connect(comp); comp.connect(lim); lim.connect(ctx.destination);
    var verb = ctx.createConvolver(); verb.normalize = false; verb.buffer = reverbIR(ctx, 3.2, 3);
    var verbIn = ctx.createGain(); verbIn.gain.value = 0.6;
    var vhp = ctx.createBiquadFilter(); vhp.type = 'highpass'; vhp.frequency.value = 300; verbIn.connect(vhp); vhp.connect(verb);
    var verbOut = ctx.createGain(); verbOut.gain.value = 0.62; verb.connect(verbOut); verbOut.connect(master);
    var pump = ctx.createGain(); pump.connect(master); pump.connect(verbIn);   // pads/leads: ducked by the kick, and into the reverb
    return { master: master, verbIn: verbIn, pump: pump };
  }
  function env(g, t, a, peak, hold, rel) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + a + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
  }

  // ── DUBSTEP ────────────────────────────────────────────────────────────────
  function renderDub(spec) {
    var R = rng(spec.seed), bpm = spec.bpm || 140, beat = 60 / bpm, bar = beat * 4, st16 = bar / 16;
    var mood = spec.mood || 'fight';            // menu | explore | fight | boss
    var heavy = mood === 'fight' || mood === 'boss', soft = mood === 'explore';
    var scale = mood === 'boss' ? PHRYG : MINOR, root = spec.key || 41;
    var PROGS = [[0, 5, 3, 4], [0, 5, 2, 6], [0, 3, 5, 4], [0, 6, 5, 4], [0, 5, 6, 4], [0, 0, 5, 1]];
    var prog = PROGS[Math.floor(R() * PROGS.length)];
    if (spec.style === 'space') prog = [0, 5, 2, 6];       // i - VI - III - VII: the wide, hopeful-sad space progression
    // Song form, in bars
    var form = soft
      ? [['intro', 8], ['build', 4], ['drop', 16], ['break', 8], ['build', 4], ['drop', 16], ['outro', 8]]
      : [['intro', 8], ['build', 8], ['drop', 16], ['break', 8], ['build', 8], ['drop', 16], ['outro', 4]];
    var totalBars = form.reduce(function (s, f) { return s + f[1]; }, 0);
    var dur = totalBars * bar + 4;
    var ctx = new OfflineAudioContext(2, Math.ceil(dur * SR), SR);
    var mix = makeMix(ctx), NB = noiseBuf(ctx);
    var bassBus = ctx.createGain(); bassBus.gain.value = soft ? 0.66 : mood === 'menu' ? 0.78 : 0.92; bassBus.connect(mix.master);
    // Each track's own sound: its bass voice (and a second one for drop 2) and its drum groove
    var BASS = spec.bass || 'wobble', BASS2 = spec.bass2 || BASS, GROOVE = spec.groove || 'half';
    var drumBus = ctx.createGain(); drumBus.gain.value = 0.9; drumBus.connect(mix.master);
    var DRIVE = driveCurve(soft ? 5 : mood === 'menu' ? 10 : mood === 'boss' ? 30 : 20);
    // Sub bus: every sub note through one shared saturator and low-pass, so the
    // sub has harmonics you can hear on phone speakers, not just feel
    var subBus = ctx.createGain(); subBus.gain.value = 1;
    var subSh = ctx.createWaveShaper(); subSh.curve = driveCurve(2.5);
    var subLp = ctx.createBiquadFilter(); subLp.type = 'lowpass'; subLp.frequency.value = 160; subLp.Q.value = 0.8;
    subBus.connect(subSh); subSh.connect(subLp); subLp.connect(bassBus);

    function noise(t, d, type, f, q, peak, pan, dest) {
      var s = ctx.createBufferSource(); s.buffer = NB; s.loopStart = 0; s.loop = true;
      var flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q || 0.7;
      var g = ctx.createGain(); env(g, t, 0.001, peak, 0, d);
      var p = ctx.createStereoPanner(); p.pan.value = pan || 0;
      s.connect(flt); flt.connect(g); g.connect(p); p.connect(dest || drumBus);
      s.start(t, R() * 1.5); s.stop(t + d + 0.05);
      return flt;
    }
    function kick(t, big) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(big ? 190 : 160, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.11);
      env(g, t, 0.002, big ? 1.25 : 1.0, 0.04, big ? 0.55 : 0.32);
      o.connect(g); g.connect(drumBus); o.start(t); o.stop(t + 0.7);
      noise(t, 0.012, 'highpass', 3000, 0.7, 0.35);
      // sidechain: the pads/leads duck under every kick
      mix.pump.gain.setValueAtTime(0.25, t); mix.pump.gain.linearRampToValueAtTime(1, t + 0.28);
    }
    function snare(t, v, tone) {
      v = v == null ? 1 : v;
      noise(t, 0.2, 'bandpass', tone || 1900, 0.8, 0.75 * v, 0);
      noise(t, 0.08, 'highpass', 6000, 0.7, 0.3 * v, 0);
      var o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle';
      o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(150, t + 0.08);
      env(g, t, 0.001, 0.5 * v, 0, 0.11); o.connect(g); g.connect(drumBus); o.start(t); o.stop(t + 0.2);
      var sg = ctx.createGain(); sg.gain.value = 0.25 * v; g.connect(sg); sg.connect(mix.verbIn);
    }
    function hat(t, open, v, pan) { noise(t, open ? 0.2 : 0.035, 'highpass', 7000, 0.7, (open ? 0.22 : 0.15) * (v || 1), pan); }
    function crash(t) { var f = noise(t, 2.2, 'highpass', 4500, 0.5, 0.35, 0.15); }
    function riser(t, d) {
      var s = ctx.createBufferSource(); s.buffer = NB; s.loop = true;
      var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2.5;
      f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(9000, t + d);
      var g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + d); g.gain.setValueAtTime(0.0001, t + d + 0.01);
      s.connect(f); f.connect(g); g.connect(mix.master); s.start(t); s.stop(t + d + 0.05);
      var o = ctx.createOscillator(), og = ctx.createGain(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(880, t + d);
      og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.07, t + d); og.gain.setValueAtTime(0.0001, t + d + 0.01);
      o.connect(og); og.connect(mix.verbIn); og.connect(mix.master); o.start(t); o.stop(t + d + 0.05);
    }
    function impact(t) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(28, t + 1.4);
      env(g, t, 0.003, 0.9, 0.1, 1.3); o.connect(g); g.connect(mix.master); o.start(t); o.stop(t + 1.6);
      crash(t);
    }
    function sub(t, d, m, v) {
      var o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = mtof(m);
      env(g, t, 0.01, (soft ? 0.5 : 0.64) * (v || 1), Math.max(0, d - 0.06), 0.05); o.connect(g); g.connect(subBus); o.start(t); o.stop(t + d + 0.1);
    }
    // 808 dive: a huge sub that drops two octaves into the drop
    function dive(t, d, m) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(mtof(m + 12), t); o.frequency.exponentialRampToValueAtTime(mtof(m - 12), t + d);
      env(g, t, 0.005, 0.95, Math.max(0, d - 0.15), 0.15); o.connect(g); g.connect(subBus); o.start(t); o.stop(t + d + 0.2);
    }
    // The wobble: detuned saws + a square an octave down, driven, through a
    // resonant low-pass whose cutoff an LFO swings in time with the beat
    function wobble(t, d, m, div, shape, open, vol) {
      var mixG = ctx.createGain(); mixG.gain.value = 0.35;
      [[ 'sawtooth', 0, -9], ['sawtooth', 0, 9], ['square', -12, 0]].forEach(function (v) {
        var o = ctx.createOscillator(); o.type = v[0]; o.frequency.value = mtof(m + v[1]); o.detune.value = v[2];
        o.connect(mixG); o.start(t); o.stop(t + d + 0.05);
      });
      var sh = ctx.createWaveShaper(); sh.curve = DRIVE;
      var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = soft ? 4 : 9;
      var base = (open || 1) * (soft ? 900 : 1400), depth = base * 0.9;
      f.frequency.value = base;
      var lfo = ctx.createOscillator(); lfo.type = shape || 'sine'; lfo.frequency.value = (bpm / 60) * div;
      var lg = ctx.createGain(); lg.gain.value = depth; lfo.connect(lg); lg.connect(f.frequency);
      lfo.start(t); lfo.stop(t + d + 0.05);
      var g = ctx.createGain(); env(g, t, 0.006, vol || 1.0, Math.max(0, d - 0.03), 0.025);
      mixG.connect(sh); sh.connect(f); f.connect(g); g.connect(bassBus);
    }
    // Reese: two wide-detuned saws and a sub, a slow-moving filter -- a deep, menacing growl
    function reese(t, d, m, open, vol) {
      var mg = ctx.createGain(); mg.gain.value = 0.34;
      [[0, -22], [0, 22], [-12, 0]].forEach(function (v) {
        var o = ctx.createOscillator(); o.type = v[0] ? 'square' : 'sawtooth'; o.frequency.value = mtof(m + v[0]); o.detune.value = v[1];
        o.connect(mg); o.start(t); o.stop(t + d + 0.05);
      });
      var sh = ctx.createWaveShaper(); sh.curve = DRIVE;
      var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 5;
      var base = 520 * (open || 1); f.frequency.setValueAtTime(base, t);
      var l = ctx.createOscillator(); l.frequency.value = (bpm / 60) / 4; var lg = ctx.createGain(); lg.gain.value = base * 0.7;
      l.connect(lg); lg.connect(f.frequency); l.start(t); l.stop(t + d + 0.05);
      var g = ctx.createGain(); env(g, t, 0.01, 1.15 * (vol || 1), Math.max(0, d - 0.03), 0.03);
      mg.connect(sh); sh.connect(f); f.connect(g); g.connect(bassBus);
    }
    // Growl: an FM bass whose index and vowel formant move in time -- the "talking" neuro sound
    function growl(t, d, m, div, vol) {
      var car = ctx.createOscillator(); car.type = 'sawtooth'; car.frequency.value = mtof(m);
      var car2 = ctx.createOscillator(); car2.type = 'sawtooth'; car2.frequency.value = mtof(m); car2.detune.value = 17;
      var mod = ctx.createOscillator(); mod.frequency.value = mtof(m) * 1.5;
      var mi = ctx.createGain(); mi.gain.value = mtof(m) * 2.0; mod.connect(mi); mi.connect(car.frequency); mi.connect(car2.frequency);
      var l = ctx.createOscillator(); l.type = 'triangle'; l.frequency.value = (bpm / 60) * (div || 2);
      var lg = ctx.createGain(); lg.gain.value = mtof(m) * 3.4; l.connect(lg); lg.connect(mi.gain);
      var sq = ctx.createOscillator(); sq.type = 'square'; sq.frequency.value = mtof(m - 12);
      var mg = ctx.createGain(); mg.gain.value = 0.3; car.connect(mg); car2.connect(mg); var sg = ctx.createGain(); sg.gain.value = 0.6; sq.connect(sg); sg.connect(mg);
      var sh = ctx.createWaveShaper(); sh.curve = DRIVE;
      var out = ctx.createGain(); out.gain.value = 1;
      [[480, 7], [1150, 8], [2500, 10]].forEach(function (fm, i) {
        var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = fm[1]; bp.frequency.value = fm[0];
        var fl = ctx.createGain(); fl.gain.value = fm[0] * (i === 2 ? 0.4 : 0.8); l.connect(fl); fl.connect(bp.frequency);
        var bg = ctx.createGain(); bg.gain.value = i === 2 ? 0.3 : 0.85; sh.connect(bp); bp.connect(bg); bg.connect(out);
      });
      var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 240; var lpg = ctx.createGain(); lpg.gain.value = 1.3;
      sh.connect(lp); lp.connect(lpg); lpg.connect(out);                                                   // keep the body under the vowels
      var g = ctx.createGain(); env(g, t, 0.004, 1.2 * (vol || 1), Math.max(0, d - 0.03), 0.03);
      mg.connect(sh); out.connect(g); g.connect(bassBus);
      [car, car2, mod, l, sq].forEach(function (o) { o.start(t); o.stop(t + d + 0.05); });
    }
    // Laser zap: a fast pitch dive, for the riddim / fight tracks
    function laser(t, m) {
      var o = ctx.createOscillator(); o.type = 'square';
      o.frequency.setValueAtTime(mtof(m + 31), t); o.frequency.exponentialRampToValueAtTime(mtof(m), t + 0.13);
      var sh = ctx.createWaveShaper(); sh.curve = DRIVE;
      var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3200;
      var g = ctx.createGain(); env(g, t, 0.002, 0.5, 0.08, 0.06);
      o.connect(sh); sh.connect(f); f.connect(g); g.connect(bassBus); o.start(t); o.stop(t + 0.3);
    }
    function bassVoice(kind, t, d, m, div, shape, open, layer) {
      if (layer && d >= st16 * 2) {                              // stack a second bass on the long notes
        if (kind === 'growl') reese(t, d, m, (open || 1) * 1.2, 0.4);
        else growl(t, d, m, (div || 2) * (kind === 'reese' ? 2 : 1), 0.32);
      }
      if (kind === 'reese') reese(t, d, m, open);
      else if (kind === 'growl') growl(t, d, m, div);
      else if (kind === 'laser') { wobble(t, d, m, div, 'square', open); if (d >= st16 * 2) laser(t, m); }
      else wobble(t, d, m, div, shape, open);
    }
    // "Yoi" growl: the filter sweeps up then down across one note
    function yoi(t, d, m) {
      var mixG = ctx.createGain(); mixG.gain.value = 0.35;
      [['sawtooth', 0, -12], ['sawtooth', 0, 12], ['sawtooth', 12, 0]].forEach(function (v) {
        var o = ctx.createOscillator(); o.type = v[0]; o.frequency.value = mtof(m + v[1]); o.detune.value = v[2];
        o.frequency.setValueAtTime(mtof(m + v[1]), t + d * 0.6); o.frequency.exponentialRampToValueAtTime(mtof(m + v[1] - 5), t + d);
        o.connect(mixG); o.start(t); o.stop(t + d + 0.05);
      });
      var sh = ctx.createWaveShaper(); sh.curve = DRIVE;
      var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 5;
      f.frequency.setValueAtTime(250, t); f.frequency.exponentialRampToValueAtTime(2600, t + d * 0.45); f.frequency.exponentialRampToValueAtTime(300, t + d);
      var g = ctx.createGain(); env(g, t, 0.005, 1.1, Math.max(0, d - 0.03), 0.025);
      mixG.connect(sh); sh.connect(f); f.connect(g); g.connect(bassBus);
    }
    function pad(t, d, notes, cut) {
      notes.forEach(function (m, i) {
        [-7, 7].forEach(function (dt) {
          var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = dt;
          var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut || 1100; f.Q.value = 0.6;
          var g = ctx.createGain(); env(g, t, Math.min(0.8, d * 0.3), 0.045, Math.max(0, d - 1.1), 0.9);
          var p = ctx.createStereoPanner(); p.pan.value = (i - 1) * 0.45 + dt / 30;
          o.connect(f); f.connect(g); g.connect(p); p.connect(mix.pump);
          o.start(t); o.stop(t + d + 1.1);
        });
      });
    }
    // A dark, bowed synth voice (replaces the bright supersaw hook)
    function lead(t, d, m, v) {
      var out = ctx.createGain(); env(out, t, 0.06, 0.06 * (v || 1), Math.max(0, d - 0.1), 0.5);
      var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 1.5;
      f.frequency.setValueAtTime(700, t); f.frequency.linearRampToValueAtTime(1900, t + 0.25); f.frequency.exponentialRampToValueAtTime(900, t + d + 0.4);
      var lfo = ctx.createOscillator(); lfo.frequency.value = 5.2; var lg = ctx.createGain();
      lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(mtof(m) * 0.006, t + Math.min(0.6, d));
      lfo.connect(lg); lfo.start(t); lfo.stop(t + d + 0.6);
      [-8, 8].forEach(function (dt) {
        var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = dt;
        lg.connect(o.frequency); o.connect(f); o.start(t); o.stop(t + d + 0.6);
      });
      f.connect(out); out.connect(mix.pump);
    }
    // ── the orchestral / sci-fi touches (kept small: this is still dubstep) ──
    function keys(t, m, v, pan) {             // dark felt piano: a few decaying partials
      var g = ctx.createGain(); env(g, t, 0.004, 0.1 * (v || 1), 0, 2.6);
      var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(2400, t); f.frequency.exponentialRampToValueAtTime(450, t + 1.6);
      [[1, 1], [2, 0.32], [3, 0.1], [4.03, 0.05]].forEach(function (h) {
        var o = ctx.createOscillator(); o.frequency.value = mtof(m) * h[0]; var hg = ctx.createGain(); hg.gain.value = h[1];
        o.connect(hg); hg.connect(f); o.start(t); o.stop(t + 2.8);
      });
      var p = ctx.createStereoPanner(); p.pan.value = pan || 0;
      f.connect(g); g.connect(p); p.connect(mix.master); p.connect(mix.verbIn);
    }
    function ping(t, m, pan) {                // metallic sci-fi ping: inharmonic partials
      var g = ctx.createGain(); env(g, t, 0.002, 0.035, 0, 1.8);
      [1, 2.76, 5.4, 8.93].forEach(function (r, i) {
        var o = ctx.createOscillator(); o.frequency.value = mtof(m) * r; var hg = ctx.createGain(); hg.gain.value = 1 / (i + 1.5);
        o.connect(hg); hg.connect(g); o.start(t); o.stop(t + 2);
      });
      var p = ctx.createStereoPanner(); p.pan.value = pan || 0; g.connect(p); p.connect(mix.master); p.connect(mix.verbIn);
    }
    function strings(t, d, notes, v) {        // low section strings: detuned saws, vibrato, slow bow
      notes.forEach(function (m, i) {
        var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1700; f.Q.value = 0.5;
        var g = ctx.createGain(); env(g, t, Math.min(1.2, d * 0.4), 0.028 * (v || 1), Math.max(0, d - 1.2), 1.0);
        var p = ctx.createStereoPanner(); p.pan.value = (i - (notes.length - 1) / 2) * 0.6;
        [-11, 0, 11].forEach(function (dt, j) {
          var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = dt;
          var l = ctx.createOscillator(); l.frequency.value = 4.8 + j * 0.35; var lg = ctx.createGain(); lg.gain.value = mtof(m) * 0.004;
          l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + d + 1.1);
          o.connect(f); o.start(t); o.stop(t + d + 1.1);
        });
        f.connect(g); g.connect(p); p.connect(mix.master); p.connect(mix.verbIn);
      });
    }
    function choir(t, d, notes, v) {          // "ah" voices: saws through vowel formants
      notes.forEach(function (m, i) {
        var src = ctx.createGain(); src.gain.value = 0.5;
        [-6, 6].forEach(function (dt) {
          var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = dt;
          var l = ctx.createOscillator(); l.frequency.value = 5.5; var lg = ctx.createGain(); lg.gain.value = mtof(m) * 0.005;
          l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + d + 1.3);
          o.connect(src); o.start(t); o.stop(t + d + 1.3);
        });
        var g = ctx.createGain(); env(g, t, Math.min(1.4, d * 0.45), 0.09 * (v || 1), Math.max(0, d - 1.4), 1.2);
        [[620, 6, 1], [1080, 8, 0.45], [2400, 10, 0.2]].forEach(function (fm) {
          var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = fm[0]; bp.Q.value = fm[1];
          var fg = ctx.createGain(); fg.gain.value = fm[2]; src.connect(bp); bp.connect(fg); fg.connect(g);
        });
        var p = ctx.createStereoPanner(); p.pan.value = (i - 1) * 0.5; g.connect(p); p.connect(mix.master); p.connect(mix.verbIn);
      });
    }
    var BRASS = driveCurve(5);
    function braam(t, m, d) {                 // the trailer-brass "braam": a low saw stack whose filter blooms open
      var mixG = ctx.createGain(); mixG.gain.value = 0.22;
      [[0, -8], [0, 8], [12, -5], [12, 5], [19, 0]].forEach(function (v) {
        var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m + v[0]); o.detune.value = v[1];
        o.connect(mixG); o.start(t); o.stop(t + d + 0.7);
      });
      var sh = ctx.createWaveShaper(); sh.curve = BRASS;
      var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 2;
      f.frequency.setValueAtTime(180, t); f.frequency.exponentialRampToValueAtTime(2000, t + 0.35); f.frequency.exponentialRampToValueAtTime(600, t + d);
      var g = ctx.createGain(); env(g, t, 0.07, 0.5, Math.max(0, d - 0.5), 0.55);
      mixG.connect(sh); sh.connect(f); f.connect(g); g.connect(mix.master); g.connect(mix.verbIn);
    }
    function timpani(t, v) {
      var o = ctx.createOscillator(), g = ctx.createGain(), f0 = mtof(root - 12);
      o.frequency.setValueAtTime(f0 * 1.06, t); o.frequency.exponentialRampToValueAtTime(f0, t + 0.12);
      env(g, t, 0.003, 0.75 * (v || 1), 0, 1.1); o.connect(g); g.connect(drumBus); o.start(t); o.stop(t + 1.3);
      var sg = ctx.createGain(); sg.gain.value = 0.3; g.connect(sg); sg.connect(mix.verbIn);
      noise(t, 0.06, 'lowpass', 500, 0.7, 0.35 * (v || 1));
    }
    function drone(t, d, m) {                 // a slow low drone and a wind of filtered noise
      var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 3; f.frequency.value = 450;
      var l = ctx.createOscillator(); l.frequency.value = 0.08; var lg = ctx.createGain(); lg.gain.value = 300; l.connect(lg); lg.connect(f.frequency); l.start(t); l.stop(t + d + 1);
      [[0, -6], [7, 5], [12, 0]].forEach(function (v) {
        var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m + v[0]); o.detune.value = v[1];
        o.connect(f); o.start(t); o.stop(t + d + 1);
      });
      var g = ctx.createGain(); env(g, t, d * 0.4, 0.06, d * 0.5, d * 0.1 + 0.3);
      f.connect(g); g.connect(mix.master); g.connect(mix.verbIn);
      var w = noise(t, d, 'bandpass', 500, 1.5, 0.05, 0.2, mix.master);
      w.frequency.setValueAtTime(400, t); w.frequency.exponentialRampToValueAtTime(1600, t + d * 0.6); w.frequency.exponentialRampToValueAtTime(500, t + d);
    }

    // A melody: 2-bar phrases, chord tones on strong beats, stepwise elsewhere
    var RHY = [[0, 3, 6, 8, 10, 12], [0, 4, 6, 8, 12, 14], [0, 2, 4, 7, 8, 11, 12], [0, 6, 8, 14], [0, 3, 4, 8, 11, 12, 14]];
    function phrase(chords) {
      var notes = [], d = 7 + Math.floor(R() * 3);
      for (var b = 0; b < 2; b++) {
        var rh = RHY[Math.floor(R() * RHY.length)], ch = chords[b];
        rh.forEach(function (s, i) {
          if (s % 4 === 0) { var tones = [ch, ch + 2, ch + 4, ch + 7]; d = tones[Math.floor(R() * tones.length)]; }
          else d += R() < 0.5 ? 1 : -1;
          var next = i + 1 < rh.length ? rh[i + 1] : 16;
          notes.push({ s: b * 16 + s, len: Math.min(next - s, 4), d: d });
        });
      }
      return notes;
    }
    var hook = phrase([prog[0], prog[1]]), hook2 = phrase([prog[2], prog[3]]);
    function playPhrase(t0, ph, octave, v) {           // long notes only: the strong-beat tones, held
      var strong = ph.filter(function (n) { return n.s % 4 === 0; });
      strong.forEach(function (n, i) {
        var end = i + 1 < strong.length ? strong[i + 1].s : 32;
        lead(t0 + n.s * st16, (end - n.s) * st16 * 0.95, root + 12 + octave + deg(scale, n.d), v);
      });
    }

    // Drop bass patterns: [step, length, LFO division, octave offset, shape]
    var DIVS = heavy ? [1, 2, 3, 4, 6] : [1, 2, 3];
    function makePattern() {
      var segs = [], s = 0;
      while (s < 16) {
        var len = [2, 2, 4, 4, 6, 8][Math.floor(R() * 6)]; if (s + len > 16) len = 16 - s;
        var rest = R() < (heavy ? 0.12 : 0.2) && s > 0;
        if (!rest) segs.push([s, len, DIVS[Math.floor(R() * DIVS.length)], R() < 0.25 ? 12 : R() < 0.15 ? 7 : 0,
                              R() < 0.7 ? 'sine' : R() < 0.5 ? 'square' : 'sawtooth', heavy && R() < 0.3]);
        s += len;
      }
      return segs;
    }
    var patsA = [makePattern(), makePattern(), makePattern(), makePattern()];
    var patsB = [makePattern(), makePattern(), makePattern(), makePattern()];

    // Drop grooves: 'half' (classic half-time), 'four' (a kick on every beat:
    // riddim / electro drive), 'break' (a syncopated breakbeat with ghost snares)
    function dropDrums(T, b, fill) {
      var h;
      if (GROOVE === 'four') {
        for (h = 0; h < 4; h++) kick(T + h * beat, b === 0 && h === 0);
        snare(T + 4 * st16, 0.8); snare(T + 12 * st16, 1);
        for (h = 0; h < 16; h++) if (h % 4 === 2) hat(T + h * st16, true, 0.8, 0.2); else if (h % 2 === 1) hat(T + h * st16, false, 0.5, -0.2);
      } else if (GROOVE === 'break') {
        kick(T, b === 0); kick(T + 10 * st16, false); if (b % 2) kick(T + 3 * st16, false);
        snare(T + 4 * st16, 1); snare(T + 12 * st16, 1);
        [7, 9, 14].forEach(function (g) { if (R() < 0.7) snare(T + g * st16, 0.28); });
        for (h = 0; h < 16; h++) hat(T + h * st16, h === 6 && R() < 0.5, h % 2 ? 0.45 : 0.8, ((h * 7) % 5 - 2) * 0.15);
      } else {
        kick(T, b === 0);
        if (R() < 0.6) kick(T + (R() < 0.5 ? 10 : 7) * st16, false);
        snare(T + 8 * st16, 1);
        for (h = 0; h < 16; h++) if (h % 2 === 0 || (heavy && R() < 0.35)) hat(T + h * st16, h === 14 && R() < 0.4, h % 4 === 0 ? 0.9 : 0.55, ((h * 7) % 5 - 2) * 0.15);
      }
    }
    // The track's theme (its hook) also opens it, so every song is recognisably itself
    function themeKeys(T, b) {
      var ph = (b >> 1) % 2 ? hook2 : hook, half2 = b % 2;
      ph.forEach(function (n) { if (n.s % 2 === 0 && (n.s >> 4) === half2) keys(T + (n.s - half2 * 16) * st16, root + 12 + deg(scale, n.d), 0.8, n.s % 4 ? 0.3 : -0.2); });
    }
    function themePings(T, b) {
      var ph = (b >> 1) % 2 ? hook2 : hook, half2 = b % 2;
      ph.forEach(function (n) { if (n.s % 4 === 0 && (n.s >> 4) === half2) ping(T + (n.s - half2 * 16) * st16, root + 24 + deg(scale, n.d), (n.s % 8 ? 0.5 : -0.5)); });
    }
    // ── the openings: every track starts its own way ──
    var INTRO = spec.intro || 'piano';
    function introBar(T, b, n, chord, rootM) {
      var half = b >= n / 2, late = b >= n - 2, q;
      if (INTRO === 'piano') {                 // a lone low piano, then strings and sub creep in
        var arp = [chord[0] - 12, chord[2] - 12, chord[1], chord[2] - 12];
        if (b < 2) for (q = 0; q < 4; q++) keys(T + q * beat, arp[q], q === 0 ? 1 : 0.65, q % 2 ? 0.25 : -0.25);
        else { keys(T, chord[0] - 24, 0.9, 0); themeKeys(T, b - 2); pad(T, bar, chord, 450 + 600 * b / n); }
        if (half) { sub(T, bar * 0.98, rootM - 12, 0.5); strings(T, bar, [chord[0] - 24, chord[2] - 24], 0.9); }
        if (b % 4 === 3) ping(T + 12 * st16, chord[2] + 12, 0.5);
        if (b >= n - 4 && b % 2 === 0) kick(T, false);
        if (late) snare(T + 8 * st16, 0.6);
      } else if (INTRO === 'drone') {          // a drone, wind and sci-fi pings; a muffled wobble wakes up
        if (b === 0) drone(T, n * bar, rootM - 12);
        if (b < 2) { for (q = 0; q < 4; q++) if (R() < 0.55) ping(T + q * beat + (R() < 0.5 ? 2 * st16 : 0), chord[Math.floor(R() * 3)] + 12, R() * 1.4 - 0.7); }
        else themePings(T, b - 2);
        if (half) { wobble(T, bar * 0.98, rootM, b % 2 ? 2 : 1, 'sine', 0.3 + 0.25 * (b - n / 2) / (n / 2), 0.5); sub(T, bar * 0.98, rootM - 12, 0.25); }
        if (half) for (q = 0; q < 8; q++) hat(T + q * 2 * st16, false, q % 2 ? 0.4 : 0.6, q % 2 ? 0.3 : -0.3);
        if (b % 2 === 0) kick(T, false);
        if (late) snare(T + 8 * st16, 0.7);
      } else if (INTRO === 'cold') {           // cold open: straight in with a hit, half-time drums under a filtered wobble
        if (b === 0) { impact(T); braam(T, rootM - 12, bar * 1.2); yoi(T + beat * 2, beat * 2, rootM); }
        else {
          wobble(T, bar * 0.98, rootM, [1, 2, 1, 4][b % 4], 'sine', 0.35 + 0.45 * b / n);
          sub(T, bar * 0.98, rootM - 12, 0.7);
          kick(T, false); if (b % 2) kick(T + 10 * st16, false);
          snare(T + 8 * st16, 0.85);
          for (q = 0; q < 8; q++) hat(T + q * 2 * st16, false, q % 2 ? 0.5 : 0.8, q % 2 ? 0.3 : -0.3);
        }
      } else if (INTRO === 'choir') {          // a low choir and timpani; the brass answers halfway
        choir(T, bar, [chord[0] - 12, chord[1] - 12, chord[2] - 12], 0.4 + 0.6 * b / n);
        if (b % 2 === 0) timpani(T, 0.75);
        if (late) for (q = 0; q < 8; q++) timpani(T + 8 * st16 + q * st16, 0.25 + 0.06 * q);
        if (b === n / 2) braam(T, rootM - 12, bar * 1.6);
        if (half && b % 2 === 0) playPhrase(T, b % 4 === 0 ? hook : hook2, 0, 0.7);
        sub(T, bar * 0.98, rootM - 12, 0.3 + 0.3 * b / n);
        if (half) kick(T, false);
      }
    }

    // ── SPACE style: melodic, atmospheric dubstep. Supersaw chords breathing with
    // the kick, a singing lead with glide and echo, plucked arps in a ping-pong
    // delay, a smooth reese and a deep sub. No growls.
    if (spec.style === 'space') return renderSpace();
    function renderSpace() {
      var dly = ctx.createGain(); dly.gain.value = 1;
      var dl = ctx.createDelay(1), dr = ctx.createDelay(1); dl.delayTime.value = beat * 0.75; dr.delayTime.value = beat * 1.5;
      var fb = ctx.createGain(); fb.gain.value = 0.38;
      var dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 3800;
      var pl = ctx.createStereoPanner(); pl.pan.value = -0.7; var pr = ctx.createStereoPanner(); pr.pan.value = 0.7;
      dly.connect(dlp); dlp.connect(dl); dl.connect(pl); dl.connect(dr); dr.connect(pr); dr.connect(fb); fb.connect(dlp);
      var dOut = ctx.createGain(); dOut.gain.value = 0.55; pl.connect(dOut); pr.connect(dOut); dOut.connect(mix.pump);
      function supersaw(t, d, notes, v, cut, att) {
        notes.forEach(function (m, i) {
          var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.7; f.frequency.value = cut || 2600;
          var g = ctx.createGain(); env(g, t, att || 0.02, 0.022 * (v || 1), Math.max(0, d - (att || 0.02) - 0.2), 0.6);
          var p = ctx.createStereoPanner(); p.pan.value = (i - (notes.length - 1) / 2) * 0.35;
          [-26, -11, 0, 11, 26].forEach(function (dt, j) {
            var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = dt + (j % 2 ? 3 : -3);
            o.connect(f); o.start(t); o.stop(t + d + 0.7);
          });
          f.connect(g); g.connect(p); p.connect(mix.pump);
        });
      }
      function sLead(t, d, m, v, from, oct) {
        var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 1.2;
        f.frequency.setValueAtTime(1800, t); f.frequency.linearRampToValueAtTime(4200, t + 0.08); f.frequency.exponentialRampToValueAtTime(2400, t + Math.max(0.1, d));
        var g = ctx.createGain(); env(g, t, 0.012, 0.055 * (v || 1), Math.max(0, d - 0.06), 0.35);
        var lfo = ctx.createOscillator(); lfo.frequency.value = 5.6; var lg = ctx.createGain();
        lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(d > beat ? mtof(m) * 0.008 : 0, t + Math.min(0.5, d));
        lfo.connect(lg); lfo.start(t); lfo.stop(t + d + 0.5);
        [[0, -10, 'sawtooth'], [0, 10, 'sawtooth'], [12, 0, 'square']].forEach(function (vv) {
          var o = ctx.createOscillator(); o.type = vv[2]; o.detune.value = vv[1];
          var f0 = mtof((from != null ? from : m) + vv[0]); o.frequency.setValueAtTime(f0, t);
          if (from != null && from !== m) o.frequency.exponentialRampToValueAtTime(mtof(m + vv[0]), t + 0.07);
          lg.connect(o.frequency);
          var og = ctx.createGain(); og.gain.value = vv[0] ? 0.25 : 1; o.connect(og); og.connect(f);
          o.start(t); o.stop(t + d + 0.5);
        });
        f.connect(g); g.connect(mix.pump); var sg = ctx.createGain(); sg.gain.value = 0.45; g.connect(sg); sg.connect(dly);
      }
      function pluck(t, m, v, pan) {
        var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m);
        var o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = mtof(m); o2.detune.value = 7;
        var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 3;
        f.frequency.setValueAtTime(5200, t); f.frequency.exponentialRampToValueAtTime(500, t + 0.22);
        var g = ctx.createGain(); env(g, t, 0.002, 0.05 * (v || 1), 0, 0.3);
        var p = ctx.createStereoPanner(); p.pan.value = pan || 0;
        o.connect(f); o2.connect(f); f.connect(g); g.connect(p); p.connect(mix.pump); p.connect(dly);
        o.start(t); o.stop(t + 0.4); o2.start(t); o2.stop(t + 0.4);
      }
      function melody(T, ph, oct, v) {            // the hook, every note, gliding between them
        var prev = null;
        ph.forEach(function (n) { var m = root + 24 + oct + deg(scale, n.d); sLead(T + n.s * st16, n.len * st16 * 0.92, m, v, prev); prev = m; });
      }
      function arp(T, chord, rate, v, open) {      // up-down arpeggio over the chord, two octaves
        var seq = [chord[0], chord[1], chord[2], chord[0] + 12, chord[2], chord[1]];
        var n = rate || 8;
        for (var q = 0; q < n; q++) pluck(T + q * bar / n, seq[q % seq.length] + 12, (q % 4 === 0 ? 1 : 0.7) * (v || 1) * (open || 1), q % 2 ? 0.45 : -0.45);
      }
      var t = 0.2, dropN = 0, ph2;
      form.forEach(function (sec) {
        var name = sec[0], n = sec[1];
        for (var b = 0; b < n; b++) {
          var ch = prog[b % 4], rootM = root + deg(scale, ch), chord = chordOf(scale, ch).map(function (x) { return root + 24 + x; });
          var T = t + b * bar, last = b === n - 1, ph = (b >> 1) % 2 ? hook2 : hook, phStart = b % 2 === 0;
          if (name === 'intro') {
            supersaw(T, bar, chord, 0.55 + 0.45 * b / n, 500 + 1400 * b / n, 0.9);
            if (b >= 2) arp(T, chord, 8, 0.45 + 0.5 * b / n);
            if (b >= 4 && phStart) ph.forEach(function (nn) { if (nn.s % 2 === 0) keys(T + nn.s * st16, root + 12 + deg(scale, nn.d), 0.7, nn.s % 4 ? 0.3 : -0.3); });
            if (b >= n / 2) { sub(T, bar * 0.98, rootM - 12, 0.12 + 0.2 * (b - n / 2) / (n / 2)); choir(T, bar, [chord[0] - 12, chord[2] - 12], 0.3); }
            if (b === n - 1) riser(T, bar);
          } else if (name === 'build') {
            var pr = b / n;
            supersaw(T, bar, chord, 0.8, 900 + 2600 * pr, 0.05);
            arp(T, chord, pr < 0.5 ? 8 : 16, 0.8, 1);
            if (phStart) melody(T, ph, 0, 0.55 + 0.35 * pr);
            var rate = pr < 0.5 ? 4 : pr < 0.75 ? 8 : 16; if (last) rate = 32;
            for (var k = 0; k < rate; k++) { var tt = T + k * bar / rate; if (last && tt > T + bar * 0.875) break; snare(tt, 0.3 + 0.55 * (b + k / rate) / n, 1800 + 2600 * (b + k / rate) / n); }
            if (pr >= 0.5) for (var kb = 0; kb < 4; kb++) if (!(last && kb === 3)) kick(T + kb * beat, false);
            if (b === 0) riser(T, n * bar - beat);
            sub(T, bar * 0.98, rootM - 12, 0.45);
            if (b >= n - 2) choir(T, bar, [chord[0], chord[2]], 0.45);
          } else if (name === 'drop') {
            if (b === 0) { impact(T); dive(T, bar * 0.9, rootM); }
            supersaw(T, bar, chord.concat([chord[0] + 12]), 1.05, 3400, 0.01);
            supersaw(T, bar, [chord[0] - 12], 0.8, 1400, 0.01);
            if (phStart) melody(T, ph, dropN ? 12 : 0, dropN ? 0.85 : 1);
            if (dropN && phStart) ph.forEach(function (nn) { if (nn.s % 4 === 0) pluck(T + nn.s * st16, root + 24 + deg(scale, nn.d), 0.9, 0); });
            arp(T, chord, 16, 0.5, 1);
            // smooth reese: long notes on the root, a fifth lift on the 4th bar; a soft wobble fill now and then
            if (b % 4 === 3) { reese(T, bar * 0.5, rootM, 1.1, 0.6); wobble(T + bar * 0.5, bar * 0.48, rootM + (b % 8 === 7 ? 7 : 0), 3, 'sine', 0.75, 0.55); }
            else reese(T, bar * 0.97, rootM, 0.9, 0.62);
            sub(T, bar * 0.97, rootM - 12, 1.1);
            kick(T, b % 8 === 0); kick(T + 10 * st16, false); if (b % 2) kick(T + 7 * st16, false);
            snare(T + 8 * st16, 1.05);
            for (var h = 0; h < 16; h++) if (h % 2 === 0 || h === 15) hat(T + h * st16, h === 6 || h === 14, h % 4 === 0 ? 0.8 : 0.5, ((h * 7) % 5 - 2) * 0.15);
            if (b % 4 === 3) { snare(T + 13 * st16, 0.45); snare(T + 14 * st16, 0.6); snare(T + 15 * st16, 0.8); }
            if (b % 8 === 0) crash(T);
            if (b % 8 === 4) strings(T, bar * 4, [chord[0] - 12, chord[2] - 12], 0.7);
            if (last) dropN++;
          } else {                                    // break / outro
            var fade = name === 'outro' ? 1 - b / n : 1;
            supersaw(T, bar, chord, 0.6 * fade, 800, 0.8);
            var ap = [chord[0] - 12, chord[2] - 12, chord[1], chord[2] - 12];
            for (var s2 = 0; s2 < 4; s2++) keys(T + s2 * beat, ap[s2], (s2 === 0 ? 0.9 : 0.55) * fade, s2 % 2 ? 0.25 : -0.25);
            if (name === 'break') {
              strings(T, bar, [chord[0] - 24, chord[2] - 24], 0.8);
              if (phStart) ph.forEach(function (nn) { keys(T + nn.s * st16, root + 24 + deg(scale, nn.d), 0.75, 0); });
              if (b >= n / 2) { arp(T, chord, 8, 0.5); choir(T, bar, [chord[0] - 12, chord[2] - 12], 0.4); }
              if (b % 4 === 0) kick(T, false);
            } else arp(T, chord, 8, 0.5 * fade);
            sub(T, bar * 0.98, rootM - 12, name === 'outro' ? 0.45 * fade : 0.6);
          }
        }
        t += n * bar;
      });
      return ctx.startRendering();
    }

    // ── arrangement ──
    var t = 0.2, dropN = 0;
    form.forEach(function (sec) {
      var name = sec[0], n = sec[1];
      for (var b = 0; b < n; b++) {
        var ch = prog[b % 4], rootM = root + deg(scale, ch), chord = chordOf(scale, ch).map(function (x) { return root + 24 + x; });
        var T = t + b * bar, last = b === n - 1, s;
        if (name === 'intro') introBar(T, b, n, chord, rootM);
        else if (name === 'break' || name === 'outro') {
          var fade = name === 'outro' ? 1 - b / n : 1;
          pad(T, bar, chord, name === 'outro' ? 700 : 1000);
          var arp = [chord[0] - 12, chord[2] - 12, chord[1], chord[2] - 12];
          for (s = 0; s < 4; s++) keys(T + s * beat, arp[s], (s === 0 ? 0.9 : 0.55) * fade, s % 2 ? 0.25 : -0.25);
          if (name === 'break') {
            strings(T, bar, [chord[0] - 24, chord[2] - 24], 0.8);
            if (b >= n / 2) choir(T, bar, [chord[0] - 12, chord[2] - 12], 0.35);
            if (b % 2 === 0) playPhrase(T, b % 4 === 0 ? hook : hook2, 0, 0.9);
            if (b >= 4) { for (var hs = 0; hs < 8; hs++) hat(T + hs * 2 * st16, false, hs % 2 ? 0.45 : 0.7, hs % 2 ? 0.3 : -0.3); snare(T + 8 * st16, 0.6); }
            if (b % 4 === 0) kick(T, false);
            if (b % 4 === 2) ping(T + 4 * st16, chord[1] + 12, -0.5);
          }
          sub(T, bar * 0.98, rootM - 12, name === 'outro' ? 0.4 * fade : 0.55);
        } else if (name === 'build') {
          var prog01 = b / n;
          pad(T, bar, chord, 600 + 2400 * prog01);
          var rate = prog01 < 0.5 ? 4 : prog01 < 0.75 ? 8 : 16;
          if (last) rate = 32;
          for (var k = 0; k < rate; k++) {
            var tt = T + k * bar / rate;
            if (last && tt > T + bar * 0.875) break;          // a beat of silence before the drop
            snare(tt, 0.35 + 0.6 * (b + k / rate) / n, 1500 + 3000 * (b + k / rate) / n);
          }
          timpani(T, 0.5 + 0.4 * prog01);
          if (prog01 >= 0.5) for (var kb = 0; kb < 4; kb++) if (!(last && kb === 3)) kick(T + kb * beat, false);
          if (b === 0) riser(T, n * bar - beat);
          if (b % 2 === 0) playPhrase(T, hook, 0, 0.6 + 0.4 * prog01);
        } else if (name === 'drop') {
          if (b === 0) { impact(T); braam(T, rootM - 12, bar * 0.9); dive(T, bar * 0.9, rootM); }
          if (b === 8) dive(T, bar * 0.5, rootM);
          if (b === 8) braam(T, rootM - 12, bar * 0.6);
          var pats = dropN === 0 ? patsA : patsB, pat = pats[b % 4];
          var fill = b % 4 === 3;
          pat.forEach(function (sg) {
            var st = T + sg[0] * st16, d = sg[1] * st16;
            if (fill && sg[0] >= 12) { yoi(st, d, rootM + sg[3]); return; }
            if (sg[5]) yoi(st, d, rootM + sg[3]);
            else bassVoice(dropN ? BASS2 : BASS, st, d, rootM + sg[3], sg[2], sg[4], dropN ? 1.25 : 1, heavy && dropN > 0);
            sub(st, d, rootM - 12);
          });
          dropDrums(T, b, fill);
          if (fill) { snare(T + 13 * st16, 0.5); snare(T + 14 * st16, 0.7); snare(T + 15 * st16, 0.9); }
          if (b % 8 === 0) crash(T);
          if (soft || mood === 'menu') pad(T, bar, chord, 700);
          if (b % 4 === 0 && !heavy) strings(T, bar * 4, [chord[0] - 12], 0.7);
          if (last) dropN++;
        }
      }
      t += n * bar;
    });
    return ctx.startRendering();
  }

  // ── HEAVY ROCK (gothic metal: guitars, organ) ─────────────────────────────
  function renderRock(spec) {
    var R = rng(spec.seed), bpm = spec.bpm || 168, beat = 60 / bpm, bar = beat * 4, st16 = bar / 16;
    var root = spec.key || 40, scale = HARM, INTRO = spec.intro || 'riff', mood = spec.mood || 'fight';
    var FEEL = spec.feel || 'gothic';          // gothic | thrash (gallops, double kick) | doom (slow, crushing, half-time)
    var doom = FEEL === 'doom', thrash = FEEL === 'thrash';
    var boss = mood === 'boss', calm = mood === 'menu';
    var PROGS = [[0, 5, 3, 4], [0, 6, 5, 4], [0, 3, 5, 4], [0, 5, 6, 4], [0, 3, 6, 4]];
    var prog = PROGS[Math.floor(R() * PROGS.length)], progC = PROGS[Math.floor(R() * PROGS.length)];
    var form = [['intro', 8], ['riff', 8], ['verse', 8], ['chorus', 8], ['riff', 4], ['break', 8], ['solo', 8], ['chorus', 8], ['outro', 2]];
    var totalBars = form.reduce(function (a, f) { return a + f[1]; }, 0);
    var ctx = new OfflineAudioContext(2, Math.ceil((totalBars * bar + 5) * SR), SR);
    var mix = makeMix(ctx), NB = noiseBuf(ctx);
    var gtrBus = ctx.createGain(); gtrBus.gain.value = 0.5; gtrBus.connect(mix.master);
    var gv = ctx.createGain(); gv.gain.value = 0.12; gtrBus.connect(gv); gv.connect(mix.verbIn);
    var bassBus = ctx.createGain(); bassBus.gain.value = doom ? 0.66 : 0.56; bassBus.connect(mix.master);
    var drumBus = ctx.createGain(); drumBus.gain.value = 0.7; drumBus.connect(mix.master);
    var dv = ctx.createGain(); dv.gain.value = 0.18; drumBus.connect(dv); dv.connect(mix.verbIn);
    var dly = ctx.createDelay(1); dly.delayTime.value = beat * 0.75;
    var dfb = ctx.createGain(); dfb.gain.value = 0.28; dly.connect(dfb); dfb.connect(dly); dfb.connect(mix.master);
    var GD = driveCurve(110), LD = driveCurve(35), BD = driveCurve(9);

    function noise(t, d, type, f, q, peak, pan, dest) {
      var s = ctx.createBufferSource(); s.buffer = NB; s.loop = true;
      var flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q || 0.7;
      var g = ctx.createGain(); env(g, t, 0.001, peak, 0, d);
      var p = ctx.createStereoPanner(); p.pan.value = pan || 0;
      s.connect(flt); flt.connect(g); g.connect(p); p.connect(dest || drumBus);
      s.start(t, R() * 1.5); s.stop(t + d + 0.05);
      return flt;
    }
    // Rhythm guitar, double-tracked: notes play into shared "amps" (one per side
    // and per pick style) -- saws -> drive -> cab-ish filtering. Sharing the amp
    // is how a real rig works and keeps the render fast.
    var AMPS = {};
    function amp(pan, mute) {
      var k = pan + (mute ? 'm' : 'o'); if (AMPS[k]) return AMPS[k];
      var inp = ctx.createGain(); inp.gain.value = 1;
      var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 110;
      var sh = ctx.createWaveShaper(); sh.curve = GD;
      var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = mute ? 950 : 4400; lp.Q.value = 0.9;
      var pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 750; pk.Q.value = 1; pk.gain.value = -5;
      var out = ctx.createGain(); out.gain.value = mute ? 0.75 : 1;
      var p = ctx.createStereoPanner(); p.pan.value = pan;
      inp.connect(hp); hp.connect(sh); sh.connect(lp); lp.connect(pk); pk.connect(out); out.connect(p); p.connect(gtrBus);
      return (AMPS[k] = inp);
    }
    function gtr(t, d, m, mute, power, sides) {
      (sides || [-0.8, 0.8]).forEach(function (pan, side) {
        var g = ctx.createGain(); env(g, t, 0.003, 0.3, Math.max(0, d - (mute ? 0.02 : 0.08)), mute ? 0.03 : 0.1);
        (power ? [0, 7, 12] : [0]).forEach(function (iv) {
          var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m + iv); o.detune.value = (side ? 5 : -5) + R() * 4 - 2;
          o.connect(g); o.start(t); o.stop(t + d + 0.15);
        });
        g.connect(amp(pan, mute));
      });
    }
    function bassG(t, d, m) {
      var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m);
      var o2 = ctx.createOscillator(); o2.frequency.value = mtof(m);
      var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 800; lp.Q.value = 1;
      var sh = ctx.createWaveShaper(); sh.curve = BD;
      var g = ctx.createGain(); env(g, t, 0.003, 0.5, Math.max(0, d - 0.04), 0.04);
      o.connect(lp); o2.connect(lp); lp.connect(sh); sh.connect(g); g.connect(bassBus);
      o.start(t); o.stop(t + d + 0.1); o2.start(t); o2.stop(t + d + 0.1);
      var su = ctx.createOscillator(); su.frequency.value = mtof(m - 12);               // sub: the floor under the riff
      var sgn = ctx.createGain(); env(sgn, t, 0.005, 0.62, Math.max(0, d - 0.05), 0.05);
      su.connect(sgn); sgn.connect(bassBus); su.start(t); su.stop(t + d + 0.1);
    }
    // Lead guitar: driven saws, slides into notes, vibrato on long notes, echo
    function leadG(t, d, m, from, v, bend) {
      var mg = ctx.createGain(); mg.gain.value = 0.4;
      var f0 = mtof(m), lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 5.6;
      lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(d > beat ? f0 * 0.018 : 0, t + Math.max(0.05, d * 0.6));
      lfo.connect(lg); lfo.start(t); lfo.stop(t + d + 0.3);
      [-6, 6].forEach(function (dt) {
        var o = ctx.createOscillator(); o.type = 'sawtooth'; o.detune.value = dt;
        if (from != null && Math.abs(from - m) <= 5) { o.frequency.setValueAtTime(mtof(from), t); o.frequency.exponentialRampToValueAtTime(f0, t + 0.05); }
        else if (bend) { o.frequency.setValueAtTime(mtof(m - 2), t); o.frequency.exponentialRampToValueAtTime(f0, t + 0.22); }
        else o.frequency.setValueAtTime(f0, t);
        lg.connect(o.frequency); o.connect(mg); o.start(t); o.stop(t + d + 0.3);
      });
      var g = ctx.createGain(); env(g, t, 0.006, 0.5 * (v || 1), Math.max(0, d - 0.05), 0.12);
      mg.connect(g); g.connect(leadAmp());
    }
    var LEAD = null;
    function leadAmp() {
      if (LEAD) return LEAD;
      LEAD = ctx.createGain();
      var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 220;
      var sh = ctx.createWaveShaper(); sh.curve = LD;
      var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3600; lp.Q.value = 1.2;
      var o = ctx.createGain(); o.gain.value = 0.55;
      var p = ctx.createStereoPanner(); p.pan.value = 0.12;
      LEAD.connect(hp); hp.connect(sh); sh.connect(lp); lp.connect(o); o.connect(p); p.connect(gtrBus); p.connect(dly); p.connect(mix.verbIn);
      return LEAD;
    }
    // Gothic pipe-ish organ: drawbar partials with a slow rotary wobble
    function organ(t, d, notes, v) {
      var g = ctx.createGain(); env(g, t, 0.04, 0.05 * (v || 1), Math.max(0, d - 0.12), 0.35);
      var l = ctx.createOscillator(); l.frequency.value = 6.2; var lg = ctx.createGain(); lg.gain.value = 7; l.connect(lg); l.start(t); l.stop(t + d + 0.5);
      notes.forEach(function (m) {
        [[0.5, 0.6], [1, 1], [2, 0.6], [3, 0.3], [4, 0.25], [8, 0.08]].forEach(function (h) {
          var o = ctx.createOscillator(); o.frequency.value = mtof(m) * h[0]; lg.connect(o.detune);
          var hg = ctx.createGain(); hg.gain.value = h[1]; o.connect(hg); hg.connect(g); o.start(t); o.stop(t + d + 0.5);
        });
      });
      g.connect(mix.master); var sg = ctx.createGain(); sg.gain.value = 1.4; g.connect(sg); sg.connect(mix.verbIn);
    }
    // Drums
    function kick(t, v) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.07);
      env(g, t, 0.001, 1.15 * (v || 1), 0.03, doom ? 0.38 : 0.26); o.connect(g); g.connect(drumBus); o.start(t); o.stop(t + 0.5);
      noise(t, 0.01, 'highpass', 2500, 0.7, 0.35 * (v || 1));
    }
    function snare(t, v) {
      v = v == null ? 1 : v;
      noise(t, 0.2, 'bandpass', 1800, 0.9, 0.75 * v);
      noise(t, 0.12, 'highpass', 5000, 0.7, 0.28 * v);
      var o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle';
      o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(170, t + 0.1);
      env(g, t, 0.001, 0.55 * v, 0, 0.12); o.connect(g); g.connect(drumBus); o.start(t); o.stop(t + 0.2);
      var sg = ctx.createGain(); sg.gain.value = 0.5; g.connect(sg); sg.connect(mix.verbIn);
    }
    function hat(t, open, v) { noise(t, open ? 0.22 : 0.03, 'highpass', 8000, 0.7, (open ? 0.2 : 0.14) * (v || 1), 0.25); }
    var RIDE_R = [2, 3, 4.16, 5.43, 6.79, 8.21];
    function ride(t, v) {
      var g = ctx.createGain(); env(g, t, 0.001, 0.05 * (v || 1), 0, 0.7);
      var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 6500;
      RIDE_R.forEach(function (r) { var o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 330 * r; o.connect(hp); o.start(t); o.stop(t + 0.8); });
      var p = ctx.createStereoPanner(); p.pan.value = -0.3; hp.connect(g); g.connect(p); p.connect(drumBus);
    }
    function crash(t, pan) { noise(t, 2.2, 'highpass', 4000, 0.5, 0.42, pan == null ? 0.35 : pan); }
    function tom(t, m, v) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(mtof(m) * 1.5, t); o.frequency.exponentialRampToValueAtTime(mtof(m), t + 0.12);
      env(g, t, 0.002, 0.8 * (v || 1), 0.05, 0.38); o.connect(g); g.connect(drumBus); o.start(t); o.stop(t + 0.6);
      noise(t, 0.05, 'bandpass', 900, 0.8, 0.2 * (v || 1));
    }
    function fill(T, from) {                   // a tom roll down the kit into the next section
      var toms = [52, 48, 45, 41];
      for (var s = from; s < 16; s++) { if (s % 2 === 0 || R() < 0.5) tom(T + s * st16, toms[Math.min(3, ((s - from) / ((16 - from) / 4)) | 0)], 0.6 + 0.4 * (s - from) / (16 - from)); }
      snare(T + 15 * st16, 0.9);
    }

    // Riffs: 16 steps of [type, scale offset]; c = power chord, m = palm-muted, n = single note, - = rest
    function makeRiff(gallop) {
      var r = [], s;
      if (doom) {                              // doom: a few huge chords left to ring, a chug or two between
        for (s = 0; s < 16; s++) r.push(['-', 0]);
        r[0] = ['c', 0]; r[6] = ['c', [1, 3, 6][Math.floor(R() * 3)]]; r[10] = R() < 0.5 ? ['m', 0] : ['-', 0]; r[11] = ['m', 0]; r[12] = ['c', [0, 4, 1][Math.floor(R() * 3)]];
        return r;
      }
      for (s = 0; s < 16; s++) {
        if (s === 0 || s === 8) r.push(['c', 0]);
        else if (gallop) r.push(s % 4 === 1 ? ['-', 0] : ['m', 0]);
        else r.push(R() < 0.2 ? ['-', 0] : R() < 0.78 ? ['m', 0] : ['n', [1, 3, 4, 6, 7][Math.floor(R() * 5)]]);
      }
      if (!gallop && R() < 0.6) for (s = 12; s < 16; s++) r[s] = ['n', [0, 1, 3, 4, 6, 7][Math.floor(R() * 6)]];
      return r;
    }
    var riffA = makeRiff(false), riffB = makeRiff(false), gallopR = makeRiff(true);
    function gm(ch) { var m = root + deg(scale, ch); return m > root + 7 ? m - 12 : m; }
    function playRiff(T, riff, ch, sides, noBass) {
      var base = gm(ch);
      riff.forEach(function (st, s) {
        if (st[0] === '-') return;
        var len = 1; while (s + len < 16 && riff[s + len][0] === '-') len++;
        var tt = T + s * st16;
        if (st[0] === 'c') { var cm = st[1] ? root + deg(scale, ch + st[1]) : base; if (cm > base + 7) cm -= 12; gtr(tt, len * st16 * 0.95, cm, false, true, sides); if (!noBass) bassG(tt, len * st16 * 0.9, cm - 12); }
        else if (st[0] === 'm') { gtr(tt, st16 * 0.8, base, true, true, sides); if (!noBass) bassG(tt, st16 * 0.8, base - 12); }
        else { var m = root + deg(scale, ch + st[1]); if (m > base + 12) m -= 12; gtr(tt, len * st16 * 0.9, m, false, false, sides); if (!noBass) bassG(tt, len * st16 * 0.8, base - 12); }
      });
    }
    // Melody: 4-bar phrases, chord tones on strong beats
    var RHY = [[0, 4, 6, 8, 12], [0, 6, 8, 12, 14], [0, 3, 6, 8, 10, 12], [0, 8, 12], [0, 2, 4, 8, 12, 14]];
    function phrase(pr) {
      var notes = [], d = 7;
      for (var b = 0; b < 4; b++) {
        var rh = RHY[Math.floor(R() * RHY.length)], ch = pr[b];
        rh.forEach(function (s, i) {
          if (s % 4 === 0) { var tones = [ch, ch + 2, ch + 4, ch + 7]; d = tones[Math.floor(R() * tones.length)]; }
          else d += R() < 0.5 ? 1 : -1;
          var next = i + 1 < rh.length ? rh[i + 1] : 16;
          notes.push({ s: b * 16 + s, len: next - s, d: d });
        });
      }
      return notes;
    }
    var melC = phrase(progC), melO = phrase(prog), prevNote = null;
    function playMel(T, mel, b, oct, v) {
      mel.forEach(function (n) {
        if (n.s < b * 16 || n.s >= (b + 1) * 16) return;
        var m = root + 24 + oct + deg(scale, n.d);
        leadG(T + (n.s - b * 16) * st16, n.len * st16 * 0.94, m, prevNote, v, n.len >= 8 && R() < 0.5);
        prevNote = m;
      });
    }
    var soloD = 7;
    function soloBar(T, ch, b, n) {
      if (b === n - 1) { leadG(T, bar * 0.95, root + 24 + deg(scale, ch + 7), null, 1, true); return; }
      if (b % 2 === 0) {                       // a run of sixteenths up and down the scale
        var dir = R() < 0.5 ? 1 : -1;
        for (var s = 0; s < 16; s++) {
          if (s % 4 === 0 && R() < 0.4) dir = -dir;
          soloD = Math.max(ch, Math.min(ch + 14, soloD + dir));
          leadG(T + s * st16, st16 * 0.9, root + 24 + deg(scale, soloD), null, 0.8);
        }
      } else {
        var rh = [0, 3, 6, 8, 12], pv = null;
        rh.forEach(function (s, i) {
          var nx = i + 1 < rh.length ? rh[i + 1] : 16, d = ch + [4, 7, 9, 11][Math.floor(R() * 4)];
          var m = root + 24 + deg(scale, d); leadG(T + s * st16, (nx - s) * st16 * 0.92, m, pv, 1, nx - s >= 4); pv = m;
        });
      }
    }
    function chordNotes(ch, oct) { return chordOf(scale, ch).map(function (x) { return root + oct + x; }); }

    // ── arrangement ──
    var t = 0.15;
    form.forEach(function (sec, si) {
      var name = sec[0], n = sec[1], hasNext = si < form.length - 1;
      for (var b = 0; b < n; b++) {
        var T = t + b * bar, pr = name === 'chorus' ? progC : prog, ch = pr[b % 4], last = b === n - 1, s;
        var endFill = last && hasNext && name !== 'intro';
        if (name === 'intro') {
          if (INTRO === 'organ') {              // a lone gothic organ, then the band slams in
            if (b < 6) organ(T, bar, chordNotes(ch, 12), 1);
            if (b < 6) melO.forEach(function (nn) { if (nn.s >= (b % 4) * 16 && nn.s < (b % 4 + 1) * 16) organ(T + (nn.s - (b % 4) * 16) * st16, nn.len * st16 * 0.95, [root + 24 + deg(scale, nn.d)], 0.8); });
            if (b === 4) { crash(T); gtr(T, bar * 2, gm(ch), false, true); bassG(T, bar * 2, gm(ch) - 12); kick(T); }
            if (b >= 4 && b < 6) for (s = 0; s < 4; s++) tom(T + s * beat, 41, 0.6);
            if (b >= 6) { playRiff(T, riffA, ch); for (s = 0; s < 16; s += 2) kick(T + s * st16, 0.8); if (b === 7) fill(T, 8); else snare(T + 4 * st16); }
          } else if (INTRO === 'riff') {        // one guitar alone, then the second and the drums come in
            playRiff(T, riffA, ch, b < 4 ? [-0.5] : null, b < 4);
            if (b >= 4) { for (s = 0; s < 16; s += 2) hat(T + s * st16, s === 14, 0.8); kick(T); if (b >= 6) { kick(T + 8 * st16); snare(T + 4 * st16); snare(T + 12 * st16); } }
            if (b === 4) crash(T);
            if (b === 7) fill(T, 12);
          } else {                               // 'drums': a tribal tom pattern, a feedback scream, then the riff
            var acc = [0, 3, 6, 8, 10, 12, 14];
            if (b < 4) for (s = 0; s < 16; s++) if (acc.indexOf(s) >= 0 || (b >= 2 && s % 2 === 0)) tom(T + s * st16, s % 8 === 0 ? 41 : s % 4 === 0 ? 45 : 48, s % 8 === 0 ? 1 : 0.6);
            if (b >= 2 && b < 4) { kick(T); kick(T + 8 * st16); snare(T + 4 * st16, 0.8); snare(T + 12 * st16, 0.8); }
            if (b === 2) leadG(T, bar * 2, root + 36, null, 0.7, true);
            if (b === 4) crash(T);
            if (b >= 4) { playRiff(T, riffA, ch); for (s = 0; s < 16; s++) kick(T + s * st16, 0.55); snare(T + 4 * st16); snare(T + 12 * st16); for (s = 0; s < 16; s += 4) ride(T + s * st16); }
            if (b === 7) fill(T, 12);
          }
        } else if (name === 'riff' || name === 'verse') {
          playRiff(T, name === 'verse' ? gallopR : (b >= n / 2 ? riffB : riffA), ch);
          if (name === 'verse') organ(T, bar, chordNotes(ch, 12), 0.45);
          var kp = doom ? [0, 6, 11, 12] : thrash ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]
                 : name === 'verse' ? [0, 3, 6, 8, 11, 14] : (boss ? [0, 2, 3, 6, 8, 10, 11, 14] : [0, 3, 6, 8, 10, 14]);
          kp.forEach(function (k) { if (!endFill || k < 12) kick(T + k * st16, thrash ? 0.75 : 1); });
          if (doom) snare(T + 8 * st16, 1.1);      // half-time: one crushing backbeat a bar
          else { snare(T + 4 * st16); if (!endFill) snare(T + 12 * st16); }
          for (s = 0; s < 16; s += 2) if (!endFill || s < 12) (name === 'verse' ? hat(T + s * st16, s === 14) : ride(T + s * st16));
          if (b === 0) crash(T);
          if (endFill) fill(T, 12);
        } else if (name === 'chorus') {
          // open chords ringing on the half bar, the lead sings over the top
          gtr(T, bar * 0.48, gm(ch), false, true); gtr(T + bar * 0.5, bar * 0.48, gm(ch), false, true);
          for (s = 0; s < 8; s++) bassG(T + s * 2 * st16, st16 * 1.8, gm(ch) - 12);
          organ(T, bar, chordNotes(ch, 12), 0.7);
          playMel(T, melC, b % 4, b >= 4 ? 12 : 0, 1);
          [0, 6, 8, 10].forEach(function (k) { kick(T + k * st16); });
          snare(T + 4 * st16); if (!endFill) snare(T + 12 * st16);
          for (s = 0; s < 16; s += 2) if (!endFill || s < 12) ride(T + s * st16, s % 4 === 0 ? 1 : 0.6);
          if (b % 2 === 0) crash(T, b % 4 ? -0.35 : 0.35);
          if (endFill) fill(T, 12);
        } else if (name === 'break') {
          // half-time breakdown: syncopated chugs, organ and a lone lead
          var chug = [0, 3, 6, 10, 13];
          chug.forEach(function (k) { gtr(T + k * st16, st16 * 1.6, gm(prog[0]) - (b % 4 === 3 ? 1 : 0), true, true); bassG(T + k * st16, st16 * 1.5, gm(prog[0]) - 12); kick(T + k * st16); });
          snare(T + 8 * st16, 1);
          for (s = 0; s < 16; s += 4) crash(T + s * st16, s % 8 ? -0.4 : 0.4);
          organ(T, bar, chordNotes(ch, 0), 0.8);
          if (b >= 4) playMel(T, melO, b % 4, 0, 0.75);
          if (endFill) fill(T, 8);
        } else if (name === 'solo') {
          playRiff(T, riffA, ch);
          for (s = 0; s < 16; s++) kick(T + s * st16, 0.5);
          snare(T + 4 * st16); if (!endFill) snare(T + 12 * st16);
          for (s = 0; s < 16; s += 2) ride(T + s * st16, 0.8);
          if (b === 0) crash(T);
          soloBar(T, ch, b, n);
          if (endFill) fill(T, 12);
        } else if (name === 'outro') {
          if (b === 0) { gtr(T, bar * 2.2, gm(prog[0]), false, true); bassG(T, bar * 2.2, gm(prog[0]) - 12); organ(T, bar * 2.2, chordNotes(prog[0], 12), 1); crash(T); crash(T, -0.35); kick(T); tom(T, 41, 1); }
          if (b === 0) leadG(T, bar * 2, root + 36, null, 0.6, true);
        }
      }
      t += n * bar;
    });
    return ctx.startRendering();
  }

  // ── CHIPTUNE (arcade) ─────────────────────────────────────────────────────
  function renderChip(spec) {
    var R = rng(spec.seed), bpm = spec.bpm || 160, beat = 60 / bpm, bar = beat * 4, st16 = bar / 16;
    var root = spec.key || 57, scale = MINOR;
    var PROGS = [[0, 5, 6, 4], [0, 3, 6, 2], [0, 6, 5, 6], [0, 5, 3, 4]];
    var progA = PROGS[Math.floor(R() * PROGS.length)], progB = PROGS[Math.floor(R() * PROGS.length)];
    var form = [['intro', 4], ['A', 16], ['B', 8], ['A', 16], ['bridge', 8], ['B', 8], ['A', 16], ['end', 2]];
    var totalBars = form.reduce(function (s, f) { return s + f[1]; }, 0);
    var ctx = new OfflineAudioContext(2, Math.ceil((totalBars * bar + 3) * SR), SR);
    var master = ctx.createGain(); master.gain.value = 0.8;
    var comp = ctx.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 4;
    var dcb = ctx.createBiquadFilter(); dcb.type = 'highpass'; dcb.frequency.value = 25;
    var csh = ctx.createBiquadFilter(); csh.type = 'lowshelf'; csh.frequency.value = 90; csh.gain.value = 5;
    var clim = ctx.createDynamicsCompressor(); clim.threshold.value = -2; clim.knee.value = 0; clim.ratio.value = 20; clim.attack.value = 0.001; clim.release.value = 0.09;
    master.connect(dcb); dcb.connect(csh); csh.connect(comp); comp.connect(clim); clim.connect(ctx.destination);
    var echo = ctx.createDelay(1); echo.delayTime.value = beat * 0.75;
    var eg = ctx.createGain(); eg.gain.value = 0.22; echo.connect(eg); eg.connect(echo); eg.connect(master);
    var P12 = pulseWave(ctx, 0.125), P25 = pulseWave(ctx, 0.25), P50 = pulseWave(ctx, 0.5), NB = noiseBuf(ctx);

    function tone(t, d, m, wave, vol, pan, slide, toEcho) {
      var o = ctx.createOscillator(); if (typeof wave === 'string') o.type = wave; else o.setPeriodicWave(wave);
      o.frequency.setValueAtTime(mtof(m), t);
      if (slide) o.frequency.linearRampToValueAtTime(mtof(m + slide), t + d);
      var g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.004);
      g.gain.setValueAtTime(vol, t + Math.max(0.005, d - 0.012)); g.gain.linearRampToValueAtTime(0, t + d);
      var p = ctx.createStereoPanner(); p.pan.value = pan || 0;
      o.connect(g); g.connect(p); p.connect(master); if (toEcho) p.connect(echo);
      o.start(t); o.stop(t + d + 0.02);
    }
    function vibLead(t, d, m, wave, vol) {        // long notes get a delayed vibrato, like the old consoles
      var o = ctx.createOscillator(); o.setPeriodicWave(wave); o.frequency.value = mtof(m);
      if (d > st16 * 3) { var l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 6; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(mtof(m) * 0.012, t + d * 0.6); l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + d + 0.02); }
      var g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.004);
      g.gain.setValueAtTime(vol, t + d * 0.7); g.gain.linearRampToValueAtTime(vol * 0.6, t + d - 0.01); g.gain.linearRampToValueAtTime(0, t + d);
      o.connect(g); g.connect(master); g.connect(echo); o.start(t); o.stop(t + d + 0.02);
    }
    function nz(t, d, vol, hp) {
      var s = ctx.createBufferSource(); s.buffer = NB; s.loop = true;
      var f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
      var g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      s.connect(f); f.connect(g); g.connect(master); s.start(t, R()); s.stop(t + d + 0.02);
    }
    function ckick(t) { tone(t, 0.09, 40, 'triangle', 0.6, 0, -24); nz(t, 0.02, 0.2, 1000); }
    function csnare(t) { nz(t, 0.13, 0.32, 1500); tone(t, 0.05, 50, 'triangle', 0.3, 0, -10); }
    function chat(t, open) { nz(t, open ? 0.12 : 0.03, open ? 0.12 : 0.09, 7000); }

    var RHY = [[0, 2, 4, 6, 8, 10, 12, 14], [0, 3, 6, 8, 10, 12], [0, 2, 3, 6, 8, 11, 12, 14], [0, 4, 6, 7, 8, 12], [0, 2, 4, 8, 9, 10, 12]];
    function phrase(prog, off) {
      var notes = [], d = 7;
      for (var b = 0; b < 4; b++) {
        var rh = RHY[Math.floor(R() * RHY.length)], ch = prog[(b + off) % 4];
        rh.forEach(function (s, i) {
          if (s % 4 === 0) { var tones = [ch, ch + 2, ch + 4, ch + 7]; d = tones[Math.floor(R() * tones.length)]; }
          else d += R() < 0.55 ? (R() < 0.5 ? 1 : 2) : -1;
          var next = i + 1 < rh.length ? rh[i + 1] : 16;
          notes.push({ s: b * 16 + s, len: next - s, d: d });
        });
      }
      return notes;
    }
    var melA = phrase(progA, 0), melA2 = phrase(progA, 0), melB = phrase(progB, 0);
    // make A2 answer A: same first bar
    melA2 = melA.filter(function (n) { return n.s < 16; }).concat(melA2.filter(function (n) { return n.s >= 16; }));

    var t = 0.1;
    form.forEach(function (sec) {
      var name = sec[0], n = sec[1], prog = name === 'B' ? progB : progA;
      for (var b = 0; b < n; b++) {
        var T = t + b * bar, ch = prog[b % 4], chord = chordOf(scale, ch).map(function (x) { return root + x; });
        var bassM = root - 12 + deg(scale, ch);
        if (name === 'end') { if (b === 0) { tone(T, bar * 1.5, root, P25, 0.12, 0, 0, true); tone(T, bar * 1.5, root - 24, 'triangle', 0.35); ckick(T); } continue; }
        if (name === 'intro' && spec.intro === 'solo' && b < 2) {   // opening: the lead alone, then the band
          melA.forEach(function (nt) { if (nt.s >= b * 16 && nt.s < (b + 1) * 16) vibLead(T + (nt.s - b * 16) * st16, nt.len * st16 * 0.95, root + 12 + deg(scale, nt.d), P50, 0.15); });
          if (b === 1) for (var sr = 8; sr < 16; sr++) csnare(T + sr * st16);
          continue;
        }
        // triangle bass: octave-bouncing eighths
        tone(T, bar * 0.97, bassM - 12, 'sine', name === 'bridge' ? 0.22 : 0.3);        // sub under everything
        if (name === 'bridge') tone(T, bar * 0.95, bassM, 'triangle', 0.24);          // breakdown: one long note a bar
        else for (var e = 0; e < 8; e++) tone(T + e * 2 * st16, st16 * 1.8, bassM + (e % 2 ? 12 : 0), 'triangle', 0.24);
        // arpeggio: the chord cycled every 1/32, the classic fake-chord trick
        if (name !== 'intro' || b >= 2) for (var a = 0; a < 32; a++) tone(T + a * st16 / 2, st16 / 2, chord[a % 3] + 12, P12, 0.045, -0.35);
        // drums
        if (name === 'bridge') { csnare(T + 8 * st16); for (var bh = 0; bh < 16; bh += 4) chat(T + bh * st16); if (b >= n - 2) for (var rl = 0; rl < (b === n - 1 ? 16 : 8); rl++) csnare(T + rl * bar / (b === n - 1 ? 16 : 8)); }
        else if (name !== 'intro') {
          for (var s = 0; s < 16; s++) {
            if (s === 0 || s === 8 || (s === 10 && R() < 0.5) || (name !== 'bridge' && s === 6 && R() < 0.3)) ckick(T + s * st16);
            if (s === 4 || s === 12) csnare(T + s * st16);
            if (s % 2 === 0) chat(T + s * st16, s === 14);
          }
          if (b % 8 === 7) for (var f = 12; f < 16; f++) csnare(T + f * st16);
        } else for (var s2 = 0; s2 < 16; s2 += 4) chat(T + s2 * st16);
        // lead
        if (name === 'A' || name === 'B') {
          var mel = name === 'B' ? melB : (Math.floor(b / 4) % 2 ? melA2 : melA), bb = b % 4;
          mel.forEach(function (nt) {
            if (nt.s < bb * 16 || nt.s >= (bb + 1) * 16) return;
            vibLead(T + (nt.s - bb * 16) * st16, nt.len * st16 * 0.95, root + 12 + deg(scale, nt.d), name === 'B' ? P50 : P25, 0.15);
            if (b >= 8 && name === 'A') tone(T + (nt.s - bb * 16) * st16, nt.len * st16 * 0.9, root + deg(scale, nt.d) + 3, P12, 0.035, 0.4);   // harmony
          });
        } else if (name === 'bridge') {
          // bridge: a slow counter-melody of long notes with pitch drops
          var bn = root + 12 + deg(scale, ch + (b % 2 ? 4 : 2));
          tone(T, bar * 0.48, bn, P50, 0.09, 0.2, 0, true); tone(T + bar * 0.5, bar * 0.45, bn - 2, P50, 0.08, -0.2, -1, true);
        }
      }
      t += n * bar;
    });
    return ctx.startRendering();
  }

  // ── Chip 2: a heavy, swung 8-bit stomp. Deliberately everything renderChip isn't:
  // the hook is a low distorted bass riff (not a lead over octave bass), the scale is
  // phrygian dominant, the beat is a swung four-on-the-floor, there is no arpeggio
  // carpet, and the tune modulates up a fourth for the last chorus.
  function renderStomp(spec) {
    var R = rng(spec.seed), bpm = spec.bpm || 124, beat = 60 / bpm, bar = beat * 4, st16 = bar / 16, SW = 0.32 * st16;
    var root = spec.key || 40, SC = [0, 1, 4, 5, 7, 8, 10];
    var form = [['boot', 4], ['riff', 8], ['verse', 16], ['hook', 16], ['half', 16], ['build', 4], ['riff', 8], ['hook', 16], ['hookUp', 16], ['end', 2]];
    var total = form.reduce(function (s, f) { return s + f[1]; }, 0);
    var ctx = new OfflineAudioContext(2, Math.ceil((total * bar + 3) * SR), SR);
    var master = ctx.createGain(); master.gain.value = 0.8;
    var dcb = ctx.createBiquadFilter(); dcb.type = 'highpass'; dcb.frequency.value = 28;
    var comp = ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 4;
    var lim = ctx.createDynamicsCompressor(); lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.09;
    master.connect(dcb); dcb.connect(comp); comp.connect(lim); lim.connect(ctx.destination);
    var pump = ctx.createGain(); pump.connect(master);                 // everything but the drums ducks under the kick
    var echo = ctx.createDelay(1); echo.delayTime.value = beat * 0.5; var eg = ctx.createGain(); eg.gain.value = 0.3; echo.connect(eg); eg.connect(echo); eg.connect(pump);
    // Bass bus: bit-crushed (a stepped waveshaper) into a moving low-pass
    var bass = ctx.createGain(), crush = ctx.createWaveShaper(), curve = new Float32Array(1024);
    for (var i = 0; i < 1024; i++) { var x = i / 511.5 - 1; curve[i] = Math.round(Math.tanh(x * 2.6) * 7) / 7; }
    crush.curve = curve; var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 5; lp.frequency.value = 900;
    bass.connect(crush); crush.connect(lp); lp.connect(pump);
    var P12 = pulseWave(ctx, 0.125), P25 = pulseWave(ctx, 0.25), P50 = pulseWave(ctx, 0.5), NB = noiseBuf(ctx);
    function at(T, s) { return T + s * st16 + (s % 2 === 1 ? SW : 0); }   // swung sixteenths
    function osc(t, d, m, wave, vol, out, o2) {
      o2 = o2 || {};
      var o = ctx.createOscillator(); if (typeof wave === 'string') o.type = wave; else o.setPeriodicWave(wave);
      o.frequency.setValueAtTime(mtof(o2.from == null ? m : o2.from), t);
      if (o2.from != null) o.frequency.exponentialRampToValueAtTime(mtof(m), t + (o2.glide || d));
      if (o2.det) o.detune.value = o2.det;
      var g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.004);
      if (o2.decay) g.gain.exponentialRampToValueAtTime(Math.max(0.0001, vol * 0.02), t + d); else g.gain.setValueAtTime(vol, t + Math.max(0.005, d - 0.015));
      g.gain.linearRampToValueAtTime(0, t + d + 0.004);
      var p = ctx.createStereoPanner(); p.pan.value = o2.pan || 0; o.connect(g); g.connect(p); p.connect(out || pump); if (o2.echo) p.connect(echo);
      o.start(t); o.stop(t + d + 0.03);
    }
    function nz(t, d, vol, type, f, to, pan) {
      var s = ctx.createBufferSource(); s.buffer = NB; s.loop = true; var q = ctx.createBiquadFilter(); q.type = type; q.frequency.setValueAtTime(f, t); if (to) q.frequency.exponentialRampToValueAtTime(to, t + d);
      var g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      var p = ctx.createStereoPanner(); p.pan.value = pan || 0; s.connect(q); q.connect(g); g.connect(p); p.connect(master); s.start(t, R()); s.stop(t + d + 0.02);
    }
    function kick(t) {
      osc(t, 0.22, 27, 'sine', 0.95, master, { from: 58, glide: 0.07, decay: true }); nz(t, 0.012, 0.25, 'highpass', 2500);
      pump.gain.setValueAtTime(0.35, t); pump.gain.linearRampToValueAtTime(1, t + beat * 0.55);
    }
    function clap(t) { for (var k = 0; k < 3; k++) nz(t + k * 0.012, k === 2 ? 0.16 : 0.02, 0.36, 'bandpass', 1700); osc(t, 0.07, 45, P50, 0.12, master, { from: 57, glide: 0.05, decay: true }); }
    function hat(t, open) { nz(t, open ? 0.14 : 0.03, open ? 0.11 : 0.07, 'highpass', 8500, 0, R() * 0.6 - 0.3); }
    function bnote(t, d, m, acc) { osc(t, d, m, 'sawtooth', acc ? 0.5 : 0.38, bass, { det: -7 }); osc(t, d, m, P25, acc ? 0.4 : 0.3, bass, { det: 7 }); osc(t, d, m - 12 < 26 ? m : m - 12, 'sine', 0.3); }
    function laser(t) { osc(t, 0.22, 40, P12, 0.1, pump, { from: 100, glide: 0.2, pan: R() - 0.5, echo: true }); }
    function stab(t, ch, up) { [0, 2, 4].forEach(function (k, i) { osc(t, 0.11, root + up + 24 + deg(SC, ch + k), P50, 0.07, pump, { pan: (i - 1) * 0.5, echo: true, decay: true }); }); }
    // The riff: [sixteenth, length, scale degree]; bar 2 and 4 answer bar 1 and 3
    var RIFF = [[[0, 2, 0], [3, 1, 0], [4, 1, 1], [6, 2, 0], [10, 1, 0], [11, 1, 2], [12, 2, 1], [14, 1, -1]],
                [[0, 2, 0], [3, 1, 0], [6, 1, 0], [7, 1, 4], [8, 3, 3], [12, 1, 2], [13, 1, 1], [14, 2, 0]],
                [[0, 2, 0], [3, 1, 0], [4, 1, 1], [6, 2, 0], [10, 1, 0], [11, 1, 2], [12, 2, 1], [14, 1, -1]],
                [[0, 3, 5], [4, 3, 4], [8, 2, 2], [11, 1, 1], [12, 4, 0]]];
    // The hook: long sliding notes, off the beat, sitting low for a chip lead
    var HOOK = [[2, 6, 4], [8, 3, 5], [11, 5, 4], [18, 4, 2], [22, 2, 1], [24, 8, 2], [34, 6, 4], [40, 3, 5], [43, 5, 7], [50, 3, 8], [53, 3, 7], [56, 3, 5], [59, 5, 4]];
    var CH = [0, 0, 1, 0];
    var t = 0.1;
    function section(sec, t, b0, b1) {
      var name = sec[0], n = sec[1], up = name === 'hookUp' ? 5 : 0, hk = name === 'hook' || name === 'hookUp';
      for (var b = b0; b < b1; b++) {
        var T = t + b * bar, r = root + up, s;
        if (name === 'end') { if (!b) { kick(T); bnote(T, bar * 0.9, root, true); osc(T, bar * 1.6, 28, P25, 0.12, pump, { from: 64, echo: true }); } continue; }
        // filter: opens over 4 bars, wide in the hook
        lp.frequency.setValueAtTime(name === 'boot' ? 250 + b * 180 : hk ? 1900 : 700 + (b % 4) * 330, T);
        if (name !== 'half' && name !== 'build') RIFF[b % 4].forEach(function (q) { bnote(at(T, q[0]), q[1] * st16 * 0.86, r + deg(SC, q[2]), q[0] === 0); });
        if (name === 'half') {                                   // half-time: one wobbling note a bar, a lonely lead, lasers
          var bn = r + deg(SC, [0, 1, 3, 1][b % 4]);
          for (s = 0; s < 8; s++) { lp.frequency.setValueAtTime(300, T + s * bar / 8); lp.frequency.linearRampToValueAtTime(b % 2 ? 1700 : 1100, T + (s + 0.6) * bar / 8); }
          bnote(T, bar * 0.96, bn, true);
          kick(T); if (b % 2) kick(at(T, 10)); clap(T + 2 * beat);
          for (s = 0; s < 16; s += 2) hat(at(T, s));
          if (b % 2 === 0) { osc(T + beat, beat * 2.6, r + 24 + deg(SC, [4, 5, 2, 1][(b / 2) % 4]), P50, 0.11, pump, { from: r + 24 + deg(SC, [2, 4, 4, 2][(b / 2) % 4]), glide: 0.14, echo: true }); }
          else { laser(at(T, 6)); laser(at(T, 9)); laser(at(T, 14)); }
          continue;
        }
        if (name === 'build') {
          var div = [4, 8, 8, 16][b]; for (s = 0; s < div; s++) { clap(T + s * bar / div); }
          osc(T, bar, r + 12 + b * 3, 'sawtooth', 0.14, pump, { from: r + 9 + b * 3 }); nz(T, bar, 0.08, 'highpass', 1500 + b * 1200, 3500 + b * 1500);
          continue;
        }
        if (name !== 'boot') {
          for (s = 0; s < 4; s++) kick(T + s * beat);
          clap(T + beat); clap(T + 3 * beat);
          for (s = 0; s < 16; s++) if (s % 4 === 2) hat(at(T, s), true); else if (name !== 'riff' || s % 2) hat(at(T, s));
          if (b % 8 === 7) { clap(at(T, 13)); clap(at(T, 14)); clap(at(T, 15)); }
        } else if (b > 1) for (s = 0; s < 4; s++) kick(T + s * beat);
        if (name === 'verse') {                                  // answers to the riff: off-beat stabs, then lasers
          stab(at(T, 2), CH[b % 4], up); stab(at(T, 5), CH[b % 4], up); if (b % 2) stab(at(T, 10), CH[b % 4], up);
          if (b % 4 === 3) { laser(at(T, 9)); laser(at(T, 11)); }
        }
        if (hk) {
          var bb = b % 4, prev = null;
          HOOK.forEach(function (q) {
            var m = r + 24 + deg(SC, q[2]);
            if (q[0] >= bb * 16 && q[0] < (bb + 1) * 16) {
              var tt = at(T, q[0] - bb * 16), d = q[1] * st16 * 0.94;
              osc(tt, d, m, P50, 0.15, pump, { from: prev == null ? m : prev, glide: 0.05, echo: true, pan: -0.12 });
              osc(tt, d, m, P25, 0.07, pump, { det: 9, pan: 0.25 });
              if (b >= 8) osc(tt, d, m - 12, P12, 0.09, pump, { pan: 0.35 });
            }
            prev = m;
          });
          if (b % 4 === 0) nz(T, 0.9, 0.14, 'highpass', 5000);
        }
      }
    }
    // Written two bars at a time as the render reaches them: thousands of waiting
    // notes would otherwise be processed on every step, and take many minutes
    form.forEach(function (sec) {
      for (var b = 0; b < sec[1]; b += 2) (function (t0, b0) {
        var go = section.bind(null, sec, t0, b0, Math.min(sec[1], b0 + 2)), when = t0 + b0 * bar - 0.1;
        if (when < 0.05) go(); else ctx.suspend(when).then(function () { go(); ctx.resume(); });
      }(t, b));
      t += sec[1] * bar;
    });
    return ctx.startRendering();
  }

  // ── WAV out ────────────────────────────────────────────────────────────────
  function toWavB64(buf) {
    var L = buf.getChannelData(0), Rr = buf.getChannelData(1), n = L.length;
    var peak = 0; for (var i = 0; i < n; i++) { var a = Math.max(Math.abs(L[i]), Math.abs(Rr[i])); if (a > peak) peak = a; }
    var k = peak > 0 ? 0.89 / peak : 1;                     // normalise to -1 dBFS
    // trim trailing silence (keep a short tail)
    var end = n; while (end > SR && Math.abs(L[end - 1]) * k < 1e-4 && Math.abs(Rr[end - 1]) * k < 1e-4) end--;
    end = Math.min(n, end + Math.floor(SR * 0.5));
    var bytes = 44 + end * 4, ab = new ArrayBuffer(bytes), dv = new DataView(ab);
    function str(o, s) { for (var j = 0; j < s.length; j++) dv.setUint8(o + j, s.charCodeAt(j)); }
    str(0, 'RIFF'); dv.setUint32(4, bytes - 8, true); str(8, 'WAVE'); str(12, 'fmt '); dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true); dv.setUint16(22, 2, true); dv.setUint32(24, SR, true); dv.setUint32(28, SR * 4, true);
    dv.setUint16(32, 4, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, end * 4, true);
    for (var p = 0, o = 44; p < end; p++, o += 4) {
      dv.setInt16(o, Math.max(-1, Math.min(1, L[p] * k)) * 32767, true);
      dv.setInt16(o + 2, Math.max(-1, Math.min(1, Rr[p] * k)) * 32767, true);
    }
    var u8 = new Uint8Array(ab), CH = 0x8000, s = '';
    for (var q = 0; q < u8.length; q += CH) s += String.fromCharCode.apply(null, u8.subarray(q, q + CH));
    return { b64: btoa(s), secs: end / SR, peak: peak };
  }

  window.renderTrack = function (spec) {
    return (spec.kind === 'chip' ? renderChip(spec) : spec.kind === 'stomp' ? renderStomp(spec) : spec.kind === 'rock' ? renderRock(spec) : renderDub(spec)).then(toWavB64);
  };
}());
