// Aegis Ops soundtrack generator: an original dubstep + chiptune composer and
// synth. Runs in a browser page (tools/make-music.js drives it headlessly) and
// renders each track with an OfflineAudioContext -- silent, faster than real
// time -- into 16-bit WAV. Nothing here ships with the game; only the encoded
// .m4a files do, so the music costs no CPU in play.
//
//   window.renderTrack(spec) -> Promise<base64 WAV>
//   spec: { kind: 'dub'|'chip', seed, bpm, key (MIDI root), mood, bars? }
'use strict';
(function () {
  var SR = 44100;

  // ── helpers ────────────────────────────────────────────────────────────────
  function rng(seed) {                         // mulberry32
    var a = seed >>> 0;
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  var MINOR = [0, 2, 3, 5, 7, 8, 10], PHRYG = [0, 1, 3, 5, 7, 8, 10];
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
    var master = ctx.createGain(); master.gain.value = 0.9;
    var dcb = ctx.createBiquadFilter(); dcb.type = 'highpass'; dcb.frequency.value = 25; dcb.Q.value = 0.7;
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12; comp.knee.value = 6; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.18;
    master.connect(dcb); dcb.connect(comp); comp.connect(ctx.destination);
    var verb = ctx.createConvolver(); verb.normalize = false; verb.buffer = reverbIR(ctx, 2.4, 3);
    var verbIn = ctx.createGain(); verbIn.gain.value = 0.6;
    var vhp = ctx.createBiquadFilter(); vhp.type = 'highpass'; vhp.frequency.value = 300; verbIn.connect(vhp); vhp.connect(verb);
    var verbOut = ctx.createGain(); verbOut.gain.value = 0.55; verb.connect(verbOut); verbOut.connect(master);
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
    var PROGS = [[0, 5, 2, 6], [0, 3, 5, 4], [0, 5, 3, 4], [5, 6, 0, 0], [0, 6, 5, 6], [0, 2, 5, 4]];
    var prog = PROGS[Math.floor(R() * PROGS.length)];
    // Song form, in bars
    var form = soft
      ? [['intro', 8], ['build', 4], ['drop', 16], ['break', 8], ['build', 4], ['drop', 16], ['outro', 8]]
      : [['intro', 8], ['build', 8], ['drop', 16], ['break', 8], ['build', 8], ['drop', 16], ['outro', 4]];
    var totalBars = form.reduce(function (s, f) { return s + f[1]; }, 0);
    var dur = totalBars * bar + 4;
    var ctx = new OfflineAudioContext(2, Math.ceil(dur * SR), SR);
    var mix = makeMix(ctx), NB = noiseBuf(ctx);
    var bassBus = ctx.createGain(); bassBus.gain.value = soft ? 0.5 : mood === 'menu' ? 0.6 : 0.72; bassBus.connect(mix.master);
    var drumBus = ctx.createGain(); drumBus.gain.value = 0.9; drumBus.connect(mix.master);
    var DRIVE = driveCurve(soft ? 3 : mood === 'menu' ? 6 : mood === 'boss' ? 22 : 14);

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
    function hat(t, open, v, pan) { noise(t, open ? 0.2 : 0.035, 'highpass', 8000, 0.7, (open ? 0.3 : 0.22) * (v || 1), pan); }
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
      env(g, t, 0.01, (soft ? 0.26 : 0.32) * (v || 1), Math.max(0, d - 0.06), 0.05); o.connect(g); g.connect(bassBus); o.start(t); o.stop(t + d + 0.1);
    }
    // The wobble: detuned saws + a square an octave down, driven, through a
    // resonant low-pass whose cutoff an LFO swings in time with the beat
    function wobble(t, d, m, div, shape, open) {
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
      var g = ctx.createGain(); env(g, t, 0.006, 1.0, Math.max(0, d - 0.03), 0.025);
      mixG.connect(sh); sh.connect(f); f.connect(g); g.connect(bassBus);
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
    function lead(t, d, m, v) {
      var out = ctx.createGain(); env(out, t, 0.01, 0.07 * (v || 1), Math.max(0, d - 0.05), 0.25);
      var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 1;
      f.frequency.setValueAtTime(5200, t); f.frequency.exponentialRampToValueAtTime(2200, t + d + 0.2);
      [-14, -5, 5, 14].forEach(function (dt) {
        var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = dt;
        o.connect(f); o.start(t); o.stop(t + d + 0.3);
      });
      f.connect(out); out.connect(mix.pump);
    }
    function pluck(t, m, pan, v) {
      var o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = mtof(m);
      var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 3;
      f.frequency.setValueAtTime(3500, t); f.frequency.exponentialRampToValueAtTime(400, t + 0.18);
      var g = ctx.createGain(); env(g, t, 0.002, 0.05 * (v || 1), 0, 0.2);
      var p = ctx.createStereoPanner(); p.pan.value = pan;
      o.connect(f); f.connect(g); g.connect(p); p.connect(mix.pump); o.start(t); o.stop(t + 0.25);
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
    function playPhrase(t0, ph, octave, v) {
      ph.forEach(function (n) { lead(t0 + n.s * st16, n.len * st16 * 0.92, root + 24 + octave + deg(scale, n.d), v); });
    }

    // Drop bass patterns: [step, length, LFO division, octave offset, shape]
    var DIVS = heavy ? [1, 2, 3, 4, 6] : [1, 2, 3];
    function makePattern() {
      var segs = [], s = 0;
      while (s < 16) {
        var len = [2, 2, 4, 4, 6, 8][Math.floor(R() * 6)]; if (s + len > 16) len = 16 - s;
        var rest = R() < (heavy ? 0.12 : 0.2) && s > 0;
        if (!rest) segs.push([s, len, DIVS[Math.floor(R() * DIVS.length)], R() < 0.25 ? 12 : R() < 0.15 ? 7 : 0,
                              R() < 0.7 ? 'sine' : R() < 0.5 ? 'square' : 'sawtooth', heavy && R() < 0.22]);
        s += len;
      }
      return segs;
    }
    var patsA = [makePattern(), makePattern(), makePattern(), makePattern()];
    var patsB = [makePattern(), makePattern(), makePattern(), makePattern()];

    // ── arrangement ──
    var t = 0.2, dropN = 0;
    form.forEach(function (sec) {
      var name = sec[0], n = sec[1];
      for (var b = 0; b < n; b++) {
        var ch = prog[b % 4], rootM = root + deg(scale, ch), chord = chordOf(scale, ch).map(function (x) { return root + 24 + x; });
        var T = t + b * bar, last = b === n - 1;
        if (name === 'intro' || name === 'break' || name === 'outro') {
          var fade = name === 'outro' ? 1 - b / n : 1;
          pad(T, bar, chord, name === 'intro' ? 600 + 500 * b / n : 1300);
          for (var s = 0; s < 16; s++) if (s % 2 === 0 || R() < 0.3) pluck(T + s * st16, chord[(s / 2 | 0) % 3] + 12 * (s % 4 === 3 ? 1 : 0), s % 2 ? 0.4 : -0.4, fade * (name === 'outro' ? 0.6 : 0.8));
          if (name !== 'intro' || b >= n / 2) for (var hs = 0; hs < 8; hs++) hat(T + hs * 2 * st16, false, (hs % 2 ? 0.5 : 0.8) * fade, hs % 2 ? 0.3 : -0.3);
          if (name === 'break' && b % 2 === 0) playPhrase(T, b % 4 === 0 ? hook : hook2, 0, 1);
          if (name === 'intro' && b >= n - 2) { if (b % 2 === 0) playPhrase(T, hook, 0, 0.7); }
          if (name !== 'outro' && (b % 4 === 0)) kick(T, false);
          if ((name === 'break' && b >= 4) || (name === 'intro' && b >= n - 4)) snare(T + 8 * st16, 0.6);
          if (name === 'break' || b >= n / 2) sub(T, bar * 0.98, rootM - 12, name === 'outro' ? 0.4 * fade : 0.55);
        } else if (name === 'build') {
          var prog01 = b / n;
          pad(T, bar, chord, 700 + 3000 * prog01);
          var rate = prog01 < 0.5 ? 4 : prog01 < 0.75 ? 8 : b === n - 1 ? 32 : 16;
          if (last) rate = 32;
          for (var k = 0; k < rate; k++) {
            var tt = T + k * bar / rate;
            if (last && tt > T + bar * 0.875) break;          // a beat of silence before the drop
            snare(tt, 0.35 + 0.6 * (b + k / rate) / n, 1500 + 3000 * (b + k / rate) / n);
          }
          if (prog01 >= 0.5) for (var kb = 0; kb < 4; kb++) if (!(last && kb === 3)) kick(T + kb * beat, false);
          if (b === 0) riser(T, n * bar - beat);
          if (b % 2 === 0) playPhrase(T, hook, 0, 0.6 + 0.4 * prog01);
        } else if (name === 'drop') {
          if (b === 0) impact(T);
          var pats = dropN === 0 ? patsA : patsB, pat = pats[b % 4];
          var fill = b % 4 === 3;
          pat.forEach(function (sg) {
            var st = T + sg[0] * st16, d = sg[1] * st16;
            if (fill && sg[0] >= 12) { yoi(st, d, rootM + sg[3]); return; }
            if (sg[5]) yoi(st, d, rootM + sg[3]);
            else wobble(st, d, rootM + sg[3], sg[2], sg[4], dropN ? 1.25 : 1);
            sub(st, d, rootM - 12);
          });
          // half-time drums: kick on 1 (+ syncopation), snare on 3
          kick(T, b === 0);
          if (R() < 0.6) kick(T + (R() < 0.5 ? 10 : 7) * st16, false);
          snare(T + 8 * st16, 1);
          for (var h = 0; h < 16; h++) if (h % 2 === 0 || (heavy && R() < 0.35)) hat(T + h * st16, h === 14 && R() < 0.4, h % 4 === 0 ? 0.9 : 0.55, ((h * 7) % 5 - 2) * 0.15);
          if (fill) { snare(T + 13 * st16, 0.5); snare(T + 14 * st16, 0.7); snare(T + 15 * st16, 0.9); }
          if (b % 8 === 0) crash(T);
          if (soft || mood === 'menu') pad(T, bar, chord, 900);
          if (!heavy && b % 4 === 2) playPhrase(T, hook2, 12, 0.6);
          if (last) dropN++;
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
    master.connect(dcb); dcb.connect(comp); comp.connect(ctx.destination);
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
        // triangle bass: octave-bouncing eighths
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
    return (spec.kind === 'chip' ? renderChip(spec) : renderDub(spec)).then(toWavB64);
  };
}());
