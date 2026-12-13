/* Sound effects made in code (no audio files needed). */
(function () {
  'use strict';
  let ctx = null, master = null, muted = false, noiseBuf = null;

  // iPhone: Web Audio follows the ringer switch (silent = no sound) unless the page
  // counts as "playing media". Headphones bypass the switch, which is why sound
  // only worked with them in. Fix: declare a playback session and keep a silent
  // looping <audio> element running so iOS treats the page as media playback.
  let keepAlive = null;
  function playbackSession() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
    try {
      if (!keepAlive) {
        const n = 4800, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
        const w = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
        w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true);
        v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 24000, true); v.setUint32(28, 48000, true);
        v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
        keepAlive = new Audio(URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })));
        keepAlive.loop = true; keepAlive.setAttribute('playsinline', ''); keepAlive.volume = 0.01;
      }
      if (keepAlive.paused) { const p = keepAlive.play(); if (p && p.catch) p.catch(() => {}); }
    } catch (e) {}
  }

  function unlock() {
    playbackSession();
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.55;
      master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.6, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') ctx.resume();
  }

  function tone(freq, dur, type, vol, when, slideTo) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + (when || 0);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  function noise(dur, vol, when, cutoff) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + (when || 0);
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf;
    f.type = 'lowpass';
    f.frequency.setValueAtTime(cutoff || 1500, t);
    f.frequency.exponentialRampToValueAtTime(80, t + dur);
    g.gain.setValueAtTime(vol || 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t); src.stop(t + dur + 0.05);
  }

  window.Sfx = {
    unlock,
    context() { return ctx; },
    setMuted(m) { muted = m; },
    tap() { tone(760, 0.05, 'sine', 0.07); },
    swap() { tone(520, 0.08, 'triangle', 0.12, 0, 640); },
    bad() { tone(200, 0.16, 'triangle', 0.14, 0, 130); },
    // Rising pitch for each cascade step: the "keep going" feeling.
    pop(cascade) {
      const step = Math.min(cascade, 10) - 1;
      const f = 523.25 * Math.pow(2, (step * 2) / 12);
      tone(f, 0.18, 'triangle', 0.2);
      tone(f * 2, 0.12, 'sine', 0.07, 0.025);
    },
    make() { tone(880, 0.12, 'sine', 0.16); tone(1320, 0.22, 'sine', 0.13, 0.07); },
    line() { tone(260, 0.32, 'sawtooth', 0.06, 0, 1600); noise(0.28, 0.12, 0, 4000); },
    boom() { noise(0.5, 0.35, 0, 900); tone(120, 0.4, 'sine', 0.3, 0, 45); },
    prism() { for (let i = 0; i < 7; i++) tone(660 * Math.pow(2, (i * 3) / 12), 0.3, 'sine', 0.09, i * 0.045); },
    star(i) { tone(988 * Math.pow(2, (i * 4) / 12), 0.4, 'sine', 0.22); tone(1976 * Math.pow(2, (i * 4) / 12), 0.3, 'sine', 0.05, 0.02); },
    win() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.32, 'triangle', 0.2, i * 0.09)); },
    lose() { [392, 349, 294].forEach((f, i) => tone(f, 0.4, 'triangle', 0.16, i * 0.17)); },
    // Bright chord that climbs with each praise level (Nice -> GLOWING).
    praise(rank) {
      const root = 440 * Math.pow(2, ((rank - 1) * 3) / 12);
      [1, 1.25, 1.5, 2].forEach((m, i) => tone(root * m, 0.45, 'triangle', 0.1, 0.05 + i * 0.05));
      if (rank >= 5) noise(0.4, 0.06, 0.05, 8000);
    },
    coin() { tone(1319, 0.08, 'square', 0.06); tone(1760, 0.25, 'square', 0.06, 0.07); },
    shuffle() { for (let i = 0; i < 5; i++) tone(400 + i * 90, 0.08, 'sine', 0.07, i * 0.04); }
  };
})();
