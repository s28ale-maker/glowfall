/* Background music, generated live (no audio files).
   Dreamy psychedelic chillwave at 88 BPM in C major / A minor, the same key as
   the sound effects, so matches and chains land inside the music.
   Layers fade in and out with the game:
     map    pads + glassy arpeggio
     level  + soft lo-fi drums + long bass notes
     tense  (5 moves or fewer) bass pulses, drums push a little
     bonus  arpeggio doubles up and brightens, filter opens */
(function () {
  'use strict';
  const BPM = 88, SIX = 60 / BPM / 4; // one 16th note in seconds
  const LEVEL = 0.09;                 // overall music volume (effects run near 0.55)
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

  // Chords: bass root + pad voicing (MIDI notes). All diatonic to C major.
  const CH = {
    Am9: [45, [55, 59, 60, 64]], Fmaj7: [41, [53, 57, 60, 64]], Cmaj7: [48, [55, 59, 60, 64]],
    G6: [43, [55, 59, 62, 64]], Em7: [40, [55, 59, 62, 64]], Dm9: [38, [53, 57, 60, 64]],
    Esus: [40, [57, 59, 62, 64]], Fadd9: [41, [55, 57, 60, 65]]
  };
  const PROGS = [
    ['Am9', 'Fmaj7', 'Cmaj7', 'G6'],
    ['Fmaj7', 'Em7', 'Dm9', 'Cmaj7'],
    ['Am9', 'Dm9', 'Fadd9', 'Esus'],
    ['Cmaj7', 'Am9', 'Fmaj7', 'G6']
  ];
  const PENTA = [0, 2, 4, 7, 9]; // C major pentatonic, for the arpeggio's passing notes

  // mode -> target layer levels and pad brightness
  const MIX = {
    map: { pad: 1.3, arp: 1.15, drums: 0, bass: 0, cut: 850 },
    level: { pad: 0.85, arp: 0.9, drums: 0.45, bass: 0.55, cut: 950 },
    tense: { pad: 0.75, arp: 0.7, drums: 0.6, bass: 0.85, cut: 700 },
    bonus: { pad: 1, arp: 1, drums: 0.6, bass: 0.6, cut: 1700 }
  };

  let ctx = null, out = null, bus = {}, padFilter = null, wobble = null, noiseBuf = null;
  let enabled = true, running = false, mode = 'map', timer = null;
  let step = 0, nextTime = 0, prog = PROGS[0], arpIdx = 4;

  function build() {
    ctx = Sfx.context();
    if (!ctx) return false;
    out = ctx.createGain(); out.gain.value = 0;
    // lo-fi top end + gentle glue
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 9000;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
    out.connect(tone); tone.connect(comp); comp.connect(ctx.destination);

    // space: generated reverb tail
    const verb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 2.8), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    verb.buffer = ir;
    const verbGain = ctx.createGain(); verbGain.gain.value = 0.55;
    verb.connect(verbGain); verbGain.connect(out);

    // the liquid part: a slow wobble on pitch and a breathing filter on the pads
    padFilter = ctx.createBiquadFilter(); padFilter.type = 'lowpass'; padFilter.frequency.value = 850; padFilter.Q.value = 0.8;
    const fl = ctx.createOscillator(), flAmt = ctx.createGain();
    fl.frequency.value = 0.06; flAmt.gain.value = 320; fl.connect(flAmt); flAmt.connect(padFilter.frequency); fl.start();
    const wl = ctx.createOscillator(); wobble = ctx.createGain();
    wl.frequency.value = 0.23; wobble.gain.value = 7; wl.connect(wobble); wl.start(); // +/- 7 cents

    // layers
    ['pad', 'arp', 'drums', 'bass'].forEach(k => { bus[k] = ctx.createGain(); bus[k].gain.value = 0; bus[k].connect(out); });
    padFilter.connect(bus.pad);
    const padSend = ctx.createGain(); padSend.gain.value = 0.6; padFilter.connect(padSend); padSend.connect(verb);
    // arpeggio echoes on the dotted eighth
    const dly = ctx.createDelay(1); dly.delayTime.value = SIX * 3;
    const fb = ctx.createGain(); fb.gain.value = 0.38;
    const dlyTone = ctx.createBiquadFilter(); dlyTone.type = 'lowpass'; dlyTone.frequency.value = 2600;
    bus.arpIn = ctx.createGain();
    bus.arpIn.connect(bus.arp); bus.arpIn.connect(dly); dly.connect(dlyTone); dlyTone.connect(fb); fb.connect(dly);
    dlyTone.connect(bus.arp);
    const arpSend = ctx.createGain(); arpSend.gain.value = 0.5; bus.arpIn.connect(arpSend); arpSend.connect(verb);
    const drumTone = ctx.createBiquadFilter(); drumTone.type = 'lowpass'; drumTone.frequency.value = 6500;
    bus.drumIn = drumTone; drumTone.connect(bus.drums);

    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    return true;
  }

  // ---------- instruments ----------
  function pad(notes, t, dur) {
    notes.forEach(m => {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.03, t + 1.6);
      g.gain.setValueAtTime(0.03, t + dur);
      g.gain.linearRampToValueAtTime(0, t + dur + 1.8);
      g.connect(padFilter);
      [-6, 6].forEach(cents => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = cents;
        wobble.connect(o.detune);
        o.connect(g); o.start(t); o.stop(t + dur + 2);
      });
    });
  }
  function pluck(m, t, vol) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    g.connect(bus.arpIn);
    const a = ctx.createOscillator(), b = ctx.createOscillator(), bg = ctx.createGain();
    a.type = 'sine'; a.frequency.value = mtof(m);
    b.type = 'triangle'; b.frequency.value = mtof(m + 12); bg.gain.value = 0.25; // glassy overtone
    wobble.connect(a.detune);
    a.connect(g); b.connect(bg); bg.connect(g);
    a.start(t); b.start(t); a.stop(t + 1); b.stop(t + 1);
  }
  function bass(m, t, dur, vol) {
    const g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 420;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.setTargetAtTime(0.0001, t + dur * 0.6, dur * 0.25);
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(m);
    const s = ctx.createOscillator(); s.type = 'sine'; s.frequency.value = mtof(m - 12);
    o.connect(f); s.connect(f); f.connect(g); g.connect(bus.bass);
    o.start(t); s.start(t); o.stop(t + dur + 0.6); s.stop(t + dur + 0.6);
  }
  function hit(t, kind, vol) {
    if (kind === 'kick') {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.22);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
      o.connect(g); g.connect(bus.drumIn); o.start(t); o.stop(t + 0.4);
      return;
    }
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf;
    if (kind === 'snare') { f.type = 'bandpass'; f.frequency.value = 1700; f.Q.value = 0.7; }
    else { f.type = 'highpass'; f.frequency.value = 7500; }
    const dur = kind === 'snare' ? 0.2 : 0.045;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(bus.drumIn);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
  }

  // ---------- sequencer ----------
  function schedule(s, t) {
    const inBar = s % 16, inChord = s % 32, chordNo = Math.floor(s / 32) % 4;
    if (s % 128 === 0 && s > 0) prog = PROGS[Math.floor(Math.random() * PROGS.length)];
    const [root, voicing] = CH[prog[chordNo]];
    const m = mode;

    // pads: one chord every two bars, overlapping for a seamless wash
    if (inChord === 0) pad(voicing, t, SIX * 32);

    // arpeggio: a gentle random walk over chord tones and pentatonic notes, 2 octaves up
    const dense = m === 'bonus' ? 1 : 2;
    if (inBar % dense === 0) {
      const chance = m === 'map' ? 0.55 : m === 'tense' ? 0.5 : m === 'bonus' ? 0.8 : 0.65;
      if (inBar === 0 || Math.random() < chance) {
        const pool = voicing.map(n => n + 12).concat(PENTA.map(p => 72 + p)).sort((a, b) => a - b);
        arpIdx = Math.max(0, Math.min(pool.length - 1, arpIdx + [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)]));
        const note = pool[arpIdx] + (m === 'bonus' && inBar % 4 === 2 ? 12 : 0);
        const swing = inBar % 4 === 2 ? SIX * 0.12 : 0;
        pluck(note, t + swing, inBar % 4 === 0 ? 0.15 : 0.1);
      }
    }

    // bass: long notes in a level, an eighth-note pulse when moves run low
    if (m === 'tense') { if (inBar % 2 === 0) bass(root, t, SIX * 1.6, inBar % 8 === 0 ? 0.22 : 0.15); }
    else if (m !== 'map' && (inBar === 0 || inBar === 10)) bass(root, t, SIX * (inBar === 0 ? 9 : 5), 0.2);

    // drums: soft lo-fi, only in a level (layer gain does the fading)
    if (m !== 'map') {
      if (inBar === 0 || inBar === 8 || (inBar === 11 && Math.random() < 0.4)) hit(t, 'kick', 0.4);
      if (inBar === 4 || inBar === 12) hit(t, 'snare', 0.12);
      if (inBar % 2 === 0) hit(t + (inBar % 4 === 2 ? SIX * 0.14 : 0), 'hat', inBar % 4 === 0 ? 0.05 : 0.035);
      else if (m === 'tense' || m === 'bonus' ? Math.random() < 0.6 : Math.random() < 0.15) hit(t + SIX * 0.1, 'hat', 0.025);
    }
  }
  function tick() {
    if (!running) return;
    const now = ctx.currentTime;
    if (nextTime < now - 0.25) nextTime = now + 0.05; // came back from the background: don't burst
    while (nextTime < now + 0.25) { schedule(step, nextTime); nextTime += SIX; step++; }
  }

  function applyMix(fade) {
    if (!ctx) return;
    const mx = MIX[mode] || MIX.map, t = ctx.currentTime;
    ['pad', 'arp', 'drums', 'bass'].forEach(k => bus[k].gain.setTargetAtTime(mx[k], t, fade));
    padFilter.frequency.setTargetAtTime(mx.cut, t, fade * 1.5);
  }
  function start() {
    if (running || !enabled) return;
    if (!ctx && !build()) return;
    running = true;
    step = 0; arpIdx = 4; prog = PROGS[Math.floor(Math.random() * PROGS.length)];
    nextTime = ctx.currentTime + 0.1;
    out.gain.cancelScheduledValues(ctx.currentTime);
    out.gain.setTargetAtTime(LEVEL, ctx.currentTime, 1.2);
    applyMix(0.3);
    timer = setInterval(tick, 40);
    tick();
  }
  function stop() {
    if (!running) return;
    running = false;
    clearInterval(timer);
    out.gain.cancelScheduledValues(ctx.currentTime);
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
  }

  window.Music = {
    // call from a tap (browsers only allow sound after one)
    start() { Sfx.unlock(); start(); },
    setEnabled(on) { enabled = on; if (on) { Sfx.unlock(); start(); } else stop(); },
    get enabled() { return enabled; },
    setMode(m) {
      if (m === mode) return;
      const fade = m === 'bonus' || m === 'tense' ? 0.4 : 1.2;
      mode = m; if (running) applyMix(fade);
    },
    // briefly dip under a big moment (win fanfare)
    duck(sec) {
      if (!running) return;
      const t = ctx.currentTime;
      out.gain.cancelScheduledValues(t);
      out.gain.setTargetAtTime(LEVEL * 0.35, t, 0.05);
      out.gain.setTargetAtTime(LEVEL, t + (sec || 1), 0.6);
    }
  };

  // Pause while the app is in the background, resume where it was.
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) { clearInterval(timer); }
    else if (running) { if (ctx.state === 'suspended') ctx.resume(); clearInterval(timer); timer = setInterval(tick, 40); }
  });
})();
